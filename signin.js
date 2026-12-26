// The sign_in tool: fills in a login the user keeps in 1Password, through the optional
// companion (docs/invariants/companion.md). Offered only while the user has that on.
//
// The values go from 1Password to the page and nowhere else: never into the tool's
// arguments or result, the log or the chat. One call fills, submits and waits for the form
// to go; when it doesn't, or the run is stopped, the password is out of the page again
// before anything else can read it.

export const signInTool = (tabId) => ({
  type: 'function',
  function: {
    name: 'sign_in',
    description: 'Sign in on the open sign-in page with the login the user keeps for this site in 1Password: fills, submits and enters a one-time code. You never see the password. Use it when the task needs an account, before request_help and instead of typing a password. Not for creating accounts.',
    parameters: {
      type: 'object',
      properties: {
        account: { type: 'string', description: 'Which login, by username or title, if the user said' },
        tab_id: tabId,
      },
    },
  },
});

// Passwords used in this run. Nothing should ever hold one; if a tool result does (a page
// that prints what was typed), it is taken out. Plain words are left: they are everywhere.
const used = new Set();
export const forgetSecrets = () => used.clear();
export function scrub(text) {
  if (typeof text !== 'string' || !used.size) return text;
  for (const s of used) if (text.includes(s)) text = text.replaceAll(s, '•••');
  return text;
}
const remember = (s) => { if (typeof s === 'string' && s.length >= 6 && /[^a-z]/i.test(s)) used.add(s); };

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

// Full Access: nobody is asked which. The first login tried least, and none a third time on a
// site: more wrong passwords could lock the account. tries: a Map kept for the run.
export function pickLogin(logins, site, tries) {
  const n = (l) => tries.get(`${l.id} ${site}`) || 0;
  const l = logins.reduce((best, x) => (!best || n(x) < n(best) ? x : best), null);
  if (!l || n(l) > 1) return null;
  tries.set(`${l.id} ${site}`, n(l) + 1);
  return l.id;
}

// api: places() → where a form may be (the tab, then its frames); urls(at) → the addresses
// from the page down to that document; page(at, method, …) ; loading(); sleep(ms);
// logins { find, get, choose } (sidepanel.js); allowed: a Set kept for the run;
// unattended: Full Access, so nobody is there to ask for a code.
export async function signIn(a, api) {
  const { logins, allowed, unattended } = api, touched = new Set();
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
        if (!all.length) throw new Error(`1Password has no login saved for ${site}${urls.length > 1 ? ` inside ${hostOf(urls[0])}` : ''}. ${HELP}`);
        const list = offered(all, a.account), agreed = list.filter((l) => allowed.has(`${l.id} ${site}`));
        const id = agreed.length === 1 ? agreed[0].id : await logins.choose(list, { site, inside: urls.length > 1 ? hostOf(urls[0]) : '' });
        login = list.find((l) => l.id === id);
        among = list.length;
        if (!login && unattended) throw new Error(`The site has refused every login 1Password has for ${site}, so none was tried again. ${HELP}`);
        if (!login) throw new Error('The user didn\'t allow signing in, so nothing was filled in. Don\'t do it another way: move on, or ask what they want instead.');
        key = `${id} ${site}`;
        allowed.add(key);
        // The question may have been open for a while.
        form = await look();
        if (!form || form.kind === 'new' || hostOf((await api.urls(form.at)).at(-1)) !== site) throw new Error('The sign-in form went away while the user was asked. Nothing was filled in.');
      }
      if (form.kind === 'code' && form.sent) {
        return { text: `The site sent the user a code (by message or email), which 1Password doesn't have. ${askCode}`, label: 'The site sent a code', done: false };
      }
      const now = await api.urls(form.at);
      const got = await logins.get(login.id, now, [...(form.user ? ['username'] : []), ...(form.pass ? ['password'] : []), ...(form.code ? ['code'] : [])]);
      remember(got.password);
      if (form.kind === 'code' && !got.code) return { text: `The site asks for a one-time code, and the login in 1Password has none. ${askCode}`, label: 'A code is needed', done: false };
      if (form.pass && !got.password) throw new Error(`The login in 1Password has no password. ${HELP}`);
      if (form.kind === 'username' && !got.username) throw new Error(`The login in 1Password has no username. ${HELP}`);
      touched.add(form.at);
      const put = await page(form.at, 'signInFill', got, new URL(now.at(-1)).origin);
      if (!put) throw new Error('The sign-in form changed while it was being filled in. Try sign_in once more.');
      if (form.pass) sentPassword = true;
      // The page's own checks turn its button on, or a complete code submits by itself.
      let sent = null;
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
        return { text: `Submitted the sign-in on ${site}, and its form is gone. Check that the page shows the account.${unattended && among > 1 ? ` Used “${login.username || login.title}”, one of ${among} logins: if the task needs another, sign out and pass account.` : ''}`, label: `Signed in on ${site}`, done: true };
      }
      form = r.next;
    }
    throw new Error(`Signing in took too many steps and was given up. ${HELP}`);
  } finally {
    // Also after a stop (tools.js lets this one call through).
    for (const at of touched) await Promise.resolve(page(at, 'signInClear')).catch(() => {});
  }
}
