// Keys, tokens and passwords in a page's text: finds them, and covers them while a picture is taken. The model
// gets a placeholder in their place (src/agent/secrets.js). Classic script, like keys.js and cards.js: loaded
// before content.js, into every frame just before a picture, and by the panel. It only sets a global.
globalThis.TuffSecrets ??= (() => {
  // Ones that say what they are by how they look: [name, pattern].
  const KNOWN = [
    ['private_key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[\s\S]{20,8000}?-----END (?:[A-Z]+ )*PRIVATE KEY-----/g],
    ['connection_string', /\b[a-z][a-z\d+]{1,20}:\/\/[^\s:@/"'<>]*:(?![[<{$*•.])(?!(?:password|pass|secret)@)[^\s@/"'<>•]{3,}@[^\s"'<>]+/gi],
    ['access_token', /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/g],
    ['github_token', /\b(?:gh[pousr]_[A-Za-z\d]{30,}|github_pat_\w{40,})/g],
    ['gitlab_token', /\bglpat-[\w-]{20,}/g],
    ['slack_token', /\b(?:xox[a-z]|xapp)-[\w-]{10,}/g],
    ['google_key', /\b(?:AIza[\w-]{35}|GOCSPX-[\w-]{20,}|ya29\.[\w-]{20,})/g],
    ['stripe_key', /\b(?:sk|rk)_(?:live|test)_[A-Za-z\d]{16,}/g],
    ['webhook_secret', /\bwhsec_[A-Za-z\d+/=]{20,}/g],
    ['sendgrid_key', /\bSG\.[\w-]{16,}\.[\w-]{30,}/g],
    ['api_key', /\b(?:sk-[\w-]{20,}|npm_[A-Za-z\d]{30,}|pypi-[\w-]{50,}|hf_[A-Za-z\d]{30,}|gsk_[A-Za-z\d]{30,}|xai-[A-Za-z\d]{30,}|pplx-[A-Za-z\d]{30,}|dop_v1_[a-f\d]{60,}|shp(?:at|ss|ca)_[a-f\d]{30,}|sbp_[a-f\d]{30,}|lin_api_[A-Za-z\d]{30,}|figd_[\w-]{30,}|re_[A-Za-z\d]+_[A-Za-z\d]{16,})/g],
  ];
  // The rest go by the words before them. What a label is nearest to decides: an ID beside a secret isn't one.
  const SAYS = /\b(?:(?:(?:client|app|application|api|consumer|shared|signing|webhook|oauth|encryption|master|aws|service role|private) )*secret(?: access)?(?: key| value| token)?|(?:private|signing|encryption|access|service role) key|api (?:key|token)|(?:access|auth|authentication|authorization|refresh|bearer|bot|personal|deploy|session) token)s?\b/gi;
  const OTHER = /\b(?:(?:access )?key id|id|public(?:able)? key|publishable key|site key|commit|sha ?\d*|hash|checksum|digest|fingerprint|uri|url|endpoint)\b/gi;
  const NEAR = 140, TOKEN = /[\w+=.~-][\w+/=.~-]{15,4095}/g;
  const PASSWORD = /\b(?:password|passphrase|passcode)["']?(?:\s*[:=]\s*|\s*\n\s*|\s+is\s+)["'`]?([^\s"'`<>•…]{8,64})/gi;
  const words = (s) => s.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
  // Letters and digits mixed as no word, name or date is.
  function opaque(v, least = 4) {
    if (!/[a-z]/i.test(v) || !/\d/.test(v)) return false;
    let turns = 0, was = '';
    for (const c of v) { const k = /\d/.test(c) ? 'd' : /[a-z]/.test(c) ? 'l' : /[A-Z]/.test(c) ? 'u' : ''; if (k && was && k !== was) turns++; was = k; }
    return turns >= least;
  }
  const slug = (s) => (/\s/.test(s = String(s || '').trim()) ? s : words(s)).toLowerCase().replace(/[^a-z\d]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40).replace(/_+$/, '') || 'secret';
  // The secrets in a text, in order: { start, end, value, name, cut }. cut: only its beginning is there ("sk-abc…").
  function find(text) {
    const out = [], add = (start, value, name) => {
      if (out.some((x) => start < x.end && start + value.length > x.start)) return;
      out.push({ start, end: start + value.length, value, name, cut: /^\s{0,2}(?:…|\.\.\.)/.test(text.slice(start + value.length, start + value.length + 5)) });
    };
    for (const [name, re] of KNOWN) for (const m of text.matchAll(re)) {
      if (name === 'api_key' && !opaque(m[0], 3)) continue;
      // Part of an address: a link the run may need to open.
      if (name !== 'connection_string' && name !== 'private_key' && inUrl(text, m.index)) continue;
      add(m.index, name === 'private_key' ? m[0] : m[0].replace(/[.,;:)\]}]+$/, ''), name);
    }
    for (const m of text.matchAll(TOKEN)) {
      const value = m[0].replace(/[.~]+$/, '');
      // KEY=value, as in a .env file: the value alone.
      const eq = /^[A-Za-z_][\w.-]*=(?==*[^=])/.exec(value), v = eq ? value.slice(eq[0].length) : value, at = m.index + (eq ? eq[0].length : 0);
      if (v.length < 16 || !opaque(v) || inUrl(text, m.index)) continue;
      const before = words(text.slice(Math.max(0, at - NEAR), at)), last = (re) => [...before.matchAll(re)].at(-1);
      const says = last(SAYS), other = last(OTHER);
      if (says && (!other || other.index + other[0].length <= says.index + says[0].length)) add(at, v, slug(says[0].replace(/s$/i, '')));
    }
    for (const m of text.matchAll(PASSWORD)) {
      if (!/:\/\//.test(m[1]) && opaque(m[1], /[^\w]/.test(m[1].slice(0, -1)) ? 1 : 2)) add(m.index + m[0].length - m[1].length, m[1].replace(/[.,;]$/, ''), 'password');
    }
    return out.sort((a, b) => a.start - b.start);
  }
  function inUrl(text, at) {
    const run = /[^\s"'`<>()]*$/.exec(text.slice(Math.max(0, at - 600), at))[0];
    return run.includes('://') || /^(?:www\.|[/?#])/.test(run) || /[?&#][\w.-]*=$/.test(run);
  }

  // ── In a page ──
  const LIMIT = 400000, SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
  const said = (el) => words([el.name, el.id, el.placeholder, el.getAttribute('aria-label'), ...[...(el.labels || [])].map((l) => l.textContent)].filter(Boolean).join(' '));
  // The page's text in one string, and which node or field each part of it is.
  function read() {
    const parts = [];
    let text = '';
    const walk = (root) => {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => (SKIP.has(n.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
      for (let n = w.nextNode(); n && text.length < LIMIT; n = w.nextNode()) {
        if (n.nodeType === 3) { if (!/\S/.test(n.data) || n.parentNode?.nodeName === 'TEXTAREA') continue; parts.push({ node: n, start: text.length, end: text.length + n.data.length }); text += n.data + '\n'; continue; }
        if ((n.tagName === 'INPUT' || n.tagName === 'TEXTAREA') && n.value) {
          text += `${said(n)}\n`;
          parts.push({ field: n, start: text.length, end: text.length + n.value.length });
          // What a password field holds is dots already: only noted, with its name.
          if (n.type === 'password') { parts.at(-1).dots = n.value; text += '\n'; } else text += n.value + '\n';
        }
        const inner = globalThis.chrome?.dom?.openOrClosedShadowRoot && n instanceof HTMLElement ? chrome.dom.openOrClosedShadowRoot(n) : n.shadowRoot;
        if (inner) walk(inner);
      }
    };
    walk(document);
    return { text, parts };
  }
  const DOTS = '-webkit-text-security', MARK = 'tuff-secret';
  const sealed = new WeakMap(); // → whether it has been filled yet; fields whose value can't be told from ordinary text wherever it shows
  let veiled = [], sheet = null;
  function dots(el) { veiled.push([el, el.style.getPropertyValue(DOTS), el.style.getPropertyPriority(DOTS)]); el.style.setProperty(DOTS, 'disc', 'important'); }
  function uncover() {
    for (const [el, was, how] of veiled.splice(0)) { if (was) el.style.setProperty(DOTS, was, how); else el.style.removeProperty(DOTS); }
    globalThis.CSS?.highlights?.delete(MARK);
  }
  // A grey bar over just that part of a text, or dots over all of its element where that isn't possible.
  function bars(ranges) {
    const can = globalThis.CSS?.highlights && globalThis.Highlight, whole = (r) => dots(r.startContainer.parentElement || document.documentElement);
    const plain = ranges.filter((r) => can && r.startContainer.getRootNode() === document);
    for (const r of ranges) if (!plain.includes(r)) whole(r);
    if (!plain.length) return;
    try {
      if (!sheet) { sheet = new CSSStyleSheet(); sheet.replaceSync(`::highlight(${MARK}) { color: transparent; -webkit-text-fill-color: transparent; text-shadow: none; background-color: #9a9a9a; }`); }
      if (![...document.adoptedStyleSheets].includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      const h = new Highlight(...plain);
      h.priority = 1e6;
      CSS.highlights.set(MARK, h);
    } catch { plain.forEach(whole); }
  }
  // on: covers them for a picture; false: off again; null: only looks. known: values to cover wherever they show.
  // passwords: also what password fields hold, for what a script returns. Returns what it found: [{ value, name, field }].
  function veil(on, known = [], passwords = false) {
    uncover();
    if (on === false) return [];
    const { text, parts } = read(), hits = find(text).filter((h) => !h.cut), found = [];
    for (const value of known) for (let i = text.indexOf(value); i >= 0; i = text.indexOf(value, i + value.length)) hits.push({ start: i, end: i + value.length, value, name: '' });
    const ranges = [], fields = new Set();
    for (const h of hits) {
      let field = false;
      for (const p of parts) {
        if (p.end <= h.start || p.start >= h.end) continue;
        if (p.field) { field = true; fields.add(p.field); continue; }
        const r = document.createRange();
        r.setStart(p.node, Math.max(0, h.start - p.start));
        r.setEnd(p.node, Math.min(p.node.data.length, h.end - p.start));
        ranges.push(r);
      }
      found.push({ value: h.value, name: h.name, field });
    }
    if (passwords) for (const { dots: value, field: el } of parts) if (value?.length >= 6) found.push({ value, name: el.labels?.[0]?.textContent || el.getAttribute('aria-label') || el.placeholder || 'password', field: true });
    if (on) { for (const el of fields) if (el.type !== 'password') dots(el); bars(ranges); }
    return found;
  }
  const seal = (el) => { sealed.set(el, false); el.style?.setProperty(DOTS, 'disc', 'important'); };
  // From before it is filled until it is emptied again.
  function isSealed(el) {
    if (!sealed.has(el)) return false;
    if (el.value) sealed.set(el, true);
    else if (sealed.get(el)) { sealed.delete(el); el.style.removeProperty(DOTS); return false; }
    return true;
  }
  return { find, opaque, slug, words, veil, seal, isSealed };
})();
