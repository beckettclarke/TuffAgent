// Cross-origin iframes: embedded forms, payment and booking widgets, documents
// and consent dialogs served from another origin. The page runtime (content.js)
// cannot see into them from the page around them, so a copy of it runs inside
// each frame worth reading and the panel stitches the pieces together:
//
// - A snapshot lists a cross-origin frame as one line. That line is replaced by
//   what the frame shows, with refs that carry the frame's name ("f2e12").
// - An action on such a ref (or on a label only a frame has) runs in that frame.
//   Trusted input is sent to the tab, so a point in the frame is first turned
//   into a point in the window (toTop).
// - A frame that navigates gets a new name, so refs to the document it held
//   before fail closed instead of meaning something else.
//
// The runtime is injected on demand, into the frames a snapshot lists, and never
// through the manifest: `all_frames` would run 190 KB of script in every ad and
// tracking frame of every page. A page with no such frame pays one substring
// test per view.
import { splitSnapshot } from './visual.js';

export const FRAMES = {
  // Frames read per view. A checkout has three or four card-field frames, a
  // captcha and a chat widget; an ad-heavy page is held to the same number.
  // What is on screen goes first, and a frame left out says how to reach it.
  MAX: 8,
  // Frames read inside one frame, and how deep frames in frames are followed.
  NESTED: 3,
  DEPTH: 2,
  // A frame that could not be matched or read is tried again after this long.
  RETRY_MS: 1500,
  // How long an action waits for a frame it sent navigating to show its new document.
  NAV_WAIT_MS: 3000,
};

// The line content.js gives a readable cross-origin frame (frameLine there).
// (A host may carry a port, so it is whatever stands before ": contents hidden".)
export const FRAME_LINE = /^([ \t]*)\[((?:f\d+)?e\d+)\] frame \(cross-origin([^\n]*?): contents hidden; run_js frame:"[^"\n]*" or screenshot\)( ·off)?$/gm;
const FRAME_HINT = '] frame (cross-origin';
const MAJOR = '\n\nPage context after major update:\n';

// "f2e12", "[f2e12]" → "f2"; a ref of the page itself → null.
export const refPrefix = (ref) => /^\[?(f\d+)e\d+\]?$/.exec(String(ref ?? '').trim())?.[1] || null;
const isTopRef = (ref) => /^\[?e\d+\]?$/.test(String(ref ?? '').trim());
const clip = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

// A frame's share of a snapshot's size: a form fits in a fraction of it, and
// eight frames must not push the page's own lines out of the model's view.
export const frameBudget = (maxChars) => Math.max(1200, Math.min(8000, Math.round((+maxChars || 24000) * 0.4)));

// Runs in every frame of the tab (a few lines, not the runtime): which child of
// its parent window this frame is, and its size. content.js's frames() finds
// the same number from the outside for each <iframe>.
export function frameProbe() {
  let i = -1;
  try {
    const p = window.parent;
    if (p && p !== window) for (let k = 0, n = Math.min(p.length, 500); k < n; k++) if (p[k] === window) { i = k; break; }
  } catch {}
  return [i, innerWidth, innerHeight];
}

// Which frame id each listed <iframe> is. list: content.js frames() of the
// document with frame id parentId. tree: webNavigation.getAllFrames. probe:
// frameProbe's result per frame. Returns Map(element ref → frame id).
export function matchFrames(list = [], tree = [], probe = [], parentId = 0) {
  const info = new Map();
  for (const f of tree || []) info.set(f.frameId, { parent: f.parentFrameId, url: f.url || '' });
  for (const r of probe || []) {
    const x = info.get(r?.frameId);
    if (x && Array.isArray(r.result)) [x.idx, x.w, x.h] = r.result;
  }
  const kids = (id) => [...info].filter(([, x]) => x.parent === id).map(([fid]) => fid);
  const out = new Map(), used = new Set(), later = [];
  const take = (el, fid) => { out.set(el.ref, fid); used.add(fid); };
  for (const el of list || []) {
    // Firefox names the frame outright.
    if (el.fid != null && info.has(el.fid) && !used.has(el.fid)) { take(el, el.fid); continue; }
    // Else walk down by child number, through any same-origin frames on the way.
    let cur = parentId;
    for (const i of el.path || []) cur = cur != null && i >= 0 ? kids(cur).find((k) => info.get(k).idx === i) ?? null : null;
    if (cur != null && cur !== parentId && !used.has(cur)) take(el, cur); else later.push(el);
  }
  // A frame in a shadow tree has no child number: it is the one unclaimed child
  // of that size, or the one of that size and address.
  for (const el of later) {
    if ((el.path || []).length !== 1) continue;
    const pool = kids(parentId).filter((k) => !used.has(k) && Math.abs(info.get(k).w - el.w) <= 2 && Math.abs(info.get(k).h - el.h) <= 2);
    const same = pool.filter((k) => info.get(k).url === el.src);
    const pick = pool.length === 1 ? pool[0] : same.length === 1 ? same[0] : null;
    if (pick != null) take(el, pick);
  }
  return out;
}

// A frame's snapshot as it is written into its parent's, under the line that
// stood for it. The frame's own header becomes one line naming the frame.
export function frameBlock(indent, ownerRef, frame, snapshot, off = '') {
  const { header, body } = splitSnapshot(snapshot);
  const scroll = /scroll (\d+)\/(\d+)/.exec(header[1] || '');
  const pad = `${indent}  `;
  const head = `${indent}[${ownerRef}] frame ${frame.prefix} (cross-origin): ${clip(header[0] || `${frame.title || '(untitled)'} — ${frame.url || ''}`, 160)}` +
    `${scroll && +scroll[2] > 0 ? `; scroll ${scroll[1]}/${scroll[2]}` : ''}; its refs start with ${frame.prefix}${off}`;
  // "focused: …" and an open dialog in the frame are worth keeping; its viewport line is not.
  const extra = header.slice(2).filter(Boolean).map((l) => pad + l);
  return [head, ...extra, ...body.map((l) => (l ? pad + l : l))].join('\n');
}

// A frame's snapshot on its own (after it navigated): its lines, without the header.
const frameBody = (snapshot) => splitSnapshot(snapshot).body.join('\n');

// The registry and routing. cs is tools.js's page call, which takes a frame
// handle in place of a tab id; sleep is its abortable sleep; move(tabId, x, y)
// sends a trusted mouse move to the tab; onFrame() is told when a frame is named.
export function createFrames({ cs, sleep, move, onFrame }) {
  // tabId → { next, live: prefix → frame, dead: prefix → what a retired frame was, owners: key → frame,
  //           misses: key → time, mapping: key → promise, loads: frame id → its navigation, topDoc }
  const tabs = new Map();
  const regOf = (tabId) => {
    let r = tabs.get(tabId);
    if (!r) tabs.set(tabId, r = { next: 1, live: new Map(), dead: new Map(), owners: new Map(), misses: new Map(), mapping: new Map(), loads: new Map(), topDoc: null });
    return r;
  };
  const keyOf = (parent, ownerRef) => `${parent ? parent.prefix : ''}:${ownerRef}`;
  const isLive = (f) => !!f && tabs.get(f.tabId)?.live.get(f.prefix) === f;
  const depthOf = (f) => { let d = 0; for (; f; f = f.parent) d++; return d; };
  const liveList = (tabId) => [...(tabs.get(tabId)?.live.values() || [])].sort((a, b) => +a.prefix.slice(1) - +b.prefix.slice(1));

  // A frame's document is gone (it navigated, or the frame left the page): its
  // name is never used again, and frames inside it went with it.
  function retire(reg, f, now = null) {
    if (reg.live.get(f.prefix) !== f) return;
    reg.live.delete(f.prefix);
    // What it was and when it went: navigated() reports it to the action that caused it.
    reg.dead.set(f.prefix, { frameId: f.frameId, now, at: performance.now(), parent: f.parent, ownerRef: f.ownerRef, told: false });
    if (reg.dead.size > 200) reg.dead.delete(reg.dead.keys().next().value);
    for (const [k, v] of reg.owners) if (v === f) reg.owners.delete(k);
    for (const child of [...reg.live.values()]) if (child.parent === f) retire(reg, child, null);
  }
  const staleError = (ref, prefix, reg) => {
    const d = reg?.dead.get(prefix);
    return new Error(d
      ? `Ref ${ref} is stale: frame ${prefix} navigated or left the page${d.now ? `, and frame ${d.now} is in its place` : ''}. Nothing was done. Use the refs in the latest view, or read_page again.`
      : `Ref ${ref} is stale or unknown: no frame ${prefix} is known in this tab (the page reloaded or was replaced). Nothing was done. read_page again and use the refs it shows.`);
  };
  // The frame a name stands for, or the error a stale ref gets. No page call is made.
  function handle(tabId, prefix, ref = `${prefix}e…`) {
    const reg = tabs.get(tabId), f = reg?.live.get(prefix);
    if (f) return f;
    throw staleError(ref, prefix, reg);
  }
  // A page call found the frame's document replaced or the frame removed. Before
  // an action's input that is a stale ref; after it, it is what the action did
  // (tools.js lets it pass there, and navigated() reports the new document).
  function gone(f) {
    const reg = tabs.get(f.tabId);
    if (reg) retire(reg, f, null);
    return Object.assign(new Error(`Frame ${f.prefix} navigated or left the page, so its refs are stale. Use the refs in the latest view, or read_page again.`), { code: 'FRAME_GONE' });
  }
  // The call itself failed (the frame was removed, or its document went mid-call).
  function lost(f) {
    const reg = tabs.get(f.tabId);
    if (reg) retire(reg, f, null);
  }

  // ── Navigation of the page and of its frames ──
  // Only tabs with a named frame are followed. Per frame id: when a navigation
  // began (start), when its new document replaced the old one (commit), and
  // whether that document is still loading.
  const nav = chrome.webNavigation;
  const loadOf = (reg, frameId) => { let l = reg.loads.get(frameId); if (!l) reg.loads.set(frameId, l = { start: 0, commit: 0, loading: false }); return l; };
  nav?.onBeforeNavigate?.addListener((d) => {
    const reg = tabs.get(d.tabId);
    if (!reg || d.frameId === 0) return;
    Object.assign(loadOf(reg, d.frameId), { start: performance.now(), loading: true });
  });
  nav?.onCommitted?.addListener((d) => {
    const reg = tabs.get(d.tabId);
    if (!reg || d.documentLifecycle === 'prerender') return;
    // A new page: every frame of the old one is gone with it.
    if (d.frameId === 0) { tabs.delete(d.tabId); return; }
    Object.assign(loadOf(reg, d.frameId), { commit: performance.now(), loading: true });
    for (const f of [...reg.live.values()]) if (f.frameId === d.frameId) retire(reg, f, null);
  });
  nav?.onDOMContentLoaded?.addListener((d) => {
    const reg = tabs.get(d.tabId);
    if (reg && d.frameId !== 0) loadOf(reg, d.frameId).loading = false;
  });
  nav?.onErrorOccurred?.addListener((d) => {
    const reg = tabs.get(d.tabId);
    if (!reg || d.frameId === 0) return;
    const l = loadOf(reg, d.frameId);
    // A navigation that failed before it replaced the document changed nothing.
    if (l.commit < l.start) l.start = 0;
    l.loading = false;
  });
  chrome.tabs?.onRemoved?.addListener((id) => { tabs.delete(id); around.delete(id); });

  // ── Finding and naming frames ──
  async function adopt(tabId, parent, ownerRef, frameId) {
    const reg = regOf(tabId);
    const temp = { tabId, frameId, adopting: true };
    let info = await cs(temp, 'frameInfo', { prefix: `f${reg.next++}` });
    if (!info?.prefix) return null;
    let f = reg.live.get(info.prefix);
    if (f && (f.frameId !== frameId || f.documentId !== info.documentId)) {
      // Its name (left by an earlier panel session) is taken here: it gets a new one.
      info = await cs(temp, 'frameInfo', { prefix: `f${reg.next++}`, force: true });
      if (!info?.prefix || reg.live.has(info.prefix)) return null;
      f = null;
    }
    const n = +info.prefix.slice(1);
    if (n >= reg.next) reg.next = n + 1;
    if (!f) {
      for (const old of [...reg.live.values()]) if (old.frameId === frameId) retire(reg, old, info.prefix);
      for (const d of reg.dead.values()) if (d.frameId === frameId && !d.now) d.now = info.prefix;
      f = { tabId, frameId, prefix: info.prefix, documentId: info.documentId, since: performance.now() };
      reg.live.set(f.prefix, f);
      onFrame?.(f);
    }
    Object.assign(f, { parent: parent || null, ownerRef, url: info.url, title: info.title, w: info.w, h: info.h });
    reg.owners.set(keyOf(parent, ownerRef), f);
    return f;
  }
  // Match the frames a document lists to frame ids, and name the wanted ones
  // (only those get the runtime: a view reads a bounded number of frames).
  async function map(tabId, parent, wanted) {
    const [tree, probe, listed] = await Promise.all([
      chrome.webNavigation.getAllFrames({ tabId }).catch(() => null),
      chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: frameProbe }).catch(() => []),
      cs(parent || tabId, 'frames').catch(() => null),
    ]);
    const out = new Map();
    if (!tree || !listed?.frames?.length) return out;
    const reg = regOf(tabId);
    if (!parent) {
      // Another document in the tab than the one these frames were found in.
      if (reg.topDoc && reg.topDoc !== listed.documentId) for (const f of [...reg.live.values()]) retire(reg, f, null);
      reg.topDoc = listed.documentId;
    }
    const ids = matchFrames(listed.frames, tree, probe, parent ? parent.frameId : 0);
    await Promise.all([...ids].filter(([ownerRef]) => wanted.includes(ownerRef)).map(async ([ownerRef, frameId]) => {
      const f = await adopt(tabId, parent, ownerRef, frameId).catch(() => null);
      if (f) out.set(ownerRef, f);
    }));
    return out;
  }
  async function adoptAll(tabId, parent, ownerRefs) {
    const reg = regOf(tabId), out = new Map(), need = [], now = performance.now();
    for (const r of ownerRefs) {
      const k = keyOf(parent, r), f = reg.owners.get(k);
      if (isLive(f)) out.set(r, f);
      else if (!(now - (reg.misses.get(k) ?? -Infinity) < FRAMES.RETRY_MS)) need.push(r);
    }
    if (need.length) {
      const pk = `${parent ? parent.prefix : ''}|${need.join(',')}`;
      // Reads run side by side: one matching round serves those after the same frames.
      if (!reg.mapping.has(pk)) reg.mapping.set(pk, map(tabId, parent, need).finally(() => reg.mapping.delete(pk)));
      const found = await reg.mapping.get(pk).catch(() => new Map());
      for (const r of need) {
        const f = found.get(r);
        if (f) out.set(r, f); else regOf(tabId).misses.set(keyOf(parent, r), performance.now());
      }
    }
    return out;
  }

  // The page's readable frames as handles, named if they were not yet (what a
  // snapshot does on the way). For code that looks into frames without a view:
  // cs(handle, method, …) then runs any page-runtime method inside that frame.
  async function scan(tabId) {
    const listed = await cs(tabId, 'frames').catch(() => null);
    const refs = (listed?.frames || []).slice(0, FRAMES.MAX).map((f) => f.ref);
    if (!refs.length) return [];
    const got = await adoptAll(tabId, null, refs).catch(() => new Map());
    return refs.map((r) => got.get(r)).filter(Boolean);
  }

  // ── Reading: frame contents written into a page result ──
  // v: a string, or an object with .text, that a page call returned. at: the tab
  // id or frame it came from. Every "contents hidden" frame line in it is
  // replaced by what that frame shows.
  async function expand(at, method, args, v) {
    const text = typeof v === 'string' ? v : v && typeof v.text === 'string' ? v.text : null;
    if (text == null || !text.includes(FRAME_HINT)) return v;
    const parent = typeof at === 'object' ? at : null, tabId = parent ? parent.tabId : at;
    if (parent && (parent.adopting || depthOf(parent) >= FRAMES.DEPTH)) return v;
    const hits = [...text.matchAll(FRAME_LINE)];
    if (!hits.length) return v;
    const cap = parent ? FRAMES.NESTED : FRAMES.MAX;
    // What is on screen first, then page order.
    const order = hits.map((m, i) => ({ m, i })).sort((a, b) => !!a.m[4] - !!b.m[4] || a.i - b.i);
    const take = order.slice(0, cap), over = new Set(order.slice(cap).map((o) => o.m.index));
    // A snapshot's own options carry over; a view inside an action's result is what is on screen.
    const o = method === 'snapshot' ? args?.[0] || {} : { viewportOnly: true, maxChars: 5000 };
    const opts = { mode: o.mode || 'all', viewportOnly: !!o.viewportOnly, maxChars: frameBudget(o.maxChars), wait: !!o.wait };
    const frames = await adoptAll(tabId, parent, take.map((t) => t.m[2])).catch(() => new Map());
    const blocks = new Map();
    await Promise.all(take.map(async ({ m }) => {
      const f = frames.get(m[2]);
      if (!f) return;
      const snap = await cs(f, 'snapshot', opts).catch(() => null);
      if (typeof snap === 'string' && snap) blocks.set(m.index, frameBlock(m[1], m[2], f, snap, m[4] || ''));
    }));
    if (!blocks.size && !over.size) return v;
    const out = text.replace(FRAME_LINE, (line, indent, ref, host, off, index) => blocks.get(index)
      ?? (over.has(index) ? `${indent}[${ref}] frame (cross-origin${host}: not read, over the ${cap}-frame limit; scroll to it and read_page with viewport_only)${off || ''}` : line));
    return typeof v === 'string' ? out : { ...v, text: out };
  }
  // A frame's own "major update" view says whose it is.
  function label(f, v) {
    const mark = (s) => { const i = s.lastIndexOf(MAJOR); return i < 0 ? s : `${s.slice(0, i + MAJOR.length)}frame ${f.prefix}: ${s.slice(i + MAJOR.length)}`; };
    if (typeof v === 'string') return mark(v);
    if (v && typeof v.text === 'string' && v.text.includes(MAJOR)) return { ...v, text: mark(v.text) };
    return v;
  }

  // ── Acting: which document an element argument means ──
  // Returns the tab id for the page itself, or a frame handle. A frame ref
  // names its frame (or fails as stale, before anything is sent); a label is
  // looked up in the page first, and goes to a frame only when the page has no
  // exact match for it and a frame does (or the page has nothing at all).
  async function place(tabId, a = {}) {
    const pre = refPrefix(a.ref);
    if (pre) return handle(tabId, pre, String(a.ref).trim());
    const reg = tabs.get(tabId);
    if (!reg?.live.size || isTopRef(a.ref)) return tabId;
    if (a.target == null && (a.ref == null || String(a.ref).trim() === '')) return tabId;
    const q = { ref: a.ref, target: a.target, near: a.near, nth: a.nth, role: a.role };
    const top = await cs(tabId, 'labelProbe', q).catch(() => null);
    if (!top || (top.ok && top.exact)) return tabId;
    const list = liveList(tabId);
    const got = await Promise.all(list.map((f) => cs(f, 'labelProbe', q).catch(() => null)));
    const exact = list.find((f, i) => got[i]?.ok && got[i].exact);
    if (exact) return exact;
    if (top.ok) return tabId;
    return list.find((f, i) => got[i]?.ok) || tabId;
  }
  // Both ends of a drag, checked to be in one document.
  async function placeBoth(tabId, a = {}) {
    const from = await place(tabId, a);
    if (a.to_ref == null && a.to_target == null) return from;
    const pre = refPrefix(a.to_ref);
    const to = pre ? handle(tabId, pre, String(a.to_ref).trim()) : typeof from === 'object' ? from : tabId;
    if (to !== from) throw new Error('A drag has to start and end in the same document: one end is in an embedded frame and the other is not. Nothing was done.');
    return from;
  }
  // A list of refs (reorder.order), checked to be in one document.
  function placeList(tabId, refs = []) {
    if (!Array.isArray(refs) || !refs.length) return tabId;
    let target = null, sawTop = false;
    for (const raw of refs) {
      const pre = refPrefix(raw);
      if (pre) {
        const f = handle(tabId, pre, String(raw).trim());
        if (sawTop || (target && target !== f)) throw new Error('All items to reorder must be in the same document: some refs are in an embedded frame and others are not. Nothing was done.');
        target = f;
      } else {
        if (target) throw new Error('All items to reorder must be in the same document: some refs are in an embedded frame and others are not. Nothing was done.');
        sawTop = true;
      }
    }
    return target || tabId;
  }
  // The frame holding keyboard focus, when focus is inside one (keys with no ref).
  async function focused(tabId) {
    const reg = tabs.get(tabId);
    if (!reg?.live.size) return tabId;
    let at = tabId, parent = null;
    for (let d = 0; d < FRAMES.DEPTH; d++) {
      const ref = await cs(at, 'activeFrame').catch(() => null);
      const f = ref && reg.owners.get(keyOf(parent, ref));
      if (!isLive(f)) break;
      at = parent = f;
    }
    return at;
  }

  // ── Coordinates: a point in a frame → a point in the window ──
  // Each frame on the way out says where the frame inside it sits (content.js
  // frameBox), scrolling the point into view as it goes: border, padding, a
  // scaled frame, a frame in a frame and a scrolled page all end up in x/y.
  // covered: something in an outer document sits on that point.
  async function toTop(at, p, quiet = false) {
    if (typeof at !== 'object' || !p) return p;
    let x = p.x, y = p.y, cover = '', moved = false;
    for (let f = at; f; f = f.parent) {
      let b;
      try { b = await cs(f.parent || f.tabId, 'frameBox', { ref: f.ownerRef, x, y }); }
      catch (e) { if (/is no longer on the page/.test(e.message)) throw gone(f); throw e; }
      if (!b) throw new Error('Page is navigating; try again.');
      x = b.x; y = b.y;
      moved ||= !!b.moved;
      if (!cover && (b.covered || !b.visible)) cover = b.covered ? `the page covers that part of the frame with ${b.covered}` : 'that part of the frame is outside the window';
    }
    // Something scrolled to bring the point in: let the window draw it there.
    if (moved) await cs(at.tabId, 'paintSettle').catch(() => {});
    // Input follows: the page around the frame is watched from here (after any scrolling).
    if (!quiet) await watch(at);
    return { ...p, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, covered: !!p.covered || !!cover, cover, fx: p.x, fy: p.y };
  }
  // Before a trusted press: move the mouse to the window point and have the frame
  // confirm it arrived at the frame point. The browser places frames from its last
  // drawn picture, so right after a scroll the first move can land elsewhere; it
  // is tried again after a paint. false: trusted input does not reach that point.
  async function lands(at, p) {
    if (typeof at !== 'object' || !move) return true;
    for (let i = 0; i < 4; i++) {
      await move(at.tabId, p.x, p.y);
      if (await cs(at, 'pointerAt', { x: p.fx, y: p.fy, wait: 60 + 40 * i }).catch(() => false)) return true;
      await cs(at.tabId, 'paintSettle').catch(() => {});
    }
    return false;
  }
  // Where the frame's viewport sits in the window as it is now (no scrolling):
  // window point = o + s × frame point.
  async function boxOf(at) {
    let ox = 0, oy = 0, sx = 1, sy = 1;
    for (let f = typeof at === 'object' ? at : null; f; f = f.parent) {
      const b = await cs(f.parent || f.tabId, 'frameBox', { ref: f.ownerRef });
      if (!b) throw new Error('Page is navigating; try again.');
      ox = b.ox + b.sx * ox; oy = b.oy + b.sy * oy; sx *= b.sx; sy *= b.sy;
    }
    return { ox, oy, sx, sy };
  }
  const r1 = (n) => Math.round(n * 10) / 10;
  // A rect in a frame → the window (its centre is scrolled into view first).
  async function rectToTop(at, r) {
    if (typeof at !== 'object' || !r) return r;
    await toTop(at, { x: r.x + r.w / 2, y: r.y + r.h / 2 }, true);
    const b = await boxOf(at);
    return { x: r1(b.ox + r.x * b.sx), y: r1(b.oy + r.y * b.sy), w: r1(r.w * b.sx), h: r1(r.h * b.sy) };
  }
  // A drag's two points: the start is scrolled into view, the end must then be in the window too.
  async function dragToTop(at, p) {
    if (typeof at !== 'object' || !p) return p;
    const s = await toTop(at, { x: p.x1, y: p.y1 });
    const b = await boxOf(at), vp = await cs(at.tabId, 'viewport');
    const x2 = r1(b.ox + p.x2 * b.sx), y2 = r1(b.oy + p.y2 * b.sy);
    if (vp && !(x2 >= 0 && y2 >= 0 && x2 <= vp.w && y2 <= vp.h)) throw new Error(`The drag would end at (${x2}, ${y2}), outside the ${vp.w}×${vp.h} window; no input was sent. Scroll the destination into view first.`);
    return { ...p, x1: s.x, y1: s.y, x2, y2, covered: s.covered, cover: s.cover };
  }

  // ── What an action in a frame changed around the frame ──
  // The page is watched from just before the input, and its change report is
  // added once, after the frame's own.
  const around = new Map();
  async function watch(at) {
    if (typeof at !== 'object') return;
    around.set(at.tabId, at.prefix);
    await cs(at.tabId, 'begin').catch(() => {});
  }
  async function aroundReport(tabId) {
    const pre = around.get(tabId);
    if (!pre) return '';
    around.delete(tabId);
    const s = await cs(tabId, 'changeReport').catch(() => '');
    return typeof s === 'string' && s.trim() ? `\n\nOutside frame ${pre}:${s.replace(/^\n\n/, '\n')}` : '';
  }

  // ── A frame whose document went during an action ──
  // The action sent it to a new document (a form step, a redirect) or took it
  // off the page (a consent dialog that closed). Waits, bounded, for the new
  // document, names it, and returns its view with the action's result.
  async function navigated(tabId, t0) {
    const reg = tabs.get(tabId);
    if (!reg) return '';
    const load = (id) => reg.loads.get(id) || { start: 0, commit: 0, loading: false };
    // Still on its document with a navigation begun since (not the one that brought
    // this document), or retired since the action started.
    const leaving = () => [...reg.live.values()].filter((f) => { const l = load(f.frameId); return l.start >= t0 && l.start > f.since && l.commit < l.start; });
    const left = () => [...reg.dead].filter(([, d]) => d.at >= t0 && !d.told);
    if (!leaving().length && !left().length) return '';
    // A call that found the frame gone can beat the navigation events by a moment.
    const now = performance.now(), end = now + FRAMES.NAV_WAIT_MS, grace = now + 250;
    const busy = () => leaving().length > 0 || left().some(([, d]) => { const l = load(d.frameId); return l.commit >= t0 ? l.loading : l.start >= t0 || performance.now() < grace; });
    while (busy() && performance.now() < end) await sleep(40);
    const out = [];
    for (const [old, d] of left()) {
      d.told = true;
      // Its parent frame went too: the parent's report covers it.
      if (d.parent && !isLive(d.parent)) continue;
      if (load(d.frameId).commit < t0) {
        const tree = await chrome.webNavigation.getAllFrames({ tabId }).catch(() => null);
        if (tree && !tree.some((x) => x.frameId === d.frameId)) out.push(`Frame ${old} left the page; ${old} refs are stale.`);
        continue;
      }
      const f = await adopt(tabId, d.parent, d.ownerRef, d.frameId).catch(() => null);
      const snap = f ? await cs(f, 'snapshot', { mode: 'all', maxChars: 4000, wait: true }).catch(() => null) : null;
      if (!f || typeof snap !== 'string') { out.push(`Frame ${old} navigated, and its new content could not be read; ${old} refs are stale. read_page to look again.`); continue; }
      out.push(`Frame ${old} navigated → ${clip(splitSnapshot(snap).header[0] || f.url, 160)} (now frame ${f.prefix}; ${old} refs are stale)\n\nFrame now:\n${frameBody(snap)}`);
    }
    for (const f of leaving()) out.push(`Frame ${f.prefix} started loading another document that has not arrived yet; wait for it, then read_page (its refs will be stale).`);
    return out.length ? `\n\n${out.join('\n\n')}` : '';
  }

  // Refs that are not on the page: each asked of its own document, and a ref to
  // a frame that is gone is gone.
  async function refsGone(tabId, refs = []) {
    if (!refs.some((r) => refPrefix(r))) return cs(tabId, 'refsGone', refs);
    const reg = tabs.get(tabId), groups = new Map(), gone = new Set();
    for (const r of refs) {
      const pre = refPrefix(r), at = pre ? reg?.live.get(pre) : tabId;
      if (at == null) { gone.add(r); continue; }
      groups.set(at, [...(groups.get(at) || []), r]);
    }
    for (const [at, list] of groups) {
      const res = await cs(at, 'refsGone', list).catch((e) => (typeof at === 'object' ? list : Promise.reject(e)));
      if (res == null) { if (typeof at !== 'object') return null; list.forEach((r) => gone.add(r)); continue; }
      res.forEach((r) => gone.add(r));
    }
    return refs.filter((r) => gone.has(r));
  }

  return {
    expand, scan, label, place, placeBoth, placeList, focused, toTop, lands, rectToTop, dragToTop, watch, aroundReport, navigated, refsGone, gone, lost, handle,
    live: liveList,
    any: (tabId) => !!tabs.get(tabId)?.live.size,
    dropAround: (tabId) => { around.delete(tabId); },
    forget: (tabId) => { tabs.delete(tabId); around.delete(tabId); },
    // For tests.
    _tabs: tabs,
  };
}
