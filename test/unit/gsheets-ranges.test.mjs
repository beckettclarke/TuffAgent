// gsheets ranges: whole columns and rows, open ends, sheet names, named ranges (sites/gsheets.js).
import '../helpers/stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import gsheets, { parseA1Range, boundRange, rangeHelp } from '../../sites/gsheets.js';
import { sheetsEnv } from '../helpers/sheets-env.mjs';

const ROWS = [['Item', 'Qty', 'Cost', 'Note'], ['Apple', '3', '1.5', ''], ['Pear', '5', '2', 'ripe'], ['Fig', '1', '4']];

test('parseA1Range reads whole columns, whole rows and open-ended ranges', () => {
  assert.deepEqual(parseA1Range('A:C'), { sheet: null, r1: 1, c1: 1, r2: null, c2: 3, single: false, open: true, a1: 'A:C' });
  assert.deepEqual(parseA1Range('c:a'), { sheet: null, r1: 1, c1: 1, r2: null, c2: 3, single: false, open: true, a1: 'A:C' });
  assert.deepEqual(parseA1Range('2:5'), { sheet: null, r1: 2, c1: 1, r2: 5, c2: null, single: false, open: true, a1: '2:5' });
  assert.deepEqual(parseA1Range('A2:C'), { sheet: null, r1: 2, c1: 1, r2: null, c2: 3, single: false, open: true, a1: 'A2:C' });
  assert.deepEqual(parseA1Range("'Q1 Sales'!$B:$B"), { sheet: 'Q1 Sales', r1: 1, c1: 2, r2: null, c2: 2, single: false, open: true, a1: 'B:B' });
  assert.equal(parseA1Range('Summary!3:3').sheet, 'Summary');
  // Closed ranges are as before.
  assert.deepEqual(parseA1Range('Sheet2!A1:C10'), { sheet: 'Sheet2', r1: 1, c1: 1, r2: 10, c2: 3, single: false, a1: 'A1:C10' });
  for (const bad of ['A', '5', 'A1:', ':C', 'Budget', 'A0', '0:3']) assert.equal(parseA1Range(bad), null, bad);
});

test('boundRange cuts an open range to the used area', () => {
  assert.equal(boundRange(parseA1Range('A:C'), ROWS).a1, 'A1:C4');
  assert.equal(boundRange(parseA1Range('2:3'), ROWS).a1, 'A2:D3');
  assert.equal(boundRange(parseA1Range('B2:C'), ROWS).a1, 'B2:C4');
  assert.equal(boundRange(parseA1Range('B:Z'), ROWS).a1, 'B1:D4');
  assert.equal(boundRange(parseA1Range('2:99'), ROWS).a1, 'A2:D4');
  assert.equal(boundRange(parseA1Range('F:G'), ROWS), null);
  assert.equal(boundRange(parseA1Range('9:9'), ROWS), null);
  assert.equal(boundRange(parseA1Range('A1:B2'), ROWS).a1, 'A1:B2', 'a closed range is left alone');
});

test('gsheets_read reads A:C, 2:5 and Sheet!A2:C as far as the sheet has data', async () => {
  const tsv = ROWS.map((r) => r.join('\t')).join('\n');
  const env = sheetsEnv({ exportsByGid: { '0': tsv, '123': 'Total\t9\nMax\t5\n' } });
  const cols = await gsheets.exec('gsheets_read', { range: 'B:C' }, env.api);
  assert.match(cols.text, /Range: B:C \(B1:C4, as far as the sheet has data\)/);
  assert.match(cols.text, /Row \| B \| C\n1 \| Qty \| Cost\n2 \| 3 \| 1\.5/);
  assert.doesNotMatch(cols.text, /Apple/);
  const rows = await gsheets.exec('gsheets_read', { range: '3:4' }, env.api);
  assert.match(rows.text, /3 \| Pear \| 5 \| 2 \| ripe\n4 \| Fig \| 1 \| 4/);
  const other = await gsheets.exec('gsheets_read', { range: 'Summary!A2:B' }, env.api);
  assert.match(other.text, /sheet "Summary"/);
  assert.match(other.text, /2 \| Max \| 5/);
  const none = await gsheets.exec('gsheets_read', { range: 'F:G' }, env.api);
  assert.match(none.text, /\(no data in F:G: the used area is A1:D4\)/);
  await assert.rejects(gsheets.exec('gsheets_read', { range: 'Budget' }, env.api), /"Budget" looks like a named range/);
  await assert.rejects(gsheets.exec('gsheets_read', { range: 'A1:' }, env.api), /whole columns "A:C", whole rows "2:5"/);
});

test('edits: clear_range and format cut an open range to the data; start must be a cell', async () => {
  const tsv = ROWS.map((r) => r.join('\t')).join('\n');
  const env = sheetsEnv({ exportsByGid: { '0': tsv } });
  const clr = await gsheets.exec('gsheets_write', { clear_range: 'B2:C' }, env.api);
  assert.equal(clr.text, 'Cleared B2:C4 (B2:C as far as the sheet has data).');
  assert.ok(env.log.some((l) => l.op === 'insertText' && l.text === 'B2:C4'), 'the Name Box got the bounded range');
  const fmt = await gsheets.exec('gsheets_format', { bold: true, range: '1:1' }, env.api);
  assert.match(fmt.text, /^Formatted A1:D1 \(1:1 as far as the sheet has data\): bold\./);
  await assert.rejects(gsheets.exec('gsheets_write', { clear_range: 'H:H' }, env.api), /Nothing to clear: H:H has no cells with data.*Nothing was changed/);
  const n = env.log.length;
  await assert.rejects(gsheets.exec('gsheets_write', { rows: [['x']], start: 'A:A' }, env.api), /start must be the top-left cell.*Nothing was changed/);
  assert.ok(!env.log.slice(n).some((l) => l.op === 'paste'));
  assert.equal(rangeHelp('Sheet1!Totals').startsWith('"Sheet1!Totals" looks like a named range'), true);
});

test('csv and tsv reads keep to the range and the query', async () => {
  const tsv = ROWS.map((r) => r.join('\t')).join('\n');
  const { api } = sheetsEnv({ exportsByGid: { 0: (fmt) => (fmt === 'csv' ? ROWS.map((r) => r.join(',')).join('\n') : tsv) } });
  const r = await gsheets.exec('gsheets_read', { format: 'csv', range: 'A2:B3' }, api);
  assert.match(r.text, /Range: A2:B3\n\nApple,3\nPear,5$/);
  const q = await gsheets.exec('gsheets_read', { format: 'tsv', query: 'ripe' }, api);
  assert.match(q.text, /\n\nPear\t5\t2\tripe$/);
});

test('a batch over two sheets is checked first, then read back sheet by sheet', async () => {
  const { api, state, log } = sheetsEnv({ exportsByGid: { 0: 'one\nthree', 123: 'two' } });
  await assert.rejects(gsheets.exec('gsheets_write', { cells: [{ cell: 'A1', value: 'one' }, { cell: 'nope!!', value: 'x' }] }, api), /Nothing was changed/);
  assert.ok(!log.some((l) => l.op === 'insertText'));
  const r = await gsheets.exec('gsheets_write', { cells: [{ cell: 'A1', value: 'one' }, { cell: 'Summary!A1', value: 'two' }, { cell: 'A2', value: 'three' }] }, api);
  assert.match(r.text, /all 3 cells match/);
  assert.equal(state.tabs.find((t) => t.active).name, 'Sheet1', 'the last cell went to the sheet that was open');
});
