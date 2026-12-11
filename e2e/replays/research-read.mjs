// Replay script for scripts/bench-replay.mjs: a question whose answer is spread
// over five pages (e2e/fixtures/research/, a shortlist of laptops and their
// product pages; nothing here is from a benchmark site). The mock model reads
// all five in ONE call, get_text with urls (the link refs of the shortlist it is
// looking at), works the answer out of what came back, and enters it in the
// shortlist's answer box, which records it for `passed`.
// research-tabs.mjs and research-navigate.mjs do the same task by opening the pages.
export const call = (name, args) => ({ name, args });
export const NAMES = ['Aster 13', 'Borealis 14', 'Cinder 15', 'Dune 13 Air', 'Ember 16'];
const SITE = ' | Fernhill Laptops — ';

// What the engine has shown about each laptop so far: weight and current price,
// from whichever read brought it (a background read prints "| Weight | 0.98 kg |",
// a snapshot the same, a tab's get_text "Weight<tab>0.98 kg").
export function facts(text) {
  const marks = [...text.matchAll(new RegExp(`(${NAMES.join('|')})${SITE.replace(/[|]/g, '\\$&')}`, 'g'))];
  const found = {};
  marks.forEach((m, i) => {
    const part = text.slice(m.index, marks[i + 1]?.index ?? text.length);
    const weight = /Weight[\s|]+([\d.]+) kg/.exec(part), price = /Now (\$[\d,]+)/.exec(part);
    if (weight && price) found[m[1]] = { name: m[1], weight: +weight[1], price: price[1] };
  });
  return found;
}
export function lightest(text) {
  const f = facts(text);
  const missing = NAMES.filter((n) => !f[n]);
  if (missing.length) throw new Error(`no weight and price read yet for: ${missing.join(', ')}`);
  return Object.values(f).sort((a, b) => a.weight - b.weight)[0];
}
export const answerOf = (best) => `${best.name} — ${best.price}`;
// The answer goes into the shortlist's box.
export const submit = (ctx, best) => call('batch', { actions: [
  { action: 'type', ref: ctx.ref('Answer', 'textbox'), text: answerOf(best) },
  { action: 'click', ref: ctx.ref('Submit answer', 'button') },
] });
// The last words: the answer, or a bare OK when a final check only asks whether it holds.
export const closing = (ctx, best, said) => ({ content: said && /reply with only: OK/.test(ctx.last) ? 'OK' : `The lightest of the five is the ${best.name} at ${best.weight} kg; it costs ${best.price}. Entered as "${answerOf(best)}".` });

export const task = {
  fixture: 'e2e/fixtures/research/index.html',
  prompt: 'Which of the five laptops on this shortlist is the lightest, and what does it cost now? Enter it in the answer box as "<name> — <price>" and submit.',
  window: [1300, 900],
  timeout: 120000,
  verify: '() => window.__evalState',
  passed: (v) => !!v && v.submitted === 1 && v.answer === 'Dune 13 Air — $1,249',
};

let stage = 0;
export default {
  ...task,
  name: 'research-read',
  reply(ctx, k) {
    if (k === 0) stage = 0;
    // One call, five pages: the links are on the page, so their refs are enough.
    if (stage === 0) { stage = 1; return { calls: [call('get_text', { urls: NAMES.map((n) => ctx.ref(n, 'link')) })] }; }
    const best = lightest(ctx.text);
    if (stage === 1) { stage = 2; return { calls: [submit(ctx, best)] }; }
    return closing(ctx, best, stage++ > 2);
  },
};
