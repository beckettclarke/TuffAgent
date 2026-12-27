// The run's life around the loop (runlife.js): caps, offline, the fallback
// model, what changed, progress on an early end, Resume, diagnostics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fallbackRef } from '../backends.js';
import { CAP_DEFAULTS, capLimits, capReached, liftCap, capText, dayKey, spentToday, addDaySpend, looksOffline, probeDelay, fallbackReason, changeList, progressReport, resumeMessage, BADGE, runNotification, diagnostics, redact } from '../runlife.js';
import { apiError } from '../llm.js';

test('caps: the defaults stop the $0.455 runaway (on time) and none of the normal runs', () => {
  const limits = capLimits(CAP_DEFAULTS);
  // Every finished run in the exports: $0.015–$0.147, at most 19 minutes.
  for (const [cost, min] of [[0.015, 1.3], [0.022, 3.1], [0.089, 19.1], [0.147, 11.2]]) {
    assert.equal(capReached({ cost, ms: min * 60_000 }, limits), null, `$${cost} in ${min} min`);
  }
  // The runaway: $0.455 over 105 minutes, past the time cap long before its last cent.
  assert.equal(capReached({ cost: 0.13, ms: 31 * 60_000 }, limits).kind, 'time');
  assert.equal(capReached({ cost: 0.51, ms: 20 * 60_000 }, limits).kind, 'cost');
  assert.equal(capReached({ cost: 0.05, ms: 60_000, today: 4.96 }, limits).kind, 'day');
});

test('caps: 0 or nonsense turns a cap off', () => {
  const limits = capLimits({ capRunCost: 0, capRunMinutes: '', capDayCost: -1 });
  assert.deepEqual(limits, { runCost: 0, runMs: 0, dayCost: 0 });
  assert.equal(capReached({ cost: 99, ms: 1e9, today: 1e3 }, limits), null);
});

test('caps: Continue raises the hit cap by its own size; the day cap is lifted for the run', () => {
  const base = capLimits(CAP_DEFAULTS);
  let limits = base;
  const hit = capReached({ cost: 0.6 }, limits);
  limits = liftCap(limits, hit, base);
  assert.equal(limits.runCost, 0.6 + 0.5);
  assert.equal(capReached({ cost: 1 }, limits), null);
  assert.equal(capReached({ cost: 1.11 }, limits).kind, 'cost');
  const t = capReached({ ms: 31 * 60_000 }, base);
  assert.equal(liftCap(base, t, base).runMs, 61 * 60_000);
  const d = capReached({ cost: 0.1, today: 5 }, base);
  assert.equal(liftCap(base, d, base).dayCost, 0);
  assert.match(capText(hit).detail, /\$0\.60.*\$0\.50/);
  assert.match(capText(t).detail, /31 minutes.*30 minutes/);
  assert.match(capText(d).title, /Daily/);
});

test('caps: the day total starts again each local day', () => {
  const noon = new Date(2026, 11, 10, 12).getTime();
  const rec = addDaySpend(addDaySpend(null, 0.1, noon), 0.05, noon + 3600e3);
  assert.equal(rec.day, dayKey(noon));
  assert.ok(Math.abs(spentToday(rec, noon) - 0.15) < 1e-9);
  const tomorrow = new Date(2026, 11, 11, 9).getTime();
  assert.equal(spentToday(rec, tomorrow), 0);
  assert.equal(addDaySpend(rec, 0.02, tomorrow).cost, 0.02);
});

test('offline: dropped connections wait; provider errors and stops do not', () => {
  const drop = apiError('Connection to OpenRouter failed: Load failed');
  assert.equal(drop.transport, true);
  assert.equal(looksOffline(drop, true), true);
  assert.equal(looksOffline(apiError('Connection to OpenRouter failed: Failed to fetch'), true), true);
  assert.equal(looksOffline(apiError('Connection to OpenRouter failed: net::ERR_INTERNET_DISCONNECTED'), true), true);
  // The browser says it is offline: any connection failure waits.
  assert.equal(looksOffline(apiError('Connection to OpenRouter failed: something odd'), false), true);
  assert.equal(looksOffline(apiError('Connection to OpenRouter failed: something odd'), true), false);
  assert.equal(looksOffline(apiError('503 · overloaded', { status: 503 }), false), false, 'the provider answered');
  assert.equal(looksOffline(apiError('No data from the model for 90s (stream stalled)'), true), false);
  assert.equal(looksOffline(Object.assign(new Error('Stopped'), { name: 'AbortError' }), false), false);
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(probeDelay), [2000, 4000, 8000, 16000, 30000, 30000]);
});

test('fallback: tools not supported, a missing model, or 5xx after the retries; never key or credit problems', () => {
  const r = (msg, status, o) => fallbackReason(apiError(msg, { status }), o);
  assert.equal(r('404 · No endpoints found that support tool use. Try disabling "browser_click".', 404), 'it doesn’t support tools');
  assert.equal(r('400 · This model does not support tools', 400), 'it doesn’t support tools');
  assert.equal(r('404 · No endpoints found for x/y.', 404), 'it isn’t available');
  assert.equal(r('400 · x/y is not a valid model ID', 400), 'it isn’t available');
  assert.equal(r('400 · This model does not support image input', 400), 'it can’t take this request');
  assert.equal(r('502 · Bad gateway', 502), '', 'a 5xx is retried first');
  assert.equal(r('502 · Bad gateway', 502, { exhausted: true }), 'its provider keeps failing');
  assert.equal(r('401 · invalid api key', 401), '');
  assert.equal(r('402 · more credits are required', 402), '');
  assert.equal(r('429 · rate limited', 429, { exhausted: true }), '');
  assert.equal(r('400 · prompt is too long', 400), '', 'an overflow is trimmed, not switched');
  assert.equal(fallbackReason(apiError('Connection to OpenRouter failed: Load failed'), { exhausted: true }), '', 'the network, not the model');
});

test('fallback on another provider: the main one’s key, credit, rate limits and outages count too', () => {
  const r = (msg, status, o) => fallbackReason(apiError(msg, { status }), { elsewhere: true, ...o });
  assert.equal(r('401 · invalid api key', 401), 'its provider refused the key');
  assert.equal(r('402 · more credits are required', 402), 'its account is out of credits');
  assert.equal(r('429 · rate limited', 429), '', 'a rate limit is retried first');
  assert.equal(r('429 · rate limited', 429, { exhausted: true }), 'its provider is limiting requests');
  const gone = apiError('Connection to OpenRouter failed: Load failed');
  assert.equal(fallbackReason(gone, { elsewhere: true }), '');
  assert.equal(fallbackReason(gone, { elsewhere: true, exhausted: true }), 'its provider can’t be reached');
  assert.equal(r('400 · prompt is too long', 400, { exhausted: true }), '');
});

test('the fallback setting: a bare id from before v5 belongs to the provider it was chosen on', () => {
  assert.equal(fallbackRef('deepseek-chat', 'deepseek', 4), 'deepseek::deepseek-chat');
  assert.equal(fallbackRef('a/b', 'openrouter', 4), 'a/b');
  assert.equal(fallbackRef('a/b', 'deepseek', 5), 'a/b', 'since v5 a bare id is OpenRouter’s');
  assert.equal(fallbackRef('openai::gpt-6.1-sol', 'deepseek', 4), 'openai::gpt-6.1-sol');
  assert.equal(fallbackRef('', 'deepseek'), '');
});

test('what changed: successful edits, one line each, repeats dropped, capped', () => {
  const log = [
    { type: 'run' },
    { type: 'tool', name: 'read_page', ok: true, label: 'Read the page' },
    { type: 'tool', name: 'click', ok: true, label: 'Clicked [e5] button "Save"' },
    { type: 'tool', name: 'click', ok: true, label: 'Clicked [e5] button "Save"' },
    { type: 'tool', name: 'type', ok: false, label: 'Typing — failed' },
    { type: 'tool', name: 'type', ok: true, label: 'Typed into [e3] textbox "Title"\nmore detail' },
    { type: 'tool', name: 'table', ok: true, args: { action: 'read' }, label: 'Read table' },
    { type: 'tool', name: 'table', ok: true, args: { action: 'write' }, label: 'Wrote 3 cells' },
    { type: 'tool', name: 'gdocs_read', ok: true, label: 'Read the document' },
    { type: 'tool', name: 'gdocs_format', ok: true, label: 'Formatted 2 headings' },
    { type: 'tool', name: 'gdocs_write', ok: true, auto: true, label: 'Final check' },
    { type: 'tool', name: 'run_js', ok: true, label: 'Ran script' },
    { type: 'tool', name: 'key', ok: true, label: 'Cancelled' },
  ];
  const plain = (t) => t.replace(/\[e\d+\] \w+ /g, '');
  const { lines, more } = changeList(log, { pack: (n) => n.startsWith('gdocs_'), label: plain });
  assert.deepEqual(lines, ['Clicked "Save"', 'Typed into "Title"', 'Wrote 3 cells', 'Formatted 2 headings']);
  assert.equal(more, 0);
  const many = Array.from({ length: 20 }, (_, i) => ({ type: 'tool', name: 'click', ok: true, label: `Clicked ${i}` }));
  const capped = changeList(many, { max: 12 });
  assert.equal(capped.lines.length, 12);
  assert.equal(capped.more, 8);
});

test('progress: what the checklist says is done and left, for a run that ended on an error', () => {
  assert.equal(progressReport([]), '');
  const out = progressReport([
    { id: 'a', text: 'Title', status: 'done' },
    { id: 'b', text: 'Table', status: 'in_progress' },
    { id: 'c', text: 'Export', status: 'todo' },
    { id: 'd', text: 'Share', status: 'blocked' },
  ]);
  assert.match(out, /^Checklist: 1 of 4 done\./);
  assert.match(out, /Done:\n✓ a: Title/);
  assert.match(out, /Left:\n○ b: Table \(in progress\)\n○ c: Export \(not started\)\n○ d: Share \(blocked\)/);
  const long = progressReport(Array.from({ length: 15 }, (_, i) => ({ id: `t${i}`, text: 'x', status: 'todo' })), { max: 10 });
  assert.match(long, /…and 5 more$/);
});

test('resume: the hidden message names the open items', () => {
  assert.match(resumeMessage([]), /interrupted[\s\S]*Continue the task from where you left off/);
  assert.match(resumeMessage([{ id: 'b', text: 'Table' }]), /Open checklist items: b: Table/);
});

test('badge: wait, done and failed', () => {
  assert.equal(BADGE.wait.text, '!');
  assert.equal(BADGE.done.text, '✓');
  assert.equal(BADGE.fail.text, '×');
});

test('diagnostics: version, model, error and the last log entries; never keys or typed text', () => {
  const key = 'sk-or-v1-abcdefghijklmnopqrstuvwxyz0123456789';
  const log = [
    { t: 0, type: 'run', version: '1.26.0', model: 'x/y', prompt: 'my secret task' },
    { t: 1000, type: 'tool', name: 'type', ok: true, ms: 40, args: { text: 'hunter2' }, result: 'Typed hunter2' },
    { t: 2000, type: 'llm', model: 'x/y', provider: 'P', finish: 'tool_calls', ms: 900, ttft: 300, toolCalls: ['click'] },
    { t: 3000, type: 'tool', name: 'click', ok: false, ms: 12, result: 'Error: no element e9\nstack…' },
    { t: 4000, type: 'retry', attempt: 1, message: `401 key ${key} rejected` },
    { t: 5000, type: 'error', message: 'Connection to OpenRouter failed: Load failed', status: 0 },
  ];
  const d = diagnostics({ version: '1.26.0', browser: 'UA', backend: 'openrouter', model: 'x/y', settings: { reasoning: 'auto' },
    error: `boom with ${key}`, status: 500, log, secrets: [key] });
  assert.match(d, /Version: 1\.26\.0/);
  assert.match(d, /Model: x\/y/);
  assert.match(d, /Error: \[500\] boom/);
  assert.match(d, /click FAILED 12ms Error: no element e9/);
  assert.match(d, /llm x\/y P finish=tool_calls 900ms/);
  assert.ok(!d.includes(key), 'no key');
  assert.ok(!d.includes('sk-or-v1'), 'no key prefix either');
  assert.ok(!d.includes('hunter2'), 'no typed text');
  assert.ok(!d.includes('my secret task'), 'no prompt');
  assert.equal(redact('Bearer abcdefghijklmnop1234'), '[key]');
});

test('runlife: a run notification says what happened, briefly, and nothing for an unknown kind', () => {
  const done = runNotification('done', { about: 'Book a table', detail: 'Booked for 7pm at  Luigi’s.\n\nDetails below.' });
  assert.equal(done.title, 'TuffAgent finished');
  assert.equal(done.message, 'Booked for 7pm at Luigi’s. Details below.');
  assert.equal(done.contextMessage, 'Book a table');
  assert.equal(done.iconUrl, 'icons/128.png');
  assert.equal(runNotification('wait', {}).message, 'A step is waiting for your answer.');
  assert.equal(runNotification('fail', { about: 'Fill the form' }).message, 'Fill the form');
  assert.ok(runNotification('done', { detail: 'x'.repeat(500) }).message.length <= 180);
  assert.equal(runNotification('', {}), null);
});

test('steer: queued messages keep their images, @tab mentions and picked element', async () => {
  const { mergeSteers, steerExtras } = await import('../runlife.js');
  const img = { url: 'data:image/png;base64,AA', name: 'shot.png' };
  const t1 = { id: 1, title: 'Report' }, t2 = { id: 2, title: 'Mail' };
  const all = mergeSteers([
    { id: 'a', text: 'look at this', images: [img], tabs: [t1] },
    { id: 'b', text: 'and this', tabs: [t1, t2], picked: { tag: 'button' } },
    { id: 'c', text: 'thanks' },
  ]);
  assert.equal(all.text, 'look at this\n\nand this\n\nthanks');
  assert.deepEqual(all.images, [img]);
  assert.deepEqual(all.tabs.map((t) => t.id), [1, 2]);
  assert.deepEqual(all.picked, { tag: 'button' });
  assert.deepEqual(all.parts, [{ type: 'text', text: 'look at this' }, { type: 'text', text: '\n\n' }, { type: 'text', text: 'and this' }, { type: 'text', text: '\n\n' }, { type: 'text', text: 'thanks' }]);
  assert.deepEqual(mergeSteers([]), { text: '', parts: [], images: [], tabs: [], picked: null });
  assert.equal(steerExtras({ images: [img, img], tabs: [t1], picked: {} }), '2 images, 1 tab, element');
  assert.equal(steerExtras({ text: 'x' }), '');
});
