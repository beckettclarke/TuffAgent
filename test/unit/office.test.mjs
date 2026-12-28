// Word, Excel, PowerPoint and EPUB files read as text (office.js), and the two
// places that use it: a file picked in the panel and a link read by get_text.
import '../helpers/stub-chrome.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildXlsxBytes, buildZip } from '../../src/formats/xlsx.js';
import { dateFormat, officeKind, officeText, partPath, serialDate } from '../../src/formats/office.js';
import { readableKind } from '../../src/panel/inputs.js';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const rel = (id, type, target, more = '') => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"${more}/>`;
const rels = (...r) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${r.join('')}</Relationships>`;
const zip = (o) => buildZip(Object.entries(o).map(([name, data]) => ({ name, data })));
const p = (t, pr = '') => `<w:p>${pr ? `<w:pPr>${pr}</w:pPr>` : ''}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;

const docx = (body, extra = {}) => zip({
  '_rels/.rels': rels(rel('rId1', 'officeDocument', 'word/document.xml')),
  'docProps/core.xml': '<cp:coreProperties xmlns:dc="d"><dc:title>Lease &amp; terms</dc:title><dc:creator>Ana</dc:creator></cp:coreProperties>',
  'word/document.xml': `<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`,
  'word/_rels/document.xml.rels': rels(rel('rId1', 'styles', 'styles.xml'), rel('rId2', 'footnotes', 'footnotes.xml'), rel('rId3', 'comments', 'comments.xml'), rel('rId9', 'hyperlink', 'https://a.test/x?a=1&amp;b=2', ' TargetMode="External"')),
  'word/styles.xml': `<w:styles ${W}><w:style w:type="paragraph" w:styleId="Kop2"><w:name w:val="heading 2"/></w:style></w:styles>`,
  ...extra,
});

test('officeKind: by type, or by name when the type is a generic one', () => {
  assert.equal(officeKind({ name: 'a.docx' }), 'docx');
  assert.equal(officeKind({ name: 'A.XLSM', type: '' }), 'xlsx');
  assert.equal(officeKind({ name: 'x', type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), 'pptx');
  assert.equal(officeKind({ name: 'x', type: 'application/epub+zip' }), 'epub');
  assert.equal(officeKind({ name: 'a.docx', type: 'application/octet-stream' }), 'docx');
  assert.equal(officeKind({ name: 'a.docx', type: 'text/html; charset=utf-8' }), null, 'a page about the file');
  assert.equal(officeKind({ name: 'a.zip', type: 'application/zip' }), null);
  assert.equal(officeKind({ name: 'old.doc', type: 'application/msword' }), null);
  assert.equal(readableKind({ name: 'a.docx' }), 'office');
  assert.equal(readableKind({ name: 'a.zip' }), null);
  assert.equal(partPath('ppt/slides/slide1.xml', '../notesSlides/n%201.xml'), 'ppt/notesSlides/n 1.xml');
  assert.equal(partPath('word/document.xml', '/word/styles.xml'), 'word/styles.xml');
});

test('Word: headings, lists, tables, links, notes and comments; deleted text and repeats left out', async () => {
  const body = [
    p('Lease', '<w:pStyle w:val="Title"/>'), p('Rent', '<w:pStyle w:val="Kop2"/>'),
    '<w:p><w:r><w:t>Pay </w:t></w:r><w:r><w:t>$1,200</w:t></w:r><w:del><w:r><w:delText>$900</w:delText></w:r></w:del><w:r><w:tab/><w:t>monthly &lt;net&gt;</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>',
    p('Heat', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr>'),
    '<w:p><w:hyperlink r:id="rId9"><w:r><w:t>the form</w:t></w:r></w:hyperlink><w:r><w:t> is online</w:t></w:r></w:p>',
    `<w:tbl><w:tr><w:tc>${p('Month')}</w:tc><w:tc>${p('Due')}</w:tc></w:tr><w:tr><w:tc>${p('May')}${p('June')}</w:tc><w:tc><w:p/></w:tc></w:tr></w:tbl>`,
    '<w:p><w:r><mc:AlternateContent><mc:Choice><w:txbxContent><w:p><w:r><w:t>Boxed</w:t></w:r></w:p></w:txbxContent></mc:Choice><mc:Fallback><w:p><w:r><w:t>Boxed</w:t></w:r></w:p></mc:Fallback></mc:AlternateContent></w:r></w:p>',
    p('End'),
  ].join('');
  const got = await officeText(docx(body, {
    'word/footnotes.xml': `<w:footnotes ${W}><w:footnote w:type="separator" w:id="0">${p('')}</w:footnote><w:footnote w:id="2">${p('Before tax.')}</w:footnote></w:footnotes>`,
    'word/comments.xml': `<w:comments ${W}><w:comment w:id="0" w:author="Bo">${p('Check this')}</w:comment></w:comments>`,
  }), 'docx');
  assert.equal(got.title, 'Lease & terms');
  assert.equal(got.author, 'Ana');
  assert.deepEqual(got.warnings, []);
  assert.equal(got.text, `# Lease
## Rent
Pay $1,200 monthly <net>[note 2]
- Heat
the form (https://a.test/x?a=1&b=2) is online
Month | Due
May / June | 
Boxed
End

[footnotes]
[note 2] Before tax.

[comments]
- Bo: Check this`);
});

test('Excel: every sheet with row numbers and columns; dates, percents, booleans, formulas without a value', async () => {
  const bytes = zip({
    '_rels/.rels': rels(rel('rId1', 'officeDocument', '/xl/workbook.xml')),
    'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Q1 &amp; Q2" sheetId="1" r:id="rId1"/><sheet name="Notes" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': rels(rel('rId1', 'worksheet', 'worksheets/sheet1.xml'), rel('rId2', 'worksheet', 'worksheets/sheet2.xml'), rel('rId3', 'sharedStrings', 'sharedStrings.xml'), rel('rId4', 'styles', 'styles.xml')),
    'xl/sharedStrings.xml': '<sst><si><t>Item</t></si><si><r><t>Two </t></r><r><t>parts</t></r><rPh><t>no</t></rPh></si></sst>',
    'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="[$-409]d\\-mmm;@"/><numFmt numFmtId="165" formatCode="&quot;due &quot;0.00"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="10"/><xf numFmtId="165"/><xf numFmtId="22"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>
      <row r="2"><c r="A2"/></row>
      <row r="4"><c r="A4" s="1"><v>45000</v></c><c r="B4" s="2"><v>0.07</v></c><c r="C4" t="b"><v>1</v></c><c r="D4" s="3"><v>12.300000000000001</v></c><c r="E4"><f>SUM(A1:B2)</f></c><c r="F4" s="4"><v>45000.5</v></c><c r="G4" t="str"><f>A1&amp;"x"</f><v>line one
two</v></c></row></sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row><c t="inlineStr"><is><t>hi</t></is></c><c><v>5</v></c></row></sheetData></worksheet>',
  });
  const { text } = await officeText(bytes, 'xlsx');
  assert.equal(text, `[sheet 1 of 2: Q1 & Q2]
\tA\tB\tC\tD\tE\tF\tG
1\tItem\t\tTwo parts
4\t2023-03-15\t7%\tTRUE\t12.3\t=SUM(A1:B2)\t2023-03-15 12:00\tline one two

[sheet 2 of 2: Notes] (hidden)
\tA\tB
1\thi\t5`);
  // What TuffAgent writes, it reads.
  const own = await officeText(buildXlsxBytes([{ name: 'S', rows: [['a', 1], ['b', 2.5]] }]), 'xlsx');
  assert.equal(own.text, '[sheet 1 of 1: S]\n\tA\tB\n1\ta\t1\n2\tb\t2.5');
});

test('Excel dates: built-in and custom formats, the 1900 leap day, times', () => {
  assert.equal(dateFormat(14), true);
  assert.equal(dateFormat(2), false);
  assert.equal(dateFormat(170, 'yyyy-mm-dd'), true);
  assert.equal(dateFormat(170, '[h]:mm'), true);
  assert.equal(dateFormat(170, '#,##0.00 "days"'), false);
  assert.equal(dateFormat(170, '[Red]0.0'), false);
  assert.equal(dateFormat(170, 'General'), false);
  assert.equal(serialDate(1), '1900-01-01');
  assert.equal(serialDate(61), '1900-03-01');
  assert.equal(serialDate(0.75), '18:00');
  assert.equal(serialDate(0, true), '1904-01-01');
  assert.equal(serialDate(-1), null);
});

test('PowerPoint: slides in the order shown, titles, tables, speaker notes; slide numbers left out', async () => {
  const sp = (type, t) => `<p:sp><p:nvPr>${type ? `<p:ph type="${type}"/>` : ''}</p:nvPr><p:txBody><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:txBody></p:sp>`;
  const slide = (x, attrs = '') => `<p:sld xmlns:p="p" xmlns:a="a"${attrs}><p:cSld><p:spTree>${x}</p:spTree></p:cSld></p:sld>`;
  const { text } = await officeText(zip({
    'ppt/presentation.xml': '<p:presentation xmlns:r="r"><p:sldIdLst><p:sldId id="257" r:id="rId3"/><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>',
    'ppt/_rels/presentation.xml.rels': rels(rel('rId2', 'slide', 'slides/slide1.xml'), rel('rId3', 'slide', 'slides/slide2.xml')),
    'ppt/slides/slide1.xml': slide('<a:tbl><a:tr><a:tc><a:txBody><a:p><a:r><a:t>Q1</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>9</a:t></a:r></a:p></a:txBody></a:tc></a:tr></a:tbl>', ' show="0"'),
    'ppt/slides/slide2.xml': slide(`${sp('ctrTitle', 'Plan')}${sp('', 'First point')}<p:sp><p:nvPr><p:ph type="sldNum"/></p:nvPr><p:txBody><a:p><a:fld type="slidenum"><a:t>1</a:t></a:fld></a:p></p:txBody></p:sp>`),
    'ppt/slides/_rels/slide2.xml.rels': rels(rel('rId1', 'notesSlide', '../notesSlides/notesSlide1.xml')),
    'ppt/notesSlides/notesSlide1.xml': `<p:notes>${sp('hdr', 'Header')}${sp('body', 'Say hello')}</p:notes>`,
  }), 'pptx');
  assert.equal(text, '[slide 1 of 2]\n# Plan\nFirst point\nSpeaker notes: Say hello\n\n[slide 2 of 2] (hidden)\nQ1 | 9');
});

test('EPUB: chapters in reading order; copy protection is named', async () => {
  const book = {
    'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OEBPS/c.opf"/></rootfiles></container>',
    'OEBPS/c.opf': '<package xmlns:dc="d"><metadata><dc:title>The Book</dc:title><dc:creator>A. Author</dc:creator></metadata><manifest><item id="b" href="t/two.xhtml"/><item id="a" href="t/one%201.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>',
    'OEBPS/t/one 1.xhtml': '<html><head><title>x</title></head><body><h1>One</h1><p>It was&nbsp;a <i>dark</i>\n night.</p><script>no()</script></body></html>',
    'OEBPS/t/two.xhtml': '<html><body><h2>Two</h2><ul><li>a</li><li>b</li></ul></body></html>',
  };
  const got = await officeText(zip(book), 'epub');
  assert.equal(got.title, 'The Book');
  assert.equal(got.author, 'A. Author');
  assert.equal(got.text, '[section 1 of 2]\n# One\nIt was a dark night.\n\n[section 2 of 2]\n## Two\n- a\n- b');
  await assert.rejects(officeText(zip({ ...book, 'META-INF/encryption.xml': '<e><enc:CipherReference URI="OEBPS/t/two.xhtml"/></e>' }), 'epub'), /copy-protected/);
  await officeText(zip({ ...book, 'META-INF/encryption.xml': '<e><enc:CipherReference URI="OEBPS/f.otf"/></e>' }), 'epub');
});

test('a file that cannot be read says why', async () => {
  await assert.rejects(officeText(new Uint8Array([0xD0, 0xCF, 0x11, 0xE0, 0, 0]), 'docx'), /password-protected, or an old/);
  await assert.rejects(officeText(new Uint8Array(40), 'xlsx'), /not a ZIP file/);
  await assert.rejects(officeText(zip({ 'a.txt': 'x' }), 'docx'), /no document in the file/);
  await assert.rejects(officeText(zip({ 'a.txt': 'x' }), 'pptx'), /no presentation in the file/);
});

test('read_context returns the text of a picked Office file', async () => {
  const { setUserFiles, userFileText } = await import('../../src/tools/tools.js');
  const b64 = (b) => Buffer.from(b).toString('base64');
  setUserFiles([{ name: 'Lease.docx', type: '', data: b64(docx(p('Rent is due on the 1st.'))) }, { name: 'bad.xlsx', type: '', data: b64(new Uint8Array(30)) }, { name: 'none.docx', data: b64(docx('')) }]);
  assert.equal(await userFileText('lease.docx'), 'Rent is due on the 1st.');
  assert.match(await userFileText('none.docx'), /no text in this file/);
  await assert.rejects(userFileText('bad.xlsx'), /Couldn't read "bad\.xlsx": not a ZIP file\. Ask the user/);
  setUserFiles([]);
});

test('get_text urls reads an Office link, by type or by name; a sign-in page in its place is read as a page', async () => {
  const { readUrls } = await import('../../src/tools/reader.js');
  await import('../../src/tools/tools.js'); // connects the extractor
  const read = async (body, headers, url = 'https://f.test/get?id=1') => (await readUrls({ urls: [url] }, {
    fetchFn: async () => new Response(body, { headers }), extract: () => ({ title: 'Sign in', lines: ['Sign in to go on'], stats: { textChars: 16 } }),
  })).text;
  const file = docx(p('Clause four.'));
  assert.match(await read(file, { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), /Lease & terms[\s\S]*Clause four\./);
  assert.match(await read(file, { 'content-type': 'application/octet-stream', 'content-disposition': "attachment; filename*=UTF-8''my%20lease.docx" }), /Clause four\./);
  assert.match(await read(file, { 'content-type': 'application/zip' }, 'https://f.test/a/lease.docx?dl=1'), /Clause four\./);
  assert.match(await read('<!doctype html><html><body>Sign in', { 'content-type': 'application/octet-stream' }, 'https://f.test/a/lease.docx'), /Sign in to go on/);
  assert.match(await read(new Uint8Array([0xD0, 0xCF, 0x11, 0xE0]), { 'content-type': 'application/octet-stream' }, 'https://f.test/a/lease.docx'), /could not be read: it is password-protected/);
  assert.match(await read(file, { 'content-type': 'application/zip' }), /not text/);
});
