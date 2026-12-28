// Earlier versions of edited messages (versions.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutVersion, switchVersion, pruneVersions, versionOf } from '../../src/panel/versions.js';
import { buildHistory } from '../../src/tools/visual.js';
import { readChatExport } from '../../src/storage/chatimport.js';

let k = 0;
const id = () => `v${++k}`;
const u = (t) => ({ role: 'user', content: t, _display: t });
const a = (t) => ({ role: 'assistant', content: t });
const texts = (msgs) => msgs.map((m) => m.content);
// An edit: cut at `at`, then the new message is pushed with the group.
function edit(state, at, text) {
  const r = cutVersion(state.messages, at, state.alts, id);
  return { messages: [...r.messages, { ...u(text), _alt: r.alt }, a(`answer to ${text}`)], alts: r.alts };
}
const sw = (state, at, to) => switchVersion(state.messages, at, to, state.alts, id);

test('versions: an edit keeps what it replaced; switching brings it back', () => {
  let s = { messages: [u('hi'), a('hello'), u('book Lisbon'), a('booked Lisbon'), u('thanks'), a('np')], alts: {} };
  s = edit(s, 2, 'book Porto');
  assert.deepEqual(texts(s.messages), ['hi', 'hello', 'book Porto', 'answer to book Porto']);
  assert.deepEqual(versionOf(s.messages[2]), { n: 2, of: 2 });
  s = sw(s, 2, 0);
  assert.deepEqual(texts(s.messages), ['hi', 'hello', 'book Lisbon', 'booked Lisbon', 'thanks', 'np']);
  assert.deepEqual(versionOf(s.messages[2]), { n: 1, of: 2 });
  s = sw(s, 2, 1);
  assert.deepEqual(texts(s.messages), ['hi', 'hello', 'book Porto', 'answer to book Porto']);
  assert.equal(Object.keys(s.alts).length, 1, 'one hidden version stored, no copies left behind');
  assert.equal(sw(s, 2, 1), null, 'switching to the one shown does nothing');
  assert.equal(sw(s, 2, 5), null);
  assert.equal(sw(s, 0, 0), null, 'a message without versions');
});

test('versions: a new version goes last, also when an earlier one is shown', () => {
  let s = { messages: [u('A'), a('a')], alts: {} };
  s = edit(s, 0, 'B');
  s = edit(s, 0, 'C');
  s = sw(s, 0, 0);
  assert.equal(s.messages[0].content, 'A');
  s = edit(s, 0, 'D');
  assert.deepEqual(versionOf(s.messages[0]), { n: 4, of: 4 });
  const seen = [0, 1, 2, 3].map((i) => (i === 3 ? s : sw(s, 0, i)).messages[0].content);
  assert.deepEqual(seen, ['A', 'B', 'C', 'D']);
});

test('versions: an edit inside a version stays with that version', () => {
  let s = { messages: [u('one'), a('1'), u('two'), a('2')], alts: {} };
  s = edit(s, 2, 'two-b');            // group on message 2
  s = edit(s, 0, 'uno');              // group on message 0; the whole branch is kept
  assert.deepEqual(texts(s.messages), ['uno', 'answer to uno']);
  s = sw(s, 0, 0);
  assert.deepEqual(texts(s.messages), ['one', '1', 'two-b', 'answer to two-b']);
  assert.deepEqual(versionOf(s.messages[2]), { n: 2, of: 2 }, 'the inner group came back with its branch');
  s = sw(s, 2, 0);
  assert.deepEqual(texts(s.messages), ['one', '1', 'two', '2']);
  assert.equal(Object.keys(pruneVersions(s.messages, s.alts)).length, Object.keys(s.alts).length, 'every stored version is still reachable');
});

test('versions: only the shown version goes to the model', () => {
  let s = { messages: [u('secret old ask'), a('old answer')], alts: {} };
  s = edit(s, 0, 'new ask');
  const { out } = buildHistory(s.messages);
  assert.ok(!JSON.stringify(out).includes('secret old ask'));
  assert.ok(out.every((m) => !('_alt' in m)));
});

test('versions: lost pieces leave their group; unreferenced ones are dropped', () => {
  let s = { messages: [u('A'), a('a')], alts: {} };
  s = edit(s, 0, 'B');
  s = edit(s, 0, 'C');
  const [first] = s.messages[0]._alt.list;
  const alts = { ...s.alts, stray: [u('x')] };
  delete alts[first];
  const kept = pruneVersions(s.messages, alts);
  assert.deepEqual(Object.keys(kept).sort(), Object.keys(s.alts).filter((v) => v !== first).sort());
  assert.deepEqual(versionOf(s.messages[0]), { n: 2, of: 2 });
  const lone = [{ ...u('z'), _alt: { list: ['gone', null], cur: 1 } }];
  pruneVersions(lone, {});
  assert.ok(!('_alt' in lone[0]));
});

test('versions: export and import keep them, under new ids for the chat', () => {
  let s = { messages: [u('A'), a('a')], alts: {} };
  s = edit(s, 0, 'B');
  const file = { app: 'TuffAgent', chats: [{ id: 'x', title: 'T', messages: s.messages, alts: s.alts, log: [] }] };
  const [c] = readChatExport(file, { newId: () => 'n1' }).chats;
  assert.deepEqual(versionOf(c.messages[0]), { n: 2, of: 2 });
  const back = switchVersion(c.messages, 0, 0, c.alts, id);
  assert.equal(back.messages[0].content, 'A');
  // A broken reference in a file is dropped, not followed.
  const bad = { app: 'TuffAgent', chats: [{ title: 'T', messages: [{ ...u('B'), _alt: { list: ['nope', null], cur: 1 } }], alts: { nope: 'x' } }] };
  assert.ok(!('_alt' in readChatExport(bad, { newId: () => 'n2' }).chats[0].messages[0]));
});
