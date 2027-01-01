#!/usr/bin/env node
// Engine replay benchmark: the real side panel drives a real tab, and a scripted
// mock model answers at once. What is left is the time TuffAgent itself spends per
// run (tools, settling, captures, loop overhead), with the page scoring the result.
// It measures the engine, not a model: live speed and accuracy still need a model run.
//
// Usage:
//   node scripts/bench-replay.mjs [--scenario office-flow|gauntlet-medium|research-read|research-tabs|…] [--runs 3] [--compare /path/to/older/build]
//                                 [--ext /path/to/build] [--chrome /path/to/chrome] [--headed] [--think 0] [--pace 0] [--json out.json] [--shot panel.png]
//                                 [--dump log.json] [--real-throttling]
//
// --compare runs another copy of the extension (an older build) turn about with
//   this one and prints the ratio; --ext replaces "this one".
// --think adds a fixed wait before each mock reply, to see a run at a model's pace.
// --pace is the wait in ms between the pieces of a reply, for scenarios that stream
//   in pieces (long-run); 0 writes them as fast as they go.
// --dump writes the last run's chat log (every tool result in full, as the model got it).
// --trace (with --verbose) prints, under each tool call, the page calls, DevTools
//   commands and waits it made, with their ms (agent.trace in tools.js).
// --real-throttling launches without the harness flags that keep hidden tabs at
//   full speed (NO_THROTTLE_FLAGS), as a user's browser runs. Off by default, so
//   results stay comparable with older ones.
// Needs a Chromium that still takes --load-extension (Chrome for Testing, Chromium, Edge).

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isRunMetaRequest } from '../../src/agent/runmeta.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Chrome for Testing first: branded Chrome no longer takes --load-extension.
export function findBrowser(explicit) {
  if (explicit) {
    if (fs.existsSync(explicit)) return explicit;
    throw new Error(`Browser binary not found at ${explicit}`);
  }
  const envBin = process.env.CHROME_BIN || process.env.CHROMIUM_BIN;
  if (envBin && fs.existsSync(envBin)) return envBin;
  const home = os.homedir();
  const pw = path.join(home, 'Library/Caches/ms-playwright');
  const forTesting = fs.existsSync(pw)
    ? fs.readdirSync(pw).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()
      .map((d) => path.join(pw, d, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'))
    : [];
  const candidates = process.platform === 'darwin'
    ? [...forTesting,
      '/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
    : process.platform === 'win32'
      ? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe']
      : ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/microsoft-edge'];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

export async function connectCdp(wsUrl) {
  if (typeof WebSocket === 'undefined') throw new Error('Node 22+ built-in WebSocket is required.');
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error(`Could not connect to ${wsUrl}`)); });
  let seq = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (!msg.id && msg.method) { for (const fn of listeners.get(msg.method) || []) fn(msg.params); return; }
    if (!msg.id || !pending.has(msg.id)) return;
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error))); else res(msg.result);
  };
  const send = (method, params = {}, sessionId) => {
    const id = ++seq;
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((res, rej) => pending.set(id, { res, rej }));
  };
  // Runs an async function body in the page and returns its JSON value.
  const evaluate = async (expression, { timeout = 30000 } = {}) => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true, timeout });
    if (r.exceptionDetails) throw new Error(`Page error: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result?.value;
  };
  const on = (method, fn) => { listeners.set(method, [...(listeners.get(method) || []), fn]); };
  return { send, evaluate, on, close() { try { ws.close(); } catch {} } };
}

// ── Mock model: OpenAI-compatible streaming, answered by the scenario's script ──
const textOf = (m) => (typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.filter((p) => p?.type === 'text').map((p) => p.text).join('\n') : '');

export function scriptContext(messages) {
  const seen = messages.filter((m) => m.role === 'user' || m.role === 'tool').map(textOf);
  const all = seen.join('\n');
  const lines = all.split('\n');
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    messages, text: all,
    last: seen.at(-1) || '',
    has: (s) => all.includes(s),
    // The newest ref the page gave a control with exactly this name (and role, when given).
    ref(name, role = '') {
      const re = new RegExp(`\\[(e\\d+)\\] ${role ? esc(role) + ' ' : '[^"\\n]*'}"${esc(name)}"`);
      for (let i = lines.length - 1; i >= 0; i--) { const m = lines[i].match(re); if (m) return m[1]; }
      throw new Error(`no ref for ${role} "${name}" in what the engine has shown`);
    },
    // The first control with this name listed under the newest line that starts with `anchor`.
    refAfter(anchor, name) {
      const re = new RegExp(`\\[(e\\d+)\\] [^"\\n]*"${esc(name)}"`);
      for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i].trimStart().startsWith(anchor)) continue;
        for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) { const m = lines[j].match(re); if (m) return m[1]; }
      }
      throw new Error(`no "${name}" under a line starting "${anchor}"`);
    },
  };
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.pdf': 'application/pdf' };
// A reply that arrives in pieces, for fixture pages that stream one the way a chat
// app does: /__stream?think=ms&n=words&gap=ms&pauseAt=word&pause=ms&end=text.
// Nothing is sent for `think` (the request just stays open), then one word per
// `gap`, a silence before word `pauseAt`, and `end` last.
export function streamReply(req, res) {
  const q = new URL(req.url, 'http://x').searchParams;
  const num = (k, d) => Math.max(0, Math.min(60000, +q.get(k) || d));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.flushHeaders();
  let gone = false;
  res.on('close', () => { gone = true; });
  (async () => {
    await sleep(num('think', 0));
    const n = num('n', 20), at = +q.get('pauseAt') || -1;
    for (let i = 0; i < n && !gone; i++) {
      if (i === at) await sleep(num('pause', 0));
      res.write(`word${i + 1} `);
      await sleep(num('gap', 50));
    }
    if (!gone) res.end(q.get('end') || '');
  })();
}

// Background traffic for fixture pages, the kind real sites keep up for ever:
//   /__net/hold?ms=N    answers after N ms (a long-poll, a slow asset; &img=1 for an image)
//   /__net/beacon?ms=N  204 after N ms (an analytics hit)
//   /__net/save?ms=N    200 with a small JSON body after N ms (a request an action really waits for)
//   /__net/stream       a body that never ends (server-sent events over fetch)
// Returns true when the request was one of these.
export function netNoise(req, res) {
  const u = new URL(req.url || '/', 'http://local');
  if (!u.pathname.startsWith('/__net/')) return false;
  const kind = u.pathname.slice(7);
  const ms = Math.max(0, Math.min(600000, +u.searchParams.get('ms') || 0));
  let timer;
  res.on('close', () => { clearTimeout(timer); clearInterval(timer); });
  req.resume();
  if (kind === 'stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.write(`data: ${Date.now()}\n\n`);
    timer = setInterval(() => res.write(`data: ${Date.now()}\n\n`), 250);
    return true;
  }
  timer = setTimeout(() => {
    if (kind === 'beacon') { res.writeHead(204); res.end(); }
    else if (u.searchParams.get('img')) { res.writeHead(200, { 'Content-Type': 'image/gif' }); res.end(Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64')); }
    // Most frameworks declare the length of a small answer; &chunked=1 leaves it out.
    else { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(u.searchParams.get('chunked') ? {} : { 'Content-Length': '11' }) }); res.end('{"ok":true}'); }
  }, ms);
  return true;
}

// Serves the repo's own fixture pages to the browser.
export function startStatic(rootDir) {
  const server = http.createServer((req, res) => {
    if ((req.url || '').startsWith('/__stream')) return streamReply(req, res);
    if (netNoise(req, res)) return;
    const file = path.join(rootDir, path.normalize(decodeURIComponent((req.url || '/').split('?')[0])).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(rootDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` }));
  });
}

// A reply goes out whole unless the scenario (or the reply) sets stream.chunk:
// then its reasoning, text and call arguments are cut into pieces of that many
// characters, one stream event each, as a model's tokens arrive. pace is the
// wait between pieces in ms (0: as fast as they can be written). keep: the
// request bodies are held for comparing two builds byte for byte.
const pieces = (s, n) => { const out = []; for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n)); return out; };
export function startMockModel(scenario, { think = 0, pace = 0, keep = false, chunk = 0 } = {}) {
  const state = { round: 0, requests: [], error: null };
  const server = http.createServer((req, res) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    if (req.method === 'GET') { res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ data: [{ id: 'replay-model' }] })); return; }
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const at = performance.now();
      const raw = Buffer.concat(chunks).toString('utf8');
      let body;
      try { body = JSON.parse(raw); } catch { res.writeHead(400, cors); res.end('bad json'); return; }
      if (isRunMetaRequest(body)) {
        const reply = scenario.metaReply ? scenario.metaReply(body) : { name: '', site: '' };
        res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        const content = typeof reply === 'string' ? reply : JSON.stringify(reply);
        res.write(`data: ${JSON.stringify({ id: 'replay-meta', model: 'replay-model', choices: [{ index: 0, delta: { role: 'assistant', content } }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ id: 'replay-meta', model: 'replay-model', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
        res.end('data: [DONE]\n\n');
        return;
      }
      const k = state.round;
      const images = (body.messages || []).reduce((n, m) => n + (Array.isArray(m.content) ? m.content.filter((p) => p?.type === 'image_url').length : 0), 0);
      // A scenario can play a provider's hosts: which one answers, and how long it takes to start.
      const host = scenario.host ? scenario.host(body, k, state) : null;
      const entry = { k, at, bytes: raw.length, messages: body.messages?.length || 0, tools: body.tools?.length || 0, images, calls: [], host: host?.name, ignore: body.provider?.ignore, ...(keep ? { raw } : {}) };
      state.requests.push(entry);
      let gone = false;
      res.on('close', () => { gone = true; });
      const wait = think + (host?.delay || 0);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      // The panel gave up on this reply (a slow start) before it went out: the
      // script's step for it has not been spent and goes to the resend.
      if (gone && !res.writableEnded) { entry.dropped = true; return; }
      state.round++;
      let reply;
      try { reply = await scenario.reply(scriptContext(body.messages || []), k); }
      catch (e) { state.error = state.error || e.message; reply = { content: `Replay script failed: ${e.message}` }; }
      entry.calls = (reply.calls || []).map((c) => c.name);
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      const id = `replay-${k}`;
      const send = (o) => res.write(`data: ${JSON.stringify({ id, model: 'replay-model', ...(host?.name ? { provider: host.name } : {}), ...o })}\n\n`);
      const n = chunk || reply.stream?.chunk || scenario.stream?.chunk || 0;
      const prompt = Math.round(raw.length / 4);
      let out = 20, thought = 0;
      if (!n) {
        send({ choices: [{ index: 0, delta: { role: 'assistant', content: reply.content || '' } }] });
        (reply.calls || []).forEach((c, i) => {
          send({ choices: [{ index: 0, delta: { tool_calls: [{ index: i, id: `call_${k}_${i}`, type: 'function', function: { name: c.name, arguments: '' } }] } }] });
          send({ choices: [{ index: 0, delta: { tool_calls: [{ index: i, function: { arguments: JSON.stringify(c.args || {}) } }] } }] });
        });
      } else {
        const deltas = [{ role: 'assistant', content: '' }];
        for (const p of pieces(reply.reasoning || '', n)) deltas.push({ reasoning: p });
        for (const p of pieces(reply.content || '', n)) deltas.push({ content: p });
        (reply.calls || []).forEach((c, i) => {
          deltas.push({ tool_calls: [{ index: i, id: `call_${k}_${i}`, type: 'function', function: { name: c.name, arguments: '' } }] });
          for (const p of pieces(JSON.stringify(c.args || {}), n * 3)) deltas.push({ tool_calls: [{ index: i, function: { arguments: p } }] });
        });
        // Timers are no finer than a millisecond: a shorter pace sends several pieces per tick.
        const per = pace > 0 && pace < 1 ? Math.round(1 / pace) : 1;
        for (let i = 0; i < deltas.length && !gone; i++) {
          send({ choices: [{ index: 0, delta: deltas[i] }] });
          if (pace > 0 && i % per === per - 1) await new Promise((r) => setTimeout(r, Math.max(1, pace)));
        }
        thought = Math.ceil((reply.reasoning || '').length / 4);
        out = thought + Math.ceil(((reply.content || '').length + JSON.stringify(reply.calls || []).length) / 4) + 1;
        entry.deltas = deltas.length;
      }
      send({ choices: [{ index: 0, delta: {}, finish_reason: reply.calls?.length ? 'tool_calls' : 'stop' }] });
      send({ choices: [], usage: { prompt_tokens: prompt, completion_tokens: out, total_tokens: prompt + out, completion_tokens_details: { reasoning_tokens: thought } } });
      res.write('data: [DONE]\n\n');
      res.end();
      state.requests.at(-1).done = performance.now();
    });
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, state, base: `http://127.0.0.1:${server.address().port}/v1` }));
  });
}

// Harness flags that keep hidden tabs and their timers at full speed, so timing
// benches are steady and stay comparable with older results. A user's browser
// has none of them: it throttles hidden tabs, and after five minutes hidden
// limits their timers to about once a minute. realThrottling (--real-throttling
// on the scripts) leaves them off and launches as a real browser does; the
// background-tab checks (check-background-cdp.mjs, check-hidden-tab.mjs) use it
// by default.
export const NO_THROTTLE_FLAGS = ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'];
// Chrome's long-hidden timer limit, after `seconds` hidden instead of 5 minutes.
export const intensiveThrottlingAfter = (seconds) => `--enable-features=IntensiveWakeUpThrottling:grace_period_seconds/${seconds}`;

export async function launch(bin, ext, { headed = false, size = [1500, 1000], realThrottling = false, extraArgs = [] } = {}) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuffagent-replay-'));
  const proc = spawn(bin, [
    ...(headed ? [] : ['--headless=new']),
    `--user-data-dir=${userDataDir}`, `--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
    '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', `--window-size=${size[0]},${size[1]}`,
    ...(realThrottling ? [] : NO_THROTTLE_FLAGS), ...extraArgs,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for the browser\'s debugging port')), 90000);
    const onData = (buf) => { const m = String(buf).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//); if (m) { clearTimeout(timer); resolve(+m[1]); } };
    proc.stderr.on('data', onData); proc.stdout.on('data', onData);
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Browser exited early (${code})`)); });
  }).catch((e) => {
    // A browser that never gave its port is still running: don't leave it behind.
    try { proc.kill('SIGKILL'); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 3 }); } catch {}
    throw e;
  });
  const wipe = () => { try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} };
  // The timer doesn't hold the script open, so the last run's profile goes as it exits.
  const close = () => { try { proc.kill('SIGKILL'); } catch {} setTimeout(wipe, 300).unref?.(); process.once('exit', wipe); };
  return { port, close, userDataDir };
}

// The id Chrome makes from a folder's path, which on Windows it holds in two-byte characters.
export const extensionId = (dir) => [...createHash('sha256').update(Buffer.from(fs.realpathSync.native(dir), process.platform === 'win32' ? 'utf16le' : 'utf8')).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
export const targets = async (port) => (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
// The panel page in a window of its own, over a raw DevTools connection to that
// page only. Its own window keeps it visible, as a side panel is (a panel tab
// behind another would have its timers throttled too). Not Playwright: its
// connectOverCDP turns on focus emulation, and then every page says it is visible.
export async function openPanelWindow(port, extId, { width = 420, height = 900 } = {}) {
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const root = await connectCdp(version.webSocketDebuggerUrl);
  const { targetId } = await root.send('Target.createTarget', { url: `chrome-extension://${extId}/src/panel/sidepanel.html`, newWindow: true, width, height });
  const t = await waitFor(async () => (await targets(port)).find((x) => x.id === targetId && x.webSocketDebuggerUrl), { what: 'the panel page' });
  const panel = await connectCdp(t.webSocketDebuggerUrl);
  await waitFor(() => panel.evaluate('return !!document.querySelector("#input") && !!chrome?.storage;'), { what: 'the panel to load', timeout: 30000 });
  return { root, panel };
}
export async function waitFor(fn, { timeout = 15000, gap = 100, what = 'condition' } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, gap));
  }
}

async function runOnce({ bin, ext, scenario: given, headed, think, pace, shot, trace, realThrottling = false }) {
  // A scenario on a page of the repo's own is served from here.
  const files = given.fixture ? await startStatic(ROOT) : null;
  const scenario = files ? { ...given, url: `${files.base}/${given.fixture}` } : given;
  const mock = await startMockModel(scenario, { think, pace });
  const browser = await launch(bin, ext, { headed, size: scenario.window || [1500, 1000], realThrottling });
  const open = [];
  try {
    const { port } = browser;
    const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const root = await connectCdp(version.webSocketDebuggerUrl); open.push(root);
    // An unpacked extension's id comes from its path; the browser ships others of its own.
    const want = extensionId(ext);
    const extId = await waitFor(async () => {
      const { targetInfos } = await root.send('Target.getTargets');
      const ids = targetInfos.map((t) => t.url.match(/^chrome-extension:\/\/([a-p]{32})\//)?.[1]).filter(Boolean);
      return ids.includes(want) ? want : null;
    }, { what: 'the extension to load (this browser may not accept --load-extension)' });

    // The page the agent works on.
    const pageT = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(scenario.url)}`, { method: 'PUT' })).json();
    const page = await connectCdp(pageT.webSocketDebuggerUrl); open.push(page);
    await waitFor(() => page.evaluate('return document.readyState === "complete";'), { what: 'the page to load', timeout: 30000 });
    if (scenario.ready) await waitFor(() => page.evaluate(`return (${scenario.ready})();`), { what: 'the scenario page to be ready', timeout: 30000 });

    // The panel, in a window of its own so it stays a visible page as a side panel is.
    const panelPath = fs.existsSync(path.join(ext, 'src/panel/sidepanel.html')) ? 'src/panel/sidepanel.html' : 'sidepanel.html';
    const panelUrl = `chrome-extension://${extId}/${panelPath}`;
    const { targetId } = await root.send('Target.createTarget', { url: panelUrl, newWindow: true, width: 420, height: 900 });
    const panelT = await waitFor(async () => (await targets(port)).find((t) => t.id === targetId && t.webSocketDebuggerUrl), { what: 'the panel page' });
    const panel = await connectCdp(panelT.webSocketDebuggerUrl); open.push(panel);
    await waitFor(() => panel.evaluate('return !!document.querySelector("#input") && !!chrome?.storage;'), { what: 'the panel to load' });
    const settings = {
      backend: 'custom', model: 'replay-model', keys: { custom: 'replay' }, bases: { custom: mock.base }, prices: {},
      consult: { enabled: false }, reasoning: 'auto', fast: true, capPrice: false, overlay: true, trusted: true, confirm: false,
      mode: 'tab', unlimited: true, maxSteps: 100, instructions: '', memSuggest: false, v: 4, ...(scenario.settings || {}),
    };
    const seeded = { settings, ...(scenario.storage ? scenario.storage(mock.base) : {}) };
    if (scenario.patch) scenario.patch(seeded, mock.base);
    await panel.evaluate(`await chrome.storage.local.clear(); await chrome.storage.local.set(${JSON.stringify(seeded)}); location.reload(); return true;`).catch(() => {});
    await new Promise((r) => setTimeout(r, 300));
    await waitFor(() => panel.evaluate('return document.readyState === "complete" && !!document.querySelector("#sendBtn") && document.querySelector("#onboard").hidden;'), { what: 'the panel to reload with its settings' });
    await new Promise((r) => setTimeout(r, 500));
    // Confine the run to the page's tab (the panel sits in another window here).
    // A scenario that needs the whole browser (settings.mode "full": it opens
    // tabs) only gets the page's tab and window as the current ones.
    const whole = settings.mode === 'full' || settings.mode === 'monitor';
    const tabId = await panel.evaluate(`
      const tabs = await chrome.tabs.query({});
      const t = tabs.find((x) => x.url === ${JSON.stringify(scenario.url)}) || tabs.find((x) => (x.url || '').startsWith(${JSON.stringify(scenario.url.split('?')[0])}));
      if (!t) return null;
      const m = await import(chrome.runtime.getURL(${JSON.stringify(fs.existsSync(path.join(ext, 'src/tools/tools.js')) ? 'src/tools/tools.js' : 'tools.js')}));
      ${whole ? 'm.agent.tabId = t.id; m.agent.windowId = t.windowId;' : 'await m.setLockedTab(t.id);'}
      if (${trace ? 'true' : 'false'}) m.agent.trace = true;
      return t.id;`);
    if (tabId == null) throw new Error('The panel could not find the scenario tab');

    const t0 = performance.now();
    await panel.evaluate(`
      const input = document.querySelector('#input');
      input.value = ${JSON.stringify(scenario.prompt)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#sendBtn').click();
      return true;`);
    await waitFor(() => panel.evaluate('return document.body.classList.contains("running");'), { what: 'the run to start', gap: 20 });
    await waitFor(() => panel.evaluate('return !document.body.classList.contains("running");'), { what: 'the run to end', timeout: scenario.timeout || 180000, gap: 50 });
    const wall = performance.now() - t0;
    await new Promise((r) => setTimeout(r, 300));
    const chat = await panel.evaluate(`
      const all = await chrome.storage.local.get(null);
      const full = (h) => (h?.store === 2 ? { ...h, messages: (h.segs?.m || []).flatMap(([key]) => all[key] || []), log: (h.segs?.l || []).flatMap(([key]) => all[key] || []) } : h);
      const chats = Object.entries(all).filter(([k]) => k.startsWith('chat:')).map(([, v]) => full(v)).sort((a, b) => (b.updated || 0) - (a.updated || 0));
      const m = chats[0]?.messages || [];
      return chats[0] ? { log: chats[0].log, last: m.length ? { role: m.at(-1).role, hidden: !!m.at(-1)._hidden, text: String(m.at(-1).content || '').slice(0, 200) } : null } : null;`);
    const verdict = scenario.verify ? await page.evaluate(`return (${scenario.verify})();`) : null;
    // --shot: what the panel looked like when the run ended.
    if (shot) fs.writeFileSync(shot, Buffer.from((await panel.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    return { wall, log: chat?.log || [], lastMessage: chat?.last || null, requests: mock.state.requests, scriptError: mock.state.error, verdict, manifest: JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8')).version };
  } finally {
    for (const c of open) c.close();
    browser.close();
    mock.server.close();
    files?.server.close();
  }
}

// ── Reporting ──
export function summarize(run) {
  const log = run.log;
  const end = log.findLast((e) => e.type === 'end');
  const tools = log.filter((e) => e.type === 'tool');
  const llm = log.filter((e) => e.type === 'llm');
  const sum = (a, k) => a.reduce((s, x) => s + (+x[k] || 0), 0);
  const byTool = {};
  for (const t of tools) { const b = byTool[t.name] ||= { n: 0, ms: 0 }; b.n++; b.ms += t.ms || 0; }
  // Time between one reply finishing and the next request arriving: the engine's own.
  const reqs = run.requests;
  let between = 0;
  for (let i = 1; i < reqs.length; i++) between += Math.max(0, reqs[i].at - (reqs[i - 1].done ?? reqs[i - 1].at));
  return {
    version: end?.version || run.manifest, wallMs: Math.round(end?.ms ?? run.wall), rounds: llm.length, toolCalls: tools.filter((t) => !t.auto).length,
    toolMs: Math.round(sum(tools, 'ms')), llmMs: Math.round(sum(llm, 'ms')), betweenMs: Math.round(between),
    firstRequestMs: reqs.length ? Math.round(reqs[0].at - (log.find((e) => e.type === 'run')?.t ? 0 : 0)) : 0,
    requestBytes: reqs.reduce((s, r) => s + r.bytes, 0), images: reqs.reduce((s, r) => s + r.images, 0),
    failures: tools.filter((t) => t.ok === false).length, byTool, verdict: run.verdict, scriptError: run.scriptError || null,
    // Final checks run, and how many ended with the answer confirmed instead of written out again.
    finalChecks: tools.filter((t) => t.auto && t.name !== 'initial_view').length, confirmed: log.filter((e) => e.type === 'final' && e.confirmed).length,
    events: log.filter((e) => !['tool', 'llm', 'run', 'end'].includes(e.type)).map((e) => (e.type === 'route' ? `route:${e.action}${e.host ? `(${e.host}, ${e.why})` : ''}` : e.type === 'retry' ? `retry(${e.slow ? 'slow start' : e.message})` : e.type)),
    hosts: reqs.reduce((m, r) => { if (r.host && !r.dropped) m[r.host] = (m[r.host] || 0) + 1; return m; }, {}),
    ignored: [...new Set(reqs.flatMap((r) => r.ignore || []))],
  };
}

export const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[(s.length >> 1) - 1] + s[s.length >> 1]) / 2) : 0; };

const sec = (ms) => `${(ms / 1000).toFixed(2)}s`;
function line(i, runs, s) {
  return `run ${i + 1}/${runs} v${s.version}: wall ${sec(s.wallMs)} · ${s.rounds} rounds · tools ${sec(s.toolMs)} · between replies ${sec(s.betweenMs)} · ${s.failures} failed calls · page result ${s.pass == null ? JSON.stringify(s.verdict) : s.pass ? 'PASS' : `FAIL ${JSON.stringify(s.verdict)}`}${s.scriptError ? ` · SCRIPT ERROR: ${s.scriptError}` : ''}`;
}
// Runs on a busy machine come out slow, never fast, so the best run says most
// about the build and the median about the day.
function totals(out) {
  const of = (k) => out.map((s) => s[k]);
  return { best: Math.min(...of('wallMs')), median: Math.round(median(of('wallMs'))), tools: Math.round(median(of('toolMs'))), bestTools: Math.min(...of('toolMs')), rounds: Math.round(median(of('rounds'))), pass: out.every((s) => s.pass !== false && !s.scriptError) };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
  const bin = findBrowser(opt('chrome', null));
  if (!bin) { console.error('No Chromium found. Set CHROME_BIN or pass --chrome /path/to/chrome (Chrome for Testing, Chromium or Edge).'); process.exit(2); }
  const ext = path.resolve(opt('ext', ROOT));
  const other = opt('compare', null) ? path.resolve(opt('compare', null)) : null;
  const name = opt('scenario', 'gauntlet-medium');
  const scenario = (await import(pathToFileURL(path.join(ROOT, 'e2e/replays', `${name}.mjs`)).href)).default;
  const runs = Math.max(1, +opt('runs', 3) || 3);
  const think = Math.max(0, +opt('think', 0) || 0);
  const pace = Math.max(0, +opt('pace', 0) || 0);
  const verbose = args.includes('--verbose');
  const one = async (dir, i, tag = '') => {
    const r = await runOnce({ bin, ext: dir, scenario, headed: args.includes('--headed'), think, pace, shot: dir === ext ? opt('shot', null) : null, trace: args.includes('--trace'), realThrottling: args.includes('--real-throttling') });
    const s = summarize(r);
    s.pass = scenario.passed ? !!scenario.passed(s.verdict) && !s.scriptError : null;
    console.log(`${tag}${line(i, runs, s)}`);
    if (!tag || verbose) console.log(`  ${Object.entries(s.byTool).sort((a, b) => b[1].ms - a[1].ms).map(([k, v]) => `${k} ${v.n}× ${v.ms}ms`).join(' · ')}`);
    if (verbose || scenario.host) console.log(`  hosts ${JSON.stringify(s.hosts)} · left out of requests: ${s.ignored.join(', ') || 'none'} · events: ${s.events.join(', ') || 'none'}`);
    if (verbose) console.log(`  final checks ${s.finalChecks}, confirmed ${s.confirmed} · chat ends with ${JSON.stringify(r.lastMessage)}`);
    if (s.scriptError) { const lastTool = r.log.findLast((e) => e.type === 'tool'); console.log(`  last result before the script stopped:\n${String(lastTool?.result || '').slice(0, 3000)}`); }
    if (dir === ext && opt('dump', null)) fs.writeFileSync(opt('dump', null), JSON.stringify(r.log, null, 1));
    if (verbose) for (const e of r.log) if (e.type === 'tool') console.log(`    ${String(e.name).padEnd(12)} ${String(e.ms ?? '').padStart(5)}ms ok=${e.ok} ${JSON.stringify(e.args ?? '').slice(0, 90)} => ${JSON.stringify(e.result ?? '').slice(0, 110)}${e.trace ? `\n        ${e.trace}` : ''}`);
    return s;
  };
  const out = [], base = [];
  // With --compare the two builds take turns, so a busy spell hits both alike.
  for (let i = 0; i < runs; i++) {
    if (other) base.push(await one(other, i, 'other  '));
    out.push(await one(ext, i, other ? 'this   ' : ''));
  }
  const t = totals(out);
  console.log(`\n${name} · v${out[0].version} · ${runs} run(s): wall best ${sec(t.best)}, median ${sec(t.median)} · tools median ${sec(t.tools)} · rounds ${t.rounds}${t.pass ? '' : ' · NOT ALL PASSED'}`);
  if (other) {
    const b = totals(base);
    console.log(`${name} · v${base[0].version} (--compare) · ${runs} run(s): wall best ${sec(b.best)}, median ${sec(b.median)} · tools median ${sec(b.tools)} · rounds ${b.rounds}${b.pass ? '' : ' · NOT ALL PASSED'}`);
    console.log(`engine time, this build against the other: best ${(b.best / t.best).toFixed(2)}× · median ${(b.median / t.median).toFixed(2)}× · model rounds ${b.rounds} → ${t.rounds}`);
  }
  const json = opt('json', null);
  if (json) fs.writeFileSync(json, JSON.stringify({ scenario: name, ext, compare: other, think, runs: out, compareRuns: base }, null, 1));
  if ([...out, ...base].some((s) => s.scriptError || s.pass === false)) { console.error('Replay did not reach the expected page result.'); process.exitCode = 1; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message || e); process.exit(1); });
}
