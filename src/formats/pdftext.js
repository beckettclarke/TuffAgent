// Reads the text of a PDF file: bytes in, pages of text out. No outside dependency
// and no DOM, so it runs in the side panel, in a worker and in Node 18+ (the tests).
//
// What it reads: classic cross-reference tables and cross-reference streams,
// incremental updates, object streams, and a scan of the whole file when the
// table is wrong; Flate (the platform's DecompressionStream, with a small
// tolerant inflate behind it), LZW, ASCII85, ASCIIHex and RunLength, with PNG and
// TIFF predictors; RC4 and AES files that open with the empty password; fonts
// through ToUnicode maps, the named encodings, /Differences glyph names and a
// Type 1 program's own encoding; the text operators, form XObjects, /ActualText
// and the appearances of form fields. Text comes out in the order the file draws
// it, with spaces, tabs and line breaks rebuilt from positions.
//
// It draws nothing and has no OCR: a scanned page comes back as "no text layer",
// for the caller to screenshot instead. Right-to-left scripts are not reordered.

import { decodeFax, BitmapError } from './fax.js';
import { decodeJbig2 } from './jbig2.js';

export class PdfError extends Error {
  constructor(code, message) { super(message); this.name = 'PdfError'; this.code = code; }
}

export const PDF_LIMITS = {
  bytes: 64 * 1024 * 1024,   // largest file opened
  stream: 48 * 1024 * 1024,  // largest decoded stream
  pages: 20000,              // pages listed from the page tree
  ops: 4_000_000,            // operators run for one page
  depth: 10,                 // nested form XObjects
};

const aborted = (signal) => { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); };
const isAbort = (e) => e?.name === 'AbortError';
const damaged = (what) => new PdfError('DAMAGED', `This PDF is damaged (${what}).`);

// ── Bytes and tokens ──
const WS = 1, DELIM = 2;
const CT = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) CT[c] = WS;
for (const c of '()<>[]{}/%') CT[c.charCodeAt(0)] = DELIM;
const HEX = new Int8Array(256).fill(-1);
for (let i = 0; i < 16; i++) { HEX['0123456789abcdef'.charCodeAt(i)] = i; HEX['0123456789ABCDEF'.charCodeAt(i)] = i; }

class Name { constructor(name) { this.name = name; } }
class Ref { constructor(num, gen) { this.num = num; this.gen = gen; } }
class Cmd { constructor(cmd) { this.cmd = cmd; } }
class Stream { constructor(dict, start, end) { this.dict = dict; this.start = start; this.end = end; this.num = null; this.gen = 0; } }
const EOF = Symbol('eof'), A_OPEN = Symbol('['), A_CLOSE = Symbol(']'), D_OPEN = Symbol('<<'), D_CLOSE = Symbol('>>');
const nameOf = (x) => (x instanceof Name ? x.name : null);
const isDict = (x) => x instanceof Map;
const int = (x, d = 0) => (Number.isFinite(x) ? Math.trunc(x) : d);
const num = (x, d = 0) => (Number.isFinite(x) ? x : d);

function latin1(b, s = 0, e = b.length) {
  let out = '';
  for (let i = s; i < e; i += 8192) out += String.fromCharCode.apply(null, b.subarray(i, Math.min(e, i + 8192)));
  return out;
}
function find(buf, pat, from = 0, to = buf.length) {
  const c0 = pat.charCodeAt(0), n = pat.length;
  outer: for (let i = buf.indexOf(c0, from); i >= 0 && i + n <= to; i = buf.indexOf(c0, i + 1)) {
    for (let k = 1; k < n; k++) if (buf[i + k] !== pat.charCodeAt(k)) continue outer;
    return i;
  }
  return -1;
}
function findLast(buf, pat) {
  const c0 = pat.charCodeAt(0), n = pat.length;
  outer: for (let i = buf.lastIndexOf(c0); i >= 0; i = i ? buf.lastIndexOf(c0, i - 1) : -1) {
    for (let k = 1; k < n; k++) if (buf[i + k] !== pat.charCodeAt(k)) continue outer;
    return i;
  }
  return -1;
}
function concat(...parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  n = 0;
  for (const p of parts) { out.set(p, n); n += p.length; }
  return out;
}

// Operators are one to three bytes: one object each, found without building a string.
const CMDS = new Map();

class Lexer {
  constructor(buf, pos = 0, end = buf.length, refs = true) { this.b = buf; this.p = pos; this.end = end; this.refs = refs; }

  token() {
    const b = this.b, end = this.end;
    let p = this.p, c;
    for (;;) {
      while (p < end && CT[b[p]] === WS) p++;
      if (p < end && b[p] === 37) { while (p < end && b[p] !== 10 && b[p] !== 13) p++; continue; }
      if (p >= end) { this.p = p; return EOF; }
      c = b[p];
      if ((c >= 48 && c <= 57) || c === 45 || c === 43 || c === 46) {
        const v = this.number(p);
        if (v !== undefined) return v;
        break; // a lone sign or dot: a keyword
      }
      if (c === 47) {
        let q = p + 1, s = '';
        for (; q < end && !CT[c = b[q]]; q++) {
          if (c === 35 && HEX[b[q + 1]] >= 0 && HEX[b[q + 2]] >= 0) { s += String.fromCharCode(HEX[b[q + 1]] * 16 + HEX[b[q + 2]]); q += 2; } else s += String.fromCharCode(c);
        }
        this.p = q;
        return new Name(s);
      }
      if (c === 40) return this.string(p);
      if (c === 60) { if (b[p + 1] === 60) { this.p = p + 2; return D_OPEN; } return this.hex(p); }
      if (c === 62) { if (b[p + 1] === 62) { this.p = p + 2; return D_CLOSE; } p++; continue; }
      if (c === 91) { this.p = p + 1; return A_OPEN; }
      if (c === 93) { this.p = p + 1; return A_CLOSE; }
      if (c === 123 || c === 125) { this.p = p + 1; return new Cmd(c === 123 ? '{' : '}'); }
      if (c === 41) { p++; continue; } // a stray ")"
      break;
    }
    let q = p + 1;
    while (q < end && !CT[b[q]]) q++;
    this.p = q;
    if (q - p <= 3) {
      const key = b[p] | (q - p > 1 ? b[p + 1] << 8 : 0) | (q - p > 2 ? b[p + 2] << 16 : 0);
      let cmd = CMDS.get(key);
      if (!cmd) CMDS.set(key, cmd = new Cmd(latin1(b, p, q)));
      return cmd;
    }
    const s = latin1(b, p, q);
    return s === 'true' ? true : s === 'false' ? false : s === 'null' ? null : new Cmd(s);
  }

  number(p) {
    const b = this.b, end = this.end;
    let q = p, c = b[q], neg = false, v = 0, any = false;
    if (c === 45) { neg = true; q++; } else if (c === 43) q++;
    while (q < end && b[q] === 45) q++; // "--5", from writers that print a sign twice
    for (; q < end && (c = b[q]) >= 48 && c <= 57; q++) { v = v * 10 + c - 48; any = true; }
    if (q < end && b[q] === 46) {
      let f = 1;
      for (q++; q < end && (c = b[q]) >= 48 && c <= 57; q++) { v = v * 10 + c - 48; f *= 10; any = true; }
      v /= f;
    }
    if (!any) return undefined;
    this.p = q;
    return neg ? -v : v;
  }

  string(p) {
    const b = this.b, end = this.end, out = [];
    let depth = 1, q = p + 1, c;
    for (; q < end; q++) {
      c = b[q];
      if (c === 92) {
        c = b[++q];
        if (c >= 48 && c <= 55) {
          let v = c - 48;
          for (let k = 0; k < 2 && b[q + 1] >= 48 && b[q + 1] <= 55; k++) v = v * 8 + b[++q] - 48;
          out.push(v & 255);
        } else if (c === 110) out.push(10); else if (c === 114) out.push(13); else if (c === 116) out.push(9);
        else if (c === 98) out.push(8); else if (c === 102) out.push(12);
        else if (c === 13) { if (b[q + 1] === 10) q++; } else if (c !== 10 && c !== undefined) out.push(c);
      } else if (c === 40) { depth++; out.push(c); } else if (c === 41) { if (!--depth) break; out.push(c); } else out.push(c);
    }
    this.p = q + 1;
    return Uint8Array.from(out);
  }

  hex(p) {
    const b = this.b, end = this.end, out = [];
    let q = p + 1, hi = -1, h;
    for (; q < end && b[q] !== 62; q++) {
      if ((h = HEX[b[q]]) < 0) continue;
      if (hi < 0) hi = h; else { out.push(hi * 16 + h); hi = -1; }
    }
    if (hi >= 0) out.push(hi * 16);
    this.p = q + 1;
    return Uint8Array.from(out);
  }

  // After an integer: "gen R" makes it a reference. Returns the generation and
  // moves past it, or -1.
  ref() {
    const b = this.b, end = this.end;
    let p = this.p, c, g = 0, n = 0;
    while (p < end && CT[b[p]] === WS) p++;
    for (; p < end && (c = b[p]) >= 48 && c <= 57; p++) { g = g * 10 + c - 48; n++; }
    if (!n || n > 5) return -1;
    let q = p;
    while (q < end && CT[b[q]] === WS) q++;
    if (q === p || b[q] !== 82 || (q + 1 < end && !CT[b[q + 1]])) return -1;
    this.p = q + 1;
    return g;
  }

  // One whole object. A caller reading a run of them sees the closing symbols
  // of a broken file as values and skips them.
  obj(depth = 0) {
    const t = this.token();
    if (t === A_OPEN) {
      const a = [];
      for (;;) {
        const v = depth > 60 ? this.token() : this.obj(depth + 1);
        if (v === A_CLOSE || v === EOF) break;
        if (typeof v !== 'symbol') a.push(v);
      }
      return a;
    }
    if (t === D_OPEN) {
      const d = new Map();
      for (;;) {
        const k = this.token();
        if (k === D_CLOSE || k === EOF) break;
        if (!(k instanceof Name)) continue;
        const v = depth > 60 ? this.token() : this.obj(depth + 1);
        if (v === D_CLOSE || v === EOF) break;
        if (typeof v !== 'symbol' && v !== null) d.set(k.name, v);
      }
      return d;
    }
    if (this.refs && typeof t === 'number' && t >= 0 && Number.isInteger(t)) {
      const g = this.ref();
      if (g >= 0) return new Ref(t, g);
    }
    return t;
  }
}

// ── Stream filters ──
// Tolerant inflate, for streams the platform's decoder refuses (cut short, a
// wrong checksum, bytes after the end) or where it is missing. What decoded
// before the fault is kept: most of a page beats none of it.
export function inflateRaw(src, cap = PDF_LIMITS.stream) {
  let p = 0, bitBuf = 0, bitCnt = 0, n = 0;
  let out = new Uint8Array(Math.min(cap, Math.max(4096, src.length * 4)));
  if (src.length >= 2 && (src[0] & 15) === 8 && ((src[0] << 8) | src[1]) % 31 === 0) p = src[1] & 32 ? 6 : 2;
  const bits = (need) => {
    let v = bitBuf;
    while (bitCnt < need) {
      if (p >= src.length) throw new Error('end');
      v |= src[p++] << bitCnt; bitCnt += 8;
    }
    bitBuf = v >>> need; bitCnt -= need;
    return v & ((1 << need) - 1);
  };
  const room = (k) => {
    if (n + k <= out.length) return;
    if (n + k > cap) throw new PdfError('TOO_LARGE', 'A stream in this PDF is too large to read.');
    const big = new Uint8Array(Math.min(cap, Math.max(out.length * 2, n + k)));
    big.set(out.subarray(0, n)); out = big;
  };
  const table = (lengths, off, count) => {
    const cnt = new Uint16Array(16), sym = new Uint16Array(count), offs = new Uint16Array(16);
    for (let i = 0; i < count; i++) cnt[lengths[off + i]]++;
    cnt[0] = 0;
    for (let i = 1; i < 15; i++) offs[i + 1] = offs[i] + cnt[i];
    for (let i = 0; i < count; i++) if (lengths[off + i]) sym[offs[lengths[off + i]]++] = i;
    return { cnt, sym };
  };
  const decode = (h) => {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len <= 15; len++) {
      code |= bits(1);
      const count = h.cnt[len];
      if (code - count < first) return h.sym[index + (code - first)];
      index += count; first += count; first <<= 1; code <<= 1;
    }
    throw new Error('code');
  };
  const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  let fixed = null;
  try {
    for (let last = 0; !last;) {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        bitBuf = 0; bitCnt = 0;
        if (p + 4 > src.length) throw new Error('end');
        const len = src[p] | (src[p + 1] << 8);
        p += 4;
        const take = Math.min(len, src.length - p);
        room(take); out.set(src.subarray(p, p + take), n); n += take; p += take;
        if (take < len) throw new Error('end');
        continue;
      }
      if (type === 3) throw new Error('block');
      let lit, dist;
      if (type === 1) {
        if (!fixed) {
          const l = new Uint8Array(320);
          l.fill(8, 0, 144); l.fill(9, 144, 256); l.fill(7, 256, 280); l.fill(8, 280, 288); l.fill(5, 288, 318);
          fixed = { lit: table(l, 0, 288), dist: table(l, 288, 30) };
        }
        ({ lit, dist } = fixed);
      } else {
        const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
        const l = new Uint8Array(320);
        for (let i = 0; i < ncode; i++) l[ORDER[i]] = bits(3);
        const lencode = table(l.slice(0, 19), 0, 19);
        l.fill(0);
        for (let i = 0; i < nlen + ndist;) {
          let sym = decode(lencode), rep = 0, val = 0;
          if (sym < 16) { l[i++] = sym; continue; }
          if (sym === 16) { if (!i) throw new Error('repeat'); val = l[i - 1]; rep = 3 + bits(2); } else if (sym === 17) rep = 3 + bits(3); else rep = 11 + bits(7);
          if (i + rep > nlen + ndist) throw new Error('repeat');
          while (rep--) l[i++] = val;
        }
        lit = table(l, 0, nlen); dist = table(l, nlen, ndist);
      }
      for (;;) {
        let sym = decode(lit);
        if (sym < 256) { room(1); out[n++] = sym; continue; }
        if (sym === 256) break;
        sym -= 257;
        if (sym >= 29) throw new Error('length');
        const len = LBASE[sym] + bits(LEXT[sym]);
        const ds = decode(dist);
        if (ds >= 30) throw new Error('distance');
        const d = DBASE[ds] + bits(DEXT[ds]);
        if (d > n) throw new Error('distance');
        room(len);
        for (let k = 0; k < len; k++, n++) out[n] = out[n - d];
      }
    }
  } catch (e) {
    if (e instanceof PdfError || !n) throw e instanceof PdfError ? e : new PdfError('DAMAGED', 'A compressed stream in this PDF could not be read.');
  }
  return out.subarray(0, n);
}

async function inflate(data, cap) {
  if (typeof DecompressionStream === 'function') {
    try {
      const ds = new DecompressionStream('deflate');
      const w = ds.writable.getWriter();
      w.write(data).catch(() => {}); w.close().catch(() => {});
      const r = ds.readable.getReader(), parts = [];
      let n = 0;
      for (;;) {
        const { done, value } = await r.read();
        if (done) break;
        parts.push(value);
        if ((n += value.length) > cap) { r.cancel().catch(() => {}); throw new PdfError('TOO_LARGE', 'A stream in this PDF is too large to read.'); }
      }
      return parts.length === 1 ? parts[0] : concat(...parts);
    } catch (e) { if (e instanceof PdfError) throw e; }
  }
  return inflateRaw(data, cap);
}

function lzw(src, early, cap) {
  let out = new Uint8Array(Math.min(cap, Math.max(4096, src.length * 4))), n = 0;
  const prev = new Int16Array(4097), ch = new Uint8Array(4097), size = new Uint16Array(4097), head = new Uint8Array(4097);
  for (let i = 0; i < 256; i++) { ch[i] = i; head[i] = i; size[i] = 1; prev[i] = -1; }
  let width = 9, next = 258, old = -1, buf = 0, cnt = 0;
  for (let p = 0; ;) {
    while (cnt < width && p < src.length) { buf = (buf << 8) | src[p++]; cnt += 8; }
    if (cnt < width) break;
    const code = (buf >>> (cnt - width)) & ((1 << width) - 1);
    cnt -= width; buf &= (1 << cnt) - 1;
    if (code === 257) break;
    if (code === 256) { width = 9; next = 258; old = -1; continue; }
    if (code > next || (code === next && old < 0)) break; // not a code this table can hold
    // The string for `code`; one not in the table yet is the last string plus its own first byte.
    const known = code < next, from = known ? code : old;
    const len = size[from] + (known ? 0 : 1);
    if (n + len > out.length) {
      if (n + len > cap) throw new PdfError('TOO_LARGE', 'A stream in this PDF is too large to read.');
      const big = new Uint8Array(Math.min(cap, Math.max(out.length * 2, n + len)));
      big.set(out.subarray(0, n)); out = big;
    }
    let at = n + size[from] - 1;
    for (let k = from; k >= 0; k = prev[k]) out[at--] = ch[k];
    if (!known) out[n + len - 1] = head[old];
    n += len;
    if (old >= 0 && next < 4096) { prev[next] = old; ch[next] = head[from]; head[next] = head[old]; size[next] = size[old] + 1; next++; }
    old = code;
    if (next + early >= (1 << width) && width < 12) width++;
  }
  return out.subarray(0, n);
}

function ascii85(src) {
  const out = [];
  let n = 0, acc = 0, i = src[0] === 60 && src[1] === 126 ? 2 : 0;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === 126) break;
    if (c === 122 && !n) { out.push(0, 0, 0, 0); continue; }
    if (c < 33 || c > 117) continue;
    acc = acc * 85 + (c - 33);
    if (++n === 5) { out.push(Math.floor(acc / 16777216) & 255, (acc >>> 16) & 255, (acc >>> 8) & 255, acc & 255); n = 0; acc = 0; }
  }
  if (n > 1) {
    for (let k = n; k < 5; k++) acc = acc * 85 + 84;
    out.push(...[Math.floor(acc / 16777216) & 255, (acc >>> 16) & 255, (acc >>> 8) & 255].slice(0, n - 1));
  }
  return Uint8Array.from(out);
}
function asciiHex(src) {
  const out = [];
  let hi = -1, h;
  for (let i = 0; i < src.length && src[i] !== 62; i++) {
    if ((h = HEX[src[i]]) < 0) continue;
    if (hi < 0) hi = h; else { out.push(hi * 16 + h); hi = -1; }
  }
  if (hi >= 0) out.push(hi * 16);
  return Uint8Array.from(out);
}
function runLength(src) {
  const out = [];
  for (let i = 0; i < src.length;) {
    const len = src[i++];
    if (len === 128) break;
    if (len < 128) { for (let k = 0; k <= len && i < src.length; k++) out.push(src[i++]); } else { const v = src[i++]; for (let k = 0; k < 257 - len; k++) out.push(v); }
  }
  return Uint8Array.from(out);
}
// PNG and TIFF predictors (cross-reference and object streams use the PNG ones).
function unpredict(data, parms) {
  const pred = isDict(parms) ? int(parms.get('Predictor'), 1) : 1;
  if (pred < 2) return data;
  const colors = Math.max(1, int(parms.get('Colors'), 1)), bpc = Math.max(1, int(parms.get('BitsPerComponent'), 8)), cols = Math.max(1, int(parms.get('Columns'), 1));
  const bpp = Math.max(1, (colors * bpc + 7) >> 3), row = (cols * colors * bpc + 7) >> 3;
  if (pred === 2) {
    if (bpc !== 8) return data;
    const out = data.slice();
    for (let r = 0; r + row <= out.length; r += row) for (let i = bpp; i < row; i++) out[r + i] = (out[r + i] + out[r + i - bpp]) & 255;
    return out;
  }
  const rows = Math.floor(data.length / (row + 1));
  const out = new Uint8Array(rows * row);
  for (let r = 0, ip = 0, op = 0; r < rows; r++, op += row) {
    const ft = data[ip++];
    for (let i = 0; i < row; i++, ip++) {
      const x = data[ip], a = i >= bpp ? out[op + i - bpp] : 0, b = r ? out[op + i - row] : 0;
      let v = x;
      if (ft === 1) v = x + a;
      else if (ft === 2) v = x + b;
      else if (ft === 3) v = x + ((a + b) >> 1);
      else if (ft === 4) {
        const c = r && i >= bpp ? out[op + i - row - bpp] : 0, pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      out[op + i] = v & 255;
    }
  }
  return out;
}

// ── Encryption: the standard handler, opened with the empty user password ──
// Many "secured" files only restrict printing or copying and open for anyone;
// those are read. A file that needs a password to open is refused.
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0);
const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
export function md5(bytes) {
  const n = bytes.length, total = (((n + 8) >> 6) + 1) << 6;
  const msg = new Uint8Array(total);
  msg.set(bytes); msg[n] = 0x80;
  const dv = new DataView(msg.buffer);
  dv.setUint32(total - 8, (n << 3) >>> 0, true); dv.setUint32(total - 4, Math.floor(n / 536870912), true);
  let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
  const M = new Int32Array(16);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) M[i] = dv.getInt32(off + i * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; } else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; } else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; } else { F = C ^ (B | ~D); g = (7 * i) & 15; }
      F = (F + A + MD5_K[i] + M[g]) | 0;
      A = D; D = C; C = B;
      const s = MD5_S[(i >> 4) * 4 + (i & 3)];
      B = (B + ((F << s) | (F >>> (32 - s)))) | 0;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  const out = new Uint8Array(16), ov = new DataView(out.buffer);
  ov.setInt32(0, a0, true); ov.setInt32(4, b0, true); ov.setInt32(8, c0, true); ov.setInt32(12, d0, true);
  return out;
}
export function rc4(key, data) {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; const t = s[i]; s[i] = s[j]; s[j] = t; }
  const out = new Uint8Array(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 255; j = (j + s[i]) & 255;
    const t = s[i]; s[i] = s[j]; s[j] = t;
    out[k] = data[k] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}
const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new PdfError('ENCRYPTED', 'This PDF is encrypted with AES, which cannot be decrypted here.');
  return s;
};
const aesKey = (raw) => subtle().importKey('raw', raw, 'AES-CBC', false, ['encrypt', 'decrypt']);
// CBC with no padding rules: one more block, built so the padding check passes, follows the data.
async function aesWhole(raw, iv, data) {
  const n = data.length - (data.length % 16);
  if (!n) return new Uint8Array(0);
  const key = await aesKey(raw), c = data.subarray(0, n);
  const pad = new Uint8Array(await subtle().encrypt({ name: 'AES-CBC', iv: c.subarray(n - 16) }, key, new Uint8Array(0)));
  return new Uint8Array(await subtle().decrypt({ name: 'AES-CBC', iv }, key, concat(c, pad.subarray(0, 16))));
}
async function aesDecrypt(raw, data) {
  if (data.length < 32) return new Uint8Array(0);
  const iv = data.subarray(0, 16), body = data.subarray(16, data.length - ((data.length - 16) % 16));
  try { return new Uint8Array(await subtle().decrypt({ name: 'AES-CBC', iv }, await aesKey(raw), body)); } catch (e) { if (e instanceof PdfError) throw e; }
  return aesWhole(raw, iv, body); // wrong padding: the blocks as they are
}
const sha = async (alg, data) => new Uint8Array(await subtle().digest(alg, data));
// ISO 32000-2 algorithm 2.B, the revision 6 password hash.
async function hash2B(pw, salt, u) {
  let k = await sha('SHA-256', concat(pw, salt, u));
  for (let i = 0; ; i++) {
    const unit = concat(pw, k, u), k1 = new Uint8Array(unit.length * 64);
    for (let j = 0; j < 64; j++) k1.set(unit, j * unit.length);
    const key = await subtle().importKey('raw', k.subarray(0, 16), 'AES-CBC', false, ['encrypt']);
    const e = new Uint8Array(await subtle().encrypt({ name: 'AES-CBC', iv: k.subarray(16, 32) }, key, k1)).subarray(0, k1.length);
    let m = 0;
    for (let j = 0; j < 16; j++) m += e[j];
    k = await sha(['SHA-256', 'SHA-384', 'SHA-512'][m % 3], e);
    if (i >= 63 && e[e.length - 1] <= i - 31) break;
  }
  return k.subarray(0, 32);
}
const PAD = Uint8Array.from([0x28, 0xBF, 0x4E, 0x5E, 0x4E, 0x75, 0x8A, 0x41, 0x64, 0x00, 0x4E, 0x56, 0xFF, 0xFA, 0x01, 0x08, 0x2E, 0x2E, 0x00, 0xB6, 0xD0, 0x68, 0x3E, 0x80, 0x2F, 0x0C, 0xA9, 0xFE, 0x64, 0x53, 0x69, 0x7A]);
const sameBytes = (a, b, n) => { for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false; return true; };

class Crypt {
  constructor(key, v, stm, str) { this.key = key; this.v = v; this.stm = stm; this.str = str; }
  // "rc4-128", "aes-128", "aes-256": what the file used, for the report.
  get kind() { const m = this.stm !== 'None' ? this.stm : this.str; return `${m === 'V2' ? 'rc4' : 'aes'}-${m === 'AESV3' ? 256 : this.key.length * 8}`; }
  bytes(data, n, g, method) {
    if (method === 'None' || !data.length) return data;
    if (method === 'AESV3') return aesDecrypt(this.key, data);
    const aes = method === 'AESV2';
    const k = md5(concat(this.key, [n & 255, (n >> 8) & 255, (n >> 16) & 255, g & 255, (g >> 8) & 255], aes ? [0x73, 0x41, 0x6C, 0x54] : [])).subarray(0, Math.min(this.key.length + 5, 16));
    return aes ? aesDecrypt(k, data) : rc4(k, data);
  }
  // The strings of an object read from the file (those in object streams are not encrypted again).
  async strings(v, n, g, depth = 0) {
    if (this.str === 'None' || depth > 40) return v;
    if (v instanceof Uint8Array) return this.bytes(v, n, g, this.str);
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) if (typeof v[i] === 'object' && v[i]) v[i] = await this.strings(v[i], n, g, depth + 1); } else if (isDict(v)) { for (const [k, x] of v) if (typeof x === 'object' && x) v.set(k, await this.strings(x, n, g, depth + 1)); } else if (v instanceof Stream) await this.strings(v.dict, n, g, depth + 1);
    return v;
  }
}

async function openCrypt(doc) {
  const enc = await doc.get(doc.trailer.get('Encrypt'));
  if (!isDict(enc)) return null;
  const needs = () => new PdfError('ENCRYPTED', 'This PDF needs a password to open, so its text cannot be read.');
  if (nameOf(enc.get('Filter')) !== 'Standard') throw new PdfError('ENCRYPTED', 'This PDF is encrypted with a certificate or a custom scheme, so its text cannot be read.');
  const v = int(enc.get('V')), r = int(enc.get('R'));
  const O = enc.get('O'), U = enc.get('U');
  if (!(O instanceof Uint8Array) || !(U instanceof Uint8Array)) throw damaged('encryption dictionary');
  // Which cipher streams and strings use: named crypt filters from version 4 on.
  const cf = await doc.get(enc.get('CF'));
  const method = async (key) => {
    const name = nameOf(enc.get(key));
    if (!name || name === 'Identity') return 'None';
    const f = isDict(cf) ? await doc.get(cf.get(name)) : null;
    const m = isDict(f) ? nameOf(f.get('CFM')) : null;
    return m === 'AESV2' || m === 'AESV3' || m === 'V2' ? m : 'None';
  };
  if (v === 5 && (r === 5 || r === 6)) {
    const UE = enc.get('UE');
    if (U.length < 48 || !(UE instanceof Uint8Array) || UE.length < 32) throw damaged('encryption dictionary');
    const none = new Uint8Array(0), vs = U.subarray(32, 40), ks = U.subarray(40, 48);
    const check = r === 5 ? await sha('SHA-256', vs) : await hash2B(none, vs, none);
    if (!sameBytes(check, U, 32)) throw needs();
    const mid = r === 5 ? await sha('SHA-256', ks) : await hash2B(none, ks, none);
    return new Crypt(await aesWhole(mid, new Uint8Array(16), UE.subarray(0, 32)), 5, 'AESV3', 'AESV3');
  }
  if (!(v >= 1 && v <= 4) || !(r >= 2 && r <= 4)) throw new PdfError('ENCRYPTED', `This PDF uses an encryption version (V ${v}, R ${r}) that cannot be read here.`);
  const idArr = await doc.get(doc.trailer.get('ID'));
  const id = Array.isArray(idArr) && idArr[0] instanceof Uint8Array ? idArr[0] : new Uint8Array(0);
  const p = int(enc.get('P'));
  const n = r === 2 ? 5 : Math.min(16, Math.max(5, int(enc.get('Length'), 40) >> 3));
  let key = md5(concat(PAD, O.subarray(0, 32), [p & 255, (p >> 8) & 255, (p >> 16) & 255, (p >> 24) & 255], id, r >= 4 && enc.get('EncryptMetadata') === false ? [255, 255, 255, 255] : []));
  if (r >= 3) for (let i = 0; i < 50; i++) key = md5(key.subarray(0, n));
  key = key.slice(0, n);
  // Is the empty password the user password?
  if (r === 2) { if (!sameBytes(rc4(key, PAD), U, 32)) throw needs(); } else {
    let x = rc4(key, md5(concat(PAD, id)));
    for (let i = 1; i <= 19; i++) x = rc4(key.map((b) => b ^ i), x);
    if (!sameBytes(x, U, 16)) throw needs();
  }
  return v === 4 ? new Crypt(key, v, await method('StmF'), await method('StrF')) : new Crypt(key, v, 'V2', 'V2');
}

// ── The document: cross-references and objects ──
class Doc {
  constructor(buf, signal) {
    this.buf = buf; this.signal = signal;
    this.xref = new Map();    // object number → { off, gen } | { stm, idx } | null (freed)
    this.trailer = new Map();
    this.objs = new Map();    // object number → promise of its value
    this.objStms = new Map(); // object-stream number → { data, first, index }
    this.fonts = new Map();
    this.res = new WeakMap();
    this.crypt = null;
    this.rebuilt = false;
    this.notes = new Set();
  }

  async open() {
    const b = this.buf;
    const head = find(b, '%PDF-', 0, Math.min(b.length, 1024));
    if (head < 0) throw new PdfError('NOT_PDF', 'This file is not a PDF (it has no %PDF- header).');
    this.version = (latin1(b, head + 5, head + 8).match(/^\d\.\d/) || [''])[0];
    try { await this.readXref(); } catch (e) { if (isAbort(e)) throw e; this.scan(); }
    if (!this.trailer.has('Root') && !this.rebuilt) this.scan();
    this.crypt = await openCrypt(this);
    this.opened = true; // from here a rescan can decode object streams (the key is known)
    if (this.rebuilt) await this.scanObjStms();
    this.root = await this.get(this.trailer.get('Root'));
    if (!isDict(this.root) && !this.rebuilt) { this.scan(); await this.scanObjStms(); this.root = await this.get(this.trailer.get('Root')); }
    if (!isDict(this.root)) this.root = await this.findCatalog();
    if (!isDict(this.root)) throw damaged('no document catalog');
    await this.listPages();
  }

  // Newest section first: an entry seen once is not replaced by an older one.
  async readXref() {
    const b = this.buf;
    const sx = findLast(b, 'startxref');
    if (sx < 0) throw damaged('no startxref');
    let off = new Lexer(b, sx + 9).token(), first = true;
    const seen = new Set();
    while (Number.isInteger(off) && off >= 0 && off < b.length && !seen.has(off) && seen.size < 1024) {
      seen.add(off);
      const t = await this.xrefSection(off);
      if (first) { this.trailer = t; first = false; } else for (const k of ['Root', 'Info', 'Encrypt', 'ID']) if (!this.trailer.has(k) && t.has(k)) this.trailer.set(k, t.get(k));
      const stm = t.get('XRefStm'); // a hybrid file: this table's stream comes before the older sections
      if (Number.isInteger(stm) && !seen.has(stm)) { seen.add(stm); try { await this.xrefSection(stm); } catch (e) { if (isAbort(e)) throw e; } }
      off = t.get('Prev');
    }
    if (first) throw damaged('no cross-reference section');
  }

  async xrefSection(off) {
    const lx = new Lexer(this.buf, off);
    let t = lx.token();
    if (t instanceof Cmd && t.cmd === 'xref') {
      for (;;) {
        t = lx.token();
        if (t instanceof Cmd && t.cmd === 'trailer') {
          const d = lx.obj();
          if (!isDict(d)) throw damaged('trailer');
          return d;
        }
        const n = lx.token();
        if (!Number.isInteger(t) || !Number.isInteger(n) || n > 10_000_000) throw damaged('cross-reference table');
        for (let i = 0; i < n; i++) {
          const o = lx.token(), g = lx.token(), k = lx.token();
          if (!(k instanceof Cmd) || !Number.isInteger(o)) throw damaged('cross-reference table');
          if (!this.xref.has(t + i)) this.xref.set(t + i, k.cmd === 'n' ? { off: o, gen: int(g) } : null);
        }
      }
    }
    // A cross-reference stream: "12 0 obj << /Type /XRef … >> stream".
    lx.token();
    const kw = lx.token();
    if (!Number.isInteger(t) || !(kw instanceof Cmd) || kw.cmd !== 'obj') throw damaged('cross-reference offset');
    const dict = lx.obj();
    const s = isDict(dict) ? this.streamAfter(lx, dict, dict.get('Length')) : null;
    if (!s || !Array.isArray(dict.get('W'))) throw damaged('cross-reference stream');
    const data = await this.data(s);
    const [w0, w1, w2] = dict.get('W').map((x) => int(x));
    const width = w0 + w1 + w2;
    if (width <= 0 || width > 24) throw damaged('cross-reference stream');
    const index = Array.isArray(dict.get('Index')) ? dict.get('Index') : [0, int(dict.get('Size'))];
    const field = (p, w) => { let v = 0; for (let k = 0; k < w; k++) v = v * 256 + data[p + k]; return v; };
    let p = 0;
    for (let k = 0; k + 1 < index.length; k += 2) {
      for (let i = 0; i < int(index[k + 1]) && p + width <= data.length; i++, p += width) {
        const n = int(index[k]) + i, type = w0 ? field(p, w0) : 1, f2 = field(p + w0, w1), f3 = field(p + w0 + w1, w2);
        if (this.xref.has(n)) continue;
        this.xref.set(n, type === 1 ? { off: f2, gen: f3 } : type === 2 ? { stm: f2, idx: f3 } : null);
      }
    }
    return dict;
  }

  // After a dictionary: its stream, when "stream" follows. A stated length that
  // does not end on "endstream" is not believed.
  streamAfter(lx, dict, len) {
    const b = this.buf, save = lx.p, t = lx.token();
    if (!(t instanceof Cmd) || t.cmd !== 'stream') { lx.p = save; return null; }
    let p = lx.p;
    if (b[p] === 13) p++;
    if (b[p] === 10) p++;
    let end = -1;
    if (Number.isInteger(len) && len >= 0 && p + len <= b.length) {
      let q = p + len;
      while (q < b.length && q < p + len + 4 && CT[b[q]] === WS) q++;
      if (find(b, 'endstream', q, q + 9) === q) { end = p + len; lx.p = q + 9; }
    }
    if (end < 0) {
      let q = find(b, 'endstream', p);
      if (q < 0) q = find(b, 'endobj', p);
      if (q < 0) q = b.length;
      lx.p = Math.min(b.length, q + 9);
      end = q;
      if (end > p && b[end - 1] === 10) end--;
      if (end > p && b[end - 1] === 13) end--;
    }
    return new Stream(dict, p, end);
  }

  get(x) { return x instanceof Ref ? this.load(x.num) : x; }

  load(n) {
    let p = this.objs.get(n);
    if (!p) this.objs.set(n, p = this.read(n));
    return p;
  }

  async read(n) {
    const e = this.xref.get(n);
    if (!e) return null;
    try { return e.stm != null ? await this.inObjStm(e.stm, n, e.idx) : await this.at(e.off, n); } catch (err) {
      if (isAbort(err) || (err instanceof PdfError && err.code !== 'DAMAGED')) throw err;
      if (this.rebuilt) return null;
      // The table lied about this object: find every object by reading the file through.
      this.scan();
      if (this.opened) await this.scanObjStms();
      return this.read(n);
    }
  }

  async at(off, n) {
    const lx = new Lexer(this.buf, off);
    const a = lx.token(), g = lx.token(), kw = lx.token();
    if (a !== n || !(kw instanceof Cmd) || kw.cmd !== 'obj') throw damaged(`object ${n} is not where the table says`);
    let v = lx.obj();
    if (isDict(v)) {
      let len = v.get('Length');
      // A length kept in another object is read plainly, so two streams cannot wait on each other.
      if (len instanceof Ref) { const e = this.xref.get(len.num); len = e && e.off != null ? this.plainAt(e.off, len.num) : undefined; }
      const s = this.streamAfter(lx, v, len);
      if (s) { s.num = n; s.gen = int(g); v = s; }
    }
    return this.crypt ? this.crypt.strings(v, n, int(g)) : v;
  }
  plainAt(off, n) {
    const lx = new Lexer(this.buf, off);
    const a = lx.token();
    lx.token();
    const kw = lx.token();
    return a === n && kw instanceof Cmd && kw.cmd === 'obj' ? lx.obj() : undefined;
  }

  async inObjStm(stm, n, idx) {
    let os = this.objStms.get(stm);
    if (!os) {
      const e = this.xref.get(stm);
      const s = e && e.off != null ? await this.load(stm) : null;
      if (!(s instanceof Stream)) throw damaged(`object stream ${stm}`);
      const data = await this.data(s), count = int(s.dict.get('N')), lx = new Lexer(data, 0, data.length, false), index = [];
      for (let i = 0; i < count; i++) { const a = lx.token(), b = lx.token(); if (!Number.isInteger(a) || !Number.isInteger(b)) break; index.push(a, b); }
      os = { data, first: int(s.dict.get('First')), index };
      this.objStms.set(stm, os);
      if (this.objStms.size > 24) this.objStms.delete(this.objStms.keys().next().value);
    }
    let i = idx * 2;
    if (os.index[i] !== n) { i = -1; for (let k = 0; k < os.index.length; k += 2) if (os.index[k] === n) { i = k; break; } }
    if (i < 0) return null;
    return new Lexer(os.data, os.first + os.index[i + 1]).obj();
  }

  // A stream's bytes, decrypted and decoded. image: an image stream instead,
  // stopping at its image filter: { jpeg } for a JPEG (DCTDecode), { bits, black }
  // for a fax or JBIG2 bitmap (a byte per pixel, 1 = black, and the sample value
  // that stands for black), else the decoded samples; JPEG 2000 throws UNSUPPORTED.
  async data(s, cap = PDF_LIMITS.stream, { image = false } = {}) {
    aborted(this.signal);
    const dict = s.dict;
    let d = this.buf.subarray(s.start, s.end);
    let filters = await this.get(dict.get('Filter')), parms = await this.get(dict.get('DecodeParms'));
    filters = filters == null ? [] : Array.isArray(filters) ? filters : [filters];
    parms = parms == null ? [] : Array.isArray(parms) ? parms : [parms];
    const names = [];
    for (const f of filters) names.push(nameOf(await this.get(f)));
    if (this.crypt && s.num != null && nameOf(dict.get('Type')) !== 'XRef') {
      const own = names[0] === 'Crypt' ? await this.get(parms[0]) : null; // a stream with a crypt filter of its own
      if (names[0] !== 'Crypt' || (isDict(own) && nameOf(own.get('Name')) && nameOf(own.get('Name')) !== 'Identity')) d = await this.crypt.bytes(d, s.num, s.gen, this.crypt.stm);
    }
    for (let i = 0; i < names.length; i++) {
      const p = await this.get(parms[i]);
      switch (names[i]) {
        case 'FlateDecode': case 'Fl': d = unpredict(await inflate(d, cap), p); break;
        case 'LZWDecode': case 'LZW': d = unpredict(lzw(d, isDict(p) ? int(p.get('EarlyChange'), 1) : 1, cap), p); break;
        case 'ASCII85Decode': case 'A85': d = ascii85(d); break;
        case 'ASCIIHexDecode': case 'AHx': d = asciiHex(d); break;
        case 'RunLengthDecode': case 'RL': d = runLength(d); break;
        case 'Crypt': break;
        case 'DCTDecode': case 'DCT': if (image) return { jpeg: d }; // falls through
        case 'CCITTFaxDecode': case 'CCF': case 'JBIG2Decode':
          if (image) return this.bitmap(d, names[i], p, dict); // falls through
        default: throw new PdfError('UNSUPPORTED', image ? `the page image uses ${names[i]}, which can't be decoded here` : `A stream uses the ${names[i]} filter, which holds an image, not text.`);
      }
    }
    return image ? { samples: d } : d;
  }
  async bitmap(d, filter, p, dict) {
    const parm = async (k) => (isDict(p) ? this.get(p.get(k)) : undefined);
    try {
      if (filter === 'JBIG2Decode') {
        const shared = await parm('JBIG2Globals');
        return { bits: decodeJbig2(d, shared instanceof Stream ? await this.data(shared) : null), black: 0 };
      }
      const rows = int(await this.get(dict.get('Height') ?? dict.get('H'))) || int(await parm('Rows'));
      const bits = decodeFax(d, { k: int(await parm('K')), columns: int(await parm('Columns'), 1728), rows, byteAlign: (await parm('EncodedByteAlign')) === true });
      return { bits, black: (await parm('BlackIs1')) === true ? 1 : 0 };
    } catch (e) {
      if (e instanceof BitmapError) throw new PdfError('UNSUPPORTED', `the page image can't be decoded: ${e.message}`);
      throw e;
    }
  }

  // Every "n g obj" in the file, later ones over earlier ones: what a reader
  // does when the cross-reference table cannot be trusted.
  scan() {
    this.rebuilt = true;
    this.notes.add('xref');
    this.xref = new Map(); this.objs = new Map(); this.objStms = new Map();
    this.stmList = [];
    const b = this.buf, n = b.length, trailer = new Map();
    const digitsBack = (p) => { let q = p; while (q >= 0 && b[q] >= 48 && b[q] <= 57) q--; return q; };
    for (let i = find(b, 'obj'); i >= 0; i = find(b, 'obj', i + 3)) {
      if (i + 3 < n && !CT[b[i + 3]]) continue;
      let p = i - 1;
      if (p < 0 || CT[b[p]] !== WS) continue;
      while (p >= 0 && CT[b[p]] === WS) p--;
      let e = p;
      p = digitsBack(p);
      if (p === e || e - p > 5) continue;
      const gen = +latin1(b, p + 1, e + 1);
      if (p < 0 || CT[b[p]] !== WS) continue;
      while (p >= 0 && CT[b[p]] === WS) p--;
      e = p;
      p = digitsBack(p);
      if (p === e || e - p > 10 || (p >= 0 && !CT[b[p]])) continue;
      const id = +latin1(b, p + 1, e + 1);
      this.xref.set(id, { off: p + 1, gen, at: p + 1 });
      const lx = new Lexer(b, i + 3);
      const v = lx.obj();
      if (!isDict(v)) continue;
      const type = nameOf(v.get('Type'));
      const s = this.streamAfter(lx, v, v.get('Length'));
      if (s) {
        if (type === 'ObjStm') this.stmList.push(id);
        if (type === 'XRef') for (const k of ['Root', 'Info', 'Encrypt', 'ID']) if (v.has(k)) trailer.set(k, v.get(k));
        i = Math.max(i, s.end - 3); // nothing inside a stream's data is an object
      } else if (type === 'Catalog') this.catalog = new Ref(id, gen);
    }
    for (let i = find(b, 'trailer'); i >= 0; i = find(b, 'trailer', i + 7)) {
      const d = new Lexer(b, i + 7).obj();
      if (isDict(d) && d.has('Root')) for (const k of ['Root', 'Info', 'Encrypt', 'ID']) if (d.has(k)) trailer.set(k, d.get(k));
    }
    if (!trailer.has('Root') && this.catalog) trailer.set('Root', this.catalog);
    this.trailer = trailer;
  }
  // …and the objects kept inside object streams, unless the file defines them again further on.
  async scanObjStms() {
    for (const id of this.stmList || []) {
      const e = this.xref.get(id);
      try {
        const s = await this.load(id);
        if (!(s instanceof Stream)) continue;
        const data = await this.data(s), count = int(s.dict.get('N')), lx = new Lexer(data, 0, data.length, false);
        for (let i = 0; i < count; i++) {
          const a = lx.token();
          lx.token();
          if (!Number.isInteger(a)) break;
          const cur = this.xref.get(a);
          if (!cur || (cur.at ?? -1) < e.at) this.xref.set(a, { stm: id, idx: i, at: e.at });
        }
      } catch (err) { if (isAbort(err) || err.code === 'ENCRYPTED') throw err; }
    }
    this.stmList = [];
  }
  async findCatalog() {
    for (const [n, e] of this.xref) {
      if (!e || e.stm == null) continue;
      const v = await this.load(n);
      if (isDict(v) && nameOf(v.get('Type')) === 'Catalog') return v;
    }
    return null;
  }

  // The pages in order, each with what it inherits from the tree above it.
  async listPages() {
    const out = [], seen = new Set();
    const walk = async (ref, inh, depth) => {
      const node = await this.get(ref);
      if (!isDict(node) || seen.has(node) || depth > 200 || out.length >= PDF_LIMITS.pages) return;
      seen.add(node);
      const here = { res: node.get('Resources') ?? inh.res, box: node.get('MediaBox') ?? inh.box, rot: node.get('Rotate') ?? inh.rot };
      const kids = await this.get(node.get('Kids'));
      if (Array.isArray(kids) && nameOf(node.get('Type')) !== 'Page') { for (const k of kids) await walk(k, here, depth + 1); } else if (node.has('Contents') || nameOf(node.get('Type')) === 'Page') out.push({ dict: node, ...here });
    };
    await walk(this.root.get('Pages'), {}, 0);
    if (!out.length) {
      // A broken tree: any page object in the file, in number order.
      this.notes.add('pages');
      for (const n of [...this.xref.keys()].sort((a, b) => a - b)) {
        if (out.length >= PDF_LIMITS.pages) break;
        const v = await this.load(n).catch((e) => { if (isAbort(e)) throw e; return null; });
        if (isDict(v) && nameOf(v.get('Type')) === 'Page') out.push({ dict: v, res: v.get('Resources'), box: v.get('MediaBox'), rot: v.get('Rotate') });
      }
    }
    this.pages = out;
  }
}

// ── Text of strings outside content streams (title, /ActualText, field values) ──
const PDFDOC_HI = '•†‡…—–ƒ⁄‹›−‰„“”‘’‚™ﬁﬂŁŒŠŸŽıłœšž';
function textString(b) {
  if (!(b instanceof Uint8Array)) return '';
  let s = '';
  if (b[0] === 0xFE && b[1] === 0xFF) { for (let i = 2; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]); } else if (b[0] === 0xFF && b[1] === 0xFE) { for (let i = 2; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i + 1] << 8) | b[i]); } else if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) s = new TextDecoder().decode(b.subarray(3));
  else for (let i = 0; i < b.length; i++) { const c = b[i]; s += c >= 0x80 && c <= 0x9E ? PDFDOC_HI[c - 0x80] : c === 0xA0 ? '€' : String.fromCharCode(c); }
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u001B]/g, '');
}

// ── Fonts: character code → text ──
const row = (from, chars) => { const a = new Array(256); [...chars].forEach((c, i) => { if (c !== '\u0000') a[from + i] = c; }); return a; };
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const WIN = row(32, ASCII);
[...'€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ'].forEach((c, i) => { if (c !== '\u0000') WIN[128 + i] = c; });
for (let c = 160; c < 256; c++) WIN[c] = String.fromCharCode(c);
const MAC = row(32, ASCII);
[...'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\u0000ÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ'].forEach((c, i) => { if (c !== '\u0000') MAC[128 + i] = c; });
const STD = row(32, ASCII);
STD[39] = '’'; STD[96] = '‘';
[...'¡¢£⁄¥ƒ§¤\'“«‹›ﬁﬂ\u0000–†‡·\u0000¶•‚„”»…‰\u0000¿\u0000`´ˆ˜¯˘˙¨\u0000˚¸\u0000˝˛ˇ—'].forEach((c, i) => { if (c !== '\u0000') STD[161 + i] = c; });
Object.assign(STD, { 225: 'Æ', 227: 'ª', 232: 'Ł', 233: 'Ø', 234: 'Œ', 235: 'º', 241: 'æ', 245: 'ı', 248: 'ł', 249: 'ø', 250: 'œ', 251: 'ß' });
const SYMBOL = row(32, ' !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼');
[...'€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…|—↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑'].forEach((c, i) => { SYMBOL[160 + i] = c; });
SYMBOL[241] = '〉'; SYMBOL[242] = '∫';
const DINGBAT_ODD = { 0x25: 0x260E, 0x2A: 0x261B, 0x2B: 0x261E, 0x48: 0x2605, 0x6C: 0x25CF, 0x6E: 0x25A0, 0x73: 0x25B2, 0x74: 0x25BC, 0x75: 0x25C6, 0x77: 0x25D7, 0xA8: 0x2663, 0xA9: 0x2666, 0xAA: 0x2665, 0xAB: 0x2660, 0xD5: 0x2192, 0xD6: 0x2194, 0xD7: 0x2195 };
const DINGBATS = new Array(256);
DINGBATS[32] = ' ';
for (let c = 0x21; c < 0xFF; c++) {
  const u = DINGBAT_ODD[c] || (c < 0x7F ? 0x2700 + c - 0x20 : c >= 0xA1 && c <= 0xA7 ? 0x2761 + c - 0xA1 : c >= 0xAC && c <= 0xB5 ? 0x2460 + c - 0xAC : c >= 0xB6 && c <= 0xD4 ? 0x2776 + c - 0xB6 : c >= 0xD8 && c !== 0xF0 ? 0x2798 + c - 0xD8 : 0);
  if (u) DINGBATS[c] = String.fromCharCode(u);
}

// Glyph names → text. The names every Latin, Greek and TeX font uses are listed;
// accented letters ("Aacute"), "uniXXXX", ligatures ("f_i") and size variants
// ("summationdisplay") are worked out.
const GLYPHS = new Map();
{
  const pairs = `exclam ! quotedbl " numbersign # dollar $ percent % ampersand & quotesingle ' parenleft ( parenright ) asterisk * plus + comma , hyphen - period . slash / zero 0 one 1 two 2 three 3 four 4 five 5 six 6 seven 7 eight 8 nine 9 colon : semicolon ; less < equal = greater > question ? at @ bracketleft [ backslash \\ bracketright ] asciicircum ^ underscore _ grave \` braceleft { bar | braceright } asciitilde ~ exclamdown ¡ cent ¢ sterling £ currency ¤ yen ¥ brokenbar ¦ section § dieresis ¨ copyright © ordfeminine ª guillemotleft « logicalnot ¬ registered ® macron ¯ degree ° plusminus ± twosuperior ² threesuperior ³ acute ´ mu µ paragraph ¶ periodcentered · cedilla ¸ onesuperior ¹ ordmasculine º guillemotright » onequarter ¼ onehalf ½ threequarters ¾ questiondown ¿ multiply × divide ÷ Eth Ð eth ð Thorn Þ thorn þ germandbls ß AE Æ ae æ Oslash Ø oslash ø OE Œ oe œ Lslash Ł lslash ł dotlessi ı dotlessj ȷ florin ƒ fraction ⁄ circumflex ˆ tilde ˜ breve ˘ dotaccent ˙ ring ˚ ogonek ˛ hungarumlaut ˝ caron ˇ endash – emdash — quoteleft ‘ quoteright ’ quotesinglbase ‚ quotedblleft “ quotedblright ” quotedblbase „ dagger † daggerdbl ‡ bullet • ellipsis … perthousand ‰ guilsinglleft ‹ guilsinglright › Euro € trademark ™ minus − fi fi fl fl ff ff ffi ffi ffl ffl Dcroat Đ dcroat đ Hbar Ħ hbar ħ Tbar Ŧ tbar ŧ Eng Ŋ eng ŋ kgreenlandic ĸ longs ſ IJ Ĳ ij ĳ napostrophe ŉ Ldot Ŀ ldot ŀ Idotaccent İ Idot İ quotereversed ‛ figuredash ‒ horizontalbar ― afii00208 ― afii61352 № numero № dblverticalbar ‖ underscoredbl ‗ onedotenleader ․ twodotenleader ‥ exclamdbl ‼ lira ₤ peseta ₧ franc ₣ dong ₫ won ₩ sheqel ₪ estimated ℮ oneeighth ⅛ threeeighths ⅜ fiveeighths ⅝ seveneighths ⅞ onethird ⅓ twothirds ⅔ zerosuperior ⁰ foursuperior ⁴ fivesuperior ⁵ sixsuperior ⁶ sevensuperior ⁷ eightsuperior ⁸ ninesuperior ⁹ nsuperior ⁿ zeroinferior ₀ oneinferior ₁ twoinferior ₂ threeinferior ₃ fourinferior ₄ fiveinferior ₅ sixinferior ₆ seveninferior ₇ eightinferior ₈ nineinferior ₉ Alpha Α Beta Β Gamma Γ Delta Δ Deltagreek Δ Epsilon Ε Zeta Ζ Eta Η Theta Θ Iota Ι Kappa Κ Lambda Λ Mu Μ Nu Ν Xi Ξ Omicron Ο Pi Π Rho Ρ Sigma Σ Tau Τ Upsilon Υ Upsilon1 ϒ Phi Φ Chi Χ Psi Ψ Omega Ω Omegagreek Ω alpha α beta β gamma γ delta δ epsilon ε epsilon1 ϵ zeta ζ eta η theta θ theta1 ϑ iota ι kappa κ lambda λ mugreek μ nu ν xi ξ omicron ο pi π pi1 ϖ omega1 ϖ rho ρ rho1 ϱ sigma σ sigma1 ς sigmafinal ς tau τ upsilon υ phi φ phi1 ϕ chi χ psi ψ omega ω tonos ΄ dieresistonos ΅ Alphatonos Ά Epsilontonos Έ Etatonos Ή Iotatonos Ί Omicrontonos Ό Upsilontonos Ύ Omegatonos Ώ alphatonos ά epsilontonos έ etatonos ή iotatonos ί omicrontonos ό upsilontonos ύ omegatonos ώ Iotadieresis Ϊ Upsilondieresis Ϋ iotadieresis ϊ upsilondieresis ϋ iotadieresistonos ΐ upsilondieresistonos ΰ anoteleia · summation ∑ product ∏ integral ∫ radical √ infinity ∞ partialdiff ∂ approxequal ≈ notequal ≠ lessequal ≤ greaterequal ≥ lozenge ◊ element ∈ notelement ∉ owner ∋ suchthat ∋ emptyset ∅ intersection ∩ union ∪ propersubset ⊂ propersuperset ⊃ notsubset ⊄ reflexsubset ⊆ reflexsuperset ⊇ logicaland ∧ logicalor ∨ universal ∀ existential ∃ gradient ∇ nabla ∇ proportional ∝ equivalence ≡ congruent ≅ similar ∼ therefore ∴ perpendicular ⊥ angle ∠ arrowleft ← arrowup ↑ arrowright → arrowdown ↓ arrowboth ↔ arrowupdn ↕ arrowbothv ↕ arrowdblleft ⇐ arrowdblright ⇒ arrowdblboth ⇔ arrowdblup ⇑ arrowdbldown ⇓ arrowdblbothv ⇕ arrownortheast ↗ arrowsoutheast ↘ arrownorthwest ↖ arrowsouthwest ↙ mapsto ↦ carriagereturn ↵ circleplus ⊕ circleminus ⊖ circlemultiply ⊗ circledivide ⊘ circledot ⊙ circlecopyrt ◯ openbullet ◦ dotmath ⋅ asteriskmath ∗ diamondmath ⋄ minusplus ∓ equivasymptotic ≍ precedesequal ⪯ followsequal ⪰ lessmuch ≪ greatermuch ≫ precedes ≺ follows ≻ similarequal ≃ prime ′ minute ′ second ″ triangle △ triangleinv ▽ negationslash / latticetop ⊤ aleph ℵ Ifraktur ℑ Rfraktur ℜ Ifractur ℑ Rfractur ℜ weierstrass ℘ unionmulti ⊎ turnstileleft ⊢ turnstileright ⊣ floorleft ⌊ floorright ⌋ ceilingleft ⌈ ceilingright ⌉ angbracketleft ⟨ angbracketright ⟩ angleleft ⟨ angleright ⟩ bardbl ‖ wreathproduct ≀ coproduct ∐ unionsq ⊔ intersectionsq ⊓ subsetsqequal ⊑ supersetsqequal ⊒ contintegral ∮ lscript ℓ star ⋆ triangleright ▷ triangleleft ◁ flat ♭ natural ♮ sharp ♯ heart ♥ diamond ♦ club ♣ spade ♠ musicalnote ♪ musicalnotedbl ♫ female ♀ male ♂ sun ☼ smileface ☺ invsmileface ☻ house ⌂ filledbox ■ H22073 □ H18533 ● H18543 ▪ H18551 ▫ filledrect ▬ triagup ▲ triagdn ▼ triagrt ► triaglf ◄ circle ○ invbullet ◘ invcircle ◙ openbox □ block █ ltshade ░ shade ▒ dkshade ▓ checkmark ✓ visiblespace ␣ periodinferior . commainferior , hyphensuperior - asuperior a bsuperior b dsuperior d esuperior e isuperior i lsuperior l msuperior m osuperior o rsuperior r ssuperior s tsuperior t dollaroldstyle $ centoldstyle ¢ ampersandsmall & slashbig / backslashbig \\`.split(/\s+/);
  for (let i = 0; i + 1 < pairs.length; i += 2) GLYPHS.set(pairs[i], pairs[i + 1]);
  for (const [k, v] of [['space', ' '], ['nbspace', ' '], ['nonbreakingspace', ' '], ['sfthyphen', '-'], ['softhyphen', '-'], ['suppress', ''], ['.notdef', undefined], ['mu1', 'µ']]) GLYPHS.set(k, v);
}
const ACCENT = { grave: 0x300, acute: 0x301, circumflex: 0x302, tilde: 0x303, macron: 0x304, breve: 0x306, dotaccent: 0x307, dieresis: 0x308, ring: 0x30A, hungarumlaut: 0x30B, caron: 0x30C, cedilla: 0x327, ogonek: 0x328, commaaccent: 0x326, dotbelow: 0x323, hookabove: 0x309, dblgrave: 0x30F };
const DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
function glyphChar(name, depth = 0) {
  if (GLYPHS.has(name)) return GLYPHS.get(name);
  if (name.length === 1) return name;
  if (depth > 3) return undefined;
  let m;
  if ((m = /^uni((?:[0-9A-F]{4})+)$/.exec(name))) return m[1].match(/.{4}/g).map((h) => String.fromCharCode(parseInt(h, 16))).join('');
  if ((m = /^u([0-9A-F]{4,6})$/.exec(name)) && parseInt(m[1], 16) <= 0x10FFFF) return String.fromCodePoint(parseInt(m[1], 16));
  const dot = name.indexOf('.');
  if (dot > 0) return glyphChar(name.slice(0, dot), depth + 1);
  if (name.includes('_')) { const parts = name.split('_').map((p) => glyphChar(p, depth + 1)); return parts.every((p) => p !== undefined) ? parts.join('') : undefined; }
  if ((m = /^(dotlessi|[A-Za-z]|AE|ae|OE|oe)(grave|acute|circumflex|tilde|macron|breve|dotaccent|dieresis|ring|hungarumlaut|caron|cedilla|ogonek|commaaccent|dotbelow|hookabove|dblgrave)$/.exec(name))) {
    const base = m[1] === 'dotlessi' ? 'i' : GLYPHS.get(m[1]) || m[1];
    const mark = m[2] === 'commaaccent' && /[GKLNRgklnr]/.test(base) ? 0x327 : ACCENT[m[2]];
    const c = (base + String.fromCharCode(mark)).normalize('NFC');
    return c.length === 1 ? c : base;
  }
  // Cyrillic and Hebrew by their old "afii" numbers.
  if ((m = /^afii(\d{5})$/.exec(name))) {
    const n = +m[1];
    const cyr = (k, first, yo) => String.fromCharCode(k < 6 ? first + k : k === 6 ? yo : first + k - 1);
    if (n >= 10017 && n <= 10049) return cyr(n - 10017, 0x410, 0x401);
    if (n >= 10065 && n <= 10097) return cyr(n - 10065, 0x430, 0x451);
    if (n >= 57664 && n <= 57690) return String.fromCharCode(0x5D0 + n - 57664);
    return undefined;
  }
  // TeX's sizes of one symbol, and the pieces tall delimiters are built from.
  if ((m = /^(.{3,}?)(?:big|Big|bigg|Bigg|text|display|wide|wider|widest)\d?$/.exec(name))) return glyphChar(m[1], depth + 1);
  if (/^(?:paren|bracket|brace|floor|ceiling|angbracket|arrow|integral|radical)\w*(?:tp|bt|ex|mid|vertex)$/.test(name)) return '';
  if ((m = /^([A-Z])small$/.exec(name))) return m[1].toLowerCase();
  if ((m = /^([a-z]+?)(?:oldstyle|inferior|superior|numerator|denominator|taboldstyle|lining|fitted)$/.exec(name)) && DIGIT_WORDS.includes(m[1])) return String(DIGIT_WORDS.indexOf(m[1]));
  return undefined;
}

// Widths of the base 14 fonts for files that leave them out (Helvetica for
// sans-serif and unknown fonts, Times for serif, a fixed 600 for Courier).
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const TIMES = [250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444, 921, 722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611, 333, 278, 333, 469, 500, 333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541];

const bytesNum = (b) => { let v = 0; for (let i = 0; i < b.length; i++) v = v * 256 + b[i]; return v; };
const utf16 = (b) => { if (b.length === 1) return String.fromCharCode(b[0]); let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]); return s; };

// A ToUnicode (or encoding) CMap: codes → text, and how many bytes a code takes.
export function parseCMap(data) {
  const lx = new Lexer(data, 0, data.length, false);
  const chars = new Map(), ranges = [], spaces = [], ops = [];
  let size = 0;
  const dst = (d) => (d instanceof Uint8Array ? utf16(d) : d instanceof Name ? glyphChar(d.name) : typeof d === 'number' ? String.fromCharCode(d) : undefined);
  const set = (code, s) => { if (s !== undefined && s !== '' && s !== '\u0000' && size < 400000) { chars.set(code, s); size++; } };
  for (;;) {
    const t = lx.obj();
    if (t === EOF) break;
    if (!(t instanceof Cmd)) { if (typeof t !== 'symbol' && ops.length < 800) ops.push(t); continue; }
    if (t.cmd === 'endcodespacerange') {
      for (let i = 0; i + 1 < ops.length; i += 2) if (ops[i] instanceof Uint8Array && ops[i + 1] instanceof Uint8Array) spaces.push({ len: ops[i].length, lo: bytesNum(ops[i]), hi: bytesNum(ops[i + 1]) });
    } else if (t.cmd === 'endbfchar') {
      for (let i = 0; i + 1 < ops.length; i += 2) if (ops[i] instanceof Uint8Array) set(bytesNum(ops[i]), dst(ops[i + 1]));
    } else if (t.cmd === 'endbfrange') {
      for (let i = 0; i + 2 < ops.length; i += 3) {
        if (!(ops[i] instanceof Uint8Array) || !(ops[i + 1] instanceof Uint8Array)) continue;
        const lo = bytesNum(ops[i]), hi = bytesNum(ops[i + 1]), d = ops[i + 2];
        if (hi < lo) continue;
        if (Array.isArray(d)) { for (let k = 0; k < d.length && lo + k <= hi; k++) set(lo + k, dst(d[k])); continue; }
        const base = dst(d);
        if (!base) continue;
        // The last code unit counts up through the range.
        if (hi - lo > 512) { ranges.push({ lo, hi, base }); size++; continue; }
        const head = base.slice(0, -1), last = base.charCodeAt(base.length - 1);
        for (let k = 0; k <= hi - lo; k++) set(lo + k, head + String.fromCharCode((last + k) & 0xFFFF));
      }
    }
    ops.length = 0;
  }
  return {
    size, spaces,
    get(code) {
      const s = chars.get(code);
      if (s !== undefined) return s;
      for (const r of ranges) if (code >= r.lo && code <= r.hi) return r.base.slice(0, -1) + String.fromCharCode((r.base.charCodeAt(r.base.length - 1) + code - r.lo) & 0xFFFF);
      return undefined;
    },
  };
}

// An embedded Type 1 program lists its own encoding in clear text.
async function type1Encoding(doc, desc) {
  const ff = isDict(desc) ? await doc.get(desc.get('FontFile')) : null;
  if (!(ff instanceof Stream)) return null;
  let data;
  try { data = await doc.data(ff, 4 * 1024 * 1024); } catch (e) { if (isAbort(e)) throw e; return null; }
  const head = latin1(data, 0, Math.min(data.length, int(ff.dict.get('Length1'), 0) || 65536, 262144));
  const at = head.indexOf('/Encoding');
  if (at < 0) return null;
  if (/^\/Encoding\s+StandardEncoding\s+def/.test(head.slice(at, at + 60))) return STD.slice();
  const out = new Array(256), re = /dup\s+(\d+)\s*\/([^\s/{}()<>[\]%]+)\s+put/g;
  let any = false;
  re.lastIndex = at;
  for (let m; (m = re.exec(head));) { if (+m[1] < 256) { out[+m[1]] = glyphChar(m[2]); any = true; } }
  return any ? out : null;
}

// A TrueType font's own table, turned round: glyph → character. For Identity-H
// fonts that carry no ToUnicode map (the code is the glyph index).
async function truetypeGlyphs(doc, desc) {
  const ff = isDict(desc) ? await doc.get(desc.get('FontFile2')) : null;
  if (!(ff instanceof Stream)) return null;
  let d;
  try { d = await doc.data(ff, 24 * 1024 * 1024); } catch (e) { if (isAbort(e)) throw e; return null; }
  if (d.length < 12) return null;
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength), out = new Map();
  try {
    let cmap = -1;
    for (let i = 0, n = dv.getUint16(4); i < n; i++) if (dv.getUint32(12 + i * 16) === 0x636D6170) cmap = dv.getUint32(12 + i * 16 + 8);
    if (cmap < 0) return null;
    let best = -1, rank = -1;
    for (let i = 0, n = dv.getUint16(cmap + 2); i < n; i++) {
      const pid = dv.getUint16(cmap + 4 + i * 8), eid = dv.getUint16(cmap + 6 + i * 8), off = cmap + dv.getUint32(cmap + 8 + i * 8), fmt = dv.getUint16(off);
      const r = (fmt === 12 ? 4 : fmt === 4 ? 2 : -1) + (pid === 3 && (eid === 1 || eid === 10) ? 1 : pid === 0 ? 0 : -9);
      if (r > rank) { rank = r; best = off; }
    }
    if (best < 0) return null;
    const put = (gid, u) => { if (gid && !out.has(gid) && u >= 32 && u !== 0xFFFF) out.set(gid, String.fromCodePoint(u)); };
    if (dv.getUint16(best) === 12) {
      for (let i = 0, n = Math.min(dv.getUint32(best + 12), 20000); i < n; i++) {
        const a = dv.getUint32(best + 16 + i * 12), b = dv.getUint32(best + 20 + i * 12), g = dv.getUint32(best + 24 + i * 12);
        for (let c = a; c <= b && c - a < 70000; c++) put(g + c - a, c);
      }
    } else {
      const segs = dv.getUint16(best + 6) >> 1, ends = best + 14, starts = ends + segs * 2 + 2, deltas = starts + segs * 2, offs = deltas + segs * 2;
      for (let i = 0; i < segs; i++) {
        const a = dv.getUint16(starts + i * 2), b = dv.getUint16(ends + i * 2), delta = dv.getUint16(deltas + i * 2), ro = dv.getUint16(offs + i * 2);
        for (let c = a; c <= b && c !== 0xFFFF; c++) {
          let g;
          if (!ro) g = (c + delta) & 0xFFFF; else { g = dv.getUint16(offs + i * 2 + ro + (c - a) * 2); if (g) g = (g + delta) & 0xFFFF; }
          put(g, c);
        }
      }
    }
  } catch { return out.size ? out : null; }
  return out.size ? out : null;
}

async function makeFont(doc, fd) {
  const g = (k) => doc.get(fd.get(k));
  const sub = nameOf(await g('Subtype'));
  const base = (nameOf(await g('BaseFont')) || nameOf(await g('Name')) || '').replace(/^[A-Z]{6}\+/, '');
  const f = { name: base || sub || 'font', composite: sub === 'Type0', vertical: false, guess: false, none: false };
  let cmap = null;
  const tu = await g('ToUnicode');
  if (tu instanceof Stream) {
    try { cmap = parseCMap(await doc.data(tu)); if (!cmap.size) cmap = null; } catch (e) { if (isAbort(e)) throw e; }
  }
  if (f.composite) {
    const enc = await g('Encoding');
    const encName = nameOf(enc) || (enc instanceof Stream ? nameOf(enc.dict.get('CMapName')) : '') || '';
    const kids = await g('DescendantFonts');
    const desc = await doc.get(Array.isArray(kids) ? kids[0] : kids);
    const identity = /^Identity/.test(encName);
    f.vertical = /-V$/.test(encName) || (enc instanceof Stream && int(enc.dict.get('WMode')) === 1);
    // How many bytes one code takes: two, unless the encoding's code space or its family says otherwise.
    const wide = /UCS2|UTF16/.test(encName);
    let spaces = null;
    if (enc instanceof Stream) { try { spaces = parseCMap(await doc.data(enc)).spaces; } catch (e) { if (isAbort(e)) throw e; } } else if (!identity && !wide && cmap) spaces = cmap.spaces;
    if (spaces?.some((s) => s.len !== 2)) {
      const sp = spaces.slice().sort((a, b) => a.len - b.len);
      f.codeLen = (b0, bytes, i) => {
        for (const s of sp) {
          if (i + s.len > bytes.length) continue;
          let v = 0;
          for (let k = 0; k < s.len; k++) v = v * 256 + bytes[i + k];
          if (v >= s.lo && v <= s.hi) return s.len;
        }
        return sp[0].len;
      };
    } else if (!identity && !wide && /RKSJ/.test(encName)) f.codeLen = (b) => (b < 0x81 || (b >= 0xA0 && b <= 0xDF) ? 1 : 2);
    else if (!identity && !wide && /EUC|GBK|GB-|GBpc|KSC|B5|ETen|HKscs|UHC|CNS/.test(encName)) f.codeLen = (b) => (b < 0x80 ? 1 : 2);
    else f.codeLen = null;
    f.cmap = cmap;
    if (!cmap) {
      if (wide) f.direct = true;
      else {
        const gids = identity && isDict(desc) ? await truetypeGlyphs(doc, await doc.get(desc.get('FontDescriptor'))) : null;
        if (gids) { f.cmap = { get: (c) => gids.get(c) }; f.guess = true; } else f.none = true;
      }
    }
    // Widths by CID; only Identity encodings make the code the CID.
    f.dw = isDict(desc) ? num(await doc.get(desc.get('DW')), 1000) / 1000 : 1;
    f.cw = new Map();
    f.byCid = identity;
    const w = isDict(desc) ? await doc.get(desc.get('W')) : null;
    if (Array.isArray(w) && identity) {
      for (let i = 0; i < w.length;) {
        const a = await doc.get(w[i]), b = await doc.get(w[i + 1]);
        if (Array.isArray(b)) { for (let k = 0; k < b.length; k++) f.cw.set(a + k, num(await doc.get(b[k])) / 1000); i += 2; } else {
          const v = num(await doc.get(w[i + 2])) / 1000;
          for (let c = a; c <= b && c - a < 70000; c++) f.cw.set(c, v);
          i += 3;
        }
      }
    }
    return f;
  }

  // A one-byte font: an encoding table, changed by /Differences, with ToUnicode over it.
  const desc = await g('FontDescriptor');
  const flags = isDict(desc) ? int(await doc.get(desc.get('Flags'))) : 0;
  const symbolic = !!(flags & 4) && !(flags & 32);
  const enc = await g('Encoding');
  const baseName = nameOf(enc) || (isDict(enc) ? nameOf(await doc.get(enc.get('BaseEncoding'))) : null);
  let table = baseName === 'WinAnsiEncoding' ? WIN : baseName === 'MacRomanEncoding' ? MAC : baseName === 'StandardEncoding' ? STD : null;
  if (!table) {
    if (/^Symbol/i.test(base)) table = SYMBOL;
    else if (/Dingbats/i.test(base)) table = DINGBATS;
    else if (sub === 'Type3' || baseName === 'MacExpertEncoding') table = [];
    else {
      const own = !cmap && (!enc || symbolic) ? await type1Encoding(doc, desc) : null;
      table = own || (sub === 'TrueType' ? WIN : STD);
      // Codes of a symbolic font with nothing to say what they mean: a guess, checked on the page.
      if (!own && !cmap && !enc && (symbolic || sub === 'TrueType') && isDict(desc) && (desc.has('FontFile2') || desc.has('FontFile3') || desc.has('FontFile'))) f.guess = symbolic;
    }
  }
  const uni = table.slice(0, 256);
  uni.length = 256;
  const diffs = isDict(enc) ? await doc.get(enc.get('Differences')) : null;
  if (Array.isArray(diffs)) {
    let code = 0;
    for (const raw of diffs) {
      const d = raw instanceof Ref ? await doc.get(raw) : raw;
      if (typeof d === 'number') code = d | 0; else if (d instanceof Name && code >= 0 && code < 256) uni[code++] = glyphChar(d.name);
    }
  }
  if (cmap) for (let c = 0; c < 256; c++) { const s = cmap.get(c); if (s !== undefined) uni[c] = s; }
  f.uni = uni;

  const fm = await g('FontMatrix');
  const scale = sub === 'Type3' && Array.isArray(fm) && num(fm[0]) ? Math.abs(num(fm[0])) : 0.001;
  const first = int(await g('FirstChar')), widths = await g('Widths');
  const missing = isDict(desc) ? num(await doc.get(desc.get('MissingWidth'))) : 0;
  f.w = new Float32Array(256);
  if (Array.isArray(widths) && widths.length) {
    f.w.fill(missing * scale);
    for (let i = 0; i < widths.length && first + i < 256; i++) { const v = widths[i] instanceof Ref ? await doc.get(widths[i]) : widths[i]; if (first + i >= 0) f.w[first + i] = num(v) * scale; }
  } else if (/Courier|Mono/i.test(base)) f.w.fill(0.6);
  else {
    const t = /Times|Serif|Roman|Georgia|Garamond|Palatino/i.test(base) && !/Sans/i.test(base) ? TIMES : HELV;
    f.w.fill(t === TIMES ? 0.5 : 0.556);
    for (let i = 0; i < 95; i++) f.w[32 + i] = t[i] / 1000;
  }
  return f;
}

// ── Layout: pieces of text in drawing order, joined into lines ──
// Drawing order is reading order for nearly every writer, columns included, so
// it is kept; positions only decide what goes between two pieces (nothing, a
// space, a tab for a column gap, a line break, a blank line). A page whose
// pieces jump about is sorted top to bottom instead.
const SPACE_GAP = 0.15, TAB_GAP = 2, SAME_LINE = 0.45, BACK = 0.5, PARA_GAP = 1.8;
const SUPER_MAP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ' };
const SUB_MAP = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎', a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ' };
const scriptText = (s, map, prefix) => {
  const t = s.trim();
  if (!t) return '';
  if ([...t].every((ch) => map[ch])) return [...t].map((ch) => map[ch]).join('');
  return prefix + t;
};
class Layout {
  constructor() { this.frags = []; this.cur = null; this.lastText = ''; this.lastA = 0; this.lastC = 0; this.span = null; }

  // A run of text from (x0, y0) to (x1, y1), y growing down the page; (ux, uy)
  // is the direction of its baseline and h its font height.
  add(x0, y0, x1, y1, ux, uy, h, text) {
    const a0 = x0 * ux + y0 * uy, a1 = x1 * ux + y1 * uy, c = y0 * ux - x0 * uy;
    const d = uy === 0 && ux > 0 ? 0 : Math.round(Math.atan2(uy, ux) * 57.29578);
    const cur = this.cur, span = this.span;
    // A span with /ActualText says what its glyphs mean: the first run carries
    // that text, the rest only make the piece as wide as what was drawn.
    if (span) {
      if (span.used) { if (span.rest) span.rest.push([x0, y0, x1, y1, ux, uy, h, text]); else { span.rest = [[x0, y0, x1, y1, ux, uy, h, text]]; span.a1 = cur?.a1; } if (cur && cur.d === d && a1 > cur.a1 && Math.abs(c - cur.c) <= cur.h) cur.a1 = a1; return; }
      span.used = true;
      text = span.text;
      if (!text) return;
    } else if (text === this.lastText && Math.abs(a0 - this.lastA) < 0.08 * h && Math.abs(c - this.lastC) < 0.08 * h && text.trim()) return; // drawn twice a hair apart: a bold or shadow effect, not more text
    this.lastText = span ? '' : text; this.lastA = a0; this.lastC = c;
    // Adjacent smaller superscript/subscript (e.g. equation exponents like E = mc²):
    // join onto the baseline instead of splitting into a separate line.
    if (cur && cur.d === d && h > 0 && h < cur.h * 0.85 && text.trim()) {
      const gap = a0 - cur.a1;
      const dy = cur.c - c; // positive = raised above baseline (y grows down)
      if (gap >= -0.25 * cur.h && gap <= 0.6 * cur.h) {
        if (dy > 0.15 * cur.h && dy <= 0.85 * cur.h) {
          cur.text += scriptText(text, SUPER_MAP, '^');
          if (a1 > cur.a1) cur.a1 = a1;
          return;
        }
        if (dy < -0.15 * cur.h && dy >= -0.65 * cur.h) {
          cur.text += scriptText(text, SUB_MAP, '_');
          if (a1 > cur.a1) cur.a1 = a1;
          return;
        }
      }
    }
    if (cur && cur.d === d && Math.abs(c - cur.c) <= SAME_LINE * Math.max(h, cur.h)) {
      const gap = a0 - cur.a1, m = Math.min(h, cur.h);
      if (gap > -BACK * Math.max(h, cur.h)) {
        if (gap > TAB_GAP * m) cur.text = cur.text.trimEnd() + '\t';
        else if (gap > SPACE_GAP * m && !cur.text.endsWith(' ') && !text.startsWith(' ')) cur.text += ' ';
        cur.text += text;
        if (a1 > cur.a1) cur.a1 = a1;
        if (h > cur.h) { cur.h = h; cur.c = c; }
        return;
      }
    }
    this.cur = { d, c, a0, a1: Math.max(a0, a1), h, text };
    this.frags.push(this.cur);
  }

  // A span that was never closed: the file is wrong, so what came after its first run counts as text.
  unclosed(span) {
    this.span = null;
    if (!span.rest) return;
    if (this.cur && span.a1 != null) this.cur.a1 = span.a1;
    for (const run of span.rest) this.add(...run);
  }

  text() {
    let frags = this.frags.filter((f) => f.text.trim());
    if (!frags.length) return '';
    // How often the next piece sits above the last one. A page read column by
    // column does that once or twice; a page drawn in no order does it all the time.
    let up = 0, flat = 0;
    for (let i = 1; i < frags.length; i++) {
      if (frags[i].d || frags[i - 1].d) continue;
      flat++;
      if (frags[i].c < frags[i - 1].c - 0.5 * frags[i].h) up++;
    }
    if (flat >= 8 && up > Math.max(4, flat * 0.2)) frags = sortedByPlace(frags);
    let out = '', prev = null;
    for (const f of frags) {
      const t = f.text.replace(/[ \t]+$/g, '').replace(/^ +/, '');
      if (!t) continue;
      if (prev) {
        const dc = f.c - prev.c, hh = Math.max(f.h, prev.h);
        out += f.d !== prev.d || dc < -0.5 * hh || dc > PARA_GAP * hh ? '\n\n' : '\n';
      }
      out += t;
      prev = f;
    }
    return out;
  }
}
// Top to bottom, left to right: pieces on one baseline become one line.
function sortedByPlace(frags) {
  const flat = frags.filter((f) => !f.d).sort((a, b) => a.c - b.c || a.a0 - b.a0), rows = [];
  for (const f of flat) {
    const r = rows[rows.length - 1];
    if (r && Math.abs(f.c - r.c) <= SAME_LINE * Math.max(f.h, r.h)) r.items.push(f); else rows.push({ c: f.c, h: f.h, items: [f] });
  }
  const out = rows.map((r) => {
    r.items.sort((a, b) => a.a0 - b.a0);
    let text = '', end = 0;
    for (const f of r.items) {
      const gap = f.a0 - end;
      if (text) text = gap > TAB_GAP * f.h ? text.trimEnd() + '\t' : gap > SPACE_GAP * f.h && !text.endsWith(' ') ? text + ' ' : text;
      text += f.text; end = Math.max(end, f.a1);
    }
    return { d: 0, c: r.c, h: r.h, a0: r.items[0].a0, a1: end, text };
  });
  return out.concat(frags.filter((f) => f.d));
}

// ── Content streams ──
const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const EMPTY = new Map();

async function resources(doc, r) {
  r = await doc.get(r);
  if (!isDict(r)) return { font: EMPTY, xobj: EMPTY, props: EMPTY, fonts: new Map() };
  let c = doc.res.get(r);
  if (!c) {
    const sub = async (k) => { const v = await doc.get(r.get(k)); return isDict(v) ? v : EMPTY; };
    doc.res.set(r, c = { font: await sub('Font'), xobj: await sub('XObject'), props: await sub('Properties'), fonts: new Map() });
  }
  return c;
}
async function fontOf(doc, ref) {
  const key = ref instanceof Ref ? ref.num : ref;
  let p = doc.fonts.get(key);
  if (!p) {
    p = (async () => { const fd = await doc.get(ref); return isDict(fd) ? makeFont(doc, fd) : null; })().catch((e) => { if (isAbort(e) || e.code === 'ENCRYPTED') throw e; return null; });
    doc.fonts.set(key, p);
  }
  return p;
}

// Runs one content stream. `st` is shared by the page and the forms it draws.
async function interpret(doc, data, resRef, ctm, st, depth) {
  const res = await resources(doc, resRef);
  const lx = new Lexer(data, 0, data.length, false), args = [], stack = [];
  const lay = st.layout;
  let gs = { ctm, font: null, size: 0, tc: 0, tw: 0, th: 1, tl: 0, rise: 0 };
  let tm = [1, 0, 0, 1, 0, 0], tlm = tm;
  const marks = []; // open marked-content spans; one with /ActualText is the layout's span until it closes (or this stream ends)

  const show = (bytes) => {
    const f = gs.font, n = bytes.length;
    if (!n) return;
    if (!f) { st.glyphs += n; st.bad += n; return; } // a font that is missing or broken: glyphs nobody can name
    const size = gs.size, th = gs.th, tc = gs.tc, tw = gs.tw, vert = f.vertical;
    // adv: how far the text moves along its writing axis, in text space (down the page is negative for vertical fonts).
    let text = '', adv = 0;
    if (f.composite) {
      for (let i = 0; i < n;) {
        const len = Math.min(n - i, f.codeLen ? f.codeLen(bytes[i], bytes, i) : 2);
        let code = 0;
        for (let k = 0; k < len; k++) code = code * 256 + bytes[i + k];
        i += len;
        st.glyphs++;
        const u = f.cmap ? f.cmap.get(code) : f.direct ? String.fromCharCode(code) : undefined;
        if (u === undefined) st.bad++; else text += u;
        if (vert) { adv -= size + tc; continue; }
        // Without the code → CID table, a Latin character is taken as half an em wide.
        const w = f.byCid ? f.cw.get(code) ?? f.dw : u && u.charCodeAt(0) < 0x2E80 ? 0.5 : f.dw;
        adv += (w * size + tc + (len === 1 && code === 32 ? tw : 0)) * th;
      }
    } else {
      const uni = f.uni, w = f.w;
      for (let i = 0; i < n; i++) {
        const code = bytes[i], u = uni[code];
        st.glyphs++;
        if (u === undefined) st.bad++; else text += u;
        adv += (w[code] * size + tc + (code === 32 ? tw : 0)) * th;
      }
    }
    const m = mul(tm, gs.ctm);
    if (text) {
      if (f.guess) st.guessed += text.length;
      const ax = vert ? m[2] : m[0], ay = vert ? m[3] : m[1], len = Math.hypot(ax, ay) || 1e-6, sgn = adv < 0 ? -1 : 1;
      const x0 = gs.rise * m[2] + m[4], y0 = gs.rise * m[3] + m[5];
      const h = Math.max(Math.abs(size) * (vert ? Math.hypot(m[0], m[1]) : Math.hypot(m[2], m[3])), 0.01);
      lay.add(x0, y0, x0 + adv * ax, y0 + adv * ay, sgn * ax / len, sgn * ay / len, h, text);
    }
    tm = [tm[0], tm[1], tm[2], tm[3], tm[4] + adv * (vert ? tm[2] : tm[0]), tm[5] + adv * (vert ? tm[3] : tm[1])];
  };
  const newline = (tx, ty) => { tlm = [tlm[0], tlm[1], tlm[2], tlm[3], tx * tlm[0] + ty * tlm[2] + tlm[4], tx * tlm[1] + ty * tlm[3] + tlm[5]]; tm = tlm; };

  for (;;) {
    const t = lx.obj();
    if (t === EOF) break;
    if (!(t instanceof Cmd)) { if (typeof t !== 'symbol' && args.length < 40) args.push(t); continue; }
    if ((++st.ops & 0x3FFF) === 0) {
      aborted(doc.signal);
      if (st.ops > PDF_LIMITS.ops) { st.cut = true; break; }
    }
    const a = args;
    switch (t.cmd) {
      case 'Tj': if (a[0] instanceof Uint8Array) show(a[0]); break;
      case 'TJ':
        if (Array.isArray(a[0])) {
          for (const x of a[0]) {
            if (x instanceof Uint8Array) show(x);
            else if (typeof x === 'number' && x) {
              const k = -x / 1000 * gs.size * (gs.font?.vertical ? 1 : gs.th);
              tm = tm.slice();
              if (gs.font?.vertical) { tm[4] += k * tm[2]; tm[5] += k * tm[3]; } else { tm[4] += k * tm[0]; tm[5] += k * tm[1]; }
            }
          }
        }
        break;
      case 'Td': newline(num(a[0]), num(a[1])); break;
      case 'TD': gs.tl = -num(a[1]); newline(num(a[0]), num(a[1])); break;
      case 'Tm': if (a.length >= 6) { tlm = a.slice(0, 6).map((v) => num(v)); tm = tlm; } break;
      case 'T*': newline(0, -gs.tl); break;
      case "'": newline(0, -gs.tl); if (a[0] instanceof Uint8Array) show(a[0]); break;
      case '"': gs.tw = num(a[0]); gs.tc = num(a[1]); newline(0, -gs.tl); if (a[2] instanceof Uint8Array) show(a[2]); break;
      case 'Tf': {
        const name = nameOf(a[0]);
        gs.size = num(a[1]);
        let f = res.fonts.get(name);
        if (f === undefined) { f = res.font.has(name) ? await fontOf(doc, res.font.get(name)) : null; res.fonts.set(name, f); }
        gs.font = f;
        break;
      }
      case 'BT': tm = tlm = [1, 0, 0, 1, 0, 0]; break;
      case 'Tc': gs.tc = num(a[0]); break;
      case 'Tw': gs.tw = num(a[0]); break;
      case 'Tz': gs.th = num(a[0], 100) / 100; break;
      case 'TL': gs.tl = num(a[0]); break;
      case 'Ts': gs.rise = num(a[0]); break;
      case 'q': if (stack.length < 256) stack.push({ ...gs }); break;
      case 'Q': if (stack.length) gs = stack.pop(); break;
      case 'cm': if (a.length >= 6) gs.ctm = mul(a.slice(0, 6).map((v) => num(v)), gs.ctm); break;
      case 'Do': {
        const name = nameOf(a[0]);
        const xo = res.xobj.has(name) ? await doc.get(res.xobj.get(name)) : null;
        if (!(xo instanceof Stream)) break;
        const kind = nameOf(await doc.get(xo.dict.get('Subtype')));
        if (kind === 'Image') {
          st.images++;
          const area = Math.abs(gs.ctm[0] * gs.ctm[3] - gs.ctm[1] * gs.ctm[2]);
          if (area > st.imageArea) { st.imageArea = area; st.scan = xo; }
          break;
        }
        if (kind !== 'Form' || depth >= PDF_LIMITS.depth || st.active.has(xo)) break;
        let body;
        try { body = await doc.data(xo); } catch (e) { if (isAbort(e) || e.code === 'TOO_LARGE') throw e; break; }
        const fm = await doc.get(xo.dict.get('Matrix'));
        st.active.add(xo);
        try { await interpret(doc, body, xo.dict.get('Resources') ?? resRef, Array.isArray(fm) && fm.length >= 6 ? mul(fm.map((v) => num(v)), gs.ctm) : gs.ctm, st, depth + 1); } finally { st.active.delete(xo); }
        break;
      }
      case 'BDC': {
        let props = a[1];
        if (props instanceof Name) props = await doc.get(res.props.get(props.name));
        const at = isDict(props) ? await doc.get(props.get('ActualText')) : null;
        const span = at instanceof Uint8Array && !lay.span ? { text: textString(at), used: false } : null;
        if (span) lay.span = span;
        marks.push(span);
        break;
      }
      case 'BMC': marks.push(null); break;
      case 'EMC': if (marks.pop()) lay.span = null; break;
      case 'BI': {
        // An inline image: its data runs to "EI" on its own, and is not tokens.
        for (;;) { const k = lx.token(); if (k === EOF || (k instanceof Cmd && k.cmd === 'ID')) break; }
        const b = lx.b;
        let p = lx.p + 1;
        for (;; p++) {
          p = b.indexOf(69, p);
          if (p < 0 || p + 1 >= lx.end) { p = lx.end; break; }
          if (b[p + 1] !== 73 || CT[b[p - 1]] !== WS || (p + 2 < lx.end && CT[b[p + 2]] !== WS)) continue;
          let ok = true;
          for (let k = p + 2; k < Math.min(lx.end, p + 12); k++) if (b[k] > 126 || (b[k] < 32 && CT[b[k]] !== WS)) { ok = false; break; }
          if (ok) { p += 2; break; }
        }
        lx.p = p;
        st.images++; st.imageArea = Math.max(st.imageArea, Math.abs(gs.ctm[0] * gs.ctm[3] - gs.ctm[1] * gs.ctm[2]));
        break;
      }
      case 'S': case 's': case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'sh': st.paints++; break;
      default: break;
    }
    args.length = 0;
  }
  for (const span of marks) if (span && lay.span === span) lay.unclosed(span);
}

// ── A page ──
const TIDY = /[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200D\u2060\uFEFF]/g;
const LIGA = { '\uFB00': 'ff', '\uFB01': 'fi', '\uFB02': 'fl', '\uFB03': 'ffi', '\uFB04': 'ffl', '\uFB05': 'st', '\uFB06': 'st', '\u00A0': ' ', '\u00AD': '-', '\u2028': ' ', '\u2029': ' ' };
const tidy = (s) => s.replace(TIDY, '').replace(/[\uFB00-\uFB06\u00A0\u00AD\u2028\u2029]/g, (c) => LIGA[c]).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

async function readPage(doc, pg) {
  const box = await doc.get(pg.box);
  const [x0, y0, x1, y1] = Array.isArray(box) && box.length >= 4 ? box.map((v) => num(v)) : [0, 0, 612, 792];
  const L = Math.min(x0, x1), R = Math.max(x0, x1), B = Math.min(y0, y1), T = Math.max(y0, y1);
  const rot = ((int(await doc.get(pg.rot)) % 360) + 360) % 360;
  // User space → the page as it is viewed: x to the right, y down.
  const base = rot === 90 ? [0, 1, 1, 0, -B, -L] : rot === 180 ? [-1, 0, 0, 1, R, -B] : rot === 270 ? [0, -1, -1, 0, T, R] : [1, 0, 0, -1, -L, T];
  const st = { layout: new Layout(), glyphs: 0, bad: 0, guessed: 0, images: 0, imageArea: 0, paints: 0, ops: 0, cut: false, active: new Set() };
  const parts = [];
  let total = 0;
  const contents = await doc.get(pg.dict.get('Contents'));
  for (const c of Array.isArray(contents) ? contents : [contents]) {
    const s = await doc.get(c);
    if (!(s instanceof Stream)) continue;
    let d;
    try { d = await doc.data(s); } catch (e) { if (isAbort(e) || e.code === 'TOO_LARGE') throw e; st.cut = true; continue; }
    if ((total += d.length) > PDF_LIMITS.stream) { st.cut = true; break; }
    parts.push(d, Uint8Array.of(10));
  }
  await interpret(doc, parts.length === 2 ? parts[0] : concat(...parts), pg.res, base, st, 0);

  // Filled-in form fields and typed notes are drawn by their own little streams.
  const annots = await doc.get(pg.dict.get('Annots'));
  if (Array.isArray(annots)) {
    for (const ref of annots.slice(0, 2000)) {
      const an = await doc.get(ref);
      if (!isDict(an)) continue;
      const kind = nameOf(await doc.get(an.get('Subtype')));
      if ((kind !== 'Widget' && kind !== 'FreeText') || (int(await doc.get(an.get('F'))) & 0x22)) continue;
      const rect = await doc.get(an.get('Rect'));
      if (!Array.isArray(rect) || rect.length < 4) continue;
      const rx = Math.min(num(rect[0]), num(rect[2])), ry = Math.min(num(rect[1]), num(rect[3]));
      const before = st.layout.frags.length, glyphs = st.glyphs;
      const ap = await doc.get(an.get('AP'));
      let n = isDict(ap) ? await doc.get(ap.get('N')) : null;
      if (isDict(n)) { const as = nameOf(await doc.get(an.get('AS'))); n = as ? await doc.get(n.get(as)) : null; }
      if (n instanceof Stream) {
        try {
          const bb = await doc.get(n.dict.get('BBox')), fm = await doc.get(n.dict.get('Matrix'));
          const m = Array.isArray(fm) && fm.length >= 6 ? fm.map((v) => num(v)) : [1, 0, 0, 1, 0, 0];
          const bx = Array.isArray(bb) && bb.length >= 4 ? Math.min(num(bb[0]), num(bb[2])) : 0, by = Array.isArray(bb) && bb.length >= 4 ? Math.min(num(bb[1]), num(bb[3])) : 0;
          st.layout.cur = null;
          await interpret(doc, await doc.data(n), n.dict.get('Resources') ?? pg.res, mul(mul(m, [1, 0, 0, 1, rx - (bx * m[0] + by * m[2] + m[4]), ry - (bx * m[1] + by * m[3] + m[5])]), base), st, 1);
        } catch (e) { if (isAbort(e) || e.code === 'TOO_LARGE') throw e; }
      }
      // A field with a value but no drawn text (the viewer is asked to draw it).
      if (kind === 'Widget' && st.glyphs === glyphs && st.layout.frags.length === before) {
        const v = await doc.get(an.get('V'));
        const s = v instanceof Uint8Array ? textString(v) : '';
        if (s.trim()) { const p = mul([1, 0, 0, 1, rx, ry], base); st.layout.cur = null; st.layout.add(p[4], p[5], p[4] + 1, p[5], 1, 0, 10, s.replace(/\s+/g, ' ')); }
      }
      st.layout.cur = null;
    }
  }

  let text = tidy(st.layout.text());
  const solid = text.replace(/\s/g, '').length;
  let state = 'text';
  if (!solid) state = st.bad > 0 ? 'undecodable' : st.images || st.paints ? 'image' : 'blank';
  else {
    const odd = (text.match(/[-�]/g) || []).length;
    const words = (text.match(/[\p{L}\p{N}]/gu) || []).length;
    // Mostly private-use or unmapped characters, or guessed codes that spell nothing.
    if (odd > solid * 0.5 || st.bad > (st.glyphs - st.bad) * 3 || (st.guessed > solid * 0.5 && solid >= 30 && words < solid * 0.35)) { state = 'undecodable'; text = ''; }
  }
  // A picture over most of the page and next to no text: a scan with a stamp or a page number on it.
  const sparse = state === 'text' && solid < 250 && st.imageArea > 0.5 * (R - L) * (T - B);
  return { text, state, sparse, glyphs: st.glyphs, missing: st.bad, images: st.images, cut: st.cut, scan: st.scan || null };
}

// A one-bit image as grey samples. /Decode and an indexed colour space can each
// swap which value is the dark one.
async function twoTone(doc, d, { bits, black, samples }, width, height, mask) {
  let tone = [0, 255];
  const cs = await doc.get(d.get('ColorSpace')), kind = nameOf(Array.isArray(cs) ? await doc.get(cs[0]) : cs);
  if (!mask && (kind === 'Indexed' || kind === 'I')) {
    const base = await doc.get(cs[1]), look = await doc.get(cs[3]);
    const n = { DeviceGray: 1, G: 1, CalGray: 1, DeviceRGB: 3, RGB: 3, CalRGB: 3 }[nameOf(Array.isArray(base) ? await doc.get(base[0]) : base)]
      || (Array.isArray(base) && nameOf(base[0]) === 'ICCBased' ? int((await doc.get(base[1]))?.dict?.get('N')) : 0);
    const table = look instanceof Stream ? await doc.data(look) : look instanceof Uint8Array ? look : null;
    if (![1, 3].includes(n) || !table || table.length < n * 2) throw new PdfError('UNSUPPORTED', 'the page image is in a colour format that can\'t be drawn here');
    const grey = (i) => (n === 1 ? table[i] : Math.round(table[i * 3] * 0.3 + table[i * 3 + 1] * 0.59 + table[i * 3 + 2] * 0.11));
    tone = [grey(0), grey(1)];
  }
  const decode = await doc.get(d.get('Decode'));
  if (Array.isArray(decode) && (await doc.get(decode[0])) > (await doc.get(decode[1]))) tone.reverse();
  if (bits) return { samples: bits.d.map((v) => tone[v ? black : 1 - black]), width: bits.w, height: bits.h, ...(bits.partial ? { partial: true } : {}) };
  const stride = (width + 7) >> 3, out = new Uint8Array(width * height);
  if (samples.length < stride * height) throw new PdfError('UNSUPPORTED', 'the page image is cut short');
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++) out[i++] = tone[(samples[y * stride + (x >> 3)] >> (7 - (x & 7))) & 1];
  return { samples: out, width, height };
}

// The largest picture on a page, as bytes a browser can show: a JPEG as it is
// stored, or 8-bit grey/RGB samples to be drawn ({ samples, width, height, comps }).
async function scanImage(doc, xo) {
  const d = xo.dict;
  const width = int(await doc.get(d.get('Width'))), height = int(await doc.get(d.get('Height')));
  const out = await doc.data(xo, PDF_LIMITS.stream * 4, { image: true });
  if (out.jpeg) return { jpeg: out.jpeg, width, height };
  // One bit a pixel: a fax or JBIG2 bitmap, or plain samples packed eight to a byte.
  const bpc = int(await doc.get(d.get('BitsPerComponent')), 8), mask = (await doc.get(d.get('ImageMask'))) === true;
  if (out.bits || bpc === 1 || mask) return { ...(await twoTone(doc, d, out, width, height, mask)), comps: 1 };
  let cs = await doc.get(d.get('ColorSpace'));
  if (Array.isArray(cs) && nameOf(cs[0]) === 'ICCBased') { const icc = await doc.get(cs[1]); cs = new Name({ 1: 'DeviceGray', 4: 'DeviceCMYK' }[icc instanceof Stream ? int(await doc.get(icc.dict.get('N'))) : 0] || 'DeviceRGB'); }
  const comps = { DeviceGray: 1, G: 1, DeviceRGB: 3, RGB: 3, DeviceCMYK: 4, CMYK: 4 }[nameOf(cs)];
  if (!comps || bpc !== 8 || out.samples.length < width * height * comps) throw new PdfError('UNSUPPORTED', 'the page image is in a colour format that can\'t be drawn here');
  if (comps === 4) {
    // Ink to light: near enough to read by, without the colour profile.
    const decode = await doc.get(d.get('Decode')), flip = Array.isArray(decode) && num(await doc.get(decode[0])) > num(await doc.get(decode[1])) ? 255 : 0;
    const s = out.samples, rgb = new Uint8Array(width * height * 3);
    for (let i = 0, o = 0; o < rgb.length; i += 4) {
      const light = 255 - (s[i + 3] ^ flip);
      for (let k = 0; k < 3; k++) rgb[o++] = Math.round((255 - (s[i + k] ^ flip)) * light / 255);
    }
    return { samples: rgb, width, height, comps: 3 };
  }
  return { samples: out.samples, width, height, comps };
}

// ── Public API ──
const STATE_NOTE = {
  image: '(no text layer on this page: it is a scanned image or drawn shapes — take a screenshot to read it)',
  undecodable: '(the text of this page cannot be decoded: its fonts carry no character mapping — take a screenshot to read it)',
  blank: '(blank page)',
};
export const pageNote = (state) => STATE_NOTE[state] || '';

/**
 * Opens a PDF. Returns { pageCount, info, page(i), warnings() }.
 * page(i) (0-based) → { text, state: 'text'|'image'|'undecodable'|'blank', glyphs, missing, images, cut }.
 * Throws PdfError with code NOT_PDF, ENCRYPTED (needs a password), TOO_LARGE or DAMAGED,
 * and an AbortError when `signal` fires.
 */
export async function openPdf(bytes, { signal, maxBytes = PDF_LIMITS.bytes } = {}) {
  const buf = bytes instanceof Uint8Array ? bytes : bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : null;
  if (!buf) throw new TypeError('openPdf needs the bytes of a PDF (Uint8Array or ArrayBuffer).');
  aborted(signal);
  if (buf.length > maxBytes) throw new PdfError('TOO_LARGE', `This PDF is ${(buf.length / 1048576).toFixed(1)} MB, over the ${Math.round(maxBytes / 1048576)} MB that can be read.`);
  const doc = new Doc(buf, signal);
  await doc.open();
  let infoDict = null;
  try { infoDict = await doc.get(doc.trailer.get('Info')); } catch (e) { if (isAbort(e)) throw e; }
  const meta = async (k) => (isDict(infoDict) ? textString(await doc.get(infoDict.get(k))).trim().slice(0, 300) : '');
  const info = {
    pages: doc.pages.length, version: doc.version, bytes: buf.length,
    title: await meta('Title'), author: await meta('Author'), producer: await meta('Producer'), creator: await meta('Creator'),
    encrypted: doc.crypt ? doc.crypt.kind : false, repaired: doc.rebuilt,
  };
  return {
    pageCount: doc.pages.length, info,
    setSignal(s) { doc.signal = s; },
    image(xo) { return scanImage(doc, xo); },
    async page(i) {
      const pg = doc.pages[i];
      if (!pg) throw new RangeError(`This PDF has ${doc.pages.length} pages; there is no page ${i + 1}.`);
      aborted(doc.signal);
      try { return await readPage(doc, pg); } catch (e) {
        if (isAbort(e) || (e instanceof PdfError && e.code !== 'DAMAGED' && e.code !== 'UNSUPPORTED')) throw e;
        return { text: '', state: 'damaged', glyphs: 0, missing: 0, images: 0, cut: true, error: String(e?.message || e) };
      }
    },
  };
}

// Page numbers as "3", "3–5, 9".
export function pageList(nums) {
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(j > i ? `${nums[i]}–${nums[j]}` : `${nums[i]}`);
    i = j;
  }
  return out.join(', ');
}

// What a reader of the result should know about how a set of pages read.
export function pageWarnings(info, pages, firstPage = 1) {
  const w = [];
  const of = (state) => pages.map((p, i) => (p.state === state ? firstPage + i : 0)).filter(Boolean);
  const image = of('image'), bad = of('undecodable'), broken = of('damaged');
  const missing = pages.map((p, i) => (p.state === 'text' && p.missing > Math.max(3, p.glyphs * 0.05) ? firstPage + i : 0)).filter(Boolean);
  if (info.encrypted) w.push(`This PDF is encrypted (${info.encrypted}) but opens without a password; it was decrypted to read it.`);
  if (info.repaired) w.push('The file\'s cross-reference table is damaged; its objects were found by reading the file through.');
  if (image.length) w.push(image.length === pages.length ? `No text layer: ${pages.length === 1 ? 'this page is a scanned image' : `these ${pages.length} pages are scanned images`} (or shapes). Take a screenshot to read ${pages.length === 1 ? 'it' : 'them'}.` : `No text layer on page${image.length > 1 ? 's' : ''} ${pageList(image)} (scanned images): take a screenshot to read ${image.length > 1 ? 'them' : 'it'}.`);
  if (bad.length) w.push(`The text of page${bad.length > 1 ? 's' : ''} ${pageList(bad)} cannot be decoded (fonts without a character mapping): take a screenshot to read ${bad.length > 1 ? 'them' : 'it'}.`);
  if (missing.length) w.push(`Some characters on page${missing.length > 1 ? 's' : ''} ${pageList(missing)} have no character mapping and are missing from the text.`);
  if (broken.length) w.push(`Page${broken.length > 1 ? 's' : ''} ${pageList(broken)} could not be read (damaged).`);
  if (pages.some((p) => p.cut && p.state !== 'damaged')) w.push('Part of a page was left out (a damaged or oversized content stream).');
  return w;
}

/**
 * The scanned pictures of some pages (1-based numbers), for a reader that can
 * see: [{ page, jpeg?, samples?, width, height, comps?, error? }].
 */
export async function pdfScans(bytes, { pages = [], signal, maxBytes } = {}) {
  const pdf = await openPdf(bytes, { signal, maxBytes });
  const out = [];
  for (const n of pages) {
    if (n < 1 || n > pdf.pageCount) continue;
    try {
      const p = await pdf.page(n - 1);
      if (!p.scan) { out.push({ page: n, error: 'no picture on this page' }); continue; }
      out.push({ page: n, ...(await pdf.image(p.scan)) });
    } catch (e) { if (isAbort(e)) throw e; out.push({ page: n, error: String(e?.message || e) }); }
  }
  return out;
}

/**
 * The text of a PDF, one string per page.
 *   pdfText(bytes, { maxPages = 200, firstPage = 1, signal, maxBytes }) →
 *     { pages: string[], info: { pages, version, bytes, title, author, producer, creator, encrypted, repaired,
 *       firstPage, read, textPages, imagePages, undecodablePages, truncated }, warnings: string[] }
 * pages[i] is page firstPage + i; a page without readable text is ''. info.pages is
 * the document's page count. Throws like openPdf.
 */
export async function pdfText(bytes, { maxPages = 200, firstPage = 1, signal, maxBytes } = {}) {
  const pdf = await openPdf(bytes, { signal, maxBytes });
  const first = Math.max(1, Math.floor(+firstPage || 1)), last = Math.min(pdf.pageCount, first + Math.max(1, Math.floor(+maxPages || 200)) - 1);
  const read = [];
  for (let n = first; n <= last; n++) read.push(await pdf.page(n - 1));
  const warnings = pageWarnings(pdf.info, read, first);
  if (last < pdf.pageCount || first > 1) warnings.push(`Read page${last > first ? 's' : ''} ${first}${last > first ? `–${last}` : ''} of ${pdf.pageCount}.`);
  const nums = (state) => read.map((p, i) => (p.state === state ? first + i : 0)).filter(Boolean);
  return {
    pages: read.map((p) => p.text),
    info: { ...pdf.info, firstPage: first, read: read.length, textPages: nums('text').length, imagePages: nums('image'), undecodablePages: nums('undecodable'), truncated: last < pdf.pageCount },
    warnings,
  };
}
