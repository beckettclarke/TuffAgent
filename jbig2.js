// JBIG2 decoding (ITU-T T.88) as PDF embeds it: the segments of one page, with an
// optional stream of shared ones before them. Bytes in, a bitmap out: { w, h, d }
// with one byte per pixel in d, 1 = black, and `partial` when some of it is lost. No dependency and no DOM.
//
// Reads generic, refinement, text and halftone regions, symbol and pattern
// dictionaries and code tables, in arithmetic, Huffman and MMR coding. Not read:
// the 12-pixel adaptive template and colour extensions of the later editions.
import { decodeFax, BitmapError, MAX_PIXELS } from './fax.js';

const bad = (what) => new BitmapError(`the JBIG2 data is damaged (${what})`);
const log2up = (n) => (n > 1 ? 32 - Math.clz32(n - 1) : 0);

// ── Bitmaps ──
// Pixels one page may still decode or draw. A 600 dpi page is about 35 million;
// damaged data can ask for enough to hold the panel up for minutes.
const WORK = 160e6;
let work = 0;
const spend = (n) => { if ((work -= n) < 0) throw bad('more to draw than a page holds'); };
function bitmap(w, h, fill = 0) {
  if (!(w >= 0 && h >= 0) || w * h > MAX_PIXELS) throw bad('a size');
  spend(w * h);
  const d = new Uint8Array(w * h);
  if (fill) d.fill(1);
  return { w, h, d };
}
const OR = 0, AND = 1, XOR = 2, XNOR = 3; // 4: replace
function compose(dst, src, x0, y0, op) {
  const from = Math.max(0, -x0), to = Math.min(src.w, dst.w - x0);
  spend(16);
  if (from >= to) return;
  spend((to - from) * Math.max(0, Math.min(src.h, dst.h - y0) - Math.max(0, -y0)));
  for (let y = Math.max(0, -y0), end = Math.min(src.h, dst.h - y0); y < end; y++) {
    let s = y * src.w + from, t = (y + y0) * dst.w + x0 + from;
    for (const stop = y * src.w + to; s < stop; s++, t++) {
      const v = src.d[s];
      dst.d[t] = op === OR ? dst.d[t] | v : op === AND ? dst.d[t] & v : op === XOR ? dst.d[t] ^ v : op === XNOR ? (dst.d[t] ^ v) ^ 1 : v;
    }
  }
}
function cut(src, x, w) {
  const out = bitmap(w, src.h);
  for (let y = 0; y < src.h; y++) out.d.set(src.d.subarray(y * src.w + x, y * src.w + x + w), y * w);
  return out;
}

// ── Bytes ──
class Reader {
  constructor(data, p = 0, end = data.length) { this.data = data; this.p = p; this.end = end; this.bit = 0; }
  u8() { if (this.p >= this.end) throw bad('it ends early'); return this.data[this.p++]; }
  i8() { return this.u8() << 24 >> 24; }
  u16() { return this.u8() << 8 | this.u8(); }
  u32() { return (this.u16() * 65536) + this.u16(); }
  i32() { return this.u32() | 0; }
  // Single bits, most significant first; align() moves on to the next whole byte.
  bit1() {
    if (this.p >= this.end) throw bad('it ends early');
    const v = (this.data[this.p] >> (7 - this.bit)) & 1;
    if (++this.bit === 8) { this.bit = 0; this.p++; }
    return v;
  }
  bits(n) { let v = 0; while (n--) v = v * 2 + this.bit1(); return v; }
  align() { if (this.bit) { this.bit = 0; this.p++; } }
}

// ── Arithmetic coding (Annex E) and its integers (Annex A) ──
const QE = [0x5601, 0x3401, 0x1801, 0x0ac1, 0x0521, 0x0221, 0x5601, 0x5401, 0x4801, 0x3801, 0x3001, 0x2401, 0x1c01, 0x1601, 0x5601, 0x5401, 0x5101, 0x4801, 0x3801, 0x3401, 0x3001, 0x2801, 0x2401, 0x2201, 0x1c01, 0x1801, 0x1601, 0x1401, 0x1201, 0x1101, 0x0ac1, 0x09c1, 0x08a1, 0x0521, 0x0441, 0x02a1, 0x0221, 0x0141, 0x0111, 0x0085, 0x0049, 0x0025, 0x0015, 0x0009, 0x0005, 0x0001, 0x5601];
const NMPS = [1, 2, 3, 4, 5, 38, 7, 8, 9, 10, 11, 12, 13, 29, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 45, 46];
const NLPS = [1, 6, 9, 12, 29, 33, 6, 14, 14, 14, 17, 18, 20, 21, 14, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 46];
// A context is one byte: its state * 2 + its likelier bit. By that byte: the next one after each outcome.
const QEV = new Uint16Array(94), AFTER_MPS = new Uint8Array(94), AFTER_LPS = new Uint8Array(94);
QE.forEach((q, i) => {
  for (const mps of [0, 1]) {
    const c = i * 2 + mps, flips = i === 0 || i === 6 || i === 14;
    QEV[c] = q; AFTER_MPS[c] = NMPS[i] * 2 + mps; AFTER_LPS[c] = NLPS[i] * 2 + (flips ? 1 - mps : mps);
  }
});
class Arith {
  constructor(data, p, end) {
    this.data = data; this.p = p; this.end = end;
    this.c = this.at(p) << 16; this.ct = 0;
    this.more();
    this.c <<= 7; this.ct -= 7; this.a = 0x8000;
  }
  at(p) { return p < this.end ? this.data[p] : 0xff; } // past the end: as if a marker followed
  more() {
    if (this.at(this.p) === 0xff) {
      const next = this.at(this.p + 1);
      if (next > 0x8f) { this.c += 0xff00; this.ct = 8; } else { this.p++; this.c += next << 9; this.ct = 7; }
    } else { this.p++; this.c += this.at(this.p) << 8; this.ct = 8; }
  }
  bit(cx, i) {
    const s = cx[i], q = QEV[s];
    let v = s & 1;
    this.a -= q;
    if ((this.c >>> 16) < q) {
      if (this.a < q) cx[i] = AFTER_MPS[s]; else { v ^= 1; cx[i] = AFTER_LPS[s]; }
      this.a = q;
    } else {
      this.c -= q << 16;
      if (this.a & 0x8000) return v;
      if (this.a < q) { v ^= 1; cx[i] = AFTER_LPS[s]; } else cx[i] = AFTER_MPS[s];
    }
    do {
      if (!this.ct) this.more();
      this.a <<= 1; this.c <<= 1; this.ct--;
    } while (!(this.a & 0x8000));
    return v;
  }
  // An integer, or null for "out of band".
  int(cx) {
    let prev = 1;
    const bit = () => { const v = this.bit(cx, prev); prev = prev < 256 ? prev * 2 + v : ((prev * 2 + v) & 511) | 256; return v; };
    const bits = (n) => { let v = 0; while (n--) v = v * 2 + bit(); return v; };
    const neg = bit();
    const v = !bit() ? bits(2) : !bit() ? bits(4) + 4 : !bit() ? bits(6) + 20 : !bit() ? bits(8) + 84 : !bit() ? bits(12) + 340 : bits(32) + 4436;
    return !neg ? v : v ? -v : null;
  }
  id(cx, len) {
    let prev = 1;
    for (let i = 0; i < len; i++) prev = prev * 2 + this.bit(cx, prev);
    return prev - (1 << len);
  }
}

// ── Huffman tables (Annex B) ──
// Lines of [lowest value, code length, extra bits]; 'lower' and 'upper' run to infinity, 'oob' is out of band.
class Huffman {
  constructor(lines) {
    this.root = [];
    const longest = Math.max(0, ...lines.map((l) => l.len));
    for (let len = 1, code = 0; len <= longest; len++, code *= 2) {
      for (const line of lines) if (line.len === len) this.add(line, code++, len);
    }
  }
  add(line, code, len) {
    let node = this.root;
    for (let i = len - 1; i > 0; i--) {
      const b = Math.floor(code / 2 ** i) % 2;
      node = node[b] ||= [];
      if (!Array.isArray(node)) throw bad('a code table');
    }
    node[code % 2] = line;
  }
  read(r) {
    let node = this.root;
    while (Array.isArray(node)) node = node[r.bit1()];
    if (!node) throw bad('a Huffman code');
    if (node.oob) return null;
    return node.lower ? node.low - r.bits(32) : node.low + r.bits(node.extra);
  }
}
const STANDARD = [null,
  '0 1 4,16 2 8,272 3 16,upper 65808 3',
  '0 1 0,1 2 0,2 3 0,3 4 3,11 5 6,upper 75 6,oob 0 6',
  '-256 8 8,0 1 0,1 2 0,2 3 0,3 4 3,11 5 6,lower -257 8,upper 75 7,oob 0 6',
  '1 1 0,2 2 0,3 3 0,4 4 3,12 5 6,upper 76 5',
  '-255 7 8,1 1 0,2 2 0,3 3 0,4 4 3,12 5 6,lower -256 7,upper 76 6',
  '-2048 5 10,-1024 4 9,-512 4 8,-256 4 7,-128 5 6,-64 5 5,-32 4 5,0 2 7,128 3 7,256 3 8,512 4 9,1024 4 10,lower -2049 6,upper 2048 6',
  '-1024 4 9,-512 3 8,-256 4 7,-128 5 6,-64 5 5,-32 4 5,0 4 5,32 5 5,64 5 6,128 4 7,256 3 8,512 3 9,1024 3 10,lower -1025 5,upper 2048 5',
  '-15 8 3,-7 9 1,-5 8 1,-3 9 0,-2 7 0,-1 4 0,0 2 1,2 5 0,3 6 0,4 3 4,20 6 1,22 4 4,38 4 5,70 5 6,134 5 7,262 6 7,390 7 8,646 6 10,lower -16 9,upper 1670 9,oob 0 2',
  '-31 8 4,-15 9 2,-11 8 2,-7 9 1,-5 7 1,-3 4 1,-1 3 1,1 3 1,3 5 1,5 6 1,7 3 5,39 6 2,43 4 5,75 4 6,139 5 7,267 5 8,523 6 8,779 7 9,1291 6 11,lower -32 9,upper 3339 9,oob 0 2',
  '-21 7 4,-5 8 0,-4 7 0,-3 5 0,-2 2 2,2 5 0,3 6 0,4 7 0,5 8 0,6 2 6,70 5 5,102 6 5,134 6 6,198 6 7,326 6 8,582 6 9,1094 6 10,2118 7 11,lower -22 8,upper 4166 8,oob 0 2',
  '1 1 0,2 2 1,4 4 0,5 4 1,7 5 1,9 5 2,13 6 2,17 7 2,21 7 3,29 7 4,45 7 5,77 7 6,upper 141 7',
  '1 1 0,2 2 0,3 3 1,5 5 0,6 5 1,8 6 1,10 7 0,11 7 1,13 7 2,17 7 3,25 7 4,41 8 5,upper 73 8',
  '1 1 0,2 3 0,3 4 0,4 5 0,5 4 1,7 3 3,15 6 1,17 6 2,21 6 3,29 6 4,45 6 5,77 7 6,upper 141 7',
  '-2 3 0,-1 3 0,0 1 0,1 3 0,2 3 0',
  '-24 7 4,-8 6 2,-4 5 1,-2 4 0,-1 3 0,0 1 0,1 3 0,2 4 0,3 5 1,5 6 2,9 7 4,lower -25 7,upper 25 7',
];
const built = [];
const standard = (n) => (built[n] ||= new Huffman(STANDARD[n].split(',').map((l) => {
  const p = l.split(' '), kind = /^[a-z]/.test(p[0]) ? p.shift() : '', [low, len, extra = 32] = p.map(Number);
  return { low, len, extra, [kind || 'range']: true };
})));
// A code table segment (B.2).
function tableSegment(r) {
  const flags = r.u8(), low = r.i32(), high = r.i32(), ps = (flags >> 1 & 7) + 1, rs = (flags >> 4 & 7) + 1, lines = [];
  for (let cur = low; cur < high;) {
    const len = r.bits(ps), extra = r.bits(rs);
    lines.push({ low: cur, len, extra });
    cur += 2 ** extra;
  }
  lines.push({ low: low - 1, len: r.bits(ps), lower: true }, { low: high, len: r.bits(ps), extra: 32 });
  if (flags & 1) lines.push({ len: r.bits(ps), oob: true });
  return new Huffman(lines);
}

// ── Generic regions (6.2) ──
// The context of a pixel is a window on the two rows above and on its own row:
// per template, how many pixels of each and how far right of it they reach.
// Then where the adaptive pixels usually are, and the context that codes "this row repeats".
const GENERIC = [
  { n2: 5, r2: 2, n1: 7, r1: 3, n0: 4, at: [[3, -1], [-3, -1], [2, -2], [-2, -2]], same: 0x9b25 },
  { n2: 4, r2: 2, n1: 6, r1: 3, n0: 3, at: [[3, -1]], same: 0x0795 },
  { n2: 3, r2: 1, n1: 5, r1: 2, n0: 2, at: [[2, -1]], same: 0x00e5 },
  { n2: 0, r2: -1, n1: 6, r1: 2, n0: 4, at: [[2, -1]], same: 0x0195 },
];
const genericContexts = () => new Uint8Array(65536);
function generic(ar, cx, w, h, { template, at = GENERIC[template].at, typical = false, skip = null }) {
  const out = bitmap(w, h), d = out.d, T = GENERIC[template], { n2, r2, n1, r1, n0 } = T;
  const mask2 = (1 << n2) - 1, mask1 = (1 << n1) - 1, mask0 = (1 << n0) - 1;
  // Adaptive pixels away from their usual place: its bit is cleared and theirs put in.
  const moved = [];
  let keep = -1;
  T.at.forEach(([x, y], i) => {
    if (at[i][0] === x && at[i][1] === y) return;
    const shift = y === -2 ? n1 + n0 + r2 - x : n0 + r1 - x;
    keep &= ~(1 << shift);
    moved.push([at[i][0], at[i][1], shift]);
  });
  let repeat = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w, up1 = row - w, up2 = up1 - w;
    if (typical) {
      repeat ^= ar.bit(cx, T.same);
      if (repeat) { if (y) d.copyWithin(row, up1, row); continue; }
    }
    let c2 = 0, c1 = 0, c0 = 0;
    for (let x = 0; x < r2 && y > 1; x++) c2 = c2 * 2 + (x < w ? d[up2 + x] : 0);
    for (let x = 0; x < r1 && y > 0; x++) c1 = c1 * 2 + (x < w ? d[up1 + x] : 0);
    for (let x = 0; x < w; x++) {
      c2 = ((c2 << 1) | (y > 1 && x + r2 < w ? d[up2 + x + r2] : 0)) & mask2;
      c1 = ((c1 << 1) | (y > 0 && x + r1 < w ? d[up1 + x + r1] : 0)) & mask1;
      let v = 0;
      if (!skip || !skip[row + x]) {
        let c = (c2 << (n1 + n0)) | (c1 << n0) | c0;
        if (moved.length) {
          c &= keep;
          for (const [ax, ay, shift] of moved) { const px = x + ax, py = y + ay; if (px >= 0 && px < w && py >= 0) c |= d[py * w + px] << shift; }
        }
        v = d[row + x] = ar.bit(cx, c);
      }
      c0 = ((c0 << 1) | v) & mask0;
    }
  }
  return out;
}

// ── Refinement (6.3): a bitmap coded against one it resembles, offset by dx, dy ──
const refineContexts = () => new Uint8Array(8192);
const REFINE_AT = [[-1, -1], [-1, -1]];
function refine(ar, cx, w, h, ref, dx, dy, { template, at = REFINE_AT, typical = false }) {
  const out = bitmap(w, h), d = out.d;
  spend(w * h * 4); // each pixel looks at up to thirteen others
  const old = (x, y) => (x >= 0 && x < ref.w && y >= 0 && y < ref.h ? ref.d[y * ref.w + x] : 0);
  const now = (x, y) => (x >= 0 && x < w && y >= 0 ? d[y * w + x] : 0);
  const [[a1x, a1y], [a2x, a2y]] = at;
  let repeat = 0;
  for (let y = 0; y < h; y++) {
    if (typical) repeat ^= ar.bit(cx, template ? 0x008 : 0x010);
    for (let x = 0; x < w; x++) {
      const rx = x - dx, ry = y - dy, mid = old(rx, ry);
      const n = old(rx, ry - 1), ne = old(rx + 1, ry - 1), l = old(rx - 1, ry), r = old(rx + 1, ry), sw = old(rx - 1, ry + 1), s = old(rx, ry + 1), se = old(rx + 1, ry + 1);
      if (repeat && old(rx - 1, ry - 1) === mid && n === mid && ne === mid && l === mid && r === mid && sw === mid && s === mid && se === mid) { d[y * w + x] = mid; continue; }
      const c = template
        ? now(x - 1, y - 1) << 9 | now(x, y - 1) << 8 | now(x + 1, y - 1) << 7 | now(x - 1, y) << 6 | n << 5 | l << 4 | mid << 3 | r << 2 | s << 1 | se
        : now(x + a1x, y + a1y) << 12 | now(x, y - 1) << 11 | now(x + 1, y - 1) << 10 | now(x - 1, y) << 9
          | old(rx + a2x, ry + a2y) << 8 | n << 7 | ne << 6 | l << 5 | mid << 4 | r << 3 | sw << 2 | s << 1 | se;
      d[y * w + x] = ar.bit(cx, c);
    }
  }
  return out;
}

// ── Text regions (6.4): symbols placed along strips ──
const intContexts = () => new Proxy({}, { get: (o, k) => (o[k] ||= new Uint8Array(512)) });
const BOTTOM_LEFT = 0, TOP_LEFT = 1, BOTTOM_RIGHT = 2; // 3: top right
function text(p, { ar, ints, idContexts, r, cxRefine }) {
  const { w, h, count, strips, symbols, corner, transposed, op, offset, huff, codes, codeLen } = p;
  const out = bitmap(w, h, p.fill);
  const read = (name, table) => (huff ? table.read(r) : ar.int(ints[name]));
  const sure = (v) => { if (v == null) throw bad('a text region'); return v; };
  const right = corner >= BOTTOM_RIGHT, bottom = corner === BOTTOM_LEFT || corner === BOTTOM_RIGHT;
  let t = -sure(read('DT', huff?.dt)) * strips, first = 0, done = 0;
  while (done < count) {
    t += sure(read('DT', huff?.dt)) * strips;
    let s = first += sure(read('FS', huff?.fs));
    for (let start = true; ; start = false) {
      if (!start) {
        const ds = read('DS', huff?.ds);
        if (ds == null) break;
        if (done >= count) break;
        s += ds + offset;
      }
      const ti = t + (strips === 1 ? 0 : huff ? r.bits(log2up(strips)) : ar.int(ints.IT));
      const id = huff ? codes.read(r) : ar.id(idContexts, codeLen);
      let b = symbols[id];
      if (!b) throw bad('a symbol number');
      if (p.refine && (huff ? r.bit1() : ar.int(ints.RI))) {
        const dw = sure(read('RDW', huff?.rdw)), dh = sure(read('RDH', huff?.rdh)), dx = sure(read('RDX', huff?.rdx)), dy = sure(read('RDY', huff?.rdy));
        let coder = ar, next = 0;
        if (huff) { const size = huff.rsize.read(r); r.align(); next = r.p + size; coder = new Arith(r.data, r.p, Math.min(r.end, next)); }
        b = refine(coder, cxRefine, b.w + dw, b.h + dh, b, (dw >> 1) + dx, (dh >> 1) + dy, p.refine);
        if (huff) r.p = next;
      }
      const along = (transposed ? b.h : b.w) - 1, before = transposed ? bottom : right;
      if (before) s += along;
      const x = transposed ? ti : s, y = transposed ? s : ti;
      compose(out, b, right ? x - b.w + 1 : x, bottom ? y - b.h + 1 : y, op);
      if (!before) s += along;
      done++;
    }
  }
  return out;
}

const pairs = (r, n) => Array.from({ length: n }, () => [r.i8(), r.i8()]);
// Which table a two-bit choice names; 3 takes the next one the segment refers to.
const chooser = (tables) => {
  let i = 0;
  const own = () => { const t = tables[i++]; if (!t) throw bad('a missing code table'); return t; };
  return (choice, options) => (options[choice] ? standard(options[choice]) : own());
};
// Fixed-length symbol codes, read plainly.
const plainCodes = (len) => ({ read: (r) => r.bits(len) });

// ── Symbol dictionaries (6.5) ──
function symbolDict(r, { symbols: given, tables, last }) {
  const flags = r.u16(), huff = !!(flags & 1), refagg = !!(flags & 2), template = flags >> 10 & 3, rtemplate = flags >> 12 & 1;
  const at = huff ? undefined : pairs(r, template ? 1 : 4), rat = refagg && !rtemplate ? pairs(r, 2) : undefined;
  const exported = r.u32(), fresh = r.u32();
  if (fresh > 1 << 22 || exported > given.length + fresh) throw bad('a symbol count');
  const pick = chooser(tables);
  const H = huff && { dh: pick(flags >> 2 & 3, [4, 5]), dw: pick(flags >> 4 & 3, [2, 3]), size: pick(flags >> 6 & 1, [1]), agg: pick(flags >> 7 & 1, [1]) };
  const cx = flags & 0x100 && last ? { g: last.g.slice(), r: last.r.slice() } : { g: genericContexts(), r: refineContexts() };
  const ar = huff ? null : new Arith(r.data, r.p, r.end), ints = intContexts();
  const symbols = given.slice(), total = given.length + fresh;
  const codeLen = huff ? Math.max(1, log2up(total)) : log2up(total), idContexts = new Uint8Array(2 << codeLen);
  const refineOpts = { template: rtemplate, at: rat };
  const read = (name, table) => (huff ? table.read(r) : ar.int(ints[name]));
  let height = 0;
  while (symbols.length < total) {
    height += read('DH', H.dh);
    let width = 0, sum = 0;
    const widths = [];
    for (;;) {
      const dw = read('DW', H.dw);
      if (dw == null) break;
      if (symbols.length + widths.length >= total) throw bad('a symbol count');
      width += dw; sum += width;
      if (huff && !refagg) { widths.push(width); continue; }
      if (!refagg) { symbols.push(generic(ar, cx.g, width, height, { template, at })); continue; }
      const n = read('AI', H.agg);
      if (n === 1) {
        const id = huff ? r.bits(codeLen) : ar.id(idContexts, codeLen);
        const dx = read('RDX', huff && standard(15)), dy = read('RDY', huff && standard(15)), from = symbols[id];
        if (!from) throw bad('a symbol number');
        let coder = ar, next = 0;
        if (huff) { const size = standard(1).read(r); r.align(); next = r.p + size; coder = new Arith(r.data, r.p, Math.min(r.end, next)); }
        symbols.push(refine(coder, cx.r, width, height, from, dx, dy, refineOpts));
        if (huff) r.p = next;
      } else {
        symbols.push(text({
          w: width, h: height, count: n, strips: 1, symbols, corner: TOP_LEFT, transposed: false, op: OR, offset: 0, fill: 0, codeLen, refine: refineOpts,
          codes: plainCodes(codeLen),
          huff: huff && { fs: standard(6), ds: standard(8), dt: standard(11), rdw: standard(15), rdh: standard(15), rdx: standard(15), rdy: standard(15), rsize: standard(1) },
        }, { ar, ints, idContexts, r, cxRefine: cx.r }));
      }
    }
    if (huff && !refagg) {
      // Every symbol of this height side by side in one bitmap.
      const size = H.size.read(r);
      r.align();
      let all;
      if (size) { all = sum && height ? decodeFax(r.data, { k: -1, columns: sum, rows: height, start: r.p, end: Math.min(r.end, r.p + size) }) : bitmap(sum, height); r.p += size; } else {
        all = bitmap(sum, height);
        for (let y = 0; y < height; y++) { for (let x = 0; x < sum; x++) all.d[y * sum + x] = r.bit1(); r.align(); }
      }
      let x = 0;
      for (const w of widths) { symbols.push(cut(all, x, w)); x += w; }
    }
  }
  const out = [];
  for (let i = 0, on = false, idle = 0; i < total; on = !on) {
    const n = read('EX', huff && standard(1));
    if (!(n >= 0) || i + n > total || (idle = n ? 0 : idle + 1) > 4) throw bad('the exported symbols');
    if (on) for (let k = i; k < i + n; k++) out.push(symbols[k]);
    i += n;
  }
  return { symbols: out, contexts: flags & 0x200 ? cx : null };
}

function textRegion(r, info, { symbols, tables }) {
  const flags = r.u16(), huff = !!(flags & 1), refines = !!(flags & 2), rtemplate = flags >> 15 & 1, hf = huff ? r.u16() : 0;
  const at = refines && !rtemplate ? pairs(r, 2) : undefined, count = r.u32();
  if (count > 1 << 24) throw bad('a symbol count');
  let H = null, codes = null;
  if (huff) {
    const pick = chooser(tables);
    H = {
      fs: pick(hf & 3, [6, 7]), ds: pick(hf >> 2 & 3, [8, 9, 10]), dt: pick(hf >> 4 & 3, [11, 12, 13]),
      rdw: pick(hf >> 6 & 3, [14, 15]), rdh: pick(hf >> 8 & 3, [14, 15]), rdx: pick(hf >> 10 & 3, [14, 15]), rdy: pick(hf >> 12 & 3, [14, 15]), rsize: pick(hf >> 14 & 1, [1]),
    };
    // The symbols' own codes, their lengths run-length coded (7.4.3.1.7).
    const runs = new Huffman(Array.from({ length: 35 }, (_, low) => ({ low, len: r.bits(4), extra: 0 }))), lens = [];
    while (lens.length < symbols.length) {
      const c = runs.read(r);
      if (c < 32) { lens.push(c); continue; }
      if (c === 32 && !lens.length) throw bad('the symbol codes');
      const value = c === 32 ? lens.at(-1) : 0;
      for (let n = c === 32 ? r.bits(2) + 3 : c === 33 ? r.bits(3) + 3 : r.bits(7) + 11; n--;) lens.push(value);
    }
    r.align();
    codes = new Huffman(lens.slice(0, symbols.length).map((len, low) => ({ low, len, extra: 0 })));
  }
  const codeLen = log2up(symbols.length);
  return text({
    w: info.w, h: info.h, count, strips: 1 << (flags >> 2 & 3), symbols, corner: flags >> 4 & 3, transposed: !!(flags >> 6 & 1), op: flags >> 7 & 3, fill: flags >> 9 & 1,
    offset: (flags >> 10 & 31) << 27 >> 27, refine: refines && { template: rtemplate, at }, huff: H, codes, codeLen,
  }, { ar: huff ? null : new Arith(r.data, r.p, r.end), ints: intContexts(), idContexts: new Uint8Array(2 << codeLen), r, cxRefine: refineContexts() });
}

// ── Halftones (6.6, 6.7): a grid of patterns picked by a grey value ──
function patternDict(r) {
  const flags = r.u8(), pw = r.u8(), ph = r.u8(), n = r.u32() + 1, template = flags >> 1 & 3, w = n * pw;
  if (!pw || !ph) throw bad('a pattern size');
  const at = [[-pw, 0], ...GENERIC[0].at.slice(1)];
  const all = flags & 1 ? decodeFax(r.data, { k: -1, columns: w, rows: ph, start: r.p, end: r.end }) : generic(new Arith(r.data, r.p, r.end), genericContexts(), w, ph, { template, at });
  return Array.from({ length: n }, (_, i) => cut(all, i * pw, pw));
}
function halftone(r, info, patterns) {
  const flags = r.u8(), mmr = flags & 1, template = flags >> 1 & 3, gw = r.u32(), gh = r.u32(), gx = r.i32(), gy = r.i32(), rx = r.u16(), ry = r.u16();
  if (!patterns?.length) throw bad('missing patterns');
  const out = bitmap(info.w, info.h, flags >> 7), { w: pw, h: ph } = patterns[0], values = new Int32Array(bitmap(gw, gh).d.length);
  const place = (m, n) => [(gx + m * ry + n * rx) >> 8, (gy + m * rx - n * ry) >> 8];
  let skip = null;
  if (flags & 8) {
    skip = new Uint8Array(gw * gh);
    for (let m = 0; m < gh; m++) for (let n = 0; n < gw; n++) { const [x, y] = place(m, n); if (x + pw <= 0 || x >= info.w || y + ph <= 0 || y >= info.h) skip[m * gw + n] = 1; }
  }
  // Bit planes of the grey values, most significant first, Gray coded.
  const ar = mmr ? null : new Arith(r.data, r.p, r.end), cx = genericContexts(), at = [[template < 2 ? 3 : 2, -1], ...GENERIC[0].at.slice(1)];
  let above = null;
  for (let j = log2up(patterns.length); j--;) {
    let plane;
    if (mmr) { plane = decodeFax(r.data, { k: -1, columns: gw, rows: gh, start: r.p, end: r.end }); r.p = plane.end; } else plane = generic(ar, cx, gw, gh, { template, at, skip });
    for (let i = 0; i < values.length; i++) { if (above) plane.d[i] ^= above.d[i]; values[i] = values[i] * 2 + plane.d[i]; }
    above = plane;
  }
  for (let m = 0; m < gh; m++) for (let n = 0; n < gw; n++) { const [x, y] = place(m, n); compose(out, patterns[Math.min(values[m * gw + n], patterns.length - 1)], x, y, flags >> 4 & 7); }
  return out;
}

// ── Segments (7.2) ──
function segments(data) {
  const out = [], r = new Reader(data);
  while (r.p + 11 <= r.end) {
    const number = r.u32(), flags = r.u8(), type = flags & 63;
    let count = r.u8() >> 5;
    if (count === 7) { r.p--; count = r.u32() % 2 ** 29; r.p += (count + 8) >> 3; }
    if (count > r.end) throw bad('a segment header');
    const refs = Array.from({ length: count }, () => (number <= 256 ? r.u8() : number <= 65536 ? r.u16() : r.u32()));
    if (flags & 64) r.u32(); else r.u8();
    let len = r.u32();
    const start = r.p;
    if (len === 0xffffffff) {
      // Only a generic region may leave its length open: it ends with a mark and its number of rows.
      if (type !== 38) throw bad('a segment length');
      const [a, b] = data[start + 17] & 1 ? [0, 0] : [0xff, 0xac];
      let p = start + 18;
      while (p + 6 < r.end && !(data[p] === a && data[p + 1] === b)) p++;
      len = p + 6 - start;
      out.push({ number, type, refs, start, end: Math.min(start + len, r.end), open: true });
    } else out.push({ number, type, refs, start, end: Math.min(start + len, r.end) });
    r.p = start + len;
  }
  return out;
}

/**
 * Decodes one page. globals: the bytes of the shared segments (a PDF's
 * /JBIG2Globals), if any. Damage part-way keeps what was drawn before it; a page
 * with nothing on it is a BitmapError.
 */
export function decodeJbig2(data, globals = null) {
  const made = new Map(); // what each segment holds for the ones that refer to it
  work = WORK;
  let page = null, fill = 0, open = false, drawn = 0;
  const grow = (h) => { if (h > page.h) { const taller = bitmap(page.w, h, fill); taller.d.set(page.d); page = taller; } };
  const draw = (seg, info, b, waits) => {
    if (waits) { made.set(seg.number, { region: b }); return; }
    if (!page) throw bad('no page');
    if (open) grow(info.y + b.h);
    compose(page, b, info.x, info.y, info.op);
    drawn++;
  };
  const segment = (seg, bytes) => {
    const r = new Reader(bytes, seg.start, seg.end), refs = seg.refs.map((n) => made.get(n)).filter(Boolean);
    const region = () => ({ w: r.u32(), h: r.u32(), x: r.i32(), y: r.i32(), op: r.u8() & 7 });
    const has = () => ({ symbols: refs.flatMap((x) => x.symbols || []), tables: refs.filter((x) => x.table).map((x) => x.table), last: refs.findLast((x) => x.contexts)?.contexts });
    switch (seg.type) {
      case 0: made.set(seg.number, symbolDict(r, has())); break;
      case 4: case 6: case 7: { const info = region(); draw(seg, info, textRegion(r, info, has()), seg.type === 4); break; }
      case 16: made.set(seg.number, { patterns: patternDict(r) }); break;
      case 20: case 22: case 23: { const info = region(); draw(seg, info, halftone(r, info, refs.find((x) => x.patterns)?.patterns), seg.type === 20); break; }
      case 36: case 38: case 39: {
        const info = region(), flags = r.u8(), template = flags >> 1 & 3;
        if (seg.open) { r.end -= 4; info.h = Math.min(info.h, new Reader(bytes, r.end, r.end + 4).u32()); }
        if (flags & 1) { draw(seg, info, decodeFax(bytes, { k: -1, columns: info.w, rows: info.h, start: r.p, end: r.end }), seg.type === 36); break; }
        if (flags & 16) throw new BitmapError('the JBIG2 data uses an extended template');
        const at = pairs(r, template ? 1 : 4);
        draw(seg, info, generic(new Arith(bytes, r.p, r.end), genericContexts(), info.w, info.h, { template, at, typical: !!(flags & 8) }), seg.type === 36);
        break;
      }
      case 40: case 42: case 43: {
        const info = region(), flags = r.u8(), template = flags & 1, at = template ? undefined : pairs(r, 2), from = refs.find((x) => x.region)?.region;
        if (!from && !page) throw bad('no page');
        // Without a region to refine, it refines what the page shows there.
        const [ref, dx, dy] = from ? [from, 0, 0] : [page, -info.x, -info.y];
        const b = refine(new Arith(bytes, r.p, r.end), refineContexts(), info.w, info.h, ref, dx, dy, { template, at, typical: !!(flags & 2) });
        draw(seg, from ? info : { ...info, op: 4 }, b, seg.type === 40);
        break;
      }
      case 48: {
        if (page) throw bad('a second page');
        const w = r.u32(), h = r.u32();
        r.p += 8;
        const flags = r.u8();
        fill = flags >> 2 & 1; open = h === 0xffffffff;
        page = bitmap(w, open ? 0 : h, fill);
        break;
      }
      case 50: if (open && page) grow(r.u32() + 1); break;
      case 53: made.set(seg.number, { table: tableSegment(r) }); break;
      default: // end marks, profiles and comments draw nothing
    }
  };
  let failed = null;
  try {
    if (globals) for (const s of segments(globals)) segment(s, globals);
    for (const s of segments(data)) { if (s.type === 49) break; segment(s, data); }
  } catch (e) { failed = e; }
  if (!page || (failed && !drawn)) throw failed instanceof BitmapError ? failed : failed ? bad(failed.message) : bad('no page');
  return { ...page, partial: !!failed };
}
