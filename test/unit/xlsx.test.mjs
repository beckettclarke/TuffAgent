// Zero-dependency OOXML .xlsx generator (xlsx.js) and output_file integration (outputs.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colLetter, crc32, parseDelimited, parseTabularInput, buildXlsxBytes, xlsxPreviewText, XLSX_MIME } from '../../src/formats/xlsx.js';
import { validateTextOutput, outputBlob, slimOutputsForExport, outputIcon } from '../../src/formats/outputs.js';

// Minimal ZIP reader to verify every local entry, CRC-32, and central directory record.
function readZipEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  const files = new Map();
  let pos = 0;
  while (pos + 4 <= bytes.length && view.getUint32(pos, true) === 0x04034b50) {
    const method = view.getUint16(pos + 8, true);
    assert.equal(method, 0, 'stored compression');
    const crc = view.getUint32(pos + 14, true);
    const size = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const name = dec.decode(bytes.subarray(pos + 30, pos + 30 + nameLen));
    const dataStart = pos + 30 + nameLen + extraLen;
    const body = bytes.subarray(dataStart, dataStart + size);
    assert.equal(crc32(body), crc, `CRC-32 mismatch for ${name}`);
    files.set(name, dec.decode(body));
    pos = dataStart + size;
  }
  // Verify Central Directory + EOCD follow immediately.
  let cdCount = 0;
  while (pos + 4 <= bytes.length && view.getUint32(pos, true) === 0x02014b50) {
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    pos += 46 + nameLen + extraLen + commentLen;
    cdCount++;
  }
  assert.equal(cdCount, files.size, 'central directory count matches local entries');
  assert.equal(view.getUint32(pos, true), 0x06054b50, 'EOCD signature present');
  assert.equal(view.getUint16(pos + 8, true), files.size, 'EOCD entry count matches');
  assert.equal(pos + 22, bytes.length, 'clean EOF right after EOCD');
  return files;
}

test('colLetter converts 0-based indices to Excel column letters', () => {
  assert.equal(colLetter(0), 'A');
  assert.equal(colLetter(25), 'Z');
  assert.equal(colLetter(26), 'AA');
  assert.equal(colLetter(51), 'AZ');
  assert.equal(colLetter(701), 'ZZ');
});

test('parseDelimited handles quoted fields, doubled quotes, commas and CRLF', () => {
  const rows = parseDelimited('Name,Note,Zip\r\n"Doe, Jane","He said ""hi""",01234\r\n');
  assert.deepEqual(rows, [
    ['Name', 'Note', 'Zip'],
    ['Doe, Jane', 'He said "hi"', '01234'],
  ]);
});

test('parseTabularInput handles multi-sheet JSON, object arrays, CSV and preserves leading zeros', () => {
  const csv = parseTabularInput('Item,Qty,Zip,Total\nApple,10,02138,=B2*2\n');
  assert.equal(csv.length, 1);
  assert.deepEqual(csv[0].rows[1], ['Apple', 10, '02138', '=B2*2']);

  const objs = parseTabularInput(JSON.stringify([{ a: 1, b: 'x' }, { a: 2, c: true }]));
  assert.deepEqual(objs[0].rows, [['a', 'b', 'c'], [1, 'x', ''], [2, '', true]]);

  const multi = parseTabularInput({
    sheets: [
      { name: 'Sales:Q1/2026', rows: [['Month', 'Rev'], ['Jan', 100]] },
      { name: 'Summary', rows: [{ Total: '=SUM(Sales!B2:B2)' }] },
    ],
  });
  assert.equal(multi.length, 2);
  assert.equal(multi[0].name, 'Sales Q1 2026');
  assert.equal(multi[1].name, 'Summary');
});

test('buildXlsxBytes produces a valid OOXML ZIP with typed cells, formulas and styles', () => {
  const sheets = parseTabularInput({
    sheets: [
      { name: 'Budget', rows: [['Item', 'Amount', 'Approved', 'Calc'], ['Hosting & Ops', 49.5, true, '=B2*12']] },
      { name: 'Notes', rows: [['Key', 'Value'], ['Tag', '<xml>&"ok"']] },
    ],
  });
  const bytes = buildXlsxBytes(sheets);
  const files = readZipEntries(bytes);
  assert.ok(files.has('[Content_Types].xml'));
  assert.ok(files.has('_rels/.rels'));
  assert.ok(files.has('xl/workbook.xml'));
  assert.ok(files.has('xl/_rels/workbook.xml.rels'));
  assert.ok(files.has('xl/styles.xml'));
  assert.ok(files.has('xl/worksheets/sheet1.xml'));
  assert.ok(files.has('xl/worksheets/sheet2.xml'));

  const s1 = files.get('xl/worksheets/sheet1.xml');
  assert.match(s1, /<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">Item<\/t><\/is><\/c>/);
  assert.match(s1, /<c r="A2" t="inlineStr"><is><t xml:space="preserve">Hosting &amp; Ops<\/t><\/is><\/c>/);
  assert.match(s1, /<c r="B2"><v>49\.5<\/v><\/c>/);
  assert.match(s1, /<c r="C2" t="b"><v>1<\/v><\/c>/);
  assert.match(s1, /<c r="D2"><f>B2\*12<\/f><\/c>/);

  const s2 = files.get('xl/worksheets/sheet2.xml');
  assert.match(s2, /&lt;xml&gt;&amp;&quot;ok&quot;/);
  assert.match(xlsxPreviewText(sheets), /=== Budget \(2 rows\) ===/);
});

test('outputs.js builds downloadable .xlsx files and strips base64 in log exports', async () => {
  const r = validateTextOutput({ filename: 'report.xlsx', content: 'Name,Score\nAda,98\nGrace,100' });
  assert.ok(!r.error, r.error);
  const f = r.file;
  assert.equal(f.mime, XLSX_MIME);
  assert.equal(f.sheets, 1);
  assert.equal(f.lines, 3);
  assert.equal(outputIcon(f), 'file-csv');
  assert.ok(f.dataUrl.startsWith(`data:${XLSX_MIME};base64,`));
  assert.match(f.content, /Name\tScore/);

  const blob = outputBlob(f);
  assert.equal(blob.type, XLSX_MIME);
  const arr = new Uint8Array(await blob.arrayBuffer());
  assert.equal(arr.length, f.bytes);
  const entries = readZipEntries(arr);
  assert.ok(entries.has('xl/worksheets/sheet1.xml'));

  const slim = slimOutputsForExport([f]);
  assert.match(slim[0].dataUrl, /^\[binary omitted,/);

  const empty = validateTextOutput({ filename: 'empty.xlsx', content: '   ' });
  assert.match(empty.error, /needs CSV\/TSV rows/);
});
