// How the model picker orders a list: 'default' keeps the order it was given
// (newest first for OpenRouter), 'price' puts the cheapest input price first
// (output price breaks ties; models with no known price go last), and 'name'
// sorts by the name shown. priceOf(m) returns { in, out } per token, or null.
export const SORTS = ['default', 'price', 'name'];

export function sortModels(list, how = 'default', priceOf = () => null) {
  if (how === 'name') {
    const name = (m) => String(m.name || m.id || '');
    return [...list].sort((a, b) => name(a).localeCompare(name(b), undefined, { sensitivity: 'base', numeric: true }));
  }
  if (how === 'price') {
    const key = (m) => {
      const p = priceOf(m);
      const i = p?.in, o = p?.out;
      return [i == null ? Infinity : +i, o == null ? Infinity : +o];
    };
    const keyed = list.map((m, i) => [key(m), i, m]);
    keyed.sort(([a, ai], [b, bi]) => a[0] - b[0] || a[1] - b[1] || ai - bi);
    return keyed.map((k) => k[2]);
  }
  return list;
}
