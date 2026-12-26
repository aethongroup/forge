#!/usr/bin/env node
/* THIS COPY OF THE ARTWORK GUARD IS THE ONE THE RECORD NAMES.
 *
 * The guard used to live once in aethongroup/.github and be called from here. A shared workflow we cannot write
 * to is a dependency we do not control: the branch ref let one file change alter what every caller ran, and the
 * pinned commit could not be fixed when the shared job turned out to need a checkout its caller cannot give it.
 * The guard is inline now, which leaves one risk - a silent edit to the copy - and this closes it: the digest of
 * tools/check-asset-shrink.mjs must equal the digest in tools/asset-shrink-copy.json, and that file says where the
 * copy came from. A change to the guard is a change to that record, in the same commit, on purpose.
 *
 * exit 0 the copy matches, 1 it does not (both digests named), 3 could not run.
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const guard = join(here, 'check-asset-shrink.mjs');
const record = join(here, 'asset-shrink-copy.json');
let source, doc;
try { source = readFileSync(guard); } catch (e) { console.error(`COULD-NOT-RUN: ${guard} could not be read (${e.message})`); process.exit(3); }
try { doc = JSON.parse(readFileSync(record, 'utf8')); } catch (e) { console.error(`COULD-NOT-RUN: ${record} could not be read (${e.message}), so which copy this must be was not measured`); process.exit(3); }
const got = createHash('sha256').update(source).digest('hex');
if (!doc.sha256) { console.error(`COULD-NOT-RUN: ${record} names no sha256, so nothing was compared`); process.exit(3); }
if (got !== doc.sha256) {
  console.error(`FAIL: tools/check-asset-shrink.mjs is ${got} and the record names ${doc.sha256} (${doc.from || 'no origin recorded'})`);
  console.error('      A change to the guard is a change to tools/asset-shrink-copy.json in the same commit, with the reason.');
  process.exit(1);
}
console.log(`ok: the artwork guard is ${got}, the copy ${doc.from || 'the record names'}`);
