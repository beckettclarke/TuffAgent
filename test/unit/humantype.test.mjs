import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const {
  HUMAN_TYPE_DEFAULTS, cleanHumanType, wantsHumanType, humanTypePrompt,
  mulberry32, planTextOps, planMarkdownOps, applyOps, estimateOpsMs,
  normalizeSteps, simulateSteps, stripMarkdown, formatEstDuration,
} = await import('../../src/tools/humantype.js');
const { toolsFor, humanTypeTool, exec, preLabel, waitSpan } = await import('../../src/tools/tools.js');
const { systemPrompt } = await import('../../src/agent/prompt.js');
const { StallWatch, changedSomething } = await import('../../src/agent/stall.js');
const { toolIcon } = await import('../../src/panel/icons.js');
const { mutates } = await import('../../src/agent/safety.js');

test('wantsHumanType: activates only when explicitly requested', () => {
  for (const yes of [
    'type this essay realistically in Google Docs',
    'can you do realistic typing on my doc?',
    'write this out with slow typing',
    'type it slowly like a human',
    'please type like a human, going back to edit earlier sections',
    'don\'t paste — type it manually',
    'write my answers without pasting',
    'simulate typing at 125 wpm',
    'type this character by character',
    'type it out naturally',
    'go back to earlier paragraphs and revise them as you go',
  ]) {
    assert.equal(wantsHumanType(yes), true, `expected true for: ${yes}`);
  }
  for (const no of [
    '',
    'write a 500-word essay in Google Docs',
    'type my email into the login box',
    'fill out the form and click Submit',
    'go back to the previous page',
    'paste this into my document',
    'summarize this article',
  ]) {
    assert.equal(wantsHumanType(no), false, `expected false for: ${no}`);
  }
});

test('cleanHumanType: defaults to 130 WPM and clamps invalid values cleanly', () => {
  assert.deepEqual(cleanHumanType(), HUMAN_TYPE_DEFAULTS);
  assert.equal(HUMAN_TYPE_DEFAULTS.wpm, 130);
  assert.equal(cleanHumanType({ wpm: 999 }).wpm, 240);
  assert.equal(cleanHumanType({ wpm: 5 }).wpm, 15);
  assert.equal(cleanHumanType({ pauses: 'weird', typos: 'bad', revisions: 'x' }).pauses, 'normal');
  assert.equal(cleanHumanType({ drafts: false, hesitations: false, shortcuts: false }).drafts, false);
  assert.match(formatEstDuration(500, { wpm: 130, pauses: 'normal' }), /^~\d+ min per 500 words$/);
});

test('zero-overhead gating: human_type and prompt block are absent unless requested', () => {
  const normalTools = toolsFor(true, ['gdocs']);
  assert.equal(normalTools.some((t) => t.function.name === 'human_type'), false);

  const activeTools = toolsFor(true, ['gdocs'], { humanType: true });
  assert.equal(activeTools.some((t) => t.function.name === 'human_type'), true);

  const basePrompt = systemPrompt({ mac: true, vision: true, date: 'x' });
  assert.equal(basePrompt.includes('human_type'), false);

  const activePrompt = systemPrompt({ mac: true, vision: true, date: 'x', humanType: HUMAN_TYPE_DEFAULTS });
  assert.match(activePrompt, /Realistic typing is active/);
  assert.match(activePrompt, /130 WPM/);
  assert.match(activePrompt, /expected_final/);
  assert.match(activePrompt, /below:/);

  const noDraftPrompt = humanTypePrompt({ drafts: false, shortcuts: false });
  assert.match(noDraftPrompt, /Drafts and revisions are OFF/);
  assert.match(noDraftPrompt, /keyboard formatting shortcuts are off/);
});

test('humanTypeTool schema keeps alphabetical keys and strict step items', () => {
  const tool = humanTypeTool();
  const topKeys = Object.keys(tool.function.parameters.properties);
  assert.deepEqual(topKeys, [...topKeys].sort());
  const stepSchema = tool.function.parameters.properties.steps.items;
  assert.equal(stepSchema.additionalProperties, false);
  const stepKeys = Object.keys(stepSchema.properties);
  assert.deepEqual(stepKeys, [...stepKeys].sort());
  // Any JSON examples inside the description also keep alphabetical keys.
  for (const [, body] of tool.function.description.matchAll(/\{([^{}]*)\}/g)) {
    const keys = [...body.matchAll(/(?:^|[,\s])([a-z_]+)\s*:/g)].map((m) => m[1]);
    if (keys.length > 1) assert.deepEqual(keys, [...keys].sort(), body);
  }
});

test('planTextOps: exact final text invariant holds across typos, hesitations, punctuation and Unicode', () => {
  const sample = 'Cellular respiration breaks down glucose into usable ATP energy.\n\nIn eukaryotic cells — specifically inside mitochondria — this process produces far more energy than glycolysis alone! Café résumé 100%.';
  for (const seed of [1, 7, 42, 1337, 9999]) {
    const ops = planTextOps(sample, { wpm: 130, pauses: 'normal', typos: 0.1, hesitations: true, rng: mulberry32(seed) });
    assert.equal(applyOps(ops), sample, `seed ${seed} must reproduce exact text`);
    // Every char op has realistic positive dwell and flight delay.
    for (const op of ops) {
      if (op.op === 'char') {
        assert.ok(op.dwell >= 16 && op.delay >= 6);
      }
    }
  }
  // With high typo rate, self-corrected Backspaces actually occur; with typos off & hesitations off, zero Backspaces.
  const withTypos = planTextOps(sample.repeat(3), { wpm: 130, typos: 0.1, hesitations: true, rng: mulberry32(12) });
  assert.ok(withTypos.some((o) => o.op === 'key' && o.keys === 'Backspace'), 'expected self-corrected backspaces');

  const clean = planTextOps(sample, { wpm: 130, typos: 'off', hesitations: false, rng: mulberry32(12) });
  assert.equal(clean.some((o) => o.op === 'key' && o.keys === 'Backspace'), false);
  assert.equal(applyOps(clean), sample);

  // Slower WPM / higher pauses increase total duration.
  const fastMs = estimateOpsMs(planTextOps(sample, { wpm: 150, pauses: 'low', typos: 'off', hesitations: false, rng: mulberry32(5) }));
  const slowMs = estimateOpsMs(planTextOps(sample, { wpm: 60, pauses: 'high', typos: 'off', hesitations: false, rng: mulberry32(5) }));
  assert.ok(slowMs > fastMs * 2, `expected slow (${slowMs}ms) > 2x fast (${fastMs}ms)`);
});

test('planMarkdownOps: emits native Docs shortcuts and preserves plain text', () => {
  const md = '# Cellular Respiration\n\nCells convert **glucose** into *ATP* and <u>heat</u>.\n\n- Glycolysis\n- Krebs cycle\n\n1. First stage\n2. Second stage';
  const gdocsOps = planMarkdownOps(md, { mac: true, mode: 'gdocs', typos: 'off', hesitations: false, rng: mulberry32(3) });
  const shortcuts = gdocsOps.filter((o) => o.op === 'shortcut').map((o) => o.keys);
  assert.ok(shortcuts.includes('Meta+Alt+1'));
  assert.ok(shortcuts.includes('Meta+b'));
  assert.ok(shortcuts.includes('Meta+i'));
  assert.ok(shortcuts.includes('Meta+u'));
  assert.ok(shortcuts.includes('Meta+Shift+8'));
  assert.ok(shortcuts.includes('Meta+Shift+7'));

  const winOps = planMarkdownOps('## Intro\n\n**Bold**', { mac: false, mode: 'gdocs', typos: 'off', hesitations: false, rng: mulberry32(3) });
  const winSc = winOps.filter((o) => o.op === 'shortcut').map((o) => o.keys);
  assert.ok(winSc.includes('Control+Alt+2'));
  assert.ok(winSc.includes('Control+b'));

  const plainOps = planMarkdownOps('## Intro\n\n**Bold** text', { mode: 'plain', typos: 'off', hesitations: false, rng: mulberry32(3) });
  assert.equal(plainOps.some((o) => o.op === 'shortcut'), false);
  assert.equal(applyOps(plainOps), stripMarkdown('## Intro\n\n**Bold** text'));
});

test('simulateSteps: validates user-provided text drafts convergence and Q&A below placement', () => {
  // User provided exact final text; agent writes rougher draft then revises back to exact wording.
  const finalEssay = 'Photosynthesis converts light energy into chemical energy stored in glucose.\n\nThis process sustains almost all life on Earth.';
  const goodSteps = normalizeSteps({
    steps: [
      { text: 'Photosynthesis turns light into energy in glucose.\n\nThis process helps life on Earth.' },
      { replace: 'turns light into energy in glucose', text: 'converts light energy into chemical energy stored in glucose' },
      { replace: 'helps life on Earth', text: 'sustains almost all life on Earth' },
    ],
  });
  const okRes = simulateSteps(goodSteps, { initialText: '', expectedFinal: finalEssay });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.result, finalEssay);

  // Mismatch caught before typing starts.
  const badSteps = normalizeSteps({
    steps: [
      { text: 'Photosynthesis turns light into sugar.' },
    ],
  });
  const badRes = simulateSteps(badSteps, { initialText: '', expectedFinal: finalEssay });
  assert.equal(badRes.ok, false);
  assert.match(badRes.error, /Pre-flight check failed/);
  assert.match(badRes.error, /Nothing was changed/);

  // Q&A worksheet: question / <work> / question / <work>, plus going back to revise Q1.
  const worksheet = '1. Explain ATP.\n\n2. Compare aerobic and anaerobic respiration.';
  const qaSteps = normalizeSteps({
    steps: [
      { below: 'Explain ATP.', text: 'ATP stores energy for cells.' },
      { below: 'Compare aerobic and anaerobic respiration.', text: 'Aerobic uses oxygen and yields more ATP.' },
      { replace: 'stores energy for cells', text: 'stores and transfers chemical energy within cells' },
    ],
  });
  const qaRes = simulateSteps(qaSteps, { initialText: worksheet });
  assert.equal(qaRes.ok, true);
  assert.match(qaRes.result, /1\. Explain ATP\.\nATP stores and transfers chemical energy within cells\./);
  assert.match(qaRes.result, /2\. Compare aerobic and anaerobic respiration\.\nAerobic uses oxygen and yields more ATP\./);
});

test('normalizeSteps & simulateSteps: continuation after back-edit auto-returns to end and keeps order', () => {
  const steps = normalizeSteps({
    at: 'end',
    steps: [
      { text: 'Para 1 old sentence.\n\n' },
      { text: 'Para 2 first sentence. Para 2 second sentence.\n\n' },
      { replace: 'old sentence.', text: 'new sentence.' },
      { text: 'Para 3 text.' }, // omits at:"end" — must return to end, not glue onto Para 1
      { replace: 'Para 2 first sentence.', text: 'Para 2 revised sentence.' },
    ],
  });
  assert.equal(steps[0].at, 'end', 'step 0 inherits top-level at');
  assert.equal(steps[3].at, 'end', 'bare continuation after replace returns to end');
  const sim = simulateSteps(steps, { initialText: '' });
  assert.equal(sim.ok, true);
  assert.equal(sim.result, 'Para 1 new sentence.\n\nPara 2 revised sentence. Para 2 second sentence.\n\nPara 3 text.');

  // Explicit at:"cursor" after a back-edit is preserved.
  const explicit = normalizeSteps({
    steps: [
      { text: 'Hello world.' },
      { replace: 'Hello', text: 'Hi' },
      { at: 'cursor', text: ' there' },
    ],
  });
  assert.equal(explicit[2].at, 'cursor');
  assert.equal(simulateSteps(explicit, { initialText: '' }).result, 'Hi there world.');
});

test('planTextOps: calibrated 130 WPM pacing lands near target WPM even with pauses:high', () => {
  const words165 = ('The doorknob is an everyday object that meets your hand before you even think about it. ').repeat(11).trim();
  const stdWords = words165.length / 5; // 193.4 standard 5-char words
  const normMs = estimateOpsMs(planTextOps(words165, { wpm: 130, pauses: 'normal', typos: 'light', hesitations: true, rng: mulberry32(9) }));
  const highMs = estimateOpsMs(planTextOps(words165, { wpm: 130, pauses: 'high', typos: 'medium', hesitations: true, rng: mulberry32(9) }));
  const normWpm = stdWords / (normMs / 60_000);
  const highWpm = stdWords / (highMs / 60_000);
  assert.ok(normWpm >= 110 && normWpm <= 145, `expected normal 130 WPM effective in 110-145 WPM, got ${Math.round(normWpm)} WPM (${Math.round(normMs / 1000)}s)`);
  assert.ok(highWpm >= 85 && highWpm <= 130, `expected high-pause 130 WPM effective in 85-130 WPM, got ${Math.round(highWpm)} WPM (${Math.round(highMs / 1000)}s)`);
});

test('normalizeSteps & exec: invalid arguments fail before touching browser APIs', async () => {
  assert.throws(() => normalizeSteps({ steps: [] }), /INVALID_ARGUMENT/);
  assert.throws(() => normalizeSteps({ text: 'hi', steps: [{ text: 'hi' }] }), /INVALID_ARGUMENT/);
  assert.throws(() => normalizeSteps({ after: 'a', before: 'b', text: 'x' }), /INVALID_ARGUMENT/);
  assert.throws(() => normalizeSteps({ text: '' }), /INVALID_ARGUMENT/);

  const old = globalThis.chrome;
  globalThis.chrome = new Proxy({}, { get: () => { throw new Error('browser API touched'); } });
  try {
    await assert.rejects(exec('human_type', { after: 'a', replace: 'b', text: 'c' }), /INVALID_ARGUMENT/);
  } finally {
    globalThis.chrome = old;
  }
});

test('runtime integration: StallWatch, mutates, icons, labels, waitSpan and settings DOM', async () => {
  let t = 0;
  const watch = new StallWatch({ now: () => t });
  watch.start('human_type', { text: 'hello' });
  t += 180_000; // 3 minutes of realistic typing
  const sig = watch.finish({ name: 'human_type', args: { text: 'hello' }, ok: true, text: 'Typed realistically: 5 chars', page: 'https://docs.google.com/document/d/1' });
  assert.equal(sig, null, 'long human_type must not trigger slow stall advisory');
  assert.equal(changedSomething('human_type', true, 'Typed realistically: 5 chars'), true);
  assert.equal(mutates('human_type', { text: 'hi' }), true);
  assert.equal(toolIcon('human_type', {}), 'keyboard');
  assert.equal(preLabel('human_type', { replace: 'old phrase' }), 'Revising “old phrase”');
  assert.equal(preLabel('human_type', { below: 'Question 1' }), 'Answering “Question 1”');
  assert.ok(waitSpan('human_type', { text: 'a'.repeat(500), wpm: 130 }) > 1000);

  // Settings › Browsing › Realistic typing Option B controls exist in sidepanel.html.
  const html = await readFile(new URL('../../src/panel/sidepanel.html', import.meta.url), 'utf8');
  for (const id of ['data-cat="typing"', 'setHtWpm', 'htWpmVal', 'htEst', 'htStage', 'htTry', 'setHtPauses', 'setHtTypos', 'setHtHesit', 'setHtDrafts', 'htRevRow', 'setHtRev', 'setHtShortcuts']) {
    assert.ok(html.includes(id), `sidepanel.html missing ${id}`);
  }
});
