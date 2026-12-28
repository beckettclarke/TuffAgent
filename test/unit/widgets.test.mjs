// Value read-back for masked and formatted fields (keys.js sameValue), which
// both the synthetic and the trusted type paths use to decide "typed" or not.
// The page-level widget checks are in test/widgets.html + widgets-checks.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../../src/content/keys.js';

const same = (shown, typed, replace = true) => globalThis.TuffKeys.sameValue(shown, typed, replace);

test('currency masks keep the amount: sign, code and grouping are not part of the number', () => {
  assert.ok(same('$1,234.5', '1234.5'));
  assert.ok(same('$1,234.50', '1234.5'));
  assert.ok(same('1,234.50 USD', '1234.50'));
  assert.ok(same('€ 99', '99'));
});

test('a different amount is still a mismatch', () => {
  assert.ok(!same('$1,234.5', '1234.6'));
  assert.ok(!same('$51,234.50', '1234.50'));
  assert.ok(!same('5230 px', '230'));
});

test('masks that only add punctuation between the digits typed are the same value', () => {
  assert.ok(same('(555) 123-4567', '5551234567'));
  assert.ok(same('4242 4242 4242 4242', '4242424242424242'));
  assert.ok(same('12/27', '1227'));
});

test('a number against text that merely starts alike is not a match', () => {
  // "12" typed, the field kept "12 Main St" from before: a numeric value must not pass on a prefix.
  assert.ok(!same('12 Main St', '12'));
  assert.ok(!same('(555) 123-456', '5551234567'));
  // Text completed inline still passes.
  assert.ok(same('New York', 'new y'));
});
