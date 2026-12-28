#!/usr/bin/env node
// Side-panel profile: what the panel page itself costs during a run. The agent
// loop and the chat UI share one thread, so everything the UI does between a
// tool finishing and the next request going out, or while a reply streams, is
// time on every round. This drives a replay scenario (default: long-run) like
// scripts/bench-replay.mjs does and takes its numbers inside the panel:
//
//   per round   stream ended → first tool started, last tool finished → next
//               request sent (the loop's own time, tool time taken out), and
//               how long the panel took to take in the reply's stream
//   whole run   thread CPU time by kind (script, style, layout, the rest), long
//               tasks, JS heap / DOM nodes / listeners before and after
//   storage     every chrome.storage.local.set: keys, bytes, time
//   start-up    reopening the panel on the chat the run left: time to a usable
//               composer and to the first frame, and its CPU time
//   requests    a digest of every request body, to show two builds send the same bytes
//   the page    a digest of what the conversation shows, steps closed and opened
//
// Usage:
//   node scripts/bench-panel.mjs [--scenario long-run] [--runs 1] [--compare /other/build] [--ext /build]
//                                [--pace 0] [--chunk 0] [--restores 3] [--idle 0] [--profile] [--trace] [--json out.json] [--bodies dir]
//
// --pace  ms between the pieces of a reply (0: all at once; 2–8 is a fast model's
//         stream and makes every frame repaint). --chunk overrides the piece size.
// --profile adds a sampling CPU profile and prints where script time went.
// --trace adds a timeline trace: thread time by kind of work, and what made style stale.
// --idle  seconds to watch the panel before the run, with nothing going on.
// --compare takes turns with another build in a browser of its own.
// CPU times are thread time, so a busy machine inflates them far less than it
// inflates wall-clock numbers; still compare medians of several runs.

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findBrowser, connectCdp, startStatic, startMockModel, launch, extensionId, targets, waitFor, median } from './bench-replay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Everything here waits on a browser that may share the machine with a dozen others.
const SLOW = 6;

// Runs in the panel before the run: times the model requests and their streams,
// the steps, long tasks and storage writes, without touching the extension's code.
const PROBE = `(() => {
  if (window.__probe) return true;
  const P = window.__probe = { reqs: [], steps: [], phases: [], long: [], sets: [] };
  const realFetch = window.fetch;
  window.fetch = async function (url, init) {
    if (init?.method !== 'POST' || !/\\/chat\\/completions$|\\/messages$/.test(String(url))) return realFetch.apply(this, arguments);
    const rec = { sent: performance.now(), bytes: typeof init.body === 'string' ? init.body.length : init.body?.size || 0, chunks: 0 };
    P.reqs.push(rec);
    const res = await realFetch.apply(this, arguments);
    rec.headers = performance.now();
    const body = res.body, getReader = body.getReader.bind(body);
    body.getReader = () => {
      const r = getReader(), read = r.read.bind(r);
      r.read = async () => {
        const x = await read();
        const t = performance.now();
        if (x.done) rec.end = t; else { rec.first ??= t; rec.chunks++; }
        return x;
      };
      return r;
    };
    return res;
  };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) P.long.push({ t: e.startTime, d: e.duration }); }).observe({ type: 'longtask' }); } catch {}
  const mo = new MutationObserver((list) => {
    const t = performance.now();
    for (const m of list) {
      if (m.target === document.body) P.phases.push({ t, phase: document.body.dataset.phase || '' });
      else if (m.target.classList?.contains('step') && /\\brunning\\b/.test(m.oldValue || '') && !m.target.classList.contains('running')) P.steps.push({ t });
    }
  });
  mo.observe(document.body, { attributes: true, attributeFilter: ['data-phase'] });
  mo.observe(document.querySelector('#thread'), { attributes: true, attributeFilter: ['class'], attributeOldValue: true, subtree: true });
  try {
    const area = chrome.storage.local, realSet = area.set.bind(area);
    area.set = (obj) => {
      // A chat's head ("chat:<id>") and its pieces ("chatseg:…", chatstore.js) count as "chat".
      const rec = { t: performance.now(), keys: [...new Set(Object.keys(obj).map((k) => k.replace(/^chat:.*/, 'chat:*').replace(/^chatseg:.*/, 'chatseg:*')))], bytes: 0 };
      for (const k of Object.keys(obj)) { const n = /^chat(seg)?:/.test(k) ? 'chat' : k; rec[n] = (rec[n] || 0) + (JSON.stringify(obj[k])?.length || 0); }
      rec.bytes = Object.entries(rec).filter(([k, v]) => typeof v === 'number' && !['t', 'bytes'].includes(k)).reduce((n, [, v]) => n + v, 0);
      const t0 = performance.now();
      const p = realSet(obj);
      rec.sync = performance.now() - t0;
      P.sets.push(rec);
      return p.then((v) => { rec.done = performance.now() - t0; return v; });
    };
  } catch {}
  return true;
})()`;

// Runs before the panel's own scripts on every load: when the composer was
// ready (the boot's last act is to focus it) and when the frame after that was drawn.
const BOOT = `(() => {
  const B = window.__boot = { focus: 0, painted: 0 };
  const focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (...a) {
    if (this.id === 'input' && !B.focus) {
      B.focus = performance.now();
      requestAnimationFrame(() => requestAnimationFrame(() => { B.painted = performance.now(); }));
    }
    return focus.apply(this, a);
  };
})()`;

// What the conversation shows, as HTML, with what differs from run to run taken
// out (timings, the run's totals, the bytes of captures). open: with every step
// opened first, as a user would to read its details; otherwise the steps as they
// stand, their details left out. Two builds that show the same thing give the same text.
const THREAD = (open) => `(() => {
  if (${open}) for (const h of document.querySelectorAll('#thread .step-head')) if (!h.closest('.step').classList.contains('open')) h.click();
  const c = document.querySelector('#thread').cloneNode(true);
  for (const e of c.querySelectorAll('.stime, .meta, .rf-time, .run-fold .tip, .think-head span')) e.textContent = '~';
  for (const e of c.querySelectorAll('.slabel[title]')) e.title = e.title.replace(/ · [\\d.]+m?s$/, '');
  for (const e of c.querySelectorAll('.run-fold')) e.removeAttribute('aria-label');
  for (const e of c.querySelectorAll('img')) e.setAttribute('src', 'IMG');
  if (!${open}) for (const e of c.querySelectorAll('.step-body > div')) e.textContent = '';
  return c.innerHTML;
})()`;
const threadOf = async (cdp) => {
  const closed = normalizeBody((await cdp.send('Runtime.evaluate', { expression: THREAD(false), returnByValue: true })).result.value || '');
  const opened = normalizeBody((await cdp.send('Runtime.evaluate', { expression: THREAD(true), returnByValue: true })).result.value || '');
  return { closed, opened };
};

// The compositor's layers for the page as it stands, and which elements own them:
// every one is carried through each frame, visible or not.
async function layersOf(cdp) {
  let got = null;
  const seen = new Promise((r) => { got = r; });
  cdp.on('LayerTree.layerTreeDidChange', (p) => { if (p.layers) got(p.layers); });
  await cdp.send('DOM.enable').catch(() => {});
  await cdp.send('DOM.getDocument', { depth: 0 }).catch(() => {});
  await cdp.send('LayerTree.enable');
  const layers = await Promise.race([seen, sleep(5000).then(() => null)]);
  if (!layers) { await cdp.send('LayerTree.disable').catch(() => {}); return null; }
  const by = new Map(), why = new Map();
  for (const l of layers) {
    let who = '(none)';
    if (l.backendNodeId) {
      const n = (await cdp.send('DOM.describeNode', { backendNodeId: l.backendNodeId }).catch(() => null))?.node;
      const a = n?.attributes || [], at = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : ''; };
      who = n ? `${n.nodeName.toLowerCase()}${at('id') ? `#${at('id')}` : ''}${at('class') ? `.${at('class').split(' ')[0]}` : ''}` : '(gone)';
    }
    by.set(who, (by.get(who) || 0) + 1);
    if (!why.has(who) || why.get(who).n < 3) {
      const r = await cdp.send('LayerTree.compositingReasons', { layerId: l.layerId }).catch(() => null);
      const o = why.get(who) || { n: 0, reasons: new Set() };
      o.n++; for (const x of r?.compositingReasonIds || r?.compositingReasons || []) o.reasons.add(x);
      why.set(who, o);
    }
  }
  await cdp.send('LayerTree.disable').catch(() => {});
  if (process.env.LAYER_WHY) console.log(`  layer reasons: ${[...why].filter(([k]) => by.get(k) > 2).map(([k, o]) => `${k}: ${[...o.reasons].join('+') || '?'}`).join(' · ')}`);
  return { n: layers.length, drawing: layers.filter((l) => l.drawsContent).length, by: [...by].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${v} ${k}`) };
}

const metricsOf = async (cdp) => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const CPU_KEYS = ['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'V8CompileDuration'];
const COUNT_KEYS = ['LayoutCount', 'RecalcStyleCount'];
function cpuDelta(a, b) {
  const d = {};
  for (const k of CPU_KEYS) d[k] = Math.round((b[k] - a[k]) * 1000);
  for (const k of COUNT_KEYS) d[k] = b[k] - a[k];
  d.other = d.TaskDuration - d.ScriptDuration - d.LayoutDuration - d.RecalcStyleDuration;
  return d;
}
async function heapOf(cdp) {
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
  const m = await metricsOf(cdp);
  return { heap: Math.round(m.JSHeapUsedSize), nodes: m.Nodes, listeners: m.JSEventListeners, documents: m.Documents, layoutObjects: m.LayoutObjects };
}

// Volatile parts of a request body that say nothing about the build: the ports
// of this run's servers, the clock, the tab's id.
export const normalizeBody = (raw) => String(raw)
  .replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:PORT')
  .replace(/Time: [^.]{1,12}\. /g, 'Time: T. ')
  .replace(/(Locked tab|Current tab) \[\d+\]/g, '$1 [TAB]');
// A capture's bytes can differ from one browser start to the next (font
// rasterizing); what the build controls is which captures a request carries and where.
const imageLess = (raw) => raw.replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, 'data:image');
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);

async function openBuild(bin, ext, scenario) {
  const files = scenario.fixture ? await startStatic(ROOT) : null;
  const url = files ? `${files.base}/${scenario.fixture}` : scenario.url;
  const browser = await launch(bin, ext, { size: scenario.window || [1500, 1000] });
  const open = [];
  const { port } = browser;
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const root = await connectCdp(version.webSocketDebuggerUrl); open.push(root);
  const want = extensionId(ext);
  await waitFor(async () => {
    const { targetInfos } = await root.send('Target.getTargets');
    return targetInfos.some((t) => t.url.startsWith(`chrome-extension://${want}/`));
  }, { what: 'the extension to load', timeout: 15000 * SLOW });
  const pageT = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
  const page = await connectCdp(pageT.webSocketDebuggerUrl); open.push(page);
  const panelPath = fs.existsSync(path.join(ext, 'src/panel/sidepanel.html')) ? 'src/panel/sidepanel.html' : 'sidepanel.html';
  const { targetId } = await root.send('Target.createTarget', { url: `chrome-extension://${want}/${panelPath}`, newWindow: true, width: 420, height: 900 });
  const panelT = await waitFor(async () => (await targets(port)).find((t) => t.id === targetId && t.webSocketDebuggerUrl), { what: 'the panel page', timeout: 15000 * SLOW });
  const panel = await connectCdp(panelT.webSocketDebuggerUrl); open.push(panel);
  await waitFor(() => panel.evaluate('return !!document.querySelector("#input") && !!chrome?.storage;'), { what: 'the panel to load', timeout: 15000 * SLOW });
  await panel.send('Performance.enable', { timeDomain: 'threadTicks' });
  await panel.send('Page.enable');
  await panel.send('Page.addScriptToEvaluateOnNewDocument', { source: BOOT });
  return { ext, url, root, page, panel, files, version: JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8')).version,
    close() { for (const c of open) c.close(); browser.close(); files?.server.close(); } };
}

// The document being replaced must not answer for the new one.
const reload = async (b) => { await b.panel.evaluate('window.__boot = null; return true;').catch(() => {}); await b.panel.send('Page.reload'); await sleep(200); await panelReady(b); };
const panelReady = (b) => waitFor(() => b.panel.evaluate('return document.readyState === "complete" && !!window.__boot?.painted && !!document.querySelector("#sendBtn");'), { what: 'the panel to be ready', timeout: 20000 * SLOW, gap: 50 });

// A timeline trace of the panel's thread: where the time went by kind of work
// (self time, thread CPU where the event carries it), how many elements each
// style pass recalculated, and what made them stale.
const TRACE_CATS = ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.invalidationTracking', ...(process.env.TRACE_MORE || '').split(',').filter(Boolean)];
async function startTrace(cdp) {
  const events = [];
  cdp.on('Tracing.dataCollected', (p) => { for (const e of p.value) events.push(e); });
  const done = new Promise((r) => cdp.on('Tracing.tracingComplete', r));
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: TRACE_CATS } });
  return async () => { await cdp.send('Tracing.end'); await done; return events; };
}
export function summarizeTrace(events) {
  // The panel's main thread: the one that recalculated style most.
  const count = new Map();
  for (const e of events) if (e.name === 'UpdateLayoutTree' || e.name === 'RecalcStyle') { const k = `${e.pid}:${e.tid}`; count.set(k, (count.get(k) || 0) + 1); }
  const main = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  const xs = events.filter((e) => e.ph === 'X' && `${e.pid}:${e.tid}` === main).sort((a, b) => a.ts - b.ts || b.dur - a.dur);
  const self = new Map(), stack = [];
  const add = (name, us, cpu) => { const o = self.get(name) || { n: 0, us: 0, cpu: 0 }; o.n++; o.us += us; o.cpu += cpu; self.set(name, o); };
  const close = (e) => add(e.name, e.dur - e.kids, (e.tdur ?? e.dur) - e.tkids);
  for (const e of xs) {
    while (stack.length && stack.at(-1).ts + stack.at(-1).dur <= e.ts) close(stack.pop());
    if (stack.length) { stack.at(-1).kids += e.dur; stack.at(-1).tkids += e.tdur ?? e.dur; }
    stack.push({ name: e.name, ts: e.ts, dur: e.dur || 0, tdur: e.tdur, kids: 0, tkids: 0 });
  }
  while (stack.length) close(stack.pop());
  const style = xs.filter((e) => e.name === 'UpdateLayoutTree').map((e) => ({ n: e.args?.elementCount ?? 0, ms: (e.tdur ?? e.dur) / 1000 }));
  const why = new Map();
  for (const e of events) {
    if (e.name !== 'StyleRecalcInvalidationTracking' && e.name !== 'ScheduleStyleInvalidationTracking' && e.name !== 'StyleInvalidatorInvalidationTracking') continue;
    const d = e.args?.data || {};
    const k = `${e.name.replace('InvalidationTracking', '')}: ${d.reason || d.invalidationSet || ''} ${d.changedClass ? `.${d.changedClass}` : ''}${d.changedAttribute ? `[${d.changedAttribute}]` : ''}${d.changedId ? `#${d.changedId}` : ''}${d.changedPseudo ? `:${d.changedPseudo}` : ''} ${d.extraData || ''} on ${d.nodeName || ''}`.replace(/\s+/g, ' ').trim();
    why.set(k, (why.get(k) || 0) + 1);
  }
  // What was changed (a class, an attribute) to schedule those invalidations.
  const cause = new Map();
  for (const e of events) {
    if (e.name !== 'ScheduleStyleInvalidationTracking') continue;
    const d = e.args?.data || {};
    const k = `${d.changedClass ? `.${d.changedClass}` : ''}${d.changedAttribute ? `[${d.changedAttribute}]` : ''}${d.changedId ? `#${d.changedId}` : ''}${d.changedPseudo ? `:${d.changedPseudo}` : ''} on ${d.nodeName || ''} (${d.invalidatedSelectorId || ''}${d.invalidationSet ? ` → set ${d.invalidationSet}` : ''})`;
    cause.set(k, (cause.get(k) || 0) + 1);
  }
  const sets = new Map();
  for (const e of events) {
    if (e.name !== 'StyleInvalidatorInvalidationTracking') continue;
    for (const l of e.args?.data?.invalidationList || []) { const k = JSON.stringify(l); sets.set(k, (sets.get(k) || 0) + 1); }
  }
  const tasks = xs.filter((e) => e.name === 'RunTask').map((e) => e.dur / 1000);
  return {
    byKind: [...self].map(([name, o]) => ({ name, n: o.n, ms: +(o.us / 1000).toFixed(1), cpuMs: +(o.cpu / 1000).toFixed(1) })).sort((a, b) => b.cpuMs - a.cpuMs).slice(0, +process.env.TRACE_TOP || 24),
    style: { passes: style.length, elements: style.reduce((s, x) => s + x.n, 0), ms: +style.reduce((s, x) => s + x.ms, 0).toFixed(1), biggest: style.sort((a, b) => b.n - a.n).slice(0, 5) },
    why: [...why].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, n]) => `${n}× ${k}`),
    cause: [...cause].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, n]) => `${n}× ${k}`),
    sets: [...sets].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => `${n}× ${k.slice(0, 400)}`),
    tasksOver50: tasks.filter((d) => d >= 50).length, tasksOver16: tasks.filter((d) => d >= 16).length, longestTask: +Math.max(0, ...tasks).toFixed(1),
  };
}

async function runOnce(b, scenario, { pace, chunk, profile, restores, trace, idle }) {
  const sc = { ...scenario, url: b.url };
  const mock = await startMockModel(sc, { pace, chunk, keep: true });
  const { panel, page } = b;
  try {
    await page.send('Page.enable').catch(() => {});
    await page.evaluate('location.reload(); return true;').catch(() => {});
    await sleep(300);
    await waitFor(() => page.evaluate('return document.readyState === "complete";'), { what: 'the page to load', timeout: 30000 * SLOW });
    const settings = {
      backend: 'custom', model: 'replay-model', keys: { custom: 'replay' }, bases: { custom: mock.base }, prices: {},
      consult: { enabled: false }, reasoning: 'auto', fast: true, capPrice: false, overlay: true, trusted: true, confirm: false,
      mode: 'tab', unlimited: true, maxSteps: 100, instructions: '', memSuggest: false, v: 4, ...(sc.settings || {}),
    };
    await panel.evaluate(`await chrome.storage.local.clear(); await chrome.storage.local.set(${JSON.stringify({ settings })}); return true;`);
    await reload(b);
    // A cold open with no chat to restore.
    const cold = await panel.evaluate('return { focus: window.__boot.focus, painted: window.__boot.painted };');
    await sleep(500);
    const tabId = await panel.evaluate(`
      const tabs = await chrome.tabs.query({});
      const t = tabs.find((x) => (x.url || '').startsWith(${JSON.stringify(sc.url.split('?')[0])}));
      if (!t) return null;
      const toolsPath = ${JSON.stringify(fs.existsSync(path.join(b.ext, 'src/tools/tools.js')) ? 'src/tools/tools.js' : 'tools.js')};
      const m = await import(chrome.runtime.getURL(toolsPath));
      await m.setLockedTab(t.id);
      return t.id;`);
    if (tabId == null) throw new Error('The panel could not find the scenario tab');
    // Nothing running, nothing to show: what the open panel costs while it waits.
    const i0 = await metricsOf(panel);
    await sleep(idle * 1000);
    const idleCpu = idle ? cpuDelta(i0, await metricsOf(panel)) : null;
    await panel.send('Runtime.evaluate', { expression: PROBE });
    const heap0 = await heapOf(panel);
    if (profile) { await panel.send('Profiler.enable'); await panel.send('Profiler.setSamplingInterval', { interval: 250 }); await panel.send('Profiler.start'); }
    const endTrace = trace ? await startTrace(panel) : null;
    const m0 = await metricsOf(panel);
    const t0 = performance.now();
    await panel.evaluate(`
      const input = document.querySelector('#input');
      input.value = ${JSON.stringify(sc.prompt)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#sendBtn').click();
      return true;`);
    await waitFor(() => panel.evaluate('return document.body.classList.contains("running");'), { what: 'the run to start', gap: 20, timeout: 15000 * SLOW });
    await waitFor(() => panel.evaluate('return !document.body.classList.contains("running");'), { what: 'the run to end', timeout: (sc.timeout || 180000) * 2, gap: 250 });
    const wall = performance.now() - t0;
    const m1 = await metricsOf(panel);
    const cpuProfile = profile ? (await panel.send('Profiler.stop')).profile : null;
    const traced = endTrace ? summarizeTrace(await endTrace()) : null;
    // The run's last act is to save the chat.
    await waitFor(() => panel.evaluate(`
      const all = await chrome.storage.local.get(null);
      const full = (h) => (h?.store === 2 ? { ...h, messages: (h.segs?.m || []).flatMap(([key]) => all[key] || []), log: (h.segs?.l || []).flatMap(([key]) => all[key] || []) } : h);
      return Object.entries(all).some(([k, v]) => k.startsWith('chat:') && full(v).log?.at(-1)?.type === 'end');`), { what: 'the chat to be saved', timeout: 20000 * SLOW, gap: 200 });
    await sleep(300);
    const heap1 = await heapOf(panel);
    const probe = await panel.evaluate('return window.__probe;');
    const chat = await panel.evaluate(`
      const all = await chrome.storage.local.get(null);
      const full = (h) => (h?.store === 2 ? { ...h, messages: (h.segs?.m || []).flatMap(([key]) => all[key] || []), log: (h.segs?.l || []).flatMap(([key]) => all[key] || []) } : h);
      const c = Object.entries(all).filter(([k]) => k.startsWith('chat:')).map(([, v]) => full(v))[0];
      return c ? { log: c.log, messages: c.messages.length, bytes: JSON.stringify(c).length, logBytes: JSON.stringify(c.log).length } : null;`);
    const dom = await panel.evaluate(`return {
      steps: document.querySelectorAll('.step').length, bodies: [...document.querySelectorAll('.step-body > div')].filter((d) => d.childNodes.length).length,
      shots: document.querySelectorAll('img.shot').length, shotChars: [...document.querySelectorAll('img.shot')].reduce((n, i) => n + (i.getAttribute('src') || '').length, 0),
      text: document.querySelector('#thread').textContent.length, html: document.querySelector('#thread').innerHTML.length };`);
    const verdict = sc.verify ? await page.evaluate(`return (${sc.verify})();`) : null;
    dom.layers = await layersOf(panel);
    const shown = await threadOf(panel);

    // Reopening the panel on the chat this run left behind.
    const boots = [];
    for (let i = 0; i < restores; i++) {
      const a = await metricsOf(panel);
      await reload(b);
      const t = await panel.evaluate('return { focus: window.__boot.focus, painted: window.__boot.painted, steps: document.querySelectorAll(".step").length };');
      // The counters start again with the new document.
      const now = await metricsOf(panel);
      boots.push({ ...t, cpu: cpuDelta(now.TaskDuration < a.TaskDuration ? Object.fromEntries(Object.keys(now).map((k) => [k, 0])) : a, now) });
      await sleep(300);
    }
    const heapRestored = restores ? await heapOf(panel) : null;
    const reshown = restores ? await threadOf(panel) : null;
    return { wall, cold, idle, idleCpu, probe, chat, dom, verdict, shown, reshown, heap0, heap1, heapRestored, cpu: cpuDelta(m0, m1), cpuProfile, traced, boots, requests: mock.state.requests, scriptError: mock.state.error };
  } finally { mock.server.close(); }
}

const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };
const ms = (v) => `${v.toFixed(1)}ms`;
const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(2)}MB` : `${Math.round(n / 1024)}KB`);

export function analyze(r, scenario) {
  const log = r.chat?.log || [];
  const reqs = r.probe.reqs;
  // The log's tool entries between one reply and the next are that round's calls.
  const rounds = [];
  let cur = null;
  for (const e of log) {
    if (e.type === 'llm') { cur = { tools: [], llm: e }; rounds.push(cur); }
    else if (e.type === 'tool' && cur && !e.auto) cur.tools.push(e);
  }
  const per = [];
  for (let i = 0; i + 1 < reqs.length && i < rounds.length; i++) {
    const a = reqs[i], next = reqs[i + 1];
    if (a.end == null) continue;
    const tools = rounds[i].tools;
    if (!tools.length) continue;
    // Calls that run together overlap: the round's tool time is its longest one.
    const together = tools.length > 1 && tools.every((t) => ['find', 'get_text', 'read_page'].includes(t.name));
    const toolMs = together ? Math.max(...tools.map((t) => t.ms)) : tools.reduce((s, t) => s + t.ms, 0);
    const act = r.probe.phases.find((p) => p.phase === 'act' && p.t >= a.first && p.t < next.sent);
    const gap = next.sent - a.end;
    const endToTool = act ? act.t - a.end : null;
    per.push({ i, messages: r.requests[i + 1]?.messages || 0, bytes: next.bytes, stream: a.end - a.first, deltas: r.requests[i]?.deltas || 0, gap, toolMs, own: gap - toolMs, endToTool, afterTools: gap - toolMs - Math.max(0, endToTool ?? 0) });
  }
  const col = (k, rows = per) => rows.map((x) => x[k]).filter((v) => v != null);
  const band = (lo, hi) => per.filter((x) => x.messages >= lo && x.messages < hi);
  const stat = (a) => ({ n: a.length, median: +median(a).toFixed(2), p25: +q(a, 0.25).toFixed(2), p90: +q(a, 0.9).toFixed(2), min: +Math.min(...(a.length ? a : [0])).toFixed(2), sum: +a.reduce((s, v) => s + v, 0).toFixed(1) });
  const streams = reqs.filter((x) => x.end != null).map((x, i) => ({ ms: x.end - x.first, deltas: r.requests[i]?.deltas || 0 }));
  const bodies = r.requests.map((x) => normalizeBody(x.raw || ''));
  return {
    rounds: rounds.length, requests: reqs.length, wallMs: Math.round(log.findLast((e) => e.type === 'end')?.ms ?? r.wall),
    own: stat(col('own')), endToTool: stat(col('endToTool')), afterTools: stat(col('afterTools')),
    ownByHistory: { 'under 60 messages': stat(col('own', band(0, 60))), '60–150': stat(col('own', band(60, 150))), '150 and up': stat(col('own', band(150, 1e9))) },
    stream: stat(streams.map((s) => s.ms)), streamPerDeltaUs: +(1000 * streams.reduce((s, x) => s + x.ms, 0) / Math.max(1, streams.reduce((s, x) => s + x.deltas, 0))).toFixed(1),
    lastStream: streams.at(-1) || null,
    toolMs: Math.round(log.filter((e) => e.type === 'tool').reduce((s, e) => s + (e.ms || 0), 0)),
    cpu: r.cpu, long: { n: r.probe.long.length, total: Math.round(r.probe.long.reduce((s, e) => s + e.d, 0)), max: Math.round(Math.max(0, ...r.probe.long.map((e) => e.d))) },
    heap: { before: r.heap0, after: r.heap1, restored: r.heapRestored }, dom: r.dom,
    sets: r.probe.sets, chat: r.chat ? { messages: r.chat.messages, bytes: r.chat.bytes, logBytes: r.chat.logBytes } : null,
    cold: r.cold, boots: r.boots, idle: r.idleCpu ? { seconds: r.idle, ...r.idleCpu } : null,
    requestBytes: r.requests.reduce((s, x) => s + x.bytes, 0), images: r.requests.reduce((s, x) => s + x.images, 0),
    digest: sha(bodies.join('\n')), digestNoImages: sha(bodies.map(imageLess).join('\n')), bodyDigests: bodies.map((b) => sha(imageLess(b))),
    // Request sent → reply started: sending the body is in here.
    ttfb: stat(reqs.filter((x) => x.headers != null).map((x) => x.headers - x.sent)),
    ui: { closed: sha(r.shown.closed), opened: sha(r.shown.opened), reClosed: r.reshown ? sha(r.reshown.closed) : null, reOpened: r.reshown ? sha(r.reshown.opened) : null, chars: r.shown.opened.length },
    uiText: r.shown,
    pass: scenario.passed ? !!scenario.passed(r.verdict) && !r.scriptError : null, scriptError: r.scriptError || null, verdict: r.verdict,
  };
}

// Where a sampling profile's script time went, by function.
export function topFunctions(profile, n = 28) {
  const byId = new Map(profile.nodes.map((x) => [x.id, x]));
  const self = new Map();
  const dts = profile.timeDeltas || [];
  profile.samples.forEach((id, i) => self.set(id, (self.get(id) || 0) + (dts[i] || 0)));
  const fn = new Map();
  let total = 0;
  for (const [id, us] of self) {
    const f = byId.get(id).callFrame;
    const name = `${f.functionName || '(anonymous)'} ${f.url ? `${f.url.split('/').pop()}:${f.lineNumber + 1}` : ''}`.trim();
    if (/^\((idle|program)\)$/.test(f.functionName)) continue;
    fn.set(name, (fn.get(name) || 0) + us); total += us;
  }
  return { totalMs: Math.round(total / 1000), top: [...fn].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, us]) => ({ name, ms: +(us / 1000).toFixed(1) })) };
}

function print(tag, s) {
  const st = (x) => `median ${ms(x.median)} · p25 ${ms(x.p25)} · p90 ${ms(x.p90)} · sum ${Math.round(x.sum)}ms (n=${x.n})`;
  console.log(`${tag}${s.pass === false ? 'FAILED ' : ''}${s.rounds} rounds · engine wall ${(s.wallMs / 1000).toFixed(1)}s · tools ${(s.toolMs / 1000).toFixed(1)}s${s.scriptError ? ` · SCRIPT ERROR ${s.scriptError}` : ''}`);
  console.log(`  loop's own time per round (reply end → next request, tools out): ${st(s.own)}`);
  console.log(`    reply end → first tool: ${st(s.endToTool)}`);
  console.log(`    last tool → next request: ${st(s.afterTools)}`);
  console.log(`    by history size: ${Object.entries(s.ownByHistory).filter(([, v]) => v.n).map(([k, v]) => `${k} ${ms(v.median)}`).join(' · ')}`);
  console.log(`  request sent → reply started: ${st(s.ttfb)}`);
  console.log(`  taking in a reply's stream: ${st(s.stream)} · ${s.streamPerDeltaUs}µs a piece${s.lastStream ? ` · final answer ${ms(s.lastStream.ms)} (${s.lastStream.deltas} pieces)` : ''}`);
  console.log(`  panel thread CPU: ${s.cpu.TaskDuration}ms = script ${s.cpu.ScriptDuration} + style ${s.cpu.RecalcStyleDuration} (${s.cpu.RecalcStyleCount}×) + layout ${s.cpu.LayoutDuration} (${s.cpu.LayoutCount}×) + other ${s.cpu.other} · long tasks ${s.long.n} (${s.long.total}ms, longest ${s.long.max}ms)`);
  console.log(`  JS heap ${kb(s.heap.before.heap)} → ${kb(s.heap.after.heap)} · DOM nodes ${s.heap.before.nodes} → ${s.heap.after.nodes} · listeners ${s.heap.before.listeners} → ${s.heap.after.listeners} · steps ${s.dom.steps} (${s.dom.bodies} with a body in the page, ${s.dom.shots} captures, ${kb(s.dom.shotChars)} of data URLs)${s.dom.layers ? ` · compositor layers ${s.dom.layers.n} (${s.dom.layers.by.join(', ')})` : ''}`);
  const sets = s.sets.filter((x) => x.keys.some((k) => k !== 'settings'));
  console.log(`  storage writes ${sets.length}: ${sets.map((x) => `${x.keys.join('+')} ${kb(x.bytes)} ${ms(x.sync)} sync${x.done != null ? `/${ms(x.done)}` : ''}`).join(' · ')}`);
  if (s.idle) console.log(`  idle panel, ${s.idle.seconds}s: thread CPU ${s.idle.TaskDuration}ms (${(s.idle.TaskDuration / s.idle.seconds / 10).toFixed(1)}% of a core) · style passes ${s.idle.RecalcStyleCount} · layouts ${s.idle.LayoutCount}`);
  if (s.chat) console.log(`  saved chat ${kb(s.chat.bytes)} (${s.chat.messages} messages, log ${kb(s.chat.logBytes)}) · requests ${kb(s.requestBytes)}, ${s.images} images · bodies ${s.digest} (without image bytes ${s.digestNoImages})`);
  if (s.boots.length) {
    const f = s.boots.map((x) => x.focus), p = s.boots.map((x) => x.painted), c = s.boots.map((x) => x.cpu.TaskDuration);
    console.log(`  reopening on that chat (${s.boots.length}×): composer ready best ${ms(Math.min(...f))} median ${ms(median(f))} · first frame best ${ms(Math.min(...p))} median ${ms(median(p))} · CPU best ${Math.min(...c)}ms median ${median(c)}ms (script ${median(s.boots.map((x) => x.cpu.ScriptDuration))}, style ${median(s.boots.map((x) => x.cpu.RecalcStyleDuration))}, layout ${median(s.boots.map((x) => x.cpu.LayoutDuration))}) · empty panel ${ms(s.cold.focus)} / ${ms(s.cold.painted)}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
  const bin = findBrowser(opt('chrome', null));
  if (!bin) { console.error('No Chromium found. Set CHROME_BIN or pass --chrome /path/to/chrome.'); process.exit(2); }
  const ext = path.resolve(opt('ext', ROOT));
  const other = opt('compare', null) ? path.resolve(opt('compare', null)) : null;
  const name = opt('scenario', 'long-run');
  const scenario = (await import(pathToFileURL(path.join(ROOT, 'e2e/replays', `${name}.mjs`)).href)).default;
  const runs = Math.max(1, +opt('runs', 1) || 1);
  const o = { pace: Math.max(0, +opt('pace', 0) || 0), chunk: Math.max(0, +opt('chunk', 0) || 0), profile: args.includes('--profile'), trace: args.includes('--trace'), restores: Math.max(0, +opt('restores', 3)), idle: Math.max(0, +opt('idle', 0) || 0) };
  const builds = [];
  try {
    if (other) builds.push({ tag: 'other', b: await openBuild(bin, other, scenario), out: [] });
    builds.push({ tag: 'this', b: await openBuild(bin, ext, scenario), out: [] });
    console.log(`${name} · pace ${o.pace}ms · pieces of ${o.chunk || scenario.stream?.chunk || 'whole reply'} chars · ${runs} run(s)${other ? `, turn about with ${other}` : ''}`);
    for (let i = 0; i < runs; i++) {
      for (const x of builds) {
        const r = await runOnce(x.b, scenario, o);
        const s = analyze(r, scenario);
        x.out.push(s);
        print(`${x.tag.padEnd(6)}v${x.b.version} run ${i + 1}/${runs}: `, s);
        if (r.cpuProfile) {
          const t = topFunctions(r.cpuProfile);
          s.profile = t;
          console.log(`  script by function (${t.totalMs}ms sampled): ${t.top.map((f) => `${f.name} ${f.ms}`).join(' · ')}`);
        }
        if (r.traced) {
          s.trace = r.traced;
          console.log(`  thread time by kind of work (self, CPU ms): ${r.traced.byKind.map((k) => `${k.name} ${k.cpuMs} (${k.n}×)`).join(' · ')}`);
          console.log(`  style: ${r.traced.style.passes} passes over ${r.traced.style.elements} elements, ${r.traced.style.ms}ms; largest ${r.traced.style.biggest.map((x) => `${x.n} el ${x.ms.toFixed(1)}ms`).join(', ')} · tasks ≥16ms ${r.traced.tasksOver16}, ≥50ms ${r.traced.tasksOver50}, longest ${r.traced.longestTask}ms`);
          console.log(`  what made style stale:\n    ${r.traced.why.join('\n    ')}`);
          console.log(`  changes that scheduled it:\n    ${r.traced.cause.join('\n    ')}`);
          console.log(`  invalidation sets that matched:\n    ${r.traced.sets.join('\n    ')}`);
        }
        const dir = opt('bodies', null);
        if (dir) {
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(path.join(dir, `${x.tag}-${i}.json`), JSON.stringify(r.requests.map((q) => normalizeBody(q.raw || ''))));
          fs.writeFileSync(path.join(dir, `${x.tag}-${i}-closed.html`), r.shown.closed);
          fs.writeFileSync(path.join(dir, `${x.tag}-${i}-opened.html`), r.shown.opened);
        }
      }
    }
    if (other) {
      const [a, b] = builds.map((x) => x.out);
      const med = (out, f) => median(out.map(f)), best = (out, f) => Math.min(...out.map(f));
      const row = (label, f, unit = 'ms') => console.log(`  ${label.padEnd(44)} ${String(+best(a, f).toFixed(1)).padStart(9)} → ${String(+best(b, f).toFixed(1)).padEnd(9)} best · ${String(+med(a, f).toFixed(1)).padStart(9)} → ${String(+med(b, f).toFixed(1)).padEnd(9)} median ${unit}`);
      console.log(`\nother (v${builds[0].b.version}) → this (v${builds[1].b.version}), ${runs} run(s) each`);
      row('loop\'s own time per round, median', (s) => s.own.median);
      row('loop\'s own time, whole run', (s) => s.own.sum);
      row('reply end → first tool, median', (s) => s.endToTool.median);
      row('last tool → next request, median', (s) => s.afterTools.median);
      row('request sent → reply started, median', (s) => s.ttfb.median);
      row('taking in a stream, median reply', (s) => s.stream.median);
      row('taking in the final answer', (s) => s.lastStream?.ms || 0);
      row('panel thread CPU, whole run', (s) => s.cpu.TaskDuration);
      row('  script', (s) => s.cpu.ScriptDuration);
      row('  style', (s) => s.cpu.RecalcStyleDuration);
      row('  layout', (s) => s.cpu.LayoutDuration);
      row('  other (paint, compositing, idle work)', (s) => s.cpu.other);
      row('long tasks, total', (s) => s.long.total);
      if (a[0].idle) row('idle panel, CPU per second', (s) => s.idle.TaskDuration / s.idle.seconds);
      if (a[0].idle) row('idle panel, frames per second', (s) => s.idle.RecalcStyleCount / s.idle.seconds, '');
      row('JS heap after the run', (s) => s.heap.after.heap / 1048576, 'MB');
      row('DOM nodes after the run', (s) => s.heap.after.nodes, '');
      row('layout objects after the run', (s) => s.heap.after.layoutObjects, '');
      if (a[0].dom.layers) row('compositor layers after the run', (s) => s.dom.layers?.n || 0, '');
      if (a[0].boots.length) {
        row('reopen: composer ready', (s) => Math.min(...s.boots.map((x) => x.focus)));
        row('reopen: first frame', (s) => Math.min(...s.boots.map((x) => x.painted)));
        row('reopen: CPU', (s) => Math.min(...s.boots.map((x) => x.cpu.TaskDuration)));
      }
      const ui = (k) => a.every((s, i) => s.ui[k] === b[i]?.ui[k]);
      console.log(`  what the panel shows: steps closed ${ui('closed') ? 'identical' : 'DIFFERENT'} · every step opened ${ui('opened') ? 'identical' : 'DIFFERENT'}${a[0].ui.reClosed ? ` · after reopening ${ui('reClosed') ? 'identical' : 'DIFFERENT'} / opened ${ui('reOpened') ? 'identical' : 'DIFFERENT'}` : ''} (${kb(a[0].ui.chars)} of HTML)`);
      if (!ui('closed') || !ui('opened') || (a[0].ui.reClosed && (!ui('reClosed') || !ui('reOpened')))) process.exitCode = 1;
      const same = a.every((s, i) => s.digestNoImages === b[i]?.digestNoImages);
      const exact = a.every((s, i) => s.digest === b[i]?.digest);
      console.log(`  request bodies: ${exact ? 'byte-identical' : same ? 'identical apart from the bytes of the captures (their place and count match)' : 'DIFFERENT'} (${a[0].requests} requests, ${kb(a[0].requestBytes)})`);
      if (!same) {
        const k = a[0].bodyDigests.findIndex((d, i) => d !== b[0].bodyDigests[i]);
        console.log(`  first differing request: #${k}`);
        process.exitCode = 1;
      }
    }
    const json = opt('json', null);
    if (json) fs.writeFileSync(json, JSON.stringify({ scenario: name, options: o, builds: builds.map((x) => ({ tag: x.tag, ext: x.b.ext, version: x.b.version, runs: x.out.map(({ bodyDigests, uiText, ...s }) => s) })) }, null, 1));
    if (builds.some((x) => x.out.some((s) => s.pass === false || s.scriptError))) { console.error('A run did not reach the expected page result.'); process.exitCode = 1; }
  } finally { for (const x of builds) x.b.close(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.stack || e.message || e); process.exit(1); });
}
