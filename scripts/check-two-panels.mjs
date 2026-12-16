#!/usr/bin/env node
// Two panels at once (A9, shared.js): two windows can each open a panel, and both
// write the same chrome.storage.local keys. This opens the panel page twice in one
// browser, changes a setting in each, and checks that each panel takes in the
// other's change and neither puts the old value back.
//
//   node scripts/check-two-panels.mjs [--ext /build]
//
// Fails on builds before 1.35.0b, where the second panel's save overwrote the first's,
// and before 1.35.0e for the chats index and debugger claims. Last, a run in one
// panel (a local stand-in model that answers when told): the other panel shows it
// as running there and never offers Resume, then shows its answer.
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { findBrowser, launch, waitFor, extensionId } from './bench-replay.mjs';
import { chromium } from 'playwright';

const arg = process.argv.indexOf('--ext');
const ext = arg > 0 ? path.resolve(process.argv[arg + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const b = await launch(findBrowser(), ext);
try {
  const br = await chromium.connectOverCDP(`http://127.0.0.1:${b.port}`);
  const ctx = br.contexts()[0];
  // The extension's own id (the browser may run other, built-in workers too).
  const id = extensionId(ext);
  await waitFor(async () => ctx.serviceWorkers().some((w) => w.url().includes(id)), { what: 'the extension to load', timeout: 20000 });
  const url = `chrome-extension://${id}/sidepanel.html`;
  const A = await ctx.newPage(); await A.goto(url);
  const B = await ctx.newPage(); await B.goto(url);
  const errs = []; for (const p of [A, B]) p.on('pageerror', (e) => errs.push(e.message));
  await A.waitForTimeout(1500);
  const get = (p, k) => p.evaluate((k) => chrome.storage.local.get(k).then((r) => r[k]), k);
  // A: change the theme through the panel's own code path (select change event).
  await A.evaluate(() => { const s = document.querySelector('#setTheme'); s.value = 'dark'; s.dispatchEvent(new Event('change')); });
  await waitFor(async () => (await B.evaluate(() => document.documentElement.dataset.theme)) === 'dark', { what: 'B to take in A’s theme', timeout: 5000 });
  // B: change density; storage must keep A's theme.
  await B.evaluate(() => { const s = document.querySelector('#setDensity'); s.value = 'verbose'; s.dispatchEvent(new Event('change')); });
  await waitFor(async () => (await get(A, 'settings'))?.density === 'verbose', { what: 'density stored' });
  const st = await get(A, 'settings');
  console.log('stored theme', st.theme, 'density', st.density);
  await waitFor(async () => A.evaluate(() => document.body.classList.contains('verbose')), { what: 'A to take in B’s density', timeout: 5000 });
  // A changes theme again; B's density must survive.
  await A.evaluate(() => { const s = document.querySelector('#setTheme'); s.value = 'light'; s.dispatchEvent(new Event('change')); });
  await A.waitForTimeout(500);
  const st2 = await get(B, 'settings');
  console.log('after A again: theme', st2.theme, 'density', st2.density);
  if (st2.density !== 'verbose' || st2.theme !== 'light') throw new Error('lost a change');
  // The chats index: both panels saving rows at once, through the lock the panel
  // uses (Web Locks are shared across the extension's pages), keep every row.
  const saves = (p, tag) => p.evaluate(async (tag) => {
    const { lockFor } = await import('/shared.js');
    const withLock = lockFor();
    await Promise.all(Array.from({ length: 20 }, (_, i) => withLock('tuff-chats', async () => {
      const { lockTest = [] } = await chrome.storage.local.get('lockTest');
      await chrome.storage.local.set({ lockTest: [...lockTest, `${tag}${i}`] });
    })));
  }, tag);
  await A.evaluate(() => chrome.storage.local.remove('lockTest'));
  await Promise.all([saves(A, 'a'), saves(B, 'b')]);
  const rows = (await get(A, 'lockTest')) || [];
  console.log('chat rows kept with two panels saving at once:', rows.length, '/ 40');
  if (rows.length !== 40) throw new Error('lost chat rows');
  await A.evaluate(() => chrome.storage.local.remove('lockTest'));
  // A debugger claim made in one panel is seen by the other, and gone once dropped.
  await A.evaluate(async () => { const { debuggerClaims } = await import('/shared.js'); globalThis.__claims = debuggerClaims(); globalThis.__claims.hold(4242); });
  const seen = () => B.evaluate(async () => { const { debuggerClaims } = await import('/shared.js'); return debuggerClaims().othersHold(4242); });
  if (!(await seen())) throw new Error('B did not see A’s debugger claim');
  await A.evaluate(() => globalThis.__claims.drop(4242));
  await waitFor(async () => !(await seen()), { what: 'the dropped claim to clear', timeout: 3000 });
  console.log('debugger claim: seen across panels, cleared on drop');
  // A run in one window: the other window shows it as running there and never
  // offers Resume on it (its stored copy says live: true while the run works).
  const held = [];
  const mock = http.createServer((req, res) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    if (req.method === 'GET') { res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ data: [{ id: 'mock-model' }] })); return; }
    req.resume();
    req.on('end', () => held.push({ res, cors }));
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const answer = () => { for (const { res, cors } of held.splice(0)) {
    res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ id: 'x', choices: [{ index: 0, delta: { role: 'assistant', content: 'All done here.' }, finish_reason: 'stop' }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ id: 'x', choices: [], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  } };
  try {
    const base = `http://127.0.0.1:${mock.address().port}/v1`;
    await A.evaluate(async (base) => {
      const { settings } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...settings, backend: 'custom', model: 'mock-model', keys: { ...(settings.keys || {}), custom: 'mock' }, bases: { custom: base } } });
    }, base);
    for (const p of [A, B]) await p.reload();
    // B records every Resume card it ever shows, from its first frame.
    await A.waitForTimeout(1500);
    await A.evaluate(() => { const i = document.querySelector('#input'); i.textContent = 'Say hello'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#sendBtn').click(); });
    await waitFor(async () => held.length > 0, { what: 'A’s run to call the model', timeout: 30000 });
    const chat = await A.evaluate(() => chrome.storage.local.get('currentChat').then((r) => r.currentChat));
    const head = await get(A, 'chat:' + chat);
    if (!head?.live) throw new Error('A’s chat is not stored as live while it runs');
    await B.addInitScript(() => {
      window.__resumeSeen = 0;
      new MutationObserver(() => { if (document.querySelector('.resume-card')) window.__resumeSeen++; }).observe(document, { childList: true, subtree: true });
    });
    await B.reload();
    await waitFor(async () => B.evaluate(() => !!document.querySelector('.elsewhere-card')), { what: 'B to show the chat running in another window', timeout: 15000 });
    await B.waitForTimeout(1500);
    const b1 = await B.evaluate(() => ({ resume: window.__resumeSeen, card: !!document.querySelector('.resume-card'), edit: getComputedStyle(document.querySelector('.msg-edit') || document.body).display }));
    console.log('B while A runs: elsewhere card shown, Resume seen', b1.resume, 'time(s), edit button', b1.edit);
    if (b1.resume || b1.card) throw new Error('B offered Resume on a chat A is running');
    answer();
    await waitFor(async () => !(await A.evaluate(() => document.body.classList.contains('running'))), { what: 'A’s run to end', timeout: 20000 });
    await waitFor(async () => B.evaluate(() => /All done here/.test(document.querySelector('#thread').textContent) && !document.querySelector('.elsewhere-card')), { what: 'B to show A’s answer', timeout: 15000 });
    const b2 = await B.evaluate(() => ({ resume: window.__resumeSeen, card: !!document.querySelector('.resume-card') }));
    if (b2.resume || b2.card) throw new Error('B offered Resume after A’s run ended');
    console.log('after A’s run: B shows its answer, no Resume');
    // A run cut off with nobody running it (the stored copy still live) does offer Resume.
    await B.evaluate(async (k) => { const h = (await chrome.storage.local.get(k))[k]; await chrome.storage.local.set({ [k]: { ...h, live: true } }); }, 'chat:' + chat);
    await B.reload();
    await waitFor(async () => B.evaluate(() => !!document.querySelector('.resume-card')), { what: 'Resume on a run nobody is running', timeout: 15000 });
    console.log('a cut-off run nobody is running: Resume offered');
  } finally { answer(); mock.close(); }
  console.log('page errors:', errs.length ? errs : 'none');
  if (errs.length) throw new Error('page errors');
  console.log('PASS');
  await br.close();
} finally { b.close(); }
