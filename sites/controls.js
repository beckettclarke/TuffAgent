// Finding a control on a page by what it is called, shared by the site packs that work
// on ordinary pages (GitHub, Gmail). A site renames its classes far more often than its
// buttons, so these look for roles and names and leave class names to the readers.

// Runs in the page. The visible controls with one of `roles` whose name matches `name`
// (a regular expression's source, any case): { x, y, name, head, on, disabled }, the first
// brought into view so it can be pressed. head: the first piece of its text, which in a
// list row is the item's own name, without its description.
//   scope: only inside the last visible element this selector matches
//   form:  only inside the form or dialog that holds visible radio buttons
export function pageFind({ name = '', roles = ['button'], scope = '', form = false, limit = 1 } = {}) {
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden'; };
  const text = (el) => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
  const roleOf = (el) => el.getAttribute('role') || ({ BUTTON: 'button', SUMMARY: 'button', TEXTAREA: 'textbox', A: 'link', LABEL: 'label' })[el.tagName]
    || (el.tagName === 'INPUT' ? ({ radio: 'radio', checkbox: 'checkbox', submit: 'button', button: 'button' })[el.type] || 'textbox' : '');
  const called = (el) => {
    const by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => id && text(document.getElementById(id))).filter(Boolean).join(' ');
    return (el.getAttribute('aria-label') || by || text(el.labels?.[0]) || (el.tagName === 'INPUT' && el.type === 'submit' ? el.value : text(el)) || el.getAttribute('data-tooltip') || el.getAttribute('title') || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim();
  };
  const first = (el) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) if (n.data.trim()) return n.data.replace(/\s+/g, ' ').trim(); return ''; };
  // A radio button or checkbox is often drawn by its label, with the input itself hidden.
  const face = (el) => (seen(el) ? el : [...(el.labels || [])].find(seen) || null);
  let root = document;
  if (scope) { root = [...document.querySelectorAll(scope)].filter(seen).at(-1); if (!root) return []; }
  if (form) {
    const radio = [...root.querySelectorAll('input[type=radio], [role=radio]')].find(face);
    root = radio?.closest('form, [role=dialog], details, dialog');
    if (!root) return [];
  }
  const re = new RegExp(name, 'i'), out = [];
  for (const el of root.querySelectorAll('button, summary, a, input, textarea, [role], [contenteditable=true]')) {
    if (!roles.includes(roleOf(el))) continue;
    const at = face(el), n = at && called(el);
    if (!at || !re.test(n)) continue;
    if (!out.length) {
      const r = at.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!top || !(at.contains(top) || top.contains(at))) at.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    }
    const r = at.getBoundingClientRect(), is = (k) => el.getAttribute(k) === 'true';
    out.push({ x: Math.round(r.left + Math.min(r.width / 2, 160)), y: Math.round(r.top + Math.min(r.height / 2, 40)), name: n.slice(0, 160), head: first(el).slice(0, 160), on: !!el.checked || is('aria-checked') || is('aria-selected') || is('aria-pressed'), disabled: !!el.disabled || is('aria-disabled') });
    if (out.length >= limit) break;
  }
  return out;
}

// The first control that fits, waited for up to `ms`; null when none turns up.
export async function control(api, id, query, ms = 2500) {
  for (let left = ms; ; left -= 250) {
    const hit = (await api.page(id, pageFind, [query]))?.[0];
    if (hit || left <= 0) return hit || null;
    await api.sleep(250);
  }
}
export const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
