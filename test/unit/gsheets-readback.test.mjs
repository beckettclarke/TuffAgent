// gsheets_write readback: every written cell against the export (sites/gsheets.js).
import '../helpers/stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import gsheets, { sameShown, compareWritten, readbackNote } from '../../sites/gsheets.js';
import { sheetsEnv } from '../helpers/sheets-env.mjs';

test('sameShown allows number formatting but not real differences', () => {
  for (const [w, g] of [['3.10', '3.1'], ['0.5', '50.00%'], ['50%', '50.00%'], ['1234.5', '$1,234.50'], ['$5', '$5.00'], ['-1234', '(1,234.00)'],
    ['1234567', '1,234,567'], ['2026-12-15', '12/15/2026'], ['15/12/2026', '2026-12-15'], ['Dec 15, 2026', '12/15/2026'], ['true', 'TRUE'],
    ["'0012", '0012'], ['3.14159', '3.14'], ['€7', '7.00 €'], ['  hi ', 'hi']]) assert.ok(sameShown(w, g), `${w} ~ ${g}`);
  for (const [w, g] of [['3.10', '3.2'], ['0012', '12'], ['12345678901234567890', '1.23457E+19'], ['0.5', '5.00%'], ['2026-12-15', '12/16/2026'],
    ['55" screen', '55 screen'], ['3.14159', '3.15'], ['Ada', 'ada'], ['1', ''], ['', 'x']]) assert.ok(!sameShown(w, g), `${w} !~ ${g}`);
});

test('compareWritten checks the whole block, skips formulas and counts what differs', () => {
  const rows = [['Name', 'Size', 'Price'], ['TV', '55" screen', '499'], ['Lamp', '', '20']];
  const cells = [['Name', 'Size', 'Price'], ['TV', '55" screen', '499'], ['Lamp', '12"', '=B2*2']]
    .flatMap((row, i) => row.map((value, k) => ({ r: 1 + i, c: 1 + k, value })));
  const res = compareWritten(cells, rows);
  assert.equal(res.compared, 8);
  assert.equal(res.formulas, 1);
  assert.deepEqual(res.diffs, [{ ref: 'B3', got: '', want: '12"' }]);
  assert.match(readbackNote(res), /Warning: 1 of 8 cells differ from what was written: B3 reads "" instead of "12"" \(1 formula cell not compared/);
  assert.match(readbackNote({ compared: 0, formulas: 2, diffs: [] }), /^ Not verified: nothing to compare/);
  const many = readbackNote({ compared: 9, formulas: 0, diffs: Array.from({ length: 7 }, (_, i) => ({ ref: `A${i + 1}`, got: 'x', want: 'y' })) });
  assert.match(many, /7 of 9 cells differ.*A5 reads "x" instead of "y"; \+2 more\./);
  assert.doesNotMatch(many, /A6/);
});

test('gsheets_write reports a middle cell the export lost (first and last cells fine)', async () => {
  // The audit repro: only A1 and C3 were compared, so this said "Verified against export."
  const env = sheetsEnv({ exportsByGid: { '0': 'Name\tSize\tPrice\nTV\t"55"" screen"\t499\nLamp\t\t20\n' } });
  const r = await gsheets.exec('gsheets_write', { start: 'A1', rows: [['Name', 'Size', 'Price'], ['TV', '55" screen', '499'], ['Lamp', '12"', '20']] }, env.api);
  assert.match(r.text, /Warning: 1 of 9 cells differ from what was written: B3 reads ""/);
  assert.doesNotMatch(r.text, /Verified/);
  // Only formulas written: nothing compared, so no claim it was verified.
  const f = await gsheets.exec('gsheets_write', { start: 'D1', rows: [['=SUM(C2:C3)']] }, env.api);
  assert.match(f.text, /Not verified: nothing to compare/);
  // Number formatting in the export is not a mismatch.
  const n = sheetsEnv({ exportsByGid: { '0': 'Price\tShare\n$1,234.50\t50.00%\n' } });
  const ok = await gsheets.exec('gsheets_write', { start: 'A1', rows: [['Price', 'Share'], ['1234.5', '0.5']] }, n.api);
  assert.match(ok.text, /Verified against export: all 4 cells match\./);
});
