// Checks for the page runtime (content.js) against widgets.html: form controls
// and widgets written to the event contracts of the libraries real sites use.
// Every check drives a widget the way the model does (ref or label, the usual
// arguments) and then reads the widget's OWN state from window.W. What the tool
// said only decides the kind of failure:
//   (a) the tool reported success and the state is wrong,
//   (b) the tool failed where a correct sequence exists,
//   (c) the snapshot does not show the state the model needs,
//   (d) the result leaves out what the next step needs (a round more than needed).
// These run the page-side (synthetic) path: what Firefox always uses, and Chrome
// with trusted input off or on a covered element. The trusted path through
// tools.js is covered by e2e/replays/widgets-form.mjs.
// Open widgets.html and run `await runWidgetChecks()`; one row per check.
window.runWidgetChecks = async () => {
  const T = window.__tuff;
  const W = window.W;
  const out = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fail = (detail) => ({ detail });
  const check = async (name, fn) => {
    window.resetWidgets();
    document.activeElement?.blur?.();
    await sleep(0);
    try {
      const r = await fn();
      out.push({ name, pass: r === true, detail: r === true ? '' : String(r?.detail ?? r) });
    } catch (e) { out.push({ name, pass: false, detail: 'threw: ' + e.message }); }
  };
  const $ = (s) => document.querySelector(s);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const snap = () => T.snapshot({ mode: 'all', maxChars: 80000 });
  const lineOf = (s, re) => s.split('\n').find((l) => re.test(l)) || '';
  // The newest ref a view gave a control with this role and name.
  const ref = (s, role, name) => {
    const all = [...s.matchAll(new RegExp(`\\[(e\\d+)\\] ${role} "${esc(name)}"`, 'g'))];
    if (!all.length) throw new Error(`no ${role} "${name}" in:\n${s.slice(0, 600)}`);
    return all.at(-1)[1];
  };
  // One tool call; never throws.
  const act = async (fn, args) => {
    try { const r = await T[fn](args); return { ok: true, text: typeof r === 'string' ? r : r?.text ?? JSON.stringify(r) }; }
    catch (e) { return { ok: false, text: e.message }; }
  };
  const cut = (s) => String(s).slice(0, 500);
  // The widget's state decides; the tool's word only names the kind of failure.
  const judge = (r, good, state) => (good
    ? (r.ok ? true : fail(`(b) the tool reported a failure although the widget is right: ${cut(r.text)}`))
    : fail(r.ok ? `(a) tool said OK but the widget has ${JSON.stringify(state)}. It said: ${cut(r.text)}` : `(b) tool failed, widget has ${JSON.stringify(state)}: ${cut(r.text)}`));
  // A call that should be refused: an error, and the widget untouched.
  const refused = (r, untouched, state) => (!r.ok && untouched ? true
    : fail(r.ok ? `(a) tool said OK (${cut(r.text)}); widget has ${JSON.stringify(state)}` : `refused, but the widget changed to ${JSON.stringify(state)}: ${cut(r.text)}`));
  const shows = (s, re, what) => (re.test(s) ? true : fail(`(c) ${what}; got: ${cut(s)}`));
  const tells = (r, re, what) => (re.test(r.text) ? true : fail(`(d) ${what}; result: ${cut(r.text)}`));

  // ───────── Comboboxes ─────────
  await check('React Select: opening it lists the options with refs', async () => {
    const r = await act('click', { ref: ref(await snap(), 'combobox', 'Country') });
    if (!W.country.open) return judge(r, false, W.country);
    return tells(r, /\] option "Canada"/, 'the open result does not list the options');
  });
  await check('React Select: click an option by its label', async () => {
    await act('click', { target: 'Country', role: 'combobox' });
    const r = await act('click', { target: 'Canada' });
    return judge(r, W.country.value === 'Canada' && !W.country.open, W.country);
  });
  await check('React Select: type to filter, Enter picks', async () => {
    const r = await act('type', { target: 'Country', text: 'jap', submit: true });
    return judge(r, W.country.value === 'Japan', W.country);
  });
  await check('React Select: arrow keys and Enter', async () => {
    const r = await act('key', { target: 'Country', keys: 'ArrowDown ArrowDown Enter' });
    return judge(r, W.country.value === 'Canada', W.country);
  });
  await check('React Select: the snapshot shows the chosen value on the control', async () => {
    await act('type', { target: 'Country', text: 'jap', submit: true });
    return shows(lineOf(await snap(), /combobox "Country"/), /Japan/, 'the combobox line does not say what is selected');
  });
  await check('React Select (not searchable): the snapshot lists it as a control', async () => shows(await snap(), /\] combobox "T-shirt size"/, 'no control for "T-shirt size": its input is 1px and transparent'));
  await check('React Select (not searchable): open and pick', async () => {
    const s = await snap();
    const m = /\[(e\d+)\] combobox "T-shirt size"/.exec(s);
    const open = await act('click', m ? { ref: m[1] } : { target: 'Select...', near: 'T-shirt size' });
    if (!W.size.open) return judge(open, false, W.size);
    const r = await act('click', { target: 'Medium' });
    return judge(r, W.size.value === 'Medium', W.size);
  });
  await check('React Select multi: Enter adds a chip, a new value offers Create', async () => {
    const a = await act('type', { target: 'Skills', text: 'Rust', submit: true });
    if (W.skills.value.join() !== 'Rust') return judge(a, false, W.skills);
    const b = await act('type', { target: 'Skills', text: 'Go' });
    const t = tells(b, /option "Create "Go""/, 'typing a new value does not return the Create option');
    if (t !== true) return t;
    const c = await act('click', { target: 'Create "Go"' });
    return judge(c, W.skills.value.join() === 'Rust,Go', W.skills);
  });
  await check('React Select multi: remove a chip by its button', async () => {
    await act('type', { target: 'Skills', text: 'Rust', submit: true });
    await act('type', { target: 'Skills', text: 'Design', submit: true });
    const r = await act('click', { target: 'Remove Rust' });
    return judge(r, W.skills.value.join() === 'Design', W.skills);
  });
  await check('MUI Autocomplete (async): typing returns the options once they load', async () => {
    const r = await act('type', { target: 'City', text: 'Par' });
    return tells(r, /\] option "Paris"/, 'the result came back before the options (debounce 300 ms + 350 ms request)');
  });
  await check('MUI Autocomplete (async): pick a loaded option', async () => {
    await act('type', { target: 'City', text: 'Par' });
    await T.waitFor({ text: 'Parma', timeout: 3000 });
    const r = await act('click', { target: 'Paris' });
    return judge(r, W.city.value === 'Paris' && $('#ac-city').value === 'Paris', W.city);
  });
  await check('MUI Autocomplete (async): arrow down and Enter', async () => {
    await act('type', { target: 'City', text: 'Lo' });
    await T.waitFor({ text: 'London', timeout: 3000 });
    const r = await act('key', { keys: 'ArrowDown Enter' });
    return judge(r, W.city.value === 'London', W.city);
  });
  await check('MUI Autocomplete: text typed but not picked is dropped on blur, and the next result says so', async () => {
    await act('type', { target: 'City', text: 'Par' });
    await T.waitFor({ text: 'Parma', timeout: 3000 });
    const r = await act('type', { target: 'Fruit', text: 'Apple' });
    if (W.city.value !== null || $('#ac-city').value !== '') return fail(`fixture: the city was kept: ${JSON.stringify(W.city)}`);
    return tells(r, /City/, 'the city field emptied itself and the result does not mention it');
  });
  await check('Radix Select: the snapshot shows the current value', async () => shows(lineOf(await snap(), /combobox "Plan"/), /Starter/, 'the trigger line does not say what is selected'));
  await check('Radix Select: opening it lists the options with refs', async () => {
    const r = await act('click', { ref: ref(await snap(), 'combobox', 'Plan') });
    if (!W.plan.open) return judge(r, false, W.plan);
    return tells(r, /\] option "Business"/, 'the open result does not list the options');
  });
  await check('Radix Select: pick an option (selects on pointerup)', async () => {
    await act('click', { target: 'Plan', role: 'combobox' });
    const r = await act('click', { target: 'Business' });
    return judge(r, W.plan.value === 'Business' && !W.plan.open && document.body.style.pointerEvents === '', W.plan);
  });
  await check('Radix Select: keyboard open, arrow, Enter', async () => {
    await act('key', { target: 'Plan', keys: 'Enter' });
    const r = await act('key', { keys: 'ArrowDown Enter' });
    return judge(r, W.plan.value === 'Team', W.plan);
  });
  await check('Custom dropdown: select_option picks from a button-and-listbox select in one call', async () => {
    const r = await act('selectOption', { target: 'Plan', value: 'Business' });
    return judge(r, W.plan.value === 'Business' && !W.plan.open, W.plan);
  });
  await check('Custom dropdown: select_option picks from a React Select in one call', async () => {
    const r = await act('selectOption', { target: 'Country', value: 'Norway' });
    return judge(r, W.country.value === 'Norway' && !W.country.open, W.country);
  });
  await check('Custom dropdown: select_option on an async autocomplete types, waits and picks', async () => {
    const r = await act('selectOption', { target: 'City', value: 'Lisbon' });
    return judge(r, W.city.value === 'Lisbon', W.city);
  });
  await check('Custom dropdown: select_option names the options when the value is not one', async () => {
    const r = await act('selectOption', { target: 'Plan', value: 'Platinum' });
    if (r.ok || W.plan.value !== 'Starter') return refused(r, W.plan.value === 'Starter', W.plan);
    return tells(r, /Enterprise/, 'the error does not list what the dropdown offers');
  });
  await check('Plain combobox (blur closes, options cancel mousedown): click an option', async () => {
    await act('click', { target: 'Fruit' });
    if (!W.fruit.open) return fail(`fixture: the list did not open: ${JSON.stringify(W.fruit)}`);
    const r = await act('click', { target: 'Banana' });
    return judge(r, W.fruit.value === 'Banana', W.fruit);
  });
  await check('Plain combobox: create a new value', async () => {
    const a = await act('type', { target: 'Fruit', text: 'Kiwi' });
    const t = tells(a, /option "Create "Kiwi""/, 'no Create option in the result');
    if (t !== true) return t;
    const r = await act('click', { target: 'Create "Kiwi"' });
    return judge(r, W.fruit.value === 'Kiwi' && W.fruit.created.join() === 'Kiwi', W.fruit);
  });
  await check('Plain combobox: type and Enter takes the highlighted option', async () => {
    const r = await act('type', { target: 'Fruit', text: 'che', submit: true });
    return judge(r, W.fruit.value === 'Cherry', W.fruit);
  });
  await check('Combobox: the snapshot names the highlighted option', async () => {
    await act('type', { target: 'Fruit', text: 'ap' });
    await act('key', { keys: 'ArrowDown' });
    return shows(lineOf(await snap(), /combobox "Fruit"/), /Apricot/, 'aria-activedescendant is not shown, so Enter is a guess');
  });

  // ───────── Dates and times ─────────
  await check('Native date/time inputs (React-controlled): value formats', async () => {
    const steps = [['Start date', '2026-12-24', 'date', '2026-12-24'], ['Start time', '13:30', 'time', '13:30'], ['Reminder', '2026-12-24T18:30', 'datetime-local', '2026-12-24T18:30'],
      ['Billing month', '2026-12', 'month', '2026-12'], ['Sprint week', '2026-W52', 'week', '2026-W52']];
    for (const [label, text, k, want] of steps) {
      const r = await act('type', { target: label, text });
      if (W.native[k] !== want) return judge(r, false, W.native);
      if (!r.ok) return judge(r, true);
    }
    return true;
  });
  await check('Native date/time inputs: spelled-out values', async () => {
    const a = await act('type', { target: 'Start date', text: 'December 24, 2026' });
    const b = await act('type', { target: 'Start time', text: '1:30 PM' });
    const c = await act('type', { target: 'Reminder', text: '2026-12-24 18:30' });
    const d = await act('type', { target: 'Billing month', text: 'December 2026' });
    const good = W.native.date === '2026-12-24' && W.native.time === '13:30' && W.native['datetime-local'] === '2026-12-24T18:30' && W.native.month === '2026-12';
    return judge([a, b, c, d].find((x) => !x.ok) || d, good, W.native);
  });
  await check('Native date input: a value outside min/max is flagged', async () => {
    const r = await act('type', { target: 'Start date', text: '2025-06-01' });
    if (!r.ok) return true;
    return /invalid|outside|minimum|min\b|earliest|2026-01-01/i.test(r.text) ? true : fail(`(a) set a date before the minimum and reported plain success: ${cut(r.text)}`);
  });
  await check('Native date/number inputs: the snapshot shows min and max', async () => {
    const s = await snap();
    const d = shows(lineOf(s, /"Start date"/), /min=2026-01-01.*max=2027-12-31/, 'no min/max on the date input');
    return d !== true ? d : shows(lineOf(s, /"Guests"/), /min=1.*max=10/, 'no min/max on the number input');
  });
  await check('react-datepicker: type the date in its format', async () => {
    const r = await act('type', { target: 'Check-in', text: '12/24/2026' });
    return judge(r, W.checkin.selected === '2026-12-24', W.checkin);
  });
  await check('react-datepicker: opening it returns the calendar', async () => {
    const r = await act('click', { target: 'Check-in' });
    if (!W.checkin.open) return judge(r, false, W.checkin);
    return tells(r, /button "Next Month"[\s\S]*option "Choose Thursday, December 24th, 2026"/, 'the calendar is not in the result');
  });
  await check('react-datepicker: opening it at the bottom of the window still returns the calendar', async () => {
    const input = $('#dp-checkin');
    scrollTo(0, 0);
    document.body.style.paddingTop = `${Math.max(0, innerHeight - 10 - input.getBoundingClientRect().bottom)}px`;
    scrollBy(0, input.getBoundingClientRect().bottom - (innerHeight - 10));
    try {
      const r = await act('click', { target: 'Check-in' });
      if (!W.checkin.open) return judge(r, false, W.checkin);
      if ($('[role=dialog][aria-label="Choose Date"]').getBoundingClientRect().top < innerHeight - 10) return fail('fixture: the calendar did not open below the window');
      return tells(r, /button "Next Month"[\s\S]*option "Choose Thursday, December 24th, 2026"/, 'the calendar is not in the result');
    } finally { document.body.style.paddingTop = ''; scrollTo(0, 0); }
  });
  await check('Dialog with a long scrolling list: a view of the screen leaves out the rows scrolled away', async () => {
    const box = document.createElement('div');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Pick a row');
    box.style.cssText = 'position:fixed;top:10px;left:10px;width:300px;height:200px;overflow:auto;background:#fff;z-index:99';
    box.innerHTML = Array.from({ length: 80 }, (_, i) => `<div><button>Row ${i + 1}</button></div>`).join('');
    document.body.append(box);
    try {
      const s = await T.snapshot({ mode: 'all', viewportOnly: true, maxChars: 5000 });
      return /button "Row 1"/.test(s) && !/button "Row 80"/.test(s) ? true : fail(`(c) rows out of the list's own view were listed, or the first was not: ${cut(s)}`);
    } finally { box.remove(); }
  });
  await check('react-datepicker: next month, then a day by its label', async () => {
    await act('click', { target: 'Check-in' });
    await act('click', { target: 'Next Month' });
    const r = await act('click', { target: 'Choose Friday, January 15th, 2027' });
    return judge(r, W.checkin.selected === '2027-01-15' && !W.checkin.open, W.checkin);
  });
  await check('react-datepicker: after Next Month the result names the new days', async () => {
    await act('click', { target: 'Check-in' });
    const r = await act('click', { target: 'Next Month' });
    return tells(r, /January 28th, 2027/, 'the day cells were reused for new dates and the result lists only some of them');
  });
  await check('react-datepicker: a date in the wrong format is dropped, and the result that follows says so', async () => {
    const a = await act('type', { target: 'Check-in', text: '2026-12-24' });
    const b = await act('click', { target: 'Apply filters' });
    if (W.checkin.selected !== null || $('#dp-checkin').value !== '') return fail(`fixture: the text was kept: ${JSON.stringify(W.checkin)}`);
    return tells({ text: a.text + '\n' + b.text }, /Check-in[^\n]*(was|no longer|dropped|cleared|empt)/i, 'the field emptied itself and neither result mentions it');
  });
  await check('flatpickr: typing into its read-only input is refused', async () => {
    const r = await act('type', { target: 'Departure', text: '2026-12-24' });
    return refused(r, W.depart.selected === null && $('#fp-depart').value === '', { ...W.depart, shown: $('#fp-depart').value });
  });
  await check('flatpickr: open, pick a day by its label', async () => {
    const o = await act('click', { target: 'Departure' });
    if (!W.depart.open) return judge(o, false, W.depart);
    const r = await act('click', { target: 'December 24, 2026' });
    return judge(r, W.depart.selected === '2026-12-24' && $('#fp-depart').value === '2026-12-24', W.depart);
  });
  await check('flatpickr: month dropdown and unlabelled next arrow', async () => {
    await act('click', { target: 'Departure' });
    const a = await act('selectOption', { target: 'Month', value: 'March' });
    if (!a.ok) return judge(a, false, W.depart);
    const s = await snap();
    const arrow = /\[(e\d+)\] [^\n]*next[^\n]*month/i.exec(s);
    if (!arrow) return fail(`(c) the next-month arrow has no line: ${cut(s.split('\n').filter((l) => /month|Month/.test(l)).join(' / '))}`);
    await act('click', { ref: arrow[1] });
    const r = await act('click', { target: 'April 9, 2026' });
    return judge(r, W.depart.selected === '2026-04-09', W.depart);
  });
  await check('MUI date field (sections): type the date in its format', async () => {
    const r = await act('type', { target: 'Date of birth', text: '07/04/1990' });
    return judge(r, W.birth.value === '1990-07-04', W.birth);
  });
  await check('MUI date field (sections): a date in another format is not reported as typed', async () => {
    const r = await act('type', { target: 'Date of birth', text: '1990-07-04' });
    return refused(r, W.birth.value === null, W.birth);
  });
  await check('MUI date field (sections): digits as key presses', async () => {
    const r = await act('key', { target: 'Date of birth', keys: '0 7 0 4 1 9 9 0' });
    return judge(r, W.birth.value === '1990-07-04', W.birth);
  });
  await check('MUI date picker: open, next month, pick a day button', async () => {
    const o = await act('click', { target: 'Choose date' });
    if (!W.birth.open) return judge(o, false, W.birth);
    const n = await act('click', { target: 'Next month' });
    const m = /\[(e\d+)\] gridcell "15"/.exec(n.text) || /\[(e\d+)\] gridcell "15"/.exec(o.text);
    const r = await act('click', m ? { ref: m[1] } : { target: '15', role: 'gridcell' });
    return judge(r, W.birth.value === '2027-01-15', W.birth);
  });
  await check('Range picker: two clicks set start and end', async () => {
    const o = await act('click', { target: 'Stay' });
    if (!W.stay.open) return judge(o, false, W.stay);
    const a = await act('click', { ref: ref(o.text, 'button', '10') });
    const r = await act('click', { ref: ref(o.text + a.text, 'button', '14') });
    return judge(r, W.stay.start === '2026-12-10' && W.stay.end === '2026-12-14' && !W.stay.open, W.stay);
  });
  await check('Range picker: typing into its read-only input is refused', async () => {
    const r = await act('type', { target: 'Stay', text: '12/10/2026 - 12/14/2026' });
    return refused(r, W.stay.start === null && $('#rg-stay').value === '', { ...W.stay, shown: $('#rg-stay').value });
  });

  // ───────── Sliders ─────────
  await check('Native range (React-controlled): type sets the value', async () => {
    const r = await act('type', { target: 'Volume', text: '75' });
    return judge(r, W.volume.value === 75, W.volume);
  });
  await check('ARIA slider: the snapshot shows min and max', async () => shows(lineOf(await snap(), /slider "Brightness"/), /value=40.*min=0.*max=100/, 'no range on the ARIA slider'));
  await check('ARIA slider: type sets the value', async () => {
    const r = await act('type', { target: 'Brightness', text: '70' });
    return judge(r, W.brightness.value === 70, W.brightness);
  });
  await check('ARIA slider: arrow keys', async () => {
    const r = await act('key', { target: 'Brightness', keys: 'ArrowRight*5' });
    return judge(r, W.brightness.value === 45, W.brightness);
  });
  await check('ARIA slider (pointer capture): a drag is either done or reported as not done', async () => {
    const r = await act('drag', { target: 'Brightness', dx: 60, dy: 0 });
    const moved = W.brightness.value !== 40;
    return r.ok === moved ? true : fail(r.ok ? `(a) drag reported done, value still ${W.brightness.value}: ${cut(r.text)}` : `(b) drag reported failed but the value is ${W.brightness.value}`);
  });
  await check('MUI slider: type into its hidden range input', async () => {
    const r = await act('type', { target: 'Max price', text: '250' });
    return judge(r, W.price.value === 250, W.price);
  });
  await check('MUI slider: drag the thumb', async () => {
    const r = await act('drag', { target: 'Max price', role: 'slider', dx: 48, dy: 0 });
    return judge(r, W.price.value === 200 && W.price.commits > 0, W.price);
  });
  await check('Two-thumb slider: type each end', async () => {
    const a = await act('type', { target: 'Minimum', text: '400' });
    const b = await act('type', { target: 'Maximum', text: '650' });
    return judge(a.ok ? b : a, String(W.budget.value) === '400,650', W.budget);
  });
  await check('Two-thumb slider: a value past the other thumb is not reported as set', async () => {
    const r = await act('type', { target: 'Minimum', text: '900' });
    return r.ok && !/800|stopped|could not|not reach|still/i.test(r.text) ? fail(`(a) said OK, value ${JSON.stringify(W.budget.value)}: ${cut(r.text)}`) : true;
  });

  // ───────── Inputs ─────────
  await check('React-controlled input: the state gets the value', async () => {
    const r = await act('type', { target: 'Full name', text: 'Ada Lovelace' });
    return judge(r, W.fullName.value === 'Ada Lovelace' && $('#in-name').value === 'Ada Lovelace', W.fullName);
  });
  await check('Phone mask: digits typed, formatted value accepted', async () => {
    const r = await act('type', { target: 'Phone', text: '5551234567' });
    return judge(r, W.phone.value === '(555) 123-4567', W.phone);
  });
  await check('Card number and expiry masks', async () => {
    const a = await act('type', { target: 'Card number', text: '4242424242424242' });
    const b = await act('type', { target: 'Expiry', text: '1227' });
    return judge(a.ok ? b : a, W.card.number === '4242 4242 4242 4242' && W.card.expiry === '12/27', W.card);
  });
  await check('Currency mask: "$1,234.5" for 1234.5 is the same value', async () => {
    const r = await act('type', { target: 'Amount', text: '1234.5' });
    return judge(r, W.amount.value === 1234.5, W.amount);
  });
  await check('Currency mask: a different amount is still a mismatch', async () => {
    const ok = !TuffKeys.sameValue('$1,234.50', '234.5') && !TuffKeys.sameValue('$51,234.50', '1234.5') && TuffKeys.sameValue('€ 1,234.50', '1234.5') && TuffKeys.sameValue('1,234.50 USD', '1234.50');
    return ok || fail('sameValue accepts a different amount, or refuses a currency suffix');
  });
  await check('Uppercasing input', async () => {
    const r = await act('type', { target: 'Promo code', text: 'save20' });
    return judge(r, W.promo.value === 'SAVE20', W.promo);
  });
  await check('Validate on blur: the error shows up in the result that moves on', async () => {
    await act('type', { target: 'Email', text: 'not-an-email' });
    const r = await act('type', { target: 'Full name', text: 'Ada' });
    if (W.email.error !== 'Enter a valid email address') return judge(r, false, W.email);
    const t = tells(r, /Enter a valid email address/, 'the validation message is not in the result');
    return t !== true ? t : shows(lineOf(await snap(), /textbox "Email"/), /invalid/, 'the field is not marked invalid');
  });
  await check('Required and read-only fields are marked in the snapshot', async () => {
    const s = await snap();
    const a = shows(lineOf(s, /textbox "Email"/), /required/, 'aria-required is not shown');
    return a !== true ? a : shows(lineOf(s, /textbox "Account ID"/), /read-?only/, 'readonly is not shown');
  });
  await check('maxlength: a cut-off value is reported, with the limit', async () => {
    const r = await act('type', { target: 'Nickname', text: 'abcdefghijklmnop' });
    if (W.nick.value !== 'abcdefghij') return fail(`fixture: ${JSON.stringify(W.nick)}`);
    if (r.ok) return fail(`(a) said OK for a value cut to 10 characters: ${cut(r.text)}`);
    return tells(r, /10 characters|maxlength|at most 10/i, 'the error does not say the field holds at most 10 characters');
  });
  await check('OTP boxes: the whole code typed into the first box', async () => {
    const r = await act('type', { target: 'Please enter OTP character 1', text: '482913' });
    return judge(r, W.otp.code === '482913', W.otp);
  });
  await check('OTP boxes: one box at a time', async () => {
    let r;
    for (let i = 0; i < 6; i++) { r = await act('type', { target: `Please enter OTP character ${i + 1}`, text: '482913'[i] }); if (!r.ok) break; }
    return judge(r, W.otp.code === '482913', W.otp);
  });
  await check('Password: typed, never printed, show/hide toggles', async () => {
    const r = await act('type', { target: 'Password', text: 'S3cret!pass' });
    if (W.password.value !== 'S3cret!pass') return judge(r, false, { length: W.password.value.length });
    if (/S3cret/.test(r.text) === false && /S3cret/.test(await snap())) return fail('the snapshot prints the hidden password');
    const t = await act('click', { target: 'Show password' });
    return judge(t, W.password.shown === true && $('#in-pw').type === 'text', W.password);
  });
  await check('Number input: type a value', async () => {
    const r = await act('type', { target: 'Guests', text: '4' });
    return judge(r, W.guests.value === 4, W.guests);
  });
  await check('Number input: a value above max is flagged', async () => {
    const r = await act('type', { target: 'Guests', text: '40' });
    if (!r.ok) return true;
    return /invalid|max|at most|10\b/i.test(r.text) ? true : fail(`(a) typed 40 into a field that allows 1–10 and reported plain success: ${cut(r.text)}`);
  });
  await check('Number input: ArrowUp steps it', async () => {
    const r = await act('key', { target: 'Guests', keys: 'ArrowUp' });
    return judge(r, W.guests.value === 3, W.guests);
  });
  await check('Stepper buttons: repeat a click', async () => {
    const r = await act('clickRepeat', { target: 'Increase rooms', repeat: 3 });
    return judge(r, W.rooms.value === 4, W.rooms);
  });
  await check('Datalist: the snapshot lists its suggestions, any text is accepted', async () => {
    const s = shows(lineOf(await snap(), /textbox "Browser"/), /Firefox/, 'the datalist options are not shown');
    if (s !== true) return s;
    const r = await act('type', { target: 'Browser', text: 'Firefox' });
    return judge(r, W.browser.value === 'Firefox', W.browser);
  });
  await check('Tag input: Enter makes a chip, the remove button drops it', async () => {
    const a = await act('type', { target: 'Tags', text: 'alpha', submit: true });
    const b = await act('type', { target: 'Tags', text: 'beta', submit: true });
    if (W.tags.value.join() !== 'alpha,beta') return judge(a.ok ? b : a, false, W.tags);
    const r = await act('click', { target: 'Remove alpha' });
    return judge(r, W.tags.value.join() === 'beta', W.tags);
  });
  await check('Autosizing textarea: several lines', async () => {
    const r = await act('type', { target: 'Bio', text: 'Line one\nLine two\nLine three' });
    return judge(r, W.bio.value === 'Line one\nLine two\nLine three' && $('#in-bio').offsetHeight > 40, W.bio);
  });
  await check('Disabled input: typing is refused and goes nowhere else', async () => {
    await act('click', { target: 'Notes' });
    const r = await act('type', { target: 'Company', text: 'Initech' });
    return refused(r, $('#in-company').value === 'Northwind' && $('#in-other').value === '', { company: $('#in-company').value, notes: $('#in-other').value });
  });
  await check('Read-only input: typing is refused', async () => {
    const r = await act('type', { target: 'Account ID', text: 'AC-9999' });
    return refused(r, $('#in-account').value === 'AC-1001', { account: $('#in-account').value });
  });

  // ───────── Rich text ─────────
  await check('Quill-style editor: type, then replace', async () => {
    const a = await act('type', { target: 'Comment', text: 'Hello world' });
    if (W.quill.text !== 'Hello world') return judge(a, false, W.quill);
    const r = await act('type', { target: 'Comment', text: 'Second draft' });
    await sleep(0);
    return judge(r, W.quill.text === 'Second draft', W.quill);
  });
  await check('Quill-style editor: Bold, then type at the caret', async () => {
    await act('click', { target: 'Comment' });
    await act('click', { ref: ref(await snap(), 'button', 'B') });
    const r = await act('type', { text: 'loud' });
    await sleep(0);
    return judge(r, /<b>loud<\/b>|font-weight/.test(W.quill.html) && W.quill.text === 'loud', W.quill);
  });
  await check('Model-driven editor (beforeinput): type, then replace', async () => {
    const a = await act('type', { target: 'Notes editor', text: 'First line' });
    if (W.notes.text !== 'First line') return judge(a, false, W.notes);
    const r = await act('type', { target: 'Notes editor', text: 'Rewritten' });
    return judge(r, W.notes.text === 'Rewritten' && W.notes.reverted === 0, W.notes);
  });
  await check('Model-driven editor: several lines', async () => {
    const r = await act('type', { target: 'Notes editor', text: 'One\nTwo' });
    return judge(r, W.notes.text === 'One\nTwo', W.notes);
  });
  await check('Model-driven editor: pasted HTML keeps its structure', async () => {
    const r = await act('paste', { target: 'Notes editor', html: '<h1>Title</h1><ul><li>one</li><li>two</li></ul>', text: 'Title\none\ntwo' });
    return judge(r, W.notes.text === '# Title\n- one\n- two', W.notes);
  });
  await check('Toolbar toggle that cancels mousedown: the caret stays in the editor', async () => {
    await act('click', { target: 'Notes editor' });
    const c = await act('click', { target: 'Bold', near: 'Notes' });
    if (!W.notes.bold) return judge(c, false, W.notes);
    if (document.activeElement !== $('[aria-label="Notes editor"]')) return fail(`(a) the click moved focus to ${document.activeElement?.tagName} "${document.activeElement?.textContent}": a real click on a control that cancels mousedown leaves it where it was`);
    const r = await act('type', { text: 'loud' });
    return judge(r, W.notes.text === 'loud' && W.notes.blocks[0].runs[0]?.bold === true, W.notes);
  });
  await check('Typing with focus on a button is refused, not reported as typed', async () => {
    await act('click', { target: 'Apply filters' });
    const r = await act('type', { text: 'hello' });
    return refused(r, true, {});
  });

  // ───────── Toggles ─────────
  await check('ARIA switch', async () => {
    const r = await act('click', { target: 'Email notifications', role: 'switch' });
    if (!W.toggles.notify) return judge(r, false, W.toggles);
    return shows(lineOf(await snap(), /switch "Email notifications"/), /checked/, 'the switch is not shown as on');
  });
  await check('MUI checkbox in a label (transparent input over the box)', async () => {
    const r = await act('click', { target: 'Subscribe to newsletter' });
    if (!W.toggles.newsletter) return judge(r, false, W.toggles);
    return shows(lineOf(await snap(), /checkbox "Subscribe to newsletter"/), /checked/, 'not shown as checked');
  });
  await check('MUI checkbox without a label: listed by its aria-label, with its state', async () => {
    const s = await snap();
    const line = lineOf(s, /checkbox "Select row 1"/);
    if (!line) return fail(`(c) no checkbox "Select row 1" in the snapshot (the input is transparent): ${cut(s.split('\n').filter((l) => /newsletter|icon: mui/.test(l)).join(' / '))}`);
    const r = await act('click', { ref: /\[(e\d+)\]/.exec(line)[1] });
    if (!W.toggles.rowSelect) return judge(r, false, W.toggles);
    return shows(lineOf(await snap(), /checkbox "Select row 1"/), /checked/, 'not shown as checked');
  });
  await check('Screen-reader-only checkbox with a drawn box', async () => {
    const r = await act('click', { target: 'Remember me' });
    return judge(r, W.toggles.remember === true, W.toggles);
  });
  await check('Radio buttons drawn as labels (.btn-check)', async () => {
    const r = await act('click', { target: 'Express' });
    if (W.toggles.shipping !== 'Express') return judge(r, false, W.toggles);
    const s = await snap();
    const n = s.split('\n').filter((l) => /^\[e\d+\] \w+ "Express"/.test(l)).length;
    return n === 1 ? shows(lineOf(s, /"Express"/), /checked/, 'not shown as checked') : fail(`(c) "Express" is listed ${n} times (the input and its label)`);
  });
  await check('Toggle-button group (aria-pressed)', async () => {
    const r = await act('click', { target: 'Center' });
    if (W.toggles.align !== 'center') return judge(r, false, W.toggles);
    const s = await snap();
    return /button "Center" pressed/.test(s) && !/button "Left" pressed/.test(s) ? true : fail('(c) pressed state not shown');
  });
  await check('Star rating (hidden radios, labelled stars)', async () => {
    const r = await act('click', { target: '4 Stars' });
    return judge(r, W.toggles.rating === 4, W.toggles);
  });
  await check('<select multiple>: two options, and the snapshot shows both', async () => {
    const a = await act('selectOption', { target: 'Toppings', value: 'Cheese' });
    const r = await act('selectOption', { target: 'Toppings', value: 'Olives' });
    if (W.toggles.toppings.join() !== 'Cheese,Olives') return judge(a.ok ? r : a, false, W.toggles.toppings);
    return shows(lineOf(await snap(), /listbox "Toppings"/), /Cheese[^\]]*Olives/, 'the selection is not shown');
  });
  await check('<select multiple>: a list sets exactly those options', async () => {
    await act('selectOption', { target: 'Toppings', value: 'Cheese' });
    const r = await act('selectOption', { target: 'Toppings', value: 'Mushrooms, Peppers' });
    return judge(r, W.toggles.toppings.join() === 'Mushrooms,Peppers', W.toggles.toppings);
  });
  await check('Tri-state checkbox: the snapshot shows the mixed state of a native one', async () => shows(lineOf(await snap(), /checkbox "Select all"/), /mixed/, 'indeterminate is not shown'));
  await check('Tri-state checkbox: click resolves it', async () => {
    const r = await act('click', { target: 'Select all', role: 'checkbox' });
    const b = await act('click', { target: 'All notifications' });
    return judge(r.ok ? b : r, W.toggles.selectAll === true && W.toggles.allNotify === true, W.toggles);
  });
  await check('Space toggles a focused checkbox', async () => {
    const r = await act('key', { target: 'Select all', keys: 'Space' });
    return judge(r, W.toggles.selectAll === true, W.toggles);
  });

  // ───────── Disclosure ─────────
  await check('Accordion: expands, and its text is in the result', async () => {
    const r = await act('click', { target: 'Returns', role: 'button' });
    if (W.disc.accordion !== 'Returns') return judge(r, false, W.disc);
    return tells(r, /Returns are free for 30 days/, 'the opened panel is not in the result');
  });
  await check('Tabs: click selects, arrows move', async () => {
    const a = await act('click', { target: 'Billing' });
    if (W.disc.tab !== 'Billing') return judge(a, false, W.disc);
    const r = await act('key', { keys: 'ArrowRight' });
    if (W.disc.tab !== 'Team') return judge(r, false, W.disc);
    return shows(await snap(), /tab "Team" selected/, 'selected tab not shown');
  });
  await check('<details>: the snapshot shows whether it is open', async () => {
    const before = shows(lineOf(await snap(), /"Advanced options"/), /expanded=false/, 'a closed <details> has no state');
    if (before !== true) return before;
    const r = await act('click', { target: 'Advanced options' });
    if (!W.disc.details) return judge(r, false, W.disc);
    return shows(lineOf(await snap(), /"Advanced options"/), /expanded=true/, 'an open <details> has no state');
  });
  await check('Native modal <dialog>: open, fill, confirm', async () => {
    const o = await act('click', { target: 'Rename project…' });
    if (!W.disc.dialog.open) return judge(o, false, W.disc.dialog);
    const s = await snap();
    if (!/A dialog is open/.test(s)) return fail('(c) the snapshot does not lead with the dialog');
    await act('type', { target: 'Project name', text: 'Apollo' });
    const r = await act('click', { target: 'Confirm rename' });
    return judge(r, W.disc.dialog.result === 'confirm' && W.disc.dialog.name === 'Apollo', W.disc.dialog);
  });
  await check('Native modal <dialog>: a control behind it cannot be clicked', async () => {
    await act('click', { target: 'Rename project…' });
    const r = await act('click', { target: 'Archive project' });
    return refused(r, W.disc.behind === 0, { behind: W.disc.behind });
  });
  await check('Native modal <dialog>: Escape closes it', async () => {
    await act('click', { target: 'Rename project…' });
    const r = await act('key', { keys: 'Escape' });
    return judge(r, W.disc.dialog.open === false, W.disc.dialog);
  });
  await check('Popover API: open, use what is inside', async () => {
    const o = await act('click', { target: 'Share' });
    const t = tells(o, /button "Copy link"/, 'the popover content is not in the result');
    if (t !== true) return t;
    const r = await act('click', { target: 'Copy link' });
    return judge(r, W.disc.popover === 1, W.disc);
  });
  await check('Tooltip that appears 700 ms after hover: its text is in the result', async () => {
    const r = await act('hover', { target: 'Usage' });
    return tells(r, /Counts toward your monthly quota/, 'the hover result came back before the tooltip');
  });
  await check('Tooltip inside a shadow root: hover notices it and returns its text', async () => {
    const r = await act('hover', { target: 'Limits' });
    return tells(r, /Up to 500 requests per hour/, 'the shadow-root tooltip was not noticed by hover');
  });
  await check('Browser tooltip (title attribute): hover returns its text', async () => {
    const r = await act('hover', { target: 'Export' });
    return tells(r, /Exports the last 30 days as CSV/, 'a title tooltip is never in the DOM, and the result does not give it');
  });
  await check('Context menu on right-click', async () => {
    const o = await act('click', { target: 'report.pdf', button: 'right' });
    if (W.disc.menu.opens !== 1) return judge(o, false, W.disc.menu);
    const t = tells(o, /menuitem "Rename"/, 'the menu is not in the result');
    if (t !== true) return t;
    const r = await act('click', { target: 'Rename' });
    return judge(r, W.disc.menu.action === 'Rename', W.disc.menu);
  });
  await check('Right-click where the page has no menu says so', async () => {
    const r = await act('click', { target: 'Apply filters', button: 'right' });
    if (W.afterCombo !== 0) return fail(`(a) a right-click activated the button (${W.afterCombo})`);
    return tells(r, /no (custom |context )?menu|did not handle|browser's own menu/i, 'nothing says the page showed no menu of its own');
  });
  await check('Double-click to edit a cell, type, Enter', async () => {
    const o = await act('click', { target: '12', clicks: 2 });
    if (!W.disc.cell.editing) return judge(o, false, W.disc.cell);
    const t = tells(o, /textbox "Quantity for Widget"/, 'the editor that opened is not in the result');
    if (t !== true) return t;
    const r = await act('type', { text: '42', submit: true });
    return judge(r, W.disc.cell.value === '42' && W.disc.cell.commits === 1 && !W.disc.cell.editing, W.disc.cell);
  });
  await check('Edit a cell and commit by clicking elsewhere (blur)', async () => {
    await act('click', { target: '12', clicks: 2 });
    await act('type', { text: '77' });
    const r = await act('click', { target: 'Item' });
    return judge(r, W.disc.cell.value === '77' && !W.disc.cell.editing, W.disc.cell);
  });
  // Inbox rows: a star button, then the message, then a menu, all three named alike in every row.
  const inbox = (html = (n) => `<li><button aria-label="Star">☆</button><button><b>North Air</b> <span>${n}</span></button><button aria-label="More actions">⋯</button></li>`) => {
    const ul = document.createElement('ul');
    ul.innerHTML = ['Itinerary NA 1', 'Itinerary NA 2', 'Gate change NA 3'].map(html).join('');
    document.querySelector('section').prepend(ul);
    return ul;
  };
  await check('Rows of same-named buttons: one before its row\'s text says which row it is, and a click says it for all', async () => {
    const ul = inbox();
    try {
      const s = await snap(), stars = s.split('\n').filter((l) => /button "Star"/.test(l));
      if (!/\(row: North Air Itinerary NA 2\)/.test(stars[1] || '') || !/NA 3/.test(stars[2] || '')) return fail(`(c) ${stars.join(' / ')}`);
      if (/More actions".*row:/.test(s)) return fail('(c) a control after its row\'s text needs no note');
      const refs = [...s.matchAll(/\[(e\d+)\] button "More actions"/g)].map((m) => m[1]);
      const a = await act('click', { ref: refs[2] });
      return tells(a, /^Clicked \[e\d+\] button "More actions" \(row: North Air Gate change NA 3\)/, 'the click does not say which row it was in');
    } finally { ul.remove(); }
  });
  await check('Rows whose text comes first, and table rows, get no note', async () => {
    const ul = inbox((n) => `<li><span>${n}</span><button>Remove</button></li>`);
    const tb = document.createElement('table');
    tb.innerHTML = ['Ann', 'Ben', 'Cat'].map((n) => `<tr><td><button>Pick</button></td><td>${n}</td></tr>`).join('');
    ul.after(tb);
    try { return /button "(?:Remove|Pick)" \(row/.test(await snap()) ? fail('(c) noted needlessly') : true; } finally { ul.remove(); tb.remove(); }
  });
  await check('A dialog in front of a veil is found, with what aims outside it; a popover is not', async () => {
    const box = document.createElement('div');
    box.style.cssText = 'position:relative;height:200px';
    box.innerHTML = '<button>Finish task</button><div style="position:absolute;inset:0;background:#0006"><div role="dialog" aria-label="Submit this order?" style="background:#fff"><button>Cancel</button><button>Confirm</button></div></div>';
    document.querySelector('section').prepend(box);
    const dlg = box.querySelector('[role=dialog]');
    try {
      const done = ref(await snap(), 'button', 'Finish task');
      const out = T.dialogGate({ ref: done }), inside = T.dialogGate({ target: 'Confirm' }), none = T.dialogGate({});
      if (!out?.outside || !/dialog "Submit this order\?"/.test(out.desc) || !/"Cancel".*"Confirm"/.test(out.desc)) return fail(JSON.stringify(out));
      if (inside.outside || none.outside || inside.key !== out.key) return fail(JSON.stringify([inside, none]));
      dlg.parentElement.style.background = 'none';
      return T.dialogGate({ ref: done }) === null || fail('a popover without a veil was taken for a dialog over the page');
    } finally { box.remove(); }
  });
  await check('Press and hold', async () => {
    const r = await act('click', { target: 'Hold to confirm', hold: 800 });
    return judge(r, W.disc.hold === 1, { hold: W.disc.hold });
  });

  window.resetWidgets();
  return out.sort((a, b) => a.pass - b.pass);
};
