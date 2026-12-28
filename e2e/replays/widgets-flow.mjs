// Replay script for scripts/bench-replay.mjs: the trickiest controls of the
// widget gallery (test/widgets.html), driven through the panel's trusted path
// the way a model aims at them, by label. A Radix-style select, an async
// autocomplete and a React Select picked with select_option; an ARIA slider
// and a two-thumb range set by typing the number; a one-time code typed into
// its first box; a phone mask; a beforeinput-driven editor; a press-and-hold.
// `passed` reads each widget's own state (window.W), never the tool's claim.
const call = (name, args) => ({ name, args });
const STEPS = [
  call('select_option', { target: 'Plan', value: 'Business' }),
  call('select_option', { target: 'City', value: 'Lisbon' }),
  call('select_option', { target: 'Country', value: 'Norway' }),
  call('type', { target: 'Brightness', text: '70' }),
  call('batch', { actions: [
    { action: 'type', target: 'Minimum', text: '400' },
    { action: 'type', target: 'Maximum', text: '650' },
  ] }),
  call('type', { target: 'Please enter OTP character 1', text: '482913' }),
  call('type', { target: 'Phone', text: '5551234567' }),
  call('type', { target: 'Notes editor', text: 'Shipped on Friday' }),
  call('click', { target: 'Hold to confirm', hold: 800 }),
];
const ANSWER = 'Done: Business plan, Lisbon, Norway, brightness 70, budget 400–650, code 482913, phone set, note written, confirmed.';
export default {
  name: 'widgets-flow',
  fixture: 'test/fixtures/widgets.html',
  prompt: 'On the widget gallery: Business plan, city Lisbon, country Norway, brightness 70, budget 400 to 650, code 482913, phone 5551234567, note "Shipped on Friday", then hold to confirm.',
  window: [1300, 900],
  timeout: 120000,
  ready: '() => !!window.W && !!window.__tuff',
  reply(ctx, k) {
    const step = STEPS[k];
    if (step) return { calls: [step] };
    return { content: /reply with only: OK/.test(ctx.last) && k > STEPS.length ? 'OK' : ANSWER };
  },
  verify: '() => ({ plan: W.plan.value, city: W.city.value, country: W.country.value, brightness: W.brightness.value, budget: W.budget.value, otp: W.otp.code, phone: W.phone.value, notes: W.notes.text, hold: W.disc.hold })',
  passed: (v) => !!v && v.plan === 'Business' && v.city === 'Lisbon' && v.country === 'Norway' && v.brightness === 70
    && v.budget?.[0] === 400 && v.budget?.[1] === 650 && v.otp === '482913' && v.phone === '(555) 123-4567'
    && /Shipped on Friday/.test(v.notes || '') && v.hold === 1,
};
