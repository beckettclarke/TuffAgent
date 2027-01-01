// Assertions for the page runtime (content.js) against toolspeed.html: what a
// call reads on a big page, and how long a read waits for a page to be ready.
// The costs are pinned by counting the work (reads of a property, walks over the
// page), not by timing it, so they hold on a busy machine. Run
// `await runToolspeedChecks()`: one row per check, failures first.
window.runToolspeedChecks = async () => {
  const T = window.__tuff;
  const out = [];
  const check = async (name, fn) => {
    try {
      const r = await fn();
      out.push({ name, pass: r === true || r?.pass === true, detail: r === true ? '' : r?.detail ?? String(r) });
    } catch (e) { out.push({ name, pass: false, detail: 'threw: ' + (e.stack || e.message) }); }
  };
  const has = (s, ...parts) => {
    const miss = parts.filter((p) => !s.includes(p));
    return miss.length ? { pass: false, detail: `missing ${JSON.stringify(miss)} in:\n${s.slice(0, 1500)}` } : true;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const stage = document.querySelector('#stage');
  const build = (html) => { stage.innerHTML = html; return stage; };
  const clear = () => { stage.innerHTML = ''; };
  // Counts reads of a property (own or inherited accessor) on one object while fn runs.
  const countReads = async (obj, prop, fn) => {
    let proto = obj, d;
    while (proto && !(d = Object.getOwnPropertyDescriptor(proto, prop))) proto = Object.getPrototypeOf(proto);
    let n = 0;
    Object.defineProperty(obj, prop, { configurable: true, get() { n++; return d.get.call(this); }, set(v) { d.set?.call(this, v); } });
    try { await fn(); } finally { delete obj[prop]; }
    return n;
  };
  // Counts walks over the whole page (each starts one TreeWalker for elements at the body).
  const countWalks = async (fn) => {
    const orig = document.createTreeWalker;
    let n = 0;
    document.createTreeWalker = function (root, what, ...rest) { if (what === NodeFilter.SHOW_ELEMENT && (root === document.body || root === document.documentElement)) n++; return orig.call(this, root, what, ...rest); };
    try { await fn(); } finally { delete document.createTreeWalker; }
    return n;
  };

  // ── A control's surroundings (ctx) ──
  await check('snapshot: a section that wraps the page is not read in full once per control', async () => {
    build(`<section id="big"><h2>Stock</h2>${Array.from({ length: 150 }, (_, i) => `<div class="card">SKU-${i} kit</div>`).join('')}<p>${'Filler text for the section. '.repeat(400)}</p></section>`);
    try {
      const sec = stage.querySelector('#big');
      let snap = '';
      const reads = await countReads(sec, 'textContent', async () => { snap = await T.snapshot({ mode: 'all', maxChars: 200000 }); });
      if (reads > 2) return { pass: false, detail: `the section's whole text was read ${reads} times in one snapshot` };
      return has(snap, 'div "SKU-0 kit"', 'div "SKU-149 kit"');
    } finally { clear(); }
  });
  await check('refs: a re-rendered control is still told apart by the first 120 characters around it', async () => {
    // Two rows whose text differs only near its 100th character, with untidy whitespace.
    // (The button comes first, so a change in the text does not move it.)
    const lead = `\n   Order\u00a0note:   ${'steady words '.repeat(6)}\n\t and more of the same `;
    build(`<ul style="position:fixed;top:40px;left:20px;margin:0;padding:0;list-style:none;background:#fff">
      <li><button>Rm</button>${lead}<b>alpha</b> tail tail tail tail tail tail tail tail</li>
      <li><button>Rm</button>${lead}<b>bravo</b> tail tail tail tail tail tail tail tail</li></ul>`);
    try {
      const rows = [...stage.querySelectorAll('li')];
      const s = await T.snapshot({ mode: 'all', viewportOnly: true, maxChars: 20000 });
      const refs = [...s.matchAll(/\[(e\d+)\] button "Rm"/g)].map((m) => m[1]);
      if (refs.length !== 2) return { pass: false, detail: s };
      const rerender = () => rows.forEach((li) => { const b = li.querySelector('button'); b.replaceWith(b.cloneNode(true)); });
      rerender();
      const p = await T.point({ ref: refs[1] });
      if (document.elementFromPoint(p.x, p.y) !== rows[1].querySelector('button')) return { pass: false, detail: `second row's button not found again: ${p.desc}` };
      // Same spot, same name, but the row now holds another record: that is another row.
      // (One cell changing in place is the same row: dynamic-checks.js, sameRow in content.js.)
      rows[0].innerHTML = '<button>Rm</button> Invoice 77 for another customer <b>zulus</b> paid in full';
      rerender();
      try { await T.point({ ref: refs[0] }); return { pass: false, detail: 'a button in a row whose text changed was taken for the old one' }; }
      catch (e) { return has(e.message, 'stale'); }
    } finally { clear(); }
  });
  await check('refs: text past the first 120 characters of a row does not make its control stale', async () => {
    build(`<ul style="position:fixed;top:40px;left:20px;margin:0;padding:0;list-style:none;background:#fff">
      <li><button>Rm</button> ${'same opening words '.repeat(8)}<i>one</i></li><li><button>Rm</button> ${'same opening words '.repeat(8)}<i>two</i></li></ul>`);
    try {
      const rows = [...stage.querySelectorAll('li')];
      const s = await T.snapshot({ mode: 'all', viewportOnly: true, maxChars: 20000 });
      const ref = /\[(e\d+)\] button "Rm"/.exec(s)[1];
      rows[0].querySelector('i').textContent = 'changed far along';
      rows.forEach((li) => { const b = li.querySelector('button'); b.replaceWith(b.cloneNode(true)); });
      const p = await T.point({ ref });
      return document.elementFromPoint(p.x, p.y) === rows[0].querySelector('button') || { pass: false, detail: p.desc };
    } finally { clear(); }
  });

  // ── Labels ──
  await check('snapshot: controls are named by their labels without asking each one for them', async () => {
    build(`${Array.from({ length: 60 }, (_, i) => `<label for="f${i}">Field ${i}</label><input type="text" id="f${i}">`).join('')}
      <label>Wrapped <input type="text" id="wrapped"></label><label for="two">First</label><label for="two">Second</label><input type="text" id="two">
      <div id="shadowHost"></div><iframe id="lf" srcdoc="<label for='x'>Framed field</label><input id='x'>" style="width:200px;height:40px"></iframe>`);
    const root = stage.querySelector('#shadowHost').attachShadow({ mode: 'open' });
    root.innerHTML = '<label for="s">Shadow field</label><input id="s" type="text"><label for="f1">Not the page\'s</label>';
    try {
      for (let i = 0; i < 50 && !stage.querySelector('#lf').contentDocument?.querySelector('#x'); i++) await sleep(40);
      let snap = '', found = '';
      const reads = await countReads(HTMLInputElement.prototype, 'labels', async () => {
        snap = await T.snapshot({ mode: 'all', maxChars: 200000 });
        found = T.find({ query: 'Field 37' });
      });
      if (reads > 4) return { pass: false, detail: `labels were looked up ${reads} times, once per control` };
      const names = has(snap, 'textbox "Field 0"', 'textbox "Field 59"', 'textbox "Wrapped"', 'textbox "First Second"', 'textbox "Shadow field"', 'textbox "Framed field"');
      if (names !== true) return names;
      // The shadow root's stray label is page text there (it is shown); it must not name the page's #f1.
      if (/textbox "Not the page/.test(snap) || !snap.includes('textbox "Field 1"')) return { pass: false, detail: 'a label in a shadow root named a control of the page' };
      // Outside a walk (one control aimed at) the browser's own lookup still answers.
      return has(found, 'textbox "Field 37"') === true && has((await T.point({ target: 'Field 12' })).desc, 'textbox "Field 12"');
    } finally { clear(); }
  });
  await check('screenshot legend: names come from labels, and the tags are still drawn', async () => {
    build('<label for="lg">Legend field</label><input type="text" id="lg"><button>Legend button</button>');
    try {
      const prep = await T.capturePrep({});
      // The pill's root is closed: the runtime hands it to tests.
      const marks = T.pillRoot()?.querySelectorAll('.mk').length || 0;
      T.captureDone();
      const ok = has(prep.legend, 'textbox "Legend field"', 'button "Legend button"');
      return ok !== true ? ok : marks >= 2 || { pass: false, detail: `${marks} tags drawn` };
    } finally { clear(); }
  });
  await check('screenshot legend: links scrolled out of a short list get no tag, a menu hanging out of its box does', async () => {
    const link = (i) => `<a href="#l${i}" style="display:block;height:20px">Row ${i}</a>`;
    build(`<div style="height:300px"><div style="height:50px;overflow:auto">${Array.from({ length: 9 }, (_, i) => link(i)).join('')}</div></div>
      <div style="height:30px;overflow:hidden"><button style="position:fixed;top:400px;left:300px">Hanging item</button></div>`);
    try {
      const prep = await T.capturePrep({});
      T.captureDone();
      const ok = has(prep.legend, 'link "Row 0"', 'link "Row 1"', 'button "Hanging item"');
      return ok !== true ? ok : !/Row [4-8]/.test(prep.legend) || { pass: false, detail: prep.legend };
    } finally { clear(); }
  });

  // ── What counts as a control (one style lookup instead of two) ──
  await check('snapshot: pointer, grab and draggable elements are controls; their children, headings and canvases are not', async () => {
    build(`<div class="card" id="c1"><span>Card title</span> <span id="inner" style="cursor:pointer">inner</span></div>
      <div class="grab" id="g1">Grab me</div><div id="d1" draggable="true">Drag me</div>
      <h2 style="cursor:pointer">Clickable heading</h2><canvas width="120" height="110" style="cursor:pointer" aria-label="Chart"></canvas>
      <div style="cursor:move" id="m1"><span style="cursor:move">Move handle</span></div><p>Plain text</p>`);
    try {
      const s = await T.snapshot({ mode: 'all', maxChars: 20000 });
      const lines = s.split('\n');
      const count = (re) => lines.filter((l) => re.test(l)).length;
      const ok = has(s, 'div "Card title inner"', 'div "Grab me" draggable', 'div "Drag me" draggable', 'h2 "Clickable heading"', 'canvas "Chart" (120×110)', 'div "Move handle" draggable', 'Plain text');
      if (ok !== true) return ok;
      if (count(/\] span "inner"/) || count(/\] span "Move handle"/)) return { pass: false, detail: 'a child that only inherits the cursor was listed as a control:\n' + s };
      return count(/\] \w+ "Clickable heading"/) === 1 || { pass: false, detail: s };
    } finally { clear(); }
  });

  // ── What is on screen (measured once per control) ──
  await check('changes: only controls that are shown and in the viewport count as new on screen', async () => {
    build('<button id="b0">Stays</button>');
    try {
      T.begin();
      stage.insertAdjacentHTML('beforeend', `<button id="on">Shown now</button><button id="off" style="position:absolute;top:9000px">Far below</button>
        <button id="dot" style="width:1px;height:1px;padding:0;border:0;overflow:hidden">Dot</button><button id="clear" style="opacity:0">See-through</button><button id="gone" hidden>Hidden</button>`);
      const r = await T.changeReport();
      if (/Far below|Dot|See-through|Hidden"/.test(r)) return { pass: false, detail: r };
      return has(r, 'New on screen', 'button "Shown now"');
    } finally { clear(); }
  });
  await check('pill: a finished run says Done with a check, then goes; a new run takes it straight over', async () => {
    const pill = () => T.pillRoot()?.querySelector('.pill');
    try {
      T.overlay(true, 'Clicking', { key: 'probe' }); await sleep(120);
      T.overlay(false, 'Done'); await sleep(320);
      const p = pill(), said = p?.querySelector('.label').textContent;
      const a = p?.matches('.on.done:not(.has-ctl)') && said === 'Done' && !p.querySelector('.was');
      T.overlay(true, 'Reading', { key: 'probe2' }); await sleep(1300);
      const b = pill()?.matches('.on.has-ctl:not(.done)') && pill().querySelector('.label').textContent === 'Reading';
      T.overlay(false, 'Done'); await sleep(1700);
      const c = !document.getElementById('__tuff_host');
      return (a && b && c) || { pass: false, detail: JSON.stringify({ a, b, c, said }) };
    } finally { T.overlay(false); await sleep(420); }
  });
  await check('pill: keeps its styles on a page whose security policy bans inline ones', async () => {
    const f = document.createElement('iframe');
    f.width = 800; f.height = 400;
    const src = (n) => new URL(`../../src/content/${n}.js`, location.href).href;
    f.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="style-src 'none'"><p>Shop</p><script src="${src('keys')}"><\/script><script src="${src('content')}"><\/script>`;
    try {
      await new Promise((r) => { f.onload = r; stage.append(f); });
      const F = f.contentWindow.__tuff;
      F.overlay(true, 'Working', { key: 'probe' }); await sleep(100);
      const logo = F.pillRoot().querySelector('.logo').getBoundingClientRect().width;
      const pos = f.contentWindow.getComputedStyle(F.pillRoot().querySelector('.pill')).position;
      return (logo === 15 && pos === 'fixed') || { pass: false, detail: JSON.stringify({ logo, pos }) };
    } finally { f.remove(); clear(); }
  });
  await check('views: the layout fingerprint ignores the agent\'s own overlay and follows the page', async () => {
    build('<button>One</button> <button id="mv">Two</button>');
    try {
      const a = T.viewMeta().layout;
      T.overlay(true, 'Working');
      await sleep(60);
      const b = T.viewMeta().layout;
      T.overlay(false);
      stage.querySelector('#mv').style.marginLeft = '160px';
      const c = T.viewMeta().layout;
      return (a === b && a !== c) || { pass: false, detail: JSON.stringify({ a, b, c }) };
    } finally { clear(); await sleep(450); }
  });

  // ── Waiting for text (wait tool) ──
  await check('wait: a poll on a page with no shadow roots or frames does not walk every element', async () => {
    build(`<div id="feed"></div>${'<p>row <b>x</b></p>'.repeat(300)}`);
    const feed = stage.querySelector('#feed');
    // A page that keeps streaming: a node every 30 ms for the length of the wait.
    const t = setInterval(() => { feed.append(Object.assign(document.createElement('span'), { textContent: 'tok ' })); }, 30);
    try {
      let r = '';
      const walks = await countWalks(async () => { r = await T.waitFor({ text: 'never on this page', timeout: 900 }); });
      // Before: two walks per poll, about ten polls a second. Now: one when the wait begins.
      if (walks > 4) return { pass: false, detail: `${walks} walks over the page during one 0.9 s wait` };
      return has(r, 'Timed out waiting for "never on this page"');
    } finally { clearInterval(t); clear(); }
  });
  await check('wait: a label of a visible control counts, one of a hidden control or a template does not', async () => {
    build('<button aria-label="Stop response" id="stop">■</button><button aria-label="Secret action" hidden>x</button><template><button title="Templated tip">t</button></template><img alt="Quarterly chart" width="20" height="20">');
    try {
      const a = await T.waitFor({ text: 'Stop response', timeout: 300 });
      const b = await T.waitFor({ text: 'Secret action', timeout: 250 });
      const c = await T.waitFor({ text: 'Templated tip', timeout: 250 });
      const d = await T.waitFor({ text: 'quarterly chart', timeout: 250 });
      setTimeout(() => stage.querySelector('#stop').remove(), 150);
      const e = await T.waitFor({ text: 'Stop response', gone: true, timeout: 2000 });
      return has([a, b, c, d, e].join('\n'), 'Found "Stop response"', 'Timed out waiting for "Secret action"', 'Timed out waiting for "Templated tip"', 'Found "quarterly chart"', '"Stop response" is gone');
    } finally { clear(); }
  });
  await check('wait: text and labels inside a shadow root are found, also one that is added while waiting', async () => {
    build('<div id="h1"></div><p>Light text</p>');
    try {
      stage.querySelector('#h1').attachShadow({ mode: 'open' }).innerHTML = '<p>Deep words here</p><button aria-label="Deep label">x</button>';
      const a = await T.waitFor({ text: 'deep words', timeout: 300 });
      const b = await T.waitFor({ text: 'Deep label', timeout: 300 });
      clear();
      build('<p>Light text only</p>');
      setTimeout(() => {
        const host = document.createElement('div');
        host.attachShadow({ mode: 'open' }).innerHTML = '<p>Late shadow answer</p>';
        stage.append(host);
      }, 250);
      const c = await T.waitFor({ text: 'Late shadow answer', timeout: 2500 });
      return has([a, b, c].join('\n'), 'Found "deep words"', 'Found "Deep label"', 'Found "Late shadow answer"');
    } finally { clear(); }
  });

  // ── Waiting for a page to be ready (read_page, navigate, tab_open) ──
  // These need a near-empty page: the stage holds all there is.
  const readMs = async () => { const t0 = performance.now(); const s = await T.snapshot({ mode: 'all', wait: true, maxChars: 4000 }); return { ms: performance.now() - t0, s }; };
  const loadingForever = async (fn) => {
    Object.defineProperty(document, 'readyState', { configurable: true, get: () => 'interactive' });
    try { return await fn(); } finally { delete document.readyState; }
  };
  await check('ready: a short sign-in form is read at once when the document has loaded', async () => {
    build('<h1>Sign in</h1><label for="u">Email</label><input type="text" id="u"><button>Sign in</button>');
    try { const r = await readMs(); return (r.ms < 900 && has(r.s, 'textbox "Email"') === true) || { pass: false, detail: `${Math.round(r.ms)} ms\n${r.s}` }; }
    finally { clear(); }
  });
  await check('ready: the same form on a page that never finishes loading is not waited out for 2.5 s, on the first read or the next', async () => {
    build('<h1>Sign in</h1><label for="u">Email</label><input type="text" id="u"><button>Sign in</button>');
    try {
      return await loadingForever(async () => {
        const first = await readMs(), again = await readMs();
        // 120 ms of quiet, then SPARSE_GRACE_MS; the second read finds the page as it left it.
        if (first.ms < 400) return { pass: false, detail: `returned after ${Math.round(first.ms)} ms, with no grace for a page still loading` };
        if (first.ms > 1700 || again.ms > 900) return { pass: false, detail: `first read ${Math.round(first.ms)} ms, second ${Math.round(again.ms)} ms` };
        return has(first.s, 'textbox "Email"', 'button "Sign in"');
      });
    } finally { clear(); }
  });
  await check('ready: a shell that says it is busy is waited for, form or not, and its content is in the read', async () => {
    build('<input type="text" aria-label="Search"><div id="app"></div>');
    stage.setAttribute('aria-busy', 'true');
    setTimeout(() => { stage.querySelector('#app').innerHTML = `<p>${'Loaded dashboard content. '.repeat(10)}</p>`; stage.removeAttribute('aria-busy'); }, 1100);
    try { const r = await readMs(); return (r.ms >= 1000 && has(r.s, 'Loaded dashboard content.') === true) || { pass: false, detail: `${Math.round(r.ms)} ms\n${r.s}` }; }
    finally { stage.removeAttribute('aria-busy'); clear(); }
  });
  await check('ready: a near-empty page with nothing to act on is still waited for, and what arrives is in the read', async () => {
    build('<div id="app"></div>');
    setTimeout(() => { stage.querySelector('#app').innerHTML = `<p>${'Late article text. '.repeat(12)}</p>`; }, 900);
    try { const r = await readMs(); return (r.ms >= 800 && has(r.s, 'Late article text.') === true) || { pass: false, detail: `${Math.round(r.ms)} ms\n${r.s}` }; }
    finally { clear(); }
  });
  await check('ready: a short page is waited out once, not on every read, until it changes', async () => {
    build('<p>Order placed.</p>');
    try {
      const first = await readMs(), again = await readMs();
      if (first.ms < 2300) return { pass: false, detail: `the first read gave a near-empty page only ${Math.round(first.ms)} ms` };
      if (again.ms > 900) return { pass: false, detail: `the second read of the unchanged page waited ${Math.round(again.ms)} ms` };
      // The agent's own overlay coming and going is not the page changing…
      T.overlay(true, 'Working'); await sleep(50); T.overlay(false); await sleep(450);
      const still = await readMs();
      if (still.ms > 900) return { pass: false, detail: `the overlay made the page look changed: ${Math.round(still.ms)} ms` };
      // …but a change to the page is: it may be about to fill in.
      stage.querySelector('p').textContent = 'Order placed. Loading receipt';
      await sleep(30);
      setTimeout(() => stage.insertAdjacentHTML('beforeend', `<p>${'Receipt line item. '.repeat(12)}</p>`), 700);
      const after = await readMs();
      return (after.ms >= 600 && has(after.s, 'Receipt line item.') === true) || { pass: false, detail: `${Math.round(after.ms)} ms\n${after.s}` };
    } finally { clear(); }
  });

  // ── The change watch an action starts ends when nothing will read it ──
  // The observers begin() starts (style and class changes, with old values) still
  // listening: on a page that animates, each one records every frame.
  const watching = async (fn) => {
    const Orig = window.MutationObserver, live = new Set();
    window.MutationObserver = class extends Orig {
      observe(t, o) { if (o?.attributeOldValue && o.attributeFilter?.includes('class')) live.add(this); return super.observe(t, o); }
      disconnect() { live.delete(this); return super.disconnect(); }
    };
    try { return await fn(() => live.size); } finally { window.MutationObserver = Orig; }
  };
  await check('watch: a click on a canvas leaves nothing watching the page', () => watching(async (n) => {
    build('<canvas width="300" height="200" style="position:fixed;left:20px;top:60px"></canvas>');
    try {
      const r = await T.click({ x: 120, y: 120, report: true });
      return (r.surface === true && n() === 0) || { pass: false, detail: `surface ${r.surface}, ${n()} watching` };
    } finally { clear(); }
  }));
  await check('watch: a real click on a canvas (point, then paint settle) leaves nothing watching', () => watching(async (n) => {
    build('<canvas width="300" height="200" style="position:fixed;left:20px;top:60px"></canvas>');
    try {
      const p = await T.point({ x: 120, y: 120, arm: true });
      await T.paintSettle();
      return (p.surface === true && n() === 0) || { pass: false, detail: `surface ${p.surface}, ${n()} watching` };
    } finally { clear(); }
  }));
  await check('watch: a click refused because a dialog covers the target starts no watch', () => watching(async (n) => {
    build('<button id="under" style="position:fixed;left:20px;top:60px">Under</button><div role="dialog" aria-modal="true" style="position:fixed;inset:0;background:rgba(0,0,0,.4)"><p>Modal</p><button>Close</button></div>');
    try {
      const p = await T.point({ selector: '#under', arm: true });
      return (!!p.block && n() === 0) || { pass: false, detail: `block "${p.block}", ${n()} watching` };
    } finally { clear(); }
  }));
  await check('watch: the end of a run (overlay off) ends a watch nobody read', () => watching(async (n) => {
    build('<button>One</button>');
    try {
      T.begin(); T.overlay(true, 'Working');
      const during = n();
      T.overlay(false);
      return (during === 1 && n() === 0) || { pass: false, detail: `${during} watching during, ${n()} after` };
    } finally { clear(); await sleep(450); }
  }));
  await check('watch: an unread watch stops by itself, and its report still has what it heard', () => watching(async (n) => {
    build('<div id="out"></div>');
    T.watchLife(300);
    try {
      T.begin();
      setTimeout(() => { stage.querySelector('#out').innerHTML = '<p>Saved your changes.</p>'; }, 60);
      await sleep(600);
      const left = n(), r = T.changes();
      return (left === 0 && has(r, 'Saved your changes.') === true) || { pass: false, detail: `${left} watching\n${r}` };
    } finally { T.watchLife(120000); clear(); }
  }));
  await check('watch: a slow ordinary action still reports what it changed', () => watching(async (n) => {
    build('<button id="b">Go</button><div id="out"></div>');
    try {
      T.begin();
      await sleep(1500);
      stage.querySelector('#out').innerHTML = '<p>Results are ready.</p>';
      await sleep(50);
      const during = n(), r = T.changes();
      return (during === 1 && n() === 0 && has(r, 'Results are ready.') === true) || { pass: false, detail: `${during} watching during, ${n()} after\n${r}` };
    } finally { clear(); }
  }));

  clear();
  await sleep(0);
  return out.sort((a, b) => a.pass - b.pass);
};
