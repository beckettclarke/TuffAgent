// Browser tools. Everything here runs in the side panel and talks to Chrome
// APIs directly, so each action is a single round trip. 
import { CAN_DEBUG, FIREFOX } from './compat.js';
import './keys.js';
import { mdToHtml, htmlToText } from './docmd.js';
import { PACKS, packOf, packsForUrl } from './sites/index.js';
import { consultTool, runConsult } from './consult.js';
import { findFile, readText } from './context.js';
import { validateTextOutput, normalizeImageFilename, formatBytes } from './outputs.js';
import { planBatch, batchRefs, BATCH_BREAK, BATCH_MAX, BATCH_TOOLS } from './batch.js';
import { SnapshotDeltas, viewPageUrl, ViewRegistry, sameView, visualError, validateViewArgs, validateBurstArgs, validateRepeatArgs, validateDragPathsArgs, coordinateView, mapPoint, mapRegion, skippedView, validateRegion, captureOutputSize } from './visual.js';

// Mirrors RISKY in content.js, for labels the panel sees directly (menu paths).
const RISKY = /\b(submit|send|pay|pay now|purchase|buy|buy now|place (?:your )?order|check ?out|complete (?:order|purchase|payment)|confirm (?:order|purchase|payment|transfer|deletion)|delete|remove|discard|erase|destroy|empty trash|unsubscribe|cancel (?:subscription|order|account|membership)|close account|publish|post|tweet|reply|share|transfer|withdraw|donate|book now|reserve|sign up|subscribe|move to trash)\b/i;

export const agent = {
  tabId: null,
  windowId: null,
  trusted: false,
  overlay: true,
  // Single-tab mode: when set, the agent can only see and act on this tab
  // (even while it sits in the background as the user browses other tabs).
  lockedTabId: null,
  lockedAt: 0,
  // Monitored mode: whenever the agent moves to work in another tab, that tab
  // is brought to the front so the user always sees what it is doing.
  follow: false,
  // The tab the user was last brought to (reset at the start of each run).
  shown: null,
  // What the page pill says while a tool runs (set by the panel per step).
  label: '',
  touched: new Set(),
  // The expert model the consult tool asks (set by the panel per run; null when off).
  consult: null,
  // With "Ask before irreversible actions" on: async ({ action, site }) => approved?
  // The run waits on the user's answer. null when the setting is off.
  approve: null,
  // Whether the model can see images (set by the panel per run).
  vision: true,
  // Files the user attached for this run, [{ id, name, content }], and the
  // names read_context has already returned in full this run.
  contextFiles: [],
  contextRead: new Set(),
};

// Before a click on a send / pay / delete / submit control: ask, and refuse
// unless the user approves. Nothing is clicked while the question is open.
async function approveRisk(tabId, a, label) {
  if (!agent.approve) return;
  const risk = label != null
    ? (RISKY.test(label) ? { what: `“${clip(label, 60)}”` } : null)
    : await cs(tabId, 'riskOf', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, selector: a.selector, x: a.x, y: a.y });
  if (!risk) return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const ok = await agent.approve({ action: `Click ${risk.what}`, site: hostOf(tab?.url || '') });
  if (!ok) throw new Error(`The user denied clicking ${risk.what}, so nothing was clicked. Don't do it another way: move on, or ask the user what they want instead.`);
}

export async function setLockedTab(tabId) {
  const prev = agent.lockedTabId;
  if (prev != null && prev !== tabId) {
    chrome.tabs.update?.(prev, { autoDiscardable: true })?.catch?.(() => {});
  }
  agent.lockedTabId = tabId ?? null;
  agent.lockedAt = tabId != null ? Date.now() : 0;
  if (tabId != null) {
    agent.tabId = tabId;
    chrome.tabs.update?.(tabId, { autoDiscardable: false })?.catch?.(() => {});
  }
}

// Monitored mode: bring the user's view to the tab the agent now works in.
// Only when the agent changes tabs, so a user who looks away mid-run is not
// pulled back while the agent keeps working in the same tab.
async function bringUser(id) {
  if (!agent.follow || agent.lockedTabId != null || agent.shown === id) return;
  agent.shown = id;
  const t = await chrome.tabs.get(id).catch(() => null);
  if (!t || t.active) return;
  await chrome.tabs.update(id, { active: true }).catch(() => {});
  if (agent.windowId != null && t.windowId !== agent.windowId) await chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
}

// The current run's stop signal. Once it fires, every tool call stops at its
// next step (sleep, page call or DevTools command) instead of finishing.
let runSignal = null;
const stoppedError = () => new DOMException('Stopped', 'AbortError');
const halted = () => !!runSignal?.aborted;
export function bindRun(signal) {
  runSignal = signal;
  viewCtx = null; // the last run's final tool position means nothing to this one
  signal.addEventListener('abort', () => { killJs(); }, { once: true });
}
const sleep = (ms) => new Promise((r, j) => {
  const s = runSignal;
  if (s?.aborted) return j(stoppedError());
  const on = () => { clearTimeout(t); j(stoppedError()); };
  const t = setTimeout(() => { s?.removeEventListener('abort', on); r(); }, ms);
  s?.addEventListener('abort', on, { once: true });
});
// Resolves with an AbortError once the run is stopped.
const whenStopped = (s) => new Promise((_, j) => {
  if (!s) return;
  if (s.aborted) j(stoppedError());
  else s.addEventListener('abort', () => j(stoppedError()), { once: true });
});
const clip = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');
const firstLine = (s) => String(s ?? '').split('\n')[0];
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

// ── Navigation tracking: lets clicks wait for DOMContentLoaded, not full load ──
const nav = new Map();
const navDone = (d) => {
  if (d.frameId !== 0) return;
  const n = nav.get(d.tabId);
  if (n) { n.pending = false; n.waiters.splice(0).forEach((f) => f()); }
};
// Each navigation gets an epoch, so one that starts and reaches
// DOMContentLoaded inside a click's settle still counts as a navigation.
chrome.webNavigation.onBeforeNavigate.addListener((d) => {
  // A page prerendering a link (search results do) is not the tab navigating.
  if (d.frameId !== 0 || d.documentLifecycle === 'prerender') return;
  const n = nav.get(d.tabId) || { waiters: [], epoch: 0 };
  n.pending = true; n.at = performance.now(); n.epoch = (n.epoch || 0) + 1; n.failed = false;
  nav.set(d.tabId, n);
  slowUrls.delete(d.tabId);
});
chrome.webNavigation.onDOMContentLoaded.addListener(navDone);
// A failed or aborted navigation (a download, a 204) leaves the old page in place.
chrome.webNavigation.onErrorOccurred.addListener((d) => {
  if (d.frameId === 0) { const n = nav.get(d.tabId); if (n) n.failed = true; }
  navDone(d);
});
chrome.webNavigation.onCompleted.addListener(navDone);
chrome.tabs.onRemoved.addListener((id) => {
  navDone({ tabId: id, frameId: 0 }); nav.delete(id); agent.touched.delete(id); views.clear(id);
  forgetTab(id);
});
// Single-page apps change the URL without loading a page.
const spaNav = (d) => {
  if (d.frameId !== 0) return;
  const n = nav.get(d.tabId) || { waiters: [] };
  n.spa = { at: performance.now(), url: d.url };
  nav.set(d.tabId, n);
};
chrome.webNavigation.onHistoryStateUpdated.addListener(spaNav);
chrome.webNavigation.onReferenceFragmentUpdated.addListener(spaNav);

// Tabs the page opens itself (target=_blank links, window.open) while an action runs.
const opened = [];
chrome.tabs.onCreated.addListener((t) => {
  opened.push({ id: t.id, opener: t.openerTabId, windowId: t.windowId, at: performance.now() });
  if (opened.length > 20) opened.shift();
});
// Downloads that began while an action ran (an export link, a "download" button):
// reported with that action's result, so the model doesn't spend a downloads
// round to learn whether the file came.
const downloadNotes = [];
chrome.downloads?.onCreated.addListener((d) => {
  downloadNotes.push({ at: performance.now(), d });
  if (downloadNotes.length > 20) downloadNotes.shift();
});
function downloadsStartedSince(t0) {
  const mine = downloadNotes.filter((x) => x.at >= t0);
  return mine.length ? '\n\n' + mine.map(({ d }) => `Download started: ${fmtDownload(d)}`).join('\n') : '';
}
// Track each window's current and previous active tab so single-tab mode can
// restore the user's focus if a background page triggers a popup/new tab.
const activeByWin = new Map();
chrome.tabs.onActivated?.addListener(({ tabId, windowId }) => {
  const prev = activeByWin.get(windowId);
  activeByWin.set(windowId, { cur: tabId, prev: prev && prev.cur !== tabId ? prev.cur : prev?.prev ?? null });
});

// A main-frame navigation began after t0, whether or not it has finished.
function navStartedSince(tabId, t0) {
  const n = nav.get(tabId);
  return !!(n && n.at >= t0 && !n.failed);
}
function waitNav(tabId, timeout = 8000) {
  const n = nav.get(tabId);
  if (!n?.pending) return Promise.resolve();
  return new Promise((r) => { n.waiters.push(r); setTimeout(r, timeout); });
}
// For actions we trigger ourselves (open/navigate): listen before acting. A
// same-document navigation (#hash, pushState) has no DOMContentLoaded, so it counts too.
function loaded(tabId, timeout = 8000) {
  let off;
  const p = new Promise((res) => {
    const f = (d) => { if ((d.tabId ?? d) === tabId && (d.frameId ?? 0) === 0) done(); };
    const u = (id, info) => { if (id === tabId && info.status === 'complete') done(); };
    const t = setTimeout(done, timeout);
    const evs = [chrome.webNavigation.onDOMContentLoaded, chrome.webNavigation.onErrorOccurred,
      chrome.webNavigation.onReferenceFragmentUpdated, chrome.webNavigation.onHistoryStateUpdated];
    function done() {
      for (const ev of evs) ev.removeListener(f);
      chrome.tabs.onUpdated.removeListener(u);
      clearTimeout(t); res();
    }
    off = done;
    for (const ev of evs) ev.addListener(f);
    chrome.tabs.onUpdated.addListener(u);
  });
  p.cancel = off;
  return p;
}

// ── Content-script bridge ──
function friendly(e) {
  const m = String(e?.message || e);
  if (/Cannot access|cannot be scripted|chrome:\/\/|extensions gallery|Cannot script|webstore/i.test(m))
    return new Error('This page is restricted (chrome://, Web Store, PDF viewer, etc.) — it cannot be read or clicked. Navigate to a normal web page.');
  if (FIREFOX && /Missing host permission/i.test(m))
    return new Error('TuffAgent is not allowed on this site. In Firefox, open about:addons › TuffAgent › Permissions and turn on "Access your data for all websites".');
  if (/No tab with id/i.test(m)) return new Error('That tab no longer exists. Call tabs_list.');
  if (/Frame with ID 0 was removed|frame was removed|navigated/i.test(m)) return null;
  return new Error(m);
}

// A page call that never returns (a frozen page, or an alert/confirm that
// blocks its scripts) must not hang the whole run.
const CS_TIMEOUT = 15000;
// Longest a wait may run (e.g. a video question that unlocks when the clip ends).
const WAIT_MAX = 300000;
// Fixed waits longer than this must say what they are waiting out.
const FIXED_WAIT_FREE = 8000;
function within(p, ms) {
  let t;
  const late = new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error('timeout'), { late: true })), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(t));
}

// Compact intermediate batch steps: strip obsolete "Page context after major
// update" blocks before they pollute SnapshotDeltas, and emit one final view.
let batchSuppressMajor = false;
let batchSawMajor = false;
function stripBatchMajor(text) {
  const i = typeof text === 'string' ? text.indexOf(MAJOR) : -1;
  if (i < 0) return text;
  batchSawMajor = true;
  return text.slice(0, i);
}

// Internal page calls that never show the "Working" overlay pill.
const QUIET_CALLS = new Set(['surfaceAppeared', 'headingWait', 'changeReport', 'viewMeta', 'autoView', 'surfaceAt', 'burstPoints', 'dragBurstPoints', 'surfaceInspect', 'surfaceState', 'reorderPlan', 'reorderStatus', 'refsGone', 'changedContext', 'menuHas', 'elementRect',
  'cursorTo', 'quiet', 'changes', 'capturePrep', 'paintSettle', 'begin']);
async function cs(tabId, method, ...args) {
  if (halted()) throw stoppedError();
  const target = { tabId };
  const ov = agent.overlay && !QUIET_CALLS.has(method) ? agent.label || 'Working' : null;
  // Calls that wait on purpose get their own wait on top.
  const ms = CS_TIMEOUT + (method === 'waitFor' ? Math.min(+args[0]?.timeout || 5000, WAIT_MAX) : 0);
  const fx = !CAN_DEBUG;
  if (fx) watchTab(tabId);
  if (dialogs.has(tabId)) throw dialogError(dialogs.get(tabId));
  const call = () => within(raceDialog(tabId, chrome.scripting.executeScript({
    target,
    func: async (m, a, ov, fx) => {
      const t = window.__tuff;
      if (!t) return { missing: 1 };
      try { if (ov) t.overlay(true, ov); if (fx) t.guard(); return { v: await t[m](...a) }; }
      catch (e) { return { err: String(e?.message || e) }; }
    },
    args: [method, args, ov, fx],
  })), ms);
  const attempt = async () => {
    try { return (await call())[0]?.result; }
    catch (e) {
      if (e.code === 'DIALOG_OPEN') throw e;
      if (!e.late) { const f = friendly(e); if (f) throw f; return null; }
      // Blocked by a JS dialog: report it, or clear it and try once more.
      if (await unblock(tabId)) return (await call().catch(() => [{ result: null }]))[0]?.result;
      throw new Error(`The page did not respond in ${ms / 1000}s (frozen or busy). Try screenshot, key Escape, or navigate.`);
    }
  };
  let res = await attempt();
  if (res?.missing) {
    try { await within(chrome.scripting.executeScript({ target, files: ['keys.js', 'content.js'] }), CS_TIMEOUT); }
    catch (e) { if (e.late) throw new Error('The page did not respond (frozen or busy).'); const f = friendly(e); if (f) throw f; return null; }
    res = await attempt();
  }
  if (ov) agent.touched.add(tabId);
  if (res == null) return null;
  if (res.err) throw new Error(res.err);
  const v = res.v;
  if (batchSuppressMajor) {
    if (typeof v === 'string' && v.includes(MAJOR)) return stripBatchMajor(v);
    if (v && typeof v.text === 'string' && v.text.includes(MAJOR)) return { ...v, text: stripBatchMajor(v.text) };
    return v;
  }
  if (typeof v === 'string' && v.includes(MAJOR)) return deltaTail(tabId, v);
  if (v && typeof v.text === 'string' && v.text.includes(MAJOR)) return { ...v, text: await deltaTail(tabId, v.text) };
  return v;
}

// ── Trusted input via the DevTools protocol (opt-in; shows Chrome's debug bar) ──
const dbg = new Set();
// Tabs with persistent focus emulation enabled (kept active across steps for
// background/locked tabs so menus, selections and focus don't drop between calls).
const dbgFocus = new Set();
// XHR/fetch requests in flight per attached tab: requestId → { at, key }.
const inflight = new Map();
chrome.debugger?.onDetach.addListener((s) => { dbg.delete(s.tabId); dbgFocus.delete(s.tabId); inflight.delete(s.tabId); dialogs?.delete(s.tabId); });

// Things the page did on its own (dialogs it showed), reported with the next tool result.
const notes = [];
const note = (s) => { if (notes.length < 10) notes.push(s); };
const takeNotes = () => (notes.length ? '\n\n' + notes.splice(0).join('\n') : '');

// ── Snapshot deltas (visual.js SnapshotDeltas) ──
// The panel says, per tool call, where its result sits among the run's tool
// results and which results the next request still shows in full; a delta is
// only printed against a full snapshot the model can still read.
const deltas = new SnapshotDeltas();
let viewCtx = null;
export function resetSnapshots() { deltas.reset(); }
async function deltaSnapshot(tabId, kind, text, { full = false, ordinal = viewCtx?.ordinal, floor = viewCtx?.floor } = {}) {
  if (typeof text !== 'string' || !text) return text;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  return deltas.apply(`${tabId} ${kind} ${viewPageUrl(tab?.url)}`, text, { full, ordinal, floor });
}
const MAJOR = '\n\nPage context after major update:\n';
// Buttons that usually move a multi-step page on to its next step.
const SUBMITS = /^Clicked (?:\[e\d+\] )?(?:button|link|input)\b[^"]*"[^"]*\b(?:submit|next|continue|check|done|finish|verify|confirm|save)\b/i;
// Action reports end with the page's settle output, whose last part may be a
// viewport snapshot after a major update.
async function deltaTail(tabId, text) {
  const i = typeof text === 'string' ? text.lastIndexOf(MAJOR) : -1;
  if (i < 0) return text;
  return text.slice(0, i + MAJOR.length) + await deltaSnapshot(tabId, 'viewport', text.slice(i + MAJOR.length));
}

// ── Page dialogs left open for the model (confirm, prompt, beforeunload) ──
// While one is open the page is frozen: mouse and key events, and our own page
// scripts, hang until it is answered. Every page call races the dialog, so the
// action that opened it ends with a report instead of a 15 s timeout, and the
// rest of that tool's steps never run.
const dialogs = new Map();
let alertsAccepted = 0; // alerts auto-accepted so far (unblock checks whether one cleared the page)
const dialogWaiters = new Map();
const KIND = { confirm: 'confirm', prompt: 'prompt', beforeunload: 'leave-page' };
export function dialogText(d) {
  const kind = KIND[d.type] || d.type;
  const msg = clip(String(d.message || '').trim(), 300);
  return `The page opened a ${kind} dialog${msg ? `: “${msg}”` : ''}${d.type === 'prompt' && d.defaultPrompt ? ` (default answer “${clip(d.defaultPrompt, 80)}”)` : ''}. ` +
    'It is still open and the page is frozen until it is answered. Call dialog with action "accept" or "dismiss"' +
    `${d.type === 'prompt' ? ' (text = the answer)' : ''}; if accepting confirms something irreversible the user did not ask for, dismiss it or ask the user.`;
}
const dialogError = (d) => Object.assign(new Error(dialogText(d)), { dialog: d, code: 'DIALOG_OPEN' });
function dialogOpened(tabId, d) {
  dialogs.set(tabId, d);
  const waiting = dialogWaiters.get(tabId);
  // Nothing was acting on this tab (a timer opened it): report it with the next result.
  if (!waiting?.size) { note(dialogText(d)); return; }
  for (const reject of waiting) reject(dialogError(d));
  waiting.clear();
}
// Settles like `p`, unless a dialog opens in the tab first; then it rejects with
// the dialog's report. `p` is left to finish (or not) on its own.
function raceDialog(tabId, p) {
  if (tabId == null) return p;
  const open = dialogs.get(tabId);
  if (open) { p?.catch?.(() => {}); return Promise.reject(dialogError(open)); }
  let reject;
  const opened = new Promise((_, j) => { reject = j; });
  const set = dialogWaiters.get(tabId) || new Set();
  dialogWaiters.set(tabId, set.add(reject));
  return Promise.race([p, opened]).finally(() => set.delete(reject));
}
export const pendingDialog = (tabId) => dialogs.get(tabId) || null;
// For tests.
export const _dialogs = { opened: dialogOpened, clear: () => { dialogs.clear(); dialogWaiters.clear(); } };

chrome.debugger?.onEvent.addListener((src, method, p) => {
  const tabId = src.tabId;
  if (method === 'Page.javascriptDialogOpening') {
    // An open dialog freezes every script on the page, ours included. An alert
    // only informs, so it is accepted at once and reported. A confirm, prompt or
    // leave-page dialog asks for a decision ("Delete this item?"): it stays open,
    // and the model answers it with the dialog tool.
    if (p.type === 'alert') {
      note(`The page showed an alert: “${clip(String(p.message || '').trim(), 300)}” — TuffAgent accepted it.`);
      alertsAccepted++;
      chrome.debugger.sendCommand(src, 'Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    } else dialogOpened(tabId, { type: p.type, message: String(p.message || ''), defaultPrompt: p.defaultPrompt, url: p.url });
    return;
  }
  if (method === 'Page.javascriptDialogClosed') { dialogs.delete(tabId); return; }
  const reqs = inflight.get(tabId);
  if (!reqs) return;
  if (method === 'Network.requestWillBeSent') {
    if (p.type === 'XHR' || p.type === 'Fetch') reqs.set(p.requestId, { at: performance.now(), key: String(p.request?.url || '').split(/[?#]/)[0] });
  } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') reqs.delete(p.requestId);
});

async function ensureBackgroundFocus(tabId) {
  if (!CAN_DEBUG || !dbg.has(tabId) || dbgFocus.has(tabId)) return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || (tab.active && agent.lockedTabId == null)) return;
  await chrome.debugger.sendCommand({ tabId }, 'Emulation.setFocusEmulationEnabled', { enabled: true })
    .then(() => { dbgFocus.add(tabId); }, () => {});
}
const otherDebugger = () => new Error('Another debugger is attached to this tab (DevTools open on it, or another extension), so TuffAgent can\'t send trusted input here. Close DevTools for this tab or turn off the other extension, then try again. Nothing was done.');
async function attach(tabId) {
  if (!CAN_DEBUG) throw new Error('This needs the DevTools protocol, which only Chrome has. Try the plain click/type/key tools instead.');
  await chrome.debugger.attach({ tabId }, '1.3').catch(async (e) => {
    if (!/already attached/i.test(e.message)) throw e;
    // Our own attachment left over from earlier (the panel reloaded mid-run):
    // detach it and attach again, once. Anyone else's (DevTools open on the
    // tab, another extension) can't be shared.
    const targets = chrome.debugger.getTargets ? await chrome.debugger.getTargets().catch(() => []) : [];
    const t = (targets || []).find((x) => x.tabId === tabId && x.attached);
    if (t && t.extensionId !== chrome.runtime?.id) throw otherDebugger();
    await chrome.debugger.detach({ tabId }).catch(() => {});
    await chrome.debugger.attach({ tabId }, '1.3').catch((e2) => { throw /already attached/i.test(e2.message) ? otherDebugger() : e2; });
  });
  dbg.add(tabId);
  inflight.set(tabId, new Map());
  // Page events answer dialogs as they open; network events let actions wait for
  // the requests they started.
  await Promise.all(['Page.enable', 'Network.enable'].map((m) => chrome.debugger.sendCommand({ tabId }, m).catch(() => {})));
  await ensureBackgroundFocus(tabId);
}
// Commands that undo a half-done action (a held button or key), still sent after a stop.
const releases = new Set(['mouseReleased', 'keyUp', 'dragCancel', 'touchEnd', 'touchCancel']);
async function cdp(tabId, method, params = {}) {
  if (halted() && !releases.has(params.type) && method !== 'Input.setInterceptDrags' && params.enabled !== false) throw stoppedError();
  if (!dbg.has(tabId)) await attach(tabId);
  // Cleanup (a held button, drag interception) must still go out while a
  // dialog is open, or the page is left mid-drag; it is bounded instead.
  const cleanup = releases.has(params.type) || (method === 'Input.setInterceptDrags' && params.enabled === false);
  const send = () => (method === 'Page.handleJavaScriptDialog' || method === 'Page.enable' ? chrome.debugger.sendCommand({ tabId }, method, params)
    : cleanup && dialogs.has(tabId) ? within(chrome.debugger.sendCommand({ tabId }, method, params), 2000)
      : raceDialog(tabId, chrome.debugger.sendCommand({ tabId }, method, params)));
  try {
    return await send();
  } catch (e) {
    if (e.code === 'DIALOG_OPEN') throw e;
    // Detached behind our back (onDetach doesn't fire for our own detach calls): re-attach once.
    if (!/not attached/i.test(e.message)) throw e;
    dbg.delete(tabId);
    dbgFocus.delete(tabId);
    await attach(tabId);
    return send();
  }
}
// Attach before measuring where to click: the first attach shows Chrome's
// debugging bar, which shrinks the viewport under the coordinates.
async function ready(tabId) {
  if (dbg.has(tabId)) { await ensureBackgroundFocus(tabId); return; }
  const first = !dbg.size;
  await attach(tabId);
  if (first) await sleep(150);
}
async function detach(tabId) {
  const hadFocus = dbgFocus.delete(tabId);
  dbg.delete(tabId);
  inflight.delete(tabId);
  if (hadFocus) await chrome.debugger?.sendCommand({ tabId }, 'Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => {});
  await chrome.debugger?.detach({ tabId }).catch(() => {});
}
// A page call timed out. If a dialog opened before the debugger was listening,
// Page.enable reports it now: an alert is accepted, anything else is left open
// for the model. One that still can't be identified is dismissed (the safe
// answer for a confirm), never accepted.
// Without trusted input the debugger is attached only for this, then detached
// (unless a dialog is left open for the model to answer).
async function unblock(tabId) {
  const borrowed = CAN_DEBUG && !agent.trusted && !dbg.has(tabId);
  const alerts = alertsAccepted;
  try {
    await cdp(tabId, 'Page.enable');
    await sleep(80);
    if (dialogs.has(tabId)) throw dialogError(dialogs.get(tabId));
    // Page.enable reported an alert, which was accepted: the page is free.
    if (alertsAccepted !== alerts) return true;
    await cdp(tabId, 'Page.handleJavaScriptDialog', { accept: false });
    note('A page dialog was blocking the page — TuffAgent dismissed it.');
    return true;
  } catch (e) { if (e.code === 'DIALOG_OPEN') throw e; return alertsAccepted !== alerts; }
  finally { if (borrowed && !dialogs.has(tabId)) await detach(tabId); }
}

// ── Firefox: no DevTools protocol, so the same jobs are done other ways ──
// The page answers its own dialogs and reports them (content.js guard()), and
// webRequest tracks the XHR/fetch requests of tabs the agent works in. Each
// action's start is the cs() call that runs it.
const guarded = new Set();
const callAt = new Map();
const fxDialogs = new Map();
function watchTab(tabId) {
  guarded.add(tabId);
  callAt.set(tabId, performance.now());
  if (!inflight.has(tabId)) inflight.set(tabId, new Map());
}
if (!CAN_DEBUG) {
  const xhr = { urls: ['<all_urls>'], types: ['xmlhttprequest'] };
  chrome.webRequest?.onBeforeRequest.addListener((d) => {
    inflight.get(d.tabId)?.set(d.requestId, { at: performance.now(), key: String(d.url).split(/[?#]/)[0] });
  }, xhr);
  const end = (d) => inflight.get(d.tabId)?.delete(d.requestId);
  chrome.webRequest?.onCompleted.addListener(end, xhr);
  chrome.webRequest?.onErrorOccurred.addListener(end, xhr);
  // Every window has its own sidebar: only the one working this tab answers.
  chrome.runtime.onMessage.addListener((m, sender) => {
    const tabId = sender.tab?.id;
    if (!guarded.has(tabId)) return;
    if (m?.tuffDialog) {
      const d = m.tuffDialog;
      if (d.type === 'alert') note(`The page showed an alert: “${clip(d.message.trim(), 300)}” — TuffAgent accepted it.`);
      else {
        // Firefox can't hold a dialog open for later, so the page got "cancel".
        fxDialogs.set(tabId, d);
        note(`The page asked for a ${d.type}${d.message.trim() ? `: “${clip(d.message.trim(), 300)}”` : ''}. ${d.accepted ? 'TuffAgent accepted it, as dialog had allowed.' : 'TuffAgent answered cancel. To accept instead, call dialog with action "accept" (ask the user first if it confirms something irreversible), then repeat the action that opened it.'}`);
      }
    }
    else if (m?.tuffNet) return netQuiet(tabId, callAt.get(tabId) ?? 0);
  });
  chrome.tabs.onRemoved.addListener((id) => { guarded.delete(id); callAt.delete(id); inflight.delete(id); });
}

// After an action, wait for the XHR/fetch requests it started (search results,
// form posts) to finish, up to a cap. A request that outlives the cap (long
// poll, stream) is ignored from then on.
const NET_CAP = 3000;
// URL → time until which it is ignored. Per document (cleared when the tab
// navigates) and for a minute at most, so one slow search request doesn't turn
// off settling for that endpoint for the rest of the session.
const SLOW_URL_MS = 60000;
const slowUrls = new Map();
async function netQuiet(tabId, since) {
  const reqs = inflight.get(tabId);
  if (!reqs?.size) return false;
  const skip = slowUrls.get(tabId) || new Map();
  slowUrls.set(tabId, skip);
  const now = performance.now();
  for (const [id, r] of reqs) if (now - r.at > 60000) reqs.delete(id);
  for (const [k, until] of skip) if (until <= now) skip.delete(k);
  const pending = () => [...reqs.values()].filter((r) => r.at >= since && !skip.has(r.key));
  if (!pending().length) return false;
  const end = now + NET_CAP;
  while (performance.now() < end) {
    await sleep(40);
    if (!pending().length) return true;
  }
  for (const r of pending()) skip.set(r.key, performance.now() + SLOW_URL_MS);
  return true;
}

// What the page shows once it has reacted to an action: the DOM goes quiet,
// then the requests the action started finish, then the DOM goes quiet again.
// Returns the "New on screen" report.
async function settleAfter(tabId, t0, quiet = 80, cap = 700) {
  if (!inflight.has(tabId)) return (await cs(tabId, 'settle', quiet, cap)) || '';
  await cs(tabId, 'quiet', quiet, cap);
  if (await netQuiet(tabId, t0)) await cs(tabId, 'quiet', 60, cap);
  return (await cs(tabId, 'changeReport')) || '';
}
export async function detachAll() {
  await Promise.all([...dbg].map(detach));
  if (CAN_DEBUG) return;
  const ids = [...guarded];
  guarded.clear(); callAt.clear(); inflight.clear();
  await Promise.all(ids.map((tabId) => chrome.scripting.executeScript({
    target: { tabId }, func: () => window.__tuff?.unguard(),
  }).catch(() => {})));
}

const MAC = /Mac/i.test(navigator.userAgentData?.platform || navigator.platform);
// On macOS, DevTools key events don't run editing shortcuts unless named.
const MAC_CMD = { a: 'selectAll', c: 'copy', x: 'cut', v: 'paste', z: 'undo', backspace: 'deleteToBeginningOfLine',
  arrowleft: 'moveToBeginningOfLine', arrowright: 'moveToEndOfLine', arrowup: 'moveToBeginningOfDocument', arrowdown: 'moveToEndOfDocument' };
const MAC_CMD_SHIFT = { z: 'redo', arrowleft: 'moveToBeginningOfLineAndModifySelection', arrowright: 'moveToEndOfLineAndModifySelection',
  arrowup: 'moveToBeginningOfDocumentAndModifySelection', arrowdown: 'moveToEndOfDocumentAndModifySelection' };

async function cdpKeys(tabId, keys) {
  for (const k of globalThis.TuffKeys.parse(keys)) {
    if (k.text) { await cdp(tabId, 'Input.insertText', { text: k.text }); continue; }
    const mods = (k.alt ? 1 : 0) | (k.ctrl ? 2 : 0) | (k.meta ? 4 : 0) | (k.shift ? 8 : 0);
    const ch = k.key.length === 1;
    // A character with no key on a US layout (é, —, ²): insert it directly.
    if (ch && !k.keyCode && !(mods & 7)) { await cdp(tabId, 'Input.insertText', { text: k.key.repeat(k.n) }); continue; }
    // Ctrl/Meta/Alt + a character is a shortcut, not typing (Alt+a must not type "a").
    const text = mods & 6 || (mods & 1 && ch) ? undefined : k.key === 'Enter' ? '\r' : ch ? k.key : undefined;
    const cmd = MAC && k.meta && !k.ctrl && !k.alt && (k.shift ? MAC_CMD_SHIFT : MAC_CMD)[k.key.toLowerCase()];
    const base = { key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode, modifiers: mods };
    const down = { ...base, type: text ? 'keyDown' : 'rawKeyDown', text, unmodifiedText: text, ...(cmd ? { commands: [cmd] } : {}) };
    for (let i = 0; i < k.n; i++) {
      await cdp(tabId, 'Input.dispatchKeyEvent', down);
      await cdp(tabId, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
    }
  }
}

// Type like a person, one key event per character, for fields whose scripts
// listen to keydown/keyup (autocompletes, input masks, live validation). A
// character with no key on a US layout is inserted directly.
// Commands on one session run in order, so a few characters' events go out back
// to back and their replies are waited for together: one at a time, a
// 60-character string was 120 round trips.
const TYPE_BATCH = 6;
async function cdpType(tabId, text) {
  if (!dbg.has(tabId)) await ready(tabId);
  const chars = [...text];
  for (let i = 0; i < chars.length; i += TYPE_BATCH) {
    const sent = [];
    for (const ch of chars.slice(i, i + TYPE_BATCH)) {
      const k = globalThis.TuffKeys.charKey(ch);
      if (!k.keyCode) { sent.push(cdp(tabId, 'Input.insertText', { text: ch })); continue; }
      const base = { key: ch, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode, modifiers: k.shift ? 8 : 0 };
      sent.push(cdp(tabId, 'Input.dispatchKeyEvent', { ...base, type: 'keyDown', text: ch, unmodifiedText: ch }));
      sent.push(cdp(tabId, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' }));
    }
    await Promise.all(sent);
  }
}

const mouseMods = (s) => {
  const m = String(s || '').toLowerCase();
  return (/alt|option/.test(m) ? 1 : 0) | (/ctrl|control/.test(m) ? 2 : 0) | (/meta|cmd|command/.test(m) ? 4 : 0) | (/shift/.test(m) ? 8 : 0);
};
const mouseEv = (tabId, type, x, y, extra) => cdp(tabId, 'Input.dispatchMouseEvent', { type, x, y, button: 'none', ...extra });
async function cdpClick(tabId, x, y, clicks = 1, modifiers = 0) {
  await mouseEv(tabId, 'mouseMoved', x, y, { modifiers });
  for (let i = 1; i <= clicks; i++) {
    await mouseEv(tabId, 'mousePressed', x, y, { button: 'left', buttons: 1, clickCount: i, modifiers });
    await mouseEv(tabId, 'mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: i, modifiers });
  }
}
// Mouse drag with pauses so pointer-based sortables (dnd-kit, SortableJS) see
// real movement. A native HTML5 drag is intercepted and replayed as drag events,
// since CDP mouse moves alone never deliver dragover/drop. Returns 'dropped',
// 'refused' (HTML5 drag, target didn't accept) or null (plain mouse drag).
const GLIDE_WAIT_MAX = 60;
async function cdpDrag(tabId, p, modifiers = 0, hold = 0) {
  let data = null;
  const onEv = (src, method, params) => { if (src.tabId === tabId && method === 'Input.dragIntercepted') data = params.data; };
  const intercept = !p.surface || !!p.draggable;
  if (intercept) {
    chrome.debugger.onEvent.addListener(onEv);
    await cdp(tabId, 'Input.setInterceptDrags', { enabled: true }).catch(() => {});
  }
  let pressed = false, released = false, curX = p.x1, curY = p.y1;
  // The ghost cursor follows the real mouse: short linear hops, as long as the last step took.
  // Fire-and-forget so the page round trip never slows the drag itself.
  let hopAt = performance.now();
  const follow = (x, y) => {
    if (!agent.overlay) return;
    const now = performance.now();
    if (now - hopAt < 30) return; // at most ~30 cursor updates a second

    cs(tabId, 'cursorTo', x, y, Math.min(120, Math.max(16, now - hopAt))).catch(() => {});
    hopAt = now;
  };
  const dispatchMove = async (x, y, extra) => {
    follow(x, y);
    const pending = mouseEv(tabId, 'mouseMoved', x, y, extra);
    const slow = await Promise.race([pending.then(() => false), sleep(120).then(() => true)]);
    if (slow) await Promise.race([cdp(tabId, 'Page.captureScreenshot', { format: 'jpeg', quality: 1, optimizeForSpeed: true }).catch(() => {}), sleep(500)]);
    return pending;
  };
  try {
    // Land the cursor on the grab point before pressing.
    // The ghost cursor is cosmetic: start it gliding, but don't wait out the glide.
    const glide = agent.overlay ? await cs(tabId, 'cursorTo', p.x1, p.y1).catch(() => 0) : 0;
    if (glide) await sleep(Math.min(glide, GLIDE_WAIT_MAX));
    hopAt = performance.now();
    await dispatchMove(p.x1, p.y1, { modifiers });
    pressed = true;
    await mouseEv(tabId, 'mousePressed', p.x1, p.y1, { button: 'left', buttons: 1, clickCount: 1, modifiers });
    const holdMs = p.surface ? Math.min(Math.max(+hold || 0, 20), 3000) : Math.min(Math.max(+hold || 0, 40), 3000);
    await sleep(holdMs);
    // A small first move: pointer sortables (dnd-kit, react-beautiful-dnd) only
    // start dragging past an activation distance, and need a beat to pick up.
    const len = Math.hypot(p.x2 - p.x1, p.y2 - p.y1);
    if (len > 6) {
      curX = p.x1 + (p.x2 - p.x1) / len * 6; curY = p.y1 + (p.y2 - p.y1) / len * 6;
      await dispatchMove(curX, curY, { button: 'left', buttons: 1, clickCount: 1, modifiers });
      await sleep(p.surface ? 18 : 35);
    }
    const steps = len === 0 ? 0 : p.surface ? Math.max(6, Math.min(18, Math.round(len / 35))) : Math.max(8, Math.min(26, Math.round(len / 28)));
    const stepMs = p.surface ? 8 : 12;
    const at = (i) => [p.x1 + (p.x2 - p.x1) * i / steps, p.y1 + (p.y2 - p.y1) * i / steps];
    let i = 1;
    for (; i <= steps && !data; i++) {
      const [x, y] = at(i);
      if (len > 6 && Math.hypot(x - p.x1, y - p.y1) <= 6) continue;
      curX = x; curY = y;
      await dispatchMove(x, y, { button: 'left', buttons: 1, clickCount: 1, modifiers });
      await sleep(stepMs);
    }
    if (!data) {
      // Hover at the destination so the library settles on its drop position.
      if (curX !== p.x2 || curY !== p.y2) {
        curX = p.x2; curY = p.y2;
        await dispatchMove(p.x2, p.y2, { button: 'left', buttons: 1, clickCount: 1, modifiers });
      }
      await sleep(p.surface ? 35 : 90);
      await mouseEv(tabId, 'mouseReleased', p.x2, p.y2, { button: 'left', buttons: 0, clickCount: 1, modifiers });
      released = true;
      return null;
    }
    const drag = (type, x, y) => cdp(tabId, 'Input.dispatchDragEvent', { type, x, y, data, modifiers });
    await drag('dragEnter', curX, curY);
    for (; i <= steps; i++) { const [x, y] = at(i); curX = x; curY = y; follow(x, y); await drag('dragOver', x, y); await sleep(stepMs); }
    follow(p.x2, p.y2);
    await drag('dragOver', p.x2, p.y2);
    await sleep(50);
    let res = 'dropped';
    await drag('drop', p.x2, p.y2).catch(() => { res = 'refused'; });
    await mouseEv(tabId, 'mouseReleased', p.x2, p.y2, { button: 'left', buttons: 0, clickCount: 1, modifiers });
    released = true;
    return res;
  } finally {
    if (pressed && !released) {
      if (data) await cdp(tabId, 'Input.dispatchDragEvent', { type: 'dragCancel', x: curX, y: curY, data, modifiers }).catch(() => {});
      await mouseEv(tabId, 'mouseReleased', curX, curY, { button: 'left', buttons: 0, clickCount: 1, modifiers }).catch(() => {});
    }
    if (intercept) {
      chrome.debugger.onEvent.removeListener(onEv);
      await cdp(tabId, 'Input.setInterceptDrags', { enabled: false }).catch(() => {});
    }
  }
}

// Page JS through the DevTools protocol: no CSP / Trusted Types limits.
const SER = `(v) => {
  if (v === undefined) return 'undefined';
  if (typeof v === 'function') return String(v).slice(0, 500);
  if (v instanceof Node) return (v.outerHTML || v.textContent || String(v)).slice(0, 4000);
  try { const s = JSON.stringify(v, (k, x) => (x instanceof Node ? '<' + x.nodeName.toLowerCase() + '>' : x), 1); return s === undefined ? String(v) : s; }
  catch { return String(v); }
}`;
async function jsCdp(tabId, code, id) {
  const run = (body) => cdp(tabId, 'Runtime.evaluate', {
    expression: `(async () => { const ser = ${SER}; const sc = (${jsScope})(${JSON.stringify(id)});
      try { return ser(await Promise.race([(async (${JS_NAMES}) => ${body})(...sc.vals), sc.stopped])); } finally { sc.done(); } })()`,
    awaitPromise: true, returnByValue: true, userGesture: true,
  });
  return withFocus(tabId, async () => {
    let out = await run(`(${code}\n)`);
    if (out.exceptionDetails && /SyntaxError/.test(out.exceptionDetails.exception?.description || '')) out = await run(`{${code}\n}`);
    if (out.exceptionDetails) return { err: out.exceptionDetails.exception?.description || out.exceptionDetails.text };
    return { ok: out.result?.value ?? 'undefined' };
  });
}

// A run_js snippet gets its own timers, animation frames and fetch, so a stop
// can cancel everything it scheduled: its pending awaits then never resume.
// Runs in the page (stringified), so it must stay self-contained.
const JS_NAMES = ['setTimeout', 'setInterval', 'requestAnimationFrame', 'fetch'];
export function jsScope(id) {
  const g = globalThis, runs = (g.__tuffJs ||= new Map());
  const timers = new Set(), intervals = new Set(), frames = new Set(), ctls = new Set();
  let dead = false, onStop;
  const mark = { stopped: true };
  const stopped = new Promise((r) => { onStop = r; });
  const kill = () => {
    if (dead) return;
    dead = true;
    timers.forEach((t) => g.clearTimeout(t));
    intervals.forEach((t) => g.clearInterval(t));
    frames.forEach((t) => g.cancelAnimationFrame(t));
    ctls.forEach((c) => { try { c.abort(); } catch {} });
    runs.delete(id);
    onStop(mark);
  };
  runs.set(id, kill);
  const never = new Promise(() => {});
  const vals = [
    (fn, ms, ...a) => {
      if (dead) return 0;
      if (typeof fn !== 'function') return g.setTimeout(fn, ms, ...a);
      const t = g.setTimeout(() => { timers.delete(t); if (!dead) fn(...a); }, ms);
      timers.add(t);
      return t;
    },
    (fn, ms, ...a) => {
      if (dead) return 0;
      if (typeof fn !== 'function') return g.setInterval(fn, ms, ...a);
      const t = g.setInterval(() => { if (!dead) fn(...a); }, ms);
      intervals.add(t);
      return t;
    },
    (fn) => {
      if (dead) return 0;
      const t = g.requestAnimationFrame((ts) => { frames.delete(t); if (!dead) fn(ts); });
      frames.add(t);
      return t;
    },
    (input, init = {}) => {
      if (dead) return never;
      const c = new AbortController();
      const outer = init?.signal || (input instanceof Request ? input.signal : null);
      if (outer) { if (outer.aborted) c.abort(outer.reason); else outer.addEventListener('abort', () => c.abort(outer.reason), { once: true }); }
      ctls.add(c);
      return g.fetch(input, { ...init, signal: c.signal }).finally(() => ctls.delete(c));
    },
  ];
  // Finished on its own: forget it, but leave intervals it set on purpose running.
  const done = () => { runs.delete(id); timers.clear(); frames.clear(); ctls.clear(); };
  return { vals, stopped, mark, done };
}

// run_js calls in flight, so a stop can cancel them in the page.
const liveJs = new Map();
let jsSeq = 0;
async function killJs() {
  const runs = [...liveJs.values()];
  liveJs.clear();
  await Promise.all(runs.map(async ({ id, tabId, frameIds }) => {
    const kill = () => chrome.scripting.executeScript({
      target: frameIds ? { tabId, frameIds } : { tabId }, world: 'MAIN', args: [id],
      func: (id) => { globalThis.__tuffJs?.get(id)?.(); },
    });
    if (await within(kill(), 300).then(() => true, (e) => !e.late)) return;
    // The page didn't answer: the snippet is stuck in a synchronous loop. Interrupt it.
    if (!CAN_DEBUG) return;
    const had = dbg.has(tabId);
    try {
      if (!had) await chrome.debugger.attach({ tabId }, '1.3');
      await chrome.debugger.sendCommand({ tabId }, 'Runtime.terminateExecution');
    } catch {}
    await within(kill(), 2000).catch(() => {});
    if (!had) await chrome.debugger.detach({ tabId }).catch(() => {});
  }));
}

// Run with the page believing it has focus, as it would for a user. Without it
// navigator.clipboard and other focus-gated APIs fail ("Document is not
// focused") while the panel has focus, and the model clicks around the page to
// get focus, landing on whatever control is there.
async function withFocus(tabId, fn) {
  if (dbgFocus.has(tabId)) return fn();
  const on = await cdp(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: true }).then(() => true, () => false);
  try { return await fn(); }
  finally { if (on && !dbgFocus.has(tabId)) cdp(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => {}); }
}

// Real clipboard + ⌘V/Ctrl+V: a trusted paste for pages that ignore synthetic
// ones. Focus emulation lets the page write the clipboard while the panel has focus.
async function clipboardPaste(tabId, html, text) {
  if (!CAN_DEBUG) return clipboardPasteFirefox(tabId, html, text);
  return withFocus(tabId, async () => {
    const items = { 'text/plain': text, ...(html ? { 'text/html': html } : {}) };
    const out = await cdp(tabId, 'Runtime.evaluate', {
      expression: `navigator.clipboard.write([new ClipboardItem(Object.fromEntries(Object.entries(${JSON.stringify(items)}).map(([t, v]) => [t, new Blob([v], { type: t })])))]).then(() => 1)`,
      awaitPromise: true, returnByValue: true, userGesture: true,
    });
    if (out.exceptionDetails) throw new Error('Clipboard write failed: ' + (out.exceptionDetails.exception?.description || out.exceptionDetails.text));
    await cdpKeys(tabId, MAC ? 'Meta+v' : 'Control+v');
  });
}

// Firefox: write the clipboard from the panel, then paste with the page's own
// paste command, which the page sees as a real paste. Needs the optional
// clipboard permissions, asked for when a message is sent (sidepanel.js).
async function clipboardPasteFirefox(tabId, html, text) {
  if (!(await chrome.permissions.contains({ permissions: ['clipboardRead', 'clipboardWrite'] })))
    throw new Error('The page ignored the paste, and the clipboard fallback needs clipboard access. Ask the user to allow it (it is asked for when they send a message), or use type instead.');
  const items = { 'text/plain': new Blob([text], { type: 'text/plain' }), ...(html ? { 'text/html': new Blob([html], { type: 'text/html' }) } : {}) };
  await navigator.clipboard.write([new ClipboardItem(items)]).catch((e) => { throw new Error('Clipboard write failed: ' + e.message); });
  if (!(await cs(tabId, 'execPaste'))) throw new Error('The page refused the paste. Use type instead.');
}

// Paste text / markdown / HTML at the caret (or into a ref). Synthetic paste
// first (keeps the user's clipboard), then the real clipboard if the page ignored it.
async function pasteContent(id, a = {}) {
  const html = a.html != null ? String(a.html) : a.markdown != null ? mdToHtml(a.markdown) : null;
  const text = a.text != null ? String(a.text) : html ? htmlToText(html) : '';
  if (!text && !html) throw new Error('paste needs text, markdown or html');
  if (!a.clipboard) {
    const r = await cs(id, 'paste', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, selector: a.selector, html, text });
    if (!r) throw new Error('Page is navigating; try again.');
    if (!r.unhandled) return r.text;
  }
  await cs(id, 'keyPrep', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, editable: true });
  await clipboardPaste(id, html, text);
  return `Pasted ${html ? 'formatted ' : ''}text (${text.length} chars) through the clipboard` + ((await cs(id, 'settle', 80, 900)) || '');
}

// Text into a rich editor with trusted input only: make sure the caret is in
// it, clear it with select-all and Backspace, insert each line with
// Input.insertText, and break lines the way this editor expects (Shift+Enter in
// a chat composer, where Enter sends; Enter in a document).
async function typeRich(id, f, s, a) {
  if (!f.focused) {
    if (!f.own) throw new Error('The caret is not in an editor. Click into it first, or pass its ref. Nothing was typed.');
    const p = await cs(id, 'point', { ref: f.ref });
    if (p && !p.covered) await cdpClick(id, p.x, p.y);
    if (!(await cs(id, 'editorFocused'))) throw new Error(`${f.desc} did not take focus, so nothing was typed. Click into it, then type without a ref.`);
  }
  if (f.replace && f.cleared) {
    await cdpKeys(id, MAC ? 'Meta+a' : 'Control+a');
    await cdpKeys(id, 'Backspace');
  }
  const newline = f.composer ? 'Shift+Enter' : 'Enter';
  const parts = s.split('\n');
  for (let i = 0; i < parts.length; i++) {
    if (i) await cdpKeys(id, newline);
    if (parts[i]) await cdp(id, 'Input.insertText', { text: parts[i] });
  }
  // The editor should now show the last line typed (editors may restyle text,
  // so only its words are compared).
  const words = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // Only for a named editor: typing at the caret may go to a hidden input box
  // (Google Docs) whose text never shows there.
  const last = f.own ? words(parts.filter(Boolean).at(-1) || '') : '';
  const shown = last ? words((await cs(id, 'editorText')) || '') : '';
  const warn = last && !shown.includes(last) ? `\nWarning: the editor does not show the typed text afterwards (it shows “${clip(shown, 80)}”). Read it before going on.` : '';
  if (a.submit) await cdpKeys(id, 'Enter');
  return `Typed "${clip(s, 60)}" into ${f.desc}${parts.length > 1 ? ` (${parts.length} lines, ${newline} between them)` : ''}${a.submit ? ' and pressed Enter' : ''}${warn}`;
}

// Run a function in a tab's top frame (or given frames) and return its result.
async function page(tabId, func, args = [], world = 'ISOLATED', frameIds) {
  try {
    const [r] = await chrome.scripting.executeScript({ target: frameIds ? { tabId, frameIds } : { tabId }, func, args, world });
    return r?.result;
  } catch (e) { const f = friendly(e); if (f) throw f; return null; }
}

// ── Checklist: requirement tracking for long, multi-part tasks ──
let checklist = [];
const MARK = { todo: '○', done: '✓', failed: '✗' };
// "id: text", a bare string (numbered), or { id, text }.
function item(x, i) {
  if (typeof x !== 'string') return { id: String(x?.id ?? i + 1), text: String(x?.text ?? x?.id ?? '') };
  const m = x.match(/^\s*([\w.-]{1,24})\s*:\s*(.+)$/);
  return m ? { id: m[1], text: m[2] } : { id: String(i + 1), text: x };
}
function applyChecklist(a = {}) {
  if (Array.isArray(a.set)) checklist = a.set.map(item).map((x) => ({ ...x, status: 'todo', note: '' }));
  if (Array.isArray(a.add)) for (const x of a.add) checklist.push({ ...item(x, checklist.length), status: 'todo', note: '' });
  // A note is evidence for one item; on a bulk update it would be copied onto every row.
  const noteFor = (ids, status) => a.note && ((ids?.length === 1) || (status === 'failed' && !a.done?.length));
  const mark = (ids, status) => {
    const miss = [];
    // An id, the item's own text, or "id: text" all name an item.
    const find = (k) => {
      const s = String(k).trim(), low = s.toLowerCase();
      return checklist.find((x) => x.id === s)
        || checklist.find((x) => x.text.toLowerCase() === low)
        || checklist.find((x) => x.id === s.match(/^([\w.-]{1,24})\s*:/)?.[1]);
    };
    for (const id of ids || []) {
      const it = find(id);
      if (it) { it.status = status; if (noteFor(ids, status)) it.note = a.note; } else miss.push(id);
    }
    return miss;
  };
  return [...mark(a.done, 'done'), ...mark(a.failed, 'failed'), ...mark(a.todo, 'todo')];
}
function checklistText(miss = []) {
  const n = (st) => checklist.filter((x) => x.status === st).length;
  const head = `Checklist: ${n('done')}/${checklist.length} done${n('failed') ? `, ${n('failed')} failed` : ''}${n('todo') ? `, ${n('todo')} to do` : ''}`;
  const rows = checklist.map((x) => `${MARK[x.status]} ${x.id}: ${x.text}${x.note ? ` — ${x.note}` : ''}`);
  return [head, ...rows, ...(miss.length ? [`Unknown ids: ${miss.join(', ')}`] : [])].join('\n');
}
// Rebuild from a saved chat's checklist calls.
export function restoreChecklist(messages = []) {
  checklist = [];
  for (const m of messages) for (const tc of m.tool_calls || []) {
    if (tc.function?.name !== 'checklist') continue;
    try { applyChecklist(JSON.parse(tc.function.arguments || '{}')); } catch {}
  }
}

// Items not yet done or failed: the run isn't finished while there are any.
export const openChecklist = () => checklist.filter((x) => x.status === 'todo');

// ── Tool arguments as models really send them ──
// Weaker models emit near-JSON: a code fence, a double-encoded string, raw
// newlines inside strings, trailing commas, or no braces. null if nothing parses.
export function parseArgs(raw) {
  const s = String(raw ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  if (!s) return {};
  for (const t of [s, repairJson(s), repairJson(`{${s}}`)]) {
    try {
      let v = JSON.parse(t);
      if (typeof v === 'string') v = JSON.parse(v);
      if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch {}
  }
  return null;
}
function repairJson(s) {
  let out = '', str = false, esc = false;
  for (const ch of s) {
    if (str) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') str = false;
      else if (ch === '\n' || ch === '\r' || ch === '\t') { out += ch === '\n' ? '\\n' : ch === '\r' ? '\\r' : '\\t'; continue; }
    } else if (ch === '"') str = true;
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

// Names other agents use for these tools, which models trained on them reach for.
const ALIAS = {
  click_element: 'click', left_click: 'click', type_text: 'type', input_text: 'type', fill: 'type', fill_field: 'type',
  press_key: 'key', press: 'key', keypress: 'key', send_keys: 'key', go_to_url: 'navigate', goto: 'navigate', open_url: 'navigate',
  visit: 'navigate', new_tab: 'tab_open', open_tab: 'tab_open', switch_tab: 'tab_switch', close_tab: 'tab_close',
  extract_content: 'get_text', get_page_text: 'get_text', read_text: 'get_text', snapshot: 'read_page', get_page: 'read_page',
  page_snapshot: 'read_page', execute_js: 'run_js', evaluate: 'run_js', javascript: 'run_js', take_screenshot: 'screenshot',
  select_dropdown_option: 'select_option', scroll_page: 'scroll', go_back: 'navigate', scroll_down: 'scroll', scroll_up: 'scroll',
  create_file: 'output_file', write_file: 'output_file', save_file: 'output_file', export_file: 'output_file',
};
// "12", 12, "[e12]", "ref=e12" → "e12".
const normRef = (v) => {
  if (v == null || v === '') return v;
  const s = String(v).trim().replace(/^\[|\]$/g, '').replace(/^ref\s*[:=]\s*/i, '');
  return /^\d+$/.test(s) ? 'e' + s : s;
};
// Constrained decoders (Wafer, InferenceNet) fill every schema field, so the
// unused ones arrive as zero values: ref:"", to_target:"", x:0,y:0 next to a
// ref, to_dx:0, region:[0,0,0,0], points:[]. Taken at face value they click a
// corner or hide a real destination, so drop them before anything reads them.
const blank = (v) => v == null || (typeof v === 'string' && !v.trim());
const zero = (v) => v == null || v === '' || (Number.isFinite(+v) && +v === 0);
const COORD_KEYS = ['x', 'y', 'start_x', 'start_y', 'from_x', 'from_y', 'to_x', 'to_y', 'dx', 'dy', 'to_dx', 'to_dy', 'points', 'paths', 'region'];
function stripPlaceholders(name, a) {
  for (const k of ['ref', 'target', 'near', 'selector', 'to_ref', 'to_target', 'to_near', 'element', 'element_ref', 'ref_id', 'space', 'view', 'modifiers', 'where', 'to_position', 'save_as', 'description', 'mime_type']) {
    if (k in a && blank(a[k])) delete a[k];
  }
  for (const k of ['view_id', 'nth']) if (k in a && zero(a[k])) delete a[k];
  if ('region' in a && (blank(a.region) || (Array.isArray(a.region) && a.region.every(zero)))) delete a.region;
  for (const k of ['points', 'paths']) if (k in a && (a[k] == null || (Array.isArray(a[k]) && !a[k].length))) delete a[k];
  const dropPair = (x, y, when) => {
    if (!(x in a) && !(y in a)) return;
    if ((a[x] == null && a[y] == null) || (when && zero(a[x]) && zero(a[y]))) { delete a[x]; delete a[y]; }
  };
  // A start that is already named (or a burst) makes a 0,0 point a filler.
  const named = a.ref != null || a.target != null || a.selector != null || a.element != null || a.index != null;
  for (const [x, y] of [['x', 'y'], ['start_x', 'start_y'], ['from_x', 'from_y']]) dropPair(x, y, named || a.points != null || a.paths != null);
  const toNamed = a.to_ref != null || a.to_target != null;
  dropPair('to_x', 'to_y', toNamed);
  if (name === 'drag' || name === 'drag_paths') {
    const otherDest = toNamed || a.to_x != null || a.to_y != null;
    dropPair('to_dx', 'to_dy', otherDest);
    dropPair('dx', 'dy', otherDest);
  }
  // space only says how to read coordinates; with none left it is filler too.
  if (a.space != null && !COORD_KEYS.some((k) => a[k] != null)) delete a.space;
}
export function normalize(name, a) {
  a = a && typeof a === 'object' ? { ...a } : {};
  if (name === 'go_back') a.url = 'back';
  if (name === 'scroll_down' || name === 'scroll_up') a.direction ??= name.slice(7);
  name = ALIAS[name] || name;
  stripPlaceholders(name, a);
  if (name !== 'bookmarks' && name !== 'checklist' && name !== 'output_file') {
    a.ref ??= a.element ?? a.element_ref ?? a.ref_id ?? a.index;
    if (a.ref != null) a.ref = normRef(a.ref);
    if (a.to_ref != null) a.to_ref = normRef(a.to_ref);
  }
  if (name === 'drag' || name === 'drag_paths') {
    if (a.hold == null && a.hold_ms != null) a.hold = a.hold_ms;
    if (a.to_position == null && a.where != null) a.to_position = a.where;
    delete a.where;
    if (a.x == null && (a.start_x != null || a.from_x != null)) a.x = a.start_x ?? a.from_x;
    if (a.y == null && (a.start_y != null || a.from_y != null)) a.y = a.start_y ?? a.from_y;
    delete a.start_x; delete a.start_y; delete a.from_x; delete a.from_y;
    if (a.dx == null && a.to_dx != null) a.dx = a.to_dx;
    if (a.dy == null && a.to_dy != null) a.dy = a.to_dy;
    delete a.to_dx; delete a.to_dy;
    if (a.from && typeof a.from === 'object' && a.x == null && a.y == null) { a.x = a.from.x; a.y = a.from.y; delete a.from; }
    if (a.to && typeof a.to === 'object' && a.to_x == null && a.to_y == null) { a.to_x = a.to.x; a.to_y = a.to.y; delete a.to; }
    if (Array.isArray(a.paths)) {
      a.paths = a.paths.map((p) => (p && typeof p === 'object' && !Array.isArray(p)
        ? { ...p, ...(p.ref != null ? { ref: normRef(p.ref) } : {}), ...(p.to_ref != null ? { to_ref: normRef(p.to_ref) } : {}) }
        : p));
    }
  }
  if (name === 'scroll') {
    if (a.find == null && (a.text != null || a.query != null)) a.find = a.text ?? a.query;
    delete a.text; delete a.query;
  }
  if (name === 'screenshot') {
    if (a.save_as == null && a.filename != null && !blank(a.filename)) a.save_as = a.filename;
    for (const k of ['ref', 'target', 'selector']) {
      if (typeof a[k] === 'string' && !a[k].trim()) delete a[k];
    }
    if (a.ref == null && typeof a.target === 'string' && /^e\d+$/.test(a.target.trim())) {
      a.ref = a.target.trim();
      delete a.target;
    }
  }
  if (name === 'output_file') {
    a.filename ??= a.name ?? a.file ?? a.path;
    a.content ??= a.text ?? a.data ?? a.body;
    a.mime_type ??= a.mime ?? a.type;
  }
  if (name === 'type') a.text ??= a.value ?? a.content ?? a.input;
  if (name === 'navigate' || name === 'tab_open') a.url ??= a.href ?? a.link;
  if (name === 'key') a.keys ??= a.key ?? a.combo;
  if (name === 'tab_close' && a.tab_ids == null && a.tab_id != null) a.tab_ids = [a.tab_id];
  if (name === 'tab_close' && !Array.isArray(a.tab_ids) && a.tab_ids != null) a.tab_ids = [a.tab_ids];
  return [name, a];
}

// ── Helpers ──
// tab_id aims one call at another tab; it does not make that tab current
// (only tab_switch and tab_open do). Switching here sent the next untargeted
// paste and Enter to the wrong tab.
async function resolveTab(a = {}) {
  if (agent.lockedTabId != null) {
    const id = agent.lockedTabId;
    if (a.tab_id != null && +a.tab_id !== id) {
      throw new Error(`Single-tab mode is active: TuffAgent can only access its locked tab [${id}].`);
    }
    await chrome.tabs.get(id).catch(() => {
      throw new Error('The locked tab was closed. Pin another tab or switch to Full Access mode.');
    });
    agent.tabId = id;
    return id;
  }
  if (a.tab_id != null) {
    const id = +a.tab_id;
    await chrome.tabs.get(id).catch(() => { throw new Error(`No tab ${id}. Call tabs_list.`); });
    await bringUser(id);
    return id;
  }
  if (agent.tabId != null) {
    const ok = await chrome.tabs.get(agent.tabId).catch(() => null);
    if (ok) { await bringUser(agent.tabId); return agent.tabId; }
  }
  const [t] = await chrome.tabs.query({ active: true, windowId: agent.windowId ?? undefined });
  if (!t) throw new Error('No active tab.');
  agent.tabId = t.id;
  agent.shown ??= t.id;
  return t.id;
}

function toUrl(s) {
  s = String(s || '').trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return s;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(s)) return 'http://' + s;
  if (/^[^\s/]+\.[a-z]{2,}(:\d+)?([/?#]|$)/i.test(s)) return 'https://' + s;
  return 'https://www.google.com/search?q=' + encodeURIComponent(s);
}

// A new page's content and controls, once it has rendered (apps often draw
// after DOMContentLoaded), so the model can read and act without a read_page.
async function quickSnapshot(tabId, maxChars = 10000) {
  try {
    const s = await cs(tabId, 'snapshot', { mode: 'all', maxChars, wait: true });
    // A new page: always printed in full, and the base later views compare to.
    return s ? `\n\nPage now:\n${await deltaSnapshot(tabId, 'page:all', s, { full: true })}` : '';
  } catch (e) { return `\n\n(${e.message})`; }
}

// Wait until a tab the page opened has its document (DOMContentLoaded).
async function tabReady(tabId) {
  const n = nav.get(tabId);
  if (n?.pending) return waitNav(tabId);
  if (n) return;
  const t = await chrome.tabs.get(tabId).catch(() => null);
  if (t?.status === 'loading') await loaded(tabId);
}

// After an input action: if it opened a tab or kicked off a navigation, wait
// for the new document and hand back a fresh snapshot — saves the model a
// round trip, and keeps it from acting on a tab it has left.
async function afterAction(tabId, t0, text, state = null) {
  if (!navStartedSince(tabId, t0)) await sleep(0);
  const locked = agent.lockedTabId != null;
  // A tab with an opener is ours only if this tab opened it; one with no opener
  // (some window.open and noopener links) counts if it is in our window.
  const born = opened.filter((o) => o.at >= t0 && o.id !== tabId && (locked ? o.opener === tabId : (o.opener === tabId || (o.opener == null && o.windowId === agent.windowId))));
  if (born.length) {
    for (const o of born) opened.splice(opened.indexOf(o), 1);
    const o = born[born.length - 1];
    if (locked) {
      // Single-tab mode: never leave the locked tab or steal focus from the user.
      // Restore the user's foreground tab if Chrome activated the popup, close
      // the spawned tab, and navigate the locked tab to its URL instead.
      const t0Tab = await chrome.tabs.get(o.id).catch(() => null);
      if (t0Tab?.active) {
        const prev = activeByWin.get(t0Tab.windowId)?.prev;
        if (prev && prev !== o.id && prev !== tabId) chrome.tabs.update(prev, { active: true }).catch(() => {});
      }
      let nextUrl = t0Tab?.url || t0Tab?.pendingUrl || '';
      if (!/^https?:/i.test(nextUrl)) {
        await Promise.race([tabReady(o.id), sleep(1500)]);
        const t1Tab = await chrome.tabs.get(o.id).catch(() => null);
        nextUrl = t1Tab?.url || t1Tab?.pendingUrl || nextUrl;
      }
      await chrome.tabs.remove(o.id).catch(() => {});
      if (/^https?:/i.test(nextUrl)) {
        const wait = loaded(tabId);
        await chrome.tabs.update(tabId, { url: nextUrl });
        await wait;
        if (state) { state.navigated = true; state.tabId = tabId; }
        const now = await chrome.tabs.get(tabId).catch(() => null);
        return `${text}\nOpened link in this locked tab → ${now?.title || ''} — ${now?.url || nextUrl}` + (await quickSnapshot(tabId));
      }
      return `${text}\n(Blocked a popup/new tab in single-tab mode.)`;
    }
    if (state) state.newTab = o.id;
    await tabReady(o.id);
    const t = await chrome.tabs.get(o.id).catch(() => null);
    if (t) {
      if (!t.active) { if (state) state.backgroundTab = o.id; return `${text}\nOpened a background tab [${t.id}] ${t.title || ''} — ${t.url || t.pendingUrl || ''} (tab_switch to use it).`; }
      agent.tabId = t.id;
      agent.shown = t.id;
      if (state) state.tabId = t.id;
      return `${text}\nOpened a new tab [${t.id}] ${t.title || ''} — ${t.url || t.pendingUrl || ''} (now the current tab; the old one is [${tabId}]).` +
        (await quickSnapshot(t.id));
    }
  }
  if (!navStartedSince(tabId, t0)) {
    const spa = nav.get(tabId)?.spa;
    if (spa && spa.at >= t0 && state) state.navigated = true;
    return spa && spa.at >= t0 ? `${text}\nURL changed → ${spa.url}` : text;
  }
  if (state) { state.navigated = true; state.tabId = tabId; }
  await waitNav(tabId);
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  return `${text}\nPage navigated → ${tab?.title || ''} — ${tab?.url || ''}` + (await quickSnapshot(tabId));
}

// Canvas apps say what a click selected (a shape, the page background), so the
// model never fills or moves the wrong element.
async function selectionNote(tabId) {
  const t = await chrome.tabs.get(tabId).catch(() => null);
  const p = packsForUrl(t?.url).find((x) => x.selection);
  if (!p) return '';
  try { const s = await p.selection(API, tabId); return s ? `\n${s}` : ''; } catch { return ''; }
}

// ── Downloads ──
const bytes = (n) => (!(n > 0) ? '? bytes' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
const fmtDownload = (d) => `[${d.id}] ${String(d.filename || '').split(/[\\/]/).pop() || '(no file yet)'} — ${d.mime || 'unknown type'}, ${bytes(d.fileSize || d.totalBytes || d.bytesReceived)}, ${d.state}` +
  `${d.error ? ` (${d.error})` : ''}, started ${ago(Date.parse(d.startTime))}, from ${hostOf(d.finalUrl || d.url)}`;
const downloadsSince = (ms) => chrome.downloads.search({ startedAfter: new Date(ms).toISOString(), orderBy: ['-startTime'], limit: 20 });

function blobToDataURL(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
}

// ── Viewport captures and coordinate identity ──
const views = new ViewRegistry(8);
const DETAIL = {
  fast: { width: 640, quality: 50, encode: 0.5 },
  normal: { width: 1440, quality: 88, encode: 0.85 },
  high: { width: 2048, quality: 95, encode: 0.92 },
};

// ── Coordinate aids, on the model's copy of a capture only ──
// The point of the last coordinate click is ringed on the next capture, and a
// labelled grid (CSS viewport coordinates) is drawn when the page has few refs
// or a dominant canvas. The user's step shows the clean capture.
const lastClicks = new Map(); // tabId → { url, scroll, points: [{x, y}] }
// Per-tab state that would otherwise outlive a closed tab.
function forgetTab(id) {
  for (const m of [slowUrls, lastClicks, dialogs, fxDialogs]) m.delete(id);
  dialogWaiters.delete(id);
}
const cleanOf = new Map(); // model image → the clean one the user sees
export function noteClick(tabId, url, scroll, points) { lastClicks.set(tabId, { url, scroll, points: points.slice(0, 20) }); }
const GRID_REFS = 6;
function drawAids(ctx, { w, h, scale, origin, grid, points }) {
  ctx.save();
  if (grid) {
    const vw = w * scale.x, vh = h * scale.y;
    const step = vw > 1600 ? 200 : 100;
    ctx.lineWidth = 1;
    ctx.font = '600 11px ui-monospace, Menlo, monospace';
    ctx.textBaseline = 'top';
    const label = (t, x, y) => {
      const m = ctx.measureText(t).width;
      ctx.fillStyle = 'rgba(0, 0, 0, .72)'; ctx.fillRect(x, y, m + 6, 14);
      ctx.fillStyle = '#ffe14d'; ctx.fillText(t, x + 3, y + 1.5);
    };
    for (let x = step; x < vw; x += step) {
      const ix = Math.round((x - origin.x) / scale.x) + .5;
      ctx.strokeStyle = 'rgba(255, 225, 77, .38)'; ctx.beginPath(); ctx.moveTo(ix, 0); ctx.lineTo(ix, h); ctx.stroke();
      label(String(x), ix + 2, 2);
    }
    for (let y = step; y < vh; y += step) {
      const iy = Math.round((y - origin.y) / scale.y) + .5;
      ctx.strokeStyle = 'rgba(255, 225, 77, .38)'; ctx.beginPath(); ctx.moveTo(0, iy); ctx.lineTo(w, iy); ctx.stroke();
      label(String(y), 2, iy + 2);
    }
  }
  for (const p of points || []) {
    const ix = (p.x - origin.x) / scale.x, iy = (p.y - origin.y) / scale.y;
    if (ix < 0 || iy < 0 || ix > w || iy > h) continue;
    ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(255, 40, 80, .95)';
    ctx.beginPath(); ctx.arc(ix, iy, 9, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ix - 14, iy); ctx.lineTo(ix - 4, iy); ctx.moveTo(ix + 4, iy); ctx.lineTo(ix + 14, iy);
    ctx.moveTo(ix, iy - 14); ctx.lineTo(ix, iy - 4); ctx.moveTo(ix, iy + 4); ctx.lineTo(ix, iy + 14); ctx.stroke();
  }
  ctx.restore();
}

async function bitmap(url) {
  return createImageBitmap(await (await fetch(url)).blob());
}

export async function captureView(tabId, a = {}) {
  const id = tabId ?? await resolveTab(a);
  const detail = DETAIL[a.detail] ? a.detail : 'normal';
  const spec = DETAIL[detail];
  const saveSpec = a.save_as ? normalizeImageFilename(a.save_as) : null;
  const tab = await chrome.tabs.get(id);
  if (!tab.active && CAN_DEBUG) await ready(id);
  const prep = await cs(id, 'capturePrep', { labels: a.labels !== false });
  if (!prep) throw new Error('Page is navigating; no viewport capture was taken.');
  const vp = prep.vp;
  let crop = null;
  if (a.crop) {
    const x = Math.max(0, +a.crop.x || 0), y = Math.max(0, +a.crop.y || 0);
    const w = Math.min(+a.crop.w || 0, vp.w - x), h = Math.min(+a.crop.h || 0, vp.h - y);
    if (!(w > 0 && h > 0)) throw new Error('The requested surface is outside the capturable viewport.');
    crop = { x, y, w, h };
  }
  const rawFormat = saveSpec ? (saveSpec.format === 'jpeg' ? 'jpeg' : 'png') : 'jpeg';
  const rawQuality = saveSpec ? 95 : spec.quality;
  const capOpts = rawFormat === 'png' ? { format: 'png' } : { format: 'jpeg', quality: rawQuality };
  const cdpOpts = rawFormat === 'png' ? { format: 'png', fromSurface: true } : { format: 'jpeg', quality: rawQuality, fromSurface: true };
  let raw;
  const c0 = performance.now();
  try {
    if (!tab.active) {
      if (CAN_DEBUG) {
        const shot = await cdp(id, 'Page.captureScreenshot', cdpOpts);
        raw = `data:image/${rawFormat};base64,${shot.data}`;
      } else {
        if (typeof chrome.tabs.captureTab !== 'function') throw new Error('This browser cannot capture an inactive tab without changing focus.');
        raw = await chrome.tabs.captureTab(id, capOpts);
      }
    } else {
      try { raw = await chrome.tabs.captureVisibleTab(tab.windowId, capOpts); }
      catch (e) {
        if (!CAN_DEBUG) throw e;
        const shot = await cdp(id, 'Page.captureScreenshot', cdpOpts);
        raw = `data:image/${rawFormat};base64,${shot.data}`;
      }
    }
  } finally { await cs(id, 'captureDone').catch(() => {}); }
  const captureMs = performance.now() - c0;
  const e0 = performance.now();
  const bmp = await bitmap(raw);
  const origin = crop || { x: 0, y: 0, w: vp.w || bmp.width, h: vp.h || bmp.height };
  const rx = origin.x * bmp.width / vp.w, ry = origin.y * bmp.height / vp.h;
  const rw = origin.w * bmp.width / vp.w, rh = origin.h * bmp.height / vp.h;
  let outputFile = null;
  if (saveSpec) {
    let ow = Math.max(1, Math.round(rw)), oh = Math.max(1, Math.round(rh));
    const maxEdge = 4096;
    if (Math.max(ow, oh) > maxEdge) {
      const k = maxEdge / Math.max(ow, oh);
      ow = Math.max(1, Math.round(ow * k));
      oh = Math.max(1, Math.round(oh * k));
    }
    const outCanvas = new OffscreenCanvas(ow, oh);
    const outCtx = outCanvas.getContext('2d');
    outCtx.drawImage(bmp, rx, ry, rw, rh, 0, 0, ow, oh);
    const outBlob = await outCanvas.convertToBlob({ type: saveSpec.mime, ...(saveSpec.format === 'png' ? {} : { quality: 0.92 }) });
    const outDataUrl = await blobToDataURL(outBlob);
    const desc = a.description != null ? String(a.description).trim().slice(0, 200) : '';
    outputFile = {
      kind: 'image', name: saveSpec.name, mime: outBlob.type || saveSpec.mime,
      dataUrl: outDataUrl, bytes: outBlob.size, width: ow, height: oh,
      ...(desc ? { description: desc } : {}),
    };
  }
  const { w, h } = captureOutputSize(rw, rh, { originW: origin.w, specWidth: spec.width, detail, cropped: !!crop });
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (crop && w > rw * 1.5 && ctx) ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bmp, rx, ry, rw, rh, 0, 0, w, h);
  bmp.close();
  const clean = await blobToDataURL(await canvas.convertToBlob({ type: 'image/jpeg', quality: spec.encode }));
  const scale = { x: origin.w / w, y: origin.h / h };
  // Aids for the model: ring the last coordinate click on the next capture (same
  // page and scroll). Skip CSS grid lines — models misread tiny CSS edge labels
  // against scaled images, whereas space:"image" + view_id maps image pixels directly.
  // register:false (the expert's attachments) leaves the agent's views, click
  // rings and snapshot deltas exactly as they were.
  const register = a.register !== false;
  const last = register && !saveSpec ? lastClicks.get(id) : null;
  const url = prep.url || tab.url || '';
  const points = last && last.url === url && Math.abs((last.scroll?.x || 0) - prep.scroll.x) < 1 && Math.abs((last.scroll?.y || 0) - prep.scroll.y) < 1 ? last.points : [];
  if (last) lastClicks.delete(id);
  let image = clean;
  if (points.length) {
    drawAids(ctx, { w, h, scale, origin: { x: origin.x, y: origin.y }, grid: false, points });
    image = await blobToDataURL(await canvas.convertToBlob({ type: 'image/jpeg', quality: spec.encode }));
    cleanOf.set(image, clean);
    if (cleanOf.size > 8) cleanOf.delete(cleanOf.keys().next().value);
  }
  const encodeMs = performance.now() - e0;
  const info = { tabId: id, url, documentId: prep.documentId, layout: prep.layout,
    viewport: vp, scroll: prep.scroll, width: w, height: h, scale, origin: crop ? { x: origin.x, y: origin.y } : null };
  if (!register) return { image, view: info, metrics: { view_mode: detail, capture_ms: Math.round(captureMs), encode_ms: Math.round(encodeMs) }, ...(outputFile ? { outputFile } : {}) };
  const entry = views.add(info, clean);
  const cropText = crop ? ` Crop origin (${crop.x}, ${crop.y}), ${crop.w}×${crop.h} CSS pixels.` : '';
  const savedLead = outputFile ? `Saved screenshot "${outputFile.name}" (${outputFile.width}×${outputFile.height}, ${formatBytes(outputFile.bytes)}) — it will be presented to the user with a download button at the end of your reply.\n` : '';
  const head = `${a.initial ? 'Initial visual page context' : crop ? 'Area screenshot' : 'Screenshot'} of ${tab.title} — view_id ${entry.view_id}; ${w}×${h} image, ${vp.w}×${vp.h} CSS viewport, DPR ${vp.dpr}; scroll (${Math.round(prep.scroll.x)}, ${Math.round(prep.scroll.y)}).${cropText} ` +
    `Pass space:"image", view_id:${entry.view_id} to aim by pixel x/y directly on this image (no manual scaling).`;
  // Ring positions in this image's pixels, the unit the model aims in.
  const imgPt = (p) => `(${Math.round((p.x - origin.x) / scale.x)}, ${Math.round((p.y - origin.y) / scale.y)})`;
  const aids = points.length ? ` Red ring${points.length > 1 ? 's mark your last clicks' : ' marks your last click'} at image pixel ${points.slice(0, 4).map(imgPt).join(', ')}${points.length > 4 ? ', …' : ''}.` : '';
  return {
    // deltas:false when the legend won't reach the model (a refusal's fresh view), so
    // later legends never say "unchanged since" a view it didn't see.
    text: `${savedLead}${head}${aids}${prep.legend && a.deltas !== false ? `\nTagged elements:\n${await deltaSnapshot(id, 'legend', prep.legend, a.ordinal != null ? { ordinal: a.ordinal } : {})}` : ''}`,
    image, imageText: head, view: entry, view_id: entry.view_id,
    metrics: { view_mode: detail, view_id: entry.view_id, capture_ms: Math.round(captureMs), encode_ms: Math.round(encodeMs) },
    label: outputFile ? `Saved ${outputFile.name} (${outputFile.width}×${outputFile.height})` : `Captured view ${entry.view_id}`,
    ...(outputFile ? { outputFile, preview: outputFile.dataUrl } : {}),
  };
}

export async function initialView({ tabId, vision = true } = {}) {
  const id = tabId ?? await resolveTab();
  let detected = null;
  try { detected = await cs(id, 'autoView'); } catch {}
  if (vision && detected?.visual) {
    try {
      // Before any tool result (ordinal 0), not wherever the last run's final tool call left off.
      const shot = await captureView(id, { detail: 'normal', labels: true, initial: true, ordinal: 0 });
      return { ...shot, visual: true, text: `${shot.text}\nCanvas detection: ${detected.reason}. Use this supplied view instead of a discovery screenshot.` };
    } catch {}
  }
  try {
    const s = await cs(id, 'snapshot', { mode: 'all', maxChars: 10000, wait: true });
    // It sits in the user's message, which is never trimmed during the run.
    const shown = s ? await deltaSnapshot(id, 'page:all', s, { full: true, ordinal: Infinity }) : 'Page is still navigating.';
    return { visual: !!detected?.visual, text: `Initial page context (rendered text and controls):\n${shown}` };
  } catch (e) { return { visual: !!detected?.visual, text: `Initial page context unavailable: ${e.message}` }; }
}

async function pixelEvidence(before, after, regions) {
  if (!before?.image || !after?.image || !sameView(before, after) || before.width !== after.width || before.height !== after.height) return null;
  try {
    const [a, b] = await Promise.all([bitmap(before.image), bitmap(after.image)]);
    const w = Math.max(1, Math.min(after.width, 480));
    const h = Math.max(1, Math.round(after.height * (w / after.width)));
    const sx = w / after.width, sy = h / after.height;
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(a, 0, 0, w, h); const old = ctx.getImageData(0, 0, w, h).data;
    ctx.drawImage(b, 0, 0, w, h); const now = ctx.getImageData(0, 0, w, h).data;
    a.close(); b.close();
    let boxes = regions?.length ? regions.map((p) => ({
      x: Math.max(0, Math.floor((p.x - 64) / after.scale.x * sx)), y: Math.max(0, Math.floor((p.y - 64) / after.scale.y * sy)),
      w: Math.min(w, Math.ceil(128 / after.scale.x * sx)), h: Math.min(h, Math.ceil(128 / after.scale.y * sy)),
    })) : [{ x: 0, y: 0, w, h }];
    boxes = boxes.map((r) => ({ ...r, w: Math.min(r.w, w - r.x), h: Math.min(r.h, h - r.y) })).filter((r) => r.w > 0 && r.h > 0);
    let samples = 0, changed = 0, delta = 0;
    for (const r of boxes) {
      const stride = Math.max(1, Math.floor(Math.sqrt(r.w * r.h / 2048)));
      for (let y = r.y; y < r.y + r.h; y += stride) for (let x = r.x; x < r.x + r.w; x += stride) {
        const i = (y * w + x) * 4;
        const d = (Math.abs(old[i] - now[i]) + Math.abs(old[i + 1] - now[i + 1]) + Math.abs(old[i + 2] - now[i + 2])) / 3;
        samples++; delta += d; if (d > 18) changed++;
      }
    }
    if (!samples) return null;
    const mean = delta / samples, fraction = changed / samples;
    // Thin SVG/canvas strokes (e.g. connector lines) touch ~0.4–1.2% of a local box
    // with mean delta ~0.5–1.5, whereas real no-ops sit near 0.
    return { changed: fraction > 0.004 || (fraction > 0.0015 && mean > 0.45), mean_delta: +mean.toFixed(2), changed_fraction: +fraction.toFixed(4) };
  } catch { return null; }
}

async function finishView(id, a, { spatial = false, surface = false, baseline = null, regions = null, settleMs = 0 } = {}) {
  const mode = a.view || 'auto';
  if (mode === 'none') {
    const skipped = skippedView(regions || []);
    return { text: `\nscreenshotSkipped=true; pixel_changed=null${surface ? '; application outcome unknown without structural or visual evidence' : ''}`, metrics: { view_mode: mode, view_id: null, settle_ms: settleMs, pixel_changed: null }, skipped };
  }
  if (mode === 'compact' || (mode === 'auto' && !spatial)) return { text: '', metrics: { view_mode: mode, settle_ms: settleMs, pixel_changed: null } };
  const shot = await captureView(id, { detail: 'normal', labels: true });
  const pixel = await pixelEvidence(baseline, shot.view, regions);
  const diagnostic = pixel == null ? 'null (no compatible baseline)' : `${pixel.changed} (mean delta ${pixel.mean_delta}, changed fraction ${pixel.changed_fraction})`;
  const unchangedNote = pixel?.changed === false ? '\nNote: pixel_changed=false — visual surface did not change (may have hit a pan/zoom limit or missed target).' : '';
  return {
    text: `${unchangedNote}\n\nFresh view:\n${shot.text}\npixel_changed: ${diagnostic}. Pixels are diagnostic only, not proof of application success.`,
    image: shot.image, imageText: shot.imageText, view_id: shot.view_id,
    metrics: { ...shot.metrics, view_mode: mode, settle_ms: settleMs, pixel_changed: pixel?.changed ?? null },
    pixel,
  };
}

async function refuseWithView(id, e) {
  if (!['NO_VIEW', 'STALE_VIEW', 'AMBIGUOUS_VIEW'].includes(e.code)) throw e;
  try {
    const shot = await captureView(id, { detail: 'normal', labels: true, deltas: false });
    e.message += `\nFresh view ${shot.view_id} follows. Re-measure explicitly against this new view_id; no input was sent.`;
    e.image = shot.image; e.imageText = shot.imageText; e.metrics = shot.metrics;
  } catch {}
  throw e;
}

async function prepareCoordinates(id, a) {
  const options = validateViewArgs(a);
  const hasPoint = a.x != null || a.y != null;
  if (options.space === 'image' && !hasPoint) throw visualError('INVALID_ARGUMENT', 'space:"image" requires coordinate input.');
  if (!hasPoint && options.view_id == null) return { a, options, baseline: views.latest(id, null, { full: true }), view: null };
  try {
    const meta = await cs(id, 'viewMeta');
    const view = coordinateView(views, { tabId: id, view_id: options.view_id, space: options.space, meta });
    const mapped = hasPoint ? { ...a, ...mapPoint(a, view, options.space, meta) } : { ...a };
    // Measured on a screenshot: click exactly there, never snapped to a nearby control.
    if (hasPoint && options.space === 'image') mapped.exact = true;
    return { a: mapped, options, meta, view, baseline: view && !view.origin ? view : views.latest(id, meta, { full: true }) };
  } catch (e) { return refuseWithView(id, e); }
}

async function prepareDrag(id, a) {
  const options = validateViewArgs(a);
  const hasToEl = !!(a.to_ref || a.to_target);
  if (hasToEl && (a.to_x == null || a.to_y == null)) { a = { ...a }; delete a.to_x; delete a.to_y; }
  const from = a.x != null || a.y != null, to = !hasToEl && (a.to_x != null || a.to_y != null), offset = a.dx != null || a.dy != null;
  if (options.space === 'image' && !from && !to && !offset) throw visualError('INVALID_ARGUMENT', 'space:"image" requires a coordinate endpoint or offset.');
  const measured = from || to || (offset && options.space === 'image');
  if (!measured && options.view_id == null) return { a, options, baseline: views.latest(id, null, { full: true }), view: null };
  try {
    const meta = await cs(id, 'viewMeta');
    const view = coordinateView(views, { tabId: id, view_id: options.view_id, space: options.space, meta });
    const mapped = { ...a };
    if (from) Object.assign(mapped, mapPoint(a, view, options.space, meta));
    if (to) {
      const p = mapPoint({ x: a.to_x, y: a.to_y }, view, options.space, meta);
      mapped.to_x = p.x; mapped.to_y = p.y;
    }
    if (options.space === 'image' && (a.dx != null || a.dy != null)) {
      if (!view) throw visualError('NO_VIEW', 'Image-space drag offsets need a retained view.');
      if (a.dx != null) mapped.dx = Math.round(+a.dx * view.scale.x * 10) / 10;
      if (a.dy != null) mapped.dy = Math.round(+a.dy * view.scale.y * 10) / 10;
    }
    return { a: mapped, options, meta, view, baseline: view && !view.origin ? view : views.latest(id, meta, { full: true }) };
  } catch (e) { return refuseWithView(id, e); }
}

function inputBasis(prepared) {
  const v = prepared.view;
  return v ? `\nInput view_id ${v.view_id}; image-to-CSS scale (${v.scale.x.toFixed(4)}, ${v.scale.y.toFixed(4)}).` : '';
}

async function clickBurst(id, a, burst, t0) {
  const tab = await chrome.tabs.get(id);
  if (packsForUrl(tab.url).some((p) => p.id === 'gdocs' || p.id === 'canva')) throw visualError('UNSUPPORTED_BURST', 'Semantic document/design editors require their dedicated tools; no input was sent.');
  if (agent.trusted) await ready(id);
  let meta, view, points;
  try {
    meta = await cs(id, 'viewMeta');
    view = coordinateView(views, { tabId: id, view_id: burst.view_id, space: burst.space, meta });
    points = burst.points.map((p) => mapPoint(p, view, burst.space, meta));
  } catch (e) { return refuseWithView(id, e); }
  const checked = await cs(id, 'burstPoints', { points });
  if (!checked) throw new Error('Page is navigating; no burst input was sent.');
  const baseline = view && !view.origin ? view : views.latest(id, meta, { full: true });
  const clicks = Math.max(1, Math.min(3, +a.clicks || 1));
  let settleMs;
  if (agent.trusted) {
    for (let i = 0; i < checked.length; i++) {
      const p = checked[i];
      await cdpClick(id, p.x, p.y, clicks, mouseMods(a.modifiers));
      if (i < checked.length - 1 && navStartedSince(id, t0)) throw new Error(`Click burst stopped after ${i + 1} of ${checked.length} because the page navigated; the rest were not sent and no completed click was retried.`);
    }
    settleMs = await cs(id, 'paintSettle', burst.settle_ms);
  } else {
    const r = await cs(id, 'clickBurst', { points: checked, clicks, modifiers: a.modifiers, settle_ms: burst.settle_ms, validated: true });
    settleMs = r.settleMs;
  }
  noteClick(id, meta?.url, meta?.scroll, checked);
  const state = { tabId: id };
  let text = await afterAction(id, t0, `Clicked ${checked.length} independent canvas point${checked.length === 1 ? '' : 's'} in one burst (input basis ${burst.space}).`, state) + inputBasis({ view });
  const finalId = state.tabId || id;
  const out = await finishView(finalId, { ...a, view: burst.view }, { spatial: true, surface: true, baseline, regions: checked, settleMs });
  const pixel = out.pixel?.changed ?? null;
  text += `\nBurst points (pixel outcome is for the whole burst, not individual clicks):\n${checked.map((p) => `  (${p.x}, ${p.y}) — pixel_changed=${pixel}`).join('\n')}`;
  return { text: text + out.text, image: out.image, imageText: out.imageText, metrics: { ...out.metrics, input_view_id: view?.view_id ?? null, input_scale: view?.scale || null }, label: `Clicked ${checked.length} canvas points` };
}

async function repeatedClick(id, a, repeat, prepared, t0) {
  let text, settleMs = 0;
  if (agent.trusted) {
    const p = await cs(id, 'point', a);
    if (!p) throw new Error('Page is navigating; no repeated click was sent.');
    if (p.surface) throw new Error('repeat is only for ordinary DOM controls; use measured surface actions instead.');
    if (p.popup || p.covered) throw new Error('repeat needs one uncovered control with no open popup; use a single click first.');
    for (let i = 0; i < repeat; i++) {
      if (i) await sleep(35);
      try {
        const q = i ? await cs(id, 'point', a) : p;
        if (!q || q.surface || q.popup || q.covered) throw new Error('The control moved, became covered, or is no longer an ordinary DOM target.');
        await cdpClick(id, q.x, q.y, 1, mouseMods(a.modifiers));
      } catch (e) { throw new Error(`Repeated click stopped after ${i} of ${repeat} completed; the current click may have received input and was not retried. ${e.message}`); }
      if (navStartedSince(id, t0)) throw new Error(`Repeated click stopped after ${i + 1} of ${repeat} because navigation started; no completed click was retried.`);
    }
    const q0 = performance.now();
    const diff = await settleAfter(id, t0);
    settleMs = Math.round(performance.now() - q0);
    text = `Clicked ${p.desc} ${repeat} times` + diff;
  } else {
    const r = await cs(id, 'clickRepeat', { ...a, repeat });
    text = r.text; settleMs = r.settleMs;
  }
  const state = { tabId: id };
  text = await afterAction(id, t0, text, state);
  const out = await finishView(state.tabId || id, a, { spatial: false, surface: false, baseline: prepared.baseline, settleMs });
  return { text: text + inputBasis(prepared) + out.text, image: out.image, imageText: out.imageText, metrics: out.metrics, label: firstLine(text) };
}

async function dragPathBurst(id, a, burst, t0) {
  const tab = await chrome.tabs.get(id);
  if (packsForUrl(tab.url).some((p) => p.id === 'gdocs' || p.id === 'canva')) throw visualError('UNSUPPORTED_BURST', 'Semantic document/design editors require their dedicated tools; no input was sent.');
  if (agent.trusted) await ready(id);
  let meta, view, paths;
  try {
    meta = await cs(id, 'viewMeta');
    const usesCoords = burst.paths.some((p) => p.x != null || p.to_x != null);
    view = usesCoords || burst.view_id != null || burst.space === 'image'
      ? coordinateView(views, { tabId: id, view_id: burst.view_id, space: burst.space, meta })
      : views.latest(id, meta);
    paths = burst.paths.map((p) => {
      const out = {};
      if (p.ref != null) out.ref = p.ref;
      else { const from = mapPoint(p, view, burst.space, meta); out.x = from.x; out.y = from.y; }
      if (p.to_ref != null) out.to_ref = p.to_ref;
      else { const to = mapPoint({ x: p.to_x, y: p.to_y }, view, burst.space, meta); out.to_x = to.x; out.to_y = to.y; }
      return out;
    });
  } catch (e) { return refuseWithView(id, e); }
  const checked = await cs(id, 'dragBurstPoints', { paths });
  if (!checked) throw new Error('Page is navigating; no drag-path input was sent.');
  const baseline = view && !view.origin ? view : views.latest(id, meta, { full: true }), texts = [];
  let settleMs = 0;
  if (agent.trusted) {
    for (let i = 0; i < checked.length; i++) {
      const p = checked[i];
      try {
        const before = i ? await cs(id, 'surfaceState', p.x1, p.y1) : p.vectorBefore;
        await cdpDrag(id, p, mouseMods(a.modifiers), a.hold);
        texts.push(`Dragged ${p.desc}${await cs(id, 'surfaceDone', before, p.x1, p.y1) || ''}`);
      } catch (e) { throw new Error(`Drag burst stopped after ${i} of ${checked.length} completed; the current path may have received input and was not retried. ${e.message}`); }
      if (navStartedSince(id, t0)) throw new Error(`Drag burst stopped after ${i + 1} of ${checked.length} because navigation started; no completed path was retried.`);
    }
    settleMs = await cs(id, 'paintSettle', burst.settle_ms);
  } else {
    const r = await cs(id, 'dragBurst', { paths: checked, hold: a.hold, modifiers: a.modifiers, settle_ms: burst.settle_ms, validated: true });
    texts.push(...r.texts); settleMs = r.settleMs;
  }
  const state = { tabId: id };
  let text = await afterAction(id, t0, `Executed ${checked.length} independent surface drag path${checked.length === 1 ? '' : 's'} in one burst.\n${texts.join('\n')}`, state) + inputBasis({ view });
  const regions = checked.flatMap((p) => [{ x: p.x1, y: p.y1 }, { x: p.x2, y: p.y2 }]);
  const out = await finishView(state.tabId || id, { ...a, view: burst.view }, { spatial: true, surface: true, baseline, regions, settleMs });
  const pixel = out.pixel?.changed ?? null;
  text += `\nWhole-burst pixel_changed=${pixel}; this is diagnostic and not proof of individual connections.`;
  return { text: text + out.text, image: out.image, imageText: out.imageText,
    metrics: { ...out.metrics, input_view_id: view?.view_id ?? null, input_scale: view?.scale || null }, label: `Dragged ${checked.length} surface paths` };
}

function fmtTab(t, cur) {
  const flags = [t.id === cur ? 'current' : '', t.active ? 'active' : '', t.pinned ? 'pinned' : '', t.audible ? 'audible' : '', t.groupId > 0 ? `group:${t.groupId}` : '']
    .filter(Boolean).join(',');
  return `[${t.id}]${flags ? ` (${flags})` : ''} ${clip(t.title || '', 70)} — ${clip(t.url || t.pendingUrl || '', 90)}`;
}

const ago = (ms) => {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return Math.max(0, Math.round(s)) + 's ago';
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  return Math.round(s / 86400) + 'd ago';
};

// ── Tool schema (kept terse: every token here is latency) ──
// One batch step: the union of the batchable tools' arguments.
// Key names respect alphabetical order (`action` first, `to_dx`/`to_dy` and `text`
// after `ref`/`target`) so providers whose constrained-decoding grammar enforces
// strict sorted property order never drop or mangle later fields.
const BATCH_STEP = {
  action: { type: 'string', enum: BATCH_TOOLS },
  ref: { type: 'string' }, target: { type: 'string' }, near: { type: 'string' }, nth: { type: 'integer' }, selector: { type: 'string' },
  value: { type: 'string', description: 'select_option' }, text: { type: 'string', description: 'type; wait; scroll to text' },
  clear: { type: 'boolean' }, submit: { type: 'boolean' }, keys: { type: 'string', description: 'key' },
  to_ref: { type: 'string' }, to_target: { type: 'string' }, to_near: { type: 'string' },
  where: { type: 'string', enum: ['center', 'top', 'bottom', 'left', 'right'] }, to_dx: { type: 'number' }, to_dy: { type: 'number' },
  direction: { type: 'string', enum: ['down', 'up', 'top', 'bottom', 'left', 'right'] }, amount: { type: 'integer' },
  repeat: { type: 'integer' }, clicks: { type: 'integer' }, modifiers: { type: 'string' },
  ms: { type: 'integer' }, timeout_ms: { type: 'integer' }, gone: { type: 'boolean' }, reason: { type: 'string' },
};
const ref = { type: 'string', description: 'Ref e.g. "e12"' };
const tabId = { type: 'integer', description: 'Other tab id (omit for current)' };
// Every element tool can aim by label instead of ref.
const target = { type: 'string', description: 'Visible label instead of ref' };
const near = { type: 'string', description: 'With target: text in same row/card' };
const nth = { type: 'integer', description: 'With target: 1-based match index' };
const aimBy = { ref, target, near, nth };
const spatialView = {
  space: { type: 'string', enum: ['css', 'image'], description: 'css or image (default image when view_id is set)' },
  view_id: { type: 'integer', description: 'Measured screenshot view_id' },
  view: { type: 'string', enum: ['auto', 'full', 'compact', 'none'], description: 'Post-action view (default auto; "full" after canvas buttons)' },
};
const fn = (name, description, properties = {}, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

export const TOOLS = [
  fn('tabs_list', 'List open tabs across windows with ids, titles, URLs.'),
  fn('tab_open', 'Open a new tab. Returns its id and a snapshot of the page.', {
    url: { type: 'string', description: 'URL or search terms' },
    active: { type: 'boolean', description: 'Focus it and make it the current tab (default true)' },
  }, ['url']),
  fn('tab_switch', 'Focus a tab and make it the current tab.', { tab_id: tabId }, ['tab_id']),
  fn('tab_close', 'Close tabs.', { tab_ids: { type: 'array', items: { type: 'integer' } } }, ['tab_ids']),
  fn('tab_group', 'Group tabs (or ungroup with ungroup=true).', {
    tab_ids: { type: 'array', items: { type: 'integer' } },
    title: { type: 'string' },
    color: { type: 'string', enum: ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'] },
    collapsed: { type: 'boolean' },
    ungroup: { type: 'boolean' },
  }, ['tab_ids']),
  fn('navigate', 'Navigate the current tab. Returns a snapshot of the new page (text and controls).', {
    url: { type: 'string', description: 'URL, search terms, or "back" / "forward" / "reload"' },
    tab_id: tabId,
  }, ['url']),
  fn('read_page', 'Snapshot of the page in reading order: text, headings, table rows, and interactive elements with refs. Long pages keep what is on screen first. "·off" = outside viewport.', {
    mode: { type: 'string', enum: ['all', 'interactive'], description: 'all (default): text and controls; interactive: controls only' },
    viewport_only: { type: 'boolean' },
    tab_id: tabId,
  }),
  fn('get_text', 'Plain text of the page (reading/summarizing). With query: only the lines that mention it, with context — fastest way to find a fact on a long page.', {
    query: { type: 'string', description: 'Words to look for; all terms must match one line by default' },
    any: { type: 'boolean', description: 'Explicitly allow partial-term matches when no line contains every term' },
    selector: { type: 'string', description: 'Limit to an element' },
    max_chars: { type: 'integer' },
    tab_id: tabId,
  }),
  fn('find', 'Find elements by visible text/label. Returns refs. Query with the label words themselves ("Playfair Display"), not a description.', { query: { type: 'string' }, tab_id: tabId }, ['query']),
  fn('click', 'Click by ref, visible label (target plus near/nth), selector, or viewport x/y. image-space coordinates require view_id. Canvas clicks return a fresh view; pass view:"full" on DOM buttons that update a canvas (e.g. zoom). For 1–20 independent canvas points, use click_points.', {
    ...aimBy, selector: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' },
    ...spatialView, settle_ms: { type: 'integer', minimum: 0, maximum: 400, description: 'Optional canvas delay; omit for fast two-frame paint settle' },
    repeat: { type: 'integer', minimum: 2, maximum: 20, description: 'Repeat one uncovered ordinary DOM control with one shared settle (e.g. zoom out); not for coordinates/canvas' },
    clicks: { type: 'integer', description: '2 = double-click, 3 = triple-click (selects a paragraph)' },
    modifiers: { type: 'string', description: 'Held keys, e.g. "shift" to extend a selection, "meta" to open a link in a background tab' }, tab_id: tabId,
  }),
  fn('batch', `Run 2–${BATCH_MAX} actions in order in ONE call, with one result at the end. Use it whenever the next steps aim at controls already in the latest view: fill fields + Submit, pick a start and end date + guests + Submit, toggle settings + Save, move several list items. Each action is {action, ...that tool's usual args}; actions: ${BATCH_TOOLS.join(', ')} (DOM refs/labels only — never canvas/SVG coordinate drags or clicks). Every ref is checked before anything runs. Stops at the first failure and says how many ran (those stay done); also stops if the page navigates or a dialog opens. Leave out anything whose target only appears after an earlier step (a menu item, a dialog's buttons, the next page).`, {
    actions: { type: 'array', minItems: 1, maxItems: BATCH_MAX, description: 'e.g. [{"action":"select_option","ref":"e80","value":"Daily"},{"action":"click","ref":"e81"},{"action":"click","target":"Save changes"}]',
      // Every valid argument is declared and additionalProperties is false so
      // providers with strict-order constrained decoding stay on real schema keys.
      items: { type: 'object', additionalProperties: false, required: ['action'], properties: BATCH_STEP } },
    tab_id: tabId,
  }, ['actions']),
  fn('click_points', 'Click 1–20 independent known canvas points in one burst (one validation, settle, and final view). Never use for dependent actions or semantic editors.', {
    points: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] } },
    ...spatialView, settle_ms: { type: 'integer', minimum: 0, maximum: 400 }, clicks: { type: 'integer' }, modifiers: { type: 'string' }, tab_id: tabId,
  }, ['points']),
  fn('type', 'Type text in one go. Into a field (ref or target), replacing its text unless clear=false; without one, at the current caret/focus without clearing (rich editors like Google Docs — click into them first). Date/time inputs take their value format (2025-03-14, 13:30); a <select> picks the matching option.', {
    ...aimBy, selector: { type: 'string' }, text: { type: 'string' },
    clear: { type: 'boolean' }, submit: { type: 'boolean', description: 'Press Enter after' }, tab_id: tabId,
  }, ['text']),
  fn('key', 'Press keys on the focused element (or ref/target first). Space-separated combos; "*N" repeats, e.g. "Enter", "Meta+a Backspace", "Shift+ArrowRight*5", "ArrowDown*3 Enter". Use type for text.', {
    keys: { type: 'string' }, ...aimBy, tab_id: tabId,
  }, ['keys']),
  fn('paste', 'Paste text, markdown or HTML at the caret (or into ref/target) in one step, keeping formatting: headings, lists, links, bold, tables (markdown "||" merges a cell into the previous one), images by URL. Best way to put long or formatted text into rich editors.', {
    markdown: { type: 'string' }, html: { type: 'string' }, text: { type: 'string', description: 'Plain text' }, ...aimBy,
    clipboard: { type: 'boolean', description: 'Force the real clipboard + paste shortcut' }, tab_id: tabId,
  }),
  fn('menu', 'Click through a menu path by visible labels in one call, e.g. ["Format","Paragraph styles","Title"]. Opens menus and submenus in order; returns what is on screen after the last click.', {
    path: { type: 'array', items: { type: 'string' } }, tab_id: tabId,
  }, ['path']),
  fn('drag', 'Drag from a required start (ref/target, or start_x/start_y) to a destination (to_ref/to_target, to_x/to_y, or to_dx/to_dy for sliders, resizing, panning). Coordinate drags cannot go in batch — call drag directly (pass view:"none" on intermediate drags when all endpoints are known). Sortable results include the full order.', {
    ...aimBy, start_x: { type: 'number', description: 'Start x coordinate' }, start_y: { type: 'number', description: 'Start y coordinate' },
    to_ref: { type: 'string' }, to_target: { type: 'string', description: 'Destination\'s visible label (a column title, list item, drop zone)' },
    to_near: { type: 'string', description: 'With to_target: the match nearest this text' },
    to_x: { type: 'number' }, to_y: { type: 'number' },
    to_dx: { type: 'number', description: 'Horizontal drag offset in px' }, to_dy: { type: 'number', description: 'Vertical drag offset in px' }, ...spatialView,
    settle_ms: { type: 'integer', minimum: 0, maximum: 400 },
    where: { type: 'string', enum: ['center', 'top', 'bottom', 'left', 'right'], description: 'Where on the destination to drop (default center). top/bottom drops before/after an item in a list.' },
    hold: { type: 'integer', description: 'Ms to hold the press before moving, for long-press-to-drag UIs' },
    modifiers: { type: 'string' }, tab_id: tabId,
  }),
  fn('drag_paths', 'Execute 1–20 independent surface drag strokes in one burst (e.g. wiring all flowchart connectors at once). Validates every endpoint before one shared settle and final view. Each path is {x,y,to_x,to_y} or {ref,to_ref}/{ref,to_x,to_y}.', {
    paths: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, to_x: { type: 'number' }, to_y: { type: 'number' }, ref: { type: 'string' }, to_ref: { type: 'string' } } } },
    ...spatialView, settle_ms: { type: 'integer', minimum: 0, maximum: 400 }, hold: { type: 'integer' }, modifiers: { type: 'string' }, tab_id: tabId,
  }, ['paths']),
  fn('reorder', 'Reorder one visible sortable list with sequential drags. Pass every direct child ref in the desired final order. Validates the complete plan first, stops on failure, and returns the actual full order.', {
    order: { type: 'array', minItems: 2, maxItems: 20, items: { type: 'string' } }, tab_id: tabId,
  }, ['order']),
  fn('scroll', 'Scroll the page or a scrollable container; pass text:"..." to scan a long or virtualized list/feed until that text appears and return its visible controls with refs. x/y set the wheel centre in CSS coordinates. Spatial views include a fresh screenshot.', {
    direction: { type: 'string', enum: ['down', 'up', 'top', 'bottom', 'left', 'right'] },
    amount: { type: 'integer', description: 'Pixels (default ~1 screen)' },
    text: { type: 'string', description: 'Scroll through the page or scrollable container until this text appears (fast for virtualized lists/feeds)' },
    x: { type: 'number' }, y: { type: 'number' },
    ...aimBy, ...spatialView, settle_ms: { type: 'integer', minimum: 0, maximum: 400 }, tab_id: tabId,
  }),
  fn('hover', 'Hover an element (menus, tooltips).', { ...aimBy, x: { type: 'number' }, y: { type: 'number' }, tab_id: tabId }),
  fn('select_option', 'Choose an option in a native <select> (ref/target is the select or its label).', { ...aimBy, value: { type: 'string', description: 'Option value or label' }, tab_id: tabId }, ['value']),
  fn('screenshot', 'Capture the viewport or a zoomed-in area screenshot (without modifying the page). Pass region:[x,y,w,h] (CSS viewport box, or image pixels with view_id) or ref/target/selector to crop cleanly into a region, chart, or element. Pass save_as:"name.png" to save a clean full-resolution screenshot (no ref labels) and present it to the user with a download button at the end of your reply. detail fast = 640px/JPEG-50 for checks, normal = 1440px for aiming (default), high = up to 2048px for tiny details. Do not repeat after an action that returned a full view.', {
    description: { type: 'string', description: 'With save_as: optional short caption shown on the screenshot card' },
    detail: { type: 'string', enum: ['fast', 'normal', 'high'] },
    labels: { type: 'boolean', description: 'Ref tags (default true for full viewport, false for cropped area or save_as)' },
    region: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4, description: 'Optional [x, y, w, h] viewport box (CSS px, or image px with view_id) to crop' },
    save_as: { type: 'string', description: 'Filename (e.g. "chart.png") to save a clean screenshot for the user with a download button' },
    space: { type: 'string', enum: ['css', 'image'], description: 'With region: css or image (default image when view_id is set)' },
    view_id: { type: 'integer', description: 'With region: measured screenshot view_id' },
    ...aimBy, selector: { type: 'string' }, tab_id: tabId,
  }),
  fn('output_file', 'Create a downloadable text or data file (.md, .txt, .json, .csv, .html, .svg, etc.) to present to the user with a preview and download button at the end of your reply. Reusing a filename replaces the earlier file in this turn. For screenshots to download, use screenshot with save_as.', {
    content: { type: 'string', description: 'Full text contents of the file' },
    description: { type: 'string', description: 'Optional short caption shown on the file card' },
    filename: { type: 'string', description: 'File name with extension, e.g. "report.md", "data.json", "table.csv"' },
    mime_type: { type: 'string', description: 'Optional MIME type override (inferred from extension by default)' },
  }, ['content', 'filename']),
  fn('surface_inspect', 'Inspect one visible canvas or labelled SVG without exploratory run_js. info returns exact CSS viewport mapping, canvas top colors, and SVG groups/texts/shapes/paths with CSS centers (css.cx/cy). components returns shape_counts, by_color breakdown (rgb + per-shape counts; touching shapes are flagged as "compound"), and classified components. scan finds row/column pixel runs. Pass region:[x,y,w,h] with view:"full" for a zoomed-in crop of that exact surface region.', {
    operation: { type: 'string', enum: ['info', 'colors', 'components', 'scan'], description: 'Default info (inferred as components when color/min_area is given)' },
    ...aimBy, selector: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' },
    region: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4, description: 'Optional [x, y, w, h] surface pixel box; default whole surface' },
    color: { type: 'array', items: { type: 'integer' }, minItems: 3, maxItems: 3, description: 'Target [r,g,b]; omit in components/scan for non-background pixels' },
    tolerance: { type: 'integer', minimum: 0, maximum: 255 }, min_area: { type: 'integer', minimum: 1 }, min_count: { type: 'integer', minimum: 1 },
    limit: { type: 'integer', minimum: 1, maximum: 24 },
    view: { type: 'string', enum: ['none', 'full'], description: 'Default none' }, detail: { type: 'string', enum: ['fast', 'normal', 'high'] }, tab_id: tabId,
  }),
  fn('run_js', 'Run JavaScript in the page (main world). Expression or statements; use `return` for statements. Async ok. Returns JSON.', {
    code: { type: 'string' }, frame: { type: 'string', description: 'Run inside an iframe: part of its URL/host (cross-origin ok)' }, tab_id: tabId,
  }, ['code']),
  fn('bookmarks', 'Bookmarks: search, recent, tree, create (omit url for folder), or remove.', {
    action: { type: 'string', enum: ['search', 'recent', 'tree', 'create', 'remove'] },
    query: { type: 'string' }, title: { type: 'string' }, url: { type: 'string' },
    parent_id: { type: 'string', description: 'Folder id for create, or subtree root for tree' },
    id: { type: 'string', description: 'For remove' },
  }, ['action']),
  fn('downloads', 'Recent downloads, newest first: file name, type, size, state and when. Use it to confirm a download happened, and how many times.', {
    limit: { type: 'integer', description: 'How many (default 10)' },
  }),
  fn('history_search', 'Search browsing history.', {
    query: { type: 'string', description: 'Empty for recent' }, days: { type: 'integer', description: 'Look back (default 30)' },
    max_results: { type: 'integer' },
  }),
  fn('checklist', 'Track a multi-part task\'s requirements. set once at the start, then mark ids done/failed as you verify them (note = evidence). Base the final report on it.', {
    set: { type: 'array', items: { type: 'string' }, description: 'One "id: requirement" per item' },
    done: { type: 'array', items: { type: 'string' } }, failed: { type: 'array', items: { type: 'string' } }, note: { type: 'string' },
  }),
  fn('wait', 'Wait for text/selector to appear (or disappear with gone=true, e.g. a spinner or "Loading"), or a fixed time.', {
    text: { type: 'string' }, selector: { type: 'string' }, gone: { type: 'boolean' }, ms: { type: 'integer', description: 'Fixed wait in ms, max 300000 (5 min)' },
    timeout_ms: { type: 'integer', description: 'How long to wait for text/selector, default 5000, max 300000. Use a long one for things like a video that must finish before the next question appears.' },
    reason: { type: 'string', description: 'Required for a fixed ms over 8000: the duration the page shows, e.g. "video at 1:10, next question at 2:34"' }, tab_id: tabId,
  }),
  fn('dialog', 'Answer the confirm, prompt or leave-page dialog the page has open (a result says when one opened).', {
    action: { type: 'string', enum: ['accept', 'dismiss'] }, text: { type: 'string', description: 'Answer for a prompt dialog' }, tab_id: tabId,
  }, ['action']),
];

// Benchmark-targeted tools kept in the codebase but turned off by default so
// agent performance reflects general real-world capabilities.
export const DISABLED_TOOLS = new Set([
  'surface_inspect', 'drag_paths', 'reorder',
]);

// Browser-wide tools hidden and blocked in single-tab mode.
export const BROWSER_ONLY_TOOLS = new Set([
  'tabs_list', 'tab_open', 'tab_switch', 'tab_close', 'tab_group',
  'bookmarks', 'history_search',
]);

function stripTabId(tool) {
  const props = tool.function?.parameters?.properties;
  if (!props || !('tab_id' in props)) return tool;
  const { tab_id, ...rest } = props;
  const req = tool.function.parameters.required?.filter((k) => k !== 'tab_id');
  return {
    ...tool,
    function: {
      ...tool.function,
      parameters: { ...tool.function.parameters, properties: rest, ...(req ? { required: req } : {}) },
    },
  };
}

// read_context, offered only while files are attached. The names are an enum so
// constrained decoders can't invent one.
export const contextTool = (names) => fn('read_context', 'Read a file the user attached (listed in <context_files>). Returns its full text. Read it before work it covers, e.g. a writing style guide before writing anything in the user\'s voice, then follow it.', {
  name: { type: 'string', enum: [...names], description: 'The file name as listed' },
}, ['name']);

// Core tools, plus site packs (e.g. Google Docs) only when active.
export const toolsFor = (vision, packIds = [], { singleTab = false, consult = null, context = [] } = {}) => {
  const enabled = TOOLS.filter((t) => !DISABLED_TOOLS.has(t.function.name));
  const core = vision ? enabled : enabled.filter((t) => t.function.name !== 'screenshot');
  const all = [...core, ...PACKS.filter((p) => packIds.includes(p.id)).flatMap((p) => p.tools), ...(consult ? [consultTool(consult)] : []), ...(context?.length ? [contextTool(context)] : [])];
  if (!singleTab) return all;
  return all.filter((t) => !BROWSER_ONLY_TOOLS.has(t.function.name)).map(stripTabId);
};

// Short label while a tool runs.
export function preLabel(name, a = {}) {
  const q = (s) => `“${clip(String(s ?? ''), 40)}”`;
  [name, a] = normalize(name, a);
  const at = a.target ? ` ${q(a.target)}` : '';
  switch (name) {
    case 'tabs_list': return 'Checking tabs';
    case 'tab_open': return `Opening ${hostOf(toUrl(a.url))}`;
    case 'tab_switch': return 'Switching tab';
    case 'tab_close': return `Closing ${a.tab_ids?.length || ''} tab${a.tab_ids?.length === 1 ? '' : 's'}`;
    case 'tab_group': return a.ungroup ? 'Ungrouping tabs' : `Grouping tabs${a.title ? ' ' + q(a.title) : ''}`;
    case 'navigate': return /^(back|forward|reload)$/i.test(a.url) ? `Going ${a.url}` : `Going to ${hostOf(toUrl(a.url))}`;
    case 'read_page': return 'Reading page';
    case 'get_text': return 'Reading text';
    case 'find': return `Finding ${q(a.query)}`;
    case 'click': return `Clicking${at}`;
    case 'click_points': return `Clicking ${a.points?.length || ''} canvas points`;
    case 'batch': return `Running ${Array.isArray(a.actions) ? a.actions.length + ' ' : ''}actions`;
    case 'type': return `Typing ${q(a.text)}`;
    case 'drag': return a.paths ? `Dragging ${a.paths.length} surface paths` : `Dragging${at}${a.to_target ? ` to ${q(a.to_target)}` : ''}`;
    case 'drag_paths': return `Dragging ${a.paths?.length || ''} surface paths`;
    case 'reorder': return `Reordering ${a.order?.length || ''} items`;
    case 'key': return `Pressing ${a.keys}`;
    case 'scroll': return a.find ? `Scrolling to ${q(a.find)}` : (a.ref || a.target) && !a.direction ? 'Scrolling into view' : `Scrolling ${a.direction || 'down'}`;
    case 'hover': return `Hovering${at}`;
    case 'select_option': return `Selecting ${q(a.value)}`;
    case 'screenshot': return a.save_as ? `Capturing ${clip(String(a.save_as), 40)}` : a.region || a.ref || a.target || a.selector ? 'Capturing area screenshot' : 'Taking screenshot';
    case 'output_file': return a.filename ? `Creating ${clip(String(a.filename), 40)}` : 'Creating file';
    case 'surface_inspect': return `Inspecting ${a.operation || 'surface'}`;
    case 'run_js': return 'Running JavaScript';
    case 'bookmarks': return { search: `Searching bookmarks ${q(a.query)}`, recent: 'Recent bookmarks', tree: 'Reading bookmarks', create: `Bookmarking ${q(a.title)}`, remove: 'Removing bookmark' }[a.action] || 'Bookmarks';
    case 'history_search': return a.query ? `Searching history ${q(a.query)}` : 'Recent history';
    case 'downloads': return 'Checking downloads';
    case 'wait': return a.text || a.selector ? `Waiting for ${q(a.text || a.selector)}` : `Waiting ${a.ms || 500}ms`;
    case 'paste': return 'Pasting';
    case 'menu': return `Menu ${q((a.path || []).join(' › '))}`;
    case 'checklist': return 'Updating checklist';
    case 'dialog': return a.action === 'dismiss' ? 'Dismissing dialog' : 'Accepting dialog';
    case 'consult': return 'Consulting expert';
    case 'read_context': return `Reading ${q(a.name)}`;
    default: return packOf(name)?.preLabel?.(name, a) || name;
  }
}

// ── Execution ──
export async function exec(name, a = {}, hooks = {}) {
  [name, a] = normalize(name, a);
  if (halted()) throw stoppedError();
  viewCtx = hooks.view || null;
  const since = performance.now();
  // A stop ends the call at once; whatever it was waiting on is abandoned.
  // The user sees captures without the model's coordinate aids.
  const clean = (o) => { if (o?.image && cleanOf.has(o.image)) { o.preview = cleanOf.get(o.image); cleanOf.delete(o.image); } return o; };
  let r;
  try {
    r = await Promise.race([run(name, a, hooks), whenStopped(runSignal)]);
    // An explicit view:"none"/"compact" asked for no image.
    if (AUTO_SHOT_TOOLS.has(name) && a.view !== 'none' && a.view !== 'compact') await surfaceShot(r);
    r = clean(r);
  } catch (e) { throw clean(e); }
  // Dialogs the page raised along the way, and downloads it started.
  const said = takeNotes() + downloadsStartedSince(since);
  if (said) r.text = (r.text || '') + said;
  return r;
}

// An action that brought a canvas or large SVG into view (a visual task
// opened) gets one capture of it attached, so the model doesn't spend a
// read_page and a screenshot round to see it. Once per surface and heading;
// never when the result already has an image or the model can't see.
const AUTO_SHOT_TOOLS = new Set(['click', 'type', 'key', 'batch', 'navigate', 'tab_switch', 'select_option']);
const SURFACE_LINE = /\] (?:canvas|svg)\b/;
const autoShots = new Set();
async function surfaceShot(r) {
  if (!agent.vision || !r || r.image || !SURFACE_LINE.test(r.text || '') || halted()) return;
  const id = agent.tabId;
  if (id == null || dialogs.has(id)) return;
  try {
    const s = await cs(id, 'surfaceAppeared');
    if (!s || autoShots.has(`${id} ${s.key}`)) return;
    autoShots.add(`${id} ${s.key}`);
    if (autoShots.size > 50) autoShots.delete(autoShots.values().next().value);
    const shot = await captureView(id, { detail: 'normal', labels: true });
    r.text = `${r.text || ''}\n\nA drawing surface came into view (${s.desc}); a capture of it is attached:\n${shot.text}`;
    r.image = shot.image; r.imageText = shot.imageText;
    r.metrics = { ...(r.metrics || {}), view_id: r.metrics?.view_id ?? shot.view_id, auto_view_id: shot.view_id, capture_ms: shot.metrics?.capture_ms, encode_ms: shot.metrics?.encode_ms };
  } catch {}
}

let opens = 0;
async function run(name, a, hooks = {}) {
  const t0 = performance.now();
  if (DISABLED_TOOLS.has(name)) {
    throw new Error(`"${name}" is currently disabled.`);
  }
  if (agent.lockedTabId != null && BROWSER_ONLY_TOOLS.has(name)) {
    throw new Error(`"${name}" is unavailable in single-tab mode. Work only within the locked tab.`);
  }
  switch (name) {
    case 'tabs_list': {
      const tabs = await chrome.tabs.query({});
      const byWin = new Map();
      for (const t of tabs) (byWin.get(t.windowId) || byWin.set(t.windowId, []).get(t.windowId)).push(t);
      const out = [];
      for (const [w, list] of byWin) {
        out.push(`Window ${w}${w === agent.windowId ? ' (this window)' : ''}:`);
        for (const t of list) out.push('  ' + fmtTab(t, agent.tabId));
      }
      return { text: out.join('\n'), label: `Found ${tabs.length} tabs` };
    }

    case 'tab_open': {
      const url = toUrl(a.url);
      // Opens can run at the same time; the one started last becomes current.
      const seq = ++opens;
      const tab = await chrome.tabs.create({ url, active: a.active !== false, windowId: agent.windowId ?? undefined });
      const wait = loaded(tab.id);
      const fresh = await chrome.tabs.get(tab.id);
      if (fresh.status === 'complete') wait.cancel();
      await wait;
      const active = a.active !== false && seq === opens;
      if (active) { agent.tabId = tab.id; agent.shown = tab.id; }
      const t = await chrome.tabs.get(tab.id);
      return {
        text: `Opened tab [${tab.id}] ${t.title || ''} — ${t.url || url}${active ? ' (now current)' : ''}` + (active ? await quickSnapshot(tab.id) : ''),
        label: `Opened ${hostOf(t.url || url)}`,
      };
    }

    case 'tab_switch': {
      const id = +a.tab_id;
      const t = await chrome.tabs.update(id, { active: true });
      await chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
      agent.tabId = id;
      agent.shown = id;
      // The tab's content too, so the model can act without a read_page round.
      return { text: `Current tab is now [${id}] ${t.title} — ${t.url}` + (await quickSnapshot(id)), label: `Switched to “${clip(t.title, 32)}”` };
    }

    case 'tab_close': {
      const ids = (a.tab_ids || []).map(Number);
      await chrome.tabs.remove(ids);
      if (ids.includes(agent.tabId)) {
        agent.tabId = null;
        await resolveTab();
      }
      return { text: `Closed ${ids.length} tab(s). Current tab: ${agent.tabId}`, label: `Closed ${ids.length} tab${ids.length === 1 ? '' : 's'}` };
    }

    case 'tab_group': {
      if (!chrome.tabs.group) throw new Error('Tab groups are not supported in this browser.');
      const ids = (a.tab_ids || []).map(Number);
      if (a.ungroup) { await chrome.tabs.ungroup(ids); return { text: `Ungrouped ${ids.length} tabs`, label: `Ungrouped ${ids.length} tabs` }; }
      const gid = await chrome.tabs.group({ tabIds: ids });
      const upd = {};
      if (a.title) upd.title = a.title;
      if (a.color) upd.color = a.color;
      if (a.collapsed != null) upd.collapsed = !!a.collapsed;
      if (Object.keys(upd).length && chrome.tabGroups) await chrome.tabGroups.update(gid, upd);
      return { text: `Group ${gid} with ${ids.length} tabs`, label: `Grouped ${ids.length} tabs${a.title ? ` as “${a.title}”` : ''}` };
    }

    case 'navigate': {
      const id = await resolveTab(a);
      const word = String(a.url).toLowerCase().trim();
      const special = word === 'back' || word === 'forward' || word === 'reload';
      const wait = loaded(id, special && word !== 'reload' ? 2500 : 8000);
      if (word === 'back') await chrome.tabs.goBack(id).catch((e) => { wait.cancel(); throw e; });
      else if (word === 'forward') await chrome.tabs.goForward(id).catch((e) => { wait.cancel(); throw e; });
      else if (word === 'reload') await chrome.tabs.reload(id);
      else await chrome.tabs.update(id, { url: toUrl(a.url) });
      await wait;
      const t = await chrome.tabs.get(id);
      return {
        text: `Now at ${t.title || ''} — ${t.url}` + (await quickSnapshot(id)),
        label: special ? `Went ${word}` : `Went to ${hostOf(t.url)}`,
      };
    }

    case 'read_page': {
      const id = await resolveTab(a);
      const s = await cs(id, 'snapshot', { mode: a.mode || 'all', viewportOnly: !!a.viewport_only, maxChars: a.max_chars, wait: true });
      const tab = await chrome.tabs.get(id);
      const kind = a.viewport_only ? 'viewport' : `page:${a.mode === 'interactive' ? 'interactive' : 'all'}`;
      // Its own trim position (reads run in parallel, and viewCtx may be another's by now).
      return { text: s == null ? 'Page is navigating; try again.' : await deltaSnapshot(id, kind, s, { ordinal: hooks.view?.ordinal, floor: hooks.view?.floor }), label: `Read ${hostOf(tab.url)}` };
    }

    case 'get_text': {
      const id = await resolveTab(a);
      const s = await cs(id, 'text', { maxChars: a.max_chars || 15000, selector: a.selector, query: a.query, any: !!a.any });
      const tab = await chrome.tabs.get(id);
      return { text: s ?? 'Page is navigating; try again.', label: `Read text of ${hostOf(tab.url)}` };
    }

    case 'find': {
      const id = await resolveTab(a);
      const s = await cs(id, 'find', { query: a.query });
      const n = /^No matches/.test(s) ? 0 : s.split('\n').length;
      return { text: s, label: `Found ${n} match${n === 1 ? '' : 'es'} for “${clip(a.query, 30)}”` };
    }

    case 'click': {
      const burst = validateBurstArgs(a), repeat = validateRepeatArgs(a);
      const id = await resolveTab(a);
      if (burst.points) return clickBurst(id, a, burst, t0);
      if (agent.trusted) await ready(id);
      const prepared = await prepareCoordinates(id, a);
      a = prepared.a;
      await approveRisk(id, a);
      if (repeat > 1) return repeatedClick(id, a, repeat, prepared, t0);
      let text, surface = false, settleMs = 0, clickedCoord = null;
      const singleTab = agent.lockedTabId != null;
      if (agent.trusted) {
        let p = await cs(id, 'point', { ...a, singleTab });
        if (!p) throw new Error('Page is navigating; try again.');
        if (p.popup) {
          // An open list or menu sits on the target: close it rather than click through it.
          await cdpKeys(id, 'Escape');
          await cs(id, 'quiet', 60, 400);
          p = await cs(id, 'point', { ...a, singleTab });
          if (!p) throw new Error('Page is navigating; try again.');
          if (p.popup) throw new Error(`${p.desc}: an open list or menu (${p.popup}) covers it and Escape did not close it. Pick an option in it or close it first.`);
          p.desc += ' (closed an open list that covered it)';
        }
        surface = p.surface;
        if (p.coordinate) clickedCoord = { x: p.x, y: p.y };
        if (p.covered) {
          // Every spot of the element is under something else (a banner, an overlay):
          // a real click would land on that, so send the click to the element itself.
          const r = await cs(id, 'click', { ...a, singleTab, report: true, settle_ms: prepared.options.settle_ms });
          text = typeof r === 'object' ? r.text : r ?? 'Clicked (page navigated)';
          if (typeof r === 'object') { settleMs = r.settleMs; if (r.coordinate) clickedCoord = { x: r.x, y: r.y }; }
        } else {
          await cdpClick(id, p.x, p.y, Math.max(1, Math.min(3, +a.clicks || (a.double ? 2 : 1))), mouseMods(a.modifiers));
          if (surface) settleMs = await cs(id, 'paintSettle', prepared.options.settle_ms);
          const q0 = performance.now();
          const diff = surface ? '' : await settleAfter(id, t0);
          if (!surface) settleMs = Math.round(performance.now() - q0);
          text = `Clicked ${p.desc}` + diff;
        }
      } else {
        const r = await cs(id, 'click', { ...a, singleTab, report: true, settle_ms: prepared.options.settle_ms });
        text = typeof r === 'object' ? r.text : r ?? 'Clicked (page navigated)';
        if (typeof r === 'object') { surface = r.surface; settleMs = r.settleMs; if (r.coordinate) clickedCoord = { x: r.x, y: r.y }; }
      }
      // A Submit/Next that hasn't shown the next step's heading yet: watch a little longer.
      if (!surface && !clickedCoord && SUBMITS.test(firstLine(text)) && !text.includes(MAJOR) && !navStartedSince(id, t0)) {
        text += (await cs(id, 'headingWait').catch(() => '')) || '';
      }
      if (clickedCoord && prepared.meta) noteClick(id, prepared.meta.url, prepared.meta.scroll, [clickedCoord]);
      const state = { tabId: id };
      text = await afterAction(id, t0, text, state);
      const finalId = state.tabId || id;
      const out = await finishView(finalId, a, { spatial: prepared.options.space === 'image' || !!clickedCoord || surface, surface, baseline: prepared.baseline, regions: clickedCoord ? [clickedCoord] : null, settleMs });
      return { text: text + inputBasis(prepared) + out.text + await selectionNote(finalId), image: out.image, imageText: out.imageText,
        metrics: { ...out.metrics, input_view_id: prepared.view?.view_id ?? null, input_scale: prepared.view?.scale || null },
        label: firstLine(text).replace(/ \((warning|\d+ matches|no exact match|closed an open).*$/, '') };
    }

    case 'batch': {
      const plan = planBatch(a, normalize);
      const id = await resolveTab(a);
      // Refs that aren't on the page yet came from a guess about what an
      // earlier step will reveal: refuse before anything runs.
      const refs = batchRefs(plan);
      if (refs.length) {
        const gone = await cs(id, 'refsGone', refs);
        if (gone == null) throw new Error('Page is navigating; no actions ran.');
        if (gone.length) throw new Error(`No actions ran: ${gone.join(', ')} ${gone.length === 1 ? 'is' : 'are'} not on the page right now. A batch can only aim at what the latest view shows; act on anything an earlier step reveals in a separate call.`);
      }
      const lines = [], labels = [];
      let last = null;
      batchSawMajor = false;
      for (let k = 0; k < plan.length; k++) {
        const [name, step] = plan[k];
        if (halted()) throw stoppedError();
        const end = k === plan.length - 1;
        let r;
        // Only the last step may return a view or major-update snapshot; earlier
        // steps report compact deltas so intermediate pages/lists don't bloat context.
        batchSuppressMajor = !end;
        try { r = await run(name, { ...step, tab_id: a.tab_id, view: end ? undefined : 'compact' }, hooks); }
        catch (e) {
          if (e?.name === 'AbortError') throw e;
          const before = lines.length ? `\nDone before it (not undone):\n${lines.join('\n')}` : '';
          // A dialog is not a failure, and the page can't be read until it is answered.
          if (e?.code === 'DIALOG_OPEN') {
            throw Object.assign(new Error(`Batch step ${k + 1} of ${plan.length} (${preLabel(name, step)}) opened a dialog${k + 2 === plan.length ? `; step ${plan.length} did not run` : k + 1 < plan.length ? `; steps ${k + 2}–${plan.length} did not run` : ''}.${before}\n${e.message}`),
              { code: e.code, dialog: e.dialog });
          }
          throw Object.assign(new Error(`Batch stopped at step ${k + 1} of ${plan.length} (${preLabel(name, step)}): ${e.message}\n${k} of ${plan.length} ran.${before}\nRead the page before redoing anything.`),
            { image: e.image, imageText: e.imageText, metrics: e.metrics });
        } finally { batchSuppressMajor = false; }
        last = r;
        lines.push(`${k + 1}. ${String(r.text || r.label || 'Done').trim()}`);
        labels.push(r.label || preLabel(name, step));
        if (end) break;
        // The rest of the plan was written for the page as it was.
        const why = BATCH_BREAK.test(r.text || '') ? 'the page navigated or opened a tab' : pendingDialog(id) ? 'a dialog opened' : '';
        if (why) {
          lines.push(`Stopped after step ${k + 1} of ${plan.length}: ${why}. Steps ${k + 2}–${plan.length} did not run; check the new state and send what is still needed.`);
          break;
        }
      }
      // Keep only the final sortable list order when several drags ran in one batch.
      const listOrderIdx = lines.map((l, i) => (l.includes('\nList order (top to bottom):') ? i : -1)).filter((i) => i >= 0);
      for (const idx of listOrderIdx.slice(0, -1)) {
        lines[idx] = lines[idx].replace(/\nList order \(top to bottom\):[\s\S]*?(?=\n\n|$)/, '');
      }
      // If an earlier step caused a major DOM swap and the last step didn't already
      // include a fresh snapshot or navigate away, emit one up-to-date snapshot now.
      let tail = '';
      if (batchSawMajor && !String(last?.text || '').includes(MAJOR) && !BATCH_BREAK.test(last?.text || '') && !pendingDialog(id)) {
        const s = await cs(id, 'snapshot', { mode: 'all', viewportOnly: true, maxChars: 5000 }).catch(() => null);
        if (s) tail = MAJOR + await deltaSnapshot(id, 'viewport', s);
      }
      batchSawMajor = false;
      const ran = labels.length;
      const label = ran === plan.length
        ? `${ran} actions: ${labels.map((l) => clip(l, 40)).join(' · ')}`
        : `Ran ${ran} of ${plan.length} actions`;
      return { text: `Ran ${ran} of ${plan.length} actions in order:\n${lines.join('\n')}${tail}`, image: last?.image, imageText: last?.imageText, metrics: last?.metrics, label: clip(label, 160) };
    }

    case 'click_points': {
      const burst = validateBurstArgs(a);
      if (!burst.points) throw visualError('INVALID_ARGUMENT', 'click_points requires points (1–20 coordinates).');
      const id = await resolveTab(a);
      return clickBurst(id, a, burst, t0);
    }

    case 'drag_paths': {
      const burst = validateDragPathsArgs(a);
      if (!burst.paths) throw visualError('INVALID_ARGUMENT', 'drag_paths requires paths (1–20 surface strokes).');
      const id = await resolveTab(a);
      return dragPathBurst(id, a, burst, t0);
    }

    case 'drag': {
      if (a.paths != null && DISABLED_TOOLS.has('drag_paths')) {
        throw new Error('"drag_paths" is currently disabled. Execute drags individually with drag.');
      }
      const burst = validateDragPathsArgs(a);
      const id = await resolveTab(a);
      if (burst.paths) return dragPathBurst(id, a, burst, t0);
      if (agent.trusted) await ready(id);
      const prepared = await prepareDrag(id, a);
      a = prepared.a;
      let text, surface = false, settleMs = 0;
      if (agent.trusted) {
        const p = await cs(id, 'dragPoints', a);
        if (!p) throw new Error('Page is navigating; try again.');
        surface = p.surface;
        const how = await cdpDrag(id, p, mouseMods(a.modifiers), a.hold);
        const note = how === 'dropped' ? ' (drag-and-drop: dropped)' : how === 'refused' ? ' (drag-and-drop: target did not accept the drop)' : '';
        if (surface) {
          settleMs = await cs(id, 'paintSettle', prepared.options.settle_ms);
          const vecNote = !DISABLED_TOOLS.has('drag_paths') ? (await cs(id, 'surfaceDone', p.vectorBefore, p.x1, p.y1) || '') : '';
          text = `Dragged ${p.desc}${note}${vecNote}`;
        } else {
          const q0 = performance.now();
          const diff = await settleAfter(id, t0, a._reorder ? 50 : 100, a._reorder ? 400 : 900);
          settleMs = Math.round(performance.now() - q0);
          text = `Dragged ${p.desc}${note}${(await cs(id, 'dragDone', p.desc, diff)) || ''}` + diff;
        }
      } else {
        const r = await cs(id, 'drag', { ...a, report: true, settle_ms: prepared.options.settle_ms, vectorEvidence: !DISABLED_TOOLS.has('drag_paths') });
        text = typeof r === 'object' ? r.text : r ?? 'Dragged (page navigated)';
        if (typeof r === 'object') { surface = r.surface; settleMs = r.settleMs; }
      }
      const state = { tabId: id };
      text = await afterAction(id, t0, text, state);
      const finalId = state.tabId || id;
      const out = await finishView(finalId, a, { spatial: a.x != null || a.to_x != null || surface, surface, baseline: prepared.baseline,
        regions: a.x != null && a.to_x != null ? [{ x: a.x, y: a.y }, { x: a.to_x, y: a.to_y }] : null, settleMs });
      return { text: text + inputBasis(prepared) + out.text + await selectionNote(finalId), image: out.image, imageText: out.imageText,
        metrics: { ...out.metrics, input_view_id: prepared.view?.view_id ?? null, input_scale: prepared.view?.scale || null }, label: firstLine(text) };
    }

    case 'reorder': {
      const id = await resolveTab(a);
      if (agent.trusted) await ready(id);
      const plan = await cs(id, 'reorderPlan', { order: a.order });
      if (!plan) throw new Error('Page is navigating; no reorder input was sent.');
      if (!plan.operations.length) return { text: `List already matches the requested order.${plan.before}`, label: 'List order already correct' };
      let done = 0;
      for (const op of plan.operations) {
        try { await run('drag', { ...op, view: 'none', _reorder: true }); done++; }
        catch (e) {
          const current = await cs(id, 'reorderStatus', plan.first_ref).catch(() => '');
          throw new Error(`Reorder stopped after ${done} of ${plan.operations.length} planned drags; completed work was not repeated. ${e.message}${current}`);
        }
      }
      const current = await cs(id, 'reorderStatus', plan.first_ref);
      return { text: `Reordered list with ${done} sequential drag${done === 1 ? '' : 's'}; verify this measured final order:${current}`, label: `Reordered ${a.order.length} items` };
    }

    case 'type': {
      const id = await resolveTab(a);
      let text;
      // Rich editors (Slate, Lexical, ProseMirror, Draft, Quill) only follow
      // trusted input, so in Chrome they get it even with trusted input off.
      // Firefox has no DevTools protocol and keeps the execCommand path.
      const trusted = agent.trusted || (CAN_DEBUG && await cs(id, 'fieldKind', a) === 'rich');
      if (trusted) {
        await ready(id);
        const f = await cs(id, 'prepField', { ...a, keyboardClear: true });
        if (!f) throw new Error('Page is navigating; try again.');
        const s = String(a.text ?? '');
        if (f.kind === 'select') return run('select_option', { ...a, ref: f.ref, target: undefined, value: s });
        let check = '';
        if (f.kind === 'value') text = await cs(id, 'setValue', { value: s });
        else if (f.kind === 'rich') text = await typeRich(id, f, s, a);
        else {
          // The page's focus handlers may have reformatted the value and dropped the
          // selection: select it all again with the keyboard right before typing.
          // (An empty field has nothing to select; the read-back below still checks the result.)
          if (f.plain && f.replace && f.cleared) { await cs(id, 'reselect'); await cdpKeys(id, MAC ? 'Meta+a' : 'Control+a'); }
          if (f.plain && s && s.length <= 80 && !s.includes('\n')) {
            // Short text in a plain field goes in key by key, so autocompletes and
            // masks that listen for key events react as they would to a person.
            await cdpType(id, s);
          } else if (f.plain && s && !s.includes('\n')) {
            // Long single-line values (e.g. URLs): insert bulk, then type the last
            // character as a real key event so keyup/keydown validators enable Submit.
            await cdp(id, 'Input.insertText', { text: s.slice(0, -1) });
            await cdpType(id, s.slice(-1));
          } else if (s) {
            // insertText replaces the selection, so Backspace is only for clearing to empty.
            await cdp(id, 'Input.insertText', { text: s });
          }
          if (!s && f.cleared) await cdpKeys(id, 'Backspace');
          // Read the value back before Enter (which may submit and clear it).
          if (f.plain) {
            let st = await cs(id, 'fieldState', s, f.replace);
            if (st && !st.ok && f.replace) {
              // Comboboxes and masked fields can re-select or reformat under key-by-key
              // typing: select all and put the whole value in at once, then check again.
              await cdpKeys(id, MAC ? 'Meta+a' : 'Control+a');
              await cdp(id, 'Input.insertText', { text: s });
              st = await cs(id, 'fieldState', s, true);
              if (st?.ok) check = ' (typed again in one piece: the first try left something else)';
            }
            if (st && !st.ok) throw new Error(`Typed "${clip(s, 60)}" into ${f.desc}, but the field shows "${st.shown}". The page changed or rejected the input. Read the field, then type the whole value again (or use the app's own control for it).`);
          }
          if (a.submit) await cdpKeys(id, 'Enter');
          text = `Typed "${clip(s, 60)}" into ${f.desc}${a.submit ? ' and pressed Enter' : ''}${check}`;
        }
        // Suggestion lists (search boxes, address and city pickers) take a moment to show.
        text += await settleAfter(id, t0, f.suggest ? 200 : 80, f.suggest ? 1500 : 700);
      } else {
        text = (await cs(id, 'type', a)) ?? 'Typed (page navigated)';
      }
      return { text: await afterAction(id, t0, text), label: firstLine(text) };
    }

    case 'key': {
      const id = await resolveTab(a);
      let text;
      if (agent.trusted) {
        await ready(id);
        await cs(id, 'keyPrep', { ref: a.ref, target: a.target, near: a.near, nth: a.nth });
        await cdpKeys(id, String(a.keys));
        text = `Pressed ${String(a.keys).trim()}` + await settleAfter(id, t0);
      } else text = (await cs(id, 'key', a)) ?? `Pressed ${a.keys}`;
      return { text: await afterAction(id, t0, text), label: clip(firstLine(text), 80) };
    }

    case 'scroll': {
      validateViewArgs(a);
      const id = await resolveTab(a);
      if (agent.trusted && (a.x != null || a.y != null || a.view_id != null)) await ready(id);
      const prepared = await prepareCoordinates(id, a);
      a = prepared.a;
      let s = await cs(id, 'scroll', { ...a, wheelProbe: true, wheelFallback: !agent.trusted, deferSurface: agent.trusted, settle_ms: prepared.options.settle_ms });
      if (s == null) throw new Error('Page is navigating; try again.');
      let settleMs = s.settleMs || 0;
      if (agent.trusted && s.surface) {
        if (!s.moved) {
          await ready(id);
          const dir = a.direction || 'down';
          const amount = +a.amount || Math.round((prepared.meta?.viewport?.h || 800) * 0.85);
          const delta = dir === 'top' || dir === 'bottom' ? 10000 : amount;
          const deltaX = dir === 'left' ? -delta : dir === 'right' ? delta : 0;
          const deltaY = dir === 'up' || dir === 'top' ? -delta : dir === 'down' || dir === 'bottom' ? delta : 0;
          await mouseEv(id, 'mouseWheel', s.x, s.y, { deltaX, deltaY });
          s.text += `\nSent a trusted wheel to the canvas at (${s.x}, ${s.y}); pixel evidence is diagnostic, not proof of scrolling.`;
        }
        settleMs = await cs(id, 'paintSettle', prepared.options.settle_ms);
      }
      const spatial = a.x != null || s.surface;
      const out = await finishView(id, a, { spatial, surface: s.surface, baseline: prepared.baseline, settleMs });
      return { text: s.text + inputBasis(prepared) + out.text, image: out.image, imageText: out.imageText,
        metrics: { ...out.metrics, input_view_id: prepared.view?.view_id ?? null, input_scale: prepared.view?.scale || null }, label: firstLine(s.text).replace(/;.*$/, '') };
    }

    case 'hover': {
      const id = await resolveTab(a);
      let s;
      if (agent.trusted) {
        await ready(id);
        const p = await cs(id, 'point', { ...a, hover: true });
        if (!p) throw new Error('Page is navigating; try again.');
        await mouseEv(id, 'mouseMoved', p.x, p.y, {});
        const diff = await settleAfter(id, t0);
        const hint = p.menuTrigger && !/\n\n(New on screen|Changed):/.test(diff)
          ? '\n(No submenu appeared on hover — if it opens on click, try click or menu.)'
          : '';
        s = `Hovered ${p.desc}` + diff + hint;
      } else s = await cs(id, 'hover', a);
      return { text: s, label: firstLine(s) };
    }

    case 'select_option': {
      const id = await resolveTab(a);
      const s = await cs(id, 'selectOption', a);
      return { text: await afterAction(id, t0, s), label: firstLine(s) };
    }

    case 'screenshot': {
      const reg = validateRegion(a.region);
      const hasEl = ['ref', 'target', 'selector'].some((k) => a[k] != null);
      if (reg && hasEl) throw visualError('INVALID_ARGUMENT', 'screenshot cannot combine region with ref/target/selector.');
      const id = await resolveTab(a);
      let crop = reg;
      if (crop && (a.view_id != null || a.space === 'image')) {
        const options = validateViewArgs(a);
        try {
          const meta = await cs(id, 'viewMeta');
          const view = coordinateView(views, { tabId: id, view_id: options.view_id, space: options.space, meta });
          crop = mapRegion(crop, view, options.space, meta);
        } catch (e) { return refuseWithView(id, e); }
      }
      if (!crop && hasEl) {
        crop = await cs(id, 'elementRect', a);
        if (!crop) throw new Error('Page is navigating; no area screenshot was taken.');
      }
      const labels = a.labels != null ? a.labels !== false : !(crop || a.save_as);
      return captureView(id, { ...a, crop, labels });
    }

    case 'output_file': {
      const r = validateTextOutput(a);
      if (r.error) throw new Error(r.error);
      const f = r.file;
      return {
        text: `Created output file "${f.name}" (${f.mime}, ${formatBytes(f.bytes)}, ${f.lines} line${f.lines === 1 ? '' : 's'}). It will be presented to the user with a preview and download button at the end of your reply.`,
        label: `Created ${f.name} (${formatBytes(f.bytes)})`,
        outputFile: f,
      };
    }

    case 'consult': {
      const cfg = agent.consult;
      if (!cfg) throw new Error('consult is turned off. Turn it on in Settings, or work this out yourself.');
      // Attachments are captured here, in the page's own tab, and go only to the expert.
      const capture = async (spec) => {
        const id = await resolveTab({});
        const [, s] = normalize('screenshot', spec);
        let crop = validateRegion(s.region);
        const hasEl = ['ref', 'target', 'selector'].some((k) => s[k] != null);
        if (!crop && hasEl) {
          crop = await cs(id, 'elementRect', s);
          if (!crop) throw new Error('Page is navigating; no screenshot was taken.');
        }
        const shot = await captureView(id, { detail: s.detail || (crop ? 'high' : 'normal'), labels: false, crop, register: false });
        const what = s.region ? `area ${crop.w}×${crop.h} CSS px at origin (${crop.x}, ${crop.y})`
          : s.ref ? `element ${s.ref}${crop ? ` (${crop.w}×${crop.h} CSS px at origin (${crop.x}, ${crop.y}))` : ''}`
          : s.target ? `element “${clip(s.target, 40)}”` : s.selector ? `element ${clip(s.selector, 40)}` : 'the visible viewport';
        const dim = shot.view ? ` (${shot.view.width}×${shot.view.height} image)` : '';
        return { url: shot.image, caption: `${crop ? 'area screenshot of' : 'screenshot of'} ${what}${dim}` };
      };
      const pageText = async ({ selector, maxChars, meta } = {}) => {
        const id = await resolveTab({});
        const tab = await chrome.tabs.get(id);
        if (meta) return { text: '', title: tab.title || '', url: tab.url || '' };
        const t = await cs(id, 'text', { maxChars, selector });
        return { text: t ?? '', title: tab.title || '', url: tab.url || '' };
      };
      return runConsult(a, { cfg, capture, pageText, signal: runSignal, onProgress: hooks.onProgress });
    }

    case 'surface_inspect': {
      const id = await resolveTab(a);
      const info = await cs(id, 'surfaceInspect', a);
      if (!info) throw new Error('Page is navigating; no surface was inspected.');
      let text = clip(JSON.stringify(info), 12000), image, imageText, metrics;
      if (a.view === 'full') {
        const crop = info.region && info.scale
          ? {
            x: info.rect.x + info.region.x * info.scale.x,
            y: info.rect.y + info.region.y * info.scale.y,
            w: info.region.w * info.scale.x,
            h: info.region.h * info.scale.y,
          }
          : info.rect;
        const shot = await captureView(id, { detail: a.detail || 'normal', labels: false, crop });
        text += `\n\n${shot.text}`; image = shot.image; imageText = shot.imageText; metrics = shot.metrics;
      }
      return { text, image, imageText, metrics, label: `Inspected ${info.kind} (${a.operation || 'info'})` };
    }

    case 'run_js': {
      const id = await resolveTab(a);
      const code = String(a.code || '');
      let frameIds;
      if (a.frame) {
        const want = String(a.frame).toLowerCase();
        const frames = (await chrome.webNavigation.getAllFrames({ tabId: id })) || [];
        const f = frames.find((x) => x.frameId !== 0 && (String(x.frameId) === want || x.url.toLowerCase().includes(want)));
        if (!f) throw new Error(`No frame matches "${a.frame}". Frames: ${frames.filter((x) => x.frameId).map((x) => clip(x.url, 80)).join(' | ') || 'none'}`);
        frameIds = [f.frameId];
      }
      const jsId = `${Date.now().toString(36)}.${++jsSeq}`;
      liveJs.set(jsId, { id: jsId, tabId: id, frameIds });
      try {
        // Trusted mode already holds the debugger: evaluate there first (no CSP/Trusted Types).
        let r = null, cdpErr = null;
        if (agent.trusted && !frameIds) r = await jsCdp(id, code, jsId).catch((e) => { cdpErr = e; return null; });
        if (!r) {
          try {
            const inject = () => chrome.scripting.executeScript({
              target: frameIds ? { tabId: id, frameIds } : { tabId: id }, world: 'MAIN', args: [code, String(jsScope), JS_NAMES, jsId],
              func: async (code, scopeSrc, names, jsId) => {
                const ser = (v) => {
                  if (v === undefined) return 'undefined';
                  if (typeof v === 'function') return String(v).slice(0, 500);
                  if (v instanceof Node) return (v.outerHTML || v.textContent || String(v)).slice(0, 4000);
                  try { const s = JSON.stringify(v, (k, x) => (x instanceof Node ? `<${x.nodeName.toLowerCase()}>` : x), 1); return s === undefined ? String(v) : s; }
                  catch { return String(v); }
                };
                let f, scope;
                try { scope = new Function(`return (${scopeSrc})`)(); } catch { return { csp: 1 }; }
                try { f = new Function(...names, `return (async () => (${code}\n))()`); }
                catch (e) {
                  if (e instanceof SyntaxError) {
                    try { f = new Function(...names, `return (async () => {${code}\n})()`); }
                    catch (e2) { return e2 instanceof SyntaxError ? { err: 'SyntaxError: ' + e2.message } : { csp: 1 }; }
                  } else return { csp: 1 };
                }
                const sc = scope(jsId);
                try {
                  const v = await Promise.race([f(...sc.vals), sc.stopped]);
                  return v === sc.mark ? { err: 'Stopped' } : { ok: ser(v) };
                } catch (e) { return { err: String(e?.stack || e).slice(0, 1500) }; }
                finally { sc.done(); }
              },
            });
            [{ result: r } = {}] = await (agent.trusted ? withFocus(id, inject) : inject());
          } catch (e) { const f = friendly(e); if (f) throw f; }
          if (r?.csp && frameIds) throw new Error('That frame blocks eval (CSP); run_js without frame can still reach same-origin frames.');
          if (r?.csp) {
            // Page CSP blocks eval — fall back to the DevTools protocol.
            if (cdpErr) throw new Error(`Page blocks eval and DevTools failed: ${cdpErr.message}`);
            if (!CAN_DEBUG) throw new Error('This page blocks eval (CSP), so run_js cannot run here. Use read_page, find and the other tools instead.');
            r = await jsCdp(id, code, jsId);
            if (!agent.trusted) await detach(id);
          }
        }
        if (r?.err) throw new Error(r.err);
        return { text: await afterAction(id, t0, clip(r?.ok ?? 'undefined', 12000)), label: 'Ran JavaScript' };
      } finally { liveJs.delete(jsId); }
    }

    case 'bookmarks': {
      const fmt = (b) => `[${b.id}] ${clip(b.title || '(untitled)', 70)}${b.url ? ' — ' + clip(b.url, 90) : ' (folder)'}`;
      switch (a.action) {
        case 'search': {
          const res = (await chrome.bookmarks.search(a.query || '')).slice(0, 40);
          return { text: res.map(fmt).join('\n') || 'No bookmarks found.', label: `Found ${res.length} bookmark${res.length === 1 ? '' : 's'}` };
        }
        case 'recent': {
          const res = await chrome.bookmarks.getRecent(25);
          return { text: res.map(fmt).join('\n') || 'No bookmarks.', label: 'Read recent bookmarks' };
        }
        case 'tree': {
          const roots = a.parent_id ? await chrome.bookmarks.getSubTree(a.parent_id) : await chrome.bookmarks.getTree();
          const out = [];
          const walk = (n, d) => {
            if (out.length > 400) return;
            if (n.title || n.url) out.push('  '.repeat(d) + fmt(n));
            for (const c of n.children || []) walk(c, d + (n.title ? 1 : 0));
          };
          roots.forEach((r) => walk(r, 0));
          return { text: clip(out.join('\n'), 14000) || 'Empty.', label: 'Read bookmarks' };
        }
        case 'create': {
          const b = await chrome.bookmarks.create({ title: a.title, url: a.url ? toUrl(a.url) : undefined, parentId: a.parent_id });
          return { text: `Created ${fmt(b)}`, label: `Bookmarked “${clip(b.title, 30)}”` };
        }
        case 'remove': {
          await chrome.bookmarks.remove(String(a.id));
          return { text: `Removed bookmark ${a.id}`, label: 'Removed bookmark' };
        }
      }
      throw new Error('Unknown bookmarks action');
    }

    case 'history_search': {
      const res = await chrome.history.search({
        text: a.query || '', maxResults: Math.min(a.max_results || 30, 100),
        startTime: Date.now() - (a.days || 30) * 864e5,
      });
      const text = res.map((h) => `${clip(h.title || '(untitled)', 70)} — ${clip(h.url, 90)} · ${ago(h.lastVisitTime)} · ${h.visitCount} visits`).join('\n');
      return { text: text || 'No history matches.', label: `Found ${res.length} history item${res.length === 1 ? '' : 's'}` };
    }

    case 'downloads': {
      const q = { orderBy: ['-startTime'], limit: Math.max(1, Math.min(+a.limit || 10, 50)) };
      if (agent.lockedTabId != null && agent.lockedAt) q.startedAfter = new Date(agent.lockedAt).toISOString();
      const list = await chrome.downloads.search(q);
      return { text: list.map(fmtDownload).join('\n') || 'No downloads.', label: `Found ${list.length} download${list.length === 1 ? '' : 's'}` };
    }

    case 'paste': {
      const id = await resolveTab(a);
      const text = await pasteContent(id, a);
      return { text: await afterAction(id, t0, text), label: firstLine(text) };
    }

    case 'menu': {
      const id = await resolveTab(a);
      if (agent.trusted) await ready(id);
      const path = (Array.isArray(a.path) ? a.path : String(a.path || '').split(/\s*[>›]\s*/)).map(String).filter(Boolean);
      if (!path.length) throw new Error('menu needs a path');
      await approveRisk(id, a, path.at(-1));
      let diff = '';
      const notes = [];
      for (let i = 0; i < path.length; i++) {
        let p;
        try { p = await cs(id, 'menuFind', { label: path[i], strict: true }); }
        catch (e) {
          // Don't leave half-opened menus behind: they swallow the next keys and clicks.
          if (i) await (agent.trusted ? cdpKeys(id, `Escape*${i}`) : cs(id, 'key', { keys: `Escape*${i}` })).catch(() => {});
          throw new Error(`${e.message}${i ? ` (closed the menu after “${path.slice(0, i).join(' › ')}”)` : ''}`);
        }
        if (!p) throw new Error('Page is navigating; try again.');
        const used = p.desc.match(/ \(no exact match for .*\)$/);
        if (used) notes.push(used[0]);
        const last = i === path.length - 1;
        if (agent.trusted) {
          await mouseEv(id, 'mouseMoved', p.x, p.y, {});
          let openedByHover = false;
          if (!last) {
            await cs(id, 'quiet', 50, 200);
            openedByHover = !!(await cs(id, 'menuHas', { label: path[i + 1] }));
          }
          if (!openedByHover) await cdpClick(id, p.x, p.y);
        } else {
          let openedByHover = false;
          if (!last) {
            await cs(id, 'hover', { ref: p.ref, fast: true });
            openedByHover = !!(await cs(id, 'menuHas', { label: path[i + 1] }));
          }
          if (!openedByHover) await cs(id, 'click', { ref: p.ref });
        }
        // Submenus open on hover/click; wait until the DOM settles before the next label.
        diff = last ? await settleAfter(id, t0, 60, 700) : (await cs(id, 'settle', 60, 450)) || '';
      }
      const text = `Clicked ${path.join(' › ')}${notes.length ? notes.join('') : ''}` + diff;
      return { text: await afterAction(id, t0, text), label: `Clicked ${clip(path.join(' › '), 70)}` };
    }

    case 'dialog': {
      const id = await resolveTab(a);
      const action = String(a.action || '').toLowerCase();
      if (action !== 'accept' && action !== 'dismiss') throw new Error('dialog needs action "accept" or "dismiss". Nothing was changed.');
      const accept = action === 'accept';
      if (!CAN_DEBUG) {
        const d = fxDialogs.get(id);
        if (!d) throw new Error('No page dialog is waiting for an answer in this tab. Nothing was changed.');
        fxDialogs.delete(id);
        if (!accept) return { text: `Left the ${d.type} answered with cancel.`, label: 'Dismissed dialog' };
        await cs(id, 'allowDialog', { type: d.type, message: d.message, text: a.text });
        return { text: `The next ${d.type} with this message will be accepted${a.text != null ? ` with “${clip(String(a.text), 80)}”` : ''}. Repeat the action that opened it.`, label: 'Allowed dialog' };
      }
      const d = dialogs.get(id);
      if (!d) throw new Error('No page dialog is open in this tab (it may have been answered already). Nothing was changed.');
      const kind = KIND[d.type] || d.type;
      const answer = accept && d.type === 'prompt' ? String(a.text ?? d.defaultPrompt ?? '') : undefined;
      await chrome.debugger.sendCommand({ tabId: id }, 'Page.handleJavaScriptDialog', { accept, ...(answer != null ? { promptText: answer } : {}) });
      dialogs.delete(id);
      let text = `${accept ? 'Accepted' : 'Dismissed'} the ${kind} dialog “${clip(String(d.message || '').trim(), 120)}”${answer != null ? ` with “${clip(answer, 80)}”` : ''}.`;
      text += await settleAfter(id, t0).catch(() => '');
      return { text: await afterAction(id, t0, text), label: `${accept ? 'Accepted' : 'Dismissed'} ${kind} dialog` };
    }

    case 'read_context': {
      const r = findFile(agent.contextFiles || [], a.name ?? a.file ?? a.path);
      if (r.error) throw new Error(r.error);
      const f = r.file;
      // Still in full further up this run (the panel never trims these mid-run).
      if (agent.contextRead.has(f.id)) return { text: `"${f.name}" was already read in this run and is unchanged: its full text is in the earlier read_context result. Use that.`, label: `Already read ${f.name}` };
      agent.contextRead.add(f.id);
      return { text: readText(f), label: `Read ${f.name}`, context: f.name };
    }

    case 'checklist': {
      const miss = applyChecklist(a);
      const text = checklistText(miss);
      return { text, label: firstLine(text) };
    }

    case 'wait': {
      if (a.text || a.selector) {
        const id = await resolveTab(a);
        const s = await cs(id, 'waitFor', { text: a.text, selector: a.selector, gone: !!a.gone, timeout: a.timeout_ms || 5000 });
        return { text: s, label: s };
      }
      const ms = Math.min(+a.ms || 500, WAIT_MAX);
      // Long "just in case" waits (after a share, a save, a failed read) cost
      // a run 10–25s each. A known duration (a video's next stop) is fine.
      if (ms > FIXED_WAIT_FREE && !String(a.reason ?? '').trim()) {
        throw new Error(`No wait happened: fixed waits over ${FIXED_WAIT_FREE / 1000}s need reason, naming the duration the page shows (e.g. "video at 1:10, next question at 2:34" → ms 84000). To wait for something to appear or finish, use wait with text or selector (gone:true for a spinner) and timeout_ms; it returns as soon as that happens.`);
      }
      await sleep(ms);
      return { text: `Waited ${ms}ms`, label: `Waited ${ms}ms` };
    }
  }
  const pack = packOf(name);
  if (pack) return pack.exec(name, a, API);
  throw new Error(`Unknown tool ${name}`);
}

// What site packs get to work with.
const API = {
  agent, MAC, sleep, clip, resolveTab, cs, cdp, page, afterAction, exec, downloadsSince, fmtDownload,
  sameValue: (shown, typed, replace) => globalThis.TuffKeys.sameValue(shown, typed, replace),
  keys: cdpKeys, click: cdpClick, mouseEv, paste: pasteContent, mdToHtml, htmlToText,
  insertText: (tabId, text) => cdp(tabId, 'Input.insertText', { text }),
};

export async function overlayOff() {
  const ids = [...agent.touched];
  agent.touched.clear();
  await Promise.all(ids.map((tabId) => chrome.scripting.executeScript({
    target: { tabId }, func: () => window.__tuff?.overlay(false),
  }).catch(() => {})));
}

export async function currentTabInfo() {
  try {
    const id = await resolveTab();
    const t = await chrome.tabs.get(id);
    return t;
  } catch { return null; }
}
