// Earlier versions of an edited message ("‹ 2/3 ›" under it). Editing a sent
// message, or Run again, used to delete it and everything after it for good. Now
// what is replaced is kept: each version is the message and everything that
// followed it, and the user can switch between them. Only the version shown is
// in the chat's messages, so only it goes to the model.
//
// The message a group shows carries _alt: { list, cur }: one entry per version
// in order, null for the one shown (at cur), an id in the chat's alts for the
// rest. alts: { id: [that version's message, …everything after it] }.
// Nested edits are no special case: a version's later messages carry their own
// groups, and switching an earlier message swaps them out and back in with it.
// A new version always goes last; nothing is ever renumbered but the one shown.
// Pure helpers; the panel saves alts with the chat (chatstore.js).

const isGroup = (a) => !!a && Array.isArray(a.list) && Number.isInteger(a.cur) && a.list[a.cur] === null;
// What the "‹ n/m ›" control shows for a message, or null when it has one version.
export function versionOf(m) {
  return isGroup(m?._alt) && m._alt.list.length > 1 ? { n: m._alt.cur + 1, of: m._alt.list.length } : null;
}
const withoutAlt = (m) => { const { _alt, ...rest } = m; return rest; };

// Replacing messages[at] and everything after it (an edit, Run again): that tail is
// kept as an earlier version. Returns { messages: what is left, alts, alt } where
// alt is the _alt the new message (the next one pushed) takes.
// keep(tail) → the tail as stored (the panel slims screenshots out).
export function cutVersion(messages, at, alts, newId, keep = (t) => t) {
  const tail = messages.slice(at);
  const head = tail[0];
  const prev = isGroup(head?._alt) ? head._alt : { list: [null], cur: 0 };
  const id = newId();
  const list = prev.list.slice();
  list[prev.cur] = id;
  list.push(null);
  return { messages: messages.slice(0, at), alts: { ...alts, [id]: keep([withoutAlt(head), ...tail.slice(1)]) }, alt: { list, cur: list.length - 1 } };
}

// Show version `to` (0-based) of the group on messages[at]; the one shown now is kept.
// Returns { messages, alts } or null when there is no such version.
export function switchVersion(messages, at, to, alts, newId, keep = (t) => t) {
  const head = messages[at];
  if (!isGroup(head?._alt) || to === head._alt.cur || !(to >= 0 && to < head._alt.list.length)) return null;
  const want = head._alt.list[to];
  const other = alts[want];
  if (!Array.isArray(other) || !other.length) return null;
  const id = newId();
  const list = head._alt.list.slice();
  list[head._alt.cur] = id;
  list[to] = null;
  const next = { ...alts, [id]: keep([withoutAlt(head), ...messages.slice(at + 1)]) };
  delete next[want];
  return { messages: [...messages.slice(0, at), { ...other[0], _alt: { list, cur: to } }, ...other.slice(1)], alts: next };
}

// After a chat is read: versions whose stored piece is missing leave their group,
// a group of one is no longer a group, and alts no message points at go (so they
// don't pile up in storage). Changes messages in place; returns the alts kept.
export function pruneVersions(messages, alts = {}) {
  const used = {};
  const walk = (list) => {
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (!m?._alt) continue;
      if (!isGroup(m._alt)) { list[i] = withoutAlt(m); continue; }
      const l = m._alt.list.filter((v, k) => k === m._alt.cur || (typeof v === 'string' && Array.isArray(alts[v]) && !used[v]));
      for (const v of l) if (v) used[v] = alts[v];
      if (l.length > 1) { if (l.length !== m._alt.list.length) list[i] = { ...m, _alt: { list: l, cur: l.indexOf(null) } }; }
      else list[i] = withoutAlt(m);
    }
  };
  walk(messages);
  // Groups inside kept versions, breadth first (each version is walked once).
  const seen = new Set();
  for (let more = true; more;) {
    more = false;
    for (const v of Object.keys(used)) if (!seen.has(v)) { seen.add(v); walk(used[v]); more = true; }
  }
  return used;
}
