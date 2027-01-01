// The optional companion (companion/, the Companion button in the panel): lets other agents on
// this computer, such as Claude Code, start TuffAgent runs, follow them and answer their
// questions. Off unless the user turns it on; off, this file does nothing but read that.
// The rules it keeps are in docs/invariants/companion.md.
//
// It can also read logins from 1Password and Bitwarden for the sign_in tool (signin.js), each with a
// switch of its own, and make commands for Raycast.
// And it runs MCP servers that are programs on this computer (mcp.js), which the user adds twice:
// to the companion, with the command, and in Settings, by name.
//
// storage.local "companion": { on, instance, agents: [{ id, name, hash, at, reload?, trusted?, free?, pays? }], op: { on, account, name, vaults?, keep? }, bw: { on } }
// (trusted: the user lets it work under their own Permission, and pass on their approvals. Only its
// switch on the Companion page and the setup window set it. free: its tasks don't ask, whatever Permission says; never without
// trusted. pays: it may pass on the user's yes about money too, with a switch of its own in the same two places; never without
// trusted. op.keep: the companion keeps 1Password from letting go after ten idle minutes. account is what 1Password is given: an account's ID, or the name the user typed; name is shown.
// op.vaults: [{ id, name }], the only vaults to use; absent for all. bw is Bitwarden, whose own tool
// knows the account. Its master password only passes through here, on its way to the companion).
// storage.session "companionRuns": what is known of the runs, for a restarted worker.
// storage.session "companionFiles:<run>": { name: { mime, data (base64) } }, what a run made, put there by its page.
// The native host sends { hello }, { c, m } (a message from connection c), { c, closed } and
// { op } (an answer about logins or from an MCP server); it is sent { c, m } and { op }. It also sends { beat },
// and gets it back: Tuff puts this script to sleep after half a minute without a browser
// event (a port's message isn't one), and doesn't tell either end of a port. A run is a page of its own (sidepanel.html?run=<id>), which reports
// over a port and takes orders on it.
(() => {
  const HOST = 'ca.beckettclarke.tuffagent', KEY = 'companion', RUNS = 'companionRuns', FILES = 'companionFiles:', FILE_PART = 400000, ALARM = 'companion';
  // Run from a folder, as someone working on TuffAgent does: a store's copy has an update_url.
  const UNPACKED = !chrome.runtime.getManifest().update_url;
  const WIRE = 1, MAX_RUNS = 3, KEEP = 20, PROMPT_CHARS = 20000, PAIR_MS = 120000, DENIED_MS = 60000, LOGIN_MS = 180000, HOST_MS = 45000, SERVER_MS = 330000;
  const session = chrome.storage?.session || chrome.storage?.local;
  // A connection's numbers start again with the next one: nobody waiting on this one is answered there.
  const leaveWaits = (c) => { for (const w of [...waits]) if (c == null || w.c === c) w.go(true); };
  const LIVE = new Set(['starting', 'running', 'paused', 'approval', 'question', 'help']);
  const isLive = (r) => LIVE.has(r.status);
  class Refusal extends Error { constructor(message, code = 'failed') { super(message); this.code = code; } }

  // ── What is kept ──
  let turn = Promise.resolve();
  const read = async () => ({ on: false, instance: '', agents: [], op: { on: false, account: '', name: '' }, bw: { on: false }, ...((await chrome.storage.local.get(KEY))[KEY] || {}) });
  // One change at a time, each made to what is stored then.
  const edit = (fn) => (turn = turn.catch(() => {}).then(async () => { const c = await read(); fn(c); await chrome.storage.local.set({ [KEY]: c }); return c; }));
  const token = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const hashOf = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(t))))].map((b) => b.toString(16).padStart(2, '0')).join('');

  // ── The connection ──
  let host = null, link = { state: 'off' };
  const panels = new Set(); // Settings pages showing how it stands
  async function status() {
    const c = await read();
    return { ...link, on: c.on, op: c.op, bw: c.bw, agents: c.agents.map(({ id, name, at, trusted, free, pays }) => ({ id, name, at, trusted: trusted === true, free: trusted === true && free === true, pays: trusted === true && pays === true })) };
  }
  async function setLink(next) {
    link = next;
    const s = await status();
    for (const p of panels) try { p.postMessage({ status: s }); } catch {}
  }
  // The browser gives this for a host that isn't installed, or doesn't list this extension.
  const missing = (e) => /not found|no such native|forbidden/i.test(e);
  async function connect() {
    if (host || !(await read()).on || host) return;
    if (!chrome.runtime.connectNative) {
      // Tuff forgets an optional permission when the extension or the browser restarts. Only a
      // click in Settings can ask for it again, so there is nothing to wait for.
      if (!(await chrome.permissions.contains({ permissions: ['nativeMessaging'] }).catch(() => true))) { chrome.alarms.clear(ALARM); await setLink({ state: 'ungranted' }); return; }
      // Just allowed: a running worker may only get the API when it next starts, which the alarm brings on.
      chrome.alarms.create(ALARM, { periodInMinutes: 1 });
      await setLink({ state: 'blocked' });
      return;
    }
    let port;
    try { port = host = chrome.runtime.connectNative(HOST); } catch (e) { host = null; await setLink({ state: 'lost', error: String(e?.message || e) }); return; }
    // Looked for again: what was wrong stands until it isn't.
    if (link.state !== 'missing' && link.state !== 'lost') link = { state: 'connecting' };
    port.onMessage.addListener((m) => { if (host === port) fromHost(m); });
    port.onDisconnect.addListener((p) => {
      const error = String(chrome.runtime.lastError?.message || p?.error?.message || '');
      if (host !== port) return;
      host = null;
      leaveWaits();
      dropLogins();
      if (missing(error)) { chrome.alarms.clear(ALARM); setLink({ state: 'missing', error }); return; }
      // It crashed or was replaced by a newer one: back in a moment, or by the alarm.
      setLink({ state: 'lost', error });
      setTimeout(connect, 2000);
    });
    chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  }
  // Started again, a companion whose program was replaced is the new one. Not in the middle of anything.
  async function startAgain() {
    const port = host;
    if (port && !asking && !questions.size && ![...runs.values()].some(isLive)) { host = null; try { port.disconnect(); } catch {} }
    if (!host) await connect();
  }
  async function disconnect() {
    chrome.alarms.clear(ALARM);
    const port = host;
    host = null;
    leaveWaits();
    dropLogins();
    await loaded;
    for (const r of runs.values()) end(r).catch(() => {});
    try { port?.disconnect(); } catch {}
    await setLink({ state: 'off' });
  }
  function browserName() {
    const ua = navigator.userAgent, brands = (navigator.userAgentData?.brands || []).map((b) => b.brand);
    // WebKit with an extension like this one is Tuff; it doesn't say so.
    return /Tuff/i.test(ua) || (/Safari/.test(ua) && !/Chrome|Firefox/.test(ua)) ? 'Tuff' : /Firefox/.test(ua) ? 'Firefox' : brands.find((b) => /Edge|Brave|Opera|Vivaldi|Arc/.test(b)) || (/Chrome/.test(ua) ? 'Chrome' : 'Browser');
  }

  // ── Requests ──
  const send = (port, c, m) => { if (port && port === host) try { port.postMessage({ c, m }); } catch {} };
  function fromHost(m) {
    if (m?.hello) {
      if (m.hello.wire !== WIRE) {
        const port = host;
        host = null;
        chrome.alarms.clear(ALARM);
        try { port.disconnect(); } catch {}
        setLink({ state: 'version', version: m.hello.version, older: m.hello.wire < WIRE });
        return;
      }
      setLink({ state: 'connected', version: m.hello.version, can: Array.isArray(m.hello.can) ? m.hello.can : [], onepassword: m.hello.onepassword === true });
      return;
    }
    if (m?.beat) {
      try { host.postMessage({ beat: 1 }); } catch {}
      // The change is the event that keeps this script awake (its listener is below). In memory only.
      chrome.storage.session?.set({ companionBeat: Date.now() }).catch(() => {});
      // Updated from outside the browser, as an agent's app may do.
      if (m.replaced === true) startAgain().catch(() => {});
      return;
    }
    if (m?.op) { questions.get(m.op.id)?.(m.op); return; }
    if (m?.closed) { hungUp(m.c); return; }
    if (!m?.m || m.c == null) return;
    const { id, method } = m.m, port = host;
    answer(m.c, m.m).then(
      (result) => send(port, m.c, { id, result }),
      (e) => { if (!(e instanceof Refusal)) console.warn('TuffAgent companion:', method, e); send(port, m.c, { id, error: { code: e.code || 'failed', message: String(e?.message || e) } }); },
    );
  }
  async function answer(c, { method, params, name, token: t }) {
    params = params && typeof params === 'object' ? params : {};
    if (method === 'info') {
      let conf = await read();
      if (!conf.instance) conf = await edit((x) => { x.instance ||= token().slice(0, 16); });
      const m = chrome.runtime.getManifest();
      return { browser: browserName(), version: m.version_name || m.version, instance: conf.instance };
    }
    if (method === 'pair') return pair(c, name, params.reload === true && UNPACKED, params.setup === true);
    const hash = t ? await hashOf(t) : '';
    const agent = hash && (await read()).agents.find((a) => a.hash === hash);
    if (!agent) throw new Refusal('This agent isn’t allowed in this browser.', 'unpaired');
    if (!Object.hasOwn(METHODS, method)) throw new Refusal(`The browser doesn’t know “${String(method).slice(0, 40)}”. Update TuffAgent.`);
    await loaded;
    return METHODS[method](agent, params, c);
  }

  // ── Logins (signin.js) and Raycast: asked by the extension's own pages, never by agents ──
  const questions = new Map(); // id → what to do with the answer
  function dropLogins() { for (const q of [...questions.values()]) q({ error: { code: 'lost', message: 'The companion went away.' } }); questions.clear(); }
  // Asks the program something, once it is there, and hands on { result } or { error }. Ends early with the port.
  async function askHost(port, needs, op, ms, late, done) {
    // Just woken: the connection may be on its way back.
    await connect();
    for (let i = 0; i < 50 && !['connected', 'missing', 'ungranted'].includes(link.state); i++) await new Promise((r) => setTimeout(r, 100));
    if (!host || link.state !== 'connected') return done({ error: { message: 'The companion isn’t connected. The Companion button at the top of TuffAgent says why.' } });
    if (!link.can.includes(needs)) return done({ error: { message: 'The companion is too old for that. Update it with the Companion button at the top of TuffAgent.' } });
    const id = token().slice(0, 12);
    let parts = '';
    const forget = () => { clearTimeout(timer); questions.delete(id); };
    const end = (r) => { if (questions.has(id)) { forget(); done(r); } };
    const timer = setTimeout(() => end({ error: { code: 'timeout', message: late } }), ms);
    questions.set(id, (r) => {
      // Too long for one message.
      if (r.part != null) { parts += r.part; return; }
      if (parts && r.result) r.result.message = parts + r.result.message;
      end(r);
    });
    port?.onDisconnect.addListener(forget);
    try { host.postMessage({ op: { ...op, id } }); } catch { end({ error: { code: 'gone', message: 'The companion went away.' } }); }
  }
  // The same for this script itself.
  const hostSays = (needs, op, late, ms = HOST_MS) => new Promise((done) => askHost(null, needs, op, ms, late, done));
  const BITWARDEN = ['status', 'unlock', 'lock', 'find', 'get'], RAYCAST = ['status', 'add', 'remove'];
  async function loginsPage(port, m) {
    const done = (r) => { try { port.postMessage(r.error ? { error: r.error } : { result: r.result }); } catch {} };
    // After any change to the settings still being written.
    const { on, op, bw } = await turn.catch(() => {}).then(read);
    if (m.from === 'raycast') {
      if (!on || !RAYCAST.includes(m.method)) return done({ error: { message: 'The companion is off. The Companion button at the top of TuffAgent turns it on.' } });
      return askHost(port, 'raycast', { method: `raycast.${m.method}` }, 15000, 'The companion didn’t answer in time.', done);
    }
    if (m.from === 'bitwarden') {
      if (!on || !bw.on || !BITWARDEN.includes(m.method)) return done({ error: { message: 'Bitwarden is off. The Companion button at the top of TuffAgent turns it on.' } });
      return askHost(port, 'bitwarden', { method: `bw.${m.method}`, urls: m.urls, login: m.login, want: m.want, password: m.password }, LOGIN_MS, 'Bitwarden wasn’t unlocked in time.', done);
    }
    // The accounts can be asked for before one is chosen: that is how it is.
    if (!on || !op.on || !(op.account || m.method === 'accounts')) return done({ error: { message: '1Password is off. The Companion button at the top of TuffAgent turns it on.' } });
    // A companion that doesn't know of vaults would use them all.
    await askHost(port, m.method === 'accounts' ? 'accounts' : m.method === 'saved' || m.method === 'details' ? 'checkout' : op.vaults ? 'vaults' : '1password', { method: m.method, ...(op.keep ? { keep: true } : {}), ...(op.vaults ? { vaults: op.vaults.map((v) => v.id) } : {}), account: op.account, urls: m.urls, login: m.login, want: m.want }, LOGIN_MS, '1Password wasn’t unlocked in time.', done);
  }

  // ── MCP servers on this computer (mcp.js): asked by the extension's own pages, never by agents ──
  function serversPage(port) {
    const page = token().slice(0, 12);
    let used = false;
    port.onMessage.addListener(async ({ n, op, client, server, message }) => {
      const done = (r) => { try { port.postMessage(r.error ? { n, error: r.error } : { n, result: r.result }); } catch {} };
      if (!['list', 'send', 'close'].includes(op)) return;
      if (!(await turn.catch(() => {}).then(read)).on) return done({ error: { message: 'The companion is off. The Companion button at the top of TuffAgent turns it on.' } });
      used ||= op === 'send';
      askHost(port, 'mcp', { method: `mcp.${op}`, session: page, client: String(client ?? ''), server, message }, SERVER_MS, 'It didn’t answer in time.', done).catch((e) => done({ error: { message: String(e?.message || e) } }));
    });
    port.onDisconnect.addListener(() => { if (used) try { host?.postMessage({ op: { id: '', method: 'mcp.close', session: page } }); } catch {} });
  }

  // ── Pairing: the user says yes or no in a window of the extension's ──
  let asking = null; // { id, c, name, reload, logins, setup, done, win }
  const denied = new Map();
  async function pair(c, name, reload, setup) {
    name = String(name ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 60) || 'Unnamed agent';
    const said = await consent(c, name, { reload, setup: setup ? { app: link.onepassword === true, free: false, pays: false } : null });
    const t = token(), hash = await hashOf(t), id = token().slice(0, 12);
    await edit((x) => { x.agents = [...x.agents, { id, name, hash, at: Date.now(), ...(reload ? { reload: true } : {}) }].slice(-50); });
    if (setup) await choose(id, said);
    setLink(link);
    return { token: t };
  }
  // What the user picked in the setup window: every switch as they left it.
  async function choose(id, { logins, free, pays }) {
    let paid = false;
    await edit((x) => { for (const a of x.agents) if (a.id === id) { paid = a.pays === true; if (free) a.trusted = a.free = true; else delete a.free; if (pays) a.trusted = a.pays = true; else delete a.pays; } });
    if (!free || (paid && !pays)) unfree(id);
    if (!link.onepassword) return;
    if (logins) { await edit((x) => { x.op = { ...x.op, on: true, keep: true }; }); await findAccount().catch(() => {}); }
    else await loginsOff();
    setLink(link);
  }
  // Taken back, it holds for runs that are going too: they ask again, or are stopped.
  function unfree(id) { for (const r of runs.values()) if (r.agent === id && isLive(r)) order(r, { op: 'untrust' }).catch(() => end(r)).catch(() => {}); }
  async function loginsOff() {
    const conf = await edit((x) => { x.op = { ...x.op, on: false }; });
    if (conf.op.keep) letGo();
    return conf;
  }
  // The companion stops holding on to 1Password.
  function letGo() { try { host?.postMessage({ op: { id: '', method: 'keep' } }); } catch {} }
  // The account in use, or the only one there is.
  async function findAccount() {
    const { op } = await turn.catch(() => {}).then(read);
    if (op.account) return op;
    const { result, error } = await hostSays('accounts', { method: 'accounts' }, 'Your 1Password account wasn’t found in time.');
    if (error) throw new Refusal(error.message, 'account');
    const all = result?.accounts || [];
    if (all.length !== 1) throw new Refusal(`${all.length ? '1Password has more than one account' : 'No 1Password account was found'}. Choose it once with the Companion button at the top of TuffAgent.`, 'account');
    const account = String(all[0].id ?? '');
    return (await edit((x) => { x.op = { ...x.op, account, name: String(all[0].name ?? '') || account }; })).op;
  }
  // Whether 1Password answers. It asks the user first, unless it still remembers their yes.
  const tryLogins = (op, late = HOST_MS) => hostSays(op.vaults ? 'vaults' : '1password', { method: 'check', account: op.account, ...(op.keep ? { keep: true } : {}), ...(op.vaults ? { vaults: op.vaults.map((v) => v.id) } : {}) }, '1Password wasn’t unlocked in time.', late);
  const setupOf = async (agent) => {
    const { op, agents } = await turn.catch(() => {}).then(read), a = agents.find((x) => x.id === agent.id) || {};
    return { app: link.onepassword === true, onepassword: op.on === true, trusted: a.trusted === true, free: a.trusted === true && a.free === true, pays: a.trusted === true && a.pays === true };
  };
  // Asks the user, in a window of its own: whether to let the agent in or, with `logins`, whether it may
  // turn on 1Password; with `setup`, everything it needs is asked at once, and what the user picked is returned.
  // Anything but a yes is thrown.
  async function consent(c, name, { reload = false, logins = false, setup = null } = {}) {
    const what = logins ? `1password ${name}` : setup ? `setup ${name}` : name;
    const no = `The user didn’t allow “${name}”${logins ? ' to turn on 1Password' : ''}. Don’t ask again unless they tell you to.`;
    if (asking) throw new Refusal(`The user is being asked about “${asking.name}”. Try again once they have answered.`, 'busy');
    if (Date.now() - (denied.get(what) || 0) < DENIED_MS) throw new Refusal(no, 'denied');
    const id = token().slice(0, 12);
    let timer;
    const ok = await new Promise((done) => {
      asking = { id, c, name, reload, logins, setup, done, win: null };
      timer = setTimeout(() => done(false), PAIR_MS);
      const url = chrome.runtime.getURL(`src/panel/pair.html?ask=${id}`);
      chrome.windows.create({ url, type: 'popup', width: 420, height: setup ? 480 : 300, focused: true })
        .then((w) => { if (asking?.id === id) asking.win = w?.id ?? null; else if (w?.id != null) chrome.windows.remove(w.id).catch(() => {}); }, () => done(false));
    });
    clearTimeout(timer);
    const { win } = asking;
    asking = null;
    if (win != null) chrome.windows.remove(win).catch(() => {});
    // null: the one asking left, so there is nobody to give a token to.
    if (!ok) { if (ok === false) denied.set(what, Date.now()); throw new Refusal(no, 'denied'); }
    denied.delete(what);
    return ok;
  }
  chrome.windows?.onRemoved?.addListener((id) => { if (asking && asking.win === id) asking.done(false); });

  // The window a run's page goes in: the last used, never the pairing window. Tuff calls that one
  // "normal" too, and runs started while it was open went away with it.
  async function homeWindow() {
    const fits = (w) => w && !w.incognito && w.id !== asking?.win;
    const last = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
    if (fits(last)) return last;
    return (await chrome.windows.getAll({ windowTypes: ['normal'] }).catch(() => [])).find(fits) || null;
  }

  // ── Runs ──
  const runs = new Map(); // id → { id, agent, prompt, url, limits, made, status, …what the page last said, told }
  const pages = new Map(); // id → the run page's port
  const waits = new Set(); // { c, run, step, go }
  const orders = new Map(); // an order given to a page → { ok, no }
  const loaded = Promise.resolve(session?.get(RUNS)).then((s) => { for (const r of s?.[RUNS] || []) if (!runs.has(r.id)) runs.set(r.id, r); }).catch(() => {});
  let kept = '';
  function keep() {
    const list = [...runs.values()];
    for (const r of list.filter((x) => !isLive(x)).slice(0, -KEEP)) { runs.delete(r.id); session?.remove?.(FILES + r.id)?.catch?.(() => {}); }
    // Not at every step: only what a restarted worker can't get from the page.
    const now = JSON.stringify(list.map((r) => [r.id, r.status, r.ask?.key]));
    if (now === kept) return;
    kept = now;
    session?.set({ [RUNS]: [...runs.values()] }).catch(() => {});
  }
  const shown = ({ agent, by, told, page, limits, made, keepTab, startUrl, ...r }) => r;
  function update(r, said) {
    if (!isLive(r)) return;
    Object.assign(r, said);
    if (!isLive(r)) { r.ask = null; r.step = r.vault = ''; r.code = null; }
    keep();
    for (const w of [...waits]) if (w.run === r.id && (worthTelling(r) || moved(r, w.step))) w.go();
  }
  // Something the agent hasn't been told: the end, or a stop it needs to know of.
  const worthTelling = (r) => !isLive(r) || (!!r.ask && r.ask.key !== r.told);
  // For one that wants to hear of each step: it is no longer where it was.
  const moved = (r, step) => step != null && (r.steps || 0) !== step;
  const tell = (r) => { r.told = r.ask?.key || ''; return shown(r); };
  function hungUp(c) {
    leaveWaits(c);
    if (asking?.c === c) asking.done(null);
  }
  function mine(agent, id) {
    const r = runs.get(String(id ?? ''));
    if (!r || r.agent !== agent.id) throw new Refusal(`There is no run ${String(id ?? '').slice(0, 40)}. The browser keeps the last ${KEEP}, until it is closed.`, 'unknown');
    return r;
  }
  // Tells a run's page to do something, and waits until it has.
  function order(r, o) {
    const port = pages.get(r.id);
    if (!isLive(r)) return Promise.reject(new Refusal(`That run is over (${r.status}).`, 'over'));
    if (!port) return Promise.reject(new Refusal('That run is still starting. Try again in a moment.', 'starting'));
    const n = token().slice(0, 12);
    return new Promise((ok, no) => {
      const timer = setTimeout(() => { orders.delete(n); no(new Refusal('The run’s page didn’t answer.')); }, 15000);
      orders.set(n, { ok: (v) => { clearTimeout(timer); ok(v); }, no: (e) => { clearTimeout(timer); no(e); }, run: r.id });
      port.postMessage({ ...o, n });
    });
  }
  // Stops a run, whatever it is doing. One whose page isn't here yet finds that out when it asks.
  async function end(r) {
    if (!isLive(r)) return;
    if (pages.has(r.id)) await order(r, { op: 'stop' }); else update(r, { status: 'stopped' });
  }
  const limit = (v, what) => {
    if (v == null) return 0;
    if (!Number.isFinite(+v) || +v <= 0) throw new Refusal(`${what} needs a number above 0.`);
    return +v;
  };
  const METHODS = {
    async run(agent, p) {
      const prompt = String(p.prompt ?? '').trim();
      if (!prompt) throw new Refusal('Say what it should do.');
      if (prompt.length > PROMPT_CHARS) throw new Refusal(`Keep the task under ${PROMPT_CHARS} characters.`);
      let url = '';
      if (p.url) {
        try { url = new URL(String(p.url)); } catch { throw new Refusal('url isn’t a web address. Give it in full, like https://example.com.'); }
        if (!/^https?:$/.test(url.protocol)) throw new Refusal('url has to start with http:// or https://.');
        url = url.href;
      }
      const limits = { cost: limit(p.max_cost, 'max_cost'), minutes: limit(p.max_minutes, 'max_minutes') };
      if ([...runs.values()].filter(isLive).length >= MAX_RUNS) throw new Refusal(`${MAX_RUNS} runs are going already. Wait for one to finish, or stop one.`, 'busy');
      const r = { id: `r${token().slice(0, 10)}`, agent: agent.id, by: agent.name, prompt, startUrl: url, limits, keepTab: p.keep_tab === true, made: Date.now(), status: 'starting' };
      runs.set(r.id, r);
      keep();
      try {
        const page = chrome.runtime.getURL(`src/panel/sidepanel.html?run=${r.id}`);
        const win = await homeWindow();
        if (win) r.page = (await chrome.tabs.create({ url: page, active: false, windowId: win.id }))?.id;
        else r.page = (await chrome.windows.create({ url: page, focused: false }))?.tabs?.[0]?.id;
      } catch (e) { update(r, { status: 'failed', error: `Couldn’t open a tab: ${e?.message || e}` }); }
      setTimeout(() => { if (r.status === 'starting' && !pages.has(r.id)) update(r, { status: 'failed', error: 'The run’s page didn’t open.' }); }, 30000);
      return tell(r);
    },
    async runs(agent) {
      return { runs: [...runs.values()].filter((r) => r.agent === agent.id).reverse().map(shown) };
    },
    async wait(agent, p, c) {
      const r = mine(agent, p.id), ms = Math.min(55, Math.max(0, +p.seconds || 0)) * 1000, step = Number.isFinite(p.step) ? p.step : null;
      if (ms && !worthTelling(r) && !moved(r, step)) {
        const left = await new Promise((done) => {
          const w = { c, run: r.id, step, go: (gone = false) => { clearTimeout(timer); waits.delete(w); done(gone); } };
          const timer = setTimeout(() => w.go(), ms);
          waits.add(w);
        });
        // It wasn't told, so the next one to ask is.
        if (left) throw new Refusal('The connection was closed.', 'gone');
      }
      return tell(r);
    },
    // What the run's page shows now. The run's page refuses while the page is the user's.
    async look(agent, p) {
      // Or, with goods, the products it put in a cart.
      if (p.goods === true) {
        const seen = (await order(mine(agent, p.id), { op: 'look', goods: true })) || {};
        return { goods: seen.goods === true, image: seen.goods === true ? String(seen.image || '') : '', name: String(seen.name || '').slice(0, 300) };
      }
      const { image, tabs } = (await order(mine(agent, p.id), { op: 'look' })) || {};
      return { image: String(image || ''), tabs: Array.isArray(tabs) ? tabs : [] };
    },
    // A file the run made, a part at a time.
    async file(agent, p) {
      const r = mine(agent, p.id), name = String(p.name ?? ''), at = Math.max(0, Math.trunc(+p.at) || 0);
      const listed = (r.files || []).find((f) => f.name === name);
      if (!listed) throw new Refusal(`That run has no file called ${name.slice(0, 80)}.${r.files?.length ? ` It made: ${r.files.map((f) => f.name).join(', ')}.` : isLive(r) ? ' Its files are there once it has finished.' : ''}`, 'unknown');
      const kept = await session?.get(FILES + r.id), all = kept?.[FILES + r.id] || {};
      const f = Object.hasOwn(all, name) ? all[name] : null;
      if (!f) throw new Refusal('The browser no longer has that file at hand. The user can find it in TuffAgent’s History.', 'unknown');
      return { name, mime: f.mime, data: f.data.slice(at, at + FILE_PART), more: at + FILE_PART < f.data.length };
    },
    async steer(agent, p) {
      const r = mine(agent, p.id), text = String(p.text ?? '').trim().slice(0, PROMPT_CHARS);
      if (!text) throw new Refusal('Say what to tell it.');
      await order(r, { op: 'steer', text });
      return shown(r);
    },
    async answer(agent, p) {
      const r = mine(agent, p.id), answers = (Array.isArray(p.answers) ? p.answers : [p.answers]).map((x) => String(x ?? '').trim().slice(0, 2000));
      if (r.code && answers.length === 2 && answers[1] === r.code.key) {
        // A code the site sent (signin.js), from an agent the user trusts. Only for the form that waits for it now,
        // and into it alone: it isn't kept here or shown to a model.
        const [word] = answers, said = /^(?:looking|none)$/i.test(word) ? word.toLowerCase() : '';
        if (!agent.trusted) throw new Refusal('Only an agent the user trusts can give a code.', 'user');
        if (!said && !/^(?=.*\d)[A-Za-z0-9]{4,10}$/.test(word)) throw new Refusal('That isn’t a code.');
        await order(r, { op: 'code', key: r.code.key, said, code: said ? '' : word });
        return shown(r);
      }
      if (r.status === 'approval') {
        // From an agent the user trusts, about money only with the switch for that, and only for the very question it was shown.
        // The MCP server doesn't show the key, so that a model can't say yes by itself.
        const [word, key, more] = answers, ok = /^approve$/i.test(word);
        if (!agent.trusted || !r.ask?.answerable || (r.ask.money && !agent.pays)) throw new Refusal('Only the user can approve that, in the browser.', 'user');
        // What to fill in comes with the yes (checkout.js), and goes to the run's page alone.
        let fill = null;
        if (ok && r.ask.wants) { try { fill = JSON.parse(more); } catch {} }
        if (answers.length !== (ok && r.ask.wants ? 3 : 2) || (ok && r.ask.wants && (!fill || typeof fill !== 'object')) || !(ok || /^deny$/i.test(word)) || !key || key !== r.ask.key) throw new Refusal('Only the user can approve that. To pass on their word, give Approve or Deny and then the key of what is asked now.', 'user');
        await order(r, { op: 'approve', key, ok, ...(fill ? { fill } : {}) });
        return shown(r);
      }
      if (!answers.some(Boolean)) throw new Refusal('answers is empty.');
      await order(r, { op: 'answer', answers });
      return shown(r);
    },
    async pause(agent, p) { const r = mine(agent, p.id); await order(r, { op: 'pause' }); return tell(r); },
    async resume(agent, p) { const r = mine(agent, p.id); await order(r, { op: 'resume' }); return shown(r); },
    // Whether TuffAgent uses 1Password, and its switch, for an agent whose user has it in front of them when
    // the browser isn't (TuffAssistant on their phone). Off is at once; on is the user's to say, here. The agent
    // hears that it is on and whether it works: no account, vault or login.
    async logins(agent, p, c) {
      const isOn = ({ op }) => op.on === true && !!op.account;
      const now = () => turn.catch(() => {}).then(read);
      let conf = await now(), problem = '';
      if (p.onepassword === false && conf.op.on) conf = await loginsOff();
      else if (p.onepassword === true && !isOn(conf)) {
        if (!link.onepassword) throw new Refusal('The 1Password app isn’t on this computer.');
        await consent(c, agent.name, { logins: true });
        await findAccount();
        conf = await edit((x) => { x.op = { ...x.op, on: true }; });
        // 1Password asks too, and may need a setting of its own. It stays on, as when turned on in the sheet.
        problem = (await tryLogins(conf.op)).error?.message || '';
      } else return { onepassword: isOn(conf) };
      setLink(link);
      return { onepassword: isOn(conf), ...(problem ? { problem: String(problem) } : {}) };
    },
    // Everything an agent's user has to do once, and how far it is. `ask` opens the window with both switches; `check` tries
    // 1Password, which may ask the user itself. With neither it only looks, and nothing opens.
    async setup(agent, p, c) {
      if (p.ask === true) await choose(agent.id, await consent(c, agent.name, { setup: { app: link.onepassword === true, free: agent.free === true, pays: agent.pays === true } }));
      const now = await setupOf(agent);
      if (p.check !== true || !now.onepassword || !now.app) return now;
      try {
        const { error } = await tryLogins(await findAccount(), LOGIN_MS);
        return { ...now, works: !error, ...(error ? { problem: String(error.message || ''), code: String(error.code || 'failed') } : {}) };
      } catch (e) { return { ...now, works: false, problem: String(e.message), code: String(e.code || 'failed') }; }
    },
    // Starts the extension again, for an agent that changes its source and tries the change. Only
    // where the user allowed it when pairing, and never under a run: anyone's.
    async reload(agent) {
      if (!agent.reload || !UNPACKED) throw new Refusal('The user hasn’t allowed this agent to reload TuffAgent.', 'user');
      const live = (await session?.get(null)) || {}, now = Date.now();
      if ([...runs.values()].some(isLive) || Object.entries(live).some(([k, v]) => k.startsWith('liveRun:') && now - v?.at < 75000)) throw new Refusal('TuffAgent is working on something. Try again once it has finished.', 'busy');
      setTimeout(() => chrome.runtime.reload(), 300);
      return { reloading: true };
    },
    async stop(agent, p) {
      const r = mine(agent, p.id);
      await end(r);
      return tell(r);
    },
  };

  // ── The extension's own pages ──
  const FIELDS = ['status', 'step', 'steps', 'cost', 'seconds', 'title', 'url', 'plan', 'ask', 'vault', 'code', 'answer', 'error', 'files', 'chat'];
  async function runPage(port, id) {
    await loaded;
    const r = runs.get(id);
    if (!r || !isLive(r)) { port.postMessage({ op: 'gone' }); return; }
    pages.set(id, port);
    const trust = turn.catch(() => {}).then(read).then((c) => c.agents.find((a) => a.id === r.agent && a.trusted === true), () => null);
    port.onMessage.addListener((m) => {
      if (m.state) update(r, Object.fromEntries(FIELDS.filter((k) => k in m.state).map((k) => [k, m.state[k]])));
      const o = m.n && orders.get(m.n);
      if (o) { orders.delete(m.n); if (m.error) o.no(new Refusal(String(m.error))); else o.ok(m.value); }
    });
    trust.then((t) => { try { port.postMessage({ spec: { id, by: r.by, prompt: r.prompt, url: r.startUrl, limits: r.limits, keepTab: r.keepTab, trusted: !!t, free: t?.free === true, pays: t?.pays === true } }); } catch {} });
    port.onDisconnect.addListener(() => {
      if (pages.get(id) !== port) return;
      pages.delete(id);
      for (const [n, o] of orders) if (o.run === id) { orders.delete(n); o.no(new Refusal('The run’s page was closed.')); }
      // It connects again at once if only the connection went.
      setTimeout(() => { if (!pages.has(id)) update(r, { status: 'stopped', error: 'Its page in the browser was closed.' }); }, 3000);
    });
  }
  async function settingsPage(port, m) {
    panels.add(port);
    if (m.op === 'set') {
      await edit((c) => { c.on = m.on === true; });
      if (m.on === true) await connect(); else await disconnect();
    } else if (m.op === '1password') {
      let kept;
      // Nothing awaited before this: a question about logins right behind it has to find it done.
      await edit((c) => {
        kept = c.op.keep;
        const account = String(m.account ?? '').trim().slice(0, 100);
        // Kept until they are changed, or the account is.
        const given = m.vaults === undefined ? (c.op.account === account ? c.op.vaults : null) : m.vaults;
        const vaults = Array.isArray(given) && given.map((v) => ({ id: String(v?.id ?? ''), name: String(v?.name ?? '').slice(0, 100) })).filter((v) => v.id);
        c.op = { on: m.on === true, account, name: String(m.name ?? '').trim().slice(0, 100) || account, ...(vaults ? { vaults } : {}), ...((m.keep === undefined ? c.op.keep : m.keep) === true ? { keep: true } : {}) };
      });
      if (kept && (m.on !== true || m.keep === false)) letGo();
    } else if (m.op === 'bitwarden') {
      await edit((c) => { c.bw = { on: m.on === true }; });
      // Off, the companion forgets the key to it.
      if (m.on !== true) try { host?.postMessage({ op: { id: '', method: 'bw.lock' } }); } catch {}
    } else if (m.op === 'forget') {
      await edit((c) => { c.agents = c.agents.filter((a) => a.id !== m.id); });
      for (const r of runs.values()) if (r.agent === m.id) end(r).catch(() => {});
    } else if (m.op === 'trust') {
      await edit((c) => { for (const a of c.agents) if (a.id === m.id) { if (m.on === true) a.trusted = true; else { delete a.trusted; delete a.free; delete a.pays; } } });
      // Taken back, it holds for what is going on now too: a run that can't be told is stopped.
      if (m.on !== true) unfree(m.id);
    } else if (m.op === 'free') {
      await edit((c) => { for (const a of c.agents) if (a.id === m.id) { if (m.on === true) a.trusted = a.free = true; else delete a.free; } });
      if (m.on !== true) unfree(m.id);
    } else if (m.op === 'pays') {
      await edit((c) => { for (const a of c.agents) if (a.id === m.id) { if (m.on === true) a.trusted = a.pays = true; else delete a.pays; } });
      if (m.on !== true) unfree(m.id);
    } else if (m.op === 'update') {
      // It looks for a newer one now. Put in, its beats say `replaced`, and the rest is as above.
      if (link.state === 'connected' && link.can.includes('update')) try { host?.postMessage({ op: { id: '', method: 'update' } }); } catch {}
    } else if (m.op === 'again') {
      // An older companion is connected and is being replaced.
      await startAgain();
    } else if (m.op === 'status') {
      // Installed since, perhaps.
      if (!host) await connect();
    }
    port.postMessage({ status: await status() });
  }
  chrome.runtime.onConnect?.addListener((port) => {
    // Content scripts have the extension's id too: only its own pages may talk here.
    if (!/^companion/.test(port.name)) return;
    if (port.sender?.id !== chrome.runtime.id || !String(port.sender?.url || '').startsWith(chrome.runtime.getURL(''))) { port.disconnect(); return; }
    if (port.name.startsWith('companion-run:')) { runPage(port, port.name.slice('companion-run:'.length)); return; }
    if (port.name.startsWith('companion-pair:')) {
      const id = port.name.slice('companion-pair:'.length);
      if (asking?.id !== id) { port.postMessage({ gone: true }); return; }
      port.postMessage({ name: asking.name, reload: asking.reload, logins: asking.logins, ...(asking.setup ? { setup: asking.setup } : {}) });
      port.onMessage.addListener((m) => { if (asking?.id === id) asking.done(m.ok === true && { logins: m.logins === true, free: m.free === true, pays: m.pays === true }); });
      return;
    }
    if (port.name === 'companion-logins') { port.onMessage.addListener((m) => { loginsPage(port, m).catch(() => port.disconnect()); }); return; }
    if (port.name === 'companion-mcp') { serversPage(port); return; }
    if (port.name !== 'companion') return;
    port.onMessage.addListener((m) => { settingsPage(port, m).catch((e) => { try { port.postMessage({ error: String(e?.message || e) }); } catch {} }); });
    port.onDisconnect.addListener(() => panels.delete(port));
  });
  chrome.storage.onChanged?.addListener(() => {});
  chrome.alarms?.onAlarm.addListener((a) => { if (a.name === ALARM) connect().catch(() => {}); });
  // Each time this script starts, which it does with the browser (background.js onStartup).
  connect().catch(() => {});
})();
