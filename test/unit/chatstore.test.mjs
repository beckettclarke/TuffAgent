// Chats saved in pieces (chatstore.js): a round rewrites only what changed, and
// no crash, reload or failed write between the steps leaves a chat that can't be
// opened or one with a hole nobody is told about.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planChat, commitChat, readChat, assembleChat, cacheFromRead, migrateChat, chatKeys, chatDigest, headKey, segPrefix, keysOf, SEG, STORE } from '../../src/storage/chatstore.js';
import { slimMessagesForStorage, recallChats, chatText } from '../../src/storage/chats.js';

// chrome.storage.local in memory. failAt: fail the n-th set() from now (a crash or a full disk).
function memArea() {
  const data = new Map();
  const a = {
    data, sets: [], failSet: 0, failRemove: false,
    async get(keys) {
      const list = keys == null ? [...data.keys()] : Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) if (data.has(k)) out[k] = structuredClone(data.get(k));
      return out;
    },
    async set(obj) {
      if (a.failSet && --a.failSet === 0) throw new Error('QUOTA_BYTES quota exceeded');
      a.sets.push(Object.keys(obj));
      for (const [k, v] of Object.entries(obj)) data.set(k, structuredClone(v));
    },
    async remove(keys) {
      if (a.failRemove) throw new Error('remove failed');
      for (const k of Array.isArray(keys) ? keys : [keys]) data.delete(k);
    },
    async getKeys() { return [...data.keys()]; },
  };
  return a;
}

const round = (i, big = 2000) => [
  { role: 'assistant', content: i % 5 ? '' : `Step ${i} done`, tool_calls: [{ id: `c${i}`, type: 'function', function: { name: 'click', arguments: '{}' } }] },
  { role: 'tool', tool_call_id: `c${i}`, content: `result ${i} `.repeat(big / 10), _label: `Clicked ${i}`, _ok: true },
];
const logOf = (i) => [{ t: i, type: 'llm', ms: 900 }, { t: i, type: 'tool', name: 'click', label: `Clicked ${i}`, url: 'https://example.com/a', ok: true }];

async function save(area, chat, cache) {
  const got = await area.get([headKey(chat.id)]);
  const keys = cache ? null : await area.getKeys();
  const plan = planChat({ id: chat.id, meta: { title: 'T', updated: Date.now() }, messages: slimMessagesForStorage(chat.messages), log: chat.log, alts: chat.alts }, cache, got[headKey(chat.id)], { keys });
  return { cache: await commitChat(area, chat.id, plan, { chats: [{ id: chat.id }] }), plan };
}
const segKeys = (area, id) => [...area.data.keys()].filter((k) => k.startsWith(segPrefix(id)));
const strip = (msgs) => JSON.parse(JSON.stringify(msgs));

test('a round rewrites only the last pieces; the chat reads back whole', async () => {
  const area = memArea();
  const chat = { id: 'a', messages: [{ role: 'user', content: 'go', _display: 'go' }], log: [] };
  let cache = null, plan;
  for (let i = 0; i < 100; i++) {
    chat.messages.push(...round(i));
    chat.log.push(...logOf(i));
    ({ cache, plan } = await save(area, chat, cache));
    if (i > 20) assert.ok(Object.keys(plan.sets).length <= 3, `round ${i} wrote ${Object.keys(plan.sets).length} pieces`);
  }
  const back = await readChat(area, 'a');
  assert.deepEqual(back.messages, strip(chat.messages));
  assert.deepEqual(back.log, chat.log);
  assert.equal(back.lost, undefined);
  // Nothing is left over: every stored piece is one the head names.
  const head = area.data.get(headKey('a'));
  assert.deepEqual(segKeys(area, 'a').sort(), keysOf(head, { drop: false }).sort());
  assert.equal(head.store, STORE);
  assert.ok(head.segs.m.length >= Math.ceil(201 / SEG.m.n));
});

test('an in-place change to a recent message is saved', async () => {
  const area = memArea();
  const chat = { id: 'b', messages: [{ role: 'user', content: 'go' }], log: [] };
  let cache = null;
  for (let i = 0; i < 40; i++) { chat.messages.push(...round(i, 50)); ({ cache } = await save(area, chat, cache)); }
  chat.messages.at(-2)._meta = { cost: 0.01 };
  chat.messages.at(-1)._thumb = 'data:image/jpeg;base64,AAAA';
  ({ cache } = await save(area, chat, cache));
  const back = await readChat(area, 'b');
  assert.deepEqual(back.messages.at(-2)._meta, { cost: 0.01 });
  assert.equal(back.messages.at(-1)._thumb, 'data:image/jpeg;base64,AAAA');
});

test('an edit that makes the chat shorter leaves no stale piece behind', async () => {
  const area = memArea();
  const chat = { id: 'c', messages: [{ role: 'user', content: 'go' }], log: [] };
  let cache = null;
  for (let i = 0; i < 60; i++) { chat.messages.push(...round(i, 50)); ({ cache } = await save(area, chat, cache)); }
  chat.messages = chat.messages.slice(0, 7);
  chat.messages.push({ role: 'user', content: 'again' });
  ({ cache } = await save(area, chat, cache));
  const back = await readChat(area, 'c');
  assert.equal(back.messages.length, 8);
  assert.equal(back.messages.at(-1).content, 'again');
  assert.deepEqual(segKeys(area, 'c').sort(), keysOf(area.data.get(headKey('c')), { drop: false }).sort());
});

test('a failed write at any step leaves the chat as one save earlier, whole', async () => {
  for (const step of [1, 2]) {
    const area = memArea();
    const chat = { id: 'd', messages: [{ role: 'user', content: 'go' }], log: [] };
    let cache = null;
    for (let i = 0; i < 30; i++) { chat.messages.push(...round(i, 50)); chat.log.push(...logOf(i)); ({ cache } = await save(area, chat, cache)); }
    const before = strip(chat.messages);
    chat.messages.push(...round(99, 50));
    area.failSet = step; // 1: the pieces' write fails; 2: the head's write fails
    await assert.rejects(save(area, chat, cache));
    const back = await readChat(area, 'd');
    assert.deepEqual(back.messages, before, `step ${step}`);
    assert.equal(back.lost, undefined);
    // The pieces written before the failure were taken back.
    assert.deepEqual(segKeys(area, 'd').sort(), keysOf(area.data.get(headKey('d')), { drop: false }).sort(), `step ${step}`);
    // The next save (same cache: storage didn't change) writes the round.
    ({ cache } = await save(area, chat, cache));
    assert.deepEqual((await readChat(area, 'd')).messages, strip(chat.messages));
  }
});

test('a crash after the head (old pieces not yet removed) is cleaned up by the next save', async () => {
  const area = memArea();
  const chat = { id: 'e', messages: [{ role: 'user', content: 'go' }], log: [] };
  let cache = null;
  for (let i = 0; i < 20; i++) { chat.messages.push(...round(i, 50)); ({ cache } = await save(area, chat, cache)); }
  area.failRemove = true;
  chat.messages.push(...round(50, 50));
  ({ cache } = await save(area, chat, cache));
  assert.ok(area.data.get(headKey('e')).drop?.length, 'the head remembers what is left to remove');
  assert.deepEqual((await readChat(area, 'e')).messages, strip(chat.messages));
  area.failRemove = false;
  chat.messages.push(...round(51, 50));
  // A reload: no cache. The strays and the drop list are swept up.
  ({ cache } = await save(area, chat, null));
  assert.ok((area.data.get(headKey('e')).drop || []).every((k) => !area.data.has(k)), 'what it meant to remove is gone');
  assert.deepEqual(segKeys(area, 'e').sort(), keysOf(area.data.get(headKey('e')), { drop: false }).sort());
  // A stray piece from a save cut off before its head (no getKeys on this browser: it waits).
  area.data.set(`${segPrefix('e')}m0.zzz`, [{ role: 'user', content: 'stray' }]);
  ({ cache } = await save(area, chat, null));
  assert.ok(!area.data.has(`${segPrefix('e')}m0.zzz`));
});

test('a missing piece shows as a marked gap, and the chat still opens', async () => {
  const area = memArea();
  const chat = { id: 'f', messages: [{ role: 'user', content: 'go', _display: 'go' }], log: [] };
  let cache = null;
  for (let i = 0; i < 40; i++) { chat.messages.push(...round(i, 50)); chat.log.push(...logOf(i)); ({ cache } = await save(area, chat, cache)); }
  const head = area.data.get(headKey('f'));
  area.data.delete(head.segs.m[1][0]);
  area.data.delete(head.segs.l[0][0]);
  const back = await readChat(area, 'f');
  assert.deepEqual(back.lost, { messages: head.segs.m[1][1], log: head.segs.l[0][1], versions: 0 });
  const gap = back.messages.find((m) => m._gap);
  assert.ok(gap && gap._hidden && /could not be read back/.test(gap.content));
  assert.equal(back.log[0].type, 'gap');
  // No tool result is left without its call.
  const calls = new Set(back.messages.flatMap((m) => (m.tool_calls || []).map((t) => t.id)));
  assert.ok(back.messages.filter((m) => m.role === 'tool').every((m) => calls.has(m.tool_call_id)));
  assert.equal(cacheFromRead(head, back), null, 'a damaged chat is written whole next time');
});

test('a legacy one-record chat opens as it is and moves over', async () => {
  const area = memArea();
  const msgs = [{ role: 'user', content: 'go', _display: 'go' }, ...round(1), ...round(2)];
  area.data.set(headKey('g'), { id: 'g', title: 'Old', messages: msgs, log: logOf(1), packs: ['gdocs'], live: true });
  const old = await readChat(area, 'g');
  assert.deepEqual(old.messages, msgs);
  assert.equal(old.live, true);
  assert.equal(await migrateChat(area, 'g'), true);
  assert.equal(await migrateChat(area, 'g'), false);
  const back = await readChat(area, 'g');
  assert.deepEqual(back.messages, msgs);
  assert.deepEqual(back.log, logOf(1));
  assert.deepEqual(back.packs, ['gdocs']);
  assert.equal(back.live, true);
  assert.equal(back.title, 'Old');
  assert.equal(area.data.get(headKey('g')).store, STORE);
});

test('the head carries a digest: search and the agent\'s chat recall work from heads alone', async () => {
  const area = memArea();
  const chat = { id: 'h', messages: [{ role: 'user', content: 'book a table at Luigi’s\n<context>tab</context>', _display: 'book a table at Luigi’s' }, ...round(0), { role: 'assistant', content: 'Booked for 7pm.' }], log: logOf(0) };
  await save(area, chat, null);
  const head = area.data.get(headKey('h'));
  assert.ok(JSON.stringify(head).length < 3000);
  assert.match(chatText(head.messages), /luigi’s.*booked for 7pm/);
  assert.ok(!/<context>/.test(JSON.stringify(head.messages)));
  const [hit] = recallChats([{ ...head, updated: 1 }], 'Luigi table');
  assert.match(hit, /Asked: book a table/);
  assert.match(hit, /Answer: Booked for 7pm/);
  assert.match(hit, /Steps on example\.com:\n {4}✓ click: Clicked 0/);
});

test('the digest keeps the first message and the newest text within its budget', () => {
  const msgs = [{ role: 'user', content: 'first ask' }];
  for (let i = 0; i < 200; i++) msgs.push({ role: 'assistant', content: `answer ${i} `.repeat(100) });
  const d = chatDigest(msgs, [], { chars: 5000, each: 500 });
  assert.equal(d.messages[0].content, 'first ask');
  assert.match(d.messages.at(-1).content, /^answer 199/);
  assert.ok(d.messages.reduce((n, m) => n + m.content.length, 0) < 6000);
});

test('deleting a chat finds every key it has, strays included', async () => {
  const area = memArea();
  const chat = { id: 'i', messages: [{ role: 'user', content: 'go' }], log: [] };
  let cache = null;
  for (let i = 0; i < 30; i++) { chat.messages.push(...round(i, 50)); ({ cache } = await save(area, chat, cache)); }
  area.data.set(`${segPrefix('i')}m9.stray`, []);
  area.data.set(`${segPrefix('ii')}m0.other`, []);
  const keys = await chatKeys(area, 'i', area.data.get(headKey('i')));
  await area.remove(keys);
  assert.deepEqual([...area.data.keys()].filter((k) => k.includes(':i:') || k === headKey('i')), []);
  assert.ok(area.data.has(`${segPrefix('ii')}m0.other`), 'another chat whose id starts the same is left alone');
});

test('screenshots slimmed for storage are the same copy each save', () => {
  const shot = { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } }], _img: true };
  const a = slimMessagesForStorage([shot]), b = slimMessagesForStorage([shot]);
  assert.equal(a[0], b[0]);
  assert.equal(a[0].content, '[screenshot]');
  const stored = { ...a[0] };
  assert.equal(slimMessagesForStorage([stored])[0], stored, 'a stored screenshot marker is kept as it is');
});
