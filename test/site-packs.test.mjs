// Contracts every site pack must keep with sidepanel.js (sites/*.js).
import './stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import gdocs from '../sites/gdocs.js';
import gsheets from '../sites/gsheets.js';
import gslides from '../sites/gslides.js';
import github from '../sites/github.js';
import gmail from '../sites/gmail.js';
import notion from '../sites/notion.js';
import canva from '../sites/canva.js';
import { sheetsEnv } from './sheets-env.mjs';

const packs = [gdocs, gsheets, gslides, github, gmail, notion, canva];

test('every pack finalCheck names one of its own tools that runs with no arguments', () => {
  for (const p of packs) {
    if (p.finalCheck == null) continue;
    // sidepanel.js runs exec(pack.finalCheck, {}) and compares it with tool names.
    assert.equal(typeof p.finalCheck, 'string', `${p.id}.finalCheck must be a tool name`);
    const tool = p.tools.find((t) => t.function.name === p.finalCheck);
    assert.ok(tool, `${p.id}.finalCheck "${p.finalCheck}" is not one of its tools`);
    assert.deepEqual(tool.function.parameters.required || [], [], `${p.finalCheck} must not require arguments`);
  }
});

test('the Sheets final check runs with no arguments and stays bounded', async () => {
  const big = ['Name\tQty', ...Array.from({ length: 3000 }, (_, i) => `Item ${i + 1} with a longish name\t${i}`)].join('\n');
  const env = sheetsEnv({ exportsByGid: { '0': big } });
  const out = await gsheets.exec(gsheets.finalCheck, {}, env.api);
  assert.match(out.text, /sheet "Sheet1" \(3001 rows × 2 cols/);
  assert.match(out.text, /2 \| Item 1 with a longish name \| 0/);
  assert.ok(out.text.length < 13000, `final check is ${out.text.length} chars`);
  assert.match(out.text, /more rows cut/);
});
