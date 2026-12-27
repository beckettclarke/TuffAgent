// Just enough XML for Office files: { tag, attrs, kids, text }. Text nodes have tag '#text'.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m));

export function parseXml(src) {
  const root = { tag: '#root', attrs: {}, kids: [] }, stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!(?:[^>"']|"[^"]*"|'[^']*')*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  for (const m of String(src).matchAll(re)) {
    const [, cdata, close, open, attrs, self, text] = m, top = stack.at(-1);
    if (text != null || cdata != null) top.kids.push({ tag: '#text', attrs: {}, kids: [], text: cdata ?? decode(text) });
    else if (close) { if (stack.length > 1) stack.pop(); }
    else if (open) {
      const node = { tag: open, attrs: {}, kids: [] };
      for (const a of attrs.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]] = decode(a[2] ?? a[3]);
      top.kids.push(node);
      if (!self) stack.push(node);
    }
  }
  return root;
}
export function* walk(node) { yield node; for (const k of node.kids) yield* walk(k); }
export const all = (node, tag) => [...walk(node)].filter((n) => n.tag === tag);
export const first = (node, tag) => { for (const n of walk(node)) if (n.tag === tag) return n; return null; };
export const kid = (node, tag) => node?.kids.find((n) => n.tag === tag) || null;
export const textOf = (node) => [...walk(node)].filter((n) => n.tag === '#text').map((n) => n.text).join('');
