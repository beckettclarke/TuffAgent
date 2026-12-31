// TuffAgent's own account: who is signed in, their plan and what is left of its credits.
// The server counts everything; this keeps the last answer so the panel can show it at once.
// The session is kept under its own storage key, apart from the settings: those are
// backed up, synced and exported, and it must never be.
import { BACKENDS, PLAN, setPlanKey, setPlanModels } from '../llm/backends.js';

export const ACCOUNT_KEY = 'account';
const BASE = BACKENDS[PLAN].base;

/** "Jan 29", from the server's seconds. */
export const dayOf = (at) => (at ? new Date(at * 1000).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');

/**
 * What a refusal from the server means to the person: { title, hint, actions, retry }. Actions, by name:
 * signin, plans, upgrade, card, account, models.
 */
export function planProblem(code, message = '', { me = null, resetsAt = 0 } = {}) {
  const on = dayOf(resetsAt || me?.period_ends);
  const p = (title, hint, actions = [], retry = true) => ({ title, hint, actions, retry });
  switch (code) {
    case 'signed_out': return p('Signed out', 'Sign in again to carry on with your plan.', ['signin']);
    case 'no_plan': return p('No active plan', me?.had_plan ? 'Your plan has ended. Choose one to carry on.' : 'Choose a plan to run tasks.', ['plans']);
    case 'out_of_credits': return p('Out of credits', me?.ends
      ? `Your plan ends${on ? ` on ${on}` : ' soon'}. Your progress is saved.`
      : `You get new credits${on ? ` on ${on}` : ' when your plan renews'}. Your progress is saved.`, [me?.ends || me?.plan?.id === 'pro' ? 'account' : 'upgrade']);
    case 'payment_failed': return p('Payment didn’t go through', 'Update your card to carry on. Your progress is saved.', ['card']);
    case 'credits_held': return p('Waiting on other tasks', 'They are using the credits you have left. Try again when one finishes.');
    case 'plan_renewing': return p('Your plan is renewing', 'Your new credits are on their way. Try again in a minute.');
    case 'paused': return p('Down for maintenance', 'Your credits are safe. Try again soon.');
    case 'no_model': return p('Model no longer available', 'Your plan’s models have changed. Try again, or pick another one.', ['models']);
    case 'blocked': return p('Account suspended', message, [], false);
    case 'rate_limited': return p('Too many requests', 'Wait a minute, then try again.');
    default: return p('Something went wrong', message);
  }
}

export function createAccount({ onChange = () => {}, store = chrome.storage.local, request = (...a) => fetch(...a) } = {}) {
  let token = '', me = null, plans = null;
  const set = (rec) => {
    token = typeof rec?.token === 'string' ? rec.token : '';
    me = token ? rec.me || null : null;
    setPlanKey(token);
    setPlanModels(me?.models);
  };
  const keep = (rec) => {
    set(rec);
    onChange();
    return (rec ? store.set({ [ACCOUNT_KEY]: rec }) : store.remove(ACCOUNT_KEY)).catch(() => {});
  };
  // An answer that comes back after signing out, or in as someone else, is not this session's.
  const saw = (next, asked = token) => { if (asked && asked === token) return keep({ token, me: next }); };

  async function call(path, { method = 'GET', json, timeout = 20_000 } = {}) {
    const asked = token;
    let res;
    try {
      res = await request(BASE + path, {
        method, cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(timeout),
        headers: { ...(asked ? { Authorization: `Bearer ${asked}` } : {}), ...(json ? { 'Content-Type': 'application/json' } : {}) },
        ...(json ? { body: JSON.stringify(json) } : {}),
      });
    } catch { throw Object.assign(new Error('Couldn’t reach TuffAgent. Check your connection and try again.'), { code: 'offline' }); }
    const data = await res.json().catch(() => null);
    if (res.ok && data) return data;
    const e = Object.assign(new Error(data?.error?.message || 'Something went wrong. Try again in a moment.'), { code: data?.error?.code || '', status: res.status });
    if (e.code === 'signed_out' && asked && asked === token) keep(null);
    throw e;
  }
  const withAccount = async (promise) => { const asked = token; const d = await promise; await saw(d.account, asked); return d; };

  return {
    get me() { return me; },
    get signedIn() { return !!token; },
    /** Whether tasks can be sent to the plan. Out of credits still counts: the server says so, and until when. */
    ready: () => !!token && !!me && me.status !== 'none',
    async load() { set((await store.get(ACCOUNT_KEY).catch(() => ({})))[ACCOUNT_KEY]); },
    /** Another panel signed in or out, or spent some. */
    seen(rec) { if (rec?.token !== (token || undefined) || JSON.stringify(rec?.me ?? null) !== JSON.stringify(me)) { set(rec); onChange(); } },
    forget: () => keep(null),
    async plans() { return (plans ||= (await call('/plans', { timeout: 8000 })).plans); },
    sendCode: (email) => call('/auth/start', { method: 'POST', json: { email } }),
    async signIn(email, code) {
      const d = await call('/auth/verify', { method: 'POST', json: { email, code } });
      await keep({ token: d.token, me: d.account });
      return me;
    },
    /** sync: asks the payment provider too, for the moments after paying. Quiet: what is known stays if it fails. */
    async refresh({ sync = false } = {}) {
      if (!token) return null;
      const asked = token;
      try { await saw(await call(`/me${sync ? '?sync=1' : ''}`), asked); } catch { /* the last answer stands */ }
      return me;
    },
    usage: async () => (await call('/usage')).days,
    checkout: async (plan) => (await call('/checkout', { method: 'POST', json: { plan } })).url,
    portal: async () => (await call('/portal', { method: 'POST', json: {} })).url,
    change: (plan) => withAccount(call('/plan', { method: 'POST', json: { plan }, timeout: 45_000 })),
    cancel: (cancel) => withAccount(call('/cancel', { method: 'POST', json: { cancel } })),
    async signOut() { const done = call('/auth/logout', { method: 'POST', json: {} }).catch(() => {}); await done; await keep(null); },
    async remove() { await call('/me', { method: 'DELETE', timeout: 45_000 }); await keep(null); },
  };
}

const DAY = 86400e3;
/**
 * The days credits last for, first to last, with what each one used: [{ day, credits, is: 'past' | 'today' | 'ahead' }].
 * Plans renew monthly, so it starts a month before they end. Days are the server's, which are UTC.
 */
export function monthOf(ends, used = [], now = Date.now()) {
  if (!ends) return [];
  const to = new Date(ends * 1000), last = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  // Mar 30 less a month is the last day of February, not Mar 2.
  const from = Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - 1, Math.min(to.getUTCDate(), new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 0)).getUTCDate()));
  const by = new Map(used.map((d) => [d.day, +d.credits || 0])), today = new Date(now).toISOString().slice(0, 10), out = [];
  for (let t = from; t < last; t += DAY) {
    const day = new Date(t).toISOString().slice(0, 10);
    out.push({ day, credits: by.get(day) || 0, is: day === today ? 'today' : day < today ? 'past' : 'ahead' });
  }
  return out;
}

/** What changing plan means, before it is done. */
export function changeTerms(me, plans, to) {
  const from = me?.plan, next = plans.find((p) => p.id === to), now = plans.find((p) => p.id === from?.id);
  if (!next || !now || next.id === now.id) return null;
  const on = dayOf(me.period_ends);
  if (next.price > now.price) {
    const due = next.price - now.price, more = next.credits - now.credits;
    return { up: true, due, text: `Pay CA$${due} today and get ${more.toLocaleString('en-US')} more credits right away. From ${on} it’s CA$${next.price} a month.`, action: `Upgrade for CA$${due}` };
  }
  return { up: false, due: 0, text: `You keep ${now.name} until ${on}. Then it’s CA$${next.price} a month with ${next.credits.toLocaleString('en-US')} credits.`, action: `Switch on ${on}` };
}
