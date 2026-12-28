// Timers in a hidden tab: content.js asks the panel to wake it (tuffWake) while
// its page is hidden, keeping its own timer as the fallback; tools.js answers
// only for tabs it works in. Real-browser timings: scripts/check-hidden-tab.mjs.
// Every timer here runs on a clock the test moves (test/virtual-clock.mjs), so
// times and message counts don't depend on how busy the machine is.
// Run with: node --test test/hidden-timers.test.mjs (test/unit.mjs runs it too).
import { listeners } from '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { timerClock } from '../helpers/virtual-clock.mjs';

const { exec, agent, bindRun } = await import('../../src/tools/tools.js');

// content.js's timer block, run on its own with a stand-in page and browser.
// The page's plain timer is slowed by `late` ms, as a hidden tab's is.
function pageTimers({ clock, hidden = true, late = 1000, send }) {
  const src = readFileSync(new URL('../../src/content/content.js', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('  // ── Timers in a hidden tab ──'), src.indexOf('  const HOST_ID'));
  assert.ok(block.length > 200, 'timer block found');
  const g = { setTimeout: (fn, ms) => clock.setTimeout(fn, ms + late), clearTimeout: (t) => clock.clearTimeout(t) };
  const doc = { hidden };
  const chrome = { runtime: { id: 'ext', sendMessage: send } };
  const perf = { now: clock.now };
  return new Function('globalThis', 'document', 'chrome', 'performance', `${block}\nreturn { setTimeout, clearTimeout, backgroundHint };`)(g, doc, chrome, perf);
}
// The panel's side: answers after the asked time, on the same clock. `open`
// counts requests not yet answered.
function panel(clock) {
  const p = { log: [], open: 0, maxOpen: 0 };
  p.send = (m) => {
    p.log.push(m.tuffWake);
    p.maxOpen = Math.max(p.maxOpen, ++p.open);
    return new Promise((r) => clock.setTimeout(() => { p.open--; r(true); }, m.tuffWake));
  };
  return p;
}

test('hidden page: a timer fires when the panel wakes it, not when the throttled timer would', async () => {
  const clock = timerClock(), p = panel(clock);
  const T = pageTimers({ clock, send: p.send });
  let at = -1;
  T.setTimeout(() => { at = clock.now(); }, 60);
  await clock.advance(2000);
  assert.equal(at, 60);
  assert.deepEqual(p.log, [60]);
});

test('hidden page: one wake request covers a quiet wait restarted many times', async () => {
  const clock = timerClock(), p = panel(clock);
  const T = pageTimers({ clock, send: p.send });
  // An 80 ms quiet wait, restarted every 10 ms for 100 ms: due at 180.
  let fired = 0, at = -1, h = T.setTimeout(() => fired++, 80);
  for (let i = 0; i < 10; i++) {
    await clock.advance(10);
    T.clearTimeout(h);
    h = T.setTimeout(() => { fired++; at = clock.now(); }, 80);
  }
  await clock.advance(2000);
  assert.equal(fired, 1);
  assert.equal(at, 180);
  // The first request, then one each time a wake finds the wait moved on (at 80
  // and 150): never one per restart, and never two waiting at once.
  assert.deepEqual(p.log, [80, 70, 30]);
  assert.equal(p.maxOpen, 1);
});

// A wake that comes before the moved wait is due asks again for the new time,
// which is always more than half a quiet period ahead: so a wait restarted
// for a long time costs at most two requests per quiet period, one at a time.
test('hidden page: a quiet wait restarted for a long time asks at most twice per quiet period', async () => {
  // Changes every `every` ms for 3 s.
  for (const every of [10, 30, 45, 70, 79]) {
    const clock = timerClock(), p = panel(clock);
    const T = pageTimers({ clock, send: p.send });
    let fired = 0, h = T.setTimeout(() => fired++, 80);
    for (let t = every; t <= 3000; t += every) {
      await clock.advance(every);
      T.clearTimeout(h);
      h = T.setTimeout(() => fired++, 80);
    }
    await clock.advance(2000);
    assert.equal(fired, 1);
    assert.ok(p.log.length <= 2 * 3000 / 80 + 1, `every ${every} ms: ${p.log.length} requests`);
    assert.ok(Math.min(...p.log) > 40, `every ${every} ms: shortest wake ${Math.min(...p.log)} ms`);
    assert.equal(p.maxOpen, 1);
  }
});

test('hidden page: with no panel to answer, the page\'s own timer still fires, and asking stops for a while', async () => {
  const clock = timerClock();
  let asked = 0;
  const T = pageTimers({ clock, late: 150, send: async () => { asked++; throw new Error('Receiving end does not exist'); } });
  let at = -1;
  T.setTimeout(() => { at = clock.now(); }, 20);
  await clock.advance(1000);
  assert.equal(at, 170, 'fell back to the plain timer');
  T.setTimeout(() => { at = clock.now(); }, 20);
  await clock.advance(1000);
  assert.equal(at, 1000 + 170);
  assert.equal(asked, 1);
});

test('hidden page: a cleared timer fires from neither; a visible page never asks', async () => {
  const clock = timerClock(), p = panel(clock);
  let T = pageTimers({ clock, late: 100, send: p.send });
  let fired = 0;
  T.clearTimeout(T.setTimeout(() => fired++, 20));
  await clock.advance(1000);
  assert.equal(fired, 0);
  T = pageTimers({ clock, hidden: false, late: 0, send: p.send });
  const n = p.log.length;
  T.setTimeout(() => fired++, 10);
  await clock.advance(100);
  assert.equal(fired, 1);
  assert.equal(p.log.length, n);
});

test('a background tab that focus emulation shows as visible is woken too', async () => {
  const clock = timerClock(), p = panel(clock);
  const T = pageTimers({ clock, hidden: false, send: p.send });
  T.backgroundHint(true);
  let at = -1;
  T.setTimeout(() => { at = clock.now(); }, 30);
  await clock.advance(2000);
  assert.equal(at, 30);
  assert.equal(p.log.length, 1);
});

test('panel: wakes are answered only for tabs it works in, from the extension itself, a bounded number at a time', async (t) => {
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
  // The panel's own timers, from here on, run on node:test's clock.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let replied = 0;
  assert.equal(ask({ tuffWake: 40 }, { id: 'ext', tab: { id: 1 }, reply: () => replied++ }), true);
  assert.equal(ask({ tuffWake: 40 }, { id: 'other', tab: { id: 1 } }), undefined, 'another extension');
  assert.equal(ask({ tuffWake: 40 }, { id: 'ext', tab: { id: 7 } }), undefined, 'a tab this panel does not work in');
  assert.equal(ask({ tuffWake: '40' }, { id: 'ext', tab: { id: 1 } }), undefined);
  t.mock.timers.tick(39);
  assert.equal(replied, 0, 'not before the asked time');
  t.mock.timers.tick(1);
  assert.equal(replied, 1, 'at the asked time');
  const open = Array.from({ length: 70 }, () => ask({ tuffWake: 30 }, { id: 'ext', tab: { id: 1 }, reply: () => {} }));
  assert.equal(open.filter((v) => v === true).length, 64);
  t.mock.timers.tick(30);
  assert.equal(ask({ tuffWake: 1 }, { id: 'ext', tab: { id: 1 }, reply: () => {} }), true, 'room again once they are answered');
  t.mock.timers.tick(1);
});
