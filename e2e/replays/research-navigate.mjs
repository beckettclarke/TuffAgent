// Replay script for scripts/bench-replay.mjs: research-read's task in single-tab
// mode as it was done before get_text took urls. There are no other tabs to
// open there, so the mock model walks the locked tab through the five product
// pages one navigate at a time (each comes back with its snapshot), goes back
// to the shortlist and enters the answer.
import { task, call, NAMES, lightest, submit, closing } from './research-read.mjs';

let stage = 0, urls = null, home = '';
export default {
  ...task,
  name: 'research-navigate',
  reply(ctx, k) {
    if (k === 0) {
      stage = 0;
      home = /Locked tab \[\d+\]: [^\n]* — (\S+)/.exec(ctx.text)?.[1] || '';
      if (!home) throw new Error('no locked tab in <context>');
      // Every address is taken now: the links are gone once the tab moves on.
      urls = NAMES.map((n) => {
        const path = new RegExp(`\\] link "${n}" → (\\S+)`).exec(ctx.text)?.[1];
        if (!path) throw new Error(`no link "${n}" in what the engine has shown`);
        return new URL(path, home).href;
      });
    }
    if (stage < urls.length) return { calls: [call('navigate', { url: urls[stage++] })] };
    if (stage === urls.length) { stage++; return { calls: [call('navigate', { url: home })] }; }
    const best = lightest(ctx.text);
    if (stage === urls.length + 1) { stage++; return { calls: [submit(ctx, best)] }; }
    return closing(ctx, best, stage++ > urls.length + 2);
  },
};
