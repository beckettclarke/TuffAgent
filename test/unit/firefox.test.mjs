// The branches Firefox takes. test/unit.mjs loads tools.js with a stand-in that has a
// chrome.debugger, so CAN_DEBUG is true there and none of the `!CAN_DEBUG` code runs.
// Here the modules load the way they do in Firefox: a Firefox user agent and no
// debugger API. Real-browser coverage of the same paths is scripts/run-firefox-checks.mjs.
// Run with: node --test test/firefox.test.mjs (test/unit.mjs runs it too).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const listeners = {};
const ev = (key) => ({
  addListener(fn) { (listeners[key] ||= []).push(fn); },
  removeListener(fn) { const l = listeners[key]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } },
});
const fire = (key, ...a) => (listeners[key] || []).map((f) => f(...a));
// Every browser.x.y() resolves to undefined and every browser.x.onY is a listener
// registry, except the two namespaces Firefox does not have.
const base = new Proxy({}, { get: (_, ns) => (ns === 'debugger' || ns === 'sidePanel' ? undefined
  : new Proxy({}, { get: (_, k) => (/^on[A-Z]/.test(k) ? ev(`${String(ns)}.${String(k)}`) : () => Promise.resolve()) })) });
const nav = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:160.0) Gecko/20100101 Firefox/160.0', platform: 'MacIntel' };
Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });
globalThis.browser = base;
globalThis.chrome = base;

const { CAN_DEBUG, FIREFOX } = await import('../../src/panel/compat.js');
const { PACKS } = await import('../../sites/index.js');
const { exec, agent, bindRun, detachAll, unstarted, toolsFor, getClipboard, resetClipboard } = await import('../../src/tools/tools.js');
const { pendingUpdate, findFirefox } = await import('../../scripts/checks/run-firefox-checks.mjs');

const PAGE = { id: 1, windowId: 1, active: true, title: 'Shop', url: 'https://shop.test/cart', status: 'complete' };
// The extension APIs a test needs, with every page call (cs → scripting.executeScript)
// answered by `page(method, args, call)`; anything it leaves undefined answers ''.
function browserWith(page, extra = {}) {
  const calls = [];
  const api = {
    tabs: { get: async () => ({ ...PAGE }), query: async () => [{ ...PAGE }], onUpdated: ev('t.updated'), ...extra.tabs },
    scripting: { executeScript: async (o) => {
      const [method, args, , fx] = o.args || [];
      calls.push({ method: typeof method === 'string' ? method : null, args, fx, world: o.world, files: o.files, func: String(o.func || '') });
      if (o.world === 'MAIN' || typeof method !== 'string') return [{ result: await extra.main?.(o) }];
      const v = await page(method, args || [], o);
      return [{ result: { v: v === undefined ? '' : v } }];
    } },
    permissions: { contains: async () => false, ...extra.permissions },
    webNavigation: { onDOMContentLoaded: ev('t.dcl'), onErrorOccurred: ev('t.err'), onReferenceFragmentUpdated: ev('t.frag'), onHistoryStateUpdated: ev('t.hist'), getAllFrames: async () => [] },
    runtime: { id: 'tuffagent@test' },
    ...extra.api,
  };
  globalThis.chrome = api;
  return calls;
}
const fresh = () => { bindRun(new AbortController().signal); Object.assign(agent, { tabId: 1, trusted: false, overlay: false, vision: true, lockedTabId: null, approve: null }); };
// The page's content script reporting a dialog it answered (content.js guard()).
const raise = (d, tabId = 1) => fire('runtime.onMessage', { tuffDialog: d }, { tab: { id: tabId } });
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

test('compat: a Firefox user agent with no debugger API turns the DevTools paths off', () => {
  assert.equal(FIREFOX, true);
  assert.equal(CAN_DEBUG, false);
  // Apps on a canvas take no input an extension can send: their packs only read here.
  assert.deepEqual(Object.fromEntries(PACKS.map((p) => [p.id, p.tools.length])), { gdocs: 1, gsheets: 1, gslides: 1, github: 5, gmail: 5, notion: 3, canva: 1 });
  for (const p of PACKS.filter((x) => x.tools.length === 1)) assert.ok(!new RegExp(`${p.id}_(?!read)`).test(p.prompt), `${p.id}'s notes name no tool that isn't there`);
  const names = toolsFor(true, ['gdocs', 'canva']).map((t) => t.function.name);
  assert.deepEqual(names.filter((n) => /^(gdocs|canva)_/.test(n)), ['gdocs_read', 'canva_read']);
  assert.ok(names.includes('screenshot') && names.includes('upload') && names.includes('dialog'));
});

test('page calls: every one asks the content script to guard dialogs, and the run\'s end takes the guard off', async () => {
  fresh();
  const calls = browserWith((m) => (m === 'snapshot' ? '[e1] button "Buy"' : undefined));
  const r = await exec('read_page', {});
  assert.match(r.text, /button "Buy"/);
  assert.equal(calls.find((c) => c.method === 'snapshot').fx, true, 'fx tells content.js to answer dialogs and hold for the network');
  calls.length = 0;
  await detachAll();
  assert.ok(calls.some((c) => /unguard/.test(c.func)), 'the page gets its own alert/confirm/prompt back');
});

test('tab_open: a new tab that Firefox reports complete at about:blank is waited for, then read', async () => {
  fresh();
  assert.equal(unstarted({ url: 'about:blank', status: 'complete' }, 'https://example.com/'), true);
  assert.equal(unstarted({ url: 'https://example.com/', status: 'complete' }, 'https://example.com/'), false);
  assert.equal(unstarted({ url: 'about:blank', status: 'complete' }, 'about:blank'), false, 'a blank tab asked for is not waited on');
  let tab = { id: 7, windowId: 1, active: true, url: 'about:blank', status: 'complete', title: 'New Tab' };
  const calls = browserWith((m) => (m === 'snapshot' ? '[e1] link "More information"' : undefined), { tabs: { create: async () => tab, get: async () => ({ ...tab }) } });
  const opening = exec('tab_open', { url: 'https://example.com/' });
  await tick(60);
  assert.equal(calls.length, 0, 'nothing is read while the tab still shows the blank page it was born with');
  tab = { ...tab, url: 'https://example.com/', title: 'Example Domain' };
  fire('t.dcl', { tabId: 7, frameId: 0 });
  const r = await opening;
  assert.match(r.text, /Opened tab \[7\] Example Domain — https:\/\/example\.com\/ \(now current\)/);
  assert.match(r.text, /link "More information"/);
  agent.tabId = 1;
});

test('tab_open in the background comes back with the top of the page, unless its site is blocked', async () => {
  fresh();
  const tab = { id: 8, windowId: 1, active: false, url: 'https://shop.test/tape', status: 'complete', title: 'Mounting Tape' };
  const calls = browserWith((m) => (m === 'snapshot' ? '[e1] h1 "Mounting Tape"\n$12.99' : undefined), { tabs: { create: async () => tab, get: async () => ({ ...tab }) } });
  const r = await exec('tab_open', { url: 'https://shop.test/tape', active: false });
  assert.match(r.text, /^Opened tab \[8\] Mounting Tape — https:\/\/shop\.test\/tape\n\nTop of that page \(the rest: read_page or get_text with tab_id 8\):\n\[e1\] h1 "Mounting Tape"\n\$12\.99/);
  assert.equal(agent.tabId, 1, 'the current tab stays where it was');
  // A redirect to a site the user blocked: opened, but nothing of it is read.
  calls.length = 0;
  agent.siteRules = [{ host: 'bank.test', rule: 'blocked' }];
  Object.assign(tab, { url: 'https://bank.test/login', title: 'Bank' });
  try {
    const b = await exec('tab_open', { url: 'https://shop.test/go', active: false });
    assert.ok(!/Top of that page/.test(b.text));
    assert.ok(!calls.some((c) => c.method === 'snapshot'));
  } finally { agent.siteRules = []; }
});

test('dialogs: a confirm is answered cancel, reported with the action, and accepted only on the model\'s say', async () => {
  fresh();
  let answer = { type: 'confirm', message: 'Delete the draft?', accepted: false };
  let clicks = 0;
  const calls = browserWith((m, [a]) => {
    if (m === 'click') { clicks++; if (a.ref === 'e1' && answer) raise(answer); return { text: `Clicked [${a.ref}] button "Delete"`, surface: false, settleMs: 4 }; }
    if (m === 'refsGone') return [];
    if (m === 'allowDialog') return true;
    return undefined;
  });
  // Raised during the click: reported, and expect.dialog "open" is met by it.
  let r = await exec('click', { ref: 'e1', expect: { dialog: 'open' } });
  assert.match(r.text, /The page asked for a confirm: “Delete the draft\?”\. TuffAgent answered cancel\. To accept instead, call dialog/);
  assert.match(r.text, /Expectations met: dialog/);
  // A later action that raises nothing: the earlier dialog is not this action's.
  r = await exec('click', { ref: 'e5', expect: { dialog: 'closed' } });
  assert.match(r.text, /Expectations met: dialog \(expected dialog closed, observed closed\)/);
  // In a batch, the steps after the one that raised it do not run.
  clicks = 0;
  r = await exec('batch', { actions: [{ action: 'click', ref: 'e1' }, { action: 'click', ref: 'e2' }] });
  assert.match(r.text, /Stopped after step 1 of 2: a dialog opened/);
  assert.equal(clicks, 1);
  // The model accepts: the page is told to let the next one through, and nothing else happens yet.
  r = await exec('dialog', { action: 'accept' });
  assert.match(r.text, /The next confirm with this message will be accepted\. Repeat the action that opened it\./);
  assert.deepEqual(calls.find((c) => c.method === 'allowDialog').args[0], { type: 'confirm', message: 'Delete the draft?', text: undefined });
  // The repeat is accepted by the page; after that no dialog waits for an answer.
  answer = { ...answer, accepted: true };
  r = await exec('click', { ref: 'e1', expect: { dialog: 'closed' } });
  assert.match(r.text, /TuffAgent accepted it, as dialog had allowed/);
  assert.match(r.text, /Expectations met: dialog/);
  await assert.rejects(exec('dialog', { action: 'accept' }), /No page dialog is waiting for an answer in this tab\. Nothing was changed\./);
  // An alert only informs: accepted and reported, nothing to decide.
  answer = { type: 'alert', message: 'Saved', accepted: true };
  r = await exec('click', { ref: 'e1' });
  assert.match(r.text, /The page showed an alert: “Saved” — TuffAgent accepted it\./);
  // dismiss leaves the cancel the page already got.
  answer = { type: 'prompt', message: 'Name?', accepted: false };
  await exec('click', { ref: 'e1' });
  r = await exec('dialog', { action: 'dismiss' });
  assert.equal(r.text, 'Left the prompt answered with cancel.');
});

test('network settle: the page\'s question is answered from webRequest, only for requests the action started', async () => {
  fresh();
  browserWith(() => undefined);
  await exec('read_page', {}); // this window's panel now works tab 1
  const ask = () => fire('runtime.onMessage', { tuffNet: 1 }, { tab: { id: 1 } })[0];
  assert.equal(await ask(), false, 'nothing in flight: no extra wait');
  fire('webRequest.onBeforeRequest', { tabId: 1, requestId: 'r1', url: 'https://shop.test/api/cart?x=1' });
  let done = false;
  const waiting = ask().then((v) => { done = true; return v; });
  await tick(120);
  assert.equal(done, false, 'held while the request is in flight');
  fire('webRequest.onCompleted', { tabId: 1, requestId: 'r1' });
  assert.equal(await waiting, true);
  assert.equal(fire('runtime.onMessage', { tuffNet: 1 }, { tab: { id: 99 } })[0], undefined, 'another window\'s tab is not this panel\'s to answer');
});

// Enough of the canvas APIs for captureView to run under Node.
function fakeCanvas(size) {
  const old = { b: globalThis.createImageBitmap, c: globalThis.OffscreenCanvas, r: globalThis.FileReader, f: globalThis.fetch };
  globalThis.createImageBitmap = async () => ({ ...size(), close() {} });
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; }
    getContext() { return new Proxy({ measureText: () => ({ width: 20 }) }, { get: (o, k) => o[k] ?? (() => {}), set: () => true }); }
    async convertToBlob({ type } = {}) { return new Blob(['image'], { type: type || 'image/png' }); }
  };
  globalThis.FileReader = class {
    async readAsDataURL(blob) { this.result = `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`; this.onload(); }
  };
  globalThis.fetch = async () => new Response(Buffer.from([1, 2, 3]));
  return () => { globalThis.createImageBitmap = old.b; globalThis.OffscreenCanvas = old.c; globalThis.FileReader = old.r; globalThis.fetch = old.f; };
}
const prep = { url: PAGE.url, documentId: 'doc', layout: 'l', scroll: { x: 0, y: 0 }, vp: { w: 800, h: 600, dpr: 2 }, legend: '' };

test('screenshot full_page: Firefox captures the page rectangle itself, and a viewport-sized result is refused, not called a full page', async () => {
  fresh();
  let bmp = { width: 800, height: 2400 };
  const restore = fakeCanvas(() => bmp);
  const shots = [];
  const page = (m) => (m === 'capturePrep' ? prep : m === 'fullPageSize' ? { width: 800, height: 2400 } : undefined);
  try {
    browserWith(page, { tabs: { captureTab: async (id, o) => { shots.push({ id, o }); return 'data:image/jpeg;base64,AAAA'; } } });
    const r = await exec('screenshot', { scope: 'full_page' });
    assert.match(r.text, /Full-page screenshot of Shop — 800×2400 CSS px/);
    assert.ok(r.image);
    assert.deepEqual(shots[0].o.rect, { x: 0, y: 0, width: 800, height: 2400 }, 'the whole document, in CSS pixels');
    assert.equal(shots[0].o.scale, 1);
    assert.equal(shots[0].id, 1);
    // A browser whose capture ignores `rect` returns the viewport.
    bmp = { width: 800, height: 600 };
    await assert.rejects(exec('screenshot', { scope: 'full_page', save_as: 'page.png' }), /cannot capture beyond the viewport[\s\S]*Scroll and take viewport screenshots instead/);
    // No captureTab: the visible tab can still be captured by rectangle…
    bmp = { width: 800, height: 2400 };
    const vis = [];
    browserWith(page, { tabs: { captureVisibleTab: async (w, o) => { vis.push(o); return 'data:image/jpeg;base64,AAAA'; } } });
    await exec('screenshot', { scope: 'full_page', detail: 'fast' });
    assert.deepEqual(vis[0].rect, { x: 0, y: 0, width: 800, height: 2400 });
    // …a background one cannot.
    browserWith(page, { tabs: { get: async () => ({ ...PAGE, active: false }), captureVisibleTab: async () => { throw new Error('must not capture another tab'); } } });
    await assert.rejects(exec('screenshot', { scope: 'full_page', detail: 'high' }), /cannot capture beyond the viewport/);
  } finally { restore(); }
});

test('screenshot: a background tab is captured with captureTab, and refused plainly where there is none', async () => {
  fresh();
  const restore = fakeCanvas(() => ({ width: 1600, height: 1200 }));
  const page = (m) => (m === 'capturePrep' ? prep : undefined);
  try {
    const shots = [];
    browserWith(page, { tabs: { get: async () => ({ ...PAGE, active: false }), captureTab: async (id, o) => { shots.push(o); return 'data:image/jpeg;base64,AAAA'; }, captureVisibleTab: async () => { throw new Error('the visible tab is another one'); } } });
    const r = await exec('screenshot', { labels: false });
    assert.match(r.text, /Screenshot of Shop — view_id \d+; \d+×\d+ image, 800×600 CSS viewport, DPR 2/);
    assert.equal(shots.length, 1);
    browserWith(page, { tabs: { get: async () => ({ ...PAGE, active: false }) } });
    await assert.rejects(exec('screenshot', { labels: false, detail: 'fast' }), /cannot capture an inactive tab without changing focus/);
  } finally { restore(); }
});

test('upload: a path on disk is refused with what works instead, and text content is attached through the page', async () => {
  fresh();
  const calls = browserWith((m) => {
    if (m === 'findFileInput') return { token: 't1', label: 'Resume', hidden: true };
    if (m === 'assignFileInputSynthetic') return { files: [{ name: 'cv.txt', size: 8 }] };
    return undefined;
  }, { api: { downloads: { search: async () => [{ id: 4, filename: '/Users/x/Downloads/cv.pdf', state: 'complete' }], onCreated: ev('d.created') } } });
  await assert.rejects(exec('upload', { target: 'Resume', path: '/Users/x/cv.pdf' }), /Firefox has no DevTools protocol to read local disk paths[\s\S]*Pass content and filename/);
  await assert.rejects(exec('upload', { target: 'Resume', download_id: 4 }), /Pass content and filename/);
  assert.ok(!calls.some((c) => c.method === 'assignFileInputSynthetic'), 'nothing was attached by a refused call');
  const r = await exec('upload', { target: 'Resume', filename: 'cv.txt', content: 'Hello CV' });
  assert.match(r.text, /Attached "cv\.txt" \(8 B\) to file input "Resume"\. Note: attached via synthetic DataTransfer/);
  assert.deepEqual(calls.find((c) => c.method === 'assignFileInputSynthetic').args[0], { token: 't1', name: 'cv.txt', content: 'Hello CV', mimeType: 'text/plain' });
});

test('clipboard: system:true says whether the user\'s clipboard was written, and a read without permission says how to get it', async () => {
  fresh();
  resetClipboard();
  browserWith(() => undefined);
  nav.clipboard = { writeText: async () => { throw new Error('Clipboard write was blocked due to lack of user activation.'); } };
  let r = await exec('clipboard', { action: 'write', text: 'order 42', system: true });
  assert.match(r.text, /Wrote text \(8 chars\) to agent clipboard \(the system clipboard was NOT written: Clipboard write was blocked[^)]*; in Firefox the user has to allow clipboard access/);
  assert.equal(getClipboard().text, 'order 42', 'the agent clipboard is written either way');
  const wrote = [];
  nav.clipboard = { writeText: async (t) => { wrote.push(t); } };
  r = await exec('clipboard', { action: 'write', text: 'order 43', system: true });
  assert.match(r.text, /to agent clipboard \(and system clipboard\)\./);
  assert.deepEqual(wrote, ['order 43']);
  r = await exec('clipboard', { action: 'write', text: 'order 44' });
  assert.doesNotMatch(r.text, /system clipboard/);
  await assert.rejects(exec('clipboard', { action: 'read', system: true }), /needs clipboard access, which the user has not allowed[\s\S]*about:addons/);
  delete nav.clipboard;
});

test('paste: a page that ignores the synthetic paste, with no clipboard access, is refused with the way out', async () => {
  fresh();
  const calls = browserWith((m) => (m === 'paste' ? { unhandled: true, desc: '[e3] textbox "Notes"' } : undefined));
  await assert.rejects(exec('paste', { ref: 'e3', text: 'hello' }), /The page ignored the paste, and the clipboard fallback needs clipboard access[\s\S]*use type instead/);
  assert.ok(!calls.some((c) => c.method === 'execPaste'), 'the real clipboard is left alone without permission');
  // With access: the panel writes the clipboard and the page pastes it itself.
  const wrote = [];
  globalThis.ClipboardItem ??= class { constructor(items) { this.items = items; } };
  nav.clipboard = { write: async (items) => { wrote.push(Object.keys(items[0].items)); } };
  browserWith((m) => (m === 'paste' ? { unhandled: true, desc: '[e3] textbox "Notes"' } : m === 'execPaste' ? true : undefined), { permissions: { contains: async () => true } });
  const r = await exec('paste', { ref: 'e3', html: '<b>hello</b>', text: 'hello' });
  assert.match(r.text, /Pasted formatted text \(5 chars\) through the clipboard/);
  assert.deepEqual(wrote, [['text/plain', 'text/html']]);
  delete nav.clipboard;
});

test('run_js: a page whose CSP blocks eval is refused plainly, there being no DevTools to fall back on', async () => {
  fresh();
  browserWith(() => undefined, { main: async () => ({ csp: 1 }) });
  await assert.rejects(exec('run_js', { code: 'document.title' }), /This page blocks eval \(CSP\), so run_js cannot run here\. Use read_page, find and the other tools instead\./);
  browserWith(() => undefined, { main: async () => ({ ok: '"Shop"' }) });
  assert.equal((await exec('run_js', { code: 'document.title' })).text, '"Shop"');
});

test('type: a rich editor is typed into through the page (no DevTools key path to switch to)', async () => {
  fresh();
  const calls = browserWith((m) => (m === 'type' ? 'Typed "hi" into [e3] textbox "Message"' : m === 'fieldKind' ? 'rich' : undefined));
  const r = await exec('type', { ref: 'e3', text: 'hi' });
  assert.match(r.text, /Typed "hi" into \[e3\] textbox "Message"/);
  assert.ok(!calls.some((c) => c.method === 'fieldKind' || c.method === 'prepField'), 'no trusted-input preparation');
});

test('gate runner: a browser with an update of itself waiting is not started', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tuff-fx-update-'));
  try {
    const bin = '/Applications/Zen.app/Contents/MacOS/zen';
    const dir = path.join(home, 'Library/Caches/Mozilla/updates/Applications/Zen/updates/0');
    assert.equal(pendingUpdate(bin, { home, platform: 'darwin' }), null, 'no update folder: nothing waiting');
    fs.mkdirSync(dir, { recursive: true });
    assert.equal(pendingUpdate(bin, { home, platform: 'darwin' }), null, 'an empty folder: nothing waiting');
    for (const [status, waits] of [['pending\n', true], ['pending-service\n', true], ['applied\n', true], ['failed: 7\n', false], ['downloading\n', false], ['succeeded\n', false]]) {
      fs.writeFileSync(path.join(dir, 'update.status'), status);
      assert.equal(!!pendingUpdate(bin, { home, platform: 'darwin' }), waits, status.trim());
    }
    fs.writeFileSync(path.join(dir, 'update.status'), 'pending\n');
    assert.equal(pendingUpdate('/Applications/Firefox.app/Contents/MacOS/firefox', { home, platform: 'darwin' }), null, 'another browser\'s update is not this one\'s');
    // Elsewhere the folder is keyed by a hash of the install path: any install's waiting update counts.
    const linux = path.join(home, '.cache/mozilla/updates/3F2A9C/updates/0');
    fs.mkdirSync(linux, { recursive: true });
    fs.writeFileSync(path.join(linux, 'update.status'), 'applied\n');
    assert.equal(pendingUpdate('/usr/lib/firefox/firefox', { home, platform: 'linux' })?.status, 'applied');
    assert.throws(() => findFirefox('/no/such/browser'), /Browser binary not found/);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
