// Checks for the table tool's read on long tables (tables.html): grids that
// draw only the rows in view. A read must say which rows it has and of how
// many, and never present the drawn rows as the whole table.
// Open tables.html and run `await runTableChecks()`; one row per check.
window.runTableChecks = async (only = '') => {
  const T = window.__tuff, G = window.G;
  const out = [];
  const check = async (name, fn) => {
    if (only && !name.toLowerCase().includes(String(only).toLowerCase())) return;
    try {
      const r = await fn();
      out.push({ name, pass: r === true, detail: r === true ? '' : String(r) });
    } catch (e) { out.push({ name, pass: false, detail: 'threw: ' + (e.stack || e.message) }); }
  };
  const has = (s, ...parts) => {
    const miss = parts.filter((p) => !(p instanceof RegExp ? p.test(String(s)) : String(s).includes(p)));
    return miss.length ? `missing ${miss.map(String).join(' / ')} in:\n${String(s).slice(0, 1500)}` : true;
  };
  const lacks = (s, ...parts) => {
    const hit = parts.filter((p) => (p instanceof RegExp ? p.test(String(s)) : String(s).includes(p)));
    return hit.length ? `should not contain ${hit.map(String).join(' / ')}:\n${String(s).slice(0, 1500)}` : true;
  };
  const all = (...rs) => rs.find((r) => r !== true) || true;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const scrollTo = async (g, top) => { g.scroller.scrollTop = top; g.scroller.dispatchEvent(new Event('scroll')); await sleep(80); };
  const rowLines = (s) => String(s).split('\n').filter((l) => /^ {2}Row \d+/.test(l));

  // ── Honest report of what a read holds ──
  await check('plain table: read as before, nothing said about undrawn rows', () => {
    const t = T.tableRead({ table: 1 });
    return all(has(t, 'Table 1 ("Fruit"): 3 rows × 2 cols', 'Row 3 (Lime): Name="Lime"[ro] | Colour="Green"[ro]'), lacks(t, 'drawn', '#'));
  });

  await check('AG Grid style: says which rows of the declared 1000 these are, and how many columns of 8', async () => {
    await scrollTo(G.ag, 0);
    const t = T.tableRead({ table: 2 });
    const lines = rowLines(t);
    return all(
      has(t, /Table 2 \("Orders"\): \d+ of 1000 rows drawn \(rows 1–\d+\) × 6 of 8 cols drawn/, /Not drawn, so not read: rows \d+–1000\./,
        'Headers: 1:ID | 2:Name | 3:Region | 4:Qty | 5:Price | 6:Status',
        'Row 1 #1 (1): ID="1"[ro] | Name="Item 1"[ro] | Region="South"[ro] | Qty="1"[ro] | Price="3"[ro] | Status="Open"[ro]'),
      lines.length >= 10 && lines.length < 30 || `${lines.length} rows`);
  });

  await check('AG Grid style: pinned and centre parts of a row are one row, in row order', async () => {
    await scrollTo(G.ag, 0);
    const lines = rowLines(T.tableRead({ table: 2 }));
    const ids = lines.map((l) => +/ID="(\d+)"/.exec(l)?.[1]);
    const bad = ids.findIndex((n, i) => n !== i + 1);
    return bad < 0 && lines.every((l) => /ID=.*Name=.*Status=/.test(l)) || `rows out of order or split at ${bad}: ${lines.slice(0, 4).join('\n')}`;
  });

  await check('AG Grid style: scrolled to the middle, the rows read are numbered by their place in the grid', async () => {
    await scrollTo(G.ag, 399 * G.ag.h);
    const t = T.tableRead({ table: 2 });
    const r = has(t, /of 1000 rows drawn \(rows 39\d–4\d\d\)/, /Not drawn, so not read: rows 1–39\d and 4\d\d–1000\./, /Row 1 #39\d \(39\d\): ID="39\d"/);
    await scrollTo(G.ag, 0);
    return r;
  });

  await check('react-window style: no row numbers, so the empty room for the rest is what says rows are missing', async () => {
    await scrollTo(G.rw, 0);
    const t = T.tableRead({ table: 3 });
    return all(has(t, /Table 3 \("Log"\): \d+ rows drawn × 2 cols/, /Not drawn, so not read: about \d+ below \(judged from the empty room the grid keeps for them\)/), lacks(t, '#'));
  });

  await check('react-window style: scrolled down, rows above are missing too', async () => {
    await scrollTo(G.rw, 4000);
    const t = T.tableRead({ table: 3 });
    await scrollTo(G.rw, 0);
    return has(t, /about \d+ rows above and \d+ below/);
  });

  await check('TanStack style table: spacer rows are not rows, and the room they keep says rows are missing', async () => {
    await scrollTo(G.tv, 0);
    const t = T.tableRead({ table: 4 });
    const lines = rowLines(t);
    return all(has(t, /Table 4 \("Events"\): \d+ rows drawn × 2 cols/, /about \d+ below/, 'Row 1 (Event 1): Event="Event 1"[ro]'),
      lines.every((l) => /Event="Event \d+"/.test(l)) || `a spacer row was read:\n${lines.join('\n')}`);
  });

  await check('a table whose rows are all drawn says nothing about missing rows', async () => {
    const t = T.tableRead({ table: 5 });
    return all(has(t, 'Table 5 ("Payments"): 30 rows × 2 cols'), lacks(t, 'drawn'));
  });

  await check('table write: a pinned grid row is one row, its cells found by column', async () => {
    try { await T.tableWrite({ table: 2, edits: [{ row: 1, column: 2, value: 'x' }] }); return 'wrote a read-only cell'; }
    catch (e) { return has(e.message, 'read-only'); }
  });

  // ── The page side of a read that scrolls the grid (tools.js collectTable drives it) ──
  await check('slice: numbered rows with their place in the grid; scrolling moves the grid; restore puts it back', async () => {
    await scrollTo(G.ag, 120);
    const a = await T.tableSlice({ table: 2, session: 'c1' });
    // The page side only scrolls; the panel waits for the grid to draw, then looks again.
    const look = async (o) => { await T.tableSlice({ session: 'c1', ...o }); await sleep(150); return T.tableSlice({ session: 'c1' }); };
    const b = await look({ to: 0 });
    const c = await look({ by: 2000 });
    const back = await T.tableRestore({ session: 'c1' });
    const r = all(
      a.idx === 2 && a.total === 1000 && a.cols === 6 && a.colsDeclared === 8 && a.scrolls || `first: ${JSON.stringify({ ...a, rows: a.rows.length })}`,
      b.atTop && b.rows[0].n === 1 && b.rows[0].top === 0 && /^ID="1"\[ro\] \| Name="Item 1"/.test(b.rows[0].line) || `top: ${JSON.stringify(b.rows[0])}`,
      c.y === 2000 && c.rows.some((x) => x.n === Math.floor(2000 / 28) + 2 && x.top === (x.n - 1) * 28) || `after by: y=${c.y} ${JSON.stringify(c.rows[0])}`,
      back === true && G.ag.scroller.scrollTop === 120 || `restored to ${G.ag.scroller.scrollTop}`);
    await scrollTo(G.ag, 0);
    return r;
  });

  await check('slice: rows without numbers carry their place in the scrolled content', async () => {
    await scrollTo(G.rw, 0);
    await T.tableSlice({ table: 3, session: 'c2', by: 1000 });
    const a = await T.tableSlice({ session: 'c2' });
    await T.tableRestore({ session: 'c2' });
    const tops = [0]; for (let n = 1; n <= G.rw.n; n++) tops[n] = tops[n - 1] + G.rw.height(n);
    const bad = a.rows.filter((x) => { const n = +/event (\d+)/.exec(x.line)?.[1]; return n && tops[n - 1] !== x.top; });
    return a.rows.length > 5 && a.rows.every((x) => x.n == null && x.key == null) && !bad.length || `bad: ${JSON.stringify(bad.slice(0, 2))}`;
  });

  await check('slice: at the end of a grid that fetches more, says so and shows the "Loading…" as busy, not as a row', async () => {
    const s0 = G.lazy.loaded;
    const a = await T.tableSlice({ table: 5, session: 'c3', to: 100000 });
    let b = a;
    for (let k = 0; k < 60 && G.lazy.loaded === s0; k++) { await sleep(100); if (b.busy !== false) b = await T.tableSlice({ session: 'c3' }); }
    const c = await T.tableSlice({ session: 'c3' });
    const r = all(a.end && a.busy && a.height > 0 || `at the end: ${JSON.stringify({ end: a.end, busy: a.busy, height: a.height })}`,
      !a.rows.some((x) => /Loading/.test(x.line)) || 'the Loading… row was read as a row',
      G.lazy.loaded === s0 + 30 && c.rows.length === G.lazy.loaded && !c.busy && c.height > a.height && !c.atBottom || `then: loaded ${G.lazy.loaded}, rows ${c.rows.length}, busy ${c.busy}, height ${c.height}`);
    await T.tableRestore({ session: 'c3' });
    return all(r, G.lazy.scroller.scrollTop === 0 || `restored to ${G.lazy.scroller.scrollTop}`);
  });

  return out.sort((a, b) => a.pass - b.pass);
};
