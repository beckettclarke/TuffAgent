// /explain (explain.js): a report built from a chat's log, with no model call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explainLog, splitRuns, runFacts } from '../../src/panel/explain.js';
import { md } from '../../src/panel/md.js';

const LOG = [
  { t: 0, type: 'run', version: '1.25.0', model: 'deepseek/deepseek-v4.1-flash', prompt: 'Write the *report* in the doc' },
  { t: 10, type: 'tool', name: 'initial_view', auto: true, ok: true, visual: false },
  { t: 100, type: 'llm', ms: 4000, ttft: 1000, usage: { total_tokens: 1000 } },
  { t: 200, type: 'tool', name: 'gdocs_write', ok: true, ms: 3000 },
  { t: 300, type: 'tool', name: 'screenshot', ok: true, ms: 500, capture_ms: 200 },
  { t: 310, type: 'tool', name: 'click', ok: true, ms: 200, capture_ms: 80 },
  { t: 400, type: 'retry', attempt: 1, message: 'Connection to OpenRouter failed: Load failed' },
  { t: 401, type: 'retry', attempt: 2, message: 'Connection to OpenRouter failed: Load failed' },
  { t: 402, type: 'offline', ms: 60_000 },
  { t: 500, type: 'llm', ms: 2000, ttft: 500 },
  { t: 600, type: 'tool', name: 'click', ok: false, ms: 100, result: 'Error: no element matches "Save"\nmore' },
  { t: 700, type: 'tool', name: 'consult', ok: true, ms: 20_000 },
  { t: 800, type: 'end', version: '1.25.0', steps: 4, ms: 100_000, cost: 0.04, tokens: 50_000, consult: { calls: 1, cost: 0.01, tokens: 2000 }, error: true },
  { t: 900, type: 'run', version: '1.25.1', model: 'deepseek/deepseek-v4.1-flash', prompt: 'thanks' },
  { t: 950, type: 'llm', ms: 1000, ttft: 400 },
  { t: 990, type: 'end', version: '1.25.1', steps: 0, ms: 1200, cost: 0.001, tokens: 900 },
];

test('explain: splits the log into runs and sums where the time went', () => {
  const runs = splitRuns(LOG);
  assert.equal(runs.length, 2);
  const f = runFacts(runs[0]);
  assert.equal(f.rounds, 2);
  assert.equal(f.firstToken, 1500);
  assert.equal(f.writing, 4500);
  assert.equal(f.tools, 3000 + 500 + 200 + 100 + 20_000);
  assert.equal(f.toolCalls, 5, 'the automatic first view is not a call');
  assert.equal(f.shots, 2, 'one asked for, one returned with a click');
  assert.equal(f.askedShots, 1);
  assert.equal(f.failed.length, 1);
  assert.equal(f.expert.calls, 1);
  assert.ok(Math.abs(f.cost - 0.05) < 1e-9, 'the expert is counted in the cost');
  assert.equal(f.retries, 2);
  assert.deepEqual(f.offline, { n: 1, ms: 60_000 });
  assert.equal(f.ending, 'ended on an error');
});

test('explain: the report names the failures, screenshots, expert and hiccups, and is valid markdown', () => {
  const text = explainLog(LOG);
  assert.match(text, /\*\*Run 1 of 2\*\* · ended on an error · v1\.25\.0 · deepseek-v4\.1-flash/);
  assert.match(text, /Took 1m 40s over 2 rounds and 5 tool calls, \$0\.050/);
  assert.match(text, /waiting for the first token 2% \(2s\)/);
  assert.match(text, /the rest \d+% \(\d+m? ?\d*s: waiting on you/);
  assert.match(text, /Failed calls: 1\. click \(Error: no element matches "Save"\)/);
  assert.match(text, /Screenshots: 2 \(1 asked for, 1 returned/);
  assert.match(text, /Expert: 1 call, 20s, \$0\.010/);
  assert.match(text, /2 retries \(Load failed ×2\)/);
  assert.match(text, /offline 1× for 1m 0s/);
  assert.match(text, /\*\*Run 2 of 2\*\* · finished/);
  assert.match(text, /Screenshots: none/);
  assert.match(text, /Expert: not asked/);
  // A prompt's own markdown doesn't leak into the report's.
  assert.ok(!md(text).includes('<em>report</em>'));
  assert.match(md(text), /<strong>Run 1 of 2<\/strong>/);
});

test('explain: an empty chat, a run still going, and only the last runs of a long chat', () => {
  assert.match(explainLog([]), /no runs/);
  const live = explainLog([{ t: 0, type: 'run', model: 'm' }, { t: 5000, type: 'llm', ms: 3000, ttft: 1000, usage: { total_tokens: 777 } }], { now: 6000 });
  assert.match(live, /still running/);
  assert.match(live, /Took 6s over 1 round/, 'measured up to now');
  assert.match(live, /777 tokens/);
  const many = Array.from({ length: 5 }, (_, i) => [{ t: i, type: 'run' }, { t: i, type: 'end', ms: 1000 }]).flat();
  const text = explainLog(many, { max: 3 });
  assert.match(text, /This chat has 5 runs; here are the last 3\./);
  assert.match(text, /\*\*Run 3 of 5\*\*/);
  assert.ok(!/Run 2 of 5/.test(text));
});
