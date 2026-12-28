// Two panels at once (shared.js, A9): a panel tells its own storage writes coming
// back apart from another window's panel, and takes the other panel's in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sharedWrites, mergeDrafts, lockFor, debuggerClaims, runClaims } from '../../src/storage/shared.js';

test('shared: this panel’s own writes coming back are not taken for another panel’s', () => {
  const w = sharedWrites();
  w.note('memory', [{ id: 'a' }]);
  assert.equal(w.foreign('memory', [{ id: 'a' }]), false);
  // The other panel then adds a note: that one is taken in.
  assert.equal(w.foreign('memory', [{ id: 'a' }, { id: 'b' }]), true);
  assert.equal(w.foreign('settings', { theme: 'dark' }), true, 'nothing written here yet');
});

test('shared: own writes come back as ours even with their keys reordered', () => {
  // Chrome returns stored objects with keys sorted, so the settings came back looking like
  // another panel's and every change re-opened Settings at the top.
  const w = sharedWrites();
  w.note('settings', { theme: 'dark', capRunCost: 2, pick: { zeta: 1, alpha: [{ y: 1, b: 2 }] } });
  assert.equal(w.foreign('settings', { capRunCost: 2, pick: { alpha: [{ b: 2, y: 1 }], zeta: 1 }, theme: 'dark' }), false);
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

// A stand-in for navigator.locks: exclusive, named, with ifAvailable and query.
function fakeLocks() {
  const queues = new Map(), held = new Set();
  const request = (name, opts, fn) => {
    if (typeof opts === 'function') { fn = opts; opts = {}; }
    if (opts.ifAvailable && held.has(name)) return Promise.resolve(fn(null));
    const prev = queues.get(name) || Promise.resolve();
    const run = prev.then(async () => { held.add(name); try { return await fn({ name }); } finally { held.delete(name); } });
    queues.set(name, run.catch(() => {}));
    return run;
  };
  return { request, query: async () => ({ held: [...held].map((name) => ({ name })) }) };
}

for (const [label, locks] of [['Web Locks', fakeLocks()], ['no Web Locks', null]]) {
  test(`shared: locked read-then-writes of the chats index keep every row (${label})`, async () => {
    const withLock = lockFor(locks);
    let store = [];
    const tick = () => new Promise((r) => setTimeout(r, Math.random() * 3));
    const save = (id) => withLock('tuff-chats', async () => { const now = store; await tick(); store = [{ id }, ...now.filter((c) => c.id !== id)]; });
    await Promise.all(Array.from({ length: 20 }, (_, i) => save('c' + i)));
    assert.equal(store.length, 20);
  });
}

test('shared: lockFor keeps going after a call throws', async () => {
  const withLock = lockFor(null);
  await assert.rejects(withLock('k', async () => { throw new Error('x'); }));
  assert.equal(await withLock('k', async () => 7), 7);
});

test('shared: a debugger claim held by another panel is seen; one\'s own and a dropped one are not', async () => {
  const locks = fakeLocks();
  const a = debuggerClaims(locks), b = debuggerClaims(locks);
  a.hold(5);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(await b.othersHold(5), true);
  assert.equal(await a.othersHold(5), false);
  assert.equal(await b.othersHold(6), false);
  a.drop(5);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(await b.othersHold(5), false);
  assert.equal(await debuggerClaims(null).othersHold(5), false);
});

// A stand-in for a chrome.storage area.
function fakeStore() {
  const data = {};
  return {
    data,
    get: async (k) => (k in data ? { [k]: data[k] } : {}),
    set: async (o) => { Object.assign(data, o); },
    remove: async (k) => { delete data[k]; },
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('shared: a chat run by another panel is seen until its run ends, not by the panel running it', async () => {
  const locks = fakeLocks(), store = fakeStore();
  const a = runClaims({ locks, store, me: 'a', beat: 1e9 }), b = runClaims({ locks, store, me: 'b', beat: 1e9 });
  a.hold('c1');
  await tick();
  assert.equal(await b.othersRun('c1'), true);
  assert.equal(await a.othersRun('c1'), false);
  assert.equal(await b.othersRun('c2'), false);
  let woke = false;
  const freed = b.freed('c1').then(() => { woke = true; });
  await tick();
  assert.equal(woke, false, 'still running');
  a.drop('c1');
  await freed;
  assert.equal(woke, true);
  assert.equal(await b.othersRun('c1'), false);
  assert.ok(!('liveRun:c1' in store.data));
});

test('shared: a panel that died mid-run leaves no claim another panel of its kind waits on', async () => {
  // The heartbeat is still in storage but its lock is gone (the window closed): Resume at once.
  const locks = fakeLocks(), store = fakeStore();
  store.data['liveRun:c1'] = { at: Date.now(), by: 'gone', priv: false };
  assert.equal(await runClaims({ locks, store, me: 'b' }).othersRun('c1'), false);
});

test('shared: a private window\'s run is seen by its heartbeat while fresh, then not', async () => {
  // Its locks can't be seen from here (Firefox keeps a private window's apart).
  let now = 1000;
  const store = fakeStore();
  const a = runClaims({ locks: fakeLocks(), store, me: 'a', priv: true, now: () => now, beat: 1e9, stale: 60000 });
  const b = runClaims({ locks: fakeLocks(), store, me: 'b', priv: false, now: () => now, stale: 60000 });
  a.hold('c1');
  await tick();
  assert.equal(await b.othersRun('c1'), true);
  now += 59000;
  assert.equal(await b.othersRun('c1'), true);
  now += 2000;
  assert.equal(await b.othersRun('c1'), false, 'stale: that window died');
  a.drop('c1');
  // Without Web Locks at all, the heartbeat alone decides.
  now = 5000;
  const c = runClaims({ locks: null, store, me: 'c', now: () => now, beat: 1e9 });
  const d = runClaims({ locks: null, store, me: 'd', now: () => now });
  c.hold('c2');
  await tick();
  assert.equal(await d.othersRun('c2'), true);
  assert.equal(await c.othersRun('c2'), false);
  c.drop('c2');
  await tick();
  assert.equal(await d.othersRun('c2'), false);
});
