// Replay script for scripts/bench-replay.mjs: a drawing with nothing to aim at but its
// pixels (e2e/fixtures/wiring.html), worked the way two logged Medium runs worked one.
// 1. Zoom out and a coordinate drag in one batch: the click runs, the drag is held back
//    (it was measured on the view before the zoom) and the new view comes with the answer.
// 2. Two crops of that view, given in its own pixels.
// 3. Four coordinate drags and Submit in one batch.
// `passed` reads the page's own record, and `reply` throws where a result is not as said.
const call = (name, args) => ({ name, args });
const NODES = { Intake: [120, 120], Review: [620, 300], Build: [160, 760], Ship: [1200, 260], Archive: [1240, 860] };
const WIRES = [['Intake', 'Review'], ['Review', 'Build'], ['Build', 'Ship'], ['Ship', 'Archive']];

// The newest view, and its pixels for a spot on the zoomed-out board (half size, at 41, 81).
function view(ctx) {
  const m = [...ctx.text.matchAll(/view_id (\d+); (\d+)×(\d+) image, (\d+)×(\d+) CSS viewport/g)].at(-1);
  if (!m) throw new Error('no view of the board to measure on');
  const [id, w, , vw] = m.slice(1).map(Number);
  const px = (x, y) => [Math.round((41 + x / 2) * w / vw), Math.round((81 + y / 2) * w / vw)];
  return { id, px, scale: w / vw };
}
// What the last call answered (its picture follows as a message of its own).
const answer = (ctx) => String(ctx.messages.findLast((m) => m.role === 'tool')?.content || '');
const need = (ok, what) => { if (!ok) throw new Error(what); };

export default {
  name: 'wiring',
  fixture: 'e2e/fixtures/wiring.html',
  prompt: 'Wire Intake to Review to Build to Ship to Archive, then submit.',
  window: [1300, 900],
  timeout: 60000,
  ready: '() => !!window.S',
  reply(ctx, k) {
    const last = answer(ctx);
    if (k === 0) {
      return { calls: [call('batch', { actions: [
        { action: 'click', target: 'Zoom out' },
        { action: 'drag', start_x: 421, start_y: 256, to_x: 700, to_y: 436 },
      ] })] };
    }
    if (k === 1) {
      need(/Ran 1 of 2 actions[\s\S]*Step 2 did not run: a coordinate drag has to come before/.test(last), `the late drag was not held back: ${last.slice(0, 300)}`);
      const v = view(ctx), box = (n) => [...v.px(NODES[n][0], NODES[n][1]), Math.round(150 * v.scale), Math.round(60 * v.scale)];
      return { calls: [call('screenshot', { regions: [box('Ship'), box('Archive')], space: 'image', view_id: v.id })] };
    }
    if (k === 2) {
      need(!/OFF_SCREEN|Error/.test(last), `the crops failed: ${last.slice(0, 300)}`);
      const v = view({ text: ctx.text.slice(0, ctx.text.lastIndexOf(last.slice(0, 200))) });
      return { calls: [call('batch', { actions: [...WIRES.map(([a, b]) => {
        const [x, y] = v.px(NODES[a][0] + 260, NODES[a][1] + 55), [tx, ty] = v.px(NODES[b][0] + 40, NODES[b][1] + 55);
        return { action: 'drag', start_x: x, start_y: y, to_x: tx, to_y: ty, space: 'image', view_id: v.id };
      }), { action: 'click', target: 'Submit' }] })] };
    }
    if (k === 3) need(/Ran 5 of 5 actions/.test(last), `the wires and Submit did not all run: ${last.slice(0, 400)}`);
    return { content: 'Wired in order and submitted: the page says Correct.' };
  },
  verify: '() => ({ done: S.done, submits: S.submits, wrong: S.wrong, lines: S.lines.length })',
  passed: (v) => !!v && v.done && v.submits === 1 && v.wrong === 0 && v.lines === 4,
};
