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

  await check('target: label with near picks the right row', () => {
    const p = T.point({ target: 'Delete', near: 'Bob' });
    const el = document.elementFromPoint(p.x, p.y);
    return el?.dataset.row === 'bob' || { pass: false, detail: p.desc };
  });
  await check('target: ambiguous label says so', () => has(T.point({ target: 'Delete' }).desc, '3 matches'));
  await check('target: nth picks in page order', () => {
    const p = T.point({ target: 'Delete', nth: 3 });
    return document.elementFromPoint(p.x, p.y)?.dataset.row === 'carol' || { pass: false, detail: p.desc };
  });
  await check('target: a label passed as ref still works', () => has(T.point({ ref: 'Load results' }).desc, 'button "Load results"'));
  await check('target: unknown label suggests close matches', () => {
    try { T.point({ target: 'Load resuls now' }); return { pass: false, detail: 'no error' }; }
    catch (e) { return has(e.message, 'Nothing visible is labeled'); }
  });

  await check('target: several partial matches are refused', () => {
    try { return { pass: false, detail: T.point({ target: 'Save' }).desc }; }
    catch (e) { return has(e.message, 'Nothing is labeled exactly "Save"', 'Save draft'); }
  });
  await check('target: a risky partial match is not clicked', () => {
    try { return { pass: false, detail: T.point({ target: 'Position' }).desc }; }
    catch (e) { return has(e.message, 'Lock position and appearance', 'not clicked'); }
  });
  await check('target: a lone safe partial match says what it used', () => has(T.point({ target: 'Red T-shirt' }).desc, 'used partial match'));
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
    return $('#repeatCount').textContent === '4' ? has(r, '4 times') : { pass: false, detail: r.text };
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
  await check('click: partly covered button gets an uncovered spot', () => {
    $('#half').style.bottom = '50px';
    const p = T.point({ target: 'Half covered' });
    return (!p.covered && document.elementFromPoint(p.x, p.y) === $('#half')) || { pass: false, detail: JSON.stringify(p) };
  });
  await check('click: fully covered button is flagged', () => {
    const p = T.point({ target: 'Fully covered' });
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
  await check('target: the label beats a container that mentions it', () => has(T.point({ target: 'Arrival' }).desc, 'textbox "Arrival"'));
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
    const ref = (name) => T.point({ target: name }).desc.match(/^\[(e\d+)\]/)?.[1];
    const plan = T.reorderPlan({ order: [ref('Alpha'), ref('Beta'), ref('Gamma')] });
    if (plan.operations.length !== 1) return { pass: false, detail: JSON.stringify(plan) };
    await T.drag(plan.operations[0]);
    const order = [...document.querySelectorAll('#sortable li')].map((l) => l.textContent).join(',');
    return order === 'Alpha,Beta,Gamma' ? has(T.reorderStatus(ref('Alpha')), 'Alpha', 'Beta', 'Gamma') : { pass: false, detail: order };
  });
  await check('reorder: incomplete lists are refused before input', async () => {
    const ref = (name) => T.point({ target: name }).desc.match(/^\[(e\d+)\]/)?.[1];
    const before = [...document.querySelectorAll('#sortable li')].map((l) => l.textContent).join(',');
    try { T.reorderPlan({ order: [ref('Alpha'), ref('Beta')] }); return { pass: false, detail: 'no error' }; }
    catch (e) { return [...document.querySelectorAll('#sortable li')].map((l) => l.textContent).join(',') === before ? has(e.message, 'every visible direct child') : { pass: false, detail: 'list changed' }; }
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
  await check('headingWait: a quiet page returns at once with nothing', async () => {
    T.begin(); T.changes();
    const t0 = performance.now();
    const s = await T.headingWait();
    return s === '' && performance.now() - t0 < 700 || { pass: false, detail: JSON.stringify({ s, ms: performance.now() - t0 }) };
  });
  await check('canvas: dominant application canvas selects initial visual context', async () => {
    $('#pad').scrollIntoView({ block: 'center' });
    const r = T.autoView();
    return r.visual === true || { pass: false, detail: JSON.stringify(r) };
  });
  await check('canvas: complete burst is validated before any input', async () => {
    const r = $('#pad').getBoundingClientRect();
    padEvents.length = 0;
    try { await T.clickBurst({ points: [{ x: r.left + 20, y: r.top + 20 }, { x: -1, y: 20 }] }); return { pass: false, detail: 'no error' }; }
    catch (e) { return padEvents.length === 0 ? has(e.message, 'outside', 'no input was sent') : { pass: false, detail: 'input fired before validation completed' }; }
  });
  await check('svg: ports named by <title> and nodes labelled by <text> get refs and resolve by label', async () => {
    const y0 = scrollY;
    $('#titledPad').scrollIntoView({ block: 'center' });
    try {
      const s = await T.snapshot({ mode: 'all', viewportOnly: true });
      const ok = has(s, '"Port A"', '"Enter email"');
      if (ok !== true) return ok;
      return has(T.point({ target: 'Port A' }).desc, 'Port A');
    } finally { scrollTo(0, y0); }
  });
  await check('svg: wiring a port adds a connector without moving it, and that counts as done', async () => {
    const y0 = scrollY, pad = $('#titledPad');
    pad.scrollIntoView({ block: 'center' });
    const wire = () => pad.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path')).setAttribute('d', 'M220 30 L65 30');
    pad.addEventListener('mouseup', wire, { once: true });
    try {
      const r = await T.drag({ target: 'Port A', to_target: 'Enter email' });
      return has(String(r?.text ?? r), 'connector line');
    } finally { pad.removeEventListener('mouseup', wire); pad.querySelectorAll('path').forEach((p) => p.remove()); scrollTo(0, y0); }
  });
  await check('drag: an offset that leaves the viewport is refused before input', async () => {
    const y0 = scrollY;
    try { await T.drag({ target: 'Port A', dx: -50000, dy: 0 }); return { pass: false, detail: 'no error' }; }
    catch (e) { return has(e.message, 'outside', 'no input was sent'); }
    finally { scrollTo(0, y0); }
  });
  await check('canvas: x/y outside the named surface ref is refused before input', async () => {
    const r = $('#pad').getBoundingClientRect();
    padEvents.length = 0;
    try { T.point({ selector: '#pad', x: Math.max(0, r.left - 40), y: Math.max(0, r.top - 40) }); return { pass: false, detail: 'no error' }; }
    catch (e) { return padEvents.length === 0 ? has(e.message, 'outside', 'no input was sent') : { pass: false, detail: 'input fired' }; }
  });
  await check('canvas: riskOf with x/y on a surface ref looks under the point', async () => {
    const r = $('#pad').getBoundingClientRect();
    return T.riskOf({ selector: '#pad', x: r.left + 20, y: r.top + 20 }) === null && T.riskOf({ x: r.left + 20, y: r.top + 20 }) === null;
  });
  await check('canvas: one pointer sequence per burst point and one aggregate settle', async () => {
    const r = $('#pad').getBoundingClientRect();
    padEvents.length = 0;
    const started = performance.now();
    const result = await T.clickBurst({ points: [{ x: r.left + 30, y: r.top + 30 }, { x: r.left + 70, y: r.top + 50 }], settle_ms: 35 });
    const elapsed = performance.now() - started;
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
  await check('SVG: a connector drag reports structural evidence, not a false movement failure', async () => {
    $('#vectorPad').scrollIntoView({ block: 'center' });
    const a = $('#vectorStart').getBoundingClientRect(), b = $('#vectorEnd').getBoundingClientRect();
    const before = a.x;
    const r = await T.drag({ x: a.x + a.width / 2, y: a.y + a.height / 2, to_x: b.x + b.width / 2, to_y: b.y + b.height / 2, report: true });
    return r.surface === true && $('#vectorEdges').children.length === 1 && $('#vectorStart').getBoundingClientRect().x === before ?
      has(r.text, 'SVG structure changed', '2→3 shapes', '0→1 paths') : { pass: false, detail: JSON.stringify(r) };
  });
  await check('surface inspect: SVG labels, shapes and connector paths are structured with CSS centers', async () => {
    const info = T.surfaceInspect({ selector: '#vectorPad' });
    return info.kind === 'svg' && info.name === 'Flowchart test' && info.shapes.length === 3 && info.shapes[0].css?.cx > 0 && info.paths.length === 1 && info.paths[0].d === 'M60,80 L240,80' ? true : { pass: false, detail: JSON.stringify(info) };
  });
  await check('snapshot: draggable items and visual surfaces get refs immediately', async () => {
    const s = await T.snapshot({ mode: 'all', maxChars: 60000 });
    return has(s, 'li "One" draggable', 'canvas (', 'svg "Flowchart test"');
  });
  await check('drag paths: all endpoints validate before input and a burst shares one settle', async () => {
    const a = $('#vectorStart').getBoundingClientRect(), b = $('#vectorEnd').getBoundingClientRect();
    const valid = { x: a.x + a.width / 2, y: a.y + a.height / 2, to_x: b.x + b.width / 2, to_y: b.y + b.height / 2 };
    try { await T.dragBurst({ paths: [valid, { x: 1, y: 1, to_x: 2, to_y: 2 }] }); return { pass: false, detail: 'invalid burst ran' }; }
    catch (e) { if ($('#vectorEdges').children.length !== 1) return { pass: false, detail: 'input fired before validation' }; }
    const r = await T.dragBurst({ paths: [valid], settle_ms: 30 });
    return $('#vectorEdges').children.length === 2 && r.texts.length === 1 && r.settleMs >= 25 ? true : { pass: false, detail: JSON.stringify(r) };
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
  await check('find: matches text blocks', () => has(T.find({ query: 'answer is 42' }), 'text "Footer fact'));
  await check('target: chevrons stripped for exact match and prose ignored for partial match', () => {
    const more = T.point({ target: 'More' });
    if (!more.desc.includes('button "More ▾"') || more.desc.includes('partial match')) return { pass: false, detail: more.desc };
    try { return { pass: false, detail: 'should not click prose: ' + T.point({ target: 'Preferences' }).desc }; }
    catch (e) { return has(e.message, 'Nothing visible is labeled'); }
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
    const r = T.surfaceInspect({ selector: '#pad', operation: 'components', min_area: 20 });
    return r.count >= 2 && Array.isArray(r.by_color) && r.by_color.length >= 1 && r.by_color[0].shapes?.square >= 2 ? true : { pass: false, detail: JSON.stringify(r) };
  });
  await check('surface inspect: touching shapes are flagged as compound (not star) and info preserves region', () => {
    const c = document.createElement('canvas'); c.width = 240; c.height = 160; c.style.cssText = 'position:fixed;left:0;top:0;z-index:99';
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1d1d22'; ctx.fillRect(0, 0, 240, 160);
    ctx.fillStyle = '#e5484d';
    // Two squares touching at one corner (figure-8 pinch, peaks=2).
    ctx.fillRect(40, 30, 44, 44);
    ctx.fillRect(82, 72, 44, 44);
    document.body.appendChild(c);
    const comp = T.surfaceInspect({ selector: 'canvas:last-of-type', operation: 'components', min_area: 50 });
    const info = T.surfaceInspect({ selector: 'canvas:last-of-type', operation: 'info', region: [35, 25, 100, 100] });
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
  await check('settle: a dialog that appears by a style change after the grace period is still waited for', async () => {
    const d = document.createElement('div');
    d.style.cssText = 'display:none;position:fixed;top:0;left:0;width:200px;height:100px;z-index:99;background:#00c';
    d.textContent = 'Late dialog';
    document.body.appendChild(d);
    setTimeout(() => { d.style.display = 'block'; }, 320);
    try {
      const t0 = performance.now();
      await T.quiet(80, 700);
      const ms = performance.now() - t0;
      return ms >= 390 || { pass: false, detail: `settle returned after ${Math.round(ms)}ms, before the dialog showed` };
    } finally { d.remove(); }
  });
  await check('settle: a connector (a text-less SVG path) added after the grace period is still waited for', async () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '300'); svg.setAttribute('height', '100');
    svg.style.cssText = 'position:fixed;top:0;left:0;z-index:99;background:#fff';
    svg.innerHTML = '<circle cx="40" cy="50" r="12" fill="#333"/><circle cx="260" cy="50" r="12" fill="#333"/>';
    document.body.appendChild(svg);
    setTimeout(() => svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path')).setAttribute('d', 'M52 50 L248 50'), 320);
    try {
      const t0 = performance.now();
      await T.quiet(80, 700);
      const ms = performance.now() - t0;
      return ms >= 390 || { pass: false, detail: `settle returned after ${Math.round(ms)}ms, before the connector was drawn` };
    } finally { svg.remove(); }
  });
  await check('get_text query: a match deep inside one long paragraph is not clipped away', () => {
    const p = document.createElement('p');
    p.id = 'greptest';
    p.textContent = 'Filler sentence number one. '.repeat(20) + 'The secret word is zanzibar here. ' + 'Tail sentence. '.repeat(20);
    document.body.appendChild(p);
    try { return has(T.text({ query: 'zanzibar', selector: '#greptest' }), '» The secret word is zanzibar here.'); }
    finally { p.remove(); }
  });
  await check('refs: a re-rendered control is found again by its spot and row text, but not after a reorder', async () => {
    const box = document.createElement('ul');
    box.style.cssText = 'position:fixed;top:60px;left:40px;z-index:99;background:#fff;margin:0;padding:0;list-style:none';
    box.innerHTML = '<li>Alpha row <button>Rm</button></li><li>Beta row <button>Rm</button></li>';
    document.body.appendChild(box);
    const rerender = () => [...box.querySelectorAll('button')].forEach((b) => b.replaceWith(b.cloneNode(true)));
    try {
      const s = await T.snapshot({ mode: 'all', viewportOnly: true, maxChars: 20000 });
      const ref = /\[(e\d+)\] button "Rm"/.exec(s)[1];
      rerender();
      const p = T.point({ ref });
      if (document.elementFromPoint(p.x, p.y) !== box.querySelector('button')) return { pass: false, detail: `not found at its spot: ${p.desc}` };
      box.prepend(box.children[1]);
      rerender();
      try { T.point({ ref }); return { pass: false, detail: 'the ref resolved to another row\'s button after a reorder' }; }
      catch (e) { return has(e.message, 'stale'); }
    } finally { box.remove(); }
  });

  await sleep(0);
  return out.sort((a, b) => a.pass - b.pass);
};
