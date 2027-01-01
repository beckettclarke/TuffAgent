#!/usr/bin/env node
// Stop and Take over on the page's pill, in a real browser with the real panel
// and a scripted stand-in model (content.js fx, tools.js pauseTools, sidepanel.js
// takeOver). Headless Chrome for Testing; one browser for every part.
//
//   node scripts/check-takeover.mjs [--ext /build] [--shots /dir]
//
// 1. The agent's own clicks, a coordinate click and a drag onto a page button
//    right under the pill's buttons reach the page (trusted and synthetic input),
//    and never press Stop or Take over.
// 2. A user's Take over on the pill: the action in progress is cut off, the
//    debugger lets go, nothing is sent to the model or the page, the user types;
//    Continue (from the keyboard) tells the model, and its old refs and
//    coordinates are refused. Then a pause from the panel's own button survives
//    the user going to another page, another window shows it paused, and Stop on
//    the pill ends the run.
// 3. Overlay off: no buttons on the page; the panel's Take over and Continue work.
// 4. A hostile page can't press, fake or see anything; a pill whose panel is gone says so.
// --shots writes pictures of the pill (working, paused; light and dark pages).
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findBrowser, launch, waitFor, extensionId, connectCdp, startStatic, startMockModel, openPanelWindow } from '../bench/bench-replay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const opt = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : null; };
const ext = path.resolve(opt('ext') || ROOT);
const shots = opt('shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${!ok && detail ? `\n     ${detail}` : ''}`); };

// The stand-in model plays `steps`, one reply per request; seen: what each request carried.
let steps = [];
const seen = [];
const scenario = { reply: (ctx) => { seen.push({ at: Date.now(), text: ctx.text, last: ctx.last }); const f = steps.shift(); return f ? f(ctx) : { content: 'All done.' }; } };

// The pill as the page runtime has it (read in the extension's own world, which can open the closed root).
const PILL = `(() => {
  const h = document.getElementById('__tuff_host');
  if (!h) return null;
  const r = chrome.dom.openOrClosedShadowRoot(h);
  const p = r.querySelector('.pill');
  const b = (s) => { const e = r.querySelector(s); const q = e.getBoundingClientRect(); const st = getComputedStyle(e);
    return { x: q.x + q.width / 2, y: q.y + q.height / 2, l: q.left, t: q.top, r: q.right, b: q.bottom, text: e.textContent, label: e.getAttribute('aria-label'), tab: e.tabIndex, vis: st.visibility, pe: st.pointerEvents }; };
  return { on: p.classList.contains('on'), held: p.classList.contains('held'), ctl: p.classList.contains('has-ctl'), thru: p.classList.contains('thru'),
    label: r.querySelector('.label').textContent, go: b('.go'), stop: b('.stop'), pill: p.getBoundingClientRect().toJSON(), pageSees: h.shadowRoot, cap: h.classList.contains('cap') };
})()`;

async function openPage(port, url) {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
  const c = await connectCdp(t.webSocketDebuggerUrl);
  const ctxs = new Map();
  c.on('Runtime.executionContextCreated', ({ context }) => ctxs.set(context.id, context));
  c.on('Runtime.executionContextDestroyed', ({ executionContextId }) => ctxs.delete(executionContextId));
  c.on('Runtime.executionContextsCleared', () => ctxs.clear());
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await waitFor(() => c.evaluate('return document.readyState === "complete";'), { what: 'the page to load', timeout: 30000 });
  // In the extension's isolated world of the top frame.
  const iso = async (expr) => {
    const { frameTree } = await c.send('Page.getFrameTree');
    const ctx = [...ctxs.values()].reverse().find((x) => x.auxData?.type === 'isolated' && x.auxData?.frameId === frameTree.frame.id && x.name === 'TuffAgent');
    if (!ctx) return undefined;
    const r = await c.send('Runtime.evaluate', { expression: expr, contextId: ctx.id, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  // A person's click and keys (trusted input from outside the extension).
  const click = async (x, y) => {
    await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  const key = async (k, code = k, keyCode = 0) => {
    await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: keyCode, text: k === 'Enter' ? '\r' : undefined });
    await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: keyCode });
  };
  return { c, id: t.id, iso, click, key, pill: () => iso(PILL), page: (e) => c.evaluate(e) };
}

const b = await launch(findBrowser(opt('chrome')), ext);
const files = await startStatic(ROOT);
const mock = await startMockModel(scenario);
const open = [];
try {
  const extId = extensionId(ext);
  await waitFor(async () => (await (await fetch(`http://127.0.0.1:${b.port}/json/list`)).json()).some((t) => t.url.includes(extId)), { what: 'the extension to load', timeout: 90000 });
  const url = `${files.base}/test/fixtures/takeover.html`;
  const pg = await openPage(b.port, url); open.push(pg.c);
  const { root, panel } = await openPanelWindow(b.port, extId); open.push(root, panel);
  const errors = [];
  panel.on('Runtime.exceptionThrown', (e) => errors.push(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text));
  await panel.send('Runtime.enable');

  const setup = async (extra = {}) => {
    const settings = { backend: 'custom', model: 'replay-model', keys: { custom: 'replay' }, bases: { custom: mock.base }, prices: {}, consult: { enabled: false }, reasoning: 'auto', fast: true,
      capPrice: false, overlay: true, trusted: true, confirm: false, mode: 'tab', unlimited: true, maxSteps: 100, instructions: '', memSuggest: false, syncSettings: false, v: 4, ...extra };
    // The last part's debugger goes before the panel reloads: a session the old page
    // still held, ending after the new page attached, would leave the new one unaware of its own.
    await panel.evaluate(`const m = await import(chrome.runtime.getURL('src/tools/tools.js')); await m.detachAll(); return true;`).catch(() => {});
    await sleep(300);
    // Synced settings would put the last part's choices back.
    await panel.evaluate(`await chrome.storage.sync.clear(); await chrome.storage.local.clear(); await chrome.storage.local.set({ settings: ${JSON.stringify(settings)} }); location.reload(); return true;`).catch(() => {});
    await sleep(400);
    await waitFor(() => panel.evaluate('return document.readyState === "complete" && !!document.querySelector("#sendBtn") && document.querySelector("#onboard").hidden;'), { what: 'the panel to reload' });
    await sleep(400);
    const tab = await panel.evaluate(`const t = (await chrome.tabs.query({})).find((x) => (x.url || '').includes('/test/fixtures/takeover')); const m = await import(chrome.runtime.getURL('src/tools/tools.js')); await m.setLockedTab(t.id); return t.id;`);
    return tab;
  };
  const running = () => panel.evaluate('return document.body.classList.contains("running");');
  const send = async (text) => {
    await panel.evaluate(`const i = document.querySelector('#input'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#sendBtn').click(); return true;`);
    await waitFor(running, { what: 'the run to start', timeout: 30000, gap: 30 });
  };
  const isPaused = () => panel.evaluate('return document.body.classList.contains("paused");');
  const ended = () => waitFor(async () => !(await running()), { what: 'the run to end', timeout: 60000, gap: 50 });
  const chatLog = () => panel.evaluate(`const all = await chrome.storage.local.get(null);
    const full = (h) => (h?.store === 2 ? { ...h, log: (h.segs?.l || []).flatMap(([k]) => all[k] || []) } : h);
    const chats = Object.entries(all).filter(([k]) => k.startsWith('chat:')).map(([, v]) => full(v)).filter((c) => c.log?.some((e) => e.type === 'run')).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    return chats[0]?.log || [];`);
  // The extension's own debugger on the tab (this script's connection is another client).
  const debuggerOn = (tabId) => panel.evaluate(`return chrome.debugger.sendCommand({ tabId: ${tabId} }, 'Runtime.evaluate', { expression: '1' }).then(() => true, (e) => !/not attached/i.test(e.message));`);
  // Where a button of the pill sits while it says `label` (the pill's width follows its label).
  const spot = async (which, name, args) => {
    const label = await panel.evaluate(`const m = await import(chrome.runtime.getURL('src/tools/tools.js')); return m.preLabel(${JSON.stringify(name)}, ${JSON.stringify(args)});`);
    await pg.iso(`window.__tuff.overlay(true, ${JSON.stringify(label)}, { key: 'probe' })`);
    await sleep(700);
    const p = await pg.pill(), high = await pg.page('return innerHeight;');
    await pg.iso('window.__tuff.overlay(false)');
    await sleep(500);
    return { ...p[which], up: high - p[which].y, label };
  };

  // The same spot when it is used. The pill hangs from the bottom edge, which moves up when Chrome
  // shows its bar about debugging and back down when that goes.
  const now = async (at) => ({ x: Math.round(at.x), y: Math.round(await pg.page('return innerHeight;') - at.up) });

  // ── 0. A lock asked for off the band keeps a lock already on ──
  // A drag asks first where it picks up (off the band) and is let through only by
  // the lock its last click left; that lock must last as long as the panel is told.
  {
    const r = await pg.iso(`(async () => {
      const T = window.__tuff, thru = () => T.pillRoot().querySelector('.pill').classList.contains('thru');
      T.overlay(true, 'Clicking', { key: 'probe' });
      await new Promise((r) => setTimeout(r, 400));
      const b = T.pillRoot().querySelector('.go').getBoundingClientRect();
      T.pillLock([{ x: b.left + 4, y: b.top + 4 }], 600);
      await new Promise((r) => setTimeout(r, 300));
      const off = T.pillLock([{ x: 40, y: 40 }], 600);
      await new Promise((r) => setTimeout(r, 450));
      const out = { told: off.thru, still: thru() };
      T.pillLock([], 0);
      T.overlay(false);
      return out;
    })()`);
    await sleep(500);
    check(!r.told || r.still, 'a lock asked for off the band lasts as long as the page said it would', JSON.stringify(r));
  }

  // ── 1. The agent's own input under the pill ──
  for (const trusted of [true, false]) {
    await pg.c.send('Page.reload');
    await waitFor(() => pg.page('return document.readyState === "complete" && !!window.hits;'), { what: 'the page to reload' });
    await setup({ trusted });
    // The page's button covers the pill's band, so each point there is on the page button too.
    await pg.page(`const u = document.getElementById('under'); Object.assign(u.style, { left: '50%', top: 'auto', bottom: '8px', transform: 'translateX(-50%)', width: '560px', height: '54px' }); return true;`);
    const stopAt = await spot('stop', 'click', { x: 1, y: 1 });
    const goAt = await spot('go', 'drag', { ref: 'e1', to_x: 1, to_y: 1 });
    const before = seen.length;
    steps = [
      (ctx) => ({ calls: [{ name: 'click', args: { ref: ctx.ref('Under the pill', 'button') } }] }),
      async () => ({ calls: [{ name: 'click', args: await now(stopAt) }] }),
      async (ctx) => { const to = await now(goAt); return { calls: [{ name: 'drag', args: { ref: ctx.ref('Drag me'), to_x: to.x, to_y: to.y } }] }; },
      () => ({ content: 'Clicked and dropped.' }),
    ];
    await send('Click the button under the pill twice and drop onto it');
    await ended();
    const hits = await pg.page('return window.hits;');
    const log = await chatLog();
    const end = log.findLast((e) => e.type === 'end');
    const mode = trusted ? 'trusted' : 'synthetic';
    check(hits.under === 2, `${mode}: a ref click and a coordinate click on the Stop button's spot both reach the page button under the pill`, JSON.stringify({ hits, stopAt }));
    check(trusted ? hits.trusted === 2 : true, `${mode}: those clicks were trusted ones`, JSON.stringify(hits));
    check(hits.dropped === 1, `${mode}: a drag onto the Take over button's spot drops on the page`, JSON.stringify({ hits, goAt, drag: log.findLast((e) => e.type === 'tool' && e.name === 'drag')?.result?.slice?.(0, 600) }));
    check(!end?.stopped && !log.some((e) => e.type === 'pill' || e.type === 'takeover'), `${mode}: neither Stop nor Take over was pressed by the agent`, JSON.stringify(end));
    check(seen.length - before === 4, `${mode}: the run went through all four replies`, String(seen.length - before));
    const reads = log.filter((e) => e.type === 'tool').map((e) => String(e.result || '')).join('\n');
    const shown = /Take over|You’re in control|TuffAgent panel/.exec(reads);
    check(!shown, `${mode}: no page read or report shows the pill's buttons`, shown && reads.slice(Math.max(0, shown.index - 300), shown.index + 100));
    const set = log.find((e) => e.type === 'run')?.settings;
    check(set?.trusted === trusted && set?.overlay === true, `${mode}: the run used the settings asked for`, JSON.stringify(set));
  }

  // ── 2. Take over from the pill, Continue from the keyboard; then from the panel, across a navigation, Stop from the pill ──
  await pg.c.send('Page.reload');
  await waitFor(() => pg.page('return document.readyState === "complete" && !!window.hits;'), { what: 'the page to reload' });
  const tabId = await setup({ trusted: true });
  let oldRef = null;
  steps = [
    (ctx) => { oldRef = ctx.ref('Under the pill', 'button'); return { calls: [{ name: 'click', args: { ref: oldRef } }] }; },
    () => ({ calls: [{ name: 'wait', args: { ms: 7000 } }] }),
    // After Continue: the old ref and an old coordinate, as a model that didn't look would.
    () => ({ calls: [{ name: 'click', args: { ref: oldRef } }] }),
    () => ({ calls: [{ name: 'click', args: { x: 200, y: 200 } }] }),
    () => ({ calls: [{ name: 'read_page', args: {} }] }),
    () => ({ calls: [{ name: 'wait', args: { ms: 7000 } }] }),
    () => ({ content: 'Should not get here before the stop.' }),
  ];
  await send('Pay for the order');
  await waitFor(async () => (await chatLog()).some((e) => e.type === 'tool' && e.name === 'click'), { what: 'the first click', timeout: 30000 });
  await waitFor(async () => (await panel.evaluate('return [...document.querySelectorAll(".step")].some((s) => /Waiting/.test(s.textContent));')), { what: 'the wait to start', timeout: 30000 });
  await sleep(300);
  const working = await pg.pill();
  check(working?.on && working.ctl && working.go.text === 'Take over' && working.stop.text === 'Stop', 'the working pill shows Take over and Stop', JSON.stringify(working));
  check(working?.pageSees === null, 'the page sees no shadow root on the pill (closed)');
  check(working?.go.tab === 0 && /TuffAgent/.test(working.go.label) && /TuffAgent/.test(working.stop.label), 'the buttons are real, labelled and in the tab order', JSON.stringify(working?.go));
  if (shots) {
    fs.mkdirSync(shots, { recursive: true });
    for (const dark of [false, true]) {
      await pg.c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
      await sleep(250);
      fs.writeFileSync(path.join(shots, `pill-working-${dark ? 'dark' : 'light'}.png`), Buffer.from((await pg.c.send('Page.captureScreenshot', { format: 'png', clip: { x: working.pill.x - 60, y: working.pill.y - 30, width: working.pill.width + 120, height: 80, scale: 2 } })).data, 'base64'));
    }
    await pg.c.send('Emulation.setEmulatedMedia', { features: [] });
  }
  // The agent's captures leave the pill out, buttons included.
  const capd = await pg.iso(`(async () => { await window.__tuff.capturePrep({ labels: false }); const p = ${PILL}; window.__tuff.captureDone(); return p; })()`);
  const back = await pg.pill();
  check(capd?.cap && capd.go.vis === 'hidden' && capd.stop.vis === 'hidden' && back.go.vis === 'visible', 'a capture hides the buttons with the pill, and they come back after', JSON.stringify({ cap: capd?.cap, go: capd?.go.vis, after: back?.go.vis }));
  // A fake press by the page does nothing.
  const fake = await pg.page('return window.fake();');
  await sleep(300);
  check(fake.shadow === null && !fake.runtime && !(await isPaused()) && (await running()), 'the page can neither reach the buttons, nor press them, nor message the extension', JSON.stringify(fake));
  const t0 = Date.now(), asked = seen.length;
  await pg.click(working.go.x, working.go.y);
  await waitFor(isPaused, { what: 'the run to pause', timeout: 5000, gap: 30 });
  await waitFor(async () => (await chatLog()).some((e) => e.type === 'tool' && e.name === 'wait'), { what: 'the cut-off wait to be logged', timeout: 8000 });
  const cut = (await chatLog()).findLast((e) => e.type === 'tool' && e.name === 'wait');
  check(/Cut off: the user took over/.test(cut?.result || '') && cut.ms < 6500 && cut.t - t0 < 2000, 'Take over on the pill cuts the wait in progress off at once', JSON.stringify({ ...cut, afterPress: cut && cut.t - t0 }));
  const held = await waitFor(async () => { const p = await pg.pill(); return p?.held ? p : null; }, { what: 'the pill to say paused', timeout: 5000 });
  check(held.label === 'You’re in control' && held.go.text === 'Continue' && held.stop.text === 'Stop', 'the pill says "You’re in control" with Continue and Stop', JSON.stringify(held));
  check(await panel.evaluate('return !!document.querySelector(".hold-card") && /Continue/.test(document.querySelector(".hold-card").textContent);'), 'the panel shows the same paused state with Continue and Stop');
  const let_go = await waitFor(async () => !(await debuggerOn(tabId)), { what: 'the debugger to let go of the tab', timeout: 6000 }).then(() => true, () => false);
  check(let_go, 'the debugger let go of the tab while paused', await panel.evaluate(`return chrome.debugger.sendCommand({ tabId: ${tabId} }, 'Runtime.evaluate', { expression: '1' }).then((r) => 'answered ' + JSON.stringify(r), (e) => e.message);`));
  if (shots) {
    for (const dark of [false, true]) {
      await pg.c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
      await sleep(250);
      fs.writeFileSync(path.join(shots, `pill-paused-${dark ? 'dark' : 'light'}.png`), Buffer.from((await pg.c.send('Page.captureScreenshot', { format: 'png', clip: { x: held.pill.x - 60, y: held.pill.y - 30, width: held.pill.width + 120, height: 80, scale: 2 } })).data, 'base64'));
    }
    await pg.c.send('Emulation.setEmulatedMedia', { features: [] });
    fs.writeFileSync(path.join(shots, 'panel-paused.png'), Buffer.from((await panel.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  }
  // The user types a password into the page meanwhile.
  const pw = await pg.page('const r = document.getElementById("pw").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };');
  await pg.click(pw.x, pw.y);
  await pg.c.send('Input.insertText', { text: 'hunter2' });
  check((await pg.page('return document.getElementById("pw").value;')) === 'hunter2', 'the user can type in the page while paused');
  await sleep(1500);
  check(seen.length === asked && (await running()) && (await isPaused()), 'nothing goes to the model while paused', `${seen.length} vs ${asked}`);
  // Continue from the keyboard, on the focused button.
  await pg.iso(`chrome.dom.openOrClosedShadowRoot(document.getElementById('__tuff_host')).querySelector('.go').focus(); true`);
  await pg.key('Enter', 'Enter', 13);
  await waitFor(async () => !(await isPaused()), { what: 'Continue from the keyboard', timeout: 8000, gap: 30 });
  const pausedMs = Date.now() - t0;
  await waitFor(async () => seen.length > asked + 2, { what: 'the next model requests', timeout: 20000 });
  const note = seen[asked];
  check(/took over and worked on the page while you were paused[^\n]*Look at it again before acting/.test(note.text), 'on Continue the model is told, in one line, to look again', note.last.slice(0, 300));
  const after = await waitFor(async () => { const l = (await chatLog()).filter((e) => e.type === 'tool'); const i = l.findLastIndex((e) => e.name === 'wait'); const a = l.slice(i + 1, i + 3); return a.length === 2 ? a : null; }, { what: 'both clicks after Continue in the log', timeout: 15000 }).catch(() => []);
  check(after.length === 2 && after.every((e) => e.ok === false), 'its old ref and old coordinates are refused after Continue', JSON.stringify(after.map((e) => [e.name, String(e.result).slice(0, 140)])));
  check(/screenshot or read the page first/.test(after[1]?.result || ''), 'a coordinate click waits for a fresh look', after[1]?.result);
  // Second pause, from the panel's own button, during the next wait.
  await waitFor(async () => (await chatLog()).filter((e) => e.type === 'tool' && e.name === 'read_page').length >= 1, { what: 'the read', timeout: 20000 });
  await sleep(1200);
  await panel.evaluate('document.querySelector("#takeOver").click(); return true;');
  await waitFor(isPaused, { what: 'the panel’s Take over', timeout: 5000, gap: 30 });
  await waitFor(async () => (await pg.pill())?.held, { what: 'the pill to show the panel’s pause', timeout: 5000 });
  // The user goes on to another page: the pill comes back there, paused.
  await pg.c.send('Page.navigate', { url: `${files.base}/test/fixtures/takeover2.html` });
  const there = await waitFor(async () => { const p = await pg.pill().catch(() => null); return p?.held && p.on ? p : null; }, { what: 'the paused pill on the next page', timeout: 15000 }).catch(() => null);
  check(!!there && there.label === 'You’re in control', 'a pause survives the page navigating: the pill is back there, paused', JSON.stringify(there));
  // Another window on the same chat shows it paused there.
  const other = await openPanelWindow(b.port, extId); open.push(other.root, other.panel);
  const otherSays = await waitFor(() => other.panel.evaluate('const c = document.querySelector(".elsewhere-card"); return c ? c.textContent : null;'), { what: 'the other window’s card', timeout: 15000 }).catch(() => '');
  check(/Paused in another window/.test(otherSays), 'another window shows the run paused there', otherSays);
  // Stop on the pill during the pause.
  await pg.click(there.stop.x, there.stop.y);
  await ended().then(() => check(true, 'Stop on the pill during a pause ends the run'), () => check(false, 'Stop on the pill during a pause ends the run'));
  const end = await waitFor(async () => (await chatLog()).findLast((e) => e.type === 'end'), { what: 'the end entry', timeout: 10000 }).catch(() => null);
  check(end?.stopped === true && end.held_ms >= pausedMs - 1500, 'the run ended stopped, and the paused time is held time, not working time', JSON.stringify({ stopped: end?.stopped, held: end?.held_ms, pausedMs }));
  await sleep(800);
  check(!(await pg.pill())?.on, 'the pill is gone after the stop');
  const otherAfter = await waitFor(() => other.panel.evaluate('return !document.querySelector(".elsewhere-card");'), { what: 'the other window to see the end', timeout: 15000 }).catch(() => false);
  check(!!otherAfter, 'the other window sees the run end');
  other.panel.close(); other.root.close();

  // ── 3. Overlay off: no page buttons; the panel's pause still works ──
  await pg.c.send('Page.navigate', { url });
  await waitFor(() => pg.page('return document.readyState === "complete" && !!window.hits;'), { what: 'the page again' });
  await setup({ trusted: true, overlay: false });
  steps = [() => ({ calls: [{ name: 'wait', args: { ms: 6000 } }] }), () => ({ content: 'Done after the pause.' })];
  await send('Wait a little');
  await waitFor(async () => (await panel.evaluate('return [...document.querySelectorAll(".step")].some((s) => /Waiting/.test(s.textContent));')), { what: 'the wait to start', timeout: 30000 });
  const off1 = await pg.pill();
  check(!off1 || (!off1.on && !off1.ctl), 'overlay off: nothing of the pill on the page', JSON.stringify(off1));
  await panel.evaluate('document.querySelector("#takeOver").click(); return true;');
  await waitFor(isPaused, { what: 'the panel’s Take over', timeout: 5000, gap: 30 });
  const off2 = await pg.pill();
  check(!off2 || (!off2.on && !off2.ctl), 'overlay off: no buttons appear on the page while paused', JSON.stringify(off2));
  await sleep(500);
  await panel.evaluate('[...document.querySelectorAll(".hold-card button")].find((b) => b.textContent === "Continue").click(); return true;');
  await ended();
  const end3 = (await chatLog()).findLast((e) => e.type === 'end');
  check(!end3?.stopped && (await panel.evaluate('return /Done after the pause/.test(document.querySelector("#thread").textContent);')), 'overlay off: Continue in the panel lets the run finish', JSON.stringify(end3));

  // ── 4. A pill whose panel is gone ──
  await pg.iso(`window.__tuff.overlay(true, 'Working', { key: 'a-run-that-is-over' })`);
  await sleep(500);
  const stale = await pg.pill();
  await pg.click(stale.go.x, stale.go.y);
  const said = await waitFor(async () => { const p = await pg.pill(); return p && !p.ctl ? p : null; }, { what: 'the pill to say no panel answered', timeout: 5000 }).catch(() => null);
  check(/panel is closed/.test(said?.label || ''), 'a press no panel answers for says so instead of pretending', JSON.stringify(said));
  check(!(await running()), 'and starts nothing');
  console.log('panel errors:', errors.length ? errors : 'none');
  if (errors.length) failed++;
} finally {
  for (const c of open) { try { c.close(); } catch {} }
  b.close();
  files.server.close();
  mock.server.close();
}
console.log(failed ? `\n${failed} FAILED` : '\nPASS');
process.exit(failed ? 1 : 0);
