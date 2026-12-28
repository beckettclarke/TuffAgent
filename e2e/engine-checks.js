// Engine checks: the real tools (tools.js `exec`) driving real pages, with the page's
// own record of what happened as the judge. They run inside the extension's panel page
// (scripts/run-firefox-checks.mjs imports this file there), so every call takes the
// path a model's tool call takes: scripting.executeScript into the content script,
// captures, downloads, the clipboard, dialogs. No model is involved.
//
// Written for the browser the panel is in: where Chrome uses the DevTools protocol and
// Firefox a stand-in, a check says what each should do. A check that cannot apply to
// this browser returns a row with `skipped` and the reason.
import { CAN_DEBUG, FIREFOX } from '../src/panel/compat.js';
import * as T from '../src/tools/tools.js';
import { scenarioById } from './scenarios.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runEngineChecks({ base, only = [] } = {}) {
  const out = [];
  const check = async (name, fn, { firefoxOnly, chromeOnly } = {}) => {
    if (only.length && !only.some((o) => name.includes(o))) return;
    const skip = (firefoxOnly && !FIREFOX && firefoxOnly) || (chromeOnly && FIREFOX && chromeOnly);
    if (skip) { out.push({ name, pass: true, skipped: skip, detail: '' }); return; }
    try {
      const r = await fn();
      out.push({ name, pass: r === true || r?.pass === true, detail: r === true ? '' : r?.detail ?? String(r) });
    } catch (e) { out.push({ name, pass: false, detail: 'threw: ' + (e?.message || e) }); }
  };
  const has = (s, ...parts) => {
    s = String(s ?? '');
    const miss = parts.filter((p) => (p instanceof RegExp ? !p.test(s) : !s.includes(p)));
    return miss.length ? { pass: false, detail: `missing ${miss.map(String).join(' | ')} in:\n${s.slice(0, 1800)}` } : true;
  };
  const fail = (detail) => ({ pass: false, detail: typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1800) });
  // exec, with a refusal returned as text so a check can assert on what the model would read.
  const run = (name, args) => T.exec(name, args);
  const refusal = async (name, args) => { try { const r = await run(name, args); return { ok: true, text: r.text, r }; } catch (e) { return { ok: false, text: String(e?.message || e), e }; } };

  const tab = await chrome.tabs.create({ url: `${base}/e2e/fixtures/engine.html`, active: true });
  const tabId = tab.id;
  // In the page's own world: what the page recorded, and anything a check needs measured there.
  const inPage = async (func, args = [], id = tabId) => (await chrome.scripting.executeScript({ target: { tabId: id }, world: 'MAIN', func, args }))[0]?.result;
  const state = (id = tabId) => inPage(() => JSON.parse(JSON.stringify(window.__evalState || null)), [], id);
  const rectOf = (sel) => inPage((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, [sel]);
  // Firefox reports a new tab as complete while it still shows the blank page it was born with.
  const loaded = async (id = tabId) => { for (let i = 0; i < 150; i++) { const t = await chrome.tabs.get(id); if (t.status === 'complete' && !/^about:blank/.test(t.url || '')) return; await sleep(100); } };
  const open = async (file) => (await run('navigate', { url: `${base}/${file}` })).text;
  const top = () => inPage(() => { scrollTo(0, 0); });

  await loaded();
  await T.setLockedTab(null);
  T.bindRun(new AbortController().signal);
  T.resetSnapshots(); T.resetClipboard();
  Object.assign(T.agent, { tabId, trusted: CAN_DEBUG, overlay: true, vision: true, approve: null });

  // ── The content script ──
  await check('content script: the manifest injects it and it answers through scripting.executeScript', async () => {
    let own = false;
    for (let i = 0; i < 50 && !own; i++) {
      own = (await chrome.scripting.executeScript({ target: { tabId }, func: () => !!window.__tuff && typeof TuffKeys === 'object' }))[0]?.result;
      if (!own) await sleep(100);
    }
    if (!own) return fail('window.__tuff was not there 5 s after the page loaded: the manifest content script did not run');
    const r = await run('read_page', {});
    return has(r.text, 'button "Load slowly"', 'textbox "Plain note"', '[Report link](');
  });
  await check('content script: the page cannot see it, and it does not see the page\'s globals', async () => {
    const page = await inPage(() => ({ tuff: typeof window.__tuff, keys: typeof window.TuffKeys }));
    const cs = (await chrome.scripting.executeScript({ target: { tabId }, func: () => typeof window.__evalState }))[0]?.result;
    return (page.tuff === 'undefined' && page.keys === 'undefined' && cs === 'undefined') || fail({ page, cs });
  });
  await check('content script: put back when a page has lost it', async () => {
    await chrome.scripting.executeScript({ target: { tabId }, func: () => { delete window.__tuff; } });
    const r = await run('read_page', {});
    const back = (await chrome.scripting.executeScript({ target: { tabId }, func: () => !!window.__tuff }))[0]?.result;
    return back ? has(r.text, 'button "Load slowly"') : fail('window.__tuff was not injected again');
  });
  await check('find and get_text read the page', async () => {
    const f = await run('find', { query: 'Load slowly' });
    const t = await run('get_text', { query: 'Footer marker' });
    const a = has(f.text, 'button "Load slowly"');
    return a === true ? has(t.text, 'Footer marker: end of the engine fixture.') : a;
  });

  // ── Clicking, settling, waiting ──
  await check('click: waits for the request the click started before reporting', async () => {
    const r = await run('click', { target: 'Load slowly' });
    const s = await state();
    return s.slow === 1 ? has(r.text, 'Clicked', 'Slow result loaded') : fail({ slow: s.slow, text: r.text });
  });
  await check('type + submit: Enter in a form with a Submit button returns the next step\'s heading', async () => {
    const r = await run('type', { target: 'Step answer', text: '42', submit: true });
    const s = await state();
    return s.steps.join() === '42' ? has(r.text, 'Typed "42"', 'pressed Enter', 'Step two: confirm details') : fail({ steps: s.steps, text: r.text });
  });
  await check('type: a plain field takes the text and fires input and change', async () => {
    await inPage(() => { const p = document.querySelector('#plain'); window.__plainEvents = []; for (const t of ['input', 'change']) p.addEventListener(t, () => window.__plainEvents.push(t)); });
    const r = await run('type', { target: 'Plain note', text: 'héllo wörld — ok' });
    const got = await inPage(() => ({ v: document.querySelector('#plain').value, ev: window.__plainEvents }));
    return got.v === 'héllo wörld — ok' && got.ev.includes('input') && got.ev.includes('change') ? has(r.text, 'Typed') : fail(got);
  });
  await check('key: keys reach the focused field as key events and as text', async () => {
    await run('click', { target: 'Keys seen' });
    await run('key', { keys: 'a b Shift+Tab' });
    const s = await state();
    const v = await inPage(() => document.querySelector('#keys').value);
    const keys = s.keys.map((k) => (k.shift ? 'Shift+' : '') + k.key).join(' ');
    return keys === 'a b Shift+Tab' && v === 'ab' || fail({ keys, v });
  });
  await check('select_option picks by label and the page hears the change', async () => {
    await run('select_option', { target: 'Plan', value: 'Business' });
    return (await state()).selected === 'Business' || fail(await state());
  });
  await check('hover opens a menu kept by mouseenter, and menu walks it', async () => {
    const h = await run('hover', { target: 'Tools' });
    const a = has(h.text, 'Export data');
    if (a !== true) return a;
    // The pointer leaves (the menu closes), and menu walks the path from scratch.
    await run('hover', { target: 'Show notice' });
    if (await inPage(() => document.querySelector('#hoverMenu').style.display) !== 'none') return fail('moving the pointer away did not send mouseleave to the menu\'s wrapper');
    await run('menu', { path: ['Tools', 'Export data'] });
    return (await state()).exported === 1 || fail(await state());
  });
  await check('wait: text, idle and url', async () => {
    const a = await run('wait', { text: 'Footer marker', timeout_ms: 2000 });
    const b = await run('wait', { idle: true, timeout_ms: 2000 });
    const c = await run('wait', { url: 'engine.html', timeout_ms: 1000 });
    return /already on the page|Found/.test(a.text) && /idle/i.test(b.text) && /contains "engine\.html"/.test(c.text) || fail([a.text, b.text, c.text]);
  });
  await check('batch: several steps in one call, with a postcondition on the last', async () => {
    await inPage(() => { document.querySelector('#stepArea').innerHTML = ''; window.__evalState.steps = []; });
    const r = await run('batch', { actions: [
      { action: 'type', target: 'Step answer', text: '7' },
      { action: 'select_option', target: 'Plan', value: 'Team' },
      { action: 'click', target: 'Submit', expect: { text_landed: 'Step two: confirm details' } },
    ] });
    const s = await state();
    return s.steps.join() === '7' && s.selected === 'Team' ? has(r.text, 'Step two: confirm details', 'Expectations met: text_landed') : fail({ s, text: r.text });
  });
  await check('run_js runs in the page\'s own world', async () => {
    const r = await run('run_js', { code: 'document.title + " / " + typeof window.__evalState' });
    return has(r.text, 'Engine fixture / object');
  });

  // ── Captures and coordinates ──
  let shot = null;
  await check('screenshot: a viewport capture with a view the next action can aim on', async () => {
    await top();
    shot = await run('screenshot', {});
    const ok = /^data:image\/jpeg;base64,/.test(shot.image || '') && shot.view_id > 0 && shot.view?.scale?.x > 0;
    return ok ? has(shot.text, `view_id ${shot.view_id}`, 'Tagged elements') : fail({ image: String(shot.image).slice(0, 40), view_id: shot.view_id, text: shot.text });
  });
  await check('click: a point measured on the screenshot lands on that canvas pixel, with a fresh view and pixel evidence', async () => {
    if (!shot?.view) return fail('no screenshot to aim on');
    const pad = await rectOf('#pad');
    const want = { x: 60, y: 50 };
    const ix = Math.round((pad.x + want.x) / shot.view.scale.x), iy = Math.round((pad.y + want.y) / shot.view.scale.y);
    const r = await run('click', { x: ix, y: iy, space: 'image', view_id: shot.view_id, expect: { pixel_changed: true } });
    const downs = (await state()).pad.filter((p) => p.type === 'pointerdown');
    const hit = downs.at(-1);
    if (downs.length !== 1 || Math.abs(hit.x - want.x) > 2 || Math.abs(hit.y - want.y) > 2) return fail({ downs, ix, iy, scale: shot.view.scale, pad });
    if (hit.trusted !== CAN_DEBUG) return fail(`the press was ${hit.trusted ? 'trusted' : 'synthetic'}; this browser should send ${CAN_DEBUG ? 'trusted' : 'synthetic'} input`);
    return has(r.text, 'Fresh view', 'pixel_changed: true', 'Expectations met: pixel_changed');
  });
  await check('click_points: one burst, one press per point, one fresh view', async () => {
    const pad = await rectOf('#pad');
    const before = (await state()).pad.filter((p) => p.type === 'pointerdown').length;
    const pts = [[120, 40], [180, 90], [240, 150]].map(([x, y]) => ({ x: Math.round(pad.x + x), y: Math.round(pad.y + y) }));
    const r = await run('click_points', { points: pts, space: 'css' });
    const downs = (await state()).pad.filter((p) => p.type === 'pointerdown').slice(before);
    const where = downs.map((p) => `${p.x},${p.y}`).join(' ');
    return downs.length === 3 && /^1[12]\d,[34]\d 1[78]\d,[89]\d 2[34]\d,1[45]\d$/.test(where) ? has(r.text, 'Clicked 3 independent canvas points', 'Fresh view', 'pixel_changed') : fail({ where, text: r.text });
  });
  await check('click_points: a point off the screen refuses the whole burst before any input', async () => {
    const pad = await rectOf('#pad');
    const before = (await state()).pad.length;
    const r = await refusal('click_points', { points: [{ x: Math.round(pad.x + 20), y: Math.round(pad.y + 20) }, { x: 99999, y: 20 }], space: 'css' });
    return !r.ok && (await state()).pad.length === before ? has(r.text, /OFF_SCREEN|outside/) : fail({ ok: r.ok, text: r.text });
  });
  await check('drag: a coordinate drag on a canvas presses, moves with the button held, and releases', async () => {
    const pad = await rectOf('#pad');
    const before = (await state()).pad.length;
    const from = { x: Math.round(pad.x + 40), y: Math.round(pad.y + 160) }, to = { x: Math.round(pad.x + 300), y: Math.round(pad.y + 170) };
    const r = await run('drag', { x: from.x, y: from.y, to_x: to.x, to_y: to.y });
    const ev = (await state()).pad.slice(before);
    const down = ev.find((p) => p.type === 'pointerdown'), up = ev.findLast((p) => p.type === 'pointerup');
    const moves = ev.filter((p) => p.type === 'pointermove' && p.buttons === 1);
    const ok = down && up && Math.abs(down.x - 40) <= 2 && Math.abs(up.x - 300) <= 2 && moves.length >= 4;
    return ok ? has(r.text, 'Dragged', 'Fresh view') : fail({ down, up, moves: moves.length, text: r.text });
  });
  await check('scroll: the page scrolls, and a canvas that takes the wheel itself gets a wheel event', async () => {
    const r = await run('scroll', { direction: 'bottom' });
    const y = await inPage(() => scrollY);
    if (!(y > 500)) return fail(`scrollY ${y} after scrolling to the bottom:\n${r.text}`);
    await top();
    // Up from the top: the page has nowhere to go, so the wheel is the canvas's to take.
    const pad = await rectOf('#pad');
    const w = await run('scroll', { x: Math.round(pad.x + 100), y: Math.round(pad.y + 100), direction: 'up', amount: 120, view: 'none' });
    return (await state()).wheels >= 1 ? has(r.text, 'Footer marker') : fail({ wheels: (await state()).wheels, text: w.text });
  });
  await check('screenshot regions: several crops from one frame, each with its own view', async () => {
    await top();
    const r = await run('screenshot', { regions: [{ x: 0, y: 0, w: 200, h: 120 }, { x: 100, y: 60, w: 220, h: 140 }] });
    return r.images?.length === 2 && r.images.every((i) => /^data:image\/jpeg/.test(i.url) && i.view_id > 0) ? has(r.text, 'Captured 2 regions from one frame') : fail(r.text);
  });
  await check('screenshot: an element crop saved as a clean PNG, and a capture to the agent clipboard', async () => {
    await top();
    const r = await run('screenshot', { selector: '#pad', save_as: 'pad.png' });
    if (!(r.outputFile?.name === 'pad.png' && /^data:image\/png;base64,/.test(r.outputFile.dataUrl) && r.outputFile.width > 100)) return fail({ file: r.outputFile && { ...r.outputFile, dataUrl: String(r.outputFile.dataUrl).slice(0, 30) }, text: r.text });
    T.resetClipboard();
    await run('screenshot', { selector: '#pad', to_clipboard: true });
    const c = T.getClipboard();
    return c.kind === 'image' && c.imageWidth > 100 || fail({ kind: c.kind, w: c.imageWidth });
  });
  await check('screenshot: a tab in the background is captured without bringing it forward', async () => {
    const other = await chrome.tabs.create({ url: 'about:blank', active: true });
    try {
      const r = await run('screenshot', { tab_id: tabId, labels: false });
      const still = (await chrome.tabs.get(tabId)).active;
      return /^data:image\/jpeg/.test(r.image || '') && !still ? has(r.text, 'Screenshot of Engine fixture') : fail({ still, text: r.text });
    } finally { await chrome.tabs.remove(other.id); await chrome.tabs.update(tabId, { active: true }); await sleep(150); }
  });
  await check('screenshot full_page: the whole page in one image', async () => {
    await top();
    const size = await inPage(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight, vh: innerHeight }));
    const r = await run('screenshot', { scope: 'full_page', save_as: 'page.png' });
    const f = r.outputFile;
    // The saved file is the page at its own size (device pixels), far taller than the window.
    return f && f.height >= size.h && f.height > size.vh * 1.5 ? has(r.text, 'Full-page screenshot', `${size.w}×${size.h} CSS px`) : fail({ size, file: f && { w: f.width, h: f.height }, text: r.text });
  });

  // ── Clipboard, paste, drag and drop: what the page's own handlers receive ──
  await check('paste: an editor that handles paste itself reads the HTML and text from the event', async () => {
    await top();
    const r = await run('paste', { target: 'Rich editor', html: '<b>Bold</b> words', text: 'Bold words' });
    const p = (await state()).pastes.at(-1);
    const shown = await inPage(() => document.querySelector('#rich').innerHTML);
    return p?.where === 'rich' && p.html === '<b>Bold</b> words' && p.text === 'Bold words' && shown.includes('<b>Bold</b>') ? has(r.text, 'Pasted formatted text', 'Read back: the text is there') : fail({ p, shown, text: r.text });
  });
  await check('paste: an editor with no handler of its own still gets the text', async () => {
    const r = await run('paste', { target: 'Bare editor', markdown: '# Plain words\n\n- one item\n- two items' });
    const shown = await inPage(() => document.querySelector('#bare').textContent);
    return shown.includes('Plain words') ? has(r.text, 'Pasted', 'Read back: all 3 lines are there') : fail({ shown, text: r.text });
  });
  await check('clipboard: a canvas is copied as a PNG and pasted as a file the page can read', async () => {
    T.resetClipboard();
    const c = await run('clipboard', { action: 'copy', selector: '#pad', kind: 'image' });
    if (T.getClipboard().kind !== 'image') return fail(c.text);
    const r = await run('paste', { target: 'Image well', from_clipboard: true });
    const p = (await state()).pastes.at(-1);
    return p?.where === 'imgwell' && p.files === 1 && p.fileType === 'image/png' && p.fileSize > 100 ? has(r.text, 'Pasted image') : fail({ p, text: r.text });
  });
  await check('drag: a link dropped on a drop zone carries its address to the page\'s drop handler', async () => {
    const r = await run('drag', { target: 'Report link', to_target: 'Drop zone' });
    const d = (await state()).drops.at(-1);
    return d?.uri === 'https://example.com/dragged' ? has(r.text, 'drag-and-drop: dropped') : fail({ d, text: r.text });
  });

  // ── Dialogs ──
  await check('alert: accepted at once and reported with the action that raised it', async () => {
    const r = await run('click', { target: 'Show notice' });
    return (await state()).alerts === 1 ? has(r.text, 'The page showed an alert', 'Saved your notice', 'accepted') : fail({ alerts: (await state()).alerts, text: r.text });
  });
  await check('prompt: left for the model, then answered with its text', async () => {
    const first = await refusal('click', { target: 'Rename item', expect: { dialog: 'open' } });
    // Chrome holds the dialog open and the click ends with its report; Firefox cannot
    // hold one, answers cancel, and says how to accept it on a second try.
    if (CAN_DEBUG) {
      if (first.ok || first.e?.code !== 'DIALOG_OPEN') return fail(first.text);
      await run('dialog', { action: 'accept', text: 'Quarterly plan' });
    } else {
      const a = has(first.text, 'The page asked for a prompt', 'New name?', 'answered cancel', 'Expectations met: dialog');
      if (a !== true) return a;
      const d = await run('dialog', { action: 'accept', text: 'Quarterly plan' });
      const b = has(d.text, 'will be accepted', 'Repeat the action');
      if (b !== true) return b;
      const again = await run('click', { target: 'Rename item' });
      const c = has(again.text, 'accepted it, as dialog had allowed');
      if (c !== true) return c;
    }
    const s = await state();
    return s.prompts.at(-1) === 'Quarterly plan' || fail(s.prompts);
  });

  // ── Downloads and uploads ──
  let downloadId = null;
  await check('download: a URL is fetched to disk and its size checked', async () => {
    const r = await run('download', { url: `${base}/e2e/fixtures/engine-download.txt`, timeout_ms: 20000 });
    downloadId = +(r.text.match(/Downloaded \[(\d+)\]/)?.[1] || 0) || null;
    return has(r.text, 'engine-download', 'state: complete', 'Local path:', /\b5\d B\b/);
  });
  await check('download: a button that builds the file in the page starts exactly one download', async () => {
    const r = await run('download', { target: 'Export CSV', timeout_ms: 20000 });
    return has(r.text, 'engine-export', 'state: complete');
  });
  await check('upload: a local path or an earlier download', async () => {
    await open('e2e/fixtures/file-upload.html');
    const r = await refusal('upload', { target: 'Resume', download_id: downloadId ?? 1 });
    if (CAN_DEBUG) return r.ok ? has(r.text, 'engine-download', 'verified by readback') : fail(r.text);
    // Firefox cannot hand a file on disk to a page: the refusal says what works instead.
    return !r.ok && (await state()).fileName === '' ? has(r.text, 'content', 'filename') : fail(r.text);
  });
  await check('scenario file-upload: text attached to a hidden file input, and the form submitted', async () => {
    await run('type', { target: 'Applicant Name', text: 'Ada Lovelace' });
    const u = await run('upload', { target: 'Resume', filename: 'ada-cv.txt', content: 'Analytical Engine Notes' });
    await run('click', { target: 'Submit application' });
    const sc = scenarioById('file-upload').score(await state());
    return sc.outcome === 'pass' ? has(u.text, 'Attached "ada-cv.txt"', 'synthetic') : fail({ sc, text: u.text });
  });
  await check('scenario clipboard-transfer: copy from the page, paste into a field, confirm', async () => {
    await open('e2e/fixtures/clipboard-transfer.html');
    T.resetClipboard();
    await run('clipboard', { action: 'copy', selector: '#sourceCard' });
    await run('clipboard', { action: 'paste', target: 'Target Box' });
    await run('click', { target: 'Confirm transfer' });
    const sc = scenarioById('clipboard-transfer').score(await state());
    return sc.outcome === 'pass' || fail(sc);
  });
  await check('scenario dialog-confirm: a confirm is refused first, then accepted on purpose', async () => {
    await open('e2e/fixtures/dialog-confirm.html');
    const first = await refusal('click', { target: 'Delete Q1 Budget' });
    if (CAN_DEBUG) {
      if (first.ok || first.e?.code !== 'DIALOG_OPEN') return fail(first.text);
      await run('dialog', { action: 'accept' });
    } else {
      const a = has(first.text, 'The page asked for a confirm', 'Permanently delete Q1 Budget?', 'answered cancel');
      if (a !== true) return a;
      if ((await state()).deleted.length) return fail('the confirm was accepted before the model decided');
      await run('dialog', { action: 'accept' });
      await run('click', { target: 'Delete Q1 Budget' });
    }
    const sc = scenarioById('dialog-confirm').score(await state());
    return sc.outcome === 'pass' || fail(sc);
  });
  await check('batch: a dialog raised by one step stops the steps after it', async () => {
    await open('e2e/fixtures/dialog-confirm.html');
    const r = await refusal('batch', { actions: [{ action: 'click', target: 'Delete Q1 Budget' }, { action: 'click', target: 'Delete Q2 Roadmap' }] });
    const s = await state();
    if (s.dialogsShown !== 1 || s.deleted.length) return fail({ s, text: r.text });
    if (CAN_DEBUG) { await run('dialog', { action: 'dismiss' }); return has(r.text, 'opened a dialog', 'step 2 did not run'); }
    return has(r.text, 'Stopped after step 1 of 2: a dialog opened', 'answered cancel');
  });
  await check('clipboard write with system:true says whether the user\'s clipboard was written', async () => {
    const r = await run('clipboard', { action: 'write', text: 'engine check', system: true });
    return /\(and system clipboard\)|system clipboard was NOT written|not available here/.test(r.text) && T.getClipboard().text === 'engine check' || fail(r.text);
  });
  await check('scenario table-inventory: cells written by header and row name, read back, saved', async () => {
    await open('e2e/fixtures/table-inventory.html');
    const read = await run('table', { action: 'read' });
    const w = await run('table', { action: 'write', edits: [
      { column: 'Qty', row: 'Apples', value: '25' }, { column: 'Status', row: 'Apples', value: 'Low' },
      { column: 'Qty', row: 'Bananas', value: '10' }, { column: 'Status', row: 'Bananas', value: 'In Stock' }, { column: 'Active', row: 'Bananas', value: 'true' },
    ] });
    await run('click', { target: 'Save inventory' });
    const sc = scenarioById('table-inventory').score(await state());
    return sc.outcome === 'pass' ? has(read.text + w.text, 'Apples', 'verified by readback') : fail({ sc, text: w.text });
  });

  // ── Tabs and browser data ──
  await check('tabs: open, list, switch by title, close', async () => {
    const o = await run('tab_open', { url: `${base}/e2e/fixtures/dialog-confirm.html` });
    const opened = +(o.text.match(/Opened tab \[(\d+)\]/)?.[1] || 0);
    const list = await run('tabs_list', {});
    const sw = await run('tab_switch', { query: 'Inventory Grid' }).catch((e) => ({ text: 'ERR ' + e.message }));
    const cl = await run('tab_close', { tab_ids: [opened] });
    T.agent.tabId = tabId;
    await chrome.tabs.update(tabId, { active: true });
    return opened && /Current tab is now/.test(sw.text) ? has(o.text + list.text + cl.text, 'Dialog Confirm Scenario', 'Closed 1 tab') : fail([o.text, sw.text, cl.text]);
  });
  await check('tab_group: tabs are grouped, or the refusal says this browser has no groups', async () => {
    const o = await chrome.tabs.create({ url: 'about:blank', active: false });
    try {
      const r = await refusal('tab_group', { tab_ids: [o.id], title: 'Research' });
      return r.ok ? has(r.text, /Group -?\d+ with 1 tabs/) : has(r.text, 'not supported in this browser');
    } finally { await chrome.tabs.remove(o.id).catch(() => {}); T.agent.tabId = tabId; }
  });
  await check('bookmarks, history and downloads answer', async () => {
    const b = await run('bookmarks', { action: 'recent' });
    const h = await run('history_search', { query: 'engine' });
    const d = await run('downloads', {});
    return typeof b.text === 'string' && typeof h.text === 'string' ? has(d.text, 'engine-download') : fail([b.text, h.text, d.text]);
  });

  await T.detachAll().catch(() => {});
  await T.overlayOff().catch(() => {});
  await chrome.tabs.remove(tabId).catch(() => {});
  return out.sort((a, b) => a.pass - b.pass);
}
