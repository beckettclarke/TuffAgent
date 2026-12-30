// Browser checks for realistic typing page-side helpers (placeCaret & humanOp)
// across plain <textarea> and contenteditable rich editors, including Q&A
// worksheets (`below`) and going back to edit earlier sections (`replace`, `after`, `before`).
window.runHumanTypeChecks = async () => {
  const T = window.__tuff;
  const out = [];
  const check = async (name, fn) => {
    try {
      const r = await fn();
      out.push({ name, pass: r === true, detail: r === true ? '' : String(r) });
    } catch (e) { out.push({ name, pass: false, detail: 'threw: ' + (e.stack || e.message) }); }
  };
  const typeChars = (s) => { for (const ch of s) T.humanOp({ op: 'char', ch }); };

  await check('textarea: below lands in existing blank line under Q1 and creates newline under Q2', async () => {
    const ta = document.getElementById('ta');
    const c1 = T.placeCaret({ selector: '#ta', below: 'Explain ATP.' });
    if (c1.needNewline) return 'expected existing blank line under Q1';
    typeChars('ATP stores energy.');
    const c2 = T.placeCaret({ selector: '#ta', below: 'aerobic and anaerobic.' });
    if (!c2.needNewline) return 'expected needNewline under Q2';
    T.humanOp({ op: 'key', keys: 'Enter' });
    typeChars('Aerobic uses oxygen.');
    const v = ta.value;
    if (!v.includes('1. Explain ATP.\nATP stores energy.\n2. Compare aerobic and anaerobic.\nAerobic uses oxygen.')) {
      return `unexpected textarea value: ${JSON.stringify(v)}`;
    }
    return true;
  });

  await check('textarea: going back with replace and Backspace edits earlier answer cleanly', async () => {
    const ta = document.getElementById('ta');
    const c = T.placeCaret({ selector: '#ta', replace: 'stores energy' });
    if (!c.selected) return 'expected selected=true';
    T.humanOp({ op: 'key', keys: 'Backspace' });
    typeChars('stores chemical energy');
    if (!ta.value.includes('ATP stores chemical energy.')) return `got: ${JSON.stringify(ta.value)}`;
    return true;
  });

  await check('contenteditable: below lands in empty paragraph under Q1 and replace revises earlier text', async () => {
    const ed = document.getElementById('rich');
    const c1 = T.placeCaret({ selector: '#rich', below: 'What is mitosis?' });
    if (c1.needNewline) return 'expected empty paragraph under Q1';
    typeChars('Mitosis makes identical cells.');
    const c2 = T.placeCaret({ selector: '#rich', below: 'What is meiosis?' });
    if (c2.needNewline) T.humanOp({ op: 'key', keys: 'Enter' });
    typeChars('Meiosis makes gametes.');
    const rev = T.placeCaret({ selector: '#rich', replace: 'identical cells' });
    if (!rev.selected) return 'expected selected=true on replace';
    T.humanOp({ op: 'key', keys: 'Backspace' });
    typeChars('two identical daughter cells');
    const text = ed.innerText;
    if (!text.includes('Mitosis makes two identical daughter cells.') || !text.includes('Meiosis makes gametes.')) {
      return `unexpected editor text: ${JSON.stringify(text)}`;
    }
    return true;
  });

  await check('placeCaret: ambiguous match without occurrence throws with Nothing was changed', async () => {
    const ta = document.getElementById('ta');
    ta.value = 'alpha beta alpha';
    try {
      T.placeCaret({ selector: '#ta', replace: 'alpha' });
      return 'expected throw on ambiguous match';
    } catch (e) {
      return /matches 2 places/.test(e.message) && /Nothing was changed/.test(e.message) ? true : e.message;
    }
  });

  return out;
};
