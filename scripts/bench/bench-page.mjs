#!/usr/bin/env node
// Page-level timing of the page runtime (content.js) on heavy pages: how long
// snapshot, find, get_text, the change report, wait polling and the rest take on
// a DOM of 5k / 20k / 50k elements. No extension and no model: the fixture page
// loads keys.js + content.js as plain scripts, the way test/fixture.html does,
// and each function is called directly. With --compare two builds are timed
// turn about in the same browser, so a busy spell hits both alike.
//
// Usage:
//   node scripts/bench-page.mjs [--sizes 5000,20000,50000] [--reps 5] [--compare /path/to/older/build]
//                               [--ext /path/to/build] [--flags tick=50&meter=1] [--only snapshot,find] [--json out.json]
//                               [--real-throttling]
//
// Prints the best and the median of --reps calls per function (ms). On a busy
// machine the best run says most about the code. --real-throttling launches
// without the harness flags that keep hidden tabs at full speed (off by default,
// so results stay comparable).

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findBrowser, netNoise, NO_THROTTLE_FLAGS } from './bench-replay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FIXTURE = 'e2e/fixtures/heavy-page.html';

// Runs in the page. Each entry returns the ms one call took (waits it is known
// to make on purpose are left in: they are the same for both builds).
const OPS = `(() => {
  const T = window.__tuff;
  const now = () => performance.now();
  const time = async (fn) => { const t = now(); await fn(); return now() - t; };
  const mid = () => 'ORD-' + (10000 + Math.floor(window.__evalState.rows / 2) * 7);
  let ref = null;
  const refFor = async (name) => { const s = await T.snapshot({ mode: 'all', maxChars: 4000000 }); const m = s.match(new RegExp('\\\\[(e\\\\d+)\\\\] [^\\\\n]*"' + name + '"')); return m && m[1]; };
  return {
    snapshot: () => time(() => T.snapshot({ mode: 'all' })),
    snapshot_viewport: () => time(() => T.snapshot({ mode: 'all', viewportOnly: true, maxChars: 5000 })),
    snapshot_interactive: () => time(() => T.snapshot({ mode: 'interactive' })),
    find_hit: () => time(() => T.find({ query: mid() })),
    find_miss: () => time(() => T.find({ query: 'zzqx nothing here' })),
    text_all: () => time(() => T.text({})),
    text_query: () => time(() => T.text({ query: 'ZX-4471-KESTREL' })),
    begin: () => time(() => T.begin()),
    change_report: async () => {
      T.begin();
      const p = document.createElement('p'); p.textContent = 'Saved at ' + now(); document.querySelector('#summary').after(p);
      const ms = await time(() => T.changeReport());
      p.remove();
      return ms;
    },
    point_ref: async () => { ref ||= await refFor('Filter orders'); return time(() => T.point({ ref })); },
    point_label: () => time(() => T.point({ target: 'Edit', near: mid() })),
    refind: async () => {
      // A control re-rendered by its framework: the ref's node is replaced by a copy.
      const r = await refFor('Status');
      const old = document.querySelector('#statusFilter'); const copy = old.cloneNode(true); old.replaceWith(copy);
      return time(() => T.point({ ref: r }));
    },
    view_meta: () => time(() => T.viewMeta()),
    capture_prep: async () => { const ms = await time(() => T.capturePrep({})); T.captureDone(); return ms; },
    // Two polls of "is this text on the page" (one at the start, one at the timeout).
    wait_poll_x2: () => time(() => T.waitFor({ text: 'never on this page', timeout: 1 })),
    scroll_find: async () => { const ms = await time(() => T.scroll({ find: 'ZX-4471-KESTREL' })); scrollTo(0, 0); return ms; },
    scroll_down: async () => { const ms = await time(() => T.scroll({ direction: 'down' })); scrollTo(0, 0); return ms; },
    settle_floor: () => time(() => T.quiet(80, 700)),
  };
})()`;

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error(`Could not connect to ${wsUrl}`)); });
  let seq = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(String(ev.data)); const p = pending.get(m.id); if (!p) return; pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); };
  const send = (method, params = {}) => { const id = ++seq; ws.send(JSON.stringify({ id, method, params })); return new Promise((res, rej) => pending.set(id, { res, rej })); };
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`Page error: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result?.value;
  };
  return { send, evaluate, close() { try { ws.close(); } catch {} } };
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
function serve(builds) {
  const server = http.createServer((req, res) => {
    if (netNoise(req, res)) return;
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    // /b/<n>/page.html is the fixture with build n's page runtime added; /b/<n>/<file> is that build's file.
    const m = url.match(/^\/b\/(\d+)\/(.+)$/);
    if (!m || !builds[+m[1]]) { res.writeHead(404); res.end('Not found'); return; }
    if (m[2] === 'page.html') {
      const dir = fs.existsSync(path.join(builds[+m[1]], 'src/content/content.js')) ? 'src/content/' : '';
      const html = fs.readFileSync(path.join(ROOT, FIXTURE), 'utf8').replace('</body>', `<script src="/b/${m[1]}/${dir}keys.js"></script><script src="/b/${m[1]}/${dir}content.js"></script></body>`);
      res.writeHead(200, { 'Content-Type': MIME['.html'] }); res.end(html); return;
    }
    const file = path.join(builds[+m[1]], path.normalize(m[2]).replace(/^(\.\.[/\\])+/, ''));
    if (!fs.existsSync(file)) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[s.length >> 1] : (s[(s.length >> 1) - 1] + s[s.length >> 1]) / 2; };

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
  const bin = findBrowser(opt('chrome', null));
  if (!bin) { console.error('No Chromium found. Set CHROME_BIN or pass --chrome.'); process.exit(2); }
  const builds = [path.resolve(opt('ext', ROOT)), ...(opt('compare', null) ? [path.resolve(opt('compare', null))] : [])];
  const sizes = String(opt('sizes', '5000,20000,50000')).split(',').map(Number).filter(Boolean);
  const reps = Math.max(1, +opt('reps', 5) || 5);
  const flags = opt('flags', '');
  const only = String(opt('only', '')).split(',').filter(Boolean);
  const { server, base } = await serve(builds);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuffagent-benchpage-'));
  const proc = spawn(bin, ['--headless=new', `--user-data-dir=${userDataDir}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--window-size=1300,900', ...(args.includes('--real-throttling') ? [] : NO_THROTTLE_FLAGS), 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const out = [];
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for the browser\'s debugging port')), 90000);
      const onData = (buf) => { const m = String(buf).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//); if (m) { clearTimeout(timer); resolve(+m[1]); } };
      proc.stderr.on('data', onData); proc.stdout.on('data', onData);
    });
    for (const size of sizes) {
      const pages = [];
      for (let b = 0; b < builds.length; b++) {
        const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(`${base}/b/${b}/page.html?nodes=${size}${flags ? '&' + flags : ''}`)}`, { method: 'PUT' })).json();
        const page = await connect(t.webSocketDebuggerUrl);
        for (let i = 0; i < 300 && !(await page.evaluate('return !!(window.__tuff && window.__evalState && window.__evalState.elements);').catch(() => false)); i++) await new Promise((r) => setTimeout(r, 100));
        await page.evaluate(`window.__ops = ${OPS}; return true;`);
        pages.push({ page, id: t.id, elements: await page.evaluate('return document.getElementsByTagName("*").length;') });
      }
      const names = (await pages[0].page.evaluate('return Object.keys(window.__ops);')).filter((n) => !only.length || only.some((o) => n.includes(o)));
      console.log(`\n── ${pages[0].elements} elements${flags ? ` (${flags})` : ''} · best / median of ${reps} (ms) ──`);
      for (const name of names) {
        const ms = builds.map(() => []);
        for (let r = 0; r < reps; r++) for (let b = builds.length - 1; b >= 0; b--) {
          // Each build's tab comes to the front for its turn: a hidden tab runs no frames.
          await pages[b].page.send('Page.bringToFront').catch(() => {});
          ms[b].push(await pages[b].page.evaluate(`return await window.__ops[${JSON.stringify(name)}]();`));
        }
        const cell = (a) => `${Math.min(...a).toFixed(1).padStart(8)} / ${median(a).toFixed(1).padStart(8)}`;
        const row = { size: pages[0].elements, name, this: { best: Math.min(...ms[0]), median: median(ms[0]) }, ...(ms[1] ? { other: { best: Math.min(...ms[1]), median: median(ms[1]) } } : {}) };
        out.push(row);
        console.log(`${name.padEnd(22)} this ${cell(ms[0])}${ms[1] ? `   other ${cell(ms[1])}   best ${(Math.min(...ms[1]) / Math.max(0.05, Math.min(...ms[0]))).toFixed(2)}×` : ''}`);
      }
      for (const p of pages) { p.page.close(); await fetch(`http://127.0.0.1:${port}/json/close/${p.id}`).catch(() => {}); }
    }
    const json = opt('json', null);
    if (json) fs.writeFileSync(json, JSON.stringify({ builds, flags, reps, rows: out }, null, 1));
  } finally {
    proc.kill('SIGKILL');
    server.close();
    setTimeout(() => { try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 3 }); } catch {} }, 300);
  }
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
