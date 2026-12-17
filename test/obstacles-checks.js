// Checks for what sits between the agent and the page (content.js + obstacles.js)
// against obstacles.html: honest reports when a click or a typed text cannot reach
// its target, and consent banners found, chosen and cleared. Serve the repo, open
// /test/obstacles.html and run `await runObstacleChecks()`; it returns one row per
// check. The page functions run in the page itself, and clicks are the synthetic
// ones Firefox uses; scripts/bench-replay.mjs --scenario consent-shop drives the
// same thing through the real panel with real presses.
// only: run just the checks whose name contains it (while working on one).
window.runObstacleChecks = async (only = '') => {
  const T = window.__tuff, OB = window.TuffObstacles;
  const out = [];
  const stage = document.getElementById('stage');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const fail = (detail) => ({ pass: false, detail: typeof detail === 'string' ? detail : JSON.stringify(detail, null, 1) });
  const has = (s, ...parts) => {
    const miss = parts.filter((p) => (p instanceof RegExp ? !p.test(s) : !String(s).includes(p)));
    return miss.length ? fail(`missing ${miss.map(String).join(' | ')} in:\n${String(s).slice(0, 1200)}`) : true;
  };
  const check = async (name, fn) => {
    if (only && !name.includes(only)) return;
    stage.innerHTML = ''; window.choice = null; scrollTo(0, 0);
    try {
      const r = await fn();
      out.push({ name, pass: r === true || r?.pass === true, detail: r === true ? '' : r?.detail ?? String(r) });
    } catch (e) { out.push({ name, pass: false, detail: 'threw: ' + (e?.stack || e) }); }
    stage.innerHTML = '';
  };
  // Put an obstacle on the page; on: { selector: handler } for its buttons.
  const mount = (html, on = {}) => {
    const box = document.createElement('div');
    box.innerHTML = html;
    stage.appendChild(box);
    for (const [sel, fn] of Object.entries(on)) for (const el of box.querySelectorAll(sel)) el.addEventListener('click', (e) => { e.preventDefault(); fn(box, el); });
    return box;
  };
  // What a platform does on a choice: note it and take its UI down.
  const choose = (what) => (box) => { window.choice = what; box.remove(); };
  // What the panel does with a banner (tools.js clearConsent), on the page's own click.
  async function engine(policy = 'reject', opt = {}) {
    const first = await T.opening({ policy, maxChars: 3000, wait: false, ...opt });
    const c = first.consent;
    if (!c) return { found: false, first, clicked: [] };
    const clicked = [];
    let step = c, done = false;
    if (c.pick) {
      for (let i = 0; i < 4 && step?.ref; i++) {
        await T.click({ ref: step.ref });
        clicked.push(step.label);
        if (step.pick === 'close2') break;
        const n = await T.consentNext({ id: c.id, after: step.pick });
        if (n.gone) { done = true; break; }
        step = n.stuck ? null : n;
      }
    }
    return { found: true, c, clicked, done, first };
  }
  const cleared = (r, id, label, want) => (r.found && r.done && r.c.id === id && r.clicked.join('>') === label && window.choice === want) || fail({ c: r.c, clicked: r.clicked, done: r.done, choice: window.choice });
  const untouched = (r) => (!r.found && window.choice == null && typeof r.first.snapshot === 'string') || fail({ c: r.c, clicked: r.clicked, choice: window.choice });
  const left = (r, id) => (r.found && r.c.id === id && r.c.left === true && !r.clicked.length && window.choice == null && typeof r.first.snapshot === 'string') || fail({ c: r.c, clicked: r.clicked, choice: window.choice });

  // ── Part 1: a covered target is reported, not clicked through ──
  const NEWSLETTER = `<div class="veil" id="nlVeil"></div>
    <div class="modal-box" id="nl" role="dialog" aria-modal="true" aria-label="Join our newsletter">
      <button id="nlX" aria-label="Close">×</button><h3>Join our newsletter</h3><p>10% off your first order.</p>
      <input id="nlEmail" type="email" placeholder="Email address"> <button id="nlGo">Subscribe</button> <button id="nlNo">No thanks</button></div>`;
  const nlHandlers = { '#nlX': (b) => b.remove(), '#nlNo': (b) => b.remove() };

  await check('covered: a modal over the target is named with its close button, and nothing is clicked', async () => {
    mount(NEWSLETTER, nlHandlers);
    const before = clicks.buy;
    const p = await T.point({ target: 'Add to cart' });
    if (!p.covered || !p.block) return fail(p);
    const err = await T.click({ target: 'Add to cart' }).then(() => null, (e) => e.message);
    if (clicks.buy !== before) return fail('the button under the modal was clicked');
    return has(err || '', /\[e\d+\] button "Add to cart" is covered by \[e\d+\] dialog "Join our newsletter"/, 'so nothing was clicked', /Close it first with \[e\d+\] button "Close"/, 'then try again');
  });
  await check('covered: the ref in the report closes the modal, and the click then lands', async () => {
    mount(NEWSLETTER, nlHandlers);
    const before = clicks.buy;
    const err = await T.click({ target: 'Add to cart' }).then(() => '', (e) => e.message);
    const ref = /Close it first with \[(e\d+)\]/.exec(err)?.[1];
    if (!ref) return fail(err);
    await T.click({ ref });
    const r = await T.click({ target: 'Add to cart' });
    return (clicks.buy === before + 1 && !/covered/.test(r)) || fail(r);
  });
  await check('covered: a bare backdrop is reported as the dialog it belongs to, with the button that turns it down', async () => {
    mount(`<div class="veil"></div><div class="modal-box" id="promo"><h3>Get the app</h3><p>Shop faster in our app.</p><button id="getApp">Get the app</button> <button id="notNow">Not now</button></div>`, { '#notNow': (b) => b.remove() });
    const err = await T.click({ target: 'Next page' }).then(() => '', (e) => e.message);
    return has(err, 'is covered by', 'Get the app', /Turn it down first with \[e\d+\] button "Not now"/, 'nothing was clicked');
  });
  await check('covered: a native modal dialog says Escape closes it', async () => {
    const box = mount('<dialog id="dlg"><p>Session expiring soon.</p><button id="stay">Stay signed in</button></dialog>');
    box.querySelector('#dlg').showModal();
    const err = await T.click({ target: 'Add to cart' }).then(() => '', (e) => e.message);
    box.querySelector('#dlg').close();
    return has(err, 'is covered by', 'It has no close button', /\[e\d+\] button "Stay signed in"/, 'Key Escape may close it', 'force:true');
  });
  await check('covered: an overlay that is fading out is waited for, then the click lands normally', async () => {
    const box = mount('<div class="veil fade" id="fading"><p style="color:#fff">Saving…</p></div>');
    setTimeout(() => box.querySelector('#fading').classList.add('gone'), 120);
    setTimeout(() => box.remove(), 420);
    const before = clicks.next;
    const r = await T.click({ target: 'Next page' });
    return (clicks.next === before + 1 && !/covered/.test(r)) || fail(r);
  });
  await check('covered: force:true clicks the element itself and says so', async () => {
    mount(NEWSLETTER, nlHandlers);
    const before = clicks.buy;
    const r = await T.click({ target: 'Add to cart', force: true });
    return clicks.buy === before + 1 ? has(r, 'warning: covered by', 'dialog "Join our newsletter"', 'closes it', 'sent the click to the element itself') : fail(r);
  });
  await check('covered: a bar over part of the page does not block; the click goes through with the bar and its close button named', async () => {
    mount('<div class="bar-bottom" id="promoBar">Free shipping this week. <button id="barX" aria-label="Close">×</button></div>');
    const before = clicks.footer;
    const p = await T.point({ target: 'Footer help' });
    if (!p.covered || p.block) return fail(p);
    const r = await T.click({ target: 'Footer help' });
    return clicks.footer === before + 1 ? has(r, /warning: covered by \[e\d+\] div "Free shipping this week/, /\[e\d+\] button "Close" closes it/, 'sent the click to the element itself') : fail(r);
  });
  await check('covered: an empty see-through layer (a click-catcher) does not block', async () => {
    mount('<div style="position:fixed; inset:0; z-index:50"></div>');
    const p = await T.point({ target: 'Add to cart' });
    return (p.covered && !p.block) || fail(p);
  });
  await check('covered: the sticky header over a target does not block', async () => {
    const box = mount('<div style="position:sticky; top:0; height:60px; background:#eee; z-index:4" id="stickyBar">Sticky filters</div>');
    document.querySelector('main').prepend(box);
    const b = $('#go'), r0 = b.getBoundingClientRect();
    b.style.cssText = 'position:fixed; top:8px; left:300px; z-index:1';
    const p = await T.point({ selector: '#go' });
    b.style.cssText = '';
    box.remove();
    return (p.block === '' && r0.width > 0) || fail(p);
  });
  await check('covered: a frame from another site on top says its buttons have no refs', async () => {
    mount('<div id="sp_message_container_9"><iframe id="sp_message_iframe_9" sandbox srcdoc="<button>Reject</button>" title="Privacy"></iframe></div>');
    await sleep(60);
    // Aim under the frame itself (the container around it is a backdrop).
    $('#buy').style.cssText = 'position:fixed; left:30%; top:35%; z-index:1';
    const p = await T.point({ target: 'Add to cart' });
    $('#buy').style.cssText = '';
    return has(p.block || JSON.stringify(p), 'is covered by', 'frame from another site', 'screenshot');
  });
  await check('covered: a popup-style dialog that Escape does not close is reported with its close button', async () => {
    mount('<div class="modal-full promo-popup" id="pp"><div class="inner"><h3>Summer sale</h3><button id="ppShop">Shop now</button> <button class="close" id="ppX" aria-label="Close dialog">✕</button></div></div>');
    const err = await T.click({ target: 'Add to cart' }).then(() => '', (e) => e.message);
    return has(err, 'covers it and Escape did not close it', 'Nothing was clicked', /Close it first with \[e\d+\] button "Close dialog"/);
  });

  await check('type: a field under a modal is not typed into, and the modal\'s own field is left alone', async () => {
    const box = mount(NEWSLETTER, nlHandlers);
    box.querySelector('#nlEmail').focus();
    const err = await T.type({ target: 'Gift note', text: 'Happy birthday' }).then(() => '', (e) => e.message);
    if ($('#note').value || box.querySelector('#nlEmail').value) return fail(`typed anyway: note="${$('#note').value}" email="${box.querySelector('#nlEmail').value}"`);
    return has(err, /textbox "Gift note" is covered by \[e\d+\] dialog "Join our newsletter"/, 'so nothing was typed', /Close it first with \[e\d+\] button "Close"/);
  });
  await check('type: once the dialog is closing, the text goes in', async () => {
    const box = mount(`<div class="veil fade" id="v2"></div><div class="modal-box fade" id="m2" role="dialog" aria-modal="true" aria-label="Saved"><p>Saved.</p></div>`);
    setTimeout(() => { for (const e of box.children) e.classList.add('gone'); }, 100);
    setTimeout(() => box.remove(), 400);
    const r = await T.type({ target: 'Gift note', text: 'Thanks!' });
    const v = $('#note').value;
    $('#note').value = '';
    return v === 'Thanks!' || fail(r);
  });
  await check('type: a field that cannot take the focus is an error before anything is typed', async () => {
    $('#q').focus();
    const err = await T.type({ selector: '#locked', text: 'abc' }).then(() => '', (e) => e.message);
    const v = [$('#locked').value, $('#q').value].join('|');
    $('#q').blur();
    // A disabled field is refused by name before focus is tried (widgets' isDisabled check).
    return v === '|' ? has(err, /is disabled|could not take the focus/, /nothing was typed/i) : fail(`typed "${v}"; ${err}`);
  });
  await check('type: a native modal dialog over the page (inert behind it) is reported the same way', async () => {
    const box = mount('<dialog id="dlg2" aria-label="Sign in again"><input id="pw" type="password" placeholder="Password"><button id="dlgX">Cancel</button></dialog>');
    box.querySelector('#dlg2').showModal();
    const err = await T.type({ target: 'Gift note', text: 'x' }).then(() => '', (e) => e.message);
    const leaked = box.querySelector('#pw').value;
    box.querySelector('#dlg2').close();
    return !leaked && !$('#note').value ? has(err, 'is covered by', 'Sign in again', 'nothing was typed', /button "Cancel"/, 'or key Escape') : fail(`leaked "${leaked}"; ${err}`);
  });

  await check('landing: a press that goes to another element is reported with that element', async () => {
    const box = mount('<div id="tip" style="position:fixed; left:0; top:0; width:10px; height:10px"><button id="sub">Subscribe</button></div>');
    await T.point({ target: 'Next page', arm: true });
    // What a real press at that point would do had the tooltip come up under the mouse.
    box.querySelector('#sub').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    const r = T.changes();
    return has(r, /^ — but the click landed on \[e\d+\] button "Subscribe"/, 'instead', 'took the click');
  });
  await check('landing: a press on the target, or inside it, reports nothing', async () => {
    await T.point({ target: 'Next page', arm: true });
    $('#next').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const a = T.changes();
    await T.point({ target: 'Next page', arm: true });
    const b = T.changes(); // no press seen (the page navigated, or the event was swallowed): no verdict
    return (a === '' && b === '') || fail(JSON.stringify([a, b]));
  });
  await check('landing: a target that was re-rendered under the mouse is not called a miss', async () => {
    const box = mount('<button id="rr">Reload list</button>');
    await T.point({ selector: '#rr', arm: true });
    box.innerHTML = '<button id="rr">Reload list</button>';
    box.querySelector('#rr').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const r = T.changes();
    return !/landed on/.test(r) || fail(r);
  });

  // ── Part 2: consent platforms, as their own DOM ──
  const OT_BANNER = (reject) => `<div id="onetrust-consent-sdk"><div id="onetrust-banner-sdk" class="otFlat bottom" role="region" aria-label="Cookie banner">
      <div id="onetrust-policy"><p id="onetrust-policy-text">We use cookies to enhance site navigation, analyze site usage, and assist in our marketing efforts. <a href="#policy">Cookie Policy</a></p></div>
      <div id="onetrust-button-group"><button id="onetrust-pc-btn-handler">Cookies Settings</button>${reject ? '<button id="onetrust-reject-all-handler">Reject All</button>' : ''}<button id="onetrust-accept-btn-handler">Accept All Cookies</button></div></div></div>`;
  const OT_PC = (refuse, on) => `<div class="onetrust-pc-dark-filter"></div><div id="onetrust-pc-sdk" role="dialog" aria-modal="true" aria-label="Privacy Preference Center">
      <button id="close-pc-btn-handler" class="ot-close-icon" aria-label="Close"></button><h2 id="ot-pc-title">Privacy Preference Center</h2>
      <div><span>Strictly Necessary Cookies</span> <b>Always Active</b></div>
      <div><label>Performance Cookies <input type="checkbox" class="category-switch-handler" ${on ? 'checked' : ''}></label></div>
      <div><label>Targeting Cookies <input type="checkbox" class="category-switch-handler" ${on ? 'checked' : ''}></label></div>
      <div class="ot-pc-footer"><button id="accept-recommended-btn-handler">Allow All</button>${refuse ? '<button class="ot-pc-refuse-all-handler">Reject All</button>' : ''}<button class="save-preference-btn-handler onetrust-close-btn-handler">Confirm My Choices</button></div></div>`;
  const otHandlers = (pc) => ({
    '#onetrust-reject-all-handler': choose('onetrust:reject'), '#onetrust-accept-btn-handler': choose('onetrust:accept'),
    '#onetrust-pc-btn-handler': (box) => { box.querySelector('#onetrust-banner-sdk').style.display = 'none'; setTimeout(() => mount(pc, {
      '.ot-pc-refuse-all-handler': (b) => { window.choice = 'onetrust:refuse-all'; b.remove(); box.remove(); },
      '.save-preference-btn-handler': (b) => { window.choice = 'onetrust:save:' + b.querySelectorAll('.category-switch-handler:checked').length; b.remove(); box.remove(); },
      '#close-pc-btn-handler': (b) => { b.remove(); box.querySelector('#onetrust-banner-sdk').style.display = ''; },
      '#accept-recommended-btn-handler': (b) => { window.choice = 'onetrust:allow-all'; b.remove(); box.remove(); },
    }), 150); },
  });

  await check('OneTrust: Reject All on the banner', async () => {
    mount(OT_BANNER(true), otHandlers(OT_PC(true, false)));
    return cleared(await engine(), 'onetrust', 'Reject All', 'onetrust:reject');
  });
  await check('OneTrust: no reject on the banner → Cookies Settings → Reject All', async () => {
    mount(OT_BANNER(false), otHandlers(OT_PC(true, true)));
    return cleared(await engine(), 'onetrust', 'Cookies Settings>Reject All', 'onetrust:refuse-all');
  });
  await check('OneTrust: settings with every switch off → Confirm My Choices is the refusal', async () => {
    mount(OT_BANNER(false), otHandlers(OT_PC(false, false)));
    return cleared(await engine(), 'onetrust', 'Cookies Settings>Confirm My Choices', 'onetrust:save:0');
  });
  await check('OneTrust: settings with switches on and no Reject All are closed again and the banner is left, never accepted', async () => {
    mount(OT_BANNER(false), otHandlers(OT_PC(false, true)));
    const r = await engine();
    return (r.found && !r.done && window.choice == null && r.clicked.length === 2 && r.clicked[0] === 'Cookies Settings' && !!$('#onetrust-banner-sdk')?.getClientRects().length) || fail({ clicked: r.clicked, choice: window.choice });
  });
  await check('OneTrust: with the setting on Accept, Accept All Cookies is clicked', async () => {
    mount(OT_BANNER(true), otHandlers(OT_PC(true, false)));
    return cleared(await engine('accept'), 'onetrust', 'Accept All Cookies', 'onetrust:accept');
  });
  await check('OneTrust: the preference centre opened on purpose (no banner) is left alone', async () => {
    mount(OT_PC(true, true), {});
    return untouched(await engine());
  });
  await check('OneTrust: a banner that mounts late is waited for, because its SDK container is already there', async () => {
    const shell = mount('<div id="onetrust-consent-sdk"></div>');
    setTimeout(() => { shell.remove(); mount(OT_BANNER(true), otHandlers(OT_PC(true, false))); }, 220);
    const r = await engine('reject', { youngMs: Infinity });
    return r.first.watched > 0 ? cleared(r, 'onetrust', 'Reject All', 'onetrust:reject') : fail(r.first);
  });
  await check('late banners: no wait when the choice was already made (the platform\'s cookie is set)', async () => {
    mount('<div id="onetrust-consent-sdk"></div>');
    document.cookie = 'OptanonAlertBoxClosed=2026-01-01; path=/';
    const t0 = performance.now();
    const r = await engine('reject', { youngMs: Infinity });
    const ms = performance.now() - t0;
    document.cookie = 'OptanonAlertBoxClosed=; path=/; max-age=0';
    return (!r.found && r.first.watched === 0 && ms < 300) || fail({ watched: r.first.watched, ms });
  });
  await check('late banners: no wait on a page that loaded long ago, or when the panel says not to', async () => {
    mount('<div id="onetrust-consent-sdk"></div>');
    const a = await T.opening({ policy: 'reject', wait: false, youngMs: 0 });
    const b = await T.opening({ policy: 'reject', wait: false, youngMs: Infinity, watch: false });
    const c = await T.opening({ policy: 'reject', wait: false, youngMs: Infinity });
    return (a.watched === 0 && b.watched === 0 && c.watched >= 400 && c.watched < 1500 && !c.consent) || fail([a.watched, b.watched, c.watched]);
  });

  const COOKIEBOT = (decline, checked) => `<div id="CybotCookiebotDialogBodyUnderlay"></div><div id="CybotCookiebotDialog" role="dialog" aria-modal="true" aria-labelledby="CybotCookiebotDialogBodyContentTitle">
      <h2 id="CybotCookiebotDialogBodyContentTitle">This website uses cookies</h2><div id="CybotCookiebotDialogBodyContentText">We use cookies to personalise content and ads, to provide social media features and to analyse our traffic.</div>
      <div><label><input type="checkbox" class="CybotCookiebotDialogBodyLevelButton" checked disabled> Necessary</label> <label><input type="checkbox" class="CybotCookiebotDialogBodyLevelButton" ${checked ? 'checked' : ''}> Statistics</label> <label><input type="checkbox" class="CybotCookiebotDialogBodyLevelButton" ${checked ? 'checked' : ''}> Marketing</label></div>
      <div id="CybotCookiebotDialogFooter">${decline ? '<button id="CybotCookiebotDialogBodyButtonDecline">Deny</button>' : ''}<button id="CybotCookiebotDialogBodyLevelButtonLevelOptinAllowallSelection">Allow selection</button><button id="CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll">Allow all</button></div></div>`;
  const cbHandlers = { '#CybotCookiebotDialogBodyButtonDecline': choose('cookiebot:deny'), '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll': choose('cookiebot:all'),
    '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowallSelection': (b) => { window.choice = 'cookiebot:selection:' + b.querySelectorAll('input:checked:not(:disabled)').length; b.remove(); } };
  await check('Cookiebot: Deny', async () => { mount(COOKIEBOT(true, false), cbHandlers); return cleared(await engine(), 'cookiebot', 'Deny', 'cookiebot:deny'); });
  await check('Cookiebot: no Deny, nothing ticked → Allow selection keeps only the necessary', async () => { mount(COOKIEBOT(false, false), cbHandlers); return cleared(await engine(), 'cookiebot', 'Allow selection', 'cookiebot:selection:0'); });
  await check('Cookiebot: no Deny and boxes ticked → left, with what it offers', async () => {
    mount(COOKIEBOT(false, true), cbHandlers);
    const r = await engine();
    return left(r, 'cookiebot') === true ? has(JSON.stringify(r.c.offers), 'Allow all', 'Allow selection') : left(r, 'cookiebot');
  });
  await check('Cookiebot: its dialog reopened after a choice was made (cookie set) is a settings visit, left alone', async () => {
    document.cookie = 'CookieConsent={stamp:%27x%27}; path=/';
    mount(COOKIEBOT(true, true), cbHandlers);
    const r = await engine();
    document.cookie = 'CookieConsent=; path=/; max-age=0';
    return untouched(r);
  });

  const DIDOMI = (disagree) => `<div id="didomi-host"><div id="didomi-popup" class="didomi-popup-backdrop"><div class="didomi-popup-container didomi-popup-notice">
      <span class="didomi-continue-without-agreeing" role="button" tabindex="0">Continuer sans accepter →</span>
      <h2>Avec votre accord, nous et nos partenaires utilisons des cookies</h2><p>Nous utilisons des cookies ou technologies similaires pour stocker et/ou accéder à des informations sur un appareil.</p>
      <div id="buttons"><button id="didomi-notice-learn-more-button">En savoir plus</button>${disagree}<button id="didomi-notice-agree-button">Accepter &amp; Fermer</button></div></div></div></div>`;
  const ddHandlers = { '.didomi-continue-without-agreeing': choose('didomi:continue-without'), '#didomi-notice-disagree-button': choose('didomi:disagree'), '#didomi-notice-agree-button': choose('didomi:agree') };
  await check('Didomi (French): the disagree button', async () => {
    mount(DIDOMI('<button id="didomi-notice-disagree-button">Refuser</button>'), ddHandlers);
    return cleared(await engine(), 'didomi', 'Refuser', 'didomi:disagree');
  });
  await check('Didomi: "Continuer sans accepter" when there is no disagree button', async () => {
    mount(DIDOMI(''), ddHandlers);
    return cleared(await engine(), 'didomi', 'Continuer sans accepter →', 'didomi:continue-without');
  });
  await check('Didomi: a consent-or-pay wall (refusing costs a subscription) is never clicked', async () => {
    const box = mount(DIDOMI('<button id="didomi-notice-disagree-button">Refuser et s\'abonner pour 2,99 €</button>'), ddHandlers);
    box.querySelector('.didomi-continue-without-agreeing').remove();
    const r = await engine();
    return (r.found && r.c.left === true && r.c.pay === true && !r.clicked.length && window.choice == null && !r.c.offers.some((o) => o.kind === 'reject')) || fail(r.c);
  });

  const QC = (first) => `<div id="qc-cmp2-container" class="qc-cmp2-container"><div class="qc-cmp2-main"><div id="qc-cmp2-ui" role="dialog" aria-label="We value your privacy" aria-modal="true">
      <div class="qc-cmp2-summary-section"><h2>We value your privacy</h2><p>We and our partners store and/or access information on a device, such as cookies and process personal data.</p></div>
      <div class="qc-cmp2-footer"><div class="qc-cmp2-summary-buttons">${first}</div></div></div></div></div>`;
  await check('InMobi Choice: DISAGREE, found by its label where the id is missing', async () => {
    mount(QC('<button mode="secondary" size="large"><span>MORE OPTIONS</span></button><button mode="secondary" size="large"><span>DISAGREE</span></button><button mode="primary" size="large"><span>AGREE</span></button>'),
      { 'button:nth-of-type(2)': choose('inmobi:disagree'), 'button[mode="primary"]': choose('inmobi:agree') });
    return cleared(await engine(), 'inmobi', 'DISAGREE', 'inmobi:disagree');
  });
  await check('InMobi Choice: MORE OPTIONS → REJECT ALL → SAVE & EXIT, in one container', async () => {
    mount(QC('<button mode="secondary" size="large" id="more"><span>MORE OPTIONS</span></button><button mode="primary" size="large"><span>AGREE</span></button>'), {
      '#more': (box) => {
        box.querySelector('.qc-cmp2-summary-section').innerHTML = '<div class="qc-cmp2-consent-info"><h2>We value your privacy</h2><p>Purposes</p></div>';
        box.querySelector('.qc-cmp2-footer').innerHTML = '<div class="qc-cmp2-buttons-desktop"><button mode="secondary" id="rej"><span>REJECT ALL</span></button><button mode="secondary" id="acc"><span>ACCEPT ALL</span></button><button mode="primary" id="sav"><span>SAVE &amp; EXIT</span></button></div>';
        box.querySelector('#rej').onclick = () => { window.rejected = true; };
        box.querySelector('#sav').onclick = () => { window.choice = 'inmobi:save:' + (window.rejected ? 'rejected' : 'default'); box.remove(); };
        box.querySelector('#acc').onclick = () => { window.choice = 'inmobi:accept-all'; box.remove(); };
      },
      'button[mode="primary"]': choose('inmobi:agree'),
    });
    window.rejected = false;
    return cleared(await engine(), 'inmobi', 'MORE OPTIONS>REJECT ALL>SAVE & EXIT', 'inmobi:save:rejected');
  });

  await check('TrustArc: the required-only button', async () => {
    mount(`<div id="consent_blackbar"><div id="truste-consent-track"><div id="truste-consent-content"><div id="truste-consent-text">We use cookies and similar technologies to give you a better experience.</div>
      <div id="truste-consent-buttons"><button id="truste-show-consent">Manage Preferences</button><button id="truste-consent-required">Required Only</button><button id="truste-consent-button">Accept All</button></div></div></div></div>`,
    { '#truste-consent-required': choose('trustarc:required'), '#truste-consent-button': choose('trustarc:accept'), '#truste-show-consent': choose('trustarc:manage') });
    return cleared(await engine(), 'trustarc', 'Required Only', 'trustarc:required');
  });
  await check('TrustArc: Manage Preferences opens the settings iframe and reports it for the panel to scan', async () => {
    mount(`<div id="truste-consent-track"><div id="truste-consent-content"><div id="truste-consent-text">We use cookies to give you a better experience.</div>
      <div id="truste-consent-buttons"><button id="truste-show-consent">Manage Preferences</button><button id="truste-consent-button">Accept All</button></div></div></div>`,
    {
      '#truste-consent-button': choose('trustarc:accept'),
      '#truste-show-consent': (box) => {
        window.choice = 'trustarc:manage';
        box.insertAdjacentHTML('beforeend', '<div class="truste_box_overlay" style="position:fixed;inset:0;z-index:2147483645"><iframe class="truste_popframe" sandbox srcdoc="<div class=pdynamicbutton><a class=required tabindex=0>Required Only</a></div>" title="TrustArc Cookie Consent Manager" style="position:fixed;left:10%;top:10%;width:80%;height:70%;border:0;background:#fff"></iframe></div>');
      },
    });
    const first = await T.opening({ policy: 'reject', maxChars: 3000, wait: false });
    if (first.consent?.id !== 'trustarc' || first.consent?.pick !== 'manage') return fail(first.consent);
    await T.click({ ref: first.consent.ref });
    const next = await T.consentNext({ id: 'trustarc', after: 'manage' });
    return (window.choice === 'trustarc:manage' && /^\[e\d+\] iframe "TrustArc Cookie Consent Manager"$/.test(next.frame || '') && /^e\d+$/.test(next.frameRef || '')) || fail(next);
  });
  await check('TrustArc, inside its settings frame: Submit Preferences when optional toggles are off; Close (close2) when toggles are on', async () => {
    mount(`<div class="modal-box"><a class="close" tabindex="0" aria-label="Close">×</a><p>Manage your cookie preferences.</p>
      <label><input type="checkbox" checked disabled> Required cookies</label>
      <label><input type="checkbox" id="taOpt"> Functional cookies</label>
      <div class="pdynamicbutton"><a class="submit" tabindex="0">Submit Preferences</a><a class="call" tabindex="0">Accept All</a></div></div>`);
    const offScan = await T.consentScan({ policy: 'reject', watch: false, framed: true, layer2: true });
    if (offScan?.id !== 'trustarcframe' || offScan?.pick !== 'save' || offScan?.label !== 'Submit Preferences') return fail({ offScan });
    $('#taOpt').checked = true;
    const onScan = await T.consentScan({ policy: 'reject', watch: false, framed: true, layer2: true });
    return (onScan?.id === 'trustarcframe' && onScan?.pick === 'close2') || fail({ onScan });
  });

  const shadowBanner = (hostId, inner, on) => {
    const box = mount(`<div id="${hostId}" style="position:fixed; inset:0; z-index:2147483000"></div>`);
    const root = box.firstElementChild.attachShadow({ mode: 'open' });
    root.innerHTML = inner;
    for (const [sel, what] of Object.entries(on)) root.querySelector(sel).addEventListener('click', () => { window.choice = what; box.remove(); });
    return box;
  };
  await check('Usercentrics v2: Deny inside its open shadow root', async () => {
    shadowBanner('usercentrics-root', `<div data-testid="uc-app-container"><div data-testid="uc-default-wall" role="dialog" style="position:fixed;left:20%;top:30%;width:60%;background:#fff;padding:16px">
      <div data-testid="uc-message-container">We use cookies and other technologies on our website. Some are essential, others help us improve this website.</div>
      <button data-testid="uc-more-button">More Information</button><button data-testid="uc-deny-all-button">Deny</button><button data-testid="uc-accept-all-button">Accept All</button></div></div>`,
    { '[data-testid="uc-deny-all-button"]': 'uc:deny', '[data-testid="uc-accept-all-button"]': 'uc:accept' });
    return cleared(await engine(), 'usercentrics', 'Deny', 'uc:deny');
  });
  await check('Usercentrics v3: the deny action inside #usercentrics-cmp-ui', async () => {
    shadowBanner('usercentrics-cmp-ui', `<div id="main-view" style="position:fixed;left:0;right:0;bottom:0;background:#fff;padding:16px"><p id="uc-privacy-description">Wir verwenden Cookies und ähnliche Technologien.</p>
      <div class="buttons"><div class="buttons-row"><button data-action="consent" data-action-type="more" class="more uc-more-button">Einstellungen</button><button data-action="consent" data-action-type="deny" class="deny uc-deny-button">Alles ablehnen</button><button data-action="consent" data-action-type="accept" class="accept uc-accept-button">Alles akzeptieren</button></div></div></div>`,
    { '[data-action-type="deny"]': 'uc3:deny', '[data-action-type="accept"]': 'uc3:accept' });
    return cleared(await engine(), 'usercentrics', 'Alles ablehnen', 'uc3:deny');
  });

  const simple = (id, html, on, label, want) => check(`${label}`, async () => { mount(html, on); return cleared(await engine(), id, want[0], want[1]); });
  await simple('osano', `<div class="osano-cm-window"><div class="osano-cm-window__dialog osano-cm-dialog osano-cm-dialog--type_bar" role="dialog" aria-label="Cookie Consent Banner">
      <button class="osano-cm-dialog__close osano-cm-close" aria-label="Close"></button><div class="osano-cm-content"><span class="osano-cm-message">This website uses cookies to improve your experience.</span></div>
      <div class="osano-cm-dialog__buttons"><button class="osano-cm-accept-all osano-cm-button osano-cm-button--type_acceptAll">Accept All</button><button class="osano-cm-denyAll osano-cm-button osano-cm-button--type_denyAll">Reject Non-Essential</button><button class="osano-cm-manage osano-cm-button osano-cm-button--type_manage">Manage Preferences</button></div></div></div>`,
  { '.osano-cm-denyAll': choose('osano:deny'), '.osano-cm-accept-all': choose('osano:accept') }, 'Osano: Reject Non-Essential', ['Reject Non-Essential', 'osano:deny']);
  await simple('cookieyes', `<div class="cky-overlay"></div><div class="cky-consent-container cky-box-bottom-left"><div class="cky-consent-bar"><div class="cky-notice"><p class="cky-title">We value your privacy</p>
      <div class="cky-notice-des"><p>We use cookies to enhance your browsing experience, serve personalised ads or content, and analyse our traffic.</p></div>
      <div class="cky-notice-btn-wrapper"><button class="cky-btn cky-btn-customize" data-cky-tag="settings-button">Customise</button><button class="cky-btn cky-btn-reject" data-cky-tag="reject-button">Reject All</button><button class="cky-btn cky-btn-accept" data-cky-tag="accept-button">Accept All</button></div></div></div></div>`,
  { '[data-cky-tag="reject-button"]': choose('cky:reject'), '[data-cky-tag="accept-button"]': choose('cky:accept') }, 'CookieYes: Reject All', ['Reject All', 'cky:reject']);
  await simple('complianz', `<div id="cmplz-cookiebanner-container"><div class="cmplz-cookiebanner cmplz-bottom optout cmplz-hidden"><button class="cmplz-btn cmplz-deny">Deny (hidden copy)</button></div>
      <div class="cmplz-cookiebanner cmplz-bottom optin cmplz-show" role="dialog" aria-label="Manage Cookie Consent"><div class="cmplz-header"><div class="cmplz-title">Manage Cookie Consent</div><div class="cmplz-close" tabindex="0" role="button" aria-label="Close dialog">×</div></div>
      <div class="cmplz-message">To provide the best experiences, we use technologies like cookies to store and/or access device information.</div>
      <div class="cmplz-buttons"><button class="cmplz-btn cmplz-accept">Accept</button><button class="cmplz-btn cmplz-deny">Deny</button><button class="cmplz-btn cmplz-view-preferences">View preferences</button></div></div></div>`,
  { '.cmplz-show .cmplz-deny': choose('cmplz:deny'), '.cmplz-show .cmplz-accept': choose('cmplz:accept') }, 'Complianz: Deny on the shown banner, not its hidden twin', ['Deny', 'cmplz:deny']);
  await simple('iubenda', `<div id="iubenda-cs-banner" class="iubenda-cs-default iubenda-cs-bottom iubenda-cs-visible" role="alertdialog" aria-labelledby="iubenda-cs-title"><div class="iubenda-cs-container"><div class="iubenda-cs-content">
      <div id="iubenda-cs-title">Informativa</div><div id="iubenda-cs-paragraph">Noi e terze parti selezionate utilizziamo cookie o tecnologie simili per finalità tecniche e, con il tuo consenso, anche per altre finalità.</div>
      <div class="iubenda-cs-opt-group"><button class="iubenda-cs-customize-btn">Scopri di più e personalizza</button><button class="iubenda-cs-reject-btn iubenda-cs-btn-primary">Rifiuta</button><button class="iubenda-cs-accept-btn iubenda-cs-btn-primary">Accetta</button></div></div></div></div>`,
  { '.iubenda-cs-reject-btn': choose('iub:reject'), '.iubenda-cs-accept-btn': choose('iub:accept') }, 'iubenda (Italian): Rifiuta', ['Rifiuta', 'iub:reject']);
  await simple('klaro', `<div id="klaro"><div class="klaro"><div class="cookie-notice" role="dialog" aria-labelledby="id-cookie-title"><div class="cn-body"><p><span>Hi! Could we please enable some additional services for analytics? You can always change or withdraw your consent later.</span></p>
      <div class="cn-ok"><a class="cm-link cn-learn-more" href="#">Let me choose</a><div class="cn-buttons"><button class="cm-btn cm-btn-danger cn-decline" type="button">I decline</button><button class="cm-btn cm-btn-success" type="button">That's ok</button></div></div></div></div></div></div>`,
  { '.cn-decline': choose('klaro:decline'), '.cm-btn-success': choose('klaro:ok') }, 'Klaro: I decline', ['I decline', 'klaro:decline']);
  await simple('cookieconsent', `<div class="cc-window cc-banner cc-type-opt-in cc-theme-block cc-bottom" role="dialog" aria-live="polite" aria-label="cookieconsent" aria-describedby="cookieconsent:desc">
      <span id="cookieconsent:desc" class="cc-message">This website uses cookies to ensure you get the best experience on our website. <a class="cc-link" href="#policy">Learn more</a></span>
      <div class="cc-compliance cc-highlight"><a role="button" tabindex="0" class="cc-btn cc-deny">Decline</a><a role="button" tabindex="0" class="cc-btn cc-allow">Allow cookies</a></div></div>`,
  { '.cc-deny': choose('cc:deny'), '.cc-allow': choose('cc:allow') }, 'Cookie Consent (open-source banner): Decline', ['Decline', 'cc:deny']);

  // What the panel finds when it scans inside that frame (frames.js runs the page runtime there).
  await simple('sourcepointframe', `<div class="message type-modal"><div class="message-component"><p>We and our partners store and access information on your device, such as cookies.</p></div>
      <div class="message-row"><button class="message-component message-button no-children focusable sp_choice_type_12" title="Options">Options</button><button class="message-component message-button no-children focusable sp_choice_type_11" title="Accept">Accept</button><button class="message-component message-button no-children focusable sp_choice_type_13" title="Reject all">Reject all</button></div></div>`,
  { '.sp_choice_type_13': choose('sp:reject'), '.sp_choice_type_11': choose('sp:accept') }, 'Sourcepoint, inside its frame: Reject all', ['Reject all', 'sp:reject']);
  await simple('trustarcframe', `<div class="modal-box"><p>Manage your cookie preferences.</p><div class="pdynamicbutton"><a class="required" tabindex="0">Required Only</a><a class="submit" tabindex="0">Submit Preferences</a><a class="call" tabindex="0">Accept All</a></div></div>`,
  { 'a.required': choose('trustarcframe:required'), 'a.call': choose('trustarcframe:accept') }, 'TrustArc, inside its settings frame: Required Only', ['Required Only', 'trustarcframe:required']);
  await check('Sourcepoint: a banner in a frame from another origin is found, reported as out of reach, and nothing is clicked', async () => {
    mount('<div id="sp_message_container_1234" class="sp_message_container"><iframe id="sp_message_iframe_1234" sandbox srcdoc="<button class=sp_choice_type_13>Reject all</button>" title="SP Consent Message"></iframe></div>');
    await sleep(60);
    const r = await engine();
    return (r.found && r.c.id === 'sourcepoint' && /^\[e\d+\] iframe "SP Consent Message"$/.test(r.c.frame) && !r.clicked.length && typeof r.first.snapshot === 'string') || fail(r.c);
  });

  // ── Banners of no known platform: the strict rule ──
  const BAR = (text, buttons, cls = 'bar-bottom') => `<div class="${cls}" id="cb"><span>${text}</span> ${buttons}</div>`;
  const barHandlers = { '[data-do]': (box, el) => { window.choice = el.dataset.do; box.remove(); } };
  const generic = (name, html, want, policy = 'reject') => check(name, async () => { mount(html, barHandlers); return cleared(await engine(policy), 'generic', want[0], want[1]); });
  await generic('generic (English): Decline on a bottom bar', BAR('We use cookies to improve your experience and for analytics.', '<button data-do="accept">Accept</button><button data-do="decline">Decline</button>'), ['Decline', 'decline']);
  await generic('generic (French, Canada): « Tout refuser » on a banner about témoins',
    BAR('Nous utilisons des témoins pour améliorer votre expérience et mesurer l\'audience. <a href="#policy">Politique relative aux témoins</a>', '<button data-do="params">Paramètres</button><button data-do="accept">Tout accepter</button><button data-do="reject">Tout refuser</button>'), ['Tout refuser', 'reject']);
  await generic('generic (German): „Nur notwendige Cookies" in a corner box',
    BAR('Wir verwenden Cookies, um unsere Website zu verbessern.', '<button data-do="all">Alle akzeptieren</button><button data-do="necessary">Nur notwendige Cookies</button>', 'box-corner'), ['Nur notwendige Cookies', 'necessary']);
  await generic('generic (Spanish): «Rechazar todo» in a modal with a backdrop',
    `<div class="veil"></div><div class="modal-box" id="cb" role="dialog" aria-modal="true"><p>Utilizamos cookies propias y de terceros para mejorar nuestros servicios.</p><button data-do="accept">Aceptar todo</button><button data-do="reject">Rechazar todo</button></div>`, ['Rechazar todo', 'reject']);
  await generic('generic: a top bar with a link styled as the button', BAR('This website uses cookies.', '<a class="btn" href="#" data-do="accept">Accept all cookies</a><a class="btn" href="#" data-do="reject">Reject all cookies</a>', 'bar-top'), ['Reject all cookies', 'reject']);
  await generic('generic: a notice with nothing to refuse ("Got it") is closed, since that grants nothing', BAR('This site uses cookies to offer you a better browsing experience.', '<button data-do="ack">Got it</button>'), ['Got it', 'ack']);
  await generic('generic: a banner that only has Accept and a close cross is closed, not accepted', BAR('We use cookies for analytics.', '<button data-do="accept">Accept</button><button data-do="x" aria-label="Close">×</button>'), ['×', 'x']);
  await generic('generic: with the setting on Accept, the accept button is clicked', BAR('We use cookies to improve your experience.', '<button data-do="accept">Accept all</button><button data-do="decline">Decline</button>'), ['Accept all', 'accept'], 'accept');
  await check('generic: a cross-origin cookie overlay iframe is detected on the main page', async () => {
    mount('<div class="modal-box" id="custom-cmp" role="dialog" aria-modal="true"><iframe id="cmp-frame" sandbox srcdoc="<p>We use cookies.</p><button>Reject all</button>" title="Cookie Preferences" style="width:360px;height:180px;border:0"></iframe></div>');
    await sleep(60);
    const r = await engine();
    return (r.found && r.c.id === 'generic' && /^\[e\d+\] iframe "Cookie Preferences"$/.test(r.c.frame) && /^e\d+$/.test(r.c.frameRef) && !r.clicked.length) || fail(r.c);
  });
  await check('generic: inside a cross-origin frame, a plain-flow cookie notice is recognised, and unrecognised buttons are listed', async () => {
    // Plain flow inside a frame (not fixed/dialog), tested via consentScan({ framed: true }).
    const main = document.querySelector('main'), parent = main.parentNode, next = main.nextSibling;
    main.remove();
    try {
      const box = mount('<div><p>We use cookies to improve your experience and for analytics.</p><button id="gfRej">Reject all</button><button id="gfAcc">Accept all</button></div>');
      const found = await T.consentScan({ policy: 'reject', watch: false, framed: true });
      box.remove();
      if (found?.id !== 'generic' || found?.pick !== 'reject' || found?.label !== 'Reject all') return fail({ found });
      // Now a notice with buttons whose labels are not recognised: left with their refs listed.
      const box2 = mount('<div><p>We use cookies to improve your experience and for analytics.</p><button id="gfCust1">Continue to site</button><button id="gfCust2">See partners</button></div>');
      const unrec = await T.consentScan({ policy: 'reject', watch: false, framed: true });
      box2.remove();
      return (unrec?.id === 'generic' && unrec?.left === true && unrec.offers?.some((o) => o.label === 'Continue to site' && /^e\d+$/.test(o.ref))) || fail({ unrec });
    } finally { parent.insertBefore(main, next); }
  });
  await check('generic: a banner in an open shadow root', async () => {
    const box = mount('<cookie-banner id="shb"></cookie-banner>');
    const root = box.firstElementChild.attachShadow({ mode: 'open' });
    root.innerHTML = '<div style="position:fixed;left:0;right:0;bottom:0;background:#eee;padding:14px">We use cookies and similar technologies. <button id="a">Accept all</button><button id="r">Reject all</button></div>';
    root.querySelector('#r').onclick = () => { window.choice = 'shadow:reject'; box.remove(); };
    return cleared(await engine(), 'generic', 'Reject all', 'shadow:reject');
  });
  await check('generic: a banner that only offers Accept is left, and the plan says what it has', async () => {
    mount(BAR('We use cookies to personalise ads.', '<button data-do="accept">Accept all</button><a class="btn" href="#policy">Learn more</a>'), barHandlers);
    const r = await engine();
    return left(r, 'generic') === true ? has(JSON.stringify(r.c.offers), '"kind":"accept"', 'Accept all', /"ref":"e\d+"/) : left(r, 'generic');
  });
  await check('generic: a banner whose click does nothing is reported as stuck, not as dismissed', async () => {
    mount(BAR('We use cookies to improve your experience.', '<button>Decline</button><button>Accept</button>'), {});
    const r = await engine();
    return (r.found && !r.done && r.clicked.join() === 'Decline') || fail({ clicked: r.clicked, done: r.done });
  });
  await check('generic: a banner sliding in is not aimed at until its animation is over (or 600 ms have passed)', async () => {
    const box = mount(BAR('We use cookies to improve your experience.', '<button data-do="accept">Accept</button><button data-do="decline">Decline</button>'), barHandlers);
    const bar = box.firstElementChild;
    // Part of it already on screen: a banner wholly below the view is not seen yet, and the model gets it in the page text.
    const anim = bar.animate([{ transform: 'translateY(20px)' }, { transform: 'none' }], { duration: 300, easing: 'linear' });
    const t0 = performance.now();
    const first = await T.opening({ policy: 'reject', wait: false });
    const ms = performance.now() - t0;
    // A page that is not being painted never finishes the animation: the wait is capped.
    return (first.consent?.pick === 'reject' && (anim.playState === 'finished' || ms >= 550) && ms >= 250) || fail({ consent: first.consent, state: anim.playState, ms });
  });
  await check('nothing on the page: one call returns the snapshot, with no consent entry and no wait', async () => {
    const t0 = performance.now();
    const first = await T.opening({ policy: 'reject', maxChars: 3000, wait: false, youngMs: Infinity });
    const ms = performance.now() - t0;
    return (!first.consent && first.watched === 0 && /Winter jackets/.test(first.snapshot) && first.consentMs < 50) || fail({ consent: first.consent, watched: first.watched, consentMs: first.consentMs, ms });
  });
  await check('the setting "Leave them alone" touches nothing', async () => {
    mount(OT_BANNER(true), otHandlers(OT_PC(true, false)));
    return untouched(await engine('off'));
  });

  // ── What must be left alone ──
  const leaveAlone = (name, html, setup) => check(`left alone: ${name}`, async () => {
    const box = mount(html, { 'button, a.btn': (b, el) => { window.choice = 'clicked:' + el.textContent.trim(); } });
    const undo = setup?.(box);
    const a = await engine('reject', { youngMs: Infinity }), b = window.choice == null ? await engine('accept', { youngMs: Infinity }) : a;
    undo?.();
    return (untouched(a) === true && untouched(b) === true) || fail({ reject: a.c, accept: b.c, choice: window.choice });
  });
  await leaveAlone('a recipe page that talks about cookies, with a sticky share bar',
    `<article style="padding:16px"><h2>Chewy chocolate chip cookies</h2><p>These cookies use brown butter. We use the finest ingredients in our cookies; you can accept or decline the walnuts.</p></article>
     <div class="bar-bottom" id="share">Love these cookies? Share the recipe! <button>Share</button><button>Print</button><button>Dismiss</button></div>`);
  await leaveAlone('a newsletter modal that mentions the cookie policy (email field, "No thanks")',
    `<div class="veil"></div><div class="modal-box" role="dialog" aria-modal="true"><h3>Get 10% off</h3><p>Join our newsletter. See our privacy and cookie policy.</p><input type="email" placeholder="Email address"><button>Sign up</button><button>No thanks</button></div>`);
  await leaveAlone('a purchase dialog with Accept and Decline',
    `<div class="veil"></div><div class="modal-box" role="dialog" aria-modal="true"><h3>Add the 3-year protection plan?</h3><p>$29.99, billed with your order.</p><button>Accept</button><button>Decline</button></div>`);
  await leaveAlone('terms to agree to, which name the cookie policy',
    `<div class="veil"></div><div class="modal-box" role="dialog" aria-modal="true"><h3>Updated terms</h3><p>By continuing you agree to our Terms of Service, Privacy Policy and Cookie Policy.</p><button>Accept</button><button>Decline</button></div>`);
  await leaveAlone('a bakery\'s promotion ("Free cookies", Allow / No thanks)',
    `<div class="box-corner"><b>Free cookies for your birthday!</b><p>Allow notifications to hear about personalized offers.</p><button>Allow</button><button>No thanks</button></div>`);
  await leaveAlone('a cookie settings dialog (switches to set): the user opened it on purpose',
    `<div class="veil"></div><div class="modal-box" role="dialog" aria-modal="true" aria-label="Cookie settings"><h3>Cookie settings</h3><p>We use cookies. Choose which optional cookies to allow.</p>
     <label><input type="checkbox" checked> Analytics cookies</label> <label><input type="checkbox"> Marketing cookies</label><br><button>Reject all</button><button>Accept all</button><button>Save</button></div>`);
  await leaveAlone('a banner on the site\'s own cookie settings page',
    BAR('We use cookies to improve your experience.', '<button>Accept</button><button>Decline</button>'),
    () => { history.replaceState(null, '', '#cookie-settings'); return () => history.replaceState(null, '', location.pathname); });
  await leaveAlone('an app whose fixed shell holds the whole page, cookie policy link and an Accept button included',
    `<div style="position:fixed; left:0; top:300px; right:0; bottom:0; background:#fff; overflow:auto"><nav><a href="#a">Inbox</a></nav><main><h2>Invitation</h2><p>Dana invited you to the project.</p><button>Accept</button><button>Decline</button></main><footer>We use cookies. <a href="#policy">Cookie policy</a></footer></div>`);
  await leaveAlone('a sticky header with a "Cookie policy" link and a Close button',
    `<header style="position:sticky; top:0; background:#fee; padding:10px">Site notice: our cookie policy changed. <button>Close</button> <button>OK</button></header>`);
  await leaveAlone('a login wall that mentions cookies',
    `<div class="veil"></div><div class="modal-box" role="dialog" aria-modal="true"><h3>Sign in to continue</h3><p>We use cookies to keep you signed in.</p><input type="text" placeholder="Username"><input type="password" placeholder="Password"><button>Accept</button><button>Decline</button></div>`);
  await leaveAlone('a payment or chat iframe in a fixed overlay (not a cookie banner)',
    `<div class="modal-box" role="dialog" aria-modal="true"><iframe src="https://js.stripe.com/v3/elements" sandbox srcdoc="<p>Card</p>" title="Stripe secure payment" style="width:360px;height:180px;border:0"></iframe></div>`);

  // ── Cost ──
  await check('cost: a scan of a page with no banner, with 6,000 extra elements on it', async () => {
    const pad = document.createElement('div');
    pad.innerHTML = Array.from({ length: 1500 }, (_, i) => `<div class="card c${i}"><span>Item ${i}</span><a href="#i${i}">Open</a><button>Add</button></div>`).join('');
    document.querySelector('main').appendChild(pad);
    await sleep(50);
    const runs = [];
    for (let i = 0; i < 15; i++) { const t0 = performance.now(); await T.consentScan({ policy: 'reject', watch: false }); runs.push(performance.now() - t0); }
    pad.remove();
    runs.sort((a, b) => a - b);
    const best = runs[0], median = runs[7];
    console.log(`consent scan, no banner, ${document.querySelectorAll('*').length + 6000} elements: best ${best.toFixed(2)} ms, median ${median.toFixed(2)} ms over 15 runs`);
    return median < 25 || fail(`median ${median.toFixed(2)} ms, best ${best.toFixed(2)} ms`);
  });

  out.sort((a, b) => a.pass - b.pass);
  return out;
};
