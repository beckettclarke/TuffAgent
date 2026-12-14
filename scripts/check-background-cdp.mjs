#!/usr/bin/env node
// Phase 5 live check: trusted input (the DevTools protocol) on a tab the run is
// locked to while the user looks at another tab. Every DevTools command is
// bounded (CDP_TIMEOUT_MS in tools.js), so nothing here may hang: a click, a
// typed value, a key, a scroll and a screenshot each land on the background tab
// and finish well inside the bound, and the tab the user is on stays active.
//
//   node scripts/check-background-cdp.mjs [--ext /build] [--headed]
//
// Headless by default; --headed shows the browser (background throttling is
// closer to a real window there).
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser, launch, waitFor, extensionId } from './bench-replay.mjs';
import { chromium } from 'playwright';

const argv = process.argv.slice(2);
const arg = argv.indexOf('--ext');
const ext = arg >= 0 ? path.resolve(argv[arg + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = `<!doctype html><title>Form</title>
<input id="name" aria-label="Name"><button id="go" onclick="document.title='clicked '+document.querySelector('#name').value">Go</button>
<div style="height:3000px"></div>`;
const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(req.url.startsWith('/other') ? '<title>Other</title><p>Looking here' : PAGE); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const b = await launch(findBrowser(), ext, { headed: argv.includes('--headed') });
let failed = false;
try {
  const br = await chromium.connectOverCDP(`http://127.0.0.1:${b.port}`);
  const ctx = br.contexts()[0];
  const id = extensionId(ext);
  await waitFor(async () => ctx.serviceWorkers().some((w) => w.url().includes(id)), { what: 'the extension to load', timeout: 20000 });
  const panel = await ctx.newPage();
  await panel.goto(`chrome-extension://${id}/sidepanel.html`);
  const work = await ctx.newPage(); await work.goto(`${base}/form`);
  const other = await ctx.newPage(); await other.goto(`${base}/other`);
  await other.bringToFront();
  const result = await panel.evaluate(async (formUrl) => {
    const t = await import('/tools.js');
    const [tab] = await chrome.tabs.query({ url: formUrl });
    const [front] = await chrome.tabs.query({ title: 'Other' });
    await chrome.tabs.update(front.id, { active: true });
    t.bindRun(new AbortController().signal);
    Object.assign(t.agent, { trusted: true, overlay: false, approve: null });
    await t.setLockedTab(tab.id);
    const steps = [];
    const step = async (name, args) => {
      const t0 = performance.now();
      try { const r = await t.exec(name, args); steps.push({ name, ok: true, ms: Math.round(performance.now() - t0), label: r.label }); }
      catch (e) { steps.push({ name, ok: false, ms: Math.round(performance.now() - t0), error: String(e.message).slice(0, 160) }); }
    };
    await step('type', { target: 'Name', text: 'Ada' });
    await step('click', { target: 'Go' });
    await step('key', { keys: 'End' });
    await step('scroll', { direction: 'down' });
    await step('screenshot', {});
    const title = (await chrome.tabs.get(tab.id)).title;
    const stillFront = (await chrome.tabs.get(front.id)).active;
    await t.detachAll?.().catch?.(() => {});
    return { steps, title, stillFront, bound: t.CDP_TIMEOUT_MS };
  }, `${base}/form`);
  for (const s of result.steps) console.log(`${s.ok ? 'ok  ' : 'FAIL'} ${s.name.padEnd(10)} ${String(s.ms).padStart(5)}ms ${s.ok ? s.label : s.error}`);
  console.log(`background tab title: "${result.title}" · user's tab still active: ${result.stillFront}`);
  const slow = result.steps.filter((s) => s.ms > result.bound);
  if (result.steps.some((s) => !s.ok) || slow.length || result.title !== 'clicked Ada' || !result.stillFront) failed = true;
  console.log(failed ? 'FAIL' : 'PASS');
  await br.close();
} finally { b.close(); server.close(); }
process.exit(failed ? 1 : 0);
