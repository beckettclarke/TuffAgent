// Stall signals against what three real runs did (the tool sequences below are
// cut from their exports; no page text, only tool names and result shapes).
// The watch tells the model, and shows the user a "Stuck?" row, at most four
// times a run: a signal spent on a run that is going well is one a stuck run
// later doesn't get.
// Run with: node --test test/stall-signals.test.mjs (test/unit.mjs runs it too).
import test from 'node:test';
import assert from 'node:assert/strict';
import { StallWatch, ScriptLoop, changedSomething, advisoryText, isSelectionKeys, isPageRejection } from '../../src/agent/stall.js';

const feed = (w, calls) => { let last = null; for (const [name, text = 'ok', args = {}] of calls) last = w.finish({ name, args: { ...args, n: Math.random() }, ok: true, text }) || last; return w.pending; };
const shot = ['screenshot', 'Area screenshot of Page — view_id 3; 1024×720 image'];
const blind = (name) => [name, `${name === 'drag' ? 'Dragged' : 'Clicked'} (396, 337) on [e547] canvas\nscreenshotSkipped=true; pixel_changed=null; application outcome unknown`];
const seen = (name) => [name, `${name === 'drag' ? 'Dragged' : 'Clicked'} (676, 617) on [e547] canvas\n\nFresh view:\nScreenshot of Page — view_id 24`];

test('reading a canvas is not a loop: six crops among ten clicks that did their job say nothing', () => {
  // Gauntlet Hard, 1.19.1, 382 s in: a road map read in crops and a route clicked,
  // every answer so far correct. It got "Stop repeating this edit/undo/screenshot loop".
  const w = new StallWatch({ now: () => 0 });
  const calls = [shot, shot, shot, shot, ['consult', 'Expert answered: …'], ...Array(8).fill(blind("click")), seen('click'), ['click', 'Clicked [e553] button "Submit"\n\nNew text:\n· Correct.'], ['consult', 'Expert answered: …'], shot, shot];
  assert.equal(calls.length, 18);
  assert.equal(feed(w, calls), null);
});

test('more looking than doing is the loop: ten screenshots for four drags', () => {
  // The same run, 660 s in, on the curve it never matched.
  const w = new StallWatch({ now: () => 0, consult: true });
  const calls = [shot, shot, ['run_js', '{"P1":[640.5,502.8]}'], blind('drag'), seen('drag'), shot, shot, ['run_js', '{"P1":[589.2,530.2]}'], blind('drag'), seen('drag'), shot, shot, shot, shot, shot, ['batch', 'Ran 2 of 2 actions in order:\n1. Typed "59" into [e556]\n2. Clicked [e558]'], shot, shot];
  assert.equal(calls.filter((c) => c === shot).length, 11);
  const sig = feed(w, calls);
  assert.equal(sig.kind, 'looking');
  assert.match(sig.text, /^11 of the last 18 calls were screenshots \(screenshot ×11, drag ×4, run_js ×2, batch ×1\)\.$/);
  const advice = w.advice();
  assert.match(advice, /<stall_advisory kind="looking">/);
  assert.match(advice, /More looking than doing\. Act on what the views already show, take several areas in one screenshot \(regions\), or skip this item/);
  assert.match(advice, /consult the expert once with last_view:true/, 'with the expert on, where and what are its questions');
  assert.doesNotMatch(advice, /undo|dedicated tool, menu, or direct dialog/, 'the editing advice does not fit a canvas');
  assert.doesNotMatch(advisoryText({ kind: 'looking', text: 'x' }), /consult/);
});

test('an undo loop is still thrash, with the editing advice', () => {
  const w = new StallWatch({ now: () => 0 });
  const undo = ['key', 'Pressed Meta+z\n\nNew on screen:\n[e1] x', { keys: 'Meta+z' }];
  const sig = feed(w, [['gdocs_format', 'Done'], undo, ['gdocs_format', 'Done'], undo]);
  assert.equal(sig.kind, 'thrash');
  assert.match(w.advice(), /Stop repeating this edit\/undo loop: switch to a different tool or UI route/);
});

test('a script used as a calculator is not an action that changed nothing', () => {
  // The quiz run of 2026-11-23 (10 of 10 right, 77 s): type an answer, Next page,
  // work the next one out in run_js. Replayed through the 1.22.0 watch it was told
  // at 44 s that "4 of the last 8 actions changed nothing on the page".
  assert.equal(changedSomething('run_js', true, '893'), null);
  assert.equal(changedSomething('run_js', true, '{\n "num": "115552256"\n}'), null);
  assert.equal(changedSomething('run_js', false, 'Error: x is not defined'), false, 'a failed call is still a failed call');
  const w = new StallWatch({ now: () => 0 });
  const typed = ['type', 'Typed "43" into [e53] textbox "Answer:"\n\nChanged:\n[e53] textbox "Answer:" value="43"'];
  const next = ['click', 'Clicked [e55] button "Next page"\n\nNew text:\n· Question 3 Not yet answered'];
  const sum = ['run_js', '51205'];
  assert.equal(feed(w, [typed, next, sum, typed, next, sum, sum, typed, next, sum, sum, typed, next, sum, typed, next]), null);
});

test('a click that puts the caret in a text field is not an action that changed nothing', () => {
  assert.equal(changedSomething('click', true, 'Clicked [e47] textbox "Write your prompt"'), null);
  assert.equal(changedSomething('click', true, 'Clicked [e9] combobox "Country"'), null);
  assert.equal(changedSomething('click', true, 'Clicked [f1e9] textbox "Card number"'), null);
  // A button that did nothing still counts, and so does a field click the page answered.
  assert.equal(changedSomething('click', true, 'Clicked [e5] button "Save"'), false);
  assert.equal(changedSomething('click', true, 'Clicked [e47] textbox "Search"\n\nNew on screen:\n[e60] option "Recent"'), true);
  // The chat run of 2026-11-10: focus the box, paste, check, switch tab, again.
  const w = new StallWatch({ now: () => 0 });
  const focus = ['click', 'Clicked [e47] textbox "Write your prompt"'];
  const tab = ['tab_switch', 'Current tab is now [1] Quiz'];
  const js = ['run_js', '{ "files": 2 }'];
  assert.equal(feed(w, [tab, js, tab, focus, js, tab, js, tab, focus, js, tab, js, tab, focus, js, tab, focus, js]), null);
});

test('actions that visibly did nothing still raise no-change', () => {
  const w = new StallWatch({ now: () => 0 });
  const dead = ['click', 'Clicked [e5] button "Save"'];
  const sig = feed(w, Array(8).fill(dead));
  assert.equal(sig.kind, 'no-change');
});

test('selection keystrokes (Shift+Arrow / Meta+Shift+Arrow) do not trigger no-change stall', () => {
  assert.equal(isSelectionKeys('key', { keys: 'Meta+Shift+ArrowRight*8' }), true);
  assert.equal(isSelectionKeys('key', { keys: 'Shift+ArrowDown*3 Shift+End' }), true);
  assert.equal(isSelectionKeys('key', { keys: 'ArrowDown' }), false);
  assert.equal(isSelectionKeys('key', { keys: 'Meta+a' }), false);
  assert.equal(changedSomething('key', true, 'Pressed Meta+Shift+ArrowRight*8', { keys: 'Meta+Shift+ArrowRight*8' }), null);
  const w = new StallWatch({ now: () => 0 });
  const sel = ['key', 'Pressed Meta+Shift+ArrowRight*5', { keys: 'Meta+Shift+ArrowRight*5' }];
  assert.equal(feed(w, Array(8).fill(sel)), null);
});

test('a scroll that moved changed something; one that did not move changed nothing', () => {
  const moved = 'Scrolled the page down; position 1400/20000\n\nOn screen now:\n[e41] article "Post 2"';
  const stuck = 'Scrolled the page down; position 20000/20000 (at bottom) — it did not move (nothing more that way, or the wrong scroll area: pass ref of the list to scroll it)';
  assert.equal(changedSomething('scroll', true, moved, { direction: 'down' }), true);
  assert.equal(changedSomething('scroll', true, stuck, { direction: 'down' }), false);
  assert.equal(changedSomething('scroll', true, 'Scrolled [e3] list down; position 300/900 — DOM position did not move; sent a 3 wheel to [e3] list (visual outcome is not proven)'), false);
  // Eight scrolls down a feed, each moving: no "changed nothing" advice.
  const w = new StallWatch({ now: () => 0 });
  const calls = Array.from({ length: 8 }, (_, i) => ['scroll', `Scrolled the page down; position ${700 * (i + 1)}/20000\n\nOn screen now:\n[e${40 + i}] article "Post ${i}"`]);
  assert.equal(feed(w, calls), null);
  // The same eight at the bottom, not moving, are.
  const w2 = new StallWatch({ now: () => 0 });
  assert.equal(feed(w2, Array(8).fill(['scroll', stuck])).kind, 'no-change');
});

test('same-page fires on ineffective/rejected actions even when every tool returns ok:true, and stays quiet on healthy long work', () => {
  assert.equal(isPageRejection('Clicked [e584] button "Submit"\n\nNew text:\n· Tries\n· Not quite. 2 tries left.'), true);
  assert.equal(isPageRejection('Clicked [e584] button "Submit"\n\nNew text:\n· Correct (try 3).'), false);
  // Static prose outside "New text:" never counts as a page rejection.
  assert.equal(isPageRejection('Page context:\nIf your answer is incorrect, try again.'), false);

  let t = 0;
  const w = new StallWatch({ now: () => t, consult: true });
  const page = 'https://bench.test/?level=hard';
  const heading = 'Match the curve';
  // Two missed drags (pixel_changed=false) + one rejected submit over >2.5 min -> fires same-page.
  w.finish({ name: 'drag', args: { x: 1, y: 2 }, ok: true, text: 'Dragged (1, 2)\nNote: pixel_changed=false — nothing moved.', page, heading });
  t += 60_000;
  w.finish({ name: 'batch', args: { actions: [] }, ok: true, text: 'Ran 2 of 2 actions in order:\n1. Dragged\nNote: pixel_changed=false — nothing moved.', page, heading });
  t += 100_000;
  const sig = w.finish({ name: 'click', args: { ref: 'e584' }, ok: true, text: 'Clicked [e584] button "Submit"\n\nNew text:\n· Not quite. 2 tries left.', page, heading });
  assert.equal(sig?.kind, 'same-page');
  assert.match(sig.text, /3 ineffective or rejected actions/);
  const advice = w.advice();
  assert.match(advice, /<stall_advisory kind="same-page">/);
  assert.match(advice, /switch strategy/);

  // A healthy long editor run on one page and heading (no errors, no no-op actions, no rejections) never fires.
  let t2 = 0;
  const wOk = new StallWatch({ now: () => t2 });
  for (let i = 0; i < 30; i++) {
    t2 += 15_000;
    const r = wOk.finish({ name: 'gdocs_insert', args: { i }, ok: true, text: 'Inserted paragraph', page: 'https://docs.google.com/document/d/abc', heading: 'Report' });
    assert.equal(r, null);
  }
});

test('scripts that each find something new are not a loop; failed and repeated ones are', () => {
  const js = (l, n, over = {}) => l.note({ name: 'run_js', sig: `run_js ${n}`, text: `{"found":"block number ${n} at x ${n * 10}, y 200"}`, ...over });
  const l = new ScriptLoop();
  for (let i = 0; i < 30; i++) assert.equal(js(l, i), false);
  assert.equal(js(l, 31, { ok: false, text: 'Error: SyntaxError' }), true);
  assert.equal(js(l, 3), true, 'the same script again');
  assert.equal(js(l, 32, { text: '{"found":"block number 4 at x 40, y 200"}' }), true, 'another script, the same answer');
  // Short answers say nothing: many scripts return true.
  assert.equal(js(l, 33, { text: 'true' }), false);
  assert.equal(js(l, 34, { text: 'true' }), false);
  // An edit changes the page, so asking again is fair.
  assert.equal(l.note({ name: 'click', edited: true }), false);
  assert.equal(js(l, 3), false);
});

test('a block that attached is a change; one dropped loose is not called one', () => {
  assert.equal(changedSomething('drag', true, 'Dragged [e1] g "+" to (5, 5) (now attached to “ask … and wait”)\npixel_changed: null'), true);
  assert.equal(changedSomething('drag', true, 'Dragged [e1] g "+" to (5, 5) (dropped on “if then” but not attached to it: it lies loose)\npixel_changed: null'), null);
});
