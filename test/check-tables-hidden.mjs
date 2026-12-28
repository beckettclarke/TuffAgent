#!/usr/bin/env node
// table read with from_row through the real extension: the panel's tools.js
// scrolls each long grid in test/tables.html and joins the screens, on the
// active tab and on a tab hidden behind another, as a real browser throttles it
// (timers once a second, no animation frames; content.js's waits are woken by
// the panel). Checks every row read against the grid's own data (window.G),
// that "all rows" is claimed only when true, and that each grid is put back.
//
//   node test/check-tables-hidden.mjs [--only active|hidden] [--chrome /path] [--headed]
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser, launch, waitFor, extensionId, targets, openPanelWindow } from '../scripts/bench-replay.mjs';
import { startStaticServer } from '../scripts/run-browser-checks.mjs';

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def; };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = findBrowser(opt('chrome', null));
if (!bin) { console.error('No Chromium found. Set CHROME_BIN or pass --chrome.'); process.exit(2); }
const { server, baseUrl } = await startStaticServer(ROOT);
const b = await launch(bin, ROOT, { headed: argv.includes('--headed'), size: [1300, 900], realThrottling: true });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { b.close(); server.close(); process.exit(1); });
const open = [];
let failed = false;
try {
  const id = extensionId(ROOT);
  await waitFor(async () => (await targets(b.port)).some((t) => t.url.includes(id)), { what: 'the extension to load', timeout: 90000 });
  const { root, panel } = await openPanelWindow(b.port, id); open.push(root, panel);
  await panel.send('Runtime.enable');
  panel.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'info') console.log(p.args.map((a) => a.value).join(' ')); });

  const inPanel = async ({ base, only }) => {
    const t = await import('/src/tools/tools.js');
    t.bindRun(new AbortController().signal);
    Object.assign(t.agent, { trusted: false, overlay: false, approve: null });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const mine = (await chrome.tabs.getCurrent()).windowId;
    const win = (await chrome.windows.getAll()).find((w) => w.id !== mine).id;
    const work = (await chrome.tabs.create({ url: `${base}/test/fixtures/tables.html`, active: true, windowId: win })).id;
    const front = (await chrome.tabs.create({ url: `${base}/test/fixtures/fixture.html`, active: false, windowId: win })).id;
    await t.setLockedTab(work);
    await sleep(2000);
    const inPage = async (func, args = []) => (await chrome.scripting.executeScript({ target: { tabId: work }, world: 'MAIN', func, args }))[0].result;
    const out = [];
    const ok = (name, pass, detail = '') => { out.push({ name, pass: !!pass, detail }); console.info(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : `\n     ${detail}`}`); };
    // Every row read must be the grid's row of that number, in order, none twice.
    const truth = (g) => inPage((g) => { const G = window.G[g]; return Array.from({ length: G.n }, (_, i) => G.row(i + 1)); }, [g]);
    const rowsOf = (s) => [...s.matchAll(/^ {2}Row (\d+)(?: \([^)]*\))?: (.*)$/gm)].map((m) => [+m[1], [...m[2].matchAll(/="((?:[^"\\]|\\.)*)"\[/g)].map((x) => JSON.parse(`"${x[1]}"`))]);
    const GRIDS = [
      // [table, G key, from_row, max_rows, what the status must say]
      [2, 'ag', 1, 100, /rows 1–100 of 1000 .*\n {2}Not all rows: stopped at max_rows \(100\)\. Next: table read with from_row:101\./],
      [2, 'ag', 990, 50, /rows 990–1000 of 1000 .*\n {2}Every row from 990 to the last read \(the grid declares 1000\)\./],
      [3, 'rw', 1, 200, /\n {2}Not all rows: stopped at max_rows \(200\)\./],
      [4, 'tv', 1, 200, /\n {2}Not all rows: stopped at max_rows \(200\)\./],
      [5, 'lazy', 1, 200, /rows 1–90 .*\n {2}All 90 rows read \(its top and bottom reached, every screen joined to the last\)\./],
      [6, 'rwk', 1, 200, /rows 1–120 .*\n {2}All 120 rows read \(its top and bottom reached, every screen joined to the last\)\./],
    ];
    for (const where of only ? [only] : ['active', 'hidden']) {
      await chrome.tabs.update(where === 'active' ? work : front, { active: true });
      await sleep(500);
      console.info(`${where}…`);
      const hidden = await inPage(() => document.hidden);
      if (hidden !== (where === 'hidden')) { ok(`${where}: tab state`, false, `document.hidden is ${hidden}`); continue; }
      for (const [table, g, from, max, status] of GRIDS) {
        const name = `${where}: table ${table} (${g}) from_row ${from}`;
        const before = await inPage((g) => { const s = window.G[g].scroller; s.scrollTop = 37; return s.scrollTop; }, [g]);
        const t0 = performance.now();
        let s;
        // A call that never comes back is reported as one, not left to hang the check.
        const capped = (p) => Promise.race([p, sleep(120000).then(() => { throw new Error('no answer in 120 s'); })]);
        try { s = (await capped(t.exec('table', { tab_id: work, action: 'read', table, from_row: from, max_rows: max }))).text; }
        catch (e) { ok(name, false, `threw ${e.message}`); continue; }
        const ms = Math.round(performance.now() - t0);
        const want = await truth(g), got = rowsOf(s);
        const wrong = got.find(([n, cells], i) => n !== from + i || JSON.stringify(cells) !== JSON.stringify(want[n - 1]));
        const after = await inPage((g) => window.G[g].scroller.scrollTop, [g]);
        ok(`${name} (${got.length} rows, ${ms} ms)`, status.test(s) && !wrong && got.length && after === before,
          `${!status.test(s) ? `status: ${s.split('\n').slice(0, 2).join(' / ')} ` : ''}${wrong ? `row ${wrong[0]} is ${JSON.stringify(wrong[1])}, want ${JSON.stringify(want[wrong[0] - 1])} ` : ''}${after !== before ? `scroll ${after}, was ${before}` : ''}`);
      }
      // The lazy grid has loaded everything now; start it afresh for the other tab state.
      await chrome.tabs.reload(work); await sleep(2500);
    }
    await chrome.tabs.update(work, { active: true });
    return out;
  };
  const res = await panel.evaluate(`return (${inPanel})(${JSON.stringify({ base: baseUrl, only: opt('only', '') })});`, { timeout: 600000 });
  const bad = res.filter((r) => !r.pass);
  console.log(`\n${res.length - bad.length} of ${res.length} passed · load ${os.loadavg()[0].toFixed(1)}`);
  if (bad.length) failed = true;
} catch (e) {
  failed = true;
  console.error(`FAIL: ${e.message || e}`);
} finally {
  for (const c of open) c.close();
  b.close(); server.close();
}
process.exit(failed ? 1 : 0);
