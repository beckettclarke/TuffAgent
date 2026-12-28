// Saved chats in chrome.storage.local, written in pieces (store 2).
//
// A chat used to be one record, "chat:<id>", rewritten whole after every round:
// 3.4 MB and 150-210 ms a save at 150 rounds. Now:
//
//   chat:<id>                the head: what History lists (title, times, cost),
//                            the chat's packs, rules, files and live flag, where
//                            its pieces are (segs, alts), and a digest for
//                            search (messages: what was typed and answered,
//                            log: the tool steps), so a search reads heads only.
//   chatseg:<id>:m<i>.<gen>  a run of messages (SEG.m), in order
//   chatseg:<id>:l<i>.<gen>  a run of log entries (SEG.l)
//   chatseg:<id>:v.<vid>.<gen>  an earlier version of an edited message, with
//                            everything that followed it (written once)
//
// A round rewrites only the pieces that changed (the last one, mostly) and the head.
// Pieces are never rewritten in place: a changed piece goes to a new key, the head
// is written after it, and the old key is removed after that. A crash, a reload or
// a failed write between the steps leaves the head pointing at pieces that are all
// there (the chat as it was one save earlier), plus at worst a stray piece that the
// next save of that chat sweeps up. The head names each piece with its length, so a
// piece that is missing anyway (storage damaged) shows as a marked gap, never as a
// chat silently missing its middle.
//
// A record without `store` is a chat saved before this (one record): it opens as
// it is and is written in pieces the next time it is saved (or by migrateChat).
// "chat:<id>" stays the head, so code that only lists heads or reads the digest
// (tools.js history_search) works with both kinds.

export const STORE = 2;
// Messages per piece, and the size at which a piece is closed early.
export const SEG = { m: { n: 8, bytes: 64_000 }, l: { n: 50, bytes: 48_000 } };
// The digest kept in the head for search: the newest text up to this many
// characters (each message up to `each`), and the newest tool steps.
export const DIGEST = { chars: 20_000, each: 1500, steps: 60 };

export const headKey = (id) => 'chat:' + id;
export const segPrefix = (id) => `chatseg:${id}:`;
const HEAD_ONLY = ['store', 'w', 'segs', 'alts', 'drop', 'messages', 'log'];
const gen = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

// What search reads from the head: the user's typed messages (as shown, without
// the page context sent with them) and the agent's answers, newest kept first,
// the first message always; and the tool steps with their site.
export function chatDigest(messages = [], log = [], { chars = DIGEST.chars, each = DIGEST.each, steps = DIGEST.steps } = {}) {
  const said = [];
  for (const m of messages) {
    if (!m || m._hidden || m._img || m._gap) continue;
    if (m.role === 'user') {
      const t = m._display ?? (typeof m.content === 'string' ? m.content : '');
      if (t) said.push({ role: 'user', content: clip(t, each) });
    } else if (m.role === 'assistant' && typeof m.content === 'string' && m.content.trim()) {
      said.push({ role: 'assistant', content: clip(m.content, each) });
    }
  }
  const out = [];
  let left = chars;
  for (let i = said.length - 1; i > 0 && left > 0; i--) { out.unshift(said[i]); left -= said[i].content.length; }
  if (said.length) out.unshift(said[0]);
  const st = [];
  for (const e of log) {
    if (e?.type !== 'tool' || e.auto || !e.name) continue;
    st.push({ type: 'tool', name: e.name, ...(e.ok === false ? { ok: false } : {}), ...(e.label ? { label: clip(e.label, 100) } : {}), ...(e.url ? { url: clip(e.url, 300) } : {}) });
  }
  return { messages: out, log: st.slice(-steps) };
}

// Split `list` into pieces, keeping the boundaries of `prev` (the pieces last
// written) so an unchanged piece keeps its key. A piece is unchanged when it holds
// the very same objects as before and is not one of the last two (the only ones
// the panel changes in place: the reply being finished, a result's thumbnail);
// those two are compared by their JSON.
function pieces(list, prev, { n: maxN, bytes: maxBytes }, newKey) {
  const out = [], sets = {};
  let i = 0, s = 0;
  const lastTwo = Math.max(0, (prev?.length || 0) - 2);
  while (i < list.length) {
    const p = prev?.[s];
    const sealed = p && s < prev.length - 1;
    let n, json = null;
    if (sealed) n = Math.min(p.n, list.length - i);
    else {
      // The open piece: as many as fit.
      const parts = [];
      let size = 2;
      n = 0;
      while (i + n < list.length && n < maxN && (n === 0 || size < maxBytes)) {
        const j = JSON.stringify(list[i + n]) ?? 'null';
        parts.push(j);
        size += j.length + 1;
        n++;
      }
      json = '[' + parts.join(',') + ']';
    }
    const items = list.slice(i, i + n);
    const sameRefs = p && p.n === n && p.refs?.length === n && items.every((x, k) => x === p.refs[k]);
    let keep = false;
    if (sameRefs && s < lastTwo) keep = true;
    else if (p && p.n === n && p.json != null) { json ??= JSON.stringify(items); keep = json === p.json; }
    if (keep) out.push({ key: p.key, n, refs: items, json: s >= lastTwo ? (json ?? p.json) : null });
    else {
      const key = newKey(s);
      sets[key] = items;
      out.push({ key, n, refs: items, json: json ?? null });
    }
    i += n;
    s++;
  }
  // Only the newest pieces keep their JSON (to tell an in-place change); the rest need only refs.
  out.forEach((x, k) => { if (k < out.length - 3) x.json = null; });
  return { list: out, sets };
}

// What a save writes: { sets (new pieces), head, drop (keys no longer used), cache }.
// chat: { id, meta, messages, log, alts }; meta is the head's own fields (title,
// times, packs, rules, files, live, …). cache: what this panel last wrote for the
// chat (null at first); stored: the head as storage has it now. A cache that
// doesn't match the stored head (another panel wrote, or nothing written yet)
// is thrown away and every piece written fresh. stored may be just { store, w }
// (from the chats index row) when the cache matches it: the head isn't needed then.
export function planChat({ id, meta = {}, messages = [], log = [], alts = {} }, cache, stored, { keys = null } = {}) {
  const valid = !!cache && stored?.store === STORE && stored.w === cache.w;
  const w = gen();
  const drop = new Set(valid ? cache.drop : []);
  if (!valid && stored?.store === STORE) for (const k of keysOf(stored)) drop.add(k);
  const kinds = {};
  const sets = {};
  for (const kind of ['m', 'l']) {
    const r = pieces(kind === 'm' ? messages : log, valid ? cache.segs[kind] : null, SEG[kind], (s) => `${segPrefix(id)}${kind}${s}.${w}`);
    Object.assign(sets, r.sets);
    kinds[kind] = r.list;
    if (valid) for (const p of cache.segs[kind]) if (!r.list.some((x) => x.key === p.key)) drop.add(p.key);
  }
  const altKeys = {};
  for (const [vid, tail] of Object.entries(isObj(alts) ? alts : {})) {
    if (!Array.isArray(tail)) continue;
    const had = valid && cache.alts[vid];
    if (had && had.n === tail.length) altKeys[vid] = had;
    else {
      const key = `${segPrefix(id)}v.${vid}.${w}`;
      sets[key] = tail;
      altKeys[vid] = { key, n: tail.length };
    }
  }
  if (valid) for (const [vid, a] of Object.entries(cache.alts)) if (altKeys[vid]?.key !== a.key) drop.add(a.key);
  // Stray pieces of this chat (a save cut off before its head was written), when storage can list its keys.
  if (keys) {
    const used = new Set([...kinds.m, ...kinds.l, ...Object.values(altKeys)].map((x) => x.key));
    for (const k of keys) if (k.startsWith(segPrefix(id)) && !used.has(k) && !(k in sets)) drop.add(k);
  }
  for (const k of Object.keys(sets)) drop.delete(k);
  const digest = chatDigest(messages, log);
  const head = {
    ...withoutHeadFields(meta), id, store: STORE, w,
    segs: { m: kinds.m.map((x) => [x.key, x.n]), l: kinds.l.map((x) => [x.key, x.n]) },
    alts: Object.fromEntries(Object.entries(altKeys).map(([vid, x]) => [vid, [x.key, x.n]])),
    ...(drop.size ? { drop: [...drop] } : {}),
    messages: digest.messages, log: digest.log,
  };
  return { sets, head, drop: [...drop], cache: { w, segs: kinds, alts: altKeys, drop: [...drop] } };
}

const withoutHeadFields = (o) => { const out = { ...o }; for (const k of HEAD_ONLY) delete out[k]; delete out.lost; return out; };

// Every piece a head names (and, with drop, those it still means to remove).
export function keysOf(head, { drop = true } = {}) {
  if (head?.store !== STORE) return [];
  const out = [];
  for (const kind of ['m', 'l']) for (const [k] of head.segs?.[kind] || []) out.push(k);
  for (const [k] of Object.values(head.alts || {})) out.push(k);
  if (drop) for (const k of head.drop || []) out.push(k);
  return out;
}

// Writes a plan: the new pieces, then the head (with `extra`, e.g. the chats
// index, in the same write), then removes what is no longer used. Returns the
// cache for the next save; throws (storage unchanged as far as the chat is
// concerned) when a write fails. Run it inside the chats lock.
export async function commitChat(area, id, plan, extra = {}) {
  const fresh = Object.keys(plan.sets);
  try {
    if (fresh.length) await area.set(plan.sets);
    await area.set({ [headKey(id)]: plan.head, ...extra });
  } catch (e) {
    // The head wasn't written: the new pieces are strays. Best effort (a full disk still removes).
    if (fresh.length) await area.remove(fresh).catch(() => {});
    throw e;
  }
  const cache = plan.cache;
  // Not waited for (storage runs calls in order, so no later write overtakes it).
  // Left in the cache's drop list if it fails, for the next save to retry.
  if (plan.drop.length) Promise.resolve(area.remove(plan.drop)).then(() => { cache.drop = []; }, () => {});
  return cache;
}

// The cache for a chat just read, so its next save rewrites only what changes.
export function cacheFromRead(head, chat) {
  if (head?.store !== STORE || chat?.lost) return null;
  let i = 0;
  // The last two are compared by JSON (see pieces): taken now, so an unchanged one isn't rewritten.
  const seg = (list, kind) => (head.segs?.[kind] || []).map(([key, n], k, all) => {
    const refs = list.slice(i, i + n);
    i += n;
    return { key, n, refs, json: k >= all.length - 2 ? JSON.stringify(refs) : null };
  });
  const m = seg(chat.messages, 'm');
  i = 0;
  const l = seg(chat.log, 'l');
  const alts = Object.fromEntries(Object.entries(head.alts || {}).map(([vid, [key, n]]) => [vid, { key, n }]));
  return { w: head.w, segs: { m, l }, alts, drop: [...(head.drop || [])] };
}

// The whole chat from its head: { ...meta, messages, log, alts, lost? }. A legacy
// record comes back as it is. A piece that is missing or the wrong length leaves a
// marked gap: a hidden note in the messages (it tells the model too), a 'gap'
// entry in the log, and `lost` counts; a missing earlier version is left out.
export async function assembleChat(area, head) {
  if (!isObj(head)) return null;
  if (head.store !== STORE) {
    const c = { ...head };
    if (!Array.isArray(c.messages)) c.messages = [];
    if (!Array.isArray(c.log)) c.log = [];
    return c;
  }
  const keys = keysOf(head, { drop: false });
  const got = keys.length ? await area.get(keys) : {};
  const lost = { messages: 0, log: 0, versions: 0 };
  const messages = [], log = [];
  for (const [k, n] of head.segs?.m || []) {
    const v = got[k];
    if (Array.isArray(v) && v.length === n) messages.push(...v);
    else { lost.messages += n; messages.push(gapNote(n)); }
  }
  for (const [k, n] of head.segs?.l || []) {
    const v = got[k];
    if (Array.isArray(v) && v.length === n) log.push(...v);
    else { lost.log += n; log.push({ t: 0, type: 'gap', lost: n }); }
  }
  const alts = {};
  for (const [vid, [k, n]] of Object.entries(head.alts || {})) {
    const v = got[k];
    if (Array.isArray(v) && v.length === n) alts[vid] = v;
    else lost.versions++;
  }
  const c = { ...withoutHeadFields(head), messages: mendGaps(messages), log, alts };
  if (lost.messages || lost.log || lost.versions) c.lost = lost;
  return c;
}
const gapNote = (n) => {
  const what = `${n} message${n === 1 ? '' : 's'} of this chat could not be read back from storage`;
  return { role: 'user', content: `[${what}]`, _hidden: true, _gap: n, _error: { text: `${what[0].toUpperCase()}${what.slice(1)}.` } };
};
// Tool results whose call was in a missing piece go too (a provider refuses a
// result without its call); calls without results are answered by the panel's repair().
function mendGaps(messages) {
  if (!messages.some((m) => m?._gap)) return messages;
  const calls = new Set();
  return messages.filter((m) => {
    for (const tc of m?.tool_calls || []) calls.add(tc.id);
    return m?.role !== 'tool' || calls.has(m.tool_call_id);
  });
}

export async function readChat(area, id) {
  const head = (await area.get(headKey(id)))[headKey(id)];
  return assembleChat(area, head);
}

// Every key a chat has in storage (its head, pieces, strays), for delete and undo.
export async function chatKeys(area, id, head) {
  const keys = new Set([headKey(id), ...keysOf(head)]);
  if (typeof area.getKeys === 'function') {
    for (const k of await area.getKeys().catch(() => [])) if (k.startsWith(segPrefix(id))) keys.add(k);
  }
  return [...keys];
}

// A legacy (one-record) chat written in pieces. Inside the chats lock. Returns
// true when it moved; a chat already in pieces, or gone, is left alone.
export async function migrateChat(area, id) {
  const head = (await area.get(headKey(id)))[headKey(id)];
  if (!isObj(head) || head.store === STORE) return false;
  const { messages = [], log = [], alts, ...meta } = head;
  const plan = planChat({ id, meta, messages: Array.isArray(messages) ? messages : [], log: Array.isArray(log) ? log : [], alts }, null, head);
  await commitChat(area, id, plan);
  return true;
}
