#!/usr/bin/env node
// Headless browser gate runner for TuffAgent's in-browser fixtures.
// Starts a local static HTTP server for the repo, launches Chrome/Chromium/Edge
// with --load-extension and a remote-debugging port, opens every test/*.html that
// names its entry point in <meta name="tuff-checks" content="fn">, runs it, and prints
// a pass/fail summary from one command. Zero external dependencies.
//
// Usage:
//   node scripts/run-browser-checks.mjs [--chrome /path/to/chrome] [--headed] [--only name[,name]] [--skip name[,name]] [--real-throttling]

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../bench/bench-replay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
};

export function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const safe = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
      const filePath = path.join(rootDir, safe === '/' ? 'test/fixtures/fixture.html' : safe);
      if (!filePath.startsWith(rootDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404); res.end('Not found'); return;
      }
      const ext = path.extname(filePath).toLowerCase();
      // ?delay=700 holds the reply back: a fixture's stand-in for a slow request.
      const delay = Math.min(+(/[?&]delay=(\d+)/.exec(req.url || '')?.[1] || 0), 5000);
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        fs.createReadStream(filePath).pipe(res);
      }, delay);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function connectCdp(wsUrl) {
  if (typeof WebSocket === 'undefined') throw new Error('Node 22+ built-in WebSocket is required.');
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
      else res(msg.result);
    } else if (msg.method && listeners.has(msg.method)) {
      for (const fn of listeners.get(msg.method)) fn(msg.params);
    }
  };
  return {
    send(method, params = {}) {
      const id = ++seq;
      ws.send(JSON.stringify({ id, method, params }));
      return new Promise((res, rej) => pending.set(id, { res, rej }));
    },
    on(method, fn) {
      const set = listeners.get(method) || new Set();
      set.add(fn); listeners.set(method, set);
      return () => set.delete(fn);
    },
    close() { try { ws.close(); } catch {} },
  };
}

// Every test/*.html that names its entry point in <meta name="tuff-checks" content="runChecks">
// is a suite: add a fixture page and its checks file, and it runs here. fixture.html and
// canva.html go first, the rest by name.
export function discoverSuites(baseUrl, dir = path.join(ROOT, 'test/fixtures')) {
  const first = ['fixture.html', 'canva.html'];
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.html'))
    .sort((a, b) => ((first.indexOf(a) + 1) || 99) - ((first.indexOf(b) + 1) || 99) || a.localeCompare(b));
  const out = [];
  for (const file of files) {
    const m = fs.readFileSync(path.join(dir, file), 'utf8').match(/<meta\s+name=["']tuff-checks["']\s+content=["']([\w$]+)["']/i);
    if (m) out.push({ file, name: `${file} (${m[1]})`, url: `${baseUrl}/test/fixtures/${file}`, fn: m[1] });
  }
  return out;
}

async function runSuite(cdpPort, url, fnName) {
  const created = await (await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
  const cdp = await connectCdp(created.webSocketDebuggerUrl);
  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    // Wait until window.__tuff and the check entry point are ready (extension content script loads at document_idle).
    const look = () => cdp.send('Runtime.evaluate', {
      expression: `(async () => {
        const deadline = Date.now() + 12000;
        while (Date.now() < deadline) {
          if (typeof window[${JSON.stringify(fnName)}] === 'function' && window.__tuff) return true;
          await new Promise((r) => setTimeout(r, 100));
        }
        return { hasFn: typeof window[${JSON.stringify(fnName)}] === 'function', hasTuff: !!window.__tuff };
      })()`,
      awaitPromise: true, returnByValue: true,
    });
    // A new tab can still be on its blank page, which the fixture then replaces: look again there.
    const ready = await look().catch((e) => { if (/context/i.test(e.message)) return look(); throw e; });
    if (ready?.result?.value !== true) {
      throw new Error(`Timed out waiting for ${fnName} and content script (${JSON.stringify(ready?.result?.value)})`);
    }
    const evalRes = await cdp.send('Runtime.evaluate', {
      expression: `(async () => {
        const logs = [];
        const origLog = console.log, origErr = console.error;
        console.log = (...a) => { logs.push(a.map(String).join(' ')); origLog(...a); };
        console.error = (...a) => { logs.push('ERR: ' + a.map(String).join(' ')); origErr(...a); };
        try {
          const out = await window[${JSON.stringify(fnName)}]();
          return { ok: true, out, logs };
        } catch (e) {
          return { ok: false, error: String(e?.stack || e), logs };
        } finally {
          console.log = origLog; console.error = origErr;
        }
      })()`,
      awaitPromise: true, returnByValue: true,
    });
    return evalRes?.result?.value || { ok: false, error: 'No result from Runtime.evaluate', logs: [] };
  } finally {
    cdp.close();
    await fetch(`http://127.0.0.1:${cdpPort}/json/close/${created.id}`).catch(() => {});
  }
}

async function main() {
  const args = process.argv.slice(2);
  const chromeArg = args.find((a) => a.startsWith('--chrome='))?.slice(9)
    || (args.includes('--chrome') ? args[args.indexOf('--chrome') + 1] : null);
  const headed = args.includes('--headed');
  // --only widgets,frames runs just the suites whose file name contains one of these.
  const only = (args.find((a) => a.startsWith('--only='))?.slice(7)
    || (args.includes('--only') ? args[args.indexOf('--only') + 1] : '') || '').split(',').map((x) => x.trim()).filter(Boolean);
  // --skip widgets runs every suite but those.
  const skip = (args.includes('--skip') ? args[args.indexOf('--skip') + 1] || '' : '').split(',').map((x) => x.trim()).filter(Boolean);
  const bin = findBrowser(chromeArg);
  if (!bin) {
    console.error('No Chrome/Chromium/Edge binary found. Set CHROME_BIN or pass --chrome /path/to/chrome.');
    process.exit(2);
  }
  const { server, baseUrl } = await startStaticServer(ROOT);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuffagent-e2e-'));
  const chromeArgs = [
    ...(headed ? [] : ['--headless=new']),
    `--user-data-dir=${userDataDir}`,
    `--disable-extensions-except=${ROOT}`,
    `--load-extension=${ROOT}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    // Hidden tabs at full speed unless --real-throttling (bench-replay.mjs NO_THROTTLE_FLAGS).
    ...(args.includes('--real-throttling') ? [] : ['--disable-background-timer-throttling']),
    'about:blank',
  ];
  const proc = spawn(bin, chromeArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
  let cdpPort = null;
  try {
    cdpPort = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for Chrome remote-debugging port')), 60000);
      const onData = (buf) => {
        const m = String(buf).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
        if (m) { clearTimeout(timer); resolve(+m[1]); }
      };
      proc.stderr.on('data', onData);
      proc.stdout.on('data', onData);
      proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Chrome exited early (${code})`)); });
    });

    const suites = discoverSuites(baseUrl).filter((s) => !only.length || only.some((o) => s.file.includes(o))).filter((s) => !skip.some((k) => s.file.includes(k)));
    if (!suites.length) throw new Error(`No fixture suite matches --only ${only.join(',')}`);
    let failed = 0;
    for (const s of suites) {
      console.log(`\n── ${s.name} ──`);
      const res = await runSuite(cdpPort, s.url, s.fn).catch((e) => ({ ok: false, error: e.message, logs: [] })); // the other suites still run
      for (const line of res.logs || []) console.log('  ' + line);
      // The suites return one row per check ({ name, pass, detail }), failures first.
      const rows = Array.isArray(res.out) ? res.out : [];
      const bad = rows.filter((r) => r && r.pass !== true);
      for (const r of bad) console.log(`  FAIL ${r.name}\n       ${String(r.detail ?? '').split('\n').slice(0, 6).join('\n       ')}`);
      if (rows.length) console.log(`  ${rows.length - bad.length} of ${rows.length} checks passed`);
      const summaryFail = bad.length > 0 || (res.ok && !rows.length) || (typeof res.out === 'object' && res.out && Number(res.out.failed) > 0);
      const logFail = (res.logs || []).some((l) => /^\s*FAIL\b|^ERR:/i.test(l));
      if (!res.ok || summaryFail || logFail) {
        failed++;
        if (res.error) console.error('  ERROR:', res.error);
      } else {
        console.log(`  PASS: ${s.name}`);
      }
    }
    if (failed) {
      console.error(`\n${failed} browser suite(s) failed.`);
      process.exitCode = 1;
    } else {
      console.log('\nAll browser fixture suites passed.');
    }
  } finally {
    proc.kill('SIGKILL');
    server.close();
    await new Promise((r) => setTimeout(r, 300));
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 3 }); } catch {}
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message || e); process.exit(1); });
}
