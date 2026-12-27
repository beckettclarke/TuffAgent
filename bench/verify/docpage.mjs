// What a Google Doc's public page says that its .docx leaves out: which lists are checklists and
// what is ticked, and every comment thread's place, resolved ones too (the export drops those).
const CHECKBOX = 17; // the kind of marker a checklist's items have

// { checks: [{ text, ticked }], threads: [{ id, on, table }] }, or null when the page has no model.
export function readDocPage(page) {
  const cmds = [...String(page).matchAll(/DOCS_modelChunk = (\{.*?\}); DOCS_modelChunkLoadStart/gs)].flatMap((m) => JSON.parse(m[1]).parts.flatMap((p) => p.commands));
  if (!cmds.length) return null;
  let text = '';
  for (const c of cmds) if (c.ty === 'is' || c.ty === 'iss') text = text.slice(0, c.ibi - 1) + c.s + text.slice(c.ibi - 1);
  const boxes = new Set(cmds.filter((c) => c.ty === 'ae' && c.et === 'list' && c.epm?.le_nb?.nl_0?.b_gt === CHECKBOX).map((c) => c.id));
  const checks = cmds.filter((c) => c.ty === 'as' && c.st === 'list' && boxes.has(c.sm?.ls_id)).map((c) => ({ text: text.slice(text.lastIndexOf('\n', c.si - 2) + 1, c.si - 1), ticked: c.sm.ls_c?.c_cs === 1 }));
  // A table starts with \x10 and ends with \x11.
  const inTable = (at) => { const before = text.slice(0, at); return before.lastIndexOf('\x10') > before.lastIndexOf('\x11'); };
  const threads = new Map();
  for (const c of cmds) if (c.st === 'doco_anchor') for (const id of c.sm?.das_a?.cv?.opValue || []) {
    const t = threads.get(id) || { id, on: '', table: inTable(c.si) };
    t.on += text.slice(c.si - 1, c.ei);
    threads.set(id, t);
  }
  return { checks, threads: [...threads.values()] };
}
