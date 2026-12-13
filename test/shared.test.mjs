// Two panels at once (shared.js, A9): a panel tells its own storage writes coming
// back apart from another window's panel, and takes the other panel's in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sharedWrites, mergeDrafts } from '../shared.js';

test('shared: this panel’s own writes coming back are not taken for another panel’s', () => {
  const w = sharedWrites();
  w.note('memory', [{ id: 'a' }]);
  assert.equal(w.foreign('memory', [{ id: 'a' }]), false);
  // The other panel then adds a note: that one is taken in.
  assert.equal(w.foreign('memory', [{ id: 'a' }, { id: 'b' }]), true);
  assert.equal(w.foreign('settings', { theme: 'dark' }), true, 'nothing written here yet');
});

test('shared: quick writes come back in order, and seeing a later one clears the earlier', () => {
  const w = sharedWrites();
  w.note('settings', { instructions: 'a' });
  w.note('settings', { instructions: 'ab' });
  w.note('settings', { instructions: 'abc' });
  // The first one coming back is still ours, even though this panel has moved on.
  assert.equal(w.foreign('settings', { instructions: 'a' }), false);
  assert.equal(w.foreign('settings', { instructions: 'abc' }), false);
  // 'ab' was passed over, so if it shows up now another panel wrote it.
  assert.equal(w.foreign('settings', { instructions: 'ab' }), true);
});

test('shared: a write of the value storage already has is not waited for', () => {
  const w = sharedWrites();
  w.note('stats', { tokens: 1 });
  assert.equal(w.foreign('stats', { tokens: 1 }), false);
  // Same value again: storage sends no change, so nothing is left pending...
  w.note('stats', { tokens: 1 });
  // ...and the other panel writing it later is not mistaken for this one.
  assert.equal(w.foreign('stats', { tokens: 2 }), true);
  assert.equal(w.foreign('stats', { tokens: 1 }), true);
});

test('shared: only the last writes are remembered', () => {
  const w = sharedWrites({ keep: 2 });
  for (const n of [1, 2, 3]) w.note('prompts', [n]);
  assert.equal(w.foreign('prompts', [1]), true);
  assert.equal(w.foreign('prompts', [3]), false);
});

test('shared: another panel’s drafts come in, except the one this composer is on', () => {
  assert.deepEqual(mergeDrafts({ c1: 'theirs', c2: 'other' }, { c1: 'mine' }, 'c1'), { c1: 'mine', c2: 'other' });
  assert.deepEqual(mergeDrafts({ c1: 'theirs' }, {}, 'c2'), { c1: 'theirs' });
  // A new chat has no id: its draft is under ''.
  assert.deepEqual(mergeDrafts({ '': 'theirs' }, { '': 'mine' }, null), { '': 'mine' });
  assert.deepEqual(mergeDrafts(undefined, { x: 'mine' }, 'y'), {});
});
