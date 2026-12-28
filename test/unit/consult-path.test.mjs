// The expert (consult) path against fake streams: what ends a call, what a call
// that ran out of time still gives back, and what the log keeps about it.
// From the 1.19.1 Hard export: six calls, 557 s, the last one stopped by the user
// after 4.5 minutes with nothing in the log to say whether the expert had started.
// Run with: node --test test/consult-path.test.mjs (test/unit.mjs runs it too).
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { complete, apiError } = await import('../../src/llm/llm.js');
const { runConsult, consultTool, consultEffort, ConsultRaiseGate, countMismatch, CONSULT_TIMEOUT_MS } = await import('../../src/llm/consult.js');
const { backendOf } = await import('../../src/llm/backends.js');

const enc = new TextEncoder();
const chunk = (o) => enc.encode(`data: ${JSON.stringify(o)}\n\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A provider with no keep-alives: nothing at all for `thinkMs` (the model is
// thinking out of sight), then the pieces, `gapMs` apart; then the usage.
function silentThenAnswer({ thinkMs = 0, pieces = ['B'], gapMs = 0, usage = { prompt_tokens: 900, completion_tokens: 400, total_tokens: 1300, completion_tokens_details: { reasoning_tokens: 350 } }, hangAfter = false } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return new Response(new ReadableStream({
      async start(c) {
        let dead = false, wake = null;
        init.signal.addEventListener('abort', () => { dead = true; wake?.(); try { c.error(new DOMException('aborted', 'AbortError')); } catch {} });
        // Ends with the request, so a test that stops early leaves no timer behind.
        await new Promise((r) => { const t = setTimeout(r, thinkMs); wake = () => { clearTimeout(t); r(); }; });
        for (const p of pieces) {
          if (dead) return;
          c.enqueue(chunk({ choices: [{ delta: { content: p } }] }));
          if (gapMs) await sleep(gapMs);
        }
        if (dead || hangAfter) return;
        c.enqueue(chunk({ choices: [{ delta: {}, finish_reason: 'stop' }], usage }));
        c.close();
      },
    }));
  };
  return calls;
}
const cfgFor = (over = {}) => ({
  name: 'Expert', model: 'gpt-x', backend: backendOf('openai', { keys: { openai: 'k' } }), vision: true, effort: 'medium', maxCalls: 6,
  price: { in: 1e-6, out: 1e-5 }, stats: { calls: 0, cost: 0, tokens: 0, ms: 0 }, complete, ...over,
});

test('stream client: idleMs replaces the two-minute silence limit, both ways', async () => {
  // Shorter: silence past it is a dead stream, as IDLE_MS is for the main model.
  silentThenAnswer({ thinkMs: 3000 });
  const t0 = performance.now();
  const cut = await complete({ backend: cfgFor().backend, body: {}, idleMs: 120 }).catch((e) => e);
  assert.match(cut.message, /stream stalled/); assert.equal(cut.retriable, true);
  assert.ok(performance.now() - t0 < 2000, 'cut at the limit, not when the reply would have come');
  // Longer: the same silence is waited out and the reply arrives.
  silentThenAnswer({ thinkMs: 300 });
  const r = await complete({ backend: cfgFor().backend, body: {}, idleMs: 5000 });
  assert.equal(r.msg.content, 'B');
});

test('an expert that thinks in silence is waited out to the budget, in one attempt', async () => {
  // What the stream client does to this call when its own limit is under the
  // thinking time (two minutes against a three-minute budget in the real thing):
  silentThenAnswer({ thinkMs: 350 });
  const asMain = await complete({ backend: cfgFor().backend, body: {}, idleMs: 100 }).catch((e) => e);
  assert.match(asMain.message, /stream stalled/, 'the cut the expert call used to get, and then retry from the start');

  const calls = silentThenAnswer({ thinkMs: 350 });
  const cfg = cfgFor({ timeoutMs: 4000 });
  const r = await runConsult({ question: 'Which option?' }, { cfg });
  assert.match(r.text, /^Expert answered:\nB\n\n\(Act on this answer directly/);
  assert.equal(calls.length, 1, 'no resend');
  assert.equal(r.metrics.consult_attempts, 1);
  assert.ok(r.metrics.consult_first_ms >= 300, `first piece after the thinking (${r.metrics.consult_first_ms} ms)`);
  assert.equal(r.metrics.consult_reasoning_tokens, 350); assert.equal(r.metrics.consult_out_tokens, 400);
  assert.equal(cfg.stats.calls, 1); assert.equal(cfg.stats.open, null);
});

test('the budget is what the stream client is told to wait', async () => {
  let seen;
  const stub = async (o) => { seen = o; return { msg: { role: 'assistant', content: 'ok' }, usage: {}, finish: 'stop' }; };
  await runConsult({ question: 'q' }, { cfg: cfgFor({ complete: stub, timeoutMs: 7000 }) });
  assert.equal(seen.idleMs, 7000);
  await runConsult({ question: 'q' }, { cfg: cfgFor({ complete: stub }) });
  assert.equal(seen.idleMs, CONSULT_TIMEOUT_MS);
});

test('out of time while writing: what the expert wrote comes back, marked as cut', async () => {
  silentThenAnswer({ thinkMs: 20, pieces: ['1. B (the second option)', '\n2. 42 because'], gapMs: 30, hangAfter: true });
  const cfg = cfgFor({ timeoutMs: 400 });
  const seen = [];
  const r = await runConsult({ questions: ['Pick', 'Compute'] }, { cfg, onProgress: (p) => seen.push(p.text) });
  assert.match(r.text, /^Expert answered, but was cut off after \d+ seconds \(the time allowed for one call\)/);
  assert.match(r.text, /so the end may be missing:\n1\. B \(the second option\)\n2\. 42 because/);
  assert.match(r.text, /Use the parts that are complete/);
  assert.doesNotMatch(r.text, /Act on this answer directly/, 'a cut answer is not "the answer"');
  assert.equal(r.metrics.consult_cut, true); assert.equal(r.metrics.consult_estimated, true, 'no usage came, so the cost is not known');
  assert.match(r.label, /≈/);
  assert.equal(cfg.stats.calls, 1, 'it was used, so it counts');
  assert.ok(seen.includes('1. B (the second option)'));
});

test('out of time with nothing written: an error that says so, logged with where the time went', async () => {
  silentThenAnswer({ thinkMs: 60000 });
  const cfg = cfgFor({ timeoutMs: 150 });
  const e = await runConsult({ question: 'q', effort: 'high', screenshots: [{ region: [0, 0, 10, 10] }] }, { cfg, capture: async () => ({ url: 'data:image/jpeg;base64,QQ==', caption: 'x' }), pageText: async () => ({ text: '', title: '', url: '' }) }).catch((x) => x);
  assert.match(e.message, /Consult failed \(Expert\): no answer after .* at high effort.*Decide this with what you have/);
  assert.deepEqual({ ...e.metrics, consult_ms: 0 }, {
    consult_backend: 'openai', consult_model: 'gpt-x', consult_ms: 0, consult_images: 1, consult_questions: 1, consult_effort: 'high',
    consult_attempts: 1, consult_first_ms: 0, consult_timeout: true,
  });
  assert.ok(e.metrics.consult_ms >= 140);
  assert.equal(cfg.stats.calls, 0); assert.equal(cfg.stats.open, null);
  assert.ok(cfg.stats.ms >= 140, 'time waited on the expert counts, answered or not');
});

test('a retried call says how many tries it took', async () => {
  let n = 0;
  const cfg = cfgFor({ complete: async (o) => {
    if (n++ < 2) throw apiError('503 · busy', { status: 503, retryAfter: 0.01 });
    o.onText('fine');
    return { msg: { role: 'assistant', content: 'fine' }, usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }, finish: 'stop' };
  } });
  const r = await runConsult({ question: 'q' }, { cfg });
  assert.equal(r.metrics.consult_attempts, 3);
  // A failure keeps the count too.
  const bad = cfgFor({ complete: async () => { throw apiError('503 · busy', { status: 503, retryAfter: 0.01 }); } });
  const e = await runConsult({ question: 'q' }, { cfg: bad }).catch((x) => x);
  assert.match(e.message, /Consult failed \(Expert\): 503/); assert.equal(e.metrics.consult_attempts, 3);
});

test('a call the run is stopped in stays on the totals as open, with how far it got', async () => {
  silentThenAnswer({ thinkMs: 60000 });
  const cfg = cfgFor({ timeoutMs: 60000 });
  const ac = new AbortController();
  const p = runConsult({ question: 'q', effort: 'high' }, { cfg, signal: ac.signal }).catch((x) => x);
  await sleep(80);
  // What the panel reads when it logs the run's end.
  assert.equal(cfg.stats.open.effort, 'high'); assert.equal(cfg.stats.open.how.attempts, 1); assert.equal(cfg.stats.open.how.firstMs, 0);
  assert.ok(Date.now() - cfg.stats.open.at >= 60);
  ac.abort();
  assert.equal((await p).name, 'AbortError');
  assert.ok(cfg.stats.open, 'still there after the stop, for the end-of-run entry');
  assert.ok(cfg.stats.ms >= 60);
});

test('the effort argument names the level the user set, and says what raising it costs', () => {
  const eff = (o) => consultTool({ name: 'X', ...o }).function.parameters.properties.effort;
  assert.equal(eff({}).description, 'How hard the expert thinks (omit for the default)');
  assert.match(eff({ level: 'medium' }).description, /^Omit: the user set medium\. Higher is far slower; raise it only after an answer at medium proved wrong$/);
  assert.equal(eff({ level: 'auto' }).description, 'How hard the expert thinks (omit for the default)');
  assert.equal(eff({ level: 'medium', effort: false }), undefined, 'pinned: not offered at all');
  // Small: the tool list opens every request.
  const grow = JSON.stringify(consultTool({ name: 'X', level: 'medium' })).length - JSON.stringify(consultTool({ name: 'X' })).length;
  assert.ok(grow <= 60, `+${grow} characters`);
});

test('first consult on a fresh task stays at the user level; retries or setbacks may raise it', () => {
  const gate = new ConsultRaiseGate();
  const cfg = { effort: 'medium', strict: false, canRaise: () => gate.canRaise() };
  gate.see('https://a.test/|Task 1');
  assert.equal(consultEffort(cfg, 'high'), 'medium', 'first ask on Task 1 ignores unprompted high');
  gate.noteCall();
  assert.equal(consultEffort(cfg, 'high'), 'high', 'second ask on same task may raise');
  gate.see('https://a.test/|Task 2');
  assert.equal(consultEffort(cfg, 'high'), 'medium', 'new task resets escalation');
  gate.noteSetback();
  assert.equal(consultEffort(cfg, 'high'), 'high', 'prior failure or page rejection on Task 2 allows raising');
  assert.equal(consultEffort({ effort: 'medium', strict: true, canRaise: () => true }, 'high'), 'medium', 'strict still pins');
  assert.equal(consultEffort({ effort: null, strict: false, canRaise: () => false }, 'high'), 'high', 'Auto still lets agent pick');
});

test('fresh attachments come back as views the expert\'s pixel coordinates can be aimed in', async () => {
  let n = 40;
  const env = {
    cfg: cfgFor({ complete: async () => ({ msg: { role: 'assistant', content: 'A is at (109, 790) in image 1' }, usage: {}, finish: 'stop' }), lastImage: () => ({ url: 'data:image/jpeg;base64,TEFTVA==', caption: 'Screenshot — view_id 12' }) }),
    capture: async () => ({ url: 'data:image/jpeg;base64,QQ==', caption: 'area screenshot (1508×1041 image)', view_id: ++n }),
    pageText: async () => ({ text: '', title: 'T', url: 'https://x.test/' }),
  };
  const r = await runConsult({ question: 'Where is A?', screenshots: [{ region: [322, 240, 754, 521] }, { region: [322, 240, 377, 260] }], last_view: true }, env);
  assert.match(r.text, /\n\nImages it saw: image 1 = view_id 41, image 2 = view_id 42\. Where it gives a pixel \(x, y\) in one of them, aim there with space:"image" and that view_id; no conversion\.$/);
  assert.equal(r.metrics.consult_images, 3);
  // When capture supplies pixel dimensions, they are named alongside view_id so the model does not distrust a different resolution.
  const sized = await runConsult({ question: 'Where is A?', screenshots: [{ ref: 'e111' }] }, {
    ...env,
    capture: async () => ({ url: 'data:image/jpeg;base64,QQ==', caption: 'area screenshot (1520×880 image)', view_id: 43, width: 1520, height: 880 }),
  });
  assert.match(sized.text, /\n\nImages it saw: image 1 = view_id 43 \(1520×880\)\. Where it gives a pixel \(x, y\) in one of them, aim there with space:"image" and that view_id; no conversion\.$/);
  // The agent's own last view already has an id it knows: nothing to add.
  const own = await runConsult({ question: 'Where is A?', last_view: true }, env);
  assert.doesNotMatch(own.text, /Images it saw/);
  // A capture without a view (an older stand-in) adds nothing either.
  const plain = await runConsult({ question: 'q', screenshots: [{}] }, { ...env, capture: async () => ({ url: 'data:image/jpeg;base64,QQ==', caption: 'x' }) });
  assert.doesNotMatch(plain.text, /Images it saw/);
});

test('the latency report says what the expert cost and how its calls ended', async () => {
  const { analyzeLatency, formatLatencyReport } = await import('../../scripts/analyze/analyze-latency.mjs');
  const log = [
    { type: 'run', version: '1.23.0', consult: { effort: 'medium' } },
    { type: 'tool', name: 'consult', ok: true, ms: 30000, consult_effort: 'high', consult_images: 2, consult_attempts: 1, consult_first_ms: 21000 },
    { type: 'tool', name: 'consult', ok: true, ms: 12000, consult_effort: 'medium', consult_images: 0, consult_attempts: 2, consult_first_ms: 9000, consult_cut: true },
    { type: 'tool', name: 'consult', ok: false, ms: 180000, consult_effort: 'high', consult_images: 1, consult_attempts: 1, consult_first_ms: 0, consult_timeout: true },
    { type: 'tool', name: 'consult', ok: false, ms: 60000, args: { effort: 'high' } },
    { type: 'end', version: '1.23.0', ms: 400000, consult_open: { ms: 60000, effort: 'high', attempts: 1, first_ms: 0 } },
  ];
  const r = analyzeLatency([{ chats: [{ log }] }]);
  assert.deepEqual({ ...r.expert, efforts: undefined }, { calls: 4, ms: 282000, failed: 2, firstMs: 30000, retried: 1, timedOut: 1, cut: 1, raised: 3, images: 3, efforts: undefined, open: 1, openMs: 60000, set: 'medium' });
  assert.match(formatLatencyReport(r), /Expert: 4 calls · 282\.0s \(71% of the run\) · 3 images · effort high ×3, medium ×1 \(user set medium; raised on 3\) · 2 without an answer · 30\.0s before its first piece · 1 retried · 1 out of time · 1 cut while answering · the run ended inside a call 60\.0s old/);
});

test('counts: the expert lists what it counted, and a total its list does not bear out is not taken as settled', async () => {
  const q = 'How many blue circles are in this image?';
  const list = '1. (875, 201)\n2. (1227, 360)\n3. (152, 611)\n';
  assert.equal(countMismatch([q], `${list}**Total: 3**`), null);
  assert.deepEqual(countMismatch([q], `${list}**Total: 4 blue circles**`), { said: 4, listed: 3 });
  assert.equal(countMismatch([q], '3 blue circles.'), null, 'no list to compare with');
  assert.equal(countMismatch(['Where is A?'], `${list}Total: 4`), null);
  assert.equal(countMismatch([q, 'And squares?'], `${list}Total: 4`), null, 'two questions share one answer');
  silentThenAnswer({ pieces: [`${list}Total: 4`] });
  const r = await runConsult({ question: q }, { cfg: cfgFor() });
  assert.match(r.text, /The list has 3 positions but the total says 4, so this count is not settled/);
  assert.doesNotMatch(r.text, /do not re-count/);
  assert.equal(r.metrics.consult_count_off, 1);
  const { systemPrompt } = await import('../../src/agent/prompt.js');
  assert.match(systemPrompt({ vision: true }), /Counting in an image: list every one with its position, numbered; the last number is the count/);
  assert.doesNotMatch(systemPrompt({ vision: false }), /Counting in an image/);
  // An expert that can see does the counting, so the agent isn't also told to list every one itself.
  const seeing = systemPrompt({ vision: true, consult: { name: 'X', vision: true, max: 5 } });
  assert.match(seeing, /reading or counting what a chart, diagram or image shows/);
  assert.doesNotMatch(seeing, /Counting in an image/);
  assert.match(systemPrompt({ vision: true, consult: { name: 'X', vision: false, max: 5 } }), /Counting in an image/);
});
