// navigate away from a page with a leave-page (beforeunload) dialog: the
// dialog is reported at once as DIALOG_OPEN, as other actions report one, not
// after the load wait runs out with "Now at <the old page>".
import { listeners } from '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { exec, agent, bindRun, resetCallGuard, _dialogs } = await import('../../src/tools/tools.js');
const fire = (key, ...a) => (listeners[key] || []).forEach((f) => f(...a));

test('navigate that raises a leave-page dialog reports it at once, once', async () => {
  const stub = globalThis.chrome;
  let updates = 0;
  globalThis.chrome = new Proxy({
    tabs: {
      get: async (id) => ({ id, windowId: 1, active: true, title: 'Draft', url: 'https://notes.test/draft' }), query: async () => [],
      update: async () => { updates++; setTimeout(() => fire('debugger.onEvent', { tabId: 1 }, 'Page.javascriptDialogOpening', { type: 'beforeunload', message: '' }), 30); return {}; },
      onUpdated: { addListener() {}, removeListener() {} }, onRemoved: { addListener() {}, removeListener() {} },
    },
    scripting: { executeScript: async () => [{ result: { v: 'snapshot' } }] },
  }, { get: (t, k) => t[k] ?? stub[k] });
  Object.assign(agent, { tabId: 1, windowId: 1, trusted: true, overlay: false, lockedTabId: null, siteRules: [] });
  bindRun(new AbortController().signal);
  resetCallGuard();
  try {
    const t0 = performance.now();
    const err = await exec('navigate', { url: 'https://notes.test/done' }).then(() => null, (e) => e);
    assert.ok(err, 'navigate did not report the dialog');
    assert.equal(err.code, 'DIALOG_OPEN');
    assert.match(err.message, /^The page opened a leave-page dialog\. It is still open/);
    assert.equal(err.message.match(/leave-page dialog/g).length, 1);
    assert.ok(performance.now() - t0 < 2000, `${Math.round(performance.now() - t0)} ms`);
    assert.equal(updates, 1);
  } finally { _dialogs.clear(); globalThis.chrome = stub; }
});
