// The plan's screens: choosing one, signing in, paying, and the Account sheet. They look
// like the chat: its header, its start screen, and the composer as the button that goes on.
// Paying happens on the payment provider's own page, in a tab; this waits for the server to say so.
import { creditsText, fmtCredits, fmtLeft } from '../llm/credits.js';
import { changeTerms, dayOf } from './account.js';
import { fa } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const SITE = 'https://agent.beckettclarke.ca';
const ARROW = fa('arrow-right');
const credits = (n) => `${Number(n).toLocaleString('en-US')} credits`;
const RESEND_S = 30;

/** Opens a payment page. Only ever the payment provider's: the address comes from a server. */
export function payable(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && (u.hostname === 'stripe.com' || u.hostname.endsWith('.stripe.com')); } catch { return false; }
}
function openPay(url) {
  if (!payable(url)) throw new Error('That payment page couldn’t be opened.');
  return chrome.tabs.create({ url });
}

// A slanted stroke per tier, after the mark.
const tier = (n) => `<svg class="tier" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">${Array.from({ length: n + 1 }, (_, k) =>
  `<path opacity="${1 - 0.24 * k}" d="M${12 - 2.4 * n + 4.8 * k} 5h3.6l-6 14H${6 - 2.4 * n + 4.8 * k}z"/>`).join('')}</svg>`;

/** Plans as a radio group. current: the one they're on, which can't be picked. */
function planList(plans, picked, { current = '', best = '' } = {}) {
  return `<div class="plans" role="radiogroup" aria-label="Monthly plans">${plans.map((p, k) => {
    const on = p.id === picked, now = p.id === current;
    return `<button type="button" class="plan-row${on ? ' on' : ''}" role="radio" aria-checked="${on}" data-plan="${esc(p.id)}"${now ? ' disabled' : ''}>
      <span class="go">${tier(k)}</span><span class="pl-text"><b>${esc(p.name)}${now ? '<em>Current</em>' : p.id === best ? '<em>Recommended</em>' : ''}</b><small>${credits(p.credits)} a month</small></span>
      <span class="pl-price">$${p.price}<small>/mo</small></span><span class="pl-dot">${on ? fa('check') : ''}</span></button>`;
  }).join('')}</div>`;
}
/** Clicks pick; arrow keys move, as in any radio group. */
function wirePlans(box, pick) {
  const rows = [...box.querySelectorAll('.plan-row:not(:disabled)')];
  for (const r of rows) {
    r.tabIndex = r.classList.contains('on') || !box.querySelector('.plan-row.on') ? 0 : -1;
    r.onclick = () => pick(r.dataset.plan);
    r.onkeydown = (e) => {
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      pick(rows[(rows.indexOf(r) + d + rows.length) % rows.length].dataset.plan);
    };
  }
}
const refocus = (box) => box.querySelector('.plan-row.on')?.focus({ preventScroll: true });

/**
 * box: the full-panel section. ownKey(): the setup for a key of their own. active(): a plan can be used now.
 * fresh(): nothing was set up before, so permissions are asked about. saveSafety(choice, rules).
 */
export function createPlanScreen({ box, account, ownKey, active, fresh, saveSafety, shade, askEmail, done }) {
  const st = { screen: '', email: '', plan: 'plus', plans: null, buying: false, returning: false, sentAt: 0, url: '', confirm: 'risky', rules: true, asked: false };
  let seq = 0, tick = 0, busy = false;

  const say = (text) => { const e = box.querySelector('.pl-err'); if (e) e.textContent = text; };
  /** Runs one step with its button waiting, and says what went wrong. */
  async function step(fn) {
    if (busy) return;
    const mine = seq;
    busy = true;
    say('');
    box.querySelector('.pl-go')?.classList.add('loading');
    try { await fn(); } catch (e) { if (mine === seq) say(e.message); } finally {
      busy = false;
      box.querySelector('.pl-go')?.classList.remove('loading');
    }
  }

  function draw(screen, { title, sub = '', body = '', go = null, note = '', back = null, side = null, focus = '' }) {
    seq++;
    clearInterval(tick);
    // Picking a row draws the same screen again: it mustn't slide in again.
    box.classList.toggle('still', st.screen === screen || (st.screen === 'loading' && screen === 'plans'));
    st.screen = screen;
    box.dataset.screen = screen;
    box.innerHTML = `<header class="top">${back ? `<button type="button" class="icon-btn pl-back" title="Back" aria-label="Back">${fa('arrow-left')}</button>` : ''}
        <div class="brand"><svg class="mark" aria-hidden="true"><use href="#i-mark"/></svg><span class="word">TuffAgent</span></div>
        ${side ? `<button type="button" class="pl-side">${side[0]}</button>` : ''}</header>
      <main><div class="empty"><h1 id="planTitle">${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}${body}<p class="pl-err" role="alert"></p></div></main>
      <footer class="dock">${note ? `<p class="pl-note">${note}</p>` : ''}${go ? `<button type="submit" class="composer pl-go"><span class="pl-text"><b>${go[0]}</b>${go[1] ? `<small>${go[1]}</small>` : ''}</span><span class="send"><i class="spin"></i>${ARROW}</span></button>` : ''}</footer>`;
    if (back) box.querySelector('.pl-back').onclick = back;
    if (side) box.querySelector('.pl-side').onclick = side[1];
    box.onsubmit = (e) => { e.preventDefault(); if (go) go[2](); };
    box.querySelector(focus || '.pl-go')?.focus({ preventScroll: true });
  }

  const go = {
    plans(again = false) {
      const plans = st.plans, at = plans.find((p) => p.id === st.plan) || plans[0];
      draw('plans', {
        title: 'Choose your plan', sub: 'Every plan has the same models and tools. Pick how many credits you want each month.',
        body: `${planList(plans, at.id, { best: 'plus' })}<button type="button" class="ob-link pl-own">Use your own API key</button>`,
        note: 'US dollars. Cancel any time. Never an extra charge.',
        go: [`Continue with ${esc(at.name)}`, `$${at.price} a month · ${credits(at.credits)}`, () => { st.buying = true; st.returning = false; if (account.signedIn) step(pay); else go.email(); }],
        side: account.signedIn ? ['Sign out', () => account.signOut().then(() => go.plans())] : ['Sign in', () => { st.buying = false; st.returning = true; go.email(); }],
        back: st.canLeave ? leave : null, focus: again ? '.plan-row.on' : '',
      });
      wirePlans(box, (id) => { st.plan = id; go.plans(true); });
      if (again) refocus(box);
      box.querySelector('.pl-own').onclick = () => { hide(); ownKey(); };
    },
    email() {
      draw('email', {
        title: st.returning ? 'Welcome back' : 'What’s your email?',
        sub: st.returning ? 'We’ll send you a code to sign in.' : 'We’ll send a code to check it’s yours. Your plan then works in every browser you sign in to.',
        body: '<input id="planEmail" class="pl-input" type="email" autocomplete="email" spellcheck="false" maxlength="254" placeholder="you@example.com" aria-label="Email address">',
        note: `By continuing you agree to the <a href="${SITE}/terms.html" target="_blank" rel="noopener">terms</a> and <a href="${SITE}/privacy.html" target="_blank" rel="noopener">privacy policy</a>. While it works, what’s on the page goes through TuffAgent’s server to the AI model.`,
        go: ['Send code', '', () => {
          const email = box.querySelector('#planEmail').value.trim();
          if (!email) { say('Enter your email address.'); return; }
          // Firefox only asks while it holds the click, so before anything is waited for.
          const allowed = askEmail();
          step(async () => {
            if (!(await allowed)) throw new Error('Firefox needs your OK before your email can be sent.');
            st.email = email;
            // Going back and on again within half a minute: the code already sent still works.
            try { await account.sendCode(email); st.sentAt = Date.now(); } catch (e) { if (e.code !== 'code_sent') throw e; }
            go.code();
          });
        }],
        back: () => go.plans(), focus: '#planEmail',
      });
      box.querySelector('#planEmail').value = st.email;
    },
    code() {
      const enter = () => {
        const code = box.querySelector('#planCode').value.replace(/\D/g, '');
        if (code.length !== 6) { say('Enter all six digits.'); return; }
        step(async () => {
          try { await account.signIn(st.email, code); } catch (e) { if (e.code === 'bad_code') box.querySelector('#planCode')?.select(); throw e; }
          if (account.ready()) finish();
          else if (st.buying) await pay();
          else go.plans();
        });
      };
      draw('code', {
        title: 'Check your email', sub: `Enter the six-digit code sent to <b>${esc(st.email)}</b>.`,
        body: `<input id="planCode" class="pl-input pl-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" aria-label="Six-digit code">
          <button type="button" class="ob-link pl-again"></button>`,
        go: ['Continue', '', enter], back: () => go.email(), focus: '#planCode',
      });
      const input = box.querySelector('#planCode'), again = box.querySelector('.pl-again');
      input.oninput = () => { say(''); if (input.value.replace(/\D/g, '').length === 6) enter(); };
      const paint = () => {
        const left = Math.ceil(RESEND_S - (Date.now() - st.sentAt) / 1000);
        again.disabled = left > 0;
        again.textContent = left > 0 ? `Send another in ${left}s` : 'Send another code';
      };
      paint();
      tick = setInterval(paint, 1000);
      again.onclick = () => step(async () => { await account.sendCode(st.email); st.sentAt = Date.now(); paint(); });
    },
    waiting() {
      const p = st.plans?.find((x) => x.id === st.plan);
      draw('waiting', {
        title: 'Finish in the new tab', sub: 'This page moves on by itself once your payment goes through.',
        body: `<p class="pl-wait" role="status"><i class="spin" aria-hidden="true"></i>Waiting for payment${p ? ` · ${esc(p.name)}, $${p.price} a month` : ''}</p>`,
        go: ['Open checkout again', '', () => step(pay)], back: () => go.plans(),
      });
      const mine = seq, since = Date.now();
      let asking = false, last = 0;
      tick = setInterval(async () => {
        // Every three seconds at first, then every fifteen: they may have gone to find a card.
        if (asking || document.hidden || Date.now() - last < (Date.now() - since < 180e3 ? 3000 : 15e3)) return;
        asking = true;
        await account.refresh({ sync: true });
        last = Date.now();
        asking = false;
        if (mine === seq && account.ready()) finish();
      }, 1000);
    },
    safety(again = false) {
      const choices = [['risky', 'hand', 'Before risky actions', 'Paying, sending, posting or deleting. Recommended'], ['all', 'shield-check', 'Before most actions', 'Also submitting, saving, booking, downloads and uploads'],
        ['off', 'zap', 'Never', 'It pays, sends, deletes and signs in by itself']];
      draw('safety', {
        title: 'When should it ask you?', sub: 'TuffAgent works on sites you’re signed in to. You can change this in Settings.',
        body: `<div class="plans" role="radiogroup" aria-label="When to ask">${choices.map(([v, icon, name, what]) => `<button type="button" class="plan-row${st.confirm === v ? ' on' : ''}" role="radio" aria-checked="${st.confirm === v}" data-plan="${v}">
            <span class="go">${fa(icon)}</span><span class="pl-text"><b>${name}</b><small>${what}</small></span><span class="pl-dot">${st.confirm === v ? fa('check') : ''}</span></button>`).join('')}</div>
          <label class="pl-rule"><span class="pl-text"><b>Stay off banking sites</b><small>And only read webmail</small></span><input type="checkbox" class="switch"${st.rules ? ' checked' : ''}></label>`,
        go: ['Start using TuffAgent', account.me?.credits ? `${esc(account.me.plan?.name)} · ${fmtLeft(account.me.credits.left)} credits ready` : '', () => { saveSafety(st.confirm, st.rules); leave(); }],
        focus: again ? '.plan-row.on' : '',
      });
      box.querySelector('.pl-rule input').onchange = (e) => { st.rules = e.target.checked; };
      wirePlans(box, (v) => { st.confirm = v; go.safety(true); refocus(box); });
    },
  };

  async function pay() {
    let url;
    try { url = await account.checkout(st.plan); } catch (e) {
      // Bought in another browser, or in the tab just closed.
      if (e.code !== 'already_subscribed') throw e;
      await account.refresh({ sync: true });
      if (!account.ready()) throw e;
      finish();
      return;
    }
    await openPay(url);
    go.waiting();
  }
  function finish() {
    const first = fresh();
    active();
    if (first) go.safety(); else leave();
  }
  function hide() { seq++; clearInterval(tick); box.hidden = true; box.innerHTML = ''; st.screen = ''; shade(); }
  function leave() { hide(); done(); }

  return {
    get isOpen() { return !box.hidden; },
    /** at: 'email' to sign in, or the plans. */
    async open(at = '') {
      st.canLeave = !fresh();
      st.email ||= account.me?.email || '';
      box.hidden = false;
      shade();
      if (at === 'email') { st.buying = false; st.returning = true; }
      // Drawn at once, with the rows still to come.
      draw('loading', { title: 'Choose your plan', sub: 'Every plan has the same models and tools. Pick how many credits you want each month.', body: '<div class="plans pl-loading" aria-hidden="true"><i></i><i></i><i></i></div>' });
      const mine = seq;
      try {
        [st.plans] = await Promise.all([account.plans(), account.signedIn ? account.refresh({ sync: true }) : null]);
      } catch (e) {
        if (mine !== seq) return;
        hide();
        // Nothing set up and no plans to offer (offline, or the server is down): a key still works.
        ownKey(e);
        return;
      }
      if (mine !== seq) return;
      if (account.ready()) finish();
      else if (at === 'email' && !account.signedIn) go.email();
      else go.plans();
    },
    close: hide,
  };
}

/** The Account sheet: what is left, the plan, payment and signing out. */
export function createAccountSheet({ sheet, account, show, choosePlan, ownKey, toast, hasKeys }) {
  const box = sheet.querySelector('.set-body');
  const back = sheet.querySelector('.set-back'), title = sheet.querySelector('.ac-title');
  let view = '', plans = [], to = '', days = [], busy = false, sure = '', gone = 0;
  const isOpen = () => sheet.classList.contains('show');

  async function run(button, fn) {
    if (busy) return;
    busy = true;
    button?.classList.add('loading');
    try { await fn(); } catch (e) { toast(e.message, 4500); } finally {
      busy = false;
      button?.classList.remove('loading');
      if (isOpen()) paint();
    }
  }
  const portal = async () => { await openPay(await account.portal()); };

  const row = (id, name, sub = '', end = fa('chevron-right')) => `<button type="button" class="set-nav two" data-do="${id}"><span class="set-two"><b>${name}</b>${sub ? `<small>${sub}</small>` : ''}</span>${end}</button>`;
  const ask = (text, yes, id, danger = false) => `<div class="ac-ask" role="alertdialog" aria-label="${esc(yes)}"><p>${text}</p><div><button type="button" class="btn ghost sm" data-do="no">Not now</button><button type="button" class="btn sm ${danger ? 'danger' : 'primary'}" data-do="${id}">${yes}<i class="spin"></i></button></div></div>`;

  function bars() {
    if (days.length < 2) return '';
    const most = Math.max(...days.map((d) => d.credits), 0.01);
    const when = (d) => new Date(`${d.day}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' });
    return `<div class="ac-days" role="img" aria-label="Credits by day: ${esc(days.map((d) => `${when(d)} ${fmtCredits(d.credits)}`).join(', '))}">${days.map((d) => `<span title="${esc(`${when(d)}: ${creditsText(d.credits)}`)}"><i style="height:${Math.max(3, Math.round((100 * d.credits) / most))}%"></i></span>`).join('')}</div>`;
  }

  function home(me) {
    const c = me.credits, on = dayOf(me.period_ends), next = plans.find((p) => p.id === me.next_plan);
    const status = me.payment_failed ? `<div class="ac-warn">${fa('triangle-exclamation')}<span>Your last payment didn’t go through. Update your card to keep your plan.</span><button type="button" class="btn ghost sm" data-do="portal">Update card<i class="spin"></i></button></div>`
      : me.ends ? `<div class="ac-warn calm"><span>Your plan ends on ${on}. You can use your credits until then.</span><button type="button" class="btn ghost sm" data-do="resume">Keep plan<i class="spin"></i></button></div>`
        : next ? `<div class="ac-warn calm"><span>Switching to ${esc(next.name)} on ${on}.</span><button type="button" class="btn ghost sm" data-do="stay">Keep ${esc(me.plan.name)}<i class="spin"></i></button></div>` : '';
    const left = c ? Math.min(1, c.left / c.total) : 0;
    return `${status}
      ${c ? `<div class="ac-left${left <= 0.2 ? ' low' : ''}"><strong>${fmtLeft(c.left)}</strong><span>of ${credits(c.total)} left</span>
        <div class="ac-meter" aria-hidden="true"><i style="width:${(100 * left).toFixed(1)}%"></i></div>
        <small>${me.ends ? `Until ${on}` : `New credits on ${on}`}${c.held > 0 ? ` · ${fmtCredits(c.held)} set aside for running tasks` : ''}</small>${bars()}</div>` : me.status === 'renewing' ? '<p class="set-foot">Your plan is renewing. New credits arrive in a moment.</p>' : ''}
      <p class="set-cap">Plan</p>
      <div class="set-card">
        ${me.status === 'none' ? row('choose', 'Choose a plan', 'You don’t have one right now') : ''}
        ${me.plan && me.status === 'active' ? row('change', esc(me.plan.name), `$${me.plan.price} a month`, me.ends ? '' : `<span class="set-n">Change</span>${fa('chevron-right')}`) : ''}
        ${me.had_plan ? row('portal', 'Payment and receipts', '', `<i class="spin"></i>${fa('arrow-up-right-from-square')}`) : ''}
        ${me.status !== 'none' && !me.ends ? row('cancel', 'Cancel plan', '', '') : ''}
        ${sure === 'cancel' ? ask(`You keep your credits until ${on || 'the end of the month'}. After that you won’t be charged again.`, 'Cancel plan', 'cancel-yes', true) : ''}
      </div>
      <p class="set-cap">Account</p>
      <div class="set-card">
        <div class="set-item plain"><div class="set-line"><span class="set-two"><b>${esc(me.email)}</b></span><button type="button" class="btn ghost sm" data-do="signout">Sign out<i class="spin"></i></button></div></div>
        ${row('delete', 'Delete account', '', '')}
        ${sure === 'delete' ? ask('This cancels your plan now and removes your account. Credits you have left are lost. Chats on this device stay.', 'Delete account', 'delete-yes', true) : ''}
      </div>
      ${hasKeys() ? '' : '<button type="button" class="ob-link ac-own" data-do="own">Use your own API key</button>'}`;
  }
  function change(me) {
    const pick = to && to !== me.plan?.id ? to : '', t = pick && changeTerms(me, plans, pick);
    return `${planList(plans, pick, { current: me.plan?.id })}
      ${t ? `<div class="ac-terms"><p>${esc(t.text)}</p><button type="button" class="btn primary" data-do="change-yes">${esc(t.action)}<i class="spin"></i></button></div>` : '<p class="set-foot">Upgrades start right away. A smaller plan starts when this one renews.</p>'}`;
  }

  function paint() {
    const me = account.me;
    if (!me) { if (isOpen()) show(false); return; }
    if (view === 'change' && (me.status !== 'active' || me.ends || !plans.length)) view = '';
    const at = box.scrollTop, had = box.contains(document.activeElement) ? document.activeElement.dataset.do || '' : '';
    back.hidden = view !== 'change';
    title.textContent = view === 'change' ? 'Change plan' : 'Account';
    box.innerHTML = view === 'change' ? change(me) : home(me);
    box.scrollTop = at;
    if (view === 'change') wirePlans(box, (id) => { to = id; paint(); refocus(box); });
    if (had) box.querySelector(`[data-do="${had}"]`)?.focus({ preventScroll: true });
  }
  const DO = {
    choose: () => choosePlan(),
    portal: (b) => run(b, portal),
    change: () => { if (!account.me.ends) { view = 'change'; to = ''; paint(); refocus(box); } },
    cancel: () => { sure = sure === 'cancel' ? '' : 'cancel'; paint(); },
    delete: () => { sure = sure === 'delete' ? '' : 'delete'; paint(); },
    no: () => { sure = ''; paint(); },
    'cancel-yes': (b) => run(b, async () => { await account.cancel(true); sure = ''; toast('Plan cancelled. Your credits last until it ends'); }),
    resume: (b) => run(b, async () => { await account.cancel(false); toast('Your plan carries on'); }),
    stay: (b) => run(b, async () => { await account.change(account.me.plan.id); toast(`You’re staying on ${account.me.plan.name}`); }),
    'change-yes': (b) => run(b, async () => {
      const plan = plans.find((p) => p.id === to), up = changeTerms(account.me, plans, to)?.up;
      const { pay_url } = await account.change(to);
      view = '';
      if (pay_url) { await openPay(pay_url); toast('Finish the payment in the new tab', 4500); follow(plan.id); return; }
      toast(up ? `You’re on ${plan.name}. Your new credits are ready` : `${plan.name} starts on ${dayOf(account.me.period_ends)}`);
    }),
    signout: (b) => run(b, async () => { await account.signOut(); toast('Signed out'); }),
    'delete-yes': (b) => run(b, async () => { await account.remove(); toast('Account deleted'); }),
    own: () => ownKey(),
  };
  // The bank wanted a look: the new plan shows once that is through.
  function follow(plan) {
    const until = Date.now() + 10 * 60e3, mine = ++gone;
    const again = async () => {
      if (mine !== gone || Date.now() > until || !account.signedIn) return;
      await account.refresh({ sync: true });
      if (account.me?.plan?.id === plan) { toast('Payment received. Your new credits are ready'); return; }
      setTimeout(again, 5000);
    };
    setTimeout(again, 5000);
  }
  box.onclick = (e) => { const b = e.target.closest('[data-do]'); if (b && !busy) DO[b.dataset.do]?.(b); };
  back.onclick = () => { view = ''; paint(); box.querySelector('[data-do="change"]')?.focus(); };

  return {
    isOpen,
    paint: () => { if (isOpen() && !busy) paint(); },
    portal: async () => { try { await portal(); } catch (e) { toast(e.message, 4500); } },
    async open(at = '') {
      view = at; to = ''; sure = '';
      paint();
      show(true);
      const [p, d] = await Promise.all([account.plans().catch(() => []), account.usage().catch(() => []), account.refresh()]);
      plans = p; days = d;
      if (at === 'change') view = 'change';
      if (isOpen()) paint();
    },
  };
}
