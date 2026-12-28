// Writes small PDFs for test/pdf.test.mjs: each object is given as its body, and
// the cross-reference section (table or stream), trailer and offsets are worked out.
import zlib from 'node:zlib';
import { md5, rc4 } from '../../../src/formats/pdftext.js';

const B = (s) => (typeof s === 'string' ? Buffer.from(s, 'latin1') : Buffer.from(s));
export const stream = (dict, data, { flate = false } = {}) => {
  const raw = B(data), body = flate ? zlib.deflateSync(raw) : raw;
  return Buffer.concat([B(`<< ${dict}${flate ? ' /Filter /FlateDecode' : ''} /Length ${body.length} >>\nstream\n`), body, B('\nendstream')]);
};

// objs: { num: body (string | Buffer) }. Options:
//   xrefStream: write a cross-reference stream (PNG Up predictor) instead of a table
//   objStm: object numbers to pack into one object stream (needs xrefStream)
//   badOffsets: write every offset wrong (the reader must scan the file)
//   trailer: extra trailer entries; prev: { bytes, startxref } to append an update to
export function makePdf(objs, { root = 1, info, xrefStream = false, objStm = [], badOffsets = false, trailer = '', prev = null } = {}) {
  const parts = [prev ? Buffer.from(prev.bytes) : B('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')];
  let size = parts[0].length;
  const at = {}, inStm = {};
  const put = (b) => { parts.push(b); size += b.length; };
  const nums = Object.keys(objs).map(Number).sort((a, b) => a - b);
  let max = Math.max(...nums, prev?.size - 1 || 0);
  if (objStm.length) {
    const stmNum = ++max;
    let head = '', data = '';
    objStm.forEach((n, i) => { head += `${n} ${data.length} `; data += objs[n] + '\n'; inStm[n] = [stmNum, i]; });
    objs = { ...objs, [stmNum]: stream(`/Type /ObjStm /N ${objStm.length} /First ${head.length}`, head + data, { flate: true }) };
    nums.push(stmNum);
  }
  for (const n of nums) {
    if (inStm[n]) continue;
    at[n] = size;
    put(Buffer.concat([B(`${n} 0 obj\n`), B(objs[n]), B('\nendobj\n')]));
  }
  const infoRef = info ? ` /Info ${info} 0 R` : '';
  const prevRef = prev ? ` /Prev ${prev.startxref}` : '';
  const off = (n) => (badOffsets ? at[n] + 7 : at[n]);
  const xrefAt = size;
  if (xrefStream) {
    const xn = ++max; at[xn] = size;
    const all = [...nums, xn].sort((a, b) => a - b);
    const rows = [];
    for (const n of all) {
      if (inStm[n]) rows.push([2, inStm[n][0], inStm[n][1]]);
      else rows.push([1, n === xn ? at[xn] : off(n), 0]);
    }
    // Rows of 1 + 4 + 2 bytes, each behind a PNG "Up" filter byte.
    const W = 7, raw = Buffer.alloc(rows.length * (W + 1));
    let last = Buffer.alloc(W);
    rows.forEach((r, i) => {
      const row = Buffer.alloc(W); row[0] = r[0]; row.writeUInt32BE(r[1], 1); row.writeUInt16BE(r[2], 5);
      raw[i * (W + 1)] = 2;
      for (let k = 0; k < W; k++) raw[i * (W + 1) + 1 + k] = (row[k] - last[k]) & 255;
      last = row;
    });
    const index = all.map((n) => `${n} 1`).join(' ');
    put(Buffer.concat([B(`${xn} 0 obj\n`), stream(`/Type /XRef /Size ${max + 1} /Index [${index}] /W [1 4 2] /Root ${root} 0 R${infoRef}${prevRef} ${trailer} /DecodeParms << /Predictor 12 /Columns ${W} >>`, raw, { flate: true }), B('\nendobj\n')]));
  } else {
    let x = 'xref\n';
    if (!prev) x += '0 1\n0000000000 65535 f \n';
    for (const n of nums) x += `${n} 1\n${String(off(n)).padStart(10, '0')} 00000 n \n`;
    put(B(`${x}trailer\n<< /Size ${max + 1} /Root ${root} 0 R${infoRef}${prevRef} ${trailer} >>\n`));
  }
  put(B(`startxref\n${xrefAt}\n%%EOF\n`));
  return Object.assign(new Uint8Array(Buffer.concat(parts)), { startxref: xrefAt, size: max + 1 });
}

// Catalog, page tree and one page per content stream, all with the font F1
// (Helvetica, WinAnsi unless `font` is given).
export function pagesPdf(contents, { font = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', extra = {}, resources = '', ...opts } = {}) {
  const objs = { 1: '<< /Type /Catalog /Pages 2 0 R >>', 3: font };
  const kids = [];
  contents.forEach((c, i) => {
    const p = 10 + i * 2;
    kids.push(`${p} 0 R`);
    objs[p] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> ${resources} >> /Contents ${p + 1} 0 R >>`;
    objs[p + 1] = typeof c === 'string' ? stream('', c) : c;
  });
  objs[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  return makePdf({ ...objs, ...extra }, opts);
}

// RC4 40-bit (V1 R2) with an empty user password: every string and stream of the
// body is encrypted with its object's key.
const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');
export function encryptRc4(objs, id) {
  const O = Buffer.alloc(32, 0x41), P = -4;
  const p = Buffer.alloc(4); p.writeInt32LE(P);
  const key = Buffer.from(md5(Buffer.concat([PAD, O, p, id]))).subarray(0, 5);
  const U = Buffer.from(rc4(key, PAD));
  const objKey = (n) => Buffer.from(md5(Buffer.concat([key, Buffer.from([n & 255, (n >> 8) & 255, n >> 16, 0, 0])]))).subarray(0, 10);
  const out = {};
  for (const [k, body] of Object.entries(objs)) {
    const n = +k, ok = objKey(n);
    let b = B(body);
    const s = b.indexOf('stream\n');
    if (s >= 0) {
      const e = b.lastIndexOf('\nendstream');
      b = Buffer.concat([b.subarray(0, s + 7), Buffer.from(rc4(ok, b.subarray(s + 7, e))), b.subarray(e)]);
    } else {
      b = B(b.toString('latin1').replace(/\(([^()\\]*)\)/g, (_, t) => `<${Buffer.from(rc4(ok, B(t))).toString('hex')}>`));
    }
    out[k] = b;
  }
  const enc = `<< /Filter /Standard /V 1 /R 2 /O <${O.toString('hex')}> /U <${U.toString('hex')}> /P ${P} >>`;
  return { objs: out, enc, trailer: `/ID [<${id.toString('hex')}> <${id.toString('hex')}>]` };
}
