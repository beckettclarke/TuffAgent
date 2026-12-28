// The scan codecs: fax.js (CCITT Group 3 and 4) and jbig2.js, on images other
// encoders wrote (test/pdf/bilevel.json), and how pdfScans hands them on.
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeFax, BitmapError } from '../../src/formats/fax.js';
import { decodeJbig2 } from '../../src/formats/jbig2.js';
import { pdfScans } from '../../src/formats/pdftext.js';
import { pagesPdf, stream } from '../fixtures/pdf/make.mjs';

const F = JSON.parse(fs.readFileSync(new URL('../fixtures/pdf/bilevel.json', import.meta.url), 'utf8'));
const bytes = (b64) => new Uint8Array(Buffer.from(b64, 'base64'));
const sha = (d) => createHash('sha256').update(d).digest('hex').slice(0, 16);
const bits = (s) => { const b = s.replace(/\s/g, ''); return Uint8Array.from({ length: Math.ceil(b.length / 8) }, (_, i) => parseInt(b.slice(i * 8, i * 8 + 8).padEnd(8, '0'), 2)); };
const rowsOf = (o) => Array.from({ length: o.h }, (_, y) => [...o.d.subarray(y * o.w, (y + 1) * o.w)].join(''));
const EOL = '000000000001';

for (const f of F.fax) {
  test(`fax: ${f.name} decodes to the pixels it was made from`, () => {
    const o = decodeFax(bytes(f.data), f);
    assert.equal(sha(o.d), f.sha);
    assert.equal(o.partial, false);
  });
}

test('fax: mixed Group 3 (k > 0) reads each row by its tag bit, and stops at the end-of-page mark', () => {
  const row1 = '0111 10 1000'; // white 2, black 3, white 3
  const data = bits(`${EOL}1 ${row1} ${EOL}0 111 ${EOL}0 011 010 1 ${`${EOL}1`.repeat(6)}`);
  const o = decodeFax(data, { k: 4, columns: 8, rows: 3 });
  assert.deepEqual(rowsOf(o), ['00111000', '00111000', '00010000']);
  const short = decodeFax(data, { k: 4, columns: 8, rows: 5 });
  assert.deepEqual(rowsOf(short).slice(3), ['00000000', '00000000']);
  assert.equal(short.partial, true);
});

test('fax: rows on byte boundaries, and a damaged row skipped to the next line mark', () => {
  const row = '0111101000'; // 10 bits
  assert.deepEqual(rowsOf(decodeFax(bits(`${row}000000 ${row}`), { k: 0, columns: 8, rows: 2, byteAlign: true })), ['00111000', '00111000']);
  const hurt = decodeFax(bits(`${EOL}${row}${EOL}0111 00000000 1${EOL}1011 011${EOL}${row}`), { k: 0, columns: 8, rows: 4 });
  assert.equal(rowsOf(hurt)[0], '00111000');
  assert.equal(rowsOf(hurt)[2], '00001111');
  assert.equal(hurt.partial, true);
});

test('fax: nothing readable, and sizes that make no sense, are errors', () => {
  assert.throws(() => decodeFax(new Uint8Array([0]), { k: 0, columns: 8, rows: 8 }), BitmapError);
  assert.throws(() => decodeFax(new Uint8Array(0), { k: -1, columns: 8, rows: 8 }), BitmapError);
  assert.throws(() => decodeFax(new Uint8Array(9), { k: -1, columns: 1e6, rows: 1e6 }), /no usable size/);
});

for (const f of F.jbig2Files) {
  test(`jbig2: ${f.name}`, () => {
    const o = decodeJbig2(bytes(f.data));
    assert.deepEqual({ w: o.w, h: o.h, sha: sha(o.d), partial: o.partial }, { w: F.jbig2.width, h: F.jbig2.height, sha: F.jbig2.sha, partial: false });
  });
}

test('jbig2: cut or scrambled data ends in a BitmapError or a partial page, never a hang', () => {
  for (const f of F.jbig2Files) {
    const d = bytes(f.data);
    for (const cut of [0, 5, 30, d.length >> 1, d.length - 20]) {
      try { decodeJbig2(d.subarray(0, cut)); } catch (e) { assert.ok(e instanceof BitmapError, `${f.name} at ${cut}: ${e.stack}`); }
    }
    for (let i = 40, seed = 7; i < d.length; i += 41) {
      const h = d.slice(); h[i] ^= 1 << (seed = (seed * 5 + 3) & 7);
      try { decodeJbig2(h); } catch (e) { assert.ok(e instanceof BitmapError, `${f.name} byte ${i}: ${e.stack}`); }
    }
  }
});

test('pdfScans: fax, JBIG2 and one-bit pages come out as grey samples, dark where the page is dark', async () => {
  const img = (dict, data) => stream(`/Type /XObject /Subtype /Image /BitsPerComponent 1 ${dict}`, Buffer.from(data));
  const row = '0111101000';
  const jb = bytes(F.jbig2Files[0].data), jbDict = `/Width ${F.jbig2.width} /Height ${F.jbig2.height} /ColorSpace /DeviceGray /Filter /JBIG2Decode`;
  // The page's segments, with everything before the last few kept as shared ones: any split between segments will do.
  const pageInfo = 11 + 19;
  const size = '/Width 8 /Height 1', fax = '/Filter /CCITTFaxDecode /DecodeParms';
  const images = {
    60: img(`${size} /ColorSpace /DeviceGray ${fax} << /K 0 /Columns 8 >>`, bits(row)),
    61: img(`${size} /ColorSpace /DeviceGray ${fax} << /K 0 /Columns 8 /BlackIs1 true >>`, bits(row)),
    62: img(`${size} /ImageMask true /Decode [1 0] ${fax} << /K 0 /Columns 8 /BlackIs1 true >>`, bits(row)),
    63: img(jbDict, jb),
    64: img(`${jbDict} /DecodeParms << /JBIG2Globals 70 0 R >>`, jb.subarray(pageInfo)),
    65: img(`${size} /ColorSpace [/Indexed /DeviceRGB 1 <FFFFFF000000>]`, [0b00111000]),
    66: img(`${size} /ColorSpace /DeviceGray`, [0b11000111]),
    67: img(`${size} /ColorSpace /DeviceGray /Filter /JPXDecode`, [0]),
    70: stream('', Buffer.from(jb.subarray(0, pageInfo))),
  };
  const names = [60, 61, 62, 63, 64, 65, 66, 67];
  const pdf = pagesPdf(names.map((n) => `q 612 0 0 792 0 0 cm /I${n} Do Q`), { resources: `/XObject << ${names.map((n) => `/I${n} ${n} 0 R`).join(' ')} >>`, extra: images });
  const got = await pdfScans(pdf, { pages: names.map((_, i) => i + 1) });
  const dark = [255, 255, 0, 0, 0, 255, 255, 255], light = dark.map((v) => 255 - v);
  const px = (i) => { assert.equal(got[i].error, undefined); assert.equal(got[i].comps, 1); return [...got[i].samples]; };
  assert.deepEqual(px(0), dark, 'fax');
  assert.deepEqual(px(1), light, 'BlackIs1 in a grey image: 1 is white');
  assert.deepEqual(px(2), dark, 'BlackIs1 with /Decode [1 0]');
  for (const i of [3, 4]) assert.equal(sha(Uint8Array.from(px(i), (v) => (v ? 0 : 1))), F.jbig2.sha);
  assert.deepEqual(px(5), dark, 'indexed');
  assert.deepEqual(px(6), dark, 'plain one-bit samples');
  assert.match(got[7].error, /JPXDecode/);
});
