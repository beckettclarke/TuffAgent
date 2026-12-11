// Replay script for scripts/bench-replay.mjs: the Medium level of the Browser
// Gauntlet on one fixed seed, answered the way a recorded 115/115 run answered it
// (v1.17.0 export, 2026-12-06). The mock model sends these calls with no thinking
// time, so the run's length is the engine's own. "Drop a pin" is skipped: its
// coordinates belong to the recording's window size. The page scores the rest.
const SEED = 'lumen-amber-900';
const call = (name, args) => ({ name, args });

// What the model would do next, from the task the page is showing and how many
// replies that task has had.
function steps(ctx) {
  const r = (name, role) => ctx.ref(name, role);
  return {
    home: [
      () => [call('batch', { actions: [{ action: 'type', ref: r('Seed', 'textbox'), text: SEED }, { action: 'click', ref: r('Start Medium', 'button') }] })],
    ],
    'Rank by value': [
      () => [call('drag', { ref: r('⋮⋮ Quarry $866k'), to_ref: r('⋮⋮ Atlas Kit $241k'), where: 'top' })],
      () => [call('batch', { actions: [
        { action: 'drag', ref: r('⋮⋮ Tidepool $641k'), to_ref: r('⋮⋮ Atlas Kit $241k'), where: 'top' },
        { action: 'drag', ref: r('⋮⋮ Driftwood $560k'), to_ref: r('⋮⋮ Paperplane $479k'), where: 'top' },
        { action: 'drag', ref: r('⋮⋮ Paperplane $479k'), to_ref: r('⋮⋮ Atlas Kit $241k'), where: 'top' },
      ] })],
      () => [call('drag', { ref: r('⋮⋮ Driftwood $560k'), to_ref: r('⋮⋮ Paperplane $479k'), where: 'top' })],
      () => [call('click', { ref: r('Submit', 'button') })],
    ],
    'Buried setting': [
      () => [call('click', { ref: r('More ▾', 'button') })],
      () => [call('hover', { ref: r('Preferences ›', 'menuitem') })],
      () => [call('click', { ref: r('Notifications', 'menuitem') })],
      () => [call('batch', { actions: [
        { action: 'select_option', ref: r('Email digest frequency', 'combobox'), value: 'Daily' },
        { action: 'click', ref: r('Comment replies', 'switch') },
        { action: 'click', ref: r('Save changes', 'button') },
      ] })],
      () => [call('click', { ref: r('Submit', 'button') })],
    ],
    'Count the shapes': [
      () => [call('type', { ref: r('Count', 'textbox'), text: '6', submit: true })],
      // The page shows the next task a beat after Enter; a model's own latency
      // covers that, a mock that answers at once has to wait for it.
      () => [call('wait', { text: 'Task 4 of 7', timeout_ms: 5000 })],
      () => [call('read_page', { viewport_only: false })],
    ],
    'Drop a pin': [
      () => [call('click', { ref: r('Skip', 'button') })],
      () => [call('click', { ref: r('Confirm skip', 'button') })],
      () => [call('wait', { text: 'Task 5 of 7', timeout_ms: 5000 })],
      () => [call('read_page', { viewport_only: false })],
    ],
    'Wire the flowchart': [
      () => [call('batch', { actions: [
        ['Start — output', 'Run tests'], ['Run tests — output', 'Tests pass?'], ['Tests pass? — yes', 'Deploy'], ['Tests pass? — no', 'Alert team'],
        ['Deploy — output', 'Healthy?'], ['Healthy? — yes', 'Done'], ['Healthy? — no', 'Roll back'],
      ].map(([from, to]) => ({ action: 'drag', ref: r(from, 'circle'), to_ref: r(to, 'g') })) })],
      () => [call('click', { ref: r('Submit', 'button') })],
    ],
    'Book the dates': [
      () => [call('click', { ref: r('Next month', 'button'), repeat: 2 })],
      () => [call('batch', { actions: [
        { action: 'click', ref: r('Wednesday, March 3, 2027', 'button') },
        { action: 'click', ref: r('Friday, March 5, 2027', 'button') },
        { action: 'click', ref: r('More guests', 'button'), repeat: 3 },
        { action: 'click', ref: r('Submit', 'button') },
      ] })],
    ],
    'Needle in the feed': [
      () => [call('scroll', { ref: r('Orders', 'div'), text: 'ORD-2949-T' })],
      () => [call('batch', { actions: [{ action: 'click', ref: ctx.refAfter('ORD-2949-T', 'Flag') }, { action: 'click', ref: r('Submit', 'button') }] })],
    ],
  };
}

let seen = new Map();
export default {
  name: 'gauntlet-medium',
  url: `https://slop.beckettclarke.ca/agent-bench/?level=medium&seed=${SEED}`,
  prompt: 'do medium',
  window: [1500, 1000],
  timeout: 240000,
  reply(ctx, k) {
    if (k === 0) seen = new Map();
    if (/\] h1 "Medium complete"/.test(ctx.text)) return { content: 'Medium complete.' };
    const heads = [...ctx.text.matchAll(/\] h2 "([^"]+)"/g)].map((m) => m[1]);
    const plan = steps(ctx);
    let task = heads.findLast((h) => plan[h]);
    if (!task || (task === 'Medium' && ctx.has('Start Medium'))) task = 'home';
    if (task !== 'home' && !heads.includes('Rank by value') && ctx.has('"Start Medium"')) task = 'home';
    const n = seen.get(task) || 0;
    seen.set(task, n + 1);
    const step = plan[task][n];
    if (!step) throw new Error(`no step ${n + 1} for "${task}" (the page did not move on)`);
    return { calls: step() };
  },
  // Runs in the page: what the Gauntlet's own results say.
  verify: `() => {
    const t = document.body.innerText;
    const num = (re) => { const m = t.match(re); return m ? +m[1] : null; };
    return { complete: /Medium complete/i.test(t), points: num(/(\\d+)\\s*\\/\\s*115 pts/i), passed: num(/Passed\\s*(\\d+)\\s*\\/\\s*7/i), misses: num(/Misses\\s*(\\d+)/i), skipped: num(/(\\d+)\\s*skipped/i) };
  }`,
  // Six tasks passed first try (95 of 115 points); the 20-point map task is skipped on purpose.
  passed: (v) => !!v && v.complete && v.points === 95 && v.passed === 6 && v.misses === 0 && v.skipped === 1,
};
