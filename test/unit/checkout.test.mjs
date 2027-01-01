// The fill_saved tool (checkout.js): who is asked, what goes where, and that a card stays out of
// what the model reads. In a real browser: scripts/checks/check-companion.mjs --part checkout.
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fillSaved, cleanDetails, waysOf, isCardNumber, brandOf } from '../../src/agent/checkout.js';
import { scrub, forgetSecrets } from '../../src/agent/signin.js';
import { mutates } from '../../src/agent/safety.js';

const { toolsFor, agent, exec } = await import('../../src/tools/tools.js');
const VISA = '4242424242424242', CARD = { name: 'Ada L', number: VISA, month: '3', year: '31', csc: '737' }, HOME = { name: 'Ada Lovelace', line1: '12 Engine Street', city: 'Toronto', state: 'Ontario', country: 'ca' };

// docs: [{ url, card, address }], the page first.
function shop(docs, { choices = [], choose = () => null, details = {}, unattended = false } = {}) {
  const w = { asked: [], filled: [], got: [], agreed: new Map() };
  w.api = {
    unattended, agreed: w.agreed, sleep: async () => {}, places: async () => docs.map((_, i) => i), urls: async (at) => (at ? [docs[0].url, docs[at].url] : [docs[0].url]),
    page: async (at, method, ...args) => {
      if (method === 'checkoutForm') return { card: docs[at].card || [], address: docs[at].address || [] };
      w.filled.push({ at, kind: args[0], ways: args[1], origin: args[2] });
      return { filled: ['x'], left: [] };
    },
    saved: { name: 'Vault', list: async () => choices, get: async (id) => { w.got.push(id); return details[id]; }, choose: async (...a) => { w.asked.push(a); return choose(...a); } },
  };
  return w;
}
const both = [{ url: 'https://shop.test/pay', card: ['number', 'exp', 'csc'], address: ['line1', 'city'] }];

test('fill_saved is offered only with somewhere to take them from, and counts as an action', async () => {
  const names = (o) => toolsFor(true, [], o).map((t) => t.function.name);
  assert.ok(!names({}).includes('fill_saved') && names({ saved: '1Password' }).includes('fill_saved'));
  assert.ok(mutates('fill_saved'));
  agent.saved = null;
  await assert.rejects(exec('fill_saved', {}), /fill_saved is off/);
});

test('fill_saved asks once for a site, and the card’s number never shows', async () => {
  forgetSecrets();
  const w = shop(both, { choices: [{ id: 'v/c', kind: 'card', title: 'Visa', detail: 'ending 4242' }], choose: () => ({ card: { id: 'v/c' }, address: { values: HOME } }), details: { 'v/c': CARD } });
  const r = await fillSaved({}, w.api);
  assert.deepEqual(w.filled.map((f) => [f.kind, f.origin]), [['card', 'https://shop.test'], ['address', 'https://shop.test']]);
  assert.match(r.text, /Visa ending 4242 and 12 Engine Street/);
  for (const s of [VISA, '4242 4242 4242 4242', '4242-4242-4242-4242']) { assert.ok(!r.text.includes(s)); assert.equal(scrub(`It is ${s}.`), 'It is •••.'); }
  await fillSaved({}, w.api);
  assert.equal(w.asked.length, 1);
  assert.deepEqual(w.got, ['v/c']);
  forgetSecrets();
});

test('fill_saved fills in nothing without a yes, off https, for something not offered, or that is no card', async () => {
  const no = shop(both);
  await assert.rejects(fillSaved({}, no.api), /didn't allow/);
  const plain = shop([{ ...both[0], url: 'http://shop.test/pay' }]);
  await assert.rejects(fillSaved({}, plain.api), /isn't https/);
  const other = shop(both, { choose: () => ({ card: { id: 'v/else' } }), details: { 'v/else': CARD } });
  await assert.rejects(fillSaved({}, other.api));
  const bad = shop(both, { choose: () => ({ card: { values: { ...CARD, number: '4242424242424241' } } }) });
  await assert.rejects(fillSaved({}, bad.api), /no valid card number/);
  await assert.rejects(fillSaved({}, shop([{ url: 'https://shop.test/' }]).api), /No card or address fields/);
  for (const w of [no, plain, other, bad]) assert.equal(w.filled.length, 0);
  assert.equal(plain.asked.length + other.got.length, 0);
});

test('fill_saved keeps a card to one place: the frames beside the number’s, and never another company’s', async () => {
  const w = shop([{ url: 'https://shop.test/pay' }, { url: 'https://pay.test/n', card: ['number'] }, { url: 'https://pay.test/c', card: ['csc'] }, { url: 'https://ads.test/', card: ['number', 'csc'] }], { choose: () => ({ card: { values: CARD } }) });
  await fillSaved({}, w.api);
  assert.deepEqual(w.filled.map((f) => f.at), [1, 2]);
  assert.equal(w.asked[0][2].inside, 'pay.test');
});

test('fill_saved with Full Access: one is used, several are named for the model to pick from', async () => {
  const choices = [{ id: 'a', kind: 'card', title: 'Everyday', detail: 'ending 4242' }, { id: 'b', kind: 'card', title: 'Work', detail: 'ending 4444' }];
  const w = shop([{ url: 'https://shop.test/', card: ['number'] }], { choices, details: { b: CARD }, unattended: true });
  const list = await fillSaved({}, w.api);
  assert.match(list.text, /- Everyday \(ending 4242\)\n- Work \(ending 4444\)/);
  await fillSaved({ card: 'Work' }, w.api);
  assert.deepEqual([w.got, w.asked.length, w.filled.length], [['b'], 0, 1]);
});

test('a card and an address as forms want them', () => {
  assert.ok(isCardNumber(VISA) && isCardNumber('378282246310005') && !isCardNumber('4242424242424241') && !isCardNumber('123'));
  assert.deepEqual(['378282246310005', '5555555555554444', VISA].map(brandOf), ['Amex', 'Mastercard', 'Visa']);
  const card = waysOf('card', cleanDetails('card', CARD));
  assert.deepEqual([card.exp, card.month, card.year, card.family], [['03/31', '03/2031', '2031-03'], ['03', '3', 'March', 'Mar'], ['2031', '31'], ['L']]);
  assert.equal(cleanDetails('card', { ...CARD, month: '13', csc: 'x' }).month, undefined);
  const home = waysOf('address', cleanDetails('address', HOME));
  assert.deepEqual([home.state, home.country], [['Ontario', 'ON'], ['Canada', 'CA']]);
  assert.ok(waysOf('address', { line1: 'x', country: 'USA' }).country.includes('United States'));
  assert.equal(cleanDetails('address', { city: 'Toronto' }), null);
  assert.ok(!('password' in cleanDetails('address', { ...HOME, password: 'x' })));
});
