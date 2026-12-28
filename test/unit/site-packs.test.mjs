// Contracts every site pack must keep with sidepanel.js (sites/*.js).
import '../helpers/stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import gdocs from '../../sites/gdocs.js';
import gsheets from '../../sites/gsheets.js';
import gslides from '../../sites/gslides.js';
import github from '../../sites/github.js';
import gmail from '../../sites/gmail.js';
import notion from '../../sites/notion.js';
import canva from '../../sites/canva.js';
import { openingRead, OPENING_READ } from '../../src/tools/tools.js';
import { PACKS, packTools, unwrapMore } from '../../sites/index.js';
import { sheetsEnv } from '../helpers/sheets-env.mjs';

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

test('every pack that opens a run with a read keeps that read within its budget', async () => {
  for (const p of packs.filter((x) => x.opening)) assert.ok(p.tools.some((t) => t.function.name === p.opening), `${p.id}.opening must be one of its tools`);
  const big = Array.from({ length: 3000 }, (_, i) => `Item ${i + 1} with a longish name\t${i}`).join('\n');
  const out = await openingRead(gsheets, 5, (n, a) => gsheets.exec(n, a, sheetsEnv({ exportsByGid: { 0: big } }).api));
  assert.match(out, /3000 rows/);
  assert.ok(out.length < OPENING_READ.chars + 1000, `${out.length} chars`);
});

test('every pack tool can be aimed at a tab, with its arguments in alphabetical order', () => {
  for (const p of PACKS) {
    for (const t of p.tools) {
      const keys = Object.keys(t.function.parameters.properties);
      assert.ok(keys.includes('tab_id'), `${t.function.name} needs tab_id`);
      assert.deepEqual(keys, [...keys].sort(), t.function.name);
    }
  }
});

test('Canva offers the tools a request points at, and keeps the rest behind canva_more', () => {
  const pack = PACKS.find((p) => p.id === 'canva');
  const offered = (ask) => packTools(pack, ask).map((t) => t.function.name.replace('canva_', ''));
  assert.deepEqual(offered('change the heading to blue').sort(), ['add', 'more', 'read', 'select', 'set']);
  assert.ok(offered('put the logo behind the text and export a png').includes('arrange'), 'a named tool is listed');
  assert.equal(packTools(pack, 'make a poster for the fair').length, pack.tools.length, 'a whole design gets them all');
  assert.equal(packTools(pack, null).length, pack.tools.length);
  assert.deepEqual(unwrapMore('canva_more', { args: '{"id":"c2"}', tool: 'canva_delete' }), ['canva_delete', { id: 'c2' }]);
  const size = (ask) => JSON.stringify(packTools(pack, ask)).length;
  assert.ok(size('change the heading to blue') < size(null) * 0.75, `${size('change the heading to blue')} of ${size(null)} characters`);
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
