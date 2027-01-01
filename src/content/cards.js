// A card's number and security code in a page's fields, whoever put them there: the user, 1Password's own
// menu, the browser's autofill. The model sees that a field is filled, never with what. Loaded before content.js,
// and into every frame just before a picture is taken (tools.js veilCards), so it only sets a global.
globalThis.TuffCards ??= (() => {
  const CODE = /\b(?:cvv|cvc|csc|cvn)\d?\b|security code|card code/i, NUMBER = /\b(?:card|cc) ?(?:number|num|no)\b/i;
  const luhn = (d) => { let sum = 0; for (let i = 0; i < d.length; i++) { let n = +d[d.length - 1 - i]; if (i % 2 && (n *= 2) > 9) n -= 9; sum += n; } return sum % 10 === 0; };
  // 'number', 'code' or '': from what the field says it is, its words and what is in it.
  function kind({ value = '', autocomplete = '', words = '' }) {
    const d = String(value).replace(/[\s-]/g, ''), says = autocomplete.toLowerCase().split(/\s+/), w = words.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
    if (!/^\d{3,19}$/.test(d)) return '';
    if (says.includes('cc-number') || (d.length >= 12 && NUMBER.test(w))) return 'number';
    if (d.length <= 4) return says.includes('cc-csc') || CODE.test(w) ? 'code' : '';
    // A field that doesn't say: a number as cards have them.
    return /^(?:3[47]\d{13}|(?:4\d|5[1-5]|2[2-7]|6\d)\d{14})$/.test(d) && luhn(d) ? 'number' : '';
  }
  function of(el) {
    if (el?.tagName !== 'INPUT' || !el.value || el.type === 'password') return '';
    const a = (n) => el.getAttribute(n) || '';
    return kind({ value: el.value, autocomplete: a('autocomplete'), words: [el.name, el.id, a('placeholder'), a('aria-label'), ...[...(el.labels || [])].map((l) => l.textContent)].join(' ') });
  }
  function* inputs(root) {
    yield* root.querySelectorAll('input');
    for (const el of root.querySelectorAll('*')) {
      const inner = globalThis.chrome?.dom?.openOrClosedShadowRoot && el instanceof HTMLElement ? chrome.dom.openOrClosedShadowRoot(el) : el.shadowRoot;
      if (inner) yield* inputs(inner);
    }
  }
  const DOTS = '-webkit-text-security';
  let veiled = [];
  // Dots over them, or off again. Returns what they hold, so that it can be taken out of anything else that is read.
  function veil(on) {
    for (const [el, was, how] of veiled.splice(0)) { if (was) el.style.setProperty(DOTS, was, how); else el.style.removeProperty(DOTS); }
    const found = { numbers: [], codes: [] };
    if (on !== false) for (const el of inputs(document)) {
      const k = of(el);
      if (!k) continue;
      (k === 'number' ? found.numbers : found.codes).push(el.value.replace(/[\s-]/g, ''));
      if (on) { veiled.push([el, el.style.getPropertyValue(DOTS), el.style.getPropertyPriority(DOTS)]); el.style.setProperty(DOTS, 'disc', 'important'); }
    }
    return found;
  }
  return { kind, of, veil };
})();
