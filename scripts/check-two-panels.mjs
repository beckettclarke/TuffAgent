#!/usr/bin/env node
// Two panels at once (A9, shared.js): two windows can each open a panel, and both
// write the same chrome.storage.local keys. This opens the panel page twice in one
// browser, changes a setting in each, and checks that each panel takes in the
// other's change and neither puts the old value back.
//
//   node scripts/check-two-panels.mjs [--ext /build]
//
// Fails on builds before 1.35.0b, where the second panel's save overwrote the first's,
// and before 1.35.0e for the chats index and debugger claims.
import path from 'node:path';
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
  console.log('page errors:', errs.length ? errs : 'none');
  if (errs.length) throw new Error('page errors');
  console.log('PASS');
  await br.close();
} finally { b.close(); }
