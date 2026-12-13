#!/usr/bin/env node
// Two panels at once (A9, shared.js): two windows can each open a panel, and both
// write the same chrome.storage.local keys. This opens the panel page twice in one
// browser, changes a setting in each, and checks that each panel takes in the
// other's change and neither puts the old value back.
//
//   node scripts/check-two-panels.mjs [--ext /build]
//
// Fails on builds before 1.35.0b, where the second panel's save overwrote the first's.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser, launch, waitFor } from './bench-replay.mjs';
import { chromium } from 'playwright';

const arg = process.argv.indexOf('--ext');
const ext = arg > 0 ? path.resolve(process.argv[arg + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const b = await launch(findBrowser(), ext);
try {
  const br = await chromium.connectOverCDP(`http://127.0.0.1:${b.port}`);
  const ctx = br.contexts()[0];
  let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 20000 });
  const id = new URL(sw.url()).host;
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
  console.log('page errors:', errs.length ? errs : 'none');
  if (errs.length) throw new Error('page errors');
  console.log('PASS');
  await br.close();
} finally { b.close(); }
