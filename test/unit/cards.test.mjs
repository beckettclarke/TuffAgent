// cards.js: which fields hold a card's number or security code.
import test from 'node:test'
import assert from 'node:assert/strict'
import '../../src/content/cards.js'

const kind = (value, autocomplete = '', words = '') => globalThis.TuffCards.kind({ value, autocomplete, words })

test('kind: a card number or code, by what the field says or by what is in it', () => {
  assert.equal(kind('4242 4242 4242 4242', 'billing cc-number'), 'number')
  assert.equal(kind('4242', 'cc-number'), 'number')
  assert.equal(kind('4242424242424242'), 'number')
  assert.equal(kind('3782-822463-10005'), 'number')
  assert.equal(kind('6200000000000', '', 'cardNumber'), 'number')
  assert.equal(kind('737', 'cc-csc'), 'code')
  assert.equal(kind('737', '', 'Security code'), 'code')
  assert.equal(kind('7373', '', 'x CVV2'), 'code')
})

test('kind: nothing else', () => {
  for (const [v, a, w] of [['737'], ['2031', 'cc-exp-year', 'Expiry year'], ['03/31', 'cc-exp', 'Card expiry'], ['4242424242424241'], ['4165550123', 'tel', 'Phone'], ['M5V 2T6', 'postal-code'], ['Ada Lovelace', 'cc-name', 'Name on card'], ['9400111899223197428490', '', 'Tracking number'], ['', 'cc-number']]) assert.equal(kind(v, a, w), '', v)
})
