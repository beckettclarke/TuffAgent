// The standing tools go out as JSON with every model call, so their size is a
// cost on every call (20,623 characters at 1.16.0, 33,087 before the cut of
// 2026-12-15). Make room before adding to a description.
// 31,000 → 31,500 in 1.37.0a for ask_user (826), → 28,000 in 1.38.0f, when the
// descriptions were cut to 27,087 characters. → 29,000 in 1.39.0i, when
// drag_paths and reorder were turned on (1,462).
// Run with: node --test test/tool-size.test.mjs (test/unit.mjs runs it too).
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { toolsFor } = await import('../../src/tools/tools.js');
const { systemPrompt } = await import('../../src/agent/prompt.js');

const TOOLS_CEILING = 29000;

test('standing tools stay under their size ceiling', () => {
  const tools = toolsFor(true);
  const size = JSON.stringify(tools).length;
  assert.ok(size <= TOOLS_CEILING, `the ${tools.length} standing tools are ${size} characters of JSON, over the ${TOOLS_CEILING} ceiling`);
});

test('what ref, target, near and tab_id mean is said once, in the system prompt', () => {
  // The tools' own descriptions of these were cut on that understanding.
  for (const single of [false, true]) {
    assert.match(systemPrompt({ single }), /Aim with a ref \(e12\), or with target = the element's visible label[^\n]*add near = text in the same row or card/);
  }
  assert.match(systemPrompt({}), /omit tab_id on tool calls unless targeting a different tab/);
  // In single-tab mode no tool has a tab_id at all.
  assert.ok(toolsFor(true, [], { singleTab: true }).every((t) => !('tab_id' in (t.function.parameters.properties || {}))));
});
