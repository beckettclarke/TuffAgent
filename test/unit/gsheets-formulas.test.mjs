// gsheets_read formulas:true and the .xlsx reader behind it (xlsx.js, sites/gsheets.js).
import '../helpers/stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { unzip, readXlsxFormulas, shiftFormula, buildXlsxBytes, crc32 } from '../../src/formats/xlsx.js';
import gsheets, { formulaList } from '../../sites/gsheets.js';
import { sheetsEnv } from '../helpers/sheets-env.mjs';

// A deflated ZIP, as Google's export sends (xlsx.js itself only writes stored entries).
function zip(files) {
  const enc = new TextEncoder();
  const local = [], central = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text), data = deflateRawSync(raw), nm = enc.encode(name);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(crc32(raw), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nm.length, 26);
    local.push(h, nm, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc32(raw), 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, nm);
    off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(central.length / 2, 8); e.writeUInt16LE(central.length / 2, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...local, cd, e]));
}
const WB = zip({
  'xl/workbook.xml': `<?xml version="1.0"?><workbook xmlns:r="r"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Q1 &amp; Q2" sheetId="2" r:id="rId2"/></sheets>
<definedNames><definedName name="Prices">Data!$B$2:$B$4</definedName><definedName name="Local" localSheetId="1">'Q1 &amp; Q2'!$A$1</definedName><definedName name="_xlnm._FilterDatabase" hidden="1">Data!$A$1:$C$4</definedName></definedNames></workbook>`,
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml': `<worksheet><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c></row>
<row r="2"><c r="B2"><v>2</v></c><c r="C2"><f t="shared" ref="C2:C4" si="0">B2*2</f><v>4</v></c></row>
<row r="3"><c r="C3"><f t="shared" si="0"/><v>6</v></c></row>
<row r="4"><c r="C4"><f t="shared" si="0"/><v>8</v></c></row>
<row r="5"><c r="C5"><f>SUM(C2:C4)&amp;" &lt;total&gt;"</f><v>18</v></c><c r="D5" t="str"><f>IF(C5&gt;1,"big","small")</f><v>big</v></c></row>
</sheetData></worksheet>`,
  'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c r="A1"><f>Data!C5/2</f><v>9</v></c></row></sheetData></worksheet>',
});

test('the xlsx reader gives formulas (shared ones moved) and named ranges', async () => {
  const wb = await readXlsxFormulas(WB, 'Data');
  assert.deepEqual(wb.sheets, ['Data', 'Q1 & Q2']);
  assert.deepEqual(wb.names, [{ name: 'Prices', ref: 'Data!$B$2:$B$4', sheet: null, hidden: false }, { name: 'Local', ref: "'Q1 & Q2'!$A$1", sheet: 'Q1 & Q2', hidden: false }]);
  assert.deepEqual(wb.formulas, [
    { r: 2, c: 3, f: 'B2*2' }, { r: 3, c: 3, f: 'B3*2' }, { r: 4, c: 3, f: 'B4*2' },
    { r: 5, c: 3, f: 'SUM(C2:C4)&" <total>"' }, { r: 5, c: 4, f: 'IF(C5>1,"big","small")' },
  ]);
  assert.deepEqual((await readXlsxFormulas(WB, 'q1 & q2')).formulas, [{ r: 1, c: 1, f: 'Data!C5/2' }]);
  assert.equal((await readXlsxFormulas(WB, 'Nope')).formulas, null);
  // Stored entries (what buildXlsxBytes writes) read too.
  const own = await readXlsxFormulas(buildXlsxBytes([{ name: 'S', rows: [['a', '=1+1']] }]));
  assert.deepEqual(own.formulas, [{ r: 1, c: 2, f: '1+1' }]);
  assert.equal((await unzip(WB, (n) => n.endsWith('sheet2.xml'))).size, 1);
  await assert.rejects(unzip(new Uint8Array(40)), /not a ZIP file/);
  assert.equal(shiftFormula('A1+$A$1+A$1+$A1+"B2"', 2, 1), 'B3+$A$1+B$1+$A3+"B2"');
  assert.equal(shiftFormula('Q1!A1+SUM(Q1:Q2!B2)+SUM(A1:B2)', 1, 0), 'Q1!A2+SUM(Q1:Q2!B3)+SUM(A2:B3)', 'a sheet named Q1 keeps its name');
});

test('formulaList is bounded and keeps to the range', () => {
  const fs = Array.from({ length: 500 }, (_, i) => ({ r: i + 1, c: 1, f: `B${i + 1}*2` }));
  const out = formulaList(fs, [], { r1: 1, c1: 1, r2: 500, c2: 1, a1: 'A1:A500' }, 2000);
  assert.ok(out.length <= 2100, `${out.length} chars`);
  assert.match(out, /^Formulas \(500 in A1:A500; cell: formula → shown value\):\nA1: =B1\*2 → \n/);
  assert.match(out, /more formulas; read a smaller range\)$/);
  assert.equal(formulaList(fs, [], { r1: 1, c1: 2, r2: 9, c2: 3, a1: 'B1:C9' }), 'Formulas: none in B1:C9.');
});

test('gsheets_read formulas:true lists the formulas of the range from the xlsx export', async () => {
  const b64 = Buffer.from(WB).toString('base64');
  const env = sheetsEnv({ tabs: [{ name: 'Data', gid: '0', active: true, x: 1, y: 1, visible: true }], exportsByGid: { '0': (fmt) => (fmt === 'xlsx' ? null : 'Item\n\t2\t4\n\t3\t6\n\t4\t8\n\t\t18\tbig\n') } });
  const realPage = env.api.page;
  env.api.page = async (id, fn, args) => (fn.name === 'pageExportSheetBytes' ? { ok: true, status: 200, b64 } : realPage(id, fn, args));
  const r = await gsheets.exec('gsheets_read', { formulas: true, range: 'C4:D5' }, env.api);
  assert.match(r.text, /Formulas \(3 in C4:D5; cell: formula → shown value\):\nC4: =B4\*2 → 8\nC5: =SUM\(C2:C4\)&" <total>" → 18\nD5: =IF\(C5>1,"big","small"\) → big/);
  // Without formulas:true there is no xlsx fetch.
  let fetched = 0;
  env.api.page = async (id, fn, args) => { if (fn.name === 'pageExportSheetBytes') fetched++; return realPage(id, fn, args); };
  await gsheets.exec('gsheets_read', {}, env.api);
  assert.equal(fetched, 0);
  // The export refused: say so, keep the values.
  env.api.page = async (id, fn, args) => (fn.name === 'pageExportSheetBytes' ? { ok: false, status: 403 } : realPage(id, fn, args));
  const no = await gsheets.exec('gsheets_read', { formulas: true }, env.api);
  assert.match(no.text, /\n\nFormulas unavailable \(the \.xlsx export returned HTTP 403\); the values above are what the cells show\.$/);
  assert.match(no.text, /5 \| {2}\| {2}\| 18 \| big/);
});

test('gsheets_read range can be a named range, read from the xlsx workbook', async () => {
  const b64 = Buffer.from(WB).toString('base64');
  const env = sheetsEnv({
    tabs: [{ name: 'Data', gid: '0', active: true, x: 1, y: 1, visible: true }, { name: 'Q1 & Q2', gid: '7', active: false, x: 2, y: 1, visible: true }],
    exportsByGid: { '0': 'Item\tPrice\nA\t2\nB\t3\nC\t4\n', '7': 'Half\n9\n' },
  });
  const realPage = env.api.page;
  env.api.page = async (id, fn, args) => (fn.name === 'pageExportSheetBytes' ? { ok: true, status: 200, b64 } : realPage(id, fn, args));
  const r = await gsheets.exec('gsheets_read', { range: 'prices' }, env.api);
  assert.match(r.text, /Range: Prices = Data!\$B\$2:\$B\$4\n\nRow \| B\n2 \| 2\n3 \| 3\n4 \| 4/);
  const local = await gsheets.exec('gsheets_read', { range: "'Q1 & Q2'!Local" }, env.api);
  assert.match(local.text, /sheet "Q1 & Q2"[\s\S]*1 \| Half/);
  await assert.rejects(gsheets.exec('gsheets_read', { range: 'Budget' }, env.api), /No named range "Budget"\. Named ranges: Prices, Local\./);
  await assert.rejects(gsheets.exec('gsheets_write', { clear_range: 'Prices' }, env.api), /"Prices" looks like a named range\. Edits need its A1 range/);
});

test('a damaged ZIP is said to be damaged', async () => {
  const at = Buffer.from(WB).lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  const wrong = (offset, value) => { const b = Uint8Array.from(WB); new DataView(b.buffer).setUint32(at + offset, value, true); return b; };
  await assert.rejects(unzip(wrong(42, 0x7ffffff0)), /damaged ZIP: .* is not where/);
  await assert.rejects(unzip(wrong(20, 0x00ffffff)), /damaged ZIP: .* is cut short/);
});

test('XML attributes in single quotes are read too', async () => {
  const parts = [...await unzip(WB)].map(([name, data]) => [name, new TextDecoder().decode(data)]);
  const single = zip(Object.fromEntries(parts.map(([name, xml]) => [name, xml.replace(/<[^>?]+>/g, (t) => t.replace(/="([^"']*)"/g, "='$1'"))])));
  assert.deepEqual(await readXlsxFormulas(single, 'Data'), await readXlsxFormulas(WB, 'Data'));
});
