// Reading a long grid by scrolling it (table read with from_row): tools.js
// collectTable against simulated grids, and the joining of screens in
// tables.js. The page side (content.js tableSlice) is checked in a real
// browser by test/tables.html + tables-checks.js.
// Run with: node --test test/tables.test.mjs (test/unit.mjs runs it too).
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { TableCollector } from '../../src/tools/tables.js';

const { collectTable, TABLE_COLLECT } = await import('../../src/tools/tools.js');

// A grid that draws only the rows in view, as tableSlice reports it.
// how: 'index' (aria-rowindex), 'key' (row ids) or 'none'.
function grid({ n = 1000, how = 'index', height = () => 30, text = (i) => `Item ${i}`, total = how === 'index' ? n : null, view = 300, y0 = 0, shift = () => 0, draws = () => true, more = null, all = false, lag = 0 } = {}) {
  const g = { n, y: y0, steps: 0, restored: 0, calls: [], loading: 0, drawnY: y0, late: 0 };
  const tops = () => { const t = [0]; for (let i = 1; i <= g.n; i++) t[i] = t[i - 1] + height(i); return t; };
  g.page = async (m, o) => {
    g.calls.push([m, o]);
    if (m === 'tableRestore') { g.y = y0; g.restored++; return true; }
    const t = tops(), max = Math.max(0, t[g.n] - view);
    const scrolled = o.to != null || o.by != null;
    if (o.to != null) g.y = Math.min(max, Math.max(0, o.to));
    if (o.by != null) g.y = Math.min(max, Math.max(0, g.y + o.by));
    const end = scrolled && g.y >= max;
    // A grid that fetches more at its end: busy for two looks, then longer.
    if (more && end && g.n < more.upTo && !g.loading) g.loading = 3;
    else if (g.loading && !--g.loading) g.n = Math.min(more.upTo, g.n + more.page);
    if (scrolled) g.steps++;
    // A grid that draws late (its own timers slowed on a hidden tab): the rows of the old place for `lag` more looks.
    if (scrolled) g.late = lag; else if (g.late) g.late--;
    if (!g.late) g.drawnY = g.y;
    const t2 = tops();
    const rows = [];
    if (draws(g.steps)) {
      for (let i = 1; i <= g.n; i++) {
        if (!all && (t2[i] <= g.drawnY - 30 || t2[i - 1] >= g.drawnY + view + 30)) continue;
        rows.push({ n: how === 'index' ? i : null, key: how === 'key' ? `row-id=r${i * 7}` : null, top: t2[i - 1] + shift(g.steps), h: height(i), label: '', line: `Name=${JSON.stringify(text(i))}[ro]` });
      }
    }
    const tt = tops(), tm = Math.max(0, tt[g.n] - view);
    const fills = rows.some((r) => r.top + r.h >= Math.min(g.y + view, tt[g.n]) - 2);
    return { idx: 2, caption: 'Orders', headers: ['Name'], total, cols: 1, colsDeclared: null, rows, scrolls: true, y: g.y, atTop: g.y <= 0, atBottom: g.y >= tm, view, end, height: tt[g.n], fills, busy: g.loading > 0 };
  };
  return g;
}
// No real waiting in these: the page above answers at once.
const FAST = { ...TABLE_COLLECT, poll: 0, draw: 0, quiet: 0 };
const read = (a, page, limits = FAST) => collectTable(1, a, page, limits, async () => {});
const names = (s) => [...s.matchAll(/^ {2}Row (\d+)(?: \([^)]*\))?: Name="([^"]*)"/gm)].map((m) => [+m[1], m[2]]);

test('numbered rows: a limit says where it stopped and where to go on; the grid is put back', async () => {
  const g = grid({ y0: 900 });
  const s = await read({ table: 2, from_row: 1, max_rows: 200 }, g.page);
  assert.match(s, /^Table 2 \("Orders"\): rows 1–200 of 1000 × 1 cols, collected by scrolling the grid\n {2}Not all rows: stopped at max_rows \(200\)\. Next: table read with from_row:201\./);
  const got = names(s);
  assert.equal(got.length, 200);
  assert.deepEqual(got.map(([n]) => n), Array.from({ length: 200 }, (_, i) => i + 1));
  assert.ok(got.every(([n, t]) => t === `Item ${n}`));
  assert.equal(g.restored, 1);
  assert.equal(g.y, 900);
});

test('numbered rows: from_row goes straight there and says when the last row was reached', async () => {
  const g = grid();
  const s = await read({ table: 2, from_row: 985 }, g.page);
  assert.match(s, /rows 985–1000 of 1000/);
  assert.match(s, /Every row from 985 to the last read \(the grid declares 1000\)\./);
  assert.equal(names(s).length, 16);
  assert.ok(g.calls.filter(([m]) => m === 'tableSlice').length < 10, 'jumped, did not scroll the whole grid');
});

test('numbered rows: all of a short declared grid is "all"', async () => {
  const s = await read({ table: 2, from_row: 1, max_rows: 200 }, grid({ n: 57 }).page);
  assert.match(s, /rows 1–57 of 57/);
  assert.match(s, /All 57 rows read \(the grid declares 57\)\./);
});

test('rows without numbers or keys: joined by overlap, rows of different heights, a run of identical rows placed by where they sit', async () => {
  const g = grid({ n: 150, how: 'none', height: (i) => 24 + (i % 3) * 12, text: (i) => (i >= 60 && i <= 75 ? 'heartbeat ok' : `event ${i}`) });
  const s = await read({ table: 2, from_row: 1, max_rows: 200 }, g.page);
  assert.match(s, /rows 1–150 × 1 cols, collected by scrolling the grid\n {2}All 150 rows read \(its top and bottom reached, every screen joined to the last\)\./);
  assert.match(s, /told apart by where they sit/);
  const got = names(s);
  assert.equal(got.length, 150);
  assert.equal(got.filter(([, t]) => t === 'heartbeat ok').length, 16, 'none dropped or doubled');
});

test('identical rows that their place cannot tell apart stop the read, and it says so', async () => {
  // The layout moves between screens (heights measured late), so place says nothing.
  const g = grid({ n: 150, how: 'none', text: (i) => (i >= 40 && i <= 80 ? 'same' : `event ${i}`), shift: (k) => k * 7 });
  const s = await read({ table: 2, from_row: 1, max_rows: 200 }, g.page);
  assert.match(s, /Not all rows: rows after row \d+ look exactly like their neighbours and could not be told apart, so some may be missing or doubled\./);
  assert.doesNotMatch(s, /All \d+ rows/);
  assert.equal(g.restored, 1);
});

test('a screen that shares no row with the last is a gap, not a join', async () => {
  // Draws only every other screen's rows... then nothing in common.
  const g = grid({ n: 400, how: 'none', view: 300 });
  const page = async (m, o) => (m === 'tableSlice' && o.by ? g.page(m, { ...o, by: o.by * 3 }) : g.page(m, o));
  const s = await read({ table: 2, from_row: 1, max_rows: 200 }, page);
  assert.match(s, /Not all rows: the grid's next screen shared no row with the last one, so rows after row \d+ may be missing\./);
});

test('keyed rows: two that read the same are two rows', async () => {
  const s = await read({ table: 2, from_row: 1, max_rows: 200 }, grid({ n: 120, how: 'key', text: (i) => (i === 40 || i === 41 ? 'Sam Lee' : `Person ${i}`) }).page);
  assert.match(s, /All 120 rows read/);
  assert.equal(names(s).filter(([, t]) => t === 'Sam Lee').length, 2);
  assert.doesNotMatch(s, /told apart/);
});

test('a grid that loads more at its end is followed to its real end', async () => {
  const g = grid({ n: 30, how: 'none', more: { page: 30, upTo: 90 } });
  const s = await read({ table: 2, from_row: 1, max_rows: 200 }, g.page);
  assert.match(s, /All 90 rows read/);
});

test('a table that draws all its rows and fetches more at its end is scrolled to its end, not taken for stuck', async () => {
  const g = grid({ n: 30, how: 'none', all: true, more: { page: 30, upTo: 90 } });
  const s = await read({ table: 2, from_row: 1, max_rows: 200 }, g.page);
  assert.match(s, /All 90 rows read/);
});

test('a grid that draws a few looks late is waited for, not read as stuck or as a gap', async () => {
  for (const how of ['index', 'none']) {
    const s = await read({ table: 2, from_row: 1, max_rows: 60 }, grid({ n: 300, how, lag: 3 }).page, { ...FAST, draw: 5000 });
    assert.match(s, /rows 1–60 .*\n {2}Not all rows: stopped at max_rows \(60\)\./, how);
    assert.deepEqual(names(s).map(([n, t]) => t === `Item ${n}`), Array(60).fill(true));
  }
});

test('a grid that draws nothing new when scrolled (a hidden tab it cannot draw in) is not read as complete', async () => {
  const g = grid({ n: 500, draws: (k) => k === 0 });
  const s = await read({ table: 2, from_row: 1 }, g.page);
  assert.match(s, /Not all rows: the grid drew no new rows when scrolled/);
});

test('bounded by characters and by time', async () => {
  const long = await read({ table: 2, from_row: 1, max_rows: 200 }, grid({ text: (i) => `${'x'.repeat(300)} ${i}` }).page);
  assert.match(long, /Not all rows: stopped at 15000 characters\. Next: table read with from_row:\d+\./);
  assert.ok(long.length < TABLE_COLLECT.chars + 2000, `${long.length} characters`);
  const slow = await read({ table: 2, from_row: 1, max_rows: 200 }, grid({ n: 5000 }).page, { ...FAST, ms: -1 });
  assert.match(slow, /Not all rows: stopped after 0 s\. Next: table read with from_row:\d+\./);
});

test('a stopped run stops the read and still puts the grid back', async () => {
  const g = grid({ y0: 300 });
  let n = 0;
  const page = async (m, o) => { if (m === 'tableSlice' && ++n === 4) throw new DOMException('Stopped', 'AbortError'); return g.page(m, o); };
  await assert.rejects(read({ table: 2, from_row: 1 }, page), { name: 'AbortError' });
  assert.equal(g.restored, 1);
  assert.equal(g.y, 300);
});

test('joining: numbered rows are merged by number, whatever order the screens come in', () => {
  const c = new TableCollector();
  const r = (n) => ({ n, key: null, top: n * 30, h: 30, line: `x${n}` });
  assert.equal(c.add([r(3), r(1), r(2)]), 3);
  assert.equal(c.add([r(2), r(3), r(4)]), 1);
  assert.deepEqual(c.rows().map((x) => x.n), [1, 2, 3, 4]);
});

test('joining: one matching row at another place is not taken for an overlap', () => {
  const c = new TableCollector();
  const r = (top, line) => ({ n: null, key: null, top, h: 30, line });
  c.add([r(0, 'a'), r(30, 'b'), r(60, 'total')]);
  // The next screen starts far below with a row that happens to read the same as the last one.
  assert.equal(c.add([r(900, 'total'), r(930, 'c')]), 0);
  assert.match(c.problem, /shared no row/);
});
