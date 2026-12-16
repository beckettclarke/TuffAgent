// Timers in a hidden tab: content.js asks the panel to wake it (tuffWake) while
// its page is hidden, keeping its own timer as the fallback; tools.js answers
// only for tabs it works in. Real-browser timings: scripts/check-hidden-tab.mjs.
// Run with: node --test test/hidden-timers.test.mjs (test/unit.mjs runs it too).
import { listeners } from './stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { exec, agent, bindRun } = await import('../tools.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// content.js's timer block, run on its own with a stand-in page and browser.
// The "plain" timer is slowed by `late` ms, as a hidden tab's is.
function pageTimers({ hidden = true, late = 1000, send }) {
  const src = readFileSync(new URL('../content.js', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('  // ── Timers in a hidden tab ──'), src.indexOf('  const HOST_ID'));
  assert.ok(block.length > 200, 'timer block found');
  const g = { setTimeout: (fn, ms) => setTimeout(fn, ms + late), clearTimeout: (t) => clearTimeout(t) };
  const doc = { hidden };
  const chrome = { runtime: { id: 'ext', sendMessage: send } };
  return new Function('globalThis', 'document', 'chrome', `${block}\nreturn { setTimeout, clearTimeout, backgroundHint };`)(g, doc, chrome);
}
// The panel's side: answers after the asked time.
const panel = (log) => async (m) => { log.push(m.tuffWake); await sleep(m.tuffWake); return true; };

test('hidden page: a timer fires when the panel wakes it, not when the throttled timer would', async () => {
  const log = [];
  const T = pageTimers({ send: panel(log) });
  const t0 = performance.now();
  await new Promise((r) => T.setTimeout(r, 60));
  const took = performance.now() - t0;
  assert.ok(took >= 55 && took < 600, `fired after ${Math.round(took)} ms`);
  assert.equal(log.length, 1);
});

test('hidden page: one wake request covers a quiet wait restarted many times', async () => {
  const log = [];
  const T = pageTimers({ send: panel(log) });
  let fired = 0, h = T.setTimeout(() => fired++, 80);
  for (let i = 0; i < 10; i++) { await sleep(10); T.clearTimeout(h); h = T.setTimeout(() => fired++, 80); }
  await sleep(400);
  assert.equal(fired, 1);
  assert.ok(log.length <= 4, `${log.length} requests`);
});

test('hidden page: with no panel to answer, the page\'s own timer still fires, and asking stops for a while', async () => {
  let asked = 0;
  const T = pageTimers({ late: 150, send: async () => { asked++; throw new Error('Receiving end does not exist'); } });
  const t0 = performance.now();
  await new Promise((r) => T.setTimeout(r, 20));
  assert.ok(performance.now() - t0 >= 160, 'fell back to the plain timer');
  await new Promise((r) => T.setTimeout(r, 20));
  assert.equal(asked, 1);
});

test('hidden page: a cleared timer fires from neither; a visible page never asks', async () => {
  const log = [];
  let T = pageTimers({ late: 100, send: panel(log) });
  let fired = 0;
  T.clearTimeout(T.setTimeout(() => fired++, 20));
  await sleep(250);
  assert.equal(fired, 0);
  T = pageTimers({ hidden: false, late: 0, send: panel(log) });
  const n = log.length;
  await new Promise((r) => T.setTimeout(r, 10));
  assert.equal(log.length, n);
});

test('a background tab that focus emulation shows as visible is woken too', async () => {
  const log = [];
  const T = pageTimers({ hidden: false, send: panel(log) });
  T.backgroundHint(true);
  const t0 = performance.now();
  await new Promise((r) => T.setTimeout(r, 30));
  assert.ok(performance.now() - t0 < 600);
  assert.equal(log.length, 1);
});

test('panel: wakes are answered only for tabs it works in, from the extension itself, a bounded number at a time', async () => {
  const onMessage = listeners['runtime.onMessage'];
  const ask = (m, sender) => onMessage.map((f) => f(m, sender, sender.reply)).find((v) => v !== undefined);
  globalThis.chrome = {
    runtime: { id: 'ext' },
    tabs: { get: async () => ({ id: 1, windowId: 1, active: true, url: 'https://shop.test/', status: 'complete' }), query: async () => [] },
    scripting: { executeScript: async () => [{ result: { v: 'Shop' } }] },
    webNavigation: { getAllFrames: async () => [] },
  };
  bindRun(new AbortController().signal);
  Object.assign(agent, { tabId: 1, trusted: false, overlay: false, approve: null });
  assert.equal(ask({ tuffWake: 10 }, { id: 'ext', tab: { id: 1 } }), undefined, 'not before the panel has called into the tab');
  await exec('get_text', {}).catch(() => {});
  let replied = 0;
  const t0 = performance.now();
  assert.equal(ask({ tuffWake: 40 }, { id: 'ext', tab: { id: 1 }, reply: () => replied++ }), true);
  assert.equal(ask({ tuffWake: 40 }, { id: 'other', tab: { id: 1 } }), undefined, 'another extension');
  assert.equal(ask({ tuffWake: 40 }, { id: 'ext', tab: { id: 7 } }), undefined, 'a tab this panel does not work in');
  assert.equal(ask({ tuffWake: '40' }, { id: 'ext', tab: { id: 1 } }), undefined);
  while (!replied) await sleep(5);
  assert.ok(performance.now() - t0 >= 35);
  const open = Array.from({ length: 70 }, () => ask({ tuffWake: 30 }, { id: 'ext', tab: { id: 1 }, reply: () => {} }));
  assert.equal(open.filter((v) => v === true).length, 64);
  await sleep(60);
  assert.equal(ask({ tuffWake: 1 }, { id: 'ext', tab: { id: 1 }, reply: () => {} }), true, 'room again once they are answered');
});
