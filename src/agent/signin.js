// The sign_in tool: fills in a login the user keeps in 1Password or Bitwarden, through the optional
// companion (docs/invariants/companion.md). Offered only while the user has one of them on.
//
// The values go from there to the page and nowhere else: never into the tool's
// arguments or result, the log or the chat. One call fills, submits and waits for the form
// to go; when it doesn't, or the run is stopped, the password is out of the page again
// before anything else can read it.

// where: the password managers that are on, as "1Password or Bitwarden".
export const signInTool = (tabId, where = '1Password') => ({
  type: 'function',
  function: {
    name: 'sign_in',
    description: `Sign in on the open sign-in page with the login the user keeps for this site in ${where}: fills, submits and enters a one-time code. You never see the password. Use it when the task needs an account, before request_help and instead of typing a password. Not for creating accounts.`,
    parameters: {
      type: 'object',
      properties: {
        account: { type: 'string', description: 'Which login, by username or title: the one the user said, or one sign_in listed' },
        tab_id: tabId,
      },
    },
  },
});

// Passwords used in this run. Nothing should ever hold one; if a tool result does (a page
// that prints what was typed), it is taken out. A short plain word is left: it is everywhere.
const used = new Set();
const usedCodes = new Set();
export const forgetSecrets = () => { used.clear(); usedCodes.clear(); };
export function scrub(text) {
  if (typeof text !== 'string' || !(used.size || usedCodes.size)) return text;
  // A code only as a number of its own, not inside a longer one.
  for (const c of usedCodes) text = text.replace(new RegExp(`(?<![\\w.])${c}(?![\\w]|\\.\\d)`, 'g'), '•••');
  for (const s of [...used].sort((a, b) => b.length - a.length)) if (text.includes(s)) text = text.replaceAll(s, '•••');
  return text;
}
export const hide = (s) => {
  // A card number, as it is often spaced.
  if (/^\d{12,19}$/.test(s)) for (const gap of [' ', '-']) used.add((s.length === 15 ? s.replace(/^(.{4})(.{6})/, `$1${gap}$2${gap}`) : s.replace(/(.{4})(?=.)/g, `$1${gap}`)));
  // Also as an address or a page's source would hold it.
  const url = encodeURIComponent(s), html = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  for (const x of [s, url, url.replace(/%20/g, '+'), url.replace(/%[0-9A-F]{2}/g, (h) => h.toLowerCase()), html, html.replace(/"/g, '&quot;')]) used.add(x);
};
const remember = (s) => { if (typeof s === 'string' && s.length >= 6 && (/[^a-z]/i.test(s) || /[a-z][A-Z]/.test(s) || s.length >= 12)) hide(s); };

const HELP = 'If the task needs the account, request_help so the user can sign in.';
const hostOf = (url) => { try { return new URL(url).host; } catch { return ''; } };
// Nearer the end of signing in comes first; a lone username field is the weakest sign.
const ORDER = ['code', 'password', 'username', 'new'];

// What the user is asked: the logins for this page, narrowed to the one named if it's there.
export function offered(logins, account) {
  const want = String(account ?? '').trim().toLowerCase();
  if (!want) return logins;
  const has = (test) => logins.filter((l) => [l.username, l.title].some((x) => test(String(x || '').toLowerCase())));
  const same = has((x) => x === want);
  if (same.length) return same;
  const near = has((x) => x.includes(want));
  return near.length ? near : logins;
}

// The logins for a page from every password manager that is on, each with where it is `from` and an
// id that says so too. managers: [{ id, name }]; ask(manager, method, params); unlock(manager)
// resolves whether the user opened one that was locked: asked only when no other had anything.
export async function findIn(managers, urls, ask, unlock) {
  const found = [], errors = new Map();
  const look = async (m) => {
    errors.delete(m);
    try { for (const l of (await ask(m, 'find', { urls })).logins || []) found.push({ ...l, id: `${m.id}:${l.id}`, from: m.name }); }
    catch (e) { if (e?.name === 'AbortError') throw e; errors.set(m, e); }
  };
  for (const m of managers) await look(m);
  if (!found.length) for (const [m, e] of [...errors]) if (e.code === 'locked' && await unlock(m)) await look(m);
  if (!found.length && errors.size) throw [...errors.values()][0];
  return found;
}
// The manager a login found there is from, and its id in it.
export function whose(managers, id) {
  const [, m, own] = /^([^:]*):(.*)$/s.exec(id) || [];
  return { manager: managers.find((x) => x.id === m), login: own };
}

// A login as the model is shown it, and may name it: one line, however it was saved.
const tidy = (s, max = 120) => String(s ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, max);
export const loginName = (l) => { const u = tidy(l.username), t = tidy(l.title); return u && t && u !== t ? `${u} (${t})` : u || t; };

// Full Access: the logins `account` settles on, or null when the model has to say which.
// Copies of one login, which no name tells apart, count as settled.
export function settled(logins, account) {
  const want = tidy(account, 300).toLowerCase(), name = (l) => loginName(l).toLowerCase();
  const alike = (list) => (list.length && list.every((l) => name(l) === name(list[0])) ? list : null);
  if (!want) return alike(logins);
  const parts = (l) => [name(l), tidy(l.username).toLowerCase(), tidy(l.title).toLowerCase()];
  for (const test of [(l) => name(l) === want, (l) => parts(l).includes(want), (l) => parts(l).some((x) => x.includes(want))]) {
    const found = logins.filter(test);
    if (found.length) return alike(found);
  }
  return null;
}

// Full Access: nobody is asked. Of the logins settled on (more than one only when they are
// copies), the first tried least, and none a third time on a site: more wrong passwords could
// lock the account. tries: a Map kept for the run.
export function pickLogin(logins, site, tries) {
  const n = (l) => tries.get(`${l.id} ${site}`) || 0;
  const l = logins.reduce((best, x) => (!best || n(x) < n(best) ? x : best), null);
  if (!l || n(l) > 1) return null;
  tries.set(`${l.id} ${site}`, n(l) + 1);
  return l.id;
}

// api: places() → where a form may be (the tab, then its frames); urls(at) → the addresses
// from the page down to that document; page(at, method, …) ; loading(); sleep(ms);
// logins { name, find, get, choose, code } (sidepanel.js), where each login's `from` is what it is kept in, and
// code({ urls, site, since }, signal), if there, resolves the code the site sent or '' ; allowed: a Set kept for the run;
// unattended: Full Access, so nobody is there to ask for a code.
export async function signIn(a, api) {
  const { logins, allowed, unattended } = api, touched = new Set();
  const everywhere = logins.name || '1Password', from = (l) => l.from || everywhere;
  const page = (at, method, ...args) => api.page(at, method, ...args);
  // The form showing now: null when there is none, undefined when the page can't say yet.
  const look = async () => {
    const found = [];
    let silent = false;
    for (const at of await api.places()) {
      const f = await page(at, 'signInForm');
      if (f?.kind) found.push({ ...f, at }); else if (!f) silent = true;
    }
    return found.sort((x, y) => ORDER.indexOf(x.kind) - ORDER.indexOf(y.kind))[0] || (silent ? undefined : null);
  };
  // After a submit: the next step, gone, or the same step again.
  const outcome = async (was) => {
    let gone = 0, again = 0;
    for (let waited = 0; waited < 15000; waited += 300) {
      await api.sleep(300);
      const now = await look(), busy = await api.loading();
      if (!now) { again = 0; if (now === null && !busy && ++gone >= 4) return { gone: true }; continue; }
      gone = 0;
      if (now.kind === 'new') return { gone: true };
      if (now.kind !== was.kind) return ORDER.indexOf(now.kind) > ORDER.indexOf(was.kind) ? { stuck: true } : { next: now }; // back a step: refused
      // Still holding what was put in: the answer hasn't come, unless the page says so.
      if (now.held && (!now.alert || now.alert === was.alert)) { again = 0; continue; }
      if (!busy && ++again >= 3) return { stuck: true };
    }
    return gone ? { gone: true } : { stuck: true };
  };

  const askCode = unattended ? 'If it went by email and you can open the user\'s mailbox, read it there and type it in. Otherwise request_help.' : 'ask_user for it, or request_help.';
  // A code the site sent, from an agent the user trusts. No longer waited for once the form is gone: they typed it themselves.
  let submitted = 0;
  const codeSent = async (urls) => {
    if (!logins.code) return '';
    const left = new AbortController();
    let over = false, gone = 0;
    const code = logins.code({ urls, site, since: submitted }, left.signal).finally(() => { over = true; });
    while (!over) {
      await Promise.race([code, api.sleep(1000)]);
      if (over) break;
      gone = (await look()) === null ? gone + 1 : 0;
      if (gone >= 3) left.abort();
    }
    return code;
  };
  let login = null, among = 1, site = '', key = '', sentPassword = false;
  try {
    let form = await look();
    if (!form) throw new Error(`No sign-in form is showing. Open the site's sign-in page first, then call sign_in again.`);
    for (let step = 0; step < 6; step++) {
      if (form.kind === 'new') throw new Error('This form creates an account or sets a new password, which sign_in doesn\'t do. Nothing was filled in.');
      const urls = await api.urls(form.at), here = hostOf(urls.at(-1));
      if (login && here !== site) {
        return { text: `Signing in moved from ${site} to ${here}, ${unattended ? 'another site' : 'which the user hasn\'t agreed to'}. Nothing was filled in there. Call sign_in again ${unattended ? 'if that is where this site signs in' : 'to ask them'}.`, label: `Sign-in moved to ${here}`, done: false };
      }
      if (!login) {
        site = here;
        const all = await logins.find(urls);
        if (!all.length) throw new Error(`There is no login saved for ${site}${urls.length > 1 ? ` inside ${hostOf(urls[0])}` : ''} in ${everywhere}${logins.some ? ', in the vaults the user lets TuffAgent use' : ''}. ${HELP}`);
        const ok = (l) => allowed.has(`${l.id} ${site}`);
        let list = offered(all, a.account);
        if (unattended) {
          // Named, or the one already used here in this run. Otherwise the model picks, from names alone.
          const before = all.filter(ok);
          list = settled(all, a.account) || (!tidy(a.account) && before.length === 1 ? before : null);
          if (!list) {
            const names = [...new Set(all.map(loginName))];
            return {
              text: `Nothing was filled in yet. ${tidy(a.account) ? `“${tidy(a.account)}” doesn't settle on one login. ` : ''}${everywhere} has ${names.length === 1 ? 'this login' : 'these logins'} for ${site}:\n${names.map((n) => `- ${n}`).join('\n')}\nCall sign_in again with account set to the one that fits the task, written as above. If nothing says which, make the most sensible choice and tell the user at the end.`,
              label: `Found ${names.length} login${names.length === 1 ? '' : 's'} for ${site}`, done: false,
            };
          }
        }
        const agreed = list.filter(ok);
        const id = agreed.length === 1 ? agreed[0].id : await logins.choose(list, { site, inside: urls.length > 1 ? hostOf(urls[0]) : '' });
        login = list.find((l) => l.id === id);
        among = all.length;
        if (!login && unattended) throw new Error(`${loginName(list[0])} was already tried twice on ${site}, so it wasn't tried again.${all.length > list.length ? ' Pass another account if one fits the task.' : ''} ${HELP}`);
        if (!login) throw new Error('The user didn\'t allow signing in, so nothing was filled in. Don\'t do it another way: move on, or ask what they want instead.');
        key = `${id} ${site}`;
        allowed.add(key);
        // The question may have been open for a while.
        form = await look();
        if (!form || form.kind === 'new' || hostOf((await api.urls(form.at)).at(-1)) !== site) throw new Error('The sign-in form went away while the user was asked. Nothing was filled in.');
      }
      let now = await api.urls(form.at);
      const mailed = form.kind === 'code' && form.sent;
      let got = mailed ? {} : await logins.get(login.id, now, [...(form.user ? ['username'] : []), ...(form.pass ? ['password'] : []), ...(form.code ? ['code'] : [])]);
      remember(got.password);
      if (/^\w{6,10}$/.test(got.code || '')) usedCodes.add(got.code);
      if (form.kind === 'code' && !got.code) {
        const code = await codeSent(now);
        if (!code) {
          return mailed ? { text: `The site sent the user a code (by message or email), which ${from(login)} doesn't have. ${askCode}`, label: 'The site sent a code', done: false }
            : { text: `The site asks for a one-time code, and the login in ${from(login)} has none. ${askCode}`, label: 'A code is needed', done: false };
        }
        usedCodes.add(code);
        // That took a while.
        form = await look();
        now = form ? await api.urls(form.at) : [];
        if (form?.kind !== 'code' || hostOf(now.at(-1)) !== site) return { text: 'The form for the code went away while the code was being looked for. See what the page shows now.', label: 'The code form went away', done: false };
        got = { code };
      }
      if (form.pass && !got.password) throw new Error(`The login in ${from(login)} has no password. ${HELP}`);
      if (form.kind === 'username' && !got.username) throw new Error(`The login in ${from(login)} has no username. ${HELP}`);
      touched.add(form.at);
      const put = await page(form.at, 'signInFill', got, new URL(now.at(-1)).origin);
      if (!put) throw new Error('The sign-in form changed while it was being filled in. Try sign_in once more.');
      if (form.pass) sentPassword = true;
      // The page's own checks turn its button on, or a complete code submits by itself.
      let sent = null;
      submitted = Date.now();
      for (let i = 0; i < 10; i++) {
        await api.sleep(200);
        sent = await page(form.at, 'signInSubmit');
        if (sent !== 'off') break;
      }
      if (sent === 'off') throw new Error(`The form's button stayed off after it was filled in: it wants something else first (a box ticked, a CAPTCHA). The password was taken out again. Do what it needs, then sign_in again.`);
      const r = await outcome(form);
      if (r.stuck) {
        allowed.delete(key);
        throw new Error(`${{ username: 'The site didn\'t go on from the username', password: 'The site didn\'t accept the sign-in', code: 'The site didn\'t accept the code' }[form.kind]}: the form is still there. What was filled in was taken out again. Read what the page says; don't just repeat it.`);
      }
      if (r.gone) {
        if (form.kind === 'username' && !sentPassword) return { text: 'The username was entered, and the page then showed no password field. See what it asks for now.', label: 'Entered the username', done: false };
        return { text: `Submitted the sign-in on ${site}, and its form is gone. Check that the page shows the account.${unattended && among > 1 ? ` Used “${loginName(login)}”, one of ${among} logins: if the task needs another, sign out and pass account.` : ''}`, label: `Signed in on ${site}`, done: true };
      }
      form = r.next;
    }
    throw new Error(`Signing in took too many steps and was given up. ${HELP}`);
  } finally {
    // Also after a stop (tools.js lets this one call through).
    for (const at of touched) await Promise.resolve(page(at, 'signInClear')).catch(() => {});
  }
}
