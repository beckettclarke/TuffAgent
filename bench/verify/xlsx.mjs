// What is in an .xlsx, as Google Sheets exports one.
import { unzip } from './zip.mjs';
import { parseXml, all, first, kid, textOf } from './xml.mjs';

const NONE = { tag: '', attrs: {}, kids: [] };
// Google's own reading of a number format id that has no code in the file.
const BUILT_IN = { 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%' };

export function readXlsx(buf) {
  const zip = unzip(buf);
  const xml = (name) => (zip.has(name) ? parseXml(zip.get(name).toString('utf8')) : NONE);
  // The files another one points at: id → path in the zip.
  const linked = (name) => {
    const dir = name.slice(0, name.lastIndexOf('/') + 1);
    return new Map(all(xml(`${dir}_rels/${name.slice(dir.length)}.rels`), 'Relationship').map((r) => [r.attrs.Id, { type: r.attrs.Type.split('/').at(-1), path: r.attrs.Target.startsWith('/') ? r.attrs.Target.slice(1) : new URL(r.attrs.Target, `http://x/${dir}`).pathname.slice(1) }]));
  };
  const strings = all(xml('xl/sharedStrings.xml'), 'si').map((s) => all(s, 't').map(textOf).join(''));
  const css = xml('xl/styles.xml'), list = (outer, inner) => kid(first(css, outer) || NONE, inner) && first(css, outer).kids.filter((k) => k.tag === inner) || [];
  const codes = new Map(list('numFmts', 'numFmt').map((n) => [n.attrs.numFmtId, n.attrs.formatCode]));
  const rgb = (c) => (c?.attrs.rgb ? c.attrs.rgb.slice(-6).toLowerCase() : c?.attrs.theme != null ? `theme${c.attrs.theme}` : null);
  const fonts = list('fonts', 'font').map((f) => ({ bold: !!kid(f, 'b') && kid(f, 'b').attrs.val !== '0' })), fills = list('fills', 'fill').map((f) => { const p = kid(f, 'patternFill'); return p?.attrs.patternType === 'solid' ? rgb(kid(p, 'fgColor')) : null; });
  const looks = list('cellXfs', 'xf').map((x) => ({ ...fonts[+x.attrs.fontId || 0], fill: fills[+x.attrs.fillId || 0], format: codes.get(x.attrs.numFmtId) ?? BUILT_IN[x.attrs.numFmtId] ?? x.attrs.numFmtId }));
  const diffs = list('dxfs', 'dxf').map((x) => { const p = first(x, 'patternFill'); return { fill: rgb(kid(p, 'bgColor')) || rgb(kid(p, 'fgColor')) }; });

  const bookRels = linked('xl/workbook.xml'), book = xml('xl/workbook.xml');
  const sheets = all(book, 'sheet').map((s) => {
    const name = bookRels.get(s.attrs['r:id']).path, x = xml(name), cells = {}, pane = first(x, 'pane'), shared = new Map();
    for (const c of all(x, 'c')) {
      const v = kid(c, 'v'), f = kid(c, 'f'), raw = v ? textOf(v) : '';
      if (f?.attrs.t === 'shared' && textOf(f)) shared.set(f.attrs.si, textOf(f));
      cells[c.attrs.r] = { value: c.attrs.t === 's' ? strings[+raw] : c.attrs.t === 'inlineStr' ? textOf(kid(c, 'is') || NONE) : raw !== '' && !Number.isNaN(+raw) && c.attrs.t !== 'str' ? +raw : raw, formula: f ? textOf(f) || (f.attrs.si != null ? `shared:${shared.get(f.attrs.si) || ''}` : '') : null, ...looks[+c.attrs.s || 0] };
    }
    const charts = [...linked(name).values()].filter((r) => r.type === 'drawing').flatMap((r) => [...linked(r.path).values()].filter((c) => c.type === 'chart').map((c) => {
      const chart = xml(c.path), area = first(chart, 'c:plotArea') || NONE, title = kid(first(chart, 'c:chart') || NONE, 'c:title');
      return { kinds: area.kids.map((k) => k.tag.slice(2)).filter((k) => /Chart$/.test(k)), direction: first(area, 'c:barDir')?.attrs.val || '', title: title ? all(title, 'a:t').map(textOf).join('') : '', refs: all(area, 'c:f').map(textOf) };
    }));
    return {
      name: s.attrs.name, cells, charts, frozen: pane && /frozen/.test(pane.attrs.state || '') ? { rows: +pane.attrs.ySplit || 0, cols: +pane.attrs.xSplit || 0 } : { rows: 0, cols: 0 },
      merges: all(x, 'mergeCell').map((m) => m.attrs.ref), filter: first(x, 'autoFilter')?.attrs.ref || '',
      rules: all(x, 'conditionalFormatting').flatMap((c) => c.kids.filter((k) => k.tag === 'cfRule').map((r) => ({ range: c.attrs.sqref, type: r.attrs.type, op: r.attrs.operator, formulas: r.kids.filter((k) => k.tag === 'formula').map(textOf), fill: diffs[+r.attrs.dxfId]?.fill }))),
      dropdowns: all(x, 'dataValidation').filter((v) => v.attrs.type === 'list').map((v) => ({ range: v.attrs.sqref, list: textOf(kid(v, 'formula1') || NONE) })),
      tables: [...linked(name).values()].filter((r) => r.type === 'table').map((r) => { const t = first(xml(r.path), 'table'); return { range: t?.attrs.ref, filter: !!first(t || NONE, 'autoFilter') }; }),
    };
  });
  return { sheets, names: Object.fromEntries(all(book, 'definedName').map((n) => [n.attrs.name, textOf(n)])) };
}
