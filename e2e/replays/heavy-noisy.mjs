// Replay script for scripts/bench-replay.mjs: an admin screen of about 17,000
// elements (e2e/fixtures/heavy-page.html) that keeps the background traffic real
// sites keep: an analytics hit every 300 ms, a long-poll that is re-issued, and a
// stream that never ends. Nothing here is a benchmark's page. The run filters a
// long table, edits one order in a dialog (a save the page really waits for),
// finds a fact at the bottom, reads, searches and captures the page, then moves
// to a short sign-in page whose document never finishes loading and signs in.
// It is there to time the tools on a heavy, noisy page; `passed` checks the
// page's own record of what was done.
// HEAVY_FLAGS replaces the query string (HEAVY_FLAGS="nodes=20000" is the same
// page with no background traffic).
const call = (name, args) => ({ name, args });
const FLAGS = process.env.HEAVY_FLAGS || 'nodes=20000&tracker=300&poll=1&stream=1';
const ORDER = 'ORD-11827';
const NEXT = 'sparse=1&hang=1&tracker=300';

const ANSWER = `${ORDER} is saved as Done, the returns code is ZX-4471-KESTREL, and ada@northwind.example is signed in.`;
export default {
  name: 'heavy-noisy',
  fixture: `e2e/fixtures/heavy-page.html?${FLAGS}`,
  ready: '() => !!(window.__evalState && window.__evalState.elements)',
  prompt: `Set order ${ORDER} to Done, tell me the warehouse code for returns, then sign in on the sign-in page as ada@northwind.example.`,
  window: [1300, 900],
  timeout: 240000,
  reply(ctx, k) {
    const r = (name, role) => ctx.ref(name, role);
    const here = ctx.text.match(/— (http:\/\/127\.0\.0\.1:\d+\/[^\s?]+)\?/)?.[1];
    const script = [
      () => [call('type', { ref: r('Filter orders', 'textbox'), text: ORDER })],
      () => [call('click', { target: 'Edit', near: ORDER })],
      () => [call('batch', { actions: [
        { action: 'select_option', ref: r('New status', 'combobox'), value: 'Done' },
        { action: 'click', ref: r('Save order', 'button') },
      ] })],
      () => [call('scroll', { text: 'ZX-4471-KESTREL' })],
      () => [call('get_text', { query: 'warehouse code returns' }), call('find', { query: 'Release notes' })],
      () => [call('read_page', {})],
      () => [call('scroll', { direction: 'top' })],
      () => [call('screenshot', {})],
      () => [call('wait', { text: 'never shown on this page', timeout_ms: 1200 })],
      () => [call('navigate', { url: `${here}?${NEXT}` })],
      () => [call('batch', { actions: [
        { action: 'type', ref: r('Email', 'textbox'), text: 'ada@northwind.example' },
        { action: 'type', ref: r('Password', 'textbox'), text: 'correct horse' },
        { action: 'click', ref: r('Sign in', 'button') },
      ] })],
      () => [call('read_page', {})],
    ];
    if (k < script.length) return { calls: script[k]() };
    return { content: /reply with only: OK/.test(ctx.last) ? 'OK' : ANSWER };
  },
  verify: '() => window.__evalState',
  passed: (v) => !!v && v.signedIn === 'ada@northwind.example' && v.before?.saved === 1 && v.before.edits.length === 1
    && v.before.edits[0].id === ORDER && v.before.edits[0].status === 'Done' && v.before.filter === ORDER,
};
