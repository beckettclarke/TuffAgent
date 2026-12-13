// A stand-in browser for the cross-origin frame tests (frames.test.mjs and
// frames-firefox.test.mjs): one tab whose documents answer the page calls
// tools.js makes, each in its own frame id, the way content.js would.
// Not a test file itself (the runner only picks up *.test.mjs).

// A document: its lines are [ref number, text] pairs; the ref it prints carries
// the name the panel gave the document, as content.js's refs do.
export function makeDoc({ url, title, lines = [], kids = [], size = [400, 300], labels = {}, text = '' } = {}) {
  const doc = {
    url, title, lines, kids, size, labels, text,
    injected: false, prefix: '', documentId: `doc-${Math.random().toString(36).slice(2)}`,
    value: {}, focusKid: null, changed: '', outside: '', shown: new Set(),
  };
  const ref = (n) => `${doc.prefix}e${n}`;
  const refNum = (r) => { const m = new RegExp(`^${doc.prefix}e(\\d+)$`).exec(String(r)); return m ? +m[1] : null; };
  const lineOf = (r) => doc.lines.find(([n]) => n === refNum(r));
  const desc = (r) => { const l = lineOf(r); if (!l) throw new Error(`Ref ${r} is stale or unknown — the element is gone or was re-rendered. Use target (its label) or read_page again.`); return `[${r}] ${l[1]}`; };
  // ref, or a label looked up in this document.
  const aim = (t = {}) => {
    if (t.ref != null && /^(?:f\d+)?e\d+$/.test(String(t.ref))) { desc(t.ref); return String(t.ref); }
    const label = t.target ?? t.ref;
    const hit = doc.lines.find(([, s]) => s.includes(`"${label}"`));
    if (!hit) throw new Error(`Nothing visible is labeled "${label}". Read the page for the exact label.`);
    return ref(hit[0]);
  };
  const kidLine = (k) => `[${ref(k.n)}] frame (cross-origin${k.ad ? ` ${k.host}: advertisement, not read` : ` ${k.host}: contents hidden; run_js frame:"${k.host}" or screenshot`})${k.off ? ' ·off' : ''}`;
  doc.api = {
    framePrefix: () => doc.prefix,
    frameInfo: ({ prefix, force } = {}) => {
      if (prefix && prefix !== doc.prefix && (!doc.prefix || force)) doc.prefix = prefix;
      return { prefix: doc.prefix, documentId: doc.documentId, index: doc.index ?? -1, w: doc.size[0], h: doc.size[1], url: doc.url, title: doc.title };
    },
    frames: () => ({ documentId: doc.documentId, frames: doc.kids.filter((k) => !k.ad).map((k) => ({ ref: ref(k.n), path: k.path ?? [k.index], src: k.src || '', w: k.w ?? 400, h: k.h ?? 300, ...(k.fid != null ? { fid: k.fid } : {}) })) }),
    frameBox: ({ ref: r, x, y } = {}) => {
      const k = doc.kids.find((q) => ref(q.n) === r);
      if (!k) throw new Error(`Frame ${r} is no longer on the page.`);
      const b = { ox: k.box[0], oy: k.box[1], sx: k.box[2] ?? 1, sy: k.box[3] ?? 1 };
      if (x == null) return b;
      return { ...b, x: b.ox + x * b.sx, y: b.oy + y * b.sy, visible: true, covered: k.covered || '' };
    },
    activeFrame: () => (doc.focusKid != null ? ref(doc.focusKid) : null),
    // Whether the browser's mouse was seen at the point the panel moved it to.
    pointerAt: () => doc.pointerOk !== false,
    snapshot: () => {
      const body = [...doc.lines.map(([n, s]) => (n ? `[${ref(n)}] ${s}` : s)), ...doc.kids.map(kidLine)].sort((a, b) => (+/e(\d+)\]/.exec(a)?.[1] || 0) - (+/e(\d+)\]/.exec(b)?.[1] || 0));
      return `${doc.title} — ${doc.url}\nviewport ${doc.size[0]}×${doc.size[1]}, scroll 0/0\n\n${body.join('\n')}`;
    },
    labelProbe: (t = {}) => {
      const label = t.target ?? t.ref;
      const how = doc.labels[label];
      return how ? { ok: true, exact: how === 'exact' } : { ok: false, why: `Nothing visible is labeled "${label}".` };
    },
    refsGone: (list = []) => list.filter((r) => !lineOf(r)),
    point: (t = {}) => { const r = aim(t); const l = lineOf(r); return { x: l[2]?.[0] ?? 10, y: l[2]?.[1] ?? 10, desc: `[${r}] ${l[1]}`, covered: false, popup: '', coordinate: false, surface: false, menuTrigger: false }; },
    click: (t = {}) => { const r = aim(t); doc.clicked = r; return { text: `Clicked ${desc(r)}${doc.changed}`, surface: false, settleMs: 1, coordinate: false }; },
    hover: (t = {}) => `Hovered ${desc(aim(t))}${doc.changed}`,
    lateChanges: () => "",
    selectOption: (t = {}) => { const r = aim(t); doc.value[r] = t.value; return `Selected "${t.value}" in ${desc(r)}${doc.changed}`; },
    scroll: (t = {}) => ({ text: t.find != null ? (doc.text.includes(t.find) ? `Found "${t.find}" in the page at scroll 0/0` : `Scrolled through the page (0–0px) and did not find "${t.find}".`) : `Scrolled ${desc(aim(t))} into view`, moved: t.find == null || doc.text.includes(t.find), surface: false, settleMs: 1 }),
    elementRect: (t = {}) => { const l = lineOf(aim(t)); return { x: (l[2]?.[0] ?? 10) - 5, y: (l[2]?.[1] ?? 10) - 5, w: 10, h: 10 }; },
    riskOf: () => null,
    fieldKind: () => 'plain',
    prepField: (t = {}) => { const r = aim(t); doc.field = r; return { cleared: false, kind: 'plain', plain: true, replace: true, suggest: false, ref: r, password: false, desc: desc(r), own: true, step: false }; },
    fieldState: (expect) => ({ ok: doc.typed === expect, shown: doc.typed ?? '' }),
    reselect: () => true,
    type: (t = {}) => { const r = aim(t); doc.typed = String(t.text); doc.synthetic = true; return `Typed "${t.text}" into ${desc(r)}${doc.changed}`; },
    key: (t = {}) => { doc.keys = t.keys; return `Pressed ${t.keys}${doc.changed}`; },
    keyPrep: () => true,
    entersStep: () => false,
    headingWait: () => '',
    begin: () => true,
    quiet: () => true,
    paintSettle: () => 1,
    settle: () => doc.changed,
    changeReport: () => doc.changed,
    viewport: () => ({ w: doc.size[0], h: doc.size[1], dpr: 1 }),
    viewMeta: () => ({ url: doc.url, documentId: doc.documentId, viewport: { w: doc.size[0], h: doc.size[1], dpr: 1 }, scroll: { x: 0, y: 0 }, layout: 'l' }),
    find: ({ query } = {}) => { const hits = doc.lines.filter(([n, s]) => n && s.toLowerCase().includes(String(query).toLowerCase())); return hits.length ? hits.map(([n, s]) => `[${ref(n)}] ${s}`).join('\n') : `No matches for "${query}". find matches visible label text — query with the words on the element, e.g. "Playfair Display".`; },
    text: ({ query, maxChars = 15000 } = {}) => {
      const head = `${doc.title} — ${doc.url}`;
      if (!query) return `${head}\n\n${doc.text.slice(0, maxChars)}`;
      const hits = doc.text.split('\n').filter((l) => l.toLowerCase().includes(String(query).toLowerCase()));
      return `${head}\n\n${hits.length ? `${hits.length} matching line${hits.length === 1 ? '' : 's'} for "${query}":\n${hits.map((l) => `» ${l}`).join('\n')}` : `No lines mention "${query}". Try other words, or read the page.`}`;
    },
    expectText: () => doc.text,
    waitFor: ({ text: t } = {}) => (doc.text.includes(t) ? `Found "${t}"` : `Timed out waiting for "${t}"`),
    findFileInput: (t = {}) => { const r = aim(t); const l = lineOf(r); doc.uploadTarget = r; return { token: `tok-${r}`, label: l[1] }; },
    assignFileInputSynthetic: ({ token, name, content } = {}) => { doc.uploaded = { token, name, content }; return { files: [{ name, size: String(content || '').length }], replaced: false }; },
    verifyFileInput: ({ token } = {}) => { doc.verifiedUpload = token; return { files: [{ name: 'disk.txt', size: 12 }], replaced: false }; },
    reorderPlan: ({ order = [] } = {}) => {
      for (const r of order) aim({ ref: r });
      doc.reordered = [...order];
      return { operations: [{ ref: order[0], to_ref: order[1], to_position: 'top' }], before: `\n${order.join(' | ')}`, first_ref: order[0], parent_ref: order[0] };
    },
    reorderStatus: () => `\n${(doc.reordered || []).join(' | ')}`,
    dragPoints: (t = {}) => {
      const r1 = aim({ ref: t.ref, target: t.target }), r2 = aim({ ref: t.to_ref, target: t.to_target });
      const l1 = lineOf(r1), l2 = lineOf(r2);
      return { x1: l1[2]?.[0] ?? 10, y1: l1[2]?.[1] ?? 10, x2: l2[2]?.[0] ?? 20, y2: l2[2]?.[1] ?? 20, desc: `[${r1}] to [${r2}]`, surface: false, drawing: false };
    },
    dragDone: () => '',
    drag: (t = {}) => ({ text: `Dragged ${t.ref} to ${t.to_ref}`, surface: false, settleMs: 1 }),
    guard: () => {}, unguard: () => {}, overlay: () => true, cursorTo: () => 0,
  };
  return doc;
}

// webRequest listeners tools.js registered (once per process, whichever world was
// current then), so a test can play a frame's requests: net.onBeforeRequest(d).
export const net = {};

// The tab: frame id → document, the frame tree, and every call made.
export function makeWorld({ tabId = 1, url = 'https://shop.test/' } = {}) {
  const w = { tabId, docs: new Map(), tree: [], calls: [], lookups: 0, probes: 0, injected: [], cdp: [], onCdp: null };
  w.add = (frameId, parentFrameId, doc, index = 0) => {
    doc.index = index;
    w.docs.set(frameId, doc);
    w.tree = w.tree.filter((f) => f.frameId !== frameId).concat({ frameId, parentFrameId, url: doc.url });
    if (frameId === 0) doc.injected = true;
    return doc;
  };
  w.remove = (frameId) => { w.docs.delete(frameId); w.tree = w.tree.filter((f) => f.frameId !== frameId); };
  w.did = (frameId, method) => w.calls.filter((c) => c.frameId === frameId && (!method || c.method === method));
  w.chrome = (extra = {}) => ({
    runtime: { id: 'ext', onMessage: { addListener() {} }, sendMessage: async () => false },
    tabs: {
      get: async (id) => ({ id, windowId: 1, active: true, title: w.docs.get(0)?.title || '', url: w.docs.get(0)?.url || url }),
      query: async () => [{ id: tabId, windowId: 1, active: true, title: '', url }],
      update: async () => ({}), remove: async () => {},
      onUpdated: { addListener() {}, removeListener() {} },
    },
    webNavigation: {
      getAllFrames: async () => { w.lookups++; return structuredClone(w.tree); },
      ...Object.fromEntries(['onDOMContentLoaded', 'onErrorOccurred', 'onReferenceFragmentUpdated', 'onHistoryStateUpdated'].map((k) => [k, { addListener() {}, removeListener() {} }])),
    },
    webRequest: Object.fromEntries(['onBeforeRequest', 'onCompleted', 'onErrorOccurred'].map((k) => [k, { addListener(fn) { net[k] = fn; } }])),
    scripting: { executeScript: async ({ target, func, args, files }) => {
      const frameId = target.frameIds?.[0] ?? 0;
      if (target.allFrames) {
        if (func?.name !== 'frameProbe') return [];
        w.probes++;
        return [...w.docs].map(([fid, d]) => ({ frameId: fid, result: [fid === 0 ? -1 : d.index, d.size[0], d.size[1]] }));
      }
      const doc = w.docs.get(frameId);
      if (!doc) throw new Error(`No frame with id ${frameId} in tab ${tabId}.`);
      if (files) { doc.injected = true; w.injected.push(frameId); return [{ frameId }]; }
      // pdftab.js asks the document its contentType (once per tab and URL): a web page here.
      if (func && !args) { w.pdfChecks = (w.pdfChecks || 0) + 1; return [{ frameId, result: 'text/html' }]; }
      const [method, a, , fx, pre] = args || [];
      if (!doc.injected || (pre && doc.prefix !== pre)) return [{ frameId, result: { missing: 1 } }];
      w.calls.push({ frameId, method, args: a, guarded: !!fx });
      if (!doc.api[method]) return [{ frameId, result: { err: `no page method ${method} in the test world` } }];
      try { return [{ frameId, result: { v: await doc.api[method](...(a || [])) } }]; }
      catch (e) { return [{ frameId, result: { err: String(e.message) } }]; }
    } },
    ...extra,
  });
  // The DevTools side: every command is recorded; onCdp lets a test react to one.
  w.debugger = () => ({
    attach: async () => {}, detach: async () => {}, getTargets: async () => [],
    onEvent: { addListener() {}, removeListener() {} }, onDetach: { addListener() {} },
    sendCommand: async (src, method, params = {}) => { w.cdp.push({ method, ...params }); await w.onCdp?.(method, params); return {}; },
  });
  w.reset = () => { w.calls.length = 0; w.cdp.length = 0; w.injected.length = 0; w.lookups = 0; w.probes = 0; };
  return w;
}

// A shop page with a payment form in a cross-origin frame (frame id 6), an
// advertisement frame, and the usual page controls.
export function shop() {
  const w = makeWorld();
  const top = w.add(0, -1, makeDoc({
    url: 'https://shop.test/checkout', title: 'Shop', size: [1200, 800],
    lines: [[1, 'h1 "Checkout"'], [2, 'button "Help"', [50, 40]], [3, 'button "Place order"', [60, 700]]],
    // The host carries a port, as a local or staging embed does.
    kids: [{ n: 7, index: 0, host: 'pay.test:8443', src: 'https://pay.test:8443/form', box: [100, 300] }, { n: 9, index: 1, host: 'ads.test', ad: true, box: [0, 0] }],
    labels: { Help: 'exact', 'Place order': 'exact', Pay: 'partial' },
    text: 'Checkout\nOrder total $20',
  }));
  const pay = w.add(6, 0, makeDoc({
    url: 'https://pay.test:8443/form', title: 'Pay',
    lines: [[1, 'textbox "Card number"', [40, 20]], [2, 'button "Pay"', [20, 30]], [3, 'combobox "Country" value="Canada" options=[Canada | France]', [40, 60]]],
    labels: { 'Card number': 'exact', Pay: 'exact', Country: 'exact' },
    text: 'Card number\nYour reference is QX-4471',
  }), 0);
  w.add(9, 0, makeDoc({ url: 'https://ads.test/banner', title: 'Ad', lines: [[1, 'link "Buy now"']] }), 1);
  return { w, top, pay };
}
