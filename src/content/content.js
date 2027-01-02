// TuffAgent page runtime. Lives in the extension's isolated world, so refs
// survive between tool calls without touching the page's own JS.
(() => {
  if (window.__tuff) return;

  // ── Timers in a hidden tab ──
  // A tab the user isn't looking at has its timers run at most once a second
  // (Chrome and Firefox), and once a minute after five minutes hidden (Chrome),
  // so an 80 ms quiet wait took a second there, and a wait in steps took a
  // second a step. While the page is hidden, each timer here also asks the panel
  // (visible, so its own timers run on time) to wake it: tools.js answers
  // tuffWake after that many ms, for tabs it is working in. One request covers
  // the earliest timer due, so a quiet wait that restarts on every change sends
  // no more of them. The page's own timer stays as the fallback, whichever comes
  // first: with the panel closed or reloaded, nothing waits longer than it would
  // have without this. Active tabs take the plain timer only. Every setTimeout
  // in this file is this one.
  const WAKE_MAX_MS = 65000;
  const plainSet = globalThis.setTimeout.bind(globalThis), plainClear = globalThis.clearTimeout.bind(globalThis);
  const wakeDue = new Set(), wakeAsked = new Set();
  let wakeOffUntil = 0;
  // A background tab the panel has turned focus emulation on for (trusted input)
  // says it is visible, and its timers are still throttled: the panel says so
  // with each call.
  let emulatedFront = false;
  const backgroundHint = (v) => { emulatedFront = !!v; };
  function setTimeout(fn, ms = 0) {
    ms = Math.max(0, +ms || 0);
    const h = { fn, done: false, at: 0 };
    h.t = plainSet(() => fireWake(h), ms);
    if ((document.hidden || emulatedFront) && ms <= WAKE_MAX_MS && chrome.runtime?.id) {
      h.at = performance.now() + ms;
      wakeDue.add(h);
      askWake();
    }
    return h;
  }
  function clearTimeout(h) {
    if (!h || typeof h !== 'object') return;
    h.done = true;
    plainClear(h.t);
    wakeDue.delete(h);
  }
  function fireWake(h) {
    if (h.done) return;
    clearTimeout(h);
    try { h.fn(); } catch (e) { queueMicrotask(() => { throw e; }); }
  }
  function askWake() {
    if (!wakeDue.size || performance.now() < wakeOffUntil) return;
    let next = Infinity;
    for (const h of wakeDue) if (h.at < next) next = h.at;
    // A wake for this time or earlier is already on its way.
    for (const a of wakeAsked) if (a <= next + 2) return;
    wakeAsked.add(next);
    let ok = false;
    chrome.runtime.sendMessage({ tuffWake: Math.ceil(next - performance.now()) }).then((r) => { ok = r === true; }, () => {}).then(() => {
      wakeAsked.delete(next);
      // Nobody answers (no panel works this tab): the plain timers carry on alone for a while.
      if (!ok) { wakeOffUntil = performance.now() + 5000; return; }
      const now = performance.now();
      for (const h of [...wakeDue]) if (h.at <= now + 4) fireWake(h);
      askWake();
    });
  }

  const HOST_ID = '__tuff_host';
  const DOCUMENT_ID = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  let refs = new Map();
  let ids = new WeakMap();
  let seq = 0;
  // In a cross-origin child frame the panel names this document ("f2", see
  // frameInfo) and every ref carries that name ("f2e12"): refs from different
  // frames, or from the document a frame held before it navigated, never collide.
  let PREFIX = '';

  // A page that lives for hours names tens of thousands of elements. The oldest refs
  // whose element no longer exists go; the newer ones keep what they were, to be found again.
  const REFS_KEPT = 5000;
  let refsMax = REFS_KEPT * 2;
  function pruneRefs() {
    let old = refs.size - REFS_KEPT;
    for (const [id, e] of refs) { if (old-- <= 0) break; if (!e.w.deref()) refs.delete(id); }
    refsMax = refs.size + REFS_KEPT;
  }
  // role + name are kept so a ref whose element was re-rendered can be found again.
  const refOf = (el, role, name) => {
    let r = ids.get(el);
    if (!r) { r = PREFIX + 'e' + (++seq); ids.set(el, r); refs.set(r, { w: new WeakRef(el) }); if (refs.size > refsMax) pruneRefs(); }
    if (role && name) Object.assign(refs.get(r), { role, name });
    return r;
  };
  const isRef = (s) => /^(?:f\d+)?e\d+$/.test(s);

  // ── Which row a ref means ──
  // A list re-renders, sorts, drops a row or recycles its nodes as it scrolls, and
  // the node a ref was read on ends up showing another record. So a ref to one of
  // several controls with the same name ("Delete", "Approve") also remembers its
  // row: the text of the largest box around it that holds no other control of
  // that name. Using the ref later means that row, wherever it now is; when the
  // row is gone the ref is stale, and the node's new row gets a new ref.
  const CTX_MAX = 160;
  // The parent in the tree as it is drawn: a slotted node's parent is its slot.
  const upOf = (n) => n.assignedSlot || n.parentElement || n.parentNode?.host || null;
  const holds = (box, n) => !!n && (box.contains(n) || (n.getRootNode() !== box.getRootNode() && within(box, n)));
  // The text pieces under box (one per text node, in order), without skip's own.
  function chunksOf(box, skip, max = 8, chars = CTX_MAX) {
    const out = [];
    const w = box.ownerDocument.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let size = 0;
    for (let n = w.nextNode(), k = 0; n && k < 60 * max && out.length < max && size < chars; n = w.nextNode(), k++) {
      const t = clean(n.data);
      if (!t || (skip && skip.contains(n))) continue;
      const tn = n.parentElement?.tagName;
      if (tn === 'SCRIPT' || tn === 'STYLE') continue;
      out.push(clip(t, 60)); size += t.length;
    }
    return out.join('\n');
  }
  // The largest box around el (at most 8 up) that holds neither of the same-named
  // controls nearest to it in page order: a box is a run of the page, so one that
  // holds any other of them holds one of those two.
  function rowBox(el, prev, next) {
    let box = null;
    for (let p = upOf(el), k = 0; p && k < 8 && p !== document.body && p !== document.documentElement; p = upOf(p), k++) {
      if (holds(p, prev) || holds(p, next)) break;
      box = p;
    }
    return box || upOf(el) || el;
  }
  // el comes before any text of its row. (A table row is listed whole, above its controls.)
  function leads(el, box) {
    if (el.closest('tr, [role=row]')) return false;
    const w = box.ownerDocument.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(), k = 0; n && k < 60; n = w.nextNode(), k++) {
      if (clean(n.data) && !el.contains(n)) return !!(el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);
    }
    return false;
  }
  // Without its icons ("⋯"): words and numbers only.
  const rowNote = (ctx, max) => { const t = ctx.split('\n').filter((c) => /[\p{L}\p{N}]/u.test(c)).join(' '); return t ? ` (row: ${clip(t, max)})` : ''; };
  // The row a same-named control was read in, for the result of an action on it.
  const rowOf = (el) => { const e = refs.get(ids.get(el)); return e?.many && e.ctx ? rowNote(e.ctx, 80) : ''; };
  // Still the same row: it starts the same and at least half of it reads the same
  // (a count, a price or a status changed in place), or two thirds of it does
  // whatever it starts with ("2 min ago" became "3 min ago"). Another record
  // does neither; rows that differ in one cell of three are the known limit.
  function sameRow(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    const x = a.split('\n'), y = b.split('\n'), left = [...y];
    const most = Math.max(x.length, y.length);
    let common = 0;
    for (const c of x) { const i = left.indexOf(c); if (i >= 0) { left.splice(i, 1); common++; } }
    return common * 2 >= most && (x[0] === y[0] || common * 3 >= most * 2);
  }
  // Single-page apps change the page without loading one. The route is the path,
  // plus the fragment when the app routes with it ("#/inbox", "#!/a", "#inbox/42").
  const routeKey = () => location.pathname + (/^#!|\//.test(location.hash) ? location.hash : '');
  // What a snapshot saw of a control: where it was, its row, and the route.
  function noteRef(id, rect, box, ctx) {
    const e = refs.get(id);
    e.rect = rect; e.route = routeKey();
    if (ctx == null) { if (!e.many) e.ctx = undefined; return; }
    e.ctx = ctx; e.many = true;
    if (e.row?.deref() !== box) e.row = new WeakRef(box);
  }
  // The node shows another row now: the old ref keeps meaning the old one.
  const GONE = { deref: () => undefined };
  function reissue(el, id) {
    const e = refs.get(id);
    e.w = GONE;
    ids.delete(el);
    return (e.moved = refOf(el, e.role, e.name));
  }
  // Does a connected element still show the row its ref was read in?
  function stillMeant(el, e) {
    if (e.ctx == null) return true;
    const box = e.row?.deref();
    if (!box || !box.isConnected || !holds(box, el)) return false;
    const now = chunksOf(box, el);
    if (!sameRow(e.ctx, now)) return false;
    e.ctx = now;
    return true;
  }
  const byRef = (r) => {
    const id = String(r).trim().replace(/^\[|\]$/g, '');
    const e = refs.get(id);
    const el = e?.w.deref();
    if (el && el.isConnected && stillMeant(el, e)) return el;
    return e?.name ? refind(id, e) : null;
  };
  // Frameworks swap nodes on re-render: find the control this ref meant among the
  // visible ones with its role and name. One that was alone of its name when read
  // is the one there now. One of several is the one whose row reads the same,
  // wherever it moved to (after a filter, a sort, a row deleted above it); rows
  // that read alike are told apart by where they were. No such row: stale.
  function refind(id, e) {
    // After a route change the old page's controls are gone for good: a namesake
    // on the new page is another control, however alike it looks.
    if (e.route && e.route !== routeKey() && !e.w.deref()?.isConnected) return null;
    const hits = [];
    for (const el of elements(document.body || document.documentElement)) {
      if ((roleOf(el) || tag(el)) !== e.role || nameOf(el, e.role) !== e.name || !visible(el)) continue;
      hits.push(el);
    }
    let hit = null;
    if (e.ctx == null) hit = hits.length === 1 ? hits[0] : hits.length > 1 && e.rect ? hits.find((el) => sameSpot(el, e.rect)) : null;
    else if (hits.length === 1) {
      // The last one left of several: its box now runs to the top of the list, so
      // look for the old row's words inside it.
      const box = rowBox(hits[0]), all = chunksOf(box, hits[0], 60, 3000).split('\n');
      if (e.ctx.split('\n').every((c) => all.includes(c))) { hit = hits[0]; e.row = new WeakRef(box); }
    } else {
      const rows = hits.map((el, i) => { const box = rowBox(el, hits[i - 1], hits[i + 1]); return { el, box, ctx: chunksOf(box, el) }; });
      const same = rows.filter((x) => x.ctx === e.ctx);
      // A row that reads exactly as another ref's row is that ref's, not this one
      // changed in place ("alpha" and "bravo" rows alike but for one cell).
      const taken = new Set();
      if (!same.length) for (const o of refs.values()) if (o !== e && o.ctx && o.role === e.role && o.name === e.name) taken.add(o.ctx);
      const like = same.length ? same : rows.filter((x) => sameRow(e.ctx, x.ctx) && !taken.has(x.ctx));
      const pick = like.length === 1 ? like[0] : like.length > 1 && e.rect ? like.find((x) => sameSpot(x.el, e.rect)) : null;
      if (pick) { hit = pick.el; e.ctx = pick.ctx; e.row = new WeakRef(pick.box); }
    }
    if (!hit) return null;
    ids.set(hit, id); e.w = new WeakRef(hit);
    return hit;
  }
  const sameSpot = (el, was) => {
    const r = rectOf(el);
    return Math.abs(r.x - was.x) <= 6 && Math.abs(r.y - was.y) <= 6 && Math.abs(r.w - was.w) <= 6 && Math.abs(r.h - was.h) <= 6;
  };
  // Why a ref no longer resolves, with what it was: enough to aim by label instead.
  function staleMsg(id) {
    const e = refs.get(id);
    if (!e?.name) return `Ref ${id} is stale or unknown — the element is gone or was re-rendered. Use target (its label) or read_page again.`;
    const what = `${e.role} "${e.name}"${e.ctx ? ` in the row "${clip(e.ctx.replace(/\n/g, ' · '), 70)}"` : ''}`;
    if (e.route && e.route !== routeKey()) return `Ref ${id} is stale: it was ${what} on ${e.route}, and the page is now ${routeKey()}. Use a ref from the current page, or target (the label).`;
    // The control that showed that row shows another now, under a ref of its own.
    const there = e.moved && refs.get(e.moved);
    const now = there?.w.deref()?.isConnected ? ` The control that was there is now [${e.moved}]${there.ctx ? `, in the row "${clip(there.ctx.replace(/\n/g, ' · '), 70)}"` : ''}.` : '';
    return `Ref ${id} is stale: it was ${what}, and ${e.ctx ? 'that row is no longer on the page (the list was re-rendered, or the row scrolled out of a virtualized list)' : 'the element is gone or was re-rendered'}.${now} Use target (its label${e.ctx ? ', with near' : ''})${e.ctx ? ', scroll the row back in,' : ''} or read_page again.`;
  }

  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const tag = (el) => el.tagName.toLowerCase();
  const styleOf = (el) => el.ownerDocument.defaultView.getComputedStyle(el);
  // Firefox: a content script sees page objects through Xray wrappers, and what it
  // puts into a DataTransfer through one belongs to the script, so the page's own
  // handlers read it back empty. wrappedJSObject is the page's view of the same
  // object. Chrome has no such wrapper and gets the object itself.
  const pageSide = (o) => o?.wrappedJSObject || o;

  const ROLES = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox',
    'menuitemradio', 'option', 'combobox', 'textbox', 'searchbox', 'slider', 'spinbutton', 'listbox', 'treeitem', 'file']);
  // Inline elements: their text belongs to the block around them.
  const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'BDO', 'BR', 'CITE', 'CODE', 'DATA', 'DEL', 'DFN', 'EM', 'FONT', 'I', 'INS', 'KBD',
    'LABEL', 'MARK', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR', 'WBR']);
  const INPUT_ROLE = { checkbox: 'checkbox', radio: 'radio', range: 'slider', button: 'button', submit: 'button',
    reset: 'button', image: 'button', search: 'searchbox', file: 'file', number: 'spinbutton' };
  // Controls whose text is their name: text inside them isn't listed again.
  const CONTROL_SEL = 'a[href],button,select,textarea,[role=button],[role=link],[role=menuitem],[role=option],[role=tab],[role=checkbox],[role=radio],[role=switch]';

  function isEditable(el) {
    const ce = el.getAttribute('contenteditable');
    return ce === '' || ce === 'true' || ce === 'plaintext-only';
  }

  // The checkbox/radio a <label> stands in for, when the input itself is hidden
  // (custom-styled checkboxes): clicking the label is the only way to toggle it.
  function labelControl(el) {
    const c = el.control;
    return c && (c.type === 'checkbox' || c.type === 'radio') && !visible(c) ? c : null;
  }

  function roleOf(el) {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit.split(' ')[0];
    switch (tag(el)) {
      case 'a': return el.hasAttribute('href') ? 'link' : null;
      case 'button': case 'summary': return 'button';
      case 'select': return el.multiple ? 'listbox' : 'combobox';
      case 'textarea': return 'textbox';
      case 'input': {
        const t = (el.type || 'text').toLowerCase();
        return t === 'hidden' ? null : INPUT_ROLE[t] || 'textbox';
      }
      case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': return 'heading';
      case 'img': return 'img';
      case 'label': { const c = labelControl(el); return c ? INPUT_ROLE[c.type] : null; }
    }
    if (isEditable(el)) return 'textbox';
    return null;
  }

  // Clickable by styling alone: React/Vue click handlers leave no attribute, but
  // the element gets cursor:pointer. Children inherit the cursor, so only the
  // outermost element with it counts.
  const NO_POINTER = new Set(['HTML', 'BODY', 'IFRAME', 'FRAME', 'CANVAS', 'VIDEO']);
  function pointer(el) {
    if (NO_POINTER.has(el.tagName)) return false;
    if (styleOf(el).cursor !== 'pointer') return false;
    const p = el.parentElement || el.parentNode?.host;
    return !p || styleOf(p).cursor !== 'pointer';
  }
  function grabCursor(el) {
    if (NO_POINTER.has(el.tagName)) return false;
    const c = styleOf(el).cursor;
    if (c !== 'grab' && c !== 'move') return false;
    const p = el.parentElement || el.parentNode?.host;
    return !p || (styleOf(p).cursor !== 'grab' && styleOf(p).cursor !== 'move');
  }
  function isDraggableItem(el) {
    return el.getAttribute?.('draggable') === 'true' || grabCursor(el);
  }

  // The last line is pointer(el) || isDraggableItem(el) with one style lookup
  // instead of two: this runs for every element of every walk over the page.
  function isInteractive(el, role) {
    if (role && ROLES.has(role)) return true;
    if (el.hasAttribute('onclick') || (el.tabIndex >= 0 && el.hasAttribute('tabindex') && role !== 'heading')) return true;
    // A <label> styled as clickable, whose field is listed itself: one control, not two.
    if (el.tagName === 'LABEL' && el.control && visible(el.control)) return false;
    if (role === 'heading') return false;
    if (el.getAttribute('draggable') === 'true') return true;
    if (NO_POINTER.has(el.tagName)) return false;
    const c = styleOf(el).cursor;
    if (c !== 'pointer' && c !== 'grab' && c !== 'move') return false;
    const p = el.parentElement || el.parentNode?.host;
    if (!p) return true;
    const pc = styleOf(p).cursor;
    return c === 'pointer' ? pc !== 'pointer' : pc !== 'grab' && pc !== 'move';
  }

  // A field's label when the page didn't link one: the short text right before it.
  function nearLabel(el) {
    for (let n = el, hops = 0; n && hops < 3; n = n.parentElement, hops++) {
      const s = n.previousElementSibling;
      if (s && !s.matches('input,select,textarea,button')) {
        const t = clean(s.innerText);
        if (t) return t.length <= 60 ? t : '';
      }
      const p = n.parentElement;
      if (!p || p.querySelectorAll('input,select,textarea').length > 1) break;
    }
    return '';
  }

  // Icon-only buttons with no label: words from their classes, test ids and icon
  // names ("close", "trash", "chevron right") beat an empty name.
  const HINT_SKIP = /^(icon|icons|ico|svg|btn|button|img|image|css|jsx|styled|material|symbols|outlined|rounded|filled|sharp|fas|far|fab|glyphicon|component|wrapper|container|root|inner|default|small|large|medium|primary|secondary|tertiary|ghost|base|item|wrap|text|label|style|styles|module|active|hover|focus|disabled|true|false|null|undefined)$/;
  function iconHint(el) {
    const words = [];
    // The sprite's <use href="#icon-trash"> sits inside the <svg>, so take the first few, not the first.
    const from = [el, ...(el.querySelectorAll?.('svg, i, use, [class*="icon" i], [data-icon]') || [])].slice(0, 4);
    for (const n of from) {
      const cls = typeof n.className === 'string' ? n.className : n.getAttribute('class') || '';
      const raw = [n.getAttribute('data-testid'), n.getAttribute('data-test-id'), n.getAttribute('data-icon'), n.id, cls,
        (n.getAttribute('href') || n.getAttribute('xlink:href') || '').split('#')[1]].filter(Boolean).join(' ');
      for (const w of raw.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^A-Za-z]+/)) {
        const x = w.toLowerCase();
        if (x.length >= 3 && x.length <= 14 && !HINT_SKIP.test(x) && !words.includes(x)) words.push(x);
      }
    }
    return words.length ? `[icon: ${words.slice(0, 3).join(' ')}]` : '';
  }

  function nameOf(el, role) {
    let n = el.getAttribute('aria-label') || '';
    if (!n) {
      const lb = el.getAttribute('aria-labelledby');
      // Ids are looked up in the element's own tree first: inside a shadow root they are that root's.
      if (lb) { const scope = el.getRootNode(); n = lb.split(/\s+/).map((id) => (scope.getElementById?.(id) || el.ownerDocument.getElementById(id))?.textContent || '').join(' '); }
    }
    const field = role === 'textbox' || role === 'searchbox' || role === 'combobox' || role === 'spinbutton' || role === 'slider';
    const lbs = n ? null : labelsFor(el);
    if (lbs?.length) n = [...lbs].map((l) => l.textContent).join(' ');
    if (!n) n = el.getAttribute('alt') || '';
    // A listbox is not named by its options (it would read as all of them, and
    // tie with a lone option on its label).
    if (!n && !field && tag(el) !== 'select' && role !== 'listbox') n = shownText(el) || (el.namespaceURI === 'http://www.w3.org/2000/svg' ? el.textContent : '') || '';
    if (!n && tag(el) === 'input' && /^(submit|button|reset)$/.test(el.type)) n = el.value;
    if (!n) n = el.getAttribute('title') || el.getAttribute('data-tooltip') || el.getAttribute('placeholder') || '';
    if (!n && field) n = nearLabel(el);
    if (!n) n = el.getAttribute('name') || '';
    if (!n && !field) {
      const img = el.querySelector?.('img[alt], svg[aria-label], [title], svg title');
      if (img) n = img.getAttribute('alt') || img.getAttribute('aria-label') || img.getAttribute('title') || img.textContent || '';
    }
    // A label that stands in for a hidden checkbox and holds no words (a drawn switch) is called what the input is.
    if (!clean(n) && tag(el) === 'label') { const c = labelControl(el); if (c) n = c.getAttribute('aria-label') || [...(c.getAttribute('aria-labelledby') || '').split(/\s+/)].map((id) => (id && c.getRootNode().getElementById?.(id)?.textContent) || '').join(' ') || c.getAttribute('title') || ''; }
    if (!clean(n) && !field) n = pseudoText(el);
    if (!clean(n) && !field && el.tagName !== 'IMG') n = iconHint(el);
    return clip(clean(n), 80);
  }
  // innerText stops at a <slot>: a component's <button><slot></slot></button> has
  // none of the label its user wrote between the tags. Read through slots there.
  function shownText(el) {
    if (el.getRootNode().host && el.querySelector('slot')) return clean(deepText(el));
    return el.innerText || (el.tagName.includes('-') && shadowOf(el) ? clean(deepText(el)) : '');
  }
  // Text a stylesheet draws (content: "Close"), which the DOM never holds. Icon
  // fonts put private-use glyphs there, and decorations put arrows and bullets:
  // only words, numbers and money signs count.
  function pseudoPart(el, which) {
    const c = getComputedStyle(el, which).content;
    if (!c || c === 'none' || c === 'normal') return '';
    let out = '';
    for (const m of c.matchAll(/"((?:[^"\\]|\\.)*)"|attr\(([\w-]+)\)/g)) out += m[2] ? el.getAttribute(m[2]) || '' : m[1].replace(/\\(.)/g, '$1');
    out = out.replace(/[\uE000-\uF8FF]/g, '');
    return /[\p{L}\p{N}$€£¥₹%*]/u.test(out) ? out : '';
  }
  const pseudoText = (el) => pseudoPart(el, '::before') + pseudoPart(el, '::after');

  const VIS = { checkOpacity: true, checkVisibilityCSS: true };
  // display:contents: no box of its own (so every visibility test says no), yet
  // its children are drawn. Whole apps sit in such wrappers, and so do grid rows.
  const boxless = (el) => !!el.firstChild && styleOf(el).display === 'contents';
  function boxRect(el) {
    const r = el.getBoundingClientRect();
    if (r.width || r.height || !boxless(el)) return r;
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect();
  }
  function visible(el) {
    if (el.checkVisibility && !el.checkVisibility(VIS) && !overlaid(el)) {
      if (!boxless(el) || styleOf(el).visibility === 'hidden') return false;
      const p = el.parentElement;
      if (p && p.checkVisibility && !p.checkVisibility(VIS) && !visible(p)) return false;
      const r = boxRect(el);
      return r.width > 1 && r.height > 1;
    }
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }
  // A checkbox or radio that is drawn by a box of its own, with the real input
  // laid over it at opacity 0 (MUI, Ant Design): transparent, but it is what a
  // click lands on and what holds the state, so it counts as shown. Only the
  // input itself may be the transparent thing; one that is clipped to a pixel
  // (screen-reader-only) stays hidden and its label stands in for it.
  function overlaid(el) {
    if (el.tagName !== 'INPUT' || (el.type !== 'checkbox' && el.type !== 'radio')) return false;
    const p = el.parentElement;
    return !!p && el.checkVisibility({ checkVisibilityCSS: true }) && p.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  }

  // Where an <iframe>'s own viewport starts inside the element: past its border
  // and its padding. (Padding used to be left out, so a control in a padded
  // frame was aimed at that many pixels up and to the left of where it is.)
  const frameInset = (f) => {
    const st = f.ownerDocument.defaultView.getComputedStyle(f);
    return { x: f.clientLeft + (parseFloat(st.paddingLeft) || 0), y: f.clientTop + (parseFloat(st.paddingTop) || 0) };
  };
  // How much a frame is drawn larger or smaller than its own page (a CSS transform); 1 when it isn't.
  const frameScale = (f, r) => {
    const unit = (n, d) => { const v = d ? n / d : 1; return !(v > 0) || Math.abs(v - 1) < 0.01 ? 1 : v; };
    return { sx: unit(r.width, f.offsetWidth), sy: unit(r.height, f.offsetHeight) };
  };
  // Rect in top-level viewport coordinates, through the same-origin iframes it is
  // in: a point p of its own document is at ox + p.x × sx, oy + p.y × sy.
  function rectOf(el) {
    const r = boxRect(el);
    let ox = 0, oy = 0, sx = 1, sy = 1;
    let win = el.ownerDocument.defaultView;
    while (win && win !== window && win.frameElement) {
      const fr = win.frameElement.getBoundingClientRect(), inset = frameInset(win.frameElement), k = frameScale(win.frameElement, fr);
      ox = fr.left + (inset.x + ox) * k.sx; oy = fr.top + (inset.y + oy) * k.sy;
      sx *= k.sx; sy *= k.sy;
      win = win.parent;
    }
    const x = ox + r.left * sx, y = oy + r.top * sy, w = r.width * sx, h = r.height * sy;
    return { x, y, w, h, cx: x + w / 2, cy: y + h / 2, ox, oy, sx, sy };
  }
  // A top-level point in the coordinates of the document r's element is in.
  const inDoc = (r, x, y) => ({ x: (x - r.ox) / r.sx, y: (y - r.oy) / r.sy });

  // Part of the element inside the viewport (top-level coords), or null.
  function viewRect(el) {
    const r = rectOf(el);
    const x1 = Math.max(0, r.x), y1 = Math.max(0, r.y), x2 = Math.min(innerWidth, r.x + r.w), y2 = Math.min(innerHeight, r.y + r.h);
    if (x2 - x1 < 1 || y2 - y1 < 1) return null;
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, ox: r.ox, oy: r.oy, sx: r.sx, sy: r.sy, full: r };
  }

  // visible(el) && viewRect(el), measuring the element once (the walks that keep
  // only what is on screen ask both of every control).
  function inView(el) {
    const r = viewRect(el);
    return r && r.full.w > 1 && r.full.h > 1 && shown(el) ? r : null;
  }

  const frameDoc = (f) => { try { return f.contentDocument; } catch { return null; } };
  // Is n inside anc, in the tree as it is drawn (a slotted node sits in its slot)?
  const within = (anc, n) => { while (n) { if (n === anc) return true; n = n.assignedSlot || n.parentNode || n.host; } return false; };

  // ── Shadow roots ──
  // Open roots are on the element. Closed ones are reachable only through the
  // extension API (chrome.dom in Chrome, a property in Firefox); a page script
  // has neither, and then a closed component is honestly opaque. The API call
  // crosses into the browser, so it is asked only where a root can be: custom
  // elements, and childless boxes of the few built-in tags that can host one.
  const HOSTS = new Set(['ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BODY', 'DIV', 'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'MAIN', 'NAV', 'P', 'SECTION', 'SPAN']);
  const closedSeen = new WeakMap();
  let noRoot = new WeakSet(), noRootAt = 0;
  function shadowOf(el) {
    const open = el.shadowRoot;
    if (open) return open;
    const t = el.tagName;
    if (typeof t !== 'string' || !(t.includes('-') || (HOSTS.has(t) && !el.firstChild))) return null;
    if ('openOrClosedShadowRoot' in el) return el.openOrClosedShadowRoot || null;
    const api = globalThis.chrome?.dom?.openOrClosedShadowRoot;
    if (!api) return null;
    const known = closedSeen.get(el);
    if (known) return known;
    // "No root" can change (a component upgrades later), so it is only trusted briefly.
    const now = performance.now();
    if (now - noRootAt > 1500) { noRoot = new WeakSet(); noRootAt = now; }
    if (noRoot.has(el)) return null;
    let r = null;
    try { r = api.call(globalThis.chrome.dom, el) || null; } catch {}
    if (r) closedSeen.set(el, r); else noRoot.add(el);
    return r;
  }
  // Every shadow root a walk has met, for the things a document-level query or
  // observer cannot see into: dialogs, headings and mutations inside components.
  const roots = new Set();
  function liveRoots() {
    for (const r of roots) if (!r.host?.isConnected) roots.delete(r);
    return roots;
  }
  function deepAll(sel) {
    const out = [...document.querySelectorAll(sel)];
    for (const r of liveRoots()) out.push(...r.querySelectorAll(sel));
    return out;
  }
  function observeAll(mo, opts) {
    mo.observe(document.documentElement, opts);
    for (const r of liveRoots()) mo.observe(r, opts);
  }
  // An element's child nodes as drawn: a shadow host shows its shadow root, and a
  // slot shows what is assigned to it (its own children only when nothing is).
  function kidsOf(el) {
    const sr = shadowOf(el);
    if (sr) return sr.childNodes;
    if (el.tagName === 'SLOT') { const as = el.assignedNodes({ flatten: true }); if (as.length) return as; }
    return el.childNodes;
  }

  // The topmost element at a point of doc, never the pill's own buttons (fx):
  // what lies under them is what the agent aims at, sees covering a target, or clicks.
  function topAt(doc, x, y) {
    const el = doc.elementFromPoint(x, y);
    return el && el.id === HOST_ID && doc === document ? fx.under(x, y) : el;
  }
  // Topmost element at a viewport point, descending into shadow roots and same-origin frames.
  function hitDeep(x, y) {
    let doc = document, lx = x, ly = y, el = topAt(doc, lx, ly);
    for (;;) {
      for (let sr = el && shadowOf(el); sr; sr = shadowOf(el)) { const inner = sr.elementFromPoint(lx, ly); if (!inner || inner === el) break; el = inner; }
      if (el && (el.tagName === 'IFRAME' || el.tagName === 'FRAME')) {
        const d = frameDoc(el);
        if (!d) break;
        const fr = el.getBoundingClientRect(), inset = frameInset(el), k = frameScale(el, fr);
        lx = (lx - fr.left) / k.sx - inset.x; ly = (ly - fr.top) / k.sy - inset.y;
        doc = d; el = topAt(d, lx, ly);
        continue;
      }
      break;
    }
    return { el, lx, ly };
  }

  // ── Cross-origin child frames ──
  // This script cannot see into them. The panel runs a copy of it inside each
  // one worth reading and stitches the results together (tools.js, frames.js).
  // Here are the two ends of that: what a document knows about its child frames
  // (where they sit, which child of the window each is) and what a frame knows
  // about itself.
  const isFrameEl = (el) => el.tagName === 'IFRAME' || el.tagName === 'FRAME';
  // Big enough to hold a control: a one-line card field is about 200×20, while
  // tracking frames are 0×0 or 1×1 (and usually hidden, so never get this far).
  const FRAME_MIN = { w: 40, h: 16, area: 2000 };
  // Labelled as an advertisement by the page itself: listed, never read.
  const AD_FRAME = /(?:^|[\s_/-])(?:ad|ads|adslot|adframe|advert\w*|sponsor\w*)(?:[\s_/-]|$)/i;
  function crossFrame(el) {
    if (frameDoc(el) || !visible(el)) return null;
    const r = el.getBoundingClientRect();
    if (r.width < FRAME_MIN.w || r.height < FRAME_MIN.h || r.width * r.height < FRAME_MIN.area) return null;
    let host = '';
    try { host = new URL(el.src, location.href).host; } catch {}
    const label = [el.title, el.getAttribute('aria-label'), el.id, el.getAttribute('name'), typeof el.className === 'string' ? el.className : ''].filter(Boolean).join(' ');
    return { host, ad: AD_FRAME.test(label) };
  }
  // The line a frame gets in a snapshot. The panel replaces a "contents hidden"
  // one with what the frame shows; it stays as written when the frame can't be read.
  const frameLine = (el, f) => `[${refOf(el)}] frame (cross-origin${f.host ? ' ' + f.host : ''}: ${f.ad ? 'advertisement, not read' : `contents hidden; run_js frame:"${f.host}" or screenshot`})`;
  // Which child of its window an <iframe>'s document is (window[i]). The frame
  // finds the same number for itself (frameInfo), which is how the panel tells
  // which frame id belongs to which element. -1 on the parent's side in a shadow
  // tree (a same-origin window omits shadow-tree frames; Gecko still numbers them
  // on the frame's own cross-origin parent view).
  function childIndex(el) {
    try {
      const w = el.ownerDocument.defaultView, c = el.contentWindow;
      for (let i = 0, n = Math.min(w.length, 500); i < n; i++) if (w[i] === c) return i;
    } catch {}
    return -1;
  }
  function frames() {
    const out = [];
    for (const el of elements(document.body || document.documentElement)) {
      const f = isFrameEl(el) ? crossFrame(el) : null;
      if (!f || f.ad) continue;
      // The way down from this window, through any same-origin frames around it.
      const path = [childIndex(el)];
      for (let w = el.ownerDocument.defaultView; w !== window && w.frameElement; w = w.parent) path.unshift(childIndex(w.frameElement));
      const st = styleOf(el), pad = (k) => parseFloat(st[k]) || 0;
      let src = '', fid;
      try { src = new URL(el.src, location.href).href; } catch {}
      // Firefox knows an element's frame id outright.
      try { const rt = globalThis.browser?.runtime || globalThis.chrome?.runtime; if (typeof rt?.getFrameId === 'function') fid = rt.getFrameId(el); } catch {}
      out.push({ ref: refOf(el), path, src, w: Math.round(el.clientWidth - pad('paddingLeft') - pad('paddingRight')), h: Math.round(el.clientHeight - pad('paddingTop') - pad('paddingBottom')),
        ...(Number.isInteger(fid) && fid > 0 ? { fid } : {}) });
      if (out.length >= 40) break;
    }
    return { documentId: DOCUMENT_ID, frames: out };
  }
  // An <iframe> in view that is still on the blank document it starts with has
  // its content on the way (a payment or consent dialog that just opened): read
  // now, it would look empty, and nothing later says it filled in. Waited for
  // briefly, only while such a frame exists, and once per frame: one that stays
  // blank (a blocked embed) is not waited for again.
  const waitedOut = new WeakSet();
  const framesPending = () => [...document.querySelectorAll('iframe[src]')].filter((f) => {
    const src = f.getAttribute('src') || '';
    if (waitedOut.has(f) || !src || /^(?:about:|javascript:|data:|blob:)/i.test(src)) return false;
    const d = frameDoc(f);
    if (!d || d.URL !== 'about:blank' || !visible(f) || !viewRect(f)) return false;
    return !AD_FRAME.test([f.title, f.id, f.getAttribute('name'), typeof f.className === 'string' ? f.className : ''].filter(Boolean).join(' '));
  });
  async function awaitFrames(cap = 800) {
    let left = framesPending();
    if (!left.length) return false;
    const t0 = performance.now();
    while (left.length && performance.now() - t0 < cap) {
      await new Promise((r) => setTimeout(r, 50));
      left = framesPending();
    }
    for (const f of left) waitedOut.add(f);
    return true;
  }
  // A frame's side: take the name the panel gives this document, and say which
  // child of the parent window it is. The name is taken once; a different one
  // only when forced (another panel's numbering), and then the refs issued under
  // the old name are dropped rather than left to mean something else.
  function frameInfo({ prefix, force } = {}) {
    if (prefix && prefix !== PREFIX && (!PREFIX || force)) {
      if (seq) { refs = new Map(); ids = new WeakMap(); }
      PREFIX = String(prefix);
      trackPointer();
    }
    let index = -1;
    try {
      const p = window.parent;
      if (p && p !== window) for (let i = 0, n = Math.min(p.length, 500); i < n; i++) if (p[i] === window) { index = i; break; }
    } catch {}
    return { prefix: PREFIX, documentId: DOCUMENT_ID, index, w: innerWidth, h: innerHeight, url: location.href, title: document.title };
  }
  // Where the browser's own mouse last was in this frame. Trusted input is sent
  // to the window, and the browser decides which frame a point belongs to from
  // its last drawn picture, which lags a scroll by a frame or two: the panel
  // moves the mouse first and asks here whether it arrived where it was meant to.
  let lastMove = null, tracking = false;
  function trackPointer() {
    if (tracking) return;
    tracking = true;
    addEventListener('mousemove', (e) => { if (e.isTrusted) lastMove = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });
  }
  async function pointerAt({ x, y, wait = 80 } = {}) {
    const hit = () => !!lastMove && Math.abs(lastMove.x - x) <= 2 && Math.abs(lastMove.y - y) <= 2;
    for (const t0 = performance.now(); !hit() && performance.now() - t0 < wait;) await new Promise((r) => setTimeout(r, 10));
    return hit();
  }
  // A frame the page keeps but doesn't show (display:none) has no viewport.
  const hiddenFrame = () => !!PREFIX && !(innerWidth > 1 && innerHeight > 1);
  // Where a child frame's viewport sits in this one, to turn a point in the
  // frame into a point here: the <iframe>'s content box (inside its border and
  // padding) and the scale a transform gives it. Rotation and skew are not
  // handled. With x/y (frame coordinates) the point is brought into view first,
  // since a frame can be taller than the window or scrolled half out of it, and
  // whatever covers the point here (a sticky header, an overlay) is named.
  function frameBox({ ref, x, y, reveal = true } = {}) {
    const el = byRef(ref);
    if (!el || !isFrameEl(el)) throw new Error(`Frame ${ref} is no longer on the page.`);
    const unit = (n, d) => { const v = d ? n / d : 1; return Math.abs(v - 1) < 0.01 ? 1 : v; };
    const box = () => {
      const r = rectOf(el), inset = frameInset(el);
      const sx = unit(r.w, el.offsetWidth), sy = unit(r.h, el.offsetHeight);
      return { ox: r.x + inset.x * sx, oy: r.y + inset.y * sy, sx, sy };
    };
    let b = box();
    if (x == null || y == null) return b;
    const was = b;
    const at = () => ({ x: b.ox + x * b.sx, y: b.oy + y * b.sy });
    const inView = (p) => p.x >= 0 && p.y >= 0 && p.x <= innerWidth && p.y <= innerHeight;
    const cover = (p) => { const hit = inView(p) ? hitDeep(p.x, p.y).el : null; return hit && hit !== el && hit.id !== HOST_ID ? hit : null; };
    // Move the nearest scroll area so the point sits mid-window.
    const center = (sc) => {
      const p = at();
      sc.scrollBy({ left: Math.round(p.x - innerWidth / 2), top: Math.round(p.y - innerHeight / 2), behavior: 'instant' });
      b = box();
    };
    let p = at();
    if (reveal && !inView(p)) {
      center(scrollerFrom(el));
      p = at();
      if (!inView(p)) {
        // A scroll area that is itself out of view: bring the frame in, then the point.
        el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        b = box();
        if (!inView(at())) center(document.scrollingElement || document.documentElement);
        p = at();
      }
    }
    let over = cover(p);
    if (over && reveal) {
      // Under a sticky header, footer or banner: centered, it may be in the clear.
      center(scrollerFrom(el));
      p = at();
      over = cover(p);
    }
    return { ...b, x: p.x, y: p.y, visible: inView(p), covered: over ? describe(over) : '', moved: Math.abs(b.ox - was.ox) > 0.5 || Math.abs(b.oy - was.oy) > 0.5 };
  }
  // The cross-origin frame that has keyboard focus, when focus is inside one.
  function activeFrame() {
    const a = deepActive();
    return a && isFrameEl(a) && !frameDoc(a) ? refOf(a) : null;
  }
  // Would this label resolve in this document, and to an exact match? On a page
  // with frames the panel asks each document before it picks the one to act in.
  function labelProbe(t = {}) {
    const ref = t.ref != null ? String(t.ref).trim().replace(/^\[|\]$/g, '') : '';
    const label = t.target || (ref && !isRef(ref) ? ref : '');
    if (!label) return null;
    try {
      const { note } = byLabel({ target: label, role: t.role, near: t.near, nth: t.nth });
      return { ok: true, exact: !/\(no exact match for /.test(note) };
    } catch (e) { return { ok: false, why: String(e.message).split('\n')[0] }; }
  }

  // Not hidden behind a dialog, sticky header, etc.
  function onTop(el, r) {
    const c = inDoc(r, r.cx, r.cy), hit = topAt(el.ownerDocument, c.x, c.y);
    return !hit || within(el, hit) || within(hit, el);
  }
  // A drawn line's box centre is seldom on the line (a curve, an elbow): for
  // those the test point is the middle of the stroke. Without it a screenshot
  // tagged 4 of the 7 connectors a batch had made, and the model took the
  // legend for a count and doubted the other 3.
  function strokeOnTop(el) {
    if (!el.ownerSVGElement || !/^(?:path|line|polyline)$/.test(tag(el))) return false;
    try {
      const len = el.getTotalLength(), m = el.getScreenCTM();
      if (!(len > 0) || !m) return false;
      const p = el.getPointAtLength(len / 2);
      const hit = topAt(el.ownerDocument, p.x * m.a + p.y * m.c + m.e, p.x * m.b + p.y * m.d + m.f);
      return !!hit && (within(el, hit) || within(hit, el));
    } catch { return false; }
  }

  // The element that really has keyboard focus (through shadow roots and frames).
  function deepActive() {
    let a = document.activeElement;
    for (;;) {
      const inner = a && shadowOf(a)?.activeElement;
      if (inner) { a = inner; continue; }
      if (a && (a.tagName === 'IFRAME' || a.tagName === 'FRAME')) {
        const d = frameDoc(a);
        if (d?.activeElement) { a = d.activeElement; continue; }
      }
      return a;
    }
  }
  const isField = (el) => !!el && (tag(el) === 'input' || tag(el) === 'textarea' || tag(el) === 'select' || el.isContentEditable);

  // Hidden copies of a page's content kept for screen readers (Canva mirrors every
  // text box): reading them as well doubles each text and aims clicks at nothing.
  const MIRROR = /^accessibility_dom/;

  // A control's <label>s. el.labels searches the whole document on each control's
  // first read, so naming every control of a page that way is quadratic (123 ms
  // for 520 buttons among 17,000 elements). While a walk over the page is under
  // way (none of them changes the DOM) each tree's labels are collected once.
  let walking = 0, labelMaps = null;
  function labelsFor(el) {
    if (!walking) return el.labels;
    const root = el.getRootNode();
    let m = (labelMaps ||= new Map()).get(root);
    if (!m) {
      m = new Map();
      for (const l of root.querySelectorAll?.('label') || []) { const c = l.control; if (c) (m.get(c) || m.set(c, []).get(c)).push(l); }
      labelMaps.set(root, m);
    }
    return m.get(el);
  }

  function* elements(root) {
    walking++;
    try { yield* walk(root); }
    finally { if (!--walking) labelMaps = null; }
  }
  // The same for a loop that names many controls without walking (a legend).
  function named(fn) {
    walking++;
    try { return fn(); }
    finally { if (!--walking) labelMaps = null; }
  }
  function* walk(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let node = walker.currentNode;
    if (node.nodeType !== 1) node = walker.nextNode();
    while (node) {
      if (node.id === HOST_ID || MIRROR.test(node.id)) { node = nextSkipping(walker, node); continue; }
      const t = node.tagName;
      if (t === 'SCRIPT' || t === 'STYLE' || t === 'NOSCRIPT' || t === 'TEMPLATE' || t === 'HEAD') {
        node = nextSkipping(walker, node); continue;
      }
      if (t === 'SVG' || t === 'svg') {
        if (node.getAttribute('role') === 'img') yield node;
        // Expose interactive/ARIA-labeled controls inside standalone SVGs (diagram
        // nodes/ports, interactive charts, SVG buttons), capped to avoid dense plots.
        if (!node.closest(CONTROL_SEL)) {
          const kids = [...node.querySelectorAll('[aria-label], [role], [tabindex], a[href]')];
          // Diagram ports named by <title>, and nodes labelled by their <text>,
          // when that still fits the cap (dense charts keep only the ARIA ones).
          const named = [...node.querySelectorAll('*:has(> title), g:has(> text)')].filter((k) => !kids.includes(k));
          const list = kids.length + named.length <= 80 ? [...kids, ...named].sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1)) : kids.length <= 80 ? kids : [];
          for (const k of list) if (k.getAttribute('aria-hidden') !== 'true') yield k;
        }
        node = nextSkipping(walker, node); continue;
      }
      yield node;
      // The tree as drawn: a shadow host shows its shadow root, and its own
      // children appear where its slots put them (unslotted ones not at all).
      // Tree order would list a card's footer button before the card's title.
      const sr = shadowOf(node);
      if (sr) {
        roots.add(sr);
        yield* walk(sr);
        node = nextSkipping(walker, node); continue;
      }
      if (t === 'SLOT') {
        const as = node.assignedElements({ flatten: true });
        if (as.length) {
          for (const a of as) yield* walk(a);
          node = nextSkipping(walker, node); continue;
        }
      }
      if (t === 'IFRAME' || t === 'FRAME') {
        const d = frameDoc(node);
        if (d?.body) yield* walk(d.body);
      }
      node = walker.nextNode();
    }
  }
  function nextSkipping(walker, node) {
    let n = node;
    while (n) {
      walker.currentNode = n;
      const sib = walker.nextSibling();
      if (sib) return sib;
      walker.currentNode = n;
      n = walker.parentNode();
    }
    return null;
  }

  // A custom select often keeps its real combobox input out of sight (1 px or
  // transparent: React Select and Ant Design when they are not searchable). The
  // box around it is what a person sees and clicks, so it stands in for the
  // input, the way a label stands in for a hidden checkbox.
  const standsFor = new WeakMap();
  function standIn(el) {
    if (el.getAttribute('role') !== 'combobox' || !el.isConnected || visible(el)) return null;
    if (el.checkVisibility && !el.checkVisibility({ checkVisibilityCSS: true })) return null;
    for (let p = el.parentElement, k = 0; p && k < 4; p = p.parentElement, k++) {
      const r = p.getBoundingClientRect();
      if (r.width < 24 || r.height < 14 || !visible(p)) continue;
      if (p.querySelectorAll('input:not([type=hidden]),textarea,select').length > 1) return null;
      standsFor.set(p, el);
      return p;
    }
    return null;
  }
  function standInLine(el, box) {
    const name = nameOf(el, 'combobox');
    let s = `[${refOf(box, 'combobox', name)}] combobox${name ? ` "${name}"` : ''}`;
    const v = plainText(box, 80).replace(ARROWS, '').trim();
    if (v && v !== name) s += ` shows="${clip(v, 60)}"`;
    if (el.getAttribute('aria-expanded')) s += ` expanded=${el.getAttribute('aria-expanded')}`;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') s += ' disabled';
    return s;
  }

  function describe(el) {
    const hidden = standsFor.get(el);
    if (hidden?.isConnected) { const name = nameOf(hidden, 'combobox'); return `[${refOf(el, 'combobox', name)}] combobox${name ? ` "${name}"` : ''}`; }
    const role = roleOf(el) || tag(el);
    const name = nameOf(el, role);
    return `[${refOf(el, role, name)}] ${role}${name ? ` "${name}"` : ''}`;
  }

  // What a combobox with nothing in its input shows as chosen: React Select and
  // Ant Design keep the value (or the placeholder) in an element beside the
  // input, and a button-style select (Radix, MUI Select) in its own text.
  const ARROWS = /[►▸▶◄◀▾▴▼▲›‹⌄˅]/g;
  function comboShows(el) {
    if (!isField(el)) return clean((el.innerText || '').replace(ARROWS, ''));
    for (let p = el.parentElement, k = 0; p && k < 3; p = p.parentElement, k++) {
      if (p.querySelectorAll('input:not([type=hidden]),textarea,select').length > 1 || [...(el.labels || [])].some((l) => within(p, l))) break;
      const txt = plainText(p, 80).replace(ARROWS, '').trim();
      if (txt) return txt;
    }
    return '';
  }
  const optionList = (opts) => `[${opts.slice(0, 12).map((o) => clip(clean(o.text || o.label || o.value), 30)).join(' | ')}${opts.length > 12 ? ` …+${opts.length - 12}` : ''}]`;
  // Inputs the browser checks itself: a value it marks invalid, and why.
  const BOUNDED = new Set(['number', 'date', 'time', 'datetime-local', 'month', 'week']);
  // Inputs whose value is set, not typed: the browser's own pickers.
  const VALUE_TYPES = new Set(['date', 'time', 'datetime-local', 'month', 'week', 'color', 'range']);
  // Gecko has no native <input type="month"> or <input type="week"> and reports
  // el.type === 'text'; fall back to the declared attribute for VALUE_TYPES.
  const inputType = (el) => {
    const t = (el.type || 'text').toLowerCase();
    if (t === 'text') {
      const attr = (el.getAttribute('type') || '').toLowerCase().trim();
      if (VALUE_TYPES.has(attr)) return attr;
    }
    return t;
  };
  function invalidNote(el) {
    try { return el.willValidate && el.value && !el.validity.valid ? clean(el.validationMessage) || 'invalid' : ''; } catch { return ''; }
  }

  function line(el, role, name) {
    let s = `[${refOf(el, role, name)}] ${role}`;
    if (name) s += ` "${name}"`;
    const t = tag(el);
    const aria = (a) => el.getAttribute(a);
    if (t === 'input' || t === 'textarea') {
      if (el.type === 'checkbox' || el.type === 'radio') s += el.indeterminate ? ' mixed' : el.checked ? ' checked' : '';
      else if (el.type === 'password' || holdsCard(el) || globalThis.TuffSecrets?.isSealed(el)) s += el.value ? ' value=•••' : '';
      else {
        if (el.value) s += ` value="${clip(clean(el.value), 60)}"`;
        else if (el.placeholder && el.placeholder !== name) s += ` placeholder="${clip(el.placeholder, 40)}"`;
        const it = inputType(el);
        if (it && it !== 'text' && it !== 'textarea' && (role === 'textbox' || role === 'slider')) s += ` type=${it}`;
        if (it === 'range') s += ` min=${el.min || 0} max=${el.max || 100}`;
        else if (BOUNDED.has(it)) s += (el.min ? ` min=${el.min}` : '') + (el.max ? ` max=${el.max}` : '');
        if ((it === 'range' || it === 'number') && el.step && el.step !== '1' && el.step !== 'any') s += ` step=${el.step}`;
        // A <datalist> is the browser's own suggestion list: never in the page, so listed here.
        if (el.list?.options?.length) s += ` options=${optionList([...el.list.options])}`;
        if (el.readOnly) s += ' readonly';
      }
      if (el.required) s += ' required';
    } else if (t === 'select') {
      const chosen = el.multiple ? [...el.selectedOptions].map((o) => clip(clean(o.text), 30)).join(' | ') : clip(clean(el.selectedOptions[0]?.text || ''), 40);
      s += ` value="${chosen}" options=${optionList([...el.options])}`;
      if (el.multiple) s += ' multiple';
      if (el.required) s += ' required';
    } else if (t === 'label') {
      if (el.control?.indeterminate) s += ' mixed';
      else if (el.control?.checked) s += ' checked';
    } else if (role === 'link') {
      const href = el.getAttribute('href') || '';
      if (href && !href.startsWith('javascript:') && href !== '#') {
        let h = href;
        // A link to a place on this page is its fragment ("#/home", "#pricing"), not this page's own path.
        try {
          const u = new URL(href, location.href);
          h = u.origin !== location.origin ? u.href
            : u.hash && u.pathname === location.pathname && u.search === location.search ? u.hash
              : u.pathname + u.search + (/^#[!/]/.test(u.hash) ? u.hash : '');
        } catch {}
        s += ` → ${clip(h, 70)}`;
      }
      if (el.target === '_blank') s += ' (new tab)';
    } else if (isEditable(el)) {
      const v = clean(el.innerText);
      if (v) s += ` value="${clip(v, 60)}"`;
    }
    // A custom element's own role and state live where nothing outside it can
    // read them (ElementInternals); the attributes it reflects are what there is.
    const custom = t.includes('-');
    if (role === 'combobox' && t !== 'select' && !(isField(el) && el.value)) {
      const v = comboShows(el);
      if (v && v !== name) s += ` shows="${clip(v, 60)}"`;
    }
    // The option the arrow keys are on: what Enter would pick.
    const act = aria('aria-activedescendant') && el.ownerDocument.getElementById(aria('aria-activedescendant'));
    if (act) { const an = nameOf(act, roleOf(act)); if (an) s += ` active="${clip(an, 40)}"`; }
    if (aria('aria-checked') === 'true' || (custom && el.hasAttribute('checked'))) s += ' checked';
    else if (aria('aria-checked') === 'mixed') s += ' mixed';
    if (aria('aria-selected') === 'true' || (custom && el.hasAttribute('selected'))) s += ' selected';
    if (aria('aria-current') && aria('aria-current') !== 'false') s += ' current';
    if (aria('aria-expanded')) s += ` expanded=${aria('aria-expanded')}`;
    // <details> and the popover API keep their open state out of ARIA.
    else if (t === 'summary' && el.parentElement?.tagName === 'DETAILS') s += ` expanded=${el.parentElement.open}`;
    else if (el.popoverTargetElement) { try { s += ` expanded=${el.popoverTargetElement.matches(':popover-open')}`; } catch {} }
    if (aria('aria-pressed') === 'true') s += ' pressed';
    if (aria('aria-invalid') === 'true' || ((t === 'input' || t === 'textarea' || t === 'select') && aria('aria-invalid') == null && invalidNote(el))) s += ' invalid';
    if (aria('aria-required') === 'true' && !el.required) s += ' required';
    if (aria('aria-readonly') === 'true' && !el.readOnly) s += ' readonly';
    if (el.disabled || aria('aria-disabled') === 'true' || (custom && el.hasAttribute('disabled'))) s += ' disabled';
    else if (inertOf(el)) s += ' inert';
    if (isDraggableItem(el) && !ROLES.has(role)) s += ' draggable';
    if ((role === 'slider' || role === 'spinbutton') && t !== 'input' && aria('aria-valuenow') != null) {
      s += ` value=${aria('aria-valuetext') || aria('aria-valuenow')}` + (aria('aria-valuemin') != null ? ` min=${aria('aria-valuemin')}` : '') + (aria('aria-valuemax') != null ? ` max=${aria('aria-valuemax')}` : '');
    }
    if (!isField(el) && el !== document.body && el !== document.documentElement && el.scrollHeight > el.clientHeight + 120 && /(auto|scroll|overlay)/.test(styleOf(el).overflowY)) {
      s += ` (scrollable, ${Math.round(el.scrollTop)}/${Math.round(el.scrollHeight - el.clientHeight)}px)`;
    }
    if (role === 'heading') s = s.replace('heading', 'h' + (t.match(/h(\d)/)?.[1] || aria('aria-level') || ''));
    return s;
  }

  // ── Reading text the way a person sees it ──

  // Hidden elements (display:none, visibility, sr-only clips) don't count.
  const shown = (el) => !el.checkVisibility || el.checkVisibility(VIS) || (boxless(el) && styleOf(el).visibility !== 'hidden' && (!el.parentElement || shown(el.parentElement)));

  // A block's own words: its text and inline children's, but not nested blocks
  // (listed on their own) or controls (listed with refs).
  // With links (an array), links inside the text are written inline as
  // [text](ref) and collected, so prose reads as prose in snapshots.
  function ownText(el, links) {
    let s = '';
    for (const n of kidsOf(el)) {
      if (n.nodeType === 3) s += n.data;
      else if (n.nodeType === 1) {
        if (n.tagName === 'BR') s += ' ';
        // A slot is where a component shows what its user put between its tags.
        else if (n.tagName === 'SLOT') s += ownText(n, links);
        else if (!INLINE.has(n.tagName) || !shown(n)) continue;
        else if (links && n.tagName === 'A' && n.hasAttribute('href') && (n.getAttribute('role') || 'link') === 'link') {
          const name = nameOf(n, 'link');
          // Footnote markers ("[12]") stay plain text.
          if (!name || /^\[[^\]]{1,4}\]$/.test(name)) { s += name; (links.notes ||= []).push(n); continue; }
          s += `${apart(n) ? ' ' : ''}[${name}](${refOf(n, 'link', name)})`;
          links.push(n);
        } else if (!n.matches(CONTROL_SEL) && !isInteractive(n, roleOf(n))) {
          let t = ownText(n, links);
          if (n.hasAttribute('class') && t.length <= 40) t = withPseudo(n, t);
          // Spans laid out as the items of a flex or grid row are separate things
          // on screen with no space between them in the markup ("INV-3003" "Dana").
          s += apart(n) ? ` ${t} ` : t;
        }
      }
    }
    return s;
  }
  // An inline tag that is laid out as a block of its own (a flex or grid item).
  const apart = (n) => { const d = styleOf(n).display; return d !== 'inline' && d !== 'contents' && !d.startsWith('inline'); };
  // Its text with what the stylesheet draws before and after it ("€" "49.00", "Paid").
  function withPseudo(el, t) {
    const b = pseudoPart(el, '::before'), a = pseudoPart(el, '::after');
    return b || a ? b + t + a : t;
  }

  // Visible text under root (including open/known shadow roots), minus what sits inside controls.
  function plainText(root, max = 600) {
    let s = '', i = 0;
    const visit = (el) => {
      for (const n of kidsOf(el)) {
        if (s.length >= max || ++i > 3000) return;
        if (n.nodeType === 3) {
          if (n.data.trim()) s += ' ' + n.data;
        } else if (n.nodeType === 1) {
          if (n.tagName === 'SLOT') { visit(n); continue; }
          if (/^(SCRIPT|STYLE|NOSCRIPT)$/.test(n.tagName) || !shown(n) || isInteractive(n, roleOf(n))) continue;
          visit(n);
        }
      }
    };
    visit(root);
    return clip(clean(s), max);
  }

  const ROW_ROLES = new Set(['row']);
  // A table row on one line: "| cell | cell |". A cell that spans rows is
  // repeated on the rows it covers, and one that spans columns keeps its width
  // (a header repeats, a data cell leaves blanks), so every value stays in its
  // column: under rowspan a row has fewer cells than the table has columns.
  // carry: the table's cells still running down from rows above (per column).
  const spanOf = (c, k) => Math.max(1, Math.min(200, +c[k] || +c.getAttribute(`aria-${k.toLowerCase()}`) || 1));
  function rowText(tr, carry) {
    // A row holding whole tables is page layout (old-school sites): its inner rows speak for it.
    if (tr.querySelector('table, [role=grid], [role=table]')) return '';
    const cells = [...tr.children].filter((c) => /^(TD|TH)$/.test(c.tagName) || /^(cell|gridcell|columnheader|rowheader)$/.test(c.getAttribute('role')));
    if (!cells.length) return '';
    const parts = [];
    const down = () => { while (carry?.[parts.length]?.left > 0) { const c = carry[parts.length]; c.left--; parts.push(c.text); } };
    // A lone cell across the whole table ("No results") is said once; other spans stop at the table's width.
    const wide = carry?.width || 60;
    for (const c of cells) {
      down();
      const text = clip(clean(c.innerText), 80), cs = cells.length === 1 ? 1 : spanOf(c, 'colSpan'), rs = spanOf(c, 'rowSpan');
      const head = c.tagName === 'TH' || /header/.test(c.getAttribute('role') || '');
      for (let k = 0; k < cs && (k === 0 || parts.length < wide); k++) {
        if (rs > 1 && carry) carry[parts.length] = { left: rs - 1, text: k && !head ? '' : text };
        parts.push(k && !head ? '' : text);
      }
    }
    down();
    if (carry) carry.width = Math.max(carry.width || 0, parts.length);
    return parts.some(Boolean) ? clip(`| ${parts.join(' | ')} |`, 400) : '';
  }

  // The open modal, if any: everything else is behind it.
  function openModal() {
    for (const d of deepAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]')) {
      if (!visible(d)) continue;
      if (d.matches('dialog') ? d.matches(':modal') : d.getAttribute('aria-modal') === 'true' || d.getAttribute('role') === 'alertdialog') return d;
    }
    return null;
  }

  // ── Loading ──
  // What a user reads as "still loading": a busy region, a progress bar with no
  // value, placeholder blocks, a spinner, a status line that says so.
  const LOADING_SEL = '[aria-busy="true"], [role=progressbar]:not([aria-valuenow]), [class*="skeleton" i], [class*="shimmer" i], [class*="spinner" i]';
  const LOADING_TEXT = /\bloading\b|\bfetching\b|\bplease wait\b/i;
  // Indicators that outlasted a whole wait (a spinner that never leaves) are not waited for again.
  const stuck = new WeakSet();
  const loadingSince = new WeakMap();
  function* loadingEls(all) {
    for (const el of deepAll(LOADING_SEL)) {
      if ((!all && stuck.has(el)) || !visible(el) || !viewRect(el)) continue;
      // Matched by its class name alone: something that holds controls (a number "spinner") is a widget.
      if (el.getAttribute('aria-busy') !== 'true' && el.getAttribute('role') !== 'progressbar' && (el.matches('input,button,select,textarea,a[href]') || el.querySelector('input,button,select,textarea,a[href]'))) continue;
      if (!loadingSince.has(el)) loadingSince.set(el, performance.now());
      yield el;
    }
    for (const el of deepAll('[role=status], [aria-live]')) {
      const t = el.textContent;
      if (t.length < 80 && LOADING_TEXT.test(t) && (all || !stuck.has(el)) && visible(el) && viewRect(el)) { if (!loadingSince.has(el)) loadingSince.set(el, performance.now()); yield el; }
    }
  }
  // Loading that began a short while ago is worth telling the model about; a
  // "spinner" that has sat there for long is part of the furniture.
  const LOADING_NOTE_MS = 12000;
  function loadingNote() {
    const now = performance.now();
    for (const el of loadingEls(true)) if (now - loadingSince.get(el) < LOADING_NOTE_MS) return true;
    return false;
  }
  const loadingEl = (all = false) => loadingEls(all).next().value || null;
  const giveUpLoading = () => { for (const el of loadingEls(false)) stuck.add(el); };
  // Give what is loading on screen up to `cap` ms to finish. Returns what still is.
  const LOAD_WAIT_MS = 2000;
  async function loadWait(cap = LOAD_WAIT_MS) {
    let el = loadingEl();
    if (!el) return null;
    const t0 = performance.now();
    while (el && performance.now() - t0 < cap) { await settle(120, 400); el = loadingEl(); }
    if (el) giveUpLoading(); else await settle(60, 300);
    return el;
  }
  // Is there this much text to read? innerText knows nothing of shadow roots, so
  // a page built from components is counted through them, up to "enough".
  function enoughText(n) {
    const root = document.body;
    if (!root) return false;
    if ((root.innerText || '').trim().length >= n) return true;
    let size = 0;
    for (const el of elements(root)) {
      if (!shadowOf(el) && !el.getRootNode().host) continue;
      for (const c of kidsOf(el)) if (c.nodeType === 3 && (size += c.data.trim().length) >= n) return true;
    }
    return false;
  }

  // Wait for the page to have something to show: DOM ready, quiet, and past the
  // near-empty shell that client-rendered apps paint first.
  // The wait for text is for a shell that is about to fill in. A short page is
  // not one: a sign-in form, a canvas app, an error page. Two things end it early.
  // A form or a drawing surface is usable as it is once the document has loaded,
  // or SPARSE_GRACE_MS on when something on the page never finishes loading (a
  // hanging image, a long-poll script): that used to cost the whole cap on every
  // read. And a page that was waited for once and has not changed since is not
  // waited for again (sparseDone; any node or text change on it forgets that).
  const SPARSE_GRACE_MS = 450;
  let sparseDone = null;
  function rememberSparse() {
    sparseDone?.mo.disconnect();
    const mo = new MutationObserver((ms) => {
      // The agent's own overlay coming and going is not the page changing.
      if (ms.every((m) => m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].every((n) => n.id === HOST_ID))) return;
      mo.disconnect();
      sparseDone = null;
    });
    mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    sparseDone = { url: location.href, mo };
  }
  async function ready(cap = 2500) {
    if (document.readyState === 'loading') {
      await new Promise((r) => { document.addEventListener('DOMContentLoaded', r, { once: true }); setTimeout(r, cap); });
    }
    // A child frame is read as it stands: a small widget (a captcha box, a sign-in
    // button) never grows the amount of text a page is waited on for.
    if (PREFIX) { await settle(60, 300); return; }
    const busy = () => !!loadingEl();
    const sparse = () => !enoughText(150) || busy();
    const usable = () => !!document.querySelector('canvas, input:not([type=hidden]), textarea, select');
    // A loaded page that already shows content, a form or a drawing surface (a
    // short login form, a canvas app) only needs a brief quiet, not the wait for text.
    if (!busy() && ((document.readyState === 'complete' && (!sparse() || usable())) || sparseDone?.url === location.href)) {
      await settle(60, 300);
      return;
    }
    await settle(120, 1000);
    const t0 = performance.now();
    while (sparse()) {
      const waited = performance.now() - t0;
      if (waited >= cap || (!busy() && usable() && (document.readyState === 'complete' || waited >= SPARSE_GRACE_MS))) {
        if (!busy()) rememberSparse();
        break;
      }
      await settle(150, 500);
    }
    giveUpLoading();
  }

  // Inside the viewport by its box, yet cut off by a scroll container it sits in
  // (a carousel's later slides, rows scrolled out of a short pane). The hit test
  // settles it: a menu positioned outside an overflow:hidden ancestor is drawn.
  function clippedOut(el, r, boxes) {
    const { x, y } = inDoc(r, r.x, r.y), w = r.w / r.sx, h = r.h / r.sy;
    for (let p = upOf(el), k = 0; p && k < 12 && p !== document.body && p !== document.documentElement; p = upOf(p), k++) {
      let box = boxes.get(p);
      if (box === undefined) {
        const st = styleOf(p);
        box = st.overflowX !== 'visible' || st.overflowY !== 'visible' ? p.getBoundingClientRect() : null;
        boxes.set(p, box);
      }
      if (box && (x >= box.right - 1 || x + w <= box.left + 1 || y >= box.bottom - 1 || y + h <= box.top + 1)) {
        const cx = x + w / 2, cy = y + h / 2;
        if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) return false;
        const hit = topAt(el.ownerDocument, cx, cy);
        return !(hit && (within(el, hit) || (hit !== p && within(p, hit) && within(hit, el))));
      }
    }
    return false;
  }
  // Outside the box of a scroll container around it, wherever that is: clippedOut
  // leaves what is off the screen to its caller.
  function scrolledOut(el, r) {
    const { x, y } = inDoc(r, r.x, r.y), w = r.w / r.sx, h = r.h / r.sy;
    for (let p = upOf(el), k = 0; p && k < 12 && p !== document.body && p !== document.documentElement; p = upOf(p), k++) {
      const st = styleOf(p);
      if (st.overflowX === 'visible' && st.overflowY === 'visible') continue;
      const box = p.getBoundingClientRect();
      if (x >= box.right - 1 || x + w <= box.left + 1 || y >= box.bottom - 1 || y + h <= box.top + 1) return true;
    }
    return false;
  }
  const inertOf = (el) => { for (let n = el; n; n = n.getRootNode().host) if (n.closest('[inert]')) return true; return false; };

  // The page in reading order: text blocks, headings, table rows and controls
  // with refs. When it doesn't fit, what's on screen (and an open dialog) wins,
  // then whatever is nearest to the viewport.
  const WALK_MS = 4000;
  async function snapshot({ mode = 'all', maxChars = 24000, viewportOnly = false, wait = false } = {}) {
    if (wait) { await ready(); await awaitFrames(1000); }
    watchNotices();
    const all = mode !== 'interactive';
    // Lines are held only while they could still be printed: the nearest to the
    // viewport, many more than a budget prints. (A fixed cap on the walk itself
    // listed the top of a long page and nothing of where the reader was.)
    const KEEP = Math.max(5000, Math.ceil(maxChars / 20));
    let items = [], found = 0;
    let above = 0, below = 0, capped = false;
    const vh = innerHeight, vw = innerWidth;
    const modal = openModal();
    const doneText = new WeakSet();
    const listed = new WeakMap();
    // Links already written inside a text line.
    const inlined = new WeakSet();
    // Named controls, to work out each one's row once all of its namesakes are known.
    const ctl = [];
    const carries = new WeakMap(), boxes = new Map();
    const t0 = performance.now();
    let walked = 0;
    for (const el of elements(document.body || document.documentElement)) {
      if ((++walked & 511) === 0 && performance.now() - t0 > WALK_MS) { capped = true; break; }
      const t = el.tagName;
      const role = roleOf(el);
      const interactive = isInteractive(el, role);
      let s = null, named = null, at = el;
      // A cross-origin frame is listed as one line (and read by the panel), even
      // one the page made focusable.
      const cross = t === 'IFRAME' || t === 'FRAME' ? crossFrame(el) : null;
      if (cross) s = frameLine(el, cross);
      else if (!interactive) {
        if ((t === 'IFRAME' || t === 'FRAME') && !frameDoc(el) && visible(el)) {
          // Too small to hold anything: not listed.
        } else if (role === 'heading') {
          if (visible(el)) s = line(el, role, nameOf(el, role));
          if (s) doneText.add(el);
        } else if (t === 'CANVAS' && visible(el)) {
          const r = rectOf(el);
          if (r.w >= 100 && r.h >= 100) {
            const nm = nameOf(el, 'canvas');
            s = `[${refOf(el, 'canvas', nm)}] canvas${nm ? ` "${nm}"` : ''} (${Math.round(r.w)}×${Math.round(r.h)})`;
          }
        } else if ((t === 'svg' || t === 'SVG') && isSvgSurface(el)) {
          const r = rectOf(el);
          const nm = nameOf(el, role || 'img');
          s = `[${refOf(el, 'svg', nm)}] svg${nm ? ` "${nm}"` : ''} (${Math.round(r.w)}×${Math.round(r.h)})`;
        } else if (el.namespaceURI === 'http://www.w3.org/2000/svg' && t !== 'svg' && t !== 'SVG' && visible(el)) {
          const nm = nameOf(el, role);
          if (nm) s = line(el, role || tag(el), nm);
        } else if (t.includes('-') && !el.firstElementChild && !shadowOf(el) && el.matches(':defined') && !clean(el.textContent) && visible(el)) {
          // A component drawn from a closed shadow root that nothing here can open.
          const r = el.getBoundingClientRect();
          if (r.width >= 24 && r.height >= 16) s = `[${refOf(el)}] ${tag(el)} (closed component: its contents cannot be read here; use screenshot, then click x/y)`;
        } else if (all) {
          if (t === 'TR' || ROW_ROLES.has(el.getAttribute('role'))) {
            if (visible(el)) {
              const tb = el.closest('table, [role=table], [role=grid], [role=treegrid]');
              let carry = tb && carries.get(tb);
              if (tb && !carry) carries.set(tb, carry = []);
              s = rowText(el, carry);
              if (s) doneText.add(el);
            }
          } else if (role === 'img') {
            const alt = clean(el.getAttribute('alt') || el.getAttribute('aria-label') || (t === 'IMG' ? '' : el.getAttribute('title')) || '');
            if (alt.length > 2 && !el.closest(CONTROL_SEL) && visible(el)) s = `img "${clip(alt, 80)}"`;
          } else if (!INLINE.has(t)) {
            let p = el.parentElement, dup = false;
            for (let k = 0; p && k < 40; p = p.parentElement, k++) if (doneText.has(p) && (p.tagName === 'TR' || p.matches('[role=row]'))) { dup = true; break; }
            if (!dup && !el.closest(CONTROL_SEL)) {
              const links = [];
              const own = ownText(el, links);
              const txt = clean(el.hasAttribute('class') && own.length <= 40 ? withPseudo(el, own) : own);
              // A lone link is a control, not prose: it keeps its own line (with its URL).
              const lone = links.length === 1 && txt === `[${nameOf(links[0], 'link')}](${refOf(links[0])})`;
              if ((txt.length > 1 || /^[0-9A-Za-z]$/.test(txt)) && !lone && visible(el)) {
                s = (t === 'LI' ? '- ' : '') + clip(txt, 700);
                // Links cut off by the clip keep their own lines.
                for (const a of links) if (s.includes(`(${refOf(a)})`)) inlined.add(a);
                for (const a of links.notes || []) inlined.add(a);
              } else if (el !== document.body && el !== document.documentElement && visible(el) && el.scrollHeight > el.clientHeight + 120 && /(auto|scroll|overlay)/.test(styleOf(el).overflowY)) {
                const nm = nameOf(el, role);
                const maxY = Math.max(0, el.scrollHeight - el.clientHeight);
                s = `[${refOf(el, tag(el), nm)}] ${tag(el)}${nm ? ` "${nm}"` : ''} (scrollable, ${Math.round(el.scrollTop)}/${Math.round(maxY)}px)`;
              }
            }
          }
        }
      } else if (!inlined.has(el) && visible(el)) {
        const name = nameOf(el, role);
        // Skip a control that just repeats the control around it (div[tabindex] > button).
        let p = el.parentElement, dup = false;
        for (let k = 0; p && k < 3; p = p.parentElement, k++) if (listed.get(p) === name && name) { dup = true; break; }
        if (!dup) { s = line(el, role || tag(el), name); listed.set(el, name); named = name ? `${role || tag(el)}\n${name}` : null; }
      } else if (role === 'combobox' && !inlined.has(el)) {
        // A custom select whose own input is 1px or transparent: listed and aimed at through its box.
        const box = standIn(el);
        if (box) { s = standInLine(el, box); at = box; }
      }
      if (!s) continue;
      const r = rectOf(at);
      let off = r.y + r.h < 0 ? 'above' : r.y > vh ? 'below' : (r.x + r.w < 0 || r.x > vw) ? 'side' : '';
      if (!off && clippedOut(at, r, boxes)) off = 'clipped';
      if (off === 'above') above++;
      if (off === 'below') below++;
      const inModal = !!modal && within(modal, at);
      // A calendar opened under a field near the bottom of the window hangs past its edge:
      // a scroll away, and the header says a dialog's contents are listed. After the ones on screen.
      const hangs = viewportOnly && inModal && off && off !== 'clipped' && !scrolledOut(at, r);
      const dist = hangs ? -0.5 : inModal ? -1 : off === 'above' ? -(r.y + r.h) : off === 'below' ? r.y - vh : off === 'clipped' ? 1 : off ? vw : 0;
      const it = viewportOnly && off && !hangs ? null : { s: off ? s + ' ·off' : s, dist, n: found++ };
      // A control's ref remembers where it was and what row it sat in, so a
      // re-rendered replacement can be told from a different row's control.
      const rid = /^\[((?:f\d+)?e\d+)\]/.exec(s)?.[1];
      if (named) ctl.push({ el, key: named, rid, r, it });
      else if (rid) refs.get(rid).rect = r;
      if (!it) continue;
      items.push(it);
      if (items.length >= KEEP * 2) {
        const near = items.map((_, i) => i).sort((a, b) => items[a].dist - items[b].dist || a - b).slice(0, KEEP).sort((a, b) => a - b);
        items = near.map((i) => items[i]);
      }
    }

    // Rows: each named control with its namesakes, in page order.
    const groups = new Map();
    for (const c of ctl) { const g = groups.get(c.key); if (g) g.push(c); else groups.set(c.key, [c]); }
    for (const g of groups.values()) {
      for (let i = 0; i < g.length; i++) {
        const c = g[i];
        if (g.length === 1) { noteRef(c.rid, c.r); continue; }
        const box = rowBox(c.el, g[i - 1]?.el, g[i + 1]?.el), ctx = chunksOf(box, c.el);
        const was = refs.get(c.rid).ctx;
        if (was != null && !sameRow(was, ctx)) {
          // This node showed another row when its ref was read (a recycled or
          // re-keyed list): that ref keeps meaning the old row, this row gets its own.
          const id = reissue(c.el, c.rid);
          if (c.it) c.it.s = c.it.s.replace(`[${c.rid}]`, `[${id}]`);
          c.rid = id;
        }
        noteRef(c.rid, c.r, box, ctx);
        // "Star, message, Star, message": listed one under the other, the star of a message
        // reads as well as the one after it as the one before. A control that comes before
        // the text of its row says which row it is.
        if (c.it && g.length > 2 && ctx && leads(c.el, box)) c.it.s = c.it.s.replace(/( ·off)?$/, `${rowNote(ctx, 60)}$1`);
      }
    }

    // Fit the budget: keep the lines nearest the viewport, print them in page order.
    let size = items.reduce((n, it) => n + it.s.length + 1, 0);
    let keep = null;
    if (size > maxChars) {
      keep = new Uint8Array(items.length);
      const order = items.map((_, i) => i).sort((a, b) => items[a].dist - items[b].dist || a - b);
      size = 0;
      for (const i of order) {
        const l = items[i].s.length + 1;
        if (size + l > maxChars) break;
        keep[i] = 1; size += l;
      }
    }
    const out = [];
    const gap = (g) => out.push(`… ${g} line${g === 1 ? '' : 's'} not shown (scroll there, or find / get_text query)`);
    let last = -1;
    items.forEach((it, i) => {
      if (keep && !keep[i]) return;
      if (it.n - last > 1) gap(it.n - last - 1);
      out.push(it.s); last = it.n;
    });
    if (found - last > 1) gap(found - last - 1);
    if (capped) out.push('… page too large; stopped listing. Use find, get_text with query, or scroll + viewport_only.');
    if (!out.length) out.push('(nothing found — page may still be loading, or content is in a canvas/cross-origin frame: try screenshot)');

    const se = pageScroller();
    const focus = deepActive();
    const head = [
      `${document.title || '(untitled)'} — ${location.href}`,
      `viewport ${vw}×${vh}, scroll ${Math.round(se.scrollTop)}/${Math.max(0, se.scrollHeight - vh)}` +
        (above || below ? `, ${above} lines above / ${below} below viewport (·off)` : ''),
    ];
    if (focus && focus !== document.body && focus !== document.documentElement && isField(focus)) head.push(`focused: ${line(focus, roleOf(focus) || tag(focus), nameOf(focus, roleOf(focus)))}`);
    if (modal) head.push(`A dialog is open: ${describe(modal)} — its contents are listed first; the page behind it is blocked.`);
    // One line at most (the header stays a handful of lines): what is still
    // loading on screen, and messages the page showed that are not listed below.
    const said = takeNotices(out);
    const loading = loadingNote() ? 'part of the page on screen is still loading (placeholders or a spinner), so its content is not listed yet: wait for text or idle, then read again' : '';
    if (loading || said) head.push(`Note: ${[loading, said].filter(Boolean).join('; ')}`);
    return head.concat('', out).join('\n');
  }

  // ── Finding elements by what they say ──

  // Submenu arrows ("Roboto ►", "More ▾", "Preferences ›") and quotes don't count toward a label.
  const norm = (s) => clean(s).toLowerCase().replace(/[‘’'"“”…►▸▶◄◀▾▴▼▲›‹]|\.\.\.$/g, '').replace(/\s+/g, ' ').trim();
  // A label as a match key: menu items carry their shortcut ("Copy ⌘C", "Bold Ctrl+B",
  // "HeaderCtrl+⌘O Ctrl+⌘H") or promo badges ("Page elementsUpdated►"), which aren't part of the name.
  // "&" and "and" are the same word there.
  const labelKey = (s) => norm(
    clean(s)
      .replace(/ & /g, ' and ')
      .replace(/(?<=[a-z])(?:New|Updated|Premium|Beta)(?=\s|[►▸▶]|$)/g, '')
      .replace(/(?:\s*(?:(?:[⌘⌥⇧⌃]|(?:ctrl|alt|shift|cmd|meta|option)\+)+\s*[\w.,/;=+`\\[\]-]{1,6}))+(?=\s*[►▸▶]?$)/gi, ''),
  );

  // Words in a label that mean the control changes or destroys something. A
  // partial match carrying one ("Position" → "Lock position and appearance",
  // "Bookmark" → "Move to previous bookmark") is never clicked on a guess.
  const RISKY = /\b(lock|unlock|delete|remove|move to|trash|discard|clear|reset|erase|archive|uninstall|unsubscribe|leave|sign out|log out|revoke|disconnect|replace all|change all|apply to all)\b/i;
  // Controls that commit something hard to undo (mirrored in safety.js RISKY).
  const ASK_RISKY = /\b(send|pay|pay now|purchase|buy|buy now|place (?:your )?order|complete (?:order|purchase|payment)|confirm (?:order|purchase|payment|transfer|deletion)|delete|erase|destroy|empty trash|move to trash|cancel (?:subscription|order|account|membership)|close account|publish|post|tweet|reply|transfer|withdraw|donate)\b/i;
  const risky = (name, want) => RISKY.test(name) && !RISKY.test(want);
  const riskyControl = (name) => RISKY.test(name) || ASK_RISKY.test(name);

  // Words in a descriptive query ("Roboto option in the font list") that say
  // what kind of thing to look for, not what its label says.
  const FILLER = new Set(['the', 'a', 'an', 'in', 'on', 'of', 'to', 'for', 'with', 'and', 'or', 'not', 'at', 'from', 'that', 'this', 'its',
    'exact', 'exactly', 'named', 'labeled', 'labelled', 'called', 'item', 'items', 'element', 'entry', 'list', 'menu', 'dialog', 'panel',
    'toolbar', 'dropdown', 'field', 'box', 'icon', 'control', 'section', 'area', 'popup', 'window', 'page', 'visible', 'only', 'one']);
  const ROLE_WORDS = new Set([...ROLES, 'heading', 'img', 'image', 'menuitem', 'input']);

  // Label text of an element, for matching: a control's name (plus placeholder
  // and value for fields), or a text block's own words.
  function labelOf(el, role, interactive) {
    if (interactive) {
      const extra = isField(el) ? ' ' + (el.getAttribute('placeholder') || '') : '';
      return nameOf(el, role) + extra;
    }
    if (role === 'heading') return nameOf(el, role);
    // SVG shapes and groups are named by aria-label, <title> or their <text>, not own text nodes.
    if (el.namespaceURI === 'http://www.w3.org/2000/svg' && tag(el) !== 'svg') return clean(nameOf(el, role)).slice(0, 300);
    return clean(ownText(el)).slice(0, 300);
  }
  // Each thing an element is called on its own, for exact matching: a field's
  // name and its placeholder are two labels, not one "City City".
  function labelsOf(el, role, interactive) {
    if (!interactive || !isField(el)) return [labelOf(el, role, interactive)];
    return [nameOf(el, role), el.getAttribute('placeholder') || ''].filter(Boolean);
  }

  function find({ query, limit = 25, occurrence, reveal = false }) {
    const q = clean(query).toLowerCase();
    if (!q) throw new Error('Empty query');
    const words = q.split(' ');
    // Quoted phrases are the label; otherwise drop filler and (asides).
    const quoted = [...q.matchAll(/["'“‘]([^"'”’]{2,})["'”’]/g)].map((m) => m[1].trim());
    const loose = (quoted.length ? quoted.join(' ') : q.replace(/\([^)]*\)/g, ' '))
      .split(/[^\p{L}\p{N}#@.+$-]+/u).filter((w) => w && !FILLER.has(w));
    const roleWant = q.split(/[^a-z]+/).filter((w) => ROLE_WORDS.has(w)).map((w) => (w === 'image' ? 'img' : w === 'input' ? 'textbox' : w));
    const label = loose.filter((w) => !ROLE_WORDS.has(w));
    const phrase = (quoted[0] || label.join(' ')).trim();
    const hits = [], near = [];
    for (const el of elements(document.body)) {
      const role = roleOf(el);
      const interactive = isInteractive(el, role);
      if (!interactive && role !== 'heading' && (INLINE.has(el.tagName) || el.closest(CONTROL_SEL))) continue;
      const name = labelOf(el, role, interactive);
      if (!name) continue;
      const hay = (name + ' ' + (el.id || '')).toLowerCase();
      const exact = words.every((w) => hay.includes(w));
      const got = exact ? 0 : label.filter((w) => hay.includes(w)).length;
      if (!exact && (!label.length || got < Math.max(1, Math.ceil(label.length * 0.5)))) continue;
      if (!visible(el)) continue;
      const nm = name.toLowerCase().replace(/[►▸▶◄◀▾▴▼▲›‹]/g, '').trim();
      const off = viewRect(el) ? '' : ' ·off';
      const s = (interactive ? line(el, role || tag(el), nameOf(el, role)) : `[${refOf(el)}] ${role === 'heading' ? line(el, role, name).split('] ')[1] : `text "${clip(name, 120)}"`}`) + off;
      // A label that is exactly the query leads, whatever else contains its words.
      const same = labelsOf(el, role, interactive).some((l) => labelKey(l) === norm(query));
      if (exact) hits.push({ el, score: (same ? 10 : 0) + (interactive ? 2 : 0) + (nm === q ? 3 : 0) + (hay.startsWith(q) ? 1 : 0) + (off ? 0 : 0.5), s });
      else near.push({ el, score: got / label.length * 4 + (nm === phrase ? 6 : nm.startsWith(phrase) ? 2 : label.includes(nm) ? 3 : 0) + (roleWant.includes(role) ? 2 : 0) + (interactive ? 1 : 0), s });
    }
    const ordered = (list) => list.sort((a, b) => b.score - a.score);
    const chosen = hits.length ? ordered(hits) : near.length ? ordered(near) : [];
    if (!chosen.length) return `No matches for "${query}". find matches visible label text — query with the words on the element, e.g. "Playfair Display".`;
    if (occurrence != null || reveal) {
      const idx = occurrence != null ? Math.max(1, Math.floor(+occurrence || 1)) : 1;
      if (idx > chosen.length) return `Occurrence ${idx} out of range for "${query}" (only ${chosen.length} match${chosen.length === 1 ? '' : 'es'}).`;
      const pick = chosen[idx - 1];
      let note = '';
      if (reveal && pick.el?.scrollIntoView) {
        pick.el.scrollIntoView({ block: 'center', inline: 'nearest' });
        note = ' (scrolled into view)';
      }
      const prefix = hits.length ? '' : `No exact match for "${query}"; closest match #${idx} of ${chosen.length}:\n`;
      return `${prefix}${pick.s}${note}${chosen.length > 1 ? ` (match ${idx} of ${chosen.length})` : ''}`;
    }
    const top = (list) => list.slice(0, limit).map((h) => h.s).join('\n');
    if (hits.length) return top(chosen);
    return `No exact match for "${query}"; closest by label words:\n${top(chosen)}`;
  }

  // Rows, list items and cards: the unit "near" means "in the same one as".
  const GROUP_SEL = 'tr, [role=row], li, [role=listitem], article, [role=article], fieldset, form, section';

  // The element a label names, so the model can say target:"Add to cart",
  // near:"Blue T-shirt" instead of reading refs or guessing coordinates.
  // An exact label always wins. A partial one (starts with, whole word,
  // contains) only counts when it is the only candidate, never when it would
  // lock, delete or move something the label didn't name, and the result says
  // which element it was. Controls beat text; near picks the match closest to
  // an anchor text (same row, list item or card first); nth picks among equally
  // good matches in page order.
  function byLabel({ target, role, near, nth }) {
    const want = norm(target);
    if (!want) throw new Error('Empty target');
    const words = want.split(' ');
    const wordRe = new RegExp(`\\b${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
    const roleWant = role ? String(role).toLowerCase() : null;
    const cands = [];
    for (const el of elements(document.body || document.documentElement)) {
      const r = roleOf(el);
      const interactive = isInteractive(el, r);
      if (!interactive && r !== 'heading' && ((INLINE.has(el.tagName) && el.tagName !== 'LABEL') || el.closest(CONTROL_SEL))) continue;
      if (roleWant && r !== roleWant && tag(el) !== roleWant && !(roleWant === 'textbox' && isField(el))) continue;
      const labels = labelsOf(el, r, interactive);
      const name = norm(labels.join(' '));
      if (!name) continue;
      const exact = labels.some((l) => labelKey(l) === want);
      // Never partial-match a long non-interactive prose paragraph (e.g. instructions mentioning a button name).
      if (!exact && !interactive && r !== 'heading' && name.length > want.length + 24) continue;
      let s = exact ? 100 : name.startsWith(want) ? 60 : wordRe.test(name) ? 45
        : name.includes(want) ? 30 : words.length > 1 && words.every((w) => name.includes(w)) ? 15 : 0;
      if (!s) continue;
      // A combobox input kept out of sight is aimed at through the box that stands in for it.
      const at = visible(el) ? el : r === 'combobox' ? standIn(el) : null;
      if (!at) continue;
      if (interactive) s += 20;
      if (viewRect(at)) s += 3;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') s -= 40;
      cands.push({ el: at, s, exact });
    }
    // A control and the text inside it are one match; so are a container whose
    // words include the label and the element that is the label. Keep the better
    // one (ties: the outer control, or the inner text when the outer isn't one).
    const score = new Map(cands.map((c) => [c.el, c]));
    const up = (el) => el.parentElement || el.parentNode?.host;
    const uniq = cands.filter((c) => {
      for (let p = up(c.el); p; p = up(p)) {
        const o = score.get(p);
        if (o && (o.s > c.s || (o.s === c.s && isInteractive(p, roleOf(p))))) return false;
        if (o) o.beaten = true;
      }
      return true;
    }).filter((c) => !c.beaten);
    if (!uniq.length) {
      const hint = find({ query: target, limit: 6 });
      throw new Error(`Nothing visible is labeled "${target}"${roleWant ? ` (role ${roleWant})` : ''}. ${/^No matches/.test(hint) ? 'Read the page for the exact label.' : `Closest:\n${hint}`}`);
    }
    const exact = uniq.some((c) => c.exact);
    const pool = exact ? uniq.filter((c) => c.exact) : uniq.sort((a, b) => b.s - a.s);
    const options = () => pool.slice(0, 8).map((c) => describe(c.el)).join('\n');
    if (!exact && pool.length > 1 && !near && !nth) {
      throw new Error(`Nothing is labeled exactly "${target}", and ${pool.length} labels contain it — not clicked:\n${options()}\nPass the full label as target (or near/nth to choose).`);
    }
    // Which partial match was used, or why it wasn't: the model must know what it hit.
    const chosen = (el, note) => {
      if (exact) return { el, note };
      const name = nameOf(el, roleOf(el)) || clean(ownText(el));
      if (risky(name, want)) throw new Error(`Nothing is labeled exactly "${target}". The closest is ${describe(el)}, which would change something else — not clicked. Options:\n${options()}`);
      return { el, note: `${note} (no exact match for "${target}"; used partial match "${clip(name, 60)}")` };
    };
    const best = Math.max(...pool.map((c) => c.s));
    let tier = pool.filter((c) => c.s >= best - 5);
    if (near) {
      const anchors = byLabelAnchors(near);
      if (!anchors.length) throw new Error(`near: nothing visible says "${near}"`);
      // Among the labels left, the one that shares the smallest box with the anchor
      // text wins: its row, card or list item, whatever tags that is built from (a
      // grid of <div> cards inside one <section> is one section, and four cards).
      // An anchor whose box holds a single label beats one whose box holds several
      // (the same words in a breadcrumb); labels in one box go by distance.
      const cands = pool.filter((c) => c.s >= best - 45);
      let pick = null;
      for (const a of anchors) {
        const chain = new Map();
        for (let p = a, h = 0; p; p = upOf(p), h++) chain.set(p, h);
        let low = Infinity, lows = [];
        for (const c of cands) {
          let h = Infinity;
          for (let p = c.el; p; p = upOf(p)) { const v = chain.get(p); if (v != null) { h = v; break; } }
          if (h < low) { low = h; lows = [c]; } else if (h === low) lows.push(c);
        }
        const ra = rectOf(a);
        const d = (c) => { const re = rectOf(c.el); return Math.hypot(ra.cx - re.cx, (ra.cy - re.cy) * 2); };
        const got = lows.map((c) => ({ c, d: d(c) })).sort((x, y) => x.d - y.d || y.c.s - x.c.s)[0];
        const cand = { el: got.c.el, n: lows.length, h: low, d: got.d };
        if (!pick || cand.n < pick.n || (cand.n === pick.n && (cand.h < pick.h || (cand.h === pick.h && cand.d < pick.d)))) pick = cand;
      }
      return chosen(pick.el, '');
    }
    if (nth) {
      const c = tier[Math.max(0, Math.min(tier.length, +nth) - 1)];
      return chosen(c.el, tier.length > 1 ? ` (match ${Math.min(tier.length, +nth)} of ${tier.length})` : '');
    }
    if (tier.length > 1 && (riskyControl(want) || tier.some((c) => riskyControl(nameOf(c.el, roleOf(c.el)) || clean(ownText(c.el)))))) {
      const wantRe = new RegExp(want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig');
      const list = tier.slice(0, 8).map((c) => {
        const g = c.el.closest(GROUP_SEL);
        const own = g && tier.filter((o) => g.contains(o.el)).length === 1;
        const ctx = own ? clean(g.innerText || g.textContent || '').replace(wantRe, '').replace(/\s+/g, ' ').trim() : '';
        return describe(c.el) + (ctx ? ` — in "${clip(ctx, 60)}"` : '');
      }).join('\n');
      throw new Error(`${tier.length} matches for risky control "${target}" — not clicked:\n${list}\nPass near, nth, or a ref to choose.`);
    }
    const pick = tier.find((c) => viewRect(c.el)) || tier[0];
    const others = tier.filter((c) => c !== pick).slice(0, 6).map((c) => refOf(c.el));
    return chosen(pick.el, others.length ? ` (${tier.length} matches for "${target}"; also ${others.join(', ')} — pass near or nth to choose)` : '');
  }
  function byLabelAnchors(text) {
    const want = norm(text);
    const out = [];
    for (const el of elements(document.body || document.documentElement)) {
      if (INLINE.has(el.tagName) && !el.matches(CONTROL_SEL)) continue;
      const r = roleOf(el);
      const own = norm(isInteractive(el, r) ? nameOf(el, r) : ownText(el));
      if (own && own.includes(want) && visible(el)) out.push(el);
      if (out.length > 30) break;
    }
    return out;
  }

  // Refs that no longer (or never did) point at an element on the page.
  const refsGone = (list = []) => list.filter((r) => !byRef(r));

  // ref, a label (target, or a non-ref string passed as ref), or a CSS selector.
  let lastNote = '';
  // The element the running action aimed at: once it has settled, its ref means
  // the row as the action left it (a count went up, a status changed).
  let acted = null;
  function resolve(t = {}) {
    lastNote = '';
    const ref = t.ref != null ? String(t.ref).trim().replace(/^\[|\]$/g, '') : '';
    if (ref && isRef(ref)) {
      const el = byRef(ref);
      if (el) return (acted = el);
      if (!t.target) throw new Error(staleMsg(ref));
    }
    const label = t.target || (ref && !isRef(ref) ? ref : '');
    if (label) {
      const { el, note } = byLabel({ target: label, role: t.role, near: t.near, nth: t.nth });
      lastNote = note;
      return (acted = el);
    }
    if (t.selector) {
      const el = document.querySelector(t.selector);
      if (!el) throw new Error(`No element matches selector ${t.selector}`);
      return el;
    }
    return null;
  }

  // ── Waiting for the page ──

  // A style/class flip on a caret-sized or hidden node (blinking cursors, spinners).
  function trivial(m) {
    if (m.type !== 'attributes' || (m.attributeName !== 'style' && m.attributeName !== 'class')) return false;
    const r = m.target.getBoundingClientRect?.();
    return !!r && (r.width < 4 || r.height < 4);
  }

  // Pages that never go quiet (scripts animating styles, spinners toggling
  // classes) would hold every action to the cap. After a short grace period a
  // style or class change only counts when it flips what is shown. Anything
  // else still resets the quiet timer as before: text that appears, any node
  // that is added (a connector the page draws a beat after the mouse-up) or
  // removed, every other attribute. 1.17.0 also ignored text-less additions,
  // and the view after a batch of drags showed 4 of 7 connectors it had made.
  const SETTLE_GRACE_MS = 250;
  const shownBefore = new WeakMap();
  function noise(m, t0) {
    if (m.type !== 'attributes' || (m.attributeName !== 'style' && m.attributeName !== 'class')) return false;
    if (performance.now() - t0 < SETTLE_GRACE_MS) return trivial(m);
    const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    if (!el) return true;
    if (el.id === HOST_ID || within(document.getElementById(HOST_ID), el)) return true;
    const r = el.getBoundingClientRect();
    const now = shown(el) && r.width >= 4 && r.height >= 4;
    const was = shownBefore.get(el) ?? !now;
    shownBefore.set(el, now);
    return now === was;
  }

  // Wait until the DOM goes quiet (or a cap). Keeps actions fast but stable.
  // Shadow roots are watched too: a document's observer hears nothing from
  // inside them, and a page built from components would always seem quiet.
  // unsettled: the cap ended the wait while the page was still writing.
  let unsettled = false;
  function settle(quiet = 80, cap = 700) {
    const t0 = performance.now();
    return new Promise((res) => {
      let timer = setTimeout(() => done(false), quiet), moved = 0;
      const opts = { subtree: true, childList: true, attributes: true, characterData: true };
      const mo = new MutationObserver((muts) => {
        if (muts.every((m) => noise(m, t0))) return;
        moved = performance.now();
        adopt(muts, mo, opts);
        clearTimeout(timer); timer = setTimeout(() => done(false), quiet);
      });
      const capT = setTimeout(() => done(true), cap);
      function done(byCap) { mo.disconnect(); clearTimeout(timer); clearTimeout(capT); unsettled = byCap && performance.now() - moved < quiet + 40; res(); }
      observeAll(mo, opts);
    });
  }
  // Components that arrive while an observer runs: watch inside them as well.
  function adopt(muts, mo, opts) {
    for (const m of muts) {
      if (m.type !== 'childList') continue;
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1 || n.id === HOST_ID) continue;
        let k = 0;
        for (const el of elements(n)) {
          if (++k > 600) break;
          const sr = shadowOf(el);
          if (sr) mo.observe(sr, opts);
        }
      }
    }
  }

  // ── Messages that come and go ──
  // A toast or an inline error can show up after the action that caused it has
  // reported, and be gone before the next one looks: "could not save" for two
  // seconds, read by nobody. While the agent works a page, text that appears in
  // an alert, status or live region is kept, and handed over with the next
  // result if that result does not already show it.
  const NOTICE_SEL = '[role=alert], [role=status], [role=alertdialog], [aria-live=polite], [aria-live=assertive]';
  const NOTICE_SKIP = /^(log|timer|marquee|progressbar)$/;
  const NOTICE_IDLE_MS = 180000;
  let notices = [], noticeMo = null, noticeAt = 0;
  function watchNotices() {
    noticeAt = performance.now();
    if (noticeMo) return;
    const opts = { subtree: true, childList: true, characterData: true };
    noticeMo = new MutationObserver((ms) => {
      // Nobody has asked for a while: stop listening to the page.
      if (performance.now() - noticeAt > NOTICE_IDLE_MS) { noticeMo.disconnect(); noticeMo = null; notices = []; return; }
      const seen = new Set();
      for (const m of ms) {
        const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        const at = t?.closest?.(NOTICE_SEL);
        if (at) seen.add(at);
        else if (m.type === 'childList') for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.matches(NOTICE_SEL)) seen.add(n);
          else if (n.firstElementChild) for (const x of n.querySelectorAll(NOTICE_SEL)) seen.add(x);
        }
      }
      for (const el of seen) noteNotice(el);
      adopt(ms, noticeMo, opts);
    });
    observeAll(noticeMo, opts);
  }
  function noteNotice(el) {
    if (!el.isConnected || NOTICE_SKIP.test(el.getAttribute('role') || '') || within(document.getElementById(HOST_ID), el)) return;
    // A region holding a whole transcript is not a message.
    if (el.textContent.length > 400) return;
    const text = clip(clean(el.textContent), 200);
    if (text.length < 3 || LOADING_TEXT.test(text) && text.length < 80) return;
    // Regions kept for screen readers alone (a pixel wide) were never shown.
    const r = el.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2 || styleOf(el).display === 'none') return;
    const now = performance.now();
    const same = notices.find((x) => x.el.deref() === el) || notices.find((x) => x.text === text && now - x.at < 10000);
    if (same) {
      // A region that keeps rewriting itself (a countdown, a ticker) is reported once, then left alone.
      if (same.text !== text) { same.text = text; same.told = ++same.edits > 3; }
      same.at = now;
      return;
    }
    notices.push({ el: new WeakRef(el), text, at: now, told: false, edits: 0 });
    if (notices.length > 6) notices.shift();
  }
  // The messages not yet handed over and not in `lines` (what the result already shows).
  function takeNotices(lines) {
    if (!notices.length) return '';
    const shownNow = lines.join('\n');
    const out = [];
    for (const x of notices) {
      if (x.told) continue;
      x.told = true;
      if (shownNow.includes(x.text)) continue;
      const el = x.el.deref();
      const there = !!el && el.isConnected && clean(el.textContent).includes(x.text) && shown(el);
      out.push(`"${x.text}" (${there ? 'still shown' : 'no longer shown'})`);
    }
    notices = notices.filter((x) => performance.now() - x.at < 60000);
    return out.length ? `the page showed ${out.join(', ')}` : '';
  }

  // ── What an action changed ──
  // Controls that came on screen or changed state, and text that appeared
  // (errors, toasts, results), so the model can chain menu → submenu → dialog
  // and see what happened without re-reading the page.
  let SCREEN_MS = 150;
  function onScreen(budget = SCREEN_MS) {
    const map = new Map(), t0 = performance.now();
    let n = 0;
    for (const el of elements(document.body || document.documentElement)) {
      if ((++n & 255) === 0 && performance.now() - t0 > budget) return null;
      // A cross-origin frame that came on screen (a payment or consent dialog) is news too.
      const cross = isFrameEl(el) ? crossFrame(el) : null;
      if (cross) { if (!cross.ad && viewRect(el)) map.set(el, frameLine(el, cross)); continue; }
      const role = roleOf(el);
      if (!isInteractive(el, role) || !inView(el)) continue;
      map.set(el, line(el, role || tag(el), nameOf(el, role)));
    }
    return map;
  }
  let watch = null, added = null, revealed = null, mo = null, toggleTargets = [], majorChange = false, watchHeadings = null, headingsBefore = null, routeBefore = null, loadingBefore = null;
  // Attributes that uncover what was already in the page: an accordion panel, a
  // tab's panel, <details>, a <dialog>, a tooltip (including inside shadow roots).
  // Their text is as new to the reader as text that was just inserted, and used to be left out of the report.
  const REVEAL_ATTRS = ['hidden', 'open', 'aria-expanded', 'aria-selected', 'aria-describedby', 'aria-hidden', 'data-state', 'style', 'class'];
  const TOOLTIP_CLASS = /(?:^|[\s_-])(?:tooltip|popover)(?:$|[\s_-])/i;
  const byIdInRoot = (el, id) => {
    if (!id) return null;
    const root = el.getRootNode?.();
    return (root && typeof root.getElementById === 'function' ? root.getElementById(id) : null) || el.ownerDocument?.getElementById(id) || null;
  };
  function registerShadowAncestors(el) {
    for (let r = el?.getRootNode?.(); r && r.host; r = r.host.getRootNode?.()) roots.add(r);
  }
  function reveal(m) {
    if (!revealed || revealed.size >= 40) return;
    const el = m.target, a = m.attributeName;
    if (a === 'hidden') { if (m.oldValue != null && !el.hasAttribute('hidden')) revealed.add(el); }
    else if (a === 'open') { if (m.oldValue == null && el.hasAttribute('open')) revealed.add(el); }
    else if (a === 'aria-hidden') { if (m.oldValue === 'true' && el.getAttribute('aria-hidden') !== 'true') revealed.add(el); }
    else if (a === 'data-state') { if (m.oldValue !== el.getAttribute('data-state') && /^(?:open|delayed-open|instant-open|visible|shown)$/i.test(el.getAttribute('data-state') || '')) revealed.add(el); }
    else if (a === 'style') { if (m.oldValue && /display:\s*none|visibility:\s*hidden|opacity:\s*0(?:\.0+)?(?:\s*;|\s*$)/.test(m.oldValue)) revealed.add(el); }
    else if (a === 'class') {
      if (el.getAttribute('role') === 'tooltip' || TOOLTIP_CLASS.test(typeof el.className === 'string' ? el.className : '')) revealed.add(el);
    }
    else if (a === 'aria-describedby') {
      const prev = new Set((m.oldValue || '').split(/\s+/).filter(Boolean));
      for (const id of (el.getAttribute('aria-describedby') || '').split(/\s+/)) {
        if (!id || prev.has(id)) continue;
        const c = byIdInRoot(el, id);
        if (c) revealed.add(c);
      }
    }
    // A control that says it has expanded (or a tab that is now selected) names what it shows.
    else if (m.oldValue !== 'true' && el.getAttribute(a) === 'true') {
      for (const id of (el.getAttribute('aria-controls') || '').split(/\s+/)) { const c = byIdInRoot(el, id); if (c) revealed.add(c); }
    }
  }
  // The popover API opens without touching an attribute; it says so with an event.
  const onToggle = (e) => { if (revealed && revealed.size < 40 && e.newState === 'open' && e.target?.nodeType === 1) revealed.add(e.target); };
  function clearToggleListeners() {
    for (const t of toggleTargets) t.removeEventListener('toggle', onToggle, true);
    toggleTargets = [];
  }
  function visibleHeadings() {
    const out = [];
    for (const h of deepAll('h1,h2,[role=heading][aria-level="1"],[role=heading][aria-level="2"]')) {
      if (h.id === HOST_ID || !visible(h)) continue;
      const t = clean(h.textContent) || nameOf(h, 'heading');
      if (t) out.push(t);
      if (out.length >= 12) break;
    }
    return out.join('\n');
  }
  // A watch that nothing ends (an action whose report never came: the panel
  // gave up, the page threw) stops on its own. Two minutes is far beyond the
  // slowest action that reads it (a long trusted typing run, a menu path, a
  // settle that waits on the network), and short of a page left open after a run.
  let WATCH_LIFE_MS = 120000;
  let watchEnd = 0;
  // Stops listening, and keeps what was heard for the report that reads it.
  function stopWatching() {
    clearTimeout(watchEnd); watchEnd = 0;
    if (mo) { if (added) record(mo.takeRecords()); mo.disconnect(); mo = null; }
    clearToggleListeners();
  }
  // An action with no change report (a click or drag on a canvas or an SVG
  // drawing, a click refused before any input): nothing will ever read this
  // watch, and on a page that animates it would record every frame until the
  // next action, or for the life of the page.
  function endWatch() {
    stopWatching();
    watch = added = revealed = watchHeadings = routeBefore = loadingBefore = null;
    majorChange = false;
  }
  function begin() {
    watchNotices();
    disarm();
    // What the last watch heard and nobody read is dropped, not carried over.
    added = revealed = null;
    stopWatching();
    watch = onScreen();
    watchHeadings = visibleHeadings();
    routeBefore = routeKey();
    // What was already loading is not this action's doing, and is not waited for.
    loadingBefore = loadingEl(true);
    added = new Set();
    revealed = new Set();
    majorChange = false;
    const obs = mo = new MutationObserver((ms) => { record(ms); adopt(ms, obs, RECORD); });
    observeAll(mo, RECORD);
    toggleTargets = [document, ...liveRoots()];
    for (const t of toggleTargets) t.addEventListener('toggle', onToggle, true);
    watchEnd = setTimeout(stopWatching, WATCH_LIFE_MS);
    tailStart('action');
    return true;
  }
  const RECORD = { subtree: true, childList: true, characterData: true, characterDataOldValue: true, attributes: true, attributeFilter: REVEAL_ATTRS, attributeOldValue: true };
  // A running stopwatch or clock ("01:04" → "01:05", "12:34:56") ticking on its
  // own is not a reaction to an action: skip it so diffs report real status updates
  // instead of timer spam on every canvas click or drag.
  const CLOCK_TEXT = /^\s*\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?\s*$/;
  const isClockTick = (was, now) => CLOCK_TEXT.test(was || '') && CLOCK_TEXT.test(now || '');
  const isClockMutation = (m) => (m.type === 'characterData' && isClockTick(m.oldValue, m.target.data))
    || (m.type === 'childList' && m.addedNodes.length === 1 && m.removedNodes.length === 1
      && m.addedNodes[0].nodeType === 3 && m.removedNodes[0].nodeType === 3
      && isClockTick(m.removedNodes[0].data, m.addedNodes[0].data));
  function record(ms) {
    for (const m of ms) {
      if (m.type === 'attributes') { reveal(m); continue; }
      if (isClockMutation(m)) continue;
      if (added.size > 2000) continue;
      if (m.type === 'childList') m.addedNodes.forEach((n) => added.add(n));
      else added.add(m.target);
    }
  }
  // An action that brought up "Loading…" (or a busy mark) has not shown its
  // result yet: an autocomplete fetching its options, a list being filtered.
  // Wait for the mark to go, up to a cap, instead of handing back the spinner.
  const BUSY_TEXT = /^(?:loading|searching|fetching|working|please wait)\b[^\n]{0,24}$/i;
  const BUSY_CAP_MS = 2500;
  const isBusy = (e) => e.isConnected && shown(e) && (e.getAttribute('aria-busy') === 'true' || e.getAttribute('role') === 'progressbar' || BUSY_TEXT.test((e.textContent || '').trim()));
  async function busyWait(cap = BUSY_CAP_MS) {
    if (!added) return false;
    if (mo) record(mo.takeRecords());
    const marks = [];
    let seen = 0;
    for (const n of added) {
      if (++seen > 300) break;
      const e = n.nodeType === 1 ? n : n.parentElement;
      if (e && e.id !== HOST_ID && isBusy(e)) marks.push(e);
    }
    if (!marks.length) return false;
    const t0 = performance.now();
    while (performance.now() - t0 < cap && marks.some(isBusy)) await new Promise((r) => setTimeout(r, 50));
    await settle(60, 400);
    return true;
  }
  // Text nodes and inline bits belong to the block around them.
  const blockOf = (n) => {
    let e = n.nodeType === 1 ? n : n.parentElement;
    while (e && INLINE.has(e.tagName) && e.parentElement) e = e.parentElement;
    return e;
  };
  function newText() {
    if (!added) return '';
    stopWatching();
    const els = new Set();
    const host = document.getElementById(HOST_ID);
    for (const n of added) {
      const e = blockOf(n);
      // Text inside a control is that control's name: its own line carries it.
      if (e?.isConnected && !within(host, e) && !/^(SCRIPT|STYLE|NOSCRIPT|HEAD|TITLE)$/.test(e.tagName) && !e.closest(CONTROL_SEL)) els.add(e);
    }
    for (const e of revealed) if (e.isConnected && !within(host, e)) els.add(e);
    added = null; revealed = null;
    const top = [...els].filter((e) => { for (let p = e.parentElement; p; p = p.parentElement) if (els.has(p)) return false; return true; });
    // Controls inside what was added, for when the whole-page walk ran out of time.
    addedControls = [];
    let walked = 0;
    for (const e of top) {
      if (addedControls.length >= 50 || walked > 5000) break;
      if (!shown(e) || !viewRect(e)) continue;
      for (const el of elements(e)) {
        if (++walked > 5000) break;
        const role = roleOf(el);
        if (isInteractive(el, role) && visible(el) && viewRect(el)) addedControls.push(line(el, role || tag(el), nameOf(el, role)));
        if (addedControls.length >= 50) break;
      }
    }
    const hasVisibleBox = (e) => {
      if (viewRect(e)) return true;
      const sr = shadowOf(e);
      if (sr) for (const k of sr.children) if (shown(k) && viewRect(k)) return true;
      return false;
    };
    const out = [];
    let size = 0;
    for (const e of top) {
      if (out.length >= 12 || size > 1200) break;
      if (!shown(e) || !hasVisibleBox(e) && !e.closest('[role=alert],[role=status],[aria-live]')) continue;
      const s = plainText(e, 300);
      if (s.length < 2 || out.includes(s)) continue;
      out.push(s); size += s.length;
    }
    // Text that was still being written when the wait gave up (a reply streaming
    // in): what is listed is a part of it, and the model has to know that.
    const moving = unsettled && out.length ? ' (still arriving when this was read: wait for idle, or for the text that ends it, before relying on it)' : '';
    unsettled = false;
    const said = takeNotices(out);
    return (out.length ? `\n\nNew text${moving}:\n${out.map((s) => '· ' + s).join('\n')}` : '') + (said ? `\n\nSince the last result ${said}.` : '');
  }
  // Lists a section of the action result, capped.
  const listOf = (title, ls, max) => {
    if (!ls.length) return '';
    let s = '';
    for (let i = 0; i < ls.length; i++) {
      if (i >= max || s.length + ls[i].length > 3500) { s += `\n… ${ls.length - i} more (read_page for all)`; break; }
      s += '\n' + ls[i];
    }
    return `\n\n${title}:${s}`;
  };
  let addedControls = [];
  // Leads with where a real click landed, when that was not its target.
  // keepNew: when no full-context snapshot follows (surface actions), keep
  // "New on screen" even on a large DOM change and clear majorChange.
  const changes = (keepNew = false) => missed() + changed(keepNew);
  function changed(keepNew = false) {
    const before = watch;
    watch = null;
    // The row an action was aimed at may read differently now (its count, its
    // status): the ref goes on meaning that control, as the action left it.
    const aimed = acted, e = aimed && refs.get(ids.get(aimed));
    acted = null;
    if (e?.ctx != null && aimed.isConnected) { const box = e.row?.deref(); if (box?.isConnected && holds(box, aimed)) e.ctx = chunksOf(box, aimed); }
    const text = newText();
    // A page too large to walk twice in time (tens of thousands of elements on a
    // busy machine) still reports the controls the action added.
    const after = before && onScreen();
    if (!after) return listOf('New on screen', addedControls, 50) + text;
    const sig = (l) => l.replace(/^\[(?:f\d+)?e\d+\] /, '');
    const goneSigs = new Map();
    let goneRaw = 0;
    for (const [el, l] of before) {
      if (after.has(el)) continue;
      goneRaw++;
      const s = sig(l);
      goneSigs.set(s, (goneSigs.get(s) || 0) + 1);
    }
    const fresh = [], changed = [];
    let rerendered = 0;
    for (const [el, l] of after) {
      const was = before.get(el);
      if (was == null) {
        const s = sig(l);
        const rem = goneSigs.get(s) || 0;
        if (rem > 0) { goneSigs.set(s, rem - 1); rerendered++; }
        else fresh.push(l);
      } else if (was !== l) changed.push(`${l}  (was: ${sig(was)})`);
    }
    const gone = Math.max(0, goneRaw - rerendered);
    const list = listOf;
    const headingChanged = watchHeadings != null && visibleHeadings() !== watchHeadings;
    headingsBefore = watchHeadings;
    watchHeadings = null;
    // A single-page app that moved to another route has a new page on screen,
    // whatever its heading says: its controls come back with the action, with new refs.
    const routed = routeBefore != null && routeKey() !== routeBefore;
    routeBefore = null;
    majorChange = headingChanged || routed || (fresh.length >= 2 && gone >= 4) || (fresh.length >= 3 && gone >= 3) || (fresh.length >= 10 && gone >= 2);
    const hideNew = majorChange && !keepNew;
    if (keepNew) majorChange = false;
    // When majorChange appends a full viewport snapshot ("Page context after major update"),
    // skip dumping a redundant 50-line "New on screen" list right above it.
    const textOut = (hideNew ? '' : list('New on screen', fresh, 50)) + list('Changed', changed, 15) + text +
      (gone ? `\n(${gone} element${gone === 1 ? '' : 's'} left the screen)` : '');
    return textOut;
  }
  async function changedContext() {
    if (!majorChange) return '';
    majorChange = false;
    const s = await snapshot({ mode: 'all', viewportOnly: true, maxChars: 5000 });
    return s ? `\n\nPage context after major update:\n${s}` : '';
  }
  // What this action set loading (placeholders, a spinner, a busy region) gets a
  // bounded wait before the report, so the report shows the rows and not the
  // skeleton. Nothing loading, or only what was loading before: no wait at all.
  async function loadSettle() {
    const el = loadingEl();
    if (!el || el === loadingBefore) return;
    await loadWait();
  }
  // After a Submit/Next-style click whose settle saw no new heading: the next
  // step's h1/h2 often renders a beat later. Watch a little longer; if the
  // heading changes, return the major-update context so the model doesn't
  // spend a round reading the page. Stops early once the page goes quiet.
  // structural: only elements that come or go count as the page still moving. A
  // clock or counter that rewrites its text several times a second would
  // otherwise hold every wait to its cap (a Save button's wait ran 1.2 s on a
  // page with a ticking timer, for a heading that was never going to change).
  async function headingWait({ cap = 1200, idle, structural = false } = {}) {
    const before = headingsBefore;
    headingsBefore = null;
    if (before == null) return '';
    // Step-advancing buttons (Submit/Next/Continue, structural:false) often flash
    // confirmation text for 500–850 ms before swapping to the next step; plain
    // Save (structural:true) keeps the shorter 300 ms idle window.
    const quiet = idle ?? (structural ? 300 : 900);
    const changed = () => visibleHeadings() !== before;
    const moving = (ms) => (structural
      ? ms.some((m) => m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].some((n) => n.nodeType === 1 && n.id !== HOST_ID))
      : ms.some((m) => !isClockMutation(m)));
    if (!changed()) {
      const hit = await new Promise((res) => {
        let idleT = setTimeout(() => end(false), quiet);
        const capT = setTimeout(() => end(changed()), cap);
        const obs = new MutationObserver((ms) => {
          if (changed()) return end(true);
          if (!moving(ms)) return;
          clearTimeout(idleT); idleT = setTimeout(() => end(false), quiet);
        });
        function end(v) { obs.disconnect(); clearTimeout(idleT); clearTimeout(capT); res(v); }
        observeAll(obs, RECORD);
      });
      if (!hit) return '';
    }
    await settle(80, 600);
    await loadWait();
    const s = await snapshot({ mode: 'all', viewportOnly: true, maxChars: 5000 });
    return s ? `\n\nPage context after major update:\n${s}` : '';
  }
  // Does Enter in this field move a multi-step page on, the way its Submit button
  // would? A one-line input in a form (or step) that has a Submit / Next /
  // Continue control. A chat box or search field is not one: nothing there says
  // a new step is coming, and waiting for one would slow every message sent.
  const STEP_BUTTON = /\b(?:submit|next|continue|finish|done)\b/i;
  function entersStep({ focused = false } = {}) {
    const el = focused ? deepActive() : lastField;
    if (!el || tag(el) !== 'input' || /^(?:search|checkbox|radio|file|button|submit|range|color)$/i.test(el.type || '')) return false;
    if (roleOf(el) === 'combobox' || el.getAttribute('aria-autocomplete')) return false;
    let scope = el.form;
    for (let p = el.parentElement, up = 0; !scope && p && up < 5; p = p.parentElement, up++) {
      if (/^(?:FORM|SECTION|ARTICLE|MAIN|FIELDSET|DIALOG)$/.test(p.tagName) || /^(?:form|dialog|group)$/.test(p.getAttribute('role') || '')) scope = p;
    }
    if (!scope) return false;
    let seen = 0;
    for (const b of scope.querySelectorAll('button,input[type=submit],input[type=button],[role=button]')) {
      if (++seen > 40) break;
      if (b.disabled || !visible(b)) continue;
      if (STEP_BUTTON.test(nameOf(b, roleOf(b)) || b.value || '')) return true;
    }
    return false;
  }
  // ── What arrived since the last action ──
  // An action's own report ends when the page settles (0.7 s at most). A reply
  // that streams in afterwards (another site's chat answer, a job's log, results
  // that load in stages) used to cost a wait round and then one to four rounds
  // of guessing where the new text was. So every action also starts a longer
  // record: the blocks added or rewritten from then until the next action.
  // wait stable:true reads it, and gets a reply whole even when the wait was
  // called after it had begun.
  const TAIL_MAX = 300;
  // block → { added: it is new itself, len0: how much text it held before its
  // first change, n: how many times it changed }.
  let tail = null, tailMo = null, tailAt = 0, tailFrom = '', tailFull = false, tailEnd = 0;
  // Followed for ten minutes at most: a page left open after the run is not
  // watched for the rest of its life.
  const TAIL_LIFE_MS = 600000;
  const TAIL_OPTS = { subtree: true, childList: true, characterData: true, characterDataOldValue: true };
  function tailStart(from) {
    tailMo?.disconnect(); clearTimeout(tailEnd);
    tail = new Map(); tailFull = false; tailAt = Date.now(); tailFrom = from;
    // Shadow roots too: a reply streamed into a component is heard nowhere else.
    const mo = tailMo = new MutationObserver((ms) => { tailNote(ms); if (tailMo === mo) adopt(ms, mo, TAIL_OPTS); });
    observeAll(mo, TAIL_OPTS);
    tailEnd = setTimeout(() => { tailMo?.disconnect(); tailMo = null; }, TAIL_LIFE_MS);
  }
  function tailStop() { tailMo?.disconnect(); clearTimeout(tailEnd); tail = tailMo = null; }
  const textOf = (nodes) => { let t = ''; for (const n of nodes) t += n.textContent || ''; return t; };
  function tailNote(ms) {
    const host = document.getElementById(HOST_ID);
    // Kept by its block, so a reply streamed a word at a time is one entry (its
    // container, once that is in), not one per word. grew: characters this
    // change added, to work back to what the block held before its first one.
    const note = (n, grew) => {
      const e = blockOf(n);
      if (!e || e === host) return;
      const have = tail.get(e);
      if (have) { have.n++; return; }
      for (let p = e.parentNode; p; p = p.parentNode || p.host) if (p === host || tail.get(p)?.added) return;
      tail.set(e, { added: n === e, len0: n === e ? 0 : Math.max(0, (e.textContent || '').length - grew), n: 1 });
    };
    for (const m of ms) {
      if (m.type === 'characterData') {
        if (m.oldValue !== m.target.data) note(m.target, m.target.data.length - (m.oldValue || '').length);
        continue;
      }
      // Something taken away is not something that arrived; the same text put
      // back (a framework re-rendering a label) is no change. A new element counts
      // even while empty: it is the container the words are about to land in.
      if (!m.addedNodes.length) continue;
      const was = textOf(m.removedNodes), now = textOf(m.addedNodes);
      let element = false;
      for (const n of m.addedNodes) if (n.nodeType === 1) { element = true; break; }
      if (!element && was === now) continue;
      for (const n of m.addedNodes) note(n, now.length - was.length);
    }
    if (tail.size > TAIL_MAX) tailCompact();
  }
  // Entries that have left the page go first (a framework that swaps the whole
  // message node on every word leaves hundreds). Then many siblings (rows
  // appended to a list that was already there) fold into their parent. A page
  // that still overflows is no longer followed.
  function tailCompact() {
    for (const e of [...tail.keys()]) if (!e.isConnected) tail.delete(e);
    if (tail.size <= TAIL_MAX / 2) return;
    const byParent = new Map();
    for (const e of tail.keys()) { const p = e.parentElement; if (p) byParent.set(p, (byParent.get(p) || 0) + 1); }
    for (const [p, n] of byParent) {
      if (n < 8 || p === document.body || p === document.documentElement) continue;
      let had = 0;
      for (const [e, v] of [...tail]) if (e.parentElement === p) { had += v.added ? (e.textContent || '').length : Math.max(0, (e.textContent || '').length - v.len0); tail.delete(e); }
      tail.set(p, { added: false, len0: Math.max(0, (p.textContent || '').length - had), n: 1 });
    }
    if (tail.size > TAIL_MAX) { tailFull = true; tailMo?.disconnect(); tailMo = null; }
  }
  // Rewritten again and again without growing: a clock, a counter, a typing
  // indicator. Not something that arrived.
  const ticker = (e, v) => !v.added && v.n >= 2 && Math.abs((e.textContent || '').length - v.len0) <= TEXT_JITTER;
  // The record as text: the outermost blocks, in page order. Short ones whole,
  // long ones sharing what is left of `max`, each keeping its start and its end
  // (an answer leads with its point or ends on it).
  function arrived({ max = 6000 } = {}) {
    if (tailMo) tailNote(tailMo.takeRecords());
    const from = tailFrom === 'action' ? 'since your last action on this page' : 'during this wait';
    const host = document.getElementById(HOST_ID);
    // What the agent itself is typing into is not news.
    const own = deepActive();
    const mine = own && isField(own) ? own : null;
    const els = [...(tail || [])].filter(([e, v]) => e.isConnected && !/^(SCRIPT|STYLE|NOSCRIPT|HEAD|TITLE|HTML|BODY)$/.test(e.tagName)
      && !within(host, e) && !(mine && within(mine, e)) && !ticker(e, v) && shown(e)).map(([e]) => e);
    const set = new Set(els);
    const top = els.filter((e) => { for (let p = e.parentNode; p; p = p.parentNode || p.host) if (set.has(p)) return false; return true; })
      .sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
    const texts = [];
    for (const e of top) {
      const t = (e.innerText ?? e.textContent ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      if (t.length < 2 || texts.includes(t)) continue;
      texts.push(t);
    }
    if (!texts.length) return { text: `Nothing new has appeared ${from}.`, blocks: 0, from: tailFrom, full: tailFull };
    const SMALL = 300, MAX_BLOCKS = 12;
    const kept = texts.length > MAX_BLOCKS ? [...texts].sort((a, b) => b.length - a.length).slice(0, MAX_BLOCKS) : texts;
    const shownTexts = texts.filter((t) => kept.includes(t));
    const long = shownTexts.filter((t) => t.length > SMALL);
    const room = Math.max(SMALL, Math.floor((max - shownTexts.filter((t) => t.length <= SMALL).reduce((n, t) => n + t.length, 0)) / Math.max(1, long.length)));
    const cut = (t) => {
      if (t.length <= Math.max(SMALL, room)) return t;
      const head = Math.floor(room * 0.4), end = room - head;
      return `${t.slice(0, head)}\n… [${t.length - room} characters left out here; get_text has all of it] …\n${t.slice(-end)}`;
    };
    const more = texts.length - shownTexts.length;
    return {
      text: `Arrived ${from}${shownTexts.length > 1 ? ` (${shownTexts.length} blocks, in page order)` : ''}:\n${shownTexts.map(cut).join('\n---\n')}` +
        (more > 0 ? `\n(${more} shorter block${more === 1 ? '' : 's'} left out)` : '') + (tailFull ? '\n(The page changed too much to follow all of it: read_page or get_text for the rest.)' : ''),
      blocks: texts.length, from: tailFrom, full: tailFull,
    };
  }

  // changes() and changedContext() in one page call (one round trip per action).
  async function changeReport() {
    // A frame the action opened is reported once it has a document to read.
    if (await awaitFrames()) await settle(60, 300);
    await busyWait();
    await loadSettle();
    return changes() + await changedContext();
  }
  async function finish(quiet, cap) {
    await settle(quiet, cap);
    // Firefox: the panel watches the network with webRequest. Let it wait for the
    // requests this action started, then let the DOM settle on what they returned.
    if (netHold && await chrome.runtime.sendMessage({ tuffNet: 1 }).catch(() => false)) await settle(60, cap);
    return changeReport();
  }
  // Something the pointer resting there brings up after a delay: a tooltip (Radix
  // waits 700 ms, MUI 100 ms), a hover card. A hover that changed nothing waits
  // this long for it before saying so.
  const HOVER_WAIT_MS = 900;
  async function lateChanges(cap = HOVER_WAIT_MS) {
    begin();
    const host = document.getElementById(HOST_ID);
    const lateOpts = { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'open', 'style', 'class', 'aria-describedby', 'aria-expanded', 'aria-hidden', 'data-state'] };
    const came = await new Promise((res) => {
      const obs = new MutationObserver((ms) => {
        adopt(ms, obs, lateOpts);
        if (ms.some((m) => !within(host, m.target) && (
          m.type === 'attributes' ? !trivial(m)
            : m.type === 'characterData' ? !!m.target.data?.trim()
              : [...m.addedNodes].some((n) => (n.nodeType === 1 && n.id !== HOST_ID) || (n.nodeType === 3 && !!n.data?.trim()))
        ))) end(true);
      });
      const timer = setTimeout(() => end(false), cap);
      function end(v) { obs.disconnect(); clearTimeout(timer); res(v); }
      observeAll(obs, lateOpts);
    });
    if (came) return finish(80, 500);
    changes();
    return '';
  }

  // ── Firefox stand-ins for what Chrome does through the DevTools protocol ──
  // While the agent works a tab, dialogs are answered at once (they would freeze
  // the page, and our scripts with it) and reported to the panel. Firefox can't
  // keep one open for later, so an alert is accepted and a confirm or prompt gets
  // "cancel", unless the dialog tool allowed the next one (allowDialog).
  // unguard() puts the page's own functions back when the run ends.
  let netHold = false;
  let dialogs = null;
  let allowNext = null;
  function guard() {
    netHold = true;
    if (dialogs || typeof exportFunction !== 'function') return;
    const w = window.wrappedJSObject;
    dialogs = { alert: w.alert, confirm: w.confirm, prompt: w.prompt };
    const say = (type, m, accepted) => { chrome.runtime.sendMessage({ tuffDialog: { type, message: String(m ?? ''), accepted } }).catch(() => {}); };
    // One allowance, for the same kind of dialog with the same message, then gone.
    const allowed = (type, m) => {
      const ok = allowNext && allowNext.type === type && allowNext.message === String(m ?? '');
      const a = allowNext;
      allowNext = null;
      return ok ? a : null;
    };
    w.alert = exportFunction((m) => { say('alert', m, true); }, window);
    w.confirm = exportFunction((m) => { const a = allowed('confirm', m); say('confirm', m, !!a); return !!a; }, window);
    w.prompt = exportFunction((m, d) => { const a = allowed('prompt', m); say('prompt', m, !!a); return a ? String(a.text ?? d ?? '') : null; }, window);
  }
  function allowDialog({ type, message, text } = {}) {
    allowNext = { type, message: String(message ?? ''), text };
    return true;
  }
  function unguard() {
    netHold = false;
    if (dialogs) Object.assign(window.wrappedJSObject, dialogs);
    dialogs = null;
  }
  // A real paste from the clipboard into the focused field (Firefox, with clipboardRead).
  function execPaste() {
    const a = deepActive();
    return (a?.ownerDocument || document).execCommand('paste');
  }

  // ── Aiming ──

  // Bring an element into view only if it isn't already (scrolling can close
  // menus or drop a selection), and return the visible part's rect.
  function focusTarget(el) {
    let r = viewRect(el);
    const f = r?.full;
    if (!r || (r.w * r.h < 0.5 * f.w * f.h && f.w <= innerWidth && f.h <= innerHeight)) {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      r = viewRect(el) || rectOf(el);
    }
    fx.cursor(r.cx, r.cy);
    return r;
  }

  // A point inside the element that the element itself receives: the center,
  // else another spot (a badge, sticky header or cookie banner may cover part of
  // it). covered = what sits on top when every spot is taken.
  const SPOTS = [[0.5, 0.5], [0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7], [0.15, 0.5], [0.85, 0.5], [0.2, 0.2], [0.8, 0.8], [0.8, 0.2], [0.2, 0.8]];
  function clickPoint(el, r) {
    let cover = null, inner = null;
    for (const [fx_, fy] of SPOTS) {
      const x = r.x + r.w * fx_, y = r.y + r.h * fy;
      const hit = hitDeep(x, y).el;
      if (!hit || hit.id === HOST_ID || within(hit, el)) return { x, y };
      if (!within(el, hit)) { cover ||= hit; continue; }
      // Inside the target, but on a control of its own (the "Save for later" in
      // the middle of a card, the link in a row's middle cell): that control
      // would take the click, so look for a spot that is the target's alone.
      if (!nestedControl(el, hit)) return { x, y };
      inner ||= { x, y };
    }
    return inner || { x: r.cx, y: r.cy, cover };
  }
  function nestedControl(el, hit) {
    for (let e = hit; e && e !== el; e = upOf(e)) if (isInteractive(e, roleOf(e))) return true;
    return false;
  }

  // The open list, menu or popover an element belongs to: when one of these covers
  // the target, the click must not go through to the hidden element underneath.
  const POPUP_SEL = '[role=listbox],[role=menu],[role=tooltip],[role=tree],[popover],[role=dialog]:not([aria-modal=true])';
  const POPUP_CLASS = /(^|[\s_-])(dropdown|popover|popup|menu|listbox)([\s_-]|$)/i;
  function popupOf(el) {
    for (let e = el, k = 0; e && e.nodeType === 1 && k < 12; e = e.parentElement || e.parentNode?.host, k++) {
      if (e.matches(POPUP_SEL) || POPUP_CLASS.test(typeof e.className === 'string' ? e.className : '')) return e;
    }
    return null;
  }

  // ── What covers a target ──
  // The words and consent rules live in obstacles.js, loaded before this file. A
  // page that loads only this file (an older fixture) still works without them.
  const OB = globalThis.TuffObstacles || null;
  const DIALOG_SEL = 'dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]';
  // The layer an element is part of: the nearest dialog around it, else its
  // outermost fixed or sticky ancestor (a same-origin frame counts as its
  // <iframe>). null for ordinary page content.
  function layerOf(el) {
    let found = null;
    for (let e = el, k = 0; e && e.nodeType === 1 && k < 60; k++) {
      if (e === document.body || e === document.documentElement) break;
      if (e.matches(DIALOG_SEL)) return { el: e, kind: 'dialog' };
      const pos = styleOf(e).position;
      if (pos === 'fixed' || pos === 'sticky') found = { el: e, kind: pos };
      e = e.parentElement || e.parentNode?.host || (e.tagName === 'HTML' ? e.ownerDocument.defaultView?.frameElement : null);
    }
    return found;
  }
  // 0 for a see-through background. Colors come back as rgb(), rgba() or, for
  // newer color spaces, "name(… / alpha)".
  const alphaOf = (c) => {
    if (!c || c === 'transparent') return 0;
    const m = /^rgba\((?:[^,]+,){3}\s*([\d.]+)\)$/.exec(c) || /\/\s*([\d.]+%?)\s*\)$/.exec(c);
    return m ? parseFloat(m[1]) / (m[1].endsWith('%') ? 100 : 1) : 1;
  };
  // Something a person would see there: words, a control, a picture, or a veil over the page.
  function seen(e) {
    const s = styleOf(e);
    if (alphaOf(s.backgroundColor) > 0.03 || s.backgroundImage !== 'none' || (s.backdropFilter && s.backdropFilter !== 'none')) return true;
    return !!clean(e.innerText || e.shadowRoot?.textContent || '') || !!e.querySelector?.('button,a[href],input,select,textarea,img,svg,canvas,video,iframe,[role=button]') || /^I?FRAME$/.test(e.tagName);
  }
  // The buttons that get a dialog or banner out of the way: one that closes it,
  // one that turns it down, and failing both, what it has.
  function dismissOf(root) {
    const out = { close: null, decline: null, others: [] };
    let n = 0;
    for (const b of elements(root)) {
      if (++n > 1500) break;
      const role = roleOf(b);
      if (!isInteractive(b, role) || role === 'heading' || !visible(b)) continue;
      const name = nameOf(b, role);
      const how = OB?.closes(name) || (b.matches('[data-dismiss],[data-bs-dismiss],[data-close],[data-micromodal-close],[data-a11y-dialog-hide],[command=close],.btn-close,.close,.modal-close')
        || /\b(?:close|dismiss|fermer|schlie(?:ss|ß)en|cerrar|chiudi|sluiten|fechar)\b/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || '') ? 'close' : null);
      if (how === 'close') out.close ||= b;
      else if (how === 'decline') out.decline ||= b;
      else if (name && out.others.length < 4) out.others.push(b);
    }
    return out;
  }
  // What is on top of a target and how to get it out of the way. blocks: a
  // dialog, or a layer over most of the view, that the target is not part of:
  // a real click cannot get through it, and one sent to the element underneath
  // would act on a page the user cannot reach. A bar or widget that overlaps
  // part of the page (a sticky header, a cookie strip, a chat bubble) does not
  // block; neither does an empty see-through layer, which is a click-catcher.
  function coverOf(hit, el) {
    const layer = layerOf(hit);
    let top = layer?.el || hit, behind = false;
    // A bare backdrop says nothing: speak of the dialog it sits behind.
    if (layer && !clean(top.innerText || '') && !top.querySelector('button,a[href],input,[role=button],iframe')) {
      const c = hitDeep(innerWidth / 2, innerHeight / 2).el;
      const m = openModal() || (c && layerOf(c)?.el);
      if (m && m !== top && !within(m, el) && !within(top, m)) { top = m; behind = true; }
    }
    const most = (l) => { const r = viewRect(l); return !!r && r.w * r.h >= 0.5 * innerWidth * innerHeight; };
    // A box in front of a veil that dims the whole page (a modal without the
    // dialog role): the veil is found at the view's corners.
    const veiled = () => [[4, 4], [innerWidth - 4, innerHeight - 4]].some(([x, y]) => {
      const v = layerOf(hitDeep(x, y).el || document.body)?.el;
      return !!v && v !== layer.el && !within(v, el) && styleOf(v).position === 'fixed' && most(v) && seen(v);
    });
    const blocks = !!layer && layer.kind !== 'sticky' && !within(layer.el, el) && (layer.kind === 'dialog' || most(layer.el) || veiled()) && (behind || seen(layer.el) || seen(hit));
    const frame = /^I?FRAME$/.test(hit.tagName) && !frameDoc(hit) ? hit : null;
    return { top, blocks, frame, ...(frame ? { close: null, decline: null, others: [] } : dismissOf(top)),
      escape: top.matches('dialog') ? top.matches(':modal') : top.matches(DIALOG_SEL) };
  }
  // A dialog in front of the page or of the part it belongs to: a modal one, or one with
  // a see-through layer over what is behind it (around it, or just before it), which is
  // all many pages have. A calendar or a popover has no such layer.
  function dialogOver() {
    const modal = openModal();
    if (modal) return modal;
    const veil = (e) => {
      if (!e || !visible(e)) return false;
      const s = styleOf(e), a = alphaOf(s.backgroundColor);
      return /^(?:absolute|fixed)$/.test(s.position) && ((a > 0.03 && a < 1) || (!!s.backdropFilter && s.backdropFilter !== 'none'));
    };
    for (const d of deepAll('[role=dialog], dialog[open]')) {
      if (!visible(d) || !viewRect(d)) continue;
      for (let p = d, k = 0; p && k < 4 && p !== document.body; p = upOf(p), k++) if ((k && veil(p)) || veil(p.previousElementSibling)) return d;
    }
    return null;
  }
  // For a batch: the dialog in front now (null for none), what it offers, and whether the
  // next step's target is somewhere else. A step that names nothing (a key) is not elsewhere.
  function dialogGate(next = {}) {
    const d = dialogOver();
    if (!d) return null;
    const controls = [];
    for (const el of elements(d)) {
      const role = roleOf(el);
      if (el !== d && isInteractive(el, role) && role !== 'heading' && visible(el)) controls.push(el);
      if (controls.length >= 60) break;
    }
    const ref = next.ref != null ? String(next.ref).trim().replace(/^\[|\]$/g, '') : '';
    let outside = false;
    if (ref && isRef(ref)) { const el = byRef(ref); outside = !!el && !within(d, el); }
    else if (next.target || ref) { const want = labelKey(next.target || ref); outside = !controls.some((c) => labelKey(nameOf(c, roleOf(c)) || clean(c.textContent)).includes(want)); }
    else if (next.selector) { let el = null; try { el = document.querySelector(next.selector); } catch {} outside = !!el && !within(d, el); }
    const buttons = controls.slice(0, 6).map(describe);
    return { key: refOf(d, roleOf(d) || tag(d), nameOf(d, roleOf(d))), outside, desc: `${describe(d)}${buttons.length ? ` with ${buttons.join(', ')}` : ''}` };
  }
  // How to clear it, with refs, so the next call can do it without a read.
  function wayOut(c, force = false) {
    const esc = c.escape ? ' (or key Escape)' : '';
    if (c.frame) return 'It is a frame from another site, so its buttons have no refs: take a screenshot and click its close or reject button by x/y.';
    if (c.close) return `Close it first with ${describe(c.close)}${esc}, then try again.`;
    if (c.decline) return `Turn it down first with ${describe(c.decline)}${esc}, then try again.`;
    const push = force ? ' To click through it anyway, repeat with force:true.' : '';
    if (c.others.length) return `It has no close button. Its controls: ${c.others.map(describe).join(', ')}.${c.escape ? ' Key Escape may close it.' : ''} Deal with it first, then try again.${push}`;
    return `It has no controls${c.escape ? '; key Escape may close it' : ''}. If it is a loading or closing overlay, wait for it to go (wait with gone:true).${push}`;
  }
  const blockedText = (el, c, did) => `${describe(el)}${lastNote} is covered by ${describe(c.top)}, so nothing was ${did}. ${wayOut(c, did === 'clicked')}`;
  // A cover on its way out (a closing dialog's fade, a loading veil) is waited
  // for a moment before it is reported: true once the target is clear.
  const COVER_WAIT_MS = 600;
  async function uncover(t = {}, ms = COVER_WAIT_MS) {
    const end = performance.now() + ms;
    for (;;) {
      let a;
      try { a = aim(t); } catch { return false; }
      if (!a.block) return true;
      if (performance.now() >= end) return false;
      await new Promise((r) => setTimeout(r, 60));
    }
  }

  // ── Where a real click landed ──
  // The panel presses at a point. Between aiming and the press the page can
  // shift (an image loads, a banner slides in) or put something on top (a
  // tooltip the hover raised). point() listens for the press it is about to
  // cause, and the action's report says so when another element took it.
  let armed = null;
  function disarm() {
    const st = armed;
    armed = null;
    if (st) for (const w of st.wins) w.removeEventListener('pointerdown', st.on, true);
    return st;
  }
  function arm(el) {
    disarm();
    const st = { el, hit: null, wins: new Set([window, el.ownerDocument.defaultView].filter(Boolean)) };
    st.on = (e) => { st.hit = e.composedPath?.()[0] || e.target; for (const w of st.wins) w.removeEventListener('pointerdown', st.on, true); };
    for (const w of st.wins) w.addEventListener('pointerdown', st.on, true);
    armed = st;
  }
  const MISSED = ' — but the click landed on ';
  function missed() {
    const st = disarm();
    let hit = st?.hit;
    // A target re-rendered under the mouse is a new node with the same job: no verdict.
    if (!hit || !st.el.isConnected) return '';
    if (hit.nodeType !== 1) hit = hit.parentElement;
    if (!hit || hit.id === HOST_ID || within(st.el, hit) || within(hit, st.el)) return '';
    const lab = hit.closest?.('label');
    if (lab && (lab.control === st.el || within(lab, st.el))) return '';
    if (st.el.labels && [...st.el.labels].some((l) => within(l, hit))) return '';
    let ctl = hit;
    for (let e = hit, k = 0; e && e.nodeType === 1 && k < 6; e = e.parentElement || e.parentNode?.host, k++) if (isInteractive(e, roleOf(e))) { ctl = e; break; }
    const layer = layerOf(hit)?.el;
    return `${MISSED}${describe(ctl)}${layer && layer !== ctl && !within(layer, st.el) ? `, part of ${describe(layer)},` : ''} instead: it came between the aim and the press, and it took the click.`;
  }

  function isSvgSurface(el) {
    if (tag(el) !== 'svg' || el.getAttribute('aria-hidden') === 'true' || !visible(el)) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 100 && r.height >= 100;
  }
  function surfaceOf(el) {
    // Steps inside a drawing don't count: each block of a stack sits in the one above it.
    for (let e = el, k = 0; e && e.nodeType === 1 && k < 12; e = e.parentElement || e.parentNode?.host, k += e?.ownerSVGElement ? 0 : 1) {
      if (e.tagName === 'CANVAS' || e.getAttribute('role') === 'application' || e.hasAttribute('data-tuff-canvas')) return e;
      if (isSvgSurface(e)) return e;
    }
    return null;
  }
  function opaqueSurface(el) {
    const surface = surfaceOf(el);
    if (!surface) return null;
    if (tag(surface) === 'svg') return ROLES.has(roleOf(el)) ? null : surface;
    if (el.tagName === 'CANVAS' || el === surface) return surface;
    return isInteractive(el, roleOf(el)) ? null : surface;
  }
  function opaqueAt(x, y) {
    const hit = hitDeep(x, y).el;
    const snapped = snapAt(x, y);
    if (snapped && !opaqueSurface(snapped.el)) return null;
    return hit && surfaceOf(hit);
  }

  function surfaceTarget(t = {}) {
    if ((t.x == null) !== (t.y == null)) throw new Error('Both x and y are required to aim at a surface point.');
    if (t.x != null && !(+t.x >= 0 && +t.y >= 0 && +t.x <= innerWidth && +t.y <= innerHeight)) throw new Error(`Surface point (${t.x}, ${t.y}) is outside the viewport.`);
    let el = t.x != null ? hitDeep(+t.x, +t.y).el : resolve(t);
    let surface = el && surfaceOf(el);
    if (!surface && !['ref', 'target', 'selector'].some((k) => t[k] != null)) {
      const all = [...document.querySelectorAll('canvas,svg')].filter((e) => visible(e) && viewRect(e) && (tag(e) !== 'svg' || isSvgSurface(e)));
      all.sort((a, b) => { const x = rectOf(a), y = rectOf(b); return y.w * y.h - x.w * x.h; });
      surface = all[0] || null;
    }
    if (surface && !['canvas', 'svg'].includes(tag(surface))) {
      const nested = [...surface.querySelectorAll('canvas,svg')].filter((e) => visible(e) && viewRect(e) && (tag(e) !== 'svg' || isSvgSurface(e)));
      nested.sort((a, b) => { const x = rectOf(a), y = rectOf(b); return y.w * y.h - x.w * x.h; });
      surface = nested[0] || surface;
    }
    if (!surface || !viewRect(surface)) throw new Error('No visible canvas or SVG surface. Aim with its ref, selector, or an x/y point on it.');
    return surface;
  }
  function surfaceInfo(surface) {
    const r = rectOf(surface), kind = tag(surface) === 'svg' ? 'svg' : tag(surface) === 'canvas' ? 'canvas' : 'application';
    const vb = kind === 'svg' && surface.viewBox?.baseVal?.width ? surface.viewBox.baseVal : null;
    const intrinsic = { w: kind === 'canvas' ? surface.width : vb?.width || r.w, h: kind === 'canvas' ? surface.height : vb?.height || r.h };
    const out = {
      ref: refOf(surface, roleOf(surface) || kind, nameOf(surface)), kind, name: nameOf(surface),
      rect: { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.w.toFixed(2), h: +r.h.toFixed(2) }, intrinsic,
      scale: { x: +(r.w / intrinsic.w).toFixed(6), y: +(r.h / intrinsic.h).toFixed(6) },
      mapping: 'CSS viewport x = rect.x + surface_x * scale.x; y = rect.y + surface_y * scale.y',
    };
    if (kind === 'canvas') {
      try {
        const px = pixelRegion(surface);
        out.colors = pixelColors(px, 10).colors;
      } catch {}
      return out;
    }
    if (kind !== 'svg') return out;
    const cssOf = (el) => {
      const q = rectOf(el);
      return q.w > 0 || q.h > 0 ? { x: Math.round(q.x), y: Math.round(q.y), w: Math.round(q.w), h: Math.round(q.h), cx: Math.round(q.cx), cy: Math.round(q.cy) } : null;
    };
    const item = (el) => {
      let b = null;
      try { const q = el.getBBox(); b = { x: +q.x.toFixed(2), y: +q.y.toFixed(2), w: +q.width.toFixed(2), h: +q.height.toFixed(2) }; } catch {}
      const label = nameOf(el);
      return { ref: refOf(el, roleOf(el) || tag(el), label), kind: tag(el), label, box: b, css: cssOf(el) };
    };
    const groups = [];
    for (const g of surface.querySelectorAll('g')) {
      if (!shown(g)) continue;
      if (!g.querySelector('rect,polygon,ellipse,path') || !g.querySelector('text')) continue;
      if (g.querySelector('g text')) continue;
      const txt = clip(clean(g.textContent), 80);
      const css = cssOf(g);
      if (txt && css) groups.push({ ref: refOf(g, 'group', txt), text: txt, css });
      if (groups.length >= 60) break;
    }
    if (groups.length) out.groups = groups;
    const shapes = [...surface.querySelectorAll('rect,circle,ellipse,path,line,polyline,polygon')];
    out.texts = [...surface.querySelectorAll('text')].filter(visible).slice(0, 60).map((el) => ({ ...item(el), text: clip(clean(el.textContent), 120) }));
    out.shapes = shapes.filter(shown).slice(0, 80).map(item);
    out.paths = shapes.filter((el) => ['path', 'line', 'polyline', 'polygon'].includes(tag(el))).slice(0, 80).map((el) => {
      const p = { ...item(el), d: clip(el.getAttribute('d') || el.getAttribute('points') || '', 300) };
      for (const k of ['x1', 'y1', 'x2', 'y2']) { const v = el.getAttribute(k); if (v != null) p[k] = v; }
      return p;
    });
    out.truncated = shapes.length > 80;
    return out;
  }
  function pixelRegion(surface, region = {}) {
    const W = surface.width, H = surface.height;
    if (Array.isArray(region)) {
      if (region.length !== 4) throw new Error('region array must be [x, y, w, h].');
      region = { x: region[0], y: region[1], w: region[2], h: region[3] };
    }
    region ||= {};
    const r = { x: region.x == null ? 0 : +region.x, y: region.y == null ? 0 : +region.y,
      w: region.w == null ? W : +region.w, h: region.h == null ? H : +region.h };
    if (![r.x, r.y, r.w, r.h].every(Number.isFinite) || r.x < 0 || r.y < 0 || r.w < 1 || r.h < 1 || r.x + r.w > W || r.y + r.h > H) throw new Error(`Region must fit inside the ${W}×${H} surface.`);
    for (const k of ['x', 'y', 'w', 'h']) r[k] = Math.round(r[k]);
    if (r.w * r.h > 2000000) throw new Error('Pixel region is too large; inspect a smaller region (maximum 2,000,000 pixels).');
    let data;
    try { data = surface.getContext('2d').getImageData(r.x, r.y, r.w, r.h).data; }
    catch { throw new Error('This canvas is not pixel-readable (possibly cross-origin-tainted). Use a screenshot instead.'); }
    return { ...r, data };
  }
  function pixelColors(r, limit = 12) {
    const counts = new Map(), d = r.data;
    const stride = Math.max(1, Math.floor(Math.sqrt(r.w * r.h / 100000)));
    let samples = 0;
    for (let y = 0; y < r.h; y += stride) for (let x = 0; x < r.w; x += stride) {
      const i = (y * r.w + x) * 4, key = `${d[i]},${d[i + 1]},${d[i + 2]}`;
      counts.set(key, (counts.get(key) || 0) + 1); samples++;
    }
    return { colors: [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([rgb, count]) => ({ rgb: rgb.split(',').map(Number), count })), samples, stride };
  }
  function colorArg(v) {
    if (v == null) return null;
    if (!Array.isArray(v) || v.length !== 3 || !v.every((x) => Number.isInteger(x) && x >= 0 && x <= 255)) throw new Error('color must be [r,g,b] with integer channels from 0 to 255.');
    return v;
  }
  function classifyComponent(w, h, fillRatio, rOverSqrtA, radialRatio, peaks) {
    if (Math.min(w, h) <= 4 && Math.max(w, h) / Math.max(1, Math.min(w, h)) >= 3) return 'line';
    const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h));
    if (radialRatio >= 0.84 && rOverSqrtA <= 0.63 && aspect <= 1.25) return 'circle';
    if (aspect > 2.0 && fillRatio >= 0.72) return 'rectangle';
    // Two touching/overlapping shapes put the centroid near the pinch (very low radialRatio) with <= 3 peaks.
    if (radialRatio < 0.25 && peaks <= 3 && rOverSqrtA >= 0.88) return 'compound';
    if (peaks >= 5 && radialRatio >= 0.22 && radialRatio < 0.58) return 'star';
    if (peaks === 3 || (rOverSqrtA >= 0.79 && rOverSqrtA <= 0.94 && radialRatio >= 0.40 && radialRatio <= 0.59)) return 'triangle';
    if (peaks === 4 || (rOverSqrtA >= 0.64 && rOverSqrtA <= 0.78 && radialRatio >= 0.60 && radialRatio <= 0.84)) {
      return aspect > 1.35 && fillRatio >= 0.78 ? 'rectangle' : 'square';
    }
    if (radialRatio >= 0.82 && rOverSqrtA <= 0.64) return 'circle';
    return 'polygon';
  }
  function parseSurfaceRegion(intrinsic, region) {
    if (region == null) return null;
    if (Array.isArray(region)) {
      if (region.length !== 4) throw new Error('region array must be [x, y, w, h].');
      region = { x: region[0], y: region[1], w: region[2], h: region[3] };
    }
    const r = { x: +region.x, y: +region.y, w: +region.w, h: +region.h };
    if (![r.x, r.y, r.w, r.h].every(Number.isFinite) || r.x < 0 || r.y < 0 || r.w < 1 || r.h < 1 || r.x + r.w > intrinsic.w || r.y + r.h > intrinsic.h) {
      throw new Error(`Region must fit inside the ${intrinsic.w}×${intrinsic.h} surface.`);
    }
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
  }
  function surfaceInspect(t = {}) {
    const surface = surfaceTarget(t), info = surfaceInfo(surface);
    const inferred = !t.operation && (t.color != null || t.min_area != null) && info.kind === 'canvas' ? 'components' : 'info';
    const operation = t.operation || inferred;
    if (!['info', 'colors', 'components', 'scan'].includes(operation)) throw new Error('operation must be info, colors, components or scan.');
    if (operation === 'info') {
      const reg = t.region != null ? parseSurfaceRegion(info.intrinsic, t.region) : null;
      return reg ? { ...info, region: reg } : info;
    }
    if (info.kind !== 'canvas') throw new Error('Pixel operations require a canvas; SVG info already exposes shapes and paths.');
    const r = pixelRegion(surface, t.region);
    if (operation === 'colors') {
      const limit = t.limit == null ? 12 : +t.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 24) throw new Error('limit must be an integer from 1 to 24.');
      return { ...info, region: { x: r.x, y: r.y, w: r.w, h: r.h }, ...pixelColors(r, limit) };
    }
    const selected = colorArg(t.color), rawTolerance = t.tolerance == null ? 12 : +t.tolerance;
    if (!Number.isFinite(rawTolerance)) throw new Error('tolerance must be a number from 0 to 255.');
    const tolerance = Math.max(0, Math.min(255, rawTolerance));
    const background = selected || pixelColors(r, 1).colors[0]?.rgb || [0, 0, 0];
    const target = (i) => {
      const delta = Math.max(Math.abs(r.data[i] - background[0]), Math.abs(r.data[i + 1] - background[1]), Math.abs(r.data[i + 2] - background[2]));
      return selected ? delta <= tolerance : delta > tolerance;
    };
    const common = { ...info, region: { x: r.x, y: r.y, w: r.w, h: r.h }, target: selected ? { color: selected, tolerance } : { not_background: background, tolerance } };
    if (operation === 'scan') {
      const cols = new Uint32Array(r.w), rows = new Uint32Array(r.h);
      for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (target((y * r.w + x) * 4)) { cols[x]++; rows[y]++; }
      const min = Math.max(1, +t.min_count || 1);
      const runs = (a) => {
        const out = [];
        for (let i = 0; i < a.length;) {
          if (a[i] < min) { i++; continue; }
          const start = i; let peak = 0, total = 0;
          while (i < a.length && a[i] >= min) { peak = Math.max(peak, a[i]); total += a[i++]; }
          out.push({ start, end: i - 1, peak, total });
        }
        return out.slice(0, 100);
      };
      return { ...common, columns: runs(cols), rows: runs(rows) };
    }
    const n = r.w * r.h, mask = new Uint8Array(n), queue = new Int32Array(n), components = [];
    for (let i = 0; i < n; i++) mask[i] = target(i * 4) ? 1 : 0;
    const minArea = Math.max(1, +t.min_area || 16);
    const BINS = 36, binMax = new Float32Array(BINS), border = [];
    for (let start = 0; start < n; start++) {
      if (mask[start] !== 1) continue;
      let head = 0, tail = 0, area = 0, sumX = 0, sumY = 0, sumR = 0, sumG = 0, sumB = 0, intN = 0, intR = 0, intG = 0, intB = 0, minX = r.w, minY = r.h, maxX = 0, maxY = 0;
      border.length = 0;
      queue[tail++] = start; mask[start] = 2;
      while (head < tail) {
        const p = queue[head++], x = p % r.w, y = Math.floor(p / r.w), pi = p * 4;
        area++; sumX += x; sumY += y; sumR += r.data[pi]; sumG += r.data[pi + 1]; sumB += r.data[pi + 2];
        if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y;
        let edge = x === 0 || y === 0 || x + 1 === r.w || y + 1 === r.h;
        for (const q of [x ? p - 1 : -1, x + 1 < r.w ? p + 1 : -1, y ? p - r.w : -1, y + 1 < r.h ? p + r.w : -1]) {
          if (q < 0) continue;
          if (mask[q] === 1) { mask[q] = 2; queue[tail++] = q; }
          else if (mask[q] === 0) edge = true;
        }
        if (edge) border.push(p);
        else { intN++; intR += r.data[pi]; intG += r.data[pi + 1]; intB += r.data[pi + 2]; }
      }
      if (area < minArea) continue;
      const w = maxX - minX + 1, h = maxY - minY + 1;
      const cx = sumX / area, cy = sumY / area;
      let rMax = 0, rMin = Infinity;
      binMax.fill(0);
      for (let k = 0; k < border.length; k++) {
        const bp = border[k], bx = bp % r.w, by = Math.floor(bp / r.w);
        const dx = bx - cx, dy = by - cy, d = Math.hypot(dx, dy);
        if (d > rMax) rMax = d;
        if (d < rMin) rMin = d;
        const bin = ((Math.floor(((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI)) * BINS) % BINS) + BINS) % BINS;
        if (d > binMax[bin]) binMax[bin] = d;
      }
      if (!Number.isFinite(rMin)) rMin = 0;
      // Count distinct angular radius peaks (smoothed 3-bin window) for robust corner/star counting.
      let peaks = 0;
      const sm = new Float32Array(BINS);
      for (let b = 0; b < BINS; b++) {
        const a0 = binMax[(b + BINS - 1) % BINS], a1 = binMax[b], a2 = binMax[(b + 1) % BINS];
        sm[b] = (a0 + a1 * 2 + a2) / 4;
      }
      const thresh = rMax * 0.78;
      for (let b = 0; b < BINS; b++) {
        const prev = sm[(b + BINS - 1) % BINS], cur = sm[b], next = sm[(b + 1) % BINS];
        if (cur >= thresh && cur >= prev && cur > next) peaks++;
      }
      const fillRatio = +(area / (w * h)).toFixed(3);
      const rOverSqrtA = +(rMax / Math.sqrt(area)).toFixed(3);
      const radialRatio = rMax > 0 ? +(rMin / rMax).toFixed(3) : 0;
      const shape = classifyComponent(w, h, fillRatio, rOverSqrtA, radialRatio, peaks);
      // Use interior (non-border) pixels so anti-aliased dark borders don't shift thin-shape colors.
      let rgb = intN > 0
        ? [Math.round(intR / intN), Math.round(intG / intN), Math.round(intB / intN)]
        : [Math.round(sumR / area), Math.round(sumG / area), Math.round(sumB / area)];
      if (!selected && info.colors?.length) {
        let best = null, bestD = 32;
        for (const c of info.colors) {
          const d = Math.max(Math.abs(rgb[0] - c.rgb[0]), Math.abs(rgb[1] - c.rgb[1]), Math.abs(rgb[2] - c.rgb[2]));
          if (d < bestD) { bestD = d; best = c.rgb; }
        }
        if (best) rgb = best;
      }
      const sx = r.x + cx, sy = r.y + cy;
      components.push({
        area, shape, ...(selected ? {} : { rgb }),
        box: { x: r.x + minX, y: r.y + minY, w, h },
        center: { x: Math.round(sx), y: Math.round(sy) },
        css: { x: Math.round(info.rect.x + sx * info.scale.x), y: Math.round(info.rect.y + sy * info.scale.y) },
        fill_ratio: fillRatio, r_over_sqrt_area: rOverSqrtA, radial_ratio: radialRatio, peaks,
      });
    }
    components.sort((a, b) => b.area - a.area);
    const shapeCounts = {};
    const byColorMap = new Map();
    for (const c of components) {
      shapeCounts[c.shape] = (shapeCounts[c.shape] || 0) + 1;
      if (!selected && c.rgb) {
        const key = c.rgb.join(',');
        let row = byColorMap.get(key);
        if (!row) { row = { rgb: c.rgb, count: 0, shapes: {} }; byColorMap.set(key, row); }
        row.count++;
        row.shapes[c.shape] = (row.shapes[c.shape] || 0) + 1;
      }
    }
    const byColor = !selected ? [...byColorMap.values()].sort((a, b) => b.count - a.count) : null;
    const compounds = components.filter((c) => c.shape === 'compound');
    const note = compounds.length
      ? `${compounds.length} component${compounds.length === 1 ? ' is' : 's are'} "compound" (likely touching/overlapping shapes, not a single star). Inspect ${compounds.slice(0, 3).map((c) => `region:[${c.box.x},${c.box.y},${c.box.w},${c.box.h}]`).join(', ')} with surface_inspect(..., view:"full") to see them zoomed in.`
      : undefined;
    const { colors: _palette, ...metaNoColors } = common;
    return {
      count: components.length, shape_counts: shapeCounts, ...(byColor ? { by_color: byColor } : {}), ...(note ? { note } : {}),
      ...metaNoColors, ...(selected ? {} : { colors: _palette }), truncated: components.length > 60, components: components.slice(0, 60),
    };
  }

  // The control a viewport point means: the interactive element under it, or one
  // within a few pixels when the point lands on padding, a gap or an icon's edge.
  // Text, editors and canvases keep the exact point (caret placement, drawings).
  // exact: the point was measured on a screenshot (space:"image"), so it is
  // never moved onto a nearby control. Nor is a point on an SVG drawing or a
  // large image (a map tile), where the nearest control is usually a zoom
  // button or a pin, not what was aimed at.
  function snapAt(x, y, exact = false) {
    const h = hitDeep(x, y);
    if (!h.el) return null;
    for (let e = h.el, k = 0; e && e.nodeType === 1 && k < 8; e = e.parentElement || e.parentNode?.host, k++) {
      if (isInteractive(e, roleOf(e))) return { el: e, x, y, lx: h.lx, ly: h.ly, snapped: 0 };
    }
    if (exact || h.el.tagName === 'CANVAS' || surfaceOf(h.el) || h.el.isContentEditable || clean(ownText(h.el)).length > 1) return null;
    if (h.el.ownerSVGElement || h.el.tagName === 'svg') return null;
    if (h.el.tagName === 'IMG') { const r = h.el.getBoundingClientRect(); if (r.width >= 128 && r.height >= 128) return null; }
    let best = null, bd = 25;
    for (const el of elements(document.body || document.documentElement)) {
      const role = roleOf(el);
      if (!isInteractive(el, role)) continue;
      const r = viewRect(el);
      if (!r) continue;
      const d = Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h));
      if (d < bd && visible(el)) { best = { el, r }; bd = d; }
    }
    if (!best) return null;
    const p = clickPoint(best.el, best.r);
    const own = inDoc(best.r, p.x, p.y);
    return { el: best.el, x: p.x, y: p.y, lx: own.x, ly: own.y, snapped: Math.round(bd) };
  }

  // Click target + top-level and local (frame) coords for a ref/label/selector or a viewport x/y.
  function aim(t) {
    const el = resolve(t);
    const shut = el && shutText(el, 'clicked');
    if (shut) throw new Error(shut);
    // Explicit coordinates win over an opaque surface ref (e.g. clicking x/y on a canvas/SVG
    // while also passing its ref would otherwise click the surface center).
    const onSurface = el && t.x != null && t.y != null && opaqueSurface(el);
    if (onSurface) {
      // The point must be on the surface the ref names: anything else is a
      // mixed-up coordinate (or a 0,0 filler), so refuse before any input.
      const r = rectOf(el), x = +t.x, y = +t.y;
      if (r && !(x >= r.x - 1 && y >= r.y - 1 && x <= r.x + r.w + 1 && y <= r.y + r.h + 1)) {
        throw new Error(`(${x}, ${y}) is outside ${describe(el)} at (${Math.round(r.x)}, ${Math.round(r.y)}) ${Math.round(r.w)}×${Math.round(r.h)}; no input was sent. Pass x/y inside it, or drop the ref.`);
      }
    }
    if (el && !onSurface) {
      // inert: the page has switched this part off (the page behind a dialog). A
      // user's click never reaches it; a scripted one would act behind the dialog.
      if (inertOf(el)) throw new Error(`${describe(el)}${lastNote} is inert: the page has switched this part off (usually while a dialog is open), so it cannot be used. Work in the dialog, or close it first.`);
      let r = focusTarget(el);
      let p = clickPoint(el, r);
      if (p.cover) {
        // Under a sticky header, footer or banner: centered, it may be in the clear.
        el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        r = viewRect(el) || rectOf(el);
        p = clickPoint(el, r);
        fx.cursor(p.x, p.y);
      }
      // Named by the layer it belongs to (the banner, not a paragraph inside it), with the button that closes it.
      const c = p.cover && p.cover.id !== HOST_ID ? coverOf(p.cover, el) : null;
      const note = lastNote;
      const cover = c ? ` (warning: covered by ${describe(c.top)}${c.close ? `; ${describe(c.close)} closes it` : ''})` : '';
      const popup = c ? popupOf(p.cover) : null;
      // block: the text of the refusal, when a real click could not reach it.
      const block = c?.blocks && !popup ? blockedText(el, c, 'clicked') : '';
      lastNote = note;
      const own = inDoc(r, p.x, p.y);
      return { el, x: p.x, y: p.y, lx: own.x, ly: own.y, covered: !!cover, row: rowOf(el), popup: popup ? describe(popup) : '', block,
        way: popup && c && (c.close || c.decline) ? ` ${wayOut(c)}` : '', desc: describe(el) + note + cover, coordinate: false };
    }
    if (t.x == null || t.y == null) throw new Error('needs ref, target (visible label), selector, or x/y');
    const x = +t.x, y = +t.y;
    if (!(x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight)) throw new Error(`(${x}, ${y}) is outside the ${innerWidth}×${innerHeight} viewport`);
    // Its menu puts a login or card in without the user having been asked.
    if (!t.hover && /^com-1password-/i.test(hitDeep(x, y).el?.tagName || '')) throw new Error('That is 1Password\'s own menu, which is for the user. Nothing was clicked. fill_saved puts in their card and address and sign_in a login, if you have them; if not, request_help. Escape closes the menu.');
    const s = snapAt(x, y, !!t.exact);
    fx.cursor(s?.x ?? x, s?.y ?? y);
    if (s) return { el: s.el, x: s.x, y: s.y, lx: s.lx, ly: s.ly, desc: s.snapped ? `${describe(s.el)} (snapped ${s.snapped}px from (${x}, ${y}))` : `${describe(s.el)} at (${x}, ${y})`, coordinate: true };
    const h = hitDeep(x, y);
    if (!h.el) throw new Error(`Nothing at (${x}, ${y})`);
    return { el: h.el, x, y, lx: h.lx, ly: h.ly, desc: `(${x}, ${y}) on ${describe(h.el)}`, coordinate: true };
  }

  const MODS = (s) => {
    const m = String(s || '').toLowerCase();
    return { shiftKey: /shift/.test(m), ctrlKey: /ctrl|control/.test(m), altKey: /alt|option/.test(m), metaKey: /meta|cmd|command/.test(m) };
  };

  function mouse(target, type, x, y, extra = {}) {
    const view = target.ownerDocument.defaultView;
    const init = { bubbles: true, cancelable: true, composed: true, view, clientX: x, clientY: y, button: 0, buttons: type.endsWith('down') ? 1 : 0, ...extra };
    const E = type.startsWith('pointer') ? view.PointerEvent : view.MouseEvent;
    return target.dispatchEvent(new E(type, type.startsWith('pointer') ? { pointerId: 1, pointerType: 'mouse', isPrimary: true, ...init } : init));
  }

  // A native <select> opens a popup that clicks and keys can't reach.
  const selectHint = (el) => (tag(el) === 'select' ? '\nThis is a native <select>: use select_option (or type) with the option text instead of clicking.' : '');

  // An open list or menu over the target: Escape closes it (a click would land on
  // the list, or on the hidden element through it). Still covered: an error.
  async function clearPopup(t, a) {
    if (!a.popup) return a;
    press(deepActive() || document.body, TuffKeys.parse('Escape')[0]);
    await settle(60, 400);
    const b = aim(t);
    if (b.popup) throw new Error(`${b.desc}: an open list or menu (${b.popup}) covers it and Escape did not close it. ${b.way ? `Nothing was clicked.${b.way}` : 'Pick an option in it or close it first.'}`);
    return { ...b, desc: `${b.desc} (closed an open list that covered it)` };
  }

  function surfaceAt(t = {}) {
    const x = +t.x, y = +t.y;
    if (!(x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight)) throw new Error(`(${x}, ${y}) is outside the ${innerWidth}×${innerHeight} viewport`);
    return !!opaqueAt(x, y);
  }

  // The same for exactly this point, not for a control close by that a click would snap to.
  function onDrawing({ x, y } = {}) {
    const on = surfaceOf(hitDeep(+x, +y).el);
    return !!on && /^(svg|canvas)$/.test(tag(on));
  }

  function burstPoints({ points = [] } = {}) {
    const out = points.map((p, i) => {
      const x = +p.x, y = +p.y;
      if (!(x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight)) throw new Error(`Point ${i + 1} (${x}, ${y}) is outside the ${innerWidth}×${innerHeight} viewport; no input was sent.`);
      const surface = opaqueAt(x, y);
      if (!surface) {
        const hit = snapAt(x, y)?.el || hitDeep(x, y).el;
        const on = hit && isInteractive(hit, roleOf(hit)) ? ` — it lands on ${describe(hit)}; click it by ref instead` : '';
        throw new Error(`Point ${i + 1} (${x}, ${y}) is not on an opaque canvas/application surface${on}. Use separate element actions; no input was sent.`);
      }
      return { x, y, ...(p.clicks != null ? { clicks: p.clicks } : {}), surface: true, desc: `(${x}, ${y}) on ${describe(surface)}` };
    });
    begin();
    return out;
  }

  async function clickBurst(t = {}) {
    const points = t.validated ? t.points : burstPoints(t);
    if (t.validated && !watch) begin();
    const texts = [];
    for (const p of points) texts.push(await click({ ...p, clicks: p.clicks ?? t.clicks, modifiers: t.modifiers, defer: true }));
    const settleMs = await paintSettle(t.settle_ms, true);
    const diff = changes(true);
    return { points, texts, diff, settleMs };
  }
  async function clickRepeat(t = {}) {
    const repeat = +t.repeat;
    if (!Number.isInteger(repeat) || repeat < 2 || repeat > 20) throw new Error('repeat must be an integer from 2 to 20.');
    const first = aim(t), surface = opaqueSurface(first.el);
    if (surface) throw new Error('repeat is only for ordinary DOM controls; use separate measured actions on a visual surface.');
    const ref = refOf(first.el, roleOf(first.el) || tag(first.el), nameOf(first.el));
    const q0 = performance.now();
    for (let i = 0; i < repeat; i++) {
      try { await click({ ref, modifiers: t.modifiers, defer: true }); }
      catch (e) { throw new Error(`Repeated click stopped after ${i} of ${repeat} completed; no completed click was retried. ${e.message}`); }
    }
    const diff = await finish();
    return { text: `Clicked ${first.desc} ${repeat} times` + diff, surface: false, settleMs: Math.round(performance.now() - q0) };
  }
  function dragBurstPoints(t = {}) {
    let root = null;
    const paths = t.paths.map((p, i) => {
      const { from, to } = dragEnds(p), surface = opaqueSurface(from.el), end = hitDeep(to.x, to.y).el;
      if (!surface || surfaceOf(end) !== surface) throw new Error(`The paths are not all on one drawing surface (canvas or SVG): path ${i + 1} isn't. No input was sent.`);
      if (root && root !== surface) throw new Error(`The paths are not all on one drawing surface (canvas or SVG): path ${i + 1} is on another. No input was sent.`);
      root ||= surface;
      dragged = null; unwire();
      return { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
    });
    return paths;
  }
  async function dragBurst(t = {}) {
    if (!t.validated) dragBurstPoints(t);
    const texts = [];
    for (const p of t.paths) {
      // Aimed again for each drag: the one before may have drawn its ends anew.
      try { texts.push((await drag({ ...p, report: true, deferSurface: true, hold: t.hold, modifiers: t.modifiers })).text); }
      catch (e) { throw new Error(`Drag burst stopped after ${texts.length} of ${t.paths.length} completed; the current path may have received input and was not retried. ${e.message}${texts.length ? `\nDone before it (not undone):\n${texts.join('\n')}` : ''}`); }
    }
    return { texts, settleMs: await paintSettle(t.settle_ms) };
  }
  function reorderPlan({ order = [] } = {}) {
    if (!Array.isArray(order) || order.length < 2 || order.length > 20) throw new Error('reorder needs 2–20 element refs in the desired final order.');
    const given = order.map((r) => byRef(String(r).replace(/^\[|\]$/g, '')));
    if (given.some((el) => !el) || new Set(given).size !== given.length) throw new Error('Every desired-order ref must be a unique, current list item; read_page before reordering.');
    // The refs may be the items' drag handles: the items are what holds them in their common parent.
    let parent = given[0].parentElement;
    while (parent && !given.every((el) => el !== parent && parent.contains(el))) parent = parent.parentElement;
    const els = given.map((el) => itemOf(el, parent));
    if (!parent || new Set(els).size !== els.length) throw new Error('The refs must be the items of one list, one ref for each; no input was sent.');
    const siblings = [...parent.children].filter(visible);
    if (siblings.length !== els.length || siblings.some((el) => !els.includes(el))) {
      const missing = siblings.filter((el) => !els.includes(el)).slice(0, 8).map((el) => describe(el));
      throw new Error(`The desired order must include every visible direct child exactly once; no input was sent.${missing.length ? ` Left out: ${missing.join(', ')}.` : ''}`);
    }
    for (const el of els) refOf(el, roleOf(el) || tag(el), nameOf(el));
    const current = [...siblings], operations = [];
    for (let i = 0; i < els.length; i++) {
      if (current[i] === els[i]) continue;
      const at = current.indexOf(els[i]);
      if (at < 0) throw new Error(`Cannot plan position ${i + 1}; no input was sent.`);
      operations.push({ ref: refOf(given[i], roleOf(given[i]) || tag(given[i]), nameOf(given[i])), to_ref: refOf(current[i]), to_position: 'top' });
      current.splice(at, 1); current.splice(i, 0, els[i]);
    }
    return { operations, before: listOrder(parent), first_ref: refOf(els[0]), parent_ref: refOf(parent) };
  }
  // The part of a list (a child of `parent`) that holds an element.
  function itemOf(el, parent) {
    while (el && el.parentElement !== parent) el = el.parentElement;
    return el;
  }
  // The list as it is now, and whether that is the order asked for.
  function reorderStatus(ref, order = []) {
    const el = byRef(ref);
    if (!el) return '\nCurrent list order unavailable; read_page to verify.';
    const parent = el.parentElement, now = [...parent.children].filter(visible);
    const want = order.map((r) => itemOf(byRef(String(r).replace(/^\[|\]$/g, '')), parent));
    const said = !want.length || want.some((e) => !e) ? '' : want.length === now.length && want.every((e, i) => e === now[i]) ? '\nThe list is in the order asked for.' : '\nThe list is NOT in the order asked for.';
    return said + listOrder(parent);
  }

  // In single-tab mode, keep links/forms that target a new tab inside this tab
  // so clicking them never steals the user's focus from another tab.
  function keepInTab(el) {
    const host = el?.closest?.('a[target], area[target], form[target]') || (el?.form?.getAttribute?.('target') ? el.form : null);
    if (!host) return;
    const prev = host.getAttribute('target');
    if (!prev || /^_(self|parent|top)$/i.test(prev.trim())) return;
    host.setAttribute('target', '_self');
    setTimeout(() => { try { if (host.isConnected && host.getAttribute('target') === '_self') host.setAttribute('target', prev); } catch {} }, 800);
  }

  const isDisabled = (el) => !!(el && (el.disabled || el.getAttribute?.('aria-disabled') === 'true' || el.matches?.(':disabled') || (el.tagName?.includes('-') && el.hasAttribute('disabled'))));

  // Where a press puts focus: the nearest thing that can take it (the whole
  // editor for a spot inside one), or nothing.
  function pressFocus(target) {
    for (let e = target; e && e.nodeType === 1; e = e.parentElement || e.parentNode?.host) {
      if (e.isContentEditable) { while (e.parentElement?.isContentEditable) e = e.parentElement; return e; }
      if (!e.disabled && (e.tabIndex >= 0 || e.hasAttribute('tabindex'))) return e;
    }
    return null;
  }
  // A press, as the browser runs it. A cancelled pointerdown stops the mouse
  // events that would follow; a cancelled pointerdown or mousedown stops the focus
  // change (how a toolbar button keeps the caret in its editor, and a list option
  // keeps its input from closing the list on blur). Otherwise focus goes to
  // whatever under the pointer can take it, and whatever had it loses it.
  // Returns whether the mouse events are still due.
  function pressDown(target, x, y, init, detail) {
    const doc = target.ownerDocument;
    const focused = () => { let a = doc.activeElement; for (let n; a && (n = shadowOf(a)?.activeElement);) a = n; return a; };
    const had = focused();
    const pointer = mouse(target, 'pointerdown', x, y, init);
    const down = pointer && mouse(target, 'mousedown', x, y, { detail, ...init });
    // Only if the page's own handlers left focus where it was.
    if (down && focused() === had) {
      const f = pressFocus(target);
      if (f && f !== had) f.focus({ preventScroll: true });
      // Nothing there takes focus: the field that had it loses it, which is what
      // commits an edit or closes a list on blur. (Focus held by a frame is left alone.)
      if ((!f || focused() !== f) && focused() === had && had && had !== doc.body && had !== doc.documentElement && had.tagName !== 'IFRAME' && had.tagName !== 'FRAME') had.blur();
    }
    return pointer;
  }
  const HOLD_MAX_MS = 3000;

  // Synthetic click: the event sequence a mouse makes, dispatched on the element.
  // button:"right" is always made here, in both modes: a real right-click that
  // the page does not handle opens the browser's own menu, which nothing here
  // can see or close. hold: ms between press and release (press-and-hold).
  async function click(t = {}) {
    let a = await clearPopup(t, aim(t));
    // Under a dialog or an overlay: nothing is clicked through it unless asked (force).
    if (a.block && !t.force) {
      if (!await uncover(t)) throw new Error(a.block);
      a = aim(t);
      if (a.block) throw new Error(a.block);
    }
    if (t.x == null && isDisabled(a.el)) a = await enabledAgain(t, a);
    if (!t.defer) begin();
    let { el } = a;
    if (t.singleTab) keepInTab(el);
    const doc = el.ownerDocument;
    let target = el;
    // The element a real click at this point would land on: through shadow roots,
    // where a component's own listener sits on a button the host only wraps.
    const top = hitDeep(a.x, a.y).el;
    if (top && top !== el && within(el, top)) target = top;
    fx.ripple(a.x, a.y);
    const right = t.button === 'right';
    const n = right ? 1 : Math.max(1, Math.min(3, +t.clicks || (t.double ? 2 : 1)));
    const mods = MODS(t.modifiers);
    const hold = Math.max(0, Math.min(+t.hold || 0, HOLD_MAX_MS));
    const down = right ? { button: 2, buttons: 2, ...mods } : mods;
    const up = right ? { button: 2, ...mods } : mods;
    let handled = false;
    for (let i = 0; i < n; i++) {
      mouse(target, 'pointerover', a.lx, a.ly, mods); mouse(target, 'mouseover', a.lx, a.ly, mods);
      const mouseDue = pressDown(target, a.lx, a.ly, down, i + 1);
      // On macOS and Linux the menu opens on the press; a page that shows its own cancels this.
      if (right) handled = !mouse(target, 'contextmenu', a.lx, a.ly, up);
      if (hold) await new Promise((r) => setTimeout(r, hold));
      mouse(target, 'pointerup', a.lx, a.ly, up);
      if (mouseDue) mouse(target, 'mouseup', a.lx, a.ly, { detail: i + 1, ...up });
      if (!right) mouse(target, 'click', a.lx, a.ly, { detail: i + 1, ...mods });
    }
    if (n >= 2) mouse(target, 'dblclick', a.lx, a.ly, { detail: 2, ...mods });
    const text = (right ? `Right-clicked ${a.desc}${handled ? '' : ' — the page did not handle it: there is no menu of its own here (the browser\'s own menu is out of reach)'}`
      : `${hold ? `Pressed and held (${hold} ms)` : 'Clicked'} ${a.desc}${a.row || ''}${a.covered ? ' — sent the click to the element itself' : ''}${selectHint(el)}`);
    if (t.defer) return text;
    if (a.coordinate && opaqueSurface(el)) {
      const settleMs = await paintSettle(t.settle_ms, true);
      const diff = changes(true);
      return t.report ? { text: text + diff, surface: true, settleMs, coordinate: true, x: a.x, y: a.y } : text + diff;
    }
    const q0 = performance.now(), changed = await finish();
    return t.report ? { text: text + changed, surface: false, settleMs: Math.round(performance.now() - q0), coordinate: !!a.coordinate, x: a.x, y: a.y } : text + changed;
  }

  // A button that is busy right now ("Saving", "Loading…") is waited on for a moment
  // before a click is refused: Docs' Share dialog turns Done into a disabled
  // "Saving" for about a second after a change, and a run lost a round on it.
  const BUSY_LABEL = /\b(?:saving|loading|updating|processing|sending|submitting|uploading|working|please wait)\b|…\W*$/i;
  const BUSY_ENABLE_MS = 2500;
  async function untilEnabled(t = {}) {
    if (t.x != null || t.y != null) return 0;
    const started = performance.now();
    let a;
    try { a = aim(t); } catch { return 0; }
    if (!isDisabled(a.el) || !BUSY_LABEL.test(a.desc)) return 0;
    while (performance.now() - started < BUSY_ENABLE_MS) {
      await new Promise((r) => setTimeout(r, 100));
      try { a = aim(t); } catch { return 0; }
      if (!isDisabled(a.el)) return Math.round(performance.now() - started);
    }
    return 0;
  }
  // The target once it is enabled again, or the refusal.
  async function enabledAgain(t, a) {
    const waited = await untilEnabled(t);
    if (!waited) throw new Error(`${a.desc} is disabled and cannot be clicked.`);
    const b = aim(t);
    b.desc += ` (after ${waited} ms: it was busy and disabled)`;
    return b;
  }

  // Coordinates for trusted (CDP) input; the panel dispatches the real events.
  async function point(t = {}) {
    lastMove = null;
    let a = aim(t);
    if (!t.hover && !a.coordinate && isDisabled(a.el)) a = await enabledAgain(t, a);
    if (t.singleTab && !t.hover) keepInTab(a.el);
    registerShadowAncestors(a.el);
    // The click tool (arm) refuses a press with an open list or an overlay in the
    // way, or aims again: no change report follows, so nothing is watched. (A
    // press on a drawing surface ends its watch in paintSettle.)
    if (t.arm && !t.hover && (a.popup || (a.block && !t.force))) endWatch();
    else begin();
    if (!t.hover) fx.ripple(a.x, a.y);
    const r = roleOf(a.el);
    const menuTrigger = !!(r?.startsWith('menuitem') || a.el.hasAttribute('aria-haspopup') || a.el.getAttribute('aria-expanded') === 'false' || /[›▸►▶▾▼]\s*$/.test(nameOf(a.el, r)));
    // arm: the panel is about to press here for real, and wants to know where it lands.
    if (t.arm && !t.hover && !a.covered && !a.popup && !a.coordinate) arm(a.el);
    return { x: a.x, y: a.y, desc: a.desc + (a.row || '') + selectHint(a.el), covered: a.covered, popup: a.popup, block: t.force ? '' : a.block || '', way: a.way || '',
      coordinate: !!a.coordinate, surface: !!opaqueSurface(a.el), menuTrigger,
      ...(t.hover ? { title: titleTip(a.el) } : {}) };
  }
  // The browser's own tooltip (a title attribute) is never in the page, so a
  // hover cannot find it there: hand its text over with the hover.
  function titleTip(el) {
    for (let e = el, k = 0; e && e.nodeType === 1 && k < 3; e = e.parentElement || e.parentNode?.host, k++) {
      const tip = clean(e.getAttribute('title') || '');
      if (tip) return tip === nameOf(el, roleOf(el)) ? '' : `\nTooltip (title): “${clip(tip, 300)}”`;
    }
    return '';
  }

  // ── Drag ──
  let dragged = null;

  // What a drag drew. A drag inside an SVG drawing that leaves its start where
  // it was (a port on a node, a handle) is how diagram editors make a
  // connection, and the only other evidence is the picture: lines that cross
  // can't be read back into "which two did I join", and a model that can't
  // tell clears and redoes correct work (12 rounds in one logged run). So the
  // drawing's lines are compared before and after, and a new line whose two
  // ends sit on the drag's two ends is said to join them. Editors often commit
  // the line a beat after the mouse-up, so that is waited for (DRAWN.cap).
  const DRAWN = { lines: 'path, line, polyline', cap: 400, quiet: 50, reach: 14, max: 2000 };
  let wired = null, bare = false;
  const BARE = ' (it started on empty background, so nothing was picked up: start on the item\'s own colour or its words)';
  const unwire = () => { wired?.mo.disconnect(); wired?.put.disconnect(); wired = null; };
  // A line's geometry: a list drawn again from the app's state (new elements,
  // same shapes) is then not a set of new lines.
  const lineKey = (el) => `${el.getAttribute('d') || ''}|${el.getAttribute('points') || ''}|${['x1', 'y1', 'x2', 'y2'].map((k) => el.getAttribute(k) || '').join(',')}|${el.getAttribute('transform') || ''}`;
  const drawnLines = (root) => [...root.querySelectorAll(DRAWN.lines)].filter((el) => !el.closest('defs, marker, symbol, pattern, clipPath, mask'));
  function wire(from, to, toEl) {
    unwire();
    // A measured start is aimed at the whole drawing: what was grabbed is the part under it.
    const start = tag(from.el) === 'svg' ? hitDeep(from.x, from.y).el : from.el;
    const root = start?.ownerSVGElement;
    bare = !root && tag(start) === 'svg' && partClasses().size > 0;
    if (!root) return;
    const lines = drawnLines(root);
    if (lines.length > DRAWN.max) return;
    // Where the drag ends: the named destination, or what lies under the drop
    // point when that is a part of the drawing and not its background.
    let dest = toEl && within(root, toEl) ? toEl : null;
    if (!dest) {
      const area = (e) => { const r = e.getBoundingClientRect(); return r.width * r.height; };
      const whole = area(root) || 1;
      for (let e = hitDeep(to.x, to.y).el; e && e !== root && within(root, e); e = e.parentElement) if (area(e) <= whole / 4) dest = e;
    }
    const r = rectOf(start);
    // The ends' places in the drawing, for an editor that draws them anew with the line.
    const base = rectOf(root), spot = (el) => { if (!el) return null; const b = rectOf(el); return { x: b.x - base.x, y: b.y - base.y, w: b.w, h: b.h }; };
    const w = { root, fromAt: spot(start), toAt: spot(dest), el: start, x: r.x, y: r.y, from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y }, dest, count: lines.length, keys: new Set(lines.map(lineKey)), kids: false, attrs: false };
    w.mo = new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'childList') w.kids = true; else w.attrs = true; } });
    w.mo.observe(root, { subtree: true, childList: true, attributes: true });
    // Groups put somewhere else by the drag. Watched in the whole document: a palette is often a drawing of its own.
    w.added = new Set();
    w.taken = (ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.tagName === 'g' && w.added.size < DRAWN.max) w.added.add(n); };
    w.put = new MutationObserver(w.taken);
    w.put.observe(root.getRootNode(), { subtree: true, childList: true });
    w.held = [];
    // A drag aimed at a whole stack grabs the part under the pointer.
    const grip = hitDeep(from.x, from.y).el;
    for (let e = grip && within(root, grip) ? grip : start; e && e !== root; e = e.parentElement) if (tag(e) === 'g') w.held.push({ el: e, parent: e.parentElement });
    // What they say, read now: a part dropped back on its palette is gone after.
    w.parts = partClasses();
    const mine = w.held.filter((h) => isPart(h.el, w.parts));
    for (const h of mine.slice(0, 3)) h.words = ownWords(h.el);
    w.onPart = mine.length > 0;
    wired = w;
  }

  // Where a dragged part ended up. Block editors (Blockly, Scratch) snap a part to
  // the nearest place that takes it, which may not be the one aimed at, and a part
  // that fits nowhere just lies on top. Both look right in a picture: one run
  // dropped a block on the same slot seven times. These editors keep an attached
  // part's group inside its owner's, with a class in common, so it can be read.
  const STATE_CLASS = /select|dragging|hover|focus|active|highlight/i;
  const kinds = (el) => [...el.classList].filter((c) => !STATE_CLASS.test(c));
  const alike = (a, b) => kinds(a).some((c) => b.classList.contains(c));
  // The classes this drawing's parts go by: those of a group that sits in another of its kind.
  // Empty for a drawing that isn't built of nested parts.
  function partClasses() {
    const out = new Set();
    for (const g of document.querySelectorAll('svg g[class] g[class]')) {
      for (let e = g.parentElement; e && tag(e) !== 'svg'; e = e.parentElement) if (tag(e) === 'g') for (const c of kinds(g)) if (e.classList.contains(c)) out.add(c);
    }
    return out;
  }
  const isPart = (el, parts) => tag(el) === 'g' && kinds(el).some((c) => parts.has(c));
  // Parts that came along with a dragged one (a block takes all those below it).
  const along = (el) => { const n = [...el.querySelectorAll('g[class]')].filter((g) => alike(el, g) && !/shadow/i.test(g.getAttribute('class'))).length; return n ? `, with the ${n} attached to it` : ''; };
  function ownerOf(from, item) {
    for (let e = from; e && e.nodeType === 1 && tag(e) !== 'svg'; e = e.parentElement) if (tag(e) === 'g' && alike(item, e)) return e;
    return null;
  }
  // The group that was dragged: the copy a palette made of the one grabbed, or the
  // innermost one round the grabbed point that was put somewhere else. (An editor may
  // also put the stack round it, or the palette's own part, back in front of the rest.)
  function draggedGroup(w) {
    w.taken(w.put.takeRecords());
    const fresh = [...w.added].filter((g) => g.isConnected);
    for (const h of w.held) {
      const k = kinds(h.el);
      const el = k.length && fresh.findLast((g) => g.ownerSVGElement !== w.root && k.every((c) => g.classList.contains(c)));
      if (el) return { el, parent: null };
    }
    // Gone altogether: the stack it was in, put back in front, is not what was dragged.
    if (w.held.find((h) => h.words)?.el.isConnected === false) return null;
    const own = w.held.filter((h) => h.el.isConnected && w.added.has(h.el));
    return own.find((h) => h.el.parentElement !== h.parent) || own[0] || null;
  }
  // A part's own words, without those of the parts attached to it: “ask … and wait”.
  function ownWords(el) {
    const bits = [];
    const walk = (n) => {
      for (const c of n.children) {
        const nested = tag(c) === 'g' && alike(el, c);
        const words = nested ? '…' : tag(c) === 'text' ? clean(c.textContent) : '';
        if (!nested && tag(c) !== 'text') { walk(c); continue; }
        const b = c.getBoundingClientRect();
        if (words && b.width) bits.push({ words, nested, x: b.x, y: b.y + b.height / 2, h: b.height });
      }
    };
    walk(el);
    const text = bits.filter((b) => !b.nested);
    // Only what sits in a row of words, not the parts stacked below.
    const rows = bits.filter((b) => !b.nested || text.some((o) => Math.abs(o.y - b.y) <= o.h / 2 && b.h <= o.h * 3));
    rows.sort((a, b) => (Math.abs(a.y - b.y) > Math.min(a.h, b.h) / 2 ? a.y - b.y : a.x - b.x));
    return clip(rows.map((b) => b.words).join(' '), 60);
  }
  function dropSpot(w) {
    let got = draggedGroup(w);
    if (got && !got.el.isConnected) got = null;
    if (w.parts.size && !w.onPart) return { text: BARE, again: dropAgain(w.el, w.from, w.to) };
    if (!got) {
      const gone = w.held.findLast((h) => h.words && !h.el.isConnected);
      if (gone && w.parts.size) return { text: ` (“${gone.words}” is no longer in the drawing: dropped there, it was deleted with everything attached to it)`, again: '' };
      const r = w.el.isConnected && !/^(svg|canvas|img)$/.test(tag(w.el)) ? rectOf(w.el) : null;
      return { text: '', again: r && r.w * r.h <= (innerWidth * innerHeight) / 4 ? dropAgain(w.el, w.from, w.to) : '' };
    }
    const item = got.el, again = dropAgain(item, w.from, w.to, true);
    const owner = ownerOf(item.parentElement, item), was = got.parent && ownerOf(got.parent, item), rest = along(item);
    if (owner) {
      const words = ownWords(owner);
      return { text: words ? ` (${was === owner ? 'still' : 'now'} attached to “${words}”${rest})` : '', again };
    }
    const off = was && ownWords(was);
    const loose = { text: off ? ` (taken off “${off}”: it lies loose${rest})` : '', again };
    // Loose. Worth saying only on top of a part it could have joined, in a drawing that nests its parts.
    const root = item.ownerSVGElement;
    if (!root || item.ownerDocument !== document || !kinds(item).some((c) => root.querySelector(`g.${CSS.escape(c)} g.${CSS.escape(c)}`))) return loose;
    for (const e of item.getRootNode().elementsFromPoint(w.to.x, w.to.y)) {
      if (within(item, e)) continue;
      const under = root.contains(e) ? ownerOf(e, item) : null, words = under && ownWords(under);
      if (words) return { text: ` (dropped on “${words}” but not attached to it: it lies loose${rest})`, again };
    }
    return loose;
  }
  // The same thing dropped on the same spot again and again: it isn't staying there.
  // sure: the item itself was seen to be put elsewhere. Otherwise a start in the same
  // place may be a swipe or a pan, which is meant to be repeated.
  const DROPS = { near: 16, times: 3, keep: 20, ms: 300_000 };
  const drops = [];
  function dropAgain(el, from, to, sure = false) {
    const words = clip(clean(el.textContent), 200), now = Date.now();
    const close = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) <= DROPS.near;
    const d = drops.find((o) => o.el === el && o.words === words && close(o.to, to) && now - o.at < DROPS.ms);
    if (!d) {
      drops.unshift({ el, words, from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y }, n: 1, at: now });
      drops.length = Math.min(drops.length, DROPS.keep);
      return '';
    }
    if (!sure && close(d.from, from)) return '';
    d.n++; d.at = now;
    return d.n % DROPS.times ? '' : `\nNote: this same item has now been dropped on this spot ${d.n} times. The spot may not take it: check that it is the right item and that its type and shape fit there. If they do, move what is next to the spot out of the way first, or make the change through the app's own fields, menus or editor model instead of dragging.`;
  }
  // The two ends of a line in viewport coordinates.
  function lineEnds(el, off) {
    try {
      const len = el.getTotalLength(), m = el.getScreenCTM();
      if (!(len > 0) || !m) return null;
      const at = (d) => { const p = el.getPointAtLength(d); return { x: (p.x * m.a + p.y * m.c + m.e) * off.sx + off.ox, y: (p.x * m.b + p.y * m.d + m.f) * off.sy + off.oy }; };
      return [at(0), at(len)];
    } catch { return null; }
  }
  async function drawn() {
    const w = wired;
    if (!w) return bare ? BARE : '';
    try {
      if (!w.root.isConnected) return '';
      const count = () => drawnLines(w.root).length;
      const r = w.el.isConnected ? rectOf(w.el) : null;
      const put = !!r && Math.abs(r.x - w.x) <= 3 && Math.abs(r.y - w.y) <= 3;
      // Wait for a line that is still to come, unless the drag was plainly something
      // else: the start moved (a node dragged along), or only attributes changed (a pan).
      if (put && count() === w.count && !(w.attrs && !w.kids)) {
        await new Promise((res) => {
          let quietT = 0;
          const end = () => { clearTimeout(capT); clearTimeout(quietT); obs.disconnect(); res(); };
          const capT = setTimeout(end, DRAWN.cap);
          // Lines drawn again from state are removed and re-added: let that finish.
          const obs = new MutationObserver(() => { if (count() === w.count) return; clearTimeout(quietT); quietT = setTimeout(end, DRAWN.quiet); });
          obs.observe(w.root, { subtree: true, childList: true });
        });
      }
      // A part being deleted may shrink away in a layer of its own first.
      const item = w.parts.size && w.onPart ? draggedGroup(w)?.el : null, under = hitDeep(w.to.x, w.to.y).el;
      const layer = item?.ownerSVGElement, passing = layer && layer !== w.root && layer !== (under?.ownerSVGElement || under);
      for (let k = 0; passing && item.isConnected && k < DRAWN.cap; k += DRAWN.quiet) await new Promise((r) => setTimeout(r, DRAWN.quiet));
      const { text: land, again } = dropSpot(w);
      const now = drawnLines(w.root), fresh = now.filter((el) => !w.keys.has(lineKey(el)));
      if (!fresh.length) {
        if (land) return land + again;
        // (Nested parts are outlines, not lines: their number says nothing.)
        if (now.length < w.count && !w.parts.size) return ` (the drawing lost ${w.count - now.length} line${w.count - now.length === 1 ? '' : 's'})` + again;
        w.mo.takeRecords().forEach((m) => { if (m.type === 'childList') w.kids = true; else w.attrs = true; });
        return put && !w.kids && !w.attrs ? ' (nothing in the drawing changed)' : again;
      }
      const off = rectOf(w.root), reach = DRAWN.reach;
      const box = (el, was) => { if (!el) return null; const b = el.isConnected ? rectOf(el) : { x: off.x + was.x, y: off.y + was.y, w: was.w, h: was.h }; return { x1: b.x - reach, y1: b.y - reach, x2: b.x + b.w + reach, y2: b.y + b.h + reach }; };
      const fromBox = box(w.el, w.fromAt), toBox = box(w.dest, w.toAt);
      const on = (p, pt, b) => Math.hypot(p.x - pt.x, p.y - pt.y) <= reach || (!!b && p.x >= b.x1 && p.x <= b.x2 && p.y >= b.y1 && p.y <= b.y2);
      const joins = fresh.some((el) => {
        const ends = lineEnds(el, off);
        if (!ends) return false;
        const [a, b] = ends;
        return (on(a, w.from, fromBox) && on(b, w.to, toBox)) || (on(b, w.from, fromBox) && on(a, w.to, toBox));
      });
      if (land && w.parts.size) return land + again;
      if (joins) return ' (a new line now joins the two)';
      if (land) return land + again;
      const gained = w.parts.size ? 0 : now.length - w.count;
      return (gained > 0 ? ` (the drawing gained ${gained} line${gained === 1 ? '' : 's'})` : '') + again;
    } finally { unwire(); }
  }

  function dragEnds(t = {}) {
    if (!t.ref && !t.target && !t.selector && (t.x == null || t.y == null)) {
      const surfaces = [...document.querySelectorAll('canvas,svg')].filter((e) => visible(e) && viewRect(e) && (tag(e) !== 'svg' || isSvgSurface(e)));
      surfaces.sort((a, b) => { const ra = rectOf(a), rb = rectOf(b); return rb.w * rb.h - ra.w * ra.h; });
      const s = surfaces[0];
      const sr = s && viewRect(s);
      const hint = sr ? `. To drag the visible ${tag(s)}, pass start_x: ${Math.round(sr.cx)}, start_y: ${Math.round(sr.cy)} (or ref: "${refOf(s, roleOf(s) || tag(s), nameOf(s))}") alongside to_dx/to_dy.` : '.';
      throw new Error(`drag requires a start point: pass ref, target (visible label), selector, or start coordinates start_x and start_y${hint}`);
    }
    // Explicit start coordinates win over a surface ref (e.g. ref of a whole canvas/SVG
    // passed alongside exact start_x/start_y would otherwise drag from the surface center).
    const from = t.x != null && t.y != null ? aim({ ...t, ref: undefined, target: undefined, selector: undefined }) : aim(t);
    let to;
    const toEl = t.to_ref || t.to_target ? resolve({ ref: t.to_ref, target: t.to_target, near: t.to_near }) : null;
    if (toEl) {
      // An edge instead of the center: drops before/after an item in sortable lists.
      const r = viewRect(toEl) || rectOf(toEl);
      const ins = (n) => Math.min(8, n / 4);
      const pos = t.to_position || 'center';
      const x = pos === 'left' ? r.x + ins(r.w) : pos === 'right' ? r.x + r.w - ins(r.w) : r.cx;
      const y = pos === 'top' ? r.y + ins(r.h) : pos === 'bottom' ? r.y + r.h - ins(r.h) : r.cy;
      to = { x, y, desc: describe(toEl) + lastNote + (pos === 'center' ? '' : ` (${pos})`) };
    } else if (t.to_x != null && t.to_y != null) {
      const x = +t.to_x, y = +t.to_y;
      if (!(x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight)) throw new Error(`Destination (${x}, ${y}) is outside the ${innerWidth}×${innerHeight} viewport`);
      to = { x, y, desc: `(${t.to_x}, ${t.to_y})` };
    }
    else if (t.dx != null || t.dy != null) {
      // Relative moves: sliders, resize handles, panning.
      const x = from.x + (+t.dx || 0), y = from.y + (+t.dy || 0);
      // Checked before any input, like an absolute destination: say how far it can go.
      if (!(x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight)) {
        throw new Error(`Offset (${+t.dx || 0}, ${+t.dy || 0}) from (${Math.round(from.x)}, ${Math.round(from.y)}) ends at (${Math.round(x)}, ${Math.round(y)}), outside the ${innerWidth}×${innerHeight} viewport; no input was sent. ` +
          `From there to_dx can be ${-Math.floor(from.x)}…${Math.floor(innerWidth - from.x)} and to_dy ${-Math.floor(from.y)}…${Math.floor(innerHeight - from.y)}; split a longer move into several drags.`);
      }
      to = { x, y, desc: `(${Math.round(x)}, ${Math.round(y)}), ${+t.dx || 0}/${+t.dy || 0}px away` };
    } else throw new Error('drag needs a destination: to_ref, to_target, to_x/to_y, or to_dx/to_dy');
    const r = rectOf(from.el);
    dragged = { el: from.el, ref: refOf(from.el), x: r.x, y: r.y, parent: from.el.parentElement, index: [...(from.el.parentElement?.children || [])].indexOf(from.el),
      sel: String(from.el.ownerDocument.getSelection() || ''), value: valueNow(from.el), lines: svgLines(from.el) };
    wire(from, to, toEl);
    begin();
    return { from, to };
  }
  // A slider's or field's value, to tell a drag that changed it from one that did nothing.
  const valueNow = (el) => ('value' in el && tag(el) !== 'button' ? String(el.value) : el.getAttribute('aria-valuenow'));
  // Block editors open a gap at every joint a dragged block passes, which pushes down what
  // it was heading for: four blocks aimed straight into the mouths of four “if” blocks all
  // landed above them. So a part comes in level, from the open side, and the place aimed
  // at is the nearest one all the way.
  const SIDE = { run: 120, least: 50 };
  function sideways(to) {
    if (!wired?.onPart) return null;
    const box = hitDeep(to.x, to.y).el, svg = box && (tag(box) === 'svg' ? box : box.ownerSVGElement);
    if (!svg) return null;
    const r = svg.getBoundingClientRect(), room = Math.min(SIDE.run, Math.min(r.right, innerWidth) - 8 - to.x);
    return room >= SIDE.least ? [{ x: to.x + room, y: to.y }] : null;
  }
  function dragPoints(t) {
    const { from, to } = dragEnds(t);
    const surfaceEl = opaqueSurface(from.el);
    // Keep the watch alive so surface drags can still report surrounding DOM text updates.
    if (surfaceEl) dragged = null;
    const via = sideways(to);
    return { x1: from.x, y1: from.y, x2: to.x, y2: to.y, ...(via ? { via } : {}), desc: `${from.desc} to ${to.desc}`, coordinate: t.x != null || t.to_x != null, surface: !!surfaceEl,
      draggable: !!dragSource(from.el), drawing: !!wired || bare };
  }
  function listOrder(parent) {
    const items = parent ? [...parent.children].filter(visible) : [];
    if (items.length < 2 || items.length > 50) return '';
    return `\nList order (top to bottom):\n${items.map((el, i) => `  ${i + 1}. [${refOf(el, roleOf(el) || tag(el), nameOf(el))}] ${clip(clean(el.innerText || el.textContent), 80)}`).join('\n')}`;
  }
  // Did the drag do anything? The element moved (sortable lists re-render, so a
  // vanished element is looked up again by its ref), a slider's value changed,
  // or a text selection was made. moved=false means none of these.
  // Connector shapes in the SVG drawing an element sits in (null outside one):
  // wiring two diagram ports adds a line without moving either port.
  function svgLines(el) {
    const root = el?.ownerSVGElement || (tag(el) === 'svg' ? el : el?.closest?.('svg'));
    return root ? root.querySelectorAll('path, line, polyline').length : null;
  }
  // drew: what drawn() saw, for a drag between two parts of an SVG drawing.
  function dragCheck(drew = '') {
    const d = dragged;
    dragged = null;
    if (!d) return { text: '', moved: true };
    if (/new line|gained|attached to|^\nNote: /.test(drew)) return { text: drew, moved: true };
    const el = d.el.isConnected ? d.el : byRef(d.ref);
    if (!el) return { text: ' (the dragged element was re-rendered; check the result)', moved: true };
    const r = rectOf(el);
    const idx = [...(el.parentElement?.children || [])].indexOf(el);
    const moved = (text, parent = el.parentElement) => ({ text: text + listOrder(parent), moved: true });
    if (el.parentElement !== d.parent) return moved(` (moved to a new container: now inside ${describe(el.parentElement)})`);
    if (idx !== d.index) return moved(` (moved from position ${d.index + 1} to ${idx + 1} in its list)`);
    if (Math.abs(r.x - d.x) > 3 || Math.abs(r.y - d.y) > 3) return moved(` (moved by ${Math.round(r.x - d.x)}, ${Math.round(r.y - d.y)} px)`);
    const v = valueNow(el);
    if (v !== d.value) return moved(` (value ${d.value ?? '—'} → ${v ?? '—'})`);
    const sel = String(el.ownerDocument.getSelection() || '');
    if (sel && sel !== d.sel) return moved(` (selected “${clip(clean(sel), 80)}”)`);
    const lines = svgLines(el);
    if (d.lines != null && lines > d.lines) return { text: ` (the drawing gained ${lines - d.lines} connector line${lines - d.lines === 1 ? '' : 's'})`, moved: true };
    return { text: ' (the dragged element did not move)', moved: false };
  }
  // A drag that moved nothing and changed nothing on screen is a failure, not a step.
  const dragFailed = (desc, check, diff) => (!check.moved && !/\n\n(Changed|New on screen):/.test(diff)
    ? new Error(`Dragged ${desc}, but nothing moved: the element is where it was and nothing on the page changed. If the app has number fields for size or position (W, H, X, Y), type the values there instead of dragging.`)
    : null);
  // Native HTML5 drag source: draggable="true", a link, an image, or selected text.
  function dragSource(el) {
    const d = el.closest?.('[draggable]');
    if (d) return d.draggable ? d : null;
    if (el.closest?.('a[href], img')) return el.closest('a[href], img');
    const sel = el.ownerDocument.getSelection();
    return sel && !sel.isCollapsed && sel.containsNode(el, true) ? el : null;
  }
  async function drag(t) {
    const { from, to } = dragEnds(t);
    const surface = opaqueSurface(from.el);
    const mods = MODS(t.modifiers);
    // Let the ghost cursor land on the grab point before pressing; it then tracks the drag move for move.
    const glide = fx.cursor(from.x, from.y);
    if (glide && !document.hidden) await new Promise((r) => setTimeout(r, Math.min(glide, 60)));
    mouse(from.el, 'pointerdown', from.lx, from.ly, mods); mouse(from.el, 'mousedown', from.lx, from.ly, { detail: 1, ...mods });
    if (+t.hold > 0) await new Promise((r) => setTimeout(r, Math.min(+t.hold, 3000)));
    // HTML5 drag-and-drop runs on drag events, not mouse moves.
    const src = dragSource(from.el);
    let dt = null, over = null, accepted = false, dropped = false;
    const dragEv = (target, type, x, y) => {
      const view = target.ownerDocument.defaultView;
      return target.dispatchEvent(new view.DragEvent(type, { bubbles: true, cancelable: type !== 'dragleave' && type !== 'dragend', composed: true, view, clientX: x, clientY: y, dataTransfer: dt, ...mods }));
    };
    if (src) {
      dt = new DataTransfer();
      // What the browser would put there itself. Set from the page's side, or the
      // page's drop handler reads empty strings (see pageSide).
      const data = pageSide(dt);
      if (src.matches('a[href]')) { data.setData('text/uri-list', src.href); data.setData('text/plain', src.href); }
      else if (src.matches('img')) data.setData('text/uri-list', src.currentSrc || src.src);
      else if (!src.draggable) data.setData('text/plain', String(src.ownerDocument.getSelection()));
      if (!dragEv(src, 'dragstart', from.lx, from.ly)) dt = null;
    }
    // One straight line, or a stroke through the corners in via.
    const track = [], corners = [from, ...(t.via || []), to];
    for (let c = 1; c < corners.length; c++) {
      const p = corners[c - 1], q = corners[c], n = t.via ? Math.max(2, Math.min(12, Math.round(Math.hypot(q.x - p.x, q.y - p.y) / 25))) : 12;
      for (let k = 1; k <= n; k++) track.push([p.x + (q.x - p.x) * k / n, p.y + (q.y - p.y) * k / n]);
    }
    let stepAt = performance.now();
    for (const [x, y] of track) {
      const h = hitDeep(x, y);
      // Each hop lasts as long as the last step did, so the cursor arrives as the mouse moves on.
      const now = performance.now();
      fx.cursor(x, y, Math.min(120, Math.max(16, now - stepAt)));
      stepAt = now;
      if (!h.el) continue;
      if (dt) {
        if (h.el !== over) {
          if (over) dragEv(over, 'dragleave', h.lx, h.ly);
          dragEv(h.el, 'dragenter', h.lx, h.ly);
          over = h.el;
        }
        accepted = !dragEv(h.el, 'dragover', h.lx, h.ly);
        if (src.draggable) dragEv(src, 'drag', from.lx, from.ly);
      } else {
        mouse(h.el, 'pointermove', h.lx, h.ly, { buttons: 1, ...mods }); mouse(h.el, 'mousemove', h.lx, h.ly, { buttons: 1, ...mods });
      }
      // A frame's pause between moves; none in background tabs, where frames never come.
      await new Promise((r) => (document.hidden ? r() : (requestAnimationFrame(r), setTimeout(r, 50))));
    }
    const end = hitDeep(to.x, to.y);
    if (dt) {
      if (end.el && accepted) { dragEv(end.el, 'drop', end.lx, end.ly); dropped = true; }
      else if (over) dragEv(over, 'dragleave', end.lx, end.ly);
      dragEv(src, 'dragend', end.lx, end.ly);
    } else if (end.el) { mouse(end.el, 'pointerup', end.lx, end.ly, mods); mouse(end.el, 'mouseup', end.lx, end.ly, { detail: 1, ...mods }); }
    const how = dt ? (dropped ? ' (drag-and-drop: dropped)' : ' (drag-and-drop: target did not accept the drop)') : '';
    if (surface) {
      dragged = null;
      if (t.deferSurface) {
        endWatch();
        const text = `Dragged ${from.desc} to ${to.desc}${how}${await drawn()}`;
        return t.report ? { text, surface: true, settleMs: 0 } : text;
      }
      const settleMs = await paintSettle(t.settle_ms, true);
      const text = `Dragged ${from.desc} to ${to.desc}${how}${await drawn()}` + changes(true);
      return t.report ? { text, surface: true, settleMs } : text;
    }
    const q0 = performance.now(), drew = await drawn(), diff = await finish(100, 900);
    const settleMs = Math.round(performance.now() - q0);
    const check = dragCheck(drew);
    const fail = dragFailed(`${from.desc} to ${to.desc}`, check, diff);
    if (fail) throw fail;
    const text = `Dragged ${from.desc} to ${to.desc}${how}${check.text}` + diff;
    return t.report ? { text, surface: false, settleMs } : text;
  }

  // ── Fields ──

  function setNative(el, v) {
    const proto = tag(el) === 'textarea' ? HTMLTextAreaElement.prototype : tag(el) === 'select' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
  }

  let lastField = null;

  // Pick the field to type into. A ref to a non-editable wrapper (e.g. a canvas
  // editor's "Document content" box) types where the caret already is, so focus
  // and selection aren't thrown away. Without a ref: the focused element, as is.
  // Which element a type call goes to, and whether it was named (own) or is
  // just whatever has focus. Throws when the named element can't take text.
  function pickField(t) {
    const active = deepActive();
    let el = resolve(t);
    let own = !!el;
    // A ref that now points at something hidden (a re-rendered field, a screen-reader
    // copy) would take the text where nobody sees it.
    if (el && t.ref && !t.anyElement && !visible(el) && !within(el, active)) {
      throw new Error(`${describe(el)} is no longer shown on the page, so typing there would go nowhere. read_page again, or aim with target (the field's label).`);
    }
    if (el && tag(el) === 'label' && el.control) el = el.control;
    if (el && own && inertOf(el)) throw new Error(`${describe(el)} is inert: the page has switched this part off (usually while a dialog is open), so it takes no input.`);
    if (el && !isField(el) && !ariaSlider(el)) {
      const inner = el.querySelector?.('input:not([type=hidden]),textarea,select,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]');
      // A wrapper that calls itself a text box (canvas editors) types at the caret.
      const box = /^(textbox|searchbox|combobox|document|application)$/.test(roleOf(el) || '') || within(el, active);
      if (inner) el = inner;
      else if (box && isField(active)) { el = active; own = false; }
      // Keys go to whatever element was named (a button, a list, a grid).
      else if (!t.anyElement) throw new Error(`${describe(el)}${lastNote} is not a text field. Pass the field's ref, or its label as target.`);
    }
    if (el && !t.anyElement && tag(el) === 'input' && NO_TEXT.test(el.type)) {
      throw new Error(`${describe(el)}${lastNote} is a ${el.type} control, not a text field${el.type === 'checkbox' || el.type === 'radio' ? ': click it to change it' : ''}. Nothing was typed.`);
    }
    el ||= active;
    if (!el || el === document.body && !el.isContentEditable) throw new Error('Nothing is focused — pass a ref or target, or click into the field first.');
    // Typing "at the caret" with focus on a button, link or checkbox goes nowhere
    // (or sets off whatever shortcut the letters are), and used to be reported as typed.
    if (!own && !t.anyElement && !el.isContentEditable && (NO_TEXT_TAGS.test(el.tagName) || (tag(el) === 'input' && NO_TEXT.test(el.type)) || NO_TEXT_ROLES.test(el.getAttribute('role') || ''))) {
      throw new Error(`Nothing that takes text has focus: focus is on ${describe(el)}. Pass the field's ref or its label as target, or click into the editor first. Nothing was typed.`);
    }
    return { el, own };
  }
  const NO_TEXT = /^(?:checkbox|radio|button|submit|reset|image|file|hidden)$/;
  const NO_TEXT_TAGS = /^(?:BUTTON|A|SUMMARY)$/;
  const NO_TEXT_ROLES = /^(?:button|link|checkbox|radio|switch|tab|menuitem|menuitemcheckbox|menuitemradio|option)$/;
  // A slider that is only ARIA (role=slider on a thumb): no value to set, it moves by keys.
  const ariaSlider = (el) => !!el && !isField(el) && el.getAttribute('role') === 'slider';
  const kindOf = (el) => (tag(el) === 'select' ? 'select' : tag(el) === 'input' && VALUE_TYPES.has(inputType(el)) ? 'value'
    : tag(el) === 'input' || tag(el) === 'textarea' ? 'plain' : ariaSlider(el) ? 'slider' : 'rich');
  // The kind of field a type call would go to, without touching focus or selection.
  function fieldKind(t) { return kindOf(pickField(t).el); }

  // Chat composers send on Enter, so a new line there is Shift+Enter; document
  // editors (Notion, Docs, mail bodies) take Enter as a new paragraph. A short
  // editor that calls itself a message box, or sits next to a Send button, is a
  // composer.
  const COMPOSER_LABEL = /\b(message|reply|comment|chat|tweet|post|ask|prompt|send|write something|what'?s happening|say something)\b/i;
  const DOC_LABEL = /\b(document|body|page|article|editor|notes?|description|draft content)\b/i;
  function isComposer(el) {
    const host = el.closest?.('[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]') || el;
    const r = host.getBoundingClientRect();
    if (r.height > 260) return false;
    const label = [host.getAttribute('aria-label'), host.getAttribute('aria-placeholder'), host.getAttribute('placeholder'), host.dataset?.placeholder,
      host.getAttribute('data-testid'), host.id, host.className?.baseVal ?? host.className].filter(Boolean).join(' ');
    if (DOC_LABEL.test(label) && !/message/i.test(label)) return false;
    if (COMPOSER_LABEL.test(label)) return true;
    // A Send/Post button within a few ancestors.
    let box = host;
    for (let i = 0; i < 5 && box.parentElement; i++) {
      box = box.parentElement;
      for (const b of box.querySelectorAll('button,[role=button],input[type=submit]')) {
        const name = clean(b.getAttribute('aria-label') || b.getAttribute('title') || b.value || b.innerText || '');
        if (/^(send|post|reply|tweet|submit|comment)\b/i.test(name)) return true;
      }
    }
    return false;
  }
  // Controls that commit something hard to undo: paying, sending, deleting.
  // Settings › Access › Permission: 'risky' asks before clicking one;
  // 'all' also before ASK_COMMITS (submit, save, confirm…) and canvas clicks.
  // Mirror RISKY and COMMITS in safety.js (test/unit.mjs checks they match).
  // ASK_RISKY is defined alongside RISKY above.
  const ASK_COMMITS = /\b(submit|confirm|continue|proceed|save|approve|merge|archive|accept|agree|authori[sz]e|allow|grant|remove|discard|unsubscribe|check ?out|share|reserve|book(?: now)?|sign up|subscribe|install|apply)\b/i;
  function riskOf(t = {}) {
    // Coordinates aim at whatever is under them, including x/y on a surface ref (as aim() does).
    const pt = t.x != null && t.y != null;
    let el = pt && !t.ref && !t.target && !t.selector ? null : resolve(t);
    if (pt && (!el || opaqueSurface(el))) el = hitDeep(+t.x, +t.y)?.el || null;
    const ctl = controlOf(el);
    if (!ctl) return null;
    // A point on a canvas or drawing surface has no label to judge: 'all' asks once per site.
    if (t.mode === 'all' && pt && (tag(ctl) === 'canvas' || opaqueSurface(ctl))) return { what: describe(ctl), canvas: true };
    return controlRisk(ctl, t.mode);
  }
  const controlOf = (el) => el?.closest?.('button,[role=button],input[type=submit],input[type=button],input[type=image],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=option],a[href]') || el;
  // A control whose label says it pays, sends or deletes ('all': also submits,
  // saves, confirms…): { what, name }, else null. A click, and Enter or Space on
  // the control when it has focus, are judged alike.
  function controlRisk(ctl, mode) {
    if (!ctl || ctl.nodeType !== 1) return null;
    const role = roleOf(ctl) || tag(ctl);
    if (!/^(button|menuitem|menuitemcheckbox|menuitemradio|option|link|input|a)$/.test(role) && !(tag(ctl) === 'input' && /submit|button|image/.test(ctl.type))) return null;
    const name = clean(nameOf(ctl, roleOf(ctl)) || ctl.value || ctl.innerText || '').slice(0, 80);
    if (!name || !(ASK_RISKY.test(name) || (mode === 'all' && ASK_COMMITS.test(name)))) return null;
    return { what: describe(ctl), name };
  }

  // What Enter in this field would commit, for the approval gate: a chat
  // composer sends; a form field submits the form (its submit control's label
  // says what that does). null for search boxes, multi-line text and loose fields.
  function enterTarget(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.isContentEditable || tag(el) === 'textarea') return isComposer(el) ? { name: 'Send', what: `${describe(el)} (Enter sends)`, composer: true } : null;
    if (tag(el) !== 'input' || /^(?:search|file|button|submit|reset|range|color|image|hidden)$/i.test(el.type || '')) return null;
    const form = el.form;
    if (!form || form.getAttribute('role') === 'search' || el.closest('[role=search]') || /^(?:q|query|search|s|keywords?)$/i.test(el.name || '')) return null;
    // The button Enter would really press (implicitSubmit's rule): none when it is
    // disabled, or when a form without one has more than one field.
    const btn = defaultButton(form);
    if (btn ? btn.matches(':disabled') : !submitsAlone(form)) return null;
    const name = btn ? clean(nameOf(btn, roleOf(btn)) || btn.value || btn.innerText || '').slice(0, 60) : '';
    return { name, what: `${describe(el)} (Enter submits${name ? ` “${name}”` : ' its form'})` };
  }
  function enterRisk(t = {}) {
    let el = null;
    try { el = t.ref != null || t.target != null ? resolve(t) : deepActive(); } catch { return null; }
    return enterTarget(el);
  }
  // A key that can set off a control, about to go to the named element or the
  // one that has focus now: Enter (key 'enter') or Space ('space'). In a text
  // field Space types and Enter submits or sends ({ enter }, judged by
  // enterAsks); on a button, link, menu item or option either one is a
  // click ({ control }, judged as a click on it is). {}: nothing to judge.
  const takesText = (el) => !!el && (el.isContentEditable || tag(el) === 'textarea'
    || (tag(el) === 'input' && !NO_TEXT.test((el.type || 'text').toLowerCase()) && !/^(?:range|color)$/i.test(el.type || '')));
  function keyRisk(t = {}) {
    let el = null;
    try { el = t.ref != null || t.target != null ? resolve(t) : deepActive(); } catch { return {}; }
    if (!el || el.nodeType !== 1) return {};
    if (t.key === 'enter' && (takesText(el) || (tag(el) === 'input' && /^(?:checkbox|radio)$/i.test(el.type)))) {
      // Shift+Enter is a new line in an editor or text area, but still submits a one-line field's form.
      if (t.shift && tag(el) !== 'input') return {};
      const enter = enterTarget(el);
      return enter ? { enter } : {};
    }
    if (takesText(el) || tag(el) === 'select') return {};
    const control = controlRisk(controlOf(el), 'all');
    return control ? { control } : {};
  }
  // Fields whose value is a secret: a card number or security code, a one-time
  // code, a password. Typing into one waits for the user's approval.
  function secretKind(el) {
    if (!el || tag(el) !== 'input') return null;
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/);
    const ids = `${el.name || ''} ${el.id || ''}`;
    if (ac.some((x) => /^cc-(?:number|csc|exp)/.test(x)) || /(?:^|[^a-z])(?:card.?number|cc.?num(?:ber)?|cvv|cvc)(?:[^a-z]|$)/i.test(ids)) return 'card';
    if (ac.includes('one-time-code') || /(?:^|[^a-z])(?:otp|one.?time.?code|totp)(?:[^a-z]|$)/i.test(ids)) return 'code';
    if (el.type === 'password' || ac.includes('current-password') || ac.includes('new-password')) return 'password';
    return null;
  }
  // The field a type call would go to: is it secret, and what would Enter do there?
  function fieldRisk(t = {}) {
    let el;
    try { el = pickField(t).el; } catch { return null; }
    return { secret: secretKind(el), what: describe(el), enter: enterTarget(el) };
  }

  // Before a secret that could be any word goes in: its field shows ••• until it is emptied (secrets.js).
  function sealField(t = {}) {
    const { el } = pickField(t);
    if (tag(el) === 'input' || tag(el) === 'textarea') globalThis.TuffSecrets?.seal(el);
    return true;
  }

  // ── Signing in with a saved login (signin.js, docs/invariants/companion.md) ──
  // What signInForm last found, what was put in (to see whether it is still there), and a
  // timer that takes a password out if whoever put it in is gone.
  let signInNow = null, signInPut = [], signInTimer = 0;
  const signInSecret = new Set(); // every field a password or code went into, until it is cleared
  const SIGN_IN_WORDS = /\b(?:sign|log)(?:ging|ing)?[ -]?(?:in|on)\b/i;
  const SIGN_UP_WORDS = /\b(?:sign[ -]?up|register|create|join|subscribe|enrol+|get started)\b/i;
  const GO_ON_WORDS = /^(?:next|continue|submit|verify|confirm|go)\b/i;
  // "Sign in", "Next" and "Continue" as buttons say them in other languages.
  const ELSEWHERE = /^(?:anmelden|einloggen|weiter|se connecter|connexion|continuer|suivant|iniciar sesi[oó]n|acceder|entrar|ingresar|siguiente|continuar|seguinte|avan[cç]ar|iniciar sess[aã]o|accedi|avanti|continua|inloggen|aanmelden|volgende|doorgaan|logga in|n[aä]sta|forts[aä]tt|log ind|n[aæ]ste|forts[aæ]t|logg inn|neste|kirjaudu|seuraava|jatka|zaloguj|dalej|kontynuuj|p[rř]ihl[aá]sit|dal[sš][ií]|pokra[cč]ovat|bejelentkez[eé]s|tov[aá]bb|conectare|continu[aă]|giri[sş]|oturum a[cç]|ileri|devam|σύνδεση|επόμενο|войти|вход|далее|продолжить|увійти|далі|ログイン|サインイン|次へ|続ける|登录|登入|下一步|继续|繼續|로그인|다음|계속|đăng nhập|tiếp|masuk|berikutnya|lanjut|เข้าสู่ระบบ|ถัดไป|تسجيل الدخول|التالي|متابعة|כניסה|התחבר|הבא|המשך|लॉग ?इन|आगे)/i;
  const OTHER_SITE = /google|apple|facebook|microsoft|github|linkedin|amazon|twitter|\bsso\b/i;
  const goesOnElsewhere = (n) => ELSEWHERE.test(n) && !OTHER_SITE.test(n);
  const OTHER_WAY = /\b(?:with|using|via|show|hide|forgot|reset|passkey|resend|cancel|back)\b/i;
  const CODE_WORDS = /(?:verification|authenticat\w*|one.?time|two.?(?:factor|step)|2.?fa|mfa|totp|otp|\b\d.?digit|log.?in|sign.?in).{0,24}(?:code|token|pin)|\botp\b|\btotp\b/i;
  const USER_WORDS = /user|log.?in|e.?mail|account|identifier|member|customer|phone/i;
  const spaced = (s) => clean(String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' '));
  const signInHint = (el) => spaced([el.name, el.id, nameOf(el, roleOf(el)), el.placeholder].filter(Boolean).join(' '));
  const autofills = (el) => (el.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/);
  const buttonName = (b) => clean(nameOf(b, roleOf(b)) || b.value || b.innerText || '').slice(0, 60);
  const above = (el) => el.parentElement || el.getRootNode().host || null;
  // The button that goes on. An eye or a "Sign in with…" inside the form is a submit button too.
  function signInButton(form, last) {
    const good = (root) => [...elements(root)].filter((b) => b.matches('button, input[type=submit], input[type=image], [role=button]') && visible(b))
      .find((b) => { const n = buttonName(b); return !OTHER_WAY.test(n) && (SIGN_IN_WORDS.test(n) || GO_ON_WORDS.test(n) || goesOnElsewhere(n)); });
    if (form) return good(form) || defaultButton(form);
    for (let p = above(last), k = 0; p && k < 8; p = above(p), k++) { const b = good(p); if (b) return b; }
    // Words nobody here knows: the one wide button with a name below the field. An eye sits beside it.
    const r = last.getBoundingClientRect();
    for (let p = above(last), k = 0; p && k < 8; p = above(p), k++) {
      const below = [...elements(p)].filter((b) => b.matches('button, input[type=submit], [role=button]') && visible(b) && !OTHER_WAY.test(buttonName(b)) && !OTHER_SITE.test(buttonName(b)) && clean(b.value || b.innerText || '')
        && b.getBoundingClientRect().top >= r.bottom - 2 && b.getBoundingClientRect().width >= r.width / 2);
      if (below.length) return below.length === 1 ? below[0] : null;
    }
    return null;
  }
  function signInPart(form, fields) {
    if (fields.some((f) => secretKind(f) === 'card')) return null;
    let codes = fields.filter((f) => f.maxLength === 1);
    if (codes.length < 4 || codes.length > 8) codes = fields.filter((f) => secretKind(f) === 'code' || (f.type !== 'password' && f.type !== 'email' && CODE_WORDS.test(signInHint(f)))).slice(0, 1);
    const rest = fields.filter((f) => !codes.includes(f)), pass = rest.filter((f) => f.type === 'password');
    const btn = signInButton(form, fields.at(-1)), says = btn ? buttonName(btn) : '';
    const found = { form, btn, codes, pass: null, user: null };
    if (pass.length) {
      found.kind = pass.length > 1 || autofills(pass[0]).includes('new-password') || (SIGN_UP_WORDS.test(says) && !SIGN_IN_WORDS.test(says)) ? 'new' : 'password';
      found.pass = pass[0];
      const before = rest.slice(0, rest.indexOf(pass[0])).filter((f) => /^(?:text|email|tel)$/.test(f.type));
      found.user = before.findLast((f) => autofills(f).some((x) => x === 'username' || x === 'email')) || before.findLast((f) => USER_WORDS.test(signInHint(f))) || before.at(-1) || null;
      return found;
    }
    if (codes.length) return { ...found, kind: 'code' };
    if (SIGN_UP_WORDS.test(says)) return null;
    const doc = fields[0].ownerDocument, here = `${spaced(doc.title)} ${clean([...doc.querySelectorAll('h1, h2')].map((h) => h.innerText).join(' ')).slice(0, 300)} ${spaced(location.pathname)}`;
    const signsIn = SIGN_IN_WORDS.test(says) || goesOnElsewhere(says) || (SIGN_IN_WORDS.test(here) && GO_ON_WORDS.test(says));
    found.user = fields.find((f) => /^(?:text|email|tel)$/.test(f.type) && (autofills(f).includes('username') || (signsIn && USER_WORDS.test(`${f.type} ${signInHint(f)}`))));
    return found.user ? { ...found, kind: 'username' } : null;
  }
  const signInLeft = (p) => p.el.isConnected && !!p.el.value && visible(p.el);
  function signInForm() {
    const groups = new Map();
    for (const el of elements(document.body || document.documentElement)) {
      if (el.tagName !== 'INPUT' || !takesText(el) || el.matches(':disabled') || el.readOnly || !visible(el)) continue;
      const at = el.form || el.ownerDocument;
      if (!groups.has(at)) groups.set(at, []);
      groups.get(at).push(el);
    }
    const order = ['code', 'password', 'username', 'new'];
    signInNow = [...groups].map(([at, fields]) => signInPart(at.nodeType === 9 ? null : at, fields)).filter(Boolean)
      .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))[0] || null;
    if (!signInNow) return { kind: '' };
    const { kind, user, pass, codes, form } = signInNow;
    // What the page says, without its links and buttons: "Text me a code instead" is an offer, not news.
    const box = codes[0] ? form || codes[0].ownerDocument.body : null, offers = box ? [...elements(box)].filter((e) => e.matches('a, button, [role=button], [role=link], select')).map((e) => clean(e.innerText)).filter(Boolean) : [];
    const near = box ? offers.reduce((t, o) => t.replace(o, ' '), clean(box.innerText || '').slice(0, 4000)).slice(0, 2000) : '';
    return {
      kind, user: !!user, pass: !!pass, code: !!codes.length,
      sent: /(?<!\bbe )\b(?:sent|texted|e-?mailed)\b|check your (?:e-?mail|phone|inbox|messages)|(?:in|from) (?:the|your|our|a|an) (?:text message|text|SMS|e-?mail)\b/i.test(near) && !/authenticat(?:or|ion) (?:app|code)|\bauthenticator\b/i.test(near),
      held: signInPut.some(signInLeft),
      alert: clean(deepAll('[role=alert], [aria-live=assertive]').filter(visible).map((e) => e.innerText).join(' ')).slice(0, 300),
    };
  }
  function signInFill(values, origin) {
    const f = signInNow, own = (el) => el.isConnected && visible(el) && (/^about:/.test(el.ownerDocument.URL) || el.ownerDocument.location.origin === origin);
    if (!f || location.origin !== origin) return false;
    const put = [];
    if (f.user && values.username) put.push({ el: f.user, value: values.username });
    if (f.pass && values.password) { put.push({ el: f.pass, value: values.password }); signInSecret.add(f.pass); }
    if (f.codes.length && values.code) f.codes.forEach((el, i) => { put.push({ el, value: f.codes.length > 1 ? values.code[i] || '' : values.code }); signInSecret.add(el); });
    if (!put.length || !put.every((p) => own(p.el))) return false;
    signInPut = put.map(({ el }) => ({ el }));
    clearTimeout(signInTimer);
    signInTimer = setTimeout(signInClear, 40000);
    for (const { el, value } of put) {
      // A code's boxes may send themselves, and take the rest away, before the last is in.
      if (!el.isConnected) break;
      el.focus({ preventScroll: true });
      setNative(el, value);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText' }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  }
  // 'gone' when it sent itself, 'off' while its button can't be pressed yet.
  function signInSubmit() {
    const f = signInNow, last = signInPut.at(-1)?.el;
    if (!last?.isConnected || !last.value) return 'gone';
    // The form may have been looked for again since, and not found.
    const btn = f?.btn?.isConnected ? f.btn : signInButton(f ? f.form : last.form, last);
    if (btn && (btn.matches(':disabled') || btn.getAttribute('aria-disabled') === 'true')) return 'off';
    if (btn) btn.click(); else press(last, { key: 'Enter', code: 'Enter', keyCode: 13 });
    return 'sent';
  }
  function signInClear() {
    clearTimeout(signInTimer);
    for (const el of signInSecret) {
      if (!el.value) continue;
      setNative(el, '');
      if (!el.isConnected) continue;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'deleteContentBackward' }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    signInSecret.clear();
    signInPut = [];
    signInNow = null;
    return true;
  }

  // ── Filling in a saved card or address (checkout.js, docs/invariants/companion.md) ──
  const AUTOFILL = {
    card: { 'cc-name': 'name', 'cc-given-name': 'given', 'cc-family-name': 'family', 'cc-number': 'number', 'cc-exp': 'exp', 'cc-exp-month': 'month', 'cc-exp-year': 'year', 'cc-csc': 'csc' },
    address: { name: 'name', 'given-name': 'given', 'family-name': 'family', email: 'email', tel: 'phone', 'tel-national': 'phone', organization: 'company', 'street-address': 'street', 'address-line1': 'line1', 'address-line2': 'line2', 'address-level2': 'city', 'address-level1': 'state', 'postal-code': 'postal', country: 'country', 'country-name': 'country' },
  };
  // For fields that don't say what they are, by their names and labels. The first that fits.
  const CARD_HINTS = [['csc', /\b(?:cvv|cvc|csc|cvn)\d?\b|security code|card code/i], ['number', /\b(?:card|cc) ?(?:number|num|no)\b/i], ['name', /name (?:on|of) (?:the )?card|card ?holder|\bcc ?name\b/i],
    ['month', /\b(?:exp\w*|card|cc).{0,12}\bmonth\b|\bexp ?mm\b/i], ['year', /\b(?:exp\w*|card|cc).{0,12}\byear\b|\bexp ?yy(?:yy)?\b/i], ['exp', /\bexp(?:iry|iration|ires|date)?\b|\bvalid (?:thru|until)\b|^mm ?\/ ?yy/i]];
  const ADDRESS_HINTS = [['email', /\be-?mail\b/i], ['phone', /\b(?:phone|mobile|tel(?:ephone)?)\b/i], ['line2', /\b(?:address|line|street) ?(?:line )?2\b|\bapartment\b|\bapt\b|\bsuite\b|\bunit\b/i], ['line1', /\bstreet\b|\baddress(?: line)?(?: ?1)?\b/i],
    ['city', /\bcity\b|\btown\b|\blocality\b/i], ['state', /\bstate\b|\bprovince\b|\bregion\b/i], ['postal', /\bpost(?:al)? ?code\b|\bzip\b/i], ['country', /\bcountry\b/i], ['company', /\bcompany\b|\borgani[sz]ation\b/i],
    ['given', /\b(?:first|given) ?name\b/i], ['family', /\b(?:last|family) ?name\b|\bsurname\b/i], ['name', /\b(?:full ?)?name\b/i]];
  const cardHidden = new WeakSet(); // fields that hold a card number or code put in from there
  // Those, and ones filled in by anything else (cards.js).
  const holdsCard = (el) => cardHidden.has(el) || !!globalThis.TuffCards?.of(el);
  // Each field's kind and part: Map(el → ['card' | 'address', part]).
  function checkoutFields() {
    const all = new Map();
    for (const el of elements(document.body || document.documentElement)) {
      const t = tag(el);
      if (!(t === 'select' || t === 'textarea' || (t === 'input' && takesText(el) && !/^(?:search|date|url)$/.test(el.type))) || el.matches(':disabled') || el.readOnly || !visible(el)) continue;
      const says = autofills(el), kinds = ['card', 'address'];
      let is = kinds.map((k) => [k, says.map((x) => AUTOFILL[k][x]).find(Boolean)]).find(([, part]) => part);
      if (!is) {
        // The label beside it says more than a name made by a program, so both are looked at.
        const hints = [spaced([el.name, el.id].join(' ')), spaced([nameOf(el, roleOf(el)), el.placeholder].filter(Boolean).join(' '))];
        is = [['card', hints.some((h) => /\b(?:gift|promo\w*|coupon|voucher|discount|loyalty|member\w*|reward\w*)\b/i.test(h)) ? [] : CARD_HINTS], ['address', ADDRESS_HINTS]].map(([k, list]) => [k, list.find(([, re]) => hints.some((h) => re.test(h)))?.[0]]).find(([, part]) => part);
      }
      if (is) all.set(el, is);
    }
    // A lone email box or name isn't an address: only what shares a form with a street is.
    const homes = new Set([...all].filter(([, [k, part]]) => k === 'address' && (part === 'line1' || part === 'street')).map(([el]) => el.form || null));
    for (const [el, [k]] of all) if (k === 'address' && !homes.has(el.form || null)) all.delete(el);
    return all;
  }
  function checkoutForm() {
    const all = [...checkoutFields().values()], of = (k) => [...new Set(all.filter(([kind]) => kind === k).map(([, part]) => part))];
    return { card: of('card'), address: of('address') };
  }
  const asWritten = (s) => clean(String(s)).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f.]/g, '');
  // Puts ways[part] (how it can be written, likeliest first) in each of that kind's fields: { filled, left }, by part.
  async function checkoutFill(kind, ways, origin) {
    if (location.origin !== origin) return null;
    const put = [], left = new Set();
    // The country first: it can change which other fields and states there are.
    for (const first of [true, false]) for (const [el, [k, part]] of checkoutFields()) {
      if (k !== kind || (part === 'country') !== first || !(/^about:/.test(el.ownerDocument.URL) || el.ownerDocument.location.origin === origin)) continue;
      const list = ways[part];
      if (!list) { if (el.required) left.add(part); continue; }
      let value;
      if (tag(el) === 'select') {
        const opts = [...el.options].filter((o) => !o.disabled), is = (o, w) => asWritten(o.value) === asWritten(w) || asWritten(o.text) === asWritten(w);
        // "03 - March" starts with the way it is written.
        value = list.map((w) => opts.find((o) => is(o, w))).find(Boolean)?.value
          ?? (part === 'month' || part === 'country' || part === 'state' ? list.map((w) => opts.find((o) => o.value && new RegExp(`^${asWritten(w).replace(/[^\w ]/g, '\\$&')}\\b`).test(asWritten(o.text)))).find(Boolean)?.value : undefined);
        if (value === undefined) { left.add(part); continue; }
      } else {
        const max = el.maxLength > 0 ? el.maxLength : Infinity, shape = `${el.placeholder} ${el.getAttribute('aria-label') || ''}`;
        const fits = list.filter((w) => w.length <= max);
        value = part === 'exp' ? (el.type === 'month' ? list[2] : /y{4}|a{4}/i.test(shape) ? list[1] : list[0]) : part === 'year' && /(?<!y)yy(?!y)/i.test(shape) ? list.at(-1) : fits[0];
        if (!value) { left.add(part); continue; }
        if (tag(el) !== 'textarea') value = value.replace(/\n/g, ', ');
      }
      if (part === 'number' || part === 'csc') {
        cardHidden.add(el);
        el.style.setProperty('-webkit-text-security', 'disc', 'important');
      }
      el.focus({ preventScroll: true });
      setNative(el, value);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText' }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new FocusEvent('blur', { composed: true }));
      el.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
      put.push({ el, part, value });
      if (first) await new Promise((r) => setTimeout(r, 200));
    }
    await new Promise((r) => setTimeout(r, 150));
    const plain = (s) => asWritten(s).replace(/[^\p{L}\p{N}]/gu, ''), filled = [];
    for (const p of put) if (p.el.isConnected && plain(p.el.value) === plain(p.value)) filled.push(p.part); else left.add(p.part);
    return { filled, left: [...left] };
  }

  // type with submit:true, once the value is in. A date or time field submits
  // its form on Enter as a text field does; a drop-down, colour, range or
  // slider does not, so the result says so instead of claiming a submit. With
  // asking on, Enter is not pressed once the focus has left the field (to a
  // picker, the next box): what was approved was Enter in this field.
  const NO_ENTER = { select: 'a drop-down list', color: 'a colour field', range: 'a range slider', slider: 'a slider' };
  function noEnterWhy(el) {
    const k = kindOf(el);
    return k === 'select' || k === 'slider' ? NO_ENTER[k] : k === 'value' && NO_ENTER[inputType(el)] ? NO_ENTER[inputType(el)] : '';
  }
  const NOT_PRESSED = ' — Enter was not pressed: ';
  // '' when Enter may go now, else the note that says why it did not.
  function enterBlock(el, mode) {
    const why = noEnterWhy(el);
    if (why) return `${NOT_PRESSED}${why} does not submit its form with Enter. Click the form's submit button if that was meant`;
    if (!mode || mode === 'off') return '';
    const f = deepActive();
    if (!f || f === el || within(el, f) || within(f, el) || f === f.ownerDocument.body) return '';
    // The next box of the same form (a code split over boxes) submits the same form.
    if (tag(f) === 'input' && takesText(f) && f.form === el.form) return '';
    return `${NOT_PRESSED}the focus moved to ${describe(f)} while typing. Press Enter with key if it is still wanted`;
  }
  function submitBlock(t = {}) {
    let el = null;
    try { el = resolve(t); } catch {}
    return el ? enterBlock(el, t.mode) : `${NOT_PRESSED}the field is gone from the page`;
  }
  // Untrusted Enter after typing: ' and pressed Enter' (plus what it did), or why not.
  function submitTail(el, mode) {
    const no = enterBlock(el, mode);
    if (no) return no;
    enterNote = '';
    press(deepActive() || el, TuffKeys.parse('Enter')[0]);
    const said = enterNote;
    enterNote = '';
    return ` and pressed Enter${said}`;
  }

  // Whether the caret really sits in this editor (some only take focus from a click).
  function editorFocused() {
    const el = lastField, a = deepActive();
    return !!el && !!a && (a === el || within(el, a) || within(a, el));
  }

  // Pick the field to type into. A ref to a non-editable wrapper (e.g. a canvas
  // editor's "Document content" box) types where the caret already is, so focus
  // and selection aren't thrown away. Without a ref: the focused element, as is.
  // keyboardClear: a rich editor is cleared by the panel with trusted keys
  // (select all, Backspace), which editors such as Slate, Lexical, ProseMirror,
  // Draft and Quill follow; a selection set from script leaves them out of sync.
  function prepField(t) {
    const { el, own } = pickField(t);
    const desc = (own ? describe(el) : 'the focused element') + lastNote;
    const kind = kindOf(el);
    if (!t.anyElement) {
      const shut = shutText(el, 'typed');
      if (shut) throw new Error(shut);
      // Setting a value from script would get past both of these; a person cannot.
      if (isDisabled(el)) throw new Error(`${desc} is disabled, so it cannot be typed into. Nothing was typed.`);
      if (kind !== 'rich' && kind !== 'select' && (el.readOnly || el.getAttribute('aria-readonly') === 'true')) {
        throw new Error(`${desc} is read-only: it cannot be typed into. If it opens a picker (a calendar, a list), click it and choose there; a custom dropdown takes select_option. Nothing was typed.`);
      }
    }
    let was = null, typed = false;
    if (own) {
      const r = focusTarget(el);
      fx.ripple(r.cx, r.cy);
      was = deepActive();
      typed = !t.anyElement && (kind === 'plain' || kind === 'rich');
      // A dialog or overlay on top of a field that doesn't have the caret: keys
      // would go to whatever holds the focus there, so nothing is typed.
      if (typed && !t.force && was !== el && !within(el, was)) {
        const p = clickPoint(el, r);
        const c = p.cover && p.cover.id !== HOST_ID && !popupOf(p.cover) ? coverOf(p.cover, el) : null;
        if (c?.blocks) throw new Error(blockedText(el, c, 'typed'));
      }
    }
    // Watching starts before focus moves: what leaving the last field set off (its
    // validation message, a list closing, a value it dropped) belongs to this report.
    begin();
    if (own) {
      if (deepActive() !== el) el.focus({ preventScroll: true });
      // The focus did not move at all (the field is disabled, or the page is
      // inert behind a modal): typing would land in the element that kept it.
      const now = deepActive();
      if (typed && now !== el && now === was && !within(el, now) && !within(now, el)) {
        const held = now && now !== document.body && now !== document.documentElement ? `; the focus stayed on ${describe(now)}` : '';
        throw new Error(`${desc} could not take the focus (it is disabled, or something open in front of it holds the focus${held}), so nothing was typed. Clear what is in front of it, or enable the field, then type again.`);
      }
      // A field that would not take focus must not be typed "into": the keys would
      // land on whatever still has it.
      if (!t.anyElement && kind !== 'rich' && kind !== 'slider' && deepActive() !== el) {
        throw new Error(`${desc} did not take focus (it is hidden, switched off or behind a dialog), so nothing was typed.`);
      }
    }
    lastField = el;
    let cleared = false;
    // Typing replaces a field's text unless told otherwise; only rich editors
    // without a named field (Docs at the caret) insert where the cursor is.
    const clear = t.clear ?? (own || kind === 'plain');
    if (kind === 'plain' || kind === 'rich') {
      if (clear) {
        if (kind === 'plain') { el.select?.(); cleared = !!el.value; }
        else if (el.isContentEditable) {
          cleared = !!clean(el.innerText);
          if (!t.keyboardClear) {
            const sel = el.ownerDocument.getSelection(); const range = el.ownerDocument.createRange();
            range.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(range);
          }
        }
      } else if (own && kind === 'plain') {
        try { el.setSelectionRange(el.value.length, el.value.length); } catch {}
      }
    }
    // Fields that suggest as you type need longer to show their list.
    const suggest = roleOf(el) === 'combobox' || el.getAttribute('aria-autocomplete') || el.hasAttribute('list') ||
      el.type === 'search' || /listbox|menu|dialog|grid|tree/.test(el.getAttribute('aria-haspopup') || '');
    const rich = kind === 'rich';
    return { el, cleared, kind, plain: kind === 'plain', replace: clear, suggest: !!suggest, ref: refOf(el), password: el.type === 'password', desc, own,
      step: kind === 'plain' && entersStep(), noEnter: noEnterWhy(el) ? enterBlock(el) : '',
      ...(rich ? { focused: editorFocused(), composer: isComposer(el) } : {}) };
  }
  // What the browser itself has put out of reach: content under [inert], and
  // everything outside an open modal <dialog>. A click dispatched from script
  // still gets through to such an element, which no person could do.
  // The refusal for a control behind a modal <dialog> or in an inert part of the
  // page: with the dialog's way out (its close button, Escape) where obstacles'
  // cover report can name one, else blocker's plain sentence.
  function shutText(el, did) {
    const shut = blocker(el);
    if (!shut) return '';
    const d = [...el.ownerDocument.querySelectorAll('dialog[open]')].find((x) => x.matches(':modal') && !within(x, el));
    const c = d ? coverOf(d, el) : null;
    return c?.top ? blockedText(el, c, did) : `${describe(el)}${lastNote} ${shut}${did === 'typed' ? ' Nothing was typed.' : ''}`;
  }
  function blocker(el) {
    if (!el?.closest || el.closest('dialog:modal')) return '';
    const doc = el.ownerDocument;
    for (const d of doc.querySelectorAll('dialog[open]')) {
      if (d.matches(':modal') && !within(d, el)) return `is behind the open dialog ${describe(d)} and cannot be used until that is closed: act inside the dialog, or close it first.`;
    }
    return el.closest('[inert]') ? 'is in a part of the page that is switched off right now (inert), usually behind an open dialog or panel: deal with that first.' : '';
  }
  // What a rich editor shows after typing, to check the text landed.
  function editorText(max = 4000) {
    const el = lastField;
    const host = el?.closest?.('[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]') || el;
    const cap = Math.max(4000, Math.min(+max || 4000, 20000));
    return host ? clean(host.innerText).slice(0, cap) : '';
  }
  // Select the prepared field's whole text again, after the page's focus handlers
  // had their turn: some reformat the value on focus ("378 px" → "378"), which
  // drops the selection and leaves the caret at the end, so typing appends.
  async function reselect() {
    const el = lastField;
    await settle(40, 250);
    try { el?.select?.(); } catch {}
    return true;
  }

  // date/time/color/range inputs take a value string; accept common spellings.
  function valueFor(el, v) {
    v = String(v).trim();
    const t = inputType(el);
    let d = new Date(v);
    // SpiderMonkey rejects "December 2026" without a day number; supply day 1 for month inputs.
    if (isNaN(d) && t === 'month') {
      const m = v.match(/^([a-z]+)\s+(\d{4})$/i);
      if (m) d = new Date(`${m[1]} 1, ${m[2]}`);
    }
    const pad = (n) => String(n).padStart(2, '0');
    const ymd = (x) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
    switch (t) {
      case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(d) ? v : ymd(d);
      case 'datetime-local': return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) || isNaN(d) ? v.replace(' ', 'T') : `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      case 'month': return /^\d{4}-\d{2}$/.test(v) || isNaN(d) ? v : ymd(d).slice(0, 7);
      case 'time': {
        const m = v.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])\.?m?\.?$/i);
        if (!m) return v;
        let h = +m[1] % 12;
        if (/p/i.test(m[4])) h += 12;
        return `${pad(h)}:${m[2]}${m[3] ? ':' + m[3] : ''}`;
      }
    }
    return v;
  }
  function setValue({ value } = {}) {
    const el = lastField;
    if (!el) throw new Error('No field prepared');
    const v = valueFor(el, value), t = inputType(el);
    setNative(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    // Range inputs snap to their step and colors come back lowercase; neither is a rejection.
    if (t !== 'range' && el.value.toLowerCase() !== v.toLowerCase() && String(value) !== '') {
      const fmt = { date: 'YYYY-MM-DD', time: 'HH:MM', 'datetime-local': 'YYYY-MM-DDTHH:MM', month: 'YYYY-MM', week: 'YYYY-W##', color: '#rrggbb' }[t];
      throw new Error(`The ${t} input rejected "${value}"${fmt ? ` (format: ${fmt})` : ''}${el.min || el.max ? `, allowed ${el.min || '…'} to ${el.max || '…'}` : ''}.`);
    }
    return `Set ${describe(el)} to "${el.value}"` + invalidText(el);
  }
  // The value went in, but the browser's own check fails it (below min, above
  // max, off the step, not an email): the form will not accept it as it is.
  const invalidText = (el) => { const why = invalidNote(el); return why ? ` — the value is in, but the browser marks it invalid: ${why}` : ''; };

  // An ARIA slider moves by keys: Home and End for its ends, PageUp/PageDown in
  // large steps where it has them, arrows one step at a time. The step is not
  // in the markup, so each press is measured against aria-valuenow. Synthetic
  // key events in both modes: a thumb's key handler is page script either way.
  const SLIDER_KEYS = 500;
  const nextTask = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
  async function setSlider({ value } = {}) {
    const el = lastField;
    if (!ariaSlider(el)) throw new Error('No slider prepared');
    const num = (a) => parseFloat(el.getAttribute(a));
    const now = () => num('aria-valuenow');
    const want = parseFloat(String(value).replace(/,(?=\d{3}\b)/g, '').replace(/[^\d.+-]/g, ''));
    const min = num('aria-valuemin'), max = num('aria-valuemax');
    const range = Number.isFinite(min) && Number.isFinite(max) ? ` (${min} to ${max})` : '';
    if (!Number.isFinite(want)) throw new Error(`${describe(el)} is a slider: type the number to set it to${range}. Nothing was changed.`);
    if ((Number.isFinite(min) && want < min) || (Number.isFinite(max) && want > max)) throw new Error(`${describe(el)} goes from ${min} to ${max}; ${want} is outside that. Nothing was changed.`);
    const start = now();
    if (!Number.isFinite(start)) throw new Error(`${describe(el)} does not say its value (no aria-valuenow), so it cannot be set by number. Drag it (drag with to_dx) or use arrow keys.`);
    if (deepActive() !== el) el.focus?.({ preventScroll: true });
    let cur = start, n = 0;
    // The frameworks behind these thumbs may write aria-valuenow a beat after the key.
    const key = async (name) => { n++; press(el, TuffKeys.parse(name)[0]); await nextTask(); return now(); };
    if (cur !== want && want === min) cur = await key('Home');
    else if (cur !== want && want === max) cur = await key('End');
    // Large steps while they stay short of the target; one that overshoots is taken back.
    while (cur !== want && n < SLIDER_KEYS) {
      const before = cur, k = want > cur ? 'PageUp' : 'PageDown';
      const next = await key(k);
      if (next === before) break;
      if ((want - before) * (want - next) < 0 || Math.abs(want - next) > Math.abs(want - before)) { cur = await key(k === 'PageUp' ? 'PageDown' : 'PageUp'); break; }
      cur = next;
    }
    let flip = false, flipped = false;
    while (cur !== want && n < SLIDER_KEYS) {
      const before = cur;
      const k = (want > cur) !== flip ? 'ArrowRight' : 'ArrowLeft';
      const next = await key(k);
      if (next === before) break;
      // A right-to-left slider: the arrows run the other way.
      if (Math.abs(want - next) > Math.abs(want - before) && !flipped) { flip = flipped = true; cur = next; continue; }
      // Stepped over it: the number is not one of this slider's stops. Keep the nearer one.
      if ((want - before) * (want - next) < 0) { cur = Math.abs(before - want) < Math.abs(next - want) ? await key(k === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight') : next; break; }
      cur = next;
    }
    if (cur === want) return `Set ${describe(el)} to ${el.getAttribute('aria-valuetext') || cur}`;
    if (cur === start) throw new Error(`${describe(el)} did not move with the keyboard (still ${cur}). Drag it instead: drag with its ref and to_dx.`);
    throw new Error(`${describe(el)} would not go to ${want}: it is now at ${cur} (was ${start}). Its steps, or another thumb, allow nothing closer${range}.`);
  }
  // After typing: does the field hold what was typed (units, rounding and masks
  // allowed)? Fields that re-select or reformat as you type, and scripts that eat
  // input, leave something else ("72" → "2", "230" → "5230 px").
  // moved: focus is no longer in the field (it passed the text on), so nothing
  // more may be typed "into it". spread: a row of short boxes (a one-time code,
  // a date in three parts) holds the text between them. consumed: the page took
  // the first part as it was typed (a tag made at each comma) and the field
  // holds the rest. limit: the field's maxlength, when the text is longer.
  function fieldState(expect, replace = true) {
    const el = lastField;
    if (!el || !('value' in el) || tag(el) === 'select') return { ok: true };
    const v = el.value;
    if (el.type === 'password') return { ok: replace ? v.length === expect.length : v.length >= expect.length, shown: `${v.length} characters` };
    const noted = (st) => ({ ...st, moved: deepActive() !== el, note: typeNote({ ...st, invalid: invalidNote(el) }) });
    if (TuffKeys.sameValue(v, expect, replace)) return noted({ ok: true, shown: clip(v, 80) });
    const boxes = replace ? segments(el) : [];
    if (boxes.length > 1) {
      const joined = boxes.map((b) => b.value).join('');
      if (TuffKeys.sameValue(joined, expect, true) || joined === expect.replace(/[\s/.:-]/g, '')) return noted({ ok: true, spread: boxes.length, shown: clip(joined, 80) });
    }
    const rest = v.trim();
    if (replace && rest.length < expect.trim().length && expect.trim().endsWith(rest) && grewDuring()) return noted({ ok: true, consumed: true, shown: clip(v, 80) });
    return noted({ ok: false, shown: clip(v, 80), limit: el.maxLength > 0 && expect.length > el.maxLength ? el.maxLength : 0 });
  }
  // The row of short boxes a field belongs to, from that field on: several text
  // inputs with a maxlength under one near ancestor (one-time codes, card
  // numbers and dates split into parts). Typing moves through them.
  function segments(el) {
    if (tag(el) !== 'input' || !(el.maxLength > 0)) return [];
    for (let p = el.parentElement, k = 0; p && k < 3; p = p.parentElement, k++) {
      const all = [...p.querySelectorAll('input')].filter((i) => i.maxLength > 0 && i.maxLength <= 8 && !NO_TEXT.test(i.type) && visible(i));
      if (all.length > 12) return [];
      if (all.length > 1 && all.includes(el)) return all.slice(all.indexOf(el));
    }
    return [];
  }
  // Did the page add anything while the text went in (a chip, a tag)?
  function grewDuring() {
    if (!added) return false;
    if (mo) record(mo.takeRecords());
    for (const n of added) if (n.nodeType === 1 && n.isConnected && n.id !== HOST_ID && shown(n)) return true;
    return false;
  }
  const typeFailed = (text, desc, st) => new Error(`Typed "${clip(text, 60)}" into ${desc}, but the field shows "${st.shown}". ` +
    (st.limit ? `It takes at most ${st.limit} characters. ` : '') +
    'The page changed or rejected the input. Read the field, then type the whole value again (or use the app\'s own control for it).');
  // What to add to "Typed …" when the text is in but not simply sitting in the field.
  const typeNote = (st) => (st?.spread ? ` (spread over ${st.spread} boxes: "${st.shown}")` : st?.consumed ? ` (the page took the first part as it was typed; the field now holds "${st.shown}")` : '') +
    (st?.invalid ? ` — the value is in, but the browser marks it invalid: ${st.invalid}` : '');

  // What a keystroke does before the browser edits anything: fire beforeinput.
  // execCommand skips that event, and editors that keep their own model (Lexical,
  // Slate) take their text from it and put back any DOM change they did not
  // make. true = the editor cancelled it, so it did the edit itself.
  const offered = (el, inputType, data = null) => !el.dispatchEvent(new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true, composed: true }));
  const words = (v) => String(v).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // Fields that suggest as you type get a quiet spell longer than the usual
  // debounce (300 ms) before "nothing came" is believed.
  const SUGGEST_QUIET_MS = 350, SUGGEST_CAP_MS = 1500;

  // prepField, once a cover that is on its way out (a closing dialog) has gone.
  const COVERED = /is covered by [\s\S]*so nothing was typed\./;
  async function fieldWhenClear(t) {
    try { return prepField(t); }
    catch (e) {
      if (!COVERED.test(e.message) || !await uncover(t)) throw e;
      return prepField(t);
    }
  }

  async function type(t = {}) {
    const text = String(t.text ?? '');
    const { el, cleared, desc, kind, replace, suggest, own, composer } = await fieldWhenClear(t);
    const doc = el.ownerDocument;
    if (kind === 'select') {
      const r = await selectOption({ ref: refOf(el), value: text });
      return t.submit ? r.replace(/^[^\n]*/, (l) => l + enterBlock(el)) : r;
    }
    if (kind === 'value') return setValue({ value: text }) + (t.submit ? submitTail(el, t.mode) : '') + await finish(60, t.submit ? 700 : 400);
    if (kind === 'slider') return await setSlider({ value: text }) + (t.submit ? enterBlock(el) : '') + await finish();
    const isInput = kind === 'plain';
    if (isInput && replace) await reselect();
    const before = isInput ? el.value : el.innerText;
    let ok = false, note = '';
    if (isInput) {
      // A person cannot type past maxlength; text set from script can.
      const room = el.maxLength > 0 ? Math.max(0, el.maxLength - (replace ? 0 : before.length)) : Infinity;
      const boxes = replace && text.length > room ? segments(el) : [];
      if (boxes.length > 1) {
        // A row of short boxes passes focus on as each one fills: the characters
        // go in one at a time, each to whichever box has focus by then.
        for (const ch of text) { press(deepActive() || el, TuffKeys.parse(ch === ' ' ? 'Space' : ch)[0] || { key: ch, keyCode: 0, code: '' }); await nextTask(); }
      } else {
        const put = text.slice(0, room);
        if (put) ok = doc.execCommand('insertText', false, put);
        else if (cleared && !text) ok = doc.execCommand('delete');
        const landed = replace ? put : before + put;
        if (!ok || !TuffKeys.sameValue(el.value, landed, true)) {
          setNative(el, landed);
          el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: put }));
        }
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
      const st = fieldState(text, replace);
      if (!st.ok) throw typeFailed(text, desc, st);
      note = st.note;
    } else {
      // prepField left everything selected when the text is to be replaced; give
      // the editor's own selection tracking a beat to see that.
      await nextTask();
      const lines = text.split('\n');
      const edit = (inputType, data, cmd) => offered(el, inputType, data) || doc.execCommand(cmd, false, data);
      if (cleared && replace && !text) ok = edit('deleteContentBackward', null, 'delete');
      lines.forEach((ln, i) => {
        if (i) ok = edit(composer ? 'insertLineBreak' : 'insertParagraph', null, composer ? 'insertLineBreak' : 'insertParagraph') || ok;
        if (ln) ok = edit('insertText', ln, 'insertText') || ok;
      });
      if (!ok && text && el.isContentEditable) {
        if (cleared) el.textContent = text; else el.textContent += text;
        el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: text }));
      }
      // A named editor should now show the last line typed (it may restyle the
      // text, so only the words are compared). Without trusted input there is no
      // second way in, so say so instead of reporting it typed.
      const last = own && el.isContentEditable ? words(lines.filter(Boolean).at(-1) || '') : '';
      if (last) {
        await nextTask();
        const shownNow = words(editorText());
        if (!shownNow.includes(last)) throw new Error(`Typed "${clip(text, 60)}" into ${desc}, but the editor does not show it (it shows “${clip(shownNow, 80)}”). It did not take the text; try paste, or click into it and type without a ref.`);
      }
    }
    let tail = '';
    if (t.submit) tail = submitTail(el, t.mode);
    const wait = suggest && !t.submit;
    return `Typed "${clip(text, 60)}" into ${desc}${tail}${note}` + await finish(wait ? SUGGEST_QUIET_MS : 60, wait ? SUGGEST_CAP_MS : t.submit ? 700 : 400);
  }

  // A paste event carrying what fill(dt) puts into a DataTransfer. Chrome takes the
  // DataTransfer in the constructor. Gecko ignores it there (its init takes only
  // `data` and `dataType`, one string) and gives the event an empty one of its
  // own, which is filled instead. null when the data can't be put on the event:
  // a page handler would then read an empty clipboard and still call it handled.
  function pasteEvent(fill) {
    const dt = new DataTransfer();
    fill(dt);
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true });
    const own = ev.clipboardData;
    if (own === dt) return ev;
    try { fill(pageSide(own)); } catch { return null; }
    return own?.types?.length ? ev : null;
  }

  // Paste text/HTML at the caret as a ClipboardEvent, the way editors (Docs,
  // Notion, Gmail, ProseMirror) expect rich content. If no page handler takes
  // it, insert it ourselves; { unhandled } tells the panel to use the real clipboard.
  async function paste(t = {}) {
    const { el, desc } = prepField({ ref: t.ref, target: t.target, near: t.near, nth: t.nth, selector: t.selector, clear: false });
    const target = deepActive() || el;
    const doc = target.ownerDocument;
    const ev = pasteEvent((dt) => {
      if (t.html) dt.setData('text/html', t.html);
      dt.setData('text/plain', t.text || '');
    });
    if (!ev) return { unhandled: true, desc };
    if (target.dispatchEvent(ev)) {
      const isInput = tag(target) === 'input' || tag(target) === 'textarea';
      if (isInput) {
        if (!doc.execCommand('insertText', false, t.text)) {
          const v = target.value, a = target.selectionStart ?? v.length, b = target.selectionEnd ?? v.length;
          setNative(target, v.slice(0, a) + t.text + v.slice(b));
          target.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertFromPaste', data: t.text }));
        }
      } else if (!target.isContentEditable || !(t.html ? doc.execCommand('insertHTML', false, t.html) : doc.execCommand('insertText', false, t.text))) {
        return { unhandled: true, desc };
      }
    }
    const diff = await finish(80, 900);
    return { text: `Pasted ${t.html ? 'formatted ' : ''}text (${(t.text || '').length} chars) into ${desc}${landed(target, t)}` + diff };
  }
  // Whether the editor now shows every line that was pasted, said only when it does:
  // an editor that draws text elsewhere (Google Docs) or only what is in view says
  // nothing about the rest. Saves the read that used to follow a paste.
  function landed(target, t) {
    try {
      const isField = tag(target) === 'input' || tag(target) === 'textarea';
      const host = isField ? target : target.closest?.('[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]');
      if (!host?.isConnected) return '';
      const lines = pastedLines(t.html, t.text).map(words).filter(Boolean);
      const shown = words(isField ? host.value : host.innerText);
      return lines.length && lines.every((l) => shown.includes(l)) ? `. Read back: ${lines.length === 1 ? 'the text is' : `all ${lines.length} lines are`} there` : '';
    } catch { return ''; }
  }
  const pastedLines = (html, text) => {
    if (!html) return String(text || '').split('\n');
    const BLOCK = 'p,h1,h2,h3,h4,h5,h6,li,td,th,pre,blockquote,div';
    const body = new DOMParser().parseFromString(html, 'text/html').body;
    const leaves = [...body.querySelectorAll(BLOCK)].filter((e) => !e.querySelector(BLOCK));
    return (leaves.length ? leaves : [body]).map((e) => e.textContent);
  };

  // Synthetic image paste via ClipboardEvent + DataTransfer File.
  async function pasteImage(t = {}) {
    const { el, desc } = prepField({ ref: t.ref, target: t.target, near: t.near, nth: t.nth, selector: t.selector, clear: false });
    const target = deepActive() || el;
    const dataUrl = String(t.dataUrl || '');
    const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!m) throw new Error('pasteImage requires a base64 image data URL.');
    const mime = m[1] || 'image/png';
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const file = new File([bytes], 'clipboard.png', { type: mime });
    const ev = pasteEvent((dt) => { dt.items.add(file); });
    const notHandled = !ev || target.dispatchEvent(ev);
    if (notHandled) return { unhandled: true, desc };
    return { text: `Pasted image (${bytes.length} bytes) into ${desc}` + await finish(100, 900) };
  }

  // Copy text from current selection or element, or capture a canvas/image element.
  function clipboardCopy(t = {}) {
    const hasTarget = ['ref', 'target', 'selector'].some((k) => t[k] != null);
    if (!hasTarget) {
      if (t.kind === 'image') throw new Error('clipboard copy with kind:"image" needs ref, target, or selector (or use screenshot with to_clipboard:true).');
      const sel = String(window.getSelection?.()?.toString() || '');
      if (!sel) {
        const a = deepActive();
        if (a && (tag(a) === 'input' || tag(a) === 'textarea') && a.selectionStart !== a.selectionEnd) {
          const slice = a.value.slice(a.selectionStart, a.selectionEnd);
          if (slice) return { kind: 'text', text: slice, source: 'selection' };
        }
        throw new Error('No text is currently selected. Select text first, or pass ref/target/selector to copy an element.');
      }
      return { kind: 'text', text: sel, source: 'selection' };
    }
    const el = resolve(t);
    if (!el) throw new Error('Could not find element to copy.');
    const isCanvas = tag(el) === 'canvas';
    const isImg = tag(el) === 'img' || tag(el) === 'svg';
    if (t.kind === 'image' || isCanvas || (isImg && t.kind !== 'text')) {
      if (isCanvas) {
        try {
          const dataUrl = el.toDataURL('image/png');
          return { kind: 'image', dataUrl, width: el.width, height: el.height, source: describe(el) };
        } catch {
          // Tainted canvas: fall back to clean viewport crop of its rect.
          const r = focusTarget(el);
          return { kind: 'crop', rect: { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.w.toFixed(2), h: +r.h.toFixed(2) }, source: describe(el) };
        }
      }
      const r = focusTarget(el);
      return { kind: 'crop', rect: { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.w.toFixed(2), h: +r.h.toFixed(2) }, source: describe(el) };
    }
    // A password field's value goes only to the panel, which keeps it from the model (secrets.js).
    if (tag(el) === 'input' && el.value && !holdsCard(el) && (el.type === 'password' || globalThis.TuffSecrets?.isSealed(el))) return { kind: 'text', text: el.value, source: describe(el), secret: nameOf(el, roleOf(el)) || 'password' };
    const txt = holdsCard(el) ? '' : (tag(el) === 'input' || tag(el) === 'textarea') ? el.value : (el.innerText || el.textContent || '');
    const cleaned = String(txt).trim();
    if (!cleaned) throw new Error(`${describe(el)} has no text to copy.`);
    return { kind: 'text', text: cleaned, source: describe(el) };
  }

  // ── Menus: find a visible item by its label, preferring open popups ──
  const MENU_ROLES = new Set(['menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'tab', 'treeitem', 'button', 'link', 'combobox', 'listbox']);
  // Strip trailing keyboard shortcuts (⌘C, Ctrl+Shift+V, Alt+F4, ⇧⌘Z, F2) and
  // common menu badges ("New", "Beta", "Pro", numeric counters) when matching.
  const MENU_SHORTCUT_RE = /(?:\s+(?:(?:Ctrl|Control|Cmd|Command|Meta|Alt|Option|Shift)\+)+(?:[A-Za-z0-9]|F\d{1,2}|Enter|Esc|Escape|Tab|Space|Backspace|Delete|Up|Down|Left|Right)|\s+[⌘⌃⌥⇧]+(?:[A-Za-z0-9]|F\d{1,2}|[↩↵⇥⌫⌦↑↓←→])|\s+(?:F\d{1,2}|Esc|Tab|Del|Backspace))$/i;
  const MENU_BADGE_RE = /\s+(?:New|Beta|Pro|Preview|Alpha|Labs)$/i;
  function stripMenuSuffix(raw) {
    let s = String(raw || '').trim();
    for (let i = 0; i < 3; i++) {
      const next = s.replace(MENU_SHORTCUT_RE, '').replace(MENU_BADGE_RE, '').trim();
      if (!next || next === s) break;
      s = next;
    }
    return s;
  }
  // offscreen: also items scrolled out of view inside a long menu (they get scrolled in).
  // strict (the menu tool, a named pick): an exact label first; a partial one
  // only if it is the only item that contains the words and changes nothing
  // else — otherwise an error listing what the menu has.
  function menuFind({ label, roles, offscreen, strict } = {}) {
    const want = norm(label);
    if (!want) throw new Error('Empty menu label');
    const wantKey = labelKey(label);
    const ok = roles ? new Set(roles) : MENU_ROLES;
    const words = want.split(' ');
    const cands = [];
    const popupNames = [];
    const menuNames = [];
    const menubarNames = [];
    for (const el of elements(document.body || document.documentElement)) {
      const role = roleOf(el);
      const pointerItem = !roles && !role && el.closest('[role=menu],[role=listbox]') && isInteractive(el, role);
      if ((!role || !ok.has(role)) && !pointerItem) continue;
      if (!visible(el) || (!offscreen && !viewRect(el))) continue;
      const raw = nameOf(el, role);
      const stripped = stripMenuSuffix(raw);
      const tooltip = clean(el.getAttribute('data-tooltip') || '');
      const name = norm(stripped || raw);
      const popup = !!el.closest('[role=menu],[role=listbox],[role=dialog],[role=tree]');
      if (popup && name && popupNames.length < 40 && !popupNames.includes(raw)) popupNames.push(raw);
      if (name && menuNames.length < 60 && el.closest('[role=menu]') && !menuNames.includes(raw)) menuNames.push(raw);
      if (!popup && el.closest('[role=menubar], #docs-menubar') && name && menubarNames.length < 25 && !menubarNames.includes(raw)) menubarNames.push(raw);
      if (!name && !tooltip) continue;
      const is = (t) => { const k = labelKey(t); return k === want || k === wantKey; };
      const exact = is(raw) || (stripped && is(stripped)) || (tooltip && is(tooltip));
      const hay = name || norm(tooltip);
      let s = exact ? 100 : hay.startsWith(want) ? 60 : hay.includes(want) ? 30 : words.every((w) => hay.includes(w)) ? 15 : 0;
      if (!s) continue;
      if (role?.startsWith('menuitem') || role === 'option') s += 10;
      if (popup) s += 5;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') s -= 50;
      cands.push({ el, s, exact, raw });
    }
    const listing = () => {
      const parts = [];
      // An open menu's own items: a toolbar's list boxes and a side panel's tree are popups
      // by role too, and used to fill the list before the menu's items came.
      if (popupNames.length) parts.push(`Open menu has: ${(menuNames.length ? menuNames : popupNames).join(' | ')}`);
      if (menubarNames.length && (!popupNames.length || menubarNames.some((m) => !popupNames.includes(m)))) {
        parts.push(`Menubar has: ${menubarNames.join(' | ')}`);
      }
      return parts.length ? ' ' + parts.join('. ') : '';
    };
    const top = (list) => list.reduce((b, c) => (!b || c.s >= b.s ? c : b), null); // ties: later in the DOM (popups render last)
    let best = null, note = '';
    if (!strict) best = top(cands);
    else {
      const exact = cands.filter((c) => c.exact);
      const partial = cands.filter((c) => c.s > 0);
      if (exact.length) best = top(exact);
      else if (partial.length > 1) throw new Error(`No menu item is labeled exactly "${label}"; ${partial.length} contain it: ${partial.slice(0, 10).map((c) => `"${c.raw}"`).join(', ')}. Use the full label.`);
      else if (partial.length) {
        best = partial[0];
        if (risky(best.raw, want)) throw new Error(`No menu item is labeled exactly "${label}". The only one containing it is "${best.raw}", which would do something else — not clicked.${listing()}`);
        note = ` (no exact match for "${label}"; used "${best.raw}")`;
      }
    }
    if (!best || best.s <= 0) throw new Error(`No visible menu item matching "${label}".${listing()}`);
    const el = best.el;
    const r = focusTarget(el);
    const p = clickPoint(el, r);
    begin();
    const on = (a) => el.getAttribute(a) === 'true';
    return { x: p.x, y: p.y, ref: refOf(el), desc: describe(el) + note, expanded: el.getAttribute('aria-expanded'), sub: el.getAttribute('aria-haspopup'),
      checked: on('aria-checked') || on('aria-selected') || on('aria-pressed'), exact: best.exact, names: popupNames };
  }
  // The items of the open menus that open a submenu, in order: where a label the
  // menu itself doesn't have may be.
  function menuSubs() {
    const out = [];
    for (const el of elements(document.body || document.documentElement)) {
      if (!/^menuitem/.test(roleOf(el) || '') || !el.closest('[role=menu]') || !visible(el) || !viewRect(el)) continue;
      const pop = el.getAttribute('aria-haspopup');
      if (!(pop && pop !== 'false') && !/[►▸▶›]\s*$/.test(clean(el.textContent)) || el.getAttribute('aria-disabled') === 'true') continue;
      const p = clickPoint(el, viewRect(el));
      out.push({ x: p.x, y: p.y, ref: refOf(el), name: stripMenuSuffix(nameOf(el)).replace(/\s*[►▸▶›]\s*$/, '') });
      if (out.length >= 12) break;
    }
    return out;
  }
  function menuHas({ label } = {}) {
    try { return menuFind({ label, strict: true }); } catch { return null; }
  }

  // ── Keys ──

  function focusables(doc) {
    return [...doc.querySelectorAll('a[href],button,input,select,textarea,[tabindex],[contenteditable]')]
      .filter((e) => e.tabIndex >= 0 && !e.disabled && visible(e));
  }

  // Enter in a form's field, by the browser's own rule (HTML "implicit
  // submission"): the form's default button, its first submit button in tree
  // order (one tied to it by form="…" too), is clicked, so its click handlers run;
  // a disabled one means nothing happens. With no submit button the form is
  // submitted only when it has a single field that blocks implicit submission.
  // enterNote: what the result says when Enter submitted nothing.
  let enterNote = '';
  const BLOCKS_SUBMIT = /^(?:text|search|url|tel|email|password|date|month|week|time|datetime-local|number)$/;
  function defaultButton(form) {
    const root = form.getRootNode?.() || document;
    const isSubmit = (e) => (e.tagName === 'BUTTON' && e.type === 'submit') || (e.tagName === 'INPUT' && (e.type === 'submit' || e.type === 'image'));
    // form.elements leaves out image buttons.
    const buttons = [...form.elements, ...[...(root.querySelectorAll?.('input[type=image]') || [])].filter((e) => e.form === form)].filter(isSubmit)
      .sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
    return buttons[0] || null;
  }
  const submitsAlone = (form) => [...form.elements].filter((e) => e.tagName === 'INPUT' && BLOCKS_SUBMIT.test(e.type)).length <= 1;
  function implicitSubmit(form) {
    const def = defaultButton(form);
    if (def) {
      if (def.matches(':disabled')) { enterNote = ` — nothing was submitted: the form's ${describe(def)} is disabled`; return; }
      def.click();
      return;
    }
    if (submitsAlone(form)) form.requestSubmit();
    else enterNote = ' — nothing was submitted: the form has no submit button and more than one field';
  }
  // One synthetic key press (keydown/keypress/keyup plus the default action).
  function press(target, k) {
    const init = { key: k.key, code: k.code, keyCode: k.keyCode, which: k.keyCode, ctrlKey: k.ctrl, metaKey: k.meta, altKey: k.alt, shiftKey: k.shift,
      bubbles: true, cancelable: true, composed: true };
    let proceed = target.dispatchEvent(new KeyboardEvent('keydown', init));
    // A page that takes the keypress has typed it (Google Docs): offering it again typed it twice.
    if (proceed && (k.key.length === 1 || k.key === 'Enter') && !k.ctrl && !k.meta) proceed = target.dispatchEvent(new KeyboardEvent('keypress', { ...init, charCode: k.key === 'Enter' ? 13 : k.key.charCodeAt(0) }));
    if (proceed && !k.ctrl && !k.meta && !k.alt) {
      const doc = target.ownerDocument;
      const type = target.tagName === 'INPUT' ? (target.type || 'text').toLowerCase() : '';
      // Inputs that hold text; a checkbox, radio, button or slider is an INPUT too, and takes none.
      const textual = (target.tagName === 'INPUT' && !NO_TEXT.test(type) && type !== 'range' && type !== 'color') || target.tagName === 'TEXTAREA';
      const editable = textual || target.isContentEditable;
      // In an editor the key is offered as beforeinput first, as a real one is.
      const ce = target.isContentEditable;
      if (k.key === 'Enter' && target.tagName === 'INPUT' && target.form) implicitSubmit(target.form);
      else if (k.key === 'Enter' && ce) { const how = k.shift ? 'insertLineBreak' : 'insertParagraph'; if (!offered(target, how)) doc.execCommand(how); }
      else if (k.key === 'Enter' && target.tagName === 'TEXTAREA') doc.execCommand('insertText', false, '\n');
      else if (k.key.length === 1 && editable) { if (!ce || !offered(target, 'insertText', k.key)) doc.execCommand('insertText', false, k.key); }
      else if (k.key === 'Backspace' && editable) { if (!ce || !offered(target, 'deleteContentBackward')) doc.execCommand('delete'); }
      else if (k.key === 'Delete' && editable) { if (!ce || !offered(target, 'deleteContentForward')) doc.execCommand('forwardDelete'); }
      else if (k.key === 'Tab') {
        const list = focusables(doc);
        const i = list.indexOf(target);
        list[(i + (k.shift ? -1 : 1) + list.length) % list.length]?.focus();
      } else if (k.key === 'Enter' && (target.tagName === 'A' || target.tagName === 'BUTTON' || target.tagName === 'SUMMARY')) target.click();
      else keyDefault(target, k, type);
    }
    if (proceed && (k.ctrl || k.meta) && k.key.toLowerCase() === 'a' && (target.select || target.isContentEditable)) {
      target.select ? target.select() : target.ownerDocument.execCommand('selectAll');
    }
    // To the start or end of the whole text.
    const edge = proceed && !k.shift && !k.alt && ((k.meta && /^Arrow(Up|Down)$/.test(k.key)) || (k.ctrl && /^(Home|End)$/.test(k.key)));
    if (edge) {
      const end = k.key === 'ArrowDown' || k.key === 'End';
      if (target.isContentEditable) {
        const r = target.ownerDocument.createRange(), sel = target.ownerDocument.getSelection();
        r.selectNodeContents(target); r.collapse(!end);
        sel.removeAllRanges(); sel.addRange(r);
      } else if (target.setSelectionRange && target.selectionStart != null) { const at = end ? target.value.length : 0; target.setSelectionRange(at, at); }
    }
    target.dispatchEvent(new KeyboardEvent('keyup', init));
  }

  // What the browser does with a key on its own controls, which a key event
  // made in script does not set off: Space presses a button or flips a checkbox,
  // arrows step a number or range input, move through a radio group and a
  // <select>, Escape closes the open modal <dialog> or popover.
  function keyDefault(target, k, type) {
    const doc = target.ownerDocument;
    const fire = (el) => { el.dispatchEvent(new Event('input', { bubbles: true, composed: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    const arrow = /^Arrow(Up|Down|Left|Right)$/.exec(k.key)?.[1];
    const fwd = arrow === 'Up' || arrow === 'Right';
    if (k.key === ' ') {
      if (target.tagName === 'BUTTON' || target.tagName === 'SUMMARY' || /^(?:checkbox|radio|button|submit|reset)$/.test(type)) target.click();
    } else if (k.key === 'Escape') {
      const dlg = [...doc.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).at(-1);
      if (dlg) { if (dlg.dispatchEvent(new Event('cancel', { cancelable: true }))) dlg.close(); return; }
      let pop = null;
      try { pop = [...doc.querySelectorAll('[popover]:popover-open')].filter((p) => (p.getAttribute('popover') || 'auto') !== 'manual').at(-1); } catch {}
      pop?.hidePopover();
    } else if (target.disabled || target.readOnly) {
      // nothing more happens on a control that is switched off
    } else if (type === 'number' && (arrow === 'Up' || arrow === 'Down')) {
      const v = target.value;
      try { arrow === 'Up' ? target.stepUp() : target.stepDown(); } catch {}
      if (target.value !== v) fire(target);
    } else if (type === 'range' && (arrow || /^(?:Home|End|PageUp|PageDown)$/.test(k.key))) {
      const v = target.value, big = Math.max(1, Math.round(((+target.max || 100) - (+target.min || 0)) / 10 / (+target.step || 1)));
      try {
        if (k.key === 'Home') setNative(target, target.min || 0); else if (k.key === 'End') setNative(target, target.max || 100);
        else if (k.key === 'PageUp') target.stepUp(big); else if (k.key === 'PageDown') target.stepDown(big);
        else fwd ? target.stepUp() : target.stepDown();
      } catch {}
      if (target.value !== v) fire(target);
    } else if (type === 'radio' && arrow && target.name) {
      const group = [...(target.form || doc).querySelectorAll('input[type=radio]')].filter((r) => r.name === target.name && r.form === target.form && !r.disabled);
      const next = group[(group.indexOf(target) + (arrow === 'Down' || arrow === 'Right' ? 1 : -1) + group.length) % group.length];
      if (next && next !== target) { next.focus(); next.click(); }
    } else if (target.tagName === 'SELECT' && !target.multiple && (arrow === 'Up' || arrow === 'Down')) {
      const opts = [...target.options];
      let i = target.selectedIndex;
      do { i += arrow === 'Down' ? 1 : -1; } while (opts[i] && (opts[i].disabled || opts[i].parentElement?.disabled));
      if (opts[i]) { target.selectedIndex = i; fire(target); }
    }
  }

  // Position the caret or selection inside a plain input/textarea or contenteditable
  // editor for human_type: supports at ("start"|"end"|"cursor"), after, before, below,
  // and replace (with optional occurrence). Returns { mode, composer, desc, selected,
  // needNewline, value } so the panel can drive realistic keystrokes from there.
  function placeCaret(t = {}) {
    const hasTarget = t.ref != null || t.target != null || t.selector != null;
    const info = hasTarget
      ? prepField({ ref: t.ref, target: t.target, near: t.near, nth: t.nth, selector: t.selector, clear: !!t.clear, keyboardClear: true })
      : prepField({ clear: !!t.clear, keyboardClear: true });
    const el = info.el;
    if (!el) throw new Error('No editable field is focused. Click into an editor or pass ref/target.');
    const isPlain = info.kind === 'plain';
    const mode = isPlain ? 'plain' : 'rich';
    const anchor = t.replace || t.after || t.before || t.below || null;

    const pickIdx = (hits) => {
      if (!hits.length) throw new Error(`"${clip(anchor, 50)}" was not found in ${info.desc}. Nothing was changed.`);
      if (t.occurrence != null && t.occurrence !== '') {
        const raw = String(t.occurrence).trim().toLowerCase();
        if (raw === 'last' || raw === '-1') return hits[hits.length - 1];
        const n = Math.floor(Number(raw));
        if (!(n >= 1 && n <= hits.length)) throw new Error(`Only ${hits.length} match${hits.length === 1 ? '' : 'es'} for "${clip(anchor, 40)}" (requested occurrence ${t.occurrence}). Nothing was changed.`);
        return hits[n - 1];
      }
      if (hits.length > 1) throw new Error(`"${clip(anchor, 40)}" matches ${hits.length} places in ${info.desc}; pass occurrence (1–${hits.length}) or a more specific phrase. Nothing was changed.`);
      return hits[0];
    };

    let selected = false, needNewline = false;
    if (isPlain) {
      const val = String(el.value ?? '');
      if (anchor) {
        const low = val.toLowerCase(), q = anchor.toLowerCase();
        const hits = [];
        let pos = 0;
        while ((pos = low.indexOf(q, pos)) !== -1) { hits.push({ start: pos, end: pos + anchor.length }); pos += Math.max(1, anchor.length); }
        const m = pickIdx(hits);
        if (t.replace) { el.setSelectionRange(m.start, m.end); selected = true; }
        else if (t.before) { el.setSelectionRange(m.start, m.start); }
        else if (t.after) { el.setSelectionRange(m.end, m.end); }
        else if (t.below) {
          const nl = val.indexOf('\n', m.end);
          if (nl === -1) { el.setSelectionRange(val.length, val.length); needNewline = true; }
          else {
            const afterNl = nl + 1;
            const nextNl = val.indexOf('\n', afterNl);
            const nextLine = (nextNl === -1 ? val.slice(afterNl) : val.slice(afterNl, nextNl)).trim();
            if (!nextLine) el.setSelectionRange(afterNl, afterNl);
            else { el.setSelectionRange(nl, nl); needNewline = true; }
          }
        }
      } else if (t.at === 'start') {
        el.setSelectionRange(0, 0);
      } else if (t.at === 'end') {
        el.setSelectionRange(val.length, val.length);
      }
      return { mode, composer: !!info.composer, desc: info.desc, own: !!info.own, ref: info.ref, selected, needNewline, value: val };
    }

    // Contenteditable / rich editor: walk text nodes to map character offsets to DOM Ranges.
    const doc = el.ownerDocument, win = doc.defaultView || window, sel = win.getSelection();
    const root = el.isContentEditable ? el : (deepActive()?.isContentEditable ? deepActive() : el);
    const nodes = [];
    let full = '';
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const txt = node.nodeValue || '';
      if (!txt) continue;
      nodes.push({ node, start: full.length, end: full.length + txt.length });
      full += txt;
    }
    const locateOffset = (off) => {
      for (const n of nodes) {
        if (off >= n.start && off <= n.end) return { node: n.node, offset: off - n.start };
      }
      const last = nodes[nodes.length - 1];
      return last ? { node: last.node, offset: last.end - last.start } : { node: root, offset: 0 };
    };

    if (anchor) {
      const low = full.toLowerCase(), q = anchor.toLowerCase();
      const hits = [];
      let pos = 0;
      while ((pos = low.indexOf(q, pos)) !== -1) { hits.push({ start: pos, end: pos + anchor.length }); pos += Math.max(1, anchor.length); }
      const m = pickIdx(hits);
      const r = doc.createRange();
      const a = locateOffset(m.start), b = locateOffset(m.end);
      if (t.replace) {
        r.setStart(a.node, a.offset);
        r.setEnd(b.node, b.offset);
        selected = true;
      } else if (t.before) {
        r.setStart(a.node, a.offset);
        r.collapse(true);
      } else if (t.after) {
        r.setStart(b.node, b.offset);
        r.collapse(true);
      } else if (t.below) {
        // Place caret in an empty block right below the matched question block, else at end of the question block + newline.
        const block = b.node.parentElement?.closest('p,div,li,h1,h2,h3,h4,h5,h6,blockquote');
        const next = block && root.contains(block) && block !== root ? block.nextElementSibling : null;
        if (next && root.contains(next) && !next.textContent.trim()) {
          r.selectNodeContents(next);
          r.collapse(true);
        } else if (block && root.contains(block) && block !== root) {
          r.selectNodeContents(block);
          r.collapse(false);
          needNewline = true;
        } else {
          r.setStart(b.node, b.offset);
          r.collapse(true);
          needNewline = true;
        }
      }
      sel.removeAllRanges();
      sel.addRange(r);
      const rect = r.getBoundingClientRect?.();
      if (rect && (rect.top < 20 || rect.bottom > win.innerHeight - 20)) {
        (b.node.parentElement || root).scrollIntoView?.({ block: 'center', behavior: 'instant' });
      }
    } else if (t.at === 'start' || t.at === 'end') {
      const r = doc.createRange();
      r.selectNodeContents(root);
      r.collapse(t.at === 'start');
      sel.removeAllRanges();
      sel.addRange(r);
    }
    return { mode, composer: !!info.composer, desc: info.desc, own: !!info.own, ref: info.ref, selected, needNewline, value: full };
  }

  // Single keystroke op for Firefox (CDP-free) realistic typing.
  function humanOp(op = {}) {
    const el = deepActive() || document.body, doc = el.ownerDocument;
    if (op.op === 'char') {
      const ch = String(op.ch ?? '');
      if (!ch) return true;
      const parsed = TuffKeys.parse(ch === ' ' ? 'Space' : ch)[0] || { key: ch, keyCode: 0, code: '' };
      el.dispatchEvent(new KeyboardEvent('keydown', { key: parsed.key || ch, code: parsed.code || '', keyCode: parsed.keyCode || 0, bubbles: true, cancelable: true }));
      if ('value' in el && !el.isContentEditable) {
        if (!doc.execCommand('insertText', false, ch)) {
          const v = el.value, a = el.selectionStart ?? v.length, b = el.selectionEnd ?? v.length;
          setNative(el, v.slice(0, a) + ch + v.slice(b));
          el.setSelectionRange(a + ch.length, a + ch.length);
          el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: ch }));
        }
      } else if (!offered(el, 'insertText', ch)) {
        doc.execCommand('insertText', false, ch);
      }
      el.dispatchEvent(new KeyboardEvent('keyup', { key: parsed.key || ch, code: parsed.code || '', keyCode: parsed.keyCode || 0, bubbles: true }));
      return true;
    }
    if (op.op === 'key' || op.op === 'shortcut') {
      const k = String(op.keys || '');
      if (k === 'Backspace') {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', keyCode: 8, bubbles: true, cancelable: true }));
        if ('value' in el && !el.isContentEditable) {
          if (!doc.execCommand('delete')) {
            const v = el.value, a = el.selectionStart ?? v.length, b = el.selectionEnd ?? v.length;
            const from = a === b ? Math.max(0, a - 1) : a;
            setNative(el, v.slice(0, from) + v.slice(b));
            el.setSelectionRange(from, from);
            el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'deleteContentBackward', data: null }));
          }
        } else if (!offered(el, 'deleteContentBackward')) {
          doc.execCommand('delete');
        }
        el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Backspace', code: 'Backspace', keyCode: 8, bubbles: true }));
        return true;
      }
      if (k === 'Enter' || k === 'Shift+Enter') {
        const shift = k === 'Shift+Enter';
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, shiftKey: shift, bubbles: true, cancelable: true }));
        if ('value' in el && !el.isContentEditable) {
          if (!doc.execCommand('insertText', false, '\n')) {
            const v = el.value, a = el.selectionStart ?? v.length, b = el.selectionEnd ?? v.length;
            setNative(el, v.slice(0, a) + '\n' + v.slice(b));
            el.setSelectionRange(a + 1, a + 1);
            el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertLineBreak', data: null }));
          }
        } else {
          const it = shift ? 'insertLineBreak' : 'insertParagraph';
          if (!offered(el, it)) doc.execCommand(it);
        }
        el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, shiftKey: shift, bubbles: true }));
        return true;
      }
      if (op.op === 'shortcut' && el.isContentEditable) {
        const low = k.toLowerCase();
        if (/\+b$/.test(low)) doc.execCommand('bold');
        else if (/\+i$/.test(low)) doc.execCommand('italic');
        else if (/\+u$/.test(low)) doc.execCommand('underline');
        return true;
      }
    }
    return true;
  }

  // Text at the caret, over whatever is selected: what the DevTools protocol's
  // insertText does, for the site tools where there is none.
  function insertAtCaret(text) {
    const el = deepActive() || document.body, doc = el.ownerDocument, s = String(text ?? '');
    if (el.isContentEditable) {
      s.split('\n').forEach((line, i) => {
        if (i && !offered(el, 'insertParagraph')) doc.execCommand('insertParagraph');
        if (line && !offered(el, 'insertText', line)) doc.execCommand('insertText', false, line);
      });
      return true;
    }
    if (!('value' in el)) return false;
    const { value, selectionStart: from, selectionEnd: to } = el;
    const want = from == null ? s : value.slice(0, from) + s + value.slice(to);
    if (!doc.execCommand('insertText', false, s) || !TuffKeys.sameValue(el.value, want, true)) {
      setNative(el, want);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: s }));
    }
    return true;
  }

  // more: the panel sends the rest of the keys in later calls (it judges an
  // Enter or Space on its own first), so this part returns only its note; cont:
  // a later part, already being watched.
  async function key(t = {}) {
    if (t.cont) {}
    else if (t.ref || t.target) prepField({ ref: t.ref, target: t.target, near: t.near, nth: t.nth, clear: false, anyElement: true });
    else begin();
    enterNote = '';
    for (const k of TuffKeys.parse(t.keys)) {
      if (k.text) {
        const target = deepActive() || document.body;
        if (!target.ownerDocument.execCommand('insertText', false, k.text)) for (const ch of k.text) press(target, TuffKeys.parse(ch === ' ' ? 'Space' : ch)[0]);
        continue;
      }
      for (let i = 0; i < k.n; i++) press(deepActive() || document.body, k);
    }
    const said = enterNote;
    enterNote = '';
    if (t.more) return said;
    return `Pressed ${String(t.label ?? t.keys).trim()}${t.notes || ''}${said}` + await finish();
  }

  // Trusted key path: focus the ref (if any) and start watching for changes.
  // editable: the caller is about to paste, so something must take text —
  // a real Ctrl+V on a page with no field focused lands on whatever page
  // shortcut it triggers, and reports success.
  function keyPrep(t = {}) {
    if (t.ref || t.target) prepField({ ref: t.ref, target: t.target, near: t.near, nth: t.nth, clear: false, anyElement: true });
    else begin();
    if (t.editable) {
      // Only refuse what surely can't take a paste: nothing focused, or a
      // button-like control. Canvas apps, custom editors and cross-origin
      // frames keep focus on other elements and handle the paste themselves.
      const a = deepActive();
      const k = a && tag(a);
      const none = !a || ((a === a.ownerDocument.body || a === a.ownerDocument.documentElement) &&
        !a.isContentEditable && a.ownerDocument.designMode !== 'on');
      const control = k === 'button' || k === 'select' || k === 'a' || (k === 'input' && !!INPUT_ROLE[(a.type || '').toLowerCase()] && a.type !== 'search' && a.type !== 'number');
      if (none || control) throw new Error(`Nothing that takes text has focus on ${location.host}${control ? ` (focus is on ${describe(a)})` : ''}, so the paste would go nowhere. Pass ref or target for the field to paste into, and check this is the tab you meant.`);
    }
    return true;
  }

  // ── Caret keys the page swallowed ──
  // Home, End and their Meta/Ctrl forms say exactly where the caret lands. A
  // custom editor can take the key and leave the caret where it was (Craft's
  // title kept it mid-word, so the text typed next split "B|iology"), and the
  // key still reports "Pressed Home". caretMark notes the caret before a trusted
  // key; caretCheck says so when it didn't move but the browser's own handling
  // (Selection.modify, tried and undone) would have moved it.
  const MAC_KEYS = /Mac/i.test(navigator.userAgentData?.platform || navigator.platform || '');
  function caretMove(k) {
    if (k.text || k.alt) return null;
    const alter = k.shift ? 'extend' : 'move';
    if ((k.key === 'Home' || k.key === 'End') && !k.meta) return [alter, k.key === 'Home' ? 'backward' : 'forward', k.ctrl ? 'documentboundary' : 'lineboundary'];
    if (MAC_KEYS && k.meta && !k.ctrl && /^Arrow(Left|Right|Up|Down)$/.test(k.key)) {
      const back = k.key === 'ArrowLeft' || k.key === 'ArrowUp';
      return [alter, back ? 'backward' : 'forward', /Left|Right/.test(k.key) ? 'lineboundary' : 'documentboundary'];
    }
    return null;
  }
  const textControl = (el) => (tag(el) === 'textarea' || tag(el) === 'input') && (() => { try { return el.selectionStart != null; } catch { return false; } })();
  const selOf = (el) => el.getRootNode?.().getSelection?.() || el.ownerDocument.getSelection();
  function caretRead(el) {
    if (textControl(el)) return { s: el.selectionStart, e: el.selectionEnd, d: el.selectionDirection };
    const s = selOf(el);
    if (!s?.rangeCount || !el.contains(s.anchorNode)) return null;
    return { an: s.anchorNode, ao: s.anchorOffset, fn: s.focusNode, fo: s.focusOffset };
  }
  const caretSame = (a, b) => !!a && !!b && (a.an ? a.an === b.an && a.ao === b.ao && a.fn === b.fn && a.fo === b.fo : a.s === b.s && a.e === b.e);
  function caretRestore(el, c) {
    if (c.an) selOf(el).setBaseAndExtent(c.an, c.ao, c.fn, c.fo);
    else el.setSelectionRange(c.s, c.e, c.d);
  }
  // The text just before the caret, so the model sees where it sits.
  function caretContext(el, c) {
    let before = '';
    if (!c.an) before = String(el.value || '').slice(0, c.e);
    else {
      try { const r = el.ownerDocument.createRange(); r.selectNodeContents(el); r.setEnd(c.fn, c.fo); before = r.toString(); } catch {}
    }
    before = before.replace(/\s+/g, ' ');
    return before ? `after "${before.length > 30 ? '…' + before.slice(-30) : before}"` : 'at the start';
  }

  let caretMarked = null;
  function caretMark(t = {}) {
    caretMarked = null;
    const moves = TuffKeys.parse(t.keys).map(caretMove);
    if (!moves.length || moves.some((m) => !m)) return false;
    const el = deepActive();
    if (!el || !(textControl(el) || el.isContentEditable)) return false;
    const c = caretRead(el);
    if (!c) return false;
    caretMarked = { el, c, moves, keys: String(t.keys).trim() };
    return true;
  }
  // Selection.modify does not move the caret inside <input> or <textarea> in
  // Gecko (they keep their own editor selection). Compute the expected move on
  // text controls directly when needed.
  function textControlWouldMove(el, c, moves) {
    const val = String(el.value || ''), len = val.length, multi = tag(el) === 'textarea';
    let s = c.s, e = c.e, anchor = c.d === 'backward' ? e : s, focus = c.d === 'backward' ? s : e;
    for (const [alter, dir, unit] of moves) {
      let to;
      if (unit === 'documentboundary' || !multi) to = dir === 'backward' ? 0 : len;
      else if (dir === 'backward') to = focus === 0 ? 0 : val.lastIndexOf('\n', focus - 1) + 1;
      else { const nl = val.indexOf('\n', focus); to = nl < 0 ? len : nl; }
      if (alter === 'move') s = e = anchor = focus = to;
      else { focus = to; s = Math.min(anchor, focus); e = Math.max(anchor, focus); }
    }
    return s !== c.s || e !== c.e;
  }
  function caretCheck() {
    const m = caretMarked;
    caretMarked = null;
    if (!m || deepActive() !== m.el || !m.el.isConnected) return null;
    if (!caretSame(caretRead(m.el), m.c)) return null;
    // Would the browser have moved it? Try the same moves, then put the caret back.
    let moved = false;
    if (textControl(m.el) && tag(m.el) === 'input') {
      moved = textControlWouldMove(m.el, m.c, m.moves);
    } else {
      try {
        const s = selOf(m.el);
        for (const [alter, dir, unit] of m.moves) s.modify(alter, dir, unit);
        moved = !caretSame(caretRead(m.el), m.c);
        // Gecko's Selection.modify ignores <textarea> too: probe once to tell
        // "already at line edge" from "Selection.modify does not control it".
        if (!moved && textControl(m.el) && m.el.value.length > 0) {
          s.modify('move', m.c.e < m.el.value.length ? 'forward' : 'backward', 'character');
          if (caretSame(caretRead(m.el), m.c)) moved = textControlWouldMove(m.el, m.c, m.moves);
        }
      } catch { return null; } finally {
        try { caretRestore(m.el, m.c); } catch {}
      }
    }
    if (!moved) return null;
    return `${m.keys} didn't move the caret in ${describe(m.el)}: the page took the key and the caret is still ${caretContext(m.el, m.c)}, so text typed now would go there. ` +
      `Put the caret another way: to change the whole field, select it (${MAC_KEYS ? 'Meta' : 'Control'}+a) and type all of it again; otherwise click right at the spot.`;
  }

  // ── Scrolling ──

  const scrollable = (el) => {
    const s = styleOf(el);
    return (/(auto|scroll|overlay)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 4) ||
      (/(auto|scroll|overlay)/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 4);
  };
  // Scrolls along one axis: overflow lets it, and there is something to move.
  const scrollsOn = (el, axis) => /(auto|scroll|overlay)/.test(axis === 'x' ? styleOf(el).overflowX : styleOf(el).overflowY) &&
    (axis === 'x' ? el.scrollWidth > el.clientWidth + 4 : el.scrollHeight > el.clientHeight + 4);
  // Room left to move that way (sign 1: down or right). Right-to-left boxes count scrollLeft from 0 down.
  function roomFor(el, axis, sign) {
    if (axis === 'y') return sign > 0 ? el.scrollTop < el.scrollHeight - el.clientHeight - 1 : el.scrollTop > 1;
    const range = el.scrollWidth - el.clientWidth, rtl = styleOf(el).direction === 'rtl';
    const [lo, hi] = rtl ? [-range, 0] : [0, range];
    return sign > 0 ? el.scrollLeft < hi - 1 : el.scrollLeft > lo + 1;
  }
  // <body> is the page's scroller when <html> keeps its overflow to itself
  // (html{overflow:hidden} body{overflow:auto}): the window never moves then.
  const bodyScrolls = () => { const b = document.body, h = styleOf(document.documentElement);
    return !!b && b !== document.scrollingElement && (h.overflowX !== 'visible' || h.overflowY !== 'visible') && scrollable(b); };
  function pageScroller() {
    const se = document.scrollingElement || document.documentElement;
    return se.scrollHeight <= se.clientHeight + 4 && se.scrollWidth <= se.clientWidth + 4 && bodyScrolls() ? document.body : se;
  }
  // The area a wheel at el would move. With a direction, as a real wheel does:
  // an area that only scrolls the other way (a carousel under a "down"), or that
  // is already at its end that way, passes the scroll on to the one around it.
  // named: el was asked for by ref, and its own area is used even at its end.
  function scrollerFrom(el, dir, named) {
    const axis = !dir ? null : dir === 'left' || dir === 'right' ? 'x' : 'y';
    const sign = /^(down|bottom|right)$/.test(dir || '') ? 1 : -1;
    let near = null;
    for (; el && el !== document.documentElement; el = el.parentElement || el.parentNode?.host) {
      if (el.nodeType !== 1) continue;
      if (el === document.body && !bodyScrolls()) break;
      if (!axis) { if (scrollable(el)) return el; continue; }
      if (!scrollsOn(el, axis)) continue;
      if (named || roomFor(el, axis, sign)) return el;
      near ||= el;
    }
    const page = pageScroller();
    // Nowhere has room that way: the nearest area that scrolls this way says so for itself.
    return !axis || !near || roomFor(page, axis, sign) ? page : near;
  }

  const tickFrame = () => new Promise((r) => (document.hidden ? setTimeout(r, 16) : requestAnimationFrame(() => r())));

  // Controls that bring in the rest of a list that does not load by itself.
  const MORE_LABEL = /^(?:load|show|see|view)\s+(?:\d+\s+)?(?:more|older|next|all)\b|^more\s+(?:results|items|posts|comments|entries|rows)\b|^next\s+page\b|^older\b/i;
  const SCAN_MS = 4500, SCAN_MAX_MS = 9000;
  // Find text by scrolling for it: through a virtualized list (rows exist only
  // near the viewport), a feed that loads as its end is reached, sections that
  // render when scrolled near. Looks in the list that was named, then the page,
  // then the other scrolling areas in view; down first, then across.
  async function scrollFind(t, el) {
    const needle = clean(t.find).toLowerCase();
    if (!needle) throw new Error('scroll find needs non-empty text');
    const pageSc = pageScroller();
    const isPage = (sc) => sc === pageSc || sc === document.documentElement;
    const scrollersIn = (list, min) => list.filter((e) => e !== document.body && e !== document.documentElement && e.scrollHeight > e.clientHeight + min && scrollable(e) && visible(e))
      .sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight));
    let first;
    if (el) first = scrollable(el) ? el : scrollersIn([...el.querySelectorAll('*')], 80)[0] || scrollerFrom(el);
    else if (t.x != null && t.y != null) first = scrollerFrom(hitDeep(+t.x, +t.y).el);
    const others = scrollersIn(deepAll('*'), 120).filter((e) => viewRect(e));
    first ||= others[0] || pageSc;
    const queue = [first, ...(isPage(first) ? [] : [pageSc]), ...others.filter((e) => e !== first).slice(0, 2)];
    const q0 = performance.now(), hardEnd = q0 + SCAN_MAX_MS;
    let deadline = q0 + SCAN_MS;
    const home = new Map();
    // How far a search got that stopped for lack of time, down or across.
    const cut = new Map();
    // One scroller along one axis, from its start. True: the text is on the page now.
    const scan = async (sc, across) => {
      const page = isPage(sc), deep = hasHiddenText(page ? document.body : sc);
      const textOf = () => clean(page ? pageText(document.body || document.documentElement) : deep ? deepText(sc) : (sc.innerText || sc.textContent || '')).toLowerCase();
      const range = () => Math.max(0, across ? sc.scrollWidth - sc.clientWidth : sc.scrollHeight - sc.clientHeight);
      const go = (v) => {
        if (across) sc.scrollLeft = v; else sc.scrollTop = v;
        // Lists that draw on the scroll event get it now (the browser's own comes with the next frame).
        (page ? document : sc).dispatchEvent(new Event('scroll', { bubbles: page }));
      };
      let prev = textOf();
      if (prev.includes(needle)) return true;
      let max = range();
      if (max <= 0) return false;
      if (!home.has(sc)) home.set(sc, [sc.scrollLeft, sc.scrollTop]);
      const step = Math.max(100, Math.floor((across ? sc.clientWidth : page ? innerHeight : sc.clientHeight) * 0.75));
      let late = false, ended = false, pos = 0;
      // One that draws a frame later takes as long as the frames do, which a busy computer makes slow.
      for (let k = 0; k < 400 && performance.now() < (late ? hardEnd : deadline); k++) {
        go(pos);
        let cur = textOf();
        if (late || cur === prev) {
          // Not drawn in the event itself: a frame brings the browser's scroll
          // event, and a task after it the update a framework scheduled there.
          await tickFrame();
          await new Promise((r) => setTimeout(r, 0));
          const now = textOf();
          if (now !== cur) late = true;
          cur = now;
        }
        prev = cur;
        if (cur.includes(needle)) return true;
        max = range();
        if (pos >= max) {
          // The end, for now. A list that loads more, or a section that renders
          // when near, answers a moment later: wait for it, and go on if it grew.
          await settle(250, 700);
          const until = Math.min(hardEnd, performance.now() + 2500);
          while (range() <= max + 4 && performance.now() < until && loadingEl()) await settle(150, 400);
          if (textOf().includes(needle)) return true;
          if (range() <= max + 4) { ended = true; break; }
          max = range();
          deadline = Math.min(hardEnd, deadline + 1500);
        }
        pos = Math.min(max, pos + step);
      }
      if (!ended && !cut.has(sc)) cut.set(sc, across ? 'all the way down, but not all the way across,' : `only the first ${Math.round(pos)}px of ${Math.round(max)}px`);
      return false;
    };
    let hit = null, across = false;
    const tried = [];
    for (const sc of queue) {
      if (performance.now() >= deadline) break;
      tried.push(sc);
      if (await scan(sc, false)) { hit = sc; break; }
      // Down found nothing. A wide grid may hold it to the side: its row labels
      // in the first columns when it stands scrolled right, its far columns otherwise.
      if (sc.scrollWidth > sc.clientWidth + 80 && scrollable(sc)) {
        const [x, y] = home.get(sc) || [sc.scrollLeft, sc.scrollTop];
        if (x > 0) { sc.scrollLeft = 0; if (await scan(sc, false)) { hit = sc; break; } }
        sc.scrollTop = y;
        if (await scan(sc, true)) { hit = sc; across = true; break; }
      }
      const [x, y] = home.get(sc) || [sc.scrollLeft, sc.scrollTop];
      sc.scrollLeft = x; sc.scrollTop = y;
      (isPage(sc) ? document : sc).dispatchEvent(new Event('scroll', { bubbles: isPage(sc) }));
    }
    const whereOf = (sc) => (isPage(sc) ? 'the page' : describe(sc));
    if (!hit) {
      const sc = tried[0];
      const note = sc.querySelector('canvas') ? ' (This scrollable area draws on a canvas, so scroll find cannot read its text — use the site\'s find/select tool or scroll by direction.)' : '';
      // A list that grows only on request: say so, with the control that grows it.
      let more = '';
      for (const b of elements(document.body || document.documentElement)) {
        const role = roleOf(b);
        if (!isInteractive(b, role) || !visible(b)) continue;
        const name = nameOf(b, role);
        if (MORE_LABEL.test(name)) { more = ` More may load on request: ${describe(b)} is on the page; click it, then search again.`; break; }
      }
      const max = Math.max(0, sc.scrollHeight - sc.clientHeight);
      const also = tried.length > 1 ? ` (also looked in ${tried.slice(1).map(whereOf).join(' and ')})` : '';
      const text = cut.has(sc)
        ? `Ran out of time looking for "${t.find}": searched ${cut.get(sc)} of ${whereOf(sc)}${also}. It may be further on: use the page's own search or filter, or scroll further and read.${note}${more}`
        : `Scrolled through ${whereOf(sc)} (0–${Math.round(max)}px)${also} and did not find "${t.find}".${note}${more}`;
      return t.wheelProbe ? { text, moved: false, surface: false, settleMs: Math.round(performance.now() - q0) } : text;
    }
    // Centre the smallest element that says it.
    const page = isPage(hit);
    let best = null, bestLen = Infinity;
    for (const n of elements(page ? (document.body || document.documentElement) : hit)) {
      const txt = clean(n.innerText || n.textContent || '');
      if (!txt || txt.length >= bestLen || !txt.toLowerCase().includes(needle) || !visible(n)) continue;
      best = n; bestLen = txt.length;
    }
    if (best) {
      if (page) {
        best.scrollIntoView({ block: 'center', inline: across ? 'center' : 'nearest', behavior: 'instant' });
      } else {
        // Adjust only the inner scroller: scrollIntoView can also move the outer
        // page and unmount a virtualized row.
        const cr = hit.getBoundingClientRect();
        const br = best.getBoundingClientRect();
        const maxTop = Math.max(0, hit.scrollHeight - hit.clientHeight);
        const nextTop = hit.scrollTop + (br.top - cr.top) - (hit.clientHeight - br.height) / 2;
        hit.scrollTop = Math.max(0, Math.min(maxTop, Math.round(nextTop)));
        if (across) {
          const maxLeft = Math.max(0, hit.scrollWidth - hit.clientWidth);
          const nextLeft = hit.scrollLeft + (br.left - cr.left) - (hit.clientWidth - br.width) / 2;
          hit.scrollLeft = Math.max(0, Math.min(maxLeft, Math.round(nextLeft)));
        }
        hit.dispatchEvent(new Event('scroll', { bubbles: false }));
      }
      await tickFrame();
      await new Promise((r) => setTimeout(r, 0));
    }
    const max = Math.max(0, hit.scrollHeight - hit.clientHeight);
    const view = await snapshot({ mode: 'all', viewportOnly: true, maxChars: 5000 });
    const side = across ? `, ${Math.round(hit.scrollLeft)}/${Math.round(Math.max(0, hit.scrollWidth - hit.clientWidth))} across` : '';
    const head = `Found "${t.find}" in ${whereOf(hit)} at scroll ${Math.round(hit.scrollTop)}/${Math.round(max)}${side}`;
    if (t.wheelProbe) {
      return { text: head, snapshot: view, moved: true, surface: false, settleMs: Math.round(performance.now() - q0) };
    }
    return `${head}\n\nOn screen now:\n${view.split('\n').slice(2).join('\n').trim()}`;
  }

  async function scroll(t = {}) {
    const el = t.ref || t.target || t.selector ? resolve(t) : null;
    if (t.find != null && String(t.find).trim()) return scrollFind(t, el);
    // If both ref and a different target string were passed (with no direction),
    // treat target as the text to search inside that container rather than dropping it.
    if (el && t.ref && t.target && !t.direction && clean(t.target).toLowerCase() !== clean(nameOf(el)).toLowerCase()) {
      return scrollFind({ ...t, find: t.target }, el);
    }
    if (el && !t.direction) {
      begin();
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      focusTarget(el);
      const q0 = performance.now();
      const hint = scrollable(el) ? ' (scrollable container; pass direction or text:"..." to scroll inside it)' : '';
      const text = `Scrolled ${describe(el)}${lastNote} into view${hint}` + await finish(60, 300);
      return t.wheelProbe ? { text, moved: true, surface: !!opaqueSurface(el), settleMs: Math.round(performance.now() - q0) } : text;
    }
    const dir = t.direction || 'down';
    const cx = t.x == null ? innerWidth / 2 : +t.x, cy = t.y == null ? innerHeight / 2 : +t.y;
    if (!(cx >= 0 && cy >= 0 && cx <= innerWidth && cy <= innerHeight)) throw new Error(`Wheel centre (${cx}, ${cy}) is outside the ${innerWidth}×${innerHeight} viewport`);
    const hit = hitDeep(cx, cy).el;
    const surface = opaqueAt(cx, cy);
    // Inside the given element, else the scrollable area under the requested centre
    // (an open dialog's list scrolls, not the page behind it).
    const sc = el ? scrollerFrom(el, dir, true) : scrollerFrom(hit, dir);
    const page = sc === pageScroller() || sc === document.scrollingElement || sc === document.documentElement;
    const across = dir === 'left' || dir === 'right';
    const amt = +t.amount || Math.round((across ? (page ? innerWidth : sc.clientWidth) : (page ? innerHeight : sc.clientHeight)) * 0.85);
    const opts = { behavior: 'instant' };
    const y0 = sc.scrollTop, x0 = sc.scrollLeft, loadingWas = loadingEl(true);
    if (dir === 'top') sc.scrollTo({ top: 0, ...opts });
    else if (dir === 'bottom') sc.scrollTo({ top: sc.scrollHeight, ...opts });
    else if (dir === 'up') sc.scrollBy({ top: -amt, ...opts });
    else if (dir === 'left') sc.scrollBy({ left: -amt, ...opts });
    else if (dir === 'right') sc.scrollBy({ left: amt, ...opts });
    else sc.scrollBy({ top: amt, ...opts });
    // Infinite lists load more when they reach the bottom; opaque surfaces use paint timing.
    let settleMs = 0;
    const q0 = performance.now();
    if (!surface) {
      await settle(120, 900);
      // A list that answers reaching its end by loading more shows a spinner or
      // a "loading" line first: wait (bounded) for the rows, so this result has
      // them and not the spinner. Nothing newly loading: no wait.
      if ((dir === 'down' || dir === 'bottom') && loadingEl() && loadingEl() !== loadingWas) await loadWait();
      settleMs = Math.round(performance.now() - q0);
    }
    const max = Math.max(0, sc.scrollHeight - sc.clientHeight);
    let moved = sc.scrollTop !== y0 || sc.scrollLeft !== x0;
    const canvasScroll = !!(surface && (!moved || t.x != null || t.y != null));
    let wheel = null;
    if (!moved && surface && t.wheelFallback) {
      const deltaX = dir === 'left' ? -amt : dir === 'right' ? amt : 0;
      const deltaY = dir === 'up' || dir === 'top' ? -amt : dir === 'down' || dir === 'bottom' ? amt : 0;
      hit.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, clientX: cx, clientY: cy, deltaX, deltaY }));
      wheel = 'synthetic';
    }
    if (canvasScroll && !t.deferSurface) settleMs = await paintSettle(t.settle_ms);
    moved = sc.scrollTop !== y0 || sc.scrollLeft !== x0;
    const where = page ? 'the page' : describe(sc);
    const maxX = Math.max(0, sc.scrollWidth - sc.clientWidth), left = Math.abs(Math.round(sc.scrollLeft));
    const head = `Scrolled ${where} ${dir}; position ${across ? `${left}/${maxX} across${!roomFor(sc, 'x', dir === 'right' ? 1 : -1) ? (dir === 'right' ? ' (at the right end)' : ' (at the left end)') : ''}` : `${Math.round(sc.scrollTop)}/${max}${sc.scrollTop >= max - 2 ? ' (at bottom)' : ''}`}` +
      (moved ? '' : wheel ? ` — DOM position did not move; sent a ${wheel} wheel to ${describe(surface)} (visual outcome is not proven)` :
        ' — it did not move (nothing more that way, or the wrong scroll area: pass ref of the list to scroll it)');
    // What is on screen now, so the model can read on without a read_page.
    const view = await snapshot({ mode: 'all', viewportOnly: true, maxChars: 5000 });
    const text = `${head}\n\nOn screen now:\n${view.split('\n').slice(2).join('\n').trim()}`;
    return t.wheelProbe ? { text, moved, surface: canvasScroll, x: cx, y: cy, wheel, settleMs } : text;
  }

  let lastHover = null;
  function ancestorsOf(el) {
    const list = [];
    for (let e = el; e && e.nodeType === 1; e = e.parentElement || e.parentNode?.host) list.push(e);
    return list;
  }
  async function hover(t = {}) {
    const a = aim(t);
    registerShadowAncestors(a.el);
    begin();
    const nextChain = ancestorsOf(a.el);
    const nextSet = new Set(nextChain);
    const prev = lastHover && lastHover.isConnected ? lastHover : null;
    const prevChain = prev ? ancestorsOf(prev) : [];
    const prevSet = new Set(prevChain);
    if (prev && prev !== a.el) {
      mouse(prev, 'pointerout', a.lx, a.ly, { relatedTarget: a.el });
      mouse(prev, 'mouseout', a.lx, a.ly, { relatedTarget: a.el });
      for (const anc of prevChain) {
        if (nextSet.has(anc)) break;
        mouse(anc, 'pointerleave', a.lx, a.ly, { bubbles: false, relatedTarget: a.el });
        mouse(anc, 'mouseleave', a.lx, a.ly, { bubbles: false, relatedTarget: a.el });
      }
    }
    mouse(a.el, 'pointerover', a.lx, a.ly, { relatedTarget: prev });
    mouse(a.el, 'mouseover', a.lx, a.ly, { relatedTarget: prev });
    const entering = nextChain.filter((anc) => !prevSet.has(anc)).reverse();
    for (const anc of entering) {
      mouse(anc, 'pointerenter', a.lx, a.ly, { bubbles: false, relatedTarget: prev });
      mouse(anc, 'mouseenter', a.lx, a.ly, { bubbles: false, relatedTarget: prev });
    }
    mouse(a.el, 'pointermove', a.lx, a.ly, {});
    mouse(a.el, 'mousemove', a.lx, a.ly, {});
    lastHover = a.el;
    let diff = await (t.fast ? finish(50, 200) : finish());
    if (!t.fast && !diff) diff = await lateChanges();
    const r = roleOf(a.el);
    const menuTrigger = !!(r?.startsWith('menuitem') || a.el.hasAttribute('aria-haspopup') || a.el.getAttribute('aria-expanded') === 'false' || /[›▸►▶▾▼]\s*$/.test(nameOf(a.el, r)));
    const hint = !t.fast && menuTrigger && !/\n\n(New on screen|Changed):/.test(diff)
      ? '\n(No submenu appeared on hover — if it opens on click or uses CSS :hover, try click or menu.)'
      : '';
    return `Hovered ${a.desc}` + diff + (t.fast ? '' : titleTip(a.el)) + hint;
  }

  // One option of a <select> by its value or label: exact, else starts with, else contains.
  function nativeOption(el, value) {
    const want = clean(String(value)).toLowerCase();
    const opts = [...el.options];
    return opts.find((o) => o.value.toLowerCase() === want || clean(o.text).toLowerCase() === want)
      || opts.find((o) => clean(o.text).toLowerCase().startsWith(want)) || opts.find((o) => clean(o.text).toLowerCase().includes(want)) || null;
  }
  // A <select>, a <select multiple>, or a custom dropdown (see selectCustom).
  // On a <select multiple> one value is added to the selection, and several
  // ("Cheese, Olives") become the selection: one call per option is how a
  // single-value tool gets used, and it used to drop the option before it.
  async function selectOption(t = {}) {
    let el = resolve(t);
    if (el && tag(el) !== 'select') el = el.querySelector?.('select') || (tag(el) === 'label' ? el.control : null) || el;
    if (!el || tag(el) !== 'select') return selectCustom(t);
    const shut = blocker(el);
    if (shut) throw new Error(`${describe(el)} ${shut}`);
    if (el.disabled) throw new Error(`${describe(el)} is disabled.`);
    focusTarget(el);
    begin();
    const opts = [...el.options];
    const none = (v) => new Error(`No option "${v}". Options: ${opts.map((o) => clean(o.text)).join(' | ')}`);
    let picks = [nativeOption(el, t.value)], exactly = false;
    if (el.multiple && !picks[0]) {
      const parts = String(t.value).split(/\s*[,;|\n]\s*/).filter(Boolean);
      picks = parts.map((v) => { const o = nativeOption(el, v); if (!o) throw none(v); return o; });
      exactly = picks.length > 0;
    }
    if (!picks[0]) throw none(t.value);
    const off = picks.find((o) => o.disabled);
    if (off) throw new Error(`Option "${clean(off.text)}" is disabled.`);
    if (el.multiple) {
      if (exactly) for (const o of opts) o.selected = picks.includes(o); else picks[0].selected = true;
    } else { setNative(el, picks[0].value); picks[0].selected = true; }
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    const now = el.multiple ? ` — now selected: ${[...el.selectedOptions].map((o) => clean(o.text)).join(' | ') || 'nothing'}${exactly ? '' : ' (several at once: value "A, B" sets exactly those)'}` : '';
    return `Selected ${picks.map((o) => `"${clean(o.text)}"`).join(', ')} in ${describe(el)}${now}` + await finish();
  }

  // ── Custom dropdowns ──
  // The ARIA combobox / listbox pattern, whatever draws it (Radix, MUI, Headless
  // UI, React Select, Ant Design, downshift): a button or an input that opens a
  // list of role=option elements. select_option on one opens it, finds the
  // option by its label (typing the value first where the list is filtered or
  // fetched as you type), clicks it and reads back what the control then shows.
  function comboOf(el) {
    if (!el) return null;
    const hidden = standsFor.get(el);
    if (hidden?.isConnected) return hidden;
    if (tag(el) === 'label' && el.control) el = el.control;
    const is = (e) => e.getAttribute('role') === 'combobox' || /^(?:listbox|menu|tree|grid|dialog|true)$/.test(e.getAttribute('aria-haspopup') || '')
      || e.hasAttribute('aria-autocomplete') || (e.hasAttribute('aria-expanded') && e.hasAttribute('aria-controls'));
    return is(el) ? el : el.querySelector?.('[role=combobox],[aria-haspopup=listbox],[aria-autocomplete]') || null;
  }
  let combo = null;
  const comboBox = (el) => (visible(el) ? el : standIn(el) || el);
  // Options on show for a combobox: those in the list it names (aria-controls /
  // aria-owns), else every role=option on the page that was not there before it opened.
  function comboOptions() {
    const el = combo.el, doc = el.ownerDocument;
    const ids = `${el.getAttribute('aria-controls') || ''} ${el.getAttribute('aria-owns') || ''}`.split(/\s+/).filter(Boolean);
    const lists = ids.map((id) => doc.getElementById(id)).filter(Boolean);
    const isOption = (o) => /^(?:option|menuitemradio|menuitem|treeitem)$/.test(o.getAttribute?.('role') || '');
    let opts = [];
    for (const l of lists) for (const o of elements(l)) if (isOption(o) && visible(o)) opts.push(o);
    if (opts.length) return opts;
    for (const o of elements(document.body || document.documentElement)) if (o.getAttribute('role') === 'option' && visible(o)) opts.push(o);
    const fresh = opts.filter((o) => !combo.before.has(o));
    return fresh.length || !combo.wasOpen ? fresh : opts;
  }
  function comboInfo(t = {}) {
    const named = resolve(t);
    if (!named) throw new Error('select_option needs ref or target: the dropdown, or its label.');
    const sel = tag(named) === 'select' ? named : named.querySelector?.('select') || (tag(named) === 'label' && named.control && tag(named.control) === 'select' ? named.control : null);
    if (sel) return { native: true };
    const el = comboOf(named);
    if (!el) throw new Error(`${describe(named)}${lastNote} is not a dropdown: select_option takes a <select> or a combobox (a control that opens a list of options). Click it to see what it does.`);
    const box = comboBox(el), desc = describe(box) + lastNote;
    const shut = blocker(el);
    if (shut) throw new Error(`${desc} ${shut}`);
    if (isDisabled(el)) throw new Error(`${desc} is disabled.`);
    const before = new WeakSet();
    for (const o of elements(document.body || document.documentElement)) if (o.getAttribute('role') === 'option' && visible(o)) before.add(o);
    combo = { el, before, wasOpen: el.getAttribute('aria-expanded') === 'true' };
    combo.wasOpen = combo.wasOpen && comboOptions().length > 0;
    return { native: false, ref: refOf(box, 'combobox', nameOf(el, 'combobox')), desc, open: combo.wasOpen,
      // A field of its own to type the value into, which filters the list (or fetches it).
      typable: tag(el) === 'input' && !el.readOnly && el.getAttribute('aria-readonly') !== 'true' && visible(el) ? refOf(el) : null };
  }
  function optionFind({ value } = {}) {
    if (!combo?.el.isConnected) throw new Error('The dropdown is gone; read the page again.');
    const want = norm(value);
    const all = comboOptions().map((o) => { const name = nameOf(o, 'option'); return { o, name, key: labelKey(name) }; }).filter((x) => x.key);
    // An exact label, else the one option that starts with it, else the one that contains it.
    const starts = all.filter((x) => x.key.startsWith(want)), has = all.filter((x) => x.key.includes(want));
    const hit = all.find((x) => x.key === want) || (starts.length === 1 ? starts[0] : null) || (has.length === 1 ? has[0] : null);
    if (!hit) return { options: [...new Set(all.map((x) => x.name))].slice(0, 30), more: Math.max(0, all.length - 30), open: combo.el.getAttribute('aria-expanded') === 'true' };
    if (hit.o.getAttribute('aria-disabled') === 'true') throw new Error(`Option "${hit.name}" is disabled.`);
    return { ref: refOf(hit.o, 'option', hit.name), name: hit.name };
  }
  // What the control shows as chosen, and whether the option says it is selected.
  function comboValue({ ref } = {}) {
    const el = combo?.el;
    if (!el?.isConnected) return { shown: '' };
    const o = ref && byRef(ref);
    return { shown: (isField(el) && el.value) || comboShows(visible(el) ? el : comboBox(el)) || '', selected: o?.getAttribute?.('aria-selected') === 'true' || o?.getAttribute?.('aria-checked') === 'true', open: el.getAttribute('aria-expanded') === 'true' };
  }
  const noOption = (value, info, opt, typed) => `No option "${value}" in ${info.desc}` + (typed ? ` (after typing it to filter the list)` : '') + '. '
    + (opt.options.length ? `It offers: ${opt.options.join(' | ')}${opt.more ? ` …+${opt.more}` : ''}.` : 'Its list showed no options.');
  const pickedNote = (name, v) => (v.shown && norm(v.shown).includes(norm(name)) ? '' : v.selected ? ' (marked selected in its list, which is still open)'
    : v.shown ? ` — the control now shows "${clip(v.shown, 60)}": check that this is it` : '');
  // The trusted path (tools.js) clicks and types with real input and asks these for the words.
  const comboDone = ({ ref, name } = {}) => pickedNote(name, comboValue({ ref }));
  function comboMiss({ value, desc, typed } = {}) {
    const opt = optionFind({ value });
    return { open: !!opt.open, text: noOption(value, { desc }, opt, typed) };
  }
  const afterFirstLine = (r) => { const i = String(r).indexOf('\n'); return i < 0 ? '' : String(r).slice(i); };
  async function selectCustom(t = {}) {
    const info = comboInfo(t), value = String(t.value ?? '');
    if (!info.open) await click({ ref: info.ref });
    let opt = optionFind({ value }), typed = false;
    if (!opt.ref && info.typable) { await type({ ref: info.typable, text: value }); typed = true; opt = optionFind({ value }); }
    if (!opt.ref) {
      // Leave no list hanging open over the page.
      if (opt.open) { press(deepActive() || document.body, TuffKeys.parse('Escape')[0]); await settle(60, 300); }
      throw new Error(noOption(value, info, opt, typed) + (opt.open ? ' The list was closed again.' : ''));
    }
    const r = await click({ ref: opt.ref });
    return `Selected "${opt.name}" in ${info.desc}${pickedNote(opt.name, comboValue({ ref: opt.ref }))}` + afterFirstLine(r);
  }

  // ── Reading ──

  // Does the text under root live partly in shadow roots or same-origin
  // frames? innerText skips both, so pages built from web components (LMSes,
  // Salesforce, YouTube) or framed content read as nearly empty.
  function hasHiddenText(root) {
    for (const el of elements(root)) {
      if (shadowOf(el)?.childNodes.length) return true;
      if ((el.tagName === 'IFRAME' || el.tagName === 'FRAME') && frameDoc(el)?.body?.childNodes.length) return true;
    }
    return false;
  }

  // innerText that also reads shadow roots (through their slots) and
  // same-origin frames, in rendered order.
  function deepText(root) {
    const out = [];
    const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'svg', 'SVG']);
    // seen: whether text directly in this element is drawn (visibility is inherited, and a child can turn it back on).
    const walk = (n, seen) => {
      if (n.nodeType === 3) { if (seen) out.push(n.data.replace(/\s+/g, ' ')); return; }
      if (n.nodeType === 11) { n.childNodes.forEach((c) => walk(c, seen)); return; }
      if (n.nodeType !== 1 || SKIP.has(n.tagName) || n.id === HOST_ID || MIRROR.test(n.id)) return;
      if (n.tagName === 'BR') { out.push('\n'); return; }
      const st = styleOf(n);
      // Not rendered, as innerText has it: display:none, skipped contents, a closed <details>.
      if (st.display === 'none' || st.contentVisibility === 'hidden') return;
      const vis = st.visibility === 'visible';
      const cell = st.display === 'table-cell';
      const block = !cell && !st.display.startsWith('inline') && st.display !== 'contents';
      if (block) out.push('\n');
      const sr = shadowOf(n);
      if (n.tagName === 'IFRAME' || n.tagName === 'FRAME') { const d = frameDoc(n); if (d?.body) walk(d.body, true); }
      else if (n.tagName === 'SLOT') { const as = n.assignedNodes({ flatten: true }); (as.length ? as : [...n.childNodes]).forEach((c) => walk(c, c.nodeType === 3 ? slotSeen(c) : vis)); }
      else if (sr) sr.childNodes.forEach((c) => walk(c, vis));
      else if (n.tagName === 'DETAILS' && !n.open) { for (const c of n.children) if (c.tagName === 'SUMMARY') { walk(c, vis); break; } }
      else n.childNodes.forEach((c) => walk(c, vis));
      if (cell) out.push('\t'); else if (block) out.push('\n');
    };
    // A slotted text node is drawn as its own parent (the host) is, not as the slot.
    const slotSeen = (c) => !c.parentElement || styleOf(c.parentElement).visibility === 'visible';
    walk(root, root.nodeType !== 1 || styleOf(root).visibility === 'visible');
    return out.join('').replace(/ *\n */g, '\n').replace(/\t+\n/g, '\n');
  }

  function pageText(root) {
    return hasHiddenText(root) ? deepText(root) : (root.innerText || '');
  }

  function text({ maxChars = 15000, offset = 0, selector, query, any = false } = {}) {
    if (hiddenFrame()) return '';
    let root = selector ? document.querySelector(selector) : null;
    if (selector && !root) throw new Error(`No element matches ${selector}`);
    root ||= document.body;
    let t = pageText(root).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const head = `${document.title} — ${location.href}`;
    if (query) return `${head}\n\n${grep(t, query, maxChars, any)}`;
    const total = t.length;
    const start = Math.max(0, Math.floor(+offset || 0));
    if (start >= total && total > 0) return `${head}\n\n(offset ${start} is past end of text; total ${total} chars)`;
    const slice = t.slice(start, start + maxChars);
    const rem = total - (start + slice.length);
    const meta = start > 0 ? `[chars ${start}–${start + slice.length} of ${total}]\n` : '';
    const more = rem > 0 ? `\n… (${rem} more chars; pass offset:${start + slice.length}, query, a selector, or a larger max_chars)` : '';
    return `${head}\n\n${meta}${slice}${more}`;
  }
  // Lines that mention the query, best first, each with a line of context.
  // A paragraph without line breaks is one "line" to search and would be clipped
  // around the match, so long lines are cut at sentence ends first.
  function grep(t, query, maxChars, any = false) {
    const lines = t.split('\n').flatMap((l) => (l.length <= 500 ? [l] : l.split(/(?<=[.!?。！？])\s+/))).map((l) => l.trim());
    const terms = norm(query).split(' ').filter((w) => w.length > 1 || /\d/.test(w));
    if (!terms.length) throw new Error('Empty query');
    const score = (l) => { const x = l.toLowerCase(); return terms.filter((w) => x.includes(w)).length; };
    const scored = lines.map((l, i) => ({ i, n: l ? score(l) : 0 })).filter((x) => x.n);
    if (!scored.length) return `No lines mention "${query}". Try other words, or read the page.`;
    const top = Math.max(...scored.map((x) => x.n));
    if (!any && top < terms.length) return `No line contains every query term for "${query}" (${terms.length} terms). Partial matches are omitted; use any:true explicitly for a partial-word search.`;
    const need = any && top < terms.length ? Math.max(1, Math.ceil(terms.length / 2)) : top;
    const hits = scored.filter((x) => x.n >= need).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, 30).sort((a, b) => a.i - b.i);
    const out = [];
    let last = -2, size = 0;
    for (const h of hits) {
      const from = Math.max(0, h.i - 1), to = Math.min(lines.length - 1, h.i + 1);
      if (from > last + 1 && out.length) out.push('---');
      for (let k = Math.max(from, last + 1); k <= to; k++) {
        if (!lines[k]) continue;
        const l = (k === h.i ? '» ' : '  ') + clip(lines[k], 500);
        out.push(l); size += l.length;
      }
      last = to;
      if (size > maxChars) { out.push('…'); break; }
    }
    const note = top < terms.length ? ` (explicit any:true; no line has every word, showing lines with ${need}+ of ${terms.length})` : '';
    return `${hits.length} matching line${hits.length === 1 ? '' : 's'} for "${query}"${note}:\n${out.join('\n')}`;
  }

  // Text as a user perceives it: rendered text (shadow roots and frames
  // included) plus the labels of visible controls — a "Stop response" button
  // is often only an aria-label, which innerText never contains.
  // light: the caller knows the page keeps nothing in shadow roots or frames
  // (waitFor checks once and then watches what is added), so the labels are a
  // native query instead of a walk over every element. A wait polls this ten
  // times a second: two walks per poll were 28 ms at 17,000 elements.
  const LABEL_ATTRS = ['aria-label', 'title', 'placeholder', 'alt'];
  function onPage(txt, light = false) {
    if (hiddenFrame()) return false;
    const want = String(txt).toLowerCase();
    const root = document.body || document.documentElement;
    if ((root.innerText || '').toLowerCase().includes(want)) return true;
    const says = (el) => LABEL_ATTRS.some((at) => { const v = el.getAttribute(at); return !!v && v.toLowerCase().includes(want); }) && visible(el);
    if (light) {
      for (const el of root.querySelectorAll('[aria-label],[title],[placeholder],[alt]')) {
        if (says(el) && !el.closest(`#${HOST_ID},[id^="accessibility_dom"],template,noscript`)) return true;
      }
      return false;
    }
    for (const el of elements(root)) if (says(el)) return true;
    return hasHiddenText(root) && deepText(root).toLowerCase().includes(want);
  }

  // Waiting for something to go presumes it is there: when it isn't yet (the
  // reply hasn't started streaming), give it a moment to show up first instead
  // of answering "gone" at once.
  const GONE_GRACE = 1500;
  // How much text the page holds: its own, plus that of the shadow roots
  // and same-origin frames the last walk found (textContent stops at both).
  let textRoots = null, textRootsAt = 0;
  function textSize() {
    const body = document.body || document.documentElement;
    const now = performance.now();
    if (!textRoots || now - textRootsAt > 2000) {
      textRoots = []; textRootsAt = now;
      for (const el of elements(body)) {
        const sr = shadowOf(el);
        if (sr) textRoots.push(sr);
        else if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') { const d = frameDoc(el); if (d?.body) textRoots.push(d.body); }
      }
    }
    let n = body.textContent.length;
    for (const r of textRoots) n += r.isConnected === false ? 0 : r.textContent.length;
    return n;
  }
  // What a page shows while it is still working on an answer: aria-busy, or a
  // Stop control (chat apps turn Send into one for as long as a reply streams).
  function busySign() {
    for (const el of document.querySelectorAll('[aria-busy="true"]')) if (el.id !== HOST_ID && visible(el)) return 'part of it is marked busy';
    let seen = 0;
    for (const el of document.querySelectorAll('button,[role=button]')) {
      if (++seen > 600) break;
      const name = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim();
      if (name.length <= 40 && /^stop\b/i.test(name) && !el.disabled && visible(el)) return `a "${clean(name)}" control is showing`;
    }
    return '';
  }
  // Text that is still arriving: wait until the amount of it has stood still
  // for `quiet` ms. The amount, not the mutations: a clock or a counter that
  // rewrites itself in place is busy for ever and says nothing new.
  const TEXT_JITTER = 2;
  async function textStable({ quiet = 1200, timeout = 60000 } = {}) {
    const nap = (ms) => new Promise((r) => setTimeout(r, ms));
    if (!tail) tailStart('wait');
    const t0 = performance.now();
    let base = textSize(), last = t0, moved = false;
    for (;;) {
      await nap(Math.max(50, Math.min(200, quiet / 4)));
      const now = performance.now(), n = textSize();
      if (Math.abs(n - base) > TEXT_JITTER) { base = n; last = now; moved = true; }
      const done = now - last >= quiet;
      if (done || now - t0 >= timeout) {
        return { ok: done, moved, ms: Math.round(now - t0), quietMs: Math.round(now - last), busy: busySign(), actedAt: tailAt, from: tailFrom };
      }
    }
  }
  const NEVER_SHOWN = /^(?:SCRIPT|STYLE|TEMPLATE|META|LINK|BASE|TITLE|HEAD|NOSCRIPT|OPTION|OPTGROUP|DATALIST|SOURCE|TRACK|PARAM)$/;
  async function waitFor({ text: txt, selector, timeout = 5000, gone = false, idle = false, stable = false, quiet } = {}) {
    const cap = Math.min(timeout, 300000);
    if (stable) return textStable({ quiet, timeout: cap });
    if (idle && !txt && !selector) {
      await settle(350, cap);
      return 'Page DOM is idle';
    }
    // Whether the page keeps text in shadow roots or same-origin frames takes a
    // walk over every element to know. Looked up when the wait begins, again
    // every second, and in between only inside what the page has added since.
    let deep = null, deepAt = 0;
    const grown = [];
    const light = () => {
      const now = performance.now();
      if (deep == null || deep || now - deepAt > 1000) { deep = hasHiddenText(document.body || document.documentElement); deepAt = now; }
      else if (grown.length) deep = grown.some((n) => n.isConnected && hasHiddenText(n));
      grown.length = 0;
      return !deep;
    };
    // A selector counts when something it matches is shown (in shadow roots too):
    // an overlay hidden by a class is gone, a toast rendered hidden has not come.
    // What is never drawn (a script, a list's option) counts by being there.
    const seen = (e) => NEVER_SHOWN.test(e.tagName) || visible(e);
    const present = () => (selector ? deepAll(selector).some(seen) : onPage(txt, light()));
    const hiddenOnes = () => (selector ? deepAll(selector).length : 0);
    // The shadow roots deepAll looks in are the ones a walk has met: meet them all once.
    if (selector) for (const _ of elements(document.body || document.documentElement));
    const what = selector || `"${txt}"`;
    const until = (want, ms) => new Promise((res) => {
      if (present() === want) return res(true);
      let queued = 0;
      // Streaming pages mutate constantly: test at most every 100ms.
      const mo = new MutationObserver((muts) => {
        // Too much to look through piece by piece: the next poll walks the page again.
        if (!selector && deep === false) for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) { if (grown.length < 200) grown.push(n); else deep = null; }
        // Components that arrive bring their shadow roots: watched and searched too.
        if (selector) adopt(muts, mo, OPTS);
        if (queued) return;
        queued = setTimeout(() => { queued = 0; if (present() === want) end(true); }, 100);
      });
      const timer = setTimeout(() => end(present() === want), ms);
      // Shown or hidden by a transition or a media query, with no change to the DOM.
      const poll = selector ? setInterval(() => { if (!queued && present() === want) end(true); }, 250) : 0;
      function end(ok) { mo.disconnect(); clearTimeout(timer); clearTimeout(queued); clearInterval(poll); res(ok); }
      observeAll(mo, OPTS);
    });
    const OPTS = { subtree: true, childList: true, characterData: true, attributes: true };
    const t0 = performance.now();
    if (!gone) {
      if (present()) return `Found ${what} (it was already on the page when the wait began — if you meant new content, wait for text only it contains)`;
      if (await until(true, cap)) return `Found ${what}`;
      const n = hiddenOnes();
      return `Timed out waiting for ${what}` + (n ? `: ${n} element${n === 1 ? ' matches' : 's match'} it, but none is shown (hidden, or of no size). If it is never meant to be seen, wait for text or idle instead.` : '');
    }
    if (!present()) {
      if (!(await until(true, Math.min(GONE_GRACE, cap)))) {
        const n = hiddenOnes();
        return n ? `${what} was not shown (${n} matching element${n === 1 ? ' is' : 's are'} on the page, all hidden, and none showed within ${GONE_GRACE / 1000}s, so there was nothing to wait out)`
          : `${what} was not on the page (it did not appear within ${GONE_GRACE / 1000}s, so there was nothing to wait out)`;
      }
    }
    const left = Math.max(0, cap - (performance.now() - t0));
    if (!(await until(false, left))) return `Timed out waiting for ${what} to disappear`;
    // Still in the page's code but no longer shown: gone, as far as anyone can see.
    return selector && hiddenOnes() ? `${what} is hidden now (still in the page's code, no longer shown), so it is gone` : `${what} is gone`;
  }

  function viewport() {
    return { w: innerWidth, h: innerHeight, dpr: devicePixelRatio };
  }

  // Only actions on a drawing surface wait this way; keepWatch preserves the DOM
  // observer for an immediate non-blocking changes() check right after paint settles.
  async function paintSettle(ms, keepWatch = false) {
    if (!keepWatch) endWatch();
    const started = performance.now();
    if (ms != null) {
      const delay = Math.max(0, Math.min(400, +ms || 0));
      if (delay) await new Promise((r) => setTimeout(r, delay));
    } else if (document.hidden) {
      await new Promise((r) => setTimeout(r, 40));
    } else {
      const frames = new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await Promise.race([frames, new Promise((r) => setTimeout(r, 120))]);
    }
    return Math.round(performance.now() - started);
  }

  function layoutFingerprint() {
    let hash = 2166136261, n = 0;
    const add = (s) => { for (let i = 0; i < s.length; i++) hash = Math.imul(hash ^ s.charCodeAt(i), 16777619); };
    // (elements() never yields the agent's own overlay.)
    for (const el of elements(document.body || document.documentElement)) {
      if (el.tagName !== 'CANVAS' && !isInteractive(el, roleOf(el))) continue;
      const r = inView(el);
      if (!r) continue;
      // 8 px buckets: a 1 px jitter somewhere on the page shouldn't make every view stale.
      add(`${el.tagName}:${Math.round(r.x / 8)},${Math.round(r.y / 8)},${Math.round(r.w / 8)},${Math.round(r.h / 8)};`);
      if (++n >= 100) break;
    }
    return (hash >>> 0).toString(36);
  }

  function viewMeta() {
    return { url: location.href, documentId: DOCUMENT_ID, viewport: viewport(), scroll: { x: scrollX, y: scrollY }, layout: layoutFingerprint() };
  }

  function autoView() {
    const host = location.hostname.replace(/^www\./, '');
    const known = /(^|\.)(excalidraw\.com|tldraw\.com|figma\.com|miro\.com|diagrams\.net|draw\.io)$/.test(host);
    let largest = null;
    for (const c of document.querySelectorAll('canvas')) {
      if (!visible(c)) continue;
      const r = viewRect(c);
      if (!r) continue;
      const area = r.w * r.h;
      if (!largest || area > largest.area) largest = { c, r, area };
    }
    if (!largest || largest.r.w < 100 || largest.r.h < 100) return { visual: false, reason: 'no dominant canvas' };
    let shell = null;
    for (let e = largest.c, k = 0; e && k < 8; e = e.parentElement || e.parentNode?.host, k++) {
      if (e.getAttribute?.('role') === 'application' || /(?:^|[\s_-])(app|application|editor|workspace|whiteboard)(?:$|[\s_-])/i.test(`${e.id || ''} ${typeof e.className === 'string' ? e.className : ''}`)) { shell = e; break; }
    }
    shell ||= document.querySelector('[role=application]');
    const large = largest.r.w >= 320 && largest.r.h >= 200 && largest.area >= innerWidth * innerHeight * 0.25;
    const visual = (known || (large && !!shell)) && !/(^|\.)canva\.com$/.test(host);
    return { visual, reason: visual ? known ? 'known canvas application' : 'large canvas in an application shell' : 'DOM content remains useful' };
  }

  // The largest visible canvas or SVG of at least 300×200 in view, for the
  // panel to capture once when one appears after an action (a visual task
  // opened). key: what makes it "the same surface" (page, headings, size).
  const SURFACE_SETTLE_MS = 800;
  // A page that slides or zooms its new content in is caught mid-move otherwise: the
  // points measured on that capture sit a few pixels off, and the view is out of date
  // once the move ends (7 refusals in one 40-task run). Only moves about to end are
  // waited for: not a spinner, a scroll-driven effect or a slow pan.
  async function stoodStill(el) {
    const moving = document.getAnimations().filter((a) => {
      const t = a.effect?.target;
      if (a.playState !== 'running' || !t || !within(t, el)) return false;
      const left = (a.effect.getComputedTiming().endTime - (a.currentTime || 0)) / Math.abs(a.playbackRate || 1);
      return Number.isFinite(left) && left > 0 && left <= SURFACE_SETTLE_MS;
    });
    if (!moving.length) return false;
    await Promise.race([Promise.allSettled(moving.map((a) => a.finished)), new Promise((r) => setTimeout(r, SURFACE_SETTLE_MS + 50))]);
    return true;
  }
  function largestSurface() {
    let best = null;
    for (const el of document.querySelectorAll('canvas, svg')) {
      if (el.ownerSVGElement || !visible(el)) continue;
      const r = viewRect(el);
      if (!r || r.w < 300 || r.h < 200) continue;
      if (!best || r.w * r.h > best.r.w * best.r.h) best = { el, r };
    }
    return best;
  }
  // True once the page's drawings have stopped moving (a palette scrolling to the
  // category just clicked), false when it has none: a picture taken sooner shows
  // things where they no longer are.
  const STILL = { gap: 60, same: 2, cap: 900 };
  async function surfaceStill() {
    const s = largestSurface();
    if (!s) return false;
    const where = () => [...document.querySelectorAll('svg')].filter((e) => !e.ownerSVGElement && visible(e)).flatMap((e) => [...e.querySelectorAll('g')].slice(0, 12))
      .map((g) => { const r = g.getBoundingClientRect(); return `${Math.round(r.x)},${Math.round(r.y)}`; }).join();
    await stoodStill(s.el);
    const end = performance.now() + STILL.cap;
    for (let was = where(), same = 0; same < STILL.same && performance.now() < end;) {
      await new Promise((r) => setTimeout(r, STILL.gap));
      const now = where();
      same = now === was ? same + 1 : 0;
      was = now;
    }
    return true;
  }
  async function surfaceAppeared() {
    if (/(^|\.)canva\.com$|^docs\.google\.com$/.test(location.hostname)) return null;
    let best = largestSurface();
    if (best && await stoodStill(best.el)) best = largestSurface();
    if (!best) return null;
    const { el, r } = best;
    // Interactive DOM controls positioned over the surface (e.g. map pin buttons
    // on a canvas) must be clicked by ref, not coordinates aimed at the canvas.
    const overlays = [];
    for (const m of markable()) {
      if (m.el === el || within(el, m.el)) continue;
      if (m.r.cx >= r.x && m.r.cx <= r.x + r.w && m.r.cy >= r.y && m.r.cy <= r.y + r.h) {
        overlays.push(refOf(m.el, m.role || tag(m.el), nameOf(m.el, m.role)));
      }
    }
    // rect: the part of it in view, for the panel to crop the capture to.
    return { key: `${location.pathname}|${visibleHeadings()}|${tag(el)}|${Math.round(r.w / 20)}x${Math.round(r.h / 20)}`, desc: describe(el),
      rect: { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.w.toFixed(2), h: +r.h.toFixed(2) }, viewport: { w: innerWidth, h: innerHeight },
      ...(overlays.length ? { overlays: overlays.slice(0, 20), overlayCount: overlays.length } : {}) };
  }

  // ── Screenshot labels: a ref tag on every clickable element in view ──
  function markable(max = 120) {
    const out = [], boxes = new Map(), t0 = performance.now();
    let n = 0;
    for (const el of elements(document.body || document.documentElement)) {
      if ((++n & 255) === 0 && performance.now() - t0 > 120) break;
      const role = roleOf(el);
      if (!isInteractive(el, role)) continue;
      const r = inView(el);
      if (!r || r.w < 4 || r.h < 4 || !(onTop(el, r) || strokeOnTop(el))) continue;
      // Scrolled out of its list: where it would be shows bare page, which onTop lets through.
      if (clippedOut(el, r, boxes)) continue;
      // Skip a child that just repeats its interactive parent's box.
      const p = out[out.length - 1];
      if (p && within(p.el, el) && Math.abs(p.r.x - r.x) < 5 && Math.abs(p.r.y - r.y) < 5 && Math.abs(p.r.w - r.w) < 8 && Math.abs(p.r.h - r.h) < 8) continue;
      out.push({ el, role, r });
      if (out.length >= max) break;
    }
    return out;
  }

  async function capturePrep({ labels = true } = {}) {
    const meta = viewMeta();
    // The tags are drawn on the image and the refs are in the latest snapshot;
    // the legend names the first of them and stops at this size.
    let legend = '', refs = 0;
    if (labels) {
      const list = markable();
      refs = list.length;
      // The legend first: reading names after the tags are drawn lays the page out again.
      named(() => {
        for (const m of list) {
          const l = line(m.el, m.role || tag(m.el), nameOf(m.el, m.role));
          if (legend.length + l.length > 3000) { legend += '\n…'; break; }
          legend += (legend ? '\n' : '') + l;
        }
      });
      fx.marks(list.map((m) => ({ r: m.r, ref: refOf(m.el) })));
    }
    await fx.capture(true);
    // Few refs, or a canvas that dominates the page: the panel adds a coordinate grid to the model's copy.
    const root = document.scrollingElement || document.documentElement;
    // flat: nothing to scroll sideways and no pinch zoom, so a hidden tab's capture may be scaled (tools.js scaledClip).
    return { ...meta, flat: root.scrollWidth <= root.clientWidth && (visualViewport?.scale ?? 1) === 1, vp: meta.viewport, legend, refs, canvas: labels ? autoView().visual : false };
  }
  function captureDone() { fx.capture(false); return true; }

  // Fills a shadow root of ours. WebKit holds an extension's <style> to the page's own
  // security policy, and a shop that bans inline styles left the pill's logo as wide as
  // the page; an adopted sheet is exempt. <style> is for a browser that won't adopt one from here.
  // For the same reason the markup must not use style="…".
  function fillRoot(root, css, html) {
    root.innerHTML = html;
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      root.adoptedStyleSheets = [sheet];
      if (root.adoptedStyleSheets.length) return;
    } catch { /* below */ }
    const style = document.createElement('style');
    style.textContent = css;
    root.prepend(style);
  }

  // ── Visual feedback: soft edge glow + animated pill + ghost cursor, all pointer-events: none ──
  // The pill's two small buttons are the exception: Stop, and Take over (pause
  // the run so the user can work on the page; then Continue). They answer only a
  // real user's press (isTrusted, in a closed shadow root the page can't reach)
  // and only send to the panel, which checks the run's key and the tab. The
  // agent's own input never reaches them: hit tests look through them (topAt),
  // and the panel locks them (lock) before it sends trusted pointer input, so a
  // click aimed under the pill goes to the page. The panel also drops a press
  // that matches the agent's own last click or key (tools.js ownPress).
  const fx = (() => {
    let host, root, cursorEl, frame, pill, pillIn, labelEl, marksEl, goBtn, stopBtn, hideT, widthT, thruT, orphanT, shown = false, curLabel = 'Working';
    // key: the run’s (the panel checks it); held: paused for the user; keyUntil: the agent is sending input.
    let pillKey = '', held = false, keyUntil = 0, sending = false;
    // Soft diffused edge glow (no hard square hairline) so it wraps cleanly inside
    // rounded browser viewports (Arc, Zen, Tuff) and reads on both light and dark pages.
    const css = `
      :host { all: initial; }
      .frame { position: fixed; inset: 0; pointer-events: none; opacity: 0; border-radius: 12px;
        box-shadow: inset 0 0 18px 2px rgb(var(--glow) / .22), inset 0 0 48px 6px rgb(var(--glow) / .09), inset 0 0 22px 1px rgba(0,0,0,.34);
        transition: opacity .3s ease; }
      .frame.on { opacity: 1; animation: breathe 2.8s ease-in-out infinite; }
      @keyframes breathe { 50% {
        box-shadow: inset 0 0 26px 4px rgb(var(--glow) / .32), inset 0 0 64px 10px rgb(var(--glow) / .14), inset 0 0 28px 2px rgba(0,0,0,.44);
      } }
      .pill { position: fixed; left: 50%; bottom: 18px; transform: translate(-50%, 12px); opacity: 0; pointer-events: none;
        box-sizing: border-box; display: inline-flex; align-items: center; padding: 1.5px; max-width: calc(100vw - 40px);
        border-radius: 999px;
        box-shadow: 0 12px 32px -8px rgba(0,0,0,.65);
        transition: opacity .25s ease, transform .35s cubic-bezier(.16,1,.3,1), width .32s cubic-bezier(.16,1,.3,1); }
      .pill.on { opacity: 1; transform: translate(-50%, 0); }
      .pill-rim { position: absolute; inset: 0; border-radius: 999px; pointer-events: none; }
      .pill-rim { overflow: hidden; background: rgba(255,255,255,.11); }
      .pill-rim i { position: absolute; top: 0; left: 0; display: block; border-radius: 50%;
        offset-path: inset(0 round 17px); offset-rotate: 0deg; animation: pillOrbit 3.4s linear infinite; will-change: offset-distance; }
      .pill-rim i { width: 52px; height: 52px;
        background: radial-gradient(circle, #ffffff 0%, rgb(var(--glow) / .88) 22%, rgb(var(--glow) / .32) 52%, transparent 74%); }
      .pill-rim .t2 { width: 46px; height: 46px; opacity: .62; animation-delay: -.09s; }
      .pill-rim .t3 { width: 40px; height: 40px; opacity: .32; animation-delay: -.19s; }
      @keyframes pillOrbit { from { offset-distance: 0%; } to { offset-distance: 100%; } }
      .pill-in { position: relative; z-index: 1; box-sizing: border-box; width: 100%; min-width: 0; overflow: hidden;
        display: flex; align-items: center; gap: 9px; height: 32px; padding: 0 13px 0 12px; border-radius: 999px;
        font: 600 12px/1 -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif; letter-spacing: -.01em;
        color: #ececef; background: rgba(14,14,17,.94); backdrop-filter: blur(12px); }
      .pill .logo { width: 15px; height: 13.5px; flex: none; display: block; }
      .ctl { display: none; align-items: center; gap: 4px; margin-right: -8px; flex: none; }
      .pill.has-ctl .ctl { display: flex; }
      .pill.has-ctl .brand, .pill.has-ctl .s1 { display: none; }
      .pb { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; height: 22px; padding: 0 9px; border-radius: 999px;
        pointer-events: auto; cursor: pointer; white-space: nowrap; color: #ececef; background: rgba(255,255,255,.1);
        font: 600 11.5px/1 -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif; letter-spacing: -.01em;
        transition: background .15s ease; }
      .pb:hover { background: rgba(255,255,255,.2); }
      .pb.stop:hover { background: rgba(255,92,92,.34); }
      .pb:active { background: rgba(255,255,255,.28); }
      .pb:focus-visible { outline: 2px solid #ececef; outline-offset: 1px; }
      .pb[aria-disabled="true"] { opacity: .55; cursor: default; }
      .pill:not(.on) .pb, .pill.thru .pb { pointer-events: none; }
      .pill:not(.on) .ctl { visibility: hidden; }
      .pill.held .dot { display: none; }
      .pill.held .pill-rim i { animation-play-state: paused; }
      /* The run finished: a check in place of the dot, and the light on the rim fades out. */
      .tick { display: none; width: 12px; height: 12px; flex: none; margin-left: -3px; }
      .tick path { stroke-dasharray: 1; animation: tickIn .34s .2s cubic-bezier(.16,1,.3,1) backwards; }
      @keyframes tickIn { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
      .pill.done .tick { display: block; }
      .pill.done .dot { display: none; }
      .pill.done .label { color: #ececef; }
      .pill-rim i { transition: opacity .3s ease; }
      .pill.done .pill-rim i { opacity: 0; }
      .pill.done .brand, .pill.done .s1 { animation: labelFade .2s .09s ease backwards; }
      .pill.done > .pill-in > .label { animation-delay: .09s; }
      /* What the pill said until then, fading out over it while it narrows. */
      .was { position: absolute; left: 0; top: 0; height: 100%; box-sizing: border-box; display: flex; align-items: center; gap: 9px; padding: 0 13px 0 12px;
        pointer-events: none; animation: labelOut .09s linear forwards; }
      .was .logo { visibility: hidden; }
      .was .pb { pointer-events: none !important; }
      @keyframes labelOut { to { opacity: 0; } }
      @keyframes labelFade { from { opacity: 0; } to { opacity: 1; } }
      .pill .sep { width: 1px; height: 13px; background: rgba(255,255,255,.14); flex: none; }
      .label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #9898a0; max-width: min(72ch, calc(100vw - 170px)); min-width: 0;
        font: 450 12px/1.2 -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif; letter-spacing: 0; }
      .pill.has-ctl .label { max-width: min(60ch, calc(100vw - 230px)); }
      .pill.held .label { color: #ececef; }
      .label.swap { animation: labelIn .26s cubic-bezier(.16,1,.3,1) both; }
      @keyframes labelIn { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
      .dot { width: 5.5px; height: 5.5px; border-radius: 50%; background: #ececef; flex: none; animation: blink 1s steps(2) infinite; }
      @keyframes blink { 0% { opacity: 1; } 100% { opacity: 0; } }
      .cursor { --x: -40px; --y: -40px; position: fixed; left: 0; top: 0; width: 22px; height: 22px; pointer-events: none; opacity: 0; will-change: transform, opacity;
        transform: translate3d(var(--x), var(--y), 0) scale(.84); transform-origin: 4px 3px;
        transition: transform var(--cdur, .36s) var(--cease, cubic-bezier(.22,1,.36,1)), opacity .24s ease;
        filter: drop-shadow(0 3px 6px rgba(0,0,0,.42)); }
      .cursor.on { opacity: 1; transform: translate3d(var(--x), var(--y), 0) scale(1); }
      .cursor.tap svg { animation: ctap .24s cubic-bezier(.22,1,.36,1); }
      .cursor svg { width: 100%; height: 100%; display: block; transform-origin: 4px 3px; }
      @keyframes ctap { 0% { transform: scale(1); } 40% { transform: scale(.82); } 100% { transform: scale(1); } }
      :host(.cap) .frame, :host(.cap) .pill, :host(.cap) .cursor, :host(.cap) .ripple { visibility: hidden; transition: none; animation: none; }
      .marks { position: fixed; inset: 0; pointer-events: none; }
      .mk { position: absolute; box-sizing: border-box; border: 1.5px solid var(--c); border-radius: 2px; }
      .mk b { position: absolute; left: -1.5px; top: -15px; padding: 0 3px; height: 14px; font: 700 11px/14px ui-monospace, Menlo, monospace;
        color: #fff; background: var(--c); border-radius: 2px; white-space: nowrap; }
      .mk.in b { top: -1.5px; }
      .ripple { position: fixed; width: 34px; height: 34px; margin: -17px 0 0 -17px; border-radius: 50%; pointer-events: none; box-sizing: border-box;
        border: 1.5px solid rgb(var(--glow) / .85); box-shadow: 0 0 0 1px rgba(10,10,10,.45), 0 0 10px rgb(var(--glow) / .3);
        animation: rip .56s cubic-bezier(.16,1,.3,1) forwards; }
      @keyframes rip { from { transform: scale(.25); opacity: .95; } to { transform: scale(1.55); opacity: 0; } }
      @media (prefers-reduced-motion: reduce) { .frame.on, .dot, .pill-rim i, .label.swap, .tick path, .pill.done .brand, .pill.done .s1, .cursor.tap svg, .ripple { animation: none; } .was { display: none !important; } .cursor, .pill, .pill-rim i, .pb { transition: none; } }`;
    // The colour of the glow, the pill's rim and a click's ring: the panel's accent, "r g b".
    let glow = '255 255 255';
    let curX = null, curY = null;
    function ensure() {
      if (host?.isConnected) return;
      host = document.createElement('div');
      host.id = HOST_ID;
      host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
      host.style.setProperty('--glow', glow);
      // Closed: the page's scripts can't reach the buttons (the API the walkers use can, and skips HOST_ID).
      root = host.attachShadow({ mode: 'closed' });
      fillRoot(root, css, `<div class="frame"></div>
        <div class="pill"><span class="pill-rim" aria-hidden="true"><i class="t1"></i><i class="t2"></i><i class="t3"></i></span><div class="pill-in"><svg class="logo" width="15" height="13.5" viewBox="0 0 175 158" fill="none" aria-hidden="true"><path d="M174.69 41.6091C175.073 42.8919 174.113 44.1818 172.774 44.1818H113.122C112.394 44.1818 111.725 44.5766 111.372 45.2128L49.4915 156.938C48.6347 158.485 46.3393 158.24 45.8275 156.548L29.4942 102.522C29.3373 102.003 29.3978 101.443 29.6617 100.969L59.6587 47.1556C60.4018 45.8225 59.438 44.1818 57.9118 44.1818H13.7204C12.8315 44.1818 12.0492 43.5952 11.8003 42.7418L0.0806519 2.56C-0.292681 1.28 0.667318 0 2.00065 0H160.765C161.649 0 162.428 0.580327 162.681 1.42729L174.69 41.6091Z" fill="#ececef"/></svg><span class="brand">TuffAgent</span><i class="sep s1"></i><span class="label" role="status">Working</span><span class="dot"></span><svg class="tick" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path pathLength="1" d="M2.2 6.4 4.9 9 9.8 3.4" stroke="#ececef" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="ctl"><button type="button" class="pb go"></button><button type="button" class="pb stop" aria-label="Stop TuffAgent">Stop</button></span></div></div>
        <div class="cursor"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2.5l15 8.2-6.6 1.6-3.1 6.3z" fill="#0a0a0a" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg></div>
        <div class="marks"></div>`);
      marksEl = root.querySelector('.marks');
      frame = root.querySelector('.frame');
      pill = root.querySelector('.pill');
      pillIn = root.querySelector('.pill-in');
      labelEl = root.querySelector('.label');
      cursorEl = root.querySelector('.cursor');
      goBtn = root.querySelector('.go');
      stopBtn = root.querySelector('.stop');
      for (const b of [goBtn, stopBtn]) for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'keydown', 'keyup', 'keypress']) b.addEventListener(t, press);
      paintPill();
      curX = curY = null;
      document.documentElement.appendChild(host);
    }
    function paintPill() {
      if (!pill) return;
      pill.classList.toggle('has-ctl', !!pillKey);
      pill.classList.toggle('held', held);
      goBtn.textContent = held ? 'Continue' : 'Take over';
      goBtn.setAttribute('aria-label', held ? 'Continue: let TuffAgent carry on' : 'Take over: pause TuffAgent and use the page yourself');
      for (const b of [goBtn, stopBtn]) b.setAttribute('aria-disabled', String(sending));
      if (held) frame.classList.remove('on');
    }
    // A press on Stop, Take over or Continue. The page hears nothing of it, and a
    // mouse press takes no focus from the page. Only a real user's counts: a
    // keyboard press (detail 0) while the agent types is the agent's.
    function press(e) {
      e.stopPropagation();
      if (e.type === 'pointerdown' || e.type === 'mousedown') e.preventDefault();
      if (e.type !== 'click') return;
      e.preventDefault();
      const via = e.detail === 0 ? 'key' : 'mouse';
      if (!e.isTrusted || !pillKey || sending || !shown || !pill.classList.contains('on')) return;
      if (via === 'key' ? performance.now() < keyUntil : pill.classList.contains('thru')) return;
      const op = e.currentTarget === stopBtn ? 'stop' : held ? 'continue' : 'pause';
      sending = true;
      paintPill();
      const done = (r) => {
        sending = false;
        // No panel answered for this run (closed, reloaded, or the run is over): say so, don't pretend.
        if (!r?.ok) return orphan();
        if (op === 'stop') { labelEl.textContent = curLabel = 'Stopped'; pillKey = ''; }
        else held = !!r.paused;
        if (held) setLabel(HELD);
        paintPill();
      };
      let sent;
      try { sent = chrome.runtime.sendMessage({ tuffPill: { op, key: pillKey, via, x: Math.round(e.clientX), y: Math.round(e.clientY) } }); } catch { sent = Promise.reject(); }
      Promise.resolve(sent).then(done, () => done(null));
    }
    function orphan() {
      pillKey = ''; held = false;
      labelEl.textContent = curLabel = 'The TuffAgent panel is closed';
      paintPill();
      clearTimeout(orphanT);
      orphanT = setTimeout(() => api.show(false), 3000);
    }
    // also: anything else that changes the pill's width with it, so it eases as one.
    function setLabel(next, also) {
      if (!next || next === curLabel) { also?.(); return; }
      const animate = pill.classList.contains('on') && !document.hidden;
      const prevW = animate ? pill.getBoundingClientRect().width : 0;
      also?.();
      curLabel = next;
      labelEl.textContent = next;
      if (!animate || !prevW) return;
      clearTimeout(widthT);
      pill.style.transition = 'none';
      pill.style.width = 'max-content';
      const nextW = Math.min(Math.ceil(pill.getBoundingClientRect().width) + 2, Math.max(120, window.innerWidth - 40));
      pill.style.width = Math.ceil(prevW) + 'px';
      void pill.offsetWidth;
      pill.style.transition = '';
      labelEl.classList.remove('swap');
      void labelEl.offsetWidth;
      labelEl.classList.add('swap');
      pill.style.width = nextW + 'px';
      widthT = setTimeout(() => { if (pill) pill.style.width = ''; }, 360);
    }
    const HELD = 'You’re in control';
    // How long the pill stays to say how the run ended.
    const DONE_MS = 1100;
    const api = {
      // ctl: { key, paused, glow } puts the buttons on (key: the run's), null takes them
      // off, undefined leaves them as they are. Off with a label (“Done”): the pill
      // says it with a check for a moment first, if it is in view.
      show(on, label, ctl) {
        clearTimeout(hideT);
        clearTimeout(orphanT);
        shown = !!on;
        if (on) {
          if (ctl !== undefined) { pillKey = ctl?.key ? String(ctl.key) : ''; held = !!(pillKey && ctl.paused); }
          if (/^\d{1,3} \d{1,3} \d{1,3}$/.test(ctl?.glow)) { glow = ctl.glow; host?.style.setProperty('--glow', glow); }
          ensure();
          paintPill();
          // A new run while the last one's “Done” is still up.
          if (pill.classList.contains('done')) { pill.classList.remove('done'); if (!label) setLabel('Working'); }
          if (held) { setLabel(HELD); cursorEl.classList.remove('on'); }
          else if (label) setLabel(label);
          const lit = () => { if (!held) frame.classList.add('on'); pill.classList.add('on'); };
          if (document.hidden) lit();
          else requestAnimationFrame(lit);
        } else if (host) {
          clearTimeout(widthT);
          pillKey = ''; held = false;
          frame.classList.remove('on'); cursorEl.classList.remove('on');
          const leave = () => {
            pill.classList.remove('on');
            hideT = setTimeout(() => { curLabel = 'Working'; curX = curY = null; host?.remove(); }, 400);
          };
          if (!label || document.hidden || !pill.classList.contains('on')) leave();
          else {
            const was = document.createElement('div');
            was.className = 'was';
            was.setAttribute('aria-hidden', 'true');
            was.inert = true;
            was.style.width = pillIn.offsetWidth + 'px';
            was.append(...[...pillIn.children].filter((n) => getComputedStyle(n).display !== 'none').map((n) => n.cloneNode(true)));
            for (const n of was.querySelectorAll('[role]')) n.removeAttribute('role');
            was.querySelector('.ctl')?.style.setProperty('display', 'flex');
            setLabel(label, () => { pill.classList.add('done'); paintPill(); });
            pillIn.append(was);
            setTimeout(() => was.remove(), 200);
            hideT = setTimeout(leave, DONE_MS);
          }
        }
        return true;
      },
      root: () => root || null,
      // The element at a point with the buttons out of the way (topAt).
      under(x, y) {
        if (!pill) return document.elementFromPoint(x, y);
        const was = pill.classList.contains('thru');
        pill.classList.add('thru');
        try { return document.elementFromPoint(x, y); } finally { if (!was) pill.classList.remove('thru'); }
      },
      // The panel is about to send trusted input for `ms`: if a point is in the
      // pill's band the buttons let it through to the page, and a keyboard press
      // on them is ignored meanwhile. Returns the band, for the panel to know when to ask again.
      lock(pts = [], ms = 0) {
        ms = Math.max(0, Math.min(+ms || 0, 5000));
        keyUntil = performance.now() + ms;
        if (!pill || !shown || !pillKey) return { rect: null, thru: false };
        // The whole band the pill sits in: its width changes with each label (and
        // eases there), so the buttons may still be moving under a point.
        const b = pill.getBoundingClientRect(), pad = 16;
        const rect = { l: 0, t: b.top - pad, r: innerWidth, b: b.bottom + pad };
        // A lock already on is renewed by any point: the panel takes the answer as
        // lasting `ms` from now, and a drag that picked up off the band drops on it.
        const on = pill.classList.contains('thru') || (Array.isArray(pts) ? pts : []).some((p) => p && p.x >= rect.l && p.x <= rect.r && p.y >= rect.t && p.y <= rect.b);
        if (on || !ms) {
          clearTimeout(thruT);
          pill.classList.toggle('thru', on && ms > 0);
          if (on && ms > 0) thruT = setTimeout(() => pill?.classList.remove('thru'), ms);
        }
        return { rect, thru: pill.classList.contains('thru') };
      },
      // track: ms per hop. Short linear hops make the ghost cursor follow a live mouse (drags)
      // instead of gliding on a 260ms+ ease-out that lags behind it. Returns the glide's ms.
      cursor(x, y, track) {
        if (!host?.isConnected) return 0;
        const nx = x - 4, ny = y - 3;
        let dur = 0;
        if (!cursorEl.classList.contains('on') || curX == null) {
          cursorEl.style.transition = 'none';
          cursorEl.style.setProperty('--x', nx + 'px');
          cursorEl.style.setProperty('--y', ny + 'px');
          void cursorEl.offsetWidth;
          cursorEl.style.transition = '';
          cursorEl.classList.add('on');
        } else {
          dur = track != null ? Math.round(Math.max(0, track)) : Math.round(Math.min(480, Math.max(260, 220 + Math.hypot(nx - curX, ny - curY) * 0.32)));
          cursorEl.style.setProperty('--cdur', dur + 'ms');
          cursorEl.style.setProperty('--cease', track != null ? 'linear' : 'cubic-bezier(.22,1,.36,1)');
          cursorEl.style.setProperty('--x', nx + 'px');
          cursorEl.style.setProperty('--y', ny + 'px');
        }
        curX = nx; curY = ny;
        return dur;
      },
      ripple(x, y) {
        if (!host?.isConnected) return;
        if (cursorEl) {
          cursorEl.classList.remove('tap');
          void cursorEl.offsetWidth;
          cursorEl.classList.add('tap');
        }
        const r = document.createElement('div');
        r.className = 'ripple'; r.style.left = x + 'px'; r.style.top = y + 'px';
        root.appendChild(r);
        setTimeout(() => r.remove(), 580);
      },
      // Ref tags drawn only for screenshots.
      marks(list) {
        ensure();
        const COLORS = ['#d32f2f', '#1565c0', '#2e7d32', '#6a1b9a', '#e65100', '#00838f', '#ad1457', '#4e342e'];
        const f = document.createDocumentFragment();
        list.forEach(({ r, ref }, i) => {
          const m = document.createElement('div');
          m.className = 'mk' + (r.y < 15 ? ' in' : '');
          m.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;--c:${COLORS[i % COLORS.length]}`;
          m.appendChild(document.createElement('b')).textContent = ref;
          f.appendChild(m);
        });
        // No CSS-pixel rulers: the model aims in the image's own pixels (space:"image"
        // + view_id), and rulers labelled in CSS pixels on a scaled image mixed units.
        marksEl.replaceChildren(f);
      },
      // Hide the glow/pill/cursor (but keep marks) while the tab is captured.
      capture(on) {
        if (on) {
          ensure();
          host.classList.add('cap');
          if (document.hidden) return new Promise((r) => setTimeout(() => r(true), 16));
          const frames = new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))));
          return Promise.race([frames, new Promise((r) => setTimeout(() => r(true), 120))]);
        }
        if (!host) return true;
        marksEl.replaceChildren();
        host.classList.remove('cap');
        if (!shown) host.remove();
        return true;
      },
    };
    return api;
  })();

  function elementRect(t = {}) {
    const el = resolve(t);
    if (!el) throw new Error('Element not found for screenshot crop; pass ref, target, or selector.');
    const r = focusTarget(el);
    return { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.w.toFixed(2), h: +r.h.toFixed(2) };
  }

  function fullPageSize() {
    const de = document.documentElement, b = document.body;
    const width = Math.max(de?.scrollWidth || 0, b?.scrollWidth || 0, innerWidth || 0);
    const height = Math.max(de?.scrollHeight || 0, b?.scrollHeight || 0, innerHeight || 0);
    return { width, height };
  }

  // Fast full page text snapshot for expect.text_landed absent-to-present verification.
  function expectText() {
    const root = document.body || document.documentElement;
    return root && !hiddenFrame() ? pageText(root) : '';
  }

  // Check if a targeted element is a direct http(s) download link (<a href>).
  function resolveDownloadLink(t = {}) {
    const el = resolve(t);
    if (!el) throw new Error('Could not find download link or control.');
    const a = tag(el) === 'a' ? el : el.closest?.('a[href]');
    if (a?.href && /^https?:/i.test(a.href) && (a.hasAttribute('download') || /\.(pdf|csv|xlsx?|docx?|pptx?|zip|tar|gz|png|jpe?g|webp|svg|txt|json|xml|mp3|mp4|wav|dmg|exe|apk)(?:[?#]|$)/i.test(a.href))) {
      return { url: a.href, filename: a.getAttribute('download') || '', desc: describe(a) };
    }
    return { url: null, desc: describe(el) };
  }

  // Where link refs lead (get_text urls:["e12", …] reads those pages in the
  // background). A ref on something that wraps or holds a link counts as it.
  function hrefs(list = []) {
    return list.map((r) => {
      const el = byRef(r);
      const a = el && (el.closest('a[href], area[href]') || el.querySelector?.('a[href]'));
      return a?.href || null;
    });
  }

  // ── File inputs (including hidden inputs, shadow roots, same-origin iframes) ──
  function collectFileInputs(root = document, out = [], frameIdx = null) {
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 1) {
        if (node.id === HOST_ID || MIRROR.test(node.id || '')) return;
        if (node.tagName === 'INPUT' && node.type === 'file') out.push({ el: node, frameIdx });
        const sr = shadowOf(node);
        if (sr) walk(sr);
        if (node.tagName === 'IFRAME' || node.tagName === 'FRAME') {
          const d = frameDoc(node);
          if (d) collectFileInputs(d, out, out.length);
          return;
        }
      }
      for (const ch of node.children || []) walk(ch);
    };
    walk(root);
    return out;
  }

  function fileInputLabel(el) {
    let n = nameOf(el, 'button');
    if (!n || /^\[icon:/.test(n)) {
      const box = el.closest('label, .dropzone, [role="button"], form, fieldset, div');
      if (box) {
        const btn = box.querySelector('label, button, [role="button"]');
        n = clean((btn || box).innerText || '').slice(0, 80);
      }
    }
    return clip(clean(n || el.name || el.id || 'file input'), 80);
  }

  function pickFileInput(t = {}) {
    // Clear previous upload tokens
    const all = collectFileInputs(document);
    for (const { el } of all) el.removeAttribute('data-tuff-upload');
    if (!all.length) throw new Error('No <input type="file"> element was found on this page (checked main document, shadow roots, and same-origin iframes). If the page takes files dropped on an area, pass that area as ref, target or x/y.');

    let matched = all;
    if (t.ref) {
      const el = byRef(t.ref);
      const hit = el && (tag(el) === 'input' && el.type === 'file' ? el : el.querySelector?.('input[type="file"]') || el.closest?.('label')?.querySelector('input[type="file"]'));
      if (!hit) throw new Error(`Ref ${t.ref} is not a file input and does not contain one.`);
      matched = all.filter((x) => x.el === hit);
      if (!matched.length) matched = [{ el: hit, frameIdx: null }];
    } else if (t.selector) {
      let el = document.querySelector(t.selector);
      if (!el) matched = [];
      else {
        const hit = (tag(el) === 'input' && el.type === 'file') ? el : el.querySelector?.('input[type="file"]');
        matched = hit ? [{ el: hit, frameIdx: null }] : [];
      }
      if (!matched.length) throw new Error(`Selector "${t.selector}" did not match a file input.`);
    } else if (t.target) {
      const want = norm(t.target);
      const nearWant = t.near ? norm(t.near) : '';
      const scored = all.map((entry, idx) => {
        const lbl = fileInputLabel(entry.el);
        const nl = norm(lbl);
        const exact = nl === want;
        const inc = nl.includes(want);
        const nearOk = !nearWant || norm(entry.el.closest(GROUP_SEL)?.innerText || '').includes(nearWant);
        const score = (exact ? 10 : inc ? 5 : 0) + (nearOk && nearWant ? 4 : 0);
        return { ...entry, idx: idx + 1, lbl, score };
      }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
      if (!scored.length) {
        const list = all.map((x, i) => `  ${i + 1}. "${fileInputLabel(x.el)}"${x.el.accept ? ` accept="${x.el.accept}"` : ''}${x.el.multiple ? ' (multiple)' : ''}`).join('\n');
        throw new Error(`No file input matched "${t.target}". Available file inputs:\n${list}\nPass index (1-based) to choose one.`);
      }
      if (t.nth != null) {
        const pick = scored[Math.max(0, (+t.nth || 1) - 1)];
        if (!pick) throw new Error(`File input match #${t.nth} out of range (only ${scored.length} matched "${t.target}").`);
        matched = [pick];
      } else {
        const top = scored[0].score;
        matched = scored.filter((x) => x.score === top);
      }
    }

    if (t.index != null) {
      const idx = Math.floor(+t.index);
      if (!Number.isInteger(idx) || idx < 1 || idx > all.length) {
        throw new Error(`File input index ${t.index} is out of range (1–${all.length}).`);
      }
      matched = [all[idx - 1]];
    }

    if (matched.length > 1) {
      const list = all.map((x, i) => `  ${i + 1}. "${fileInputLabel(x.el)}"${x.el.accept ? ` accept="${x.el.accept}"` : ''}${x.el.multiple ? ' (multiple)' : ''}${visible(x.el) ? '' : ' (hidden)'}`).join('\n');
      throw new Error(`Ambiguous file input (${matched.length} candidates). Re-call upload with a 1-based index:\n${list}`);
    }

    const chosen = matched[0].el;
    const token = `tuff-up-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    chosen.setAttribute('data-tuff-upload', token);
    const beforeFiles = [...(chosen.files || [])].map((f) => ({ name: f.name, size: f.size }));
    return {
      token,
      label: fileInputLabel(chosen),
      accept: chosen.accept || '',
      multiple: !!chosen.multiple,
      hidden: !visible(chosen),
      inIframe: chosen.ownerDocument !== document,
      beforeFiles,
    };
  }

  function findTaggedFileInput(token) {
    const search = (root) => {
      if (!root) return null;
      if (root.querySelector) {
        const direct = root.querySelector(`input[type="file"][data-tuff-upload="${token}"]`);
        if (direct) return direct;
      }
      for (const el of root.querySelectorAll ? root.querySelectorAll('*') : []) {
        const sr = shadowOf(el);
        if (sr) { const hit = search(sr); if (hit) return hit; }
        if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') {
          const d = frameDoc(el);
          if (d) { const hit = search(d); if (hit) return hit; }
        }
      }
      return null;
    };
    return search(document);
  }

  function verifyFileInput({ token, dispatch = false } = {}) {
    const el = findTaggedFileInput(token);
    if (!el) return { replaced: true, files: [] };
    if (dispatch) {
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const files = [...(el.files || [])].map((f) => ({ name: f.name, size: f.size, type: f.type || '' }));
    el.removeAttribute('data-tuff-upload');
    return { replaced: false, files };
  }

  // content: text; base64: a binary file the user attached in the panel.
  function assignFileInputSynthetic({ token, name, content, base64, mimeType = 'text/plain' } = {}) {
    const el = findTaggedFileInput(token);
    if (!el) throw new Error('File input was replaced before the file could be attached.');
    const file = fileOf({ name, content, base64, mimeType });
    const dt = new DataTransfer();
    dt.items.add(file);
    el.files = dt.files;
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    const files = [...(el.files || [])].map((f) => ({ name: f.name, size: f.size, type: f.type || '' }));
    el.removeAttribute('data-tuff-upload');
    return { replaced: !el.isConnected, files };
  }

  // ── Files dropped on an area (upload where the page has no file input for it) ──
  // Some sites take files only by a drop on an area (or through the browser's
  // own picker, which can't be driven). upload aims at the area; a file input
  // that belongs to it (react-dropzone keeps a hidden one inside its root, others
  // put one beside it) is used instead when there is exactly one around it.
  const dropAreas = new Map(); // token → { el, x, y }
  function nearFileInput(el) {
    for (let x = el, k = 0; x && x !== document.body && k < 4; x = x.parentElement, k++) {
      const found = collectFileInputs(x);
      if (found.length === 1) return found[0].el;
      if (found.length > 1) return null;
    }
    return null;
  }
  function tagFileInput(chosen) {
    for (const { el } of collectFileInputs(document)) el.removeAttribute('data-tuff-upload');
    const token = `tuff-up-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    chosen.setAttribute('data-tuff-upload', token);
    return { kind: 'input', token, label: fileInputLabel(chosen), accept: chosen.accept || '', multiple: !!chosen.multiple, hidden: !visible(chosen), inIframe: chosen.ownerDocument !== document,
      beforeFiles: [...(chosen.files || [])].map((f) => ({ name: f.name, size: f.size })) };
  }
  // A file input, or the drop area and the point to drop on.
  function findFileInput(t = {}) {
    const point = t.x != null && t.y != null;
    let area = null;
    if (point) {
      const x = +t.x, y = +t.y;
      if (!(x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight)) throw new Error(`(${x}, ${y}) is outside the ${innerWidth}×${innerHeight} viewport; no file was sent.`);
      area = hitDeep(x, y).el;
      if (!area) throw new Error(`Nothing at (${x}, ${y}); no file was sent.`);
    } else if (t.ref || t.target || t.selector) {
      try { return { kind: 'input', ...pickFileInput(t) }; }
      catch (e) {
        // Only "that is not a file input" turns into a drop: an ambiguous or out-of-range pick stands.
        if (!/is not a file input|did not match a file input|No file input matched|No <input type="file">/.test(e.message)) throw e;
        area = t.selector ? document.querySelector(t.selector) : resolve(t);
        if (!area) throw e;
      }
    } else return { kind: 'input', ...pickFileInput(t) };
    if (/^i?frame$/.test(tag(area)) && !frameDoc(area)) throw new Error(`${describe(area)} is an embedded frame: pass the ref of the drop area inside it. No file was sent.`);
    const input = nearFileInput(area);
    if (input) return tagFileInput(input);
    if (inertOf(area)) throw new Error(`${describe(area)} is inert: the page has switched this part off (usually while a dialog is open). No file was sent.`);
    // The point to drop on: the one given, or the middle of the area's part in view.
    let x = +t.x, y = +t.y;
    if (!point) {
      if (!viewRect(area)) area.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const r = viewRect(area) || rectOf(area);
      x = Math.round(r.cx ?? r.x + r.w / 2); y = Math.round(r.cy ?? r.y + r.h / 2);
    }
    const token = `tuff-drop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    if (dropAreas.size > 8) dropAreas.delete(dropAreas.keys().next().value);
    dropAreas.set(token, { el: area, x, y });
    return { kind: 'drop', token, label: clip(describe(area), 90), x, y };
  }
  // The file a panel source stands for. content: text; base64: a binary file.
  function fileOf({ name, content, base64, mimeType = 'text/plain' } = {}) {
    let body = String(content ?? '');
    if (base64 != null) {
      const bin = atob(String(base64).replace(/^data:[^,]*,/, ''));
      body = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) body[i] = bin.charCodeAt(i);
    }
    return new File([body], String(name || 'upload.txt'), { type: mimeType });
  }
  // What the page did with the drag: the events it got, kept so whether its own
  // handlers cancelled them can be read once they have all run.
  function dropWatch({ token } = {}) {
    const d = dropAreas.get(token);
    if (!d) throw new Error('The drop area went away before the file could be dropped.');
    const view = d.el.ownerDocument.defaultView;
    d.seen = { dragenter: [], dragover: [], drop: [] };
    d.off?.();
    // The path is read now: an event's path is gone once it has been dispatched.
    const on = (e) => { if (e.isTrusted || d.ours?.has(e)) { d.seen[e.type]?.push(e); if (e.type !== 'dragenter' && e.composedPath().includes(d.el)) d.seen.onArea = true; } };
    for (const k of Object.keys(d.seen)) view.addEventListener(k, on, true);
    d.off = () => { for (const k of Object.keys(d.seen)) view.removeEventListener(k, on, true); d.off = null; };
    return { x: d.x, y: d.y };
  }
  function dropSeen({ token, end = false } = {}) {
    const d = dropAreas.get(token);
    if (!d?.seen) return null;
    const s = d.seen;
    const out = {
      entered: s.dragenter.length > 0, over: s.dragover.length > 0,
      // The page takes a drag by cancelling dragover (or dragenter) where it is.
      accepted: s.dragover.some((e) => e.defaultPrevented) || (!s.dragover.length && s.dragenter.some((e) => e.defaultPrevented)),
      onArea: !!s.onArea,
      dropped: s.drop.length > 0, handled: s.drop.some((e) => e.defaultPrevented),
      gone: !d.el.isConnected,
    };
    if (end) { d.off?.(); dropAreas.delete(token); }
    return out;
  }
  function dropRelease({ token } = {}) { dropAreas.get(token)?.off?.(); dropAreas.delete(token); return true; }
  // Without the DevTools protocol (Firefox, or a file with no disk path): the
  // drag a user's drop sends, from the page's own side, with the file in
  // dataTransfer.files and .items.
  async function dropFiles({ token, files = [] } = {}) {
    const d = dropAreas.get(token);
    if (!d || !d.el.isConnected) throw new Error('The drop area went away before the file could be dropped.');
    dropWatch({ token });
    const h = hitDeep(d.x, d.y);
    if (!h.el) throw new Error(`Nothing at (${d.x}, ${d.y}) to drop on; no file was sent.`);
    if (h.el !== d.el && !within(d.el, h.el)) { d.off?.(); throw new Error(`${describe(h.el)} covers ${describe(d.el)} at (${d.x}, ${d.y}); no file was sent. Close or move what covers it first.`); }
    const dt = new DataTransfer();
    const data = pageSide(dt);
    for (const f of files) data.items.add(fileOf(f));
    data.effectAllowed = 'all';
    const view = h.el.ownerDocument.defaultView;
    d.ours = new WeakSet();
    const send = (type) => {
      const e = new view.DragEvent(type, { bubbles: true, cancelable: type !== 'dragleave', composed: true, view, clientX: h.lx, clientY: h.ly, dataTransfer: dt });
      d.ours.add(e);
      h.el.dispatchEvent(e);
      return e;
    };
    send('dragenter');
    send('dragover');
    // A beat between, as a hand gives: some areas switch their "drop here" state on first.
    await new Promise((r) => (document.hidden ? r() : (requestAnimationFrame(r), setTimeout(r, 50))));
    const over = send('dragover');
    if (over.defaultPrevented || d.seen.dragover.some((e) => e.defaultPrevented)) send('drop');
    else send('dragleave');
    return dropSeen({ token, end: true });
  }

  // ── HTML & ARIA data tables by cell address ──
  function collectTables() {
    const found = [];
    for (const el of elements(document.body || document.documentElement)) {
      const t = tag(el);
      const r = (el.getAttribute('role') || '').toLowerCase();
      if (t !== 'table' && r !== 'table' && r !== 'grid') continue;
      if (r === 'presentation' || r === 'none') continue;
      if (!visible(el)) continue;
      // Skip nested layout tables that have no headers, no controls, and <2 rows
      const grid = parseTableGrid(el);
      if (!grid.rows.length) continue;
      const hasControls = grid.rows.some((row) => row.cells.some((c) => c.control));
      if (!grid.headers.length && !hasControls && grid.rows.length < 2) continue;
      found.push({ el, grid });
    }
    return found;
  }

  function cellControl(cell) {
    const ctrl = cell.querySelector('input:not([type="hidden"]), textarea, select, [contenteditable="true"], [role="textbox"], [role="combobox"], [role="spinbutton"], [role="checkbox"], [role="switch"]');
    if (!ctrl || !visible(ctrl)) return null;
    const t = tag(ctrl);
    const disabled = !!ctrl.disabled || ctrl.readOnly === true || ctrl.getAttribute('aria-disabled') === 'true' || ctrl.getAttribute('aria-readonly') === 'true';
    let kind = 'textbox', value = '';
    if (t === 'select') {
      kind = 'select';
      value = ctrl.options?.[ctrl.selectedIndex]?.text || ctrl.value || '';
    } else if (t === 'input' && (ctrl.type === 'checkbox' || ctrl.type === 'radio')) {
      kind = ctrl.type;
      value = ctrl.checked ? 'true' : 'false';
    } else if (t === 'input' || t === 'textarea') {
      kind = ctrl.type === 'number' ? 'number' : 'textbox';
      value = ctrl.value ?? '';
    } else if (ctrl.getAttribute('role') === 'checkbox' || ctrl.getAttribute('role') === 'switch') {
      kind = 'checkbox';
      value = ctrl.getAttribute('aria-checked') === 'true' ? 'true' : 'false';
    } else {
      kind = 'contenteditable';
      value = clean(ctrl.innerText || ctrl.textContent || '');
    }
    return { el: ctrl, kind, value, readonly: disabled };
  }

  // The table as a grid. A cell that spans rows or columns fills every slot it
  // covers (only its first slot is editable), so a value is read under the
  // header it sits under: a row below a rowspan has fewer cells than columns.
  // Two or three header rows (a year over its quarters) name a column together.
  // Data grids (AG Grid, MUI DataGrid) draw a row as several row elements, one
  // per pinned part, sharing its aria-rowindex (or row id), keep their row
  // elements in no particular order, and draw only the columns in view: rows
  // are put together and ordered by aria-rowindex, and cells placed by
  // aria-colindex, where the grid gives them.
  const ROW_KEYS = ['row-id', 'data-id', 'data-row-key', 'data-rowid', 'data-key', 'row-index', 'data-rowindex', 'data-index'];
  const ariaIndex = (el, name) => { const n = parseInt(el.getAttribute(name), 10); return n > 0 ? n : null; };
  const rowKeyOf = (row) => { for (const k of ROW_KEYS) { const v = row.getAttribute(k); if (v != null && v !== '') return `${k}=${v}`; } return null; };
  function parseTableGrid(tableEl) {
    const isHtml = tag(tableEl) === 'table';
    const found = isHtml
      ? [...tableEl.querySelectorAll('tr')].filter((tr) => tr.closest('table') === tableEl && visible(tr))
      : [...tableEl.querySelectorAll('[role="row"]')].filter((row) => row.closest('[role="table"],[role="grid"]') === tableEl && visible(row));
    const cellsOf = (tr) => (isHtml
      ? [...tr.children].filter((c) => (tag(c) === 'th' || tag(c) === 'td') && visible(c))
      : [...tr.querySelectorAll('[role="columnheader"],[role="rowheader"],[role="cell"],[role="gridcell"]')].filter((c) => c.closest('[role="row"]') === tr && visible(c)));
    // One entry per row, its parts joined.
    const byId = new Map(), rawRows = [];
    for (const tr of found) {
      const index = ariaIndex(tr, 'aria-rowindex'), key = rowKeyOf(tr);
      const id = index != null ? `i${index}` : !isHtml && key ? `k${key}` : null;
      const had = id && byId.get(id);
      if (had) { had.parts.push(tr); continue; }
      const r = { el: tr, parts: [tr], index, key };
      if (id) byId.set(id, r);
      rawRows.push(r);
    }
    if (rawRows.length > 1 && rawRows.every((r) => r.index != null)) rawRows.sort((a, b) => a.index - b.index);
    const headRows = [];
    const headIndex = [];
    const dataRows = [];
    const carry = [];
    for (const raw of rawRows) {
      const tr = raw.el;
      let cells = raw.parts.flatMap(cellsOf);
      if (!cells.length) continue;
      // Placed by aria-colindex when every cell has one.
      const byCol = cells.every((c) => ariaIndex(c, 'aria-colindex') != null);
      if (byCol) cells = cells.sort((a, b) => ariaIndex(a, 'aria-colindex') - ariaIndex(b, 'aria-colindex'));
      const allHeaders = cells.every((c) => tag(c) === 'th' || c.getAttribute('role') === 'columnheader');
      const inThead = isHtml && !!tr.closest('thead');
      const isHead = (allHeaders || inThead) && !dataRows.length && headRows.length < 3;
      const slots = [];
      const down = () => { while (carry[slots.length]?.left > 0) { const c = carry[slots.length]; c.left--; slots.push(c.cell); } };
      for (const c of cells) {
        if (byCol) { const at = Math.min(ariaIndex(c, 'aria-colindex') - 1, 200); while (slots.length < at) slots.push({ el: null, text: '', control: null, gap: true }); }
        else down();
        const control = isHead ? null : cellControl(c);
        const text = isHead ? clip(clean(c.innerText || c.getAttribute('aria-label') || ''), 60) : control ? control.value : clip(clean(c.innerText || c.textContent || ''), 120);
        const cell = { el: c, text, control, isRowHeader: tag(c) === 'th' || c.getAttribute('role') === 'rowheader' };
        const head = isHead || cell.isRowHeader;
        const cs = spanOf(c, 'colSpan'), rs = spanOf(c, 'rowSpan');
        for (let k = 0; k < cs && slots.length < 200; k++) {
          // The slots a span covers beyond its first: the same words under a header, blank in the data, never a second control.
          const slot = k === 0 ? cell : { ...cell, control: null, text: head ? text : '' };
          if (rs > 1 && !byCol) carry[slots.length] = { left: rs - 1, cell: { ...slot, control: null } };
          slots.push(slot);
        }
      }
      if (!byCol) down();
      if (isHead) { headRows.push(slots.map((x) => x.text)); headIndex.push(raw.index); continue; }
      const first = slots.find((x) => !x.gap);
      const rowLabel = first?.isRowHeader ? first.text : (first && first === slots[0] && !first.control ? first.text : '');
      dataRows.push({ el: tr, parts: raw.parts, rowLabel, cells: slots, index: raw.index, key: raw.key });
    }
    // A virtualised <table> keeps the room for its undrawn rows with an empty
    // row as tall as they are (TanStack Virtual): not a row of the table.
    const blank = (r) => r.cells.every((c) => !c.text && !c.control);
    if (dataRows.some(blank) && dataRows.some((r) => !blank(r))) {
      const hs = dataRows.filter((r) => !blank(r)).map((r) => r.el.getBoundingClientRect().height).sort((a, b) => a - b);
      const med = hs[hs.length >> 1];
      for (let i = dataRows.length - 1; i >= 0 && med > 0; i--) if (blank(dataRows[i]) && dataRows[i].el.getBoundingClientRect().height > med * 3) dataRows.splice(i, 1);
    }
    // A column's name: its header cells top to bottom ("2024 H1"), a repeat said once.
    const width = Math.max(0, ...headRows.map((r) => r.length));
    const headers = Array.from({ length: width }, (_, c) => clip([...new Set(headRows.map((r) => r[c] || '').filter(Boolean))].join(' '), 60));
    const caption = clip(clean(tableEl.querySelector?.('caption')?.innerText || tableEl.getAttribute('aria-label') || ''), 80);
    // aria-rowindex counts the header rows too: the rows before the first data row.
    const headOffset = headIndex.length && headIndex.every((n) => n != null) ? Math.max(...headIndex) : headRows.length;
    return { caption, headers, rows: dataRows, headOffset };
  }

  // How much of the table these rows are. A grid that draws only the rows in
  // view says how many it has (aria-rowcount, counting header rows) and where
  // each drawn row sits (aria-rowindex); one that doesn't still leaves empty
  // room for the rest in the box its rows sit in. null: nothing says rows are
  // missing.
  function tableExtent(tableEl, grid) {
    const rows = grid.rows;
    const rc = parseInt(tableEl.getAttribute('aria-rowcount'), 10), cc = parseInt(tableEl.getAttribute('aria-colcount'), 10);
    const total = rc > 0 ? Math.max(0, rc - grid.headOffset) : null;
    const nums = rows.every((r) => r.index != null) && rows.length ? rows.map((r) => r.index - grid.headOffset) : null;
    const width = Math.max(grid.headers.length, ...rows.map((r) => r.cells.length), 0);
    const cols = cc > 0 && cc > width ? cc : null;
    // Room left for undrawn rows: the box the rows sit in, less what they fill.
    let roomAbove = 0, roomBelow = 0, rowH = 0;
    const box = rows[0]?.el.parentElement;
    if (box && box !== tableEl.ownerDocument.body) {
      const mine = new Set(rows.flatMap((r) => r.parts));
      const hs = [...mine].filter((r) => r.parentElement === box).map((r) => r.getBoundingClientRect().height).filter((h) => h > 0).sort((a, b) => a - b);
      // What fills the box: its rows, and anything else in it with words (a
      // footer, a "Loading…" row); an empty spacer is the room itself.
      const used = [...box.children].filter((k) => mine.has(k) || clean(k.textContent)).map((k) => k.getBoundingClientRect()).filter((b) => b.height > 0);
      if (hs.length && used.length) {
        rowH = hs[hs.length >> 1];
        const bb = box.getBoundingClientRect();
        const top = Math.min(...used.map((b) => b.top)), bottom = Math.max(...used.map((b) => b.bottom));
        // Less than three rows' room is padding, not rows.
        if (top - bb.top >= rowH * 3) roomAbove = Math.round((top - bb.top) / rowH);
        if (bb.bottom - bottom >= rowH * 3) roomBelow = Math.round((bb.bottom - bottom) / rowH);
      }
    }
    const partial = (total != null && rows.length < total) || (nums && (nums[0] > 1 || nums.some((n, i) => i && n !== nums[i - 1] + 1))) || roomAbove > 0 || roomBelow > 0;
    if (!partial && !cols) return null;
    return { total, nums, cols, roomAbove, roomBelow, partial: !!partial };
  }

  // "rows 3–7, 9 and 12–14" from sorted row numbers.
  function spans(nums) {
    const out = [];
    for (let i = 0; i < nums.length; i++) {
      let j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
      out.push(i === j ? `${nums[i]}` : `${nums[i]}–${nums[j]}`);
      i = j;
    }
    return out.length > 1 ? `${out.slice(0, -1).join(', ')} and ${out[out.length - 1]}` : out[0] || '';
  }
  // The rows of 1..total that are not in nums (sorted), as spans.
  function missingSpans(nums, total) {
    const have = new Set(nums), miss = [];
    for (let n = 1; n <= total && miss.length < 100000; n++) if (!have.has(n)) miss.push(n);
    return spans(miss);
  }

  // One row's cells as the read shows them.
  function tableRowLine(grid, row) {
    return row.cells.map((c, ci) => {
      const h = grid.headers[ci] ? `${grid.headers[ci]}=` : `c${ci + 1}=`;
      const mode = c.control ? (c.control.readonly ? '[ro]' : `[${c.control.kind}]`) : '[ro]';
      return `${h}${JSON.stringify(c.text)}${mode}`;
    }).join(' | ');
  }

  function tableRead({ table, maxRows = 100 } = {}) {
    const tables = collectTables();
    if (!tables.length) return 'No visible HTML data tables or ARIA grids were found on this page.';
    const cap = Math.max(1, Math.min(+maxRows || 100, 200));
    const list = table != null
      ? (() => {
        const idx = Math.floor(+table);
        if (!Number.isInteger(idx) || idx < 1 || idx > tables.length) throw new Error(`Table ${table} out of range (found ${tables.length} table${tables.length === 1 ? '' : 's'}).`);
        return [{ ...tables[idx - 1], idx }];
      })()
      : tables.map((t, i) => ({ ...t, idx: i + 1 }));

    const out = [];
    for (const { idx, el, grid } of list) {
      const cols = Math.max(grid.headers.length, ...grid.rows.map((r) => r.cells.length), 0);
      const ext = tableExtent(el, grid);
      const n = grid.rows.length, rowsWord = (k) => `row${k === 1 ? '' : 's'}`;
      const rowsPart = !ext?.partial ? `${n} ${rowsWord(n)}`
        : ext.total != null ? `${n} of ${ext.total} rows drawn${ext.nums ? ` (${rowsWord(n)} ${spans(ext.nums)})` : ''}`
          : `${n} ${rowsWord(n)} drawn${ext.nums ? ` (${rowsWord(n)} ${spans(ext.nums)})` : ''}`;
      const colsPart = ext?.cols ? `${cols} of ${ext.cols} cols drawn` : `${cols} col${cols === 1 ? '' : 's'}`;
      out.push(`Table ${idx}${grid.caption ? ` ("${grid.caption}")` : ''}: ${rowsPart} × ${colsPart}`);
      if (ext?.partial) {
        const notRead = ext.total != null && ext.nums ? `Not drawn, so not read: ${rowsWord(2)} ${missingSpans(ext.nums, ext.total)}.`
          : ext.total != null ? `Not drawn, so not read: ${ext.total - n} rows.`
            : `Not drawn, so not read: about ${[ext.roomAbove && `${ext.roomAbove} rows above`, ext.roomBelow && `${ext.roomBelow} below`].filter(Boolean).join(' and ')}${ext.nums ? '' : ' (judged from the empty room the grid keeps for them)'}.`;
        const from = ext.nums ? (ext.nums[0] > 1 ? 1 : (ext.nums.find((k, i) => ext.nums[i + 1] !== k + 1) || 0) + 1) : 1;
        out.push(`  The grid draws only the rows in view. ${notRead} To read them: table read with from_row:${from} (scrolls the grid to collect them).`);
      }
      if (grid.headers.length) out.push(`  Headers: ${grid.headers.map((h, i) => `${i + 1}:${h || '(blank)'}`).join(' | ')}`);
      const shown = grid.rows.slice(0, cap);
      // A row's place among all of them (#n), where the grid gives it and the drawn rows aren't simply 1, 2, 3…
      const place = ext?.nums && ext.partial;
      for (let r = 0; r < shown.length; r++) {
        const row = shown[r];
        out.push(`  Row ${r + 1}${place ? ` #${ext.nums[r]}` : ''}${row.rowLabel ? ` (${row.rowLabel})` : ''}: ${tableRowLine(grid, row)}`);
      }
      if (grid.rows.length > cap) out.push(`  … (${grid.rows.length - cap} more rows omitted)`);
    }
    return out.join('\n');
  }

  // ── Reading a long grid by scrolling it ──
  // The panel (tools.js collectTable) asks for one screen of rows at a time,
  // scrolling the grid's own scroller between them, and joins them up; this
  // side scrolls and says where each row is. The scroll position the grid had
  // is kept per session and put back at the end.
  const tableSessions = new Map();
  // The box that scrolls the table's rows: the nearest one around them, or
  // the page when the table runs on below the screen and nothing nearer scrolls.
  function tableScroller(el, grid) {
    for (let x = grid.rows[0]?.el.parentElement || el; x && x !== document.documentElement; x = x.parentElement) {
      if (x === document.body) break;
      if (scrollsOn(x, 'y')) return { sc: x, page: false };
    }
    const page = pageScroller();
    if (page.scrollHeight <= page.clientHeight + 4) return null;
    // A table that ends well above the page's end is all on the page: scrolling the page brings no rows.
    const b = el.getBoundingClientRect();
    if (!tableExtent(el, grid) && b.bottom + page.scrollTop < page.scrollHeight - 2 * innerHeight) return null;
    return { sc: page, page: true };
  }
  // The range the scroller moves through for this table: all of a box; for
  // the page, from the table's top to where its bottom is in view.
  function tableRange(s) {
    const sc = s.sc, max = Math.max(0, sc.scrollHeight - sc.clientHeight);
    if (!s.page) return { lo: 0, hi: max };
    const b = s.el.getBoundingClientRect(), top = b.top + sc.scrollTop;
    return { lo: Math.min(max, Math.max(0, top - 8)), hi: Math.min(max, Math.max(0, top + b.height - sc.clientHeight + 8)) };
  }
  function setTableScroll(s, y) {
    const sc = s.sc;
    sc.scrollTop = y;
    // A hidden tab runs no rendering steps, so the browser sends no scroll
    // event and a virtual grid would never draw the rows scrolled to.
    if (document.hidden) (s.page ? document : sc).dispatchEvent(new Event('scroll', { bubbles: s.page }));
  }
  // Something says more rows are on their way: a busy mark or a short "Loading…".
  function tableLoading(s) {
    const root = s.page ? s.el : s.sc;
    for (const x of [root, ...root.querySelectorAll('[aria-busy="true"],[role="progressbar"]')]) if (x.getAttribute('aria-busy') === 'true' || x.getAttribute('role') === 'progressbar') { if (visible(x)) return true; }
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n, k = 0; (n = walk.nextNode()) && k < 5000; k++) {
      const t = n.data.trim();
      if (t && t.length <= 40 && /^loading\b/i.test(t) && n.parentElement && visible(n.parentElement)) return true;
    }
    return false;
  }
  // Some row reaches the foot of the view: the grid has drawn the rows scrolled to.
  function tableFillsView(s) {
    const r = s.page ? { top: 0, bottom: innerHeight } : s.sc.getBoundingClientRect();
    const b = s.el.getBoundingClientRect();
    // The view's foot, or the table's own end if that comes first.
    const foot = Math.min(r.bottom, b.bottom) - 2;
    for (const row of s.el.querySelectorAll('tr,[role="row"]')) { const x = row.getBoundingClientRect(); if (x.height > 0 && x.bottom >= foot && x.top < foot) return true; }
    return false;
  }
  async function tableSlice({ table, session, to = null, by = null } = {}) {
    let s = tableSessions.get(session);
    if (!s) {
      const tables = collectTables();
      const idx = table != null ? Math.floor(+table) : 1;
      if (!tables.length) throw new Error('No visible HTML data tables or ARIA grids were found on this page.');
      if (!Number.isInteger(idx) || idx < 1 || idx > tables.length) throw new Error(`Table ${table} out of range (found ${tables.length} table${tables.length === 1 ? '' : 's'}).`);
      const { el, grid } = tables[idx - 1];
      const found = tableScroller(el, grid);
      s = { el, idx, sc: found?.sc || null, page: !!found?.page };
      if (s.sc) { s.top = s.sc.scrollTop; s.left = s.sc.scrollLeft; }
      if (tableSessions.size > 8) tableSessions.delete(tableSessions.keys().next().value);
      tableSessions.set(session, s);
    }
    if (!s.el.isConnected) throw new Error(`Table ${s.idx} is no longer on the page.`);
    // Only scrolls and says what is there: the panel does the waiting for the
    // grid to draw and for more rows to load (collectTable), on its own timers,
    // which run on time while this page's are slowed on a hidden tab.
    let end = false;
    if (s.sc && (to != null || by != null)) {
      const r = tableRange(s);
      const y = Math.max(r.lo, Math.min(r.hi, to != null ? r.lo + +to : s.sc.scrollTop + +by));
      setTableScroll(s, y);
      // The end as it was before the scroll (a "Loading…" row added since makes it longer).
      end = s.sc.scrollTop >= r.hi - 2;
      // The scroll event comes with the next frame (a background tab shown as visible may draw none: 50 ms at most).
      for (let k = 0; k < 2; k++) await new Promise((r) => (document.hidden ? r() : (requestAnimationFrame(r), setTimeout(r, 50))));
    }
    const grid = parseTableGrid(s.el);
    // A "Loading…" row is the grid waiting, not one of its rows.
    grid.rows = grid.rows.filter((row) => !row.cells.every((c) => !c.text || /^loading\b/i.test(c.text)) || row.cells.every((c) => !c.text));
    const r = s.sc ? tableRange(s) : { lo: 0, hi: 0 };
    const y = s.sc ? s.sc.scrollTop : 0, base = s.sc ? (s.page ? 0 : s.sc.getBoundingClientRect().top + s.sc.clientTop) : 0;
    const rc = parseInt(s.el.getAttribute('aria-rowcount'), 10), cc = parseInt(s.el.getAttribute('aria-colcount'), 10);
    const cols = Math.max(grid.headers.length, ...grid.rows.map((x) => x.cells.length), 0);
    return {
      idx: s.idx, caption: grid.caption,
      headers: grid.headers,
      total: rc > 0 ? Math.max(0, rc - grid.headOffset) : null,
      cols, colsDeclared: cc > cols ? cc : null,
      rows: grid.rows.map((row) => {
        const b = row.el.getBoundingClientRect();
        return { n: row.index != null ? row.index - grid.headOffset : null, key: row.key, top: Math.round(b.top - base + y), h: Math.round(b.height), label: row.rowLabel, line: tableRowLine(grid, row) };
      }),
      scrolls: !!s.sc, y, atTop: !s.sc || y <= r.lo + 1, atBottom: !s.sc || y >= r.hi - 1, view: s.sc ? s.sc.clientHeight : 0,
      end, height: s.sc ? s.sc.scrollHeight : 0, fills: !s.sc || tableFillsView(s), busy: !!s.sc && tableLoading(s),
    };
  }
  // Puts the grid back where it was. Also after the run was stopped.
  async function tableRestore({ session } = {}) {
    const s = tableSessions.get(session);
    tableSessions.delete(session);
    if (!s?.sc || !s.el.isConnected) return false;
    if (Math.abs(s.sc.scrollTop - s.top) > 1) { setTableScroll(s, s.top); s.sc.scrollLeft = s.left; }
    return true;
  }

  function resolveTableAxis(spec, labels, kind) {
    if (typeof spec === 'number' && Number.isInteger(spec)) {
      if (spec < 1 || spec > labels.length) throw new Error(`${kind} ${spec} is out of range (1–${labels.length}).`);
      return spec - 1;
    }
    const raw = String(spec ?? '').trim();
    if (/^\d+$/.test(raw)) {
      const n = +raw;
      if (n < 1 || n > labels.length) throw new Error(`${kind} ${n} is out of range (1–${labels.length}).`);
      return n - 1;
    }
    const want = norm(raw);
    if (!want) throw new Error(`Empty ${kind} address.`);
    const exact = [];
    for (let i = 0; i < labels.length; i++) if (norm(labels[i]) === want) exact.push(i);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) throw new Error(`Ambiguous ${kind} "${raw}" matches indexes ${exact.map((i) => i + 1).join(', ')}. Use a 1-based index.`);
    throw new Error(`No ${kind} named "${raw}". Available: ${labels.map((l, i) => `${i + 1}:"${l}"`).slice(0, 20).join(', ')}`);
  }

  async function tableWrite({ table, edits } = {}) {
    if (!Array.isArray(edits) || edits.length < 1 || edits.length > 100) {
      throw new Error('table write needs edits: an array of 1–100 {column, row, value} objects. Nothing was changed.');
    }
    const tables = collectTables();
    if (!tables.length) throw new Error('No visible HTML data tables found on this page. Nothing was changed.');
    let idx = table != null ? Math.floor(+table) : (tables.length === 1 ? 1 : null);
    if (idx == null) {
      const names = tables.map((t, i) => `${i + 1}${t.grid.caption ? ` ("${t.grid.caption}")` : ''}`).join(', ');
      throw new Error(`Multiple tables on page (${names}); specify table (1-based index). Nothing was changed.`);
    }
    if (!Number.isInteger(idx) || idx < 1 || idx > tables.length) {
      throw new Error(`Table ${table} out of range (1–${tables.length}). Nothing was changed.`);
    }
    const { grid } = tables[idx - 1];
    const rowLabels = grid.rows.map((r) => r.rowLabel || '');
    const colCount = Math.max(grid.headers.length, ...grid.rows.map((r) => r.cells.length), 0);
    const colLabels = Array.from({ length: colCount }, (_, i) => grid.headers[i] || '');

    // Pre-validate every edit before mutating any cell.
    const plan = edits.map((e, i) => {
      if (!e || typeof e !== 'object') throw new Error(`edits[${i}] must be an object {column, row, value}. Nothing was changed.`);
      const rIdx = resolveTableAxis(e.row, rowLabels, 'row');
      const row = grid.rows[rIdx];
      const cIdx = resolveTableAxis(e.column, colLabels, 'column');
      const cell = row.cells[cIdx];
      if (!cell) throw new Error(`edits[${i}]: cell (row ${rIdx + 1}, col ${cIdx + 1}) does not exist. Nothing was changed.`);
      if (cell.gap) throw new Error(`edits[${i}]: column ${cIdx + 1} is not drawn in row ${rIdx + 1} (the grid draws only the columns in view): scroll it into view and read the table again. Nothing was changed.`);
      if (!cell.control || cell.control.readonly) {
        throw new Error(`edits[${i}]: cell (row ${rIdx + 1}, col ${cIdx + 1}) is read-only and has no editable control. Nothing was changed.`);
      }
      return { rIdx, cIdx, cell, value: e.value == null ? '' : String(e.value) };
    });

    begin();
    const applied = [];
    for (let i = 0; i < plan.length; i++) {
      const { rIdx, cIdx, cell, value } = plan[i];
      const ctrl = cell.control.el;
      const kind = cell.control.kind;
      const addr = `r${rIdx + 1}c${cIdx + 1}`;
      try {
        focusTarget(ctrl);
        ctrl.focus?.();
        let actual;
        if (kind === 'select') {
          const opts = [...ctrl.options];
          const opt = opts.find((o) => o.value === value)
            || opts.find((o) => clean(o.text).toLowerCase() === clean(value).toLowerCase())
            || opts.find((o) => clean(o.text).toLowerCase().includes(clean(value).toLowerCase()));
          if (!opt) throw new Error(`Option "${value}" not found in select at ${addr}.`);
          ctrl.value = opt.value;
          ctrl.dispatchEvent(new Event('input', { bubbles: true }));
          ctrl.dispatchEvent(new Event('change', { bubbles: true }));
          actual = ctrl.options[ctrl.selectedIndex]?.text || ctrl.value;
        } else if (kind === 'checkbox' || kind === 'radio') {
          const want = /^(true|1|yes|on|checked)$/i.test(value.trim());
          if (tag(ctrl) === 'input') {
            if (ctrl.checked !== want) ctrl.click();
            actual = ctrl.checked ? 'true' : 'false';
          } else {
            const cur = ctrl.getAttribute('aria-checked') === 'true';
            if (cur !== want) ctrl.click();
            actual = ctrl.getAttribute('aria-checked') === 'true' ? 'true' : 'false';
          }
          if (actual !== (want ? 'true' : 'false')) throw new Error(`Checkbox at ${addr} stayed ${actual} instead of ${want}.`);
        } else if (kind === 'contenteditable') {
          ctrl.textContent = value;
          ctrl.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: value }));
          ctrl.dispatchEvent(new Event('blur', { bubbles: true }));
          actual = clean(ctrl.innerText || ctrl.textContent || '');
          if (clean(actual) !== clean(value)) throw new Error(`Cell ${addr} read back "${actual}" instead of "${value}".`);
        } else {
          setNative(ctrl, value);
          ctrl.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: value }));
          ctrl.dispatchEvent(new Event('change', { bubbles: true }));
          actual = ctrl.value;
          if (!TuffKeys.sameValue(actual, value, true)) throw new Error(`Cell ${addr} read back "${actual}" instead of "${value}".`);
        }
        applied.push(`${addr}=${JSON.stringify(actual)}`);
      } catch (e) {
        const doneNote = applied.length ? ` Applied ${applied.length} earlier edit(s) before stopping: ${applied.join(', ')}.` : ' Nothing was changed.';
        throw new Error(`Table ${idx} write failed at edit ${i + 1} (${addr}): ${e.message}${doneNote}`);
      }
    }
    const diff = await finish(60, 500);
    return `Updated ${applied.length} cell${applied.length === 1 ? '' : 's'} in table ${idx} (verified by readback): ${applied.join(', ')}` + diff;
  }

  // ── Consent banners ──
  // obstacles.js knows the platforms and the words; here it gets eyes. Nothing
  // on this side clicks: the panel does, through the click path every click takes.
  const obEnv = () => ({ doc: document, win: window, visible, hitDeep, layerOf, HOST_ID });
  // A banner that mounts after the page: waited for only when a known platform
  // is on the page with its choice still open, and only on a page that just loaded.
  const CONSENT_WATCH_MS = 500, CONSENT_YOUNG_MS = 8000;
  const tick = (ms) => new Promise((r) => setTimeout(r, ms));
  const refFor = (el) => { const role = roleOf(el) || tag(el); return refOf(el, role, nameOf(el, role)); };
  const sayOf = (el) => clip(clean(OB.labelOf(el)) || nameOf(el, roleOf(el)) || 'the button', 60);
  // A button still sliding or fading in is not where it will be when the click
  // arrives: wait (briefly) for the animations it is part of, then for its box
  // to hold still.
  async function still(el, cap = 600) {
    const end = performance.now() + cap;
    const moving = (document.getAnimations?.() || []).filter((a) => a.playState === 'running' && a.effect?.target && within(a.effect.target, el)
      && a.effect.getComputedTiming?.().iterations !== Infinity);
    if (moving.length) await Promise.race([Promise.allSettled(moving.map((a) => a.finished)), tick(cap)]);
    const box = () => { const r = el.getBoundingClientRect(); return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}`; };
    for (let was = box(); ;) {
      await tick(50);
      const now = box();
      if (now === was || performance.now() > end) return;
      was = now;
    }
  }
  // What the panel needs to act: the button to click (pick, ref, label), or why
  // none is clicked (left with what the banner offers; frame for one this
  // document cannot reach into).
  async function consentPlan(found) {
    const base = { id: found.p.id, name: found.p.name };
    if (found.frame) return { ...base, frame: describe(found.frame), frameRef: refFor(found.frame) };
    if (!found.pick) {
      const offers = [
        ...Object.entries(found.buttons).map(([kind, el]) => ({ kind, label: sayOf(el), ref: refFor(el) })),
        ...(found.unrecognised || []).map((el) => ({ kind: 'other', label: sayOf(el), ref: refFor(el) })),
      ];
      return { ...base, left: true, ...(found.pay ? { pay: true } : {}), offers };
    }
    const el = found.buttons[found.pick] || (found.pick === 'close2' ? found.buttons.close : null);
    await still(el);
    return { ...base, pick: found.pick, ref: refFor(el), label: sayOf(el) };
  }
  // null when the page has no consent banner; { watched } when a wait for a late one found none.
  // youngMs: how long after its load a page still counts as one whose banner may be on its way.
  async function consentScan({ policy = 'reject', watch = true, youngMs = CONSENT_YOUNG_MS, framed = !!PREFIX, layer2 = false } = {}) {
    if (!OB || policy === 'off') return null;
    const t0 = performance.now(), env = obEnv();
    let found = OB.find(env, { policy, framed, layer2 }), watched = 0;
    const scanMs = performance.now() - t0;
    if (!found && watch && t0 < youngMs && OB.pending(env)) {
      while (!found && performance.now() - t0 < CONSENT_WATCH_MS) { await tick(60); found = OB.find(env, { policy, framed, layer2 }); }
      watched = Math.round(performance.now() - t0);
    }
    if (!found) return watched ? { watched } : null;
    return { ...await consentPlan(found), watched, scanMs: +scanMs.toFixed(2) };
  }
  // After a consent click: { gone }, the settings layer's next button, { frame }
  // for a settings layer in a cross-origin iframe, or { stuck }.
  // A banner fading out is given time to go before anything else is concluded.
  async function consentNext({ id, after, framed = !!PREFIX, layer2 = false } = {}) {
    if (!OB) return { gone: true };
    const t0 = performance.now(), env = obEnv();
    for (;;) {
      const n = OB.next(env, { id, after, framed, layer2 }), dt = performance.now() - t0;
      // After "manage" the banner goes before its settings come: gone only once that has lasted.
      if (n.gone && (after !== 'manage' || dt >= 1200)) return { gone: true };
      if (n.frame) return { frame: describe(n.frame), frameRef: refFor(n.frame) };
      if (n.pick && dt >= (n.last || after !== 'manage' ? 700 : 0)) { await still(n.el); return { pick: n.pick, ref: refFor(n.el), label: sayOf(n.el) }; }
      if (dt >= 2000) return { stuck: true };
      await tick(60);
    }
  }
  // A page's first view for the panel: wait for it to render, see to a consent
  // banner, and when none needs a click hand back the snapshot in the same call,
  // so a page without one costs no extra trip.
  async function opening({ policy = 'off', maxChars = 10000, watch = true, wait = true, view = true, youngMs } = {}) {
    if (wait) await ready();
    const t0 = performance.now();
    const c = await consentScan({ policy, watch, youngMs });
    const out = { consentMs: +(performance.now() - t0).toFixed(2), watched: c?.watched || 0 };
    if (c?.id) out.consent = c;
    if (view && !c?.pick) out.snapshot = await snapshot({ mode: 'all', maxChars });
    return out;
  }

  // Interactive element picker for the panel's crosshair button (D13): highlights
  // hovered elements in a shadow overlay, intercepts the click so the page doesn't
  // act, and returns a compact description (tag, role, name, selector, text, rect).
  let activePickerCancel = null;
  function cancelPick() {
    if (activePickerCancel) { const fn = activePickerCancel; activePickerCancel = null; fn(); return true; }
    return false;
  }
  function cssEsc(s) {
    return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : String(s).replace(/([^\w-])/g, '\\$1');
  }
  function shortSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) {
      const idSel = '#' + cssEsc(el.id);
      try { if (document.querySelectorAll(idSel).length === 1) return idSel; } catch {}
    }
    const parts = [];
    let cur = el;
    for (let depth = 0; cur && cur.nodeType === 1 && cur !== document.documentElement && depth < 4; depth++) {
      let seg = cur.tagName.toLowerCase();
      if (cur.id) {
        const idSel = '#' + cssEsc(cur.id);
        try { if (document.querySelectorAll(idSel).length === 1) { parts.unshift(idSel); break; } } catch {}
      }
      const tid = cur.getAttribute('data-testid') || cur.getAttribute('name');
      if (tid && tid.length <= 40) seg += `[${cur.hasAttribute('data-testid') ? 'data-testid' : 'name'}="${tid.replace(/"/g, '\\"')}"]`;
      else if (cur.parentElement) {
        const sibs = [...cur.parentElement.children].filter((c) => c.tagName === cur.tagName);
        if (sibs.length > 1) seg += `:nth-of-type(${sibs.indexOf(cur) + 1})`;
      }
      parts.unshift(seg);
      const sel = parts.join(' > ');
      try { if (document.querySelectorAll(sel).length === 1) return sel; } catch {}
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }
  function pickElement() {
    cancelPick();
    return new Promise((resolve) => {
      const host = document.createElement('div');
      host.id = HOST_ID + '-pick';
      host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
      const root = host.attachShadow({ mode: 'open' });
      fillRoot(root, `
        .box{position:fixed;border:2px solid #f59e0b;background:rgba(245,158,11,.12);border-radius:4px;pointer-events:none;transition:all .04s linear;display:none;}
        .tip{position:fixed;padding:3px 7px;border-radius:5px;background:#111318;color:#f8fafc;font:600 11px/1.3 -apple-system,system-ui,sans-serif;box-shadow:0 4px 12px rgba(0,0,0,.35);white-space:nowrap;max-width:320px;overflow:hidden;text-overflow:ellipsis;pointer-events:none;display:none;}
        .bar{position:fixed;top:10px;left:50%;transform:translateX(-50%);padding:5px 11px;border-radius:999px;background:#111318;color:#f8fafc;font:500 12px/1.3 -apple-system,system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.35);pointer-events:none;}
      `, `<div class="bar">Click an element to attach it · Esc to cancel</div><div class="box"></div><div class="tip"></div>`);
      const box = root.querySelector('.box');
      const tip = root.querySelector('.tip');
      (document.documentElement || document.body).appendChild(host);
      let current = null;
      const cleanup = () => {
        clearTimeout(timer);
        document.removeEventListener('mousemove', onMove, true);
        document.removeEventListener('pointerdown', stopEv, true);
        document.removeEventListener('mousedown', stopEv, true);
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('keydown', onKey, true);
        host.remove();
        if (activePickerCancel === cancel) activePickerCancel = null;
      };
      const cancel = () => { cleanup(); resolve(null); };
      activePickerCancel = cancel;
      const timer = setTimeout(cancel, 60000);
      const targetAt = (x, y) => {
        const hit = hitDeep(x, y)?.el || document.elementFromPoint(x, y);
        if (!hit || hit === host || hit.closest?.(`#${HOST_ID},#${HOST_ID}-pick`)) return null;
        return hit;
      };
      const onMove = (e) => {
        const el = targetAt(e.clientX, e.clientY);
        current = el;
        if (!el) { box.style.display = 'none'; tip.style.display = 'none'; return; }
        const r = rectOf(el);
        box.style.display = 'block';
        box.style.left = `${r.x}px`; box.style.top = `${r.y}px`;
        box.style.width = `${r.w}px`; box.style.height = `${r.h}px`;
        const role = roleOf(el);
        const name = (nameOf(el) || '').slice(0, 60);
        const tag = el.tagName.toLowerCase();
        tip.textContent = [role && role !== tag ? `${tag}[${role}]` : tag, name ? `“${name}”` : ''].filter(Boolean).join(' ');
        tip.style.display = 'block';
        tip.style.left = `${Math.max(8, Math.min(window.innerWidth - 260, r.x))}px`;
        tip.style.top = `${r.y >= 28 ? r.y - 24 : Math.min(window.innerHeight - 28, r.y + r.h + 4)}px`;
      };
      const stopEv = (e) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
      const onClick = (e) => {
        stopEv(e);
        const el = targetAt(e.clientX, e.clientY) || current;
        cleanup();
        if (!el) { resolve(null); return; }
        const r = rectOf(el);
        const rawText = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 400);
        resolve({
          tag: el.tagName.toLowerCase(),
          role: roleOf(el) || '',
          name: (nameOf(el) || '').slice(0, 140),
          text: rawText,
          selector: shortSelector(el),
          rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) },
          url: location.href,
        });
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { stopEv(e); cancel(); }
      };
      document.addEventListener('mousemove', onMove, true);
      document.addEventListener('pointerdown', stopEv, true);
      document.addEventListener('mousedown', stopEv, true);
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKey, true);
    });
  }

  window.__tuff = {
    snapshot, find, refsGone, click, clickBurst, clickRepeat, point, surfaceAt, onDrawing, burstPoints, type, key, insertAtCaret, placeCaret, humanOp, keyPrep, caretMark, caretCheck, scroll, hover, selectOption, drag, dragPoints, dragCheck, drawn, dragBurst, dragBurstPoints, reorderPlan, reorderStatus, surfaceInspect, paste, pasteImage, clipboardCopy, menuFind, menuHas, menuSubs, elementRect,
    fullPageSize, expectText, resolveDownloadLink, findFileInput, verifyFileInput, assignFileInputSynthetic, dropWatch, dropSeen, dropRelease, dropFiles, tableRead, tableWrite, tableSlice, tableRestore,
    prepField: (t) => { const info = prepField(t); delete info.el; return info; },
    setValue, setSlider, fieldState, reselect, guard, unguard, allowDialog, execPaste, fieldKind, editorFocused, editorText, riskOf, enterRisk, keyRisk, fieldRisk, submitBlock, backgroundHint,
    sealField, signInForm, signInFill, signInSubmit, signInClear, checkoutForm, checkoutFill,
    comboInfo, optionFind, comboValue, comboDone, comboMiss, lateChanges,
    dragDone: (desc, diff, drew) => { const c = dragCheck(drew); const f = dragFailed(desc, c, diff); if (f) throw f; return c.text; },
    text, waitFor, arrived, viewport, viewMeta, autoView, paintSettle, begin, changes, changedContext, changeReport, headingWait, entersStep, surfaceAppeared, surfaceStill,
    settle: (q, c) => finish(q, c),
    // Tests: how long the whole-page walk behind the change report may take.
    screenBudget: (ms) => { SCREEN_MS = ms; },
    // Tests: how long an unread change watch lasts.
    watchLife: (ms) => { WATCH_LIFE_MS = ms; },
    quiet: (q, c) => settle(q, c).then(() => true), dialogGate,
    capturePrep, captureDone,
    frames, frameInfo, frameBox, activeFrame, labelProbe, pointerAt, framePrefix: () => PREFIX,
    // The run is over: nothing is left watching the page.
    overlay: (on, label, ctl) => { if (!on) { endWatch(); disarm(); tailStop(); } return fx.show(on, label, ctl); },
    pillLock: (pts, ms) => fx.lock(pts, ms),
    // Tests and frames.js: the element at a point, never the pill's buttons.
    topAt: (x, y) => topAt(document, x, y),
    // Tests: the pill's closed root (this object lives in the extension's own world).
    pillRoot: () => fx.root(),
    // The user worked on the page (Take over): every ref read before means nothing now.
    forgetRefs: () => { refs = new Map(); ids = new WeakMap(); return true; },
    cursorTo: (x, y, track) => fx.cursor(x, y, track),
    hrefs,
  };
  // ── What is being bought ──
  // A press on "Add to cart" says which product it was for: its picture and name go to
  // the panel, which keeps them for the app that asks the user about paying (tools.js).
  const CART_RE = /\b(add|put)\b.*\b(cart|bag|basket|trolley|order)\b|^add( \d.*)?$|^(buy|order) (it )?now\b|^buy$|^pre-?order\b|\b(ajouter|mettre)\b.*\bpanier\b|^acheter\b|\bin den (waren|einkaufs)(korb|wagen)\b|^jetzt kaufen\b|\b(añadir|agregar)\b.*\b(carrito|cesta|bolsa)\b|^comprar\b/i;
  const PHOTO_MIN = 90;
  function goodsOf(el) {
    const at = (r) => r.width * r.height;
    for (let box = el.parentElement || el.getRootNode().host; box; box = box.parentElement || box.getRootNode().host) {
      let best = null, most = 0;
      for (const img of box.querySelectorAll('img')) {
        const r = img.getBoundingClientRect(), src = img.currentSrc || img.src;
        // Not an icon, not a banner, and really there.
        if (!img.naturalWidth || Math.min(r.width, r.height) < PHOTO_MIN || r.width > r.height * 3 || !/^(https?|data:image\/)/.test(src) || at(r) <= most || !visible(img)) continue;
        best = img; most = at(r);
      }
      if (!best) continue;
      const title = box.querySelector('h1') || box.querySelector('[itemprop=name], h2, h3, h4');
      return { src: best.currentSrc || best.src, name: clip(clean(title?.textContent) || clean(best.alt) || clean(document.querySelector('h1')?.textContent), 120) };
    }
    return null;
  }
  addEventListener('click', (e) => {
    try {
      const el = e.composedPath().find((n) => n.nodeType === 1 && n.matches('button, a, input[type=submit], input[type=button], input[type=image], [role=button], [role=link]'));
      if (!el || !CART_RE.test(nameOf(el, 'button'))) return;
      const goods = goodsOf(el);
      if (goods) chrome.runtime.sendMessage({ tuffGoods: goods }).catch(() => {});
    } catch { /* the page's own click goes on */ }
  }, true);
  // Which of these names the page shows.
  function namesShown(names) {
    const flat = (s) => clean(s).toLowerCase(), all = flat(document.body?.innerText);
    return names.map((n) => !!n && all.includes(flat(n).replace(/…$/, '').slice(0, 40).trim()));
  }

  // Obstacles: covers, and consent banners.
  Object.assign(window.__tuff, { namesShown });
  Object.assign(window.__tuff, { uncover, opening, consentScan, consentNext, pickElement, cancelPick });
})();
