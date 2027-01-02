// Assertions for the page runtime (content.js) against fixture.html.
// Open fixture.html in Chrome and run `await runChecks()` in the console:
// it returns one row per check, failures first.
window.runChecks = async () => {
  const T = window.__tuff;
  const out = [];
  const check = async (name, fn) => {
    try {
      const r = await fn();
      out.push({ name, pass: r === true || r?.pass === true, detail: r === true ? '' : r?.detail ?? String(r) });
    } catch (e) { out.push({ name, pass: false, detail: 'threw: ' + e.message }); }
  };
  const has = (s, ...parts) => {
    const miss = parts.filter((p) => !s.includes(p));
    return miss.length ? { pass: false, detail: `missing ${JSON.stringify(miss)} in:\n${s.slice(0, 1500)}` } : true;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  // The page's record of what its canvas received. This file also runs inside the
  // extension's content script (the Firefox gate), where the page's globals sit behind
  // wrappedJSObject and its arrays cannot be handed our callbacks: read a copy.
  const pad = {
    get live() { return window.padEvents || window.wrappedJSObject.padEvents; },
    clear() { this.live.length = 0; },
    get events() { return JSON.parse(JSON.stringify(this.live)); },
  };
  scrollTo(0, 0);

  const snap = await T.snapshot({ mode: 'all', maxChars: 60000 });
  await check('snapshot: React-style card is clickable', () => has(snap, 'div "Blue T-shirt $19.99"'));
  await check('snapshot: card listed once, not its spans', () => {
    const n = snap.split('\n').filter((l) => /\] \w+ "Blue T-shirt/.test(l)).length;
    return n === 1 || { pass: false, detail: `${n} lines` };
  });
  await check('snapshot: inline text reads as one block', () => has(snap, 'Price: $19.99'));
  await check('snapshot: icon-only button gets a hint', () => has(snap, 'button "[icon: close]"'));
  await check('snapshot: hidden checkbox via its label', () => has(snap, 'checkbox "I agree to the terms"'));
  await check('snapshot: unlabeled field named by the text before it', () => has(snap, 'textbox "Email"'));
  await check('snapshot: table rows on one line', () => has(snap, '| #1002 | Bob | $35 |'));
  await check('snapshot: shadow DOM control', () => has(snap, 'button "Shadow save"'));
  await check('snapshot: same-origin iframe control', () => has(snap, 'button "Frame button"'));
  await check('snapshot: off-screen text is marked', () => has(snap, 'Footer fact: the answer is 42. ·off'));

  await check('budget: viewport first when scrolled to the bottom', async () => {
    scrollTo(0, document.body.scrollHeight);
    const s = await T.snapshot({ mode: 'all', maxChars: 1500 });
    scrollTo(0, 0);
    if (!s.includes('Footer fact')) return { pass: false, detail: s };
    if (s.includes('Nav link 1"')) return { pass: false, detail: 'kept far-away nav over the footer:\n' + s };
    return has(s, 'not shown');
  });

  await check('target: label with near picks the right row', async () => {
    const p = await T.point({ target: 'Delete', near: 'Bob' });
    const el = document.elementFromPoint(p.x, p.y);
    return el?.dataset.row === 'bob' || { pass: false, detail: p.desc };
  });
  await check('target: ambiguous non-risky label says so', async () => has((await T.point({ target: 'Details' })).desc, '3 matches'));
  await check('target: ambiguous risky label requires near or nth', async () => {
    try { return { pass: false, detail: (await T.point({ target: 'Delete' })).desc }; }
    catch (e) { return has(e.message, '3 matches for risky control "Delete"', 'not clicked', 'Alice', 'Bob', 'Carol', 'near'); }
  });
  await check('target: nth picks in page order', async () => {
    const p = await T.point({ target: 'Delete', nth: 3 });
    return document.elementFromPoint(p.x, p.y)?.dataset.row === 'carol' || { pass: false, detail: p.desc };
  });
  await check('target: a label passed as ref still works', async () => has((await T.point({ ref: 'Load results' })).desc, 'button "Load results"'));
  await check('target: unknown label suggests close matches', async () => {
    try { await T.point({ target: 'Load resuls now' }); return { pass: false, detail: 'no error' }; }
    catch (e) { return has(e.message, 'Nothing visible is labeled'); }
  });

  await check('target: several partial matches are refused', async () => {
    try { return { pass: false, detail: (await T.point({ target: 'Save' })).desc }; }
    catch (e) { return has(e.message, 'Nothing is labeled exactly "Save"', 'Save draft'); }
  });
  await check('target: a risky partial match is not clicked', async () => {
    try { return { pass: false, detail: (await T.point({ target: 'Position' })).desc }; }
    catch (e) { return has(e.message, 'Lock position and appearance', 'not clicked'); }
  });
  await check('target: a lone safe partial match says what it used', async () => has((await T.point({ target: 'Red T-shirt' })).desc, 'used partial match'));
  await check('menu: strict label refuses a loose match', () => {
    $('#strict').scrollIntoView({ block: 'center' });
    try { return { pass: false, detail: T.menuFind({ label: 'Save', strict: true }).desc }; }
    catch (e) { return has(e.message, 'No menu item is labeled exactly'); }
  });
  await check('snapshot: screen-reader mirror is skipped', () => (!snap.includes('Mirror only text')) || { pass: false, detail: 'mirror text listed' });

  await check('click: synthetic click on a handler-only card', async () => {
    await T.click({ target: 'Red T-shirt' });
    return $('#picked').textContent === 'Picked: red' || { pass: false, detail: $('#picked').textContent };
  });
  await check('click: reports text that appeared', async () => has(await T.click({ target: 'Load results' }), 'New text', 'Loaded 3 results'));
  await check('click: reports a control that changed', async () => {
    const r = await T.click({ target: 'I agree to the terms' });
    return $('#agree').checked ? has(r, 'Changed', 'checked') : { pass: false, detail: 'not checked:\n' + r };
  });
  await check('click: bounded DOM repeat executes every click with one result', async () => {
    const r = await T.clickRepeat({ target: 'Zoom out', repeat: 4 });
    // clickRepeat reports { text, surface, settleMs }.
    return $('#repeatCount').textContent === '4' ? has(r.text, '4 times') : { pass: false, detail: r.text };
  });
  await check('click: major DOM replacement returns current page context', async () => {
    const r = await T.click({ target: 'Replace app' });
    return has(r, 'Page context after major update', 'New application heading', 'New control 6');
  });
  await check('click: coordinates snap to a tiny button', async () => {
    $('#tiny').scrollIntoView({ block: 'center' });
    const r = $('#tiny').getBoundingClientRect();
    const res = await T.click({ x: Math.round(r.right + 6), y: Math.round(r.top + r.height / 2) });
    return $('#tinyCount').textContent === '1' ? has(res, 'snapped') : { pass: false, detail: res };
  });
  await check('click: partly covered button gets an uncovered spot', async () => {
    $('#half').style.bottom = '50px';
    const p = await T.point({ target: 'Half covered' });
    return (!p.covered && document.elementFromPoint(p.x, p.y) === $('#half')) || { pass: false, detail: JSON.stringify(p) };
  });
  await check('click: fully covered button is flagged', async () => {
    const p = await T.point({ target: 'Fully covered' });
    return (p.covered && /covered by/.test(p.desc)) || { pass: false, detail: JSON.stringify(p) };
  });

  await check('type: date input takes a spelled-out date', async () => {
    await T.type({ target: 'Arrival', text: 'March 14, 2025' });
    return $('#arrival').value === '2025-03-14' || { pass: false, detail: $('#arrival').value };
  });
  await check('type: time input takes 12-hour time', async () => {
    await T.type({ target: 'Time', text: '1:30 PM' });
    return $('#when').value === '13:30' || { pass: false, detail: $('#when').value };
  });
  await check('type: a select picks the option', async () => {
    await T.type({ target: 'Size', text: 'large' });
    return $('#size').value === 'Large' || { pass: false, detail: $('#size').value };
  });
  await check('type: plain field by its label', async () => {
    const r = await T.type({ target: 'Email', text: 'a@b.co' });
    return $('#email').value === 'a@b.co' || { pass: false, detail: r };
  });
  await check('type: replaces a value the page reformats on focus', async () => {
    await T.type({ target: 'Height', text: '230' });
    return $('#hpx').value.replace(/ px$/, '') === '230' || { pass: false, detail: $('#hpx').value };
  });
  await check('type: a field that ends up different is an error', async () => {
    try { await T.type({ target: 'Eats digits', text: '72' }); return { pass: false, detail: 'no error; field shows ' + $('#eat').value }; }
    catch (e) { return has(e.message, 'but the field shows "2"'); }
  });
  await check('click: an open list over the target is closed, not clicked through', async () => {
    const r = await T.click({ target: 'Download file' });
    return ($('#dlstate').textContent === 'Downloaded' && !$('#typelist')) ? has(r, 'closed an open list') : { pass: false, detail: r };
  });
  await check('type: a named non-field is an error, not a stray type', async () => {
    try { await T.type({ target: 'Products', text: 'x' }); return { pass: false, detail: 'typed somewhere' }; }
    catch (e) { return has(e.message, 'is not a text field'); }
  });
  await check('target: the label beats a container that mentions it', async () => has((await T.point({ target: 'Arrival' })).desc, 'textbox "Arrival"'));
  await check('prepField: combobox is flagged as suggesting', () => T.prepField({ target: 'City' }).suggest === true);

  await check('select_option by label', async () => {
    await T.selectOption({ target: 'Size', value: 'Medium' });
    return $('#size').value === 'Medium';
  });

  await check('get_text query finds the fact', () => has(T.text({ query: 'answer' }), '» Footer fact: the answer is 42.'));
  await check('get_text query omits partial matches unless any is explicit', () => {
    const strict = T.text({ query: 'Footer missing' });
    const partial = T.text({ query: 'Footer missing', any: true });
    if (!strict.includes('No line contains every query term') || strict.includes('» Footer fact')) return { pass: false, detail: strict };
    return has(partial, 'explicit any:true', '» Footer fact');
  });
  await check('get_text reads shadow DOM and same-origin frames', () => has(T.text(), 'Shadow save', 'Frame button', 'Footer fact'));

  await check('wait: text already on the page is flagged', async () => has(await T.waitFor({ text: 'Footer fact' }), 'already on the page'));
  await check('wait gone: absent text is reported, not "gone"', async () =>
    has(await T.waitFor({ text: 'No such spinner xyz', gone: true, timeout: 3000 }), 'was not on the page'));
  await check('wait gone: matches an aria-label-only control', async () => {
    const b = document.createElement('button');
    b.setAttribute('aria-label', 'Stop streaming reply');
    b.textContent = '■';
    document.body.prepend(b);
    setTimeout(() => b.remove(), 400);
    const r = await T.waitFor({ text: 'Stop streaming reply', gone: true, timeout: 3000 });
    return has(r, 'is gone');
  });
  await check('wait gone: waits for text that shows up late', async () => {
    const p = document.createElement('p');
    setTimeout(() => { p.textContent = 'Late spinner'; document.body.prepend(p); }, 300);
    setTimeout(() => p.remove(), 900);
    const t = performance.now();
    const r = await T.waitFor({ text: 'Late spinner', gone: true, timeout: 3000 });
    return (r.includes('is gone') && performance.now() - t >= 850) || { pass: false, detail: r };
  });
  // ── wait with a selector: shown is what counts ──
  const addEl = (html) => { const d = document.createElement('div'); d.innerHTML = html; document.body.prepend(d); return d; };
  await check('wait gone: an overlay hidden by a class counts as gone', async () => {
    const d = addEl('<style>.wt-off{display:none}</style><div class="wt-overlay" style="position:fixed;inset:0;background:rgba(0,0,0,.2)">Loading</div>');
    setTimeout(() => d.querySelector('.wt-overlay').classList.add('wt-off'), 300);
    const t = performance.now();
    try {
      const r = await T.waitFor({ selector: '.wt-overlay', gone: true, timeout: 3000 });
      return (/ is gone$/.test(r) && performance.now() - t < 2000) || { pass: false, detail: `${Math.round(performance.now() - t)} ms: ${r}` };
    } finally { d.remove(); }
  });
  await check('wait: a toast rendered hidden is found once shown, not before', async () => {
    const d = addEl('<div id="wtToast" style="display:none">Saved</div>');
    setTimeout(() => { d.querySelector('#wtToast').style.display = 'block'; }, 300);
    const t = performance.now();
    try {
      const r = await T.waitFor({ selector: '#wtToast', timeout: 3000 });
      return (r === 'Found #wtToast' && performance.now() - t >= 250) || { pass: false, detail: `${Math.round(performance.now() - t)} ms: ${r}` };
    } finally { d.remove(); }
  });
  await check('wait: a selector in a shadow root is found', async () => {
    const d = addEl('');
    setTimeout(() => { const h = document.createElement('span'); h.attachShadow({ mode: 'open' }).innerHTML = '<p class="wt-shadow">Inside</p>'; d.append(h); }, 200);
    try { return has(await T.waitFor({ selector: '.wt-shadow', timeout: 3000 }), 'Found .wt-shadow'); }
    finally { d.remove(); }
  });
  await check('wait: a match that is never shown says so when the wait runs out', async () => {
    const d = addEl('<div class="wt-sentinel" style="height:0"></div>');
    try {
      const r = await T.waitFor({ selector: '.wt-sentinel', timeout: 400 });
      const s = await T.waitFor({ selector: 'script[src*="content.js"]', timeout: 400 });
      return (/^Timed out waiting for \.wt-sentinel: 1 element matches it, but none is shown/.test(r) && /^Found .*already on the page/.test(s)) || { pass: false, detail: `${r}\n${s}` };
    } finally { d.remove(); }
  });
  // ── Enter in a form, as the browser does it ──
  const enterForm = async (html, keys = 'Enter') => {
    const d = document.createElement('div');
    d.innerHTML = html;
    document.body.prepend(d);
    const log = [];
    for (const f of d.querySelectorAll('form')) f.addEventListener('submit', (e) => { e.preventDefault(); log.push('submit'); });
    for (const b of d.querySelectorAll('button,input[type=submit],input[type=image]')) b.addEventListener('click', () => log.push('click ' + (b.id || b.type)));
    const f = d.querySelector('#ef');
    f.focus();
    // No other form on the fixture is ever sent (that would leave the page).
    const stop = (e) => { if (!d.contains(e.target)) { e.preventDefault(); log.push('other form'); } };
    document.addEventListener('submit', stop, true);
    try {
      if (document.activeElement !== f) return { r: `the field did not take focus (${document.activeElement?.outerHTML?.slice(0, 80)})`, log };
      return { r: await T.key({ keys }), log };
    } finally { document.removeEventListener('submit', stop, true); d.remove(); }
  };
  await check('enter: a disabled submit button means Enter submits nothing, and the result says so', async () => {
    const { r, log } = await enterForm('<form><input id="ef"><button id="go" disabled>Pay</button></form>');
    return (!log.length && /^Pressed Enter — nothing was submitted: the form's .*button "Pay".* is disabled/.test(r)) || { pass: false, detail: `${log}: ${r}` };
  });
  await check('enter: the form\'s first submit button is clicked, its handlers run, then the form submits', async () => {
    const { r, log } = await enterForm('<form id="ff"><input id="ef"><button type="button" id="other">Help</button><button id="first">Save</button><button id="second">Delete</button></form>');
    return (log.join() === 'click first,submit' && !r.includes('nothing was submitted')) || { pass: false, detail: `${log}: ${r}` };
  });
  await check('enter: a submit button tied by form="…" outside the form is the default button', async () => {
    const { log } = await enterForm('<form id="tied"><input id="ef"></form><button form="tied" id="outside">Send</button>');
    return log.join() === 'click outside,submit' || { pass: false, detail: String(log) };
  });
  await check('enter: with no submit button, one field submits and two fields do not', async () => {
    const one = await enterForm('<form><input id="ef"><input type="checkbox"></form>');
    const two = await enterForm('<form><input id="ef"><input type="email"></form>');
    return (one.log.join() === 'submit' && !two.log.length && two.r.includes('nothing was submitted')) || { pass: false, detail: `${one.log} / ${two.log}: ${two.r}` };
  });
  await check('paste fallback refuses when nothing takes text', async () => {
    document.activeElement?.blur();
    try { T.keyPrep({ editable: true }); return { pass: false, detail: 'no error' }; }
    catch (e) { return has(e.message, 'Nothing that takes text has focus'); }
  });

  await check('modal: snapshot leads with the open dialog', async () => {
    await T.click({ target: 'Open settings' });
    const s = await T.snapshot({ mode: 'all', maxChars: 600 });
    $('#modal')?.remove();
    return has(s, 'A dialog is open', 'Dark mode');
  });

  await check('drag: pointer sortable reorders and is verified', async () => {
    const r = await T.drag({ target: 'Alpha', to_target: 'Gamma', to_position: 'bottom' });
    const order = [...document.querySelectorAll('#sortable li')].map((l) => l.textContent).join(',');
    return order === 'Beta,Gamma,Alpha' ? has(r, 'moved', 'List order', 'Beta', 'Gamma', 'Alpha') : { pass: false, detail: order + '\n' + r };
  });
  await check('reorder: validates the full desired order and reports the measured result', async () => {
    const ref = async (name) => (await T.point({ target: name })).desc.match(/^\[(e\d+)\]/)?.[1];
    const plan = T.reorderPlan({ order: [await ref('Alpha'), await ref('Beta'), await ref('Gamma')] });
    if (plan.operations.length !== 1) return { pass: false, detail: JSON.stringify(plan) };
    await T.drag(plan.operations[0]);
    const order = [...document.querySelectorAll('#sortable li')].map((l) => l.textContent).join(',');
    return order === 'Alpha,Beta,Gamma' ? has(T.reorderStatus(await ref('Alpha')), 'Alpha', 'Beta', 'Gamma') : { pass: false, detail: order };
  });
  await check('reorder: incomplete lists are refused before input', async () => {
    const ref = async (name) => (await T.point({ target: name })).desc.match(/^\[(e\d+)\]/)?.[1];
    const before = [...document.querySelectorAll('#sortable li')].map((l) => l.textContent).join(',');
    try { T.reorderPlan({ order: [await ref('Alpha'), await ref('Beta')] }); return { pass: false, detail: 'no error' }; }
    catch (e) { return [...document.querySelectorAll('#sortable li')].map((l) => l.textContent).join(',') === before ? has(e.message, 'every visible direct child') : { pass: false, detail: 'list changed' }; }
  });
  await check('reorder: drag handles stand for their rows, and the result says whether the order is right', async () => {
    const box = document.createElement('div');
    box.innerHTML = '<ol>' + ['Kiwi', 'Lime', 'Plum'].map((n) => `<li><button aria-label="Move ${n}">⠿</button> <span>${n}</span></li>`).join('') + '</ol>';
    document.body.append(box);
    try {
      const ref = async (name) => (await T.point({ target: `Move ${name}` })).desc.match(/^\[(e\d+)\]/)?.[1];
      const [k, l, p] = [await ref('Kiwi'), await ref('Lime'), await ref('Plum')];
      const plan = T.reorderPlan({ order: [p, k, l] });
      if (plan.operations.length !== 1 || plan.operations[0].ref !== p) return { pass: false, detail: JSON.stringify(plan) };
      const before = T.reorderStatus(plan.first_ref, [p, k, l]);
      const ol = box.firstChild; ol.prepend(ol.lastChild);
      const after = T.reorderStatus(plan.first_ref, [p, k, l]);
      let left = '';
      try { T.reorderPlan({ order: [p, k] }); } catch (e) { left = e.message; }
      const ok = has(before, 'NOT in the order'), ok2 = has(after, 'is in the order asked for'), ok3 = has(left, 'Left out', 'Lime');
      return [ok, ok2, ok3].find((x) => x !== true) ?? true;
    } finally { box.remove(); }
  });
  await check('drag: HTML5 drag-and-drop', async () => {
    $('#native').scrollIntoView({ block: 'center' });
    const r = await T.drag({ target: 'One', to_target: 'Three' });
    const order = [...document.querySelectorAll('#native li')].map((l) => l.textContent).join(',');
    return order === 'Two,Three,One' ? has(r, 'dropped') : { pass: false, detail: order + '\n' + r };
  });

  await check('drag: a drag that moves nothing is an error', async () => {
    try { return { pass: false, detail: await T.drag({ target: 'Static block', dx: 60, dy: 0 }) }; }
    catch (e) { return has(e.message, 'nothing moved'); }
  });

  await check('shadow DOM: click by label', async () => {
    await T.click({ target: 'Shadow save' });
    return $('#host').shadowRoot.getElementById('sb').textContent === 'Shadow saved';
  });
  await check('iframe: click by label', async () => {
    await T.click({ target: 'Frame button' });
    return $('#frame').contentDocument.querySelector('button').textContent === 'Frame clicked';
  });

  await check('headingWait: a heading that renders after the settle is caught', async () => {
    T.begin(); T.changes();
    const h = document.createElement('h2');
    h.style.cssText = 'position:fixed;top:40px;left:40px;z-index:9;background:#fff';
    setTimeout(() => { h.textContent = 'Step two: late heading'; document.body.append(h); }, 150);
    const s = await T.headingWait();
    h.remove();
    return has(s, 'Page context after major update', 'Step two: late heading');
  });
  await check('headingWait: a quiet page returns nothing after the quiet time, short of the cap, and sooner for the structural wait', async () => {
    const timed = async (opts) => { T.begin(); T.changes(); const t0 = performance.now(); const s = await T.headingWait(opts); return { s, ms: performance.now() - t0 }; };
    // A cap far off, so a slow machine can't pass for a wait that ran to it.
    const plain = await timed({ cap: 5000 }), structural = await timed({ cap: 5000, structural: true });
    return (plain.s === '' && structural.s === '' && plain.ms >= 850 && plain.ms < 2500 && structural.ms >= 250 && structural.ms < 850) || { pass: false, detail: JSON.stringify({ plain, structural }) };
  });
  await check('headingWait: a clock rewriting its text holds the plain wait to its cap, not the structural one', async () => {
    const clock = document.body.appendChild(document.createElement('span'));
    clock.style.cssText = 'position:fixed;top:4px;right:4px';
    let n = 0;
    const tick = setInterval(() => { clock.textContent = `00:${String(++n).padStart(2, '0')}`; }, 100);
    try {
      T.begin(); T.changes();
      let t0 = performance.now();
      const plain = await T.headingWait({ cap: 700 });
      const plainMs = performance.now() - t0;
      T.begin(); T.changes();
      t0 = performance.now();
      const quiet = await T.headingWait({ cap: 700, structural: true });
      const quietMs = performance.now() - t0;
      return (plain === '' && quiet === '' && plainMs >= 650 && quietMs < 500) || { pass: false, detail: JSON.stringify({ plain, quiet, plainMs, quietMs }) };
    } finally { clearInterval(tick); clock.remove(); }
  });
  await check('headingWait: the structural wait still catches a late heading beside a ticking clock', async () => {
    const clock = document.body.appendChild(document.createElement('span'));
    const tick = setInterval(() => { clock.textContent = String(performance.now() | 0); }, 80);
    const h = document.createElement('h2');
    h.style.cssText = 'position:fixed;top:40px;left:40px;z-index:9;background:#fff';
    try {
      T.begin(); T.changes();
      setTimeout(() => { h.textContent = 'Step three: late heading'; document.body.append(h); }, 180);
      const s = await T.headingWait({ cap: 600, structural: true });
      return has(s, 'Page context after major update', 'Step three: late heading');
    } finally { clearInterval(tick); clock.remove(); h.remove(); }
  });
  await check('entersStep: Enter submits a step in a form with a Submit button, not in a lone search or chat box', async () => {
    const wrap = document.body.appendChild(document.createElement('div'));
    wrap.style.cssText = 'position:fixed;top:60px;left:40px;z-index:9;background:#fff;padding:6px';
    wrap.innerHTML = `<form onsubmit="return false"><label>Step answer <input type="text" id="stepAns"></label><button type="button">Submit</button></form>
      <section><label>Loose note <input type="text" id="looseNote"></label><button type="button">Bold</button></section>
      <form onsubmit="return false"><label>Site search <input type="search" id="siteSearch"></label><button type="button">Next</button></form>`;
    try {
      const a = T.prepField({ selector: '#stepAns' }).step;
      const b = T.prepField({ selector: '#looseNote' }).step;
      const c = T.prepField({ selector: '#siteSearch' }).step;
      T.changes();
      return (a === true && b === false && c === false) || { pass: false, detail: JSON.stringify({ a, b, c }) };
    } finally { wrap.remove(); }
  });
  await check('canvas: dominant application canvas selects initial visual context', async () => {
    $('#pad').scrollIntoView({ block: 'center' });
    const r = T.autoView();
    return r.visual === true || { pass: false, detail: JSON.stringify(r) };
  });
  await check('canvas: complete burst is validated before any input', async () => {
    const r = $('#pad').getBoundingClientRect();
    pad.clear();
    try { await T.clickBurst({ points: [{ x: r.left + 20, y: r.top + 20 }, { x: -1, y: 20 }] }); return { pass: false, detail: 'no error' }; }
    catch (e) { return pad.events.length === 0 ? has(e.message, 'outside', 'no input was sent') : { pass: false, detail: 'input fired before validation completed' }; }
  });
  await check('svg: ports named by <title> and nodes labelled by <text> get refs and resolve by label', async () => {
    const y0 = scrollY;
    $('#titledPad').scrollIntoView({ block: 'center' });
    try {
      const s = await T.snapshot({ mode: 'all', viewportOnly: true });
      const ok = has(s, '"Port A"', '"Enter email"');
      if (ok !== true) return ok;
      return has((await T.point({ target: 'Port A' })).desc, 'Port A');
    } finally { scrollTo(0, y0); }
  });
  await check('svg: wiring a port adds a connector without moving it, and that counts as done', async () => {
    const y0 = scrollY, pad = $('#titledPad');
    pad.scrollIntoView({ block: 'center' });
    const wire = () => pad.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path')).setAttribute('d', 'M220 30 L65 30');
    pad.addEventListener('mouseup', wire, { once: true });
    try {
      const r = await T.drag({ target: 'Port A', to_target: 'Enter email' });
      return has(String(r?.text ?? r), 'a new line now joins the two');
    } finally { pad.removeEventListener('mouseup', wire); pad.querySelectorAll('path').forEach((p) => p.remove()); scrollTo(0, y0); }
  });
  // A block editor in Blockly's shape: a palette in a drawing of its own, an attached
  // block's group inside its owner's, and a drop that snaps to the nearest slot that
  // takes the block, not to the one under the pointer. Only “ask” takes a round block.
  await check('svg blocks: a drag says what the block attached to, or that it lies loose, and a third try at one spot is called out', async () => {
    const NS = 'http://www.w3.org/2000/svg', y0 = scrollY;
    const box = document.body.appendChild(document.createElement('div'));
    box.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#fff;display:flex';
    const block = (kind, x, y, w, words) => `<g class="${kind} blk canDrag" transform="translate(${x},${y})"><path d="M0 0H${w}V30H0Z" fill="#9c6"></path>${words.map(([t, tx]) => `<text x="${tx}" y="20">${t}</text>`).join('')}</g>`;
    box.innerHTML = `<svg id="blkPal" width="120" height="300"><g class="layer">${block('plus', 10, 10, 50, [['+', 20]])}</g></svg>`
      + `<svg id="blkWs" width="400" height="300"><g class="layer">${block('ask', 20, 20, 200, [['ask', 5], ['and wait', 120]])}${block('cond', 20, 60, 200, [['if', 5], ['then', 120]])}</g></svg>`;
    const ws = box.querySelector('#blkWs'), layer = ws.querySelector('.layer'), ask = ws.querySelector('.ask');
    let held = null;
    const down = (e) => {
      const g = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.blk');
      if (!g || !box.contains(g)) return;
      held = g;
      // The palette keeps its own block and puts it back in front.
      if (g.closest('#blkPal')) { held = g.cloneNode(true); g.parentNode.appendChild(g); }
      held.classList.add('blkSelected');
      layer.appendChild(held);
    };
    const up = (e) => {
      if (!held) return;
      const o = ws.getBoundingClientRect(), x = e.clientX - o.left, y = e.clientY - o.top, slot = y < 100 && held.matches('.plus');
      (slot ? ask : layer).appendChild(held);
      held.setAttribute('transform', slot ? 'translate(50,0)' : `translate(${x - 25},${y - 15})`);
      held = null;
    };
    addEventListener('mousedown', down, true); addEventListener('mouseup', up, true);
    const at = (sel) => { const r = box.querySelector(sel).getBoundingClientRect(); return { x: r.x + 8, y: r.y + 24 }; };
    const drag = async (sel, x, y) => { const f = at(sel), o = ws.getBoundingClientRect(); const r = await T.drag({ x: f.x, y: f.y, to_x: o.left + x, to_y: o.top + y }); return String(r?.text ?? r); };
    try {
      const first = await drag('#blkPal .plus', 100, 75);
      const second = await drag('#blkWs .plus', 100, 75);
      const third = await drag('#blkWs .plus', 102, 73);
      const o = ws.getBoundingClientRect(), b = await T.drag({ x: o.left + 350, y: o.top + 200, to_x: o.left + 300, to_y: o.top + 120 }), bare = String(b?.text ?? b);
      const loose = await drag('#blkWs .cond', 180, 45);
      const away = await drag('#blkWs .plus', 300, 250);
      const lacks = (s, ...parts) => { const f = parts.filter((p) => s.includes(p)); return f.length ? { pass: false, detail: `should not say ${f.join(', ')}: ${s}` } : true; };
      const results = [has(first, 'now attached to “ask … and wait”'), lacks(first, 'Note:', 'the drawing gained'),
        has(second, 'still attached to “ask … and wait”'), lacks(second, 'Note:'),
        has(third, 'dropped on this spot 3 times'), has(away, 'taken off “ask and wait”: it lies loose'), lacks(away, 'Note:', 'the drawing lost'),
        has(bare, 'nothing was picked up'),
        has(loose, 'dropped on “ask … and wait” but not attached to it')];
      return results.find((r) => r !== true) || true;
    } finally { removeEventListener('mousedown', down, true); removeEventListener('mouseup', up, true); box.remove(); scrollTo(0, y0); }
  });
  await check('drag: an offset that leaves the viewport is refused before input', async () => {
    const y0 = scrollY;
    try { await T.drag({ target: 'Port A', dx: -50000, dy: 0 }); return { pass: false, detail: 'no error' }; }
    catch (e) { return has(e.message, 'outside', 'no input was sent'); }
    finally { scrollTo(0, y0); }
  });
  await check('canvas: x/y outside the named surface ref is refused before input', async () => {
    const r = $('#pad').getBoundingClientRect();
    pad.clear();
    try { await T.point({ selector: '#pad', x: Math.max(0, r.left - 40), y: Math.max(0, r.top - 40) }); return { pass: false, detail: 'no error' }; }
    catch (e) { return pad.events.length === 0 ? has(e.message, 'outside', 'no input was sent') : { pass: false, detail: 'input fired' }; }
  });
  await check('canvas: riskOf with x/y on a surface ref looks under the point', async () => {
    const r = $('#pad').getBoundingClientRect();
    return T.riskOf({ selector: '#pad', x: r.left + 20, y: r.top + 20 }) === null && T.riskOf({ x: r.left + 20, y: r.top + 20 }) === null;
  });
  await check('approval: canvas points ask only in "all"; Save asks only in "all", Send in both', () => {
    const r = $('#pad').getBoundingClientRect();
    const box = document.body.appendChild(document.createElement('div'));
    box.innerHTML = '<button id="apSave">Save</button><button id="apSend">Send</button>';
    try {
      const all = T.riskOf({ x: r.left + 20, y: r.top + 20, mode: 'all' });
      const ok = all?.canvas === true && T.riskOf({ selector: '#apSave', mode: 'risky' }) === null
        && T.riskOf({ selector: '#apSave', mode: 'all' })?.name === 'Save' && T.riskOf({ selector: '#apSend', mode: 'risky' })?.name === 'Send';
      return ok || { pass: false, detail: JSON.stringify({ all, save: T.riskOf({ selector: '#apSave', mode: 'all' }) }) };
    } finally { box.remove(); }
  });
  await check('approval: secret fields and what Enter submits', () => {
    const box = document.body.appendChild(document.createElement('div'));
    box.innerHTML = `<form><input id="apPw" type="password"><input id="apCard" autocomplete="cc-number"><input id="apOtp" autocomplete="one-time-code"><input id="apName"><button>Place order</button></form>
      <form role="search"><input id="apQ"><button>Search</button></form>`;
    try {
      const at = (id) => { $(id).focus(); return { field: T.fieldRisk({}), enter: T.enterRisk({}) }; };
      const pw = at('#apPw'), card = at('#apCard'), otp = at('#apOtp'), name = at('#apName'), q = at('#apQ');
      const ok = pw.field?.secret === 'password' && card.field?.secret === 'card' && otp.field?.secret === 'code' && name.field?.secret === null
        && name.enter?.name === 'Place order' && q.enter === null;
      return ok || { pass: false, detail: JSON.stringify({ pw, card, otp, name, q }) };
    } finally { box.remove(); }
  });
  await check('approval: Enter and Space on a focused control are judged as a click on it; typing in a field is not', () => {
    const box = document.body.appendChild(document.createElement('div'));
    box.innerHTML = `<button id="kPay">Pay now</button><a id="kDel" href="#del">Delete account</a><button id="kNext">Next</button>
      <div role="menu"><div role="menuitem" tabindex="-1" id="kMi">Move to trash</div></div>
      <form id="kF1" onsubmit="return false"><input id="kName"><input type="checkbox" id="kChk"><input type="date" id="kDate"><button disabled>Place order</button><button>Later</button></form>
      <form id="kF2" onsubmit="return false"><input id="kTo"></form><button form="kF2" id="kOut">Send</button>
      <form id="kF3" onsubmit="return false"><input id="kA"><input id="kB"></form>
      <div id="kHost"></div>`;
    const lone = document.body.appendChild(document.createElement('div'));
    lone.innerHTML = '<textarea id="kTa" aria-label="Notes"></textarea>';
    const host = $('#kHost').attachShadow({ mode: 'open' });
    host.innerHTML = '<button id="kSh">Delete</button>';
    try {
      const at = (el, key, shift) => { el.focus(); return T.keyRisk({ key, shift }); };
      const r = {
        pay: at($('#kPay'), 'enter'), paySpace: at($('#kPay'), 'space'), del: at($('#kDel'), 'enter'), next: at($('#kNext'), 'enter'),
        mi: at($('#kMi'), 'enter'), shadow: at(host.querySelector('#kSh'), 'space'),
        nameSpace: at($('#kName'), 'space'), taEnter: at($('#kTa'), 'enter'),
        // The form's default button is disabled: Enter submits nothing there.
        disabled: at($('#kName'), 'enter'), chk: at($('#kChk'), 'enter'), date: at($('#kDate'), 'enter'),
        tied: at($('#kTo'), 'enter'), twoFields: at($('#kA'), 'enter'),
        named: T.keyRisk({ target: 'Pay now', key: 'enter' }),
      };
      const ok = r.pay.control?.name === 'Pay now' && r.paySpace.control?.name === 'Pay now' && r.del.control?.name === 'Delete account'
        && r.next.control?.name === undefined && r.mi.control?.name === 'Move to trash' && r.shadow.control?.name === 'Delete'
        && !r.nameSpace.control && !r.nameSpace.enter && !r.taEnter.enter && !r.taEnter.control
        && !r.disabled.enter && !r.chk.enter && !r.date.enter
        && r.tied.enter?.name === 'Send' && !r.twoFields.enter && r.named.control?.name === 'Pay now';
      return ok || { pass: false, detail: JSON.stringify(r) };
    } finally { box.remove(); lone.remove(); }
  });
  await check('approval: Enter after typing is not pressed when the focus left the field (asking on), or from a drop-down or colour field', () => {
    const box = document.body.appendChild(document.createElement('div'));
    box.innerHTML = '<form onsubmit="return false"><input id="sbA"><input type="color" id="sbC"><select id="sbS"><option>x</option></select></form><button id="sbB">Pay</button>';
    try {
      $('#sbA').focus();
      const stay = T.submitBlock({ selector: '#sbA', mode: 'risky' });
      $('#sbB').focus();
      const moved = T.submitBlock({ selector: '#sbA', mode: 'risky' }), off = T.submitBlock({ selector: '#sbA', mode: 'off' });
      const color = T.submitBlock({ selector: '#sbC', mode: 'off' }), sel = T.submitBlock({ selector: '#sbS', mode: 'off' });
      const ok = stay === '' && /focus moved to .*Pay/.test(moved) && off === '' && /colour field does not submit/.test(color) && /drop-down list/.test(sel);
      return ok || { pass: false, detail: JSON.stringify({ stay, moved, off, color, sel }) };
    } finally { box.remove(); }
  });
  await check('type submit: a date field submits its form with Enter; a drop-down says Enter was not pressed', async () => {
    const box = document.body.appendChild(document.createElement('div'));
    let sent = 0;
    box.innerHTML = '<form id="tsF"><input type="date" id="tsD" aria-label="Arrival"><select id="tsS" aria-label="Rooms"><option>1</option><option>2</option></select><button>Book</button></form>';
    $('#tsF').addEventListener('submit', (e) => { e.preventDefault(); sent++; });
    try {
      const d = await T.type({ selector: '#tsD', text: '2026-12-20', submit: true });
      const afterDate = sent;
      const s = await T.type({ selector: '#tsS', text: '2', submit: true });
      const ok = afterDate === 1 && sent === 1 && /and pressed Enter/.test(d) && /Enter was not pressed: a drop-down list/.test(s);
      return ok || { pass: false, detail: JSON.stringify({ d, s, sent, afterDate }) };
    } finally { box.remove(); }
  });
  await check('canvas: one pointer sequence per burst point and one aggregate settle', async () => {
    // The approval checks above focus fields added at the end of the page, which scrolls the pad away.
    $('#pad').scrollIntoView({ block: 'center' });
    const r = $('#pad').getBoundingClientRect();
    pad.clear();
    const started = performance.now();
    const result = await T.clickBurst({ points: [{ x: r.left + 30, y: r.top + 30 }, { x: r.left + 70, y: r.top + 50 }], settle_ms: 35 });
    const elapsed = performance.now() - started;
    const padEvents = pad.events;
    const n = (type) => padEvents.filter((e) => e.type === type).length;
    return n('pointerdown') === 2 && n('pointerup') === 2 && n('click') === 2 && result.settleMs >= 30 && elapsed >= 30 ? true :
      { pass: false, detail: JSON.stringify({ events: padEvents, result, elapsed }) };
  });
  await check('surface inspect: canvas mapping, colors, components and scan are measured', async () => {
    const info = T.surfaceInspect({ selector: '#pad' });
    const colors = T.surfaceInspect({ selector: '#pad', operation: 'colors' });
    const components = T.surfaceInspect({ selector: '#pad', operation: 'components', color: [51, 102, 204], tolerance: 0, min_area: 20 });
    const inferred = T.surfaceInspect({ selector: '#pad', color: [51, 102, 204], tolerance: 0, min_area: 20 });
    const scan = T.surfaceInspect({ selector: '#pad', operation: 'scan', color: [51, 102, 204], tolerance: 0 });
    return info.kind === 'canvas' && info.intrinsic.w === 640 && Array.isArray(info.colors) && info.colors.length >= 1 &&
      colors.colors[0].rgb.join(',') === '255,255,255' && components.count === 2 && inferred.count === 2 &&
      components.shape_counts?.square === 2 && components.components[0].css?.x > 0 &&
      scan.columns.length === 2 && scan.rows.length === 2 ? true :
      { pass: false, detail: JSON.stringify({ info, colors, components, scan }) };
  });
  await check('surface inspect: invalid regions fail without changing the canvas', async () => {
    const before = T.surfaceInspect({ selector: '#pad', operation: 'components', color: [51, 102, 204], tolerance: 0 }).count;
    const arrOk = T.surfaceInspect({ selector: '#pad', operation: 'colors', region: [0, 0, 100, 100] }).colors.length >= 1;
    try { T.surfaceInspect({ selector: '#pad', operation: 'colors', region: { x: 630, y: 0, w: 20, h: 20 } }); return { pass: false, detail: 'no error' }; }
    catch (e) { return arrOk && T.surfaceInspect({ selector: '#pad', operation: 'components', color: [51, 102, 204], tolerance: 0 }).count === before ? has(e.message, 'must fit') : { pass: false, detail: 'canvas changed' }; }
  });
  await check('canvas: adaptive paint settle is bounded and explicit delay is honored', async () => {
    let started = performance.now();
    await T.paintSettle();
    const adaptive = performance.now() - started;
    started = performance.now();
    await T.paintSettle(30);
    const explicit = performance.now() - started;
    return adaptive < 500 && explicit >= 25 && explicit < 300 || { pass: false, detail: JSON.stringify({ adaptive, explicit }) };
  });
  await check('SVG: a connector drag says the new line joins its ends, not a false movement failure', async () => {
    $('#vectorPad').scrollIntoView({ block: 'center' });
    const a = $('#vectorStart').getBoundingClientRect(), b = $('#vectorEnd').getBoundingClientRect();
    const before = a.x;
    const r = await T.drag({ x: a.x + a.width / 2, y: a.y + a.height / 2, to_x: b.x + b.width / 2, to_y: b.y + b.height / 2, report: true });
    return r.surface === true && $('#vectorEdges').children.length === 1 && $('#vectorStart').getBoundingClientRect().x === before ?
      has(r.text, '(a new line now joins the two)') : { pass: false, detail: JSON.stringify(r) };
  });
  await check('surface inspect: SVG labels, shapes and connector paths are structured with CSS centers', async () => {
    const info = T.surfaceInspect({ selector: '#vectorPad' });
    return info.kind === 'svg' && info.name === 'Flowchart test' && info.shapes.length === 3 && info.shapes[0].css?.cx > 0 && info.paths.length === 1 && info.paths[0].d === 'M60,80 L240,80' ? true : { pass: false, detail: JSON.stringify(info) };
  });
  await check('snapshot: draggable items and visual surfaces get refs immediately', async () => {
    const s = await T.snapshot({ mode: 'all', maxChars: 60000 });
    // The canvas line may carry a name before its size: canvas "…" (640×360).
    return /\] canvas\b[^\n]*\(\d+×\d+\)/.test(s) ? has(s, 'li "One" draggable', 'svg "Flowchart test"') : { pass: false, detail: `no canvas line in:\n${s.slice(0, 1500)}` };
  });
  await check('drag paths: all endpoints validate before input and a burst shares one settle', async () => {
    const a = $('#vectorStart').getBoundingClientRect(), b = $('#vectorEnd').getBoundingClientRect();
    const valid = { x: a.x + a.width / 2, y: a.y + a.height / 2, to_x: b.x + b.width / 2, to_y: b.y + b.height / 2 };
    try { await T.dragBurst({ paths: [valid, { x: 1, y: 1, to_x: 2, to_y: 2 }] }); return { pass: false, detail: 'invalid burst ran' }; }
    catch (e) { if ($('#vectorEdges').children.length !== 1) return { pass: false, detail: 'input fired before validation' }; }
    const r = await T.dragBurst({ paths: [valid], settle_ms: 30 });
    return $('#vectorEdges').children.length === 2 && r.texts.length === 1 && r.settleMs >= 25 ? has(r.texts[0], 'Dragged') : { pass: false, detail: JSON.stringify(r) };
  });
  await check('canvas: unmoving surface gets a synthetic wheel fallback', async () => {
    const app = document.createElement('div'); app.setAttribute('role', 'application');
    const c = document.createElement('canvas'); c.width = 400; c.height = 300; c.style.cssText = 'position:fixed;left:0;top:0;z-index:100';
    app.appendChild(c); document.body.appendChild(app);
    let wheels = 0; c.addEventListener('wheel', () => wheels++);
    scrollTo(0, 0);
    const r = await T.scroll({ x: 100, y: 100, direction: 'up', amount: 40, wheelProbe: true, wheelFallback: true, settle_ms: 0 });
    app.remove();
    return r.wheel === 'synthetic' && wheels === 1 || { pass: false, detail: JSON.stringify({ r, wheels }) };
  });
  await check('scroll: shows what is on screen after', async () => {
    const r = await T.scroll({ direction: 'bottom' });
    scrollTo(0, 0);
    return has(r, 'On screen now', 'Footer fact');
  });
  // ── Which area a directional scroll moves ──
  // A box fixed across the viewport centre, so it is what a wheel there would hit.
  const midBox = (css, inner) => {
    const d = document.createElement('div');
    d.style.cssText = `position:fixed;left:0;top:30vh;width:100vw;height:40vh;z-index:120;background:#fff;${css}`;
    d.innerHTML = inner;
    document.body.appendChild(d);
    return d;
  };
  await check('scroll: down over a sideways carousel moves the page, not the carousel', async () => {
    scrollTo(0, 0);
    const row = midBox('overflow-x:auto;white-space:nowrap', '<span style="display:inline-block;width:150vw;height:30vh">A</span><span style="display:inline-block;width:150vw;height:30vh">B</span>');
    try {
      const r = await T.scroll({ direction: 'down' });
      return (scrollY > 0 && row.scrollLeft === 0 && /^Scrolled the page down/.test(r) && !r.split('\n')[0].includes('did not move')) || { pass: false, detail: `scrollY ${scrollY}, row ${row.scrollLeft}: ${r.split('\n')[0]}` };
    } finally { row.remove(); scrollTo(0, 0); }
  });
  await check('scroll: right over a sideways carousel moves the carousel', async () => {
    const row = midBox('overflow-x:auto;white-space:nowrap', '<span style="display:inline-block;width:150vw;height:30vh">A</span><span style="display:inline-block;width:150vw;height:30vh">B</span>');
    try {
      const r = await T.scroll({ direction: 'right' });
      return (row.scrollLeft > 0 && scrollY === 0 && r.split('\n')[0].includes('across')) || { pass: false, detail: `row ${row.scrollLeft}: ${r.split('\n')[0]}` };
    } finally { row.remove(); scrollTo(0, 0); }
  });
  await check('scroll: a pane with room scrolls itself; at its end the page moves on, as a wheel does', async () => {
    scrollTo(0, 0);
    const pane = midBox('overflow-y:auto', '<div id="paneBody" style="height:200vh">pane rows</div>');
    try {
      const a = await T.scroll({ direction: 'down' });
      if (!(pane.scrollTop > 0 && scrollY === 0)) return { pass: false, detail: `first: pane ${pane.scrollTop}, page ${scrollY}: ${a.split('\n')[0]}` };
      pane.scrollTop = pane.scrollHeight;
      const b = await T.scroll({ direction: 'down' });
      if (!(scrollY > 0)) return { pass: false, detail: `at its end: page ${scrollY}: ${b.split('\n')[0]}` };
      // Asked for by ref, the pane is the one scrolled, and its end is said plainly.
      const y = scrollY;
      const c = await T.scroll({ selector: '#paneBody', direction: 'down' });
      return (scrollY === y && /did not move/.test(c.split('\n')[0]) && !/^Scrolled the page/.test(c)) || { pass: false, detail: `by selector: page ${y} → ${scrollY}: ${c.split('\n')[0]}` };
    } finally { pane.remove(); scrollTo(0, 0); }
  });
  await check('scroll: a page whose body is the scroller scrolls, and the read says where it is', async () => {
    const h = document.documentElement, b = document.body;
    const was = [h.style.cssText, b.style.cssText];
    h.style.cssText += ';overflow:hidden;height:100%';
    b.style.cssText += ';overflow:auto;height:100%;margin:0';
    try {
      const r = await T.scroll({ direction: 'down' });
      if (!(b.scrollTop > 0) || !/^Scrolled the page down/.test(r)) return { pass: false, detail: `body ${b.scrollTop}: ${r.split('\n')[0]}` };
      const s = await T.snapshot({ mode: 'all', viewportOnly: true, maxChars: 2000 });
      return s.split('\n')[1].includes(`scroll ${Math.round(b.scrollTop)}/`) || { pass: false, detail: s.split('\n')[1] };
    } finally { b.scrollTop = 0; h.style.cssText = was[0]; b.style.cssText = was[1]; scrollTo(0, 0); }
  });
  await check('find: matches text blocks', () => has(T.find({ query: 'answer is 42' }), 'text "Footer fact'));
  await check('target: chevrons stripped for exact match and prose ignored for partial match', async () => {
    const more = await T.point({ target: 'More' });
    if (!more.desc.includes('button "More ▾"') || more.desc.includes('partial match')) return { pass: false, detail: more.desc };
    try { return { pass: false, detail: 'should not click prose: ' + (await T.point({ target: 'Preferences' })).desc }; }
    catch (e) { return has(e.message, 'Nothing visible is labeled'); }
  });
  await check('menu: an open menu lists its own items and the ones that open a submenu; "&" is "and"', async () => {
    await T.click({ target: 'More' });
    const extra = document.createElement('div');
    extra.innerHTML = '<div role="listbox"><div role="option">Arial</div></div><div role="menu"><div role="menuitem">Headers &amp; footers</div></div>';
    document.getElementById('moreMenu').before(extra);
    try {
      const subs = T.menuSubs().map((x) => x.name);
      let miss = ''; try { T.menuFind({ label: 'Table of contents', strict: true }); } catch (e) { miss = e.message; }
      const and = T.menuFind({ label: 'Headers and footers', strict: true });
      return subs.join() === 'Preferences' && miss.includes('Open menu has: Headers & footers | Preferences') && !miss.includes('Arial') && and.exact ? true : { pass: false, detail: JSON.stringify({ subs, miss, and }) };
    } finally { extra.remove(); document.getElementById('moreMenu').style.display = 'none'; }
  });
  await check('hover: dispatches mouseenter on ancestor wrappers to open nested submenus', async () => {
    await T.click({ target: 'More' });
    const r = await T.hover({ target: 'Preferences' });
    const ok = T.menuHas({ label: 'Notifications' }) && r.includes('Notifications');
    document.getElementById('moreMenu').style.display = 'none';
    document.getElementById('prefSub').style.display = 'none';
    return ok || { pass: false, detail: r };
  });
  await check('changes: identical re-rendered buttons do not spam New on screen or majorChange', async () => {
    const r = await T.click({ target: 'Day 2' });
    return (!r.includes('New on screen:') && !r.includes('Page context after major update') && r.includes('Picked Day 2')) || { pass: false, detail: r };
  });
  await check('scroll: interactive scrollable feed is tagged and scroll find locates virtualized rows', async () => {
    const s = await T.snapshot({ mode: 'all', maxChars: 60000 });
    if (!s.includes('Orders feed" (scrollable,')) return { pass: false, detail: 'missing scrollable tag' };
    const r = await T.scroll({ target: 'Orders feed', find: 'ORD-1095' });
    return has(r, 'Found "ORD-1095"', 'ORD-1095', 'button "Flag"');
  });
  await check('surface inspect: unfiltered components include by_color breakdown', () => {
    $('#pad').scrollIntoView({ block: 'center' });
    const r = T.surfaceInspect({ selector: '#pad', operation: 'components', min_area: 20 });
    return r.count >= 2 && Array.isArray(r.by_color) && r.by_color.length >= 1 && r.by_color[0].shapes?.square >= 2 ? true : { pass: false, detail: JSON.stringify(r) };
  });
  await check('surface inspect: touching shapes are flagged as compound (not star) and info preserves region', () => {
    // By id: "canvas:last-of-type" is the last canvas of any parent, and the fixture's own pad came first.
    const c = document.createElement('canvas'); c.id = 'touchTest'; c.width = 240; c.height = 160; c.style.cssText = 'position:fixed;left:0;top:0;z-index:99';
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1d1d22'; ctx.fillRect(0, 0, 240, 160);
    ctx.fillStyle = '#e5484d';
    // Two squares touching at one corner (figure-8 pinch, peaks=2).
    ctx.fillRect(40, 30, 44, 44);
    ctx.fillRect(82, 72, 44, 44);
    document.body.appendChild(c);
    const comp = T.surfaceInspect({ selector: '#touchTest', operation: 'components', min_area: 50 });
    const info = T.surfaceInspect({ selector: '#touchTest', operation: 'info', region: [35, 25, 100, 100] });
    c.remove();
    return comp.shape_counts?.compound === 1 && !comp.shape_counts?.star && /compound/.test(comp.note || '') &&
      info.region?.x === 35 && info.region?.w === 100 ? true : { pass: false, detail: JSON.stringify({ comp, info }) };
  });
  await check('elementRect: returns visible CSS box for area screenshot cropping', () => {
    const r = T.elementRect({ selector: '#pad' });
    return r.w > 100 && r.h > 100 && Number.isFinite(r.x) && Number.isFinite(r.y) ? true : { pass: false, detail: JSON.stringify(r) };
  });
  await check('drag: missing start point gives actionable error with visible surface hint', () => {
    $('#pad').scrollIntoView({ block: 'center' });
    try { T.dragPoints({ dx: 0, dy: -100 }); return { pass: false, detail: 'no error' }; }
    catch (e) { return has(e.message, 'drag requires a start point', 'canvas'); }
  });

  await check('settle: a spinner that never stops animating no longer holds every action to the cap', async () => {
    const s = document.createElement('div');
    s.style.cssText = 'position:fixed;top:0;left:0;width:20px;height:20px;z-index:99;background:#c00';
    document.body.appendChild(s);
    const tick = setInterval(() => s.classList.toggle('on'), 16);
    try {
      await sleep(50);
      const t0 = performance.now();
      await T.quiet(80, 700);
      const ms = performance.now() - t0;
      return ms < 480 || { pass: false, detail: `settle took ${Math.round(ms)}ms (the cap is 700)` };
    } finally { clearInterval(tick); s.remove(); }
  });
  // The two checks below need the page to still be animating when the grace
  // period ends (on a still page the settle is over in 80 ms, long before the
  // change, and there is nothing to test): the same spinner as above runs
  // through them. The change lands 290 ms in, between the end of the grace
  // period (250) and the moment the filtered settle would otherwise end (330).
  const animating = () => {
    const sp = document.createElement('div');
    sp.style.cssText = 'position:fixed;bottom:0;left:0;width:20px;height:20px;z-index:99;background:#c00';
    document.body.appendChild(sp);
    const tick = setInterval(() => sp.classList.toggle('on'), 16);
    return () => { clearInterval(tick); sp.remove(); };
  };
  await check('settle: a dialog that appears by a style change after the grace period is still waited for', async () => {
    const d = document.createElement('div');
    d.style.cssText = 'display:none;position:fixed;top:0;left:0;width:200px;height:100px;z-index:99;background:#00c';
    d.textContent = 'Late dialog';
    document.body.appendChild(d);
    const stop = animating();
    setTimeout(() => { d.style.display = 'block'; }, 290);
    try {
      const t0 = performance.now();
      await T.quiet(80, 700);
      const ms = performance.now() - t0;
      return ms >= 360 || { pass: false, detail: `settle returned after ${Math.round(ms)}ms, before the dialog showed` };
    } finally { stop(); d.remove(); }
  });
  await check('settle: a connector (a text-less SVG path) added after the grace period is still waited for', async () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '300'); svg.setAttribute('height', '100');
    svg.style.cssText = 'position:fixed;top:0;left:0;z-index:99;background:#fff';
    svg.innerHTML = '<circle cx="40" cy="50" r="12" fill="#333"/><circle cx="260" cy="50" r="12" fill="#333"/>';
    document.body.appendChild(svg);
    const stop = animating();
    setTimeout(() => svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path')).setAttribute('d', 'M52 50 L248 50'), 290);
    try {
      const t0 = performance.now();
      await T.quiet(80, 700);
      const ms = performance.now() - t0;
      return ms >= 360 || { pass: false, detail: `settle returned after ${Math.round(ms)}ms, before the connector was drawn` };
    } finally { stop(); svg.remove(); }
  });
  await check('get_text query: a match deep inside one long paragraph is not clipped away', () => {
    const p = document.createElement('p');
    p.id = 'greptest';
    p.textContent = 'Filler sentence number one. '.repeat(20) + 'The secret word is zanzibar here. ' + 'Tail sentence. '.repeat(20);
    document.body.appendChild(p);
    try { return has(T.text({ query: 'zanzibar', selector: '#greptest' }), '» The secret word is zanzibar here.'); }
    finally { p.remove(); }
  });
  await check('refs: a re-rendered control is found again by its row, follows it through a reorder, and is stale once the row is gone', async () => {
    const box = document.createElement('ul');
    box.style.cssText = 'position:fixed;top:60px;left:40px;z-index:99;background:#fff;margin:0;padding:0;list-style:none';
    box.innerHTML = '<li>Alpha row <button>Rm</button></li><li>Beta row <button>Rm</button></li>';
    document.body.appendChild(box);
    const rerender = () => [...box.querySelectorAll('button')].forEach((b) => b.replaceWith(b.cloneNode(true)));
    try {
      const s = await T.snapshot({ mode: 'all', viewportOnly: true, maxChars: 20000 });
      const ref = /\[(e\d+)\] button "Rm"/.exec(s)[1];
      rerender();
      const p = await T.point({ ref });
      if (document.elementFromPoint(p.x, p.y) !== box.querySelector('button')) return { pass: false, detail: `not found at its spot: ${p.desc}` };
      // Alpha is the second row now: the ref means Alpha's button, not whatever sits where it was.
      box.prepend(box.children[1]);
      rerender();
      const q = await T.point({ ref });
      if (document.elementFromPoint(q.x, q.y) !== box.children[1].querySelector('button')) return { pass: false, detail: `after a reorder the ref did not follow its row: ${q.desc}` };
      box.children[1].remove();
      rerender();
      try { await T.point({ ref }); return { pass: false, detail: 'the ref resolved to another row\'s button once its own row was gone' }; }
      catch (e) { return has(e.message, 'stale'); }
    } finally { T.changes(); box.remove(); }
  });

  await check('table: tableRead and tableWrite address cells by header/row name and verify readback', async () => {
    const wrap = document.createElement('div');
    wrap.innerHTML = `<table id="editGrid" aria-label="Inventory">
      <thead><tr><th>Item</th><th>Qty</th><th>Status</th><th>Active</th></tr></thead>
      <tbody>
        <tr><th>Apples</th><td><input type="text" value="3"></td><td><select><option value="in">In Stock</option><option value="out">Out</option></select></td><td><input type="checkbox"></td></tr>
        <tr><th>Pears</th><td><input type="text" value="1"></td><td><select><option value="in">In Stock</option><option value="out">Out</option></select></td><td><input type="checkbox" checked></td></tr>
      </tbody></table>`;
    document.body.appendChild(wrap);
    try {
      const read = T.tableRead({});
      if (!read.includes('Inventory') || !read.includes('Apples') || !read.includes('[textbox]')) {
        return { pass: false, detail: read };
      }
      const idx = (read.match(/Table (\d+) \("Inventory"\)/) || [])[1];
      const w = await T.tableWrite({
        table: +idx,
        edits: [
          { row: 'Apples', column: 'Qty', value: '12' },
          { row: 'Apples', column: 'Status', value: 'Out' },
          { row: 'Apples', column: 'Active', value: 'true' },
        ],
      });
      const tr = wrap.querySelector('tbody tr');
      const ok = tr.querySelector('input[type=text]').value === '12'
        && tr.querySelector('select').value === 'out'
        && tr.querySelector('input[type=checkbox]').checked === true;
      if (!ok) return { pass: false, detail: 'DOM did not update: ' + w };
      // Read-only cell refuses before mutating.
      try {
        await T.tableWrite({ table: +idx, edits: [{ row: 'Apples', column: 'Item', value: 'Bananas' }] });
        return { pass: false, detail: 'allowed writing read-only cell' };
      } catch (e) {
        return has(e.message, 'read-only', 'Nothing was changed');
      }
    } finally { wrap.remove(); }
  });

  await check('upload: finds hidden file inputs, reports ambiguity indexes, and attaches synthetically', () => {
    const wrap = document.createElement('div');
    wrap.innerHTML = '<label>Resume <input type="file" accept=".pdf" style="display:none"></label><label>Cover <input type="file"></label>';
    document.body.appendChild(wrap);
    try {
      let ambig = '';
      try { T.findFileInput({}); } catch (e) { ambig = e.message; }
      if (!ambig.includes('Ambiguous file input') || !ambig.includes('1.')) return { pass: false, detail: ambig };
      const found = T.findFileInput({ target: 'Resume' });
      if (!found.hidden || found.accept !== '.pdf') return { pass: false, detail: JSON.stringify(found) };
      const res = T.assignFileInputSynthetic({ token: found.token, name: 'cv.txt', content: 'Hello CV', mimeType: 'text/plain' });
      return (res.files?.[0]?.name === 'cv.txt' && res.files?.[0]?.size === 8) || { pass: false, detail: JSON.stringify(res) };
    } finally { wrap.remove(); }
  });

  await check('clipboard: copies element text and canvas PNG, and dispatches synthetic image paste', async () => {
    const wrap = document.createElement('div');
    wrap.innerHTML = '<p id="cpSrc">Exact snippet 42</p><canvas id="cpCan" width="16" height="16"></canvas><div id="cpDst" contenteditable="true"></div>';
    document.body.appendChild(wrap);
    try {
      const t = T.clipboardCopy({ selector: '#cpSrc' });
      if (t.kind !== 'text' || t.text !== 'Exact snippet 42') return { pass: false, detail: JSON.stringify(t) };
      const can = wrap.querySelector('#cpCan');
      can.getContext('2d').fillRect(0, 0, 8, 8);
      const im = T.clipboardCopy({ selector: '#cpCan' });
      if (im.kind !== 'image' || !im.dataUrl.startsWith('data:image/png;base64,')) return { pass: false, detail: JSON.stringify(im) };
      let gotMime = '';
      wrap.querySelector('#cpDst').addEventListener('paste', (e) => {
        e.preventDefault();
        gotMime = e.clipboardData?.files?.[0]?.type || '';
      });
      await T.pasteImage({ selector: '#cpDst', dataUrl: im.dataUrl });
      return gotMime === 'image/png' || { pass: false, detail: 'gotMime=' + gotMime };
    } finally { wrap.remove(); }
  });

  await check('menu: strips trailing shortcuts and badges and reads data-tooltip', () => {
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.style.cssText = 'position:fixed;top:40px;left:40px;z-index:99;background:#fff;padding:8px';
    menu.innerHTML = '<div role="menuitem">Command Palette ⌘K</div><div role="menuitem">Smart Export New</div><button data-tooltip="Pin sidebar"></button>';
    document.body.appendChild(menu);
    try {
      const a = T.menuFind({ label: 'Command Palette', strict: true });
      const b = T.menuFind({ label: 'Smart Export', strict: true });
      const c = T.menuFind({ label: 'Pin sidebar', strict: true });
      return (a.exact && b.exact && c.exact) || { pass: false, detail: JSON.stringify([a, b, c]) };
    } finally { menu.remove(); }
  });

  await check('find: occurrence picks Nth match and reveal scrolls into view', () => {
    const wrap = document.createElement('div');
    wrap.innerHTML = '<button>DupAction</button><button style="margin-top:1600px">DupAction</button>';
    document.body.appendChild(wrap);
    try {
      const res = T.find({ query: 'DupAction', occurrence: 2, reveal: true });
      return has(res, 'match 2 of 2', 'scrolled into view');
    } finally { wrap.remove(); scrollTo(0, 0); }
  });

  await check('text & waitFor & fullPageSize: offset pagination, idle wait, and page size', async () => {
    const p = document.createElement('p');
    p.id = 'pgTest';
    p.textContent = '0123456789ABCDEFGHIJ';
    document.body.appendChild(p);
    try {
      const slice = T.text({ selector: '#pgTest', offset: 10, maxChars: 5 });
      if (!slice.includes('ABCDE') || !slice.includes('offset:15')) return { pass: false, detail: slice };
      const idle = await T.waitFor({ idle: true, timeout: 1000 });
      if (!idle.includes('idle')) return { pass: false, detail: idle };
      const sz = T.fullPageSize();
      return (sz.width > 0 && sz.height > 0 && T.expectText().includes('ABCDEFGHIJ')) || { pass: false, detail: JSON.stringify(sz) };
    } finally { p.remove(); }
  });

  await check('caretCheck: a swallowed Home/End is reported, a real or needless one is not', () => {
    const wrap = document.createElement('div');
    wrap.innerHTML = '<input id="caretIn" value="Cellular Biology"><textarea id="caretTa">first line\nsecond line</textarea><div id="caretCe" contenteditable>hello world</div>';
    document.body.appendChild(wrap);
    try {
      const inp = $('#caretIn'), ta = $('#caretTa'), ce = $('#caretCe');
      if (T.caretMark({ keys: 'Enter' }) !== false) return { pass: false, detail: 'Enter was marked' };
      // Swallowed: the page kept the caret mid-word.
      inp.focus(); inp.setSelectionRange(10, 10);
      if (!T.caretMark({ keys: 'Home' })) return { pass: false, detail: 'Home not marked' };
      const msg = T.caretCheck() || '';
      if (!msg.includes("Home didn't move the caret") || !msg.includes('after "Cellular B"')) return { pass: false, detail: msg };
      if (inp.selectionStart !== 10) return { pass: false, detail: `caret not put back: ${inp.selectionStart}` };
      // Moved by the browser: nothing to report.
      T.caretMark({ keys: 'Home' }); inp.setSelectionRange(0, 0);
      if (T.caretCheck()) return { pass: false, detail: 'reported a Home that worked' };
      // Already at the line start: Home has nowhere to go.
      T.caretMark({ keys: 'Home' });
      if (T.caretCheck()) return { pass: false, detail: 'reported Home at the line start' };
      // Textarea: Home mid-line reports, Home at line start does not.
      ta.focus(); ta.setSelectionRange(15, 15);
      T.caretMark({ keys: 'Home' });
      const msgTa = T.caretCheck() || '';
      if (!msgTa.includes("Home didn't move the caret") || ta.selectionStart !== 15) return { pass: false, detail: `textarea mid-line: ${msgTa} (pos ${ta.selectionStart})` };
      ta.setSelectionRange(11, 11);
      T.caretMark({ keys: 'Home' });
      if (T.caretCheck()) return { pass: false, detail: 'reported textarea Home at line start' };
      // Contenteditable, End swallowed.
      ce.focus(); getSelection().setBaseAndExtent(ce.firstChild, 5, ce.firstChild, 5);
      T.caretMark({ keys: 'End' });
      const msg2 = T.caretCheck() || '';
      if (!msg2.includes("End didn't move the caret") || !msg2.includes('after "hello"')) return { pass: false, detail: msg2 };
      return getSelection().anchorOffset === 5 || { pass: false, detail: `caret not put back: ${getSelection().anchorOffset}` };
    } finally { wrap.remove(); }
  });

  await sleep(0);
  return out.sort((a, b) => a.pass - b.pass);
};
