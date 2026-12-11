// Replay script for scripts/bench-replay.mjs: a four-step account setup on a
// local page (e2e/fixtures/office-flow.html). Nothing here is from a benchmark
// site. It has what ordinary web apps have: a step that renders a beat after its
// button, a Save that only shows a toast, a clock rewriting its text four times a
// second, a custom dropdown, a long scrolling list and a field whose Enter
// submits the step. The page records what was done; `passed` checks that record.
const call = (name, args) => ({ name, args });

function steps(ctx) {
  const r = (name, role) => ctx.ref(name, role);
  return {
    'Step 1 of 4: Contact details': [
      () => [call('batch', { actions: [
        { action: 'type', ref: r('Full name', 'textbox'), text: 'Ada Lovelace' },
        { action: 'type', ref: r('Work email', 'textbox'), text: 'ada@northwind.example' },
        { action: 'select_option', ref: r('Country', 'combobox'), value: 'Canada' },
        { action: 'click', ref: r('I accept the terms of service', 'checkbox') },
        { action: 'click', ref: r('Continue', 'button') },
      ] })],
      // Only needed while the engine returns before the next step has rendered.
      () => [call('wait', { text: 'Step 2 of 4', timeout_ms: 5000 })],
      () => [call('read_page', {})],
    ],
    'Step 2 of 4: Preferences': [
      () => [call('click', { ref: r('Plan: Starter ▾', 'button') })],
      () => [call('click', { ref: r('Business', 'option') })],
      () => [call('batch', { actions: [
        { action: 'click', ref: r('Weekly digest email', 'checkbox') },
        { action: 'click', ref: r('Save changes', 'button') },
      ] })],
      () => [call('click', { ref: r('Next', 'button') })],
      () => [call('wait', { text: 'Step 3 of 4', timeout_ms: 5000 })],
      () => [call('read_page', {})],
    ],
    'Step 3 of 4: Review invoices': [
      () => [call('scroll', { ref: r('Invoices'), text: 'INV-2041' })],
      () => [call('click', { ref: ctx.refAfter('INV-2041', 'Approve') })],
      () => [call('type', { ref: r('Note for finance', 'textbox'), text: 'Approved after review', submit: true })],
      () => [call('wait', { text: 'Step 4 of 4', timeout_ms: 5000 })],
      () => [call('read_page', {})],
    ],
    'Step 4 of 4: Done': [
      () => [call('type', { ref: r('Reference code (optional)', 'textbox'), text: 'NW-7731' })],
    ],
  };
}

const ANSWER = 'Setup is complete: Ada Lovelace on the Business plan, invoice INV-2041 approved, reference NW-7731.';
let seen = new Map();
export default {
  name: 'office-flow',
  fixture: 'e2e/fixtures/office-flow.html',
  prompt: 'Finish the account setup for Ada Lovelace (ada@northwind.example, Canada): Business plan, no weekly digest, approve invoice INV-2041 only with the note "Approved after review", then put NW-7731 in the reference field.',
  window: [1300, 900],
  timeout: 120000,
  reply(ctx, k) {
    if (k === 0) seen = new Map();
    const heads = [...ctx.text.matchAll(/\] h2 "([^"]+)"/g)].map((m) => m[1]);
    const plan = steps(ctx);
    const task = heads.findLast((h) => plan[h]);
    if (!task) throw new Error('no known step heading on the page');
    const n = seen.get(task) || 0;
    const step = plan[task][n];
    if (!step) {
      // Past the last step: the answer, or a bare OK when a final check asks
      // only whether the answer already given still holds.
      if (task !== 'Step 4 of 4: Done') throw new Error(`no step ${n + 1} for "${task}" (the page did not move on)`);
      return { content: /reply with only: OK/.test(ctx.last) && seen.get('answered') ? 'OK' : (seen.set('answered', 1), ANSWER) };
    }
    seen.set(task, n + 1);
    return { calls: step() };
  },
  verify: '() => window.__evalState',
  passed: (v) => !!v && v.done === true && v.contact?.name === 'Ada Lovelace' && v.contact?.email === 'ada@northwind.example' && v.contact?.country === 'Canada'
    && v.prefs?.plan === 'Business' && v.prefs?.digest === false && v.saved === 1 && v.approved?.length === 1 && v.approved[0] === 'INV-2041'
    && v.note === 'Approved after review' && v.reference === 'NW-7731' && v.wrong?.length === 0,
};
