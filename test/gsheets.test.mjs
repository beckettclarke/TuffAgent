// Google Sheets site pack tests (sites/gsheets.js).
import './stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import gsheets, { linesMoved, sheetIdOf, gidOf, colToLetters, parseCol, parseA1Range, sliceGrid, rowsToTsv, formatGrid } from '../sites/gsheets.js';
import { isReadOnlyCall } from '../guard.js';
import { mutates } from '../safety.js';
import { sheetsEnv } from './sheets-env.mjs';

test('gsheets URL and A1 helpers parse IDs, gids, columns and ranges', () => {
  assert.equal(sheetIdOf('https://docs.google.com/spreadsheets/d/1AbC_dEf-99/edit#gid=42'), '1AbC_dEf-99');
  assert.equal(sheetIdOf('https://docs.google.com/spreadsheets/u/1/d/abc123/edit'), 'abc123');
  assert.equal(sheetIdOf('https://docs.google.com/document/d/abc123/edit'), null);
  assert.equal(gidOf('https://docs.google.com/spreadsheets/d/x/edit#gid=9876'), '9876');
  assert.equal(gidOf('https://docs.google.com/spreadsheets/d/x/edit?gid=12'), '12');

  assert.equal(parseCol('A'), 1);
  assert.equal(parseCol('Z'), 26);
  assert.equal(parseCol('AA'), 27);
  assert.equal(colToLetters(27), 'AA');

  assert.deepEqual(parseA1Range('B5'), { sheet: null, r1: 5, c1: 2, r2: 5, c2: 2, single: true, a1: 'B5' });
  assert.deepEqual(parseA1Range('d5:a1'), { sheet: null, r1: 1, c1: 1, r2: 5, c2: 4, single: false, a1: 'A1:D5' });
  assert.deepEqual(parseA1Range("'Q1 Sales'!$B$2:$E$10"), { sheet: 'Q1 Sales', r1: 2, c1: 2, r2: 10, c2: 5, single: false, a1: 'B2:E10' });
  assert.equal(parseA1Range('not-a-cell'), null);
});

test('gsheets_sheet inserts and deletes whole lines, and checks the rest moved', async () => {
  const start = [['Item', 'Qty'], ['Pear', '1'], ['Fig', '2'], ['Kiwi', '3']];
  const make = (reach) => {
    let grid = start.map((r) => [...r]);
    const env = sheetsEnv({ exportsByGid: { 0: () => rowsToTsv(grid) } }), { keys, insertText } = env.api;
    env.api.askMode = () => 'risky';
    env.api.askUser = async (_id, what) => { env.log.push({ op: 'ask', what }); };
    env.api.insertText = async (id, t) => { await insertText(id, t); if (reach) env.state.activeCell = reach; };
    env.api.keys = async (id, k) => {
      await keys(id, k);
      const m = /Alt\+([=-])$/.exec(k), p = parseA1Range(env.state.activeCell);
      if (!m) return;
      const cols = /^[A-Z]/.test(env.state.activeCell), at = (cols ? p.c1 : p.r1) - 1, n = cols ? p.c2 - p.c1 + 1 : p.r2 - p.r1 + 1;
      if (cols) grid.forEach((r) => (m[1] === '=' ? r.splice(at, 0, ...Array(n).fill('')) : r.splice(at, n)));
      else if (m[1] === '=') grid.splice(at, 0, ...Array(n).fill(['', ''])); else grid.splice(at, n);
    };
    return { env, grid: () => grid };
  };
  const a = make();
  assert.match((await gsheets.exec('gsheets_sheet', { action: 'insert_rows', at: 3, count: 2 }, a.env.api)).text, /Inserted 2 empty rows before 3\. Read back/);
  assert.deepEqual(a.grid().map((r) => r[0]), ['Item', 'Pear', '', '', 'Fig', 'Kiwi']);
  assert.match((await gsheets.exec('gsheets_sheet', { action: 'delete_rows', at: '2' }, a.env.api)).text, /Deleted row 2\. Read back/);
  assert.ok(a.env.log.some((l) => l.op === 'ask' && /Delete row 2/.test(l.what)));
  const b = make();
  assert.match((await gsheets.exec('gsheets_sheet', { action: 'insert_cols', at: 'B' }, b.env.api)).text, /Read back/);
  assert.match((await gsheets.exec('gsheets_sheet', { action: 'delete_cols', at: 'b' }, b.env.api)).text, /Deleted column B/);
  assert.deepEqual(b.grid(), start);
  // The selection landed on one cell: the shortcut is never pressed.
  const c = make('A3');
  await assert.rejects(gsheets.exec('gsheets_sheet', { action: 'delete_rows', at: 3 }, c.env.api), /selected "A3" instead of row 3\. Nothing was changed/);
  assert.deepEqual(c.grid(), start);
  await assert.rejects(gsheets.exec('gsheets_sheet', { action: 'delete_rows' }, c.env.api), /needs at/);
  assert.equal(linesMoved(start, start, { at: 9, count: 1, insert: true }), null);
  assert.equal(linesMoved(start, start, { at: 2, count: 1, insert: true }), false);
});

test('gsheets_format merges cells only when no value is lost', async () => {
  const { mergeDrops } = await import('../sites/gsheets.js');
  assert.deepEqual(mergeDrops([['a', ''], ['b', 'c']], 'all'), ['b', 'c']);
  assert.deepEqual(mergeDrops([['a', ''], ['b', 'c']], 'horizontally'), ['c']);
  assert.deepEqual(mergeDrops([['a', ''], ['b', 'c']], 'vertically'), ['b']);
  assert.deepEqual(mergeDrops([['a', 'b']], 'unmerge'), []);
  const env = sheetsEnv({ exportsByGid: { 0: 'Title\t\nItem\tQty' } });
  assert.match((await gsheets.exec('gsheets_format', { merge: 'all', range: 'A1:B1' }, env.api)).text, /merged all/);
  assert.deepEqual(env.log.filter((l) => l.op === 'exec').map((l) => l.args.path), [['Format', 'Merge cells', 'Merge all']]);
  await assert.rejects(gsheets.exec('gsheets_format', { bold: true, merge: 'all', range: 'A2:B2' }, env.api), /would delete 1 value \("Qty"\).*Nothing was changed/);
  assert.ok(!env.log.some((l) => l.keys === 'Meta+b'), 'checked before anything is formatted');
});

test('sliceGrid, rowsToTsv and formatGrid handle ranges, escaping and queries', () => {
  const rows = [
    ['Item', 'Qty', 'Note'],
    ['Apple', '10', 'Fresh'],
    ['Banana', '25', 'Ripe\nYellow'],
  ];
  const s = sliceGrid(rows, parseA1Range('B1:C3'));
  assert.deepEqual(s.rows, [['Qty', 'Note'], ['10', 'Fresh'], ['25', 'Ripe\nYellow']]);
  assert.equal(rowsToTsv([['a', 'b\tc'], ['x', 'line1\nline2']]), 'a\t"b\tc"\nx\t"line1\nline2"');

  const tbl = formatGrid(rows);
  assert.match(tbl, /^Row \| A \| B \| C\n1 \| Item \| Qty \| Note/);
  assert.match(tbl, /3 \| Banana \| 25 \| Ripe ⏎ Yellow/);

  const filtered = formatGrid(rows, { query: 'apple 10' });
  assert.match(filtered, /2 \| Apple \| 10 \| Fresh/);
  assert.ok(!filtered.includes('Banana'));
});

function makeSheetsEnv({ title = 'Q1 Budget', tabs, activeCell = 'A1', formula = '', exportsByGid = {} }) {
  const state = {
    title,
    saving: false,
    activeCell,
    formula,
    tabs: tabs || [
      { name: 'Sheet1', gid: '0', active: true, x: 80, y: 780, visible: true },
      { name: 'Summary', gid: '123', active: false, x: 160, y: 780, visible: true },
    ],
    nameBox: { x: 40, y: 120 },
    addBtn: { x: 25, y: 780 },
    titleBox: { x: 150, y: 30 },
  };
  const log = [];
  let inNameBox = false;
  let inTitle = false;
  globalThis.chrome = {
    tabs: { get: async (id) => ({ id, url: 'https://docs.google.com/spreadsheets/d/SHEET123/edit#gid=0' }) },
  };
  const api = {
    agent: { tabId: 5 },
    MAC: true,
    resolveTab: async () => 5,
    sleep: async () => {},
    clip: (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || ''),
    click: async (_id, x, y, clicks = 1) => {
      log.push({ op: 'click', x, y, clicks });
      inNameBox = x === state.nameBox.x && y === state.nameBox.y;
      inTitle = x === state.titleBox.x && y === state.titleBox.y;
      const tabHit = state.tabs.find((t) => t.x === x && t.y === y);
      if (tabHit) state.tabs.forEach((t) => { t.active = t === tabHit; });
      if (x === state.addBtn.x && y === state.addBtn.y) {
        state.tabs.forEach((t) => { t.active = false; });
        state.tabs.push({ name: `Sheet${state.tabs.length + 1}`, gid: String(state.tabs.length * 100), active: true, x: 240, y: 780, visible: true });
      }
    },
    keys: async (_id, keys) => { log.push({ op: 'keys', keys }); },
    insertText: async (_id, text) => {
      log.push({ op: 'insertText', text });
      if (inNameBox) { state.activeCell = text.toUpperCase(); inNameBox = false; }
      else if (inTitle) { state.title = text; inTitle = false; }
      else {
        const activeTab = state.tabs.find((t) => t.active);
        const lastClick = log.filter((l) => l.op === 'click').at(-1);
        if (activeTab && lastClick?.clicks === 2 && lastClick.x === activeTab.x) activeTab.name = text;
      }
    },
    paste: async (_id, payload) => { log.push({ op: 'paste', text: payload.text }); },
    exec: async (name, args) => { log.push({ op: 'exec', name, args }); return { text: 'ok' }; },
    page: async (_id, fn, args = []) => {
      if (fn.name === 'pageSheetState') return structuredClone(state);
      if (fn.name === 'pageExportSheet') {
        const [, gid, fmt] = args;
        const val = exportsByGid[String(gid ?? '0')] ?? '';
        const text = typeof val === 'function' ? val(fmt) : val;
        return { ok: true, status: 200, text };
      }
      return null;
    },
  };
  return { api, state, log };
}

test('gsheets_read reads active sheet, slices ranges, and reads other tabs by name', async () => {
  const env = makeSheetsEnv({
    activeCell: 'B2',
    formula: '=SUM(B3:B4)',
    exportsByGid: {
      '0': 'Item\tCost\nWidget\t12\nGadget\t34\n',
      '123': 'Metric\tValue\nTotal\t46\n',
    },
  });
  const out = await gsheets.exec('gsheets_read', {}, env.api);
  assert.match(out.text, /"Q1 Budget" — sheet "Sheet1" \(3 rows × 2 cols, A1:B3\)/);
  assert.match(out.text, /Tabs: \*Sheet1, Summary/);
  assert.match(out.text, /Selection: B2 = =SUM\(B3:B4\)/);
  assert.match(out.text, /2 \| Widget \| 12/);

  const other = await gsheets.exec('gsheets_read', { sheet: 'Summary' }, env.api);
  assert.match(other.text, /sheet "Summary"/);
  assert.match(other.text, /2 \| Total \| 46/);
});

test('gsheets_write pastes tables at start, updates individual cells, and clears ranges', async () => {
  let sheet0 = '';
  const env = makeSheetsEnv({
    exportsByGid: { '0': () => sheet0 },
  });
  // Simulate Google Sheets persisting the pasted TSV into the export.
  const origPaste = env.api.paste;
  env.api.paste = async (id, p) => { sheet0 = p.text; return origPaste(id, p); };

  const w = await gsheets.exec('gsheets_write', {
    start: 'A1',
    rows: [['Name', 'Score'], ['Ada', '99']],
  }, env.api);
  assert.match(w.text, /Wrote 2 rows × 2 cols at A1:B2\. Verified against export: all 4 cells match\./);

  // Cell-by-cell update with a formula
  const c = await gsheets.exec('gsheets_write', {
    cells: [{ cell: 'B3', value: '=SUM(B2:B2)' }],
  }, env.api);
  // Only a formula: the export holds its result, so nothing was compared.
  assert.match(c.text, /Updated 1 cell \(B3\)\. Not verified: nothing to compare \(1 formula cell not compared/);
  assert.ok(env.log.some((l) => l.op === 'insertText' && l.text === '=SUM(B2:B2)'));

  const clr = await gsheets.exec('gsheets_write', { clear_range: 'A2:B2' }, env.api);
  assert.match(clr.text, /Cleared A2:B2/);
});

test('gsheets_format and gsheets_sheet apply formatting, switch/add tabs, rename and freeze', async () => {
  const env = makeSheetsEnv({});
  const fmt = await gsheets.exec('gsheets_format', {
    range: 'A1:C1', bold: true, align: 'center', number_format: 'Currency',
  }, env.api);
  assert.match(fmt.text, /Formatted A1:C1: bold, align center, format Currency/);
  assert.ok(env.log.some((l) => l.op === 'keys' && l.keys === 'Meta+b'));
  assert.ok(env.log.some((l) => l.op === 'exec' && l.name === 'menu' && l.args.path.join('>') === 'Format>Alignment>Center'));

  const sw = await gsheets.exec('gsheets_sheet', { action: 'switch', name: 'Summary' }, env.api);
  assert.match(sw.text, /Switched to sheet tab "Summary"/);

  const add = await gsheets.exec('gsheets_sheet', { action: 'add', name: 'Q2' }, env.api);
  assert.match(add.text, /Renamed|renamed sheet tab to "Q2"/i);

  const ren = await gsheets.exec('gsheets_sheet', { action: 'rename_spreadsheet', title: 'Annual Plan' }, env.api);
  assert.match(ren.text, /Renamed spreadsheet to "Annual Plan"/);

  const fr = await gsheets.exec('gsheets_sheet', { action: 'freeze', rows: 1, cols: 2 }, env.api);
  assert.match(fr.text, /Froze rows: 1 row, cols: 2 columns/);
});

test('gsheets_format: bold means bold, whatever the cells were; a shortcut that did nothing is an error', async () => {
  const run = async (was, a, works = true) => {
    const env = makeSheetsEnv({}), { page, keys } = env.api;
    let on = was, presses = 0;
    env.api.page = async (id, fn, args) => (fn.name === 'pageToggleOn' ? on : page(id, fn, args));
    env.api.keys = async (id, k) => { if (k === 'Meta+b') { presses++; if (works) on = !on; } return keys(id, k); };
    const r = await gsheets.exec('gsheets_format', { range: 'A1:C1', ...a }, env.api);
    return { on, presses, text: r.text };
  };
  assert.deepEqual(await run(false, { bold: true }), { on: true, presses: 1, text: 'Formatted A1:C1: bold.' });
  assert.deepEqual(await run(true, { bold: true }), { on: true, presses: 2, text: 'Formatted A1:C1: bold.' }, 'off and on again, for the cells that were not');
  assert.deepEqual(await run(true, { bold: false }), { on: false, presses: 1, text: 'Formatted A1:C1: no bold.' });
  await assert.rejects(run(false, { bold: true }, false), /does not show bold/);
});

test('gsheets pack contracts: read-only guards, matching, and alphabetical tool schemas', () => {
  assert.equal(gsheets.match('https://docs.google.com/spreadsheets/d/abc/edit'), true);
  assert.equal(gsheets.match('https://sheets.new'), true);
  assert.equal(gsheets.match('https://docs.google.com/document/d/abc/edit'), false);
  assert.equal(isReadOnlyCall('gsheets_read', {}), true);
  assert.equal(isReadOnlyCall('gsheets_write', {}), false);
  assert.equal(mutates('gsheets_read', {}), false);
  assert.equal(mutates('gsheets_write', {}), true);

  for (const t of gsheets.tools) {
    const keys = Object.keys(t.function.parameters.properties);
    assert.deepEqual(keys, [...keys].sort(), `schema keys for ${t.function.name} must be alphabetical`);
  }
});
