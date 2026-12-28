// obstacles.js: the pure label and text rules behind consent-banner clearing.
// Page behaviour (platform replicas, late mounts, shadow roots, negatives) is in
// test/obstacles.html + obstacles-checks.js, run by scripts/run-browser-checks.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import '../../src/content/obstacles.js'
import { systemPrompt as buildPrompt } from '../../src/agent/prompt.js'

const OB = globalThis.TuffObstacles

test('kind: whole consent labels, EN and FR (and others)', () => {
  const cases = {
    'Reject all': 'reject', 'Reject All Cookies': 'reject', 'Decline': 'reject', 'Only necessary cookies': 'reject', 'Necessary cookies only': 'reject',
    'Continue without accepting': 'reject', 'Tout refuser': 'reject', 'Refuser': 'reject', 'Continuer sans accepter': 'reject', 'Alle ablehnen': 'reject',
    'Accept all': 'accept', 'Tout accepter': 'accept', 'Accept All Cookies': 'accept',
    'Cookies Settings': 'manage', 'Personnaliser': 'manage',
    'Confirm My Choices': 'save', 'Enregistrer mes choix': 'save',
    '×': 'close',
  }
  for (const [label, want] of Object.entries(cases)) assert.equal(OB.kind(label), want, label)
})

test('kind: a label that only contains a consent word is not a consent control', () => {
  for (const label of ['Decline offer', 'Accept and pay', 'Reject and subscribe', 'Accept invitation', 'No thanks', 'Add to cart', 'Share', 'Sign up', 'Refuser la commande'])
    assert.equal(OB.kind(label), null, label)
})

test('payWall: a refusal that costs money is never a plain refusal', () => {
  assert.ok(OB.payWall('Reject and subscribe for 2,99 €'))
  assert.ok(OB.payWall('Refuser et s\'abonner'))
  assert.ok(!OB.payWall('Reject all'))
})

test('isNotice: cookie notices yes; recipes, newsletters and terms no', () => {
  assert.ok(OB.isNotice('We use cookies to improve your experience and for analytics.'))
  assert.ok(OB.isNotice('Nous utilisons des cookies pour améliorer votre expérience.'))
  assert.ok(!OB.isNotice('Bake the cookies for 12 minutes until golden.'))
  assert.ok(!OB.isNotice('Join our newsletter. See our privacy and cookie policy.'))
  assert.ok(!OB.isNotice('Free cookies for your birthday!'))
})

test('choose: reject by default, never accept for the user; accept only when set', () => {
  assert.equal(OB.choose('reject', { reject: 'Reject all', accept: 'Accept all' }), 'reject')
  assert.equal(OB.choose('reject', { accept: 'Accept all' }), null)
  assert.equal(OB.choose('reject', { accept: 'Accept all', manage: 'Settings' }, { twoStep: true }), 'manage')
  assert.equal(OB.choose('reject', { accept: 'Accept all', manage: 'Settings' }), null)
  assert.equal(OB.choose('reject', { ack: 'Got it' }), 'ack')
  assert.equal(OB.choose('reject', { ack: 'OK', accept: 'Accept' }), null)
  assert.equal(OB.choose('reject', { reject: 'Reject and subscribe for 2,99 €', accept: 'Accept' }), null)
  assert.equal(OB.choose('accept', { reject: 'Reject all', accept: 'Accept all' }), 'accept')
  assert.equal(OB.choose('off', { reject: 'Reject all' }), null)
})

test('closes: close and decline controls for the covered-target report', () => {
  assert.equal(OB.closes('Close'), 'close')
  assert.equal(OB.closes('✕'), 'close')
  assert.equal(OB.closes('Fermer'), 'close')
  assert.equal(OB.closes('No thanks'), 'decline')
  assert.equal(OB.closes('Not now'), 'decline')
  assert.equal(OB.closes('Subscribe'), null)
})

test('prompt: the cookie sentence follows the setting and stays tiny', () => {
  const base = { single: false, vision: true, consult: null, packs: [], instructions: '' }
  const off = buildPrompt({ ...base, cookies: 'off' })
  const rej = buildPrompt({ ...base, cookies: 'reject' })
  const acc = buildPrompt({ ...base, cookies: 'accept' })
  assert.match(off, /Clear cookie banners and popups/)
  assert.match(rej, /Clear cookie banners \(reject when offered\) and popups/)
  assert.match(acc, /Clear cookie banners \(accept\) and popups/)
  assert.ok(rej.length - off.length === ' (reject when offered)'.length)
})
