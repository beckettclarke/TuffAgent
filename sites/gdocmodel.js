// The document as Google Docs' own page carries it. It says what the exports leave out or get
// wrong: every pending suggestion (the screen shows cards only for what is in view), comment
// threads that are resolved, and which checklist items are ticked. Asking for it doesn't count
// towards the exports Google allows per minute.

// Runs in the page. The parts of the document's model that are read below, or { err }.
export async function pageDocModel() {
  const m = location.pathname.match(/^(.*?\/d\/[^/]+)/);
  if (!m) return { err: 'not a document URL' };
  try {
    const r = await fetch(`${location.origin}${m[1]}/edit`, { credentials: 'same-origin' });
    if (!r.ok) return { err: 'HTTP ' + r.status };
    const page = await r.text(), out = [];
    for (const [, chunk] of page.matchAll(/DOCS_modelChunk = (\{.*?\}); DOCS_modelChunkLoadStart/gs)) {
      for (const part of JSON.parse(chunk).parts || []) for (const c of part.commands || []) {
        if (c.ty === 'is' || c.ty === 'iss') out.push({ ty: c.ty, at: c.ibi, s: c.s, sug: c.sugid });
        else if (c.ty === 'msfd' || c.ty === 'sas') out.push({ ty: c.ty, si: c.si, ei: c.ei, sug: c.sugid });
        else if (c.ty === 'ae' && c.et === 'list') out.push({ ty: 'list', id: c.id, kind: c.epm?.le_nb?.nl_0?.b_gt });
        else if (c.ty === 'as' && c.st === 'list') out.push({ ty: 'item', si: c.si, id: c.sm?.ls_id, on: c.sm?.ls_c?.c_cs === 1 });
        else if (c.ty === 'as' && c.st === 'doco_anchor') out.push({ ty: 'anchor', si: c.si, ei: c.ei, ids: c.sm?.das_a?.cv?.opValue || [] });
      }
    }
    return out.length ? { cmds: out } : { err: 'the page has no document in it' };
  } catch (e) { return { err: String(e?.message || e) }; }
}

const CHECKBOX = 17; // the kind of marker a checklist's items have
const flat = (s) => s.replace(/[\x00-\x09\x0b-\x1f\ue907]/g, '').replace(/\s+/g, ' ').trim();

// { suggestions: [{ add, del }], threads: [{ on, table }], checks: Map(text → ticked) }
export function readDocModel(cmds) {
  let text = '';
  for (const c of cmds) if (c.ty === 'is' || c.ty === 'iss') text = text.slice(0, c.at - 1) + c.s + text.slice(c.at - 1);
  const suggestions = new Map(), threads = new Map(), checks = new Map();
  const of = (id) => suggestions.get(id) || suggestions.set(id, { add: '', del: '' }).get(id);
  for (const c of cmds) {
    if (!c.sug) continue;
    if (c.ty === 'iss') of(c.sug).add += c.s;
    else if (c.ty === 'msfd') of(c.sug).del += text.slice(c.si - 1, c.ei);
    else of(c.sug);
  }
  const boxes = new Set(cmds.filter((c) => c.ty === 'list' && c.kind === CHECKBOX).map((c) => c.id));
  for (const c of cmds) {
    if (c.ty === 'item' && boxes.has(c.id)) checks.set(flat(text.slice(text.lastIndexOf('\n', c.si - 2) + 1, c.si - 1)), c.on);
    else if (c.ty === 'anchor') for (const id of c.ids) {
      const before = text.slice(0, c.si); // a table starts with \x10 and ends with \x11
      const t = threads.get(id) || threads.set(id, { on: '', table: before.lastIndexOf('\x10') > before.lastIndexOf('\x11') }).get(id);
      t.on += text.slice(c.si - 1, c.ei);
    }
  }
  return {
    suggestions: [...suggestions.values()].map((q) => ({ add: flat(q.add), del: flat(q.del) })),
    threads: [...threads.values()].map((t) => ({ ...t, on: flat(t.on) })),
    checks,
  };
}

const short = (s) => (s.length > 90 ? `${s.slice(0, 89)}…` : s);
export const suggestionLine = (q) => (q.add && q.del ? `replace “${short(q.del)}” with “${short(q.add)}”` : q.add ? `add “${short(q.add)}”` : q.del ? `delete “${short(q.del)}”` : 'change formatting');
