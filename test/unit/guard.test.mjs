// The loop guard counts an identical mutating call as a repeat only when the
// one before it had no new effect: scrolling a feed or clicking "Next page"
// goes on, a call that keeps changing nothing (or toggles the same thing on
// and off) is still stopped, and identical changing calls have a ceiling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCallGuard } from '../../src/agent/guard.js';

const call = (g, name, args, text) => { g.beginCall(name, args); g.endCall(name, args, true, text); };

test('scrolling a feed and clicking Next page are not loops while each shows something new', () => {
  const g = createCallGuard();
  for (let i = 0; i < 12; i++) {
    call(g, 'scroll', { direction: 'down' }, `Scrolled the page down; position ${700 * (i + 1)}/20000\n\nOn screen now:\n[e${40 + i}] article "Post ${i}"`);
    call(g, 'get_text', {}, `page text ${i}`);
  }
  for (let i = 0; i < 8; i++) call(g, 'click', { target: 'Next page' }, `Clicked [e9] link "Next page"\nURL changed → https://shop.test/?page=${i + 2}\n\nNew on screen:\nItem ${i * 10}`);
});

test('an identical call that changes nothing is refused on the 4th, as before', () => {
  const g = createCallGuard();
  for (let i = 0; i < 3; i++) call(g, 'click', { ref: 'e1' }, 'Clicked [e1] button "Save"');
  assert.throws(() => g.beginCall('click', { ref: 'e1' }), /LOOP_DETECTED/);
  // At the bottom of the feed a scroll stops moving: three more and it is stopped.
  const s = createCallGuard();
  call(s, 'scroll', { direction: 'down' }, 'Scrolled down 700px\n\nNew on screen:\n[e50] article "Last"');
  for (let i = 0; i < 3; i++) call(s, 'scroll', { direction: 'down' }, 'Scrolled the page down; position 20000/20000 (at bottom) — it did not move (nothing more that way, or the wrong scroll area: pass ref of the list to scroll it)\n\nOn screen now:\n[e50] article "Last"');
  assert.throws(() => s.beginCall('scroll', { direction: 'down' }), /LOOP_DETECTED/);
});

test('a toggle switched on and off forever is stopped', () => {
  const g = createCallGuard();
  const on = 'Clicked [e4] checkbox "Dark mode"\n\nChanged: [e4] checkbox "Dark mode" checked', off = 'Clicked [e4] checkbox "Dark mode"\n\nChanged: [e4] checkbox "Dark mode" not checked';
  let n = 0;
  assert.throws(() => { for (;;) { n++; call(g, 'click', { ref: 'e4' }, n % 2 ? on : off); } }, /LOOP_DETECTED/);
  assert.equal(n, 6, 'two new results, then three that were seen before, then refused');
});

test('identical calls that keep changing the page stop at the ceiling', () => {
  const g = createCallGuard();
  for (let i = 0; i < 30; i++) call(g, 'scroll', { direction: 'down' }, `Scrolled\n\nNew on screen:\nrow ${i}`);
  assert.throws(() => g.beginCall('scroll', { direction: 'down' }), /LOOP_DETECTED — scroll was already called 30 times/);
});

test('Docs edits keep counting every identical call', () => {
  const g = createCallGuard();
  for (let i = 0; i < 3; i++) call(g, 'gdocs_format', { text: 'x', bold: true }, `Changed: bold ${i}`);
  assert.throws(() => g.beginCall('gdocs_format', { text: 'x', bold: true }), /LOOP_DETECTED/);
});

test('a call whose result is unknown (no text) counts as before', () => {
  const g = createCallGuard();
  for (let i = 0; i < 3; i++) { g.beginCall('scroll', { direction: 'down' }); g.endCall('scroll', { direction: 'down' }, true); }
  assert.throws(() => g.beginCall('scroll', { direction: 'down' }), /LOOP_DETECTED/);
});
