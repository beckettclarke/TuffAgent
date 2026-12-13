// Two panels at once (A9): each browser window can open its own panel, and they
// share chrome.storage.local. Each panel keeps its own copy of the settings and
// lists in memory and writes the whole value back when it changes one, so
// without this a panel still holding an old copy would put back what the other
// panel just changed (a site note added in one window, gone the next time the
// other saved its notes).
//
// A panel notes each value it writes; storage.onChanged then tells its own
// writes coming back apart from the other panel's, which it takes in instead.

const json = (v) => JSON.stringify(v ?? null);

export function sharedWrites({ keep = 20 } = {}) {
  // key → JSON of the writes made here and not yet seen back, oldest first.
  const pending = new Map();
  // key → JSON of the value storage last had, as far as this panel knows. Storage
  // sends no change for a write of the same value, so that one isn't waited for.
  const stored = new Map();
  return {
    // Before chrome.storage.local.set({ [key]: value }).
    note(key, value) {
      const j = json(value);
      if (stored.get(key) === j) return;
      stored.set(key, j);
      const list = pending.get(key) || [];
      list.push(j);
      if (list.length > keep) list.shift();
      pending.set(key, list);
    },
    // In storage.onChanged: true when this new value is another panel's write.
    // Writes come back in the order they were made, so seeing one of ours
    // also clears the ones made before it.
    foreign(key, value) {
      const j = json(value);
      const list = pending.get(key);
      const i = list ? list.indexOf(j) : -1;
      if (i < 0) { stored.set(key, j); return true; }
      list.splice(0, i + 1);
      return false;
    },
  };
}

// Another panel's drafts, taken in: theirs for every chat, except the one this
// panel's composer is on, whose text here is what this panel would write next.
export function mergeDrafts(theirs, mine, current) {
  const next = theirs && typeof theirs === 'object' ? { ...theirs } : {};
  const key = current || '';
  if (mine && key in mine) next[key] = mine[key];
  return next;
}
