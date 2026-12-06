// TuffAgent page runtime. Lives in the extension's isolated world, so refs
// survive between tool calls without touching the page's own JS.
(() => {
  if (window.__tuff) return;

  const HOST_ID = '__tuff_host';
  const DOCUMENT_ID = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  const refs = new Map();
  const ids = new WeakMap();
  let seq = 0;

  // role + name are kept so a ref whose element was re-rendered can be found again.
  const refOf = (el, role, name) => {
    let r = ids.get(el);
    if (!r) { r = 'e' + (++seq); ids.set(el, r); refs.set(r, { w: new WeakRef(el) }); }
    if (role && name) Object.assign(refs.get(r), { role, name });
    return r;
  };
  const isRef = (s) => /^e\d+$/.test(s);
  // Where an element was, and the text around it (its row, card or section):
  // what a re-rendered replacement must still match. textContent, not innerText:
  // this runs for every control of every snapshot.
  const ctxOf = (el) => { const g = el.closest(GROUP_SEL) || el.parentElement; return g ? clip(clean(g.textContent), 120) : ''; };
  const byRef = (r) => {
    const id = String(r).trim().replace(/^\[|\]$/g, '');
    const e = refs.get(id);
    const el = e?.w.deref();
    if (el && el.isConnected) return el;
    return e?.name ? refind(id, e) : null;
  };
  // Frameworks swap nodes on re-render: take the one visible element with the same role and name.
  // Several share a role and name (a list's "Delete" buttons): only the one still
  // sitting where the old one was, in a row that still says the same thing, is
  // it. Anything else stays stale: after a reorder the same position is another row.
  function refind(id, e) {
    const hits = [];
    for (const el of elements(document.body || document.documentElement)) {
      if ((roleOf(el) || tag(el)) !== e.role || nameOf(el, e.role) !== e.name || !visible(el)) continue;
      hits.push(el);
      if (hits.length > 1 && !e.rect) return null;
    }
    const hit = hits.length === 1 ? hits[0] : hits.length > 1 && e.rect ? hits.find((el) => sameSpot(el, e.rect) && ctxOf(el) === e.ctx) : null;
    if (!hit) return null;
    ids.set(hit, id); e.w = new WeakRef(hit);
    return hit;
  }
  const sameSpot = (el, was) => {
    const r = rectOf(el);
    return Math.abs(r.x - was.x) <= 6 && Math.abs(r.y - was.y) <= 6 && Math.abs(r.w - was.w) <= 6 && Math.abs(r.h - was.h) <= 6;
  };

  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const tag = (el) => el.tagName.toLowerCase();
  const styleOf = (el) => el.ownerDocument.defaultView.getComputedStyle(el);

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

  function isInteractive(el, role) {
    if (role && ROLES.has(role)) return true;
    if (el.hasAttribute('onclick') || (el.tabIndex >= 0 && el.hasAttribute('tabindex') && role !== 'heading')) return true;
    return role !== 'heading' && (pointer(el) || isDraggableItem(el));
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
    const from = [el, el.querySelector?.('svg, i, use, [class*="icon" i], [data-icon]')].filter(Boolean);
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
      if (lb) n = lb.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent || '').join(' ');
    }
    const field = role === 'textbox' || role === 'searchbox' || role === 'combobox' || role === 'spinbutton' || role === 'slider';
    if (!n && el.labels?.length) n = [...el.labels].map((l) => l.textContent).join(' ');
    if (!n) n = el.getAttribute('alt') || '';
    if (!n && !field && tag(el) !== 'select') n = el.innerText || (el.namespaceURI === 'http://www.w3.org/2000/svg' ? el.textContent : '') || '';
    if (!n && tag(el) === 'input' && /^(submit|button|reset)$/.test(el.type)) n = el.value;
    if (!n) n = el.getAttribute('title') || el.getAttribute('placeholder') || '';
    if (!n && field) n = nearLabel(el);
    if (!n) n = el.getAttribute('name') || '';
    if (!n && !field) {
      const img = el.querySelector?.('img[alt], svg[aria-label], [title], svg title');
      if (img) n = img.getAttribute('alt') || img.getAttribute('aria-label') || img.getAttribute('title') || img.textContent || '';
    }
    if (!clean(n) && !field && el.tagName !== 'IMG') n = iconHint(el);
    return clip(clean(n), 80);
  }

  function visible(el) {
    if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }

  // Rect in top-level viewport coordinates (adds same-origin iframe offsets).
  function rectOf(el) {
    const r = el.getBoundingClientRect();
    let x = r.left, y = r.top;
    let win = el.ownerDocument.defaultView;
    while (win && win !== window && win.frameElement) {
      const fr = win.frameElement.getBoundingClientRect();
      x += fr.left + win.frameElement.clientLeft; y += fr.top + win.frameElement.clientTop;
      win = win.parent;
    }
    return { x, y, w: r.width, h: r.height, cx: x + r.width / 2, cy: y + r.height / 2, ox: x - r.left, oy: y - r.top };
  }

  // Part of the element inside the viewport (top-level coords), or null.
  function viewRect(el) {
    const r = rectOf(el);
    const x1 = Math.max(0, r.x), y1 = Math.max(0, r.y), x2 = Math.min(innerWidth, r.x + r.w), y2 = Math.min(innerHeight, r.y + r.h);
    if (x2 - x1 < 1 || y2 - y1 < 1) return null;
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, ox: r.ox, oy: r.oy, full: r };
  }

  const frameDoc = (f) => { try { return f.contentDocument; } catch { return null; } };
  const within = (anc, n) => { while (n) { if (n === anc) return true; n = n.parentNode || n.host; } return false; };

  // Topmost element at a viewport point, descending into shadow roots and same-origin frames.
  function hitDeep(x, y) {
    let doc = document, lx = x, ly = y, el = doc.elementFromPoint(lx, ly);
    for (;;) {
      while (el?.shadowRoot) { const inner = el.shadowRoot.elementFromPoint(lx, ly); if (!inner || inner === el) break; el = inner; }
      if (el && (el.tagName === 'IFRAME' || el.tagName === 'FRAME')) {
        const d = frameDoc(el);
        if (!d) break;
        const fr = el.getBoundingClientRect();
        lx -= fr.left + el.clientLeft; ly -= fr.top + el.clientTop;
        doc = d; el = d.elementFromPoint(lx, ly);
        continue;
      }
      break;
    }
    return { el, lx, ly };
  }

  // Not hidden behind a dialog, sticky header, etc.
  function onTop(el, r) {
    const hit = el.ownerDocument.elementFromPoint(r.cx - r.ox, r.cy - r.oy);
    return !hit || within(el, hit) || within(hit, el);
  }

  // The element that really has keyboard focus (through shadow roots and frames).
  function deepActive() {
    let a = document.activeElement;
    for (;;) {
      if (a?.shadowRoot?.activeElement) { a = a.shadowRoot.activeElement; continue; }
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

  function* elements(root) {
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
      if (node.shadowRoot) yield* elements(node.shadowRoot);
      if (t === 'IFRAME' || t === 'FRAME') {
        const d = frameDoc(node);
        if (d?.body) yield* elements(d.body);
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

  function describe(el) {
    const role = roleOf(el) || tag(el);
    const name = nameOf(el, role);
    return `[${refOf(el, role, name)}] ${role}${name ? ` "${name}"` : ''}`;
  }

  function line(el, role, name) {
    let s = `[${refOf(el, role, name)}] ${role}`;
    if (name) s += ` "${name}"`;
    const t = tag(el);
    if (t === 'input' || t === 'textarea') {
      if (el.type === 'checkbox' || el.type === 'radio') s += el.checked ? ' checked' : '';
      else if (el.type === 'password') s += el.value ? ' value=•••' : '';
      else {
        if (el.value) s += ` value="${clip(clean(el.value), 60)}"`;
        else if (el.placeholder && el.placeholder !== name) s += ` placeholder="${clip(el.placeholder, 40)}"`;
        if (el.type && el.type !== 'text' && el.type !== 'textarea' && (role === 'textbox' || role === 'slider')) s += ` type=${el.type}`;
        if (el.type === 'range') s += ` min=${el.min || 0} max=${el.max || 100}`;
      }
      if (el.required) s += ' required';
    } else if (t === 'select') {
      const opts = [...el.options].slice(0, 12).map((o) => clip(clean(o.text), 30));
      s += ` value="${clip(clean(el.selectedOptions[0]?.text || ''), 40)}" options=[${opts.join(' | ')}${el.options.length > 12 ? ` …+${el.options.length - 12}` : ''}]`;
    } else if (t === 'label') {
      if (el.control?.checked) s += ' checked';
    } else if (role === 'link') {
      const href = el.getAttribute('href') || '';
      if (href && !href.startsWith('javascript:') && href !== '#') {
        let h = href;
        try { const u = new URL(href, location.href); h = u.origin === location.origin ? u.pathname + u.search : u.href; } catch {}
        s += ` → ${clip(h, 70)}`;
      }
      if (el.target === '_blank') s += ' (new tab)';
    } else if (isEditable(el)) {
      const v = clean(el.innerText);
      if (v) s += ` value="${clip(v, 60)}"`;
    }
    const aria = (a) => el.getAttribute(a);
    if (aria('aria-checked') === 'true') s += ' checked';
    else if (aria('aria-checked') === 'mixed') s += ' mixed';
    if (aria('aria-selected') === 'true') s += ' selected';
    if (aria('aria-current') && aria('aria-current') !== 'false') s += ' current';
    if (aria('aria-expanded')) s += ` expanded=${aria('aria-expanded')}`;
    if (aria('aria-pressed') === 'true') s += ' pressed';
    if (aria('aria-invalid') === 'true') s += ' invalid';
    if (el.disabled || aria('aria-disabled') === 'true') s += ' disabled';
    if (isDraggableItem(el) && !ROLES.has(role)) s += ' draggable';
    if (role === 'slider' && t !== 'input' && aria('aria-valuenow') != null) s += ` value=${aria('aria-valuetext') || aria('aria-valuenow')}`;
    if (!isField(el) && el !== document.body && el !== document.documentElement && el.scrollHeight > el.clientHeight + 120 && /(auto|scroll|overlay)/.test(styleOf(el).overflowY)) {
      s += ` (scrollable, ${Math.round(el.scrollTop)}/${Math.round(el.scrollHeight - el.clientHeight)}px)`;
    }
    if (role === 'heading') s = s.replace('heading', 'h' + (t.match(/h(\d)/)?.[1] || aria('aria-level') || ''));
    return s;
  }

  // ── Reading text the way a person sees it ──

  // Hidden elements (display:none, visibility, sr-only clips) don't count.
  const shown = (el) => !el.checkVisibility || el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });

  // A block's own words: its text and inline children's, but not nested blocks
  // (listed on their own) or controls (listed with refs).
  // With links (an array), links inside the text are written inline as
  // [text](ref) and collected, so prose reads as prose in snapshots.
  function ownText(el, links) {
    let s = '';
    for (const n of el.childNodes) {
      if (n.nodeType === 3) s += n.data;
      else if (n.nodeType === 1) {
        if (n.tagName === 'BR') s += ' ';
        else if (!INLINE.has(n.tagName) || !shown(n)) continue;
        else if (links && n.tagName === 'A' && n.hasAttribute('href')) {
          const name = nameOf(n, 'link');
          // Footnote markers ("[12]") stay plain text.
          if (!name || /^\[[^\]]{1,4}\]$/.test(name)) { s += name; (links.notes ||= []).push(n); continue; }
          s += `[${name}](${refOf(n, 'link', name)})`;
          links.push(n);
        } else if (!n.matches(CONTROL_SEL) && !isInteractive(n, roleOf(n))) s += ownText(n, links);
      }
    }
    return s;
  }

  // Visible text under root, minus what sits inside controls.
  function plainText(root, max = 600) {
    const w = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const skip = new Map();
    const blocked = (p) => {
      if (!p || p === root) return false;
      if (skip.has(p)) return skip.get(p);
      const v = /^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName) || !shown(p) || isInteractive(p, roleOf(p)) || blocked(p.parentElement);
      skip.set(p, v);
      return v;
    };
    let s = '';
    for (let n = w.nextNode(), i = 0; n && s.length < max && i < 3000; n = w.nextNode(), i++) {
      if (!n.data.trim() || blocked(n.parentElement)) continue;
      s += ' ' + n.data;
    }
    return clip(clean(s), max);
  }

  const ROW_ROLES = new Set(['row']);
  // A table row on one line: "| cell | cell |".
  function rowText(tr) {
    // A row holding whole tables is page layout (old-school sites): its inner rows speak for it.
    if (tr.querySelector('table, [role=grid], [role=table]')) return '';
    const cells = [...tr.children].filter((c) => /^(TD|TH)$/.test(c.tagName) || /^(cell|gridcell|columnheader|rowheader)$/.test(c.getAttribute('role')));
    if (!cells.length) return '';
    const parts = cells.map((c) => clip(clean(c.innerText), 80));
    return parts.some(Boolean) ? clip(`| ${parts.join(' | ')} |`, 400) : '';
  }

  // The open modal, if any: everything else is behind it.
  function openModal() {
    for (const d of document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]')) {
      if (!visible(d)) continue;
      if (d.matches('dialog') ? d.matches(':modal') : d.getAttribute('aria-modal') === 'true' || d.getAttribute('role') === 'alertdialog') return d;
    }
    return null;
  }

  // Wait for the page to have something to show: DOM ready, quiet, and past the
  // near-empty shell that client-rendered apps paint first.
  async function ready(cap = 2500) {
    if (document.readyState === 'loading') {
      await new Promise((r) => { document.addEventListener('DOMContentLoaded', r, { once: true }); setTimeout(r, cap); });
    }
    const busy = () => !!document.querySelector('body > [aria-busy=true], main[aria-busy=true]');
    const sparse = () => (document.body?.innerText || '').trim().length < 150 || busy();
    // A loaded page that already shows content, a form or a drawing surface (a
    // short login form, a canvas app) only needs a brief quiet, not the wait for text.
    if (document.readyState === 'complete' && !busy() && (!sparse() || document.querySelector('canvas, input:not([type=hidden]), textarea, select'))) {
      await settle(60, 300);
      return;
    }
    await settle(120, 1000);
    const t0 = performance.now();
    while (sparse() && performance.now() - t0 < cap) await settle(150, 500);
  }

  // The page in reading order: text blocks, headings, table rows and controls
  // with refs. When it doesn't fit, what's on screen (and an open dialog) wins,
  // then whatever is nearest to the viewport.
  async function snapshot({ mode = 'all', maxChars = 24000, viewportOnly = false, wait = false } = {}) {
    if (wait) await ready();
    const all = mode !== 'interactive';
    const items = [];
    let above = 0, below = 0, capped = false;
    const vh = innerHeight, vw = innerWidth;
    const modal = openModal();
    const doneText = new WeakSet();
    const listed = new WeakMap();
    // Links already written inside a text line.
    const inlined = new WeakSet();
    for (const el of elements(document.body || document.documentElement)) {
      if (items.length > 5000) { capped = true; break; }
      const t = el.tagName;
      const role = roleOf(el);
      const interactive = isInteractive(el, role);
      let s = null;
      if (!interactive) {
        if ((t === 'IFRAME' || t === 'FRAME') && !frameDoc(el) && visible(el)) {
          const r = el.getBoundingClientRect();
          if (r.width > 40 && r.height > 20) {
            let host = '';
            try { host = new URL(el.src, location.href).host; } catch {}
            s = `[${refOf(el)}] frame (cross-origin${host ? ' ' + host : ''}: contents hidden; run_js frame:"${host}" or screenshot)`;
          }
        } else if (role === 'heading') {
          if (visible(el)) s = line(el, role, nameOf(el, role));
          if (s) doneText.add(el);
        } else if (t === 'CANVAS' && visible(el)) {
          const r = rectOf(el);
          if (r.w >= 100 && r.h >= 100) {
            const nm = nameOf(el, 'canvas');
            s = `[${refOf(el, 'canvas', nm)}] canvas${nm ? ` "${nm}"` : ''} (${Math.round(r.w)}×${Math.round(r.h)})`;
          }
        } else if ((t === 'svg' || t === 'SVG') && role === 'img' && visible(el)) {
          const r = rectOf(el);
          if (r.w >= 100 && r.h >= 100) {
            const nm = nameOf(el, 'img');
            s = `[${refOf(el, 'svg', nm)}] svg${nm ? ` "${nm}"` : ''} (${Math.round(r.w)}×${Math.round(r.h)})`;
          }
        } else if (el.namespaceURI === 'http://www.w3.org/2000/svg' && t !== 'svg' && t !== 'SVG' && visible(el)) {
          const nm = nameOf(el, role);
          if (nm) s = line(el, role || tag(el), nm);
        } else if (all) {
          if (t === 'TR' || ROW_ROLES.has(el.getAttribute('role'))) {
            if (visible(el)) { s = rowText(el); if (s) doneText.add(el); }
          } else if (role === 'img') {
            const alt = clean(el.getAttribute('alt'));
            if (alt.length > 2 && !el.closest(CONTROL_SEL) && visible(el)) s = `img "${clip(alt, 80)}"`;
          } else if (!INLINE.has(t)) {
            let p = el.parentElement, dup = false;
            for (let k = 0; p && k < 40; p = p.parentElement, k++) if (doneText.has(p) && (p.tagName === 'TR' || p.matches('[role=row]'))) { dup = true; break; }
            if (!dup && !el.closest(CONTROL_SEL)) {
              const links = [];
              const txt = clean(ownText(el, links));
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
        if (!dup) { s = line(el, role || tag(el), name); listed.set(el, name); }
      }
      if (!s) continue;
      const r = rectOf(el);
      // A control's ref remembers where it was and what surrounds it, so a
      // re-rendered replacement can be told from a different row's control.
      const rid = /^\[(e\d+)\]/.exec(s)?.[1];
      if (rid) Object.assign(refs.get(rid), { rect: r, ctx: ctxOf(el) });
      const off = r.y + r.h < 0 ? 'above' : r.y > vh ? 'below' : (r.x + r.w < 0 || r.x > vw) ? 'side' : '';
      if (off === 'above') above++;
      if (off === 'below') below++;
      if (viewportOnly && off) continue;
      const dist = modal && within(modal, el) ? -1 : off === 'above' ? -(r.y + r.h) : off === 'below' ? r.y - vh : off ? vw : 0;
      items.push({ s: off ? s + ' ·off' : s, dist });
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
    let gap = 0;
    items.forEach((it, i) => {
      if (keep && !keep[i]) { gap++; return; }
      if (gap) { out.push(`… ${gap} line${gap === 1 ? '' : 's'} not shown (scroll there, or find / get_text query)`); gap = 0; }
      out.push(it.s);
    });
    if (gap) out.push(`… ${gap} line${gap === 1 ? '' : 's'} not shown (scroll there, or find / get_text query)`);
    if (capped) out.push('… page too large; stopped listing. Use find, get_text with query, or scroll + viewport_only.');
    if (!out.length) out.push('(nothing found — page may still be loading, or content is in a canvas/cross-origin frame: try screenshot)');

    const se = document.scrollingElement || document.documentElement;
    const focus = deepActive();
    const head = [
      `${document.title || '(untitled)'} — ${location.href}`,
      `viewport ${vw}×${vh}, scroll ${Math.round(se.scrollTop)}/${Math.max(0, se.scrollHeight - vh)}` +
        (above || below ? `, ${above} lines above / ${below} below viewport (·off)` : ''),
    ];
    if (focus && focus !== document.body && focus !== document.documentElement && isField(focus)) head.push(`focused: ${line(focus, roleOf(focus) || tag(focus), nameOf(focus, roleOf(focus)))}`);
    if (modal) head.push(`A dialog is open: ${describe(modal)} — its contents are listed first; the page behind it is blocked.`);
    return head.concat('', out).join('\n');
  }

  // ── Finding elements by what they say ──

  // Submenu arrows ("Roboto ►", "More ▾", "Preferences ›") and quotes don't count toward a label.
  const norm = (s) => clean(s).toLowerCase().replace(/[‘’'"“”…►▸▶◄◀▾▴▼▲›‹]|\.\.\.$/g, '').replace(/\s+/g, ' ').trim();
  // A label as a match key: menu items carry their shortcut ("Copy ⌘C", "Bold Ctrl+B",
  // "HeaderCtrl+⌘O Ctrl+⌘H") or promo badges ("Page elementsUpdated►"), which aren't part of the name.
  const labelKey = (s) => norm(
    clean(s)
      .replace(/(?<=[a-z])(?:New|Updated|Premium|Beta)(?=\s|[►▸▶]|$)/g, '')
      .replace(/(?:\s*(?:(?:[⌘⌥⇧⌃]|(?:ctrl|alt|shift|cmd|meta|option)\+)+\s*[\w.,/;=+`\\[\]-]{1,6}))+(?=\s*[►▸▶]?$)/gi, ''),
  );

  // Words in a label that mean the control changes or destroys something. A
  // partial match carrying one ("Position" → "Lock position and appearance",
  // "Bookmark" → "Move to previous bookmark") is never clicked on a guess.
  const RISKY = /\b(lock|unlock|delete|remove|move to|trash|discard|clear|reset|erase|archive|uninstall|unsubscribe|leave|sign out|log out|revoke|disconnect|replace all|change all|apply to all)\b/i;
  const risky = (name, want) => RISKY.test(name) && !RISKY.test(want);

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

  function find({ query, limit = 25 }) {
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
      if (exact) hits.push({ score: (same ? 10 : 0) + (interactive ? 2 : 0) + (nm === q ? 3 : 0) + (hay.startsWith(q) ? 1 : 0) + (off ? 0 : 0.5), s });
      else near.push({ score: got / label.length * 4 + (nm === phrase ? 6 : nm.startsWith(phrase) ? 2 : label.includes(nm) ? 3 : 0) + (roleWant.includes(role) ? 2 : 0) + (interactive ? 1 : 0), s });
    }
    const top = (list) => list.sort((a, b) => b.score - a.score).slice(0, limit).map((h) => h.s).join('\n');
    if (hits.length) return top(hits);
    if (near.length) return `No exact match for "${query}"; closest by label words:\n${top(near)}`;
    return `No matches for "${query}". find matches visible label text — query with the words on the element, e.g. "Playfair Display".`;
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
      if (!s || !visible(el)) continue;
      if (interactive) s += 20;
      if (viewRect(el)) s += 3;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') s -= 40;
      cands.push({ el, s, exact });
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
      const d = (el) => Math.min(...anchors.map((a) => {
        const g = a.closest(GROUP_SEL);
        if (g && within(g, el)) return 0;
        const ra = rectOf(a), re = rectOf(el);
        return Math.hypot(ra.cx - re.cx, (ra.cy - re.cy) * 2) + 1;
      }));
      // Among the labels left, the one in the anchor's row, card or list item wins.
      tier = pool.filter((c) => c.s >= best - 45).map((c) => ({ ...c, d: d(c.el) })).sort((a, b) => a.d - b.d || b.s - a.s);
      return chosen(tier[0].el, '');
    }
    if (nth) {
      const c = tier[Math.max(0, Math.min(tier.length, +nth) - 1)];
      return chosen(c.el, tier.length > 1 ? ` (match ${Math.min(tier.length, +nth)} of ${tier.length})` : '');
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
  function resolve(t = {}) {
    lastNote = '';
    const ref = t.ref != null ? String(t.ref).trim().replace(/^\[|\]$/g, '') : '';
    if (ref && isRef(ref)) {
      const el = byRef(ref);
      if (el) return el;
      if (!t.target) throw new Error(`Ref ${ref} is stale or unknown — the element is gone or was re-rendered. Use target (its label) or read_page again.`);
    }
    const label = t.target || (ref && !isRef(ref) ? ref : '');
    if (label) {
      const { el, note } = byLabel({ target: label, role: t.role, near: t.near, nth: t.nth });
      lastNote = note;
      return el;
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

  // Pages that never go quiet (scripts animating styles, spinners, clocks,
  // streaming text) would hold every action to the cap. After a short grace
  // period a mutation only counts when it changes what is shown: text that
  // appears, a node that shows something, a style or class change that flips
  // visibility, anything removed. The rest is animation, however often it repeats.
  const SETTLE_GRACE_MS = 250;
  const GEOMETRY = new Set(['d', 'transform', 'points', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height']);
  const shownBefore = new WeakMap();
  function noise(m, t0) {
    if (performance.now() - t0 < SETTLE_GRACE_MS) return trivial(m);
    const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    if (!el) return true;
    if (el.id === HOST_ID || within(document.getElementById(HOST_ID), el)) return true;
    if (m.type === 'attributes') {
      const a = m.attributeName;
      const look = a === 'style' || a === 'class' || (el.namespaceURI === 'http://www.w3.org/2000/svg' && GEOMETRY.has(a));
      if (!look) return false;
      const r = el.getBoundingClientRect();
      const now = shown(el) && r.width >= 4 && r.height >= 4;
      const was = shownBefore.get(el) ?? !now;
      shownBefore.set(el, now);
      return now === was;
    }
    if (m.type === 'childList') {
      if (m.removedNodes.length) return false;
      for (const n of m.addedNodes) {
        if (n.nodeType === 3) { if (n.data.trim() && shown(m.target)) return false; continue; }
        if (n.nodeType === 1 && showsSomething(n)) return false;
      }
      return true;
    }
    return !shown(el);
  }
  // A node that brings visible words or a control with it (not a script, style or icon).
  function showsSomething(n) {
    if (/^(SCRIPT|STYLE|NOSCRIPT|LINK|META|TITLE|TEMPLATE)$/.test(n.tagName) || !shown(n)) return false;
    return !!n.textContent.trim() || !!n.querySelector?.('button,a[href],input,select,textarea,[role],[tabindex]');
  }

  // Wait until the DOM goes quiet (or a cap). Keeps actions fast but stable.
  function settle(quiet = 80, cap = 700) {
    const t0 = performance.now();
    return new Promise((res) => {
      let timer = setTimeout(done, quiet);
      const mo = new MutationObserver((muts) => {
        if (muts.every((m) => noise(m, t0))) return;
        clearTimeout(timer); timer = setTimeout(done, quiet);
      });
      const capT = setTimeout(done, cap);
      function done() { mo.disconnect(); clearTimeout(timer); clearTimeout(capT); res(); }
      mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    });
  }

  // ── What an action changed ──
  // Controls that came on screen or changed state, and text that appeared
  // (errors, toasts, results), so the model can chain menu → submenu → dialog
  // and see what happened without re-reading the page.
  function onScreen(budget = 150) {
    const map = new Map(), t0 = performance.now();
    let n = 0;
    for (const el of elements(document.body || document.documentElement)) {
      if ((++n & 255) === 0 && performance.now() - t0 > budget) return null;
      const role = roleOf(el);
      if (!isInteractive(el, role) || !visible(el) || !viewRect(el)) continue;
      map.set(el, line(el, role || tag(el), nameOf(el, role)));
    }
    return map;
  }
  let watch = null, added = null, mo = null, majorChange = false, watchHeadings = null, headingsBefore = null;
  function visibleHeadings() {
    const out = [];
    for (const h of document.querySelectorAll('h1,h2,[role=heading][aria-level="1"],[role=heading][aria-level="2"]')) {
      if (h.id === HOST_ID || !visible(h)) continue;
      const t = clean(h.textContent);
      if (t) out.push(t);
      if (out.length >= 12) break;
    }
    return out.join('\n');
  }
  function begin() {
    watch = onScreen();
    watchHeadings = visibleHeadings();
    added = new Set();
    majorChange = false;
    mo?.disconnect();
    mo = new MutationObserver((ms) => record(ms));
    mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    return true;
  }
  function record(ms) {
    for (const m of ms) {
      if (added.size > 2000) return;
      if (m.type === 'childList') m.addedNodes.forEach((n) => added.add(n));
      else added.add(m.target);
    }
  }
  // Text nodes and inline bits belong to the block around them.
  const blockOf = (n) => {
    let e = n.nodeType === 1 ? n : n.parentElement;
    while (e && INLINE.has(e.tagName) && e.parentElement) e = e.parentElement;
    return e;
  };
  function newText() {
    if (!mo) return '';
    record(mo.takeRecords());
    mo.disconnect(); mo = null;
    const els = new Set();
    for (const n of added) {
      const e = blockOf(n);
      if (e?.isConnected && !within(document.getElementById(HOST_ID), e) && !/^(SCRIPT|STYLE|NOSCRIPT|HEAD|TITLE)$/.test(e.tagName)) els.add(e);
    }
    added = null;
    const top = [...els].filter((e) => { for (let p = e.parentElement; p; p = p.parentElement) if (els.has(p)) return false; return true; });
    const out = [];
    let size = 0;
    for (const e of top) {
      if (out.length >= 12 || size > 1200) break;
      if (!shown(e) || !viewRect(e) && !e.closest('[role=alert],[role=status],[aria-live]')) continue;
      const s = plainText(e, 300);
      if (s.length < 2 || out.includes(s)) continue;
      out.push(s); size += s.length;
    }
    return out.length ? `\n\nNew text:\n${out.map((s) => '· ' + s).join('\n')}` : '';
  }
  function changes() {
    const before = watch;
    watch = null;
    const text = newText();
    if (!before) return text;
    const after = onScreen();
    if (!after) return text;
    const sig = (l) => l.replace(/^\[e\d+\] /, '');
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
    const list = (title, ls, max) => {
      if (!ls.length) return '';
      let s = '';
      for (let i = 0; i < ls.length; i++) {
        if (i >= max || s.length + ls[i].length > 3500) { s += `\n… ${ls.length - i} more (read_page for all)`; break; }
        s += '\n' + ls[i];
      }
      return `\n\n${title}:${s}`;
    };
    const headingChanged = watchHeadings != null && visibleHeadings() !== watchHeadings;
    headingsBefore = watchHeadings;
    watchHeadings = null;
    majorChange = headingChanged || (fresh.length >= 2 && gone >= 4) || (fresh.length >= 3 && gone >= 3) || (fresh.length >= 10 && gone >= 2);
    // When majorChange appends a full viewport snapshot ("Page context after major update"),
    // skip dumping a redundant 50-line "New on screen" list right above it.
    const textOut = (majorChange ? '' : list('New on screen', fresh, 50)) + list('Changed', changed, 15) + text +
      (gone ? `\n(${gone} element${gone === 1 ? '' : 's'} left the screen)` : '');
    return textOut;
  }
  async function changedContext() {
    if (!majorChange) return '';
    majorChange = false;
    const s = await snapshot({ mode: 'all', viewportOnly: true, maxChars: 5000 });
    return s ? `\n\nPage context after major update:\n${s}` : '';
  }
  // After a Submit/Next-style click whose settle saw no new heading: the next
  // step's h1/h2 often renders a beat later. Watch a little longer; if the
  // heading changes, return the major-update context so the model doesn't
  // spend a round reading the page. Stops early once the page goes quiet.
  async function headingWait({ cap = 1200, idle = 300 } = {}) {
    const before = headingsBefore;
    headingsBefore = null;
    if (before == null) return '';
    const changed = () => visibleHeadings() !== before;
    if (!changed()) {
      const hit = await new Promise((res) => {
        let idleT = setTimeout(() => end(false), idle);
        const capT = setTimeout(() => end(changed()), cap);
        const obs = new MutationObserver(() => {
          if (changed()) return end(true);
          clearTimeout(idleT); idleT = setTimeout(() => end(false), idle);
        });
        function end(v) { obs.disconnect(); clearTimeout(idleT); clearTimeout(capT); res(v); }
        obs.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
      });
      if (!hit) return '';
    }
    await settle(80, 600);
    const s = await snapshot({ mode: 'all', viewportOnly: true, maxChars: 5000 });
    return s ? `\n\nPage context after major update:\n${s}` : '';
  }
  // changes() and changedContext() in one page call (one round trip per action).
  async function changeReport() { return changes() + await changedContext(); }
  async function finish(quiet, cap) {
    await settle(quiet, cap);
    // Firefox: the panel watches the network with webRequest. Let it wait for the
    // requests this action started, then let the DOM settle on what they returned.
    if (netHold && await chrome.runtime.sendMessage({ tuffNet: 1 }).catch(() => false)) await settle(60, cap);
    return changes() + await changedContext();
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
    let cover = null;
    for (const [fx_, fy] of SPOTS) {
      const x = r.x + r.w * fx_, y = r.y + r.h * fy;
      const hit = hitDeep(x, y).el;
      if (!hit || hit.id === HOST_ID || within(el, hit) || within(hit, el)) return { x, y };
      cover ||= hit;
    }
    return { x: r.cx, y: r.cy, cover };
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

  function surfaceOf(el) {
    for (let e = el, k = 0; e && e.nodeType === 1 && k < 12; e = e.parentElement || e.parentNode?.host, k++) {
      if (e.tagName === 'CANVAS' || e.getAttribute('role') === 'application' || e.hasAttribute('data-tuff-canvas')) return e;
      if (tag(e) === 'svg' && e.getAttribute('role') === 'img') {
        const r = e.getBoundingClientRect();
        if (r.width >= 100 && r.height >= 100) return e;
      }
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

  function vectorState(surface) {
    if (!surface || tag(surface) !== 'svg') return null;
    const shapes = [...surface.querySelectorAll('path,line,polyline,polygon,rect,circle,ellipse')];
    let hash = 2166136261;
    const add = (s) => { for (let i = 0; i < s.length; i++) hash = Math.imul(hash ^ s.charCodeAt(i), 16777619); };
    const pathDs = [];
    for (const el of shapes.slice(0, 600)) {
      const tk = tag(el);
      add(tk);
      const d = el.getAttribute('d') || '';
      if (['path', 'line', 'polyline', 'polygon'].includes(tk) && d) pathDs.push(d);
      for (const k of ['d', 'points', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height']) add(el.getAttribute(k) || '');
    }
    return { shapes: shapes.length, paths: shapes.filter((el) => ['path', 'line', 'polyline', 'polygon'].includes(tag(el))).length, signature: (hash >>> 0).toString(36), pathDs: pathDs.slice(-40) };
  }
  function vectorChange(before, after) {
    if (!before || !after) return '';
    if (before.signature === after.signature) return ' (SVG structure unchanged; no structural evidence of a connection)';
    if (before.shapes === after.shapes && before.paths === after.paths) {
      return ` (SVG attributes changed without adding a shape/path: ${after.shapes} shapes, ${after.paths} paths — check if a drag preview or handle moved instead of completing a connection)`;
    }
    const prev = new Set(before.pathDs || []);
    const added = (after.pathDs || []).filter((d) => d && !prev.has(d));
    const sample = added.length ? `; new path: "${clip(added.at(-1), 70)}"` : '';
    return ` (SVG structure changed: ${before.shapes}→${after.shapes} shapes, ${before.paths}→${after.paths} paths${sample}; intended outcome still needs verification)`;
  }
  function surfaceDone(before, x, y) {
    const hit = hitDeep(x, y).el;
    return vectorChange(before, vectorState(hit && surfaceOf(hit)));
  }
  function surfaceState(x, y) {
    const hit = hitDeep(x, y).el;
    return vectorState(hit && surfaceOf(hit));
  }

  function surfaceTarget(t = {}) {
    if ((t.x == null) !== (t.y == null)) throw new Error('Both x and y are required to aim at a surface point.');
    if (t.x != null && !(+t.x >= 0 && +t.y >= 0 && +t.x <= innerWidth && +t.y <= innerHeight)) throw new Error(`Surface point (${t.x}, ${t.y}) is outside the viewport.`);
    let el = t.x != null ? hitDeep(+t.x, +t.y).el : resolve(t);
    let surface = el && surfaceOf(el);
    if (!surface && !['ref', 'target', 'selector'].some((k) => t[k] != null)) {
      const all = [...document.querySelectorAll('canvas,svg[role="img"]')].filter((e) => visible(e) && viewRect(e));
      all.sort((a, b) => { const x = rectOf(a), y = rectOf(b); return y.w * y.h - x.w * x.h; });
      surface = all[0] || null;
    }
    if (surface && !['canvas', 'svg'].includes(tag(surface))) {
      const nested = [...surface.querySelectorAll('canvas,svg[role="img"]')].filter((e) => visible(e) && viewRect(e));
      nested.sort((a, b) => { const x = rectOf(a), y = rectOf(b); return y.w * y.h - x.w * x.h; });
      surface = nested[0] || surface;
    }
    if (!surface || !viewRect(surface)) throw new Error('No visible canvas or labelled SVG surface. Aim with its ref, selector, or an x/y point on it.');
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
    return { el: best.el, x: p.x, y: p.y, lx: p.x - best.r.ox, ly: p.y - best.r.oy, snapped: Math.round(bd) };
  }

  // Click target + top-level and local (frame) coords for a ref/label/selector or a viewport x/y.
  function aim(t) {
    const el = resolve(t);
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
      let r = focusTarget(el);
      let p = clickPoint(el, r);
      if (p.cover) {
        // Under a sticky header, footer or banner: centered, it may be in the clear.
        el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        r = viewRect(el) || rectOf(el);
        p = clickPoint(el, r);
        fx.cursor(p.x, p.y);
      }
      const cover = p.cover && p.cover.id !== HOST_ID ? ` (warning: covered by ${describe(p.cover)})` : '';
      const popup = cover ? popupOf(p.cover) : null;
      return { el, x: p.x, y: p.y, lx: p.x - r.ox, ly: p.y - r.oy, covered: !!cover, popup: popup ? describe(popup) : '', desc: describe(el) + lastNote + cover, coordinate: false };
    }
    if (t.x == null || t.y == null) throw new Error('needs ref, target (visible label), selector, or x/y');
    const x = +t.x, y = +t.y;
    if (!(x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight)) throw new Error(`(${x}, ${y}) is outside the ${innerWidth}×${innerHeight} viewport`);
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
    if (b.popup) throw new Error(`${b.desc}: an open list or menu (${b.popup}) covers it and Escape did not close it. Pick an option in it or close it first.`);
    return { ...b, desc: `${b.desc} (closed an open list that covered it)` };
  }

  function surfaceAt(t = {}) {
    const x = +t.x, y = +t.y;
    if (!(x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight)) throw new Error(`(${x}, ${y}) is outside the ${innerWidth}×${innerHeight} viewport`);
    return !!opaqueAt(x, y);
  }

  function burstPoints({ points = [] } = {}) {
    return points.map((p, i) => {
      const x = +p.x, y = +p.y;
      if (!(x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight)) throw new Error(`Point ${i + 1} (${x}, ${y}) is outside the ${innerWidth}×${innerHeight} viewport; no input was sent.`);
      const surface = opaqueAt(x, y);
      if (!surface) throw new Error(`Point ${i + 1} (${x}, ${y}) is not on an opaque canvas/application surface. Use separate element actions; no input was sent.`);
      return { x, y, surface: true, desc: `(${x}, ${y}) on ${describe(surface)}` };
    });
  }

  async function clickBurst(t = {}) {
    const points = t.validated ? t.points : burstPoints(t);
    const texts = [];
    for (const p of points) texts.push(await click({ ...p, clicks: t.clicks, modifiers: t.modifiers, defer: true }));
    const settleMs = await paintSettle(t.settle_ms);
    return { points, texts, settleMs };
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
      if (!surface || surfaceOf(end) !== surface) throw new Error(`Path ${i + 1} must start and end on one opaque canvas/SVG surface; no input was sent.`);
      if (root && root !== surface) throw new Error(`Path ${i + 1} is on a different surface; no input was sent.`);
      root ||= surface;
      dragged = null;
      return { x1: from.x, y1: from.y, x2: to.x, y2: to.y, desc: `${from.desc} to ${to.desc}`, surface: true, draggable: !!dragSource(from.el), vectorBefore: vectorState(surface) };
    });
    return paths;
  }
  async function dragBurst(t = {}) {
    const paths = t.validated ? t.paths : dragBurstPoints(t), texts = [];
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      try {
        const r = await drag({ x: p.x1, y: p.y1, to_x: p.x2, to_y: p.y2, report: true, deferSurface: true, hold: t.hold, modifiers: t.modifiers });
        texts.push(r.text);
      } catch (e) { throw new Error(`Drag burst stopped after ${i} of ${paths.length} completed; the current path may have received input and was not retried. ${e.message}`); }
    }
    return { texts, settleMs: await paintSettle(t.settle_ms) };
  }
  function reorderPlan({ order = [] } = {}) {
    if (!Array.isArray(order) || order.length < 2 || order.length > 20) throw new Error('reorder needs 2–20 element refs in the desired final order.');
    const els = order.map((r) => byRef(String(r).replace(/^\[|\]$/g, '')));
    if (els.some((el) => !el) || new Set(els).size !== els.length) throw new Error('Every desired-order ref must be a unique, current list item; read_page before reordering.');
    const parent = els[0].parentElement;
    if (!parent || els.some((el) => el.parentElement !== parent)) throw new Error('All reorder items must have the same direct parent; no input was sent.');
    const siblings = [...parent.children].filter(visible);
    if (siblings.length !== els.length || siblings.some((el) => !els.includes(el))) throw new Error('The desired order must include every visible direct child exactly once; no input was sent.');
    for (const el of els) refOf(el, roleOf(el) || tag(el), nameOf(el));
    const current = [...siblings], operations = [];
    for (let i = 0; i < els.length; i++) {
      if (current[i] === els[i]) continue;
      const at = current.indexOf(els[i]);
      if (at < 0) throw new Error(`Cannot plan position ${i + 1}; no input was sent.`);
      operations.push({ ref: refOf(els[i]), to_ref: refOf(current[i]), to_position: 'top' });
      current.splice(at, 1); current.splice(i, 0, els[i]);
    }
    return { operations, before: listOrder(parent), first_ref: refOf(els[0]), parent_ref: refOf(parent) };
  }
  function reorderStatus(ref) {
    const el = byRef(ref);
    return el ? listOrder(el.parentElement) : '\nCurrent list order unavailable; read_page to verify.';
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

  const isDisabled = (el) => !!(el && (el.disabled || el.getAttribute?.('aria-disabled') === 'true' || el.matches?.(':disabled')));

  // Synthetic click: the event sequence a mouse makes, dispatched on the element.
  async function click(t = {}) {
    const a = await clearPopup(t, aim(t));
    if (t.x == null && isDisabled(a.el)) throw new Error(`${a.desc} is disabled and cannot be clicked.`);
    begin();
    let { el } = a;
    if (t.singleTab) keepInTab(el);
    const doc = el.ownerDocument;
    let target = el;
    const top = doc.elementFromPoint(a.lx, a.ly);
    if (top && top !== el && within(el, top)) target = top;
    fx.ripple(a.x, a.y);
    const n = Math.max(1, Math.min(3, +t.clicks || (t.double ? 2 : 1)));
    const mods = MODS(t.modifiers);
    for (let i = 0; i < n; i++) {
      mouse(target, 'pointerover', a.lx, a.ly, mods); mouse(target, 'mouseover', a.lx, a.ly, mods);
      mouse(target, 'pointerdown', a.lx, a.ly, mods); mouse(target, 'mousedown', a.lx, a.ly, { detail: i + 1, ...mods });
      if (target.focus && doc.activeElement !== target) (target.closest('input,textarea,select,button,a,[tabindex],[contenteditable]') || target).focus({ preventScroll: true });
      mouse(target, 'pointerup', a.lx, a.ly, mods); mouse(target, 'mouseup', a.lx, a.ly, { detail: i + 1, ...mods });
      mouse(target, 'click', a.lx, a.ly, { detail: i + 1, ...mods });
    }
    if (n >= 2) mouse(target, 'dblclick', a.lx, a.ly, { detail: 2, ...mods });
    const text = `Clicked ${a.desc}${a.covered ? ' — sent the click to the element itself' : ''}${selectHint(el)}`;
    if (t.defer) return text;
    if (a.coordinate && opaqueSurface(el)) {
      const settleMs = await paintSettle(t.settle_ms);
      return t.report ? { text, surface: true, settleMs, coordinate: true, x: a.x, y: a.y } : text;
    }
    const q0 = performance.now(), changed = await finish();
    return t.report ? { text: text + changed, surface: false, settleMs: Math.round(performance.now() - q0), coordinate: !!a.coordinate, x: a.x, y: a.y } : text + changed;
  }

  // Coordinates for trusted (CDP) input; the panel dispatches the real events.
  function point(t = {}) {
    const a = aim(t);
    if (!t.hover && !a.coordinate && isDisabled(a.el)) throw new Error(`${a.desc} is disabled and cannot be clicked.`);
    if (t.singleTab && !t.hover) keepInTab(a.el);
    begin();
    if (!t.hover) fx.ripple(a.x, a.y);
    const r = roleOf(a.el);
    const menuTrigger = !!(r?.startsWith('menuitem') || a.el.hasAttribute('aria-haspopup') || a.el.getAttribute('aria-expanded') === 'false' || /[›▸►▶▾▼]\s*$/.test(nameOf(a.el, r)));
    return { x: a.x, y: a.y, desc: a.desc + selectHint(a.el), covered: a.covered, popup: a.popup, coordinate: !!a.coordinate, surface: !!opaqueSurface(a.el), menuTrigger };
  }

  // ── Drag ──
  let dragged = null;
  function dragEnds(t = {}) {
    if (!t.ref && !t.target && !t.selector && (t.x == null || t.y == null)) {
      const surfaces = [...document.querySelectorAll('canvas,svg[role="img"]')].filter((e) => visible(e) && viewRect(e));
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
    begin();
    return { from, to };
  }
  // A slider's or field's value, to tell a drag that changed it from one that did nothing.
  const valueNow = (el) => ('value' in el && tag(el) !== 'button' ? String(el.value) : el.getAttribute('aria-valuenow'));
  function dragPoints(t) {
    const { from, to } = dragEnds(t);
    const surfaceEl = opaqueSurface(from.el);
    if (surfaceEl) dragged = null;
    return { x1: from.x, y1: from.y, x2: to.x, y2: to.y, desc: `${from.desc} to ${to.desc}`, coordinate: t.x != null || t.to_x != null, surface: !!surfaceEl,
      draggable: !!dragSource(from.el), vectorBefore: vectorState(surfaceEl) };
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
  function dragCheck() {
    const d = dragged;
    dragged = null;
    if (!d) return { text: '', moved: true };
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
    const vectorBefore = vectorState(surface);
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
      if (src.matches('a[href]')) { dt.setData('text/uri-list', src.href); dt.setData('text/plain', src.href); }
      else if (src.matches('img')) dt.setData('text/uri-list', src.currentSrc || src.src);
      else if (!src.draggable) dt.setData('text/plain', String(src.ownerDocument.getSelection()));
      if (!dragEv(src, 'dragstart', from.lx, from.ly)) dt = null;
    }
    const steps = 12;
    let stepAt = performance.now();
    for (let i = 1; i <= steps; i++) {
      const x = from.x + (to.x - from.x) * i / steps, y = from.y + (to.y - from.y) * i / steps;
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
      const settleMs = t.deferSurface ? 0 : await paintSettle(t.settle_ms);
      const vec = t.vectorEvidence !== false ? vectorChange(vectorBefore, vectorState(surface)) : '';
      const text = `Dragged ${from.desc} to ${to.desc}${how}${vec}`;
      return t.report ? { text, surface: true, settleMs } : text;
    }
    const q0 = performance.now(), diff = await finish(100, 900);
    const settleMs = Math.round(performance.now() - q0);
    const check = dragCheck();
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

  // Inputs whose value is set, not typed: the browser's own pickers.
  const VALUE_TYPES = new Set(['date', 'time', 'datetime-local', 'month', 'week', 'color', 'range']);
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
    if (el && !isField(el)) {
      const inner = el.querySelector?.('input:not([type=hidden]),textarea,select,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]');
      // A wrapper that calls itself a text box (canvas editors) types at the caret.
      const box = /^(textbox|searchbox|combobox|document|application)$/.test(roleOf(el) || '') || within(el, active);
      if (inner) el = inner;
      else if (box && isField(active)) { el = active; own = false; }
      // Keys go to whatever element was named (a button, a list, a grid).
      else if (!t.anyElement) throw new Error(`${describe(el)}${lastNote} is not a text field. Pass the field's ref, or its label as target.`);
    }
    el ||= active;
    if (!el || el === document.body && !el.isContentEditable) throw new Error('Nothing is focused — pass a ref or target, or click into the field first.');
    return { el, own };
  }
  const kindOf = (el) => (tag(el) === 'select' ? 'select' : tag(el) === 'input' && VALUE_TYPES.has(el.type) ? 'value'
    : tag(el) === 'input' || tag(el) === 'textarea' ? 'plain' : 'rich');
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
  // Controls that commit something hard to undo: sending, paying, deleting,
  // publishing. With "Ask before irreversible actions" on, the panel asks the
  // user before clicking one. Mirrored in tools.js (RISKY) for menu labels.
  const COMMITS = /\b(submit|send|pay|pay now|purchase|buy|buy now|place (?:your )?order|check ?out|complete (?:order|purchase|payment)|confirm (?:order|purchase|payment|transfer|deletion)|delete|remove|discard|erase|destroy|empty trash|unsubscribe|cancel (?:subscription|order|account|membership)|close account|publish|post|tweet|reply|share|transfer|withdraw|donate|book now|reserve|sign up|subscribe|move to trash)\b/i;
  function riskOf(t = {}) {
    // Coordinates aim at whatever is under them, including x/y on a surface ref (as aim() does).
    const pt = t.x != null && t.y != null;
    let el = pt && !t.ref && !t.target && !t.selector ? null : resolve(t);
    if (pt && (!el || opaqueSurface(el))) el = hitDeep(+t.x, +t.y)?.el || null;
    const ctl = el?.closest?.('button,[role=button],input[type=submit],input[type=button],[role=menuitem],[role=menuitemcheckbox],[role=option],a[href]') || el;
    if (!ctl) return null;
    const role = roleOf(ctl) || tag(ctl);
    if (!/^(button|menuitem|menuitemcheckbox|option|link|input|a)$/.test(role) && !(tag(ctl) === 'input' && /submit|button/.test(ctl.type))) return null;
    const name = clean(nameOf(ctl, roleOf(ctl)) || ctl.value || ctl.innerText || '').slice(0, 80);
    if (!name || !COMMITS.test(name)) return null;
    return { what: describe(ctl), name };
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
    if (own) {
      const r = focusTarget(el);
      fx.ripple(r.cx, r.cy);
      if (deepActive() !== el) el.focus({ preventScroll: true });
    }
    lastField = el;
    begin();
    const kind = kindOf(el);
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
      ...(rich ? { focused: editorFocused(), composer: isComposer(el) } : {}) };
  }
  // What a rich editor shows after typing, to check the text landed.
  function editorText() {
    const el = lastField;
    const host = el?.closest?.('[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]') || el;
    return host ? clean(host.innerText).slice(0, 4000) : '';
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
    const d = new Date(v);
    const pad = (n) => String(n).padStart(2, '0');
    const ymd = (x) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
    switch (el.type) {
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
    const v = valueFor(el, value);
    setNative(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    // Range inputs snap to their step and colors come back lowercase; neither is a rejection.
    if (el.type !== 'range' && el.value.toLowerCase() !== v.toLowerCase() && String(value) !== '') {
      const fmt = { date: 'YYYY-MM-DD', time: 'HH:MM', 'datetime-local': 'YYYY-MM-DDTHH:MM', month: 'YYYY-MM', week: 'YYYY-W##', color: '#rrggbb' }[el.type];
      throw new Error(`The ${el.type} input rejected "${value}"${fmt ? ` (format: ${fmt})` : ''}${el.min || el.max ? `, allowed ${el.min || '…'} to ${el.max || '…'}` : ''}.`);
    }
    return `Set ${describe(el)} to "${el.value}"`;
  }
  // After typing: does the field hold what was typed (units, rounding and masks
  // allowed)? Fields that re-select or reformat as you type, and scripts that eat
  // input, leave something else ("72" → "2", "230" → "5230 px").
  function fieldState(expect, replace = true) {
    const el = lastField;
    if (!el || !('value' in el) || tag(el) === 'select') return { ok: true };
    const v = el.value;
    if (el.type === 'password') return { ok: replace ? v.length === expect.length : v.length >= expect.length, shown: `${v.length} characters` };
    return { ok: TuffKeys.sameValue(v, expect, replace), shown: clip(v, 80) };
  }
  const typeFailed = (text, desc, st) => new Error(`Typed "${clip(text, 60)}" into ${desc}, but the field shows "${st.shown}". ` +
    'The page changed or rejected the input. Read the field, then type the whole value again (or use the app\'s own control for it).');

  async function type(t = {}) {
    const text = String(t.text ?? '');
    const { el, cleared, desc, kind, replace } = prepField(t);
    const doc = el.ownerDocument;
    if (kind === 'select') return selectOption({ ref: refOf(el), value: text });
    if (kind === 'value') return setValue({ value: text }) + await finish();
    const isInput = kind === 'plain';
    if (isInput && replace) await reselect();
    const before = isInput ? el.value : el.innerText;
    let ok = false;
    if (text) ok = doc.execCommand('insertText', false, text);
    else if (cleared) ok = doc.execCommand('delete');
    if (isInput) {
      const expect = replace ? text : before + text;
      if (!ok || !TuffKeys.sameValue(el.value, expect, true)) {
        setNative(el, expect);
        el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: text }));
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
      const st = fieldState(text, replace);
      if (!st.ok) throw typeFailed(text, desc, st);
    } else if (!ok && el.isContentEditable) {
      if (cleared) el.textContent = text; else el.textContent += text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: text }));
    }
    let tail = '';
    if (t.submit) { press(deepActive() || el, TuffKeys.parse('Enter')[0]); tail = ' and pressed Enter'; }
    return `Typed "${clip(text, 60)}" into ${desc}${tail}` + await finish(60, t.submit ? 700 : 400);
  }

  // Paste text/HTML at the caret as a ClipboardEvent, the way editors (Docs,
  // Notion, Gmail, ProseMirror) expect rich content. If no page handler takes
  // it, insert it ourselves; { unhandled } tells the panel to use the real clipboard.
  async function paste(t = {}) {
    const { el, desc } = prepField({ ref: t.ref, target: t.target, near: t.near, nth: t.nth, selector: t.selector, clear: false });
    const target = deepActive() || el;
    const doc = target.ownerDocument;
    const dt = new DataTransfer();
    if (t.html) dt.setData('text/html', t.html);
    dt.setData('text/plain', t.text || '');
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true });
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
    return { text: `Pasted ${t.html ? 'formatted ' : ''}text (${(t.text || '').length} chars) into ${desc}` + await finish(80, 900) };
  }

  // ── Menus: find a visible item by its label, preferring open popups ──
  const MENU_ROLES = new Set(['menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'tab', 'treeitem', 'button', 'link', 'combobox', 'listbox']);
  // offscreen: also items scrolled out of view inside a long menu (they get scrolled in).
  // strict (the menu tool, a named pick): an exact label first; a partial one
  // only if it is the only item that contains the words and changes nothing
  // else — otherwise an error listing what the menu has.
  function menuFind({ label, roles, offscreen, strict } = {}) {
    const want = norm(label);
    if (!want) throw new Error('Empty menu label');
    const ok = roles ? new Set(roles) : MENU_ROLES;
    const words = want.split(' ');
    const cands = [];
    const popupNames = [];
    for (const el of elements(document.body || document.documentElement)) {
      const role = roleOf(el);
      const pointerItem = !roles && !role && el.closest('[role=menu],[role=listbox]') && isInteractive(el, role);
      if ((!role || !ok.has(role)) && !pointerItem) continue;
      if (!visible(el) || (!offscreen && !viewRect(el))) continue;
      const raw = nameOf(el, role);
      const name = norm(raw);
      const popup = !!el.closest('[role=menu],[role=listbox],[role=dialog],[role=tree]');
      if (popup && name && popupNames.length < 40 && !popupNames.includes(raw)) popupNames.push(raw);
      if (!name) continue;
      const exact = labelKey(raw) === want;
      let s = exact ? 100 : name.startsWith(want) ? 60 : name.includes(want) ? 30 : words.every((w) => name.includes(w)) ? 15 : 0;
      if (!s) continue;
      if (role?.startsWith('menuitem') || role === 'option') s += 10;
      if (popup) s += 5;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') s -= 50;
      cands.push({ el, s, exact, raw });
    }
    const listing = () => (popupNames.length ? ` Open menu has: ${popupNames.join(' | ')}` : '');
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
  function menuHas({ label } = {}) {
    try { menuFind({ label, strict: true }); return true; } catch { return false; }
  }

  // ── Keys ──

  function focusables(doc) {
    return [...doc.querySelectorAll('a[href],button,input,select,textarea,[tabindex],[contenteditable]')]
      .filter((e) => e.tabIndex >= 0 && !e.disabled && visible(e));
  }

  // One synthetic key press (keydown/keypress/keyup plus the default action).
  function press(target, k) {
    const init = { key: k.key, code: k.code, keyCode: k.keyCode, which: k.keyCode, ctrlKey: k.ctrl, metaKey: k.meta, altKey: k.alt, shiftKey: k.shift,
      bubbles: true, cancelable: true, composed: true };
    const proceed = target.dispatchEvent(new KeyboardEvent('keydown', init));
    if (proceed && (k.key.length === 1 || k.key === 'Enter') && !k.ctrl && !k.meta) target.dispatchEvent(new KeyboardEvent('keypress', { ...init, charCode: k.key === 'Enter' ? 13 : k.key.charCodeAt(0) }));
    if (proceed && !k.ctrl && !k.meta && !k.alt) {
      const editable = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
      if (k.key === 'Enter' && target.tagName === 'INPUT' && target.form) target.form.requestSubmit();
      else if (k.key === 'Enter' && (target.tagName === 'TEXTAREA' || target.isContentEditable)) target.ownerDocument.execCommand(target.isContentEditable ? 'insertParagraph' : 'insertText', false, '\n');
      else if (k.key.length === 1 && editable) target.ownerDocument.execCommand('insertText', false, k.key);
      else if (k.key === 'Backspace' && editable) target.ownerDocument.execCommand('delete');
      else if (k.key === 'Delete' && editable) target.ownerDocument.execCommand('forwardDelete');
      else if (k.key === 'Tab') {
        const list = focusables(target.ownerDocument);
        const i = list.indexOf(target);
        list[(i + (k.shift ? -1 : 1) + list.length) % list.length]?.focus();
      } else if (k.key === 'Enter' && (target.tagName === 'A' || target.tagName === 'BUTTON')) target.click();
    }
    if (proceed && (k.ctrl || k.meta) && k.key.toLowerCase() === 'a' && (target.select || target.isContentEditable)) {
      target.select ? target.select() : target.ownerDocument.execCommand('selectAll');
    }
    target.dispatchEvent(new KeyboardEvent('keyup', init));
  }

  async function key(t = {}) {
    if (t.ref || t.target) prepField({ ref: t.ref, target: t.target, near: t.near, nth: t.nth, clear: false, anyElement: true });
    else begin();
    for (const k of TuffKeys.parse(t.keys)) {
      if (k.text) {
        const target = deepActive() || document.body;
        if (!target.ownerDocument.execCommand('insertText', false, k.text)) for (const ch of k.text) press(target, TuffKeys.parse(ch === ' ' ? 'Space' : ch)[0]);
        continue;
      }
      for (let i = 0; i < k.n; i++) press(deepActive() || document.body, k);
    }
    return `Pressed ${String(t.keys).trim()}` + await finish();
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

  // ── Scrolling ──

  const scrollable = (el) => {
    const s = styleOf(el);
    return (/(auto|scroll|overlay)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 4) ||
      (/(auto|scroll|overlay)/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 4);
  };
  function scrollerFrom(el) {
    for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement || el.parentNode?.host) {
      if (el.nodeType === 1 && scrollable(el)) return el;
    }
    return document.scrollingElement || document.documentElement;
  }

  const tickFrame = () => new Promise((r) => (document.hidden ? setTimeout(r, 16) : requestAnimationFrame(() => r())));

  async function scrollFind(t, el) {
    const needle = clean(t.find).toLowerCase();
    if (!needle) throw new Error('scroll find needs non-empty text');
    let sc = null;
    if (el) {
      if (scrollable(el)) sc = el;
      else {
        const inner = [...el.querySelectorAll('*')].filter((e) => visible(e) && scrollable(e) && e.scrollHeight > e.clientHeight + 80);
        inner.sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight));
        sc = inner[0] || scrollerFrom(el);
      }
    } else if (t.x != null && t.y != null) {
      sc = scrollerFrom(hitDeep(+t.x, +t.y).el);
    } else {
      const scrollers = [...document.querySelectorAll('*')].filter((e) => e !== document.body && e !== document.documentElement && visible(e) && viewRect(e) && scrollable(e) && e.scrollHeight > e.clientHeight + 120);
      scrollers.sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight));
      sc = scrollers[0] || document.scrollingElement || document.documentElement;
    }
    const page = sc === document.scrollingElement || sc === document.documentElement;
    const where = page ? 'the page' : describe(sc);
    const y0 = sc.scrollTop;
    const textOf = () => clean(page ? pageText(document.body || document.documentElement) : (sc.innerText || sc.textContent || '')).toLowerCase();
    const centerMatch = async () => {
      let best = null, bestLen = Infinity;
      for (const n of elements(page ? (document.body || document.documentElement) : sc)) {
        if (!visible(n)) continue;
        const txt = clean(n.innerText || n.textContent || '');
        if (!txt || txt.length >= bestLen) continue;
        if (txt.toLowerCase().includes(needle)) { best = n; bestLen = txt.length; }
      }
      if (best) {
        best.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        await tickFrame();
      }
    };
    const q0 = performance.now();
    let found = textOf().includes(needle);
    let max = Math.max(0, sc.scrollHeight - sc.clientHeight);
    if (!found && max > 0) {
      const step = Math.max(100, Math.floor((page ? innerHeight : sc.clientHeight) * 0.75));
      let prevTxt = textOf();
      let asyncRender = false;
      const deadline = performance.now() + 4500;
      for (let pos = 0, k = 0; k < 260 && performance.now() < deadline; k++) {
        sc.scrollTop = pos;
        sc.dispatchEvent(new Event('scroll'));
        let cur = textOf();
        if (asyncRender || (k === 0 && cur === prevTxt)) {
          await tickFrame();
          cur = textOf();
          if (k === 0 && cur !== prevTxt) asyncRender = true;
        } else if (cur === prevTxt) {
          await tickFrame();
          cur = textOf();
          if (cur !== prevTxt) asyncRender = true;
        }
        prevTxt = cur;
        if (cur.includes(needle)) { found = true; break; }
        max = Math.max(0, sc.scrollHeight - sc.clientHeight);
        if (pos >= max) break;
        pos = Math.min(max, pos + step);
      }
    }
    if (!found) {
      sc.scrollTop = y0;
      sc.dispatchEvent(new Event('scroll'));
      const note = sc.querySelector('canvas') ? ' (This scrollable area draws on a canvas, so scroll find cannot read its text — use the site\'s find/select tool or scroll by direction.)' : '';
      const text = `Scrolled through ${where} (0–${Math.round(max)}px) and did not find "${t.find}".${note}`;
      return t.wheelProbe ? { text, moved: false, surface: false, settleMs: Math.round(performance.now() - q0) } : text;
    }
    await centerMatch();
    max = Math.max(0, sc.scrollHeight - sc.clientHeight);
    const view = await snapshot({ mode: 'all', viewportOnly: true, maxChars: 5000 });
    const text = `Found "${t.find}" in ${where} at scroll ${Math.round(sc.scrollTop)}/${Math.round(max)}\n\nOn screen now:\n${view.split('\n').slice(2).join('\n').trim()}`;
    return t.wheelProbe ? { text, moved: true, surface: false, settleMs: Math.round(performance.now() - q0) } : text;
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
    const sc = el ? scrollerFrom(el) : scrollerFrom(hit);
    const page = sc === document.scrollingElement || sc === document.documentElement;
    const amt = +t.amount || Math.round((page ? innerHeight : sc.clientHeight) * 0.85);
    const opts = { behavior: 'instant' };
    const y0 = sc.scrollTop, x0 = sc.scrollLeft;
    if (dir === 'top') sc.scrollTo({ top: 0, ...opts });
    else if (dir === 'bottom') sc.scrollTo({ top: sc.scrollHeight, ...opts });
    else if (dir === 'up') sc.scrollBy({ top: -amt, ...opts });
    else if (dir === 'left') sc.scrollBy({ left: -amt, ...opts });
    else if (dir === 'right') sc.scrollBy({ left: amt, ...opts });
    else sc.scrollBy({ top: amt, ...opts });
    // Infinite lists load more when they reach the bottom; opaque surfaces use paint timing.
    let settleMs = 0;
    const q0 = performance.now();
    if (!surface) { await settle(120, 900); settleMs = Math.round(performance.now() - q0); }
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
    const head = `Scrolled ${where} ${dir}; position ${Math.round(sc.scrollTop)}/${max}${sc.scrollTop >= max - 2 ? ' (at bottom)' : ''}` +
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
    const diff = await (t.fast ? finish(50, 200) : finish());
    const r = roleOf(a.el);
    const menuTrigger = !!(r?.startsWith('menuitem') || a.el.hasAttribute('aria-haspopup') || a.el.getAttribute('aria-expanded') === 'false' || /[›▸►▶▾▼]\s*$/.test(nameOf(a.el, r)));
    const hint = !t.fast && menuTrigger && !/\n\n(New on screen|Changed):/.test(diff)
      ? '\n(No submenu appeared on hover — if it opens on click or uses CSS :hover, try click or menu.)'
      : '';
    return `Hovered ${a.desc}` + diff + hint;
  }

  async function selectOption(t = {}) {
    let el = resolve(t);
    if (el && tag(el) !== 'select') el = el.querySelector?.('select') || (tag(el) === 'label' ? el.control : null) || el;
    if (!el || tag(el) !== 'select') throw new Error('select_option needs a native <select> — for custom dropdowns, click to open them, then click the option (target: its label).');
    focusTarget(el);
    begin();
    const want = String(t.value).toLowerCase().trim();
    const opts = [...el.options];
    const opt = opts.find((o) => o.value.toLowerCase() === want || clean(o.text).toLowerCase() === want)
      || opts.find((o) => clean(o.text).toLowerCase().startsWith(want)) || opts.find((o) => clean(o.text).toLowerCase().includes(want));
    if (!opt) throw new Error(`No option "${t.value}". Options: ${opts.map((o) => clean(o.text)).join(' | ')}`);
    if (opt.disabled) throw new Error(`Option "${clean(opt.text)}" is disabled.`);
    setNative(el, opt.value);
    opt.selected = true;
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return `Selected "${clean(opt.text)}" in ${describe(el)}` + await finish();
  }

  // ── Reading ──

  // Does the text under root live partly in shadow roots or same-origin
  // frames? innerText skips both, so pages built from web components (LMSes,
  // Salesforce, YouTube) or framed content read as nearly empty.
  function hasHiddenText(root) {
    for (const el of elements(root)) {
      if (el.shadowRoot?.childNodes.length) return true;
      if ((el.tagName === 'IFRAME' || el.tagName === 'FRAME') && frameDoc(el)?.body?.childNodes.length) return true;
    }
    return false;
  }

  // innerText that also reads shadow roots (through their slots) and
  // same-origin frames, in rendered order.
  function deepText(root) {
    const out = [];
    const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'svg', 'SVG']);
    const walk = (n) => {
      if (n.nodeType === 3) { out.push(n.data.replace(/\s+/g, ' ')); return; }
      if (n.nodeType === 11) { n.childNodes.forEach(walk); return; }
      if (n.nodeType !== 1 || SKIP.has(n.tagName) || n.id === HOST_ID || MIRROR.test(n.id)) return;
      if (n.tagName === 'BR') { out.push('\n'); return; }
      const st = styleOf(n);
      if (st.display === 'none') return;
      const cell = st.display === 'table-cell';
      const block = !cell && !st.display.startsWith('inline') && st.display !== 'contents';
      if (block) out.push('\n');
      if (n.tagName === 'IFRAME' || n.tagName === 'FRAME') { const d = frameDoc(n); if (d?.body) walk(d.body); }
      else if (n.tagName === 'SLOT') { const as = n.assignedNodes({ flatten: true }); (as.length ? as : [...n.childNodes]).forEach(walk); }
      else if (n.shadowRoot) n.shadowRoot.childNodes.forEach(walk);
      else n.childNodes.forEach(walk);
      if (cell) out.push('\t'); else if (block) out.push('\n');
    };
    walk(root);
    return out.join('').replace(/ *\n */g, '\n').replace(/\t+\n/g, '\n');
  }

  function pageText(root) {
    return hasHiddenText(root) ? deepText(root) : (root.innerText || '');
  }

  function text({ maxChars = 15000, selector, query, any = false } = {}) {
    let root = selector ? document.querySelector(selector) : null;
    if (selector && !root) throw new Error(`No element matches ${selector}`);
    root ||= document.body;
    let t = pageText(root).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const head = `${document.title} — ${location.href}`;
    if (query) return `${head}\n\n${grep(t, query, maxChars, any)}`;
    const total = t.length;
    if (t.length > maxChars) t = t.slice(0, maxChars) + `\n… (${total - maxChars} more chars; pass query, a selector, or a larger max_chars)`;
    return `${head}\n\n${t}`;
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
  function onPage(txt) {
    const want = String(txt).toLowerCase();
    const root = document.body || document.documentElement;
    if ((root.innerText || '').toLowerCase().includes(want)) return true;
    for (const el of elements(root)) {
      for (const at of ['aria-label', 'title', 'placeholder', 'alt']) {
        const v = el.getAttribute(at);
        if (v && v.toLowerCase().includes(want) && visible(el)) return true;
      }
    }
    return hasHiddenText(root) && deepText(root).toLowerCase().includes(want);
  }

  // Waiting for something to go presumes it is there: when it isn't yet (the
  // reply hasn't started streaming), give it a moment to show up first instead
  // of answering "gone" at once.
  const GONE_GRACE = 1500;
  async function waitFor({ text: txt, selector, timeout = 5000, gone = false } = {}) {
    const present = () => (selector ? !!document.querySelector(selector) : onPage(txt));
    const what = selector || `"${txt}"`;
    const cap = Math.min(timeout, 300000);
    const until = (want, ms) => new Promise((res) => {
      if (present() === want) return res(true);
      let queued = 0;
      // Streaming pages mutate constantly: test at most every 100ms.
      const mo = new MutationObserver(() => {
        if (queued) return;
        queued = setTimeout(() => { queued = 0; if (present() === want) end(true); }, 100);
      });
      const timer = setTimeout(() => end(present() === want), ms);
      function end(ok) { mo.disconnect(); clearTimeout(timer); clearTimeout(queued); res(ok); }
      mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    const t0 = performance.now();
    if (!gone) {
      if (present()) return `Found ${what} (it was already on the page when the wait began — if you meant new content, wait for text only it contains)`;
      return (await until(true, cap)) ? `Found ${what}` : `Timed out waiting for ${what}`;
    }
    if (!present()) {
      if (!(await until(true, Math.min(GONE_GRACE, cap)))) return `${what} was not on the page (it did not appear within ${GONE_GRACE / 1000}s, so there was nothing to wait out)`;
    }
    const left = Math.max(0, cap - (performance.now() - t0));
    return (await until(false, left)) ? `${what} is gone` : `Timed out waiting for ${what} to disappear`;
  }

  function viewport() {
    return { w: innerWidth, h: innerHeight, dpr: devicePixelRatio };
  }

  async function paintSettle(ms) {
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
    for (const el of elements(document.body || document.documentElement)) {
      if (el.id === HOST_ID || within(document.getElementById(HOST_ID), el)) continue;
      if (el.tagName !== 'CANVAS' && !isInteractive(el, roleOf(el)) || !visible(el)) continue;
      const r = viewRect(el);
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
  function surfaceAppeared() {
    if (/(^|\.)canva\.com$|^docs\.google\.com$/.test(location.hostname)) return null;
    let best = null;
    for (const el of document.querySelectorAll('canvas, svg')) {
      if (el.ownerSVGElement || !visible(el)) continue;
      const r = viewRect(el);
      if (!r || r.w < 300 || r.h < 200) continue;
      if (!best || r.w * r.h > best.r.w * best.r.h) best = { el, r };
    }
    if (!best) return null;
    const { el, r } = best;
    return { key: `${location.pathname}|${visibleHeadings()}|${tag(el)}|${Math.round(r.w / 20)}x${Math.round(r.h / 20)}`, desc: describe(el) };
  }

  // ── Screenshot labels: a ref tag on every clickable element in view ──
  function markable(max = 120) {
    const out = [], t0 = performance.now();
    let n = 0;
    for (const el of elements(document.body || document.documentElement)) {
      if ((++n & 255) === 0 && performance.now() - t0 > 120) break;
      const role = roleOf(el);
      if (!isInteractive(el, role) || !visible(el)) continue;
      const r = viewRect(el);
      if (!r || r.w < 4 || r.h < 4 || !onTop(el, r)) continue;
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
      fx.marks(list.map((m) => ({ r: m.r, ref: refOf(m.el) })));
      for (const m of list) {
        const l = line(m.el, m.role || tag(m.el), nameOf(m.el, m.role));
        if (legend.length + l.length > 3000) { legend += '\n…'; break; }
        legend += (legend ? '\n' : '') + l;
      }
    }
    await fx.capture(true);
    // Few refs, or a canvas that dominates the page: the panel adds a coordinate grid to the model's copy.
    return { ...meta, vp: meta.viewport, legend, refs, canvas: labels ? autoView().visual : false };
  }
  function captureDone() { fx.capture(false); return true; }

  // ── Visual feedback: soft edge glow + animated pill + ghost cursor, all pointer-events: none ──
  const fx = (() => {
    let host, root, cursorEl, frame, pill, pillIn, labelEl, marksEl, hideT, widthT, shown = false, curLabel = 'Working';
    // Soft diffused edge glow (no hard square hairline) so it wraps cleanly inside
    // rounded browser viewports (Arc, Zen, Tuff) and reads on both light and dark pages.
    const css = `
      :host { all: initial; }
      .frame { position: fixed; inset: 0; pointer-events: none; opacity: 0; border-radius: 12px;
        box-shadow: inset 0 0 18px 2px rgba(255,255,255,.22), inset 0 0 48px 6px rgba(255,255,255,.09), inset 0 0 22px 1px rgba(0,0,0,.34);
        transition: opacity .3s ease; }
      .frame.on { opacity: 1; animation: breathe 2.8s ease-in-out infinite; }
      @keyframes breathe { 50% {
        box-shadow: inset 0 0 26px 4px rgba(255,255,255,.32), inset 0 0 64px 10px rgba(255,255,255,.14), inset 0 0 28px 2px rgba(0,0,0,.44);
      } }
      .pill { position: fixed; left: 50%; bottom: 18px; transform: translate(-50%, 12px); opacity: 0; pointer-events: none;
        box-sizing: border-box; display: inline-flex; align-items: center; padding: 1.5px; max-width: calc(100vw - 40px);
        border-radius: 999px;
        box-shadow: 0 12px 32px -8px rgba(0,0,0,.65);
        transition: opacity .25s ease, transform .35s cubic-bezier(.16,1,.3,1), width .32s cubic-bezier(.16,1,.3,1); }
      .pill.on { opacity: 1; transform: translate(-50%, 0); }
      .pill-halo, .pill-rim { position: absolute; inset: 0; border-radius: 999px; pointer-events: none; }
      .pill-rim { overflow: hidden; background: rgba(255,255,255,.11); }
      .pill-halo i, .pill-rim i { position: absolute; top: 0; left: 0; display: block; border-radius: 50%;
        offset-path: inset(0 round 17px); offset-rotate: 0deg; animation: pillOrbit 3.4s linear infinite; will-change: offset-distance; }
      .pill-halo i { width: 38px; height: 38px; filter: blur(11px);
        background: radial-gradient(circle, rgba(255,255,255,.65) 0%, rgba(255,255,255,.22) 48%, transparent 74%); }
      .pill-halo .t2 { width: 34px; height: 34px; opacity: .55; animation-delay: -.11s; }
      .pill-rim i { width: 52px; height: 52px;
        background: radial-gradient(circle, #ffffff 0%, rgba(255,255,255,.88) 22%, rgba(255,255,255,.32) 52%, transparent 74%); }
      .pill-rim .t2 { width: 46px; height: 46px; opacity: .62; animation-delay: -.09s; }
      .pill-rim .t3 { width: 40px; height: 40px; opacity: .32; animation-delay: -.19s; }
      @keyframes pillOrbit { from { offset-distance: 0%; } to { offset-distance: 100%; } }
      .pill-in { position: relative; z-index: 1; box-sizing: border-box; width: 100%; min-width: 0; overflow: hidden;
        display: flex; align-items: center; gap: 9px; height: 32px; padding: 0 13px 0 12px; border-radius: 999px;
        font: 600 12px/1 -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif; letter-spacing: -.01em;
        color: #ececef; background: rgba(14,14,17,.94); backdrop-filter: blur(12px); }
      .pill .logo { width: 15px; height: 13.5px; flex: none; display: block; }
      .pill .sep { width: 1px; height: 13px; background: rgba(255,255,255,.14); flex: none; }
      .label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #9898a0; max-width: min(72ch, calc(100vw - 170px)); min-width: 0;
        font: 450 12px/1.2 -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif; letter-spacing: 0; }
      .label.swap { animation: labelIn .26s cubic-bezier(.16,1,.3,1) both; }
      @keyframes labelIn { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
      .dot { width: 5.5px; height: 5.5px; border-radius: 50%; background: #ececef; flex: none; animation: blink 1s steps(2) infinite; }
      @keyframes blink { 0% { opacity: 1; } 100% { opacity: 0; } }
      .cursor { position: fixed; left: 0; top: 0; width: 22px; height: 22px; pointer-events: none; opacity: 0; will-change: transform, opacity;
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
        border: 1.5px solid rgba(255,255,255,.85); box-shadow: 0 0 0 1px rgba(10,10,10,.45), 0 0 10px rgba(255,255,255,.3);
        animation: rip .56s cubic-bezier(.16,1,.3,1) forwards; }
      @keyframes rip { from { transform: scale(.25); opacity: .95; } to { transform: scale(1.55); opacity: 0; } }
      @media (prefers-reduced-motion: reduce) { .frame.on, .dot, .pill-halo i, .pill-rim i, .label.swap, .cursor.tap svg, .ripple { animation: none; } .cursor, .pill { transition: none; } }`;
    let curX = null, curY = null;
    function ensure() {
      if (host?.isConnected) return;
      host = document.createElement('div');
      host.id = HOST_ID;
      host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
      root = host.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>${css}</style><div class="frame"></div>
        <div class="pill" role="status"><span class="pill-halo" aria-hidden="true"><i class="t1"></i><i class="t2"></i></span><span class="pill-rim" aria-hidden="true"><i class="t1"></i><i class="t2"></i><i class="t3"></i></span><div class="pill-in"><svg class="logo" viewBox="0 0 175 158" fill="none" aria-hidden="true"><path d="M174.69 41.6091C175.073 42.8919 174.113 44.1818 172.774 44.1818H113.122C112.394 44.1818 111.725 44.5766 111.372 45.2128L49.4915 156.938C48.6347 158.485 46.3393 158.24 45.8275 156.548L29.4942 102.522C29.3373 102.003 29.3978 101.443 29.6617 100.969L59.6587 47.1556C60.4018 45.8225 59.438 44.1818 57.9118 44.1818H13.7204C12.8315 44.1818 12.0492 43.5952 11.8003 42.7418L0.0806519 2.56C-0.292681 1.28 0.667318 0 2.00065 0H160.765C161.649 0 162.428 0.580327 162.681 1.42729L174.69 41.6091Z" fill="#ececef"/></svg><span>TuffAgent</span><i class="sep"></i><span class="label">Working</span><span class="dot"></span></div></div>
        <div class="cursor" style="--x:-40px;--y:-40px"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2.5l15 8.2-6.6 1.6-3.1 6.3z" fill="#0a0a0a" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg></div>
        <div class="marks"></div>`;
      marksEl = root.querySelector('.marks');
      frame = root.querySelector('.frame');
      pill = root.querySelector('.pill');
      pillIn = root.querySelector('.pill-in');
      labelEl = root.querySelector('.label');
      cursorEl = root.querySelector('.cursor');
      curX = curY = null;
      document.documentElement.appendChild(host);
    }
    function setLabel(next) {
      if (!next || next === curLabel) return;
      const animate = pill.classList.contains('on') && !document.hidden;
      const prevW = animate ? pill.getBoundingClientRect().width : 0;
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
    return {
      show(on, label) {
        clearTimeout(hideT);
        shown = !!on;
        if (on) {
          ensure();
          if (label) setLabel(label);
          if (document.hidden) { frame.classList.add('on'); pill.classList.add('on'); }
          else requestAnimationFrame(() => { frame.classList.add('on'); pill.classList.add('on'); });
        } else if (host) {
          clearTimeout(widthT);
          frame.classList.remove('on'); pill.classList.remove('on'); cursorEl.classList.remove('on');
          hideT = setTimeout(() => { curLabel = 'Working'; curX = curY = null; host?.remove(); }, 400);
        }
        return true;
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
  })();

  function elementRect(t = {}) {
    const el = resolve(t);
    if (!el) throw new Error('Element not found for screenshot crop; pass ref, target, or selector.');
    const r = focusTarget(el);
    return { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.w.toFixed(2), h: +r.h.toFixed(2) };
  }

  window.__tuff = {
    snapshot, find, refsGone, click, clickBurst, clickRepeat, point, surfaceAt, burstPoints, type, key, keyPrep, scroll, hover, selectOption, drag, dragPoints, dragCheck, dragBurst, dragBurstPoints, reorderPlan, reorderStatus, surfaceDone, surfaceState, surfaceInspect, paste, menuFind, menuHas, elementRect,
    prepField: (t) => { const info = prepField(t); delete info.el; return info; },
    setValue, fieldState, reselect, guard, unguard, allowDialog, execPaste, fieldKind, editorFocused, editorText, riskOf,
    dragDone: (desc, diff) => { const c = dragCheck(); const f = dragFailed(desc, c, diff); if (f) throw f; return c.text; },
    text, waitFor, viewport, viewMeta, autoView, paintSettle, begin, changes, changedContext, changeReport, headingWait, surfaceAppeared,
    settle: (q, c) => finish(q, c),
    quiet: (q, c) => settle(q, c).then(() => true),
    capturePrep, captureDone,
    overlay: (on, label) => fx.show(on, label),
    cursorTo: (x, y, track) => fx.cursor(x, y, track),
  };
})();
