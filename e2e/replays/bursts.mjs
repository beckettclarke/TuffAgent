// Replay script for scripts/bench-replay.mjs: one `reorder` and one `drag_paths` on a
// page that draws its list and its diagram anew after every drop (e2e/fixtures/bursts.html).
// The list moves only by the handles in its rows, so the handles are what is passed.
// `reply` throws where a result does not say what the calls did.
const call = (name, args) => ({ name, args });
const answer = (ctx) => String(ctx.messages.findLast((m) => m.role === 'tool')?.content || '');
const need = (ok, what) => { if (!ok) throw new Error(what); };

export default {
  name: 'bursts',
  fixture: 'e2e/fixtures/bursts.html',
  prompt: 'Sort the list by votes, most first, wire Draft to Test to Sign and Test to Ship, then submit.',
  window: [1300, 900],
  timeout: 60000,
  ready: '() => !!window.S',
  reply(ctx, k) {
    const last = answer(ctx), r = (name, role) => ctx.ref(name, role);
    if (k === 0) return { calls: [call('reorder', { order: ['Dogwood', 'Birch', 'Elm', 'Cedar', 'Ash'].map((n) => r(`Move ${n}`, 'button')) })] };
    if (k === 1) {
      need(/The list is in the order asked for\./.test(last), `reorder did not say the order is right: ${last.slice(0, 400)}`);
      return { calls: [call('drag_paths', { paths: [['Draft', 'Test'], ['Test', 'Sign'], ['Test', 'Ship']].map(([a, b]) => ({ ref: r(`${a} output`, 'circle'), to_ref: r(b, 'g') })) })] };
    }
    if (k === 2) {
      need(/All 3 new lines join the two ends/.test(last), `drag_paths did not say the lines join: ${last.slice(0, 600)}`);
      return { calls: [call('click', { target: 'Submit' })] };
    }
    return { content: 'Sorted, wired and submitted: the page says Correct.' };
  },
  verify: '() => ({ done: S.done, submits: S.submits, wrong: S.wrong, drops: S.drops, order: S.order, lines: S.lines })',
  passed: (v) => !!v && v.done && v.submits === 1 && v.wrong === 0,
};
