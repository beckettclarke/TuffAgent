// The model request path: what a request carries (history trimming, cache marks,
// screenshots), what is done about a refusal or a cut-off reply, and the stream
// client's own cost. Run with: node --test test/llmpath.test.mjs (test/unit.mjs runs it too).
import test from 'node:test';
import assert from 'node:assert/strict';
import { complete, openaiParser, apiError, retryAfterOf, streamErrorStatus, refusalFix, forgetRefusals, leakScanner, leakedToolCall, originOf, warmTarget, warmConnection, WARM, RETRY_AFTER_MAX_S } from '../../src/llm/llm.js';
import { toAnthropic, anthropicParser } from '../../src/llm/anthropic.js';
import { BACKENDS, backendOf, canReason, withEfforts, effortsOf, cacheMarks, sessionKey, outputCap, OUTPUT_CAP, knownModel } from '../../src/llm/backends.js';
import { trimCutoffs, trimBlock, deltaFloor, LONG_STEP, buildHistory, admitImages, fitEffort, MAX_SQUEEZE } from '../../src/tools/visual.js';

// ── Helpers ──
const sse = (...events) => events.map((e) => (typeof e === 'string' ? e : `data: ${JSON.stringify(e)}`) + '\n\n').join('');
const stream = (text, { status = 200, headers = {} } = {}) => new Response(new ReadableStream({
  start(c) { c.enqueue(new TextEncoder().encode(text)); c.close(); },
}), { status, headers });
// A stream that sends its events and then breaks, as a dropped connection does.
const broken = (text) => new Response(new ReadableStream({
  start(c) { c.enqueue(new TextEncoder().encode(text)); },
  pull(c) { c.error(new TypeError('network error')); },
}));
const fakeFetch = (respond) => { const seen = []; globalThis.fetch = async (url, init) => { const body = init?.body ? JSON.parse(init.body) : null; seen.push({ url, body, headers: init?.headers }); return respond(url, init, body, seen.length); }; return seen; };
const ok = () => stream(sse({ choices: [{ delta: { content: 'fine' }, finish_reason: 'stop' }] }));
const openai = backendOf('openai', { keys: { openai: 'k' } });
const deepseek = backendOf('deepseek', { keys: { deepseek: 'k' } });
const subq = backendOf('subq', { keys: { subq: 'sk-test' } });
const custom = backendOf('custom', { keys: { custom: 'k' }, bases: { custom: 'http://127.0.0.1:9/v1' } });
const claude = backendOf('anthropic', { keys: { anthropic: 'k' } });

// A run as the panel stores it: one user message, then `rounds` replies of one tool
// call each, a screenshot after every `shotEvery`-th.
function chat(rounds, { shotEvery = 0, resultChars = 2000, reasoning = true } = {}) {
  const m = [{ role: 'user', content: 'Do the task', _display: 'Do the task' }];
  for (let k = 0; k < rounds; k++) {
    m.push({ role: 'assistant', content: '', tool_calls: [{ id: `c${k}`, type: 'function', function: { name: 'click', arguments: `{"ref":"e${k}"}` } }], ...(reasoning ? { reasoning_details: [{ type: 'reasoning.text', text: `thinking about step ${k}`, index: 0 }] } : {}) });
    m.push({ role: 'tool', tool_call_id: `c${k}`, content: `result ${k} ` + 'x'.repeat(resultChars), _ok: true });
    if (shotEvery && k % shotEvery === shotEvery - 1) m.push({ role: 'user', _img: true, content: [{ type: 'text', text: `Screenshot view_id ${k}` }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,SHOT${k}` } }] });
  }
  return m;
}
const marksIn = (out) => out.flatMap((c, i) => (Array.isArray(c.content) && c.content.some((p) => p.cache_control) ? [i] : []));
const unmarked = (c) => JSON.stringify(Array.isArray(c.content) && c.content.length === 1 && c.content[0].type === 'text' && c.content[0].cache_control ? { ...c, content: c.content[0].text } : Array.isArray(c.content) ? { ...c, content: c.content.map(({ cache_control, ...p }) => p) } : c);
// The requests of a run, one per round, each built from the state the one before left.
function requests(messages, opts = {}) {
  const out = [];
  let last = null;
  messages.forEach((m, i) => {
    if (m.role !== 'assistant') return;
    const b = buildHistory(messages.slice(0, i), { ...opts, last });
    last = b.state;
    out.push(b);
  });
  return out;
}

// ── History trimming ──
test('trim: the brief cut-off moves only in a request where the full cut-off moves', () => {
  for (let s = 0; s <= MAX_SQUEEZE; s++) {
    let moved = 0;
    for (let n = 1; n <= 400; n++) {
      const a = trimCutoffs(n - 1, 0, s), b = trimCutoffs(n, 0, s);
      if (b.briefFrom !== a.briefFrom) { moved++; assert.notEqual(b.fullFrom, a.fullFrom, `squeeze ${s}, ${n} results: brief moved ${a.briefFrom}→${b.briefFrom} alone`); }
      assert.ok(b.briefFrom <= b.fullFrom && b.briefFrom >= a.briefFrom, `squeeze ${s}, ${n}`);
    }
    assert.ok(moved > 3, `squeeze ${s}: the brief cut-off still moves (${moved} times)`);
  }
});
test('trim: a model whose cache reads are very cheap is cut half as often', () => {
  const M = 1e-6;
  // Per token: DeepSeek 1214, Opus 5.5 (writes cost more than plain input), then 1017 on InferenceNet and Haiku 5.5.
  assert.equal(trimBlock({ in: 0.1 * M, cr: 0.002 * M }, 1_000_000), LONG_STEP);
  assert.equal(trimBlock({ in: 4 * M, cr: 0.2 * M, cw: 5 * M }, 1_000_000), LONG_STEP);
  assert.equal(trimBlock({ in: 0.08 * M, cr: 0.008 * M }, 1_000_000), 20);
  assert.equal(trimBlock({ in: 0.1 * M, cr: 0.01 * M, cw: 0.125 * M }, 1_000_000), 20);
  // No cache price, no price at all, or a small context: as before.
  assert.equal(trimBlock({ in: 0.1 * M, cr: 0 }, 1_000_000), 20);
  assert.equal(trimBlock(null, 1_000_000), 20);
  assert.equal(trimBlock({ in: 0.1 * M, cr: 0.002 * M }, 128_000), 20);
  assert.deepEqual([31, 32, 51, 52, 92].map((n) => trimCutoffs(n, 0, 0, 0, LONG_STEP).fullFrom), [0, 0, 0, 40, 80]);
  // An overflow tightens it just the same.
  for (let s = 1; s <= MAX_SQUEEZE; s++) assert.deepEqual(trimCutoffs(97, 3, s, 0, LONG_STEP), trimCutoffs(97, 3, s));
  // The two cut-offs still move together, and a delta's base is cut with it.
  for (let n = 1; n <= 400; n++) {
    const a = trimCutoffs(n - 1, 0, 0, 0, LONG_STEP), b = trimCutoffs(n, 0, 0, 0, LONG_STEP);
    if (b.briefFrom !== a.briefFrom) assert.notEqual(b.fullFrom, a.fullFrom);
    const base = deltaFloor(n, 0, 0, LONG_STEP);
    for (let later = n; later < n + 100; later++) { const f = trimCutoffs(later, 0, 0, 0, LONG_STEP).fullFrom; assert.ok(f <= base || f > n, `result ${n}: base ${base} cut at ${f}`); }
  }
  const messages = chat(140);
  const rewrites = (block) => { let last = null, n = 0; for (let i = 3; i <= messages.length; i++) { const r = buildHistory(messages.slice(0, i), { block, last }); if (r.first >= 0) n++; last = r.state; } return n; };
  assert.ok(rewrites(LONG_STEP) < rewrites(20) * 0.7, `${rewrites(LONG_STEP)} against ${rewrites(20)}`);
});
test('trim: never shows the model less than the cut-off counted from the newest result did', () => {
  // Before: results more than 60 behind the newest, in steps of 20.
  for (let n = 0; n <= 600; n++) {
    const was = Math.max(0, Math.floor((n - 60) / 20) * 20);
    assert.ok(trimCutoffs(n, 0, 0).briefFrom <= was, `${n} results: ${trimCutoffs(n, 0, 0).briefFrom} > ${was}`);
  }
  assert.deepEqual([72, 91, 92, 111, 112].map((n) => trimCutoffs(n, 0, 0).briefFrom), [0, 0, 20, 20, 40]);
  // And a long run's history still ends up short.
  assert.equal(trimCutoffs(500, 0, 0).briefFrom, 420);
});
test('trim: a long run rewrites its history once per 20 results, not twice', () => {
  const messages = chat(140);
  const reqs = requests(messages);
  const rewrites = reqs.filter((r) => r.first >= 0).length;
  // Full cut-off steps at 32, 52, 72, 92, 112, 132 results: six rewrites, the brief
  // cut-off riding along from 92 on. Stepping on its own it added 80, 100, 120.
  assert.equal(rewrites, 6);
});

test('history: old results are cut, old screenshots left out, plain reasoning dropped, stored messages untouched', () => {
  const messages = chat(40, { shotEvery: 4 });
  const before = JSON.stringify(messages);
  const { out } = buildHistory(messages);
  assert.equal(JSON.stringify(messages), before);
  const tools = out.filter((c) => c.role === 'tool');
  assert.equal(tools.length, 40);
  assert.ok(tools.slice(0, 20).every((c) => c.content.length === 1200 + '\n…[trimmed]'.length));
  assert.ok(tools.slice(20).every((c) => c.content.length > 2000));
  const shots = out.filter((c, i) => messages[i]._img);
  assert.equal(shots.filter((c) => c.content === '[earlier screenshot omitted]').length, 8);
  assert.equal(shots.filter((c) => Array.isArray(c.content)).length, 2);
  const firstKept = out.findIndex((c, i) => messages[i].role === 'tool' && messages[i].tool_call_id === 'c20');
  assert.ok(out.slice(0, firstKept).every((c) => !c.reasoning_details));
  assert.ok(out.slice(firstKept).filter((c) => c.role === 'assistant').every((c) => c.reasoning_details));
  assert.ok(out.every((c) => Object.keys(c).every((k) => k[0] !== '_')));
  assert.equal(marksIn(out).length, 0);
});
test('history: the oldest steps of a long run are left out whole, in a request that rewrites the history anyway', () => {
  for (const block of [20, LONG_STEP]) for (let s = 0; s <= MAX_SQUEEZE; s++) for (let n = 1; n <= 500; n++) {
    const a = trimCutoffs(n - 1, 0, s, 0, block), b = trimCutoffs(n, 0, s, 0, block);
    assert.ok(b.dropFrom >= a.dropFrom && b.dropFrom <= b.briefFrom, `squeeze ${s}, ${n}`);
    if (b.dropFrom !== a.dropFrom) assert.notEqual(b.fullFrom, a.fullFrom, `squeeze ${s}, ${n} results: moved alone`);
  }
  assert.deepEqual([131, 132, 171, 172].map((n) => trimCutoffs(n, 0).dropFrom), [0, 40, 40, 80]);
  const messages = chat(180, { shotEvery: 4 });
  const before = JSON.stringify(messages);
  const { out, state } = buildHistory(messages, { marks: true });
  assert.equal(JSON.stringify(messages), before);
  const text = (c) => (Array.isArray(c.content) ? c.content[0].text : c.content);
  assert.equal(text(out[0]), 'Do the task');
  assert.match(text(out[1]), /^\[The oldest steps/);
  assert.equal(out.filter((c) => /^\[The oldest steps/.test(text(c))).length, 1);
  assert.equal(out[2].tool_calls[0].id, 'c80');
  assert.equal(state.shape.length, messages.length, 'positions stay the stored messages\' own');
  // Built again, the same bytes; and between two cuts every request only adds to the last.
  assert.equal(JSON.stringify(buildHistory(messages, { marks: true, last: state }).out.map(unmarked)), JSON.stringify(out.map(unmarked)));
  const reqs = requests(messages);
  reqs.forEach((r, k) => {
    if (!k || r.first >= 0) return;
    reqs[k - 1].out.forEach((c, i) => assert.equal(JSON.stringify(r.out[i]), JSON.stringify(c), `round ${k}, message ${i}`));
  });
});
test('history: leaving steps out never splits a call from its results, and keeps what still matters', () => {
  const messages = [];
  chat(180).forEach((m) => messages.push(m));
  const call = (k) => messages.find((m) => m.tool_calls?.[0].id === `c${k}`);
  const res = (k) => messages.find((m) => m.tool_call_id === `c${k}`);
  call(3).tool_calls[0].function.name = 'ask_user';
  call(5).content = 'The total is $53.20.';
  res(7)._keepCap = 8000;
  res(9)._ctx = 'AGENTS.md';
  // One reply with two calls straddling the cut-off (result 80), and a message the user sent mid-run.
  call(79).tool_calls.push(...call(80).tool_calls);
  messages.splice(messages.indexOf(call(80)), 1);
  messages.splice(messages.indexOf(call(20)), 0, { role: 'user', content: 'Skip the last one', _steer: true });
  const { out } = buildHistory(messages);
  const waiting = new Set();
  for (const c of out) {
    if (c.role === 'tool') assert.ok(waiting.delete(c.tool_call_id), `${c.tool_call_id} has no call`);
    else { assert.equal(waiting.size, 0); for (const t of c.tool_calls || []) waiting.add(t.id); }
  }
  assert.equal(waiting.size, 0);
  const calls = out.flatMap((c) => (c.tool_calls || []).map((t) => t.id));
  assert.deepEqual(calls.slice(0, 7), ['c3', 'c5', 'c7', 'c9', 'c79', 'c80', 'c81']);
  assert.ok(out.some((c) => c.content === 'Skip the last one'));
});
test('history: signed reasoning is kept past the cut-off, a context file stays whole for its run', () => {
  const messages = chat(40);
  messages[1].reasoning_details = [{ type: 'reasoning.text', text: 't', signature: 'sig', format: 'anthropic-claude-v1', index: 0 }, { type: 'reasoning.text', text: 'plain', index: 1 }];
  messages[2] = { ...messages[2], _ctx: 'style.md', content: 'y'.repeat(5000) };
  const { out } = buildHistory(messages);
  assert.deepEqual(out[1].reasoning_details.map((d) => d.signature), ['sig']);
  assert.equal(out[2].content.length, 5000);
  const next = buildHistory([...messages, { role: 'assistant', content: 'done' }, { role: 'user', content: 'and now this', _display: 'and now this' }]).out;
  assert.match(next[2].content, /Context file "style.md" was read here/);
  assert.ok(next.filter((c) => c.role === 'tool' && !/Context file/.test(c.content)).every((c) => c.content.length <= 311));
});

// ── Cache marks (providers that read their cache only at marks) ──
test('marks: the user\'s turn and the newest message, never an assistant message, never more than Anthropic\'s four with the system prompt', () => {
  const messages = chat(60, { shotEvery: 3 });
  for (const r of requests(messages, { marks: true })) {
    const at = marksIn(r.out);
    assert.ok(at.length >= 1 && at.length <= 3, `${at.length} marks`);
    assert.equal(at[0], 0);
    if (r.out.length > 1) assert.equal(at.at(-1), r.out.length - 1);
    assert.ok(at.every((i) => r.out[i].role !== 'assistant'));
    // Through the Messages conversion, with the system prompt's own mark: four at most.
    const req = toAnthropic({ model: 'claude-haiku-5-5', messages: [{ role: 'system', content: [{ type: 'text', text: 'sys', cache_control: { type: 'ephemeral' } }] }, ...r.out] });
    const n = (JSON.stringify(req).match(/"cache_control"/g) || []).length;
    assert.ok(n <= 4, `${n} breakpoints`);
  }
  assert.equal(marksIn(buildHistory(messages, { marks: false }).out).length, 0);
});
test('marks: a request that rewrites history marks the last message it left alone', () => {
  const messages = chat(60, { shotEvery: 3 });
  const reqs = requests(messages, { marks: true });
  let rewrites = 0;
  reqs.forEach((r, k) => {
    if (!k) return;
    const prev = reqs[k - 1].out;
    // Where this request's copy of the last one first differs.
    let first = 0;
    while (first < prev.length && unmarked(prev[first]) === unmarked(r.out[first])) first++;
    if (first === prev.length) { assert.equal(r.anchor, -1, `round ${k}: nothing rewritten, no extra mark`); assert.ok(marksIn(r.out).length <= 2); return; }
    rewrites++;
    assert.equal(r.first, first, `round ${k}`);
    // An extra mark, unless one already stands there (the user's turn, when the very
    // first reply is the one rewritten).
    if (r.anchor === -1) assert.ok(marksIn(r.out).some((i) => i < first && first - i <= 2), `round ${k}: no mark before change at ${first}`);
    else {
      assert.ok(r.anchor > 0 && r.anchor < first, `round ${k}: anchor ${r.anchor}, first change ${first}`);
      assert.ok(marksIn(r.out).includes(r.anchor));
    }
    const at = Math.max(...marksIn(r.out).filter((i) => i < first));
    assert.notEqual(r.out[at].role, 'assistant');
    // Everything up to the mark is what the last request sent: a prefix a cache entry exists for.
    for (let i = 0; i <= at; i++) assert.equal(unmarked(r.out[i]), unmarked(prev[i]), `round ${k}, message ${i}`);
    // The mark sits at most one assistant message before the first change.
    assert.ok(first - at <= 2, `round ${k}: ${first - at} back`);
  });
  // 20 screenshots (an eviction every third from the fifth on) and two result cut-offs.
  assert.ok(rewrites >= 7, `${rewrites} rewrites`);
});
test('marks: the same request built again (a resend) keeps its mark; the next request drops it; with the tail mark refused there is none', () => {
  const messages = chat(12, { shotEvery: 2 });
  const upTo = (n) => messages.slice(0, messages.findIndex((m, i) => m.role === 'assistant' && messages.slice(0, i).filter((x) => x._img).length === n));
  const a = buildHistory(upTo(4), { marks: true });
  const b = buildHistory(upTo(5), { marks: true, last: a.state });
  assert.ok(b.anchor > 0, 'the fifth screenshot pushes the first three out');
  const again = buildHistory(upTo(5), { marks: true, last: b.state });
  assert.equal(again.anchor, b.anchor);
  assert.equal(JSON.stringify(again.out), JSON.stringify(b.out));
  const next = buildHistory(upTo(6), { marks: true, last: again.state });
  assert.equal(next.anchor, -1);
  const refused = buildHistory(upTo(5), { marks: true, tail: false, last: a.state });
  assert.deepEqual(marksIn(refused.out), [0]);
});
test('marks: which models get them', () => {
  const or = backendOf('openrouter', {});
  assert.equal(cacheMarks(claude, 'claude-sonnet-5-5'), true);
  assert.equal(cacheMarks(or, 'anthropic/claude-sonnet-5.5'), true);
  assert.equal(cacheMarks(or, 'deepseek/deepseek-v4.1-flash-1017'), false);
  assert.equal(cacheMarks(openai, 'gpt-6.1-terra'), false);
  assert.equal(cacheMarks(custom, 'anthropic/claude'), false);
});

// ── Screenshots ──
test('images: a model without image input gets the capture\'s text, not the image', () => {
  const items = [{ url: 'data:image/jpeg;base64,AAA', text: 'Screenshot of Page — view_id 3', view_id: 3 }, { url: 'data:image/jpeg;base64,BBB', text: 'Area screenshot — view_id 4', view_id: 4 }];
  const blind = admitImages(items, null, { vision: false });
  assert.equal(blind.admitted.length, 0);
  assert.equal(blind.notes.length, 2);
  assert.match(blind.notes[0], /^Screenshot of Page — view_id 3\nImage not sent: this model takes no image input/);
  // The last capture is still known (an expert with vision can be shown it).
  assert.equal(blind.previous, 'data:image/jpeg;base64,BBB');
  const seeing = admitImages(items, null);
  assert.equal(seeing.admitted.length, 2);
  assert.equal(admitImages(items, 'data:image/jpeg;base64,AAA').admitted.length, 1);
});

// ── Session and effort fields ──
test('session: OpenRouter requests name the chat, other backends never see the field', async () => {
  assert.equal(sessionKey('openrouter', 'mb2k3x9ab1c'), 'tuff-mb2k3x9ab1c');
  assert.equal(sessionKey('openrouter', ''), undefined);
  assert.equal(sessionKey('openai', 'mb2k3x9ab1c'), undefined);
  assert.ok(sessionKey('openrouter', 'x'.repeat(500)).length <= 256);
  forgetRefusals();
  const seen = fakeFetch(ok);
  const body = { model: 'm', messages: [{ role: 'user', content: 'hi' }], max_tokens: 100, session_id: 'tuff-abc' };
  await complete({ apiKey: 'k', body });
  await complete({ backend: openai, body });
  await complete({ backend: custom, body });
  // Claude's own stream; one that ends before its message does is a dropped connection, to be sent again.
  const said = [{ type: 'message_start', message: { id: 'm', model: 'claude-x' } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'fine' } }];
  const mine = fakeFetch((url, init, b, n) => stream(sse(...said, ...(n === 1 ? [{ type: 'message_delta', delta: { stop_reason: 'end_turn' } }] : []))));
  assert.equal((await complete({ backend: claude, body })).msg.content, 'fine');
  await assert.rejects(complete({ backend: claude, body }), (e) => e.retriable && e.partial.content === 'fine');
  fakeFetch(() => stream(sse({ type: 'error', error: { type: 'invalid_request_error', message: 'bad block' } })));
  await assert.rejects(complete({ backend: claude, body }), (e) => e.status === 400 && !e.retriable);
  seen.push(...mine);
  assert.equal(seen[0].body.session_id, 'tuff-abc');
  assert.ok(seen.slice(1).every((r) => !('session_id' in r.body)));
});
test('effort: DeepSeek is sent the level that was chosen, under its own names', async () => {
  assert.equal(canReason(deepseek, 'deepseek-v4.1-flash', undefined), true);
  assert.equal(canReason(deepseek, 'deepseek-flash', undefined), true);
  assert.equal(canReason(openai, 'gpt-6.1-terra', undefined), true);
  assert.equal(canReason(openai, 'some-other-model', undefined), false);
  assert.equal(canReason(custom, 'deepseek-flash', undefined), false);
  assert.equal(canReason(custom, 'deepseek-flash', undefined, true), true, 'a level the user picked is sent to a custom endpoint');
  forgetRefusals();
  const seen = fakeFetch(ok);
  const send = (be, effort) => complete({ backend: be, body: { model: 'deepseek-v4.1-flash', messages: [], max_tokens: 100, reasoning: { effort } } });
  for (const e of ['none', 'minimal', 'low', 'medium', 'high', 'max']) await send(deepseek, e);
  assert.deepEqual(seen.map((r) => r.body.reasoning_effort), ['none', 'minimal', 'low', 'medium', 'high', 'max']);
  assert.ok(seen.every((r) => !('reasoning' in r.body) && !('parallel_tool_calls' in r.body)));
  // What the panel asks for at each setting (no catalog entry: Max is not assumed).
  assert.deepEqual(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map((w) => fitEffort(w, {})), ['off', 'minimal', 'low', 'medium', 'high', 'high', 'high']);
  seen.length = 0;
  await send(openai, 'max');
  assert.equal(seen[0].body.reasoning_effort, 'xhigh');
});
test('effort: DeepSeek refusing the field runs without it from then on', async () => {
  forgetRefusals();
  const seen = fakeFetch((url, init, body) => ('reasoning_effort' in body
    ? new Response('{"error":{"message":"Unknown parameter: reasoning_effort","type":"invalid_request_error"}}', { status: 400 }) : ok()));
  const body = { model: 'deepseek-old', messages: [], max_tokens: 100, reasoning: { effort: 'low' } };
  const r = await complete({ backend: deepseek, body });
  assert.equal(r.msg.content, 'fine');
  assert.deepEqual(r.adjusted, ['-reasoning_effort']);
  await complete({ backend: deepseek, body });
  assert.deepEqual(seen.map((x) => 'reasoning_effort' in x.body), [true, false, false]);
});
test('effort: Kimi, Qwen, Grok, Mistral and Gemini get only the levels each model takes', async () => {
  const at = (id, model, want) => { const be = BACKENDS[id]; return canReason(be, model) ? fitEffort(want, withEfforts(be, model, { ctx: 1, efforts: ['none', 'medium'] })) : null; };
  assert.deepEqual(['off', 'low', 'medium', 'xhigh', 'max'].map((w) => at('moonshot', 'kimi-k3', w)), ['low', 'low', 'high', 'max', 'max']);
  assert.equal(at('moonshot', 'kimi-k3.2-flash', 'medium'), 'medium');
  assert.equal(at('moonshot', 'kimi-k2.7-code', 'low'), null);
  assert.equal(at('xai', 'grok-4.7', 'off'), 'low', '"none" is a 400 there');
  assert.equal(at('xai', 'grok-4.3', 'off'), 'off');
  assert.equal(at('xai', 'grok-3', 'low'), null);
  assert.equal(at('mistral', 'mistral-large-4-0', 'max'), 'high');
  assert.equal(at('mistral', 'codestral-latest', 'low'), null);
  assert.equal(at('google', 'gemini-4-carbon', 'off'), 'low');
  assert.equal(at('google', 'gemini-2.5-flash', 'off'), 'off');
  assert.equal(at('google', 'gemini-4-neon', 'max'), 'xhigh');
  assert.equal(at('qwen', 'qwen3.8-flash', 'off'), 'off');
  assert.equal(at('qwen', 'qwen3.7-max-preview', 'off'), 'low', 'it always thinks');
  assert.equal(effortsOf(BACKENDS.openai, 'gpt-6.1-sol'), null);
  assert.deepEqual(withEfforts(BACKENDS.openai, 'x', { efforts: ['low'] }), { efforts: ['low'] });
  forgetRefusals();
  const seen = fakeFetch(ok);
  const send = (id, model, effort) => complete({ backend: backendOf(id, { keys: { [id]: 'k' } }), body: { model, messages: [], max_tokens: 100, reasoning: { effort } } });
  await send('qwen', 'qwen3.8-flash', 'low'); await send('qwen', 'qwen3.8-flash', 'none'); await send('qwen', 'qwen3.8-flash', 'high');
  await send('moonshot', 'kimi-k3', 'max'); await send('google', 'gemini-3.8-flash', 'low');
  assert.deepEqual(seen.map(({ body: b }) => [b.reasoning_effort, b.enable_thinking, b.thinking_budget]), [
    [undefined, true, 2048], [undefined, false, undefined], [undefined, true, undefined], ['max', undefined, undefined], ['low', undefined, undefined]]);
  assert.equal(seen.at(-1).url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
});
test('Gemini: every reply’s first tool call goes back signed; other providers never see the field', async () => {
  const seen = fakeFetch(ok);
  const call = (id, sig) => ({ id, type: 'function', function: { name: 'wait', arguments: '{}' }, ...(sig ? { extra_content: { google: { thought_signature: sig } } } : {}) });
  const messages = [{ role: 'assistant', content: '', tool_calls: [call('a', 'real'), call('b')] }, { role: 'assistant', content: '', tool_calls: [call('c')] }];
  for (const id of ['google', 'openai']) await complete({ backend: backendOf(id, { keys: { [id]: 'k' } }), body: { model: 'm', messages, max_tokens: 100 } });
  const sigs = (r) => r.body.messages.map((m) => m.tool_calls.map((c) => c.extra_content?.google.thought_signature));
  assert.deepEqual(sigs(seen[0]), [['real', undefined], ['skip_thought_signature_validator']]);
  assert.deepEqual(sigs(seen[1]), [[undefined, undefined], [undefined]]);
  assert.equal(messages[0].tool_calls[0].extra_content.google.thought_signature, 'real', 'the history itself is untouched');
});
test('Mistral: thinking streamed as content parts is reasoning, not text', () => {
  const p = openaiParser({}, BACKENDS.mistral);
  const send = (content) => p.event({ choices: [{ delta: { content } }] });
  send([{ type: 'thinking', thinking: [{ type: 'text', text: 'Hmm. ' }] }]);
  send([{ type: 'thinking', thinking: [{ type: 'text', text: 'Yes.' }] }, { type: 'text', text: 'It is ' }]);
  send('4.');
  const r = p.result();
  assert.equal(r.msg.content, 'It is 4.');
  assert.equal(r.reasoning, 'Hmm. Yes.');
});
test('effort: SubQ Savant carries mandatory reasoning, 4M metadata, and maps none to low', async () => {
  assert.equal(canReason(subq, 'subq-savant-1.4', undefined), true);
  assert.equal(canReason(subq, 'subq-savant-latest', undefined), true);
  const info = knownModel('subq-savant-1.4');
  assert.equal(info?.name, 'SubQ Savant 1.4');
  assert.equal(info?.ctx, 4000000);
  assert.equal(info?.vision, true);
  assert.equal(info?.mandatory, true);
  assert.deepEqual(info?.efforts, ['low', 'high', 'max']);
  assert.equal(outputCap(info, false), OUTPUT_CAP.known);
  assert.equal(outputCap(info, true), OUTPUT_CAP.moreKnown);
  assert.equal(fitEffort('off', info), 'low');
  assert.equal(fitEffort('minimal', info), 'low');
  assert.equal(fitEffort('medium', info), 'high');
  assert.equal(fitEffort('max', info), 'max');
  forgetRefusals();
  const seen = fakeFetch(ok);
  for (const e of ['none', 'low', 'high', 'max']) {
    await complete({ backend: subq, body: { model: 'subq-savant-1.4', messages: [], max_tokens: 16000, parallel_tool_calls: true, reasoning: { effort: e } } });
  }
  assert.equal(seen[0].url, 'https://api.subq.ai/v1/chat/completions');
  assert.deepEqual(seen.map((r) => r.body.reasoning_effort), ['low', 'low', 'high', 'max']);
  assert.ok(seen.every((r) => r.body.max_tokens === 16000 && !('reasoning' in r.body) && !('parallel_tool_calls' in r.body)));
});

// ── Refusals over the engine's own fields ──
test('refusal: a field the provider does not take is left out, the request sent once more, and the model remembered', async () => {
  forgetRefusals();
  const seen = fakeFetch((url, init, body) => (body.stream_options
    ? new Response(JSON.stringify({ detail: [{ type: 'extra_forbidden', loc: ['body', 'stream_options'], msg: 'Extra inputs are not permitted' }] }), { status: 422 }) : ok()));
  const body = { model: 'local', messages: [{ role: 'user', content: 'hi' }], max_tokens: 100 };
  const texts = [];
  const r = await complete({ backend: custom, body, onText: (s) => texts.push(s) });
  assert.equal(r.msg.content, 'fine');
  assert.deepEqual(r.adjusted, ['-stream_options']);
  assert.deepEqual(texts, ['fine']);
  assert.equal(seen.length, 2);
  // The next request to that model doesn't ask twice; another model on the server is asked afresh.
  const again = await complete({ backend: custom, body });
  assert.equal(again.adjusted, undefined);
  assert.equal(seen.length, 3);
  assert.ok(!seen[2].body.stream_options);
  await complete({ backend: custom, body: { ...body, model: 'other' } });
  assert.equal(seen.length, 5);
});
test('refusal: two fields in a row are both handled; a third party\'s field is not', async () => {
  forgetRefusals();
  const xai = backendOf('xai', { keys: { xai: 'k' } });
  fakeFetch((url, init, body) => (body.parallel_tool_calls !== undefined ? new Response('{"error":{"message":"Unrecognized request argument supplied: parallel_tool_calls"}}', { status: 400 })
    : body.stream_options ? new Response('{"error":{"message":"stream_options is not supported"}}', { status: 400 }) : ok()));
  const r = await complete({ backend: xai, body: { model: 'grok', messages: [], max_tokens: 10, parallel_tool_calls: true } });
  assert.deepEqual(r.adjusted, ['-parallel_tool_calls', '-stream_options']);
  // What the user chose, and the request's own substance, are never taken out.
  for (const message of ['Invalid value for model', "messages: text content blocks must be non-empty", 'tools.0.function.name is too long', 'Unsupported value: temperature']) {
    assert.equal(refusalFix({ model: 'm', messages: [], tools: [], max_tokens: 100, stream_options: {}, parallel_tool_calls: true }, apiError(`400 · ${message}`, { status: 400 })), null, message);
  }
  assert.equal(refusalFix({ parallel_tool_calls: true }, apiError('401 · parallel_tool_calls', { status: 401 })), null);
  assert.equal(refusalFix({ parallel_tool_calls: true }, apiError('500 · parallel_tool_calls', { status: 500 })), null);
  forgetRefusals();
  const seen = fakeFetch(() => new Response('{"error":{"message":"Invalid model"}}', { status: 400 }));
  const e = await complete({ backend: xai, body: { model: 'grok', messages: [], parallel_tool_calls: true } }).catch((x) => x);
  assert.equal(e.status, 400);
  assert.equal(seen.length, 1);
});
test('refusal: an output limit over the model\'s own is lowered to the one the provider names', async () => {
  const cases = [
    ['max_tokens is too large: 16000. This model supports at most 8192 completion tokens, whereas you provided 16000.', 8192],
    ['max_tokens: 16000 > 8192, which is the maximum allowed number of output tokens for claude-3-5-haiku-20241022', 8192],
    ['Invalid max_tokens value, the valid range of max_tokens is [1, 4096]', 4096],
  ];
  for (const [message, want] of cases) assert.deepEqual(refusalFix({ max_tokens: 16000 }, apiError(`400 · ${message}`, { status: 400 })), { max: want }, message);
  // The reply's share is what overflows a small window: a shorter history would not help.
  const small = apiError("400 · This model's maximum context length is 8192 tokens. However, you requested 10000 tokens (1808 in the messages, 8192 in the completion). Please reduce the length of the messages or completion.", { status: 400 });
  assert.equal(small.overflow, true);
  assert.deepEqual(refusalFix({ max_tokens: 8192 }, small), { max: 8192 - 1808 - 64 });
  // A history that is itself too long is the caller's to shrink.
  const long = apiError("400 · This model's maximum context length is 128000 tokens. However, you requested 150000 tokens (142000 in the messages, 8000 in the completion).", { status: 400 });
  assert.equal(refusalFix({ max_tokens: 8000 }, long), null);
  assert.equal(refusalFix({ max_tokens: 8000 }, apiError('400 · prompt is too long: 210000 tokens > 200000 maximum', { status: 400 })), null);
  // The limit's other spelling.
  assert.deepEqual(refusalFix({ max_tokens: 300 }, apiError("400 · Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.", { status: 400 })), { rename: ['max_tokens', 'max_completion_tokens'] });
  assert.deepEqual(refusalFix({ max_completion_tokens: 300 }, apiError('400 · Unrecognized request argument supplied: max_completion_tokens', { status: 400 })), { rename: ['max_completion_tokens', 'max_tokens'] });

  forgetRefusals();
  const seen = fakeFetch((url, init, body) => (body.max_tokens > 4096 ? new Response('{"error":{"message":"max_tokens is too large: 8192. This model supports at most 4096 completion tokens."}}', { status: 400 }) : ok()));
  const r = await complete({ backend: custom, body: { model: 'small', messages: [], max_tokens: 8192 } });
  assert.deepEqual(r.adjusted, ['max=4096']);
  await complete({ backend: custom, body: { model: 'small', messages: [], max_tokens: 8192 } });
  assert.deepEqual(seen.map((x) => x.body.max_tokens), [8192, 4096, 4096]);
  // Claude's wire format carries the same field.
  forgetRefusals();
  const c = fakeFetch((url, init, body) => (body.max_tokens > 8192 ? new Response('{"type":"error","error":{"type":"invalid_request_error","message":"max_tokens: 16000 > 8192, which is the maximum allowed number of output tokens for claude-x"}}', { status: 400 })
    : stream(sse({ type: 'message_start', message: { id: 'm', model: 'claude-x', usage: { input_tokens: 5 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'fine' } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } }))));
  const cr = await complete({ backend: claude, body: { model: 'claude-x', messages: [{ role: 'user', content: 'hi' }], max_tokens: 16000 } });
  assert.equal(cr.msg.content, 'fine');
  assert.deepEqual(c.map((x) => x.body.max_tokens), [16000, 8192]);
  forgetRefusals();
});
test('output limit: what is asked for, and what a reply cut off with nothing in it raises it to', () => {
  assert.equal(outputCap({ maxOut: 128000 }), OUTPUT_CAP.known);
  assert.equal(outputCap({ maxOut: 4096 }), 4096);
  assert.equal(outputCap(undefined), OUTPUT_CAP.unknown);
  assert.equal(outputCap({ maxOut: 128000 }, true), OUTPUT_CAP.moreKnown);
  assert.equal(outputCap({ maxOut: 20000 }, true), 20000);
  assert.equal(outputCap({ maxOut: 4096 }, true), 4096);
  assert.equal(outputCap({}, true), OUTPUT_CAP.moreUnknown);
  assert.ok(OUTPUT_CAP.moreKnown > OUTPUT_CAP.known && OUTPUT_CAP.moreUnknown > OUTPUT_CAP.unknown);
});

// ── Error classes ──
test('errors: out of credit and a wait longer than the retries are not retried; a short wait is honoured', () => {
  assert.equal(apiError('429 · You exceeded your current quota, please check your plan and billing details.', { status: 429 }).retriable, false);
  assert.equal(apiError('429 · insufficient_quota', { status: 429 }).retriable, false);
  assert.equal(apiError('429 · Rate limit reached', { status: 429 }).retriable, true);
  const day = apiError('429 · Rate limit reached for requests per day (RPD): Limit 200, Used 200. Please try again in 7m12s.', { status: 429 });
  assert.equal(day.retryAfter, 432);
  assert.equal(day.retriable, false);
  const soon = apiError('429 · Rate limit reached for tokens per min. Please try again in 1.2s.', { status: 429 });
  assert.equal(soon.retryAfter, 1.2);
  assert.equal(soon.retriable, true);
  assert.equal(apiError('429 · Please try again in 250ms.', { status: 429 }).retryAfter, 0.25);
  assert.equal(apiError('429 · slow down', { status: 429, retryAfter: RETRY_AFTER_MAX_S + 1 }).retriable, false);
  assert.equal(apiError('429 · slow down', { status: 429, retryAfter: 20 }).retriable, true);
  assert.equal(apiError('503 · overloaded', { status: 503 }).retriable, true);
  assert.equal(apiError('529 · overloaded', { status: 529 }).retriable, true);
});
test('errors: Retry-After as seconds, as a date, and in milliseconds', () => {
  const h = (o) => new Headers(o);
  assert.equal(retryAfterOf(h({ 'retry-after': '3' })), 3);
  assert.equal(retryAfterOf(h({ 'retry-after-ms': '1500', 'retry-after': '9' })), 1.5);
  const at = retryAfterOf(h({ 'retry-after': new Date(Date.now() + 30000).toUTCString() }));
  assert.ok(at > 27 && at <= 30, String(at));
  assert.equal(retryAfterOf(h({ 'retry-after': new Date(Date.now() - 5000).toUTCString() })), 0);
  assert.equal(retryAfterOf(h({})), 0);
  assert.equal(retryAfterOf(h({ 'retry-after': 'soon' })), 0);
  assert.equal(retryAfterOf(null), 0);
});
test('errors: a prompt too long for the model, in other providers\' words, is shrunk and not resent as it is', () => {
  for (const message of [
    'The input token count (1250000) exceeds the maximum number of tokens allowed (1048576).',
    "This model's maximum prompt length is 131072 but the request contains 140213 tokens.",
    'Invalid request: Your request exceeded model token limit: 262144',
    'Request too large for gpt-x in organization org on tokens per min (TPM): Limit 30000, Requested 45210.',
    'Range of input length should be [1, 129024]',
  ]) {
    const e = apiError(`400 · ${message}`, { status: 400 });
    assert.equal(e.overflow, true, message);
    assert.equal(e.retriable, false, message);
  }
  // A rate limit the same request can never fit under is that class too, whatever its status.
  assert.equal(apiError('429 · Request too large for gpt-x on tokens per min (TPM): Limit 30000, Requested 45210.', { status: 429 }).overflow, true);
  for (const message of ['Rate limit reached', 'max_tokens is too large: 16000', 'Invalid API key']) assert.equal(apiError(`400 · ${message}`, { status: 400 }).overflow, false, message);
});
test('errors: an error inside a stream is classed by what the provider calls it', async () => {
  assert.equal(streamErrorStatus({ code: 502, message: 'x' }), 502);
  assert.equal(streamErrorStatus({ code: 'rate_limit_exceeded' }), 429);
  assert.equal(streamErrorStatus({ type: 'server_error' }), 500);
  assert.equal(streamErrorStatus({ metadata: { error_type: 'content_policy_violation' }, message: 'x' }), 403);
  assert.equal(streamErrorStatus({ message: 'who knows' }), 0);
  const fails = async (error) => { fakeFetch(() => stream(sse({ choices: [{ delta: { content: 'part' } }] }, { error }))); return complete({ apiKey: 'k', body: {} }).catch((x) => x); };
  const limited = await fails({ message: 'Rate limit exceeded', code: 'rate_limit_exceeded' });
  assert.equal(limited.status, 429); assert.equal(limited.retriable, true); assert.equal(limited.transport, false);
  const blocked = await fails({ message: 'Blocked by the content filter', code: 'content_policy_violation' });
  assert.equal(blocked.status, 403); assert.equal(blocked.retriable, false);
  const long = await fails({ message: 'Too much', code: 'context_length_exceeded' });
  assert.equal(long.overflow, true); assert.equal(long.retriable, false);
  const quota = await fails({ message: 'You exceeded your current quota', code: 'insufficient_quota' });
  assert.equal(quota.retriable, false);
  const unknown = await fails({ message: 'Upstream hiccup' });
  assert.equal(unknown.retriable, true); assert.equal(unknown.transport, true);
  assert.equal(unknown.partial.content, 'part');
});
test('errors: a refusal whose message is a list of field errors keeps what it says', async () => {
  forgetRefusals();
  fakeFetch(() => new Response(JSON.stringify({ object: 'error', message: { detail: [{ type: 'missing', loc: ['body', 'tools', 0, 'function'], msg: 'Field required' }] }, type: 'invalid_request_error' }), { status: 422 }));
  const e = await complete({ backend: backendOf('mistral', { keys: { mistral: 'k' } }), body: { model: 'm', messages: [] } }).catch((x) => x);
  assert.equal(e.status, 422);
  assert.match(e.message, /Field required/);
  assert.doesNotMatch(e.message, /\[object Object\]/);
});
test('errors: a reply the provider\'s filter stopped is an error at once, not five empty replies', async () => {
  fakeFetch(() => stream(sse({ choices: [{ delta: { refusal: 'I can\'t help with that.' } }] }, { choices: [{ delta: {}, finish_reason: 'content_filter' }], usage: { prompt_tokens: 900, completion_tokens: 0 } })));
  const e = await complete({ apiKey: 'k', body: {} }).catch((x) => x);
  assert.match(e.message, /content filter stopped this reply: I can't help with that\./);
  assert.equal(e.retriable, false);
  assert.equal(e.filtered, true);
  assert.equal(e.usage.prompt_tokens, 900);
  // What was said before the filter cut in is still the reply.
  fakeFetch(() => stream(sse({ choices: [{ delta: { content: 'Here is the first part' } }] }, { choices: [{ delta: {}, finish_reason: 'content_filter' }] })));
  const r = await complete({ apiKey: 'k', body: {} });
  assert.equal(r.msg.content, 'Here is the first part');
  assert.equal(r.finish, 'content_filter');
});

// ── A reply cut short keeps its reasoning ──
test('cut-off reply: the thinking a provider wants back with its tool calls is in what is kept', async () => {
  // DeepSeek's own API: reasoning_content has to return with the calls it led to.
  fakeFetch(() => broken(sse(
    { choices: [{ delta: { reasoning_content: 'The Save button is e4. ' } }] },
    { choices: [{ delta: { reasoning_content: 'Click it.' } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'click', arguments: '{"ref":"e4"}' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 1, id: 'c2', function: { name: 'type', arguments: '{"ref":"e5","te' } }] } }] },
  )));
  const ready = [];
  const e = await complete({ backend: deepseek, body: { model: 'deepseek-v4.1-flash', messages: [] }, onToolReady: (i) => ready.push(i) }).catch((x) => x);
  assert.match(e.message, /Connection to DeepSeek failed/);
  assert.deepEqual(ready, [0]);
  assert.equal(e.partial.reasoning_content, 'The Save button is e4. Click it.');
  assert.equal(e.partial.tool_calls.length, 2);
  // OpenRouter: plain reasoning as it stands, signed reasoning only when it had finished.
  const cut = (...events) => { fakeFetch(() => broken(sse(...events))); return complete({ apiKey: 'k', body: {} }).catch((x) => x); };
  const done = await cut(
    { choices: [{ delta: { reasoning_details: [{ type: 'reasoning.text', text: 'Thinking', signature: 'sig-1', format: 'anthropic-claude-v1', index: 0 }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'click', arguments: '{"ref":"e4"}' } }] } }] },
    { choices: [{ delta: { reasoning_details: [{ type: 'reasoning.encrypted', data: 'half-of-a-bl', format: 'openai-responses-v1', index: 1 }] } }] },
  );
  assert.deepEqual(done.partial.reasoning_details.map((d) => d.signature || d.data), ['sig-1']);
  const plain = await cut(
    { choices: [{ delta: { reasoning: 'So far', reasoning_details: [{ type: 'reasoning.text', text: 'So far', index: 0 }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'click', arguments: '{"ref":"e4"}' } }] } }] },
  );
  assert.deepEqual(plain.partial.reasoning_details.map((d) => d.text), ['So far']);
  assert.equal(plain.partial.reasoning_content, undefined);
});
test('cut-off reply (Claude): a thinking block that finished is kept with its signature, one cut mid-way is not', () => {
  const p = anthropicParser({});
  p.event({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } });
  p.event({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Click Save.' } });
  assert.equal(p.partial().reasoning_details, undefined);
  p.event({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } });
  assert.equal(p.partial().reasoning_details, undefined, 'not until the block has ended');
  p.event({ type: 'content_block_stop', index: 0 });
  p.event({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't1', name: 'click' } });
  p.event({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"ref":"e4"}' } });
  p.event({ type: 'content_block_stop', index: 1 });
  p.event({ type: 'content_block_start', index: 2, content_block: { type: 'thinking', thinking: 'And then' } });
  const partial = p.partial();
  assert.deepEqual(partial.reasoning_details.map((d) => [d.text, d.signature]), [['Click Save.', 'sig']]);
  assert.equal(partial.tool_calls.length, 1);
  // Sent back, the thinking block leads the turn, as the API requires before a tool call.
  const req = toAnthropic({ model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: 'go' }, partial, { role: 'tool', tool_call_id: 't1', content: 'Clicked' }] });
  assert.deepEqual(req.messages[1].content.map((b) => b.type), ['thinking', 'tool_use']);
});

// ── The stream client's own cost ──
test('stream: a tool call is ready the moment its arguments close, whatever they contain', async () => {
  const args = JSON.stringify({ name: 'page.html', content: 'function f(a) { if (a) { return { x: "}" }; } }\n.card { color: red; } \\ "quoted {" [1, 2]' });
  const pieces = [];
  for (let i = 0; i < args.length; i += 3) pieces.push(args.slice(i, i + 3));
  const order = [];
  fakeFetch(() => stream(sse(
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'output_file', arguments: '' } }] } }] },
    ...pieces.map((p) => ({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: p } }] } }] })),
    { choices: [{ delta: { tool_calls: [{ index: 1, id: 'c2', function: { name: 'click', arguments: '{"ref":' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 1, function: { arguments: ' "e1"}  ' } }] } }] },
    { choices: [{ delta: { content: 'after' }, finish_reason: 'tool_calls' }] },
  )));
  const r = await complete({ apiKey: 'k', body: {}, onToolReady: (i, tc) => order.push(`ready ${i} ${JSON.parse(tc.function.arguments).ref || 'file'}`), onText: () => order.push('text') });
  assert.deepEqual(order, ['ready 0 file', 'ready 1 e1', 'text']);
  assert.equal(r.msg.tool_calls[0].function.arguments, args);
});
test('stream: arguments that are not one whole object wait for the end of the reply', async () => {
  for (const bad of ['[1, 2]', '"{\\"ref\\":\\"e1\\"}"', '{"a":1}{"b":2}', '{"a": {"b": 1}']) {
    const ready = [];
    fakeFetch(() => stream(sse(
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'click', arguments: bad.slice(0, 4) } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: bad.slice(4) } }] } }] },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
    )));
    const r = await complete({ apiKey: 'k', body: {}, onToolReady: (i) => ready.push(i) });
    assert.deepEqual(ready, [], bad);
    assert.equal(r.msg.tool_calls[0].function.arguments, bad);
  }
});
test('stream: a long reply is read once, not once per piece', async () => {
  // 240k characters of arguments in 6-character pieces: 40,000 events. Read again from
  // the start on every piece this was seconds of CPU; read once it is a small fraction.
  const args = JSON.stringify({ name: 'big.css', content: '.a { color: red; }\n'.repeat(12000) });
  const events = [sse({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'output_file', arguments: '' } }] } }] })];
  for (let i = 0; i < args.length; i += 6) events.push(sse({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args.slice(i, i + 6) } }] } }] }));
  events.push(sse({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }));
  const body = new TextEncoder().encode(events.join(''));
  const half = new TextEncoder().encode(events.slice(0, events.length >> 1).join(''));
  const time = async (bytes) => {
    let best = Infinity;
    for (let k = 0; k < 3; k++) {
      globalThis.fetch = async () => new Response(new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 16384) c.enqueue(bytes.subarray(i, i + 16384)); c.close(); } }));
      const t = process.cpuUsage();
      await complete({ apiKey: 'k', body: {} });
      const u = process.cpuUsage(t);
      best = Math.min(best, (u.user + u.system) / 1000);
    }
    return best;
  };
  const full = await time(body), part = await time(half);
  // Twice the reply should cost about twice the time; read from the start each time it cost four times.
  assert.ok(full < part * 3 + 40, `half ${part.toFixed(0)} ms, whole ${full.toFixed(0)} ms`);
});
test('stream: call markup written as text is caught as it streams, from the new piece alone', () => {
  const samples = [
    'Sure.\n<｜DSML｜function_calls>\n<｜DSML｜invoke name="click">',
    'Let me click.<｜tool▁calls▁begin｜>click',
    '<|DSML|function_calls>',
    '  \n</| DSML |invoke>',
    'The answer is 42. A table uses <td> tags and the pipe | character.',
    'Here is how DeepSeek writes a call: `<|DSML|invoke>` is the ASCII form.',
    'x'.repeat(300) + '<｜ DSML ｜ parameter name="ref">',
  ];
  for (const text of samples) for (const step of [1, 3, 7, 1000]) {
    const scan = leakScanner();
    let caught = false, full = '';
    for (let i = 0; i < text.length && !caught; i += step) { const piece = text.slice(i, i + step); full += piece; caught = scan(full, piece); }
    assert.equal(caught, leakedToolCall(text), `${JSON.stringify(text.slice(0, 40))} in pieces of ${step}`);
  }
  // Given only the text so far, it works out the new part itself.
  const scan = leakScanner();
  assert.equal(scan('Fine so far. '), false);
  assert.equal(scan('Fine so far. <｜DSML｜invoke name="click">'), true);
});

// ── Connection warm-up ──
test('warm-up: only the configured backend\'s origin, not during a run, not more often than the browser forgets', () => {
  assert.equal(originOf(backendOf('openrouter', {})), 'https://openrouter.ai');
  assert.equal(originOf(claude), 'https://api.anthropic.com');
  assert.equal(originOf(backendOf('custom', { bases: { custom: 'http://localhost:11434/v1/' } })), 'http://localhost:11434');
  assert.equal(originOf(backendOf('custom', {})), '');
  assert.equal(originOf(backendOf('custom', { bases: { custom: 'file:///etc/passwd' } })), '');
  assert.equal(originOf(backendOf('custom', { bases: { custom: 'not a url' } })), '');
  const now = 1_000_000;
  assert.equal(warmTarget(claude, { now }), 'https://api.anthropic.com');
  assert.equal(warmTarget(claude, { now, running: true }), '');
  assert.equal(warmTarget(claude, { now, connected: false }), '');
  assert.equal(warmTarget(claude, { now, last: { origin: 'https://api.anthropic.com', at: now - 3000 } }), '');
  assert.equal(warmTarget(claude, { now, last: { origin: 'https://api.anthropic.com', at: now - WARM.EVERY_MS } }), 'https://api.anthropic.com');
  // Sending renews a hint that typing made a while ago; a model switched to another provider is warmed at once.
  assert.equal(warmTarget(claude, { now, last: { origin: 'https://api.anthropic.com', at: now - 5000 }, maxAge: WARM.FRESH_MS }), 'https://api.anthropic.com');
  assert.equal(warmTarget(openai, { now, last: { origin: 'https://api.anthropic.com', at: now - 100 } }), 'https://api.openai.com');
  assert.ok(WARM.EVERY_MS < 10000 && WARM.FRESH_MS < WARM.EVERY_MS);
});
test('warm-up: a preconnect hint and nothing else; the one before it is replaced', () => {
  const links = [];
  const doc = {
    head: { querySelector: (sel) => (sel === 'link[data-warm]' ? links[0] || null : null), appendChild: (l) => links.push(l) },
    createElement: (tag) => ({ tag, dataset: {}, remove() { links.splice(links.indexOf(this), 1); } }),
  };
  const fetched = [];
  globalThis.fetch = async (u) => { fetched.push(u); return new Response(''); };
  const link = warmConnection(doc, 'https://openrouter.ai');
  assert.deepEqual([link.tag, link.rel, link.href, link.dataset.warm], ['link', 'preconnect', 'https://openrouter.ai', '1']);
  // An anonymous connection is not the one a request from the panel takes (scripts/check-warmup.mjs).
  assert.equal('crossOrigin' in link, false);
  warmConnection(doc, 'https://api.anthropic.com');
  assert.deepEqual(links.map((l) => l.href), ['https://api.anthropic.com']);
  assert.equal(warmConnection(doc, ''), null);
  assert.equal(warmConnection(null, 'https://openrouter.ai'), null);
  assert.equal(fetched.length, 0);
});
