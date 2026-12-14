// Two panels at once (A9): each browser window can open its own panel, and they
// share chrome.storage.local. Each panel keeps its own copy of the settings and
// lists in memory and writes the whole value back when it changes one, so
// without this a panel still holding an old copy would put back what the other
// panel just changed (a site note added in one window, gone the next time the
// other saved its notes).
//
// A panel notes each value it writes; storage.onChanged then tells its own
// writes coming back apart from the other panel's, which it takes in instead.

// Keys sorted: Chrome hands stored objects back with their keys in alphabetical order,
// so without this a panel's own write came back looking like another panel's.
const sorted = (_, v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
  : v);
const json = (v) => JSON.stringify(v ?? null, sorted);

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

// A read-then-write of a key every panel changes (the `chats` index): one panel
// at a time, or two saving in the same moment each write a list missing the
// other's row. Web Locks are shared by every page of the extension; without
// them (an old browser) this still runs this panel's own calls one at a time.
export function lockFor(locks = globalThis.navigator?.locks) {
  let chain = Promise.resolve();
  return (name, fn) => {
    if (locks?.request) return locks.request(name, () => fn());
    const run = chain.then(() => fn());
    chain = run.catch(() => {});
    return run;
  };
}

// Which tabs this panel has the debugger on, held as Web Locks named after the
// tab, so another panel can tell its own leftover attachment (the panel
// reloaded: no lock held) from one a live panel is using (lock held).
export function debuggerClaims(locks = globalThis.navigator?.locks) {
  const mine = new Map();
  const name = (tabId) => `tuff-debugger-${tabId}`;
  return {
    hold(tabId) {
      if (mine.has(tabId) || !locks?.request) return;
      let release;
      const until = new Promise((r) => { release = r; });
      mine.set(tabId, release);
      locks.request(name(tabId), { ifAvailable: true }, (lock) => (lock ? until : null)).catch(() => {});
    },
    drop(tabId) { mine.get(tabId)?.(); mine.delete(tabId); },
    // True when another panel holds this tab.
    async othersHold(tabId) {
      if (mine.has(tabId) || !locks?.query) return false;
      const { held = [] } = await locks.query().catch(() => ({}));
      return held.some((l) => l.name === name(tabId));
    },
  };
}
