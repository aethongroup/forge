#!/usr/bin/env node
/* The pin beside the placeholder rule still matches the upstream file.
 *
 * The other half of tests/check-placeholder-copy.mjs. That one proves the copy in this tree is the pinned
 * file, with no network at all. This one proves the pin itself is still upstream: it reads
 * aethongroup/aethon-desktop's tools/release/i18n-placeholders.mjs and compares its sha256 with
 * tools/i18n-placeholders.pin.
 *
 *   exit 0  the pin is upstream, byte for byte
 *   exit 1  the pin no longer matches upstream - a red, never a note: the copy here is stale and the rule
 *           it runs is whatever upstream has moved past
 *   exit 78 nothing was compared (no token, or upstream could not be read), which is not a pass
 *
 *   usage: node tests/check-placeholder-upstream.mjs
 *   env:   GITHUB_TOKEN or FORGE_ORG_READ_TOKEN, with read access to aethongroup/aethon-desktop
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '..');
const pin = JSON.parse(readFileSync(path.join(root, 'tools/i18n-placeholders.pin'), 'utf8'));
const notRun = (why) => { console.log('NOT RUN: ' + why); process.exit(78); };

const tok = process.env.FORGE_ORG_READ_TOKEN || process.env.GITHUB_TOKEN || '';
if (!tok) notRun('no FORGE_ORG_READ_TOKEN and no GITHUB_TOKEN, so aethongroup/aethon-desktop cannot be read');

const ref = process.env.PLACEHOLDER_UPSTREAM_REF || 'main';
const url = `https://api.github.com/repos/aethongroup/aethon-desktop/contents/tools/release/i18n-placeholders.mjs?ref=${ref}`;
let body;
try {
  const r = await fetch(url, { headers: { authorization: `token ${tok}`, accept: 'application/vnd.github+json', 'user-agent': 'forge-placeholder-upstream' } });
  if (!r.ok) notRun(`aethon-desktop answered ${r.status} for ${ref}:${'tools/release/i18n-placeholders.mjs'}`);
  body = Buffer.from((await r.json()).content, 'base64');
} catch (e) {
  notRun(`aethon-desktop could not be read (${e.message})`);
}
const got = createHash('sha256').update(body).digest('hex');
if (got !== String(pin.sha256).toLowerCase()) {
  console.log(`PIN STALE: aethon-desktop ${ref} hashes to ${got}`);
  console.log(`            the pin records ${pin.sha256} (from ${pin.upstream_commit || 'an unnamed commit'})`);
  console.log('            copy the upstream file here, and move the pin and its upstream_commit in the same commit');
  process.exit(1);
}
console.log(`ok: the pin is upstream at ${ref} (${got.slice(0, 16)}…)`);
process.exit(0);
