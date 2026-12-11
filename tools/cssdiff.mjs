#!/usr/bin/env node
/* cssdiff - did the page change, or did it only rasterise differently?

 * Why this exists. On 12 December a two-line CSS deletion was measured by diffing two screenshots, and the
 * answer was wrong three times before it was right:
 *   - the diff was taken without forcing reduced motion, so it measured the reveal animation mid-flight
 *     (a 351x571 region that had nothing to do with the change);
 *   - a PNG hash difference was read as a pixel difference, when two of them were two encodings of the
 *     same pixels;
 *   - and the page itself has two legitimate states that differ only in antialiasing: the chip row sits
 *     inside a `backdrop-filter` layer, and text inside such a layer is rasterised on a different path
 *     from text outside one. Two loads of unchanged bytes therefore differ by ~77 pixels of intensity in
 *     one 138x12 strip, with identical geometry.
 *
 * The rule this tool applies: a difference is only a difference if it moves or redraws something.
 *
 * How it decides, and why each measure is the one it is:
 *   geometry  the ink box (non-background pixels, 20% fuzz trim) compared with a one-pixel tolerance,
 *             because an antialiased edge pulls the trim in or out by a pixel. Plus a shift test: if
 *             rolling one image by a pixel matches better, something moved.
 *   colour    the two crops are blurred (0x1.2) and then compared by RMSE. The blur is the whole point:
 *             raw RMSE ranks antialiasing ABOVE a real colour change on this page (0.066 for the
 *             rasterisation pair against 0.036 for a 4% brightness lift), so a raw measure would call the
 *             noise a change and the change noise. Blurred, the same four cases separate cleanly:
 *                 rasterisation pair   0.0172   <- unchanged bytes, two loads (h1/h2 and h1/h3 agree)
 *                 4% brightness lift   0.0345   <- real change, twice the noise
 *                 2px roll             0.0876
 *                 inverted strip       0.5178
 *             The floor is 0.024: 1.4x above the measured noise and 1.4x below the smallest change planted
 *             in the self-test. That is the resolution of this instrument: a colour difference smaller than
 *             about 2.4% blurred RMSE on this page is the same size as the antialiasing it has to be told
 *             apart from, and no pixel diff can separate the two. Check the computed style for those
 *             instead. When a difference lands between 0.018 and the floor the verdict says so out loud,
 *             because "equal" there means "too small to measure", not "nothing changed".
 *
 * Usage:
 *   node tools/cssdiff.mjs <before.png> <after.png> [--threshold 2%] [--floor 0.024] [--verbose]
 *   node tools/cssdiff.mjs --self-test <base.png> <aa-partner.png>
 *
 * Exit: 0 the two images are the same picture (identical, or rasterisation only)
 *       1 the picture changed: the ink moved, or a region changed colour
 *       3 could not measure: a file is missing, or ImageMagick could not read one
 *
 * --self-test plants four changes into <base.png> and checks the verdicts, including that the
 * rasterisation pair (<base> against <aa-partner>) still reads equal. If it cannot prove it bites on the
 * plants, it fails: a comparison nobody has seen return the other answer is not evidence.
 *
 * Requires ImageMagick (`magick`). It is a measurement tool for a person checking a page change, not part
 * of the site's build.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const COLOUR_FLOOR = 0.024; // blurred RMSE; measured noise 0.0172, smallest planted change 0.0345
const TMP = mkdtempSync(join(tmpdir(), 'cssdiff-'));

/* spawnSync rather than execFileSync: `compare` and `magick` write their warnings and their metric to
   stderr, and a measurement tool that spills another program's noise into its own output is harder to read
   than the page it is measuring. Nothing is discarded on failure - stderr comes back with the result. */
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    const e = new Error(`${cmd} exited ${r.status}`);
    e.stderr = r.stderr || '';
    e.stdout = r.stdout || '';
    throw e;
  }
  return { stdout: String(r.stdout || '').trim(), stderr: String(r.stderr || '').trim() };
};
const magick = (args) => run('magick', args).stdout;
const size = (file) => magick([file, '-format', '%wx%h', 'info:']).split('x').map(Number);

/* The ink: the box the non-background pixels occupy, and how many distinct colours they use. */
function ink(file) {
  return {
    box: magick([file, '-fuzz', '20%', '-trim', '-format', '%wx%h+%X+%Y', 'info:']),
    colours: Number(magick([file, '-format', '%k', 'info:'])),
  };
}

/* RMSE of two files after a small blur. `compare` writes its number to stderr and exits 1 whenever the
   images differ, so a plain execFileSync would throw on the case this tool exists to measure. */
function blurredRmse(f1, f2) {
  const b1 = join(TMP, 'blur-a.png');
  const b2 = join(TMP, 'blur-b.png');
  magick([f1, '-blur', '0x1.2', b1]);
  magick([f2, '-blur', '0x1.2', b2]);
  let out;
  try {
    const r = run('compare', ['-metric', 'RMSE', b1, b2, join(TMP, 'cmp.png')]);
    out = r.stderr || r.stdout;
  } catch (e) {
    out = String((e && (e.stderr || e.stdout)) || '');
  }
  const frac = /\(([0-9.eE+-]+)\)/.exec(out);
  return frac ? Number(frac[1]) : NaN;
}

function compare(files, opts = {}) {
  const threshold = opts.threshold || '2%';
  const floor = opts.floor || COLOUR_FLOOR;
  const verbose = !!opts.verbose;

  for (const f of files) {
    if (!existsSync(f)) return { code: 3, verdict: `CANNOT MEASURE: ${f} does not exist` };
  }

  let diffBox;
  try {
    magick([files[0], files[1], '-compose', 'difference', '-composite', '-threshold', threshold, join(TMP, 'mask.png')]);
    diffBox = magick(['-quiet', join(TMP, 'mask.png'), '-format', '%@', 'info:']);
  } catch (e) {
    return { code: 3, verdict: `CANNOT MEASURE: ImageMagick failed on these files (${String(e.message).split('\n')[0]})` };
  }

  const [iw, ih] = size(files[0]);
  if (!diffBox || diffBox === `${iw}x${ih}+0+0` || /^0x0/.test(diffBox)) {
    return { code: 0, verdict: `EQUAL: no region differs above ${threshold}.` };
  }

  const m = /^(\d+)x(\d+)\+(\d+)\+(\d+)$/.exec(diffBox);
  if (!m) return { code: 3, verdict: `CANNOT MEASURE: could not read the differing region from ImageMagick (${diffBox})` };
  const [w, h, x, y] = m.slice(1).map(Number);
  const pad = 2;
  const cw = Math.min(w + pad * 2, iw);
  const ch = Math.min(h + pad * 2, ih);
  const cx = Math.max(0, x - pad);
  const cy = Math.max(0, y - pad);

  const cropA = join(TMP, 'a.png');
  const cropB = join(TMP, 'b.png');
  magick([files[0], '-crop', `${cw}x${ch}+${cx}+${cy}`, '+repage', cropA]);
  magick([files[1], '-crop', `${cw}x${ch}+${cx}+${cy}`, '+repage', cropB]);

  const a = ink(cropA);
  const b = ink(cropB);
  const colour = blurredRmse(cropA, cropB);

  /* A shift test: if rolling one image by a pixel matches better than leaving it, something moved. */
  let bestShift = 'none';
  let bestColour = colour;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const rolled = join(TMP, `roll-${dx}-${dy}.png`);
    magick([cropB, '-roll', `${dx >= 0 ? '+' : ''}${dx}${dy >= 0 ? '+' : ''}${dy}`, rolled]);
    const v = blurredRmse(cropA, rolled);
    if (v < bestColour) { bestColour = v; bestShift = `${dx},${dy}`; }
  }

  if (verbose) {
    console.log(`  region: ${w}x${h}+${x}+${y} (cropped ${cw}x${ch}+${cx}+${cy})`);
    console.log(`  ink before: ${a.box}, ${a.colours} colours`);
    console.log(`  ink after : ${b.box}, ${b.colours} colours`);
    console.log(`  colour (blurred RMSE): ${colour.toFixed(4)}; best after a 1px shift: ${bestColour.toFixed(4)} (${bestShift}); floor ${floor}`);
  }

  const parts = (box) => { const mm = /^(\d+)x(\d+)\+\+?(\d+)\+\+?(\d+)$/.exec(box); return mm ? mm.slice(1).map(Number) : null; };
  const pa = parts(a.box);
  const pb = parts(b.box);
  const near = !!(pa && pb && pa.every((v, i) => Math.abs(v - pb[i]) <= 1));

  if (!near) {
    return { code: 1, verdict: `CHANGED: the ink moved or changed size in ${w}x${h}+${x}+${y} - before ${a.box}, after ${b.box}.` };
  }
  if (bestShift !== 'none') {
    return { code: 1, verdict: `CHANGED: ${w}x${h}+${x}+${y} - shifting one image by a pixel matches it better (${bestShift}, ${colour.toFixed(4)} to ${bestColour.toFixed(4)}), so something moved.` };
  }
  if (!Number.isFinite(colour)) {
    return { code: 3, verdict: `CANNOT MEASURE: ImageMagick gave no RMSE for ${w}x${h}+${x}+${y}.` };
  }
  if (colour >= floor) {
    return { code: 1, verdict: `CHANGED: ${w}x${h}+${x}+${y} - same ink box (${a.box}), but the colours differ by ${colour.toFixed(4)} on a floor of ${floor}. That is a repaint, not an edge.` };
  }
  const marginal = colour >= floor * 0.75
    ? ` NEAR THE NOISE FLOOR (${colour.toFixed(4)} against ${floor}): too small to separate from antialiasing by pixels - check the computed style, not this diff.`
    : '';
  return { code: 0, verdict: `EQUAL: rasterisation only. Ink ${a.box} against ${b.box} - within a pixel, which is what an antialiased edge does; ${a.colours} colours became ${b.colours}; the colours differ by ${colour.toFixed(4)} on a floor of ${floor}, and no 1px shift matches better. The picture is the same; the edge pixels were drawn on a different path.${marginal}` };
}

/* --------------------------------------------------------------------------------------------------- */

const argv = process.argv.slice(2);

if (argv.includes('--self-test')) {
  const [base, partner] = argv.filter((a) => !a.startsWith('--'));
  if (!base || !partner) {
    console.error('usage: cssdiff.mjs --self-test <base.png> <aa-partner.png>');
    process.exit(3);
  }
  for (const f of [base, partner]) {
    if (!existsSync(f)) { console.error(`CANNOT MEASURE: ${f} does not exist`); process.exit(3); }
  }

  const [iw, ih] = size(base);
  const strip = `170x22+14+175`;
  const plant = (name, args) => { const out = join(TMP, `${name}.png`); magick([base, ...args, out]); return out; };
  const same = join(TMP, 'reencode.png');
  magick([base, same]);

  const cases = [
    ['re-encoded, same pixels', same, 0],
    ['4% brightness lift in one strip', plant('bright', ['-region', strip, '-evaluate', 'Add', '4%']), 1],
    ['2px roll in one strip', plant('shift', ['-region', strip, '-roll', '+2+0']), 1],
    ['inverted strip', plant('invert', ['-region', strip, '-negate']), 1],
    ['rasterisation pair (unchanged bytes, two loads)', partner, 0],
  ];

  let failed = 0;
  for (const [name, file, want] of cases) {
    const r = compare([base, file], { verbose: true });
    const ok = r.code === want;
    if (!ok) failed += 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: expected exit ${want}, got ${r.code}`);
    console.log(`     ${r.verdict}`);
  }
  console.log(failed === 0
    ? `SELF-TEST PASSED: ${cases.length} cases, the comparison returns different answers for different pictures and the same answer for the rasterisation pair.`
    : `SELF-TEST FAILED: ${failed} of ${cases.length} cases gave the wrong answer. Do not use this measurement.`);
  process.exit(failed === 0 ? 0 : 1);
}

const files = argv.filter((a) => !a.startsWith('--'));
const flag = (n, d) => { const i = argv.indexOf('--' + n); return i === -1 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
if (files.length !== 2) {
  console.error('usage: cssdiff.mjs <before.png> <after.png> [--threshold 2%] [--floor 0.024] [--verbose]');
  process.exit(3);
}
const r = compare(files, { threshold: flag('threshold', '2%'), floor: Number(flag('floor', COLOUR_FLOOR)), verbose: argv.includes('--verbose') });
console.log(r.verdict);
process.exit(r.code);
