#!/usr/bin/env node
// Connection warm-up check: the real side panel in headless Chrome, with a local
// server standing in for the model's provider and counting what reaches it.
// Typing in the composer must open one connection to the configured backend, put
// no request on it, and the model request that follows must ride that connection
// rather than open its own. A build without the warm-up fails the first test, and
// one that warms the wrong kind of connection (see warmConnection in llm.js) the
// last.
//
// Usage:
//   node scripts/check-warmup.mjs [--ext /path/to/build] [--chrome /path/to/chrome] [--headed]

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../bench/bench-replay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The provider: answers the model list and a completion, and notes every
// connection opened and every request with the connection it came on.
function startProvider() {
  const seen = [];
  const t0 = performance.now();
  let sockets = 0;
  const server = http.createServer((req, res) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
    seen.push({ t: performance.now() - t0, kind: 'request', method: req.method, url: req.url, socket: req.socket.tuffId });
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    if (req.method === 'GET') { res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ data: [{ id: 'warm-model' }] })); return; }
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  server.on('connection', (s) => { s.tuffId = ++sockets; seen.push({ t: performance.now() - t0, kind: 'socket', socket: s.tuffId }); });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, base: `http://127.0.0.1:${server.address().port}/v1` })));
}

async function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error(`Could not connect to ${wsUrl}`)); });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(String(ev.data));
    if (!m.id || !pending.has(m.id)) return;
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result);
  };
  const send = (method, params = {}) => { const id = ++seq; ws.send(JSON.stringify({ id, method, params })); return new Promise((res, rej) => pending.set(id, { res, rej })); };
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`Page error: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result?.value;
  };
  return { send, evaluate, close() { try { ws.close(); } catch {} } };
}
async function waitFor(fn, what, timeout = 30000) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(100);
  }
}

async function main() {
  const bin = findBrowser(opt('chrome', null));
  if (!bin) { console.error('No Chromium found. Set CHROME_BIN or pass --chrome /path/to/chrome.'); process.exit(2); }
  const ext = path.resolve(opt('ext', ROOT));
  const provider = await startProvider();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuffagent-warm-'));
  const proc = spawn(bin, [
    ...(args.includes('--headed') ? [] : ['--headless=new']), `--user-data-dir=${userDataDir}`, `--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
    '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  const open = [];
  let failed = 0;
  const check = (name, pass, detail) => { if (!pass) failed++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); };
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for the browser\'s debugging port')), 60000);
      const onData = (buf) => { const m = String(buf).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//); if (m) { clearTimeout(timer); resolve(+m[1]); } };
      proc.stderr.on('data', onData); proc.stdout.on('data', onData);
      proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Browser exited early (${code})`)); });
    });
    const root = await connectCdp((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl); open.push(root);
    const extId = [...createHash('sha256').update(fs.realpathSync(ext)).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
    await waitFor(async () => (await root.send('Target.getTargets')).targetInfos.some((t) => t.url.includes(extId)), 'the extension to load');
    const { targetId } = await root.send('Target.createTarget', { url: `chrome-extension://${extId}/src/panel/sidepanel.html`, newWindow: true, width: 420, height: 900 });
    const target = await waitFor(async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.id === targetId && t.webSocketDebuggerUrl), 'the panel page');
    const panel = await connectCdp(target.webSocketDebuggerUrl); open.push(panel);
    await waitFor(() => panel.evaluate('return !!document.querySelector("#input") && !!chrome?.storage;'), 'the panel to load');
    const settings = { backend: 'custom', model: 'warm-model', keys: { custom: 'check' }, bases: { custom: provider.base }, prices: {}, consult: { enabled: false }, reasoning: 'auto', v: 4 };
    await panel.evaluate(`await chrome.storage.local.clear(); await chrome.storage.local.set(${JSON.stringify({ settings })}); location.reload(); return true;`).catch(() => {});
    await sleep(500);
    await waitFor(() => panel.evaluate('return document.readyState === "complete" && !!document.querySelector("#sendBtn") && document.querySelector("#onboard").hidden;'), 'the panel to reload with its settings');
    // A user back after a pause: the panel's start-up is over, its last warm-up is
    // old, and no connection to the provider is open.
    await sleep(9000);
    provider.server.closeAllConnections?.();
    await sleep(500);

    const from = provider.seen.length;
    await panel.evaluate(`const i = document.querySelector('#input'); i.value = 'hello'; i.dispatchEvent(new Event('input', { bubbles: true })); return true;`);
    await sleep(1500);
    const warm = provider.seen.slice(from);
    const warmSockets = warm.filter((e) => e.kind === 'socket');
    check('typing opens one connection to the configured backend', warmSockets.length === 1, `${warmSockets.length} opened`);
    check('nothing is sent on it', warm.filter((e) => e.kind === 'request').length === 0, warm.filter((e) => e.kind === 'request').map((e) => `${e.method} ${e.url}`).join(', ') || 'no request');

    // The request complete() makes: a POST with JSON and a bearer key.
    const mid = provider.seen.length;
    await panel.evaluate(`const r = await fetch(${JSON.stringify(provider.base + '/chat/completions')}, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer check' }, body: JSON.stringify({ model: 'warm-model', messages: [], stream: true }) }); await r.text(); return true;`);
    await sleep(300);
    const after = provider.seen.slice(mid);
    const post = after.find((e) => e.kind === 'request' && e.method === 'POST');
    check('the model request takes the warmed connection', !!post && post.socket === warmSockets[0]?.socket, `request on connection ${post?.socket}, warmed ${warmSockets[0]?.socket ?? 'none'}`);
    check('and opens none of its own', after.filter((e) => e.kind === 'socket').length === 0, `${after.filter((e) => e.kind === 'socket').length} more opened`);
  } finally {
    for (const c of open) c.close();
    try { proc.kill('SIGKILL'); } catch {}
    provider.server.close();
    provider.server.closeAllConnections?.();
    process.once('exit', () => { try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} });
  }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
