// What is in a .docx, as Google Docs exports one: plain data the checks can ask about.
// Formatting is worked out the way Word does: defaults, then the paragraph's style, then the run.
import { unzip } from './zip.mjs';
import { parseXml, walk, all, first, kid, textOf } from './xml.mjs';

const val = (node, name = 'w:val') => node?.attrs[name];
const on = (node) => !!node && !['0', 'false', 'none'].includes(val(node) ?? '1');

function runProps(rPr) {
  if (!rPr) return {};
  // A suggested change of formatting keeps the old one inside it: that is what the text still has.
  const was = kid(kid(rPr, 'w:rPrChange'), 'w:rPr');
  if (was) return runProps(was);
  const out = {}, k = (t) => kid(rPr, t);
  const fonts = k('w:rFonts'), shade = k('w:shd'), mark = k('w:highlight');
  if (fonts) out.font = val(fonts, 'w:ascii') || val(fonts, 'w:hAnsi') || val(fonts, 'w:cs');
  if (k('w:sz')) out.size = +val(k('w:sz')) / 2;
  if (k('w:b')) out.bold = on(k('w:b'));
  if (k('w:i')) out.italic = on(k('w:i'));
  if (k('w:u')) out.underline = on(k('w:u'));
  if (k('w:color')) out.color = String(val(k('w:color'))).toLowerCase();
  if (shade && val(shade, 'w:fill') && val(shade, 'w:fill') !== 'auto') out.back = val(shade, 'w:fill').toLowerCase();
  if (mark && val(mark) !== 'none') out.back = String(val(mark)).toLowerCase();
  return out;
}

export function readDocx(buf) {
  const zip = unzip(buf);
  const xml = (name) => (zip.has(name) ? parseXml(zip.get(name).toString('utf8')) : null);
  const doc = xml('word/document.xml');
  if (!doc) throw new Error('No document in the export');
  const rels = new Map(all(xml('word/_rels/document.xml.rels') || { kids: [] }, 'Relationship').map((r) => [r.attrs.Id, r.attrs]));

  // Styles, with what they build on.
  const styleXml = xml('word/styles.xml'), styles = new Map();
  const defaults = runProps(first(styleXml || { kids: [] }, 'w:rPrDefault') && kid(first(styleXml, 'w:rPrDefault'), 'w:rPr'));
  for (const s of all(styleXml || { kids: [] }, 'w:style')) styles.set(s.attrs['w:styleId'], { name: val(kid(s, 'w:name')) || '', based: val(kid(s, 'w:basedOn')), type: s.attrs['w:type'], normal: s.attrs['w:default'] === '1', props: runProps(kid(s, 'w:rPr')) });
  const normal = [...styles].find(([, s]) => s.normal && s.type === 'paragraph')?.[0];
  const styleProps = (id, depth = 0) => { const s = styles.get(id); return !s || depth > 12 ? {} : { ...styleProps(s.based, depth + 1), ...s.props }; };

  // Lists: what each level's marker is.
  const numXml = xml('word/numbering.xml') || { kids: [] }, abstract = new Map(), nums = new Map();
  for (const a of all(numXml, 'w:abstractNum')) abstract.set(a.attrs['w:abstractNumId'], new Map(all(a, 'w:lvl').map((l) => [l.attrs['w:ilvl'], { format: val(kid(l, 'w:numFmt')), text: val(kid(l, 'w:lvlText')) }])));
  for (const n of all(numXml, 'w:num')) nums.set(n.attrs['w:numId'], abstract.get(val(kid(n, 'w:abstractNumId'))));

  const images = [];
  function drawing(d, para) {
    const box = kid(d, 'wp:anchor') || kid(d, 'wp:inline'), ext = kid(box, 'wp:extent'), pr = kid(box, 'wp:docPr');
    // A drawing with no picture in it (a shape) isn't an image.
    if (!box || !first(box, 'pic:pic')) return;
    const wrap = box.kids.find((k) => /^wp:wrap/.test(k.tag))?.tag.slice(3) || '';
    const file = rels.get(first(box, 'a:blip')?.attrs['r:embed'])?.Target;
    images.push({ para, inline: box.tag === 'wp:inline', wrap, alt: [pr?.attrs.descr, pr?.attrs.title].filter(Boolean).join(' '), width: +ext?.attrs.cx / 914400, height: +ext?.attrs.cy / 914400, bytes: zip.get(`word/${file}`)?.length || 0, data: zip.get(`word/${file}`) });
  }

  function paragraph(p, where) {
    const pPr = kid(p, 'w:pPr'), style = val(kid(pPr, 'w:pStyle')) || normal, base = { ...defaults, ...styleProps(style) };
    const num = kid(pPr, 'w:numPr'), out = { ...where, style: styles.get(style)?.name || style || '', runs: [], list: null, breakBefore: on(kid(pPr, 'w:pageBreakBefore')), breaks: 0, line: false, bookmarks: [], comments: [], math: '', fields: [] };
    if (num) { const level = val(kid(num, 'w:ilvl')) || '0', id = val(kid(num, 'w:numId')); if (id !== '0') out.list = { id, level: +level, ...nums.get(id)?.get(level) }; }
    if (kid(kid(pPr, 'w:pBdr'), 'w:bottom') || kid(kid(pPr, 'w:pBdr'), 'w:top')) out.border = true;
    const go = (node, ctx) => {
      for (const k of node.kids) {
        if (k.tag === 'w:r') {
          const props = { ...base, ...styleProps(val(kid(kid(k, 'w:rPr'), 'w:rStyle'))), ...runProps(kid(k, 'w:rPr')), ...ctx };
          let text = '';
          for (const x of walk(k)) {
            if (x.tag === 'w:t' || x.tag === 'w:delText') text += textOf(x);
            else if (x.tag === 'w:tab') text += '\t';
            else if (x.tag === 'w:br') { if (val(x, 'w:type') === 'page') { out.breaks++; out.breakAfterText ||= out.runs.length > 0 || !!text; } else text += '\n'; }
            else if (x.tag === 'w:drawing') drawing(x, out);
            else if (x.tag === 'v:rect' && x.attrs['o:hr'] === 't') out.line = true;
            else if (x.tag === 'w:instrText') out.fields.push(textOf(x).trim());
            else if (x.tag === 'w:commentReference') out.comments.push(val(x, 'w:id'));
          }
          if (text) out.runs.push({ text, ...props });
        } else if (k.tag === 'w:hyperlink') go(k, { ...ctx, link: k.attrs['w:anchor'] ? `#${k.attrs['w:anchor']}` : rels.get(k.attrs['r:id'])?.Target || '' });
        else if (k.tag === 'w:ins') go(k, { ...ctx, ins: true });
        else if (k.tag === 'w:del') go(k, { ...ctx, del: true });
        else if (k.tag === 'w:bookmarkStart') out.bookmarks.push(k.attrs['w:name']);
        else if (k.tag === 'w:commentRangeStart') out.comments.push(val(k, 'w:id'));
        else if (k.tag === 'm:oMath' || k.tag === 'm:oMathPara') out.math += textOf(k);
        else if (k.tag === 'w:fldSimple') { out.fields.push(k.attrs['w:instr'] || ''); go(k, ctx); }
        else if (['w:smartTag', 'w:sdt', 'w:sdtContent'].includes(k.tag)) go(k, ctx);
      }
    };
    go(p, {});
    out.comments = [...new Set(out.comments)];
    out.text = out.runs.filter((r) => !r.del).map((r) => r.text).join('');
    return out;
  }

  const blocks = [], tables = [];
  function body(node, where) {
    for (const k of node.kids) {
      if (k.tag === 'w:p') blocks.push(paragraph(k, where));
      else if (k.tag === 'w:sdt') {
        const toc = /Table of Contents/i.test(val(first(k, 'w:docPartGallery')) || '');
        body(kid(k, 'w:sdtContent') || k, { ...where, ...(toc ? { toc: true } : {}) });
      } else if (k.tag === 'w:tbl') {
        const table = { rows: [], at: blocks.length };
        tables.push(table);
        for (const tr of k.kids.filter((x) => x.tag === 'w:tr')) table.rows.push(tr.kids.filter((x) => x.tag === 'w:tc').map((tc) => {
          const pr = kid(tc, 'w:tcPr'), fill = val(kid(pr, 'w:shd'), 'w:fill'), from = blocks.length;
          body(tc, { ...where, table });
          const paras = blocks.slice(from);
          return { span: +(val(kid(pr, 'w:gridSpan')) || 1), vmerge: kid(pr, 'w:vMerge') ? val(kid(pr, 'w:vMerge')) || 'continue' : null, fill: fill && fill !== 'auto' ? fill.toLowerCase() : null, paras, text: paras.map((p) => p.text).join('\n').trim() };
        }));
      } else if (k.tag === 'w:ins' || k.tag === 'w:del') body(k, where);
    }
  }
  body(first(doc, 'w:body'), {});

  const sect = first(doc, 'w:body').kids.findLast((k) => k.tag === 'w:sectPr') || first(doc, 'w:sectPr');
  const size = kid(sect, 'w:pgSz'), margins = kid(sect, 'w:pgMar');
  const extra = (kind) => [...zip.keys()].filter((n) => new RegExp(`^word/${kind}\\d*\\.xml$`).test(n)).map((n) => { const x = xml(n); return { text: textOf(x).trim(), fields: [...all(x, 'w:instrText').map((f) => textOf(f)), ...all(x, 'w:fldSimple').map((f) => f.attrs['w:instr'] || '')].join(' ') }; });

  // Comments. Replies and "resolved" are in a second file, where the export has one.
  const done = new Map(all(xml('word/commentsExtended.xml') || { kids: [] }, 'w15:commentEx').map((c) => [c.attrs['w15:paraId'], { parent: c.attrs['w15:paraIdParent'], done: c.attrs['w15:done'] === '1' }]));
  const comments = all(xml('word/comments.xml') || { kids: [] }, 'w:comment').map((c) => {
    const id = c.attrs['w:id'], paras = all(c, 'w:p').map((p) => p.attrs['w14:paraId']).filter(Boolean);
    return { id, author: c.attrs['w:author'], text: all(c, 'w:p').map((p) => all(p, 'w:t').map(textOf).join('')).join('\n').trim(), paras, ext: paras.map((x) => done.get(x)).find(Boolean) || null, on: blocks.filter((b) => b.comments.includes(id)) };
  });

  return {
    page: { width: +val(size, 'w:w') / 1440, height: +val(size, 'w:h') / 1440, orient: val(size, 'w:orient') || '', margins: Object.fromEntries(['top', 'bottom', 'left', 'right'].map((s) => [s, +val(margins, `w:${s}`) / 1440])) },
    blocks, tables, images, comments, headers: extra('header'), footers: extra('footer'), files: [...zip.keys()], raw: (name) => zip.get(name)?.toString('utf8'),
  };
}
