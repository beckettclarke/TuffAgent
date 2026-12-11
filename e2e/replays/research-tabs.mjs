// Replay script for scripts/bench-replay.mjs: research-read's task done the way
// it was done before get_text took urls. The mock model opens the five product
// pages as tabs in one response (they load together; the one opened last comes
// back with its snapshot), reads the other four with get_text and their tab ids,
// switches back to the shortlist, enters the answer and closes what it opened.
// Needs the whole browser, so it runs in Full access mode.
import { task, call, NAMES, lightest, submit, closing } from './research-read.mjs';

// The shortlist's tab and address, from the run's <context>.
const home = (ctx) => {
  const m = /Current tab \[(\d+)\]: [^\n]* — (\S+)/.exec(ctx.text);
  if (!m) throw new Error('no current tab in <context>');
  return { id: +m[1], url: m[2] };
};
// A product page's address: the snapshot prints same-site links as paths.
export const pageUrl = (ctx, name) => {
  const path = new RegExp(`\\] link "${name}" → (\\S+)`).exec(ctx.text)?.[1];
  if (!path) throw new Error(`no link "${name}" in what the engine has shown`);
  return new URL(path, home(ctx).url).href;
};
// The tabs the run opened, by product name. Keyed by address: a tab still
// loading is reported with no title yet.
const opened = (ctx, urls) => {
  const ids = Object.fromEntries([...ctx.text.matchAll(/Opened tab \[(\d+)\] [^\n]*? — (\S+)/g)].map((m) => [m[2], +m[1]]));
  return Object.fromEntries(NAMES.filter((n) => ids[urls[n]]).map((n) => [n, ids[urls[n]]]));
};

let stage = 0, urls = {};
export default {
  ...task,
  name: 'research-tabs',
  settings: { mode: 'full' },
  reply(ctx, k) {
    if (k === 0) { stage = 0; urls = Object.fromEntries(NAMES.map((n) => [n, pageUrl(ctx, n)])); }
    if (stage === 0) { stage = 1; return { calls: NAMES.map((n) => call('tab_open', { url: urls[n] })) }; }
    const tabs = opened(ctx, urls);
    if (stage === 1) {
      stage = 2;
      // The page that came back with its snapshot needs no second read.
      const current = +(/Opened tab \[(\d+)\][^\n]*\(now current\)/.exec(ctx.text)?.[1] || 0);
      const unread = NAMES.filter((n) => tabs[n] !== current);
      if (unread.some((n) => !tabs[n])) throw new Error(`not every page opened: ${JSON.stringify(tabs)}`);
      return { calls: unread.map((n) => call('get_text', { tab_id: tabs[n] })) };
    }
    const best = lightest(ctx.text);
    // Back to the shortlist, the answer, and the opened tabs closed: one response.
    // (The answer is not aimed at the shortlist with tab_id from another tab: typing
    // into a background tab never returned in headless Chrome, in 1.22.0 as well.)
    if (stage === 2) { stage = 3; return { calls: [call('tab_switch', { tab_id: home(ctx).id }), submit(ctx, best), call('tab_close', { tab_ids: Object.values(tabs) })] }; }
    return closing(ctx, best, stage++ > 3);
  },
};
