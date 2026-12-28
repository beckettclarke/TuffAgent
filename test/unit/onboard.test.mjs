// First-run setup (onboard.js): the screens, suggested models and where a
// half-finished setup resumes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SETUP_STEPS, LAST_STEP, setupModels, resumeStep, canJump } from '../../src/panel/onboard.js';
import { BACKENDS, BACKEND_IDS } from '../../src/llm/backends.js';

test('setup: six screens, and the panel has one for each', () => {
  assert.deepEqual(SETUP_STEPS.map((s) => s.id), ['model', 'expert', 'limits', 'safety', 'tabs', 'ready']);
  assert.equal(LAST_STEP, 5);
  const html = readFileSync(new URL('../../src/panel/sidepanel.html', import.meta.url), 'utf8');
  const screens = [...html.matchAll(/class="ob-screen" data-step="(\d)"/g)].map((m) => +m[1]);
  assert.deepEqual(screens, [0, 1, 2, 3, 4, 5]);
});

test('setup: OpenRouter suggests DeepSeek 1017 first (the pick), GPT-6 Luna, Claude Haiku 5.5', () => {
  const main = setupModels('openrouter', 'main', BACKENDS);
  assert.deepEqual(main.map((m) => m.id), ['deepseek/deepseek-v4.1-flash-1017', 'openai/gpt-6-luna', 'anthropic/claude-haiku-5.5']);
  assert.equal(main[0].best, true);
  assert.equal(main.filter((m) => m.best).length, 1);
});

test('setup: OpenRouter experts are GPT-6.2 Sol, Claude Opus 5.5, Gemini 4 Neon', () => {
  assert.deepEqual(setupModels('openrouter', 'expert', BACKENDS).map((m) => m.id), ['openai/gpt-6.2-sol', 'anthropic/claude-opus-5.5', 'google/gemini-4-neon']);
});

test('setup: other providers fall back to their own suggestions; none for custom', () => {
  for (const id of BACKEND_IDS) {
    for (const role of ['main', 'expert']) {
      const list = setupModels(id, role, BACKENDS);
      assert.ok(list.length <= 3, `${id} ${role}`);
      for (const m of list) assert.ok(m.id && m.name, `${id} ${role}`);
    }
  }
  assert.deepEqual(setupModels('anthropic', 'main', BACKENDS).map((m) => m.id), BACKENDS.anthropic.suggest.slice(0, 3));
  assert.equal(setupModels('anthropic', 'main', BACKENDS)[0].name, 'Claude Haiku 5.5');
  assert.deepEqual(setupModels('custom', 'main', BACKENDS), []);
  assert.deepEqual(setupModels('xai', 'expert', BACKENDS), []);
});

test('setup: resumes only at a real screen after the first', () => {
  assert.equal(resumeStep(2), 2);
  assert.equal(resumeStep('5'), 5);
  for (const v of [0, 6, -1, undefined, null, 'x', NaN]) assert.equal(resumeStep(v), null, String(v));
});

test('setup: dots reach screens already seen, and nothing past the first before a provider is connected', () => {
  assert.equal(canJump(0, 0, false), true);
  assert.equal(canJump(1, 3, false), false);
  assert.equal(canJump(3, 3, true), true);
  assert.equal(canJump(4, 3, true), false);
  assert.equal(canJump(-1, 3, true), false);
});
