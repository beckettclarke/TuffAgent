// Knowing when to stop (C4: converge.js) and keeping the checklist current
// (C5: PlanStore.tickNudge). Round sequences in, which hidden note comes out.
// Run with: node --test test/converge.test.mjs (test/unit.mjs runs it too).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONVERGE, callKind, keysOnlyLook, verifyRound, verifyStart } from '../../src/agent/converge.js';
import { PlanStore, PLAN_LIMITS } from '../../src/agent/plan.js';
import { BatchHint, BlockHint } from '../../src/agent/batch.js';

// Feed rounds ('E' edit, 'r' look, 'n' neutral, 'A' nothing) and collect [round, note] pairs.
function run(seq, plan = null, state = verifyStart()) {
  const notes = [];
  [...seq].forEach((c, i) => {
    const kinds = c === 'E' ? ['edit', 'look'] : c === 'r' ? ['look'] : c === 'n' ? ['neutral'] : [];
    const p = typeof plan === 'function' ? plan(i) : plan;
    const out = verifyRound(state, { kinds, plan: p });
    state = out.state;
    if (out.note) notes.push([i + 1, out.note]);
  });
  return { notes, state };
}
const closed = { total: 5, open: 0 }, open = { total: 5, open: 2 };

test('callKind: reads, moving around and waiting look; content changes edit; scripts and bookkeeping are neutral', () => {
  for (const [name, args] of [['read_page', {}], ['screenshot', { detail: 'fast' }], ['scroll', { direction: 'up' }], ['wait', { ms: 800 }],
    ['navigate', { url: 'reload' }], ['tab_open', { url: 'x' }], ['gdocs_read', {}], ['canva_read', {}], ['table', { action: 'read' }],
    ['clipboard', { action: 'read', system: true }], ['key', { keys: 'Meta+Up' }], ['key', { keys: 'PageUp*3 Escape' }], ['key', { keys: 'Meta+a' }],
    ['batch', { actions: [{ action: 'key', keys: 'PageUp*3' }] }]]) {
    assert.equal(callKind(name, args, true, 'ok'), 'look', `${name} ${JSON.stringify(args)}`);
  }
  for (const [name, args] of [['type', { text: 'x' }], ['paste', {}], ['gdocs_write', {}], ['gdocs_format', {}], ['menu', { path: ['Format', 'Image'] }],
    ['key', { keys: 'Enter' }], ['key', { keys: 'Meta+b' }], ['key', { keys: 'Hello' }], ['table', { action: 'write' }], ['clipboard', { action: 'write' }],
    ['batch', { actions: [{ action: 'type', ref: 'e1', text: 'v1' }, { action: 'click', ref: 'e2' }] }], ['output_file', {}], ['brand_new_tool', {}]]) {
    assert.equal(callKind(name, args, true, 'ok'), 'edit', `${name} ${JSON.stringify(args)}`);
  }
  for (const name of ['checklist', 'run_js', 'request_help']) assert.equal(callKind(name, {}, true, 'ok'), 'neutral', name);
  // A failed edit is still the editing phase, not progress; a failed read is still looking.
  assert.equal(callKind('type', { text: 'x' }, false, 'Error: no field'), 'neutral');
  assert.equal(callKind('screenshot', {}, false, 'Error: The page did not respond in 15s'), 'look');
  // A click: progress unless its result shows nothing happened.
  assert.equal(callKind('click', { ref: 'e5' }, true, 'Clicked [e5] button "Share"\n\nNew on screen:\n[e9] dialog'), 'edit');
  assert.equal(callKind('click', { x: 1, y: 2 }, true, 'Clicked (1, 2) on canvas\npixel_changed: false (mean delta 0)'), 'look');
  assert.equal(keysOnlyLook(''), false);
});

test('a finished checklist: the first note after verifyBudget rounds of checking, the firm one verifyFirm later, then nothing', () => {
  const { notes } = run('EE' + 'r'.repeat(CONVERGE.verifyBudget + CONVERGE.verifyFirm + 10), closed);
  assert.deepEqual(notes.map(([r]) => r), [2 + CONVERGE.verifyBudget, 2 + CONVERGE.verifyBudget + CONVERGE.verifyFirm]);
  assert.match(notes[0][1], /<verify_budget>Every checklist item is closed, and the last 8 rounds only read or checked\. Stop checking: give your final answer now/);
  assert.match(notes[0][1], /list anything you could not verify/);
  assert.match(notes[1][1], /Answer now: no more reads, screenshots or re-checks/);
  assert.doesNotMatch(notes[1][1], /unless something/);
});

test('an editing phase is never cut short: every edit sets the count back, and neutral rounds count for nothing', () => {
  // Seven looks, an edit, seven looks, script rounds in between: no note.
  assert.deepEqual(run('E' + 'rrrrrrrE' + 'rrrnnnnrrrr', closed).notes, []);
  // A run that keeps editing is never told to stop, however long it is.
  assert.deepEqual(run('ErrrErrrErrrErrrErrrErrrErrrErrr'.repeat(4), closed).notes, []);
  // After the first note, edits again: the firm note needs a whole new stretch.
  const { notes } = run('E' + 'r'.repeat(8) + 'E' + 'r'.repeat(13) + 'r', closed);
  assert.deepEqual(notes.map(([r]) => r), [9, 10 + 14]);
});

test('rounds count from when the checklist closes, not from the last edit', () => {
  // Edits, ten rounds of checking while items are still open, then the last item ticked.
  const plan = (i) => (i < 12 ? open : closed);
  const { notes } = run('EE' + 'r'.repeat(10) + 'n' + 'r'.repeat(8), plan);
  assert.deepEqual(notes.map(([r]) => r), [21]);
  assert.match(notes[0][1], /Every checklist item is closed/);
});

test('open items or no checklist: the longer openBudget, only once the run has edited, and the note says "if it is done"', () => {
  const { notes } = run('EEE' + 'r'.repeat(CONVERGE.openBudget + 2), open);
  assert.deepEqual(notes.map(([r]) => r), [3 + CONVERGE.openBudget]);
  assert.match(notes[0][1], /No edit in the last 12 rounds, only reads and checks \(the checklist still shows 2 open\)\. If the task is done, mark the finished items done, then give your final answer now/);
  assert.match(notes[0][1], /If part of it is still undone, do that instead of checking again/);
  const none = run('EEE' + 'r'.repeat(CONVERGE.openBudget + CONVERGE.verifyFirm), null).notes;
  assert.equal(none.length, 2);
  assert.doesNotMatch(none[0][1], /checklist/);
  assert.match(none[1][1], /Answer now unless something the task asked for is still undone/);
  // A research task (reads from start to end) or one with fewer than minEdits edits is never told to stop.
  assert.deepEqual(run('r'.repeat(60), null).notes, []);
  assert.deepEqual(run('EE' + 'r'.repeat(40), null).notes, []);
  assert.deepEqual(run('r'.repeat(40), { total: 3, open: 0 }).notes.map(([r]) => r), [8, 14], 'a closed checklist needs no edits');
});

test('a message from the user starts the budget again', () => {
  let { state } = run('EE' + 'r'.repeat(9), closed);
  assert.equal(state.notes, 1);
  state = verifyRound(state, { steered: true }).state;
  assert.equal(state.quiet, 0); assert.equal(state.notes, 0);
  const { notes } = run('r'.repeat(8), closed, state);
  assert.deepEqual(notes.map(([r]) => r), [8]);
  assert.match(notes[0][1], /^\n\n<verify_budget>Every checklist item is closed/);
});

test('the Docs 1.25.0 tail: told to answer 12 rounds after its last edit, instead of 24 more rounds of scrolling and screenshots', () => {
  // Round kinds from the export (scripts/analyze-rounds input), rounds 120–165: alt-text
  // attempts, then scrolling to the top, screenshots, an export fetch and a frozen page.
  // The 32-item checklist was set once and never ticked.
  const tail = 'EErrErEErEnErrrrrrrnErrrrrrrrrnrrrrrrrrrrrrrrrr';
  const { notes } = run(tail, { total: 32, open: 32 }, { quiet: 0, edits: 60, notes: 0 });
  assert.equal(notes.length, 2);
  const lastEdit = tail.lastIndexOf('E') + 1;
  assert.equal(notes[0][0] - lastEdit, CONVERGE.openBudget + 1, 'one script round in the stretch counts for nothing');
});

test('C5: six edits with no checklist change while items are open ask for ticks, once per stretch, twice a run at most', () => {
  const plan = new PlanStore();
  plan.apply({ set: ['doc: Create the doc', 'title: Title style', 'toc: Table of contents'] });
  for (let i = 0; i < PLAN_LIMITS.editsBeforeTick - 1; i++) { plan.noteEdit(i % 2 ? 'gdocs_format' : 'gdocs_write'); assert.equal(plan.tickNudge(), ''); }
  plan.noteEdit('gdocs_table');
  const text = plan.tickNudge();
  assert.match(text, /^\n\n<plan_reminder>6 edits have landed since the checklist \(rev 1\) last changed \(gdocs_write ×3, gdocs_format ×2, gdocs_table\), and it still shows 3 open: doc, title, toc\. With your next calls, mark done the items those edits finished \(checklist done:\[ids\]\)/);
  plan.noteEdit('type');
  assert.equal(plan.tickNudge(), '', 'once per stretch');
  plan.apply({ done: ['doc'] });
  assert.equal(plan.editsSinceRevision, 0);
  for (let i = 0; i < 6; i++) plan.noteEdit('type');
  assert.match(plan.tickNudge(), /6 edits have landed since the checklist \(rev 2\) last changed \(type ×6\), and it still shows 2 open: title, toc/);
  plan.apply({ done: ['title'] });
  for (let i = 0; i < 6; i++) plan.noteEdit('type');
  assert.equal(plan.tickNudge(), '', `at most ${PLAN_LIMITS.maxTickNudges} a run`);
  plan.beginTurn();
  for (let i = 0; i < 6; i++) plan.noteEdit('type');
  assert.notEqual(plan.tickNudge(), '', 'a new run has its own budget');
});

test('C5: nothing to ask with every item closed, no checklist, or while waiting on the user', () => {
  const plan = new PlanStore();
  for (let i = 0; i < 10; i++) plan.noteEdit('type');
  assert.equal(plan.tickNudge(), '', 'no checklist');
  plan.apply({ set: ['a: one'] });
  plan.apply({ done: ['a'] });
  for (let i = 0; i < 10; i++) plan.noteEdit('type');
  assert.equal(plan.editsSinceRevision, 0, 'edits after everything is closed are not counted');
  assert.equal(plan.tickNudge(), '');
  plan.apply({ add: ['b: two'] });
  plan.apply({ user_input_needed: true, reason: 'Which account?' });
  for (let i = 0; i < 10; i++) plan.noteEdit('type');
  assert.equal(plan.tickNudge(), '');
});

test('batch hint: said after two actions in a row that were both in view already, at most twice', () => {
  const h = new BatchHint();
  h.see('[e1] textbox "Answer"\n[e2] button "Submit"\n[Next](e3)');
  const act = (ref, text = 'Done', name = 'click', ok = true) => h.round([{ name, args: { ref }, ok, text }]);
  assert.equal(act('e1', 'Typed', 'type'), '');
  assert.equal(act('e2', 'New on screen:\n[e9] button "Continue"'), '', 'once is no pattern');
  // e9 came back with the last action: it could not have been batched.
  assert.equal(act('e9'), '');
  assert.match(act('e3'), /^\n\n<batch_tip>[\s\S]*one batch call/);
  for (let k = 0; k < 3; k++) assert.equal(act('e1'), '');
  assert.match(act('e2'), /<batch_tip>/, 'again after four more');
  for (let k = 0; k < 12; k++) assert.equal(act('e1'), '', 'and never a third time');
});

test('batch hint: batches, failures, reads and a new page do not count', () => {
  const h = new BatchHint();
  h.see('[e1] a [e2] b [f1e3] c');
  const seq = (list) => list.map(([name, ref, text = 'ok', ok = true]) => h.round([{ name, args: { ref }, ok, text }])).join('');
  assert.equal(seq([['click', 'e1'], ['click', 'e2'], ['batch'], ['click', 'e1'], ['click', 'e2']]), '');
  assert.equal(seq([['screenshot'], ['click', 'e1'], ['screenshot'], ['click', 'e2'], ['click', 'e1', 'Error', false]]), '');
  // On another page the same refs are other controls.
  const g = new BatchHint();
  g.see('[e1] a [e2] b');
  const nav = 'Clicked\nPage navigated → Next — https://a.test/2\n[e4] x';
  assert.equal(['e1', 'e2', 'e1', 'e2'].map((ref) => g.round([{ name: 'click', args: { ref }, ok: true, text: nav }])).join(''), '');
  // Several calls in one reply are already the fast way.
  assert.equal(h.round([{ name: 'click', args: { ref: 'e1' }, ok: true }, { name: 'click', args: { ref: 'e2' }, ok: true }]), '');
});

test('block hint: at the first single drag of a part, once more after four, never for batches or plain drags', () => {
  const h = new BlockHint();
  const one = (text, name = 'drag') => h.round([{ name, args: {}, ok: true, text }]);
  const on = 'Dragged [e5] g "ask" at (1, 2) to (3, 4) (now attached to “when clicked”)';
  assert.equal(one('Dragged (1, 2) on [e9] canvas to (3, 4)'), '', 'a canvas is no block editor');
  assert.match(one(on), /<blocks_tip>[\s\S]*ONE batch/);
  assert.equal(one(on) + one(on) + one(on), '');
  assert.equal(one(`Ran 2 of 2 actions in order:\n1. ${on}\n2. ${on}`, 'batch'), '', 'several at once is the fast way');
  assert.equal(one(on) + one(on) + one(on), '');
  assert.match(one(on), /<blocks_tip>/);
  for (let k = 0; k < 9; k++) assert.equal(one(on), '');
});
