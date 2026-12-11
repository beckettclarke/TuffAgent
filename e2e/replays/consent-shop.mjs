// Replay script for scripts/bench-replay.mjs: a shop page whose cookie banner
// (a OneTrust stand-in, e2e/fixtures/consent-shop.html) mounts just after load
// over the page. A build that clears banners itself hands the model a clean
// first view with one line saying what it did ("Cookie banner (OneTrust)
// dismissed: clicked “Reject All”."), and the task takes two replies. A build
// that does not shows the banner, and the script spends a round rejecting it,
// as a model would. Either way the page must end with the choice "reject" and
// the parka in the cart.
const call = (name, args) => ({ name, args });
const NOTE = /Cookie banner \(OneTrust\) dismissed: clicked “Reject All”\./;
let notes = [];
export default {
  name: 'consent-shop',
  fixture: 'e2e/fixtures/consent-shop.html',
  prompt: 'Add the Alpine parka to my cart and tell me the cart total.',
  window: [1300, 900],
  timeout: 60000,
  // The banner is up before the run starts, as it is when a user opens the panel on a page.
  ready: '() => !!document.getElementById("onetrust-banner-sdk")',
  reply(ctx, k) {
    if (k === 0) {
      notes = [];
      // What the first view said about the banner, for the report below.
      notes.push(NOTE.test(ctx.text) ? 'initial view: banner dismissed by the engine, note shown' : 'initial view: banner left to the model');
      if (NOTE.test(ctx.text) && /We use cookies to enhance/.test(ctx.text)) throw new Error('the banner was dismissed but its text is still in the first view');
    }
    if (/total \$\d+/.test(ctx.last)) {
      console.log(`  consent-shop: ${notes.join('; ')}`);
      return { content: 'Added the Alpine parka; the cart total is $189.' };
    }
    if (/We use cookies to enhance/.test(ctx.last) && !/Clicked [^\n]*"Reject All"/.test(ctx.last)) return { calls: [call('click', { ref: ctx.ref('Reject All', 'button') })] };
    return { calls: [call('click', { ref: ctx.ref('Add Alpine parka to cart', 'button') })] };
  },
  verify: '() => window.__evalState',
  passed: (v) => !!v && v.consent === 'reject' && v.blocked === 0 && v.cart.length === 1 && v.cart[0].name === 'Alpine parka',
};
