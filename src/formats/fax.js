// CCITT fax decoding (ITU-T T.4 and T.6: Group 3 one- and two-dimensional, and
// Group 4), as PDF's CCITTFaxDecode uses it and as JBIG2 does for its MMR parts.
// Bytes in, a bitmap out: { w, h, d } with one byte per pixel in d, 1 = black,
// and `partial` when some rows are lost.
// No dependency and no DOM.

export class BitmapError extends Error {}
export const MAX_PIXELS = 120e6;

const split = (s) => s.trim().split(/\s+/);
// Code words by run length: 0–63 in order, then the make-up codes 64, 128 … 1728.
const WHITE = split(`00110101 000111 0111 1000 1011 1100 1110 1111 10011 10100 00111 01000 001000 000011 110100 110101
  101010 101011 0100111 0001100 0001000 0010111 0000011 0000100 0101000 0101011 0010011 0100100 0011000 00000010 00000011 00011010
  00011011 00010010 00010011 00010100 00010101 00010110 00010111 00101000 00101001 00101010 00101011 00101100 00101101 00000100 00000101 00001010
  00001011 01010010 01010011 01010100 01010101 00100100 00100101 01011000 01011001 01011010 01011011 01001010 01001011 00110010 00110011 00110100
  11011 10010 010111 0110111 00110110 00110111 01100100 01100101 01101000 01100111 011001100 011001101 011010010 011010011 011010100 011010101
  011010110 011010111 011011000 011011001 011011010 011011011 010011000 010011001 010011010 011000 010011011`);
const BLACK = split(`0000110111 010 11 10 011 0011 0010 00011 000101 000100 0000100 0000101 0000111 00000100 00000111 000011000
  0000010111 0000011000 0000001000 00001100111 00001101000 00001101100 00000110111 00000101000 00000010111 00000011000 000011001010 000011001011 000011001100 000011001101 000001101000 000001101001
  000001101010 000001101011 000011010010 000011010011 000011010100 000011010101 000011010110 000011010111 000001101100 000001101101 000011011010 000011011011 000001010100 000001010101 000001010110 000001010111
  000001100100 000001100101 000001010010 000001010011 000000100100 000000110111 000000111000 000000100111 000000101000 000001011000 000001011001 000000101011 000000101100 000001011010 000001100110 000001100111
  0000001111 000011001000 000011001001 000001011011 000000110011 000000110100 000000110101 0000001101100 0000001101101 0000001001010 0000001001011 0000001001100 0000001001101 0000001110010 0000001110011 0000001110100
  0000001110101 0000001110110 0000001110111 0000001010010 0000001010011 0000001010100 0000001010101 0000001011010 0000001011011 0000001100100 0000001100101`);
// 1792, 1856 … 2560, for both colours.
const LONG = split('00000001000 00000001100 00000001101 000000010010 000000010011 000000010100 000000010101 000000010110 000000010111 000000011100 000000011101 000000011110 000000011111');

// The next 13 bits → run length * 16 + code length; 0 = no such code.
const TABLE_BITS = 13;
function runTable(codes) {
  const t = new Uint16Array(1 << TABLE_BITS);
  const add = (code, run) => { const free = TABLE_BITS - code.length; t.fill(run * 16 + code.length, parseInt(code, 2) << free, (parseInt(code, 2) + 1) << free); };
  codes.forEach((c, i) => add(c, i < 64 ? i : (i - 63) * 64));
  LONG.forEach((c, i) => add(c, 1792 + i * 64));
  return t;
}
let tables = null;

// Two-dimensional modes: the next 7 bits → mode * 8 + code length. Vertical modes are V-3…V+3 as 1…7.
const PASS = 8, HORIZ = 9;
const MODES = new Uint8Array(128);
for (const [code, mode] of [['1', 4], ['011', 5], ['000011', 6], ['0000011', 7], ['010', 3], ['000010', 2], ['0000010', 1], ['0001', PASS], ['001', HORIZ]]) {
  const free = 7 - code.length, at = parseInt(code, 2) << free;
  MODES.fill(mode * 8 + code.length, at, at + (1 << free));
}

class Bits {
  constructor(data, start, end) { this.data = data; this.pos = start * 8; this.end = end * 8; }
  // The next n (at most 16) bits, without moving; zeros past the end.
  peek(n) {
    const i = this.pos >> 3, d = this.data, last = this.end >> 3;
    const v = ((i < last ? d[i] : 0) << 16) | ((i + 1 < last ? d[i + 1] : 0) << 8) | (i + 2 < last ? d[i + 2] : 0);
    return (v >> (24 - (this.pos & 7) - n)) & ((1 << n) - 1);
  }
  align() { this.pos = (this.pos + 7) & ~7; }
  // An end-of-line code, with any fill zeros before it.
  eol() {
    let p = this.pos;
    while (p < this.end && !((this.data[p >> 3] >> (7 - (p & 7))) & 1)) p++;
    if (p >= this.end || p - this.pos < 11) return false;
    this.pos = p + 1;
    return true;
  }
  // On to the next end-of-line code, after damage.
  resync() {
    while (this.pos < this.end) {
      const save = this.pos;
      if (this.eol()) return true;
      this.pos = save + 1;
    }
    return false;
  }
}

function run(bits, colour) {
  const table = tables[colour];
  for (let total = 0; ;) {
    const hit = table[bits.peek(TABLE_BITS)];
    if (!hit || bits.pos >= bits.end) return -1;
    bits.pos += hit & 15;
    total += hit >> 4;
    if (hit >> 4 < 64) return total;
  }
}

/**
 * Decodes a fax-coded bitmap. k < 0: Group 4; 0: Group 3 one-dimensional; > 0:
 * mixed. Rows that are missing or damaged past recovery stay white; no readable
 * row at all is a BitmapError. `end` in the result is the byte after the data.
 */
export function decodeFax(data, { k = 0, columns = 1728, rows, byteAlign = false, start = 0, end = data.length } = {}) {
  if (!(columns > 0 && rows > 0) || columns * rows > MAX_PIXELS) throw new BitmapError('the fax image has no usable size');
  tables ||= [runTable(WHITE), runTable(BLACK)];
  const bits = new Bits(data, start, end), d = new Uint8Array(columns * rows);
  // Where the colour changes along a row (even entries: white to black), then `columns` four times.
  let ref = new Int32Array(columns + 8).fill(columns), cur = new Int32Array(columns + 8), n = 0, good = 0;
  const change = (at) => {
    const x = Math.min(at, columns);
    if (n && cur[n - 1] === x) n--; else if (n < columns + 4) cur[n++] = x;
  };
  const oneD = () => {
    for (let x = 0, colour = 0; x < columns; colour ^= 1) {
      const r = run(bits, colour);
      if (r < 0) return false;
      change(x += r);
    }
    return true;
  };
  const twoD = () => {
    for (let a0 = -1, colour = 0, b = 0; a0 < columns;) {
      while (b > 0 && ref[b - 1] > a0) b--;
      while (ref[b] <= a0) b++;
      if ((b & 1) !== colour) b++;
      const hit = MODES[bits.peek(7)], mode = hit >> 3;
      if (!hit || bits.pos >= bits.end) return false;
      bits.pos += hit & 7;
      if (mode === PASS) a0 = ref[b + 1];
      else if (mode === HORIZ) {
        const r1 = run(bits, colour), r2 = r1 < 0 ? -1 : run(bits, colour ^ 1);
        if (r2 < 0) return false;
        a0 = Math.max(a0, 0) + r1;
        change(a0);
        change(a0 += r2);
      } else {
        const a1 = ref[b] + mode - 4;
        if (a1 < Math.max(a0, 0)) return false;
        change(a0 = a1);
        colour ^= 1;
      }
    }
    return true;
  };
  let y = 0;
  for (; y < rows; y++) {
    let line = k < 0;
    if (k < 0) {
      if (byteAlign) bits.align();
      if (bits.eol()) break; // end of the block
    } else {
      let marked = bits.eol();
      if (!marked && byteAlign) { bits.align(); marked = bits.eol(); }
      if (k > 0) { line = !bits.peek(1); bits.pos++; }
      if (marked && bits.peek(12) === 1) break; // two end-of-line codes: end of the page
    }
    if (bits.pos >= bits.end) break;
    n = 0;
    if (!(line ? twoD() : oneD())) {
      // Without line marks nothing after the damage can be placed.
      if (k < 0 || !bits.resync()) break;
      bits.pos -= 12;
      if (y) d.copyWithin(y * columns, (y - 1) * columns, y * columns);
      continue;
    }
    good++;
    cur.fill(columns, n, n + 4);
    for (let i = 0; i < n; i += 2) d.fill(1, y * columns + cur[i], y * columns + cur[i + 1]);
    [ref, cur] = [cur, ref];
  }
  if (!good) throw new BitmapError('the fax data is damaged');
  if (k < 0 && y === rows && bits.eol()) bits.eol();
  bits.align();
  return { w: columns, h: rows, d, end: Math.min(bits.pos >> 3, end), partial: good < rows };
}
