// The live benchmark's own parts (bench/) that need no browser and no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { unzip } from '../../bench/verify/zip.mjs';
import { parseXml, all, textOf } from '../../bench/verify/xml.mjs';
import { readDocx } from '../../bench/verify/docx.mjs';
import { fadesIn, findId, roleIn } from '../../bench/verify/google.mjs';
import { readDocPage } from '../../bench/verify/docpage.mjs';
import { imageSize } from '../../bench/verify/image.mjs';
import { serve } from '../../bench/server.mjs';
import web from '../../bench/tasks/web.mjs';
import google from '../../bench/tasks/google.mjs';

function zip(files) {
  const parts = [], heads = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text)), n = Buffer.from(name), local = Buffer.alloc(30), head = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(n.length, 26);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(8, 10); head.writeUInt32LE(data.length, 20); head.writeUInt16LE(n.length, 28); head.writeUInt32LE(at, 42);
    parts.push(local, n, data); heads.push(head, n); at += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(heads), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

test('xml: entities, attributes with >, comments and nesting', () => {
  const x = parseXml('<?xml version="1.0"?><a t="1 &gt; 0 > x"><!-- <b/> --><b>x &amp; &#233;</b><b/></a>');
  assert.equal(all(x, 'b').length, 2);
  assert.equal(textOf(x), 'x & é');
  assert.equal(all(x, 'a')[0].attrs.t, '1 > 0 > x');
});

test('docx: formatting comes from the defaults, the style and the run; suggestions, spans and breaks are kept apart', () => {
  const d = readDocx(zip({
    'word/styles.xml': '<w:styles><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="normal"/></w:style><w:style w:type="paragraph" w:styleId="H"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b w:val="1"/><w:sz w:val="40"/></w:rPr></w:style></w:styles>',
    'word/document.xml': `<w:document><w:body>
      <w:p><w:r><w:t>Plain </w:t></w:r><w:ins><w:r><w:t>new </w:t></w:r></w:ins><w:del><w:r><w:delText>old</w:delText></w:r></w:del><w:r><w:rPr><w:b w:val="0"/><w:shd w:fill="FFFF00"/></w:rPr><w:t>marked</w:t></w:r></w:p>
      <w:p><w:pPr><w:pStyle w:val="H"/><w:pageBreakBefore w:val="1"/></w:pPr><w:bookmarkStart w:name="two"/><w:r><w:t>Head</w:t></w:r></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>a</w:t></w:r></w:p></w:tc><w:tc><w:p/></w:tc></w:tr><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p/></w:tc></w:tr></w:tbl>
      <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:bottom="1440" w:left="1440" w:right="1440"/></w:sectPr></w:body></w:document>`,
  }));
  const [p, h] = d.blocks;
  assert.equal(p.text, 'Plain new marked');
  assert.deepEqual(p.runs.map((r) => [r.font, r.size, !!r.bold, !!r.ins, !!r.del, r.back]), [['Arial', 11, false, false, false, undefined], ['Arial', 11, false, true, false, undefined], ['Arial', 11, false, false, true, undefined], ['Arial', 11, false, false, false, 'ffff00']]);
  assert.deepEqual([h.style, h.breakBefore, h.bookmarks, h.runs[0].bold, h.runs[0].size], ['heading 1', true, ['two'], true, 20]);
  assert.deepEqual(d.tables[0].rows.map((r) => r.map((c) => c.span)), [[1, 1], [2]]);
  assert.equal(d.page.width, 8.5);
  assert.throws(() => unzip(Buffer.from('<html>not a zip at all, but long enough</html>')), /Not a zip/);
});

test('the link in the answer is used before one from the log, and an answer without one is known as such', () => {
  const id = 'A'.repeat(44), other = 'B'.repeat(44), log = { log: [{ type: 'tool', url: `https://docs.google.com/document/d/${other}/edit` }] };
  assert.deepEqual(findId('document', { answer: `Done: https://docs.google.com/document/d/${id}/edit?usp=sharing`, log }), { id, shared: true });
  assert.deepEqual(findId('document', { answer: 'Done.', log }), { id: other, shared: false });
  assert.equal(findId('spreadsheets', { answer: '', log }).id, '');
});

test('what someone without an account may do, and which slides fade, as Google writes them', () => {
  const can = (list) => `'\\x5b\\x22docs.security.access_capabilities\\x22,${list},null,1,0\\x5d'`;
  assert.equal(roleIn(can('1,1,1,1,1,0,0')), 'editor');
  assert.equal(roleIn(can('1,1,1,0,0,0,0')), 'commenter');
  assert.equal(roleIn(can('1,0,0,0,0,0,0')), 'viewer');
  assert.equal(roleIn('<p>Sign in</p>'), '?');
  const fade = (id) => `[[[[[[0,0.0,0.0,0.0,0.5,0],[0,0.0,1.0,0.5,1.0,0]],"${id}",500,0,0,true,true,0,500,1000],[[[0,1.0,0.0,0.0,0.5,0]],"p",500,0,2,false,true,1,500,1000]],500,1000]],true,1000]`;
  assert.deepEqual(fadesIn(`docData: [["p",0,"A \\"deck\\"",[],[],[],[],${fade('p')},["p"],""],["h1_0_1",1,"",[],[],[],[],[[],false,1000],[],""],["h1_0_2",2,"C",[],[],[],[],${fade('h1_0_2')},[],""]]`), [true, false, true]);
});

test("a Doc's page tells checklists, ticks and resolved comments", () => {
  const list = (id, kind) => ({ ty: 'ae', et: 'list', id, epm: { le_nb: { nl_0: { b_gt: kind } } } }), item = (si, id, on) => ({ ty: 'as', st: 'list', si, ei: si, sm: { ls_id: id, ls_c: { c_cs: on } } });
  const mark = (si, ei, id) => ({ ty: 'as', st: 'doco_anchor', si, ei, sm: { das_a: { cv: { op: 'set', opValue: [id] } } } });
  const model = { parts: [{ commands: [{ ty: 'is', ibi: 1, s: 'Do\nDone\nDot\n\x10\x12\x1cAlpha\n\x11' }, list('c', 17), list('b', 0), item(3, 'c', 0), item(8, 'c', 1), item(12, 'b'), mark(1, 2, 'k1'), mark(16, 20, 'k2')] }] };
  assert.deepEqual(readDocPage(`<script>DOCS_modelChunk = ${JSON.stringify(model)}; DOCS_modelChunkLoadStart = 1</script>`), {
    checks: [{ text: 'Do', ticked: false }, { text: 'Done', ticked: true }], threads: [{ id: 'k1', on: 'Do', table: false }, { id: 'k2', on: 'Alpha', table: true }] });
  assert.equal(readDocPage('<p>Sign in</p>'), null);
});

test('image sizes', () => {
  const png = Buffer.alloc(33); png.writeUInt32BE(0x89504e47, 0); png.writeUInt32BE(640, 16); png.writeUInt32BE(480, 20);
  assert.deepEqual(imageSize(png), { width: 640, height: 480 });
  assert.equal(imageSize(Buffer.alloc(40)), null);
});

test('tasks: names are unique, limits are set, and an untouched page earns nothing', async () => {
  const tasks = [...google, ...web];
  assert.equal(new Set(tasks.map((t) => t.id)).size, tasks.length);
  for (const t of tasks) assert.ok(t.prompt.length > 20 && t.minutes > 0 && t.cost > 0 && t.cost < 1, t.id);
  for (const t of google) assert.doesNotMatch(t.prompt, /@(?!example\.com|mention)\w/, `${t.id} names an address that could be somebody's`);
  for (const t of web) {
    let passed = [];
    try { passed = (await t.checks({ state: {}, answer: '', run: {} })).filter((c) => c.ok); } catch {}
    assert.deepEqual(passed.map((c) => c.name), [], t.id);
  }
});

test('the server hands out the task pages only, and keeps what the page says', async () => {
  const s = await serve(web[0].page, web[0].read), at = (p) => new URL(p, s.url);
  try {
    assert.match(await (await fetch(s.url)).text(), /__bench/);
    for (const p of ['/bench/.local/token.json', '/test/%2e%2e/bench/.local/token.json', '/CLAUDE.md', '/src/panel/sidepanel.js']) assert.equal((await fetch(at(p))).status, 404, p);
    await fetch(at('/__bench'), { method: 'POST', body: '{"step":2}' });
    assert.deepEqual(s.seen.state, { step: 2 });
  } finally { s.close(); }
});
