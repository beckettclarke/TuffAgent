// Replay script for scripts/bench-replay.mjs: wire a small diagram editor, then
// read a chart, on a local page (e2e/fixtures/pipeline.html). Nothing here is
// from a benchmark site. It is for the rounds a model spends looking again:
// the scripted model acts the way the exported runs show models acting when a
// result leaves them unsure.
//   - After a batch of drags in a drawing, a model that isn't told what the
//     drags drew reads the page and takes a screenshot of the drawing before it
//     dares to save (the 1.17.0 Medium run spent 12 rounds there, and cleared
//     and redid correct work). Told that each drag's new line joins its two
//     ends, it saves.
//   - When a canvas comes into view, a model handed a whole-viewport image asks
//     for a crop of the canvas first (every exported run with a canvas does).
//     Handed the crop, it answers.
// So the round count here measures what the engine's results make unnecessary,
// under that stated behaviour; it says nothing about a real model's speed.
const call = (name, args) => ({ name, args });
const LINKS = [['Source', 'Clean'], ['Clean', 'Enrich'], ['Clean', 'Review'], ['Enrich', 'Publish']];

// What the newest tool result said (the script decides from it, as a model would).
const saidEveryLine = (text) => {
  const steps = text.split('\n').filter((l) => /^\d+\. Dragged /.test(l));
  return steps.length === LINKS.length && steps.every((l) => /new line|gained \d+ line/.test(l));
};

// The newest tool result (a screenshot that came with it is a message of its own, after it).
const lastResult = (ctx) => String(ctx.messages.findLast((m) => m.role === 'tool')?.content || '');

let seen = new Map(), notes = {};
function steps(ctx) {
  const r = (name, role) => ctx.ref(name, role);
  return {
    'Build the pipeline': [
      () => [call('batch', { actions: LINKS.map(([from, to]) => ({ action: 'drag', ref: r(`${from} — output`, 'circle'), to_ref: r(to, 'g') })) })],
      () => {
        notes.told = saidEveryLine(lastResult(ctx));
        return notes.told ? [call('click', { ref: r('Save pipeline', 'button') })] : [call('read_page', { mode: 'interactive' })];
      },
      () => (notes.told ? null : [call('screenshot', { ref: r('Pipeline editor') })]),
      () => (notes.told ? null : [call('click', { ref: r('Save pipeline', 'button') })]),
    ],
    'Check the chart': [
      () => {
        // The image that came with the result: the canvas itself, or the whole viewport?
        notes.crop = /a capture of it is attached:\nArea screenshot/.test(ctx.text);
        return notes.crop ? [call('type', { ref: r('Bars above the line', 'textbox'), text: '3', submit: true })] : [call('screenshot', { ref: r('Rows per stage', 'canvas') })];
      },
      () => (notes.crop ? null : [call('type', { ref: r('Bars above the line', 'textbox'), text: '3', submit: true })]),
    ],
    'All set': [
      () => [call('click', { ref: r('Finish', 'button') })],
    ],
  };
}

export default {
  name: 'pipeline',
  fixture: 'e2e/fixtures/pipeline.html',
  prompt: 'Wire the pipeline as the page lists it, save it, answer the chart question and finish.',
  window: [1300, 900],
  timeout: 120000,
  reply(ctx, k) {
    if (k === 0) { seen = new Map(); notes = {}; }
    const heads = [...ctx.text.matchAll(/\] h2 "([^"]+)"/g)].map((m) => m[1]);
    const plan = steps(ctx);
    const task = heads.findLast((h) => plan[h]);
    if (!task) throw new Error('no known step heading on the page');
    for (;;) {
      const n = seen.get(task) || 0;
      const step = plan[task][n];
      if (!step) {
        if (task !== 'All set') throw new Error(`no step ${n + 1} for "${task}" (the page did not move on)`);
        return { content: /reply with only: OK/.test(ctx.last) && seen.get('answered') ? 'OK' : (seen.set('answered', 1), 'The pipeline is wired and saved with 4 links, 3 bars are above the target line, and the setup is finished.') };
      }
      seen.set(task, n + 1);
      const calls = step();
      if (calls) return { calls };
    }
  },
  verify: '() => window.__evalState',
  passed: (v) => !!v && v.done === true && v.saved === true && v.edges?.length === 4 && v.wrongSaves === 0 && v.count === 3 && v.wrongCounts === 0 && v.drags === 4,
};
