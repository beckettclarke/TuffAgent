// Replay script for scripts/bench-replay.mjs: ask another site's chat two
// questions and carry each answer back (e2e/fixtures/chat-stream.html, a local
// page; nothing here is from a benchmark site). Each answer starts late, streams
// over the network and pauses part-way, as a model's reply does. One call sends a
// question and one wait brings its whole answer back: wait stable:true holds
// through the silence before the first word and through the pause, because the
// request the Enter started is still open, and returns what arrived.
// In the 2026-11-10 chat-task export this cost a wait and one to four reads per
// answer, with waits that came back in 1–4 ms.
const call = (name, args) => ({ name, args });
const QUESTIONS = ['What is the refund window?', 'Who approves travel over $500?'];
const code = (text) => text.match(/The reference code for this answer is ([A-Z]+-\d+)\./)?.[1];

let codes = [];
export default {
  name: 'chat-stream',
  fixture: 'e2e/fixtures/chat-stream.html',
  prompt: 'Ask the assistant each of these and give me the reference code of each answer: "What is the refund window?" and "Who approves travel over $500?"',
  window: [1100, 800],
  timeout: 120000,
  reply(ctx, k) {
    if (k === 0) codes = [];
    // Every later round follows a send-and-wait: its result must hold the whole answer.
    else if (codes.length < QUESTIONS.length) {
      const c = code(ctx.last);
      if (!c) throw new Error(`the wait came back without the end of answer ${codes.length + 1}:\n${ctx.last.slice(0, 600)}`);
      if (!ctx.last.includes('word1 word2')) throw new Error('the wait came back without the start of the answer');
      codes.push(c);
    }
    if (codes.length < QUESTIONS.length) {
      // Send, and wait for the whole answer, in one call.
      return { calls: [call('batch', { actions: [
        { action: 'type', ref: ctx.ref('Message', 'textbox'), submit: true, text: QUESTIONS[codes.length] },
        { action: 'wait', stable: true, timeout_ms: 60000 },
      ] })] };
    }
    return { content: /reply with only: OK/.test(ctx.last) ? 'OK' : `Reference codes: ${codes.join(' and ')}.` };
  },
  verify: '() => window.__evalState',
  passed: (v) => !!v && v.asked?.length === 2 && v.done === 2 && codes.length === 2 && v.replies.every((r, i) => r.includes(codes[i])),
};
