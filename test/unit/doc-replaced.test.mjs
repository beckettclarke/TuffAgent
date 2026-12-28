// A page call whose document is replaced mid-call (a same-origin navigation:
// Chrome never settles that executeScript) ends at the commit with no answer,
// and wait carries on in the new document for the time left. find and wait
// give a plain result when the page has no answer.
import { listeners } from '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { exec, agent, bindRun, resetCallGuard } = await import('../../src/tools/tools.js');
const fire = (key, d) => (listeners[key] || []).forEach((f) => f(d));

// doc: what the page answers per method; a function of the call number.
function browser(answer) {
  const calls = [];
  globalThis.chrome = new Proxy({
    tabs: { get: async (id) => ({ id, windowId: 1, active: true, title: 'Shop', url: 'https://shop.test/a' }), query: async () => [], update: async () => ({}), onUpdated: { addListener() {}, removeListener() {} } },
    scripting: { executeScript: async ({ args, func }) => {
      if (func && !args) return [{ result: 'text/html' }];
      const [method, a] = args || [];
      calls.push(method);
      const v = await answer(method, a?.[0], calls.filter((m) => m === method).length);
      return [{ result: v === undefined ? { v: null } : { v } }];
    } },
  }, { get: (t, k) => t[k] ?? globalThis.__stubChrome[k] });
  Object.assign(agent, { tabId: 1, windowId: 1, trusted: false, overlay: false, lockedTabId: null, siteRules: [] });
  bindRun(new AbortController().signal);
  resetCallGuard();
  return calls;
}
globalThis.__stubChrome = globalThis.chrome;
const never = () => new Promise(() => {});
// The tab goes to another document of the same site: commit, then DOMContentLoaded.
const navigate = (after) => setTimeout(() => {
  fire('webNavigation.onBeforeNavigate', { tabId: 1, frameId: 0 });
  fire('webNavigation.onCommitted', { tabId: 1, frameId: 0 });
  setTimeout(() => fire('webNavigation.onDOMContentLoaded', { tabId: 1, frameId: 0 }), 30);
}, after);

test('wait for text across a page change finds it in the new document, without the 15 s hang', async () => {
  browser((m, a, n) => (m !== 'waitFor' ? '' : n === 1 ? never() : `Found "${a.text}"`));
  navigate(80);
  const t0 = performance.now();
  const r = await exec('wait', { text: 'Thanks for your order', timeout_ms: 5000 });
  assert.match(r.text, /^Found "Thanks for your order"\n\(The page changed to another document while waiting; this is the new one\.\)/);
  assert.ok(performance.now() - t0 < 2000, `${Math.round(performance.now() - t0)} ms`);
});

test('wait whose page has no answer and no time left says so in words', async () => {
  browser((m) => (m === 'waitFor' ? undefined : ''));
  const r = await exec('wait', { text: 'Done', timeout_ms: 300 });
  assert.equal(typeof r.text, 'string');
  assert.match(r.text, /^Timed out waiting for "Done": after 0\.3s the page was still loading another document\./);
});

test('wait idle and wait stable carry on in the new document', async () => {
  browser((m, a, n) => (m !== 'waitFor' ? '' : n === 1 ? never() : a.idle ? 'Page is idle' : { ok: true, moved: false, ms: 1300, quietMs: 1300, actedAt: Date.now() }));
  navigate(60);
  const idle = await exec('wait', { idle: true, timeout_ms: 3000 });
  assert.match(idle.text, /^Page is idle\n\(The page changed/);
  browser((m, a, n) => (m === 'arrived' ? { blocks: 1, text: 'Hello' } : m !== 'waitFor' ? '' : n === 1 ? never() : { ok: true, moved: true, ms: 1300, quietMs: 1300, actedAt: Date.now() }));
  navigate(60);
  const st = await exec('wait', { stable: true, timeout_ms: 4000 });
  assert.match(st.text, /^Text stopped arriving \(waited [\d.]+ s\)\. The page changed to another document while waiting\.\nHello/);
});

test('find on a page with no answer gives a plain result, not a TypeError', async () => {
  browser(() => undefined);
  const r = await exec('find', { query: 'Pay' });
  assert.match(r.text, /^Page is navigating; nothing was searched/);
});
