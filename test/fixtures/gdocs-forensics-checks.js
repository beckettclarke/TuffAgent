// Checks for the Docs pack (sites/gdocs.js) that need a real DOMParser. The document is
// EXPORT below: the shape of Docs' HTML export for the logged "Feature Test Document"
// runs (2026-11-30 16:30), where "Section Two" is in the contents, in the intro and in the
// heading, and "Name" is in a bullet and in the table's header row. In those runs the
// bookmark went into the intro (occurrence 2 of 3) or onto the contents entry (no
// occurrence), a horizontal line split the intro, and the table comment landed on the bullet.
// The page functions are stubbed (there is no Docs here); the find bar is a counter.
globalThis.chrome = { tabs: { get: async () => ({ id: 1, url: 'https://docs.google.com/document/d/abc123/edit' }) } };
const { default: gdocs, matchPlaces, matchPlacesDetailed, summarize, MATCH_KINDS, docOutline, cellLooks, planFormatEdits, autoDisambiguate, verifyDocClaims, findDuplicateParagraphs, emptyStyledParagraphs, pastedBlocks, commentAnchor } = await import('../../sites/gdocs.js');

const toc = (id, name, page) => `<p class="c2"><span class="c4"><a class="c7" href="#${id}">${name}</a></span><span class="c4"><a class="c7" href="#${id}">&nbsp;&nbsp;&nbsp;${page}</a></span></p>`;
const EXPORT = ({ bookmark = 'intro', header = 'Feature Test Document' } = {}) => `<html><head><style type="text/css">.c1{font-weight:700}.c8{color:#1155cc;text-decoration:underline}</style></head>
<body class="c9 doc-content" style="max-width:468pt;padding:72pt 72pt 72pt 72pt">
<div><p class="c3"><span>${header}</span></p></div>
<p class="c5 title" id="h.h7crlz7zefgf"><span>Feature Test Document</span></p>
<p class="c5 subtitle" id="h.e9da5m742n90"><span>November 30, 2026</span></p>
${toc('h.3gbn9yp98eqe', 'Section One', 1)}
<p class="c2"><span class="c4"><a class="c7" href="#h.e70fw76qd5ib">Section Two</a></span><span class="c4"><a class="c7" href="#h.e70fw76qd5ib">&nbsp;&nbsp;&nbsp;2</a></span>${bookmark === 'contents' ? '<a id="id.n9r5mwy987lj"></a>' : ''}</p>
${toc('h.gxfmzgv3isyl', 'Section Three', 2)}
<p class="c2"><span>Google Docs has become the workspace where most teams draft ideas. Every item below was checked by hand, and you can </span><span class="c8"><a href="#id.n9r5mwy987lj">jump to Section Two</a></span>${bookmark === 'intro' ? '<a id="id.n9r5mwy987lj"></a>' : ''}<span> to skip ahead. See </span><span class="c8"><a href="#id.gone">the appendix</a></span><span>.</span></p>
<hr style="page-break-before:always;display:none;">
<h1 class="c6" id="h.3gbn9yp98eqe"><span>Section One</span></h1>
<p class="c2"><span>Section One collects the three list styles.</span></p>
<ul class="lst-kix_a-0 start"><li class="c2 lst-kix_a-0"><span>Keep headings consistent.</span></li><li class="c2 lst-kix_a-0"><span>Name every version.</span></li></ul>
${bookmark === 'empty' ? '<p class="c2"><a id="id.n9r5mwy987lj"></a><span></span></p>' : ''}
<h1 class="c6" id="h.e70fw76qd5ib"><span>Section Two</span>${bookmark === 'heading' ? '<a id="id.n9r5mwy987lj"></a>' : ''}</h1>
<p class="c2"><span>The table below records two measurement passes.</span><sup><a href="#cmnt1" id="cmnt_ref1">[a]</a></sup></p>
<table class="c10"><tr><td class="c11"><p class="c2"><span class="c1">Name</span></p></td><td class="c11"><p class="c2"><span class="c1">Value</span></p></td></tr>
<tr><td><p class="c2"><span>Alpha</span></p></td><td><p class="c2"><span>12</span></p></td></tr></table>
<h1 class="c6" id="h.gxfmzgv3isyl"><span>Section Three</span></h1>
<p class="c2"><span>Section Three holds the illustration.</span></p>
<div><p class="c2"><a href="#cmnt_ref1" id="cmnt1">[a]</a><span>Does Section Two need a Name column?</span></p></div>
</body></html>`;

// A stand-in for the pack's api: page functions by name, and a find bar that counts.
function harness({ html = EXPORT(), total = 3, start = 1, stuck = false, counted = true } = {}) {
  let focus = 'doc', cur = 0, draft = false;
  const keys = [], texts = [];
  const handlers = {
    pageMenuOpen: () => false,
    pageFocusDoc: () => { focus = 'doc'; return true; },
    pageFocus: () => focus,
    pageFindCount: () => (counted ? { cur, total } : { cur: 0, total: -1 }),
    pageState: () => ({ saving: false, title: 'Feature Test Document' }),
    pageExport: () => (html ? { body: html } : { err: 'HTTP 429' }),
    pageToolbar: () => null,
    pageCommentDraft: () => (draft ? { open: true, post: { x: 5, y: 5 }, postDisabled: false, boxText: '' } : { open: false }),
    pageDialogText: () => '',
  };
  const api = {
    agent: { trusted: false, lockedTabId: null },
    resolveTab: async () => 1,
    page: async (id, fn, args = []) => (handlers[fn.name] ? handlers[fn.name](...args) : null),
    cs: async () => '',
    keys: async (id, k) => {
      keys.push(k);
      if (/\+f$/.test(k)) focus = 'field';
      else if (/Alt\+m$/.test(k)) { focus = 'field'; draft = true; }
      else if (k.includes('Backspace') && focus === 'field' && !draft) cur = 0;
      else if (k === 'Escape') focus = 'doc';
      else if (k.startsWith('Enter') && !stuck) cur = ((cur - 1 + +(k.split('*')[1] || 1)) % total) + 1;
    },
    click: async () => { draft = false; focus = 'doc'; },
    mouseEv: async () => {},
    insertText: async (id, t) => { texts.push(t); if (!draft && focus === 'field') cur = total ? start : 0; },
    paste: async () => 'Pasted',
    mdToHtml: (m) => m,
    exec: async () => ({ text: '' }),
    sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))),
  };
  return { api, keys, texts, stepped: () => keys.filter((k) => k.startsWith('Enter')) };
}

window.runGdocsForensicsChecks = async () => {
  const out = [];
  const check = async (name, fn) => {
    try { const r = await fn(); out.push({ name, pass: r === true, detail: r === true ? '' : String(r?.detail ?? r) }); }
    catch (e) { out.push({ name, pass: false, detail: 'threw: ' + e.message }); }
  };
  const has = (s, ...parts) => {
    const miss = parts.filter((p) => !String(s).includes(p));
    return miss.length ? { detail: `missing ${JSON.stringify(miss)} in:\n${s}` } : true;
  };
  const lacks = (s, ...parts) => {
    const hit = parts.filter((p) => String(s).includes(p));
    return hit.length ? { detail: `unexpected ${JSON.stringify(hit)} in:\n${s}` } : true;
  };
  const both = (...rs) => rs.find((r) => r !== true) || true;
  const fails = async (p) => { try { const r = await p; return { ok: r }; } catch (e) { return { err: e.message }; } };

  // ── matchPlaces ──
  await check('places: a heading text is in the contents, the intro and the heading, in that order', () => {
    const p = matchPlaces(EXPORT({ header: 'Draft' }), 'Section Two');
    const got = p.map((x) => `${x.n}:${x.kind}:${x.label}`).join(' | ');
    return got === '1:contents:¶4 contents entry | 2:body:¶6 Normal | 3:heading:¶9 Heading 1' || { detail: got };
  });
  await check('places: a body match carries the words around it, a heading or a contents line does not', () => {
    const p = matchPlaces(EXPORT({ header: 'Draft' }), 'section two');
    return both(has(p[1].ctx, 'jump to Section Two to skip'), p[0].ctx === '' || { detail: p[0].ctx }, p[2].ctx === '' || { detail: p[2].ctx });
  });
  await check('places: list items and table cells are named; comments are not searched', () => {
    const p = matchPlaces(EXPORT({ header: 'Draft' }), 'Name');
    const got = p.map((x) => `${x.kind}:${x.label}:${x.ctx}`).join(' | ');
    return got === 'list:list item:Name every version. | table:Table 1 r1c1:' || { detail: got };
  });
  await check('places: a comment marker in the text does not break a match across it', () => {
    const p = matchPlaces(EXPORT({ header: 'Draft' }), 'measurement passes.');
    return (p.length === 1 && p[0].label === '¶10 Normal') || { detail: JSON.stringify(p) };
  });
  await check('places: a match says whether it opens or closes its paragraph', () => {
    const end = matchPlaces(EXPORT({ header: 'Draft' }), 'measurement passes.')[0];
    const mid = matchPlaces(EXPORT({ header: 'Draft' }), 'two measurement')[0];
    const start = matchPlaces(EXPORT({ header: 'Draft' }), 'The table below')[0];
    return both(end.last === true && end.first === false || { detail: JSON.stringify(end) }, mid.last === false && mid.first === false || { detail: JSON.stringify(mid) }, start.first === true || { detail: JSON.stringify(start) });
  });
  await check('places: text that is also in the header gives no map (its place in the find order is unknown)', () => matchPlaces(EXPORT(), 'Feature Test Document') === null || { detail: 'expected null' });
  await check('places: nothing found is an empty list, not null', () => { const p = matchPlaces(EXPORT(), 'zebra'); return (Array.isArray(p) && !p.length) || { detail: JSON.stringify(p) }; });
  await check('places: the kinds are the ones the tools offer', () => {
    const enumOf = (name) => gdocs.tools.find((t) => t.function.name === name).function.parameters.properties.in?.enum?.join();
    const bad = ['gdocs_select', 'gdocs_format', 'gdocs_write', 'gdocs_comment'].filter((n) => enumOf(n) !== MATCH_KINDS.join());
    return !bad.length || { detail: 'in enum differs on ' + bad.join(', ') };
  });

  // ── Targeting through the find bar ──
  await check('select: text in several places with no occurrence is refused, with the places, before anything is pressed', async () => {
    const h = harness();
    const r = await fails(gdocs.exec('gdocs_select', { text: 'Section Two', cursor: 'end' }, h.api));
    return both(has(r.err || '', 'matches in 3 places', '1 ¶4 contents entry', '2 ¶6 Normal', '3 ¶9 Heading 1', 'occurrence', '"heading"', 'Nothing was changed'),
      !h.stepped().length || { detail: 'stepped: ' + h.stepped() }, !h.keys.includes('ArrowRight') || { detail: 'moved the caret' });
  });
  await check('select: in:"heading" goes to the heading (match 3), wherever the find bar starts', async () => {
    const h = harness({ start: 2 });
    const r = await gdocs.exec('gdocs_select', { text: 'Section Two', in: 'heading', cursor: 'end' }, h.api);
    return both(has(r.text, 'match 3 of 3', '¶9 Heading 1', 'the others: 1 ¶4 contents entry · 2 ¶6 Normal'), h.stepped().join() === 'Enter' || { detail: 'stepped: ' + h.stepped() }, h.keys.includes('ArrowRight') || { detail: 'caret not put after the match' });
  });
  await check('select: an occurrence that is not what was meant shows where it landed', async () => {
    const h = harness();
    const r = await gdocs.exec('gdocs_select', { text: 'Section Two', occurrence: 2, cursor: 'end' }, h.api);
    return has(r.text, 'match 2 of 3 — ¶6 Normal', 'jump to Section Two to skip', '3 ¶9 Heading 1');
  });
  await check('select: in counts among its kind, and says so when there is no such match', async () => {
    const h = harness({ total: 2 });
    const r = await fails(gdocs.exec('gdocs_select', { text: 'Name', in: 'heading' }, h.api));
    const h2 = harness({ total: 2 });
    const ok = await gdocs.exec('gdocs_select', { text: 'Name', in: 'table' }, h2.api);
    return both(has(r.err || '', 'no match in a heading paragraph', '1 list item', '2 Table 1 r1c1', 'Nothing was changed'), !h.keys.some((k) => /\+f$/.test(k)) || { detail: 'opened the find bar' },
      has(ok.text, 'match 2 of 2', 'Table 1 r1c1'));
  });
  await check('select: in is refused when the find bar and the saved document disagree', async () => {
    const h = harness({ total: 4 });
    const r = await fails(gdocs.exec('gdocs_select', { text: 'Section Two', in: 'heading' }, h.api));
    return both(has(r.err || '', 'Docs finds', '4 times', 'has it 3', 'Use occurrence instead of in', 'Nothing was changed'), !h.stepped().length || { detail: 'stepped' });
  });
  await check('select: in is refused when the find bar shows no count to hold the export against', async () => {
    const h = harness({ counted: false });
    const r = await fails(gdocs.exec('gdocs_select', { text: 'Section Two', in: 'heading' }, h.api));
    return both(has(r.err || '', 'showed no match count', 'Use occurrence instead', 'Nothing was changed'), !h.stepped().length || { detail: 'stepped blind: ' + h.stepped() });
  });
  await check('select: no export (429) means no refusal and no map: the first match, as before', async () => {
    const h = harness({ html: '' });
    const r = await gdocs.exec('gdocs_select', { text: 'Section Two' }, h.api);
    const r2 = await fails(gdocs.exec('gdocs_select', { text: 'Section Two', in: 'heading' }, harness({ html: '' }).api));
    return both(has(r.text, 'match 1 of 3'), lacks(r.text, '¶'), has(r2.err || '', 'Could not work out where', 'Use occurrence instead of in', 'Nothing was changed'));
  });
  await check('select: a find bar that stays on another match is an error, not an edit there', async () => {
    const h = harness({ stuck: true });
    const r = await fails(gdocs.exec('gdocs_format', { text: 'Section Two', occurrence: 3, bold: true }, h.api));
    return both(has(r.err || '', 'stayed on match 1 of 3', 'instead of 3', 'Nothing was changed'), !h.keys.some((k) => /\+b$/.test(k)) || { detail: 'pressed bold' });
  });
  await check('format and write: the same refusal, before any formatting or typing', async () => {
    const h = harness();
    const f = await fails(gdocs.exec('gdocs_format', { text: 'Section Two', link: 'https://example.com' }, h.api));
    const h2 = harness();
    const w = await fails(gdocs.exec('gdocs_write', { before: 'Section Two', html: '<hr>' }, h2.api));
    return both(has(f.err || '', 'matches in 3 places', 'Nothing was changed'), !h.keys.some((k) => /\+k$/.test(k)) || { detail: 'opened the link box' },
      has(w.err || '', 'matches in 3 places', 'Nothing was changed'));
  });
  await check('write: before a heading by kind lands on the heading', async () => {
    const h = harness();
    const r = await gdocs.exec('gdocs_write', { before: 'Section Two', in: 'heading', html: '<hr>' }, h.api);
    return both(has(r.text, 'match 3 of 3', '¶9 Heading 1'), h.keys.some((k) => /^(?:ArrowRight )?ArrowLeft/.test(k)) || { detail: 'caret not put before the match' });
  });
  await check('comment: "Name" is a bullet and a table cell; in:"table" anchors it on the table', async () => {
    const h = harness({ total: 2 });
    const r = await fails(gdocs.exec('gdocs_comment', { text: 'Name', comment: 'Add a Units column?' }, h.api));
    const h2 = harness({ total: 2 });
    const ok = await gdocs.exec('gdocs_comment', { text: 'Name', in: 'table', comment: 'Add a Units column?' }, h2.api);
    return both(has(r.err || '', 'matches in 2 places', 'list item “Name every version.”', 'Table 1 r1c1', 'Nothing was changed'), !h.texts.includes('Add a Units column?') || { detail: 'typed the comment' },
      has(ok.text, 'match 2 of 2', 'Table 1 r1c1'));
  });
  await check('comment: the passage a thread is on comes from the export', () => {
    const spot = commentAnchor(EXPORT(), 'need a name column');
    return both(spot === 'The table below records two measurement passes.' || { detail: spot }, commentAnchor(EXPORT(), 'no such words') === '' || { detail: 'found something' });
  });
  await check('one match: no export is fetched and the result reads as before', async () => {
    let exports = 0;
    const h = harness({ total: 1 });
    const page = h.api.page;
    h.api.page = async (id, fn, args) => { if (fn.name === 'pageExport') exports++; return page(id, fn, args); };
    const r = await gdocs.exec('gdocs_select', { text: 'Alpha' }, h.api);
    return both(has(r.text, '(match 1 of 1)'), exports === 0 || { detail: `${exports} exports` });
  });

  // ── gdocs_read ──
  await check('read: a contents entry is one short line that says which heading it points at', () => {
    const s = summarize(EXPORT({ header: 'Draft' }));
    return both(has(s, '¶4 Contents entry: Section Two 2  [→ ¶9 Heading 1]', '¶5 Contents entry: Section Three 2  [→ ¶11 Heading 1]'), lacks(s, 'link "Section Two" → #h.e70fw76qd5ib'));
  });
  await check('read: a contents page number below what the page breaks allow is flagged stale', () => {
    const s = summarize(EXPORT());
    const line = s.split('\n').find((l) => l.startsWith('¶3 ')) || '';
    const fine = s.split('\n').find((l) => l.startsWith('¶4 ')) || '';
    return both(has(line, 'Section One 1', 'stale page number', 'Update table of contents'), lacks(fine, 'stale'));
  });
  await check('read: a heading that ends in a number is not taken for a page number', () => {
    const s = summarize('<html><body><p><a href="#h.c1">Chapter 1</a></p><hr style="page-break-before:always;display:none;"><h1 id="h.c1">Chapter 1</h1></body></html>');
    return both(has(s, '¶1 Contents entry: Chapter 1  [→ ¶2 Heading 1]', '— page break —'), lacks(s, 'stale'));
  });
  await check('read: a link to a bookmark says where the bookmark is: the same paragraph', () =>
    has(summarize(EXPORT({ bookmark: 'intro' })), 'link "jump to Section Two" → #id.n9r5mwy987lj (bookmark in ¶6 Normal, this same paragraph)'));
  await check('read: … on the contents entry', () => {
    const s = summarize(EXPORT({ bookmark: 'contents' }));
    return has(s, '(bookmark in ¶4 Contents entry)', '¶4 Contents entry: Section Two 2  [→ ¶9 Heading 1; bookmark id.n9r5mwy987lj]');
  });
  await check('read: … on the heading', () => {
    const s = summarize(EXPORT({ bookmark: 'heading' }));
    return has(s, '(bookmark in ¶9 Heading 1)', '¶9 Heading 1 #h.e70fw76qd5ib: Section Two', 'bookmark id.n9r5mwy987lj');
  });
  await check('read: … in an empty paragraph, which no other line shows', () => {
    const s = summarize(EXPORT({ bookmark: 'empty' }));
    return has(s, '(bookmark in an empty paragraph before ¶9 Heading 1)', 'Bookmarks on no text: id.n9r5mwy987lj (in an empty paragraph before ¶9 Heading 1)');
  });
  await check('read: … between two blocks', () => {
    const s = summarize('<html><body><p>See <a href="#id.x">below</a>.</p><a id="id.x"></a><h1 id="h.a">Part</h1><p><a id="id.y"></a></p></body></html>');
    return has(s, 'link "below" → #id.x (bookmark just before ¶2 Heading 1)', 'Bookmarks on no text: id.x (just before ¶2 Heading 1), id.y (at the very end, on no text)');
  });
  await check('read: a link to a bookmark that is gone says so', () => has(summarize(EXPORT()), 'link "the appendix" → #id.gone (in-doc; no such heading or bookmark in the export)'));
  await check('read: what is very likely unintended is said once at the top', () => {
    const top = (o) => summarize(EXPORT(o)).split('\n\n')[0];
    return both(
      has(top({ bookmark: 'intro' }), 'Worth checking:', '! link "jump to Section Two" in ¶6 points at a bookmark in that same paragraph', '! link "the appendix" points at #id.gone, which is not in the document', '! the contents list a page number that the page breaks rule out'),
      has(top({ bookmark: 'contents' }), '! bookmark id.n9r5mwy987lj is on a contents entry (¶4), not on the heading that entry lists'),
      lacks(top({ bookmark: 'heading' }), 'same paragraph', 'contents entry (¶4)'));
  });
  await check('read: a document with nothing odd has no such section', () =>
    lacks(summarize('<html><body><p><a href="#h.a">Intro</a></p><h1 id="h.a">Intro</h1><p>Text with a <a href="#id.b">link</a>.</p><h2 id="h.c">More<a id="id.b"></a></h2></body></html>'), 'Worth checking'));
  await check('write: a paste is read back block by block from the export', () => {
    const all = pastedBlocks('<h1>Section One</h1><ul><li>Keep headings consistent.</li></ul><table><tr><td>Alpha</td><td>12</td></tr></table>', EXPORT());
    const some = pastedBlocks('<p>Name every <b>version</b>.</p><p>Never pasted at all</p>', EXPORT());
    return all.total === 4 && !all.missing.length && some.missing.length === 1 && some.missing[0] === 'Never pasted at all' ? true : { detail: JSON.stringify({ all, some }) };
  });
  await check('read: duplicate table-of-contents entries are flagged under Worth checking', () => {
    const dup = EXPORT({ header: 'Draft' }).replace('Section Three</a></span><span class="c4"><a class="c7" href="#h.gxfmzgv3isyl">&nbsp;&nbsp;&nbsp;2</a></span></p>',
      'Section Three</a></span><span class="c4"><a class="c7" href="#h.gxfmzgv3isyl">&nbsp;&nbsp;&nbsp;2</a></span></p>' + toc('h.3gbn9yp98eqe', 'Section One', 2));
    return has(summarize(dup).split('\n\n')[0], 'Worth checking:', 'duplicate table-of-contents entries');
  });
  await check('read: equations (dimensionless img) are counted separately from dimensioned images', () => {
    const s = summarize('<html><body><p><span style="width:192pt;height:65pt"><img src="x.png"></span></p><p><img src="eq.png"></p></body></html>');
    return has(s.split('\n\n')[0], '1 image (+ 1 equation/unloaded img)');
  });
  await check('read: paragraph numbers are the ones the places use', () => {
    const s = summarize(EXPORT({ header: 'Draft' }));
    return has(s, '¶6 Normal: Google Docs has become', '¶9 Heading 1 #h.e70fw76qd5ib: Section Two', '¶10 Normal: The table below records');
  });
  // ── Plan F1 (1.25.0 export): pages outline, table cells one by one ──
  await check('outline: headings and contents entries (with their page numbers) in order', () => {
    const o = docOutline(EXPORT({ header: 'Draft' }));
    const heads = o.heads.map((h) => `${h.kind}:${h.text}`).join(' | ');
    const toc = o.contents.map((c) => `${c.text}@${c.page}→${c.id}`).join(' | ');
    return both(heads === 'Title:Feature Test Document | Subtitle:November 30, 2026 | Heading 1:Section One | Heading 1:Section Two | Heading 1:Section Three' || { detail: heads },
      toc === 'Section One@1→h.3gbn9yp98eqe | Section Two@2→h.e70fw76qd5ib | Section Three@2→h.gxfmzgv3isyl' || { detail: toc });
  });
  await check('cellLooks: bold header cells, plain body cells, backgrounds', () => {
    const html = EXPORT().replace('<td class="c11"><p class="c2"><span class="c1">Name', '<td class="c11" style="background-color:#cfe2f3"><p class="c2"><span class="c1">Name');
    const g = cellLooks(html, 1);
    const got = g.map((r) => r.map((c) => `${c.bold ? 'B' : '-'}${c.bg || ''}`).join(',')).join(' / ');
    return (got === 'B#cfe2f3,B / -,-' && cellLooks(html, 2) === null) || { detail: got };
  });
  await check('table format: each cell found by its own text and formatted; no Shift+Arrow selection', async () => {
    // The export after: row 1 bold (already), nothing else changed. "Name" is also a bullet: match 2.
    const h = harness({ total: 2 });
    const fmt = [];
    const exec = h.api.exec;
    h.api.exec = async (n, a) => { fmt.push(n); return exec(n, a); };
    const page = h.api.page;
    let pressed = false;
    h.api.page = async (id, fn, args) => (fn.name === 'pagePressed' ? pressed : page(id, fn, args));
    const keys = h.api.keys;
    h.api.keys = async (id, k) => { await keys(id, k); if (/\+b$/.test(k)) pressed = !pressed; };
    const r = await gdocs.exec('gdocs_table', { table: 1, action: 'format', scope: 'row', row: 1, bold: true }, h.api);
    return both(has(r.text, 'Formatted table 1 row (r1c1..r1c2), 2 cells one by one: bold', 'checked in the export for every cell'),
      has(h.texts.join('|'), 'Name|Value'), !h.keys.some((k) => /Shift\+Arrow/.test(k)) || { detail: 'selected with Shift+Arrow: ' + h.keys.join(' ') });
  });
  await check('table format: a cell outside the range that changed is reported', async () => {
    let n = 0;
    const plain = EXPORT();
    const spilled = plain.replace('<span>Alpha</span>', '<span class="c1">Alpha</span>');
    const h = harness({ total: 1, html: plain });
    const page = h.api.page;
    h.api.page = async (id, fn, args) => (fn.name === 'pageExport' ? { body: n++ ? spilled : plain } : fn.name === 'pagePressed' ? null : page(id, fn, args));
    const r = await fails(gdocs.exec('gdocs_table', { table: 1, action: 'format', scope: 'cell', row: 1, col: 2, bold: true }, h.api));
    return has(r.err || '', 'but the export shows', 'r2c1 turned bold');
  });
  await check('read: flags inconsistent same-level headings, fragmented non-body font runs, and summarizes fonts', () => {
    const html = `<html><head><style>
      .body{font-family:"Figtree"} .merri{font-family:"Merriweather"} .play{font-family:"Playfair Display";font-size:36pt} .hbold{font-family:"Figtree";font-weight:700}
    </style></head><body>
      <p class="title"><span class="play">Feature Test Document</span></p>
      <p><span class="body">Intro body text here in Figtree. </span><span class="merri">The small details collected here</span><span class="body"> matter a lot</span><span class="merri">, and you can check them.</span></p>
      <h1 id="h.1"><span>Section One</span></h1>
      <p><span class="body">This second body paragraph establishes Figtree clearly as the document body font across the whole page.</span></p>
      <h1 id="h.2"><span class="hbold">Section Two</span></h1>
      <h1 id="h.3"><span class="hbold">Section Three</span></h1>
    </body></html>`;
    const s = summarize(html);
    const top = s.split('\n\n')[0];
    return both(
      has(top, 'Fonts: body Figtree', 'Playfair Display', 'Merriweather'),
      has(top, 'Worth checking:', 'Heading 1 paragraphs have inconsistent formatting', 'font "Merriweather" is split across 2 non-contiguous runs in ¶2'),
    );
  });
  await check('read: contiguous non-body font run is not flagged as fragmented', () => {
    const html = `<html><head><style>.body{font-family:"Figtree"} .merri{font-family:"Merriweather"}</style></head><body>
      <p><span class="body">First sentence. </span><span class="merri">One complete Merriweather sentence.</span><span class="body"> Last sentence.</span></p>
    </body></html>`;
    return lacks(summarize(html), 'non-contiguous runs');
  });
  await check('read: format audit returns structure, flags, and PDF fallback note in one call', async () => {
    const h = harness({ html: EXPORT({ header: 'Draft' }) });
    const r = await gdocs.exec('gdocs_read', { format: 'audit' }, h.api);
    return has(r.text, '=== Document structure & formatting ===', '=== Printed pages & pagination (PDF) ===', 'Share permissions and named version history');
  });
  await check('gdocs_format: auto-disambiguates TOC/headings, dry_run reports all, and multi-edit applies valid edits partially', async () => {
    const html = EXPORT({ header: 'Draft' });
    const tocOnlyHtml = `<html><body style="max-width:468pt;padding:72pt">${toc('h.4', 'Appendix Alpha', 3)}<h1 id="h.4"><span>Appendix Alpha</span></h1><p><span>Standalone body.</span></p></body></html>`;
    // Appendix Alpha matches TOC + Heading 1 -> auto-skips TOC even for non-heading bold:true.
    const pToc = planFormatEdits(tocOnlyHtml, [{ text: 'Appendix Alpha', bold: true }]);
    // Section Two with style:"heading1" matches TOC + intro body + Heading 1 -> auto-picks Heading 1.
    // Section Two with bold:true (non-heading style) still matches intro body + Heading 1 -> ambiguous.
    const p = planFormatEdits(html, [
      { text: 'Section Two', style: 'heading1' },
      { text: 'Section Two', bold: true },
      { text: 'Section One', occurrence: 9, bold: true },
    ]);
    const h = harness({ html });
    const dry = await gdocs.exec('gdocs_format', {
      dry_run: true,
      edits: [
        { text: 'Section Two', style: 'heading1' },
        { text: 'Section Two', bold: true },
      ],
    }, h.api);
    // All-bad batch still throws with zero mutations.
    const allBad = await fails(gdocs.exec('gdocs_format', {
      edits: [
        { text: 'Section Two', bold: true },
        { text: 'Section One', occurrence: 9, bold: true },
      ],
    }, h.api));
    const keysBeforePartial = h.keys.length;
    // Mixed valid + invalid batch applies the valid edit and skips only the invalid one.
    const partial = await gdocs.exec('gdocs_format', {
      edits: [
        { text: 'Section Two', style: 'heading1' },
        { text: 'Section One', occurrence: 9, bold: true },
      ],
    }, h.api);
    return both(
      pToc.items[0].ok && pToc.items[0].auto === 'skipped contents entry' || { detail: JSON.stringify(pToc.items[0]) },
      p.items[0].ok && p.items[0].auto === 'preferred heading match' || { detail: JSON.stringify(p.items[0]) },
      !p.items[1].ok && !p.items[2].ok || { detail: JSON.stringify(p.issues) },
      has(dry.text, 'Dry run (nothing was changed): 1/2 ready, 1 need disambiguation/fixes', 'auto: preferred heading match', 'NEEDS FIX'),
      has(allBad.err || '', 'Multi-edit format pre-check found 2 issues — nothing was changed', 'edits[0] ("Section Two")', 'edits[1] ("Section One")'),
      keysBeforePartial === 0 || { detail: 'expected zero keys on dry_run/all-bad pre-check, got ' + h.keys.join(' ') },
      has(partial.text, 'Applied 1/2 format edits (appliedCount=1); 1 skipped in pre-check', 'Skipped (did NOT run):', 'edits[1] ("Section One")'),
    );
  });
  await check('summarize: preserves Comments & suggestions summary and tail cards when middle outline is truncated', async () => {
    const filler = Array.from({ length: 40 }, (_, i) => `<p><span>Paragraph ${i + 1}: ${'lorem ipsum dolor sit amet '.repeat(8)}</span></p>`).join('');
    const html = `<html><body style="max-width:468pt;padding:72pt">${filler}<div><p><a id="cmnt1">[a]</a><span>Please double-check this figure.</span></p></div></body></html>`;
    const s = summarize(html, { title: 'Long Doc', threads: ['Add: "extra note"', 'Replace: "old" with "new"'] }, { max: 1800 });
    return has(
      s,
      'Comments & suggestions: 1 unresolved comment thread in export; 2 pending suggestion cards visible on screen',
      'middle truncated',
      'Comments in the export (1, unresolved only):',
      'Comment/suggestion cards on screen (2):',
      'Add: "extra note"',
    );
  });
  await check('gdocs_format: refuses paragraph style/list on substring match unless confirm_paragraph:true', async () => {
    const html = `<html><body><p><span>Google Docs has become the workspace where you can jump to Section Two to skip ahead.</span></p></body></html>`;
    const h = harness({ html, total: 1 });
    const refused = await fails(gdocs.exec('gdocs_format', { text: 'Section Two', style: 'heading1' }, h.api));
    const plan = planFormatEdits(html, [{ text: 'Section Two', style: 'heading1' }, { text: 'Section Two', style: 'heading1', confirm_paragraph: true }]);
    const h2 = harness({ html, total: 1 });
    const allowed = await gdocs.exec('gdocs_format', { text: 'Section Two', style: 'heading1', confirm_paragraph: true }, h2.api);
    return both(
      has(refused.err || '', 'Refused paragraph-level formatting (style="heading1")', 'substring inside ¶1 Normal', 'confirm_paragraph:true', 'Nothing was changed'),
      !h.keys.some((k) => /Alt\+1/.test(k)) || { detail: 'applied heading shortcut despite refusal' },
      !plan.items[0].ok && plan.items[1].ok || { detail: JSON.stringify(plan.items) },
      has(allowed.text, 'Done:', 'style heading1'),
    );
  });
  await check('gdocs_select: in:"heading" narrows cleanly even when text also appears in the Header', async () => {
    // EXPORT() has "Feature Test Document" in both the Header div and ¶1 Title.
    const d = matchPlacesDetailed(EXPORT(), 'Feature Test Document');
    const hBodyOnly = harness({ html: EXPORT(), total: 1 });
    const r1 = await gdocs.exec('gdocs_select', { text: 'Feature Test Document', in: 'heading' }, hBodyOnly.api);
    // When Docs' find bar includes the header (total=2) and match 1 has Normal text style, step to match 2 (Title).
    let curMatch = 1;
    const hWithHeader = harness({ html: EXPORT(), total: 2 });
    const origPage = hWithHeader.api.page;
    hWithHeader.api.page = async (id, fn, args) => {
      if (fn.name === 'pageToolbar' && args[0] === 'Styles') return curMatch === 1 ? 'Normal text' : 'Title';
      const v = await origPage(id, fn, args);
      if (fn.name === 'pageFindCount' && v?.cur) curMatch = v.cur;
      return v;
    };
    const r2 = await gdocs.exec('gdocs_select', { text: 'Feature Test Document', in: 'heading' }, hWithHeader.api);
    return both(
      d.headerHits === 1 && d.places.length === 1 && d.places[0].kind === 'heading' || { detail: JSON.stringify(d) },
      has(r1.text, 'match 1 of 1', '¶1 Title'),
      has(r2.text, 'match 2 of 2', '¶1 Title'),
    );
  });
  await check('summarize & verifyDocClaims: inherits CSS fonts/sizes, separates multi-para cells, flags duplicates/empty styled, and verifies claims', async () => {
    const html = `<html><head><style>
      body{font-family:"Roboto";font-size:11pt}
      .title{font-family:"Playfair Display";font-size:36pt}
      .b{font-weight:700} .blue{color:#1155cc}
    </style></head><body>
      <p><span>Feature Test Document</span></p>
      <p class="title"><span>Feature Test Document</span></p>
      <p class="subtitle"><span></span></p>
      ${toc('h.1', 'Section One', 1)}
      ${toc('h.2', 'Section Two', 2)}
      <h1 id="h.1"><span>Section One</span></h1>
      <p><span class="b">Bold</span> and <span class="blue">Blue</span> text.</p>
      <h1 id="h.2"><span>Section Two</span></h1>
      <table><tr><td colspan="2"><p><span>Total units</span></p><p><span>59</span></p></td></tr></table>
    </body></html>`;
    const s = summarize(html, { title: 'Feature Test Document', threads: ['Add: "a"', 'Delete: "b"', 'Replace: "c" with "d"'] });
    const v = verifyDocClaims(html, [
      'Bold: bold',
      'Blue:#1155cc',
      { text: 'Feature Test Document', in: 'heading', font: 'Playfair Display', size: 36 },
      { text: 'Bold', font: 'Roboto', size: 11 },
      'Merged:r1c1-c2',
      'TOClinks:2',
      'Suggestions:3',
    ], { title: 'Feature Test Document', threads: ['Add: "a"', 'Delete: "b"', 'Replace: "c" with "d"'] });
    return both(
      has(s, '36pt; Playfair Display', '11pt; Roboto', 'Total units ⏎ 59', 'duplicate consecutive paragraphs', '1 empty paragraph still carry heading/title style (1 Subtitle)'),
      v.passed === 7 && v.failed === 0 || { detail: v.text },
      has(v.text, 'PASS  1.', 'PASS  5. Merged r1c1-r1c2 (Table 1)', 'Total units ⏎ 59', 'Health warnings:', 'duplicate consecutive paragraphs', 'empty styled paragraph'),
      findDuplicateParagraphs(html).length === 1 || { detail: 'expected 1 dup' },
      emptyStyledParagraphs(html).length === 1 || { detail: 'expected 1 empty styled' },
    );
  });
  await check('verify: a link inside its span counts, and key=value claims read as attributes', () => {
    // The shape of the logged wishlist export: <span><a href>name</a></span>, then the price.
    const html = `<html><head><style type="text/css">.c0{color:#1155cc;text-decoration:underline}.c1{font-size:12pt;font-family:"Figtree"}.c5{font-size:12pt;font-family:"Figtree"}</style></head><body>
      <p><span class="c5"><a class="c0" href="https://www.google.com/url?q=https://nanoleaf.me/p?variant%3D46048147276010&amp;sa=D&amp;usg=x">Shapes Standard Mounting Tape</a></span><span class="c1">&nbsp;- $12.99</span></p>
      <p><span class="c1">Plain line</span></p></body></html>`;
    const v = verifyDocClaims(html, ['Shapes Standard Mounting Tape: link', 'Shapes Standard Mounting Tape: link variant=46048147276010', 'Shapes Standard Mounting Tape: font=Figtree', 'Plain line: link'], {});
    return both(
      v.passed === 3 && v.failed === 1 || { detail: v.text },
      has(v.text, 'FAIL  4. Plain line: link'),
    );
  });
  await check('gdocs_table merge: idempotent when already merged and supports atomic cells/text rewrite', async () => {
    let cellText = '<p><span>Total units</span></p><p><span>59</span></p>';
    const htmlFn = () => `<html><body><table><tr><td><p><span>Item</span></p></td><td><p><span>Qty</span></p></td></tr><tr><td colspan="2">${cellText}</td></tr></table></body></html>`;
    const h = harness({ total: 1 });
    const origPage = h.api.page;
    h.api.page = async (id, fn, args) => (fn.name === 'pageExport' ? { body: htmlFn() } : origPage(id, fn, args));
    const origInsert = h.api.insertText;
    h.api.insertText = async (id, t) => {
      await origInsert(id, t);
      if (t === 'Total units: 59') cellText = '<p><span>Total units: 59</span></p>';
    };
    const r = await gdocs.exec('gdocs_table', { table: 1, action: 'merge', row: 2, col: 1, end_row: 2, end_col: 2, text: 'Total units: 59' }, h.api);
    return both(
      has(r.text, 'already merged (colspan 2, rowspan 1)', 'and set r2c1', 'Cell r2c1 text: "Total units: 59"'),
      !h.texts.includes('Merge cells') || { detail: 'should not have re-run Merge cells when already merged' },
    );
  });
  return out.sort((a, b) => a.pass - b.pass);
};
