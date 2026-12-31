// Page checks for results that used to send the model back for another look
// (content.js against forensics.html): what a drag drew in an SVG drawing, the
// legend of a labelled capture, and the rectangle a surface capture is cropped to.
// Open forensics.html and run `await runForensicsChecks()`, or
// node scripts/run-browser-checks.mjs --only forensics
window.runForensicsChecks = async () => {
  const T = window.__tuff;
  const out = [];
  const check = async (name, fn) => {
    try {
      const r = await fn();
      out.push({ name, pass: r === true || r?.pass === true, detail: r === true ? '' : r?.detail ?? String(r) });
    } catch (e) { out.push({ name, pass: false, detail: 'threw: ' + e.message }); }
  };
  const has = (s, ...parts) => {
    const miss = parts.filter((p) => !String(s).includes(p));
    return miss.length ? { pass: false, detail: `missing ${JSON.stringify(miss)} in:\n${String(s).slice(0, 800)}` } : true;
  };
  const lacks = (s, ...parts) => {
    const hit = parts.filter((p) => String(s).includes(p));
    return hit.length ? { pass: false, detail: `should not say ${JSON.stringify(hit)}:\n${String(s).slice(0, 800)}` } : true;
  };
  const $ = (s) => document.querySelector(s);
  const drag = (t) => T.drag({ report: true, ...t });
  scrollTo(0, 0);

  await check('drawing: a link the page commits after the mouse-up is waited for and said to join the two', async () => {
    const t0 = performance.now();
    const r = await drag({ target: 'Alpha port', to_target: 'Beta' });
    const took = performance.now() - t0;
    if (window.links.length !== 1) return { pass: false, detail: `links: ${JSON.stringify(window.links)} — ${r.text}` };
    if (took > 1500) return { pass: false, detail: `took ${Math.round(took)} ms` };
    return r.surface === true ? has(r.text, 'Dragged', '"Alpha port"', '"Beta"', '(a new line now joins the two)') : { pass: false, detail: JSON.stringify(r) };
  });
  await check('drawing: links drawn again from state are not counted as new lines', async () => {
    // The pad removes every path and adds them again; only the second link is new.
    const r = await drag({ target: 'Beta port', to_target: 'Gamma' });
    if (window.links.length !== 2) return { pass: false, detail: `links: ${JSON.stringify(window.links)} — ${r.text}` };
    const ok = has(r.text, '(a new line now joins the two)');
    return ok === true ? lacks(r.text, 'gained', 'lost') : ok;
  });
  await check('drawing: a line is said to join two shapes that were drawn anew with it', async () => {
    const pad = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const draw = (line) => { pad.innerHTML = '<circle id="reA" cx="30" cy="40" r="8"><title>Re out</title></circle><g id="reB"><title>Re box</title><rect x="200" y="10" width="120" height="60"/></g>' + (line || ''); };
    pad.setAttribute('width', 400); pad.setAttribute('height', 100);
    pad.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#fff';
    draw(); document.body.append(pad);
    // Ends on the box's edge, far from the middle where the drag drops.
    const up = () => setTimeout(() => draw('<path d="M30 40 L200 40" stroke="red"/>'), 60);
    addEventListener('pointerup', up, { once: true });
    try {
      const mid = (q) => { const b = pad.querySelector(q).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; };
      const [x, y] = mid('#reA'), [to_x, to_y] = mid('#reB rect');
      return has((await drag({ x, y, to_x, to_y })).text, '(a new line now joins the two)');
    }
    finally { removeEventListener('pointerup', up); pad.remove(); }
  });
  await check('drawing: parts that are buttons, joined a beat after the drop, are not said to have stayed put', async () => {
    const pad = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    pad.innerHTML = '<circle role="button" aria-label="Late out" cx="30" cy="40" r="8"/><g role="button" aria-label="Late box"><rect x="200" y="10" width="120" height="60"/></g>';
    pad.setAttribute('width', 400); pad.setAttribute('height', 100);
    pad.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#fff';
    document.body.append(pad);
    const up = () => setTimeout(() => pad.insertAdjacentHTML('beforeend', '<path d="M30 40 L200 40" stroke="red"/>'), 250);
    addEventListener('pointerup', up, { once: true });
    try { return has((await drag({ target: 'Late out', to_target: 'Late box' })).text, '(a new line now joins the two)'); }
    finally { removeEventListener('pointerup', up); pad.remove(); }
  });
  await check('drawing: a port drag that connects nothing says the drawing did not change', async () => {
    const before = window.links.length;
    const p = $('#wirePad').getBoundingClientRect();
    const r = await drag({ target: 'Alpha port', to_x: p.left + 210, to_y: p.top + 20 });
    return window.links.length === before ? has(r.text, '(nothing in the drawing changed)') : { pass: false, detail: 'a link was made' };
  });
  await check('drawing: a line that is there but ends elsewhere is counted, not said to join', async () => {
    // The page draws a stray line nowhere near the drop.
    const stray = () => setTimeout(() => {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', 'M300 200 L400 210'); p.setAttribute('class', 'link stray'); $('#wirePad').appendChild(p);
    }, 60);
    addEventListener('pointerup', stray, { once: true });
    const p = $('#wirePad').getBoundingClientRect();
    try {
      const r = await drag({ target: 'Alpha port', to_x: p.left + 210, to_y: p.top + 20 });
      const ok = has(r.text, '(the drawing gained 1 line)');
      return ok === true ? lacks(r.text, 'joins') : ok;
    } finally { removeEventListener('pointerup', stray); document.querySelectorAll('.stray').forEach((e) => e.remove()); }
  });
  await check('drawing: a drag that moves its own start is not waited on and claims nothing', async () => {
    const t0 = performance.now();
    const r = await drag({ target: 'Loose knob', dx: 60, dy: -20 });
    const took = performance.now() - t0;
    const ok = lacks(r.text, 'line', 'drawing');
    return ok === true ? took < 1200 || { pass: false, detail: `took ${Math.round(took)} ms` } : ok;
  });
  await check('drawing: a pan (only a transform changes) is not waited on and claims nothing', async () => {
    const pad = $('#panPad');
    pad.scrollIntoView({ block: 'center' });
    const t0 = performance.now();
    let r;
    try { r = await drag({ target: 'Map tile', dx: 40, dy: 10 }); } finally { scrollTo(0, 0); }
    const took = performance.now() - t0;
    if (!/translate\(/.test($('#panLayer').getAttribute('transform') || '')) return { pass: false, detail: 'the pad did not pan' };
    const ok = lacks(r.text, 'line', 'drawing');
    // The whole drag is 12 moves a frame apart; a 400 ms wait for a line would show.
    return ok === true ? took < 1200 || { pass: false, detail: `took ${Math.round(took)} ms` } : ok;
  });

  await check('legend: a curved link is tagged though another node sits on the middle of its box', async () => {
    const hit = $('#links .hit');
    const b = hit.getBoundingClientRect();
    const mid = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    if (!mid?.closest('.node')) return { pass: false, detail: `fixture: the box centre should be on the Delta node, got ${mid?.tagName}` };
    const prep = await T.capturePrep({ labels: true });
    T.captureDone();
    const n = (prep.legend.match(/path "Remove link"/g) || []).length;
    return n === window.links.length || { pass: false, detail: `${n} of ${window.links.length} links in the legend:\n${prep.legend}` };
  });

  await check('surface: the capture rectangle is the surface as it sits in the viewport', async () => {
    $('#smallChart').scrollIntoView({ block: 'center' });
    try {
      const s = await T.surfaceAppeared();
      const big = [...document.querySelectorAll('canvas, svg')].map((e) => e.getBoundingClientRect()).filter((r) => r.bottom > 0 && r.top < innerHeight).sort((a, b) => b.width * b.height - a.width * a.height)[0];
      const near = (a, b) => Math.abs(a - b) <= 1.5;
      return s && s.rect && near(s.rect.w, Math.min(big.right, innerWidth) - Math.max(big.left, 0)) && near(s.rect.x, Math.max(big.left, 0)) && s.viewport.w === innerWidth && s.viewport.h === innerHeight
        ? true : { pass: false, detail: JSON.stringify({ s, big: big && { x: big.left, y: big.top, w: big.width, h: big.height } }) };
    } finally { scrollTo(0, 0); }
  });

  await check('surface: a drawing that is still sliding in is measured where it comes to rest', async () => {
    const pane = document.createElement('div');
    pane.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#fff';
    pane.innerHTML = '<canvas width="600" height="330"></canvas><i style="position:absolute;width:9px;height:9px"></i>';
    document.body.append(pane);
    const spin = pane.querySelector('i').animate([{ rotate: '0deg' }, { rotate: '360deg' }], { duration: 500, iterations: Infinity });
    const zoom = pane.animate([{ transform: 'translateY(40px) scale(.9)' }, { transform: 'none' }], { duration: 340 });
    try {
      const s = await T.surfaceAppeared();
      const b = pane.querySelector('canvas').getBoundingClientRect();
      if (zoom.playState !== 'finished' || Math.abs(s.rect.w - b.width) > 0.1 || Math.abs(s.rect.y - b.y) > 0.1) return { pass: false, detail: JSON.stringify([zoom.playState, s, b]) };
      // Neither an endless effect nor one with long to go is waited for.
      const slow = pane.animate([{ opacity: 0.9 }, { opacity: 1 }], { duration: 9000 }), pan = pane.animate([{ opacity: 0.9 }, { opacity: 1 }], { duration: 400, iterations: Infinity });
      const t0 = performance.now();
      await T.surfaceAppeared();
      const took = performance.now() - t0;
      slow.cancel(); pan.cancel();
      return took < 250 || { pass: false, detail: `took ${Math.round(took)} ms` };
    } finally { spin.cancel(); pane.remove(); }
  });

  await check('stroke: via is drawn as one stroke through every bend, in order', async () => {
    const c = document.createElement('canvas');
    c.width = 500; c.height = 300; c.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#fff';
    document.body.append(c);
    const seen = [], log = (e) => seen.push([e.type, Math.round(e.clientX), Math.round(e.clientY)]);
    for (const t of ['pointerdown', 'pointermove', 'pointerup']) c.addEventListener(t, log);
    try {
      const paths = [{ x: 50, y: 60, via: [{ x: 200, y: 220 }, { x: 350, y: 60 }], to_x: 460, to_y: 230 }];
      await T.dragBurst({ paths });
      const kinds = seen.filter((e) => e[0] !== 'pointermove').map(String);
      const at = [[200, 220], [350, 60], [460, 230]].map(([x, y]) => seen.findIndex((e) => e[0] === 'pointermove' && Math.abs(e[1] - x) < 2 && Math.abs(e[2] - y) < 2));
      return (kinds.length === 2 && at[0] > 0 && at[1] > at[0] && at[2] > at[1]) || { pass: false, detail: JSON.stringify({ kinds, at, seen }) };
    } finally { c.remove(); }
  });

  return out.sort((a, b) => a.pass - b.pass);
};
