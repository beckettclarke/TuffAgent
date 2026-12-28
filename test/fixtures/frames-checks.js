// Assertions for the page runtime's side of cross-origin frames (content.js),
// against frames.html and the frames-child.html copies it embeds from another
// origin. These run in real frames, but in the page's own script world and with
// no trusted input: the panel's routing is covered by test/frames.test.mjs and
// the end-to-end run by e2e/replays/frame-form.mjs.
import { FRAME_LINE, matchFrames, frameBlock } from '../../src/tools/frames.js';

const pending = new Map();
let seq = 0;
addEventListener('message', (e) => {
  const d = e.data;
  if (d?.tuffTestReply && pending.has(d.tuffTestReply)) { const { res, rej } = pending.get(d.tuffTestReply); pending.delete(d.tuffTestReply); d.err ? rej(new Error(d.err)) : res(d.v); }
});
// A call into a child frame's runtime ("__eval" runs an expression there).
const ask = (frameEl, wait, m, a) => new Promise((res, rej) => {
  const id = ++seq;
  pending.set(id, { res, rej });
  setTimeout(() => { if (pending.delete(id)) rej(new Error(`no answer from ${frameEl.id} for ${m}`)); }, wait);
  frameEl.contentWindow.postMessage({ tuffTest: 1, id, m, a }, '*');
});
const callIn = (frameEl, m, ...a) => ask(frameEl, 8000, m, a);

window.runFrameChecks = async () => {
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
    return miss.length ? { pass: false, detail: `missing ${JSON.stringify(miss)} in:\n${String(s).slice(0, 1500)}` } : true;
  };
  const eq = (a, b) => (JSON.stringify(a) === JSON.stringify(b) ? true : { pass: false, detail: `${JSON.stringify(a)} is not ${JSON.stringify(b)}` });
  const near = (a, b, tol = 1) => (Math.abs(a - b) <= tol ? true : { pass: false, detail: `${a} is not within ${tol} of ${b}` });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const shadowFrame = $('#shadowHost').shadowRoot.querySelector('iframe');
  const host = new URL(window.OTHER).host;

  // Every child answers before anything is asked of it.
  const children = [$('#form'), $('#scaled'), $('#adslot'), $('#tiny'), $('#hidden'), $('#far'), shadowFrame];
  const up = new Set();
  for (let i = 0; i < 60 && up.size < children.length; i++) {
    for (const el of children) if (!up.has(el)) await ask(el, 300, 'framePrefix', []).then(() => up.add(el), () => {});
  }
  await check('fixture: all seven child frames answer from the other origin', () => (up.size === 7 && location.host !== host) || { pass: false, detail: `${up.size} of 7 on ${location.host} / ${host}` });
  scrollTo(0, 0);

  const snap = await T.snapshot({ mode: 'all', maxChars: 60000 });
  const lineOf = (el) => snap.split('\n').find((l) => l.startsWith(`[${T.frames().frames.find((f) => f.src.endsWith(`?${el}`))?.ref}]`)) || '';
  await check('snapshot: a cross-origin frame is one line naming its host', () => has(lineOf('form'), `frame (cross-origin ${host}: contents hidden; run_js frame:"${host}" or screenshot)`));
  await check('snapshot: the line is the one the panel looks for (host with a port)', () => {
    const m = [...snap.matchAll(FRAME_LINE)];
    return m.length === 4 && m.every((x) => x[3] === ` ${host}`) || { pass: false, detail: `${m.length} lines matched:\n${snap}` };
  });
  await check('snapshot: a frame labelled as an advertisement is listed, not read', () => has(snap, `frame (cross-origin ${host}: advertisement, not read)`));
  await check('snapshot: tiny and hidden frames are not listed', () => {
    const n = snap.split('\n').filter((l) => /\] frame \(cross-origin/.test(l)).length;
    return n === 5 || { pass: false, detail: `${n} frame lines:\n${snap}` };
  });
  await check('snapshot: a same-origin frame still reads inline', () => has(snap, 'button "Same-origin button"'));
  await check('snapshot: a frame far down the page is marked off screen', () => has(lineOf('far'), '·off'));

  const listed = T.frames().frames;
  const by = (q) => listed.find((f) => f.src.endsWith(`?${q}`));
  await check('frames(): the readable frames, with the advertisement, tiny and hidden ones left out', () => eq(listed.map((f) => f.src.split('?')[1]).sort(), ['far', 'form', 'scaled', 'shadow']));
  await check('frames(): the size is the frame\'s own viewport, inside border and padding', async () => {
    const info = await callIn($('#form'), 'frameInfo', {});
    return eq([by('form').w, by('form').h], [info.w, info.h]);
  });
  await check('frames(): the child number matches the one the frame finds for itself', async () => {
    for (const [id, el] of [['form', $('#form')], ['scaled', $('#scaled')], ['far', $('#far')]]) {
      const info = await callIn(el, 'frameInfo', {});
      if (info.index < 0 || by(id).path.length !== 1 || by(id).path[0] !== info.index) return { pass: false, detail: `${id}: path ${JSON.stringify(by(id).path)} vs index ${info.index}` };
    }
    return true;
  });
  await check('frames(): a frame in a shadow tree has no child number on the parent side', async () => {
    const info = await callIn(shadowFrame, 'frameInfo', {});
    const parentIndexes = new Set(listed.filter((f) => f.path.length === 1 && f.path[0] >= 0).map((f) => f.path[0]));
    // Blink gives -1 on both sides; Gecko gives the frame a child number on its own side
    // that does not collide with any document-tree frame's index.
    return (JSON.stringify(by('shadow').path) === '[-1]' && (info.index === -1 || !parentIndexes.has(info.index)))
      || { pass: false, detail: JSON.stringify({ path: by('shadow').path, index: info.index, parentIndexes: [...parentIndexes] }) };
  });
  await check('matchFrames: the real frames resolve, the shadow-tree one by its size', async () => {
    // Stand-in frame ids, with what each frame reports about itself.
    const els = { 11: $('#form'), 12: $('#scaled'), 13: $('#adslot'), 14: $('#tiny'), 16: shadowFrame, 17: $('#far') };
    const tree = [{ frameId: 0, parentFrameId: -1, url: location.href }], probe = [];
    for (const [fid, el] of Object.entries(els)) {
      const info = await callIn(el, 'frameInfo', {});
      tree.push({ frameId: +fid, parentFrameId: 0, url: info.url });
      probe.push({ frameId: +fid, result: [info.index, info.w, info.h] });
    }
    const got = [...matchFrames(listed, tree, probe)].map(([ref, fid]) => `${listed.find((f) => f.ref === ref).src.split('?')[1]}=${fid}`).sort();
    return eq(got, ['far=17', 'form=11', 'scaled=12', 'shadow=16']);
  });

  // ── Inside a frame: refs that carry the frame's name ──
  const form = $('#form');
  await check('frame: it takes the name it is given, once', async () => {
    const a = await callIn(form, 'frameInfo', { prefix: 'f1' });
    const b = await callIn(form, 'frameInfo', { prefix: 'f7' });
    return eq([a.prefix, b.prefix, await callIn(form, 'framePrefix')], ['f1', 'f1', 'f1']);
  });
  const inner = await callIn(form, 'snapshot', { mode: 'all' });
  await check('frame: its refs carry the name', () => {
    const refs = [...inner.matchAll(/\[((?:f\d+)?e\d+)\]/g)].map((m) => m[1]);
    return (refs.length >= 2 && refs.every((r) => /^f1e\d+$/.test(r)) && has(inner, 'textbox "Your name"', 'button "Save details"') === true) || { pass: false, detail: inner };
  });
  const saveRef = inner.match(/\[(f1e\d+)\] button "Save details"/)?.[1];
  await check('frame: a click by its ref lands in the frame', async () => {
    const r = await callIn(form, 'click', { ref: saveRef });
    return (await callIn(form, '__eval', 'document.getElementById("save").textContent')) === 'Saved' ? has(r, `Clicked [${saveRef}] button "Save details"`) : { pass: false, detail: r };
  });
  await check('frame: the page does not know a frame\'s ref (and the frame does not know the page\'s)', async () => {
    const mine = await (async () => { try { await T.point({ ref: saveRef }); return 'resolved'; } catch (e) { return e.message; } })();
    const theirs = await callIn(form, 'point', { ref: 'e1' }).then(() => 'resolved', (e) => e.message);
    return has(mine + '\n' + theirs, `Ref ${saveRef} is stale or unknown`, 'Ref e1 is stale or unknown');
  });
  await check('frame: the written block reads as part of the page', () => has(frameBlock('', by('form').ref, { prefix: 'f1' }, inner), `[${by('form').ref}] frame f1 (cross-origin): Child form — ${window.OTHER}/test/fixtures/frames-child.html?form`, '; its refs start with f1', `\n  [${saveRef}] button`));
  await check('frame: a forced new name drops the refs issued under the old one', async () => {
    const info = await callIn($('#far'), 'frameInfo', { prefix: 'f2' });
    const old = (await callIn($('#far'), 'snapshot', {})).match(/\[(f2e\d+)\] button/)?.[1];
    const again = await callIn($('#far'), 'frameInfo', { prefix: 'f3', force: true });
    const stale = await callIn($('#far'), 'point', { ref: old }).then(() => 'resolved', (e) => e.message);
    return info.prefix === 'f2' && again.prefix === 'f3' ? has(stale, `Ref ${old} is stale or unknown`) : { pass: false, detail: JSON.stringify([info, again]) };
  });
  await check('frame: a named frame is read as it stands, not waited on for more text', async () => {
    const t0 = performance.now();
    await callIn(form, 'snapshot', { mode: 'all', wait: true });
    const ms = performance.now() - t0;
    // A page this short is otherwise waited on for 2.5 s.
    return ms < 2000 || { pass: false, detail: `${Math.round(ms)} ms` };
  });
  await check('frame: one the page keeps but does not show has no text', async () => {
    await callIn($('#hidden'), 'frameInfo', { prefix: 'f8' });
    return eq([await callIn($('#hidden'), 'text', {}), await callIn($('#hidden'), 'expectText')], ['', '']);
  });
  await check('frame: labelProbe says whether a label is here, and exactly', async () => eq(
    [T.labelProbe({ target: 'Top button' }), T.labelProbe({ target: 'Save details' }).ok, await callIn(form, 'labelProbe', { target: 'Your name' }), (await callIn(form, 'labelProbe', { target: 'Top button' })).ok],
    [{ ok: true, exact: true }, false, { ok: true, exact: true }, false]));
  await check('frame: with no trusted mouse move seen, pointerAt says so', async () => (await callIn(form, 'pointerAt', { x: 30, y: 30, wait: 30 })) === false);

  // ── Where a frame's viewport sits in the page ──
  await check('frameBox: the origin is inside the border and padding', () => {
    const r = form.getBoundingClientRect(), b = T.frameBox({ ref: by('form').ref });
    return eq([b.ox, b.oy, b.sx, b.sy], [r.left + 7 + 5, r.top + 7 + 5, 1, 1]);
  });
  await check('frameBox: a point in the frame maps onto the frame in the page', async () => {
    const p = await callIn(form, 'point', { ref: saveRef });
    const b = T.frameBox({ ref: by('form').ref, x: p.x, y: p.y });
    const r = form.getBoundingClientRect();
    const ok = near(b.x, r.left + 12 + p.x) === true && near(b.y, r.top + 12 + p.y) === true && document.elementFromPoint(b.x, b.y) === form && b.visible && !b.covered && !b.moved;
    return ok || { pass: false, detail: JSON.stringify({ p, b }) };
  });
  await check('frameBox: a frame drawn at half size scales the point', () => {
    const el = $('#scaled'), r = el.getBoundingClientRect(), b = T.frameBox({ ref: by('scaled').ref, x: 100, y: 60 });
    const ok = b.sx === 0.5 && b.sy === 0.5 && near(b.x, r.left + 50) === true && near(b.y, r.top + 30) === true && document.elementFromPoint(b.x, b.y) === el;
    return ok || { pass: false, detail: JSON.stringify(b) };
  });
  await check('frameBox: a frame in a shadow tree is found by its ref', () => {
    const b = T.frameBox({ ref: by('shadow').ref, x: 10, y: 10 });
    const r = shadowFrame.getBoundingClientRect();
    return (near(b.x, r.left + 10) === true && near(b.y, r.top + 10) === true && !b.covered) || { pass: false, detail: JSON.stringify(b) };
  });
  await check('frameBox: something over the frame at that point is named', () => {
    // A sheet over the whole window: scrolling the frame elsewhere does not clear it.
    const c = $('#cover');
    c.style.cssText = 'display:block;inset:0';
    const b = T.frameBox({ ref: by('form').ref, x: 40, y: 40 });
    c.style.cssText = '';
    scrollTo(0, 0);
    return has(b.covered, 'dialog "Cookie notice"');
  });
  await check('frameBox: a point far down the page is scrolled into the window first', () => {
    const before = scrollY, b = T.frameBox({ ref: by('far').ref, x: 20, y: 20 });
    const r = $('#far').getBoundingClientRect();
    const ok = scrollY > before + 500 && b.moved && b.visible && b.y > 0 && b.y < innerHeight && near(b.x, r.left + 2 + 20) === true && near(b.y, r.top + 2 + 20) === true;
    scrollTo(0, 0);
    return ok || { pass: false, detail: JSON.stringify({ before, now: scrollY, b }) };
  });
  await check('frameBox: a frame that is gone says so', () => {
    try { T.frameBox({ ref: 'e99999', x: 1, y: 1 }); return { pass: false, detail: 'no error' }; }
    catch (e) { return has(e.message, 'is no longer on the page'); }
  });

  // ── Same-origin frames, nested: read and aimed at from the page itself ──
  const outer = $('#outer'), innerSame = outer.contentDocument.getElementById('innerSame'), deep = innerSame.contentDocument.getElementById('deep');
  // Where the deep button really is in the window: each frame's content box starts inside its border and padding.
  const trueRect = () => {
    const o = outer.getBoundingClientRect(), i = innerSame.getBoundingClientRect(), d = deep.getBoundingClientRect();
    const x = o.left + 4 + 11 + i.left + 3 + 6 + d.left, y = o.top + 4 + 11 + i.top + 3 + 6 + d.top;
    return { x, y, w: d.width, h: d.height };
  };
  await check('same-origin nested frames: the inner frame\'s control is in the snapshot', () => has(snap, 'Outer text', 'button "Deep button"'));
  await check('same-origin nested frames: a point aimed at the control is on the control', async () => {
    outer.scrollIntoView({ block: 'center' });
    const p = await T.point({ target: 'Deep button' }), r = trueRect();
    const inside = p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
    return inside && !p.covered ? true : { pass: false, detail: `point (${p.x}, ${p.y}) covered=${p.covered}; the button is at ${JSON.stringify(r)}` };
  });
  await check('same-origin nested frames: a window point on the control resolves to it', async () => {
    const r = trueRect();
    const d = (await T.point({ x: Math.round(r.x + r.w / 2), y: Math.round(r.y + r.h / 2) })).desc;
    return has(d, 'button "Deep button"');
  });
  await check('same-origin nested frames: click by label', async () => {
    await T.click({ target: 'Deep button' });
    return deep.textContent === 'Deep clicked' || { pass: false, detail: deep.textContent };
  });
  scrollTo(0, 0);

  // ── Focus, and frames that arrive later ──
  await check('activeFrame: focus inside a cross-origin frame is known to the page', async () => {
    await callIn(form, '__eval', 'document.getElementById("name").focus(); document.activeElement.id');
    const got = T.activeFrame();
    $('#topBtn').focus();
    return eq([got, T.activeFrame()], [by('form').ref, null]);
  });
  await check('change report: a frame that comes on screen is reported once it has a document', async () => {
    T.begin();
    const f = document.createElement('iframe');
    f.title = 'Late dialog';
    f.style.cssText = 'position:fixed;top:60px;right:20px;width:260px;height:90px;background:#fff';
    f.src = `${window.OTHER}/test/fixtures/frames-child.html?late`;
    $('#late').append(f);
    // Asked at once, while the frame is still on its blank first document.
    const s = await T.changeReport();
    const line = s.split('\n').find((l) => l.includes('frame (cross-origin')) || '';
    f.remove();
    return /^\[e\d+\] frame \(cross-origin [^:]+:\d+: contents hidden;/.test(line) && has(s, 'New on screen') === true ? true : { pass: false, detail: s };
  });
  await check('change report: a frame that stays blank is waited for once, not on every action', async () => {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;top:60px;right:20px;width:260px;height:90px';
    // An address nothing answers on: the frame stays on its first, blank document for a while.
    f.setAttribute('src', 'http://10.255.255.1:9/');
    $('#late').append(f);
    T.begin();
    const t0 = performance.now();
    await T.changeReport();
    const first = performance.now() - t0;
    T.begin();
    const t1 = performance.now();
    await T.changeReport();
    const second = performance.now() - t1;
    f.remove();
    return second < 300 || { pass: false, detail: `first ${Math.round(first)} ms, second ${Math.round(second)} ms` };
  });

  scrollTo(0, 0);
  return out.sort((a, b) => a.pass - b.pass);
};
