// Joining the screens of a long grid read by scrolling it (tools.js, table
// read with from_row). Each screen is the rows the grid had drawn then, as
// content.js tableSlice gives them: { n, key, top, h, line }. A row is known
// again by, in order of trust:
//   - its number (aria-rowindex), when every row has one;
//   - its row key (row-id, data-id, …), when every row has one;
//   - otherwise by overlap: the new screen's first rows must repeat the last
//     screen's rows word for word. Rows that look exactly alike make more than
//     one fit; their place in the grid (top) decides, and when it can't, the
//     read stops there and says so rather than drop or double a row.
// A screen that shares no row with the one before is a gap: rows between
// them may be missing, so the read stops there too.
export class TableCollector {
  constructor() {
    this.mode = null; // 'index' | 'key' | 'overlap'
    this.list = []; // rows in order (key and overlap modes)
    this.byN = new Map(); // index mode: n → row
    this.keyAt = new Map(); // key mode: key → row
    this.prevLen = 0; // overlap mode: rows of the last screen, at the end of list
    this.problem = ''; // why the rows can't be joined further
    this.lookAlike = 0; // look-alike rows placed by where they sit
  }

  // Adds one screen; returns how many rows were new.
  add(rows) {
    if (this.problem || !rows.length) return 0;
    if (!this.mode) this.mode = rows.every((r) => r.n != null) ? 'index' : rows.every((r) => r.key) ? 'key' : 'overlap';
    if (this.mode === 'index') return this.addIndexed(rows);
    if (this.mode === 'key') return this.addKeyed(rows);
    return this.addOverlap([...rows].sort((a, b) => a.top - b.top));
  }

  addIndexed(rows) {
    let added = 0;
    for (const r of rows) {
      if (r.n == null) { this.problem = 'some rows the grid drew had no row number'; return added; }
      if (!this.byN.has(r.n)) { this.byN.set(r.n, r); added++; }
    }
    return added;
  }

  addKeyed(rows) {
    if (rows.some((r) => !r.key)) { this.problem = 'some rows the grid drew had no row key'; return 0; }
    const known = rows.findIndex((r) => this.keyAt.has(r.key));
    if (this.list.length && known < 0) { this.problem = gapText(this.list); return 0; }
    let added = 0;
    const insert = (at, r) => { this.list.splice(at, 0, r); this.keyAt.set(r.key, r); added++; };
    // Rows before the first known one go right before it; the rest after the known row before them.
    if (known > 0) { const at = this.list.indexOf(this.keyAt.get(rows[known].key)); for (let i = 0; i < known; i++) insert(at + i, rows[i]); }
    let after = known < 0 ? this.list.length - 1 : this.list.indexOf(this.keyAt.get(rows[known].key));
    for (let i = Math.max(0, known); i < rows.length; i++) {
      const r = rows[i];
      if (this.keyAt.has(r.key)) { after = this.list.indexOf(this.keyAt.get(r.key)); continue; }
      insert(after + 1, r);
      after++;
    }
    return added;
  }

  addOverlap(rows) {
    const list = this.list;
    if (!list.length) { list.push(...rows); this.prevLen = rows.length; return rows.length; }
    const start = list.length - this.prevLen;
    const fits = [];
    for (let o = start; o < list.length; o++) {
      const k = Math.min(rows.length, list.length - o);
      let ok = true;
      for (let j = 0; j < k && ok; j++) ok = list[o + j].line === rows[j].line;
      if (ok) fits.push(o);
    }
    // Where the grid put them agrees too (a row keeps its place in the scrolled content).
    const placed = fits.filter((o) => Math.abs(list[o].top - rows[0].top) <= 2);
    let o;
    // A single row repeated at a different place is as likely a coincidence as an overlap.
    if (fits.length === 1 && (placed.length || list.length - fits[0] > 1)) o = fits[0];
    else if (fits.length > 1 && placed.length === 1) { o = placed[0]; this.lookAlike++; }
    else if (fits.length > 1) { this.problem = `rows after row ${start + 1} look exactly like their neighbours and could not be told apart, so some may be missing or doubled`; return 0; }
    else { this.problem = gapText(list); return 0; }
    const fresh = rows.slice(list.length - o);
    list.push(...fresh);
    this.prevLen = rows.length;
    return fresh.length;
  }

  // The rows in order, each with its number: its own in index mode, else its
  // place in what was collected (1 = the first row read).
  rows() {
    if (this.mode === 'index') return [...this.byN.values()].sort((a, b) => a.n - b.n);
    return this.list.map((r, i) => ({ ...r, n: i + 1 }));
  }
}

const gapText = (list) => `the grid's next screen shared no row with the last one, so rows after row ${list.length} may be missing`;

// Row numbers [1..total] (or from..) not in have, as "3–7, 9 and 12–14".
export function rowSpans(nums) {
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(i === j ? `${nums[i]}` : `${nums[i]}–${nums[j]}`);
    i = j;
  }
  return out.length > 1 ? `${out.slice(0, -1).join(', ')} and ${out[out.length - 1]}` : out[0] || '';
}
