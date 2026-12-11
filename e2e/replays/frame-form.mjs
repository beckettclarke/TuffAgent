// Replay script for scripts/bench-replay.mjs: a booking form that lives in a
// cross-origin iframe (e2e/fixtures/frame-form.html and the frame-form-*.html
// pages it embeds). Nothing here is from a benchmark site. The form's frame has a
// border and padding, sits partly below the fold, goes to a second document when
// its first step is submitted, and that document holds another frame, one more
// origin in. The scripted model reads the page, hovers, scrolls, fills, selects,
// submits, tries a ref from the document the frame left, finds the confirmation
// code in the frame's text, types it by label into the inner frame, presses Enter
// there and clicks Submit. Each step checks what the engine told it; the frames
// tell the page what reached them, and `passed` checks that record.
//
// On a build that cannot read into cross-origin frames the first step has no ref
// to act on and the replay ends there.
const call = (name, args) => ({ name, args });
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The newest ref the engine gave a control with exactly this name: a frame's refs
// carry the frame's name ("f2e5"), the page's own do not ("e5").
function ref(ctx, name, role = '') {
  const re = new RegExp(`\\[((?:f\\d+)?e\\d+)\\] ${role ? `${esc(role)} ` : '[^"\\n]*'}"${esc(name)}"`);
  const lines = ctx.text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) { const m = lines[i].match(re); if (m) return m[1]; }
  throw new Error(`no ref for ${role} "${name}" in what the engine has shown`);
}
const need = (ctx, what, ...parts) => {
  const miss = parts.filter((p) => (p instanceof RegExp ? !p.test(ctx.last) : !ctx.last.includes(p)));
  if (miss.length) throw new Error(`${what}: the result lacks ${miss.map(String).join(' and ')}\n${ctx.last.slice(0, 1500)}`);
};

const ANSWER = 'The demo request for Ada Lovelace (ada@northwind.example, team of 11–50) is submitted with confirmation code QX-4471.';
// trusted: whether the browser itself makes the clicks and keys (Chrome with the
// DevTools protocol) or the page runtime does (the path Firefox takes).
export function frameForm({ name, trusted }) {
  let stale = '', answered = false;
  const steps = [
    // 0: the run's first view already holds the frame's controls.
    (ctx) => { ref(ctx, 'Full name', 'textbox'); return [call('hover', { target: 'Why do we ask?' })]; },
    (ctx) => { need(ctx, 'hover in the frame', /Hovered \[f\d+e\d+\] link "Why do we ask\?"/, 'Only to schedule the demo'); return [call('scroll', { ref: ref(ctx, 'Continue', 'button') })]; },
    (ctx) => {
      need(ctx, 'scroll to a frame ref', /Scrolled \[f\d+e\d+\] button "Continue" into view/);
      stale = ref(ctx, 'Continue', 'button');
      return [call('batch', { actions: [
        { action: 'type', ref: ref(ctx, 'Full name', 'textbox'), text: 'Ada Lovelace' },
        { action: 'type', ref: ref(ctx, 'Work email', 'textbox'), text: 'ada@northwind.example' },
        { action: 'select_option', ref: ref(ctx, 'Team size', 'combobox'), value: '11–50' },
        { action: 'click', ref: ref(ctx, 'I agree to be contacted', 'checkbox') },
        { action: 'click', ref: stale },
      ] })];
    },
    // The frame went to its second document: the result says so, shows it (and the
    // frame inside it), and says what changed on the page around the frame.
    (ctx) => {
      need(ctx, 'submit in the frame', 'Ran 5 of 5 actions', /Frame f\d+ navigated → Booking · Confirm/, /refs are stale/, 'Confirm your request', /\[f\d+e\d+\] textbox "Confirmation code"/, /Outside frame f\d+:/, 'Details received for Ada Lovelace.');
      return [call('click', { ref: stale })];
    },
    (ctx) => { need(ctx, 'a ref from the document the frame left', new RegExp(`Ref ${stale} is stale: frame f\\d+ navigated`), 'Nothing was done'); return [call('get_text', { query: 'confirmation code' })]; },
    (ctx) => {
      need(ctx, 'get_text in frames', /In frame f\d+ \(Booking · Confirm/, 'QX-4471');
      return [call('type', { target: 'Confirmation code', text: ctx.last.match(/\b[A-Z]{2}-\d{4}\b/)[0] })];
    },
    (ctx) => { need(ctx, 'type by label in the inner frame', /Typed "QX-4471" into \[f\d+e\d+\] textbox "Confirmation code"/); return [call('key', { ref: ref(ctx, 'Confirmation code', 'textbox'), keys: 'Enter' })]; },
    (ctx) => { need(ctx, 'Enter in the inner frame', 'Pressed Enter', 'Code accepted.'); return [call('find', { query: 'Submit request' })]; },
    (ctx) => { need(ctx, 'find in frames', /\[f\d+e\d+\] button "Submit request"/); return [call('click', { ref: ref(ctx, 'Submit request', 'button') })]; },
    (ctx) => { need(ctx, 'click in the inner frame', /Clicked \[f\d+e\d+\] button "Submit request"/, 'Request submitted.', /Outside frame f\d+:/, 'Request received (QX-4471).'); return [call('wait', { text: 'Request submitted.', timeout_ms: 4000 })]; },
    (ctx) => { need(ctx, 'wait for text in a frame', 'Found "Request submitted."'); return null; },
  ];
  return {
    name,
    fixture: 'e2e/fixtures/frame-form.html',
    prompt: 'Request a demo for Ada Lovelace (ada@northwind.example, team of 11–50) with the booking form on this page, and finish it with the confirmation code it gives you.',
    window: [1300, 900],
    timeout: 240000,
    settings: { trusted },
    reply(ctx, k) {
      if (k === 0) { stale = ''; answered = false; }
      const step = steps[k];
      const calls = step ? step(ctx) : null;
      if (calls) return { calls };
      // Past the last step: the answer, or a bare OK when a final check only asks whether it still holds.
      if (/reply with only: OK/.test(ctx.last) && answered) return { content: 'OK' };
      answered = true;
      return { content: ANSWER };
    },
    verify: '() => window.__evalState',
    passed: (v) => !!v && v.done === true && v.code === 'QX-4471' && v.verified === true && v.hovered === true
      && v.step1?.name === 'Ada Lovelace' && v.step1?.email === 'ada@northwind.example' && v.step1?.team === '11–50' && v.step1?.agree === true
      && v.wrong?.length === 0
      // The checkbox, Continue and Submit each got one click, inside the control.
      && ['agree', 'go', 'submit'].every((id) => v.clicks.filter((c) => c.id === id).length === 1) && v.clicks.every((c) => c.inside)
      // Trusted input: every click and key came from the browser. Otherwise: none did.
      && v.clicks.every((c) => c.trusted === trusted)
      && (trusted ? v.keys?.name >= 12 && v.keys?.email >= 21 && v.keys?.code >= 8 : v.keys?.name === 0 && v.keys?.email === 0 && v.keys?.code === 0),
  };
}

export default frameForm({ name: 'frame-form', trusted: true });
