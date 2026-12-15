#!/usr/bin/env node
/* The i18n placeholder rule in this tree is the upstream rule, byte for byte.
 *
 * Why this exists. forge carried a copy of aethon-desktop's tools/release/i18n-placeholders.mjs and the two
 * had already drifted by the time anyone looked: forge's was 277 lines, upstream's 298, and the missing part
 * was chooseForm - the fix for a gate that answered "no pack could be read" about a directory it had stopped
 * being able to read, in a sentence shaped like a pass. Two carriers can agree with each other and both be
 * wrong; a copy that nobody compares is a second truth waiting to be wrong.
 *
 * The copy stays (it is what the ship workflow runs, offline, with no cross-repo token), and it is made
 * provably the same: the digest in tools/i18n-placeholders.pin is recomputed from the file in this tree.
 * tests/check-desktop-copy.mjs does the other half - it proves the pin against upstream when it can read
 * that repository, and says NOT RUN (78) when it cannot.
 *
 *   usage: node tests/check-placeholder-copy.mjs        exit 0 same, 1 different, 3 cannot tell
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '..');
const file = path.join(root, 'tools/i18n-placeholders.mjs');
const pinPath = path.join(root, 'tools/i18n-placeholders.pin');
if (!existsSync(file)) { console.log('COULD-NOT-RUN: tools/i18n-placeholders.mjs is missing, so there is nothing to compare'); process.exit(3); }
if (!existsSync(pinPath)) { console.log('COULD-NOT-RUN: tools/i18n-placeholders.pin is missing, so the copy has no recorded upstream digest'); process.exit(3); }
let pin;
try { pin = JSON.parse(readFileSync(pinPath, 'utf8')); } catch (e) { console.log(`COULD-NOT-RUN: tools/i18n-placeholders.pin is not JSON (${e.message})`); process.exit(3); }
const want = String(pin.sha256 || '').toLowerCase();
if (!/^[0-9a-f]{64}$/.test(want)) { console.log('COULD-NOT-RUN: the pin carries no sha256, so nothing was compared'); process.exit(3); }
const got = createHash('sha256').update(readFileSync(file)).digest('hex');
if (got !== want) {
  console.log(`COPY DRIFTED: tools/i18n-placeholders.mjs hashes to ${got}`);
  console.log(`               the pin records the upstream file at ${want}`);
  console.log('               the fix is to copy the upstream file again and re-pin, never to edit the copy');
  process.exit(1);
}
console.log(`ok: the placeholder rule is the pinned upstream file (${got.slice(0, 16)}…, pinned from ${pin.upstream_commit || 'an unnamed commit'})`);
process.exit(0);
