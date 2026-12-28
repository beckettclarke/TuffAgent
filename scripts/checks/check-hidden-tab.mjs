#!/usr/bin/env node
// How long tools take on a tab the user isn't looking at, as a real browser
// runs it. A run locked to a tab keeps working there while the user reads
// another one, and the browser throttles that hidden tab: its timers run at most
// once a second, requestAnimationFrame stops, and after five minutes hidden its
// timers wake about once a minute. The timing benches launch with throttling
// switched off (bench-replay.mjs NO_THROTTLE_FLAGS), so none of them can see it.
//
//   node scripts/check-hidden-tab.mjs [--rounds 3] [--max-ms 5000] [--long [seconds]]
//                                     [--trusted] [--ext /build] [--chrome /path] [--headed] [--harness-flags]
//
// A failure with a high load (printed with the results) is not a wait of ours. At
// a load of 140 to 200 on 8 cores, hidden calls took 2 to 15 s, and the time was
// inside single script calls: one get_text, which waits for nothing, took 2.4 s
// hidden and 17 ms active. The browser gives a hidden tab's process little of a
// busy machine. Run it again with the machine idle before looking for a cause.
//
// Times read_page, get_text, click and wait on the same page while it is the
// active tab and while another tab is in front of it, turn about, and prints the
// median of each. Before every timing it checks document.hidden in the page, so
// a hidden run really is hidden (the check fails if not).
//
// --max-ms     fail when a hidden median is above this (default 5000: generous,
//              so only a real stall fails; the active tab takes well under 200).
// --long       also time each tool once after the tab has been hidden for a long
//              time. Chrome waits 5 minutes before limiting a hidden tab's timers
//              to once a minute; this shortens that to 10 s (IntensiveWakeUpThrottling
//              grace_period_seconds) and waits `seconds` (default 75) hidden first.
//              Same --max-ms bound.
// --trusted    run with Trusted input (DevTools) on, the panel's default. Off by
//              default: the content-script path, where the throttling shows.
// --harness-flags  launch with throttling switched off, as the benches do, for comparison.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser, launch, waitFor, extensionId, targets, openPanelWindow, intensiveThrottlingAfter, median } from '../bench/bench-replay.mjs';

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def; };
const ext = path.resolve(opt('ext', path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')));
const rounds = Math.max(1, +opt('rounds', 3) || 3);
const maxMs = Math.max(1, +opt('max-ms', 5000) || 5000);
const long = argv.includes('--long') ? Math.max(15, +opt('long', 75) || 75) : 0;
const GRACE = 10;
const trusted = argv.includes('--trusted');
const realThrottling = !argv.includes('--harness-flags');

const rows = (n) => Array.from({ length: n }, (_, i) => `<div class="card"><h3>Product ${i}</h3><p>Component ${i}: mounting tape, 25 pieces</p><button onclick="this.textContent='Added ${i}'">Add ${i}</button></div>`).join('');
const PAGES = {
  '/work': `<!doctype html><title>Work</title><h1>Products</h1>${rows(40)}`,
  '/front': '<!doctype html><title>Front</title><p>The user is reading this tab.',
};
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(PAGES[q.url] || '<title>x</title>'); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const bin = findBrowser(opt('chrome', null));
if (!bin) { console.error('No Chromium found. Set CHROME_BIN or pass --chrome.'); process.exit(2); }
const b = await launch(bin, ext, { headed: argv.includes('--headed'), size: [1300, 900], realThrottling, extraArgs: long ? [intensiveThrottlingAfter(GRACE)] : [] });
const T0 = Date.now();
const say = (m) => console.error(`[${((Date.now() - T0) / 1000).toFixed(0)}s] ${m}`);
say('browser started');
let failed = false;
const open = [];
// Stopped from outside (Ctrl+C, a time limit): close the browser this started.
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { b.close(); server.close(); process.exit(1); });
try {
  const id = extensionId(ext);
  await waitFor(async () => (await targets(b.port)).some((t) => t.url.includes(id)), { what: 'the extension to load', timeout: 60000 });
  say('extension loaded');
  const { root, panel } = await openPanelWindow(b.port, id); open.push(root, panel);
  say('panel open in its own window');
  await panel.send('Runtime.enable');
  panel.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'info') console.log(p.args.map((a) => a.value).join(' ')); });

  // Runs in the panel: the tools are the extension's own, driven as a run drives them.
  const inPanel = async ({ base, rounds, long, grace, trusted, CALL_LIMIT_MS }) => {
    const t = await import('/src/tools/tools.js');
    t.bindRun(new AbortController().signal);
    Object.assign(t.agent, { trusted, overlay: false, approve: null });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const mine = (await chrome.tabs.getCurrent()).windowId;
    const win = (await chrome.windows.getAll()).find((w) => w.id !== mine).id;
    const work = (await chrome.tabs.create({ url: `${base}/work`, active: true, windowId: win })).id;
    const front = (await chrome.tabs.create({ url: `${base}/front`, active: false, windowId: win })).id;
    await t.setLockedTab(work);
    await sleep(1500);
    // A call that never comes back is reported as one, not left to hang the check.
    const capped = (p) => Promise.race([p, sleep(CALL_LIMIT_MS).then(() => { throw new Error(`no answer in ${CALL_LIMIT_MS / 1000} s (the check gave up on it)`); })]);
    const hiddenNow = async () => (await chrome.scripting.executeScript({ target: { tabId: work }, func: () => document.hidden }))[0].result;
    // The debugger, once a tool attaches it (always with Trusted input, and as a
    // fallback without), turns on focus emulation, and while it is attached the
    // page says it is visible: let go first, so each group starts as the user's
    // browser has it. A group whose tab isn't in the state wanted is skipped and
    // fails the check.
    const attached = async () => (await chrome.debugger.getTargets()).some((x) => x.tabId === work && x.attached);
    const notAsWanted = [];
    const show = async (where) => {
      await t.detachAll?.();
      await chrome.tabs.update(where === 'active' ? work : front, { active: true });
      await sleep(400);
      const h = await hiddenNow();
      if (h === (where === 'hidden')) return true;
      notAsWanted.push(`${where}: document.hidden was ${h}${(await attached()) ? ' (debugger still attached)' : ''}`);
      return false;
    };
    let n = 0, shownAfter = 0;
    const CALLS = [
      ['read_page', () => ({ viewport_only: true })],
      ['get_text', () => ({ query: 'Product 7' })],
      ['click', () => ({ target: `Add ${(n++ % 30) + 1}` })],
      ['wait', () => ({ text: 'Product 3', timeout_ms: 5000 })],
    ];
    const ms = {}, errors = [];
    const time = async (key, name, args) => {
      const t0 = performance.now();
      try { await capped(t.exec(name, { tab_id: work, ...args })); } catch (e) { errors.push(`${key}: ${String(e.message).slice(0, 140)}`); }
      const took = Math.round(performance.now() - t0);
      (ms[key] ||= []).push(took);
      console.info(`  ${key} ${took} ms`);
      return took;
    };
    for (let k = 0; k < rounds; k++) {
      for (const where of k % 2 ? ['hidden', 'active'] : ['active', 'hidden']) {
        if (!(await show(where))) continue;
        for (const [name, args] of CALLS) await time(`${where} ${name}`, name, args());
        if (where === 'hidden' && !(await hiddenNow())) shownAfter++;
      }
      console.info(`round ${k + 1}/${rounds} done`);
    }
    if (long && await show('hidden')) {
      console.info(`hidden for ${long} s (timers limited to about once a minute after ${grace} s)…`);
      await sleep(long * 1000);
      if (!(await hiddenNow())) notAsWanted.push('long-hidden: the tab was not hidden after the wait');
      else for (const [name, args] of CALLS) console.info(`long-hidden ${name}: ${await time(`long-hidden ${name}`, name, args())} ms`);
    }
    await chrome.tabs.update(work, { active: true });
    await t.detachAll?.();
    return { ms, errors, shownAfter, notAsWanted };
  };
  const budget = ((rounds * 8 + 4) * 95 + long + 120) * 1000;
  const res = await panel.evaluate(`return (${inPanel})(${JSON.stringify({ base, rounds, long, grace: GRACE, trusted, CALL_LIMIT_MS: 90000 })});`, { timeout: budget });

  console.log(`\n${realThrottling ? 'real-browser throttling' : 'harness flags (throttling off)'} · trusted input ${trusted ? 'on' : 'off'} · ${rounds} round(s) · load ${os.loadavg()[0].toFixed(1)}`);
  console.log(`${'tool'.padEnd(10)} ${'active'.padStart(8)} ${'hidden'.padStart(8)} ${'hidden max'.padStart(10)}${long ? ' long-hidden'.padStart(13) : ''}   (median ms; max of the hidden calls)`);
  for (const name of ['read_page', 'get_text', 'click', 'wait']) {
    const a = median(res.ms[`active ${name}`] || []), h = median(res.ms[`hidden ${name}`] || []);
    const l = long ? res.ms[`long-hidden ${name}`]?.[0] : null;
    const over = h > maxMs || (l != null && l > maxMs);
    if (over) failed = true;
    console.log(`${name.padEnd(10)} ${String(Math.round(a)).padStart(8)} ${String(Math.round(h)).padStart(8)} ${String(Math.max(0, ...(res.ms[`hidden ${name}`] || []))).padStart(10)}${long ? String(l).padStart(13) : ''}   ${h && a ? `${(h / Math.max(a, 1)).toFixed(1)}× hidden vs active` : ''}${over ? `  OVER ${maxMs} ms` : ''}`);
  }
  for (const e of res.errors) console.log(`error  ${e}`);
  for (const e of res.notAsWanted) console.log(`FAIL   tab not in the state wanted, group skipped: ${e}`);
  if (res.notAsWanted.length) failed = true;
  if (res.shownAfter) console.log(`note   in ${res.shownAfter} of ${rounds} hidden group(s) the page said it was visible after the calls (focus emulation from trusted input)`);
  console.log(failed ? `FAIL (see above; bound ${maxMs} ms)` : `PASS (bound ${maxMs} ms)`);
} catch (e) {
  failed = true;
  console.error(`FAIL: ${e.message || e}`);
} finally {
  for (const c of open) c.close();
  b.close(); server.close();
}
process.exit(failed ? 1 : 0);
