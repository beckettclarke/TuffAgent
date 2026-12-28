// BUILDS.md (AGENTS.md): one entry per letter, never a letter twice, and the
// build manifest.json names has its entry at the top. The lead's bump commit
// changes manifest.json and BUILDS.md together, so between bumps both still
// name the last letter and this holds all through a turn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (f) => readFile(new URL(`../../${f}`, import.meta.url), 'utf8');
// "## 1.36.1e (2026-12-15, …)" → "1.36.1e".
const headings = (md) => [...md.matchAll(/^## (\d+\.\d+\.\d+[a-z]*)\b/gm)].map((m) => m[1]);
// 1.36.1e went out twice before this check existed; both entries are marked with their commit.
const REUSED_BEFORE_THIS_CHECK = new Set(['1.36.1e']);

test('BUILDS.md: no build letter has two entries', async () => {
  const seen = new Set(), twice = [];
  for (const v of headings(await read('BUILDS.md'))) {
    if (seen.has(v) && !REUSED_BEFORE_THIS_CHECK.has(v)) twice.push(v);
    seen.add(v);
  }
  assert.deepEqual(twice, [], `BUILDS.md has more than one entry for ${twice.join(', ')}: a letter is never reused, move to the next one`);
});

test('BUILDS.md: the top entry is the build manifest.json names', async () => {
  const { version_name } = JSON.parse(await read('manifest.json'));
  // A public release (no letter) gets its entry in CHANGELOG.md instead.
  const [file, md] = /[a-z]$/.test(version_name) ? ['BUILDS.md', await read('BUILDS.md')] : ['CHANGELOG.md', await read('CHANGELOG.md')];
  assert.equal(headings(md)[0], version_name, `manifest.json is at ${version_name}, but the top entry of ${file} is ${headings(md)[0]}`);
});
