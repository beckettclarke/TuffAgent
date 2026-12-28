#!/usr/bin/env node
// Phase 5 live check: trusted input (the DevTools protocol) on a tab the run is
// locked to while the user looks at another tab. Every DevTools command is
// bounded (CDP_TIMEOUT_MS in tools.js), so nothing here may hang: a click, a
// typed value, a key, a scroll and a screenshot each land on the background tab
// and finish well inside the bound, and the tab the user is on stays active.
//
//   node scripts/check-background-cdp.mjs [--ext /build] [--chrome /path] [--headed] [--harness-flags]
//
// Background tabs are the point, so the browser runs as a user's does: hidden
// tabs throttled (bench-replay.mjs launch realThrottling). --harness-flags
// switches throttling off, as the timing benches do, for comparison. The panel
// is driven over a raw DevTools connection in a window of its own: Playwright's
// connectOverCDP turns on focus emulation, which makes every page say it is
// visible. The check fails unless the work tab really is hidden before the steps.
// For how long each tool takes hidden against active, see check-hidden-tab.mjs.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser, launch, waitFor, extensionId, targets, openPanelWindow } from '../bench/bench-replay.mjs';

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def; };
const ext = path.resolve(opt('ext', path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')));
const realThrottling = !argv.includes('--harness-flags');
const PAGE = `<!doctype html><title>Form</title>
<input id="name" aria-label="Name"><button id="go" onclick="document.title='clicked '+document.querySelector('#name').value">Go</button>
<div style="height:3000px"></div>`;
const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(req.url.startsWith('/other') ? '<title>Other</title><p>Looking here' : PAGE); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const bin = findBrowser(opt('chrome', null));
if (!bin) { console.error('No Chromium found. Set CHROME_BIN or pass --chrome.'); process.exit(2); }
const b = await launch(bin, ext, { headed: argv.includes('--headed'), realThrottling });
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
  panel.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'info') say(p.args.map((a) => a.value).join(' ')); });
  const inPanel = async ({ base, CALL_LIMIT_MS }) => {
    const t = await import('/src/tools/tools.js');
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const mine = (await chrome.tabs.getCurrent()).windowId;
    const win = (await chrome.windows.getAll()).find((w) => w.id !== mine).id;
    const tab = await chrome.tabs.create({ url: `${base}/form`, active: true, windowId: win });
    const front = await chrome.tabs.create({ url: `${base}/other`, active: true, windowId: win });
    await sleep(1500);
    // A call that never comes back is reported as one, not left to hang the check.
    const capped = (p) => Promise.race([p, sleep(CALL_LIMIT_MS).then(() => { throw new Error(`no answer in ${CALL_LIMIT_MS / 1000} s (the check gave up on it)`); })]);
    const hidden = (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => document.hidden }))[0].result;
    t.bindRun(new AbortController().signal);
    Object.assign(t.agent, { trusted: true, overlay: false, approve: null });
    await t.setLockedTab(tab.id);
    const steps = [];
    const step = async (name, args) => {
      const t0 = performance.now();
      console.info(`${name}…`);
      try { const r = await capped(t.exec(name, args)); steps.push({ name, ok: true, ms: Math.round(performance.now() - t0), label: r.label }); }
      catch (e) { steps.push({ name, ok: false, ms: Math.round(performance.now() - t0), error: String(e.message).slice(0, 160) }); }
    };
    if (hidden) {
      await step('type', { target: 'Name', text: 'Ada' });
      await step('click', { target: 'Go' });
      await step('key', { keys: 'End' });
      await step('scroll', { direction: 'down' });
      await step('screenshot', {});
    }
    const title = (await chrome.tabs.get(tab.id)).title;
    const stillFront = (await chrome.tabs.get(front.id)).active;
    await t.detachAll?.();
    return { hidden, steps, title, stillFront, bound: t.CDP_TIMEOUT_MS };
  };
  const result = await panel.evaluate(`return (${inPanel})(${JSON.stringify({ base, CALL_LIMIT_MS: 90000 })});`, { timeout: 300000 });
  console.log(`${realThrottling ? 'real-browser throttling' : 'harness flags (throttling off)'} · work tab hidden before the steps: ${result.hidden}`);
  for (const s of result.steps) console.log(`${s.ok ? 'ok  ' : 'FAIL'} ${s.name.padEnd(10)} ${String(s.ms).padStart(5)}ms ${s.ok ? s.label : s.error}`);
  console.log(`background tab title: "${result.title}" · user's tab still active: ${result.stillFront}`);
  const slow = result.steps.filter((s) => s.ms > result.bound);
  if (!result.hidden || result.steps.some((s) => !s.ok) || slow.length || result.title !== 'clicked Ada' || !result.stillFront) failed = true;
  console.log(failed ? (result.hidden ? 'FAIL' : 'FAIL: the work tab was not hidden, so this checked nothing') : 'PASS');
} catch (e) {
  failed = true;
  console.error(`FAIL: ${e.message || e}`);
} finally {
  for (const c of open) c.close();
  b.close(); server.close();
}
process.exit(failed ? 1 : 0);
