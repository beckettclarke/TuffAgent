#!/usr/bin/env node
// Headless Firefox-family gate: the same fixture suites as run-browser-checks.mjs
// (every test/*.html that names its entry point in <meta name="tuff-checks">), in
// Firefox, Zen or another Gecko browser, driven over WebDriver BiDi. Gecko has no
// DevTools protocol for extensions, so this is where the synthetic-input and
// CDP-free paths get exercised. Zero dependencies (Node 22+ for the global WebSocket).
//
// Usage:
//   node scripts/run-firefox-checks.mjs [--firefox /path/to/firefox-or-zen] [--only name[,name]] [--headed]
//                                       [--pages-only | --extension-only] [--check text] [--scenario office-flow]
//                                       [--viewport 756x413] [--allow-update]
//
// What runs:
//   1. Page suites: content.js as a page script, as the fixtures load it.
//   2. The real extension, as a temporary add-on in the throwaway profile:
//      - it boots: compat flags, the APIs the code relies on, what Gecko says of the
//        manifest, and the sidebar showing the panel;
//      - the suites that ask for it (<meta name="tuff-checks-content-script">) run again
//        inside the content script's own sandbox, behind Firefox's Xray wrappers;
//      - e2e/engine-checks.js drives the real tools (tools.js exec) against real pages,
//        with the page's own record as the judge (--check runs those whose name has the text);
//      - one replay scenario (e2e/replays/) runs end to end against the scripted mock
//        model, with the panel in the browser's real sidebar.
//
// The browser always gets a new temporary profile (--profile <tmp> --no-remote), is
// closed through the protocol, and only the process that reports that profile is ever
// killed. A browser of the same family that is already open is left alone. A browser
// with an update of itself waiting is not started (it would install it): --allow-update.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startStaticServer, discoverSuites } from './run-browser-checks.mjs';
import { startMockModel, summarize } from './bench-replay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Firefox proper first, then the forks. FIREFOX_BIN or --firefox names one outright.
export function findFirefox(explicit) {
  if (explicit) {
    if (fs.existsSync(explicit)) return explicit;
    throw new Error(`Browser binary not found at ${explicit}`);
  }
  const env = process.env.FIREFOX_BIN;
  if (env && fs.existsSync(env)) return env;
  const mac = (app, bin) => `/Applications/${app}.app/Contents/MacOS/${bin}`;
  const candidates = process.platform === 'darwin'
    ? [mac('Firefox', 'firefox'), mac('Firefox Developer Edition', 'firefox'), mac('Firefox Nightly', 'firefox'),
      mac('Zen', 'zen'), mac('Zen Browser', 'zen'), mac('LibreWolf', 'librewolf'), mac('Waterfox', 'waterfox'), mac('Floorp', 'floorp')]
    : process.platform === 'win32'
      ? ['C:\\Program Files\\Mozilla Firefox\\firefox.exe', 'C:\\Program Files\\Zen Browser\\zen.exe']
      : ['/usr/bin/firefox', '/usr/bin/firefox-esr', '/snap/bin/firefox', '/usr/bin/zen-browser', '/usr/bin/librewolf'];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

// A browser that has downloaded an update of itself installs it at its next start,
// whoever starts it and whatever the profile: the update folder belongs to the
// installed copy. A test run must not be what rewrites the user's browser, so a start
// with an update waiting is refused. Returns the waiting update's status, or null.
export function pendingUpdate(bin, { home = os.homedir(), platform = process.platform } = {}) {
  const roots = [];
  if (platform === 'darwin') {
    // ~/Library/Caches/Mozilla/updates/<path of the .app, without the extension>
    const app = String(bin).match(/^\/*(.+?)\.app\//)?.[1];
    if (app) roots.push(path.join(home, 'Library/Caches/Mozilla/updates', app));
  } else {
    // Keyed by a hash of the install path elsewhere: look at every install's folder.
    const base = platform === 'win32' ? path.join(process.env.ProgramData || 'C:\\ProgramData', 'Mozilla-1de4eec8-1241-4177-a864-e594e8d1fb38', 'updates') : path.join(home, '.cache/mozilla/updates');
    const walk = (dir, depth) => {
      let names = [];
      try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      if (names.some((d) => d.name === 'updates' && d.isDirectory())) roots.push(dir);
      else if (depth < 6) for (const d of names) if (d.isDirectory()) walk(path.join(dir, d.name), depth + 1);
    };
    walk(base, 0);
  }
  for (const root of roots) {
    let status = '';
    try { status = fs.readFileSync(path.join(root, 'updates/0/update.status'), 'utf8').trim(); } catch { continue; }
    // pending* = downloaded, applied* = staged: both are installed by the next start.
    if (/^(?:pending|applied)/.test(status)) return { status, dir: root };
  }
  return null;
}

// A profile that stays offline and quiet: no updater (it would rewrite the installed
// app), no first-run pages, no telemetry, and focus that works without a real window.
const PREFS = {
  'app.update.disabledForTesting': true, 'app.update.auto': false, 'app.update.enabled': false, 'app.update.staging.enabled': false,
  'app.update.checkInstallTime': false, 'app.update.service.enabled': false, 'app.update.background.scheduling.enabled': false,
  'app.normandy.enabled': false, 'browser.shell.checkDefaultBrowser': false, 'browser.aboutwelcome.enabled': false,
  'browser.startup.homepage_override.mstone': 'ignore', 'startup.homepage_welcome_url': '', 'startup.homepage_welcome_url.additional': '',
  'browser.startup.page': 0, 'browser.newtabpage.enabled': false, 'browser.sessionstore.resume_from_crash': false,
  'datareporting.policy.dataSubmissionEnabled': false, 'datareporting.healthreport.uploadEnabled': false,
  'toolkit.telemetry.reportingpolicy.firstRun': false, 'toolkit.telemetry.server': '',
  'extensions.update.enabled': false, 'extensions.getAddons.cache.enabled': false, 'extensions.systemAddon.update.enabled': false,
  'browser.safebrowsing.malware.enabled': false, 'browser.safebrowsing.phishing.enabled': false, 'browser.safebrowsing.downloads.enabled': false,
  'network.captive-portal-service.enabled': false, 'network.connectivity-service.enabled': false,
  'services.settings.server': 'data:,#remote-settings-dummy/v1', 'browser.region.network.url': '', 'browser.search.update': false,
  'focusmanager.testmode': true, 'remote.active-protocols': 1, 'zen.welcome-screen.seen': true,
  // Files a test downloads stay out of the user's Downloads folder (the folder is set at launch).
  'browser.download.folderList': 2, 'browser.download.useDownloadDir': true, 'browser.download.alwaysOpenPanel': false,
  'browser.download.always_ask_before_handling_new_types': false, 'browser.download.manager.showWhenStarting': false,
  // A panel or page that is not the front tab still runs its timers at full speed.
  'dom.min_background_timeout_value': 4, 'dom.timeout.enable_budget_timer_throttling': false,
};

// A fixed internal UUID for the add-on, so its moz-extension:// pages have a known address.
export const GECKO_ID = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).browser_specific_settings?.gecko?.id;

export async function connectBidi(port) {
  if (typeof WebSocket === 'undefined') throw new Error('Node 22+ built-in WebSocket is required.');
  const ws = new WebSocket(`ws://127.0.0.1:${port}/session`);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error(`Could not connect to WebDriver BiDi on port ${port}`)); });
  let seq = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.type === 'error') rej(new Error(`${msg.error}: ${msg.message}`)); else res(msg.result);
    } else if (msg.type === 'event') for (const fn of listeners.get(msg.method) || []) fn(msg.params);
  };
  ws.onclose = () => { for (const { rej } of pending.values()) rej(new Error('The browser closed the connection')); pending.clear(); };
  const send = (method, params = {}) => {
    const id = ++seq;
    ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => pending.set(id, { res, rej }));
  };
  const session = await send('session.new', { capabilities: { alwaysMatch: { unhandledPromptBehavior: { default: 'ignore' } } } });
  // Runs an async function body in a tab and returns its JSON value.
  const evaluate = async (context, body, { timeout = 60000, sandbox } = {}) => {
    let t;
    const late = new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`Page call timed out after ${timeout / 1000}s`)), timeout); });
    const run = send('script.evaluate', {
      expression: `(async () => { ${body} })().then((v) => JSON.stringify(v === undefined ? null : v))`,
      target: sandbox ? { context, sandbox } : { context }, awaitPromise: true,
    });
    const r = await Promise.race([run, late]).finally(() => clearTimeout(t));
    if (r.type !== 'success') throw new Error(`Page error: ${r.exceptionDetails?.text || JSON.stringify(r).slice(0, 300)}`);
    return JSON.parse(r.result.value);
  };
  return {
    send, evaluate, capabilities: session.capabilities,
    on(method, fn) { const set = listeners.get(method) || new Set(); set.add(fn); listeners.set(method, set); return () => set.delete(fn); },
    // A new tab (or window) on a URL, loaded.
    async open(url, { type = 'tab' } = {}) {
      const { context } = await send('browsingContext.create', { type });
      await send('browsingContext.navigate', { context, url, wait: 'complete' });
      return context;
    },
    closeTab: (context) => send('browsingContext.close', { context }).catch(() => {}),
    close() { try { ws.close(); } catch {} },
  };
}

// Processes started with this profile: the browser itself and, on macOS, the copy of
// itself that a headless launch re-executes as (the first process then exits with 0).
function pidsFor(profile) {
  try {
    return execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8', maxBuffer: 16 << 20 }).split('\n')
      .filter((l) => l.includes(profile)).map((l) => +l.trim().split(/\s+/)[0]).filter((p) => p && p !== process.pid);
  } catch { return []; }
}

export async function launchFirefox(bin, { headed = false, size = [1366, 900], prefs = {}, uuid = randomUUID(), timeout = 120000, allowUpdate = false } = {}) {
  const waiting = allowUpdate ? null : pendingUpdate(bin);
  if (waiting) {
    throw new Error(`${bin} has an update of itself waiting (${waiting.status}, in ${waiting.dir}) and would install it as it starts. `
      + 'Not started. Open the browser yourself once so it updates, or pass --allow-update to let this run do it.');
  }
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tuffagent-fx-'));
  const all = { ...PREFS, 'browser.download.dir': path.join(profile, 'downloads'), ...(GECKO_ID ? { 'extensions.webextensions.uuids': JSON.stringify({ [GECKO_ID]: uuid }) } : {}), ...prefs };
  fs.writeFileSync(path.join(profile, 'user.js'), Object.entries(all).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n') + '\n');
  const proc = spawn(bin, ['--profile', profile, '--no-remote', ...(headed ? [] : ['--headless']), '--remote-debugging-port=0',
    `--width=${size[0]}`, `--height=${size[1]}`, 'about:blank'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    // System access lets the run open the extension's own pages and its sidebar, which no web page may.
    env: { ...process.env, MOZ_CRASHREPORTER_DISABLE: '1', MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1', MOZ_HEADLESS_WIDTH: String(size[0]), MOZ_HEADLESS_HEIGHT: String(size[1]), ...(headed ? {} : { MOZ_HEADLESS: '1' }) },
  });
  let out = '', exit = null, bidi = null;
  proc.stdout.on('data', (b) => { out += b; }); proc.stderr.on('data', (b) => { out += b; });
  proc.on('exit', (code) => { exit = code; });
  const kill = async () => {
    // The browser said which process and profile it is; anything else is not ours.
    const own = bidi?.capabilities?.['moz:profile'] && path.resolve(bidi.capabilities['moz:profile']) === fs.realpathSync(profile) ? [bidi.capabilities['moz:processID']] : [];
    if (bidi) { await Promise.race([bidi.send('browser.close').catch(() => {}), sleep(5000)]); bidi.close(); }
    const alive = () => [...new Set([...own, ...pidsFor(profile), ...(exit == null ? [proc.pid] : [])])].filter((p) => { try { process.kill(p, 0); return true; } catch { return false; } });
    for (let i = 0; i < 30 && alive().length; i++) await sleep(100);
    for (const sig of ['SIGTERM', 'SIGKILL']) {
      for (const p of alive()) { try { process.kill(p, sig); } catch {} }
      for (let i = 0; i < 20 && alive().length; i++) await sleep(100);
    }
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  };
  try {
    // The port is written into the profile, which also covers the re-executed copy.
    const file = path.join(profile, 'WebDriverBiDiServer.json');
    const end = Date.now() + timeout;
    let port = null;
    while (!port) {
      if (exit != null && exit !== 0) throw new Error(`The browser exited early (${exit}).\n${out.slice(-2000)}`);
      try { port = JSON.parse(fs.readFileSync(file, 'utf8')).ws_port; } catch {}
      port ||= +(out.match(/WebDriver BiDi listening on ws:\/\/[^:\s]+:(\d+)/)?.[1] || 0) || null;
      if (!port && Date.now() > end) throw new Error(`Timed out waiting for WebDriver BiDi (does this browser take --remote-debugging-port?).\n${out.slice(-2000)}`);
      if (!port) await sleep(100);
    }
    for (let i = 0; ; i++) {
      try { bidi = await connectBidi(port); break; }
      catch (e) { if (i > 50) throw e; await sleep(200); }
    }
    return { bidi, port, profile, uuid, base: `moz-extension://${uuid}`, close: kill };
  } catch (e) { await kill(); throw e; }
}

async function waitFor(fn, { timeout = 30000, gap = 150, what = 'condition' } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(gap);
  }
}

// The viewport headless Chrome gives these suites in run-browser-checks.mjs. Some checks
// depend on it (a canvas is "dominant" at a quarter of the viewport), so both browsers
// get the same one and what differs between the runs is the browser.
const VIEWPORT = [756, 413];

// Runs one fixture suite and returns { ok, out, logs, error }, as the Chrome runner does.
const RUN = (fnName) => `
  const logs = [];
  const origLog = console.log, origErr = console.error;
  console.log = (...a) => { logs.push(a.map(String).join(' ')); origLog(...a); };
  console.error = (...a) => { logs.push('ERR: ' + a.map(String).join(' ')); origErr(...a); };
  try { return { ok: true, out: await window[${JSON.stringify(fnName)}](), logs }; }
  catch (e) { return { ok: false, error: String(e?.stack || e), logs }; }
  finally { console.log = origLog; console.error = origErr; }`;

async function openSuite(bidi, s, viewport) {
  const { context } = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.setViewport', { context, viewport: { width: viewport[0], height: viewport[1] } }).catch(() => {});
  await bidi.send('browsingContext.navigate', { context, url: s.url, wait: 'complete' });
  return context;
}

// 1. content.js as a page script, the way the fixture loads it.
async function runPageSuite(bidi, s, viewport) {
  const tab = await openSuite(bidi, s, viewport);
  try {
    const ready = await bidi.evaluate(tab, `
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        if (typeof window[${JSON.stringify(s.fn)}] === 'function' && window.__tuff) return true;
        await new Promise((r) => setTimeout(r, 100));
      }
      return { hasFn: typeof window[${JSON.stringify(s.fn)}] === 'function', hasTuff: !!window.__tuff };`);
    if (ready !== true) throw new Error(`Timed out waiting for ${s.fn} and content.js (${JSON.stringify(ready)})`);
    return await bidi.evaluate(tab, RUN(s.fn), { timeout: 240000 });
  } finally { await bidi.closeTab(tab); }
}

// One suite's rows, printed the way run-browser-checks.mjs prints them. A row with
// `skipped` is a check that says of itself that it cannot run in this browser, and why.
export function report(name, res) {
  for (const line of res.logs || []) console.log('  ' + line);
  const rows = Array.isArray(res.out) ? res.out : [];
  const skipped = rows.filter((r) => r?.skipped);
  const bad = rows.filter((r) => r && r.pass !== true && !r.skipped);
  for (const r of skipped) console.log(`  SKIP ${r.name}\n       ${r.skipped}`);
  for (const r of bad) console.log(`  FAIL ${r.name}\n       ${String(r.detail ?? '').split('\n').slice(0, 10).join('\n       ')}`);
  if (rows.length) console.log(`  ${rows.length - bad.length - skipped.length} of ${rows.length - skipped.length} checks passed${skipped.length ? `, ${skipped.length} skipped (not for this browser)` : ''}`);
  const failed = !res.ok || bad.length > 0 || !rows.length || (res.logs || []).some((l) => /^\s*FAIL\b|^ERR:/i.test(l));
  if (res.error) console.error('  ERROR:', res.error);
  console.log(`  ${failed ? 'FAILED' : 'PASS'}: ${name}`);
  return { failed, rows: rows.length, skipped: skipped.length, bad: bad.length };
}

// ── 2. The real extension ──
// Installed as a temporary add-on from the source folder. A web page may not open an
// extension's pages, so the browser's own UI document opens the panel in a tab; that
// page is then where this run calls the extension's APIs and modules from.
export async function loadExtension(browser, dir = ROOT) {
  const { bidi, base } = browser;
  await bidi.send('webExtension.install', { extensionData: { type: 'path', path: dir } });
  const ui = (await bidi.send('browsingContext.getTree', { 'moz:scope': 'chrome' })).contexts[0].context;
  const url = `${base}/sidepanel.html`;
  await bidi.evaluate(ui, `gBrowser.addTab(${JSON.stringify(url)}, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); return true;`);
  const panel = await waitFor(async () => (await bidi.send('browsingContext.getTree', {})).contexts.find((c) => c.url === url)?.context, { what: 'the panel page to open' });
  await waitFor(() => bidi.evaluate(panel, 'return !!document.querySelector("#input") && !!globalThis.chrome?.storage;'), { what: 'the panel to load' });
  return { panel, ui, sidebarId: `${GECKO_ID.replace(/[^a-z0-9_-]/gi, '_').toLowerCase()}-sidebar-action` };
}

// What the code may call without asking first, and what it must check for.
const NEEDS = ['scripting.executeScript', 'tabs.captureVisibleTab', 'tabs.query', 'downloads.download', 'downloads.search', 'downloads.onCreated',
  'webRequest.onBeforeRequest', 'webNavigation.onBeforeNavigate', 'webNavigation.getAllFrames', 'permissions.contains', 'permissions.request',
  'bookmarks.search', 'history.search', 'storage.local', 'windows.getCurrent', 'commands.getAll', 'action.onClicked', 'sidebarAction.toggle', 'runtime.getManifest'];
const GUARDED = ['sidePanel', 'debugger'];
// Keys in the shared manifest that only Chrome reads (scripts/pack.mjs strips them from the store build).
const CHROME_KEYS = /sidePanel|side_panel|debugger|minimum_chrome_version|version_name|service_worker/;

async function bootChecks(browser, ext) {
  const { bidi } = browser;
  const rows = [];
  const row = (name, pass, detail = '') => rows.push({ name, pass: !!pass, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  const p = await bidi.evaluate(ext.panel, `
    for (let i = 0; i < 50 && !document.querySelector('#ver')?.textContent; i++) await new Promise((r) => setTimeout(r, 100));
    document.querySelector('#settingsBtn')?.click();
    const compat = await import(chrome.runtime.getURL('compat.js'));
    const sites = await import(chrome.runtime.getURL('sites/index.js'));
    const at = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), chrome);
    const bg = await chrome.runtime.getBackgroundPage().then((w) => !!w, (e) => 'ERR ' + e.message);
    return { FIREFOX: compat.FIREFOX, CAN_DEBUG: compat.CAN_DEBUG, packs: sites.PACKS.length, promise: globalThis.chrome === globalThis.browser,
      input: !!document.querySelector('#input'), trustedRow: document.querySelector('#setTrusted')?.closest('.set-row')?.style.display, version: document.querySelector('#ver')?.textContent,
      missing: ${JSON.stringify(NEEDS)}.filter((k) => at(k) == null), present: ${JSON.stringify(GUARDED)}.filter((k) => chrome[k] != null),
      captureTab: typeof chrome.tabs.captureTab, group: typeof chrome.tabs.group, tabGroups: typeof chrome.tabGroups, uad: typeof navigator.userAgentData,
      host: await chrome.permissions.contains({ origins: ['<all_urls>'] }), clip: await chrome.permissions.contains({ permissions: ['clipboardRead', 'clipboardWrite'] }), bg };`);
  row('compat: FIREFOX is set, there is no DevTools protocol, and the Chrome-only site packs are off', p.FIREFOX === true && p.CAN_DEBUG === false && p.packs === 0 && p.promise === true, p);
  row('panel: boots, shows its version, and hides the trusted-input setting Firefox cannot honour', p.input && /^v\d/.test(p.version || '') && p.trustedRow === 'none', p);
  row('permissions: access to all sites is granted at install (content scripts and captures need it)', p.host === true, p);
  row('APIs: everything the engine calls without checking exists', p.missing.length === 0, `missing: ${p.missing.join(', ')}`);
  row('APIs: what Firefox lacks is what the code checks for (sidePanel, debugger, userAgentData)', p.present.length === 0 && p.uad === 'undefined', p);
  row('background: the event page loads', p.bg === true, String(p.bg));
  console.log(`  optional here: tabs.captureTab ${p.captureTab}, tabs.group ${p.group}, tabGroups ${p.tabGroups}; clipboard permission ${p.clip ? 'granted' : 'not granted (optional, asked for on send)'}`);

  const m = await bidi.evaluate(ext.ui, `
    const { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs');
    const e = ExtensionParent.GlobalManager.getExtension(${JSON.stringify(GECKO_ID)});
    return e ? { warnings: (e.warnings || []).map(String), errors: (e.errors || []).map(String), mv: e.manifestVersion, temp: !!e.temporarilyInstalled } : null;`).catch((e) => ({ failed: e.message }));
  if (m?.failed || !m) rows.push({ name: 'manifest: what Gecko says of it', pass: true, skipped: `this browser's internals could not be asked (${m?.failed || 'extension not found'})`, detail: '' });
  else {
    const odd = [...m.warnings, ...m.errors].filter((w) => !CHROME_KEYS.test(w));
    row('manifest: Gecko loads it as MV3 and warns only about the keys that are Chrome\'s', m.mv === 3 && !odd.length, odd.join('\n') || JSON.stringify(m));
    for (const w of m.warnings) console.log(`  manifest warning (expected): ${w.replace(/\s+/g, ' ').slice(0, 160)}`);
  }

  const sb = await bidi.evaluate(ext.ui, `
    const id = ${JSON.stringify(ext.sidebarId)};
    if (!SidebarController.sidebars.has(id)) return { ids: [...SidebarController.sidebars.keys()] };
    await SidebarController.show(id);
    for (let i = 0; i < 50; i++) {
      const inner = SidebarController.browser?.contentDocument?.getElementById('webext-panels-browser');
      if (/sidepanel\\.html$/.test(inner?.currentURI?.spec || '')) return { open: SidebarController.isOpen, url: inner.currentURI.spec };
      await new Promise((r) => setTimeout(r, 100));
    }
    return { open: SidebarController.isOpen, url: null };`).catch((e) => ({ failed: e.message }));
  if (sb?.failed) rows.push({ name: 'sidebar: sidebar_action shows the panel', pass: true, skipped: `this browser's sidebar could not be driven (${sb.failed})`, detail: '' });
  else {
    const views = await waitFor(() => bidi.evaluate(ext.panel, 'return chrome.extension.getViews({ type: "sidebar" }).filter((w) => w.document.querySelector("#input")).length;'), { timeout: 8000, what: 'the sidebar view' }).catch(() => 0);
    row('sidebar: sidebar_action shows the panel document in the browser\'s sidebar', sb.open && /sidepanel\.html$/.test(sb.url || '') && views === 1, { ...sb, views });
  }
  return rows;
}

// A suite that asks for it runs once more inside the content script's sandbox: the
// checks file is injected as a content script, next to the content script the
// manifest put there, and finds the page behind Firefox's Xray wrappers.
function contentScriptChecks(s) {
  const html = fs.readFileSync(path.join(ROOT, 'test', s.file), 'utf8');
  const file = html.match(/<meta\s+name=["']tuff-checks-content-script["']\s+content=["']([\w.$/-]+)["']/i)?.[1];
  return file ? path.posix.join('test', file) : null;
}
async function runSandboxSuite(browser, ext, s, file, viewport) {
  const { bidi } = browser;
  const tab = await openSuite(bidi, s, viewport);
  try {
    await bidi.send('browsingContext.activate', { context: tab }).catch(() => {});
    return await bidi.evaluate(ext.panel, `
      const t = (await chrome.tabs.query({})).find((x) => x.url === ${JSON.stringify(s.url)});
      if (!t) return { ok: false, error: 'the panel cannot see the suite tab', logs: [] };
      const target = { tabId: t.id };
      for (let i = 0; ; i++) {
        const [r] = await chrome.scripting.executeScript({ target, func: () => !!window.__tuff });
        if (r?.result) break;
        if (i > 80) return { ok: false, error: 'the manifest content script never arrived in the suite tab', logs: [] };
        await new Promise((r) => setTimeout(r, 100));
      }
      // The file's last value is the function it defines, which cannot be handed back
      // (Firefox clones results); it has run all the same.
      await chrome.scripting.executeScript({ target, files: [${JSON.stringify(file)}] }).catch((e) => { if (!/structured.clon/i.test(String(e?.message || e))) throw e; });
      const [r] = await chrome.scripting.executeScript({ target, args: [${JSON.stringify(s.fn)}], func: async (fn) => {
        try { return { ok: true, out: await window[fn](), logs: [], sandbox: typeof window.wrappedJSObject === 'object' && window.wrappedJSObject !== window }; }
        catch (e) { return { ok: false, error: String(e?.stack || e), logs: [] }; }
      } });
      return r?.result || { ok: false, error: 'no result: ' + String(r?.error || ''), logs: [] };`, { timeout: 300000 });
  } finally { await bidi.closeTab(tab); }
}

// One replay scenario, end to end: the panel in the browser's real sidebar, a real tab,
// and the scripted mock model of bench-replay.mjs. The sidebar's document is not a tab,
// so the panel page opened earlier drives it (extension.getViews): it types the prompt,
// presses Send and watches the run, as a person would.
async function replayInSidebar(browser, ext, name, baseUrl) {
  const { bidi } = browser;
  const given = (await import(pathToFileURL(path.join(ROOT, 'e2e/replays', `${name}.mjs`)).href)).default;
  if (!given.fixture) throw new Error(`Replay "${name}" runs on a site of its own; the Firefox gate takes the local ones (e2e/fixtures).`);
  const scenario = { ...given, url: `${baseUrl}/${given.fixture}` };
  const mock = await startMockModel(scenario);
  let page = null;
  try {
    const settings = {
      backend: 'custom', model: 'replay-model', keys: { custom: 'replay' }, bases: { custom: mock.base }, prices: {},
      consult: { enabled: false }, reasoning: 'auto', fast: true, capPrice: false, overlay: true, trusted: true, confirm: false,
      mode: 'tab', unlimited: true, maxSteps: 100, instructions: '', memSuggest: false, v: 4, ...(scenario.settings || {}),
    };
    const seeded = { settings, ...(scenario.storage ? scenario.storage(mock.base) : {}) };
    if (scenario.patch) scenario.patch(seeded, mock.base);
    // The page first, in front: the sidebar's panel confines itself to its window's current tab.
    page = await bidi.open(scenario.url);
    await bidi.send('browsingContext.activate', { context: page });
    await bidi.evaluate(ext.ui, `document.getElementById('sidebar-box')?.style.setProperty('width', '420px'); await SidebarController.show(${JSON.stringify(ext.sidebarId)}); return true;`);
    const SB = 'const sb = chrome.extension.getViews({ type: "sidebar" }).find((w) => w.document.querySelector("#input"));';
    await waitFor(() => bidi.evaluate(ext.panel, `${SB} return !!sb;`), { what: 'the sidebar panel' });
    await bidi.evaluate(ext.panel, `${SB} await chrome.storage.local.clear(); await chrome.storage.local.set(${JSON.stringify(seeded)}); sb.location.reload(); return true;`);
    await sleep(400);
    await waitFor(() => bidi.evaluate(ext.panel, `${SB} return !!sb && sb.document.readyState === 'complete' && !!sb.document.querySelector('#sendBtn') && sb.document.querySelector('#onboard').hidden;`), { what: 'the sidebar panel to reload with its settings' });
    await sleep(600);
    const t0 = performance.now();
    await bidi.evaluate(ext.panel, `${SB}
      const input = sb.document.querySelector('#input');
      input.value = ${JSON.stringify(scenario.prompt)};
      input.dispatchEvent(new sb.Event('input', { bubbles: true }));
      sb.document.querySelector('#sendBtn').click();
      return true;`);
    await waitFor(() => bidi.evaluate(ext.panel, `${SB} return sb.document.body.classList.contains('running');`), { what: 'the run to start', gap: 30 });
    await waitFor(() => bidi.evaluate(ext.panel, `${SB} return !sb.document.body.classList.contains('running');`), { what: 'the run to end', timeout: scenario.timeout || 180000, gap: 100 });
    const wall = performance.now() - t0;
    await sleep(400);
    const chat = await bidi.evaluate(ext.panel, `${SB}
      const all = await chrome.storage.local.get(null);
      const full = (h) => (h?.store === 2 ? { ...h, messages: (h.segs?.m || []).flatMap(([key]) => all[key] || []), log: (h.segs?.l || []).flatMap(([key]) => all[key] || []) } : h);
      const chats = Object.entries(all).filter(([k]) => k.startsWith('chat:')).map(([, v]) => full(v)).sort((a, b) => (b.updated || 0) - (a.updated || 0));
      return { log: chats[0]?.log || [], width: sb.innerWidth, tab: (await sb.chrome.tabs.query({ active: true, windowId: (await sb.chrome.windows.getCurrent()).id })).map((t) => t.url) };`);
    const verdict = scenario.verify ? await bidi.evaluate(page, `return (${scenario.verify})();`) : null;
    const s = summarize({ wall, log: chat.log, requests: mock.state.requests, scriptError: mock.state.error, verdict, manifest: JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).version });
    s.pass = scenario.passed ? !!scenario.passed(verdict) && !s.scriptError : !s.scriptError;
    return { s, log: chat.log, width: chat.width };
  } finally {
    mock.server.close();
    if (page) await bidi.closeTab(page);
    await bidi.evaluate(ext.ui, 'SidebarController.hide(); return true;').catch(() => {});
  }
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) || (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : null);
  const only = (opt('only') || '').split(',').map((x) => x.trim()).filter(Boolean);
  const checks = (opt('check') || '').split(',').map((x) => x.trim()).filter(Boolean);
  const viewport = (opt('viewport') || '').split('x').map(Number).filter((n) => n > 0);
  const vp = viewport.length === 2 ? viewport : VIEWPORT;
  const pages = !args.includes('--extension-only'), extension = !args.includes('--pages-only');
  const bin = findFirefox(opt('firefox'));
  if (!bin) { console.error('No Firefox-family browser found. Set FIREFOX_BIN or pass --firefox /path/to/firefox (Firefox, Zen, LibreWolf…).'); process.exit(2); }
  const { server, baseUrl } = await startStaticServer(ROOT);
  let browser = null, failed = 0;
  const section = (title, res) => { console.log(`\n── ${title} ──`); if (report(title, res).failed) failed++; };
  try {
    browser = await launchFirefox(bin, { headed: args.includes('--headed'), allowUpdate: args.includes('--allow-update') });
    const cap = browser.bidi.capabilities;
    console.log(`${cap.browserName} ${cap.browserVersion} · ${cap.userAgent} · suites at ${vp[0]}×${vp[1]}`);
    const suites = discoverSuites(baseUrl).filter((s) => !only.length || only.some((o) => s.file.includes(o)));
    if (!suites.length && !checks.length) throw new Error(`No fixture suite matches --only ${only.join(',')}`);
    if (pages && !checks.length) {
      for (const s of suites) section(`${s.name} · page script`, await runPageSuite(browser.bidi, s, vp).catch((e) => ({ ok: false, error: e.message, logs: [] })));
    }
    if (extension) {
      const ext = await loadExtension(browser);
      if (!only.length && !checks.length) section('the extension, loaded as a temporary add-on', { ok: true, out: await bootChecks(browser, ext), logs: [] });
      if (!checks.length) {
        for (const s of suites) {
          const file = contentScriptChecks(s);
          if (!file) continue;
          const res = await runSandboxSuite(browser, ext, s, file, vp).catch((e) => ({ ok: false, error: e.message, logs: [] }));
          if (res.ok && res.sandbox === false) res.logs = ['ERR: the checks did not run behind Xray wrappers (no wrappedJSObject): this was not a content script sandbox'];
          section(`${s.name} · inside the content script`, res);
        }
      }
      if (!only.length) {
        const res = await browser.bidi.evaluate(ext.panel, `
          const m = await import(chrome.runtime.getURL('e2e/engine-checks.js'));
          return { ok: true, out: await m.runEngineChecks({ base: ${JSON.stringify(baseUrl)}, only: ${JSON.stringify(checks)} }), logs: [] };`, { timeout: 900000 })
          .catch((e) => ({ ok: false, error: e.message, logs: [] }));
        section('engine checks (e2e/engine-checks.js) · the real tools on real pages', res);
      }
      const name = opt('scenario') || 'office-flow';
      if (!only.length && !checks.length && name !== 'none') {
        console.log(`\n── replay ${name} · the panel in the sidebar, a scripted mock model ──`);
        try {
          const { s, log, width } = await replayInSidebar(browser, ext, name, baseUrl);
          console.log(`  v${s.version}: ${(s.wallMs / 1000).toFixed(2)}s · ${s.rounds} rounds · ${s.toolCalls} tool calls · ${s.failures} failed · sidebar ${width}px wide · page result ${s.pass ? 'PASS' : `FAIL ${JSON.stringify(s.verdict)}`}${s.scriptError ? ` · SCRIPT ERROR: ${s.scriptError}` : ''}`);
          console.log(`  ${Object.entries(s.byTool).sort((a, b) => b[1].ms - a[1].ms).map(([k, v]) => `${k} ${v.n}× ${v.ms}ms`).join(' · ')}`);
          if (!s.pass || s.failures) {
            failed++;
            for (const e of log) if (e.type === 'tool' && (e.ok === false || args.includes('--verbose'))) console.log(`    ${e.name} ok=${e.ok} ${JSON.stringify(e.args ?? '').slice(0, 120)} => ${JSON.stringify(e.result ?? '').slice(0, 400)}`);
            console.log(`  FAILED: replay ${name}`);
          } else console.log(`  PASS: replay ${name}`);
        } catch (e) { failed++; console.error(`  ERROR: ${e.message}\n  FAILED: replay ${name}`); }
      }
    }
    if (failed) { console.error(`\n${failed} Firefox section(s) failed.`); process.exitCode = 1; }
    else console.log('\nAll Firefox checks passed.');
  } finally {
    await browser?.close();
    server.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message || e); process.exit(1); });
}
