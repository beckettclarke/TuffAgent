// Checks for upload on drop areas (drop.html), the page side: which target a
// drop area resolves to, and the drag sent from the page's side (the path for
// a file with no disk path, and every file in Firefox). Each check reads what
// the area itself received (window.D), not what the tool said.
// The DevTools path (a disk path in Chrome) is run by test/check-drop-upload.mjs.
// Open drop.html and run `await runDropChecks()`; one row per check.
window.runDropChecks = async () => {
  const T = window.__tuff, D = window.D;
  const out = [];
  const check = async (name, fn) => {
    try {
      const r = await fn();
      out.push({ name, pass: r === true, detail: r === true ? '' : String(r) });
    } catch (e) { out.push({ name, pass: false, detail: 'threw: ' + (e.stack || e.message) }); }
  };
  const all = (...rs) => rs.find((r) => r !== true) || true;
  const centre = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; };
  const txt = { name: 'notes.txt', content: 'hello', mimeType: 'text/plain' };

  await check('an area with a hidden file input inside: the input is used, not a drop', async () => {
    const t = T.findFileInput({ target: 'Drag a resume here, or click to choose' });
    if (t.kind !== 'input') return `got ${JSON.stringify(t)}`;
    const r = T.assignFileInputSynthetic({ token: t.token, name: 'cv.txt', content: 'cv' });
    return all(r.files?.[0]?.name === 'cv.txt' || JSON.stringify(r), D.rdz.includes('cv.txt (2 B)') || `area got ${D.rdz}`);
  });

  await check('a drop area with no input: the file arrives in dataTransfer.files and .items, and the drop is handled', async () => {
    const t = T.findFileInput({ target: 'Drop files here to attach' });
    if (t.kind !== 'drop') return `got ${JSON.stringify(t)}`;
    const seen = await T.dropFiles({ token: t.token, files: [txt] });
    await new Promise((r) => setTimeout(r, 50)); // the area reads the file's text after the drop
    return all(seen.accepted && seen.dropped && seen.handled && seen.onArea || `seen ${JSON.stringify(seen)}`,
      D.pure.includes('notes.txt (5 B)') && D.pureText.includes('hello') || `area got ${D.pure} ${D.pureText}`,
      D.items.includes('file:text/plain') || `items ${D.items}`);
  });

  await check('a drop area by coordinates, with a binary file', async () => {
    const p = centre(document.getElementById('pure'));
    const t = T.findFileInput(p);
    if (t.kind !== 'drop') return `got ${JSON.stringify(t)}`;
    const seen = await T.dropFiles({ token: t.token, files: [{ name: 'dot.png', base64: 'iVBORw0KGgo=', mimeType: 'image/png' }] });
    return all(seen.handled || JSON.stringify(seen), D.pure.includes('dot.png (8 B)') || `area got ${D.pure}`);
  });

  await check('an area that does not take the drag gets no drop, and says so', async () => {
    const t = T.findFileInput({ target: 'Release to upload (does nothing)' });
    const seen = await T.dropFiles({ token: t.token, files: [txt] });
    return all(t.kind === 'drop' || t.kind, !seen.accepted && seen.over && !seen.dropped || JSON.stringify(seen), D.dead === 0 || `drop sent ${D.dead}×`);
  });

  await check('a button that opens the browser\'s own picker is not clicked, and takes no drop', async () => {
    const t = T.findFileInput({ target: 'Choose a photo' });
    const seen = await T.dropFiles({ token: t.token, files: [txt] });
    return all(!seen.accepted || JSON.stringify(seen), D.picker === 0 || `clicked ${D.picker}×`);
  });

  await check('a drop area in a same-origin frame, by coordinates', async () => {
    const f = document.getElementById('inner');
    f.scrollIntoView({ block: 'center' });
    const r = f.getBoundingClientRect();
    const t = T.findFileInput({ x: Math.round(r.left + 60), y: Math.round(r.top + 30) });
    if (t.kind !== 'drop') return `got ${JSON.stringify(t)}`;
    const seen = await T.dropFiles({ token: t.token, files: [txt] });
    return all(seen.handled || JSON.stringify(seen), D.frame.includes('notes.txt') || `frame got ${D.frame}`);
  });

  await check('something covering the area stops the drop before any event', async () => {
    const z = document.getElementById('pure'), cover = document.createElement('div');
    const n = D.pure.length;
    const t = T.findFileInput({ target: 'Drop files here to attach' });
    const r = z.getBoundingClientRect();
    cover.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;background:#0003;z-index:5`;
    document.body.append(cover);
    try { await T.dropFiles({ token: t.token, files: [txt] }); return 'dropped through the cover'; }
    catch (e) { return all(/covers/.test(e.message) || e.message, D.pure.length === n || 'the area got a file'); }
    finally { cover.remove(); }
  });

  await check('a ref that is neither a file input nor an area by name keeps the old refusal for an ambiguous pick', async () => {
    try { T.findFileInput({ index: 9 }); return 'no error'; } catch (e) { return /out of range/.test(e.message) || e.message; }
  });

  return out.sort((a, b) => a.pass - b.pass);
};
