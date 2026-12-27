// What is in a .pptx, as Google Slides exports one.
import { unzip } from './zip.mjs';
import { parseXml, walk, all, first, kid, textOf } from './xml.mjs';

const NONE = { tag: '', attrs: {}, kids: [] };
export function readPptx(buf) {
  const zip = unzip(buf);
  const xml = (name) => (zip.has(name) ? parseXml(zip.get(name).toString('utf8')) : NONE);
  const linked = (name) => {
    const dir = name.slice(0, name.lastIndexOf('/') + 1);
    return new Map(all(xml(`${dir}_rels/${name.slice(dir.length)}.rels`), 'Relationship').map((r) => [r.attrs.Id, { type: r.attrs.Type.split('/').at(-1), target: r.attrs.Target, path: r.attrs.TargetMode === 'External' ? '' : new URL(r.attrs.Target, `http://x/${dir}`).pathname.slice(1) }]));
  };
  const theme = {};
  for (const [name] of zip) if (/^ppt\/theme\/theme1\.xml$/.test(name)) for (const c of first(xml(name), 'a:clrScheme')?.kids || []) theme[c.tag.slice(2)] = first(c, 'a:srgbClr')?.attrs.val?.toLowerCase();
  const colour = (fill) => { const c = first(fill || NONE, 'a:srgbClr')?.attrs.val, t = first(fill || NONE, 'a:schemeClr')?.attrs.val; return c ? c.toLowerCase() : theme[{ tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2' }[t] || t] || null; };
  const paras = (node, rels) => all(node, 'a:p').map((p) => {
    const pPr = kid(p, 'a:pPr'), runs = p.kids.filter((k) => k.tag === 'a:r').map((r) => { const rPr = kid(r, 'a:rPr'), link = first(rPr || NONE, 'a:hlinkClick'); return { text: textOf(kid(r, 'a:t') || NONE), bold: rPr?.attrs.b === '1', link: link ? rels.get(link.attrs['r:id'])?.target || '' : '' }; });
    return { text: runs.map((r) => r.text).join(''), runs, bullet: !!pPr && !!(kid(pPr, 'a:buChar') || kid(pPr, 'a:buAutoNum')), noBullet: !!pPr && !!kid(pPr, 'a:buNone') };
  });
  const order = linked('ppt/presentation.xml');
  return { slides: all(xml('ppt/presentation.xml'), 'p:sldId').map((s) => {
    const name = order.get(s.attrs['r:id']).path, x = xml(name), rels = linked(name), notes = [...rels.values()].find((r) => r.type === 'notesSlide');
    const shapes = all(x, 'p:sp').map((sp) => {
      const spPr = kid(sp, 'p:spPr'), ps = paras(sp, rels);
      return { holder: first(kid(sp, 'p:nvSpPr') || NONE, 'p:ph')?.attrs.type || (first(kid(sp, 'p:nvSpPr') || NONE, 'p:ph') ? 'body' : ''), kind: first(spPr || NONE, 'a:prstGeom')?.attrs.prst || '', fill: colour(kid(spPr || NONE, 'a:solidFill')), paras: ps, text: ps.map((p) => p.text).join('\n').trim() };
    });
    return {
      shapes, title: shapes.find((q) => /^(ctrT|t)itle$/i.test(q.holder))?.text || '', subtitle: shapes.find((q) => q.holder === 'subTitle')?.text || '',
      tables: all(x, 'a:tbl').map((t) => all(t, 'a:tr').map((r) => r.kids.filter((k) => k.tag === 'a:tc').map((c) => paras(c, rels).map((p) => p.text).join('\n').trim()))),
      images: all(x, 'p:pic').map((p) => ({ alt: first(p, 'p:cNvPr')?.attrs.descr || first(p, 'p:cNvPr')?.attrs.title || '' })),
      // Newer transitions come wrapped, with an ordinary one beside them.
      transition: [...walk(x)].filter((n) => n.tag === 'p:transition').flatMap((t) => t.kids.map((k) => k.tag.replace(/^\w+:/, ''))),
      notes: notes ? all(xml(notes.path), 'p:sp').filter((sp) => first(sp, 'p:ph')?.attrs.type === 'body').map((sp) => paras(sp, new Map()).map((p) => p.text).join('\n')).join('\n').trim() : '',
    };
  }) };
}
