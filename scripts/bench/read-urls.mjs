#!/usr/bin/env node
// What a background read (get_text urls) gives the model for real pages: the
// extension's own reader.js, run in the panel page of a headless browser with
// the extension loaded and a fresh profile (so every request is anonymous).
// For checking the extractor against real markup; it runs no model.
//
// Usage:
//   node scripts/bench/read-urls.mjs [--query "words"] [--any] [--selector css] [--max-chars N] [--offset N]
//                              [--brief] [--chrome /path/to/chrome] URL [URL…]
//
// --brief prints each page's head and its first lines instead of the whole result.
// Needs a Chromium that still takes --load-extension (Chrome for Testing, Chromium, Edge).

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { findBrowser } from './bench-replay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error(`Could not connect to ${wsUrl}`)); });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data));
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.rej(new Error(msg.error.message)); else p.res(msg.result);
  };
  const send = (method, params = {}) => { const id = ++seq; ws.send(JSON.stringify({ id, method, params })); return new Promise((res, rej) => pending.set(id, { res, rej })); };
  return { send, close() { try { ws.close(); } catch {} } };
}
const waitFor = async (fn, what, timeout = 30000) => {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
};

async function main() {
  const args = process.argv.slice(2);
  const flags = new Set(['--any', '--brief']), valued = new Set(['--query', '--selector', '--max-chars', '--offset', '--chrome']);
  const opt = {}, urls = [];
  for (let i = 0; i < args.length; i++) {
    if (flags.has(args[i])) opt[args[i].slice(2)] = true;
    else if (valued.has(args[i])) opt[args[i].slice(2)] = args[++i];
    else urls.push(args[i]);
  }
  if (!urls.length) { console.error('Usage: node scripts/bench/read-urls.mjs [--query "words"] [--brief] URL [URL…]'); process.exit(2); }
  const bin = findBrowser(opt.chrome || null);
  if (!bin) { console.error('No Chromium found. Set CHROME_BIN or pass --chrome /path/to/chrome.'); process.exit(2); }

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tuffagent-read-'));
  const proc = spawn(bin, ['--headless=new', `--user-data-dir=${profile}`, `--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`,
    '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const open = [];
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for the browser')), 60000);
      const onData = (buf) => { const m = String(buf).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//); if (m) { clearTimeout(timer); resolve(+m[1]); } };
      proc.stderr.on('data', onData); proc.stdout.on('data', onData);
      proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Browser exited early (${code})`)); });
    });
    const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const root = await cdp(version.webSocketDebuggerUrl); open.push(root);
    // An unpacked extension's id comes from its path.
    const id = [...createHash('sha256').update(fs.realpathSync(ROOT)).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
    await waitFor(async () => (await root.send('Target.getTargets')).targetInfos.some((t) => t.url.startsWith(`chrome-extension://${id}/`)), 'the extension to load');
    const { targetId } = await root.send('Target.createTarget', { url: `chrome-extension://${id}/src/panel/sidepanel.html` });
    const target = await waitFor(async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.id === targetId && t.webSocketDebuggerUrl), 'the panel page');
    const panel = await cdp(target.webSocketDebuggerUrl); open.push(panel);
    const a = { urls, ...(opt.query ? { query: opt.query } : {}), ...(opt.any ? { any: true } : {}), ...(opt.selector ? { selector: opt.selector } : {}),
      ...(opt['max-chars'] ? { max_chars: +opt['max-chars'] } : {}), ...(opt.offset ? { offset: +opt.offset } : {}) };
    const r = await waitFor(async () => {
      const v = await panel.send('Runtime.evaluate', {
        expression: `(async () => { const R = await import(chrome.runtime.getURL('reader.js')); const t0 = performance.now(); const r = await R.readUrls(${JSON.stringify(a)}); return { ...r, ms: Math.round(performance.now() - t0) }; })()`,
        awaitPromise: true, returnByValue: true, timeout: 120000,
      });
      if (v.exceptionDetails) { const d = v.exceptionDetails.exception?.description || v.exceptionDetails.text; if (/chrome is not defined|Cannot read/.test(d)) return null; throw new Error(d); }
      return v.result?.value;
    }, 'the read', 150000);
    if (opt.brief) {
      // Each page's head, then its first lines.
      for (const part of r.text.split(/\n\n(?=\[\d+\/\d+\] )/)) {
        const [head, ...rest] = part.split('\n\n');
        console.log(`${head}\n${rest.join('\n\n').split('\n').slice(0, 14).map((l) => '    ' + l.slice(0, 160)).join('\n')}\n`);
      }
    } else console.log(r.text);
    console.error(`\n${r.label} · ${r.ms} ms · ${r.text.length} chars · ${JSON.stringify(r.metrics)}`);
  } finally {
    for (const c of open) c.close();
    proc.kill('SIGKILL');
    await new Promise((res) => setTimeout(res, 300));
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch {}
  }
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
