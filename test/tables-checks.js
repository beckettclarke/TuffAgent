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

  await check('table write: a column the grid has not drawn is refused, not written elsewhere', async () => {
    // The Orders grid's columns 7–8 are declared but never drawn; its cells are read-only anyway.
    try { await T.tableWrite({ table: 2, edits: [{ row: 1, column: 2, value: 'x' }] }); return 'wrote a read-only cell'; }
    catch (e) { return has(e.message, 'read-only'); }
  });

  return out.sort((a, b) => a.pass - b.pass);
};
