// Browser tools. Everything here runs in the side panel and talks to Chrome
// APIs directly, so each action is a single round trip. 
import { CAN_DEBUG, FIREFOX } from '../panel/compat.js';
import '../content/keys.js';
import { mdToHtml, htmlToText } from '../formats/docmd.js';
import { PACKS, packOf, packsForUrl, packTools, isMore, unwrapMore, moreText } from '../../sites/index.js';
import { callKind } from '../agent/converge.js';
import { consultTool, runConsult } from '../llm/consult.js';
import { findFile, readText, cleanText, CONTEXT_MAX_CHARS } from '../agent/context.js';
import { validateTextOutput, normalizeImageFilename, formatBytes } from '../formats/outputs.js';
import { planBatch, cutPlan, PICKED, batchRefs, stepPoints, BATCH_BREAK, BATCH_MAX, BATCH_TOOLS } from '../agent/batch.js';
import { createCallGuard, isReadOnlyCall } from '../agent/guard.js';
import { cleanExpect, validateExpect, evaluateExpect, formatExpectReport, expectSchemaFor, expectBatchStepSchema } from '../agent/expect.js';
import { PlanStore, PLAN_LIMITS } from '../agent/plan.js';
import { searchUrl, searchedOn } from '../agent/prompt.js';
import { readUrls, wantedUrls, READ, setPdfExtractor, setOfficeExtractor, pageBody } from './reader.js';
import { youtubeVideoId, fetchYouTubeTranscript, readTranscriptPanel } from './youtube.js';
import { pdfText, pdfScans } from '../formats/pdftext.js';
import { readableKind } from '../panel/inputs.js';
import { officeKind, officeText } from '../formats/office.js';
import { isPdfTab, pdfGetText, pdfView, resetPdfCache } from '../formats/pdftab.js';
// get_text urls reads PDFs with the same extractor as PDF tabs, page-marked the same way.
setPdfExtractor(async (bytes, { signal }) => {
  const { pages, info } = await pdfText(bytes, { maxPages: 200, signal });
  const text = pages.map((t, i) => `[page ${i + 1} of ${info.pages}]\n${t}`).join('\n\n');
  return { text, title: info.title || undefined, pages: info.pages };
});
setOfficeExtractor(officeText);
import { createFrames, refPrefix, chainRule } from './frames.js';
import { TableCollector, rowSpans } from './tables.js';
import { debuggerClaims } from '../storage/shared.js';
import { recallChats } from '../storage/chats.js';
import { localTransport } from '../agent/companion.js';
import { McpClient, localName, LOCAL_CALL_MS, LOCAL_FIRST_MS, namedTools, offeredTools, mcpToolDefs, mcpResult, mcpAsks, isMcpTool } from '../agent/mcp.js';
import { NO_CHANGE, PanLog, SnapshotDeltas, viewPageUrl, ViewRegistry, sameView, sameViewExceptLayout, staleButUnchanged, visualError, validateViewArgs, validateBurstArgs, validateRepeatArgs, validateDragPathsArgs, coordinateView, mapPoint, mapRegion, skippedView, validateRegion, validateRegions, checkedFullPageSize, captureOutputSize } from './visual.js';
import { cleanQuestions, answerText } from '../agent/ask.js';
import { signInTool, signIn, scrub, hide, forgetSecrets } from '../agent/signin.js';
import { fillTool, fillSaved } from '../agent/checkout.js';
import * as SECRETS from '../agent/secrets.js';
import { confirmMode, labelAsks, enterAsks, keyChunks, jsAsks, dialogAsks, checkoutUrl, secretAsks, SECRET_NAMES, siteRuleFor, mutates, blockedText, readOnlyText, siteOf, credentialsFor, injectionNote, crossSiteTracker, outgoingText } from '../agent/safety.js';
import { HUMAN_TYPE_DEFAULTS, cleanHumanType, planTextOps, planMarkdownOps, estimateOpsMs, normalizeSteps, simulateSteps, pauseScaleOf, STEP_MAX, WPM_MIN, WPM_MAX } from './humantype.js';
import { isGdocsUrl, gdocsHumanText, gdocsHumanPosition, gdocsHumanMarkEdited } from '../../sites/gdocs.js';

export const agent = {
  tabId: null,
  windowId: null,
  trusted: false,
  overlay: true,
  // Single-tab mode: when set, the agent can only see and act on this tab
  // (even while it sits in the background as the user browses other tabs).
  lockedTabId: null,
  lockedAt: 0,
  // Monitored mode: whenever the agent moves to work in another tab, that tab
  // is brought to the front so the user always sees what it is doing.
  follow: false,
  // The tab the user was last brought to (reset at the start of each run).
  shown: null,
  // Incremented on non-gdocs mutating tools and run resets so the Docs pack invalidates cached exports.
  editSeq: 0,
  // What the page pill says while a tool runs (set by the panel per step).
  label: '',
  // The pill's Stop and Take over buttons (content.js fx): { key, paused, glow } for
  // this run (glow: the accent the page highlight takes), key a random one the panel checks presses against; null: none.
  pill: null,
  touched: new Set(),
  // The expert model the consult tool asks (set by the panel per run; null when off).
  consult: null,
  // Realistic typing defaults from Settings › Browsing › Realistic typing (humantype.js).
  humanType: { ...HUMAN_TYPE_DEFAULTS },
  // async ({ action, site }) => approved? The run waits on the user's answer.
  // The panel always sets it: some asks (a disk path to upload, a password the
  // user didn't give) happen whatever `confirm` says. null (tests, no panel):
  // nothing asks, and an upload from a disk path is refused.
  approve: null,
  // What the run put in a cart ({ src, name, img }), for a run another agent started; null otherwise (goodsView).
  goods: null,
  // async (questions) => answers (one { picked, other } per question), or null
  // when the user skipped them. The run waits on the user. null (tests, no
  // panel): ask_user is refused.
  ask: null,
  // { name, find, get, choose }: logins from 1Password or Bitwarden, through the optional companion
  // (signin.js; set by the panel per run). null: sign_in isn't offered.
  logins: null,
  // async ({ reason, secrets, site }) => a value (or '') for each, or null when the user skipped it
  // (secrets.js; set by the panel per run). null: ask_secret isn't offered.
  askSecret: null,
  // Settings › Access › Permission: 'off' | 'risky' | 'all' (safety.js).
  confirm: 'risky',
  // Settings › Browsing › Site rules, [{ host, rule: 'blocked' | 'readonly' }].
  siteRules: [],
  // Settings › Browsing › Run JavaScript: off removes run_js.
  runJs: true,
  // What the user typed in this chat (string, or a function returning it):
  // with Full Access, one the user didn't give is noted in the log (unasked).
  userText: '',
  // Whether the model can see images (set by the panel per run).
  vision: true,
  // Cookie banners (Settings › Browsing): 'reject' declines where a banner offers
  // it and never accepts, 'accept' accepts, 'off' leaves them to the model.
  consent: 'reject',
  // Search engine for a plain-text navigate (Settings › Browsing; prompt.js SEARCH_ENGINES).
  search: 'google',
  // Files the user attached for this run, [{ id, name, content }], and the
  // names read_context has already returned in full this run.
  contextFiles: [],
  contextRead: new Set(),
  // Diagnostics: with this on, each tool result's metrics carry `trace`, the
  // page calls, DevTools commands and waits the call made with their ms
  // (scripts/bench-replay.mjs --trace). Off, it costs one check per call.
  trace: false,
};

// One list per exec(); steps of the tools that run at the same time (reads) may
// land in each other's list, which is fine for a diagnostic.
let tracing = null;
const traced = (what, t0) => { if (tracing) tracing.push([what, performance.now() - t0]); };
// "cs point 6 · cdp mouseMoved 3 · sleep 80 …", repeats folded ("cdp keyDown ×12 9").
export function traceText(list, total) {
  const out = [];
  let own = total;
  for (const [what, ms] of list) {
    own -= ms;
    const last = out.at(-1);
    if (last && last.what === what) { last.n++; last.ms += ms; } else out.push({ what, n: 1, ms });
  }
  const parts = out.map((x) => `${x.what}${x.n > 1 ? ` ×${x.n}` : ''} ${Math.round(x.ms)}`);
  // What is left is the panel's own work, and whatever overlapped is counted twice (shown as 0).
  parts.push(`rest ${Math.max(0, Math.round(own))}`);
  return parts.join(' · ');
}

// ── Ask before acting (safety.js has the policy) ──
// The approval mode while asking is possible: 'off', 'risky' or 'all'; null without a panel to ask.
const askMode = () => (agent.approve ? confirmMode(agent.confirm) : null);
const userText = () => { try { return String((typeof agent.userText === 'function' ? agent.userText() : agent.userText) ?? ''); } catch { return ''; } };
// Shows the Approve/Deny card and waits; a denial ends the call with `denied`.
// A control in an embedded frame belongs to the frame's site, not the page's.
// `at` is a tab id, a frame handle, or the URL the action goes to.
async function askUser(at, action, denied) {
  const tab = at == null ? null : typeof at === 'string' ? { url: at } : typeof at === 'object' ? at : await chrome.tabs.get(at).catch(() => null);
  // Full Access: nobody is asked, whatever it is. What would have been asked is only noted.
  if (askMode() === 'off') { agent.unasked?.({ action, site: hostOf(tab?.url || '') }); return; }
  // A frame's own address, and the page's around it.
  const around = tab?.tabId != null ? (await chrome.tabs.get(tab.tabId).catch(() => null))?.url : '';
  const ok = await agent.approve({ action, site: hostOf(tab?.url || '') }, [tab?.url, around]);
  if (!ok) throw new Error(`${denied} Don't do it another way: move on, or ask the user what they want instead.`);
}
// Sites where 'all' mode approved canvas clicks this run (asked once per site).
const canvasOk = new Set();
// Secrets they agreed to put into another site than the one they are from, as "name>site" (putSecrets).
const secretOk = new Set();
async function approveCanvas(at) {
  if (askMode() !== 'all') return;
  const tab = typeof at === 'object' ? at : await chrome.tabs.get(at).catch(() => null);
  const site = hostOf(tab?.url || '');
  if (canvasOk.has(site)) return;
  await askUser(at, 'Click on the drawing surface (asked once per site this run)', 'The user denied clicks on this drawing surface, so nothing was clicked.');
  canvasOk.add(site);
}

// Logins the user agreed to this run, each for one site (signin.js).
const loginOk = new Set();
// The card and address they agreed to this run, each for one site (checkout.js).
const savedOk = new Map();

// Text read on one site, put into another (B3): asked once per pair of sites a
// run, in 'risky' and 'all'. The tracker keeps what each site's pages showed.
const crossSite = crossSiteTracker();
const crossOk = new Set();
const siteOfUrl = (url) => { try { return siteOf(new URL(String(url)).hostname); } catch { return ''; } };
async function approveCrossSite(name, a) {
  const mode = askMode();
  if (!mode || mode === 'off') return;
  const text = outgoingText(name, a);
  if (!text) return;
  const destUrl = name === 'navigate' || name === 'tab_open' ? toUrl(a.url)
    : isMcpTool(name) ? mcpServerOf(name)?.url
    : (await chrome.tabs.get(agent.lockedTabId ?? (a.tab_id != null ? +a.tab_id : agent.tabId)).catch(() => null))?.url;
  const dest = siteOfUrl(destUrl);
  if (!dest) return;
  const from = crossSite.source(text, dest, userText());
  if (!from || crossOk.has(`${from}>${dest}`)) return;
  await askUser(destUrl, `Put text read on ${from} into ${dest} (asked once for these two sites this run)`,
    `The user denied putting text read on ${from} into ${dest}, so nothing was done.`);
  crossOk.add(`${from}>${dest}`);
}
// After a call: the page text it brought back, under the site it came from.
const NO_PAGE_TEXT = new Set(['checklist', 'output_file', 'read_context', 'request_help', 'ask_user', 'ask_secret', 'tabs_list', 'downloads', 'history_search', 'bookmarks', 'consult', 'tab_close', 'tab_group', 'clipboard']);
async function noteRead(name, a, r) {
  if (NO_PAGE_TEXT.has(name) || typeof r?.text !== 'string' || r.text.length < 40) return;
  if (name === 'get_text' && Array.isArray(a.urls)) { for (const u of a.urls) crossSite.remember(siteOfUrl(toUrl(u)), r.text); return; }
  const id = a.tab_id != null ? +a.tab_id : agent.tabId;
  if (id == null) return;
  crossSite.remember(siteOfUrl((await chrome.tabs.get(id).catch(() => null))?.url), r.text);
}

// Before a click on a send / pay / delete control (and, in 'all', submit, save,
// confirm… and the canvas): ask, and refuse unless the user approves. Nothing
// is clicked while the question is open.
async function approveRisk(at, a, label) {
  const mode = askMode();
  if (!mode || mode === 'off') return;
  const risk = label != null
    ? (labelAsks(label, mode) ? { what: `“${clip(label, 60)}”` } : null)
    : await cs(at, 'riskOf', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, selector: a.selector, x: a.x, y: a.y, mode });
  if (!risk) return;
  if (risk.canvas) return approveCanvas(at);
  await askUser(at, `Click ${risk.what}`, `The user denied clicking ${risk.what}, so nothing was clicked.`);
}

// type and paste: the real values of the placeholders in a text (secrets.js), for the document it goes into.
// One that is from another site asks first, once a run for each site.
const FILLED = Symbol('filled'), DRAWN = new Set(['gdocs', 'gsheets', 'gslides', 'canva']);
async function putSecrets(id, at, text, { html = false } = {}) {
  await SECRETS.ready;
  const { text: real, used } = SECRETS.fill(text, { html });
  if (!used.length) return null;
  const url = (typeof at === 'object' ? at.url : '') || (await chrome.tabs.get(id)).url || '', dest = siteOfUrl(url);
  const names = used.map((e) => SECRETS.spoken(e.name)).join(' and ');
  if (!dest) throw new Error(`The ${names} can only go into a web page, and this isn't one. Nothing was typed.`);
  // Drawn as a picture, text can't be covered in a screenshot.
  if (packsForUrl(url).some((p) => DRAWN.has(p.id))) throw new Error(`The ${names} would be in plain sight here: this app draws its text, so it can't be hidden. Nothing was typed. Tell the user where it is, so they can put it in themselves.`);
  for (const e of used) {
    if (e.from === dest || secretOk.has(`${e.name}>${dest}`)) continue;
    if (askMode()) await askUser(at, `Put the ${SECRETS.spoken(e.name)}${e.from ? ` from ${e.from}` : ''} into ${dest}`, `The user denied putting the ${SECRETS.spoken(e.name)} into ${dest}, so nothing was typed.`);
    secretOk.add(`${e.name}>${dest}`);
  }
  used.forEach((e) => SECRETS.typedInto(e, dest));
  return { text: real, seal: used.some((e) => SECRETS.weak(e.value)) };
}
// What a call brought back, with the secrets in it replaced by placeholders. New ones are taken from the page
// itself where there is one: a result can hold just the start of a long key.
async function hideSecrets(name, a, r, tabBefore) {
  await SECRETS.ready;
  const texts = [r.text, r.label, r.imageText, r.message].filter((t) => typeof t === 'string' && t);
  const own = isMcpTool(name) || ['output_file', 'checklist', 'ask_user', 'ask_secret'].includes(name);
  if (!own && texts.some((t) => SECRETS.fresh(t).length)) {
    const urls = name === 'get_text' ? wantedUrls(a) : [], id = resultTab(a, tabBefore);
    const page = !urls.length && !NO_PAGE.has(name) && name !== 'clipboard';
    if (page && id != null && !dialogs.has(id)) await veilCards(id, null);
    const site = page && id != null ? siteOfUrl((await chrome.tabs.get(id).catch(() => null))?.url) : urls.length === 1 ? siteOfUrl(toUrl(urls[0])) : '';
    for (const t of texts) for (const h of SECRETS.fresh(t)) if (!h.cut) SECRETS.keep(h.value, h.name, site);
  }
  const mask = (t) => SECRETS.mask(t, { script: name === 'run_js', find: !own });
  let changed = false;
  for (const k of ['text', 'label', 'imageText', 'message']) if (typeof r[k] === 'string' && r[k]) { const m = mask(r[k]); if (m !== r[k]) { r[k] = k === 'label' ? SECRETS.speak(m) : m; changed = true; } }
  const k = r instanceof Error ? 'message' : 'text';
  if (r[k]) r[k] += SECRETS.explain(r[k]);
  return changed;
}

// type: a password, card number or one-time code asks in 'risky' and 'all' (in
// 'off', askUser only notes one the user didn't give in the chat); Enter after it
// (submit:true) asks as key Enter does.
async function approveField(at, a) {
  const mode = askMode();
  if (!mode) return;
  const s = String(a.text ?? '');
  // A hidden secret's own question is where it goes (putSecrets).
  const secretCheck = !!s && !a[FILLED] && (mode !== 'off' || !userText().includes(s));
  const enterCheck = !!a.submit && mode !== 'off';
  if (!secretCheck && !enterCheck) return;
  const r = await cs(at, 'fieldRisk', { ref: a.ref, target: a.target, near: a.near, nth: a.nth }).catch(() => null);
  if (!r || typeof r !== 'object') return;
  if (secretCheck && secretAsks(r.secret, mode, s, userText())) {
    await askUser(at, `Type into the ${SECRET_NAMES[r.secret]} field ${r.what}`, `The user denied typing into ${r.what}, so nothing was typed.`);
  }
  if (enterCheck && enterAsks(r.enter, mode)) {
    await askUser(at, `Type, then press Enter in ${r.enter.what}`, `The user denied submitting ${r.enter.what}, so nothing was typed.`);
  }
}

// key: Enter or Space about to go to the named or focused element (keyRisk in
// content.js): on a button, link, menu item or option it is judged as a click
// there; in a field, Enter by what it would send or submit. before: the keys
// of this call already sent.
async function approveKey(at, part, t = {}, before = '') {
  const mode = askMode();
  if (!mode || mode === 'off' || !part.act) return;
  let r = await cs(at, 'keyRisk', { ...t, key: part.act, shift: part.shift }).catch(() => null);
  // Keys already went in: a page that no longer answers may be a new one, which the rest was not written for.
  if (r == null && before) throw new Error(`The page did not answer before ${part.keys}, so ${part.keys} and the keys after it were not pressed (${before} were). Read the page, then press what is still needed.`);
  if (!r || typeof r !== 'object') return;
  const name = part.act === 'enter' ? 'Enter' : 'Space';
  const sent = before ? ` (${before} were already pressed)` : '';
  if (r.enter && enterAsks(r.enter, mode)) {
    await askUser(at, `Press Enter in ${r.enter.what}`, `The user denied pressing Enter in ${r.enter.what}, so ${before ? 'it was not pressed' : 'no key was pressed'}${sent}.`);
  } else if (r.control && labelAsks(r.control.name, mode)) {
    await askUser(at, `Press ${name} on ${r.control.what}`, `The user denied pressing ${name} on ${r.control.what}, so ${before ? 'it was not pressed' : 'no key was pressed'}${sent}.`);
  }
}

// type with submit:true, trusted: Enter once the value is in, unless the field
// cannot submit with Enter or (asking on) the focus has left it since
// approveField judged it there (content.js enterBlock says which).
async function submitKey(id, at, f) {
  if (f.noEnter) return { tail: f.noEnter };
  const mode = askMode();
  const no = mode && mode !== 'off' ? await cs(at, 'submitBlock', { ref: f.ref, mode }).catch(() => ' — Enter was not pressed: the page did not answer') : '';
  if (no) return { tail: no };
  await cdpKeys(id, 'Enter');
  return { tail: ' and pressed Enter', pressed: true };
}

// ── Site rules (Settings › Browsing) ──
// Tool calls carry their name here (run sets it), so resolveTab can tell a
// read from an action. A symbol: it never reaches logs or JSON.
const TOOL = Symbol('tool');
async function siteGate(id, a) {
  const name = a?.[TOOL];
  if (!name || !agent.siteRules?.length) return;
  const t = await chrome.tabs.get(id).catch(() => null);
  const r = siteRuleFor(agent.siteRules, t?.url);
  if (!r) return;
  if (r.rule === 'blocked') throw new Error(blockedText(r.host));
  if (mutates(name, a)) throw new Error(readOnlyText(r.host, name));
}
// navigate / tab_open: never to a blocked site.
// Only web pages: a file, extension, data: or javascript: address is not one.
function webGate(url) {
  if (!/^(?:https?:\/\/|about:blank$)/i.test(url)) throw new Error(`Only http:// and https:// pages can be opened, not ${clip(url, 60)}. Nothing was opened.`);
  urlGate(url);
}
function urlGate(url) {
  const r = siteRuleFor(agent.siteRules, url);
  if (r?.rule === 'blocked') throw new Error(blockedText(r.host));
}
// An embedded frame is held to the rule for its own site (and those of the
// frames around it), as the tab is to the tab's (siteGate). args null: a read.
// Args without a tool name count as an action.
function frameGate(f, a) {
  const r = FR.ruleOf(f);
  if (!r) return;
  if (r.rule === 'blocked') throw new Error(`Frame ${f.prefix} is from ${r.host}. ${blockedText(r.host)}`);
  const name = a?.[TOOL];
  if (a && (!name || mutates(name, a))) throw new Error(`Frame ${f.prefix} is from ${r.host}. ${readOnlyText(r.host, name || 'that action')}`);
}
// Trusted input the browser routes into a frame itself: a press or wheel at a
// point, keys or text to whatever holds the focus. Read-only allows the wheel.
async function inputGate(tabId, method, p) {
  if (!agent.siteRules?.length || !method.startsWith('Input.')) return;
  const t = p.type;
  const kind = method === 'Input.insertText' || method === 'Input.imeSetComposition' ? 'keys'
    : method === 'Input.dispatchKeyEvent' ? (t === 'keyUp' ? null : 'keys')
      : method === 'Input.dispatchMouseEvent' ? (t === 'mousePressed' ? 'press' : t === 'mouseWheel' ? 'wheel' : null)
        : method === 'Input.dispatchDragEvent' ? (t === 'drop' ? 'press' : null)
          : method === 'Input.dispatchTouchEvent' ? (t === 'touchStart' ? 'press' : null) : null;
  if (!kind) return;
  const pt = p.touchPoints?.[0] || p;
  // Bounded: a page frozen by a dialog answers no script (the input then reports the dialog).
  const r = await within(kind === 'keys' ? FR.ruleAtFocus(tabId) : FR.ruleAtPoint(tabId, pt.x, pt.y), 3000).catch(() => null);
  if (kind === 'press') FR.pressed();
  if (!r || (r.rule === 'readonly' && kind === 'wheel')) return;
  const where = kind === 'keys' ? 'The keyboard focus is in' : `The point (${Math.round(pt.x)}, ${Math.round(pt.y)}) is on`;
  throw new Error(`${where} an embedded frame from ${r.host}. ${r.rule === 'blocked' ? blockedText(r.host) : readOnlyText(r.host, kind === 'keys' ? 'typing' : 'clicking')}`);
}
// Sites the run has opened (navigate, tab_open): background reads of them carry cookies.
const runSites = new Set();
const noteSite = (url) => { try { runSites.add(siteOf(new URL(url).hostname)); } catch {} };

// Files the user picked in the panel for this chat: [{ name, type, data (base64) }].
// upload attaches one by name (user_file) without asking. The panel calls this
// whenever the chat's picked files change, and with [] for a new chat.
let userFiles = [];
export function setUserFiles(files) {
  userFiles = (Array.isArray(files) ? files : [])
    .filter((f) => f && typeof f.name === 'string' && f.name.trim() && typeof f.data === 'string')
    .map((f) => ({ name: f.name.trim(), type: String(f.type || ''), data: f.data }));
}
// The text of a picked file, for read_context: a PDF's pages (marked like a PDF
// tab's) with any warnings, an Office file's text (office.js), or a text file decoded as UTF-8.
const USER_PDF_PAGES = 200;
export async function userFileText(name, signal) {
  const want = String(name || '').toLowerCase();
  const f = userFiles.find((x) => x.name.toLowerCase() === want);
  if (!f) throw new Error(`"${name}" is no longer attached to this chat.`);
  const bin = atob(f.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const capped = (t, notes = []) => {
    let text = cleanText(t);
    if (text.length > CONTEXT_MAX_CHARS) { notes.push(`Only the first ${CONTEXT_MAX_CHARS.toLocaleString('en-US')} characters are shown (the file has ${text.length.toLocaleString('en-US')}).`); text = text.slice(0, CONTEXT_MAX_CHARS).trimEnd() + '…'; }
    return (notes.length ? `[${notes.join(' ')}]\n\n` : '') + text;
  };
  const kind = readableKind(f);
  if (kind === 'office') {
    let got;
    try { got = await officeText(bytes, officeKind(f), { signal }); }
    catch (e) { if (signal?.aborted) throw e; throw new Error(`Couldn't read "${f.name}": ${e.message}. Ask the user to attach it as a PDF or paste its text instead.`); }
    const notes = got.warnings.map((w) => `${w[0].toUpperCase()}${w.slice(1)}.`);
    if (!got.text.trim()) notes.push('There is no text in this file: ask the user to paste its text, or attach it as images.');
    return capped(got.text, notes);
  }
  if (kind !== 'pdf') return capped(new TextDecoder().decode(bytes));
  let got;
  try { got = await pdfText(bytes, { maxPages: USER_PDF_PAGES, signal }); }
  catch (e) { if (e?.name === 'AbortError') throw e; throw new Error(`Couldn't read the PDF "${f.name}": ${e.message} Ask the user to paste its text instead.`); }
  const { pages, info, warnings } = got;
  const body = pages.map((t, i) => `[page ${i + 1} of ${info.pages}]\n${t.trim() || '(no text on this page)'}`).join('\n\n');
  // A file in the panel can't be screenshotted: its scanned pages come with this
  // result as pictures instead (F3), as many as fit, and the rest are named.
  const notes = warnings.map((w) => w.replace(/[:.]?\s*take a screenshot to read (?:it|them)\.?/gi, '.').replace(/\.\.$/, '.'));
  const scans = info.imagePages?.length ? await scanPictures(bytes, info.imagePages, signal) : { images: [], note: '' };
  if (scans.note) notes.push(scans.note);
  if (!info.textPages && !scans.images.length) notes.push('There is no text to read in this file: ask the user to paste its text, or attach the pages as images.');
  const text = capped(body, notes);
  return scans.images.length ? { text, images: scans.images } : text;
}

// Pages of a scanned PDF as JPEG data URLs, at most SCAN_PAGES of them and
// SCAN_EDGE pixels on the long side (a 300 dpi scan is ~3300 px: too many
// tokens, and no easier to read). Without OffscreenCanvas (a test runner) a
// JPEG goes as stored when it is small enough, and drawn samples are skipped.
const SCAN_PAGES = 6, SCAN_EDGE = 1600, SCAN_RAW_MAX = 1_500_000;
async function scanPictures(bytes, pages, signal) {
  const want = pages.slice(0, SCAN_PAGES);
  const got = await pdfScans(bytes, { pages: want, signal }).catch((e) => { if (e?.name === 'AbortError') throw e; return []; });
  const images = [], failed = [];
  for (const s of got) {
    try {
      const url = await scanUrl(s);
      if (url) images.push({ url, text: `Page ${s.page}: scanned image (${s.width}×${s.height}${s.partial ? ', damaged: part of it is missing' : ''}). Read it from this picture.` });
      else failed.push(s.page);
    } catch { failed.push(s.page); }
  }
  const parts = [];
  if (images.length) parts.push(`Page${images.length > 1 ? 's' : ''} ${images.map((i) => i.text.match(/\d+/)[0]).join(', ')} come with this result as pictures: read their text from them.`);
  if (failed.length) parts.push(`Page${failed.length > 1 ? 's' : ''} ${failed.join(', ')} could not be turned into pictures.`);
  if (pages.length > want.length) parts.push(`Scanned pages after page ${want.at(-1)} were not included (${pages.length - want.length} more): ask the user for them if they matter.`);
  return { images, note: parts.join(' ') };
}
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
async function scanUrl(s) {
  if (s.error) return null;
  const Canvas = globalThis.OffscreenCanvas;
  if (!Canvas || typeof createImageBitmap !== 'function') return s.jpeg && s.jpeg.length <= SCAN_RAW_MAX ? `data:image/jpeg;base64,${b64(s.jpeg)}` : null;
  let src;
  if (s.jpeg) src = await createImageBitmap(new Blob([s.jpeg], { type: 'image/jpeg' }));
  else {
    const rgba = new Uint8ClampedArray(s.width * s.height * 4);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += s.comps) {
      rgba[i] = s.samples[j]; rgba[i + 1] = s.samples[j + (s.comps === 3 ? 1 : 0)]; rgba[i + 2] = s.samples[j + (s.comps === 3 ? 2 : 0)]; rgba[i + 3] = 255;
    }
    src = new ImageData(rgba, s.width, s.height);
  }
  const k = Math.min(1, SCAN_EDGE / Math.max(s.width, s.height));
  const w = Math.max(1, Math.round(s.width * k)), h = Math.max(1, Math.round(s.height * k));
  const c = new Canvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  if (src instanceof ImageData) { const t = new Canvas(s.width, s.height); t.getContext('2d').putImageData(src, 0, 0); g.drawImage(t, 0, 0, w, h); }
  else { g.drawImage(src, 0, 0, w, h); src.close?.(); }
  const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
  return `data:image/jpeg;base64,${b64(new Uint8Array(await blob.arrayBuffer()))}`;
}

// Files output_file made, by name (newest wins), for upload output_file.
const madeFiles = new Map();
const MADE_MAX = 20;

export async function setLockedTab(tabId) {
  const prev = agent.lockedTabId;
  if (prev != null && prev !== tabId) {
    chrome.tabs.update?.(prev, { autoDiscardable: true })?.catch?.(() => {});
  }
  agent.lockedTabId = tabId ?? null;
  agent.lockedAt = tabId != null ? Date.now() : 0;
  if (tabId != null) {
    agent.tabId = tabId;
    chrome.tabs.update?.(tabId, { autoDiscardable: false })?.catch?.(() => {});
  }
}

// Monitored mode: bring the user's view to the tab the agent now works in.
// Only when the agent changes tabs, so a user who looks away mid-run is not
// pulled back while the agent keeps working in the same tab.
async function bringUser(id) {
  if (!agent.follow || agent.lockedTabId != null || agent.shown === id) return;
  agent.shown = id;
  const t = await chrome.tabs.get(id).catch(() => null);
  if (!t || t.active) return;
  await chrome.tabs.update(id, { active: true }).catch(() => {});
  if (agent.windowId != null && t.windowId !== agent.windowId) await chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
}

// The current run's stop signal. Once it fires, every tool call stops at its
// next step (sleep, page call or DevTools command) instead of finishing.
let runSignal = null;
// Take over (the user has the page, pauseTools … resumeTools): the same, and
// nothing at all goes to a page until the user lets the run go on. haltCtrl
// fires on a stop or a pause; a new one is made for each stretch of work.
let haltCtrl = null, paused = false, pausing = null;
// Pauses so far: a page call or DevTools command sent before one and answered
// after it belongs to a call that was cut off, and its caller must not go on.
let haltGen = 0;
const pausedError = () => Object.assign(new DOMException('Cut off: the user took over the page', 'AbortError'), { paused: true });
const stoppedError = () => (paused && !runSignal?.aborted ? pausedError() : new DOMException('Stopped', 'AbortError'));
const halted = () => !!runSignal?.aborted || paused;
// What work outside the page (fetches, PDFs, the expert, MCP servers) stops on: a stop or a take over.
const callSignal = () => haltCtrl?.signal || runSignal;
// Hard per-run loop guard and Docs failure circuit (guard.js).
const callGuard = createCallGuard();
export function resetCallGuard() { callGuard.reset(); }

export function bindRun(signal) {
  runSignal = signal;
  paused = false;
  haltCtrl = new AbortController();
  signal.addEventListener('abort', () => haltCtrl?.abort(), { once: true });
  ownInput.clear();
  pillLocks.clear();
  lookFirst.clear();
  pans.clear();
  cancelIdleDetach();
  viewCtx = null; // the last run's final tool position means nothing to this one
  agent.gdocsSelectAllTab = null;
  callGuard.reset();
  autoShots.clear();
  canvasOk.clear();
  crossSite.clear();
  crossOk.clear();
  mcpOk.clear();
  loginOk.clear();
  savedOk.clear();
  secretOk.clear();
  SECRETS.forgetTold();
  forgetSecrets();
  cardCodes.clear();
  runSites.clear();
  plan.beginTurn();
  signal.addEventListener('abort', () => { killJs(); }, { once: true });
}
const sleep = (ms) => new Promise((r, j) => {
  const s = callSignal();
  if (s?.aborted) return j(stoppedError());
  const t0 = performance.now();
  const on = () => { clearTimeout(t); j(stoppedError()); };
  const t = setTimeout(() => { s?.removeEventListener('abort', on); traced('sleep', t0); r(); }, ms);
  s?.addEventListener('abort', on, { once: true });
});
// Resolves with an AbortError once the run is stopped.
const whenStopped = (s) => new Promise((_, j) => {
  if (!s) return;
  if (s.aborted) j(stoppedError());
  else s.addEventListener('abort', () => j(stoppedError()), { once: true });
});
const clip = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');
const firstLine = (s) => String(s ?? '').split('\n')[0];
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

// ── Navigation tracking: lets clicks wait for DOMContentLoaded, not full load ──
const nav = new Map();
const navDone = (d) => {
  if (d.frameId !== 0) return;
  const n = nav.get(d.tabId);
  if (n) { n.pending = false; n.waiters.splice(0).forEach((f) => f()); }
};
// Each navigation gets an epoch, so one that starts and reaches
// DOMContentLoaded inside a click's settle still counts as a navigation.
chrome.webNavigation.onBeforeNavigate.addListener((d) => {
  // A page prerendering a link (search results do) is not the tab navigating.
  if (d.frameId !== 0 || d.documentLifecycle === 'prerender') return;
  const n = nav.get(d.tabId) || { waiters: [], epoch: 0 };
  n.pending = true; n.at = performance.now(); n.epoch = (n.epoch || 0) + 1; n.failed = false;
  nav.set(d.tabId, n);
  slowUrls.delete(d.tabId);
});
chrome.webNavigation.onDOMContentLoaded.addListener(navDone);
// A failed or aborted navigation (a download, a 204) leaves the old page in place.
chrome.webNavigation.onErrorOccurred.addListener((d) => {
  if (d.frameId === 0) { const n = nav.get(d.tabId); if (n) n.failed = true; }
  navDone(d);
});
chrome.webNavigation.onCompleted.addListener(navDone);
chrome.tabs.onRemoved.addListener((id) => {
  navDone({ tabId: id, frameId: 0 }); nav.delete(id); agent.touched.delete(id); views.clear(id); fullBaselines.delete(id);
  forgetTab(id);
});
// Single-page apps change the URL without loading a page.
const spaNav = (d) => {
  if (d.frameId !== 0) return;
  const n = nav.get(d.tabId) || { waiters: [] };
  n.spa = { at: performance.now(), url: d.url };
  nav.set(d.tabId, n);
};
chrome.webNavigation.onHistoryStateUpdated.addListener(spaNav);
chrome.webNavigation.onReferenceFragmentUpdated.addListener(spaNav);

// Tabs the page opens itself (target=_blank links, window.open) while an action runs.
const opened = [];
chrome.tabs.onCreated.addListener((t) => {
  opened.push({ id: t.id, opener: t.openerTabId, windowId: t.windowId, at: performance.now() });
  if (opened.length > 20) opened.shift();
});
// Downloads that began while an action ran (an export link, a "download" button):
// reported with that action's result, so the model doesn't spend a downloads
// round to learn whether the file came.
const downloadNotes = [];
chrome.downloads?.onCreated.addListener((d) => {
  downloadNotes.push({ at: performance.now(), d });
  if (downloadNotes.length > 20) downloadNotes.shift();
});
function downloadsStartedSince(t0) {
  const mine = downloadNotes.filter((x) => x.at >= t0);
  return mine.length ? '\n\n' + mine.map(({ d }) => `Download started: ${fmtDownload(d)}`).join('\n') : '';
}
// Track each window's current and previous active tab so single-tab mode can
// restore the user's focus if a background page triggers a popup/new tab.
const activeByWin = new Map();
chrome.tabs.onActivated?.addListener(({ tabId, windowId }) => {
  const prev = activeByWin.get(windowId);
  activeByWin.set(windowId, { cur: tabId, prev: prev && prev.cur !== tabId ? prev.cur : prev?.prev ?? null });
});

// A main-frame navigation began after t0, whether or not it has finished.
function navStartedSince(tabId, t0) {
  const n = nav.get(tabId);
  return !!(n && n.at >= t0 && !n.failed);
}
function waitNav(tabId, timeout = 8000) {
  const n = nav.get(tabId);
  if (!n?.pending) return Promise.resolve();
  return new Promise((r) => { n.waiters.push(r); setTimeout(r, timeout); });
}
// For actions we trigger ourselves (open/navigate): listen before acting. A
// same-document navigation (#hash, pushState) has no DOMContentLoaded, so it counts too.
function loaded(tabId, timeout = 8000) {
  let off;
  const p = new Promise((res) => {
    const f = (d) => { if ((d.tabId ?? d) === tabId && (d.frameId ?? 0) === 0) done(); };
    const u = (id, info) => { if (id === tabId && info.status === 'complete') done(); };
    const t = setTimeout(done, timeout);
    const evs = [chrome.webNavigation.onDOMContentLoaded, chrome.webNavigation.onErrorOccurred,
      chrome.webNavigation.onReferenceFragmentUpdated, chrome.webNavigation.onHistoryStateUpdated];
    // A tab that closes (a URL that became a download) is done loading too.
    const gone = (id) => { if (id === tabId) done(); };
    function done() {
      for (const ev of evs) ev.removeListener(f);
      chrome.tabs.onUpdated.removeListener(u);
      chrome.tabs.onRemoved?.removeListener(gone);
      clearTimeout(t); res();
    }
    off = done;
    for (const ev of evs) ev.addListener(f);
    chrome.tabs.onUpdated.addListener(u);
    chrome.tabs.onRemoved?.addListener(gone);
  });
  p.cancel = off;
  return p;
}

// ── Content-script bridge ──
function friendly(e) {
  const m = String(e?.message || e);
  if (/Cannot access|cannot be scripted|chrome:\/\/|extensions gallery|Cannot script|webstore/i.test(m))
    return new Error('This page is restricted (chrome://, Web Store, a browser PDF viewer, etc.) — scripts cannot read or click it. If it is a PDF, get_text and read_page still return its text and screenshot shows it; otherwise navigate to a normal web page.');
  if (FIREFOX && /Missing host permission/i.test(m))
    return new Error('TuffAgent is not allowed on this site. In Firefox, open about:addons › TuffAgent › Permissions and turn on "Access your data for all websites".');
  if (/No tab with id/i.test(m)) return new Error('That tab no longer exists. Call tabs_list.');
  if (/Frame with ID 0 was removed|frame was removed|navigated/i.test(m)) return null;
  return new Error(m);
}

// A page call that never returns (a frozen page, or an alert/confirm that
// blocks its scripts) must not hang the whole run.
const CS_TIMEOUT = 15000;
// Longest a wait may run (e.g. a video question that unlocks when the clip ends).
const WAIT_MAX = 300000;
// Fixed waits longer than this must say what they are waiting out.
const FIXED_WAIT_FREE = 8000;
function within(p, ms) {
  let t;
  const late = new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error('timeout'), { late: true })), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(t));
}

// A tab the browser has discarded or frozen (memory saver, a background tab)
// never answers a page call: after TAB_PROBE_MS of waiting, check, and say so
// then instead of after the whole CS_TIMEOUT. Docs 1.25.0 waited out "did not
// respond in 15s" four times running. A busy page that is merely slow still
// gets the full time.
const TAB_PROBE_MS = 2500;
function unlessAsleep(tabId, p) {
  let t, done = false;
  const probe = new Promise((_, rej) => {
    const check = async () => {
      let tab = null;
      try { tab = await chrome.tabs.get(tabId); } catch {}
      if (done) return;
      const state = tab?.discarded ? 'discarded' : tab?.frozen ? 'frozen' : '';
      if (state) rej(Object.assign(new Error(`tab ${state}`), { late: true, asleep: state }));
      else t = setTimeout(check, TAB_PROBE_MS);
    };
    t = setTimeout(check, TAB_PROBE_MS);
  });
  return Promise.race([p, probe]).finally(() => { done = true; clearTimeout(t); });
}

// Compact intermediate batch steps: strip obsolete "Page context after major
// update" blocks before they pollute SnapshotDeltas, and emit one final view.
let batchSuppressMajor = false;
let batchSawMajor = false;
function stripBatchMajor(text) {
  const i = typeof text === 'string' ? text.indexOf(MAJOR) : -1;
  if (i < 0) return text;
  batchSawMajor = true;
  return text.slice(0, i);
}

// Internal page calls that never show the "Working" overlay pill.
const QUIET_CALLS = new Set(['surfaceAppeared', 'surfaceStill', 'headingWait', 'entersStep', 'changeReport', 'viewMeta', 'autoView', 'surfaceAt', 'onDrawing', 'burstPoints', 'dragBurstPoints', 'surfaceInspect', 'reorderPlan', 'reorderStatus', 'refsGone', 'dialogGate', 'changedContext', 'menuHas', 'elementRect', 'fullPageSize', 'expectText', 'resolveDownloadLink', 'findFileInput', 'dropWatch', 'dropSeen', 'dropRelease', 'verifyFileInput', 'tableRead', 'tableSlice', 'tableRestore',
  'cursorTo', 'quiet', 'changes', 'capturePrep', 'paintSettle', 'begin', 'viewport', 'frames', 'frameInfo', 'frameBox', 'activeFrame', 'labelProbe', 'pointerAt', 'arrived', 'drawn', 'hrefs', 'uncover', 'consentNext', 'caretMark', 'caretCheck']);
// Page calls whose result can list a cross-origin frame: a snapshot, or an
// action's report of what came on screen. frames.js writes the frame's contents in.
const FRAME_VIEWS = new Set(['snapshot', 'settle', 'changeReport', 'changedContext', 'headingWait', 'scroll', 'click', 'clickRepeat', 'type', 'key', 'hover', 'selectOption', 'drag', 'paste', 'pasteImage', 'tableWrite']);
// Cross-origin iframes (frames.js). A frame handle stands in for a tab id in
// cs(), settleAfter() and the tools below; tabOf gives the tab either way.
const FR = createFrames({ cs: (...a) => cs(...a), sleep: (ms) => sleep(ms), move: (tabId, x, y) => mouseEv(tabId, 'mouseMoved', x, y, {}), onFrame: () => watchFrameNet(),
  rule: (url) => (agent.siteRules?.length ? siteRuleFor(agent.siteRules, url) : null), gate: frameGate });
const tabOf = (at) => (typeof at === 'object' ? at.tabId : at);
// For tests, and for code that wants a page's frames without a snapshot (FR.scan).
export const _frames = FR;
// For page calls made after an action's input: a frame the action sent to a new
// document has no answer, which is the action's outcome and not an error.
const after = (p) => p.catch((e) => { if (e?.code === 'FRAME_GONE') return null; throw e; });
async function cs(at, method, ...args) {
  if (!tracing) return csCall(at, method, args);
  const t0 = performance.now();
  try { return await csCall(at, method, args); } finally { traced(`cs ${method}`, t0); }
}
async function csCall(at, method, args) {
  // These two still go out after a stop: putting a scrolled grid back (collectTable) and
  // taking a password out of the page (signin.js).
  if (halted() && method !== 'tableRestore' && method !== 'signInClear') throw stoppedError();
  const fr = typeof at === 'object' ? at : null, tabId = fr ? fr.tabId : at;
  wakeTabs.add(tabId);
  const target = fr ? { tabId, frameIds: [fr.frameId] } : { tabId };
  // The pill and glow belong to the page, not to a frame in it.
  const ov = !fr && agent.overlay && !QUIET_CALLS.has(method) ? agent.label || 'Working' : null;
  // Calls that wait on purpose get their own wait on top.
  const ms = CS_TIMEOUT + (method === 'waitFor' ? Math.min(+args[0]?.timeout || 5000, WAIT_MAX) : 0);
  const fx = !CAN_DEBUG;
  if (fx) watchTab(tabId);
  if (dialogs.has(tabId)) throw dialogError(dialogs.get(tabId));
  const call = () => within(unlessAsleep(tabId, raceDialog(tabId, raceGone(tabId, fr ? fr.frameId : 0, chrome.scripting.executeScript({
    target,
    func: async (m, a, ov, fx, pre, bg, ctl) => {
      const t = window.__tuff;
      // A named frame answers only as the document that was given that name.
      if (!t || (pre && t.framePrefix?.() !== pre)) return { missing: 1 };
      try { t.backgroundHint?.(bg); if (ov) t.overlay(true, ov, ctl); if (fx) t.guard(); return { v: await t[m](...a) }; }
      catch (e) { return { err: String(e?.message || e) }; }
    },
    // bg: focus emulation makes this background tab say it is visible (content.js wakes).
    args: [method, args, ov, fx, fr?.prefix || null, dbgFocus.has(tabId), ov && agent.pill ? { key: agent.pill.key, paused: !!agent.pill.paused, glow: agent.pill.glow } : null],
  })))), ms);
  const attempt = async () => {
    try { return (await call())[0]?.result; }
    catch (e) {
      if (e.code === 'DIALOG_OPEN') throw e;
      // Its document went: no answer (a named frame's refs are stale with it).
      if (e.replaced) { if (fr?.prefix) FR.lost(fr); return null; }
      if (e.asleep) throw new Error(`The page did not respond: the browser has ${e.asleep} this tab to save memory. Bring it back first: tab_switch to it, or navigate with url "reload".`);
      if (!e.late) { const f = friendly(e); if (f) throw f; return null; }
      // Blocked by a JS dialog: report it, or clear it and try once more.
      if (await unblock(tabId)) return (await call().catch(() => [{ result: null }]))[0]?.result;
      throw new Error(`The page did not respond in ${ms / 1000}s (frozen or busy). Try screenshot, key Escape, or navigate.`);
    }
  };
  let res;
  const gen = haltGen;
  // A named frame that was removed, or whose document went away mid-call: like
  // a page that navigates under a call, there is no answer (and no frame any more).
  try { res = await attempt(); }
  catch (e) { if (!fr?.prefix || e.code === 'DIALOG_OPEN' || e.name === 'AbortError' || /did not respond/.test(e.message)) throw e; FR.lost(fr); return null; }
  if (res?.missing) {
    // Another document sits in the frame now: its refs are stale (FRAME_GONE).
    if (fr?.prefix) throw FR.gone(fr);
    try { await within(chrome.scripting.executeScript({ target, files: ['src/content/keys.js', 'src/content/obstacles.js', 'src/content/cards.js', 'src/content/secrets.js', 'src/content/content.js'] }), CS_TIMEOUT); }
    catch (e) { if (e.late) throw new Error('The page did not respond (frozen or busy).'); const f = friendly(e); if (f) throw f; return null; }
    res = await attempt();
  }
  if (gen !== haltGen) throw stoppedError();
  if (ov) agent.touched.add(tabId);
  if (res == null) return null;
  if (res.err) throw new Error(res.err);
  let v = res.v;
  if (FRAME_VIEWS.has(method)) v = await FR.expand(at, method, args, v);
  if (fr) v = FR.label(fr, v);
  // A frame's views are compared with that frame's earlier ones, not the page's.
  const kind = fr ? `viewport:${fr.prefix}` : 'viewport';
  if (batchSuppressMajor) {
    if (typeof v === 'string' && v.includes(MAJOR)) return stripBatchMajor(v);
    if (v && typeof v.text === 'string' && v.text.includes(MAJOR)) return { ...v, text: stripBatchMajor(v.text) };
    return v;
  }
  if (typeof v === 'string' && v.includes(MAJOR)) return deltaTail(tabId, v, kind);
  if (v && typeof v.text === 'string' && v.text.includes(MAJOR)) return { ...v, text: await deltaTail(tabId, v.text, kind) };
  return v;
}

// ── The pill's Stop and Take over buttons (content.js fx) ──
// A trusted click goes wherever its point is, buttons included. Before the
// agent sends pointer input to a tab, the page is told (pillLock): a point in
// the pill's band goes through the buttons to the page for PILL_LOCK_MS.
// tabId → { until, rect, thru } as the page last answered. Keys need no lock:
// a keyboard press on a button right after the agent's own key is the agent's (ownPress).
const PILL_LOCK_MS = 1500;
const pillLocks = new Map();
async function pillGuard(tabId, method, p) {
  if (!agent.pill || !method.startsWith('Input.') || !agent.touched.has(tabId)) return;
  const pts = (p.touchPoints?.length ? p.touchPoints : Number.isFinite(p.x) && Number.isFinite(p.y) ? [p] : []).map(({ x, y }) => ({ x, y }));
  if (!pts.length) return;
  const now = performance.now(), l = pillLocks.get(tabId);
  const on = (q) => !!l?.rect && q.x >= l.rect.l && q.x <= l.rect.r && q.y >= l.rect.t && q.y <= l.rect.b;
  if (l && l.until - now > 400 && (l.thru || !pts.some(on))) return;
  const r = await within(chrome.scripting.executeScript({ target: { tabId }, func: (pts, ms) => window.__tuff?.pillLock?.(pts, ms) ?? null, args: [pts, PILL_LOCK_MS] }), 1500)
    .then((x) => x?.[0]?.result, () => null);
  // No band (the pill not drawn yet, or the page too busy to answer) is no lock:
  // ask again soon, or a release on the band after it would land on a button.
  // 200ms, not every event, so a drag's moves on a tab without a pill stay quick.
  pillLocks.set(tabId, r?.rect ? { until: now + PILL_LOCK_MS, rect: r.rect, thru: !!r.thru } : { until: now + 600, rect: null, thru: false });
}
// The agent's own trusted presses and keys of the last moments, per tab, so a
// press on a pill button that was really the agent's (the lock above missed:
// a page too busy to answer) is never taken for the user's.
const ownInput = new Map(); // tabId → { keyAt, presses: [{ at, x, y }] }
const OWN_INPUT_MS = 2000;
function noteOwnInput(tabId, method, p) {
  const key = method === 'Input.insertText' || (method === 'Input.dispatchKeyEvent' && p.type !== 'keyUp');
  const pt = method === 'Input.dispatchMouseEvent' && p.type === 'mousePressed' ? p
    : method === 'Input.dispatchTouchEvent' && p.type === 'touchStart' ? p.touchPoints?.[0] : null;
  if (!key && !pt) return;
  const o = ownInput.get(tabId) || { keyAt: -Infinity, presses: [] };
  const now = performance.now();
  if (key) o.keyAt = now;
  if (pt) o.presses = [...o.presses.filter((q) => now - q.at < OWN_INPUT_MS), { at: now, x: +pt.x, y: +pt.y }].slice(-20);
  ownInput.set(tabId, o);
}
export function ownPress(tabId, { via, x, y } = {}, now = performance.now()) {
  const o = ownInput.get(tabId);
  if (!o) return false;
  if (via !== 'mouse') return now - o.keyAt < OWN_INPUT_MS;
  return o.presses.some((q) => now - q.at < OWN_INPUT_MS && Math.abs(q.x - x) <= 2 && Math.abs(q.y - y) <= 2);
}
// A press on a pill button, as the panel receives it: { op, tabId } when it came
// from this run's pill (its key) in the top frame of a tab the run shows it on,
// and was not the agent's own input. Anything else: null, and no answer.
export function pillPress(m, sender) {
  const p = m?.tuffPill;
  if (!p || typeof p !== 'object' || sender?.id !== chrome.runtime.id || sender.frameId !== 0) return null;
  const tabId = sender.tab?.id;
  if (!agent.pill?.key || p.key !== agent.pill.key || !agent.touched.has(tabId)) return null;
  if (!['stop', 'pause', 'continue'].includes(p.op)) return null;
  if (ownPress(tabId, p)) return null;
  return { op: p.op, tabId };
}
// The pill on the run's tabs in this state (paused: "You're in control" with
// Continue and Stop). A UI change only, so it goes out while paused too; a page
// the user navigated to gets the runtime first.
export async function pillState({ paused = false } = {}, tabIds = [...agent.touched]) {
  if (!agent.overlay || !agent.pill) return;
  agent.pill.paused = !!paused;
  const ctl = { key: agent.pill.key, paused: !!paused, glow: agent.pill.glow };
  const label = paused ? '' : agent.label || 'Working';
  await Promise.all(tabIds.map(async (tabId) => {
    const call = () => chrome.scripting.executeScript({ target: { tabId }, func: (l, c) => (window.__tuff ? window.__tuff.overlay(true, l, c) : 'missing'), args: [label, ctl] });
    let r = await within(call(), 3000).catch(() => null);
    if (r?.[0]?.result !== 'missing') return;
    await within(chrome.scripting.executeScript({ target: { tabId }, files: ['src/content/keys.js', 'src/content/obstacles.js', 'src/content/cards.js', 'src/content/secrets.js', 'src/content/content.js'] }), 3000).catch(() => {});
    r = await within(call(), 3000).catch(() => null);
  }));
}

// ── Take over: the run paused while the user works on the page ──
// pauseTools cuts the call in progress at its next step (as a stop does), then
// hands the tabs back: the debugger goes (focus emulation, dialog handling and
// drag interception with it; Firefox's dialog stand-ins are put back), so the
// user types, clicks and answers dialogs as without TuffAgent. Nothing goes to a
// page until resumeTools, which makes what the agent knew of the pages stale:
// refs are forgotten, captures dropped, the next read is whole, and an action
// aimed by coordinates waits for a fresh look (lookFirst).
const working = new Set();
const settled = (ms) => Promise.race([Promise.allSettled([...working]), new Promise((r) => setTimeout(r, ms))]);
const lookFirst = new Set();
const AIMED_AT = ['x', 'y', 'start_x', 'start_y', 'from_x', 'from_y', 'to_x', 'to_y', 'points', 'paths'];
export const isPaused = () => paused;
export function pauseTools() {
  if (paused || !haltCtrl) return pausing || Promise.resolve();
  paused = true;
  haltGen++;
  haltCtrl.abort();
  killJs().catch(() => {});
  // Not once the pause is over: the debugger may be a new run's by then.
  const gen = haltGen;
  pausing = settled(3000).then(() => (paused && gen === haltGen ? detachAll() : null)).catch(() => {});
  return pausing;
}
// The run ended while paused: the next run starts clean (bindRun) either way.
export function clearPause() { paused = false; pausing = null; }
export async function resumeTools(tabIds = []) {
  if (!paused) return;
  await pausing;
  await settled(5000);
  views.tabs.clear();
  fullBaselines.clear();
  resetSnapshots();
  pillLocks.clear();
  for (const id of tabIds) lookFirst.add(id);
  await Promise.all(tabIds.map((tabId) => within(chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => window.__tuff?.forgetRefs?.() }), 3000).catch(() => {})));
  haltCtrl = new AbortController();
  if (runSignal?.aborted) haltCtrl.abort();
  paused = false;
}
const SEES = new Set(['read_page', 'get_text', 'find', 'screenshot', 'surface_inspect']);
function lookedFirst(name, a) {
  const id = a.tab_id != null ? +a.tab_id : agent.tabId;
  if (!lookFirst.has(id)) return;
  // A read or a capture of the page is the fresh look.
  if (SEES.has(name) || /_read$/.test(name) || (name === 'table' && a.action === 'read')) { lookFirst.delete(id); return; }
  if (AIMED_AT.some((k) => a[k] != null || (Array.isArray(a.actions) && a.actions.some((s) => s?.[k] != null)))) {
    throw Object.assign(new Error('The user worked on this page while you were paused, so coordinates from before may point at something else now. Take a screenshot or read the page first. Nothing was done.'), { noSideEffects: true });
  }
}

// ── Trusted input via the DevTools protocol (opt-in; shows Chrome's debug bar) ──
const dbg = new Set();
// Tabs with persistent focus emulation enabled (kept active across steps for
// background/locked tabs so menus, selections and focus don't drop between calls).
const dbgFocus = new Set();
// XHR/fetch requests in flight per attached tab: requestId → { at, key }.
const inflight = new Map();
// Two panels (two windows) must not both drive one tab: each holds a claim on
// the tabs it has the debugger on (A9).
const claims = debuggerClaims();
chrome.debugger?.onDetach.addListener((s) => { claims.drop(s.tabId); dbg.delete(s.tabId); dbgFocus.delete(s.tabId); inflight.delete(s.tabId); dialogs?.delete(s.tabId); });

// Things the page did on its own (dialogs it showed), reported with the next tool result.
const notes = [];
const note = (s) => { if (notes.length < 10) notes.push(s); };
const takeNotes = () => (notes.length ? '\n\n' + notes.splice(0).join('\n') : '');

// ── Snapshot deltas (visual.js SnapshotDeltas) ──
// The panel says, per tool call, where its result sits among the run's tool
// results and which results the next request still shows in full; a delta is
// only printed against a full snapshot the model can still read.
const deltas = new SnapshotDeltas();
let viewCtx = null;
export function resetSnapshots() { deltas.reset(); resetPdfCache(); agent.editSeq = (agent.editSeq || 0) + 1; }

// A tab showing a PDF is read from the file (pdftab.js), not the viewer's DOM,
// which holds no text. The tab, or null for a web page.
async function pdfTabOf(id) {
  let tab = null;
  try { tab = await chrome.tabs.get(id); } catch {}
  return tab && (await isPdfTab(tab)) ? tab : null;
}
async function deltaSnapshot(tabId, kind, text, { full = false, ordinal = viewCtx?.ordinal, floor = viewCtx?.floor } = {}) {
  if (typeof text !== 'string' || !text) return text;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  return deltas.apply(`${tabId} ${kind} ${viewPageUrl(tab?.url)}`, text, { full, ordinal, floor });
}
const MAJOR = '\n\nPage context after major update:\n';
// How content.js's action report opens when a real click landed on another element.
const MISSED = ' — but the click landed on ';
// A field under a dialog or overlay (content.js blockedText): nothing was typed.
const COVERED = /is covered by [\s\S]*so nothing was typed\./;
// Buttons that usually move a multi-step page on to its next step.
const SUBMITS = /^Clicked (?:\[(?:f\d+)?e\d+\] )?(?:button|link|input)\b[^"]*"[^"]*\b(?:submit|next|continue|check|done|finish|verify|confirm|save)\b/i;
// A plain Save seldom changes the heading: it gets a shorter watch that a
// ticking clock can't hold open ("Save and continue" keeps the full one).
const MOVES_ON = /\b(?:submit|next|continue|check|done|finish|verify|confirm)\b/i;
const stepWatch = (line) => (MOVES_ON.test(line) ? {} : { cap: 600, structural: true });
// The next step's heading, when a submit-like action is still waiting for it.
async function nextStep(at, t0, text, watch = {}) {
  if (text.includes(MAJOR) || navStartedSince(tabOf(at), t0)) return '';
  return (await cs(at, 'headingWait', watch).catch(() => '')) || '';
}
// Action reports end with the page's settle output, whose last part may be a
// viewport snapshot after a major update.
async function deltaTail(tabId, text, kind = 'viewport') {
  const i = typeof text === 'string' ? text.lastIndexOf(MAJOR) : -1;
  if (i < 0) return text;
  return text.slice(0, i + MAJOR.length) + await deltaSnapshot(tabId, kind, text.slice(i + MAJOR.length));
}

// ── Page dialogs left open for the model (confirm, prompt, beforeunload) ──
// While one is open the page is frozen: mouse and key events, and our own page
// scripts, hang until it is answered. Every page call races the dialog, so the
// action that opened it ends with a report instead of a 15 s timeout, and the
// rest of that tool's steps never run.
const dialogs = new Map();
let alertsAccepted = 0; // alerts auto-accepted so far (unblock checks whether one cleared the page)
const dialogWaiters = new Map();
const KIND = { confirm: 'confirm', prompt: 'prompt', beforeunload: 'leave-page' };
export function dialogText(d) {
  const kind = KIND[d.type] || d.type;
  const msg = clip(String(d.message || '').trim(), 300);
  return `The page opened a ${kind} dialog${msg ? `: “${msg}”` : ''}${d.type === 'prompt' && d.defaultPrompt ? ` (default answer “${clip(d.defaultPrompt, 80)}”)` : ''}. ` +
    'It is still open and the page is frozen until it is answered. Call dialog with action "accept" or "dismiss"' +
    `${d.type === 'prompt' ? ' (text = the answer)' : ''}; if accepting confirms something irreversible the user did not ask for, dismiss it or ask the user.`;
}
const dialogError = (d) => Object.assign(new Error(dialogText(d)), { dialog: d, code: 'DIALOG_OPEN' });
function dialogOpened(tabId, d) {
  dialogs.set(tabId, d);
  const waiting = dialogWaiters.get(tabId);
  // Nothing was acting on this tab (a timer opened it): report it with the next result.
  if (!waiting?.size) { note(dialogText(d)); return; }
  for (const reject of waiting) reject(dialogError(d));
  waiting.clear();
}
// Settles like `p`, unless a dialog opens in the tab first; then it rejects with
// the dialog's report. `p` is left to finish (or not) on its own.
// A page call whose document is replaced (a cross-document navigation commits
// in its frame, or in the page around it) never settles in Chrome when the new
// document is from the same origin: it waited out CS_TIMEOUT and then said the
// page was frozen. Each call listens for that commit and ends with no answer,
// as a call into a navigating page does. Per tab: watchers { frameId, fire }.
const docWatch = new Map();
chrome.webNavigation.onCommitted?.addListener((d) => {
  if (d.documentLifecycle === 'prerender') return;
  const set = docWatch.get(d.tabId);
  if (set) for (const w of [...set]) if (d.frameId === 0 || w.frameId === d.frameId) w.fire();
});
function raceGone(tabId, frameId, p) {
  let w;
  const gone = new Promise((_, j) => { w = { frameId, fire: () => j(Object.assign(new Error('The document was replaced.'), { replaced: true })) }; });
  const set = docWatch.get(tabId) || new Set();
  docWatch.set(tabId, set.add(w));
  return Promise.race([p, gone]).finally(() => { set.delete(w); if (!set.size) docWatch.delete(tabId); });
}
function raceDialog(tabId, p) {
  if (tabId == null) return p;
  const open = dialogs.get(tabId);
  if (open) { p?.catch?.(() => {}); return Promise.reject(dialogError(open)); }
  let reject;
  const opened = new Promise((_, j) => { reject = j; });
  const set = dialogWaiters.get(tabId) || new Set();
  dialogWaiters.set(tabId, set.add(reject));
  return Promise.race([p, opened]).finally(() => set.delete(reject));
}
export const pendingDialog = (tabId) => dialogs.get(tabId) || null;
// A dialog the page raised since `t0` that still wants the model's answer: one that
// is open (Chrome), or one answered "cancel" for now (Firefox, which cannot hold a
// dialog open: fxDialogs below).
const dialogSince = (tabId, t0) => dialogs.has(tabId) || (fxDialogs.get(tabId)?.at ?? -1) >= t0;
// For tests.
export const _dialogs = { opened: dialogOpened, clear: () => { dialogs.clear(); dialogWaiters.clear(); } };

chrome.debugger?.onEvent.addListener((src, method, p) => {
  const tabId = src.tabId;
  if (method === 'Page.javascriptDialogOpening') {
    // An open dialog freezes every script on the page, ours included. An alert
    // only informs, so it is accepted at once and reported. A confirm, prompt or
    // leave-page dialog asks for a decision ("Delete this item?"): it stays open,
    // and the model answers it with the dialog tool.
    if (p.type === 'alert') {
      note(`The page showed an alert: “${clip(String(p.message || '').trim(), 300)}” — TuffAgent accepted it.`);
      alertsAccepted++;
      chrome.debugger.sendCommand(src, 'Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    } else dialogOpened(tabId, { type: p.type, message: String(p.message || ''), defaultPrompt: p.defaultPrompt, url: p.url });
    return;
  }
  if (method === 'Page.javascriptDialogClosed') { dialogs.delete(tabId); return; }
  const reqs = inflight.get(tabId);
  if (!reqs) return;
  if (method === 'Network.requestWillBeSent') {
    if (p.type === 'XHR' || p.type === 'Fetch') reqs.set(p.requestId, { at: performance.now(), key: String(p.request?.url || '').split(/[?#]/)[0] });
  } else if (method === 'Network.responseReceived') {
    const r = reqs.get(p.requestId);
    if (r) Object.assign(r, answered(p.response, performance.now()));
  } else if (method === 'Network.dataReceived') {
    const r = reqs.get(p.requestId);
    if (r) { r.last = performance.now(); r.got = (r.got || 0) + (p.dataLength || 0); }
  } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
    const r = reqs.get(p.requestId);
    // An endpoint whose answer took longer than any action waits (a long-poll
    // that has just returned and is about to be asked again) is not waited for.
    if (r && performance.now() - r.at > NET_CAP) slowKey(tabId, r.key);
    reqs.delete(p.requestId);
  }
});

async function ensureBackgroundFocus(tabId) {
  if (!CAN_DEBUG || !dbg.has(tabId) || dbgFocus.has(tabId)) return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || (tab.active && agent.lockedTabId == null)) return;
  await chrome.debugger.sendCommand({ tabId }, 'Emulation.setFocusEmulationEnabled', { enabled: true })
    .then(() => { dbgFocus.add(tabId); }, () => {});
}
const otherDebugger = () => new Error('Another debugger is attached to this tab (DevTools open on it, or another extension), so TuffAgent can\'t send trusted input here. Close DevTools for this tab or turn off the other extension, then try again. Nothing was done.');
const otherPanel = () => new Error('TuffAgent\'s panel in another window is working on this tab, so this one can\'t send input to it too. Stop that run or use a different tab. Nothing was done.');
async function attach(tabId) {
  if (!CAN_DEBUG) throw new Error('This needs the DevTools protocol, which only Chrome has. Try the plain click/type/key tools instead.');
  await chrome.debugger.attach({ tabId }, '1.3').catch(async (e) => {
    if (!/already attached/i.test(e.message)) throw e;
    // Our own attachment left over from earlier (the panel reloaded mid-run):
    // detach it and attach again, once. Anyone else's (DevTools open on the
    // tab, another extension) can't be shared.
    const targets = chrome.debugger.getTargets ? await chrome.debugger.getTargets().catch(() => []) : [];
    const t = (targets || []).find((x) => x.tabId === tabId && x.attached);
    if (t && t.extensionId !== chrome.runtime?.id) throw otherDebugger();
    // Ours, but held by a live panel in another window: taking it would cut that run off.
    if (await claims.othersHold(tabId)) throw otherPanel();
    await chrome.debugger.detach({ tabId }).catch(() => {});
    await chrome.debugger.attach({ tabId }, '1.3').catch((e2) => { throw /already attached/i.test(e2.message) ? otherDebugger() : e2; });
  });
  dbg.add(tabId);
  claims.hold(tabId);
  inflight.set(tabId, new Map());
  // Page events answer dialogs as they open; network events let actions wait for
  // the requests they started.
  await Promise.all(['Page.enable', 'Network.enable'].map((m) => chrome.debugger.sendCommand({ tabId }, m).catch(() => {})));
  await ensureBackgroundFocus(tabId);
}
// Commands that undo a half-done action (a held button or key), still sent after a stop.
const releases = new Set(['mouseReleased', 'keyUp', 'dragCancel', 'touchEnd', 'touchCancel']);
export const CDP_TIMEOUT_MS = 10000;
// timeout: for a command that runs as long as the page takes (run_js's evaluation).
async function cdp(tabId, method, params = {}, timeout = CDP_TIMEOUT_MS) {
  if (!tracing) return cdpCall(tabId, method, params, timeout);
  const t0 = performance.now();
  try { return await cdpCall(tabId, method, params, timeout); } finally { traced(`cdp ${params.type || method.split('.').pop()}`, t0); }
}
async function cdpCall(tabId, method, params = {}, timeout = CDP_TIMEOUT_MS) {
  if (halted() && !releases.has(params.type) && method !== 'Input.setInterceptDrags' && params.enabled !== false) throw stoppedError();
  cancelIdleDetach();
  await inputGate(tabId, method, params);
  // Paused: the tab is the user's; a leftover release has nothing to let go of.
  if (paused && !dbg.has(tabId)) throw stoppedError();
  if (!halted()) await pillGuard(tabId, method, params);
  noteOwnInput(tabId, method, params);
  if (!dbg.has(tabId)) await attach(tabId);
  // Cleanup (a held button, drag interception) must still go out while a
  // dialog is open, or the page is left mid-drag; it is bounded instead.
  const cleanup = releases.has(params.type) || (method === 'Input.setInterceptDrags' && params.enabled === false);
  const timeoutMs = cleanup && dialogs.has(tabId) ? 2000 : timeout;
  const raw = () => within(chrome.debugger.sendCommand({ tabId }, method, params), timeoutMs);
  const send = () => (method === 'Page.handleJavaScriptDialog' || method === 'Page.enable' ? raw()
    : cleanup && dialogs.has(tabId) ? raw()
      : raceDialog(tabId, raw()));
  const timedOut = () => new Error(`DevTools command ${method} did not respond in ${Math.round(timeoutMs / 1000)}s.`);
  const gen = haltGen;
  try {
    const r = await send();
    // Answered after a Take over: the call it belonged to was cut off.
    if (gen !== haltGen && !cleanup) throw stoppedError();
    return r;
  } catch (e) {
    if (e.code === 'DIALOG_OPEN') throw e;
    if (e.late) throw timedOut();
    // Detached behind our back (onDetach doesn't fire for our own detach calls): re-attach once.
    if (!/not attached/i.test(e.message)) throw e;
    dbg.delete(tabId);
    dbgFocus.delete(tabId);
    await attach(tabId);
    try { return await send(); }
    catch (e2) { if (e2.late) throw timedOut(); throw e2; }
  }
}
// Attach before measuring where to click: the first attach shows Chrome's
// debugging bar, which shrinks the viewport under the coordinates. Poll the
// viewport across two consecutive matching samples (bounded) so layout settles.
const VIEWPORT_SETTLE_MS = 500;
const VIEWPORT_SAMPLE_GAP_MS = 60;
async function settleViewportAfterAttach(tabId) {
  const deadline = performance.now() + VIEWPORT_SETTLE_MS;
  let prev = await cs(tabId, 'viewport').catch(() => null);
  if (!prev || !(prev.w > 0 && prev.h > 0)) {
    await sleep(150);
    return;
  }
  while (performance.now() < deadline) {
    await sleep(VIEWPORT_SAMPLE_GAP_MS);
    const cur = await cs(tabId, 'viewport').catch(() => null);
    if (!cur || !(cur.w > 0 && cur.h > 0)) return;
    if (cur.w === prev.w && cur.h === prev.h) return;
    prev = cur;
  }
}
async function ready(tabId) {
  cancelIdleDetach();
  if (dbg.has(tabId)) { await ensureBackgroundFocus(tabId); return; }
  const first = !dbg.size;
  await attach(tabId);
  if (first) await settleViewportAfterAttach(tabId);
}
async function detach(tabId) {
  const hadFocus = dbgFocus.delete(tabId);
  dbg.delete(tabId);
  claims.drop(tabId);
  inflight.delete(tabId);
  if (hadFocus) await chrome.debugger?.sendCommand({ tabId }, 'Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => {});
  await chrome.debugger?.detach({ tabId }).catch(() => {});
}
// A page call timed out. If a dialog opened before the debugger was listening,
// Page.enable reports it now: an alert is accepted, anything else is left open
// for the model. One that still can't be identified is dismissed (the safe
// answer for a confirm), never accepted.
// Without trusted input the debugger is attached only for this, then detached
// (unless a dialog is left open for the model to answer).
async function unblock(tabId) {
  const borrowed = CAN_DEBUG && !agent.trusted && !dbg.has(tabId);
  const alerts = alertsAccepted;
  try {
    await cdp(tabId, 'Page.enable');
    await sleep(80);
    if (dialogs.has(tabId)) throw dialogError(dialogs.get(tabId));
    // Page.enable reported an alert, which was accepted: the page is free.
    if (alertsAccepted !== alerts) return true;
    await cdp(tabId, 'Page.handleJavaScriptDialog', { accept: false });
    note('A page dialog was blocking the page — TuffAgent dismissed it.');
    return true;
  } catch (e) { if (e.code === 'DIALOG_OPEN') throw e; return alertsAccepted !== alerts; }
  finally { if (borrowed && !dialogs.has(tabId)) await detach(tabId); }
}

// ── Firefox: no DevTools protocol, so the same jobs are done other ways ──
// The page answers its own dialogs and reports them (content.js guard()), and
// webRequest tracks the XHR/fetch requests of tabs the agent works in. Each
// action's start is the cs() call that runs it.
const guarded = new Set();
const callAt = new Map();
const fxDialogs = new Map();
function watchTab(tabId) {
  guarded.add(tabId);
  callAt.set(tabId, performance.now());
  if (!inflight.has(tabId)) inflight.set(tabId, new Map());
}
if (!CAN_DEBUG) {
  const xhr = { urls: ['<all_urls>'], types: ['xmlhttprequest'] };
  chrome.webRequest?.onBeforeRequest.addListener((d) => {
    inflight.get(d.tabId)?.set(d.requestId, { at: performance.now(), key: String(d.url).split(/[?#]/)[0] });
  }, xhr);
  const end = (d) => inflight.get(d.tabId)?.delete(d.requestId);
  chrome.webRequest?.onCompleted.addListener(end, xhr);
  chrome.webRequest?.onErrorOccurred.addListener(end, xhr);
  // Every window has its own sidebar: only the one working this tab answers.
  chrome.runtime.onMessage.addListener((m, sender) => {
    const tabId = sender.tab?.id;
    if (!guarded.has(tabId)) return;
    if (m?.tuffDialog) {
      const d = m.tuffDialog;
      if (d.type === 'alert') note(`The page showed an alert: “${clip(d.message.trim(), 300)}” — TuffAgent accepted it.`);
      else {
        // Firefox can't hold a dialog open for later, so the page got "cancel" and
        // the dialog now waits for the model's decision. One that was accepted
        // (dialog had allowed it) is answered and waits for nothing.
        if (d.accepted) fxDialogs.delete(tabId); else fxDialogs.set(tabId, { ...d, frameId: sender.frameId || 0, at: performance.now() });
        note(`The page asked for a ${d.type}${d.message.trim() ? `: “${clip(d.message.trim(), 300)}”` : ''}. ${d.accepted ? 'TuffAgent accepted it, as dialog had allowed.' : 'TuffAgent answered cancel. To accept instead, call dialog with action "accept" (ask the user first if it confirms something irreversible), then repeat the action that opened it.'}`);
      }
    }
    else if (m?.tuffNet) return netQuiet(tabId, callAt.get(tabId) ?? 0);
  });
  chrome.tabs.onRemoved.addListener((id) => { guarded.delete(id); callAt.delete(id); inflight.delete(id); });
}

// ── Long grids, read by scrolling them (table read with from_row) ──
// A grid that draws only the rows in view is scrolled a screen at a time
// through its own scroller, and the screens are joined (tables.js). Bounded by
// rows (max_rows), characters and time; stops at the run's stop; the grid is
// put back where it was in every case. "All rows" is said only when it was
// established: the declared row count reached, or the grid's top and bottom
// both reached with every screen joined to the one before.
// The waiting is done here, on the panel's timers: a hidden tab's own run late,
// by seconds on a busy machine. After a scroll: until a drawn row reaches the
// foot of the view (draw ms at most); at the grid's end, until it grows with no
// "Loading…" showing, or `quiet` ms with neither (`lazy` ms at most).
const tableCollects = new Map(); // tab → the collect running there
export const TABLE_COLLECT = { chars: 15000, ms: 30000, steps: 400, stalls: 3, poll: 120, draw: 1500, quiet: 700, lazy: 5000 };
export async function collectTable(id, a, page = (m, o) => cs(id, m, o), limits = TABLE_COLLECT, nap = sleep) {
  const from = Math.max(1, Math.floor(+a.from_row) || 1), want = Math.max(1, Math.min(Math.floor(+a.max_rows) || 100, 200));
  const session = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const t0 = performance.now(), col = new TableCollector();
  let steps = 0;
  const raw = async (o = {}) => {
    const v = await page('tableSlice', { table: a.table, session, ...o });
    if (v == null) throw new Error('Page is navigating; try again.');
    return v;
  };
  const slice = async (o = {}) => {
    const v0 = await raw(o);
    if (o.to == null && o.by == null) return v0;
    steps++;
    let v = v0, loading = false;
    for (const t1 = performance.now(); ;) {
      await nap(limits.poll);
      v = await raw();
      const waited = performance.now() - t1;
      if (!v0.end) { if (v.fills || waited >= limits.draw) break; continue; }
      if (!v.busy && (v.height > v0.height + 2 || waited >= limits.quiet) && (v.fills || waited >= limits.draw)) break;
      if (waited >= limits.lazy) { loading = v.busy; break; }
    }
    return { ...v, loading };
  };
  const wanted = () => col.rows().filter((r) => r.n >= from);
  const size = (rows) => rows.reduce((n, r) => n + r.line.length + 16, 0);
  let first, cur, stop = '', bottom = false, top = false;
  try {
    first = cur = await slice();
    if (!first.scrolls) { col.add(first.rows); bottom = top = true; }
    else {
      const numbered = first.rows.length > 0 && first.rows.every((r) => r.n != null);
      if (numbered && from > 1) {
        // Rows that carry their numbers: go straight to from_row, a screen's worth of steps at most.
        for (let k = 0; k < 12; k++) {
          const ns = cur.rows.map((r) => r.n).filter((n) => n != null);
          if (!ns.length || (from >= Math.min(...ns) && from <= Math.max(...ns))) break;
          const hs = cur.rows.map((r) => r.h).filter((h) => h > 0).sort((x, y) => x - y), h = hs[hs.length >> 1] || 30;
          const next = await slice({ by: Math.round((from - Math.min(...ns) - 2) * h) });
          const moved = next.y !== cur.y;
          cur = next;
          if (!moved) break;
        }
      } else if (!first.atTop) cur = await slice({ to: 0 });
      top = cur.atTop;
      col.add(cur.rows);
      for (let stalls = 0; ;) {
        const got = wanted();
        if (col.problem) { stop = col.problem; break; }
        const total = cur.total;
        if (col.mode === 'index' && total != null && got.length >= total - from + 1) { bottom = true; break; }
        if (got.length > want) break;
        if (size(got) > limits.chars) break;
        if (cur.atBottom) { if (cur.loading) stop = 'the grid was still loading more rows after 5 s'; else bottom = true; break; }
        if (performance.now() - t0 > limits.ms || steps >= limits.steps) { stop = `stopped after ${Math.round((performance.now() - t0) / 1000)} s`; break; }
        const next = await slice({ by: Math.max(20, Math.round(cur.view * 0.8)) });
        const added = col.add(next.rows);
        // Nothing new is a stall only when the rows drawn don't reach the foot of
        // the view: a table that draws all its rows has nothing new to draw.
        const drawn = next.rows.some((r) => r.top + r.h >= next.y + next.view - 2);
        stalls = added || drawn ? 0 : stalls + 1;
        if (!added && next.y === cur.y && !next.atBottom) { stop = 'the grid did not move when scrolled'; cur = next; break; }
        cur = next;
        if (stalls >= limits.stalls) { stop = 'the grid drew no new rows when scrolled'; break; }
      }
    }
  } finally {
    await page('tableRestore', { session }).catch(() => {});
  }
  // What to show: from_row on, up to max_rows and the character budget.
  const got = wanted();
  const shown = [];
  let chars = 0, cut = '';
  for (const r of got) {
    if (shown.length >= want) { cut = `stopped at max_rows (${want})`; break; }
    if (chars + r.line.length > limits.chars && shown.length) { cut = `stopped at ${limits.chars} characters`; break; }
    shown.push(r);
    chars += r.line.length + 16;
  }
  const total = cur.total ?? first.total;
  const lastN = shown.length ? shown[shown.length - 1].n : from - 1;
  // Rows between from_row and the last one read that never came: only numbered rows can show these.
  let missing = [];
  if (col.mode === 'index') {
    const have = new Set(got.map((r) => r.n)), end = cut ? lastN : got.length ? got[got.length - 1].n : from - 1;
    for (let n = from; n <= end && missing.length < 100000; n++) if (!have.has(n)) missing.push(n);
  }
  const complete = !cut && !stop && !missing.length && (col.mode === 'index'
    ? (total != null ? lastN >= total : bottom && (from > 1 || got[0]?.n === 1))
    : top && bottom);
  const head = [`Table ${first.idx}${first.caption ? ` ("${first.caption}")` : ''}: ${shown.length ? `rows ${shown[0].n}–${lastN}` : 'no rows'}${total != null ? ` of ${total}` : ''} × ${first.colsDeclared ? `${first.cols} of ${first.colsDeclared} cols drawn` : `${first.cols} cols`}${first.scrolls ? ', collected by scrolling the grid' : ''}`];
  if (complete) {
    const how = total != null ? `the grid declares ${total}` : first.scrolls ? 'its top and bottom reached, every screen joined to the last' : 'the table does not scroll, so all are drawn';
    head.push(from > 1 ? `  Every row from ${from} to the last read (${how}).` : `  All ${shown.length} rows read (${how}).`);
  }
  else {
    const why = [cut, stop, missing.length && `rows ${rowSpans(missing)} were not drawn while scrolling`].filter(Boolean).join('; ') || (total != null && bottom ? `the grid's end came at row ${lastN} though it declares ${total}` : col.mode !== 'index' && !top ? 'the grid\'s top was not reached' : 'the end of the grid was not established');
    head.push(`  Not all rows: ${why}.${cut || (stop && !col.problem) ? ` Next: table read with from_row:${lastN + 1}.` : ''}`);
  }
  if (col.lookAlike) head.push('  Some rows look exactly like their neighbours; they were told apart by where they sit in the grid.');
  if (shown.some((r) => /"\[(?!ro\])[a-z]+\](?: \||$)/.test(r.line))) head.push('  table write changes only rows drawn now: scroll the row into view and read without from_row first.');
  if (first.headers.length) head.push(`  Headers: ${first.headers.map((h, i) => `${i + 1}:${h || '(blank)'}`).join(' | ')}`);
  for (const r of shown) head.push(`  Row ${r.n}${r.label ? ` (${r.label})` : ''}: ${r.line}`);
  return head.join('\n');
}

// ── Timers for hidden tabs ──
// A hidden tab runs its timers at most once a second (once a minute after five
// minutes hidden), and the waits in content.js are made of timers. While its
// page is hidden, content.js asks for each wake-up here as well (tuffWake: ms),
// since the panel is visible and its timers run on time. Answered only for the
// page runtime of a tab this panel has called into, at most 65 s ahead and 64
// at a time per tab. Web pages can't send to the extension at all (no
// externally_connectable), and the page's own timer stays its fallback.
const wakeTabs = new Set(), wakesOpen = new Map();
const WAKE_MAX_MS = 65000, WAKES_PER_TAB = 64;
chrome.runtime?.onMessage?.addListener((m, sender, reply) => {
  const ms = m?.tuffWake, tabId = sender?.tab?.id;
  if (typeof ms !== 'number' || sender.id !== chrome.runtime.id || !wakeTabs.has(tabId)) return;
  const open = wakesOpen.get(tabId) || 0;
  if (open >= WAKES_PER_TAB) return;
  wakesOpen.set(tabId, open + 1);
  setTimeout(() => { wakesOpen.set(tabId, (wakesOpen.get(tabId) || 1) - 1); reply(true); }, Math.max(0, Math.min(ms, WAKE_MAX_MS)));
  return true;
});

// Chrome reports a tab's XHR/fetch through the DevTools protocol, but not those
// of a cross-origin frame (it lives in another process). Once a page's frame
// has been read, webRequest reports frame requests too, so an action in a frame
// is settled on its requests the same way. Registered on first use: a session
// that never meets such a frame has no listener.
let frameNet = false;
function watchFrameNet() {
  if (frameNet || !CAN_DEBUG || !chrome.webRequest?.onBeforeRequest) return;
  frameNet = true;
  const xhr = { urls: ['<all_urls>'], types: ['xmlhttprequest'] };
  chrome.webRequest.onBeforeRequest.addListener((d) => {
    if (d.frameId > 0) inflight.get(d.tabId)?.set(`w${d.requestId}`, { at: performance.now(), key: String(d.url).split(/[?#]/)[0] });
  }, xhr);
  const end = (d) => inflight.get(d.tabId)?.delete(`w${d.requestId}`);
  chrome.webRequest.onCompleted.addListener(end, xhr);
  chrome.webRequest.onErrorOccurred.addListener(end, xhr);
}

// After an action, wait for the XHR/fetch requests it started (search results,
// form posts) to finish, up to a cap. A request that outlives the cap (long
// poll, stream) is ignored from then on.
const NET_CAP = 3000;
// URL → time until which it is ignored. Per document (cleared when the tab
// navigates) and for a minute at most, so one slow search request doesn't turn
// off settling for that endpoint for the rest of the session.
const SLOW_URL_MS = 60000;
const slowUrls = new Map();
function slowKey(tabId, key) {
  const skip = slowUrls.get(tabId) || new Map();
  slowUrls.set(tabId, skip);
  skip.set(key, performance.now() + SLOW_URL_MS);
}
// Is the page still waiting for this request? Not once its answer is there and
// nothing is left to come: an event stream never ends, and a fetch() whose body
// the page never reads to its end (a save or an analytics hit that only checks
// the status) never reports that it finished, though its answer arrived long
// ago. Either held every action that started one to the 3 s cap. (Chrome only:
// Firefox's webRequest reports the end of the response itself.)
// The page reads the body as it comes, so "finished" is reported when the page
// has read it all. What can be seen from here: the bytes that arrived against
// the length the server declared, and how long since the last of them. With no
// declared length (a chunked answer) a longer silence is allowed for, since a
// server may stream its answer in pieces with pauses.
const BODY_IDLE_MS = 400;
const STREAM_IDLE_MS = 1000;
// What a response's headers say about its body (Network.responseReceived).
export function answered(response = {}, now) {
  const h = {};
  for (const [k, v] of Object.entries(response.headers || {})) h[k.toLowerCase()] = String(v);
  const len = /^\d+$/.test(h['content-length'] || '') ? +h['content-length'] : null;
  return { resp: now, last: now, got: 0, sized: len != null, stream: /event-stream/i.test(response.mimeType || ''),
    // Compressed, the declared length counts other bytes than the ones reported as they arrive.
    len: len != null && !h['content-encoding'] ? len : null };
}
export function awaited(r, now) {
  if (r.resp == null) return true;
  if (r.stream || (r.len != null && r.got >= r.len)) return false;
  return now - r.last < (r.sized ? BODY_IDLE_MS : STREAM_IDLE_MS);
}
async function netQuiet(tabId, since) {
  const reqs = inflight.get(tabId);
  if (!reqs?.size) return false;
  const skip = slowUrls.get(tabId) || new Map();
  slowUrls.set(tabId, skip);
  const now = performance.now();
  for (const [id, r] of reqs) if (now - r.at > 60000) reqs.delete(id);
  for (const [k, until] of skip) if (until <= now) skip.delete(k);
  const pending = () => { const t = performance.now(); return [...reqs.values()].filter((r) => r.at >= since && !skip.has(r.key) && awaited(r, t)); };
  if (!pending().length) return false;
  const end = now + NET_CAP;
  while (performance.now() < end) {
    await sleep(40);
    if (!pending().length) return true;
  }
  if (tracing) tracing.push([`net cap (${[...new Set(pending().map((r) => r.key.replace(/^\w+:\/\/[^/]+/, '')))].join(', ')})`, 0]);
  for (const r of pending()) skip.set(r.key, performance.now() + SLOW_URL_MS);
  return true;
}

// wait idle: every XHR/fetch the tab has open, whenever it started, until none
// is left or `cap` runs out; returns those still open. Not waited for, so a
// page that is otherwise done does not burn the whole timeout: a stream (a
// response that names itself one, or a body that stopped arriving: awaited()),
// a request open for over LONG_OPEN_MS (a long poll, or a socket-like fetch,
// that has outlived any ordinary request), and an endpoint already known to
// answer slowly (slowUrls: a long poll that came back and was asked again).
// Requests from before the debugger attached (Chrome) or before the tab was
// first worked in (Firefox) are not known, so not waited for.
const LONG_OPEN_MS = 10000;
async function netIdle(tabId, cap) {
  const end = performance.now() + cap;
  const open = () => {
    const t = performance.now(), skip = slowUrls.get(tabId);
    return [...(inflight.get(tabId)?.values() || [])].filter((r) => t - r.at < LONG_OPEN_MS && !(skip?.get(r.key) > t) && awaited(r, t));
  };
  while (open().length && performance.now() < end) await sleep(40);
  return open();
}

// wait stable:true. A reply being streamed (another site's chat answer, a log,
// results that load in stages) is over when its text has stood still for
// STABLE.quiet, the page shows no sign of still working, and no request started
// since the last action there is open. The request matters twice: before the
// first word, when the page is as still as a finished one, and in a pause
// mid-answer. A page that stays busy without new text is given up on after
// STABLE.stall, and the result says it may not be finished: nothing here ever
// calls a reply complete on a guess.
export const STABLE = { quiet: 1200, stall: 20000, timeout: 60000 };
const openSince = (tabId, since) => { for (const r of inflight.get(tabId)?.values() || []) if (r.at >= since) return true; return false; };
async function waitStable(id, a = {}) {
  const cap = Math.max(STABLE.quiet, Math.min(+a.timeout_ms || STABLE.timeout, WAIT_MAX));
  const t0 = performance.now();
  let ok = true, silent = 0, why = '', moved = false, newDoc = false;
  for (;;) {
    const left = cap - (performance.now() - t0);
    const opts = { stable: true, quiet: STABLE.quiet, timeout: Math.round(Math.max(STABLE.quiet, left)) };
    const frames = FR.live(id);
    const [topR, ...frameRs] = await Promise.all([
      cs(id, 'waitFor', opts),
      ...frames.map((f) => cs(f, 'waitFor', opts).catch(() => null)),
    ]);
    if (!topR) {
      // Its document went: watch the new one for the time left.
      if (cap - (performance.now() - t0) < 300) throw new Error('Page is navigating; nothing was read. Wait again, or read the page.');
      newDoc = true;
      await waitNav(id, Math.max(100, cap - (performance.now() - t0)));
      await sleep(50);
      continue;
    }
    const liveFrames = frames.map((f, i) => [f, frameRs[i]]).filter(([, fr]) => fr && typeof fr === 'object');
    const anyMoved = !!topR.moved || liveFrames.some(([, fr]) => fr.moved);
    moved ||= anyMoved;
    ok = !!topR.ok && liveFrames.every(([, fr]) => fr.ok);
    if (!ok) break;
    if (anyMoved) {
      const movedQuiets = [topR.moved ? topR.quietMs : Infinity, ...liveFrames.map(([, fr]) => (fr.moved ? fr.quietMs : Infinity))];
      silent = Math.min(...movedQuiets);
    } else {
      silent += Math.max(topR.ms || 0, ...liveFrames.map(([, fr]) => fr.ms || 0));
    }
    // The page (or an embedded frame) keeps its own clock: the latest action's time, as this side counts it.
    const actedAt = Math.max(topR.actedAt || 0, ...liveFrames.map(([, fr]) => fr.actedAt || 0));
    const acted = performance.now() - (Date.now() - actedAt);
    const frameBusy = liveFrames.find(([, fr]) => fr.busy);
    why = topR.busy || (frameBusy ? `frame ${frameBusy[0].prefix}: ${frameBusy[1].busy}` : '') || (openSince(id, acted - 100) ? 'a request started since your last action is still open' : '');
    if (!why || silent >= STABLE.stall || cap - (performance.now() - t0) < STABLE.quiet) break;
  }
  const took = ((performance.now() - t0) / 1000).toFixed(1);
  const [news, ...frameNews] = await Promise.all([
    cs(id, 'arrived').catch(() => null),
    ...FR.live(id).map(async (f) => ({ f, news: await cs(f, 'arrived').catch(() => null) })),
  ]);
  const frameHits = frameNews.filter((x) => (x.news?.blocks ?? 0) > 0);
  const blocks = (news?.blocks ?? 0) + frameHits.reduce((n, x) => n + (x.news?.blocks || 0), 0);
  const body = frameHits.length
    ? [(news?.blocks ?? 0) > 0 ? news.text : '', ...frameHits.map(({ f, news: fn }) => `In frame ${f.prefix}:\n${fn.text}`)].filter(Boolean).join('\n\n')
    : (news?.text || 'What arrived could not be read: use get_text.');
  const head = !ok ? `Timed out after ${took} s: text was still arriving.`
    : why ? `No new text for ${Math.round(silent / 1000)} s, but the page still looks busy (${why}), so it may not be finished.`
      : moved ? `Text stopped arriving (waited ${took} s).`
        : `No text was arriving (watched for ${took} s).`;
  return {
    text: `${head}${newDoc ? ' The page changed to another document while waiting.' : ''}\n${body}`,
    label: !ok ? 'Timed out: text still arriving' : why ? 'Text paused, page still busy' : 'Text stopped arriving',
    metrics: { wait_ms: Math.round(performance.now() - t0), wait_blocks: blocks, ...(why ? { wait_busy: why } : {}), ...(!ok ? { wait_timeout: true } : {}) },
  };
}

// select_option on a custom dropdown (an ARIA combobox: React Select, MUI,
// Radix, Headless UI) with real input: open it, type the value where the list
// filters or loads as you type, click the option, read back what it shows.
async function selectCustomTrusted(id, a, info, t0) {
  const value = String(a.value ?? '');
  const press = async (ref) => {
    const p = await cs(id, 'point', { ref });
    if (!p) throw new Error('Page is navigating; try again.');
    // Wholly under something else: send the click to the element itself, as click does.
    if (p.covered) await cs(id, 'click', { ref, defer: true });
    else await cdpClick(id, p.x, p.y);
  };
  if (!info.open) { await press(info.ref); await cs(id, 'quiet', 60, 600); }
  let opt = await cs(id, 'optionFind', { value }), typed = false;
  if (!opt.ref && info.typable) {
    const f = await cs(id, 'prepField', { ref: info.typable, keyboardClear: true });
    if (f?.cleared) await cdpKeys(id, MAC ? 'Meta+a' : 'Control+a');
    await cdpType(id, value);
    // Lists filtered or fetched as you type: wait out the debounce and the request.
    await settleAfter(id, t0, 200, 1500);
    typed = true;
    opt = await cs(id, 'optionFind', { value });
  }
  if (!opt.ref) {
    const miss = await cs(id, 'comboMiss', { value, desc: info.desc, typed });
    // Leave no list hanging open over the page.
    if (miss.open) { await cdpKeys(id, 'Escape'); await cs(id, 'quiet', 60, 300); }
    throw new Error(miss.text + (miss.open ? ' The list was closed again.' : ''));
  }
  await press(opt.ref);
  const diff = await settleAfter(id, t0);
  return `Selected "${opt.name}" in ${info.desc}${(await cs(id, 'comboDone', { ref: opt.ref, name: opt.name })) || ''}` + diff;
}

// What the page shows once it has reacted to an action: the DOM goes quiet,
// then the requests the action started finish, then the DOM goes quiet again.
// Returns the "New on screen" report.
// at: the tab, or the frame the action ran in. A frame's report is followed by
// what changed on the page around it.
async function settleAfter(at, t0, quiet = 80, cap = 700) {
  const tabId = tabOf(at);
  if (!inflight.has(tabId)) return ((await after(cs(at, 'settle', quiet, cap))) || '') + await FR.aroundReport(tabId);
  await after(cs(at, 'quiet', quiet, cap));
  if (await netQuiet(tabId, t0)) await after(cs(at, 'quiet', 60, cap));
  return ((await after(cs(at, 'changeReport'))) || '') + await FR.aroundReport(tabId);
}
export const IDLE_DETACH_MS = 30000;
let idleDetachTimer = null;
export function cancelIdleDetach() {
  if (idleDetachTimer != null) { clearTimeout(idleDetachTimer); idleDetachTimer = null; }
}
export function scheduleIdleDetach(ms = IDLE_DETACH_MS) {
  cancelIdleDetach();
  if (!CAN_DEBUG) return detachAll();
  if (!dbg.size) return;
  idleDetachTimer = setTimeout(() => { idleDetachTimer = null; detachAll().catch(() => {}); }, ms);
  idleDetachTimer?.unref?.();
}
export async function detachAll() {
  cancelIdleDetach();
  await Promise.all([...dbg].map(detach));
  if (CAN_DEBUG) return;
  const ids = [...guarded];
  guarded.clear(); callAt.clear(); inflight.clear();
  // allFrames: the runtime also guarded the embedded frames it worked in.
  await Promise.all(ids.map((tabId) => chrome.scripting.executeScript({
    target: { tabId, allFrames: true }, func: () => window.__tuff?.unguard(),
  }).catch(() => {})));
}

const MAC = /Mac/i.test(navigator.userAgentData?.platform || navigator.platform);
// On macOS, DevTools key events don't run editing shortcuts unless named.
const MAC_CMD = { a: 'selectAll', c: 'copy', x: 'cut', v: 'paste', z: 'undo', backspace: 'deleteToBeginningOfLine',
  arrowleft: 'moveToBeginningOfLine', arrowright: 'moveToEndOfLine', arrowup: 'moveToBeginningOfDocument', arrowdown: 'moveToEndOfDocument' };
const MAC_CMD_SHIFT = { z: 'redo', arrowleft: 'moveToBeginningOfLineAndModifySelection', arrowright: 'moveToEndOfLineAndModifySelection',
  arrowup: 'moveToBeginningOfDocumentAndModifySelection', arrowdown: 'moveToEndOfDocumentAndModifySelection' };

// Keys that put the caret at a fixed spot (content.js caretMark has the exact list).
const CARET_KEYS = /\b(?:Home|End)\b|^(?=.*\b(?:meta|cmd|command)\b)(?=.*(?:arrow|\b(?:left|right|up|down)\b))/i;

async function cdpKeys(tabId, keys) {
  for (const k of globalThis.TuffKeys.parse(keys)) {
    if (k.text) { await cdp(tabId, 'Input.insertText', { text: k.text }); continue; }
    const mods = (k.alt ? 1 : 0) | (k.ctrl ? 2 : 0) | (k.meta ? 4 : 0) | (k.shift ? 8 : 0);
    const ch = k.key.length === 1;
    // A character with no key on a US layout (é, —, ²): insert it directly.
    if (ch && !k.keyCode && !(mods & 7)) { await cdp(tabId, 'Input.insertText', { text: k.key.repeat(k.n) }); continue; }
    // Ctrl/Meta/Alt + a character is a shortcut, not typing (Alt+a must not type "a").
    const text = mods & 6 || (mods & 1 && ch) ? undefined : k.key === 'Enter' ? '\r' : ch ? k.key : undefined;
    const cmd = MAC && k.meta && !k.ctrl && !k.alt && (k.shift ? MAC_CMD_SHIFT : MAC_CMD)[k.key.toLowerCase()];
    const base = { key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode, modifiers: mods };
    const down = { ...base, type: text ? 'keyDown' : 'rawKeyDown', text, unmodifiedText: text, ...(cmd ? { commands: [cmd] } : {}) };
    for (let i = 0; i < k.n; i++) {
      await cdp(tabId, 'Input.dispatchKeyEvent', down);
      await cdp(tabId, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
    }
  }
}

// Type like a person, one key event per character, for fields whose scripts
// listen to keydown/keyup (autocompletes, input masks, live validation). A
// character with no key on a US layout is inserted directly.
// Commands on one session run in order, so a few characters' events go out back
// to back and their replies are waited for together: one at a time, a
// 60-character string was 120 round trips.
const TYPE_BATCH = 6;
async function cdpType(tabId, text) {
  if (!dbg.has(tabId)) await ready(tabId);
  const chars = [...text];
  for (let i = 0; i < chars.length; i += TYPE_BATCH) {
    const sent = [];
    for (const ch of chars.slice(i, i + TYPE_BATCH)) {
      const k = globalThis.TuffKeys.charKey(ch);
      if (!k.keyCode) { sent.push(cdp(tabId, 'Input.insertText', { text: ch })); continue; }
      const base = { key: ch, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode, modifiers: k.shift ? 8 : 0 };
      sent.push(cdp(tabId, 'Input.dispatchKeyEvent', { ...base, type: 'keyDown', text: ch, unmodifiedText: ch }));
      sent.push(cdp(tabId, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' }));
    }
    await Promise.all(sent);
  }
}

// Type realistically, character by character, with dwell/flight delays, natural
// pauses, and self-corrected typos. Uses real CDP keyDown/keyUp for US-layout keys
// and single-char Input.insertText only for Unicode characters with no US key.
// Subtracts CDP IPC round-trip time from remaining dwell/delay sleeps so actual
// wall-clock WPM matches the configured pace instead of dragging on IPC latency.
async function cdpHumanOps(tabId, ops, { onTick } = {}) {
  if (!dbg.has(tabId)) await ready(tabId);
  await ensureBackgroundFocus(tabId);
  let typed = 0, lastTick = performance.now();
  const sleepLeft = async (targetAt) => {
    const rem = targetAt - performance.now();
    if (rem > 2) await sleep(rem);
  };
  for (let i = 0; i < ops.length; i++) {
    if (halted()) throw stoppedError();
    const op = ops[i];
    const start = performance.now();
    if (op.op === 'pause') {
      if (op.ms > 0) await sleep(op.ms);
    } else if (op.op === 'shortcut') {
      await cdpKeys(tabId, op.keys);
      if (op.delay > 0) await sleepLeft(start + op.delay);
    } else if (op.op === 'key') {
      const parsed = globalThis.TuffKeys.parse(op.keys)[0];
      const dwellEnd = start + (op.dwell || 0);
      const totalEnd = dwellEnd + (op.delay || 0);
      if (!parsed || parsed.text) {
        await cdpKeys(tabId, op.keys);
      } else {
        const mods = (parsed.alt ? 1 : 0) | (parsed.ctrl ? 2 : 0) | (parsed.meta ? 4 : 0) | (parsed.shift ? 8 : 0);
        const text = parsed.key === 'Enter' ? '\r' : undefined;
        const base = { key: parsed.key, code: parsed.code, windowsVirtualKeyCode: parsed.keyCode, nativeVirtualKeyCode: parsed.keyCode, modifiers: mods };
        await cdp(tabId, 'Input.dispatchKeyEvent', { ...base, type: text ? 'keyDown' : 'rawKeyDown', text, unmodifiedText: text });
        try { await sleepLeft(dwellEnd); }
        finally { await cdp(tabId, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' }).catch(() => {}); }
      }
      await sleepLeft(totalEnd);
    } else if (op.op === 'char') {
      const ch = op.ch;
      const k = globalThis.TuffKeys.charKey(ch);
      const dwellEnd = start + (op.dwell || 0);
      const totalEnd = dwellEnd + (op.delay || 0);
      if (!k.keyCode) {
        await cdp(tabId, 'Input.insertText', { text: ch });
        await sleepLeft(totalEnd);
      } else {
        const base = { key: ch, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode, modifiers: k.shift ? 8 : 0 };
        await cdp(tabId, 'Input.dispatchKeyEvent', { ...base, type: 'keyDown', text: ch, unmodifiedText: ch });
        try { await sleepLeft(dwellEnd); }
        finally { await cdp(tabId, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' }).catch(() => {}); }
        await sleepLeft(totalEnd);
      }
      typed++;
    }
    const nowMs = performance.now();
    if (onTick && nowMs - lastTick >= 1100) {
      lastTick = nowMs;
      onTick(i + 1, ops.length, typed);
    }
  }
  return typed;
}

const mouseMods = (s) => {
  const m = String(s || '').toLowerCase();
  return (/alt|option/.test(m) ? 1 : 0) | (/ctrl|control/.test(m) ? 2 : 0) | (/meta|cmd|command/.test(m) ? 4 : 0) | (/shift/.test(m) ? 8 : 0);
};
const mouseEv = (tabId, type, x, y, extra) => cdp(tabId, 'Input.dispatchMouseEvent', { type, x, y, button: 'none', ...extra });
async function cdpClick(tabId, x, y, clicks = 1, modifiers = 0) {
  await mouseEv(tabId, 'mouseMoved', x, y, { modifiers });
  for (let i = 1; i <= clicks; i++) {
    await mouseEv(tabId, 'mousePressed', x, y, { button: 'left', buttons: 1, clickCount: i, modifiers });
    await mouseEv(tabId, 'mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: i, modifiers });
  }
}
// Mouse drag with pauses so pointer-based sortables (dnd-kit, SortableJS) see
// real movement. A native HTML5 drag is intercepted and replayed as drag events,
// since CDP mouse moves alone never deliver dragover/drop. Returns 'dropped',
// 'refused' (HTML5 drag, target didn't accept) or null (plain mouse drag).
const GLIDE_WAIT_MAX = 60;
async function cdpDrag(tabId, p, modifiers = 0, hold = 0) {
  let data = null;
  const onEv = (src, method, params) => { if (src.tabId === tabId && method === 'Input.dragIntercepted') data = params.data; };
  const intercept = !p.surface || !!p.draggable;
  if (intercept) {
    chrome.debugger.onEvent.addListener(onEv);
    await cdp(tabId, 'Input.setInterceptDrags', { enabled: true }).catch(() => {});
  }
  let pressed = false, released = false, curX = p.x1, curY = p.y1;
  // The ghost cursor follows the real mouse: short linear hops, as long as the last step took.
  // Fire-and-forget so the page round trip never slows the drag itself.
  let hopAt = performance.now();
  const follow = (x, y) => {
    if (!agent.overlay) return;
    const now = performance.now();
    if (now - hopAt < 30) return; // at most ~30 cursor updates a second

    cs(tabId, 'cursorTo', x, y, Math.min(120, Math.max(16, now - hopAt))).catch(() => {});
    hopAt = now;
  };
  const dispatchMove = async (x, y, extra) => {
    follow(x, y);
    const pending = mouseEv(tabId, 'mouseMoved', x, y, extra);
    const slow = await Promise.race([pending.then(() => false), sleep(120).then(() => true)]);
    if (slow) await Promise.race([cdp(tabId, 'Page.captureScreenshot', { format: 'jpeg', quality: 1, optimizeForSpeed: true }).catch(() => {}), sleep(500)]);
    return pending;
  };
  try {
    // Land the cursor on the grab point before pressing.
    // The ghost cursor is cosmetic: start it gliding, but don't wait out the glide.
    const glide = agent.overlay ? await cs(tabId, 'cursorTo', p.x1, p.y1).catch(() => 0) : 0;
    if (glide) await sleep(Math.min(glide, GLIDE_WAIT_MAX));
    hopAt = performance.now();
    await dispatchMove(p.x1, p.y1, { modifiers });
    pressed = true;
    await mouseEv(tabId, 'mousePressed', p.x1, p.y1, { button: 'left', buttons: 1, clickCount: 1, modifiers });
    const holdMs = p.surface ? Math.min(Math.max(+hold || 0, 20), 3000) : Math.min(Math.max(+hold || 0, 40), 3000);
    await sleep(holdMs);
    // A small first move: pointer sortables (dnd-kit, react-beautiful-dnd) only
    // start dragging past an activation distance, and need a beat to pick up.
    // legs: the corners of the stroke (via) and then its end; one straight line without any.
    const legs = [...(p.via || []), { x: p.x2, y: p.y2 }], to = legs[0];
    const len = Math.hypot(to.x - p.x1, to.y - p.y1);
    if (len > 6) {
      curX = p.x1 + (to.x - p.x1) / len * 6; curY = p.y1 + (to.y - p.y1) / len * 6;
      await dispatchMove(curX, curY, { button: 'left', buttons: 1, clickCount: 1, modifiers });
      await sleep(p.surface ? 18 : 35);
    }
    const stepMs = p.surface ? 8 : 12, track = [];
    let from = { x: p.x1, y: p.y1 }, lead = 0;
    for (const leg of legs) {
      const d = Math.hypot(leg.x - from.x, leg.y - from.y);
      const n = d === 0 ? 0 : p.surface ? Math.max(p.via ? 2 : 6, Math.min(18, Math.round(d / 35))) : Math.max(8, Math.min(26, Math.round(d / 28)));
      for (let k = 1; k <= n; k++) track.push([from.x + (leg.x - from.x) * k / n, from.y + (leg.y - from.y) * k / n]);
      lead ||= track.length;
      from = leg;
    }
    const steps = track.length, at = (i) => track[i - 1];
    let i = 1;
    for (; i <= steps && !data; i++) {
      const [x, y] = at(i);
      if (len > 6 && i < lead && Math.hypot(x - p.x1, y - p.y1) <= 6) continue;
      curX = x; curY = y;
      await dispatchMove(x, y, { button: 'left', buttons: 1, clickCount: 1, modifiers });
      await sleep(stepMs);
    }
    if (!data) {
      // Hover at the destination so the library settles on its drop position.
      if (curX !== p.x2 || curY !== p.y2) {
        curX = p.x2; curY = p.y2;
        await dispatchMove(p.x2, p.y2, { button: 'left', buttons: 1, clickCount: 1, modifiers });
      }
      await sleep(p.surface ? 35 : 90);
      await mouseEv(tabId, 'mouseReleased', p.x2, p.y2, { button: 'left', buttons: 0, clickCount: 1, modifiers });
      released = true;
      return null;
    }
    const drag = (type, x, y) => cdp(tabId, 'Input.dispatchDragEvent', { type, x, y, data, modifiers });
    await drag('dragEnter', curX, curY);
    for (; i <= steps; i++) { const [x, y] = at(i); curX = x; curY = y; follow(x, y); await drag('dragOver', x, y); await sleep(stepMs); }
    follow(p.x2, p.y2);
    await drag('dragOver', p.x2, p.y2);
    await sleep(50);
    let res = 'dropped';
    await drag('drop', p.x2, p.y2).catch(() => { res = 'refused'; });
    await mouseEv(tabId, 'mouseReleased', p.x2, p.y2, { button: 'left', buttons: 0, clickCount: 1, modifiers });
    released = true;
    return res;
  } finally {
    if (pressed && !released) {
      if (data) await cdp(tabId, 'Input.dispatchDragEvent', { type: 'dragCancel', x: curX, y: curY, data, modifiers }).catch(() => {});
      await mouseEv(tabId, 'mouseReleased', curX, curY, { button: 'left', buttons: 0, clickCount: 1, modifiers }).catch(() => {});
    }
    if (intercept) {
      chrome.debugger.onEvent.removeListener(onEv);
      await cdp(tabId, 'Input.setInterceptDrags', { enabled: false }).catch(() => {});
    }
  }
}

// A file dropped on a drop area (upload where the page has no file input for
// it). A disk path in Chrome: the drag a user's drop sends, through the DevTools
// protocol, file and all. Otherwise (a file the agent made or the user
// attached, and always in Firefox): the same drag sent from the page's side,
// with the file in dataTransfer.files and .items. Reported is only what the
// page shows: whether it took the drag (cancelled dragover), whether it handled
// the drop, and what changed. Unlike a file input, nothing can be read back.
async function dropUpload(id, at, t0, info, { synth = null, filePath = '', dlInfo = null } = {}) {
  const name = synth ? synth.name : filePath.split(/[\\/]/).pop() || filePath;
  await FR.watch(at);
  let seen;
  if (synth) seen = await cs(at, 'dropFiles', { token: info.token, files: [synth] });
  else {
    const p = await cs(at, 'dropWatch', { token: info.token });
    if (!p) throw new Error('Page is navigating; no file was dropped.');
    const top = await FR.dragToTop(at, { x1: p.x, y1: p.y, x2: p.x, y2: p.y });
    await ready(id);
    const data = { items: [], files: [filePath], dragOperationsMask: 1 };
    const drag = (type) => cdp(id, 'Input.dispatchDragEvent', { type, x: top.x1, y: top.y1, data });
    let dropped = false;
    try {
      await drag('dragEnter');
      await drag('dragOver');
      await sleep(50);
      await drag('dragOver');
      if ((await cs(at, 'dropSeen', { token: info.token }))?.accepted) { await drag('drop'); dropped = true; }
    } finally {
      if (!dropped) await drag('dragCancel').catch(() => {});
    }
    seen = await cs(at, 'dropSeen', { token: info.token, end: true });
  }
  const diff = await settleAfter(at, t0, 100, 900);
  if (!seen?.accepted) {
    throw new Error(`${info.label} did not take a dragged file (${seen?.over ? 'its dragover was not cancelled' : 'it got no dragover'}), so nothing was dropped. ` +
      'If clicking it opens the browser\'s own file picker, that picker can\'t be driven from here: look for a file input or another way in, or ask the user to choose the file.');
  }
  const how = synth ? 'sent from the page\'s side, not as trusted input' : 'sent as a real drag through DevTools';
  const took = seen.handled ? 'the page took the drag and handled the drop' : 'the page took the drag, but did not cancel the drop (it may not have used the file)';
  const where = seen.onArea === false ? ' The drag landed on another element at that point.' : '';
  const src = dlInfo ? ` Source: download [${dlInfo.id}].` : '';
  return {
    text: await afterAction(id, t0, `Dropped "${name}" on ${info.label} (${how}): ${took}.${where}${src} A drop can't be read back like a file input: only what changed on the page shows whether it has the file.${diff}`),
    label: `Dropped ${clip(name, 36)}`,
  };
}

// Page JS through the DevTools protocol: no CSP / Trusted Types limits.
const SER = `(v) => {
  if (v === undefined) return 'undefined';
  if (typeof v === 'function') return String(v).slice(0, 500);
  if (v instanceof Node) return (v.outerHTML || v.textContent || String(v)).slice(0, 4000);
  try { const s = JSON.stringify(v, (k, x) => (x instanceof Node ? '<' + x.nodeName.toLowerCase() + '>' : x), 1); return s === undefined ? String(v) : s; }
  catch { return String(v); }
}`;
// sent.started turns true once the code may be running in the page: from then
// on a failure (a timeout, a dialog) must not be answered by running it again.
async function jsCdp(tabId, code, id, sent = {}) {
  // The evaluation lasts as long as the snippet does: run_js's own limit ends it, not CDP_TIMEOUT_MS.
  const run = (body) => { sent.started = true; return cdp(tabId, 'Runtime.evaluate', {
    expression: `(async () => { const ser = ${SER}; const sc = (${jsScope})(${JSON.stringify(id)});
      try { return ser(await Promise.race([(async (${JS_NAMES}) => ${body})(...sc.vals), sc.stopped])); } finally { sc.done(); } })()`,
    awaitPromise: true, returnByValue: true, userGesture: true,
  }, RUN_JS_TIMEOUT_MS + 5000); };
  if (!dbg.has(tabId)) await attach(tabId);
  return withFocus(tabId, async () => {
    let out = await run(`(${code}\n)`);
    if (out.exceptionDetails && /SyntaxError/.test(out.exceptionDetails.exception?.description || '')) out = await run(`{${code}\n}`);
    if (out.exceptionDetails) return { err: out.exceptionDetails.exception?.description || out.exceptionDetails.text };
    return { ok: out.result?.value ?? 'undefined' };
  });
}

// A run_js snippet gets its own timers, animation frames and fetch, so a stop
// can cancel everything it scheduled: its pending awaits then never resume.
// Runs in the page (stringified), so it must stay self-contained.
const JS_NAMES = ['setTimeout', 'setInterval', 'requestAnimationFrame', 'fetch'];
export function jsScope(id) {
  const g = globalThis, runs = (g.__tuffJs ||= new Map());
  const timers = new Set(), intervals = new Set(), frames = new Set(), ctls = new Set();
  let dead = false, onStop;
  const mark = { stopped: true };
  const stopped = new Promise((r) => { onStop = r; });
  const kill = () => {
    if (dead) return;
    dead = true;
    timers.forEach((t) => g.clearTimeout(t));
    intervals.forEach((t) => g.clearInterval(t));
    frames.forEach((t) => g.cancelAnimationFrame(t));
    ctls.forEach((c) => { try { c.abort(); } catch {} });
    runs.delete(id);
    onStop(mark);
  };
  runs.set(id, kill);
  const never = new Promise(() => {});
  const vals = [
    (fn, ms, ...a) => {
      if (dead) return 0;
      if (typeof fn !== 'function') return g.setTimeout(fn, ms, ...a);
      const t = g.setTimeout(() => { timers.delete(t); if (!dead) fn(...a); }, ms);
      timers.add(t);
      return t;
    },
    (fn, ms, ...a) => {
      if (dead) return 0;
      if (typeof fn !== 'function') return g.setInterval(fn, ms, ...a);
      const t = g.setInterval(() => { if (!dead) fn(...a); }, ms);
      intervals.add(t);
      return t;
    },
    (fn) => {
      if (dead) return 0;
      const t = g.requestAnimationFrame((ts) => { frames.delete(t); if (!dead) fn(ts); });
      frames.add(t);
      return t;
    },
    (input, init = {}) => {
      if (dead) return never;
      const c = new AbortController();
      const outer = init?.signal || (input instanceof Request ? input.signal : null);
      if (outer) { if (outer.aborted) c.abort(outer.reason); else outer.addEventListener('abort', () => c.abort(outer.reason), { once: true }); }
      ctls.add(c);
      return g.fetch(input, { ...init, signal: c.signal }).finally(() => ctls.delete(c));
    },
  ];
  // Finished on its own: forget it, but leave intervals it set on purpose running.
  const done = () => { runs.delete(id); timers.clear(); frames.clear(); ctls.clear(); };
  return { vals, stopped, mark, done };
}

// run_js calls in flight, so a stop can cancel them in the page.
const liveJs = new Map();
let jsSeq = 0;
const RUN_JS_TIMEOUT_MS = 30000;
async function killJs() {
  const runs = [...liveJs.values()];
  liveJs.clear();
  await Promise.all(runs.map(stopJs));
}
async function stopJs({ id, tabId, frameIds } = {}) {
  if (!id) return;
  const kill = () => chrome.scripting.executeScript({
    target: frameIds ? { tabId, frameIds } : { tabId }, world: 'MAIN', args: [id],
    func: (id) => { globalThis.__tuffJs?.get(id)?.(); },
  });
  if (await within(kill(), 300).then(() => true, (e) => !e.late)) return;
  // The page didn't answer: the snippet is stuck in a synchronous loop. Interrupt it.
  if (!CAN_DEBUG) return;
  const had = dbg.has(tabId);
  try {
    if (!had) await chrome.debugger.attach({ tabId }, '1.3');
    await chrome.debugger.sendCommand({ tabId }, 'Runtime.terminateExecution');
  } catch {}
  await within(kill(), 2000).catch(() => {});
  if (!had) await chrome.debugger.detach({ tabId }).catch(() => {});
}

// Run with the page believing it has focus, as it would for a user. Without it
// navigator.clipboard and other focus-gated APIs fail ("Document is not
// focused") while the panel has focus, and the model clicks around the page to
// get focus, landing on whatever control is there.
async function withFocus(tabId, fn) {
  if (dbgFocus.has(tabId)) return fn();
  const on = await cdp(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: true }).then(() => true, () => false);
  try { return await fn(); }
  finally { if (on && !dbgFocus.has(tabId)) cdp(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => {}); }
}

// The system clipboard can sit on a permission prompt or a focus check for a
// long time before it refuses: a read in Docs 1.25.0 took 26.7 s to fail with
// NotAllowedError. A working read or write answers in milliseconds.
export const CLIPBOARD_TIMEOUT_MS = 5000;
function clipboardWithin(p, what, tip = '') {
  return within(p, CLIPBOARD_TIMEOUT_MS).catch((e) => {
    if (!e.late) throw e;
    throw new Error(`${what} got no answer from the browser in ${CLIPBOARD_TIMEOUT_MS / 1000} s: clipboard access is blocked (a permission prompt, or the page does not have focus).${tip ? ` ${tip}` : ''}`);
  });
}

// Real clipboard + ⌘V/Ctrl+V: a trusted paste for pages that ignore synthetic
// ones. Focus emulation lets the page write the clipboard while the panel has focus.
async function clipboardPaste(tabId, html, text, at = tabId) {
  if (!CAN_DEBUG) return clipboardPasteFirefox(at, html, text);
  return withFocus(tabId, async () => {
    const items = { 'text/plain': text, ...(html ? { 'text/html': html } : {}) };
    const out = await clipboardWithin(cdp(tabId, 'Runtime.evaluate', {
      expression: `navigator.clipboard.write([new ClipboardItem(Object.fromEntries(Object.entries(${JSON.stringify(items)}).map(([t, v]) => [t, new Blob([v], { type: t })])))]).then(() => 1)`,
      awaitPromise: true, returnByValue: true, userGesture: true,
    }), 'Writing the clipboard for a paste', 'Use type instead.');
    if (out.exceptionDetails) throw new Error('Clipboard write failed: ' + (out.exceptionDetails.exception?.description || out.exceptionDetails.text));
    await cdpKeys(tabId, MAC ? 'Meta+v' : 'Control+v');
  });
}

// Firefox: write the clipboard from the panel, then paste with the page's own
// paste command, which the page sees as a real paste. Needs the optional
// clipboard permissions, asked for when a message is sent (sidepanel.js).
async function clipboardPasteFirefox(at, html, text) {
  if (!(await chrome.permissions.contains({ permissions: ['clipboardRead', 'clipboardWrite'] })))
    throw new Error('The page ignored the paste, and the clipboard fallback needs clipboard access. Ask the user to allow it (it is asked for when they send a message), or use type instead.');
  const items = { 'text/plain': new Blob([text], { type: 'text/plain' }), ...(html ? { 'text/html': new Blob([html], { type: 'text/html' }) } : {}) };
  await clipboardWithin(navigator.clipboard.write([new ClipboardItem(items)]).catch((e) => { throw new Error('Clipboard write failed: ' + e.message); }), 'Writing the clipboard for a paste', 'Use type instead.');
  if (!(await cs(at, 'execPaste'))) throw new Error('The page refused the paste. Use type instead.');
}

// system:true also writes the user's clipboard. The panel may not be allowed to (no
// focus in Chrome, no clipboardWrite permission in Firefox): the result says which.
async function systemClipboardWrite(text) {
  if (!navigator?.clipboard?.writeText) return ' (the system clipboard is not available here and was not written)';
  try { await clipboardWithin(navigator.clipboard.writeText(text), 'Writing the system clipboard'); return ' (and system clipboard)'; }
  catch (e) { return ` (the system clipboard was NOT written: ${clip(String(e?.message || e), 120)}${CAN_DEBUG ? '' : '; in Firefox the user has to allow clipboard access, which is asked for when they send a message'})`; }
}

// ── Agent virtual clipboard (isolated from OS clipboard unless system:true) ──
let agentClipboard = { kind: null, text: '', html: null, imageDataUrl: null, imageWidth: 0, imageHeight: 0, source: '', updatedAt: 0 };
export function getClipboard() { return { ...agentClipboard }; }
export function resetClipboard() { agentClipboard = { kind: null, text: '', html: null, imageDataUrl: null, imageWidth: 0, imageHeight: 0, source: '', updatedAt: 0 }; }

async function clipboardPasteImage(tabId, dataUrl, at = tabId) {
  const m = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/);
  if (!m) throw new Error('Clipboard image is missing or invalid.');
  const mime = m[1] === 'image/png' ? 'image/png' : 'image/png';
  if (!CAN_DEBUG) {
    if (!(await chrome.permissions.contains({ permissions: ['clipboardRead', 'clipboardWrite'] }))) {
      throw new Error('The page ignored synthetic image paste, and the real clipboard fallback needs clipboard access.');
    }
    const blob = await (await fetch(dataUrl)).blob();
    await clipboardWithin(navigator.clipboard.write([new ClipboardItem({ [mime]: blob })]).catch((e) => { throw new Error('Clipboard image write failed: ' + e.message); }), 'Writing the image to the clipboard');
    if (!(await cs(at, 'execPaste'))) throw new Error('The page refused the image paste.');
    return;
  }
  return withFocus(tabId, async () => {
    const out = await clipboardWithin(cdp(tabId, 'Runtime.evaluate', {
      expression: `(async () => { const r = await fetch(${JSON.stringify(dataUrl)}); const b = await r.blob(); await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); return 1; })()`,
      awaitPromise: true, returnByValue: true, userGesture: true,
    }), 'Writing the image to the clipboard');
    if (out.exceptionDetails) throw new Error('Clipboard image write failed: ' + (out.exceptionDetails.exception?.description || out.exceptionDetails.text));
    await cdpKeys(tabId, MAC ? 'Meta+v' : 'Control+v');
  });
}

// Paste text / markdown / HTML / image at the caret (or into a ref). Synthetic paste
// first (keeps the user's clipboard), then the real clipboard if the page ignored it.
async function pasteContent(id, a = {}) {
  // Into the named field's document, or the one that holds the caret (which may be an embedded frame).
  const at = a.ref != null || a.target != null ? await FR.place(id, a) : await FR.focused(id, a);
  await FR.watch(at);
  const useClip = a.from_clipboard === true || (!a.text && !a.html && !a.markdown && agentClipboard.kind === 'image');
  if (useClip && agentClipboard.kind === 'image' && agentClipboard.imageDataUrl) {
    if (!a.clipboard) {
      const r = await cs(at, 'pasteImage', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, selector: a.selector, dataUrl: agentClipboard.imageDataUrl });
      if (!r) throw new Error('Page is navigating; try again.');
      if (!r.unhandled) return r.text;
    }
    await cs(at, 'keyPrep', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, editable: true });
    await clipboardPasteImage(id, agentClipboard.imageDataUrl, at);
    return `Pasted clipboard image (${agentClipboard.imageWidth || '?'}×${agentClipboard.imageHeight || '?'}) through the clipboard` + ((await cs(at, 'settle', 100, 900)) || '');
  }
  let html = a.html != null ? String(a.html)
    : a.markdown != null ? mdToHtml(a.markdown)
    : (useClip && agentClipboard.html) ? agentClipboard.html : null;
  let text = a.text != null ? String(a.text)
    : html ? htmlToText(html)
    : (useClip && agentClipboard.kind === 'text') ? agentClipboard.text : '';
  if (html || text) {
    const put = await putSecrets(id, at, text), rich = put && html ? await putSecrets(id, at, html, { html: true }) : null;
    if (put) {
      if (put.seal) await cs(at, 'sealField', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, selector: a.selector });
      text = put.text;
      html = rich?.text ?? html;
    }
  }
  if (!text && !html) throw new Error(useClip ? 'The agent clipboard is empty. Copy or write something first.' : 'paste needs text, markdown, html, or from_clipboard:true');
  if (!a.clipboard) {
    const r = await cs(at, 'paste', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, selector: a.selector, html, text });
    if (!r) throw new Error('Page is navigating; try again.');
    if (!r.unhandled) return r.text;
  }
  await cs(at, 'keyPrep', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, editable: true });
  await clipboardPaste(id, html, text, at);
  return `Pasted ${html ? 'formatted ' : ''}text (${text.length} chars) through the clipboard` + ((await cs(at, 'settle', 80, 900)) || '');
}

// Text into a rich editor with trusted input only: make sure the caret is in
// it, clear it with select-all and Backspace, insert each line with
// Input.insertText, and break lines the way this editor expects (Shift+Enter in
// a chat composer, where Enter sends; Enter in a document).
async function typeRich(id, f, s, a, at = id) {
  if (!f.focused) {
    if (!f.own) throw new Error('The caret is not in an editor. Click into it first, or pass its ref. Nothing was typed.');
    let p = await cs(at, 'point', { ref: f.ref });
    if (p && !p.covered) p = await FR.toTop(at, p);
    if (p && !p.covered && await FR.lands(at, p)) await cdpClick(id, p.x, p.y);
    if (!(await cs(at, 'editorFocused'))) throw new Error(`${f.desc} did not take focus, so nothing was typed. Click into it, then type without a ref.`);
  }
  if (f.replace && f.cleared) {
    await cdpKeys(id, MAC ? 'Meta+a' : 'Control+a');
    await cdpKeys(id, 'Backspace');
  }
  const newline = f.composer ? 'Shift+Enter' : 'Enter';
  const parts = s.split('\n');
  for (let i = 0; i < parts.length; i++) {
    if (i) await cdpKeys(id, newline);
    if (parts[i]) await cdp(id, 'Input.insertText', { text: parts[i] });
  }
  // The editor should now show all the text typed (editors may restyle text,
  // so only its words are compared).
  const words = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // Only for a named editor: typing at the caret may go to a hidden input box
  // (Google Docs) whose text never shows there.
  const want = f.own ? words(s.slice(0, 18000)) : '';
  const shown = want ? words((await after(cs(at, 'editorText', Math.max(4000, s.length + 500)))) || '') : '';
  const warn = want && !shown.includes(want) ? `\nWarning: the editor does not show the typed text afterwards (it shows “${clip(shown, 80)}”). Read it before going on.` : '';
  const sub = a.submit ? await submitKey(id, at, f) : { tail: '' };
  return `Typed "${clip(s, 60)}" into ${f.desc}${parts.length > 1 ? ` (${parts.length} lines, ${newline} between them)` : ''}${sub.tail}${warn}`;
}

// Run a function in a tab's top frame (or given frames) and return its result.
async function page(tabId, func, args = [], world = 'ISOLATED', frameIds) {
  if (paused) throw pausedError();
  const gen = haltGen;
  try {
    const [r] = await chrome.scripting.executeScript({ target: frameIds ? { tabId, frameIds } : { tabId }, func, args, world });
    if (gen !== haltGen) throw stoppedError();
    return r?.result;
  } catch (e) { if (e?.name === 'AbortError') throw e; const f = friendly(e); if (f) throw f; return null; }
}

// ── Checklist / Plan: requirement tracking with revisions & reminder budgets ──
export const plan = new PlanStore();
export { PLAN_LIMITS };
// Rebuild from a saved chat's checklist calls.
export function restoreChecklist(messages = []) {
  plan.reset();
  for (const m of messages) for (const tc of m.tool_calls || []) {
    if (tc.function?.name !== 'checklist') continue;
    try { plan.apply(JSON.parse(tc.function.arguments || '{}'), { replay: true }); } catch {}
  }
}
// Items not yet done, failed, or blocked: the run isn't finished while there are any.
export const openChecklist = () => plan.openItems();

// ── Tool arguments as models really send them ──
// Weaker models emit near-JSON: a code fence, a double-encoded string, raw
// newlines inside strings, trailing commas, or no braces. null if nothing parses.
export function parseArgs(raw) {
  const s = String(raw ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  if (!s) return {};
  for (const t of [s, repairJson(s), repairJson(`{${s}}`)]) {
    try {
      let v = JSON.parse(t);
      if (typeof v === 'string') v = JSON.parse(v);
      if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch {}
  }
  return null;
}
function repairJson(s) {
  let out = '', str = false, esc = false;
  for (const ch of s) {
    if (str) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') str = false;
      else if (ch === '\n' || ch === '\r' || ch === '\t') { out += ch === '\n' ? '\\n' : ch === '\r' ? '\\r' : '\\t'; continue; }
    } else if (ch === '"') str = true;
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

// A call as the model sent it → the tool it runs and its arguments (null: not JSON).
export function callOf(tc) {
  const a = parseArgs(tc.function.arguments);
  return a ? unwrapMore(tc.function.name, a, parseArgs) : [tc.function.name, a];
}

// Names other agents use for these tools, which models trained on them reach for.
const ALIAS = {
  click_element: 'click', left_click: 'click', type_text: 'type', input_text: 'type', fill: 'type', fill_field: 'type',
  press_key: 'key', press: 'key', keypress: 'key', send_keys: 'key', go_to_url: 'navigate', goto: 'navigate', open_url: 'navigate',
  visit: 'navigate', new_tab: 'tab_open', open_tab: 'tab_open', switch_tab: 'tab_switch', close_tab: 'tab_close',
  extract_content: 'get_text', get_page_text: 'get_text', read_text: 'get_text', snapshot: 'read_page', get_page: 'read_page',
  page_snapshot: 'read_page', execute_js: 'run_js', evaluate: 'run_js', javascript: 'run_js', take_screenshot: 'screenshot',
  select_dropdown_option: 'select_option', scroll_page: 'scroll', go_back: 'navigate', scroll_down: 'scroll', scroll_up: 'scroll',
  create_file: 'output_file', write_file: 'output_file', save_file: 'output_file', export_file: 'output_file',
  upload_file: 'upload', browser_upload: 'upload', download_file: 'download', browser_download: 'download',
  browser_clipboard: 'clipboard', browser_table: 'table', browser_plan: 'checklist', agent_request_help: 'request_help',
  ask_user_question: 'ask_user', ask_question: 'ask_user', ask_questions: 'ask_user', AskUserQuestion: 'ask_user', ask: 'ask_user',
};
// "12", 12, "[e12]", "ref=e12" → "e12".
const normRef = (v) => {
  if (v == null || v === '') return v;
  const s = String(v).trim().replace(/^\[|\]$/g, '').replace(/^ref\s*[:=]\s*/i, '');
  return /^\d+$/.test(s) ? 'e' + s : s;
};
// Constrained decoders (Wafer, InferenceNet) fill every schema field, so the
// unused ones arrive as zero values: ref:"", to_target:"", x:0,y:0 next to a
// ref, to_dx:0, region:[0,0,0,0], points:[]. Taken at face value they click a
// corner or hide a real destination, so drop them before anything reads them.
const blank = (v) => v == null || (typeof v === 'string' && !v.trim());
const zero = (v) => v == null || v === '' || (Number.isFinite(+v) && +v === 0);
const COORD_KEYS = ['x', 'y', 'start_x', 'start_y', 'from_x', 'from_y', 'to_x', 'to_y', 'dx', 'dy', 'to_dx', 'to_dy', 'points', 'paths', 'region', 'regions'];
function stripPlaceholders(name, a) {
  for (const k of ['ref', 'target', 'near', 'selector', 'to_ref', 'to_target', 'to_near', 'element', 'element_ref', 'ref_id', 'space', 'view', 'modifiers', 'where', 'to_position', 'save_as', 'description', 'mime_type', 'scope', 'query', 'filename', 'path', 'reason', 'needed_from_user', 'user_file', 'output_file']) {
    if (k in a && blank(a[k])) delete a[k];
  }
  for (const k of ['view_id', 'nth', 'delay_ms', 'offset', 'occurrence', 'download_id']) if (k in a && zero(a[k])) delete a[k];
  if ('region' in a && (blank(a.region) || (Array.isArray(a.region) && a.region.every(zero)))) delete a.region;
  for (const k of ['points', 'paths', 'regions']) if (k in a && (a[k] == null || (Array.isArray(a[k]) && !a[k].length))) delete a[k];
  if ('expect' in a) {
    const cleaned = cleanExpect(a.expect);
    if (cleaned === undefined) delete a.expect; else a.expect = cleaned;
  }
  const dropPair = (x, y, when) => {
    if (!(x in a) && !(y in a)) return;
    if ((a[x] == null && a[y] == null) || (when && zero(a[x]) && zero(a[y]))) { delete a[x]; delete a[y]; }
  };
  // A start that is already named (or a burst) makes a 0,0 point a filler.
  // canva_set's x and y are where the element goes: 0,0 is the corner, unless width and height are 0 as well.
  const placed = name === 'canva_set' && !(a.w != null && a.h != null && zero(a.w) && zero(a.h));
  const named = a.ref != null || a.target != null || a.selector != null || a.element != null || a.index != null;
  for (const [x, y] of [['x', 'y'], ['start_x', 'start_y'], ['from_x', 'from_y']]) dropPair(x, y, (named && !placed) || a.points != null || a.paths != null);
  const toNamed = a.to_ref != null || a.to_target != null;
  dropPair('to_x', 'to_y', toNamed);
  if (name === 'drag' || name === 'drag_paths') {
    const otherDest = toNamed || a.to_x != null || a.to_y != null;
    dropPair('to_dx', 'to_dy', otherDest);
    dropPair('dx', 'dy', otherDest);
  }
  // space only says how to read coordinates; with none left it is filler too.
  if (a.space != null && !COORD_KEYS.some((k) => a[k] != null)) delete a.space;
}
export function normalize(name, a) {
  a = a && typeof a === 'object' ? { ...a } : {};
  // An MCP server's tool takes its arguments exactly as its own schema says.
  if (isMcpTool(name)) return [name, a];
  // A pack tool called through the pack's stand-in (sites/index.js) is that tool's call.
  [name, a] = unwrapMore(name, a, parseArgs);
  if (name === 'go_back') a.url = 'back';
  if (name === 'scroll_down' || name === 'scroll_up') a.direction ??= name.slice(7);
  name = ALIAS[name] || name;
  stripPlaceholders(name, a);
  if (name !== 'bookmarks' && name !== 'checklist' && name !== 'output_file' && name !== 'upload' && name !== 'table') {
    a.ref ??= a.element ?? a.element_ref ?? a.ref_id ?? a.index;
    if (a.ref != null) a.ref = normRef(a.ref);
    if (a.to_ref != null) a.to_ref = normRef(a.to_ref);
  } else if (name === 'upload') {
    a.ref ??= a.element ?? a.element_ref ?? a.ref_id;
    if (a.ref != null) a.ref = normRef(a.ref);
  }
  if (name === 'drag' || name === 'drag_paths') {
    if (a.hold == null && a.hold_ms != null) a.hold = a.hold_ms;
    if (a.to_position == null && a.where != null) a.to_position = a.where;
    delete a.where;
    if (a.x == null && (a.start_x != null || a.from_x != null)) a.x = a.start_x ?? a.from_x;
    if (a.y == null && (a.start_y != null || a.from_y != null)) a.y = a.start_y ?? a.from_y;
    delete a.start_x; delete a.start_y; delete a.from_x; delete a.from_y;
    if (a.dx == null && a.to_dx != null) a.dx = a.to_dx;
    if (a.dy == null && a.to_dy != null) a.dy = a.to_dy;
    delete a.to_dx; delete a.to_dy;
    if (a.from && typeof a.from === 'object' && a.x == null && a.y == null) { a.x = a.from.x; a.y = a.from.y; delete a.from; }
    if (a.to && typeof a.to === 'object' && a.to_x == null && a.to_y == null) { a.to_x = a.to.x; a.to_y = a.to.y; delete a.to; }
    if (Array.isArray(a.paths)) {
      a.paths = a.paths.map((p) => (p && typeof p === 'object' && !Array.isArray(p)
        ? { ...p, ...(p.ref != null ? { ref: normRef(p.ref) } : {}), ...(p.to_ref != null ? { to_ref: normRef(p.to_ref) } : {}) }
        : p));
    }
  }
  if (name === 'scroll') {
    if (a.find == null && (a.text != null || a.query != null)) a.find = a.text ?? a.query;
    delete a.text; delete a.query;
  }
  if (name === 'screenshot') {
    if (a.save_as == null && a.filename != null && !blank(a.filename)) a.save_as = a.filename;
    for (const k of ['ref', 'target', 'selector']) {
      if (typeof a[k] === 'string' && !a[k].trim()) delete a[k];
    }
    if (a.ref == null && typeof a.target === 'string' && /^(?:f\d+)?e\d+$/.test(a.target.trim())) {
      a.ref = a.target.trim();
      delete a.target;
    }
  }
  if (name === 'output_file') {
    a.filename ??= a.name ?? a.file ?? a.path;
    a.content ??= a.text ?? a.data ?? a.body;
    a.mime_type ??= a.mime ?? a.type;
  }
  if (name === 'type') a.text ??= a.value ?? a.content ?? a.input;
  if (name === 'navigate' || name === 'tab_open') a.url ??= a.href ?? a.link;
  if (name === 'get_text') {
    // url or urls: pages to read in the background. Fillers ("", []) mean the tab.
    const list = wantedUrls(a);
    delete a.url;
    if (list.length) a.urls = list; else delete a.urls;
  }
  if (name === 'key') a.keys ??= a.key ?? a.combo;
  if (name === 'tab_close' && a.tab_ids == null && a.tab_id != null) a.tab_ids = [a.tab_id];
  if (name === 'tab_close' && !Array.isArray(a.tab_ids) && a.tab_ids != null) a.tab_ids = [a.tab_ids];
  return [name, a];
}

// ── Helpers ──
// tab_id aims one call at another tab; it does not make that tab current
// (only tab_switch and tab_open do). Switching here sent the next untargeted
// paste and Enter to the wrong tab.
async function resolveTab(a = {}) {
  const id = await pickTab(a);
  await siteGate(id, a);
  return id;
}
async function pickTab(a = {}) {
  if (agent.lockedTabId != null) {
    const id = agent.lockedTabId;
    if (a.tab_id != null && +a.tab_id !== id) {
      throw new Error(`Single-tab mode is active: TuffAgent can only access its locked tab [${id}].`);
    }
    await chrome.tabs.get(id).catch(() => {
      throw new Error('The locked tab was closed. Pin another tab or switch Tab access to Everything.');
    });
    agent.tabId = id;
    return id;
  }
  if (a.tab_id != null) {
    const id = +a.tab_id;
    await chrome.tabs.get(id).catch(() => { throw new Error(`No tab ${id}. Call tabs_list.`); });
    await bringUser(id);
    return id;
  }
  if (agent.tabId != null) {
    const ok = await chrome.tabs.get(agent.tabId).catch(() => null);
    if (ok) { await bringUser(agent.tabId); return agent.tabId; }
  }
  const [t] = await chrome.tabs.query({ active: true, windowId: agent.windowId ?? undefined });
  if (!t) throw new Error('No active tab.');
  agent.tabId = t.id;
  agent.shown ??= t.id;
  return t.id;
}

function toUrl(s) {
  s = String(s || '').trim();
  // "localhost:3000" and "example.com:8080/x" are a host and a port, not a scheme.
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s)) return s;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(s)) return 'http://' + s;
  if (/^[^\s/]+\.[a-z]{2,}(:\d+)?([/?#]|$)/i.test(s)) return 'https://' + s;
  return searchUrl(agent.search, s);
}

// ── Consent banners (obstacles.js) ──
// A cookie banner is cleared before the model's first look at a page: at the
// start of a run and after every navigation. The page finds it (content.js
// opening / consentNext); the clicks go through run('click'), the path a
// model's click takes: a real press where trusted input is on, with its
// fallbacks, and the synthetic click in Firefox. What was done, or why a
// banner was left, is one line above the page context; nothing is said when
// there was no banner.
// Origins where a wait for a late banner found none: not waited for again this session.
const consentWaited = new Set();
let consentBusy = false;
const quoted = (list) => list.map((l) => `“${l}”`).join(', then ');
// A banner that is a frame from another site (Sourcepoint, TrustArc's settings,
// or an unknown platform): the page runtime runs inside the page's readable
// frames (frames.js), preferring the frame the page named (ref). Refs carry the
// frame's name, so the clicks below go to that frame through the same path a
// model's click on such a ref takes.
async function consentInFrame(id, policy, { ref = null, layer2 = false, waitMs = 0 } = {}) {
  const end = performance.now() + waitMs;
  for (;;) {
    // Never clicked for the user in a frame on a Read-only site (Blocked ones are never named).
    const frames = (await FR.scan(id).catch(() => [])).filter((f) => !FR.ruleOf(f));
    const ordered = ref ? [...frames.filter((f) => f.ownerRef === ref), ...frames.filter((f) => f.ownerRef !== ref)] : frames;
    for (const f of ordered) {
      const c = await cs(f, 'consentScan', { policy, watch: false, framed: true, layer2 }).catch(() => null);
      if (c?.id && !c.frame) return { c, at: f };
    }
    if (performance.now() >= end) return null;
    await sleep(120);
  }
}
const leftNote = (what, c, policy) => {
  const offers = (c.offers || []).map((o) => `[${o.ref}] “${o.label}”`).join(', ');
  if (c.pay) return `A cookie banner${what} is open and was left as it is: refusing on it costs money or a subscription (a consent-or-pay wall), which is the user's choice to make. Ask them if it blocks the task.`;
  return policy === 'accept'
    ? `A cookie banner${what} is open and was left as it is: no accept button was recognised${offers ? ` (it has ${offers})` : ''}.`
    : `A cookie banner${what} is open and was left as it is: it has no reject option${offers ? ` (it has ${offers})` : ''}, and the user's setting is to reject cookies, never to accept them on their behalf. Leave it unless it blocks the task.`;
};
async function clearConsent(id, c, policy) {
  const rootId = c.id, rootName = c.name || '';
  let what = rootName ? ` (${rootName})` : '', at = id, enteredFromManage = false, inLayer2 = false;
  if (c.frame) {
    const inner = await consentInFrame(id, policy, { ref: c.frameRef });
    if (!inner) {
      // A generic overlay iframe that turned out not to be a cookie notice: say nothing.
      if (rootId === 'generic') return { note: '', acted: false };
      return { note: `A cookie banner${what} is open in a frame from another site (${c.frame}) and was left as it is: its buttons could not be found in that frame. If it blocks the task, take a screenshot and click its ${policy === 'accept' ? 'accept' : 'reject'} button by x/y.`, acted: false };
    }
    ({ c, at } = inner);
    what = c.name ? ` (${c.name}, in a frame)` : ' (in a frame)';
  }
  if (c.left) return { note: leftNote(what, c, policy), acted: false };
  const clicked = [];
  let step = c, done = false, why = '', backedOut = false, earlyNote = '';
  // Whatever the banner's click prints is not shown to the model, so it must not
  // become a base for later snapshot deltas either.
  const keep = [batchSuppressMajor, batchSawMajor];
  consentBusy = true; batchSuppressMajor = true;
  try {
    for (let i = 0; i < 4 && step?.ref; i++) {
      await run('click', { ref: step.ref, tab_id: id, view: 'compact' }, { _internal: true });
      clicked.push(step.label);
      // The settings had no way to refuse everything at once: closed again, banner left.
      if (step.pick === 'close2') { backedOut = true; break; }
      // null: the page navigated (a consent page moved on to the site). A
      // banner frame that went away with its answer is gone too.
      const n = await cs(at, 'consentNext', { id: c.id, after: step.pick, framed: at !== id, layer2: inLayer2 }).catch((e) => { if (at === id) throw e; return { gone: true }; });
      if (n?.frame) {
        // Clicking Manage opened a cross-origin settings frame (e.g. TrustArc).
        const inner = await consentInFrame(id, policy, { ref: n.frameRef, layer2: true, waitMs: 1500 });
        if (!inner) { why = ` (its settings frame ${n.frame} could not be read)`; break; }
        ({ c, at } = inner);
        enteredFromManage = true; inLayer2 = true;
        const nm = c.name || rootName;
        what = nm ? ` (${nm}, in a frame)` : ' (in a frame)';
        if (c.left) {
          earlyNote = c.pay
            ? leftNote(what, c, policy)
            : `A cookie banner${what} is still open after clicking ${quoted(clicked)}: its settings have no one-click reject${(c.offers || []).length ? ` (it has ${c.offers.map((o) => `[${o.ref}] “${o.label}”`).join(', ')})` : ''}, and the user's setting is to reject cookies, never to accept them on their behalf. Leave it unless it blocks the task.`;
          break;
        }
        step = c;
        continue;
      }
      if (!n || n.gone) {
        // After answering inside a layer-2 settings frame, verify the top-page banner cleared too.
        if (enteredFromManage && at !== id) {
          const top = await cs(id, 'consentNext', { id: rootId, after: 'reject2' }).catch(() => ({ gone: true }));
          if (!top || top.gone) { done = true; break; }
          step = null; break;
        }
        done = true; break;
      }
      step = n.stuck ? null : n;
    }
  } catch (e) {
    if (e?.name === 'AbortError' || e?.code === 'DIALOG_OPEN') throw e;
    why = ` (${firstLine(e.message)})`;
  } finally { consentBusy = false; [batchSuppressMajor, batchSawMajor] = keep; }
  const acted = clicked.length > 0;
  if (earlyNote) return { note: earlyNote, acted };
  if (done) return { note: `Cookie banner${what} dismissed: clicked ${quoted(clicked)}.`, acted };
  if (backedOut) return { note: `A cookie banner${what} is open and was left as it is: neither it nor its settings offer a one-click reject, and the user's setting is to reject cookies, never to accept them on their behalf. Leave it unless it blocks the task.`, acted };
  return {
    note: clicked.length
      ? `A cookie banner${what} is still open: clicking ${quoted(clicked)} did not close it${why}.`
      : `A cookie banner${what} is open and could not be dismissed${why}.`,
    acted,
  };
}
// A page's first view with its consent banner seen to: { s: snapshot or null, note, ms }.
// view:false skips the snapshot (a canvas app gets a capture instead).
async function openingView(id, maxChars, { view = true, wait = true } = {}) {
  const policy = agent.consent || 'off';
  const plain = async () => ({ s: view ? await cs(id, 'snapshot', { mode: 'all', maxChars, wait: true }) : null, note: '' });
  if (policy === 'off' || consentBusy) return plain();
  let origin = '';
  try { origin = new URL((await chrome.tabs.get(id)).url).origin; } catch {}
  const first = await cs(id, 'opening', { policy, maxChars, view, wait, watch: !consentWaited.has(origin) });
  // An older page runtime (a tab from before an update) has no opening().
  if (!first || typeof first !== 'object') return plain();
  if (first.watched && !first.consent && origin) { consentWaited.add(origin); if (consentWaited.size > 300) consentWaited.delete(consentWaited.values().next().value); }
  // opening() returns its snapshot inside an object, which cs() does not pass to
  // FR.expand: write cross-origin frames in here, as the plain snapshot call does.
  const framed = async (snap) => (typeof snap === 'string' && snap ? FR.expand(id, 'snapshot', [{ mode: 'all', maxChars }], snap) : snap);
  if (!first.consent) return { s: await framed(first.snapshot), note: '', ms: first.consentMs };
  const { note, acted } = await clearConsent(id, first.consent, policy);
  if (!note && !acted) return { s: await framed(first.snapshot), note: '', ms: first.consentMs };
  return { s: !acted && first.snapshot != null ? await framed(first.snapshot) : (await plain()).s, note, ms: first.consentMs, consent: `${first.consent.id}:${first.consent.pick || (first.consent.frame ? 'frame' : 'left')}` };
}

// A new page's content and controls, once it has rendered (apps often draw
// after DOMContentLoaded), so the model can read and act without a read_page.
async function quickSnapshot(tabId, maxChars = 10000, view = null) {
  // The banner's own click navigated (a consent page): its caller takes the view.
  if (consentBusy) return '';
  try {
    const pdf = await pdfTabOf(tabId);
    if (pdf) return `\n\nPage now:\n${await pdfView(pdf, { maxChars }, callSignal())}`;
    const { s, note } = await openingView(tabId, maxChars);
    // A new page: always printed in full, and the base later views compare to.
    const opts = view ? { full: true, ordinal: view.ordinal, floor: view.floor } : { full: true };
    return s ? `\n\n${note ? `${note}\n\n` : ''}Page now:\n${await deltaSnapshot(tabId, 'page:all', s, opts)}` : note ? `\n\n${note}` : '';
  } catch (e) { return `\n\n(${e.message})`; }
}

// A tab opened in the background: the top of its page, short, with refs. It used
// to come back as a title and an address, and one run then spent four reads over
// three rounds finding out what each tab held.
export const TAB_DIGEST = { chars: 2000, ms: 4000 };
async function tabDigest(id, url) {
  if (siteRuleFor(agent.siteRules, url)?.rule === 'blocked') return '';
  try {
    const pdf = await pdfTabOf(id);
    const s = await within(pdf ? pdfView(pdf, { maxChars: TAB_DIGEST.chars }, callSignal())
      : cs(id, 'snapshot', { mode: 'all', viewportOnly: true, maxChars: TAB_DIGEST.chars, wait: true }), TAB_DIGEST.ms);
    if (typeof s !== 'string' || !s.trim()) return '';
    // It is that tab's text, not the current one's.
    await noteRead('read_page', { tab_id: id }, { text: s }).catch(() => {});
    return `\n\nTop of that page (the rest: read_page or get_text with tab_id ${id}):\n${s}`;
  } catch { return ''; }
}

// Wait until a tab the page opened has its document (DOMContentLoaded).
async function tabReady(tabId) {
  const n = nav.get(tabId);
  if (n?.pending) return waitNav(tabId);
  if (n) return;
  const t = await chrome.tabs.get(tabId).catch(() => null);
  if (t?.status === 'loading') await loaded(tabId);
}

// After an input action: if it opened a tab or kicked off a navigation, wait
// for the new document and hand back a fresh snapshot — saves the model a
// round trip, and keeps it from acting on a tab it has left.
async function afterAction(tabId, t0, text, state = null, view = null) {
  if (!navStartedSince(tabId, t0)) await sleep(0);
  const locked = agent.lockedTabId != null;
  // A tab with an opener is ours only if this tab opened it; one with no opener
  // (some window.open and noopener links) counts if it is in our window.
  const born = opened.filter((o) => o.at >= t0 && o.id !== tabId && (locked ? o.opener === tabId : (o.opener === tabId || (o.opener == null && o.windowId === agent.windowId))));
  if (born.length) {
    for (const o of born) opened.splice(opened.indexOf(o), 1);
    const o = born[born.length - 1];
    if (locked) {
      // Single-tab mode: never leave the locked tab or steal focus from the user.
      // Restore the user's foreground tab if Chrome activated the popup, close
      // the spawned tab, and navigate the locked tab to its URL instead.
      const t0Tab = await chrome.tabs.get(o.id).catch(() => null);
      if (t0Tab?.active) {
        const prev = activeByWin.get(t0Tab.windowId)?.prev;
        if (prev && prev !== o.id && prev !== tabId) chrome.tabs.update(prev, { active: true }).catch(() => {});
      }
      let nextUrl = t0Tab?.url || t0Tab?.pendingUrl || '';
      if (!/^https?:/i.test(nextUrl)) {
        await Promise.race([tabReady(o.id), sleep(1500)]);
        const t1Tab = await chrome.tabs.get(o.id).catch(() => null);
        nextUrl = t1Tab?.url || t1Tab?.pendingUrl || nextUrl;
      }
      await chrome.tabs.remove(o.id).catch(() => {});
      if (/^https?:/i.test(nextUrl)) {
        const wait = loaded(tabId);
        await chrome.tabs.update(tabId, { url: nextUrl });
        // The locked tab's page may ask before it is left (beforeunload).
        await raceDialog(tabId, wait).catch((e) => {
          wait.cancel();
          throw e.code === 'DIALOG_OPEN' ? Object.assign(new Error(`${text}\nThe link opened a new tab, which single-tab mode closed to open it here instead, but this page asked first. ${e.message}`), { code: e.code, dialog: e.dialog }) : e;
        });
        if (state) { state.navigated = true; state.tabId = tabId; }
        const now = await chrome.tabs.get(tabId).catch(() => null);
        return `${text}\nOpened link in this locked tab → ${now?.title || ''} — ${now?.url || nextUrl}` + (await quickSnapshot(tabId, 10000, view));
      }
      return `${text}\n(Blocked a popup/new tab in single-tab mode.)`;
    }
    if (state) state.newTab = o.id;
    await tabReady(o.id);
    const t = await chrome.tabs.get(o.id).catch(() => null);
    if (t) {
      if (!t.active) { if (state) state.backgroundTab = o.id; return `${text}\nOpened a background tab [${t.id}] ${t.title || ''} — ${t.url || t.pendingUrl || ''} (tab_switch to use it).`; }
      agent.tabId = t.id;
      agent.shown = t.id;
      if (state) state.tabId = t.id;
      return `${text}\nOpened a new tab [${t.id}] ${t.title || ''} — ${t.url || t.pendingUrl || ''} (now the current tab; the old one is [${tabId}]).` +
        (await quickSnapshot(t.id, 10000, view));
    }
  }
  if (!navStartedSince(tabId, t0)) {
    const spa = nav.get(tabId)?.spa;
    if (spa && spa.at >= t0 && state) state.navigated = true;
    // The page stayed: what an action in a frame changed around the frame, and
    // any frame the action sent to a new document (with that document's view).
    const frames = await FR.aroundReport(tabId) + await FR.navigated(tabId, t0);
    return (spa && spa.at >= t0 ? `${text}\nURL changed → ${spa.url}` : text) + frames;
  }
  FR.dropAround(tabId);
  if (state) { state.navigated = true; state.tabId = tabId; }
  await waitNav(tabId);
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  return `${text}\nPage navigated → ${tab?.title || ''} — ${tab?.url || ''}` + (await quickSnapshot(tabId, 10000, view));
}

// Canvas apps say what a click selected (a shape, the page background), so the
// model never fills or moves the wrong element.
async function selectionNote(tabId) {
  const t = await chrome.tabs.get(tabId).catch(() => null);
  const p = packsForUrl(t?.url).find((x) => x.selection);
  if (!p) return '';
  try { const s = await p.selection(API, tabId); return s ? `\n${s}` : ''; } catch { return ''; }
}

// ── Downloads ──
const bytes = (n) => (!(n > 0) ? '? bytes' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
const fmtDownload = (d) => `[${d.id}] ${String(d.filename || '').split(/[\\/]/).pop() || '(no file yet)'} — ${d.mime || 'unknown type'}, ${bytes(d.fileSize || d.totalBytes || d.bytesReceived)}, ${d.state}` +
  `${d.error ? ` (${d.error})` : ''}, started ${ago(Date.parse(d.startTime))}, from ${hostOf(d.finalUrl || d.url)}`;
const downloadsSince = (ms) => chrome.downloads.search({ startedAfter: new Date(ms).toISOString(), orderBy: ['-startTime'], limit: 20 });

function blobToDataURL(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
}

// ── Viewport captures and coordinate identity ──
const views = new ViewRegistry(8);
// Whole-viewport pixel baseline kept when captureView encodes a crop (surfaceShot
// or screenshot(region/regions)): the full frame was already captured to crop from,
// so storing its small RGBA thumb gives the next canvas action a real pixel_changed
// baseline without consuming a ViewRegistry slot or taking another screenshot.
const fullBaselines = new Map();
function saveFullBaseline(tabId, bmp, { url, prep, vp }) {
  try {
    const { w: fw, h: fh } = captureOutputSize(bmp.width, bmp.height, { originW: vp.w, specWidth: DETAIL.normal.width, detail: 'normal', cropped: false });
    const tw = Math.max(1, Math.min(fw, 480));
    const th = Math.max(1, Math.round(fh * (tw / fw)));
    const tc = new OffscreenCanvas(tw, th).getContext('2d', { willReadFrequently: true });
    if (typeof tc?.getImageData !== 'function') return;
    tc.drawImage(bmp, 0, 0, tw, th);
    const imgData = tc.getImageData(0, 0, tw, th);
    if (!imgData?.data || imgData.data.length !== tw * th * 4) return;
    const entry = {
      tabId, url, documentId: prep.documentId, layout: prep.layout,
      viewport: vp, scroll: prep.scroll, width: fw, height: fh,
      scale: { x: vp.w / fw, y: vp.h / fh }, origin: null,
      thumb: { w: tw, h: th, data: imgData.data },
    };
    fullBaselines.set(tabId, entry);
    return entry;
  } catch { return null; }
}
function fullBaseline(tabId, meta) {
  const b = fullBaselines.get(tabId);
  if (b && (!meta || sameView(b, { ...meta, tabId }))) return b;
  return views.latest(tabId, meta, { full: true });
}
const DETAIL = {
  fast: { width: 640, quality: 50, encode: 0.5 },
  normal: { width: 1440, quality: 88, encode: 0.85 },
  high: { width: 2048, quality: 95, encode: 0.92 },
};

// ── Coordinate aids, on the model's copy of a capture only ──
// The point of the last coordinate click is ringed on the next capture, and a
// labelled grid (CSS viewport coordinates) is drawn when the page has few refs
// or a dominant canvas. The user's step shows the clean capture.
const lastClicks = new Map(); // tabId → { url, scroll, points: [{x, y}] }
// Per-tab state that would otherwise outlive a closed tab.
function forgetTab(id) {
  for (const m of [slowUrls, lastClicks, dialogs, fxDialogs]) m.delete(id);
  dialogWaiters.delete(id);
  FR.forget(id);
}
const cleanOf = new Map(); // model image → the clean one the user sees
export function noteClick(tabId, url, scroll, points) { lastClicks.set(tabId, { url, scroll, points: points.slice(0, 20) }); }
const GRID_REFS = 6;
function drawAids(ctx, { w, h, scale, origin, grid, points }) {
  ctx.save();
  if (grid) {
    const vw = w * scale.x, vh = h * scale.y;
    const step = vw > 1600 ? 200 : 100;
    ctx.lineWidth = 1;
    ctx.font = '600 11px ui-monospace, Menlo, monospace';
    ctx.textBaseline = 'top';
    const label = (t, x, y) => {
      const m = ctx.measureText(t).width;
      ctx.fillStyle = 'rgba(0, 0, 0, .72)'; ctx.fillRect(x, y, m + 6, 14);
      ctx.fillStyle = '#ffe14d'; ctx.fillText(t, x + 3, y + 1.5);
    };
    for (let x = step; x < vw; x += step) {
      const ix = Math.round((x - origin.x) / scale.x) + .5;
      ctx.strokeStyle = 'rgba(255, 225, 77, .38)'; ctx.beginPath(); ctx.moveTo(ix, 0); ctx.lineTo(ix, h); ctx.stroke();
      label(String(x), ix + 2, 2);
    }
    for (let y = step; y < vh; y += step) {
      const iy = Math.round((y - origin.y) / scale.y) + .5;
      ctx.strokeStyle = 'rgba(255, 225, 77, .38)'; ctx.beginPath(); ctx.moveTo(0, iy); ctx.lineTo(w, iy); ctx.stroke();
      label(String(y), 2, iy + 2);
    }
  }
  for (const p of points || []) {
    const ix = (p.x - origin.x) / scale.x, iy = (p.y - origin.y) / scale.y;
    if (ix < 0 || iy < 0 || ix > w || iy > h) continue;
    ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(255, 40, 80, .95)';
    ctx.beginPath(); ctx.arc(ix, iy, 9, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ix - 14, iy); ctx.lineTo(ix - 4, iy); ctx.moveTo(ix + 4, iy); ctx.lineTo(ix + 14, iy);
    ctx.moveTo(ix, iy - 14); ctx.lineTo(ix, iy - 4); ctx.moveTo(ix, iy + 4); ctx.lineTo(ix, iy + 14); ctx.stroke();
  }
  ctx.restore();
}

const FULL_PAGE_UNSUPPORTED = 'This browser cannot capture beyond the viewport (no DevTools protocol, and its tab capture takes no page rectangle). Scroll and take viewport screenshots instead.';
async function bitmap(url) {
  return createImageBitmap(await (await fetch(url)).blob());
}

// Embedded frames on a Blocked site are painted over in a capture: the agent
// may not read them, and a picture is a read. Only when a Blocked rule exists
// and the tab has such a frame (one frame-tree lookup otherwise).
async function maskBlocked(id, raw, size, offset = { x: 0, y: 0 }) {
  if (!agent.siteRules?.some((r) => r.rule === 'blocked')) return { raw, note: '' };
  const rects = await within(FR.blockedRects(id), 3000).catch(() => []);
  if (!rects.length || !(size?.w > 0)) return { raw, note: '' };
  const bmp = await bitmap(raw);
  const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d');
  g.drawImage(bmp, 0, 0);
  const kx = bmp.width / size.w, ky = bmp.height / size.h;
  g.fillStyle = '#9a9a9a';
  for (const r of rects) g.fillRect((r.x + offset.x) * kx, (r.y + offset.y) * ky, r.w * kx, r.h * ky);
  bmp.close();
  const type = /^data:image\/png/.test(raw) ? 'image/png' : 'image/jpeg';
  return { raw: await blobToDataURL(await c.convertToBlob({ type, quality: 0.95 })), note: ` Grey: ${rects.length === 1 ? 'an embedded frame' : `${rects.length} embedded frames`} from a site on the user's Blocked list, not shown.` };
}

// A hidden tab on a high-density screen, wanted whole: Chrome draws it at the size the
// model gets, instead of a frame four times as large that is shrunk here (about 190 → 75 ms).
// Not for a tab in view, where the scaling could show as a flicker, nor for crops and
// saved files, which want every pixel. A clip is measured from the document's corner in
// unzoomed pixels, so a zoomed page or one that scrolls sideways is captured the usual way.
export function scaledClip({ vp, scroll, flat } = {}, width, zoom) {
  if (!flat || zoom !== 1 || scroll?.x !== 0 || !(vp?.w > 0 && vp.h > 0 && vp.dpr > 0)) return null;
  const scale = width / (vp.w * vp.dpr);
  return scale < 0.9 ? { x: 0, y: scroll.y, width: vp.w, height: vp.h, scale } : null;
}

// A card number or code in a field of the page or a frame in it (cards.js). on: dots over it while a picture is
// taken; false: off again; null: only look. Its number is taken out of every result from then on (scrub); a code,
// three digits that could be anything, only out of what a script returns.
const cardCodes = new Set();
const noCodes = (s) => { for (const c of cardCodes) s = s.replace(new RegExp(`(?<!\\d)${c}(?!\\d)`, 'g'), '•••'); return s; };
async function veilCards(tabId, on, script = false) {
  const target = { tabId, allFrames: true };
  const veil = (to, known) => within(chrome.scripting.executeScript({ target: to, func: (v, k, p) => ({ ...globalThis.TuffCards?.veil(v), secrets: globalThis.TuffSecrets?.veil(v, k, p) || [], url: location.href }), args: [on, known, script] }), 3000);
  // Found keys and passwords are kept under a name (secrets.js). Returns whether a field holds one the agent typed.
  let typed = false;
  const note = (got) => {
    for (const { result: r } of got || []) {
      r?.numbers?.forEach(hide); r?.codes?.forEach((c) => cardCodes.add(c));
      for (const x of r?.secrets || []) {
        if (x.field && SECRETS.wasTyped(x.value)) typed = true;
        if (x.name) SECRETS.keep(x.value, x.name, siteOfUrl(r.url));
      }
    }
  };
  try {
    if (on !== false) await within(chrome.scripting.executeScript({ target, files: ['src/content/cards.js', 'src/content/secrets.js'] }), 3000);
    await SECRETS.ready;
    const got = await veil(target, []);
    note(got);
    // A known one that doesn't look like one: told only to documents of a site it is from or was put into.
    if (on !== false) for (const { frameId, result: r } of got || []) {
      const known = SECRETS.valuesOn(siteOfUrl(r?.url));
      if (known.length) note(await veil({ tabId, frameIds: [frameId ?? 0] }, known));
    }
  } catch { /* a page that scripts can't reach has no picture either */ }
  return typed;
}
export async function captureView(tabId, a = {}) {
  const id = tabId ?? await resolveTab(a);
  const detail = DETAIL[a.detail] ? a.detail : 'normal';
  const spec = DETAIL[detail];
  const saveSpec = a.save_as ? normalizeImageFilename(a.save_as) : null;
  const fullPage = a.scope === 'full_page';
  const toClipboard = a.to_clipboard === true;
  if (a.delay_ms != null) {
    const delay = +a.delay_ms;
    if (!Number.isInteger(delay) || delay < 0 || delay > 5000) {
      throw visualError('INVALID_ARGUMENT', 'delay_ms must be an integer from 0 to 5000.');
    }
    if (delay > 0) await sleep(delay);
  }
  const tab = await chrome.tabs.get(id);
  if ((!tab.active || fullPage) && CAN_DEBUG) await ready(id);
  await veilCards(id, true);
  const prep = await cs(id, 'capturePrep', { labels: a.labels !== false && !fullPage }).catch(async (e) => { await veilCards(id, false); throw e; });
  if (!prep) throw new Error('Page is navigating; no viewport capture was taken.');
  let vp = prep.vp;

  if (fullPage) {
    const sz = await cs(id, 'fullPageSize');
    const dim = checkedFullPageSize(sz?.width, sz?.height);
    const rawFormat = saveSpec || toClipboard ? (saveSpec?.format === 'jpeg' ? 'jpeg' : 'png') : 'jpeg';
    const rawQuality = saveSpec ? 95 : spec.quality;
    const cdpOpts = {
      format: rawFormat,
      ...(rawFormat === 'jpeg' ? { quality: rawQuality } : {}),
      fromSurface: true,
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: dim.width, height: dim.height, scale: 1 },
    };
    const c0 = performance.now();
    let raw;
    try {
      if (CAN_DEBUG) {
        const shot = await cdp(id, 'Page.captureScreenshot', cdpOpts);
        raw = `data:image/${rawFormat};base64,${shot.data}`;
      } else {
        // Firefox captures any rectangle of the document itself (`rect`, in CSS pixels
        // of the page), and any tab with captureTab.
        const opts = { ...(rawFormat === 'png' ? { format: 'png' } : { format: 'jpeg', quality: rawQuality }), rect: { x: 0, y: 0, width: dim.width, height: dim.height }, scale: 1 };
        if (typeof chrome.tabs.captureTab === 'function') raw = await chrome.tabs.captureTab(id, opts);
        else if (tab.active) raw = await chrome.tabs.captureVisibleTab(tab.windowId, opts);
        else throw new Error(FULL_PAGE_UNSUPPORTED);
      }
    } finally { await Promise.all([cs(id, 'captureDone').catch(() => {}), veilCards(id, false)]); }
    const captureMs = performance.now() - c0;
    const masked = await maskBlocked(id, raw, { w: dim.width, h: dim.height }, prep.scroll || { x: 0, y: 0 });
    raw = masked.raw;
    const e0 = performance.now();
    const bmp = await bitmap(raw);
    // A browser that ignored `rect` handed back the viewport: say so, not "full page".
    if (!CAN_DEBUG && bmp.height < dim.height - 2 && dim.height > vp.h + 2) { bmp.close(); throw new Error(FULL_PAGE_UNSUPPORTED); }
    let outputFile = null;
    if (saveSpec) {
      let ow = bmp.width, oh = bmp.height;
      if (Math.max(ow, oh) > 8192) {
        const k = 8192 / Math.max(ow, oh);
        ow = Math.max(1, Math.round(ow * k)); oh = Math.max(1, Math.round(oh * k));
      }
      const oc = new OffscreenCanvas(ow, oh);
      oc.getContext('2d').drawImage(bmp, 0, 0, ow, oh);
      const outBlob = await oc.convertToBlob({ type: saveSpec.mime, ...(saveSpec.format === 'png' ? {} : { quality: 0.92 }) });
      outputFile = {
        kind: 'image', name: saveSpec.name, mime: outBlob.type || saveSpec.mime,
        dataUrl: await blobToDataURL(outBlob), bytes: outBlob.size, width: ow, height: oh,
        ...(a.description ? { description: String(a.description).trim().slice(0, 200) } : {}),
      };
    }
    if (toClipboard) {
      const cc = new OffscreenCanvas(bmp.width, bmp.height);
      cc.getContext('2d').drawImage(bmp, 0, 0);
      const cUrl = await blobToDataURL(await cc.convertToBlob({ type: 'image/png' }));
      agentClipboard = { kind: 'image', text: '', html: null, imageDataUrl: cUrl, imageWidth: bmp.width, imageHeight: bmp.height, source: `full-page screenshot of ${tab.title || tab.url}`, updatedAt: Date.now() };
    }
    const maxEdge = detail === 'high' ? 2048 : detail === 'fast' ? 800 : 1440;
    const scaleK = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scaleK)), h = Math.max(1, Math.round(bmp.height * scaleK));
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const image = await blobToDataURL(await canvas.convertToBlob({ type: 'image/jpeg', quality: spec.encode }));
    const encodeMs = performance.now() - e0;
    const head = `Full-page screenshot of ${tab.title} — ${dim.width}×${dim.height} CSS px (encoded ${w}×${h}).${toClipboard ? ' Clean PNG copied to agent clipboard.' : ''}${masked.note}`;
    const savedLead = outputFile ? `Saved screenshot "${outputFile.name}" (${outputFile.width}×${outputFile.height}, ${formatBytes(outputFile.bytes)}) — it will be presented to the user with a download button at the end of your reply.\n` : '';
    return {
      text: `${savedLead}${head}`,
      image, imageText: head,
      metrics: { view_mode: detail, scope: 'full_page', capture_ms: Math.round(captureMs), encode_ms: Math.round(encodeMs) },
      label: outputFile ? `Saved ${outputFile.name} (full page)` : `Captured full page (${dim.width}×${dim.height})`,
      ...(outputFile ? { outputFile, preview: outputFile.dataUrl } : {}),
    };
  }

  const clampRegions = (curVp) => {
    let nextCrops = null;
    if (Array.isArray(a.crops) && a.crops.length) {
      nextCrops = a.crops.map((c, idx) => {
        const x = Math.max(0, +c.x || 0), y = Math.max(0, +c.y || 0);
        const w = Math.min(+c.w || 0, curVp.w - x), h = Math.min(+c.h || 0, curVp.h - y);
        if (!(w > 0 && h > 0)) throw visualError('OFF_SCREEN', `regions[${idx}] is outside the capturable ${curVp.w}×${curVp.h} viewport.`);
        return { x, y, w, h };
      });
    }
    let nextCrop = null;
    if (!nextCrops && a.crop) {
      const x = Math.max(0, +a.crop.x || 0), y = Math.max(0, +a.crop.y || 0);
      const w = Math.min(+a.crop.w || 0, curVp.w - x), h = Math.min(+a.crop.h || 0, curVp.h - y);
      if (!(w > 0 && h > 0)) throw new Error('The requested surface is outside the capturable viewport.');
      nextCrop = { x, y, w, h };
    }
    return { crops: nextCrops, crop: nextCrop };
  };
  let { crops, crop } = clampRegions(vp);
  const rawFormat = saveSpec || toClipboard ? (saveSpec?.format === 'jpeg' ? 'jpeg' : 'png') : 'jpeg';
  const rawQuality = saveSpec ? 95 : spec.quality;
  const capOpts = rawFormat === 'png' ? { format: 'png' } : { format: 'jpeg', quality: rawQuality };
  const cdpOpts = rawFormat === 'png' ? { format: 'png', fromSurface: true } : { format: 'jpeg', quality: rawQuality, fromSurface: true };
  let raw, scaled = false;
  const clip = !tab.active && CAN_DEBUG && !crop && !crops && !saveSpec && !toClipboard
    ? scaledClip(prep, spec.width, await Promise.resolve(chrome.tabs.getZoom?.(id)).catch(() => 0)) : null;
  const c0 = performance.now();
  try {
    if (clip) {
      const shot = await cdp(id, 'Page.captureScreenshot', { ...cdpOpts, quality: 95, clip });
      // The page scrolled meanwhile: that clip is no longer what is on screen.
      const now = await cs(id, 'viewMeta').catch(() => null);
      if (now?.scroll.y === clip.y) { raw = `data:image/jpeg;base64,${shot.data}`; scaled = true; }
    }
    if (scaled) {
      // Captured above.
    } else if (!tab.active) {
      if (CAN_DEBUG) {
        const shot = await cdp(id, 'Page.captureScreenshot', cdpOpts);
        raw = `data:image/${rawFormat};base64,${shot.data}`;
      } else {
        if (typeof chrome.tabs.captureTab !== 'function') throw new Error('This browser cannot capture an inactive tab without changing focus.');
        raw = await chrome.tabs.captureTab(id, capOpts);
      }
    } else {
      try { raw = await chrome.tabs.captureVisibleTab(tab.windowId, capOpts); }
      catch (e) {
        if (!CAN_DEBUG) throw e;
        // Attaching the debugger for the fallback shows Chrome's debugging bar,
        // which shrinks the viewport: settle and re-measure before capturing.
        const neededAttach = !dbg.has(id);
        await ready(id);
        if (neededAttach) {
          const freshMeta = await cs(id, 'viewMeta').catch(() => null);
          if (freshMeta?.viewport?.w > 0 && freshMeta?.viewport?.h > 0) {
            vp = freshMeta.viewport;
            if (freshMeta.scroll) prep.scroll = freshMeta.scroll;
            if (freshMeta.layout) prep.layout = freshMeta.layout;
            ({ crops, crop } = clampRegions(vp));
          }
        }
        const shot = await cdp(id, 'Page.captureScreenshot', cdpOpts);
        raw = `data:image/${rawFormat};base64,${shot.data}`;
      }
    }
  } finally { await Promise.all([cs(id, 'captureDone').catch(() => {}), veilCards(id, false)]); }
  const captureMs = performance.now() - c0;
  const masked = await maskBlocked(id, raw, vp);
  raw = masked.raw;

  // Multi-region capture: revalidate viewport geometry around capture, then crop
  // every requested region from the single bitmap.
  if (crops) {
    const afterMeta = await cs(id, 'viewMeta').catch(() => null);
    if (afterMeta && (Math.abs(afterMeta.viewport.w - vp.w) > 1 || Math.abs(afterMeta.viewport.h - vp.h) > 1
      || Math.abs(afterMeta.scroll.x - prep.scroll.x) > 1 || Math.abs(afterMeta.scroll.y - prep.scroll.y) > 1)) {
      throw visualError('STALE_VIEW', 'Viewport or scroll changed during multi-region capture. Retake the screenshot.');
    }
    const e0 = performance.now();
    const bmp = await bitmap(raw);
    const url = prep.url || tab.url || '';
    if (a.register !== false && !scaled) saveFullBaseline(id, bmp, { url, prep, vp });
    const outImages = [];
    const lines = [`Captured ${crops.length} regions from one frame of ${tab.title} (${vp.w}×${vp.h} CSS viewport, scroll ${Math.round(prep.scroll.x)},${Math.round(prep.scroll.y)}):${masked.note}`];
    for (let i = 0; i < crops.length; i++) {
      const c = crops[i];
      const rx = c.x * bmp.width / vp.w, ry = c.y * bmp.height / vp.h;
      const rw = c.w * bmp.width / vp.w, rh = c.h * bmp.height / vp.h;
      const { w, h } = captureOutputSize(rw, rh, { originW: c.w, specWidth: spec.width, detail, cropped: true });
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d');
      if (w > rw * 1.5 && ctx) ctx.imageSmoothingEnabled = false;
      ctx.drawImage(bmp, rx, ry, rw, rh, 0, 0, w, h);
      const imgUrl = await blobToDataURL(await canvas.convertToBlob({ type: 'image/jpeg', quality: spec.encode }));
      const scale = { x: c.w / w, y: c.h / h };
      const entry = views.add({ tabId: id, url, documentId: prep.documentId, layout: prep.layout, viewport: vp, scroll: prep.scroll, width: w, height: h, scale, origin: { x: c.x, y: c.y } }, imgUrl);
      const cap = `Region ${i + 1}/${crops.length} — view_id ${entry.view_id}; ${w}×${h} image, origin (${c.x}, ${c.y}), ${c.w}×${c.h} CSS px. Pass space:"image", view_id:${entry.view_id} to aim on this crop.`;
      outImages.push({ url: imgUrl, text: cap, view_id: entry.view_id });
      lines.push(`  ${cap}`);
    }
    bmp.close();
    const encodeMs = performance.now() - e0;
    return {
      text: lines.join('\n'),
      image: outImages[0].url,
      imageText: outImages[0].text,
      images: outImages,
      view_id: outImages[0].view_id,
      metrics: { view_mode: detail, regions: crops.length, view_id: outImages[0].view_id, capture_ms: Math.round(captureMs), encode_ms: Math.round(encodeMs) },
      label: `Captured ${crops.length} regions`,
    };
  }

  const e0 = performance.now();
  const bmp = await bitmap(raw);
  const origin = crop || { x: 0, y: 0, w: vp.w || bmp.width, h: vp.h || bmp.height };
  const rx = origin.x * bmp.width / vp.w, ry = origin.y * bmp.height / vp.h;
  const rw = origin.w * bmp.width / vp.w, rh = origin.h * bmp.height / vp.h;
  let outputFile = null;
  if (saveSpec) {
    let ow = Math.max(1, Math.round(rw)), oh = Math.max(1, Math.round(rh));
    const maxEdge = 4096;
    if (Math.max(ow, oh) > maxEdge) {
      const k = maxEdge / Math.max(ow, oh);
      ow = Math.max(1, Math.round(ow * k));
      oh = Math.max(1, Math.round(oh * k));
    }
    const outCanvas = new OffscreenCanvas(ow, oh);
    const outCtx = outCanvas.getContext('2d');
    outCtx.drawImage(bmp, rx, ry, rw, rh, 0, 0, ow, oh);
    const outBlob = await outCanvas.convertToBlob({ type: saveSpec.mime, ...(saveSpec.format === 'png' ? {} : { quality: 0.92 }) });
    const outDataUrl = await blobToDataURL(outBlob);
    const desc = a.description != null ? String(a.description).trim().slice(0, 200) : '';
    outputFile = {
      kind: 'image', name: saveSpec.name, mime: outBlob.type || saveSpec.mime,
      dataUrl: outDataUrl, bytes: outBlob.size, width: ow, height: oh,
      ...(desc ? { description: desc } : {}),
    };
  }
  if (toClipboard) {
    const cw = Math.max(1, Math.round(rw)), ch = Math.max(1, Math.round(rh));
    const cc = new OffscreenCanvas(cw, ch);
    cc.getContext('2d').drawImage(bmp, rx, ry, rw, rh, 0, 0, cw, ch);
    const cUrl = await blobToDataURL(await cc.convertToBlob({ type: 'image/png' }));
    agentClipboard = { kind: 'image', text: '', html: null, imageDataUrl: cUrl, imageWidth: cw, imageHeight: ch, source: `screenshot of ${tab.title || tab.url}`, updatedAt: Date.now() };
  }
  const { w, h } = captureOutputSize(rw, rh, { originW: origin.w, specWidth: spec.width, detail, cropped: !!crop });
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (crop && w > rw * 1.5 && ctx) ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bmp, rx, ry, rw, rh, 0, 0, w, h);
  const register = a.register !== false;
  const url = prep.url || tab.url || '';
  let fullView = null;
  if (register && crop && !scaled) fullView = saveFullBaseline(id, bmp, { url, prep, vp });
  else if (register && !crop) fullBaselines.delete(id);
  bmp.close();
  const clean = await blobToDataURL(await canvas.convertToBlob({ type: 'image/jpeg', quality: spec.encode }));
  const scale = { x: origin.w / w, y: origin.h / h };
  // Aids for the model: ring the last coordinate click on the next capture (same
  // page and scroll). Skip CSS grid lines — models misread tiny CSS edge labels
  // against scaled images, whereas space:"image" + view_id maps image pixels directly.
  // register:false (the expert's attachments) leaves the agent's views, click
  // rings and snapshot deltas exactly as they were.
  // Keep a small decoded thumbnail on full-frame entries so pixelEvidence compares
  // RGBA buffers directly instead of decoding two JPEGs on every spatial action.
  let thumb = null;
  if (register && !crop) {
    try {
      const tw = Math.max(1, Math.min(w, 480));
      const th = Math.max(1, Math.round(h * (tw / w)));
      const tc = tw === w && th === h ? ctx : new OffscreenCanvas(tw, th).getContext('2d', { willReadFrequently: true });
      if (tc && (tw !== w || th !== h)) tc.drawImage(canvas, 0, 0, tw, th);
      const imgData = tc?.getImageData?.(0, 0, tw, th);
      if (imgData?.data && imgData.data.length === tw * th * 4) thumb = { w: tw, h: th, data: imgData.data };
    } catch {}
  }
  const last = register && !saveSpec ? lastClicks.get(id) : null;
  const points = last && last.url === url && Math.abs((last.scroll?.x || 0) - prep.scroll.x) < 1 && Math.abs((last.scroll?.y || 0) - prep.scroll.y) < 1 ? last.points : [];
  if (last) lastClicks.delete(id);
  let image = clean;
  if (points.length) {
    drawAids(ctx, { w, h, scale, origin: { x: origin.x, y: origin.y }, grid: false, points });
    image = await blobToDataURL(await canvas.convertToBlob({ type: 'image/jpeg', quality: spec.encode }));
    cleanOf.set(image, clean);
    if (cleanOf.size > 8) cleanOf.delete(cleanOf.keys().next().value);
  }
  const encodeMs = performance.now() - e0;
  const info = { tabId: id, url, documentId: prep.documentId, layout: prep.layout,
    viewport: vp, scroll: prep.scroll, width: w, height: h, scale, origin: crop ? { x: origin.x, y: origin.y } : null,
    ...(scaled ? { scaled } : {}), ...(thumb ? { thumb } : {}) };
  if (!register) return { image, view: info, metrics: { view_mode: detail, capture_ms: Math.round(captureMs), encode_ms: Math.round(encodeMs) }, ...(outputFile ? { outputFile } : {}), ...(toClipboard ? { clipboardImage: agentClipboard.imageDataUrl } : {}) };
  const entry = views.add(info, clean);
  const cropText = crop ? ` Crop origin (${crop.x}, ${crop.y}), ${crop.w}×${crop.h} CSS pixels.` : '';
  const nativeNote = crop && w >= Math.round(rw) && h >= Math.round(rh) ? ' Already at full native resolution; no higher-detail re-capture needed.' : '';
  const savedLead = outputFile ? `Saved screenshot "${outputFile.name}" (${outputFile.width}×${outputFile.height}, ${formatBytes(outputFile.bytes)}) — it will be presented to the user with a download button at the end of your reply.\n` : '';
  const clipNote = toClipboard ? ' Clean PNG copied to agent clipboard.' : '';
  const head = `${a.initial ? 'Initial visual page context' : crop ? 'Area screenshot' : 'Screenshot'} of ${tab.title} — view_id ${entry.view_id}; ${w}×${h} image, ${vp.w}×${vp.h} CSS viewport, DPR ${vp.dpr}; scroll (${Math.round(prep.scroll.x)}, ${Math.round(prep.scroll.y)}).${cropText}${nativeNote}${clipNote} ` +
    `Pass space:"image", view_id:${entry.view_id} to aim by pixel x/y directly on this image (no manual scaling).${masked.note}`;
  // Ring positions in this image's pixels, the unit the model aims in.
  const imgPt = (p) => `(${Math.round((p.x - origin.x) / scale.x)}, ${Math.round((p.y - origin.y) / scale.y)})`;
  const aids = points.length ? ` Red ring${points.length > 1 ? 's mark your last clicks' : ' marks your last click'} at image pixel ${points.slice(0, 4).map(imgPt).join(', ')}${points.length > 4 ? ', …' : ''}.` : '';
  return {
    // deltas:false when the legend won't reach the model (a refusal's fresh view), so
    // later legends never say "unchanged since" a view it didn't see.
    text: `${savedLead}${head}${aids}${prep.legend && a.deltas !== false ? `\nTagged elements:\n${await deltaSnapshot(id, 'legend', prep.legend, a.ordinal != null ? { ordinal: a.ordinal } : {})}` : ''}`,
    image, imageText: head, view: entry, view_id: entry.view_id, ...(fullView ? { fullView } : {}),
    metrics: { view_mode: detail, view_id: entry.view_id, capture_ms: Math.round(captureMs), encode_ms: Math.round(encodeMs) },
    label: outputFile ? `Saved ${outputFile.name} (${outputFile.width}×${outputFile.height})` : `Captured view ${entry.view_id}`,
    ...(outputFile ? { outputFile, preview: outputFile.dataUrl } : {}),
  };
}

export async function initialView({ tabId, vision = true } = {}) {
  const id = tabId ?? await resolveTab();
  const r = await openingContext(id, vision);
  if (r.text) await hideSecrets('read_page', { tab_id: id }, r, id);
  if (!r.visual) await noteRead('initial', { tab_id: id }, r).catch(() => {});
  return r;
}
// A site pack's own read of the open document, for a run's opening view: Docs draws
// its text on a canvas, so the run used to open with a screenshot of it, call
// gdocs_read straight away for the words, and carry the picture through every round.
// The whole text when it is short, else the outline of all of it. '' when the
// document can't be read in time, and the page is shown the ordinary way.
export const OPENING_READ = { chars: 8000, ms: 6000 };
export async function openingRead(pack, id, call = (n, a) => exec(n, a, { _internal: true })) {
  if (!pack?.opening) return '';
  const read = async (more) => (await call(pack.opening, { tab_id: id, max_chars: OPENING_READ.chars, ...more }))?.text || '';
  try {
    return await within((async () => {
      const whole = await read({ full: true });
      return /\n… \(\d+ more chars/.test(whole) ? read({}) : whole;
    })(), OPENING_READ.ms) || '';
  } catch { return ''; }
}
async function openingContext(id, vision) {
  // A site the user blocked is not read, not even for the opening view.
  if (agent.siteRules?.length) {
    const rule = siteRuleFor(agent.siteRules, (await chrome.tabs.get(id).catch(() => null))?.url);
    if (rule?.rule === 'blocked') return { visual: false, text: `Initial page context withheld: ${blockedText(rule.host)}` };
  }
  // A PDF opens with its text, read from the file (the viewer has no DOM to snapshot).
  const pdf = await pdfTabOf(id);
  if (pdf) {
    try { return { visual: false, text: `Initial page context (text of the PDF in this tab):\n${await pdfView(pdf, {}, runSignal)}` }; }
    catch (e) { return { visual: false, text: `Initial page context: this tab is a PDF whose text could not be read: ${e.message}` }; }
  }
  const site = packsForUrl((await chrome.tabs.get(id).catch(() => null))?.url).find((p) => p.opening);
  const doc = site ? await openingRead(site, id) : '';
  if (doc) return { visual: false, text: `Initial page context: ${site.title}, read with ${site.opening} just now. Work from it instead of reading again; take a screenshot only where the layout itself matters.\n${doc}` };
  let detected = null;
  try { detected = await cs(id, 'autoView'); } catch {}
  if (vision && detected?.visual) {
    try {
      // A consent banner goes first, so the capture shows the app and not the banner.
      const { note } = await openingView(id, 0, { view: false, wait: false }).catch(() => ({ note: '' }));
      // Before any tool result (ordinal 0), not wherever the last run's final tool call left off.
      const shot = await captureView(id, { detail: 'normal', labels: true, initial: true, ordinal: 0 });
      return { ...shot, visual: true, text: `${note ? `${note}\n` : ''}${shot.text}\nCanvas detection: ${detected.reason}. Use this supplied view instead of a discovery screenshot.` };
    } catch {}
  }
  try {
    const { s, note, ms, consent } = await openingView(id, 10000);
    // It sits in the user's message, which is never trimmed during the run.
    const shown = s ? await deltaSnapshot(id, 'page:all', s, { full: true, ordinal: Infinity }) : 'Page is still navigating.';
    return { visual: !!detected?.visual, text: `${note ? `${note}\n\n` : ''}Initial page context (rendered text and controls):\n${shown}`,
      ...(ms != null ? { metrics: { consent_ms: ms, ...(consent ? { consent } : {}) } } : {}) };
  } catch (e) { return { visual: !!detected?.visual, text: `Initial page context unavailable: ${e.message}` }; }
}

// anyLayout: compare across a layout-fingerprint change (staleButUnchanged).
async function pixelEvidence(before, after, regions, { anyLayout = false } = {}) {
  if ((!before?.image && !before?.thumb) || (!after?.image && !after?.thumb) || !(anyLayout ? sameViewExceptLayout : sameView)(before, after) || before.width !== after.width || before.height !== after.height) return null;
  // Shrunk by Chrome or by us, the same page differs at every edge.
  if (!before.scaled !== !after.scaled) return null;
  try {
    const w = Math.max(1, Math.min(after.width, 480));
    const h = Math.max(1, Math.round(after.height * (w / after.width)));
    const sx = w / after.width, sy = h / after.height;
    let old = before.thumb?.w === w && before.thumb?.h === h ? before.thumb.data : null;
    let now = after.thumb?.w === w && after.thumb?.h === h ? after.thumb.data : null;
    if (!old || !now) {
      const [a, b] = await Promise.all([old ? null : bitmap(before.image), now ? null : bitmap(after.image)]);
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!old && a) { ctx.drawImage(a, 0, 0, w, h); old = ctx.getImageData(0, 0, w, h).data; a.close(); }
      if (!now && b) { ctx.drawImage(b, 0, 0, w, h); now = ctx.getImageData(0, 0, w, h).data; b.close(); }
    }
    if (!old || !now) return null;
    let boxes = regions?.length ? regions.map((p) => ({
      x: Math.max(0, Math.floor((p.x - 64) / after.scale.x * sx)), y: Math.max(0, Math.floor((p.y - 64) / after.scale.y * sy)),
      w: Math.min(w, Math.ceil(128 / after.scale.x * sx)), h: Math.min(h, Math.ceil(128 / after.scale.y * sy)),
    })) : [{ x: 0, y: 0, w, h }];
    boxes = boxes.map((r) => ({ ...r, w: Math.min(r.w, w - r.x), h: Math.min(r.h, h - r.y) })).filter((r) => r.w > 0 && r.h > 0);
    let samples = 0, changed = 0, delta = 0;
    for (const r of boxes) {
      const stride = Math.max(1, Math.floor(Math.sqrt(r.w * r.h / 2048)));
      for (let y = r.y; y < r.y + r.h; y += stride) for (let x = r.x; x < r.x + r.w; x += stride) {
        const i = (y * w + x) * 4;
        const d = (Math.abs(old[i] - now[i]) + Math.abs(old[i + 1] - now[i + 1]) + Math.abs(old[i + 2] - now[i + 2])) / 3;
        samples++; delta += d; if (d > 18) changed++;
      }
    }
    if (!samples) return null;
    const mean = delta / samples, fraction = changed / samples;
    // Thin SVG/canvas strokes (e.g. connector lines) touch ~0.4–1.2% of a local box
    // with mean delta ~0.5–1.5, whereas real no-ops sit near 0.
    return { changed: fraction > 0.004 || (fraction > 0.0015 && mean > 0.45), mean_delta: +mean.toFixed(2), changed_fraction: +fraction.toFixed(4) };
  } catch { return null; }
}

// Keep post-action fresh views cropped to a small drawing surface (matching
// surfaceShot) so follow-up aims and consults stay at native canvas resolution
// instead of zooming back out to the full viewport after every canvas drag/click.
async function surfaceCropFor(id, points) {
  if (!points?.length) return null;
  const s = await cs(id, 'surfaceAppeared').catch(() => null);
  if (!s?.rect || !s?.viewport || s.overlays?.length) return null;
  if (!(s.rect.w * s.rect.h < SURFACE_CROP_BELOW * s.viewport.w * s.viewport.h)) return null;
  const r = s.rect;
  if (!points.every((p) => p.x >= r.x - 24 && p.x <= r.x + r.w + 24 && p.y >= r.y - 24 && p.y <= r.y + r.h + 24)) return null;
  return r;
}

async function finishView(id, a, { spatial = false, surface = false, surfaceCrop = false, baseline = null, regions = null, cropPoints = null, settleMs = 0, unchangedHint = null } = {}) {
  const mode = a.view || 'auto';
  if (mode === 'none') {
    const skipped = skippedView(regions || []);
    return { text: `\nscreenshotSkipped=true; pixel_changed=null${surface ? '; application outcome unknown without structural or visual evidence' : ''}`, metrics: { view_mode: mode, view_id: null, settle_ms: settleMs, pixel_changed: null }, skipped };
  }
  if (mode === 'compact' || (mode === 'auto' && !spatial)) return { text: '', metrics: { view_mode: mode, settle_ms: settleMs, pixel_changed: null } };
  const crop = mode === 'auto' && surface && surfaceCrop ? await surfaceCropFor(id, cropPoints || regions) : null;
  const shot = await captureView(id, crop ? { detail: 'normal', labels: false, crop } : { detail: 'normal', labels: true });
  const afterView = crop ? shot.fullView : shot.view;
  const pixel = await pixelEvidence(baseline, afterView, regions);
  const diagnostic = pixel == null ? 'null (no compatible baseline)' : `${pixel.changed} (mean delta ${pixel.mean_delta}, changed fraction ${pixel.changed_fraction})`;
  const unchangedNote = pixel?.changed === false ? `\nNote: pixel_changed=false — ${unchangedHint || 'visual surface did not change (may have hit a pan/zoom limit or missed target).'}` : '';
  return {
    text: `${unchangedNote}\n\nFresh view:\n${shot.text}\npixel_changed: ${diagnostic}. Pixels are diagnostic only, not proof of application success.`,
    image: shot.image, imageText: shot.imageText, view_id: shot.view_id, fullView: afterView,
    metrics: { ...shot.metrics, view_mode: mode, settle_ms: settleMs, pixel_changed: pixel?.changed ?? null },
    pixel,
  };
}

// The area a refused crop showed, to capture again: the drawing surface where it is now
// when that was the crop (about the same size), else the same area if the page did not
// scroll. Handed the whole viewport instead, a model that had aimed within 3 px on the
// crop measured the same plug again at a coarser scale and missed it by 8.
async function sameCrop(id, e) {
  const v = e.view;
  if (!v?.origin) return null;
  const w = v.width * v.scale.x, h = v.height * v.scale.y, near = (a, b) => Math.abs(a - b) <= 0.1 * b;
  const s = await cs(id, 'surfaceAppeared').catch(() => null);
  if (s?.rect && near(w, s.rect.w) && near(h, s.rect.h)) return s.rect;
  return e.layoutOnly ? { x: v.origin.x, y: v.origin.y, w, h } : null;
}

async function refuseWithView(id, e) {
  if (!['NO_VIEW', 'STALE_VIEW', 'AMBIGUOUS_VIEW'].includes(e.code)) throw e;
  const tab = await chrome.tabs.get(id).catch(() => null);
  if (packsForUrl(tab?.url).some((p) => p.id === 'gdocs')) {
    e.message += '\nOn Google Docs, do not coordinate-click document text or table cells on the paginated canvas — use gdocs_select, gdocs_write, gdocs_format, or gdocs_table instead.';
  }
  try {
    const crop = await sameCrop(id, e);
    const shot = await captureView(id, crop ? { detail: 'normal', labels: false, crop } : { detail: 'normal', labels: true, deltas: false });
    e.message += `\nFresh view ${shot.view_id} follows. Re-measure explicitly against this new view_id; no input was sent.`;
    e.image = shot.image; e.imageText = shot.imageText; e.metrics = shot.metrics;
  } catch {}
  throw e;
}

async function prepareCoordinates(id, a) {
  const options = validateViewArgs(a);
  const hasPoint = a.x != null || a.y != null;
  if (options.space === 'image' && !hasPoint) throw visualError('INVALID_ARGUMENT', 'space:"image" requires coordinate input.');
  if (!hasPoint && options.view_id == null) return { a, options, baseline: fullBaseline(id, null), view: null };
  const build = (view, meta) => {
    const mapped = hasPoint ? { ...a, ...mapPoint(a, view, options.space, meta) } : { ...a };
    // Measured on a screenshot: click exactly there, never snapped to a nearby control.
    if (hasPoint && options.space === 'image') mapped.exact = true;
    return { a: mapped, options, meta, view, baseline: view && !view.origin ? view : fullBaseline(id, meta) };
  };
  let meta;
  try {
    meta = await cs(id, 'viewMeta');
    return build(coordinateView(views, { tabId: id, view_id: options.view_id, space: options.space, meta }), meta);
  } catch (e) {
    const kept = hasPoint ? await keepStaleView(id, e, meta, [() => mapPoint(a, e.view, options.space, meta)]) : null;
    if (!kept) return refuseWithView(id, e);
    return { ...build(e.view, kept.meta), baseline: kept.baseline, kept: kept.note };
  }
}

// A view refused only because the layout fingerprint moved goes ahead when a
// fresh capture shows the area around every target unchanged
// (staleButUnchanged, visual.js). Any doubt, or any error here, refuses.
// points: functions giving each target in CSS pixels.
async function keepStaleView(id, e, meta, points) {
  if (e?.code !== 'STALE_VIEW' || !e.layoutOnly || !e.view?.image || e.view.origin || !meta || !points.length) return null;
  try {
    const css = points.map((p) => p());
    const shot = await captureView(id, { detail: 'normal', labels: true, register: false });
    const fresh = { ...shot.view, image: shot.image };
    const pixel = await pixelEvidence(e.view, fresh, css, { anyLayout: true });
    if (!staleButUnchanged(e, fresh, pixel)) return null;
    const now = await cs(id, 'viewMeta');
    if (!now || !sameViewExceptLayout(e.view, { ...now, tabId: id })) return null;
    return { meta: now, baseline: fresh,
      note: `\nView ${e.view.view_id} was out of date only in page layout; the area around the target looked the same in a fresh capture (mean delta ${pixel.mean_delta}), so the input went ahead on it.` };
  } catch { return null; }
}

async function prepareDrag(id, a) {
  const options = validateViewArgs(a);
  const hasToEl = !!(a.to_ref || a.to_target);
  if (hasToEl && (a.to_x == null || a.to_y == null)) { a = { ...a }; delete a.to_x; delete a.to_y; }
  const from = a.x != null || a.y != null, to = !hasToEl && (a.to_x != null || a.to_y != null), offset = a.dx != null || a.dy != null;
  if (options.space === 'image' && !from && !to && !offset) throw visualError('INVALID_ARGUMENT', 'space:"image" requires a coordinate endpoint or offset.');
  const measured = from || to || (offset && options.space === 'image');
  if (!measured && options.view_id == null) return { a, options, baseline: fullBaseline(id, null), view: null };
  const build = (view, meta) => {
    const mapped = { ...a };
    if (from) Object.assign(mapped, mapPoint(a, view, options.space, meta, ['start_x', 'start_y']));
    if (to) {
      const p = mapPoint({ x: a.to_x, y: a.to_y }, view, options.space, meta, ['to_x', 'to_y']);
      mapped.to_x = p.x; mapped.to_y = p.y;
    }
    if (options.space === 'image' && (a.dx != null || a.dy != null)) {
      if (!view) throw visualError('NO_VIEW', 'Image-space drag offsets need a retained view.');
      if (a.dx != null) mapped.dx = Math.round(+a.dx * view.scale.x * 10) / 10;
      if (a.dy != null) mapped.dy = Math.round(+a.dy * view.scale.y * 10) / 10;
    }
    return { a: mapped, options, meta, view, baseline: view && !view.origin ? view : fullBaseline(id, meta) };
  };
  let meta;
  try {
    meta = await cs(id, 'viewMeta');
    return build(coordinateView(views, { tabId: id, view_id: options.view_id, space: options.space, meta }), meta);
  } catch (e) {
    const checkPts = [];
    if (from) checkPts.push(() => mapPoint(a, e.view, options.space, meta, ['start_x', 'start_y']));
    if (to) checkPts.push(() => mapPoint({ x: a.to_x, y: a.to_y }, e.view, options.space, meta, ['to_x', 'to_y']));
    if (from && !to && offset && meta?.viewport) {
      checkPts.push(() => {
        const p = mapPoint(a, e.view, options.space, meta, ['start_x', 'start_y']);
        const dx = options.space === 'image' && e.view?.scale?.x ? (+a.dx || 0) * e.view.scale.x : (+a.dx || 0);
        const dy = options.space === 'image' && e.view?.scale?.y ? (+a.dy || 0) * e.view.scale.y : (+a.dy || 0);
        return { x: Math.max(0, Math.min(meta.viewport.w, p.x + dx)), y: Math.max(0, Math.min(meta.viewport.h, p.y + dy)) };
      });
    }
    const kept = checkPts.length ? await keepStaleView(id, e, meta, checkPts) : null;
    if (!kept) return refuseWithView(id, e);
    return { ...build(e.view, kept.meta), baseline: kept.baseline, kept: kept.note };
  }
}

// The coordinate drags of one batch: every point is mapped on the view they were
// all measured on before the first runs, since each drag changes the picture.
// Fills the plan's steps in with CSS pixels; null when no step has coordinates.
async function measureCoords(id, a, plan) {
  const points = plan.flatMap(([name, s]) => stepPoints(name, s).map((p) => [name, s, ...p]));
  if (!points.length) return null;
  const first = points[0][1];
  const options = validateViewArgs({ x: 0, view_id: first.view_id ?? a.view_id, space: first.space ?? a.space });
  const map = (view, meta) => points.map(([, s, x, y, names]) => mapPoint({ x: s[x], y: s[y] }, view, options.space, meta, names));
  let meta, view, css, keptBaseline = null, kept = '';
  try {
    meta = await cs(id, 'viewMeta');
    view = coordinateView(views, { tabId: id, view_id: options.view_id, space: options.space, meta });
    css = map(view, meta);
  } catch (e) {
    const k = await keepStaleView(id, e, meta, points.map((_, i) => () => map(e.view, meta)[i]));
    if (!k) return refuseWithView(id, e);
    view = e.view; meta = k.meta; keptBaseline = k.baseline; kept = k.note;
    css = map(view, meta);
  }
  css.forEach((p, i) => {
    const [name, s, x, y] = points[i];
    s[x] = p.x; s[y] = p.y;
    if (name === 'click' && options.space === 'image') s.exact = true;
  });
  for (const [, s] of plan) {
    if (options.space === 'image') { if (s.dx != null) s.dx = Math.round(+s.dx * view.scale.x * 10) / 10; if (s.dy != null) s.dy = Math.round(+s.dy * view.scale.y * 10) / 10; }
    delete s.space; delete s.view_id;
  }
  const was = { ...meta, tabId: id };
  const steps = new Set(points.map(([, s]) => s));
  const baseline = keptBaseline || (view && !view.origin ? view : fullBaseline(id, meta));
  const bv = basisView({ view, options, kept });
  return {
    basis: inputBasis({ view, options, kept }),
    view: bv,
    meta,
    baseline,
    steps,
    // The points hold only while the page stays put: the same document, scroll and viewport.
    holds: async () => { const now = await cs(id, 'viewMeta').catch(() => null); return !!now && sameViewExceptLayout(was, { ...now, tabId: id }); },
  };
}

// Report input view_id / scale only when coordinates actually used a view
// (image space, an explicit view_id, or a stale-view keep), not plain CSS
// coordinates where coordinateView merely picked up the latest crop.
function basisView(prepared) {
  const v = prepared?.view;
  const opts = prepared?.options;
  return v && (!opts || opts.space === 'image' || opts.view_id != null || prepared.kept) ? v : null;
}

function inputBasis(prepared) {
  const v = basisView(prepared);
  return (v ? `\nInput view_id ${v.view_id}; image-to-CSS scale (${v.scale.x.toFixed(4)}, ${v.scale.y.toFixed(4)}).` : '') + (prepared.kept || '');
}

async function clickBurst(id, a, burst, t0) {
  const tab = await chrome.tabs.get(id);
  if (packsForUrl(tab.url).some((p) => p.id === 'gdocs' || p.id === 'gslides' || p.id === 'canva')) throw visualError('UNSUPPORTED_BURST', 'Semantic document/design editors require their dedicated tools; no input was sent.');
  if (agent.trusted) await ready(id);
  const mapBurst = (v, m) => burst.points.map((p) => ({ ...mapPoint(p, v, burst.space, m), ...(p.clicks != null ? { clicks: p.clicks } : {}) }));
  let meta, view, points, keptBaseline = null, keptNote = '';
  try {
    meta = await cs(id, 'viewMeta');
    view = coordinateView(views, { tabId: id, view_id: burst.view_id, space: burst.space, meta });
    points = mapBurst(view, meta);
  } catch (e) {
    const kept = await keepStaleView(id, e, meta, burst.points.map((p) => () => mapPoint(p, e.view, burst.space, meta)));
    if (!kept) return refuseWithView(id, e);
    view = e.view; meta = kept.meta; keptBaseline = kept.baseline; keptNote = kept.note;
    points = mapBurst(view, meta);
  }
  const checked = await cs(id, 'burstPoints', { points });
  if (!checked) throw new Error('Page is navigating; no burst input was sent.');
  // Every point checked: with asking set to 'all', the burst waits for the user (once per site).
  await approveCanvas(id);
  const baseline = keptBaseline || (view && !view.origin ? view : fullBaseline(id, meta));
  const clicks = Math.max(1, Math.min(3, +a.clicks || 1));
  let settleMs, diff = '';
  if (agent.trusted) {
    for (let i = 0; i < checked.length; i++) {
      const p = checked[i];
      await cdpClick(id, p.x, p.y, p.clicks ?? clicks, mouseMods(a.modifiers));
      if (i < checked.length - 1 && navStartedSince(id, t0)) throw new Error(`Click burst stopped after ${i + 1} of ${checked.length} because the page navigated; the rest were not sent and no completed click was retried.`);
    }
    settleMs = await cs(id, 'paintSettle', burst.settle_ms, true);
    const rawDiff = await after(cs(id, 'changes', true));
    if (typeof rawDiff === 'string') diff = rawDiff;
  } else {
    const r = await cs(id, 'clickBurst', { points: checked, clicks, modifiers: a.modifiers, settle_ms: burst.settle_ms, validated: true });
    settleMs = r.settleMs;
    if (typeof r.diff === 'string') diff = r.diff;
  }
  noteClick(id, meta?.url, meta?.scroll, checked);
  const state = { tabId: id };
  const bv = basisView({ view, options: burst, kept: keptNote });
  let text = await afterAction(id, t0, `Clicked ${checked.length} independent canvas point${checked.length === 1 ? '' : 's'} in one burst (input basis ${burst.space}).` + diff, state) + inputBasis({ view, options: burst, kept: keptNote });
  const finalId = state.tabId || id;
  const out = await finishView(finalId, { ...a, view: burst.view }, { spatial: true, surface: true, surfaceCrop: true, baseline, regions: checked, settleMs });
  const pixel = out.pixel?.changed ?? null;
  text += `\nBurst points (pixel outcome is for the whole burst, not individual clicks):\n${checked.map((p) => {
    const n = p.clicks ?? clicks;
    return `  (${p.x}, ${p.y})${n > 1 ? ` ×${n}` : ''} — pixel_changed=${pixel}`;
  }).join('\n')}`;
  return { text: text + out.text, image: out.image, imageText: out.imageText, metrics: { ...out.metrics, input_view_id: bv?.view_id ?? null, input_scale: bv?.scale || null }, label: `Clicked ${checked.length} canvas points` };
}

async function repeatedClick(id, a, repeat, prepared, t0, at = id) {
  let text, settleMs = 0;
  if (agent.trusted) {
    const p = await cs(at, 'point', a);
    if (!p) throw new Error('Page is navigating; no repeated click was sent.');
    if (p.surface) throw new Error('repeat is only for ordinary DOM controls; use measured surface actions instead.');
    if (p.popup || p.covered) throw new Error('repeat needs one uncovered control with no open popup; use a single click first.');
    for (let i = 0; i < repeat; i++) {
      if (i) await sleep(35);
      try {
        let q = i ? await cs(at, 'point', a) : p;
        // In a frame: the same point in the window (the first one also starts the watch around the frame).
        if (q && !q.covered) q = await FR.toTop(at, q, i > 0);
        if (q && !q.covered && !(await FR.lands(at, q))) q.covered = true;
        if (!q || q.surface || q.popup || q.covered) throw new Error('The control moved, became covered, or is no longer an ordinary DOM target.');
        await cdpClick(id, q.x, q.y, 1, mouseMods(a.modifiers));
      } catch (e) { throw new Error(`Repeated click stopped after ${i} of ${repeat} completed; the current click may have received input and was not retried. ${e.message}`); }
      if (navStartedSince(id, t0)) throw new Error(`Repeated click stopped after ${i + 1} of ${repeat} because navigation started; no completed click was retried.`);
    }
    const q0 = performance.now();
    const diff = await settleAfter(at, t0);
    settleMs = Math.round(performance.now() - q0);
    text = `Clicked ${p.desc} ${repeat} times` + diff;
  } else {
    await FR.watch(at);
    const r = await cs(at, 'clickRepeat', { ...a, repeat });
    text = r.text; settleMs = r.settleMs;
  }
  const state = { tabId: id };
  text = await afterAction(id, t0, text, state);
  const out = await finishView(state.tabId || id, a, { spatial: false, surface: false, baseline: prepared.baseline, settleMs });
  return { text: text + inputBasis(prepared) + out.text, image: out.image, imageText: out.imageText, metrics: out.metrics, label: firstLine(text) };
}

// What a drag in an SVG drawing says when its new line was seen to join its two ends.
const JOINED = '(a new line now joins the two)';
// Every line asked for was seen to appear, end to end: six of them in one picture took a
// run 1,400 tokens of thought to trace, to find the same thing.
const allJoined = (texts, drags) => {
  const n = texts.filter((l) => l.includes(JOINED)).length;
  return n > 1 && n === drags ? `All ${n} new lines join the two ends they were dragged between. That was checked in the drawing itself, so the picture needs no tracing.` : '';
};

async function dragPathBurst(id, a, burst, t0, hooks = {}) {
  const tab = await chrome.tabs.get(id);
  if (packsForUrl(tab.url).some((p) => p.id === 'gdocs' || p.id === 'gslides' || p.id === 'canva')) throw visualError('UNSUPPORTED_BURST', 'Semantic document/design editors require their dedicated tools; no input was sent.');
  if (agent.trusted) await ready(id);
  const usesCoords = burst.paths.some((p) => p.x != null || p.to_x != null || p.via);
  // Refs may all belong to one embedded frame; measured points are the page's own.
  const at = FR.placeList(id, burst.paths.flatMap((p) => [p.ref, p.to_ref]).filter((r) => r != null), a, 'ends');
  if (typeof at === 'object' && usesCoords) throw visualError('INVALID_ARGUMENT', 'Paths in an embedded frame need a ref at both ends. No input was sent.');
  let meta, view, paths, keptBaseline = null, keptNote = '';
  const mapPaths = (v, m) => burst.paths.map((p) => {
    const out = {};
    if (p.ref != null) out.ref = p.ref;
    else { const from = mapPoint(p, v, burst.space, m); out.x = from.x; out.y = from.y; }
    if (p.to_ref != null) out.to_ref = p.to_ref;
    else { const to = mapPoint({ x: p.to_x, y: p.to_y }, v, burst.space, m); out.to_x = to.x; out.to_y = to.y; }
    if (p.via) out.via = p.via.map((q) => mapPoint(q, v, burst.space, m, ['via x', 'via y']));
    return out;
  });
  try {
    meta = await cs(id, 'viewMeta');
    view = usesCoords || burst.view_id != null || burst.space === 'image'
      ? coordinateView(views, { tabId: id, view_id: burst.view_id, space: burst.space, meta })
      : views.latest(id, meta);
    paths = mapPaths(view, meta);
  } catch (e) {
    const checkPts = [];
    for (const p of burst.paths) {
      if (p.ref == null) checkPts.push(() => mapPoint(p, e.view, burst.space, meta));
      if (p.to_ref == null) checkPts.push(() => mapPoint({ x: p.to_x, y: p.to_y }, e.view, burst.space, meta));
      for (const q of p.via || []) checkPts.push(() => mapPoint(q, e.view, burst.space, meta));
    }
    const kept = checkPts.length ? await keepStaleView(id, e, meta, checkPts) : null;
    if (!kept) return refuseWithView(id, e);
    view = e.view; meta = kept.meta; keptBaseline = kept.baseline; keptNote = kept.note;
    paths = mapPaths(view, meta);
  }
  let checked;
  try { checked = await cs(at, 'dragBurstPoints', { paths }); }
  catch (e) {
    if (!/not all on one drawing surface/.test(e.message)) throw e;
    // Ends that are controls of their own (HTML nodes, or SVG parts with a role) are
    // ordinary drags: nothing was sent yet, so make them, rather than have it asked for again.
    if (usesCoords || paths.length < 2 || paths.length > BATCH_MAX) throw new Error(`${e.message} Use drag for each, together in one batch.`);
    return run('batch', { actions: paths.map((p) => ({ action: 'drag', ...p, ...(a.modifiers ? { modifiers: a.modifiers } : {}) })), tab_id: a.tab_id }, hooks);
  }
  if (!checked) throw new Error('Page is navigating; no drag-path input was sent.');
  // Aiming at a ref may scroll it into view, and measured points don't follow.
  if (usesCoords) {
    const now = await cs(id, 'viewMeta');
    if (now?.scroll && meta?.scroll && (now.scroll.x !== meta.scroll.x || now.scroll.y !== meta.scroll.y)) return refuseWithView(id, visualError('STALE_VIEW', 'A ref in paths was off screen, and bringing it into view moved the points measured before. No input was sent; measure them again.'));
  }
  const baseline = keptBaseline || (view && !view.origin ? view : fullBaseline(id, meta)), texts = [];
  let settleMs = 0;
  if (agent.trusted) {
    for (let i = 0; i < paths.length; i++) {
      let sent = false;
      try {
        // Aimed again for each drag: the one before may have drawn its ends anew.
        const p = await cs(at, 'dragPoints', paths[i]);
        if (!p?.surface) throw new Error(p ? 'The start is no longer on the drawing surface.' : 'Page is navigating.');
        const top = { ...await FR.dragToTop(at, p), ...(paths[i].via ? { via: paths[i].via } : {}) };
        sent = true;
        await cdpDrag(id, top, mouseMods(a.modifiers), a.hold);
        // Waits for a line the page adds a beat after the mouse-up.
        texts.push(`Dragged ${p.desc}${paths[i].via ? ` through ${paths[i].via.length} point${paths[i].via.length === 1 ? '' : 's'}` : ''}${p.drawing ? (await after(cs(at, 'drawn'))) || '' : ''}`);
      } catch (e) {
        throw new Error(`Drag burst stopped after ${i} of ${paths.length} completed; path ${i + 1} ${sent ? 'may have received input and was not retried' : 'received no input'}. ${e.message}${texts.length ? `\nDone before it (not undone):\n${texts.join('\n')}` : ''}`);
      }
      if (navStartedSince(id, t0)) throw new Error(`Drag burst stopped after ${i + 1} of ${paths.length} because navigation started; no completed path was retried.`);
    }
    settleMs = await after(cs(at, 'paintSettle', burst.settle_ms)) || 0;
  } else {
    const r = await cs(at, 'dragBurst', { paths, hold: a.hold, modifiers: a.modifiers, settle_ms: burst.settle_ms, validated: true });
    texts.push(...r.texts); settleMs = r.settleMs;
  }
  const state = { tabId: id };
  const bv = basisView({ view, options: burst, kept: keptNote });
  let text = await afterAction(id, t0, `Executed ${checked.length} independent surface drag path${checked.length === 1 ? '' : 's'} in one burst.\n${texts.join('\n')}`, state) + inputBasis({ view, options: burst, kept: keptNote });
  // A frame's points are its own, not the page's.
  const regions = at === id ? checked.flatMap((p, i) => [{ x: p.x1, y: p.y1 }, ...(paths[i].via || []), { x: p.x2, y: p.y2 }]) : null;
  const out = await finishView(state.tabId || id, { ...a, view: burst.view }, { spatial: true, surface: true, surfaceCrop: at === id, baseline, regions, settleMs });
  const pixel = out.pixel?.changed ?? null;
  text += `\n${allJoined(texts, paths.length) || `Whole-burst pixel_changed=${pixel}; this is diagnostic and not proof of individual connections.`}`;
  return { text: text + out.text, image: out.image, imageText: out.imageText,
    metrics: { ...out.metrics, input_view_id: bv?.view_id ?? null, input_scale: bv?.scale || null }, label: `Dragged ${checked.length} surface paths` };
}

function fmtTab(t, cur) {
  const flags = [t.id === cur ? 'current' : '', t.active ? 'active' : '', t.pinned ? 'pinned' : '', t.audible ? 'audible' : '', t.groupId > 0 ? `group:${t.groupId}` : '']
    .filter(Boolean).join(',');
  return `[${t.id}]${flags ? ` (${flags})` : ''} ${clip(t.title || '', 70)} — ${clip(t.url || t.pendingUrl || '', 90)}`;
}

const ago = (ms) => {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return Math.max(0, Math.round(s)) + 's ago';
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  return Math.round(s / 86400) + 'd ago';
};

// ── Tool schema (kept terse: every token here is latency) ──
// One batch step: the union of the batchable tools' arguments.
// Key names respect alphabetical order (`action` first, `to_dx`/`to_dy` and `text`
// after `ref`/`target`) so providers whose constrained-decoding grammar enforces
// strict sorted property order never drop or mangle later fields.
const BATCH_STEP = {
  action: { type: 'string', enum: BATCH_TOOLS },
  amount: { type: 'integer' },
  clear: { type: 'boolean' },
  clicks: { type: 'integer' },
  direction: { type: 'string', enum: ['down', 'up', 'top', 'bottom', 'left', 'right'] },
  expect: expectBatchStepSchema(),
  gone: { type: 'boolean' },
  idle: { type: 'boolean' },
  keys: { type: 'string', description: 'key' },
  modifiers: { type: 'string' },
  ms: { type: 'integer' },
  near: { type: 'string' },
  nth: { type: 'integer' },
  reason: { type: 'string' },
  ref: { type: 'string' },
  repeat: { type: 'integer' },
  selector: { type: 'string' },
  space: { type: 'string', enum: ['css', 'image'] },
  stable: { type: 'boolean' },
  start_x: { type: 'number', description: 'drag' },
  start_y: { type: 'number' },
  submit: { type: 'boolean' },
  target: { type: 'string' },
  text: { type: 'string', description: 'type; wait; scroll to text' },
  timeout_ms: { type: 'integer' },
  to_dx: { type: 'number' },
  to_dy: { type: 'number' },
  to_near: { type: 'string' },
  to_ref: { type: 'string' },
  to_target: { type: 'string' },
  to_x: { type: 'number' },
  to_y: { type: 'number' },
  url: { type: 'string', description: 'wait for URL substring' },
  value: { type: 'string', description: 'select_option' },
  view_id: { type: 'integer' },
  where: { type: 'string', enum: ['center', 'top', 'bottom', 'left', 'right'] },
  x: { type: 'number' },
  y: { type: 'number' },
};
// Every element tool can aim by ref or by label. What ref, target and near
// mean, and that tab_id is left out for the current tab, the system prompt says
// once (prompt.js, "Aim with a ref…" and "omit tab_id…"), not in every tool.
const ref = { type: 'string' };
const tabId = { type: 'integer' };
const target = { type: 'string' };
const near = { type: 'string' };
const nth = { type: 'integer', description: 'With target: which match (1-based)' };
const aimBy = { ref, target, near, nth };
const spatialView = {
  space: { type: 'string', enum: ['css', 'image'], description: 'Default image with a view_id' },
  view_id: { type: 'integer', description: 'The measured screenshot' },
  view: { type: 'string', enum: ['auto', 'full', 'compact', 'none'], description: 'What to return (default auto)' },
};
const fn = (name, description, properties = {}, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

export const TOOLS = [
  fn('tabs_list', 'List open tabs across windows with ids, titles, URLs.'),
  fn('tab_open', 'Open a new tab. Returns its id and a snapshot of the page. Only to look something up: get_text urls, no tab.', {
    url: { type: 'string', description: 'URL or search terms' },
    active: { type: 'boolean', description: 'Make it the current tab (default true)' },
  }, ['url']),
  fn('tab_switch', 'Make a tab the current one, by tab_id or query.', { query: { type: 'string', description: 'Part of its title or URL; must match one tab' }, tab_id: tabId }),
  fn('tab_close', 'Close tabs.', { tab_ids: { type: 'array', items: { type: 'integer' } } }, ['tab_ids']),
  fn('tab_group', 'Group tabs (or ungroup with ungroup=true).', {
    tab_ids: { type: 'array', items: { type: 'integer' } },
    title: { type: 'string' },
    color: { type: 'string', enum: ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'] },
    collapsed: { type: 'boolean' },
    ungroup: { type: 'boolean' },
  }, ['tab_ids']),
  fn('navigate', 'Navigate the current tab. Returns a snapshot of the new page.', {
    url: { type: 'string', description: 'URL, search terms, or "back" / "forward" / "reload"' },
    tab_id: tabId,
  }, ['url']),
  fn('read_page', 'Snapshot of the page in reading order: text, headings, table rows, controls with refs. Long pages keep what is on screen first.', {
    mode: { type: 'string', enum: ['all', 'interactive'], description: 'interactive: controls only' },
    viewport_only: { type: 'boolean' },
    tab_id: tabId,
  }),
  fn('get_text', 'Plain text of the page, or of other pages without opening them (urls). With query: only the lines that mention it, with context — the fastest way to find a fact on a long page.', {
    any: { type: 'boolean', description: 'Allow partial matches when no line has every term' },
    max_chars: { type: 'integer' },
    offset: { type: 'integer', minimum: 0, description: 'Start at this character' },
    query: { type: 'string', description: 'All terms must be on one line' },
    selector: { type: 'string', description: 'Limit to an element' },
    tab_id: tabId,
    urls: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: READ.MAX_URLS, description: 'Read these in the background, all at once: URLs or link refs ("e12"). PDFs and Office files too. No JavaScript runs, so app-like pages need a tab' },
  }),
  fn('find', 'Find elements by visible text/label. Returns refs. Query with the label\'s own words ("Playfair Display"), not a description.', {
    occurrence: { type: 'integer', minimum: 1, description: 'Only the Nth match' },
    query: { type: 'string' },
    reveal: { type: 'boolean', description: 'Scroll the match into view' },
    tab_id: tabId,
  }, ['query']),
  fn('click', 'Click by ref, visible label (target plus near/nth), selector, or viewport x/y. image-space coordinates need view_id. Canvas clicks return a fresh view; pass view:"full" on DOM buttons that update a canvas (e.g. zoom). Several known canvas points: click_points.', {
    ...aimBy, selector: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' },
    ...spatialView, settle_ms: { type: 'integer', minimum: 0, maximum: 400, description: 'Extra canvas delay; normally omit' },
    repeat: { type: 'integer', minimum: 2, maximum: 20, description: 'Click one DOM control this many times (e.g. zoom out); not coordinates' },
    clicks: { type: 'integer', description: '2 = double, 3 = triple (selects a paragraph)' },
    modifiers: { type: 'string', description: 'Held keys: "shift" extends a selection, "meta" opens a link in a background tab' },
    button: { type: 'string', enum: ['left', 'right'], description: 'right = context menu' },
    force: { type: 'boolean', description: 'Click it although something covers it' },
    hold: { type: 'integer', minimum: 0, maximum: 3000, description: 'ms to hold the press' },
    expect: expectSchemaFor('click'), tab_id: tabId,
  }),
  fn('batch', `Run 2–${BATCH_MAX} actions in order in ONE call, for controls already in the latest view: form + Submit, dates + guests + Submit, toggles + Save, several list moves, or canvas clicks/drags + Submit. Actions: ${BATCH_TOOLS.join(', ')} ({action, ...its args}). Aim by ref or label; leading independent canvas clicks/drags may use coordinates from one view (not panning). Checked before running; stops on first failure, navigation or dialog. Omit targets revealed by an earlier step (menus, dialogs, next page).`, {
    actions: { type: 'array', minItems: 1, maxItems: BATCH_MAX, description: 'e.g. [{"action":"select_option","ref":"e80","value":"Daily"},{"action":"click","ref":"e81"},{"action":"click","target":"Save changes"}]',
      // Every valid argument is declared and additionalProperties is false so
      // providers with strict-order constrained decoding stay on real schema keys.
      items: { type: 'object', additionalProperties: false, required: ['action'], properties: BATCH_STEP } },
    tab_id: tabId,
  }, ['actions']),
  fn('click_points', 'Click 1–20 independent known canvas points in one burst. Never for dependent actions or document/design editors.', {
    points: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, clicks: { type: 'integer', minimum: 1, maximum: 3 } }, required: ['x', 'y'] } },
    ...spatialView, settle_ms: { type: 'integer', minimum: 0, maximum: 400 }, clicks: { type: 'integer' }, modifiers: { type: 'string' }, tab_id: tabId,
  }, ['points']),
  fn('type', 'Type text in one go: into a field (ref or target), replacing its text unless clear=false, or without one at the caret (click into a rich editor first). Dates and times take their value format (2025-03-14, 13:30); a <select> picks the matching option.', {
    ...aimBy, selector: { type: 'string' }, text: { type: 'string' },
    clear: { type: 'boolean' }, expect: expectSchemaFor('type'), submit: { type: 'boolean', description: 'Press Enter after' }, tab_id: tabId,
  }, ['text']),
  fn('key', 'Press keys on the focused element (or ref/target first). Space-separated combos; "*N" repeats: "Meta+a Backspace", "Shift+ArrowRight*5", "ArrowDown*3 Enter".', {
    expect: expectSchemaFor('key'), keys: { type: 'string' }, ...aimBy, tab_id: tabId,
  }, ['keys']),
  fn('paste', 'Paste text, markdown, HTML or the agent clipboard at the caret (or into ref/target), keeping formatting: headings, lists, links, bold, tables (markdown "||" merges a cell into the previous one), images by URL. The way to put long or formatted text into rich editors.', {
    clipboard: { type: 'boolean', description: 'Force the real clipboard + paste shortcut' },
    from_clipboard: { type: 'boolean', description: 'Paste what the agent clipboard holds' },
    html: { type: 'string' }, markdown: { type: 'string' }, text: { type: 'string' }, ...aimBy,
    tab_id: tabId,
  }),
  fn('clipboard', 'Copy text or an image (selection, element, canvas, img) into the agent clipboard, read or write it, or paste it. It is separate from the OS clipboard unless system:true.', {
    action: { type: 'string', enum: ['copy', 'read', 'write', 'paste', 'clear'] },
    html: { type: 'string' },
    kind: { type: 'string', enum: ['text', 'image'], description: 'Force one' },
    markdown: { type: 'string' },
    ...aimBy, selector: { type: 'string' },
    system: { type: 'boolean', description: 'Use the OS clipboard too' },
    tab_id: tabId,
    text: { type: 'string' },
  }, ['action']),
  fn('menu', 'Click through a menu path by visible labels, submenus included, e.g. ["Format","Paragraph styles","Title"]. Returns what is on screen after the last click.', {
    path: { type: 'array', items: { type: 'string' } }, tab_id: tabId,
  }, ['path']),
  fn('drag', 'Drag from a required start (ref/target, or start_x/start_y) to a destination (to_ref/to_target, to_x/to_y, or to_dx/to_dy for sliders, resizing, panning). Panning moves the content with the pointer: drag down to see what is above, drag left to see what is to the right. To search a map, zoom out if it can, then sweep to one edge nearly a screen at a time, move over one screen and sweep back. Several drags go in one batch: by ref/label, or by coordinates all measured on one view. Sortable results include the full order; a drag in an SVG drawing says when a new line joins the two ends.', {
    ...aimBy, start_x: { type: 'number' }, start_y: { type: 'number' },
    to_ref: { type: 'string' }, to_target: { type: 'string', description: 'Destination\'s visible label' },
    to_near: { type: 'string', description: 'near, for to_target' },
    to_x: { type: 'number' }, to_y: { type: 'number' },
    to_dx: { type: 'number', description: 'Offset in px' }, to_dy: { type: 'number' }, ...spatialView,
    settle_ms: { type: 'integer', minimum: 0, maximum: 400 },
    where: { type: 'string', enum: ['center', 'top', 'bottom', 'left', 'right'], description: 'Where on the destination to drop (default center); top/bottom = before/after a list item' },
    hold: { type: 'integer', description: 'ms to hold before moving (long-press UIs)' },
    modifiers: { type: 'string' }, tab_id: tabId,
  }),
  fn('drag_paths', 'Make 1–20 independent drags on one canvas or SVG drawing in one call, e.g. every connector of a flowchart. All ends are checked before the first is sent, and the result says what each drag drew. A path runs from ref or x,y to to_ref or to_x,to_y, through via [[x,y],…] in one stroke (to trace or draw a line with bends).', {
    paths: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, to_x: { type: 'number' }, to_y: { type: 'number' }, ref: { type: 'string' }, to_ref: { type: 'string' }, via: { type: 'array', items: { type: 'array', items: { type: 'number' } } } } } },
    ...spatialView, settle_ms: { type: 'integer', minimum: 0, maximum: 400 }, hold: { type: 'integer' }, modifiers: { type: 'string' }, tab_id: tabId,
  }, ['paths']),
  fn('reorder', 'Put a visible sortable list in order in one call. order: a ref for every item (the item or its drag handle), first to last. Stops if a drag fails, and returns the order the list ends in.', {
    order: { type: 'array', minItems: 2, maxItems: 20, items: { type: 'string' } }, tab_id: tabId,
  }, ['order']),
  fn('scroll', 'Scroll the page or a scrollable container. With text: scan a long or virtualized list/feed until it appears and return its controls with refs. x/y set the wheel centre in CSS coordinates.', {
    direction: { type: 'string', enum: ['down', 'up', 'top', 'bottom', 'left', 'right'] },
    amount: { type: 'integer', description: 'Pixels (default ~1 screen)' },
    text: { type: 'string', description: 'Scroll until this text appears' },
    x: { type: 'number' }, y: { type: 'number' },
    ...aimBy, ...spatialView, settle_ms: { type: 'integer', minimum: 0, maximum: 400 }, tab_id: tabId,
  }),
  fn('hover', 'Hover an element (menus, tooltips).', { ...aimBy, x: { type: 'number' }, y: { type: 'number' }, tab_id: tabId }),
  fn('select_option', 'Choose an option in a native <select>.', { ...aimBy, value: { type: 'string', description: 'Option value or label' }, tab_id: tabId }, ['value']),
  fn('screenshot', 'Capture the viewport, full page (scope:"full_page"), one area (region, or ref/target/selector), or 1–6 zoomed crops of one frame (regions). Boxes are [x,y,w,h]: CSS px, or pixels of a view with space:"image" and its view_id. detail fast = 640px for checks, normal = 1440px for aiming (default), high = up to 2048px for tiny details.', {
    delay_ms: { type: 'integer', minimum: 0, maximum: 5000, description: 'Wait before capture' },
    description: { type: 'string', description: 'With save_as: a short caption' },
    detail: { type: 'string', enum: ['fast', 'normal', 'high'] },
    labels: { type: 'boolean', description: 'Ref tags (default only on the full viewport)' },
    region: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 },
    regions: { type: 'array', minItems: 1, maxItems: 6, items: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 } },
    save_as: { type: 'string', description: 'Filename ("chart.png"): saves a clean copy for the user to download' },
    scope: { type: 'string', enum: ['viewport', 'full_page', 'region'] },
    space: { type: 'string', enum: ['css', 'image'] },
    to_clipboard: { type: 'boolean', description: 'Copy a clean PNG to the agent clipboard' },
    view_id: { type: 'integer' },
    ...aimBy, selector: { type: 'string' }, tab_id: tabId,
  }),
  fn('upload', 'Attach a file to an <input type="file">, hidden ones included, without the native picker; where a page has none, aim ref, target or x/y at its drop area. Pass one of download_id, output_file, user_file, content + filename, or path. The input is checked by readback; the server upload is not.', {
    content: { type: 'string', description: 'Text for a new file' },
    download_id: { type: 'integer', description: 'From download/downloads' },
    filename: { type: 'string', description: 'With content' },
    index: { type: 'integer', minimum: 1, description: 'Which file input, when several are listed' },
    mime_type: { type: 'string', description: 'With content' },
    output_file: { type: 'string', description: 'A file output_file made' },
    path: { type: 'string', description: 'Full path on disk (Chrome only; the user must approve it)' },
    user_file: { type: 'string', description: 'A file the user attached' },
    ...aimBy, selector: { type: 'string' }, tab_id: tabId,
    x: { type: 'number' }, y: { type: 'number' },
  }),
  fn('download', 'Download an http(s) URL, or click a link or Download control, wait for it to finish and verify the saved file. Fails if none or several start.', {
    filename: { type: 'string', description: 'Relative path under Downloads' },
    ...aimBy, selector: { type: 'string' }, tab_id: tabId,
    timeout_ms: { type: 'integer', minimum: 1000, maximum: 120000, description: 'Default 30000' },
    url: { type: 'string' },
  }),
  fn('table', 'Read or write HTML tables and ARIA grids by cell address. read returns 1-based table indexes, headers, row labels, values and read-only state. write checks every edit by readback and stops at the first failure.', {
    action: { type: 'string', enum: ['read', 'write'] },
    edits: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', additionalProperties: false, required: ['column', 'row', 'value'], properties: { column: { description: '1-based index or exact header' }, row: { description: '1-based index or exact row label' }, value: { type: 'string' } } } },
    max_rows: { type: 'integer', minimum: 1, maximum: 200 },
    from_row: { type: 'integer', minimum: 1, description: 'read: collect rows from this one on, scrolling a grid that draws only what is in view' },
    tab_id: tabId,
    table: { type: 'integer', minimum: 1, description: 'Which table (1-based)' },
  }, ['action']),
  fn('output_file', 'Create a text or data file (.md, .txt, .json, .csv, .xlsx, .html, .svg…) the user can preview and download under your reply. For .xlsx, pass CSV/TSV or JSON ({sheets:[{name,rows}]} or an array of rows/objects). Reusing a filename replaces the file.', {
    content: { type: 'string' },
    description: { type: 'string', description: 'Short caption' },
    filename: { type: 'string', description: 'With extension, e.g. "report.md"' },
    mime_type: { type: 'string', description: 'Default: from the extension' },
  }, ['content', 'filename']),
  fn('surface_inspect', 'Inspect one visible canvas or labelled SVG without exploratory run_js. info returns exact CSS viewport mapping, canvas top colors, and SVG groups/texts/shapes/paths with CSS centers (css.cx/cy). components returns shape_counts, by_color breakdown (rgb + per-shape counts; touching shapes are flagged as "compound"), and classified components. scan finds row/column pixel runs. Pass region:[x,y,w,h] with view:"full" for a zoomed-in crop of that exact surface region.', {
    operation: { type: 'string', enum: ['info', 'colors', 'components', 'scan'], description: 'Default info (inferred as components when color/min_area is given)' },
    ...aimBy, selector: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' },
    region: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4, description: 'Optional [x, y, w, h] surface pixel box; default whole surface' },
    color: { type: 'array', items: { type: 'integer' }, minItems: 3, maxItems: 3, description: 'Target [r,g,b]; omit in components/scan for non-background pixels' },
    tolerance: { type: 'integer', minimum: 0, maximum: 255 }, min_area: { type: 'integer', minimum: 1 }, min_count: { type: 'integer', minimum: 1 },
    limit: { type: 'integer', minimum: 1, maximum: 24 },
    view: { type: 'string', enum: ['none', 'full'], description: 'Default none' }, detail: { type: 'string', enum: ['fast', 'normal', 'high'] }, tab_id: tabId,
  }),
  fn('run_js', 'Run JavaScript in the page (main world): an expression, or statements with `return`. Async ok. Returns JSON.', {
    code: { type: 'string' }, frame: { type: 'string', description: 'Run in an iframe: part of its URL (cross-origin ok)' }, tab_id: tabId,
  }, ['code']),
  fn('bookmarks', 'Bookmarks: search, recent, tree, create (omit url for folder), or remove.', {
    action: { type: 'string', enum: ['search', 'recent', 'tree', 'create', 'remove'] },
    query: { type: 'string' }, title: { type: 'string' }, url: { type: 'string' },
    parent_id: { type: 'string', description: 'Folder for create, root for tree' },
    id: { type: 'string', description: 'For remove' },
  }, ['action']),
  fn('downloads', 'Recent downloads, newest first: name, type, size, state and when.', {
    limit: { type: 'integer', description: 'Default 10' },
  }),
  fn('history_search', 'Search browsing history, or with source "chats" the user\'s earlier TuffAgent chats: what was asked, the answer, and the steps that worked or failed on each site.', {
    query: { type: 'string', description: 'Empty for recent' }, days: { type: 'integer', description: 'Default 30' },
    max_results: { type: 'integer' },
    source: { type: 'string', enum: ['browser', 'chats'], description: 'Default browser' },
  }),
  fn('checklist', 'Track a multi-part task. set once at the start, then mark ids in_progress/done/failed/blocked.', {
    acknowledge_open_removal: { type: 'boolean', description: 'With reason, when a new set drops open items' },
    blocked: { type: 'array', items: { type: 'string' }, description: 'After genuine attempts; needs reason' },
    done: { type: 'array', items: { type: 'string' } },
    expected_revision: { type: 'integer', minimum: 0, description: 'Refuses the update if the list has moved on' },
    failed: { type: 'array', items: { type: 'string' } },
    in_progress: { type: 'array', items: { type: 'string' } },
    note: { type: 'string' },
    reason: { type: 'string', description: 'Why blocked or dropped, or what the user must give' },
    set: { type: 'array', items: { type: 'string' }, description: 'One "id: requirement" per item' },
    todo: { type: 'array', items: { type: 'string' } },
    user_input_needed: { type: 'boolean', description: 'Pause for the user, leaving open items open' },
  }),
  fn('ask_user', 'Ask the user 1-4 questions at once and wait for the answers, then carry on. For choices only the user can make (which match, a preference, a missing detail) instead of guessing. They can always type their own answer.', {
    questions: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'object', required: ['question', 'options'], properties: {
      header: { type: 'string', description: '1-3 word label' },
      multi_select: { type: 'boolean' },
      options: { type: 'array', maxItems: 6, items: { type: 'object', required: ['label'], properties: { description: { type: 'string' }, label: { type: 'string' } } }, description: '2-6 choices, no "Other" ([] for free text)' },
      question: { type: 'string' },
    } } },
  }, ['questions']),
  fn('request_help', 'You are genuinely blocked and the user must act (sign-in, 2FA, CAPTCHA). Ends the run, waiting for them.', {
    needed_from_user: { type: 'string', description: 'Exactly what they must do or give' },
    reason: { type: 'string', description: 'Why you cannot go on' },
  }, ['needed_from_user', 'reason']),
  fn('wait', 'Wait for text/selector to appear (or disappear with gone=true), streamed text to finish arriving (stable:true), the URL to contain a string (url), the page to go idle (idle:true), or a fixed time (ms).', {
    gone: { type: 'boolean' },
    idle: { type: 'boolean' },
    ms: { type: 'integer', description: 'Keep short; long only if strictly necessary. Max 300000' },
    reason: { type: 'string', description: 'Required for ms over 8000: the duration the page shows, e.g. "video at 1:10, next question at 2:34"' },
    selector: { type: 'string' },
    stable: { type: 'boolean', description: 'Until text stops arriving (a streamed reply, results loading); return what arrived since your last action there' },
    tab_id: tabId,
    text: { type: 'string' },
    timeout_ms: { type: 'integer', description: 'Default 5000 (stable: 60000), max 300000' },
    url: { type: 'string' },
  }),
  fn('dialog', 'Answer the confirm, prompt or leave-page dialog the page has open (a result says when one opened).', {
    action: { type: 'string', enum: ['accept', 'dismiss'] }, text: { type: 'string', description: 'For a prompt' }, tab_id: tabId,
  }, ['action']),
];

// Benchmark-targeted tools kept in the codebase but turned off by default so
// agent performance reflects general real-world capabilities.
export const DISABLED_TOOLS = new Set([
  'surface_inspect',
]);

// Browser-wide tools hidden and blocked in single-tab mode.
export const BROWSER_ONLY_TOOLS = new Set([
  'tabs_list', 'tab_open', 'tab_switch', 'tab_close', 'tab_group',
  'bookmarks', 'history_search',
]);

function stripTabId(tool) {
  const props = tool.function?.parameters?.properties;
  if (!props || !('tab_id' in props)) return tool;
  const { tab_id, ...rest } = props;
  const req = tool.function.parameters.required?.filter((k) => k !== 'tab_id');
  return {
    ...tool,
    function: {
      ...tool.function,
      parameters: { ...tool.function.parameters, properties: rest, ...(req ? { required: req } : {}) },
    },
  };
}

// read_context, offered only while files are attached. The names are an enum so
// constrained decoders can't invent one.
export const contextTool = (names) => fn('read_context', 'Read a file the user attached (listed in <context_files>, or a PDF, Word, Excel, PowerPoint, EPUB or text file in <user_files>). Returns its full text. Read it before work it covers, e.g. a writing style guide before writing anything in the user\'s voice, then follow it.', {
  name: { type: 'string', enum: [...names], description: 'The file name as listed' },
}, ['name']);

// Realistic human-like typing, offered ONLY when the user requests it (0 bytes on normal runs).
// Supports Google Docs, rich editors, and plain inputs, plus multi-step drafts & revisions
// and Q&A worksheets (`below`) all executed locally in one call.
const HUMAN_STEP_PROPS = {
  after: { type: 'string', description: 'Place caret right after this text' },
  at: { type: 'string', enum: ['cursor', 'start', 'end'] },
  before: { type: 'string', description: 'Place caret right before this text' },
  below: { type: 'string', description: 'Place caret on the line below this question/heading text' },
  clear: { type: 'boolean' },
  in: { type: 'string', enum: ['heading', 'body', 'list', 'table', 'contents'], description: 'Google Docs paragraph kind for anchor disambiguation' },
  markdown: { type: 'string', description: 'Formatted text (# headings, **bold**, *italic*, <u>underline</u>, lists) typed via keyboard shortcuts' },
  near: { type: 'string' },
  nth: { type: 'integer', minimum: 1 },
  occurrence: { description: '1-based match index or "last"' },
  pause_ms: { type: 'integer', minimum: 0, maximum: 30000, description: 'Explicit thinking pause before this step (ms)' },
  ref: { type: 'string' },
  replace: { type: 'string', description: 'Select this earlier text, delete it, and type replacement' },
  selector: { type: 'string' },
  submit: { type: 'boolean' },
  target: { type: 'string' },
  text: { type: 'string', description: 'Plain text to type ("" with replace deletes the passage)' },
};
export const humanTypeTool = () => fn('human_type', `Type text realistically key-by-key with natural speed variation, slowdowns, pauses, and self-corrected typos. Works in Google Docs, rich editors, and plain fields. Prefer steps:[...] (1–${STEP_MAX} steps) to draft, pause, jump back to revise earlier passages ({replace:"...", text:"..."}), answer questions ({below:"...", text:"..."}), and continue at the end ({at:"end", text:"..."}) in ONE call.`, {
  after: HUMAN_STEP_PROPS.after,
  at: HUMAN_STEP_PROPS.at,
  before: HUMAN_STEP_PROPS.before,
  below: HUMAN_STEP_PROPS.below,
  clear: HUMAN_STEP_PROPS.clear,
  expected_final: { type: 'string', description: 'For user-provided exact text with drafts: pre-validates that steps converge to this plain text before typing' },
  hesitations: { type: 'boolean', description: 'Override local mid-word false starts' },
  in: HUMAN_STEP_PROPS.in,
  markdown: HUMAN_STEP_PROPS.markdown,
  near: HUMAN_STEP_PROPS.near,
  nth: HUMAN_STEP_PROPS.nth,
  occurrence: HUMAN_STEP_PROPS.occurrence,
  pauses: { type: 'string', enum: ['low', 'normal', 'high'] },
  ref: HUMAN_STEP_PROPS.ref,
  replace: HUMAN_STEP_PROPS.replace,
  selector: HUMAN_STEP_PROPS.selector,
  shortcuts: { type: 'boolean', description: 'Use keyboard shortcuts for markdown formatting' },
  steps: { type: 'array', minItems: 1, maxItems: STEP_MAX, items: { type: 'object', additionalProperties: false, properties: HUMAN_STEP_PROPS }, description: 'Sequential typing, Q&A, and back-editing steps run locally in one call' },
  submit: HUMAN_STEP_PROPS.submit,
  tab_id: tabId,
  target: HUMAN_STEP_PROPS.target,
  text: HUMAN_STEP_PROPS.text,
  typos: { description: '"off", "light", "medium", or numeric rate 0–0.1' },
  wpm: { type: 'number', minimum: WPM_MIN, maximum: WPM_MAX, description: 'Target typing speed in WPM' },
});

// Core tools, plus site packs (e.g. Google Docs) only when active.
// runJs:false (Settings › Browsing › Run JavaScript off) leaves run_js out.
// ask: what the user typed, for packs that offer some tools only on request (packTools).
export const toolsFor = (vision, packIds = [], { singleTab = false, consult = null, context = [], runJs = true, mcp = false, ask = null, signIn: canSignIn = false, saved = false, secrets = false, humanType = false } = {}) => {
  const enabled = TOOLS.filter((t) => !DISABLED_TOOLS.has(t.function.name) && (runJs || t.function.name !== 'run_js'));
  const core = vision ? enabled : enabled.filter((t) => t.function.name !== 'screenshot');
  const all = [...core, ...PACKS.filter((p) => packIds.includes(p.id)).flatMap((p) => packTools(p, ask)), ...(humanType ? [humanTypeTool()] : []), ...(consult ? [consultTool(consult)] : []), ...(context?.length ? [contextTool(context)] : []), ...(canSignIn ? [signInTool(tabId, canSignIn === true ? undefined : canSignIn)] : []), ...(saved ? [fillTool(tabId, saved)] : []), ...(secrets ? [SECRETS.askSecretTool(tabId)] : []), ...(mcp ? mcpDefs : [])];
  if (!singleTab) return all;
  return all.filter((t) => !BROWSER_ONLY_TOOLS.has(t.function.name)).map(stripTabId);
};

// A length of time in a label: 400ms, 1.5s, 90s, 2m 30s, 5m.
export function spanLabel(ms) {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = Math.round(ms / 100) / 10;
  if (s <= 120) return `${s}s`;
  const m = Math.floor(Math.round(s) / 60), rest = Math.round(s) % 60;
  return rest ? `${m}m ${rest}s` : `${m}m`;
}
const fixedWait = (a) => Math.min(+a.ms || 500, WAIT_MAX);

// How long a wait call can run, for its progress bar: the whole of a fixed wait,
// the time limit of one that returns as soon as its condition is met. 0 for any
// other tool.
export function waitSpan(name, a = {}) {
  [name, a] = normalize(name, a);
  if (name === 'human_type') {
    const cfg = cleanHumanType({ ...agent.humanType, ...(a.wpm != null ? { wpm: a.wpm } : {}), ...(a.pauses != null ? { pauses: a.pauses } : {}) });
    const list = Array.isArray(a.steps) ? a.steps : [a];
    const chars = list.reduce((n, s) => n + String(s?.text ?? s?.markdown ?? '').length, 0);
    const pauses = list.reduce((n, s) => n + (Number(s?.pause_ms) || 0), 0);
    const mult = cfg.pauses === 'high' ? 1.45 : cfg.pauses === 'low' ? 1.12 : 1.25;
    const ms = Math.round((chars / (cfg.wpm * 5)) * 60000 * mult + pauses + Math.max(0, list.length - 1) * 900);
    return Math.min(Math.max(ms, 800), WAIT_MAX);
  }
  if (name !== 'wait') return 0;
  return a.stable ? Math.min(+a.timeout_ms || STABLE.timeout, WAIT_MAX)
    : a.url || a.idle || a.text || a.selector ? Math.min(+a.timeout_ms || 5000, WAIT_MAX) : fixedWait(a);
}

// The search engine a call opens or reads the results of ("Google"), or null.
export function searchOf(name, a = {}) {
  [name, a] = normalize(name, a);
  const url = name === 'navigate' || name === 'tab_open' ? a.url : name === 'get_text' && a.urls?.length === 1 ? a.urls[0] : null;
  if (!url || /^(back|forward|reload)$/i.test(url) || (name === 'get_text' && !/^https?:/i.test(url))) return null;
  return searchedOn(toUrl(url));
}

// Short label while a tool runs.
export function preLabel(name, a = {}) {
  const q = (s) => `“${clip(String(s ?? ''), 40)}”`;
  [name, a] = normalize(name, a);
  const engine = searchOf(name, a);
  if (engine) return `Searching ${engine}`;
  const at = a.target ? ` ${q(a.target)}` : '';
  switch (name) {
    case 'tabs_list': return 'Checking tabs';
    case 'tab_open': return `Opening ${hostOf(toUrl(a.url))}`;
    case 'tab_switch': return a.query ? `Switching to ${q(a.query)}` : 'Switching tab';
    case 'tab_close': return `Closing ${a.tab_ids?.length || ''} tab${a.tab_ids?.length === 1 ? '' : 's'}`;
    case 'tab_group': return a.ungroup ? 'Ungrouping tabs' : `Grouping tabs${a.title ? ' ' + q(a.title) : ''}`;
    case 'navigate': return /^(back|forward|reload)$/i.test(a.url) ? `Going ${a.url}` : `Going to ${hostOf(toUrl(a.url))}`;
    case 'read_page': return 'Reading page';
    case 'get_text': return !a.urls ? 'Reading text' : a.urls.length > 1 ? `Reading ${a.urls.length} pages` : /^(?:f\d+)?e\d+$/.test(a.urls[0]) ? 'Reading linked page' : `Reading ${hostOf(toUrl(a.urls[0]))}`;
    case 'find': return `Finding ${q(a.query)}`;
    case 'click': return `Clicking${at}`;
    case 'click_points': return `Clicking ${a.points?.length || ''} canvas points`;
    case 'batch': return `Running ${Array.isArray(a.actions) ? a.actions.length + ' ' : ''}actions`;
    case 'type': return `Typing ${q(SECRETS.speak(a.text))}`;
    case 'human_type': {
      if (a._status) return a._status;
      if (a.replace) return `Revising ${q(a.replace)}`;
      if (a.below) return `Answering ${q(a.below)}`;
      if (Array.isArray(a.steps)) return `Typing realistically (${a.steps.length} step${a.steps.length === 1 ? '' : 's'})`;
      return 'Typing realistically';
    }
    case 'drag': return a.paths ? `Dragging ${a.paths.length} surface paths` : `Dragging${at}${a.to_target ? ` to ${q(a.to_target)}` : ''}`;
    case 'drag_paths': return `Dragging ${a.paths?.length || ''} surface paths`;
    case 'reorder': return `Reordering ${a.order?.length || ''} items`;
    case 'key': return `Pressing ${a.keys}`;
    case 'scroll': return a.find ? `Scrolling to ${q(a.find)}` : (a.ref || a.target) && !a.direction ? 'Scrolling into view' : `Scrolling ${a.direction || 'down'}`;
    case 'hover': return `Hovering${at}`;
    case 'select_option': return `Selecting ${q(a.value)}`;
    case 'screenshot': return a.save_as ? `Capturing ${clip(String(a.save_as), 40)}` : a.scope === 'full_page' ? 'Capturing full page' : Array.isArray(a.regions) ? `Capturing ${a.regions.length} regions` : a.region || a.ref || a.target || a.selector ? 'Capturing area screenshot' : 'Taking screenshot';
    case 'output_file': return a.filename ? `Creating ${clip(String(a.filename), 40)}` : 'Creating file';
    case 'upload': return `Uploading file${at}`;
    case 'download': return a.url ? `Downloading ${hostOf(toUrl(a.url))}` : `Downloading${at}`;
    case 'clipboard': return { copy: `Copying${at}`, read: 'Reading clipboard', write: 'Writing clipboard', paste: `Pasting${at}`, clear: 'Clearing clipboard' }[a.action] || 'Clipboard';
    case 'table': return a.action === 'write' ? `Editing table${a.table ? ` ${a.table}` : ''}` : `Reading table${a.table ? ` ${a.table}` : ''}`;
    case 'request_help': return 'Waiting for user';
    case 'fill_saved': return a.only === 'card' ? 'Filling in your card' : a.only === 'address' ? 'Filling in your address' : 'Filling in your details';
    case 'sign_in': return `Signing in with ${agent.logins?.name || '1Password'}`;
    case 'ask_secret': return 'Asking you for a secret';
    case 'ask_user': { const n = Array.isArray(a.questions) ? a.questions.length : 1; return n > 1 ? `Asking you ${n} questions` : 'Asking you a question'; }
    case 'surface_inspect': return `Inspecting ${a.operation || 'surface'}`;
    case 'run_js': return 'Running JavaScript';
    case 'bookmarks': return { search: `Searching bookmarks ${q(a.query)}`, recent: 'Recent bookmarks', tree: 'Reading bookmarks', create: `Bookmarking ${q(a.title)}`, remove: 'Removing bookmark' }[a.action] || 'Bookmarks';
    case 'history_search': return a.source === 'chats' ? (a.query ? `Searching past chats ${q(a.query)}` : 'Recent chats') : a.query ? `Searching history ${q(a.query)}` : 'Recent history';
    case 'downloads': return 'Checking downloads';
    case 'wait': return a.stable ? 'Waiting for text to stop arriving' : a.url ? `Waiting for URL ${q(a.url)}` : a.idle ? 'Waiting for page idle' : a.text || a.selector ? `Waiting for ${q(a.text || a.selector)}` : a.ms ? `Waiting ${spanLabel(fixedWait(a))}` : 'Waiting';
    case 'paste': return 'Pasting';
    case 'menu': return `Menu ${q((a.path || []).join(' › '))}`;
    case 'checklist': return 'Updating checklist';
    case 'dialog': return a.action === 'dismiss' ? 'Dismissing dialog' : 'Accepting dialog';
    case 'consult': return 'Consulting expert';
    case 'read_context': return `Reading ${q(a.name)}`;
    default: {
      const m = mcpTools.get(name);
      if (m) return `Calling ${m.tool.title || m.tool.name} (${m.server.name})`;
      if (isMore(name)) return 'Looking up a tool';
      return packOf(name)?.preLabel?.(name, a) || name;
    }
  }
}

// The names a page gave its frames (<iframe name="quiz">): code often knows a frame by
// that and not by its URL.
async function frameNames(id, frameIds) {
  if (!frameIds.length) return new Map();
  const got = await Promise.resolve(chrome.scripting.executeScript({ target: { tabId: id, frameIds }, func: () => window.name })).catch(() => []);
  return new Map((got || []).map((x) => [x.frameId, String(x.result || '')]));
}
// The tool that does what a script could not, said with the error.
function jsHint(err) {
  if (/Document is not focused|clipboard.*(?:denied|not allowed)/i.test(err)) return '\nA script can\'t use the clipboard here: the clipboard tool copies an element, an image (kind:"image") or text without focus.';
  if (/TypeError: (?:Load failed|Failed to fetch|NetworkError)/.test(err)) return '\nThe page may not fetch that address (another site, or its own rules): get_text with urls:["…"] reads it without them.';
  return '';
}

// Whether a call aimed at this tab could have changed a Google Doc: work on a shop's
// page says nothing about the document read a moment ago. Unknown counts as yes.
async function onDocument(id) {
  const url = id == null ? '' : (await Promise.resolve(chrome.tabs.get(id)).catch(() => null))?.url;
  return !url || packsForUrl(url).some((p) => p.id === 'gdocs');
}

// Edges met while panning a surface (PanLog). Anything that may zoom it, swap it or
// move it another way starts the record again; clicks on the surface itself do not.
const pans = new PanLog();
const endsPan = (name, a) => ['navigate', 'scroll', 'key', 'menu', 'run_js', 'batch', 'select_option', 'type', 'human_type'].includes(name)
  || (name === 'click' && (a.ref != null || a.target != null || a.selector != null));

// A placeholder (secrets.js) means its value only where type and paste put it. Anywhere else it would go in as written.
function placesGate(name, a) {
  if (['type', 'paste', 'batch'].includes(name) || (name === 'clipboard' && !a?.system)) return;
  if (!(mutates(name, a) || ['navigate', 'tab_open', 'output_file', 'clipboard'].includes(name)) || !SECRETS.holdsPlace(a)) return;
  throw new Error(`A hidden secret only goes in with type or paste, not ${name}: there it would be the placeholder's own text. Nothing was done.`);
}

// ── Execution ──
export async function exec(name, a = {}, hooks = {}) {
  [name, a] = normalize(name, a);
  if (halted()) throw stoppedError();
  viewCtx = hooks.view || null;
  const guarded = !hooks._internal;
  if (guarded) callGuard.beginCall(name, a);
  const since = performance.now(), tabBefore = agent.tabId;
  // A stop ends the call at once; whatever it was waiting on is abandoned.
  // The user sees captures without the model's coordinate aids.
  const clean = (o) => { if (o?.image && cleanOf.has(o.image)) { o.preview = cleanOf.get(o.image); cleanOf.delete(o.image); } return o; };
  let r;
  const tr = agent.trace && guarded ? (tracing = []) : null;
  try {
    if (guarded) lookedFirst(name, a);
    placesGate(name, a);
    if (guarded) await approveCrossSite(name, a);
    const work = run(name, a, hooks);
    working.add(work);
    work.catch(() => {}).finally(() => working.delete(work));
    r = await Promise.race([work, whenStopped(callSignal())]);
    // An explicit view:"none"/"compact" asked for no image.
    if (AUTO_SHOT_TOOLS.has(name) && a.view !== 'none' && a.view !== 'compact') await surfaceShot(r, resultTab(a, tabBefore));
    if (guarded) await eyesShot(name, a, r, agent.lockedTabId ?? resultTab(a, tabBefore));
    r = clean(r);
    for (const k of ['text', 'label']) if (r?.[k]) r[k] = scrub(name === 'run_js' ? noCodes(r[k]) : r[k]);
    if (guarded) callGuard.endCall(name, a, true, typeof r?.text === 'string' ? r.text : null);
    if (tr) r.metrics = { ...(r.metrics || {}), trace: traceText(tr, performance.now() - since) };
  } catch (e) {
    if (guarded) callGuard.endCall(name, a, e?.code === 'DIALOG_OPEN');
    if (guarded) await screenAfterMiss(e, a, hooks.view, tabBefore);
    if (name === 'run_js' && e instanceof Error) { const said = noCodes(e.message); if (said !== e.message) e = Object.assign(new Error(said), { code: e.code }); }
    if (e instanceof Error && guarded && e.name !== 'AbortError') {
      const said = Object.assign(new Error(e.message), { imageText: e.imageText });
      await hideSecrets(name, a, said, tabBefore).catch(() => { said.message = 'It failed, and its message may hold a secret, so it isn\'t shown.'; });
      if (said.message !== e.message || said.imageText !== e.imageText) e = Object.assign(new Error(said.message), e, { code: e.code }, e.imageText ? { imageText: said.imageText } : {});
    }
    if (e instanceof Error && scrub(e.message) !== e.message) e = Object.assign(new Error(scrub(e.message)), e, { code: e.code }, e.imageText ? { imageText: scrub(e.imageText) } : {});
    if (tr && e && typeof e === 'object') e.metrics = { ...(e.metrics || {}), trace: traceText(tr, performance.now() - since) };
    throw clean(e);
  } finally {
    if (guarded && !name.startsWith('gdocs_') && mutates(name, a) && name !== 'bookmarks' && callKind(name, a) !== 'look' && await onDocument(a.tab_id != null ? +a.tab_id : tabBefore)) agent.editSeq = (agent.editSeq || 0) + 1;
    if (tr && tracing === tr) tracing = null;
  }
  if (guarded && endsPan(name, a)) pans.clear(a.tab_id != null ? +a.tab_id : agent.tabId);
  // Dialogs the page raised along the way, and downloads it started.
  const said = takeNotes() + downloadsStartedSince(since);
  if (said) r.text = (r.text || '') + said;
  if (guarded) {
    if (r) await hideSecrets(name, a, r, tabBefore);
    r = await withheldIfBlocked(name, a, r, tabBefore);
    // Page text that addresses AI agents gets one line saying it isn't the user.
    const warn = injectionNote(name, r?.text);
    if (warn) r.text += warn;
    // (A background tab's digest was noted as its own page's.)
    if (!(name === 'tab_open' && a.active === false)) await noteRead(name, a, r).catch(() => {});
  }
  return r;
}

// An action that ended on a blocked site (a link, a redirect, a new tab) shows
// nothing of it. Tools that touch no page are left as they are.
const NO_PAGE = new Set(['checklist', 'output_file', 'read_context', 'request_help', 'ask_user', 'ask_secret', 'tabs_list', 'downloads', 'history_search', 'bookmarks', 'consult', 'tab_close', 'tab_group']);
// The tab a call's result is about: the one it moved to, the one it named, or the current one.
const resultTab = (a, tabBefore) => (agent.tabId !== tabBefore ? agent.tabId : a?.tab_id != null ? +a.tab_id : agent.tabId);
// The Blocked rule a tab's page falls under, or null.
async function blockedRule(id) {
  if (id == null || !agent.siteRules?.some((x) => x.rule === 'blocked')) return null;
  const rule = siteRuleFor(agent.siteRules, (await chrome.tabs.get(id).catch(() => null))?.url);
  return rule?.rule === 'blocked' ? rule : null;
}
async function withheldIfBlocked(name, a, r, tabBefore) {
  if (NO_PAGE.has(name) || !r || !agent.siteRules?.some((x) => x.rule === 'blocked')) return r;
  const rule = await blockedRule(resultTab(a, tabBefore));
  if (!rule) return r;
  return { text: `${firstLine(r.label || 'Done')}\nThe tab is now on ${rule.host}: its content is withheld. ${blockedText(rule.host)}`, label: `Withheld ${rule.host}` };
}

// A call that aimed at something the page no longer has (a stale ref, a label
// nothing carries, a batch that stopped part-way) used to end by telling the
// model to read the page: one more round before it could act, and often two,
// because it tried the label first and that failed the same way. The error now
// carries what is on screen, as a scroll result does, and drops that advice.
const MISSED_TARGET = /is stale or unknown|Read the page for the exact label|is no longer shown on the page|not on the page right now|^Batch stopped at step \d/;
const READ_ADVICE = / Use target \(its label\) or read_page again\.| Read the page for the exact label\.| read_page again, or aim with target \(the field's label\)\.|\nRead the page before redoing anything\./g;
async function screenAfterMiss(e, a, view = null, tabBefore = agent.tabId) {
  if (!e || typeof e.message !== 'string' || !MISSED_TARGET.test(e.message)) return;
  // An earlier step of a batch may have ended on a Blocked site: nothing of it goes with the error.
  const rule = await blockedRule(agent.lockedTabId ?? resultTab(a, tabBefore));
  if (rule) {
    e.message = `${firstLine(e.message)}\nThe tab is now on ${rule.host}: its content is withheld. ${blockedText(rule.host)}`;
    delete e.image; delete e.imageText;
    return;
  }
  if (e.image || halted()) return;
  try {
    const id = agent.lockedTabId ?? resultTab(a, tabBefore);
    if (id == null || dialogs.has(id)) return;
    const snap = await cs(id, 'snapshot', { mode: 'all', viewportOnly: true, maxChars: 5000 });
    if (!snap) return;
    e.message = `${e.message.replace(READ_ADVICE, '')}\n\nOn screen now:\n${await deltaSnapshot(id, 'viewport', snap, view ? { ordinal: view.ordinal, floor: view.floor } : {})}`;
  } catch {}
}

// An action that brought a canvas or large SVG into view (a visual task
// opened) gets one capture of it attached, so the model doesn't spend a
// read_page and a screenshot round to see it. Once per surface and heading;
// never when the result already has an image or the model can't see.
const AUTO_SHOT_TOOLS = new Set(['click', 'type', 'key', 'batch', 'navigate', 'tab_switch', 'select_option']);
const SURFACE_LINE = /\] (?:canvas|svg)\b/;
// Share of the viewport under which the surface is shown alone, at its own size.
const SURFACE_CROP_BELOW = 0.5;
const autoShots = new Set();
async function surfaceShot(r, id) {
  if (!agent.vision || !r || r.image || !SURFACE_LINE.test(r.text || '') || halted()) return;
  if (id == null || dialogs.has(id) || await blockedRule(id)) return;
  try {
    const s = await cs(id, 'surfaceAppeared');
    if (!s || autoShots.has(`${id} ${s.key}`)) return;
    autoShots.add(`${id} ${s.key}`);
    if (autoShots.size > 50) autoShots.delete(autoShots.values().next().value);
    // A surface that is a small part of the viewport is captured on its own. Shown
    // the whole viewport with the canvas somewhere in it, every logged model's next
    // call was a crop of the canvas (one more round per visual task); the controls
    // around it are in the snapshot above with their refs.
    const part = s.rect && s.viewport && s.rect.w * s.rect.h < SURFACE_CROP_BELOW * s.viewport.w * s.viewport.h;
    const shot = await captureView(id, part ? { detail: 'normal', labels: false, crop: s.rect } : { detail: 'normal', labels: true });
    const over = Array.isArray(s.overlays) && s.overlays.length
      ? `\nInteractive controls sit over this surface (${s.overlays.slice(0, 12).join(', ')}${(s.overlayCount || s.overlays.length) > 12 ? `, … +${(s.overlayCount || s.overlays.length) - 12} more` : ''}) — click those by ref/target, not coordinates.`
      : '';
    const expert = agent.consult?.vision
      ? '\nIf this needs consult, call consult(last_view:true) immediately without analyzing or transcribing the image first — the expert sees it directly.'
      : '';
    r.text = `${r.text || ''}\n\nA drawing surface came into view (${s.desc}); a capture of it is attached:\n${shot.text}${over}${expert}`;
    r.image = shot.image; r.imageText = shot.imageText;
    r.metrics = { ...(r.metrics || {}), view_id: r.metrics?.view_id ?? shot.view_id, auto_view_id: shot.view_id, capture_ms: shot.metrics?.capture_ms, encode_ms: shot.metrics?.encode_ms };
  } catch {}
}

// Working by eye on a drawing (a block editor, a board, a map): the model aims at
// the latest picture, and a click on a control beside the drawing (a palette's
// category, a colour, a closed menu) changes what it aims at without giving one. In
// one logged run 29 of 219 calls were screenshots taken for just that, and 7 more
// aimed at the old picture and were refused. So while it works that way, such a
// call brings the new picture with it.
// left: how many more calls that stays so without another look or aimed input.
const EYES = { calls: 4 };
const eyes = { tab: null, left: 0 };
const aimsByEye = (name, a) => name === 'click_points' || name === 'drag_paths'
  || (name === 'batch' ? Array.isArray(a.actions) && a.actions.some((s) => s && (s.start_x != null || s.x != null)) : name === 'drag' || name === 'click' ? a.x != null || a.to_x != null : false)
  || (name === 'screenshot' && a.ref == null && a.target == null && a.selector == null && a.scope !== 'full_page' && !a.save_as);
// What the last step opened is acted on by ref: no picture needed yet.
const OPENED = /\] (?:listbox|menu|dialog|alertdialog|textbox|combobox|searchbox)\b/;
async function eyesShot(name, a, r, id) {
  if (!r || id == null) return;
  if (aimsByEye(name, a)) { eyes.tab = id; eyes.left = EYES.calls; }
  else if (eyes.tab === id && eyes.left > 0) eyes.left--;
  else return;
  if (!agent.vision || r.image || !AUTO_SHOT_TOOLS.has(name) || a.view === 'none' || a.view === 'compact' || halted() || dialogs.has(id)) return;
  const text = String(r.text || ''), last = text.split(/\n(?=\d+\. )/).pop();
  if (OPENED.test(last.split(/\nNew on screen:\n/)[1] || '') || BATCH_BREAK.test(text) || await blockedRule(id)) return;
  try {
    if (!await cs(id, 'surfaceStill')) return;
    const shot = await captureView(id, { detail: 'normal', labels: true });
    r.text = `${text}\n\nFresh view:\n${shot.text}`;
    r.image = shot.image; r.imageText = shot.imageText;
    r.metrics = { ...(r.metrics || {}), view_id: shot.view_id, auto_view_id: shot.view_id, capture_ms: shot.metrics?.capture_ms, encode_ms: shot.metrics?.encode_ms };
  } catch {}
}

// ── Reading across a page's cross-origin frames ──
// The page's text for expect.text_landed, with the text of its frames.
async function expectText(tabId) {
  const top = await cs(tabId, 'expectText');
  if (top == null || !FR.any(tabId)) return top;
  const parts = await Promise.all(FR.live(tabId).map((f) => cs(f, 'expectText').catch(() => '')));
  return [top, ...parts.filter((t) => typeof t === 'string' && t)].join('\n');
}
const NO_FIND = /^No (?:matches|exact match) for |^Occurrence \d+ out of range/;
// find, with the matches inside frames after the page's own (their refs name the frame).
async function findWithFrames(tabId, top, q) {
  const hit = (s) => typeof s === 'string' && s && !NO_FIND.test(s);
  if (q.occurrence != null || q.reveal) {
    // One match was asked for: the page's, else the first frame's that has one.
    if (hit(top)) return top;
    for (const f of FR.live(tabId)) {
      const s = await cs(f, 'find', q).catch(() => null);
      if (!hit(s)) continue;
      // Scrolled into view inside the frame: bring that part of the frame into the window too.
      if (q.reveal) await FR.rectToTop(f, { x: f.w / 2 - 1, y: f.h / 2 - 1, w: 2, h: 2 }).catch(() => {});
      return s;
    }
    return top;
  }
  const frames = FR.live(tabId);
  const got = await Promise.all(frames.map((f) => cs(f, 'find', q).catch(() => null)));
  const exact = got.filter(hit);
  if (exact.length) return [hit(top) ? top : null, ...exact].filter(Boolean).join('\n');
  // Nothing exact anywhere: the page's closest, or a frame's when the page has none.
  if (/^No matches for /.test(top || '')) return got.find((s) => typeof s === 'string' && /^No exact match for /.test(s)) || top;
  return top;
}
// get_text: a query's hits inside frames, or (when the page's own text ended in
// this slice) the frames' text after it, as far as the size allows.
async function textWithFrames(tabId, top, o) {
  const frames = FR.live(tabId);
  const body = (s) => (typeof s === 'string' && s.includes('\n\n') ? s.slice(s.indexOf('\n\n') + 2) : '');
  const name = (f) => `frame ${f.prefix} (${clip(f.title || '(untitled)', 60)} — ${clip(f.url || '', 100)})`;
  if (o.query) {
    const got = await Promise.all(frames.map((f) => cs(f, 'text', { ...o, offset: 0, maxChars: Math.min(o.maxChars, 4000) }).catch(() => null)));
    const parts = frames.map((f, i) => [f, body(got[i])]).filter(([, b]) => /^\d+ matching line/.test(b)).map(([f, b]) => `In ${name(f)}:\n${b}`);
    if (!parts.length) return top;
    const none = /^No line(?:s mention| contains every query term)/.test(body(top));
    return `${none ? firstLine(top) : top}\n\n${parts.join('\n\n')}`;
  }
  if (/\n… \(\d+ more chars; pass offset:\d+|^\(offset \d+ is past end/m.test(top)) return top;
  let left = o.maxChars - body(top).length;
  const out = [top];
  for (const f of frames) {
    if (left < 400) { out.push(`(more embedded frames not shown for length; get_text with query searches them too)`); break; }
    const b = body(await cs(f, 'text', { maxChars: left }).catch(() => null)).trim();
    if (!b) continue;
    out.push(`--- ${name(f)} ---\n${b.replace(/\n… \((\d+) more chars; pass offset:[^)]*\)$/, '\n… ($1 more chars in this frame; get_text with query searches it)')}`);
    left -= b.length;
  }
  return out.join('\n\n');
}
// wait for text: present when the page or any frame shows it, gone when none does.
// A wait whose page changes to another document part-way (a form that
// submits, a redirect) goes on in the new document for the time left.
// call(leftMs) → the page's answer, or null when its document went.
// → { value (null if time ran out between documents), note }.
async function acrossDocs(id, cap, call) {
  const end = performance.now() + cap;
  let changed = false;
  for (;;) {
    const v = await call(Math.max(100, Math.round(end - performance.now())));
    if (v != null) return { value: v, note: changed ? '\n(The page changed to another document while waiting; this is the new one.)' : '' };
    changed = true;
    if (end - performance.now() < 150) return { value: null, note: '' };
    await waitNav(id, Math.max(100, end - performance.now()));
    await sleep(50);
  }
}
async function waitWithFrames(tabId, q, again = true) {
  const t0 = performance.now();
  const frames = FR.live(tabId);
  let died = false;
  const calls = [cs(tabId, 'waitFor', q), ...frames.map((f) => cs(f, 'waitFor', q).then((s) => { if (s == null) died = true; return s; }, () => { died = true; return null; }))];
  if (q.gone) {
    const res = await Promise.all(calls);
    return res.find((s) => /^Timed out/.test(s || '')) || res.find((s) => / is gone$/.test(s || '')) || res[0];
  }
  const found = await new Promise((resolve) => {
    let left = calls.length;
    for (const c of calls) c.then((s) => { if (/^Found /.test(s || '')) resolve(s); else if (!--left) resolve(null); }, () => { if (!--left) resolve(null); });
  });
  if (found) return found;
  // A frame went to a new document meanwhile: look once more, in what is there now.
  const rest = (+q.timeout || 5000) - (performance.now() - t0);
  if (again && died && rest > 200) {
    await cs(tabId, 'snapshot', { viewportOnly: true, maxChars: 2000 }).catch(() => {});
    return waitWithFrames(tabId, { ...q, timeout: rest }, false);
  }
  return calls[0];
}

async function prepareExpect(id, name, a, hooks) {
  if (a.expect == null) return null;
  const spec = validateExpect(a.expect, name, { batch: !!hooks._inBatch });
  const beforeText = spec.text_landed != null ? await expectText(id).catch(() => null) : null;
  const beforeDialog = !!pendingDialog(id);
  return { spec, beforeText, beforeDialog, at: performance.now() };
}

async function finishExpect(id, prep, pixelChanged = null) {
  if (!prep) return '';
  const afterText = prep.spec.text_landed != null ? await expectText(id).catch(() => null) : null;
  const afterDialog = dialogSince(id, prep.at);
  const ev = evaluateExpect(prep.spec, {
    beforeText: prep.beforeText, afterText,
    beforeDialog: prep.beforeDialog, afterDialog,
    pixelChanged,
  });
  return formatExpectReport(ev);
}

// A click or a redirect can fetch from a site the address didn't show: a file
// that came from a Blocked one is stopped, or removed when it is already here.
async function gateDownload(d) {
  try { for (const url of [d.url, d.finalUrl]) urlGate(url); } catch (e) {
    await chrome.downloads.cancel(d.id).catch(() => {});
    await chrome.downloads.removeFile(d.id).catch(() => {});
    throw e;
  }
}
async function waitForDownload(downloadId, timeoutMs = 30000) {
  const deadline = performance.now() + Math.max(1000, Math.min(+timeoutMs || 30000, 120000));
  while (performance.now() < deadline) {
    if (halted()) throw stoppedError();
    const [d] = await chrome.downloads.search({ id: downloadId });
    if (d && d.state !== 'in_progress') return d;
    await sleep(200);
  }
  const [d] = await chrome.downloads.search({ id: downloadId });
  return d || null;
}

function validateDownloadFilename(raw) {
  if (raw == null || raw === '') return undefined;
  const s = String(raw).trim().replace(/\\/g, '/');
  if (!s) return undefined;
  if (s.startsWith('/') || /^[A-Za-z]:/.test(s) || s.split('/').some((seg) => seg === '..' || seg === '.')) {
    throw new Error('download filename must be a safe relative path without leading "/" or "..". Nothing was downloaded.');
  }
  return s;
}

// Live YouTube tab transcript helper: reads the current player response from
// MAIN world (surviving YouTube SPA navigation) and fetches the best caption track.
async function readYouTubeTab(id, tab, opts) {
  if (opts.selector || !youtubeVideoId(tab?.url)) return null;
  let playerData = null;
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: id },
      world: 'MAIN',
      func: () => {
        try { const p = document.getElementById('movie_player')?.getPlayerResponse?.(); if (p?.videoDetails) return p; } catch {}
        try { const app = document.querySelector('ytd-app'); if (app?.data?.playerResponse?.videoDetails) return app.data.playerResponse; } catch {}
        return window.ytInitialPlayerResponse || null;
      },
    });
    playerData = res?.result || null;
  } catch {}
  let yt = await fetchYouTubeTranscript(tab.url, { playerData, signal: callSignal(), credentials: 'include' }).catch(() => null);
  if (!yt) return null;
  // Listed captions whose address answered nothing: read the video's own
  // transcript panel in the tab (opened, read and closed again; youtube.js).
  if (!yt.hasCaptions && yt.captionsListed) {
    const got = await within(chrome.scripting.executeScript({ target: { tabId: id }, world: 'MAIN', func: readTranscriptPanel, args: [8000] }), 12000).catch(() => null);
    const segs = got?.[0]?.result?.segs;
    if (Array.isArray(segs) && segs.length) yt = (await fetchYouTubeTranscript(tab.url, { playerData, cues: segs, signal: callSignal() }).catch(() => null)) || yt;
  }
  // No transcript: the page text is read as for any page, after a line that says why.
  if (!yt.hasCaptions) {
    const kind = yt.track ? `${yt.track.name || yt.track.languageCode || 'captions'}${yt.track.kind === 'asr' ? ', auto-generated' : ''}` : '';
    return { note: yt.captionsListed ? `(YouTube: this video has captions (${kind}), but they could not be fetched. The page text follows.)\n\n` : '(YouTube: this video has no captions. The page text follows.)\n\n' };
  }
  const text = pageBody({ lines: yt.lines, links: 'none' }, { query: opts.query, any: opts.any, offset: opts.offset }, opts.maxChars, true);
  const label = yt.hasCaptions ? `Read YouTube transcript${yt.title ? ` “${clip(yt.title, 28)}”` : ''}` : `Read YouTube video${yt.title ? ` “${clip(yt.title, 28)}”` : ''}`;
  return { text, label };
}

// get_text urls: the panel reads the pages itself (reader.js), so no tab is
// opened, focused or changed. Single-tab mode allows it for the reason it
// allows navigate to any URL: the agent may read the web, just not the user's
// other tabs. The open page only says where its link refs and relative links
// lead, and is read through its tab when it is itself one of the URLs.
async function readBackground(a) {
  const id = agent.lockedTabId ?? (a.tab_id != null ? +a.tab_id : agent.tabId);
  let tab = id != null ? await chrome.tabs.get(id).catch(() => null) : null;
  // A blocked open page lends nothing: not its links, not its text.
  if (siteRuleFor(agent.siteRules, tab?.url)?.rule === 'blocked') tab = null;
  // Cookies go only to sites open in this window or opened by this run, and to the
  // chosen search engine's results; any other page is read signed out.
  const known = new Set(runSites);
  const open = await Promise.resolve().then(() => chrome.tabs.query(agent.windowId != null ? { windowId: agent.windowId } : {})).catch(() => null);
  for (const t of Array.isArray(open) ? open : []) {
    try { known.add(siteOf(new URL(t.url).hostname)); } catch {}
  }
  return readUrls(a, {
    signal: callSignal(), base: tab?.url, single: agent.lockedTabId != null,
    credentials: (url) => credentialsFor(url, known, agent.search || 'google'),
    allow: (url) => { const r = siteRuleFor(agent.siteRules, url); return r?.rule === 'blocked' ? blockedText(r.host) : null; },
    // A frame's link refs (f2e7) are asked of that frame.
    refs: async (list) => {
      if (!tab) return null;
      const out = list.map(() => null), by = new Map();
      list.forEach((r, i) => { const pre = refPrefix(r) || ''; by.set(pre, [...(by.get(pre) || []), i]); });
      await Promise.all([...by].map(async ([pre, idx]) => {
        let at = id;
        if (pre) { try { at = FR.handle(id, pre); } catch { return; } }
        const got = await cs(at, 'hrefs', idx.map((i) => list[i])).catch((e) => { if (!pre) throw e; return null; });
        idx.forEach((i, k) => { out[i] = got?.[k] ?? null; });
      }));
      return out;
    },
    // A PDF tab is read from its file, as get_text on the tab does (its viewer has no text).
    tab: /^https?:/i.test(tab?.url || '') ? { url: tab.url, read: async () => {
      const opts = { maxChars: a.max_chars || 15000, offset: a.offset || 0, selector: a.selector, query: a.query, any: !!a.any };
      const pdf = await pdfTabOf(id);
      if (pdf) return pdfGetText(pdf, opts, callSignal());
      const yt = await readYouTubeTab(id, tab, opts);
      if (yt?.text != null) return yt.text;
      const s = await cs(id, 'text', opts);
      return s == null ? s : (yt?.note || '') + s;
    } } : null,
    // Firefox grants site access per site; without it the request just fails.
    denied: async (url) => FIREFOX && !(await chrome.permissions.contains({ origins: [`${new URL(url).origin}/*`] })),
  });
}

let opens = 0;
// A tab just created for `url` that still shows the blank page it was born with.
export const unstarted = (tab, url) => /^about:blank\b/.test(tab?.url || '') && !/^about:blank\b/.test(url || '');
async function run(name, a, hooks = {}) {
  const t0 = performance.now();
  if (DISABLED_TOOLS.has(name)) {
    throw new Error(`"${name}" is currently disabled.`);
  }
  if (agent.lockedTabId != null && BROWSER_ONLY_TOOLS.has(name)) {
    throw new Error(`"${name}" is unavailable in single-tab mode. Work only within the locked tab.`);
  }
  if (name === 'run_js' && agent.runJs === false) {
    throw new Error('run_js is off for this run (turned off in Settings › Browsing, or the user said not to read or run code). Use the other tools (get_text, find, table, click, type).');
  }
  // resolveTab reads it to apply the user's Site rules (a read or an action?).
  if (a && typeof a === 'object') a[TOOL] = name;
  // Any non-read tool other than key / gdocs_format moves selection away from select-all.
  if (agent.gdocsSelectAllTab != null && name !== 'key' && name !== 'gdocs_format' && !isReadOnlyCall(name, a)) {
    agent.gdocsSelectAllTab = null;
  }
  switch (name) {
    case 'tabs_list': {
      const tabs = await chrome.tabs.query({});
      const byWin = new Map();
      for (const t of tabs) (byWin.get(t.windowId) || byWin.set(t.windowId, []).get(t.windowId)).push(t);
      const out = [];
      for (const [w, list] of byWin) {
        out.push(`Window ${w}${w === agent.windowId ? ' (this window)' : ''}:`);
        for (const t of list) out.push('  ' + fmtTab(t, agent.tabId));
      }
      return { text: out.join('\n'), label: `Found ${tabs.length} tabs` };
    }

    case 'tab_open': {
      const url = toUrl(a.url);
      webGate(url);
      if (askMode() === 'all' && checkoutUrl(url)) await askUser(url, `Open the checkout page ${clip(url, 80)}`, 'The user denied opening that checkout page, so no tab was opened.');
      noteSite(url);
      // Opens can run at the same time; the one started last becomes current.
      const seq = ++opens;
      const tab = await chrome.tabs.create({ url, active: a.active !== false, windowId: agent.windowId ?? undefined });
      const wait = loaded(tab.id);
      const fresh = await chrome.tabs.get(tab.id);
      // Firefox hands back a new tab as "complete" at about:blank before its page has
      // begun to load: that is not the page, and it cannot be read.
      if (fresh.status === 'complete' && !unstarted(fresh, url)) wait.cancel();
      await wait;
      // A URL that downloads a file (an export link) turns into a download and its tab
      // closes: say so, rather than "Invalid call to tabs.get(). Tab not found" (twice in one run).
      const t = await chrome.tabs.get(tab.id).catch(() => null);
      if (!t) throw new Error(`${clip(url, 100)} closed its tab as it opened: it is most likely a file download, not a page. Use the download tool for files; nothing is left open.`);
      const active = a.active !== false && seq === opens;
      if (active) { agent.tabId = tab.id; agent.shown = tab.id; }
      return {
        text: `Opened tab [${tab.id}] ${t.title || ''} — ${t.url || url}${active ? ' (now current)' : ''}` + (active ? await quickSnapshot(tab.id, 10000, hooks.view) : await tabDigest(tab.id, t.url || url)),
        label: searchedOn(t.url || url) ? `Searched ${searchedOn(t.url || url)}` : `Opened ${hostOf(t.url || url)}`,
      };
    }

    case 'tab_switch': {
      let id = a.tab_id != null ? +a.tab_id : null;
      if (id == null) {
        const q = String(a.query || '').trim().toLowerCase();
        if (!q) throw new Error('tab_switch needs tab_id or query (a title or URL substring).');
        const tabs = await chrome.tabs.query({});
        const matches = tabs.filter((t) => (t.title || '').toLowerCase().includes(q) || (t.url || '').toLowerCase().includes(q));
        if (!matches.length) throw new Error(`No open tab matched "${a.query}". Call tabs_list to see open tabs.`);
        if (matches.length > 1) {
          throw new Error(`Multiple open tabs matched "${a.query}":\n${matches.slice(0, 10).map((t) => '  ' + fmtTab(t, agent.tabId)).join('\n')}\nSpecify tab_id or a more specific query.`);
        }
        id = matches[0].id;
      }
      if (agent.siteRules?.length) {
        const r = siteRuleFor(agent.siteRules, (await chrome.tabs.get(id).catch(() => null))?.url);
        if (r?.rule === 'blocked') throw new Error(blockedText(r.host));
      }
      const t = await chrome.tabs.update(id, { active: true });
      await chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
      agent.tabId = id;
      agent.shown = id;
      // The tab's content too, so the model can act without a read_page round.
      return { text: `Current tab is now [${id}] ${t.title} — ${t.url}` + (await quickSnapshot(id, 10000, hooks.view)), label: `Switched to “${clip(t.title, 32)}”` };
    }

    case 'tab_close': {
      const ids = (a.tab_ids || []).map(Number);
      await chrome.tabs.remove(ids);
      if (ids.includes(agent.tabId)) {
        agent.tabId = null;
        await resolveTab();
      }
      return { text: `Closed ${ids.length} tab(s). Current tab: ${agent.tabId}`, label: `Closed ${ids.length} tab${ids.length === 1 ? '' : 's'}` };
    }

    case 'tab_group': {
      if (!chrome.tabs.group) throw new Error('Tab groups are not supported in this browser.');
      const ids = (a.tab_ids || []).map(Number);
      if (a.ungroup) { await chrome.tabs.ungroup(ids); return { text: `Ungrouped ${ids.length} tabs`, label: `Ungrouped ${ids.length} tabs` }; }
      const gid = await chrome.tabs.group({ tabIds: ids });
      const upd = {};
      if (a.title) upd.title = a.title;
      if (a.color) upd.color = a.color;
      if (a.collapsed != null) upd.collapsed = !!a.collapsed;
      if (Object.keys(upd).length && chrome.tabGroups) await chrome.tabGroups.update(gid, upd);
      return { text: `Group ${gid} with ${ids.length} tabs`, label: `Grouped ${ids.length} tabs${a.title ? ` as “${a.title}”` : ''}` };
    }

    case 'navigate': {
      const id = await resolveTab(a);
      const word = String(a.url).toLowerCase().trim();
      const special = word === 'back' || word === 'forward' || word === 'reload';
      if (!special) {
        const url = toUrl(a.url);
        webGate(url);
        if (askMode() === 'all' && checkoutUrl(url)) await askUser(url, `Go to the checkout page ${clip(url, 80)}`, 'The user denied going to that checkout page, so the tab stayed where it was.');
        noteSite(url);
      }
      const wait = loaded(id, special && word !== 'reload' ? 2500 : 8000);
      if (word === 'back') await chrome.tabs.goBack(id).catch((e) => { wait.cancel(); throw e; });
      else if (word === 'forward') await chrome.tabs.goForward(id).catch((e) => { wait.cancel(); throw e; });
      else if (word === 'reload') await chrome.tabs.reload(id);
      else await chrome.tabs.update(id, { url: toUrl(a.url) });
      // A leave-page (beforeunload) dialog holds the old page: report it now, as
      // other actions do, instead of waiting out the load and saying "Now at" the old page.
      await raceDialog(id, wait).catch((e) => { wait.cancel(); throw e; });
      const t = await chrome.tabs.get(id);
      noteSite(t.url);
      return {
        text: `Now at ${t.title || ''} — ${t.url}` + (await quickSnapshot(id, 10000, hooks.view)),
        label: special ? `Went ${word}` : searchedOn(t.url) ? `Searched ${searchedOn(t.url)}` : `Went to ${hostOf(t.url)}`,
      };
    }

    case 'read_page': {
      const id = await resolveTab(a);
      const pdf = await pdfTabOf(id);
      if (pdf) return { text: await pdfView(pdf, { maxChars: a.max_chars || 10000 }, callSignal()), label: `Read PDF ${hostOf(pdf.url)}` };
      const s = await cs(id, 'snapshot', { mode: a.mode || 'all', viewportOnly: !!a.viewport_only, maxChars: a.max_chars, wait: true });
      const tab = await chrome.tabs.get(id);
      const kind = a.viewport_only ? 'viewport' : `page:${a.mode === 'interactive' ? 'interactive' : 'all'}`;
      // Its own trim position (reads run in parallel, and viewCtx may be another's by now).
      // A tool's own look is whole, and leaves what the model has been shown as it was.
      return { text: s == null ? 'Page is navigating; try again.' : hooks._internal ? s : await deltaSnapshot(id, kind, s, { ordinal: hooks.view?.ordinal, floor: hooks.view?.floor }), label: `Read ${hostOf(tab.url)}` };
    }

    case 'get_text': {
      if (a.urls) return readBackground(a);
      const id = await resolveTab(a);
      const pdf = await pdfTabOf(id);
      if (pdf) return { text: await pdfGetText(pdf, { maxChars: a.max_chars || 15000, offset: a.offset || 0, selector: a.selector, query: a.query, any: !!a.any }, callSignal()), label: `Read PDF ${hostOf(pdf.url)}` };
      const opts = { maxChars: a.max_chars || 15000, offset: a.offset || 0, selector: a.selector, query: a.query, any: !!a.any };
      const tab = await chrome.tabs.get(id);
      const yt = await readYouTubeTab(id, tab, opts);
      if (yt?.text != null) return yt;
      let s = await cs(id, 'text', opts);
      // The text of embedded cross-origin frames is part of the page a person reads.
      if (s != null && !a.selector && FR.any(id)) s = await textWithFrames(id, s, opts);
      return { text: s == null ? 'Page is navigating; try again.' : (yt?.note || '') + s, label: `Read text of ${hostOf(tab.url)}` };
    }

    case 'find': {
      const id = await resolveTab(a);
      const pdf = await pdfTabOf(id);
      if (pdf) {
        const lines = await pdfGetText(pdf, { query: a.query, maxChars: 6000 }, callSignal());
        return { text: `This tab is a PDF: it has no elements or refs to find. Lines of its text that mention "${a.query}":\n${lines.slice(lines.indexOf('\n\n') + 2)}\n(get_text reads the text; screenshot shows the page — click by x/y on it to use the viewer.)`, label: `Searched PDF for “${clip(a.query, 30)}”` };
      }
      const q = { query: a.query, occurrence: a.occurrence, reveal: !!a.reveal };
      let s = await cs(id, 'find', q);
      if (s == null) return { text: 'Page is navigating; nothing was searched. Try again once it has loaded.', label: 'Page navigating' };
      if (FR.any(id)) s = await findWithFrames(id, s, q);
      const n = /^No matches/.test(s) ? 0 : s.split('\n').length;
      return { text: s, label: `Found ${n} match${n === 1 ? '' : 'es'} for “${clip(a.query, 30)}”` };
    }

    case 'click': {
      const burst = validateBurstArgs(a), repeat = validateRepeatArgs(a);
      // A click with a view and no point: one run sent {space, view_id} alone five times,
      // getting "needs ref, target…" back each time without seeing that x and y were missing.
      if (!burst.points && a.x == null && a.y == null && !['ref', 'target', 'selector'].some((k) => a[k] != null && a[k] !== '')) {
        const given = ['space', 'view_id', 'modifiers', 'clicks'].filter((k) => a[k] != null).map((k) => `${k}:${JSON.stringify(a[k])}`);
        throw visualError('INVALID_ARGUMENT', `click has nothing to aim at${given.length ? ` (got only ${given.join(', ')})` : ''}: add x and y${a.view_id != null ? ` (pixels on view ${a.view_id})` : ''}, or a ref or target label. Nothing was clicked.`);
      }
      const id = await resolveTab(a);
      if (burst.points) return clickBurst(id, a, burst, t0);
      const hasShiftMod = Array.isArray(a.modifiers)
        ? a.modifiers.some((m) => /^shift$/i.test(String(m).trim()))
        : /\bshift\b/i.test(String(a.modifiers || ''));
      if ((a.x != null || a.y != null) && hasShiftMod) {
        const tab = await chrome.tabs.get(id).catch(() => null);
        if (packsForUrl(tab?.url).some((p) => p.id === 'gdocs')) {
          throw visualError('UNSUPPORTED_DOCS_CANVAS_CLICK', 'Shift+clicking coordinates on the Google Docs canvas is unsupported and causes stale-view loops. Use gdocs_select for text ranges or gdocs_table (merge/format/set) for table cells; no input was sent.');
        }
      }
      const exp = await prepareExpect(id, 'click', a, hooks);
      if (agent.trusted) await ready(id);
      const prepared = hooks._measured
        ? { a, options: validateViewArgs(a), meta: hooks._measured.meta, view: hooks._measured.view, baseline: hooks._measured.baseline, kept: '' }
        : await prepareCoordinates(id, a);
      a = prepared.a;
      // The page itself, or the cross-origin frame the ref or label is in.
      const at = await FR.place(id, a);
      await approveRisk(at, a);
      if (repeat > 1) return repeatedClick(id, a, repeat, prepared, t0, at);
      let text, surface = false, settleMs = 0, clickedCoord = null, missed = false;
      const singleTab = agent.lockedTabId != null;
      const addDocsLabelHint = async (err) => {
        if (a.target && a.x == null && a.y == null && /Nothing visible is labeled/i.test(err?.message || '')) {
          const clickTab = await chrome.tabs.get(id).catch(() => null);
          if (packsForUrl(clickTab?.url).some((p) => p.id === 'gdocs')) {
            err.message += ' (Google Docs renders document text and table cells on a canvas, not as DOM labels — use gdocs_select or gdocs_table to target document text/cells.)';
          }
        }
        throw err;
      };
      if (agent.trusted) {
        // arm: the page notes where the press lands, and the report says so if it is not here.
        const aim = () => cs(at, 'point', { ...a, singleTab, arm: true }).catch(addDocsLabelHint);
        let p = await aim();
        if (!p) throw new Error('Page is navigating; try again.');
        if (p.popup) {
          // An open list or menu sits on the target: close it rather than click through it.
          await cdpKeys(id, 'Escape');
          await cs(at, 'quiet', 60, 400);
          p = await aim();
          if (!p) throw new Error('Page is navigating; try again.');
          if (p.popup) throw new Error(`${p.desc}: an open list or menu (${p.popup}) covers it and Escape did not close it. ${p.way ? `Nothing was clicked.${p.way}` : 'Pick an option in it or close it first.'}`);
          p.desc += ' (closed an open list that covered it)';
        }
        // Under a dialog or an overlay a real click cannot get through: one that is
        // closing gets a moment to go; one that stays is named with its way out,
        // and nothing is clicked through it (force:true says to do so anyway).
        if (p.block) {
          if (await cs(at, 'uncover', { ...a, singleTab })) p = await aim();
          if (!p) throw new Error('Page is navigating; try again.');
          if (p.block) throw new Error(p.block);
        }
        surface = p.surface;
        if (p.coordinate) clickedCoord = { x: p.x, y: p.y };
        // In a frame, trusted input still goes to the window: the point there, and
        // the mouse seen to arrive at it before anything is pressed.
        if (!p.covered) p = await FR.toTop(at, p);
        if (!p.covered && !(await FR.lands(at, p))) Object.assign(p, { covered: true, cover: 'the browser\'s mouse did not reach that point of the frame' });
        // A right-click or a press-and-hold is made in the page: a real right-click
        // the page does not handle opens the browser's menu, out of reach and in the way.
        if (p.covered || a.button === 'right' || a.hold) {
          // Every spot of the element is under something else (a banner, an overlay):
          // a real click would land on that, so send the click to the element itself.
          const r = await cs(at, 'click', { ...a, singleTab, report: true, settle_ms: prepared.options.settle_ms });
          text = r && typeof r === 'object' ? r.text : r ?? 'Clicked (page navigated)';
          if (p.cover) text = text.replace(/^[^\n]*/, (l) => `${l} — ${p.cover}, so the click was sent to the element itself (untrusted)`);
          if (r && typeof r === 'object') { settleMs = r.settleMs; if (r.coordinate) clickedCoord = { x: r.x, y: r.y }; }
        } else {
          await cdpClick(id, p.x, p.y, Math.max(1, Math.min(3, +a.clicks || (a.double ? 2 : 1))), mouseMods(a.modifiers));
          let diff = '';
          if (surface) {
            settleMs = await after(cs(at, 'paintSettle', prepared.options.settle_ms, true)) || 0;
            const rawDiff = await after(cs(at, 'changes', true));
            if (typeof rawDiff === 'string') diff = rawDiff;
          } else {
            const q0 = performance.now();
            diff = await settleAfter(at, t0);
            settleMs = Math.round(performance.now() - q0);
          }
          // The press went to another element (the page shifted, or something came up under the mouse).
          missed = diff.startsWith(MISSED);
          text = (missed ? `Click missed: aimed at ${p.desc}` : `Clicked ${p.desc}`) + diff;
        }
      } else {
        await FR.watch(at);
        const r = await cs(at, 'click', { ...a, singleTab, report: true, settle_ms: prepared.options.settle_ms }).catch(addDocsLabelHint);
        text = r && typeof r === 'object' ? r.text : r ?? 'Clicked (page navigated)';
        if (r && typeof r === 'object') { surface = r.surface; settleMs = r.settleMs; if (r.coordinate) clickedCoord = { x: r.x, y: r.y }; }
      }
      // A Submit/Next that hasn't shown the next step's heading yet: watch a little longer.
      if (!surface && !clickedCoord && !missed && SUBMITS.test(firstLine(text))) text += await nextStep(at, t0, text, stepWatch(firstLine(text)));
      if (clickedCoord && prepared.meta) noteClick(id, prepared.meta.url, prepared.meta.scroll, [clickedCoord]);
      const state = { tabId: id };
      text = await afterAction(id, t0, text, state);
      // A failure, so a batch stops here; what the stray click did is in the message.
      if (missed) throw new Error(`${text}\nSee what that did before clicking again.`);
      const finalId = state.tabId || id;
      const out = await finishView(finalId, a, { spatial: prepared.options.space === 'image' || !!clickedCoord || surface, surface, surfaceCrop: at === id, baseline: prepared.baseline, regions: clickedCoord ? [clickedCoord] : null, settleMs });
      const expNote = await finishExpect(finalId, exp, out.pixel?.changed ?? null);
      const bv = basisView(prepared);
      return { text: text + (hooks._measured ? '' : inputBasis(prepared)) + out.text + expNote + await selectionNote(finalId), image: out.image, imageText: out.imageText,
        metrics: { ...out.metrics, input_view_id: bv?.view_id ?? null, input_scale: bv?.scale || null },
        label: firstLine(text).replace(/ \((row: |warning|\d+ matches|no exact match|closed an open).*$/, '') };
    }

    case 'batch': {
      const plan = planBatch(a, normalize);
      const id = await resolveTab(a);
      // Refs that aren't on the page yet came from a guess about what an
      // earlier step will reveal: refuse before anything runs.
      const refs = batchRefs(plan);
      if (refs.length) {
        const gone = await FR.refsGone(id, refs);
        if (gone == null) throw new Error('Page is navigating; no actions ran.');
        if (gone.length) throw new Error(`No actions ran: ${gone.join(', ')} ${gone.length === 1 ? 'is' : 'are'} not on the page right now. A batch can only aim at what the latest view shows; act on anything an earlier step reveals in a separate call.`);
      }
      // A step aimed into a frame on a ruled site is refused before any step runs.
      for (const [name, step] of plan) {
        for (const r of [step.ref, step.to_ref]) {
          const pre = refPrefix(r);
          if (!pre) continue;
          try { frameGate(FR.handle(id, pre, String(r).trim()), { ...step, [TOOL]: name }); }
          catch (e) { throw new Error(`No actions ran: ${e.message}`); }
        }
      }
      const measured = await measureCoords(id, a, plan);
      if (plan.onDrawing != null) {
        const points = plan.flatMap(([n, s]) => stepPoints(n, s).map(([x, y]) => ({ x: s[x], y: s[y] })));
        const on = await Promise.all(points.map((p) => cs(id, 'onDrawing', p).catch(() => false)));
        if (!on.every(Boolean)) cutPlan(plan, plan.onDrawing);
      }
      const lastMeasured = plan.findLastIndex(([n, s]) => stepPoints(n, s).length > 0);
      const lines = [], labels = [];
      let last = null, idle = 0;
      // A dialog in the page that one of the steps opens ("Submit this order?"). The rest of
      // the plan never saw it: a run went on to press Done with the order still unconfirmed.
      const gate = (next) => cs(id, 'dialogGate', next).catch(() => null);
      const dialogBefore = plan.length > 1 ? (await gate({}))?.key : null;
      batchSawMajor = false;
      for (let k = 0; k < plan.length; k++) {
        const [name, step] = plan[k];
        if (halted()) throw stoppedError();
        const end = k === plan.length - 1;
        let r;
        // Only the last step may return a view or major-update snapshot; earlier
        // steps report compact deltas so intermediate pages/lists don't bloat context.
        batchSuppressMajor = !end;
        const stepAt = performance.now();
        placesGate(name, step);
        const waits = waitSpan(name, step) > 0;
        if (waits) hooks.onWait?.(name, step);
        try { r = await run(name, { ...step, tab_id: a.tab_id, view: !end ? 'compact' : plan.cut ? 'full' : undefined }, { ...hooks, _inBatch: true, _measured: measured?.steps?.has(step) ? measured : null }); }
        catch (e) {
          if (e?.name === 'AbortError') throw e;
          const before = lines.length ? `\nDone before it (not undone):\n${lines.join('\n')}` : '';
          // A dialog is not a failure, and the page can't be read until it is answered.
          if (e?.code === 'DIALOG_OPEN') {
            throw Object.assign(new Error(`Batch step ${k + 1} of ${plan.length} (${preLabel(name, step)}) opened a dialog${k + 2 === plan.length ? `; step ${plan.length} did not run` : k + 1 < plan.length ? `; steps ${k + 2}–${plan.length} did not run` : ''}.${before}\n${e.message}`),
              { code: e.code, dialog: e.dialog });
          }
          throw Object.assign(new Error(`Batch stopped at step ${k + 1} of ${plan.length} (${preLabel(name, step)}): ${e.message}\n${k} of ${plan.length} ran.${before}\nRead the page before redoing anything.`),
            { image: e.image, imageText: e.imageText, metrics: e.metrics });
        } finally { batchSuppressMajor = false; if (waits) hooks.onWait?.(); }
        last = r;
        lines.push(`${k + 1}. ${String(r.text || r.label || 'Done').trim()}`);
        labels.push(r.label || preLabel(name, step));
        if (end) break;
        if (name === 'drag' && NO_CHANGE.test(r.text || '')) idle ||= k + 1;
        // A DOM drag that moved an item out of its container or reordered its list
        // shifts sibling coordinates, so any later coordinate-start drag would grab the wrong item.
        const domShifted = name === 'drag' && /\(moved (?:to a new container|from position \d+ to \d+)/.test(r.text || '') && plan[k + 1][0] === 'drag' && plan[k + 1][1].x != null;
        const next = plan[k + 1][1];
        const asks = ['ref', 'target', 'selector'].some((x) => next[x] != null) && !refPrefix(next.ref) && !dialogs.has(id) ? await gate({ ref: next.ref, target: next.target, selector: next.selector }) : null;
        // The rest of the plan was written for the page as it was.
        const why = BATCH_BREAK.test(r.text || '') ? 'the page navigated or opened a tab' : dialogSince(id, stepAt) ? 'a dialog opened'
          : asks?.outside && asks.key !== dialogBefore ? `a dialog is open that was not there before, and step ${k + 2} aims outside it: ${asks.desc}. Answer it first`
          : plan.onDrawing != null && k < lastMeasured && name === 'click' && !stepPoints(name, step).length && !PICKED.test(r.text || '') ? `the click in step ${k + 1} may have changed the picture the later points were measured on (only picking from a menu can't)`
          : name === 'drag' && k < lastMeasured && / so nothing was picked up: /.test(r.text || '') ? `the drag in step ${k + 1} picked nothing up and may have scrolled what the later points were measured on`
          : domShifted ? 'the drag moved a DOM item and shifted the layout; drag remaining items by ref (to_ref works on tray or column headings too)'
            : k < lastMeasured && !await measured.holds() ? 'the page scrolled or changed size, so the measured points no longer fit'
              // What follows the drags (usually Submit) was meant for what they should have done.
              : idle && plan[k + 1][0] !== 'drag' ? `the drag in step ${idle} changed nothing` : '';
        if (why) {
          lines.push(`Stopped after step ${k + 1} of ${plan.length}: ${why}. Steps ${k + 2}–${plan.length} did not run; check the new state and send what is still needed.`);
          break;
        }
      }
      // Keep only the final sortable list order when several drags ran in one batch.
      const listOrderIdx = lines.map((l, i) => (l.includes('\nList order (top to bottom):') ? i : -1)).filter((i) => i >= 0);
      for (const idx of listOrderIdx.slice(0, -1)) {
        lines[idx] = lines[idx].replace(/\nList order \(top to bottom\):[\s\S]*?(?=\n\n|$)/, '');
      }
      // If an earlier step caused a major DOM swap and the last step didn't already
      // include a fresh snapshot or navigate away, emit one up-to-date snapshot now.
      let tail = '';
      if (batchSawMajor && !String(last?.text || '').includes(MAJOR) && !BATCH_BREAK.test(last?.text || '') && !pendingDialog(id)) {
        const s = await cs(id, 'snapshot', { mode: 'all', viewportOnly: true, maxChars: 5000 }).catch(() => null);
        if (s) tail = MAJOR + await deltaSnapshot(id, 'viewport', s, hooks.view ? { ordinal: hooks.view.ordinal, floor: hooks.view.floor } : {});
      }
      batchSawMajor = false;
      const ran = labels.length, total = plan.cut?.total ?? plan.length;
      if (plan.cut && ran === plan.length) lines.push(`Step${plan.cut.from === total ? ` ${total}` : `s ${plan.cut.from}–${total}`} did not run: a coordinate ${plan.cut.kind || 'drag'} has to come before any step that can change the view it was measured on. Measure it on the fresh view.`);
      const joined = allJoined(lines, plan.filter(([n]) => n === 'drag').length);
      if (joined) lines.push(joined);
      const label = ran === total
        ? `${ran} actions: ${labels.map((l) => clip(l, 40)).join(' · ')}`
        : `Ran ${ran} of ${total} actions`;
      const metrics = measured?.view
        ? { ...last?.metrics, input_view_id: measured.view.view_id, input_scale: measured.view.scale }
        : last?.metrics;
      return { text: `Ran ${ran} of ${total} actions in order:${measured?.basis || ''}\n${lines.join('\n')}${tail}`, image: last?.image, imageText: last?.imageText, metrics, label: clip(label, 160) };
    }

    case 'click_points': {
      const burst = validateBurstArgs(a);
      if (!burst.points) throw visualError('INVALID_ARGUMENT', 'click_points requires points (1–20 coordinates).');
      const id = await resolveTab(a);
      return clickBurst(id, a, burst, t0);
    }

    case 'drag_paths': {
      const burst = validateDragPathsArgs(a);
      if (!burst.paths) throw visualError('INVALID_ARGUMENT', 'drag_paths requires paths (1–20 surface strokes).');
      const id = await resolveTab(a);
      return dragPathBurst(id, a, burst, t0, hooks);
    }

    case 'drag': {
      if (a.paths != null && DISABLED_TOOLS.has('drag_paths')) {
        throw new Error('"drag_paths" is currently disabled. Execute drags individually with drag.');
      }
      const burst = validateDragPathsArgs(a);
      const id = await resolveTab(a);
      if (burst.paths) return dragPathBurst(id, a, burst, t0, hooks);
      const isCoordDrag = (a.start_x != null || a.start_y != null || a.x != null || a.y != null || a.to_x != null || a.to_y != null)
        && !a.ref && !a.target && !a.to_ref && !a.to_target;
      if (isCoordDrag) {
        const dragTab = await chrome.tabs.get(id).catch(() => null);
        if (packsForUrl(dragTab?.url).some((p) => p.id === 'gdocs')) {
          throw visualError('UNSUPPORTED_DOCS_CANVAS_DRAG', 'Coordinate dragging on the Google Docs canvas is unsupported and causes stale-view loops. Use gdocs_select for text ranges, gdocs_table (merge/format/set) for table cells, or gdocs_image for image sizing/wrapping; no input was sent.');
        }
      }
      if (agent.trusted) await ready(id);
      const prepared = hooks._measured
        ? { a, options: validateViewArgs(a), meta: hooks._measured.meta, view: hooks._measured.view, baseline: hooks._measured.baseline, kept: '' }
        : await prepareDrag(id, a);
      a = prepared.a;
      const at = await FR.placeBoth(id, a);
      let text, surface = false, settleMs = 0;
      if (agent.trusted) {
        const p = await cs(at, 'dragPoints', a);
        if (!p) throw new Error('Page is navigating; try again.');
        surface = p.surface;
        // p stays in the frame's own coordinates for the page calls after the drag.
        const how = await cdpDrag(id, await FR.dragToTop(at, p), mouseMods(a.modifiers), a.hold);
        const note = how === 'dropped' ? ' (drag-and-drop: dropped)' : how === 'refused' ? ' (drag-and-drop: target did not accept the drop)' : '';
        if (surface) {
          settleMs = await after(cs(at, 'paintSettle', prepared.options.settle_ms, true)) || 0;
          // In an SVG drawing: what the drag drew, once the app has committed it
          // ("a new line now joins the two"). Without it a batch of connections
          // comes back as seven bare "Dragged" lines and a picture of crossing lines.
          const drew = p.drawing ? (await after(cs(at, 'drawn'))) || '' : '';
          const rawDiff = await after(cs(at, 'changes', true));
          const diff = typeof rawDiff === 'string' ? rawDiff : '';
          text = `Dragged ${p.desc}${note}${drew}${diff}`;
        } else {
          const q0 = performance.now();
          // Parts of a drawing that are controls (a role of their own) join up late too.
          const drew = p.drawing ? (await after(cs(at, 'drawn'))) || '' : '';
          const diff = await settleAfter(at, t0, a._reorder ? 50 : 100, a._reorder ? 400 : 900);
          settleMs = Math.round(performance.now() - q0);
          text = `Dragged ${p.desc}${note}${(await after(cs(at, 'dragDone', p.desc, diff, drew))) || ''}` + diff;
        }
      } else {
        await FR.watch(at);
        const r = await cs(at, 'drag', { ...a, report: true, settle_ms: prepared.options.settle_ms });
        text = r && typeof r === 'object' ? r.text : r ?? 'Dragged (page navigated)';
        if (r && typeof r === 'object') { surface = r.surface; settleMs = r.settleMs; }
      }
      const state = { tabId: id };
      text = await afterAction(id, t0, text, state);
      const finalId = state.tabId || id;
      // The drag is known to have started on the surface, so "missed target" is
      // the wrong hint; an unmoved pan usually means the view is at its edge.
      const unchangedHint = surface ? 'the drag started on the surface but nothing moved. If you were panning, the view is probably already at its edge in that direction, so there is nothing more that way. Otherwise the drag may have missed a small handle/target, or this surface may not respond to a plain drag.' : null;
      const dragRegions = a.x != null && a.to_x != null ? [{ x: a.x, y: a.y }, { x: a.to_x, y: a.to_y }] : null;
      const cropPoints = dragRegions || (a.x != null && a.y != null ? [{ x: a.x, y: a.y }] : null);
      const out = await finishView(finalId, a, { spatial: a.x != null || a.to_x != null || surface, surface, surfaceCrop: at === id, baseline: prepared.baseline,
        regions: dragRegions, cropPoints, settleMs, unchangedHint });
      // A drag that began on the drawing itself, not on something in it, may be a pan.
      const pad = !hooks._inBatch && out.pixel && text.match(/^Dragged \([^)]*\) on (\[\w+\] (?:canvas|img|svg|application|region|figure)\b)/)?.[1];
      // The evidence is of the area round the two ends, which may be plain background:
      // it is an edge only when nothing in the whole view moved either.
      const still = pad && out.pixel.changed === false && (await pixelEvidence(prepared.baseline, out.fullView || views.get(finalId, out.view_id), null))?.changed === false;
      const pan = pad ? pans.note(finalId, pad, { dx: a.to_x != null ? a.to_x - a.x : +a.dx || 0, dy: a.to_y != null ? a.to_y - a.y : +a.dy || 0, changed: !still }) : '';
      const bv = basisView(prepared);
      return { text: text + (hooks._measured ? '' : inputBasis(prepared)) + out.text + pan + await selectionNote(finalId), image: out.image, imageText: out.imageText,
        metrics: { ...out.metrics, input_view_id: bv?.view_id ?? null, input_scale: bv?.scale || null }, label: firstLine(text) };
    }

    case 'reorder': {
      const id = await resolveTab(a);
      const at = FR.placeList(id, a.order, a);
      if (agent.trusted) await ready(id);
      const plan = await cs(at, 'reorderPlan', { order: a.order });
      if (!plan) throw new Error('Page is navigating; no reorder input was sent.');
      if (!plan.operations.length) return { text: `List already matches the requested order.${plan.before}`, label: 'List order already correct' };
      let done = 0;
      for (const op of plan.operations) {
        try { await run('drag', { ...op, ...(a.tab_id != null ? { tab_id: id } : {}), view: 'none', _reorder: true }); done++; }
        catch (e) {
          const current = await cs(at, 'reorderStatus', plan.first_ref, a.order).catch(() => '');
          throw new Error(`Reorder stopped after ${done} of ${plan.operations.length} planned drags; completed work was not repeated. ${e.message}${current}`);
        }
      }
      const current = await cs(at, 'reorderStatus', plan.first_ref, a.order);
      return { text: `Reordered list with ${done} sequential drag${done === 1 ? '' : 's'}.${current}`, label: `Reordered ${a.order.length} items` };
    }

    case 'human_type': {
      const steps = normalizeSteps(a);
      const cfg = cleanHumanType({
        ...agent.humanType,
        ...(a.wpm != null ? { wpm: a.wpm } : {}),
        ...(a.pauses != null ? { pauses: a.pauses } : {}),
        ...(a.typos != null ? { typos: a.typos } : {}),
        ...(a.hesitations != null ? { hesitations: a.hesitations } : {}),
        ...(a.shortcuts != null ? { shortcuts: a.shortcuts } : {}),
      });
      const id = await resolveTab(a);
      const tab = await chrome.tabs.get(id).catch(() => null);
      const isDocs = isGdocsUrl(tab?.url);
      if (isDocs && !CAN_DEBUG) {
        throw new Error('Realistic typing in Google Docs requires Chrome (DevTools input). Nothing was changed.');
      }

      // Pre-flight validation: catch broken revision anchors or non-converging expected_final
      // BEFORE spending minutes typing.
      let initialText = null;
      if (isDocs && (a.expected_final != null || steps.some((s) => s.replace || s.after || s.before || s.below))) {
        initialText = await gdocsHumanText(API, id).catch(() => null);
      } else if (!isDocs && a.expected_final != null) {
        initialText = steps[0].clear ? '' : '';
      }
      const sim = simulateSteps(steps, { initialText, expectedFinal: a.expected_final ?? null });
      if (!sim.ok) throw new Error(sim.error);

      const pScale = pauseScaleOf(cfg.pauses);
      const totalChars = steps.reduce((n, s) => n + String(s.text ?? s.markdown ?? '').length, 0);
      let doneChars = 0, completedSteps = 0, docsTouched = false;
      const report = [];
      const notify = (label) => hooks.onWait?.('human_type', { _status: label });

      const runFirefoxOps = async (at, ops, onTick) => {
        let typed = 0, lastTick = performance.now();
        for (let i = 0; i < ops.length; i++) {
          if (halted()) throw stoppedError();
          const op = ops[i];
          if (op.op === 'pause') { if (op.ms > 0) await sleep(op.ms); continue; }
          await cs(at, 'humanOp', op);
          if (op.op === 'char') typed++;
          const waitMs = (op.dwell || 0) + (op.delay || 0);
          if (waitMs > 0) await sleep(waitMs);
          const nowMs = performance.now();
          if (onTick && nowMs - lastTick >= 1100) { lastTick = nowMs; onTick(i + 1, ops.length, typed); }
        }
        return typed;
      };

      const prevTrusted = agent.trusted;
      if (isDocs) agent.trusted = CAN_DEBUG;
      try {
        for (let i = 0; i < steps.length; i++) {
          if (halted()) throw stoppedError();
          const step = steps[i];
          const isBackEdit = !!(step.replace || step.before || step.after);
          const stepTag = steps.length > 1
            ? `Step ${i + 1}/${steps.length}${step.replace ? ' (revising)' : step.below ? ' (answering)' : ''}`
            : (step.replace ? 'Revising' : step.below ? 'Answering' : '');

          // Natural transition pause between steps (longer when pausing to revisit an earlier passage).
          const gapMs = step.pause_ms > 0
            ? step.pause_ms
            : i > 0 ? Math.round((isBackEdit ? 950 + Math.random() * 1150 : 480 + Math.random() * 780) * pScale) : 0;
          if (gapMs > 0) {
            notify(stepTag ? `${stepTag}…` : 'Pausing…');
            await sleep(gapMs);
          }

          const contentStr = step.markdown != null ? step.markdown : (step.text ?? '');
          if (!contentStr && !step.replace && !step.clear) {
            completedSteps++;
            report.push(`${i + 1}. Paused ${Math.round(gapMs)}ms`);
            continue;
          }

          const onStepTick = (_opIdx, _opLen, stepTyped) => {
            const pct = totalChars > 0 ? Math.min(99, Math.round(((doneChars + stepTyped) / totalChars) * 100)) : 0;
            notify(`Typing realistically${stepTag ? ` · ${stepTag}` : ''}${pct > 0 ? ` · ${pct}%` : ''}`);
          };

          if (isDocs) {
            await ready(id);
            await ensureBackgroundFocus(id);
            const pos = await gdocsHumanPosition(API, id, step);
            const ops = step.markdown != null
              ? planMarkdownOps(step.markdown, { ...cfg, mac: MAC, mode: 'gdocs' })
              : planTextOps(step.text || '', { ...cfg });
            if (pos.selected) {
              await sleep(Math.round((220 + Math.random() * 240) * Math.max(0.7, pScale)));
              // Only press Backspace when deleting or when the replacement opens with a
              // formatting shortcut. Pressing Backspace on a selected sentence in Google Docs
              // triggers smart-space deletion and eats the space after the sentence; typing
              // the first character directly over the selection replaces only the selected range.
              if (!ops.length || ops[0].op === 'shortcut') {
                await cdpKeys(id, 'Backspace');
                docsTouched = true;
                await sleep(Math.round((130 + Math.random() * 170) * Math.max(0.7, pScale)));
              }
            }
            if (ops.length) {
              notify(`Typing realistically${stepTag ? ` · ${stepTag}` : ''}`);
              await cdpHumanOps(id, ops, { onTick: onStepTick });
              docsTouched = true;
            }
            if (docsTouched) gdocsHumanMarkEdited(API);
            doneChars += contentStr.length;
            completedSteps++;
            report.push(`${i + 1}. ${pos.where} (${contentStr.length} chars)`);
          } else {
            const at = step.ref != null || step.target != null || step.selector != null ? await FR.place(id, step) : await FR.focused(id, step);
            await approveField(at, { ...step, text: contentStr });
            let trusted = agent.trusted || (CAN_DEBUG && await cs(at, 'fieldKind', step) === 'rich');
            if (trusted) {
              await ready(id);
              await ensureBackgroundFocus(id);
            }
            const caret = await cs(at, 'placeCaret', step);
            if (!caret) throw new Error('Page is navigating; try again.');
            if (typeof at === 'object' && trusted && await FR.focused(id) !== at) trusted = false;
            await FR.watch(at);
            if (step.clear && trusted) {
              await cdpKeys(id, MAC ? 'Meta+a' : 'Control+a');
              await cdpKeys(id, 'Backspace');
            }
            const newlineKey = caret.composer ? 'Shift+Enter' : 'Enter';
            const ops = step.markdown != null
              ? planMarkdownOps(step.markdown, { ...cfg, mac: MAC, mode: caret.mode, newlineKey })
              : planTextOps(step.text || '', { ...cfg, newlineKey });
            if (caret.selected) {
              await sleep(Math.round((200 + Math.random() * 220) * Math.max(0.7, pScale)));
              if (!ops.length || ops[0].op === 'shortcut') {
                if (trusted) await cdpKeys(id, 'Backspace');
                else await cs(at, 'humanOp', { op: 'key', keys: 'Backspace' });
                await sleep(Math.round((120 + Math.random() * 160) * Math.max(0.7, pScale)));
              }
            }
            if (caret.needNewline) {
              if (trusted) await cdpKeys(id, newlineKey);
              else await cs(at, 'humanOp', { op: 'key', keys: newlineKey });
              await sleep(Math.round((120 + Math.random() * 180) * Math.max(0.7, pScale)));
            }
            if (ops.length) {
              notify(`Typing realistically${stepTag ? ` · ${stepTag}` : ''}`);
              if (trusted) await cdpHumanOps(id, ops, { onTick: onStepTick });
              else await runFirefoxOps(at, ops, onStepTick);
            }
            if (step.submit) {
              if (trusted) await cdpKeys(id, 'Enter');
              else await cs(at, 'humanOp', { op: 'key', keys: 'Enter' });
            }
            doneChars += contentStr.length;
            completedSteps++;
            const where = step.replace ? `replaced “${clip(step.replace, 28)}”`
              : step.below ? `below “${clip(step.below, 28)}”`
              : step.after ? `after “${clip(step.after, 28)}”`
              : step.before ? `before “${clip(step.before, 28)}”`
              : `into ${caret.desc}`;
            report.push(`${i + 1}. ${where} (${contentStr.length} chars)`);
          }
        }
      } catch (e) {
        if (isDocs && docsTouched) gdocsHumanMarkEdited(API);
        if (e?.name === 'AbortError') throw e;
        if (completedSteps > 0 || docsTouched) {
          e.message += ` (${completedSteps}/${steps.length} steps completed; the document may be partly edited.)`;
        } else if (!/Nothing was changed/.test(e.message)) {
          e.message += ' Nothing was changed.';
        }
        throw e;
      } finally {
        if (isDocs) agent.trusted = prevTrusted;
      }

      const elapsed = Math.max(1, Math.round((performance.now() - t0) / 1000));
      let summary = `Typed realistically: ${doneChars} chars across ${completedSteps} step${completedSteps === 1 ? '' : 's'} in ${elapsed}s (~${cfg.wpm} WPM target, pauses:${cfg.pauses}, typos:${cfg.typos}).`
        + (steps.length > 1 ? `\n${report.slice(0, 20).join('\n')}${report.length > 20 ? `\n… (${report.length - 20} more)` : ''}` : '');
      if (!isDocs) {
        const state = { tabId: id };
        summary = await afterAction(id, t0, summary, state);
      }
      return { text: summary, label: `Typed realistically (${doneChars} chars)` };
    }

    case 'type': {
      const id = await resolveTab(a);
      const exp = await prepareExpect(id, 'type', a, hooks);
      // The named field's document, or the one holding the caret (either may be a cross-origin frame).
      const at = a.ref != null || a.target != null ? await FR.place(id, a) : await FR.focused(id, a);
      const put = a.text != null ? await putSecrets(id, at, a.text) : null;
      if (put) a = { ...a, text: put.text, [FILLED]: true };
      // A password, card or code field, or Enter that submits: the user may need to approve first.
      await approveField(at, a);
      if (put?.seal) await cs(at, 'sealField', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, selector: a.selector });
      let text, step = false, pressed = false;
      // Rich editors (Slate, Lexical, ProseMirror, Draft, Quill) only follow
      // trusted input, so in Chrome they get it even with trusted input off.
      // Firefox has no DevTools protocol and keeps the execCommand path.
      let trusted = agent.trusted || (CAN_DEBUG && await cs(at, 'fieldKind', a) === 'rich');
      let f = null, untaken = '';
      if (trusted) {
        await ready(id);
        const prep = () => cs(at, 'prepField', { ...a, keyboardClear: true });
        try { f = await prep(); }
        catch (e) {
          // A dialog that is closing over the field gets a moment to go; one that stays is the error.
          if (!COVERED.test(e.message) || !await cs(at, 'uncover', a)) throw e;
          f = await prep();
        }
        if (!f) throw new Error('Page is navigating; try again.');
        // Trusted keys go to whatever holds the tab's focus. A frame that did not
        // take it gets the text through the page runtime instead, never the keys.
        if (typeof at === 'object' && (f.kind === 'plain' || f.kind === 'rich') && await FR.focused(id) !== at) {
          trusted = false;
          untaken = ' (the frame did not take keyboard focus, so the text was set with untrusted input)';
          a = { ...a, ref: f.own ? f.ref : a.ref, target: f.own ? undefined : a.target };
        }
      }
      if (trusted) {
        await FR.watch(at);
        const s = String(a.text ?? '');
        if (f.kind === 'select') {
          const r = await run('select_option', { ...a, ref: f.ref, target: undefined, value: s });
          if (a.submit && r?.text) r.text = r.text.replace(/^[^\n]*/, (l) => l + f.noEnter);
          return r;
        }
        let check = '';
        if (f.kind === 'value') {
          text = await cs(at, 'setValue', { value: s });
          // A date or time field submits its form on Enter; colour and range do not.
          if (a.submit) { const sub = await submitKey(id, at, f); text += sub.tail; pressed = !!sub.pressed; }
        }
        // An ARIA slider thumb moves by keys; the page script measures each press.
        else if (f.kind === 'slider') text = await cs(at, 'setSlider', { value: s }) + (a.submit ? f.noEnter : '');
        else if (f.kind === 'rich') text = await typeRich(id, f, s, a, at);
        else {
          // The page's focus handlers may have reformatted the value and dropped the
          // selection: select it all again with the keyboard right before typing.
          // (An empty field has nothing to select; the read-back below still checks the result.)
          if (f.plain && f.replace && f.cleared) { await cs(at, 'reselect'); await cdpKeys(id, MAC ? 'Meta+a' : 'Control+a'); }
          if (f.plain && s && s.length <= 80 && !s.includes('\n')) {
            // Short text in a plain field goes in key by key, so autocompletes and
            // masks that listen for key events react as they would to a person.
            await cdpType(id, s);
          } else if (f.plain && s && !s.includes('\n')) {
            // Long single-line values (e.g. URLs): insert bulk, then type the last
            // character as a real key event so keyup/keydown validators enable Submit.
            await cdp(id, 'Input.insertText', { text: s.slice(0, -1) });
            await cdpType(id, s.slice(-1));
          } else if (s) {
            // insertText replaces the selection, so Backspace is only for clearing to empty.
            await cdp(id, 'Input.insertText', { text: s });
          }
          if (!s && f.cleared) await cdpKeys(id, 'Backspace');
          // Read the value back before Enter (which may submit and clear it).
          if (f.plain) {
            let st = await after(cs(at, 'fieldState', s, f.replace));
            if (st && !st.ok && f.replace) {
              // Comboboxes and masked fields can re-select or reformat under key-by-key
              // typing: select all and put the whole value in at once, then check again.
              await cdpKeys(id, MAC ? 'Meta+a' : 'Control+a');
              await cdp(id, 'Input.insertText', { text: s });
              st = await after(cs(at, 'fieldState', s, true));
              if (st?.ok) check = ' (typed again in one piece: the first try left something else)';
            }
            if (st && !st.ok) throw new Error(`Typed "${clip(s, 60)}" into ${f.desc}, but the field shows "${st.shown}". ${st.limit ? `It takes at most ${st.limit} characters. ` : ''}The page changed or rejected the input. Read the field, then type the whole value again (or use the app's own control for it).`);
            // Spread over a row of boxes, partly taken as chips, or in but marked invalid.
            check += st?.note || '';
          }
          const sub = a.submit ? await submitKey(id, at, f) : { tail: '' };
          pressed = !!sub.pressed;
          text = `Typed "${clip(s, 60)}" into ${f.desc}${sub.tail}${check}`;
        }
        // Suggestion lists (search boxes, address and city pickers) take a moment to show.
        text += await settleAfter(at, t0, f.suggest ? 200 : 80, f.suggest ? 1500 : 700);
        step = pressed && !!f.step;
      } else {
        await FR.watch(at);
        text = (await cs(at, 'type', { ...a, mode: askMode() })) ?? 'Typed (page navigated)';
        if (untaken) text = text.replace(/^[^\n]*/, (l) => l + untaken);
        step = !!a.submit && /^[^\n]* and pressed Enter/.test(text) && !!(await cs(at, 'entersStep').catch(() => false));
      }
      // Enter in a form with a Submit button is that Submit: the next step's
      // heading is waited for the same way, instead of a read_page round.
      if (step) text += await nextStep(at, t0, text);
      const state = { tabId: id };
      text = await afterAction(id, t0, text, state);
      const expNote = await finishExpect(state.tabId || id, exp, null);
      return { text: text + expNote, label: firstLine(text) };
    }

    case 'key': {
      const id = await resolveTab(a);
      const exp = await prepareExpect(id, 'key', a, hooks);
      // Keys go to the named element's document, or to the one that has focus:
      // inside a cross-origin frame, that frame reports what they changed.
      const named = a.ref != null || a.target != null;
      const at = named ? await FR.place(id, a) : await FR.focused(id, a);
      const all = String(a.keys ?? '').trim();
      // With asking on, Enter and Space go on their own, each judged on the
      // element that has the focus right before it: the keys before it (Tab,
      // arrows) may have moved the focus onto a Pay or Delete button.
      const mode = askMode();
      const cut = mode && mode !== 'off' ? keyChunks(all) : [];
      const parts = cut.some((p) => p.act) ? cut : [{ keys: all, act: null }];
      const sent = [];
      const gate = async (p, i) => i
        ? approveKey(await FR.focused(id, a), p, {}, sent.join(' '))
        : approveKey(at, p, named ? { ref: a.ref, target: a.target, near: a.near, nth: a.nth } : {});
      await gate(parts[0], 0);
      let text, trusted = agent.trusted;
      if (trusted) {
        await ready(id);
        await cs(at, 'keyPrep', { ref: a.ref, target: a.target, near: a.near, nth: a.nth });
        // A frame that did not take focus would let trusted keys land elsewhere in the tab.
        if (named && typeof at === 'object' && await FR.focused(id) !== at) trusted = false;
      }
      if (trusted) {
        await FR.watch(at);
        const step = /^enter$/i.test(all) && !!(await cs(at, 'entersStep', { focused: true }).catch(() => false));
        // Home/End-style keys in a field: note the caret, to catch an editor that swallows them.
        const caret = CARET_KEYS.test(String(a.keys)) && !!(await cs(at, 'caretMark', { keys: String(a.keys) }).catch(() => false));
        for (const [i, p] of parts.entries()) {
          if (i) await gate(p, i);
          await cdpKeys(id, p.keys);
          sent.push(p.keys);
        }
        text = `Pressed ${all}` + await settleAfter(at, t0);
        const stuck = caret && await cs(at, 'caretCheck').catch(() => null);
        if (stuck) throw new Error(stuck);
        if (step) text += await nextStep(at, t0, text);
      } else {
        await FR.watch(at);
        if (parts.length === 1) text = (await cs(at, 'key', a)) ?? `Pressed ${a.keys}`;
        else {
          // One page call per part; the page reports once, after the last.
          let notes = '';
          for (const [i, p] of parts.entries()) {
            if (i) await gate(p, i);
            const where = i ? await FR.focused(id) : at;
            const last = i === parts.length - 1;
            const r = await cs(where, 'key', i ? { keys: p.keys, cont: where === at, more: !last, label: all, notes } : { ...a, keys: p.keys, more: !last });
            sent.push(p.keys);
            if (last) text = r ?? `Pressed ${all}${notes}`;
            else notes += typeof r === 'string' ? r : '';
          }
        }
      }
      const state = { tabId: id };
      text = await afterAction(id, t0, text, state);
      const keysStr = String(a.keys || '').trim();
      if (!named && /(?:^|\s)(?:Meta|Control)\+a$/i.test(keysStr)) {
        const kTab = await chrome.tabs.get(state.tabId || id).catch(() => null);
        if (packsForUrl(kTab?.url).some((p) => p.id === 'gdocs')) {
          const inDoc = await page(state.tabId || id, () => !!document.activeElement?.classList?.contains('docs-texteventtarget-iframe')).catch(() => false);
          if (inDoc) {
            agent.gdocsSelectAllTab = state.tabId || id;
            text += '\nWarning: selected the entire Google Doc. Applying formatting now will overwrite every font, size, and style run in the document; target specific matches with gdocs_format(text:"…") instead.';
          } else if (agent.gdocsSelectAllTab === (state.tabId || id)) {
            agent.gdocsSelectAllTab = null;
          }
        }
      } else if (agent.gdocsSelectAllTab === (state.tabId || id)) {
        agent.gdocsSelectAllTab = null;
      }
      const expNote = await finishExpect(state.tabId || id, exp, null);
      return { text: text + expNote, label: clip(firstLine(text), 80) };
    }

    case 'scroll': {
      validateViewArgs(a);
      const id = await resolveTab(a);
      const scrollTab = await chrome.tabs.get(id).catch(() => null);
      const isGdocs = packsForUrl(scrollTab?.url).some((p) => p.id === 'gdocs');
      if (isGdocs) {
        if (a.find != null) {
          throw visualError('UNSUPPORTED_DOCS_SCROLL', 'Google Docs renders text on a canvas, so scroll(find) cannot search document text. Use gdocs_select(text:...) or gdocs_read instead; nothing was scrolled.');
        }
        if ((!a.ref && !a.target) || /\bdocument pages\b/i.test(String(a.target || ''))) {
          throw visualError('UNSUPPORTED_DOCS_SCROLL', 'Do not use scroll on the Google Docs document canvas — use gdocs_select(page: N) (or page:"top"/"bottom") to navigate pages, or gdocs_read(format:"pages") to inspect what is on each page.');
        }
      }
      if (agent.trusted && (a.x != null || a.y != null || a.view_id != null)) await ready(id);
      const prepared = hooks._measured
        ? { a, options: validateViewArgs(a), meta: hooks._measured.meta, view: hooks._measured.view, baseline: hooks._measured.baseline, kept: '' }
        : await prepareCoordinates(id, a);
      a = prepared.a;
      let at = await FR.place(id, a);
      // A trusted wheel is aimed in window coordinates, so a frame scrolls itself.
      const wheel = (w) => (typeof w === 'object' ? { wheelFallback: true, deferSurface: false } : { wheelFallback: !agent.trusted, deferSurface: agent.trusted });
      let s = await cs(at, 'scroll', { ...a, wheelProbe: true, ...wheel(at), settle_ms: prepared.options.settle_ms });
      if (s == null) throw new Error('Page is navigating; try again.');
      if (isGdocs && /"Document pages"/i.test(s.text || '')) {
        throw visualError('UNSUPPORTED_DOCS_SCROLL', 'Scrolling the Google Docs "Document pages" container directly is unreliable. Use gdocs_select(page: N) (or page:"top"/"bottom") to move between pages, or gdocs_read(format:"pages") to inspect pages.');
      }
      // Text the page itself doesn't have may be in one of its frames.
      if (at === id && a.find != null && s.moved === false && /did not find|^Ran out of time/.test(s.text || '') && FR.any(id)) {
        for (const f of FR.live(id)) {
          const t = await cs(f, 'scroll', { ...a, wheelProbe: true, ...wheel(f), settle_ms: prepared.options.settle_ms }).catch(() => null);
          if (t?.moved) { s = t; at = f; break; }
        }
      }
      // Scrolled to inside a frame: bring that part of the frame into the window as well.
      if (typeof at === 'object' && !a.direction && s.moved !== false) {
        const r = a.find != null ? { x: at.w / 2 - 1, y: at.h / 2 - 1, w: 2, h: 2 } : await cs(at, 'elementRect', a).catch(() => null);
        if (r) await FR.rectToTop(at, r).catch(() => {});
      }
      let settleMs = s.settleMs || 0;
      if (agent.trusted && s.surface && typeof at !== 'object') {
        if (!s.moved) {
          await ready(id);
          const dir = a.direction || 'down';
          const amount = +a.amount || Math.round((prepared.meta?.viewport?.h || 800) * 0.85);
          const delta = dir === 'top' || dir === 'bottom' ? 10000 : amount;
          const deltaX = dir === 'left' ? -delta : dir === 'right' ? delta : 0;
          const deltaY = dir === 'up' || dir === 'top' ? -delta : dir === 'down' || dir === 'bottom' ? delta : 0;
          await mouseEv(id, 'mouseWheel', s.x, s.y, { deltaX, deltaY });
          s.text += `\nSent a trusted wheel to the canvas at (${s.x}, ${s.y}); pixel evidence is diagnostic, not proof of scrolling.`;
        }
        settleMs = await cs(id, 'paintSettle', prepared.options.settle_ms);
      }
      if (s.snapshot) {
        const viewKey = typeof at === 'object' ? `scroll:viewport:f${at.frameId}` : 'scroll:viewport';
        const viewText = await deltaSnapshot(id, viewKey, s.snapshot, hooks.view || {});
        const body = viewText.split('\n').slice(2).join('\n').trim() || viewText;
        s.text = `${s.text}\n\nOn screen now:\n${body}`;
      }
      const spatial = a.x != null || s.surface;
      const out = await finishView(id, a, { spatial, surface: s.surface, baseline: prepared.baseline, settleMs });
      const bv = basisView(prepared);
      return { text: s.text + (hooks._measured ? '' : inputBasis(prepared)) + out.text, image: out.image, imageText: out.imageText,
        metrics: { ...out.metrics, input_view_id: bv?.view_id ?? null, input_scale: bv?.scale || null }, label: firstLine(s.text).replace(/;.*$/, '') };
    }

    case 'hover': {
      const id = await resolveTab(a);
      let s;
      const at = await FR.place(id, a);
      if (agent.trusted) {
        await ready(id);
        let p = await cs(at, 'point', { ...a, hover: true });
        if (!p) throw new Error('Page is navigating; try again.');
        p = await FR.toTop(at, p);
        // In a frame the move is sent until the frame sees it at that point.
        if (typeof at !== 'object') await mouseEv(id, 'mouseMoved', p.x, p.y, {});
        else if (p.covered || !(await FR.lands(at, p))) throw new Error(`Hovering ${p.desc} needs the mouse over it, and ${p.cover || 'the browser\'s mouse did not reach that point of the frame'}. Nothing was hovered.`);
        let diff = await settleAfter(at, t0);
        // Tooltips come up after a delay (Radix 700 ms): wait for one before saying nothing changed.
        if (!diff) diff = (await cs(at, 'lateChanges')) || '';
        const hint = p.menuTrigger && !/\n\n(New on screen|Changed):/.test(diff)
          ? '\n(No submenu appeared on hover — if it opens on click, try click or menu.)'
          : '';
        s = `Hovered ${p.desc}` + diff + (p.title || '') + hint;
      } else {
        await FR.watch(at);
        const said = await cs(at, 'hover', a);
        if (said == null) throw new Error('Page is navigating; try again.');
        s = said + await FR.aroundReport(id);
      }
      return { text: s, label: firstLine(s) };
    }

    case 'select_option': {
      const id = await resolveTab(a);
      const at = await FR.place(id, a);
      await FR.watch(at);
      let s = null;
      // Custom dropdowns get real input on the page itself; in a frame the page runtime picks.
      if (agent.trusted && typeof at !== 'object') {
        await ready(id);
        const info = await cs(id, 'comboInfo', a);
        if (!info) throw new Error('Page is navigating; try again.');
        if (!info.native) s = await selectCustomTrusted(id, a, info, t0);
      }
      // No answer: choosing it sent the page (or its frame) to another document.
      s ??= await cs(at, 'selectOption', a) ?? `Selecting “${clip(String(a.value ?? ''), 60)}” started a page load, so the choice could not be read back.`;
      return { text: await afterAction(id, t0, s), label: firstLine(s) };
    }

    case 'screenshot': {
      const scope = a.scope || (a.region != null || a.regions != null || ['ref', 'target', 'selector'].some((k) => a[k] != null) ? 'region' : 'viewport');
      if (!['viewport', 'full_page', 'region'].includes(scope)) throw visualError('INVALID_ARGUMENT', 'scope must be viewport, full_page, or region.');
      const reg = validateRegion(a.region);
      const regs = validateRegions(a.regions);
      const hasEl = ['ref', 'target', 'selector'].some((k) => a[k] != null);
      if (reg && regs) throw visualError('INVALID_ARGUMENT', 'screenshot cannot combine region with regions.');
      if ((reg || regs) && hasEl) throw visualError('INVALID_ARGUMENT', 'screenshot cannot combine region/regions with ref/target/selector.');
      if (scope === 'full_page' && (reg || regs || hasEl)) throw visualError('INVALID_ARGUMENT', 'scope:"full_page" cannot be combined with region, regions, or an element target.');
      const id = await resolveTab(a);
      let crop = reg, crops = regs;
      // CSS regions are viewport coordinates whatever the view: a view_id beside them only
      // refused a read-only crop as stale. Image-space regions still need their view.
      if ((crop || crops) && a.space === 'image') {
        const options = validateViewArgs(a);
        try {
          const meta = await cs(id, 'viewMeta');
          const view = coordinateView(views, { tabId: id, view_id: options.view_id, space: options.space, meta });
          if (crop) crop = mapRegion(crop, view, options.space, meta);
          if (crops) crops = crops.map((r) => mapRegion(r, view, options.space, meta));
        } catch (e) { return refuseWithView(id, e); }
      }
      if (!crop && !crops && hasEl) {
        const at = await FR.place(id, a);
        crop = await FR.rectToTop(at, await cs(at, 'elementRect', a));
        if (!crop) throw new Error('Page is navigating; no area screenshot was taken.');
      }
      const labels = a.labels != null ? a.labels !== false : !(crop || crops || a.save_as || scope === 'full_page' || a.to_clipboard);
      return captureView(id, { ...a, scope, crop, crops, labels });
    }

    case 'upload': {
      const id = await resolveTab(a);
      const at = await FR.place(id, a);
      // A file the agent made, or one the user attached, goes in as its contents
      // (no disk path, so Firefox takes it too).
      let synth = a.content != null ? { name: String(a.filename || 'upload.txt').trim() || 'upload.txt', content: String(a.content), mimeType: a.mime_type || 'text/plain' } : null;
      if (!synth && a.output_file != null) {
        const f = madeFiles.get(String(a.output_file).trim());
        if (!f) throw new Error(`No output_file named "${clip(String(a.output_file), 60)}" this chat${madeFiles.size ? ` (made: ${[...madeFiles.keys()].slice(-8).join(', ')})` : ''}. Nothing was uploaded.`);
        const comma = typeof f.dataUrl === 'string' ? f.dataUrl.indexOf(',') : -1;
        synth = comma >= 0
          ? { name: f.name, base64: f.dataUrl.slice(comma + 1), mimeType: f.mime || 'application/octet-stream' }
          : { name: f.name, content: f.content, mimeType: f.mime || 'text/plain' };
      }
      if (!synth && a.user_file != null) {
        const want = String(a.user_file).trim();
        const all = [...userFiles, ...(agent.contextFiles || []).filter((f) => !f.user).map((f) => ({ name: f.name, type: 'text/plain', text: f.content }))];
        const f = all.find((x) => x.name === want) || all.find((x) => x.name.toLowerCase() === want.toLowerCase());
        if (!f) throw new Error(`The user attached no file named "${clip(want, 60)}"${all.length ? ` (attached: ${all.slice(0, 8).map((x) => x.name).join(', ')})` : ''}. Nothing was uploaded.`);
        synth = f.text != null ? { name: f.name, content: String(f.text), mimeType: f.type } : { name: f.name, base64: f.data, mimeType: f.type || 'application/octet-stream' };
      }
      let filePath = !synth && a.path != null ? String(a.path).trim() : '';
      let dlInfo = null, askPath = false;
      if (filePath) {
        // A disk path the model wrote could be any private file (a key, a tax
        // return): unless it is a file this browser downloaded, the user approves it.
        const [d] = (await chrome.downloads.search({ filename: filePath }).catch(() => null)) || [];
        if (d?.state === 'complete' && d.filename === filePath) dlInfo = d;
        else askPath = true;
      }
      if (!filePath && !synth && a.download_id != null) {
        const dlId = +a.download_id;
        if (!Number.isInteger(dlId) || dlId <= 0) throw new Error('upload download_id must be a positive integer.');
        const found = await chrome.downloads.search({ id: dlId });
        const d = found?.[0];
        if (!d || !d.filename) throw new Error(`Download [${dlId}] was not found or has no local file path.`);
        if (d.state !== 'complete') throw new Error(`Download [${dlId}] is not complete (state: ${d.state}).`);
        filePath = d.filename;
        dlInfo = d;
      }
      const hasSynthetic = !!synth;
      if (!filePath && !hasSynthetic) {
        throw new Error('upload needs download_id (from download/downloads), output_file, user_file, or content + filename for synthetic text upload (or a local path, which the user must approve).');
      }
      const targetInfo = await cs(at, 'findFileInput', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, selector: a.selector, index: a.index, x: a.x, y: a.y });
      if (!targetInfo) throw new Error('Page is navigating; no file was uploaded.');
      const drop = targetInfo.kind === 'drop';
      const release = () => cs(at, drop ? 'dropRelease' : 'verifyFileInput', { token: targetInfo.token }).catch(() => {});
      if (!hasSynthetic && CAN_DEBUG && askPath) {
        if (!agent.approve) { await release(); throw new Error(`Uploading a file from a disk path needs the user's approval, and there is no one to ask. Nothing was uploaded: use download_id, output_file, user_file or content.`); }
        try { await askUser(at, `Upload the file ${clip(filePath, 90)}`, `The user denied uploading ${clip(filePath, 90)}, so nothing was uploaded.`); }
        catch (e) { await release(); throw e; }
      } else if (askMode() === 'all') {
        const what = hasSynthetic ? synth.name : filePath.split(/[\\/]/).pop();
        try { await askUser(at, `Upload “${clip(what, 60)}” to “${clip(targetInfo.label || 'file input', 40)}”`, `The user denied uploading “${clip(what, 60)}”, so nothing was uploaded.`); }
        catch (e) { await release(); throw e; }
      }
      if (!hasSynthetic && !CAN_DEBUG) {
        await release();
        throw new Error('Firefox has no DevTools protocol to read local disk paths directly. Pass content and filename for synthetic DataTransfer attachment, or use Chrome for local files.');
      }
      if (drop) return dropUpload(id, at, t0, targetInfo, hasSynthetic ? { synth } : { filePath, dlInfo });
      if (hasSynthetic) {
        const name = synth.name;
        await FR.watch(at);
        const res = await cs(at, 'assignFileInputSynthetic', { token: targetInfo.token, ...synth });
        const f = res?.files?.[0];
        const diff = await settleAfter(at, t0, 80, 700);
        const note = res?.replaced
          ? `The page accepted and replaced/cleared the file input "${targetInfo.label}" after attaching "${name}".`
          : f ? `Attached "${f.name}" (${bytes(f.size)}) to file input "${targetInfo.label}".`
          : `Dispatched "${name}" to file input "${targetInfo.label}", but the input is now empty (the page may have consumed and cleared it).`;
        return {
          text: await afterAction(id, t0, `${note} Note: attached via synthetic DataTransfer (not trusted CDP input). Attachment to the input is verified; server upload is not verified until the page confirms it.${diff}`),
          label: `Attached ${clip(name, 36)}`,
        };
      }
      await ready(id);
      await cdp(id, 'DOM.getDocument', { depth: 0 });
      const evalExpr = `(() => {
        const tok = ${JSON.stringify(targetInfo.token)};
        const search = (root) => {
          if (!root) return null;
          if (root.querySelector) {
            const hit = root.querySelector('input[type="file"][data-tuff-upload="' + tok + '"]');
            if (hit) return hit;
          }
          for (const el of root.querySelectorAll ? root.querySelectorAll('*') : []) {
            if (el.shadowRoot) { const r = search(el.shadowRoot); if (r) return r; }
            if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') {
              try { if (el.contentDocument) { const r = search(el.contentDocument); if (r) return r; } } catch {}
            }
          }
          return null;
        };
        return search(document);
      })()`;
      let objectId = null;
      if (typeof at === 'object') {
        const tree = await cdp(id, 'Page.getFrameTree', {}).catch(() => null);
        const cdpFrames = [];
        const walkTree = (node) => {
          if (!node) return;
          if (node.frame?.id) cdpFrames.push(node.frame);
          for (const ch of node.childFrames || []) walkTree(ch);
        };
        walkTree(tree?.frameTree);
        const matches = cdpFrames.filter((fr) => fr.url && at.url && fr.url === at.url);
        for (const fr of matches.length ? matches : cdpFrames) {
          const w = await cdp(id, 'Page.createIsolatedWorld', { frameId: fr.id, worldName: 'tuff-upload' }).catch(() => null);
          if (!w?.executionContextId) continue;
          const ev = await cdp(id, 'Runtime.evaluate', { contextId: w.executionContextId, expression: evalExpr, returnByValue: false }).catch(() => null);
          if (ev?.result?.objectId) { objectId = ev.result.objectId; break; }
        }
      } else {
        const evaluated = await cdp(id, 'Runtime.evaluate', { expression: evalExpr, returnByValue: false });
        objectId = evaluated?.result?.objectId || null;
      }
      if (!objectId) {
        await release();
        throw new Error(typeof at === 'object'
          ? `File input "${targetInfo.label}" in cross-origin frame ${at.prefix} could not be resolved through DevTools for a local disk path. Use content+filename, output_file, or user_file to attach inside a cross-origin frame.`
          : `File input "${targetInfo.label}" could not be resolved through DevTools (it may have been removed or is in a cross-origin iframe).`);
      }
      const { nodeId } = await cdp(id, 'DOM.requestNode', { objectId });
      if (!nodeId) { await release(); throw new Error(`Could not obtain DOM nodeId for file input "${targetInfo.label}".`); }
      await FR.watch(at);
      await cdp(id, 'DOM.setFileInputFiles', { nodeId, files: [filePath] });
      const ver = await cs(at, 'verifyFileInput', { token: targetInfo.token, dispatch: true });
      const diff = await settleAfter(at, t0, 100, 900);
      const expectedName = filePath.split(/[\\/]/).pop() || filePath;
      let status;
      if (ver?.replaced) {
        status = `Set "${expectedName}" on file input "${targetInfo.label}", and the page then replaced or removed the input (typical when an upload widget immediately consumes the file).`;
      } else if (ver?.files?.length) {
        const f = ver.files[0];
        status = `Attached "${f.name}" (${bytes(f.size)}) to file input "${targetInfo.label}" (verified by readback).`;
      } else {
        status = `Set "${expectedName}" on file input "${targetInfo.label}", and the input's files list is now empty (the page may have consumed and cleared it, or rejected the file type).`;
      }
      const extra = dlInfo ? ` Source: download [${dlInfo.id}].` : '';
      return {
        text: await afterAction(id, t0, `${status}${extra} File attachment to the input is verified; server upload is not verified until the page/form confirms it.${diff}`),
        label: `Attached ${clip(expectedName, 36)}`,
      };
    }

    case 'download': {
      const id = await resolveTab(a);
      const filename = validateDownloadFilename(a.filename);
      const timeoutMs = Math.max(1000, Math.min(+a.timeout_ms || 30000, 120000));
      let directUrl = a.url ? toUrl(a.url) : null;
      if (directUrl && !/^https?:/i.test(directUrl)) {
        throw new Error('download url must be an http:// or https:// URL.');
      }
      const hasTarget = ['ref', 'target', 'selector'].some((k) => a[k] != null);
      if (!directUrl && !hasTarget) {
        throw new Error('download needs url, or ref/target/selector of a download link or button.');
      }
      if (askMode() === 'all') await askUser(id, `Download ${directUrl ? clip(directUrl, 80) : `from “${clip(String(a.target ?? a.ref ?? a.selector), 50)}”`}`, 'The user denied the download, so nothing was downloaded.');
      let dlId = null;
      if (!directUrl && hasTarget) {
        const info = await cs(await FR.place(id, a), 'resolveDownloadLink', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, selector: a.selector });
        if (info?.url) directUrl = info.url;
      }
      if (directUrl) {
        urlGate(directUrl);
        dlId = await chrome.downloads.download({ url: directUrl, ...(filename ? { filename } : {}) });
      } else {
        const clickStart = performance.now();
        await run('click', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, selector: a.selector, tab_id: id, view: 'compact' }, { ...hooks, _internal: true });
        // Wait briefly for Chrome to register the download from the click.
        const waitStart = performance.now();
        let started = [];
        while (performance.now() - waitStart < Math.min(4000, timeoutMs)) {
          started = downloadNotes.filter((x) => x.at >= clickStart);
          if (started.length) {
            await sleep(250); // brief check for ambiguous multiple downloads
            started = downloadNotes.filter((x) => x.at >= clickStart);
            break;
          }
          await sleep(120);
        }
        if (!started.length) {
          throw new Error('Clicked the control, but no browser download started. Verify the element is a download trigger or pass a direct url.');
        }
        if (started.length > 1) {
          throw new Error(`Ambiguous download: ${started.length} downloads started from one click (${started.map((x) => `[${x.d.id}]`).join(', ')}). Call downloads to inspect them.`);
        }
        dlId = started[0].d.id;
        await gateDownload(started[0].d);
      }
      const done = await waitForDownload(dlId, timeoutMs);
      if (!done) throw new Error(`Download [${dlId}] could not be queried after starting.`);
      await gateDownload(done);
      if (done.state === 'in_progress') {
        throw new Error(`Download [${dlId}] did not finish within ${Math.round(timeoutMs / 1000)}s (${fmtDownload(done)}). Call downloads later to check completion.`);
      }
      if (done.state !== 'complete') {
        throw new Error(`Download [${dlId}] failed (state: ${done.state}${done.error ? `, error: ${done.error}` : ''}).`);
      }
      const fileSize = done.fileSize > 0 ? done.fileSize : done.totalBytes;
      const base = String(done.filename || '').split(/[\\/]/).pop() || '(unnamed)';
      return {
        text: `Downloaded [${done.id}] "${base}" (${done.mime || 'unknown type'}, ${bytes(fileSize)}, state: complete).\nLocal path: ${done.filename}\nPass download_id:${done.id} to upload to attach this file to a form.`,
        label: `Downloaded ${clip(base, 36)} (${bytes(fileSize)})`,
      };
    }

    case 'clipboard': {
      const action = String(a.action || '').toLowerCase();
      if (!['copy', 'read', 'write', 'paste', 'clear'].includes(action)) {
        throw new Error('clipboard action must be copy, read, write, paste, or clear.');
      }
      if (action === 'clear') {
        resetClipboard();
        return { text: 'Cleared agent clipboard.', label: 'Cleared clipboard' };
      }
      if (action === 'read') {
        if (a.system) {
          let txt = '';
          if (CAN_DEBUG) {
            const id = await resolveTab(a);
            await ready(id);
            txt = await withFocus(id, async () => {
              const out = await clipboardWithin(cdp(id, 'Runtime.evaluate', { expression: 'navigator.clipboard.readText()', awaitPromise: true, returnByValue: true, userGesture: true }),
                'Reading the system clipboard', 'Use the agent clipboard (clipboard read without system), or read the text from the page.');
              if (out.exceptionDetails) throw new Error('System clipboard read failed: ' + (out.exceptionDetails.exception?.description || out.exceptionDetails.text));
              return String(out.result?.value ?? '');
            });
          } else {
            if (!(await chrome.permissions.contains({ permissions: ['clipboardRead'] }))) {
              throw new Error('Reading the system clipboard needs clipboard access, which the user has not allowed. It is asked for when they send a message (or about:addons › TuffAgent › Permissions). The agent clipboard (clipboard read without system) works without it.');
            }
            txt = await clipboardWithin(navigator.clipboard.readText(), 'Reading the system clipboard', 'Use the agent clipboard (clipboard read without system), or read the text from the page.');
          }
          // A page's Copy button for a key: nothing around it says what it is. From no site, so using it asks.
          const one = txt.trim();
          if (one.length >= 16 && one.length <= 4096 && !/\s|:\/\//.test(one) && globalThis.TuffSecrets.opaque(one)) { await SECRETS.ready; SECRETS.keep(one, 'copied secret'); }
          return { text: `System clipboard text (${txt.length} chars):\n${clip(txt, 8000)}`, label: `Read system clipboard (${txt.length} chars)` };
        }
        if (!agentClipboard.kind) return { text: 'Agent clipboard is empty.', label: 'Clipboard empty' };
        if (agentClipboard.kind === 'image') {
          return { text: `Agent clipboard holds an image (${agentClipboard.imageWidth}×${agentClipboard.imageHeight} PNG, source: ${agentClipboard.source}).`, label: `Clipboard image (${agentClipboard.imageWidth}×${agentClipboard.imageHeight})` };
        }
        return { text: `Agent clipboard text (${agentClipboard.text.length} chars, source: ${agentClipboard.source}):\n${clip(agentClipboard.text, 8000)}`, label: `Read clipboard (${agentClipboard.text.length} chars)` };
      }
      if (action === 'write') {
        const html = a.html != null ? String(a.html) : a.markdown != null ? mdToHtml(a.markdown) : null;
        const text = a.text != null ? String(a.text) : html ? htmlToText(html) : '';
        if (!text && !html) throw new Error('clipboard write needs text, markdown, or html.');
        agentClipboard = { kind: 'text', text, html, imageDataUrl: null, imageWidth: 0, imageHeight: 0, source: 'write', updatedAt: Date.now() };
        return { text: `Wrote ${html ? 'formatted ' : ''}text (${text.length} chars) to agent clipboard${a.system ? await systemClipboardWrite(text) : ''}.`, label: `Wrote clipboard (${text.length} chars)` };
      }
      if (action === 'copy') {
        const id = await resolveTab(a);
        const at = await FR.place(id, a);
        const res = await cs(at, 'clipboardCopy', { ref: a.ref, target: a.target, near: a.near, nth: a.nth, selector: a.selector, kind: a.kind });
        if (!res) throw new Error('Page is navigating; nothing was copied.');
        if (res.rect) res.rect = await FR.rectToTop(at, res.rect);
        if (res.kind === 'text') {
          // Out of a password field: the model gets a placeholder for it.
          if (res.secret) {
            await SECRETS.ready;
            const e = SECRETS.keep(res.text, res.secret, siteOfUrl((typeof at === 'object' ? at.url : '') || (await chrome.tabs.get(id)).url));
            return { text: `${res.source} holds a secret, which you can use as ${SECRETS.placeOf(e.name)}.`, label: `Picked up the ${SECRETS.spoken(e.name)} (hidden)` };
          }
          agentClipboard = { kind: 'text', text: res.text, html: null, imageDataUrl: null, imageWidth: 0, imageHeight: 0, source: res.source || 'page', updatedAt: Date.now() };
          return { text: `Copied text (${res.text.length} chars) from ${res.source} into agent clipboard${a.system ? await systemClipboardWrite(res.text) : ''}:\n${clip(res.text, 1000)}`, label: `Copied ${res.text.length} chars` };
        }
        if (res.kind === 'image') {
          agentClipboard = { kind: 'image', text: '', html: null, imageDataUrl: res.dataUrl, imageWidth: res.width || 0, imageHeight: res.height || 0, source: res.source || 'canvas', updatedAt: Date.now() };
          return { text: `Copied image (${res.width}×${res.height} PNG) from ${res.source} into agent clipboard.`, label: `Copied image (${res.width}×${res.height})` };
        }
        // Crop clean PNG of an <img> or tainted <canvas>
        const shot = await captureView(id, { detail: 'high', labels: false, crop: res.rect, register: false, to_clipboard: true });
        return { text: `Copied image (${agentClipboard.imageWidth}×${agentClipboard.imageHeight} PNG) from ${res.source} into agent clipboard.`, label: `Copied image (${agentClipboard.imageWidth}×${agentClipboard.imageHeight})`, metrics: shot.metrics };
      }
      // action === 'paste'
      const id = await resolveTab(a);
      const text = await pasteContent(id, { ...a, from_clipboard: !a.text && !a.html && !a.markdown ? true : undefined, clipboard: a.system ? true : undefined });
      return { text: await afterAction(id, t0, text), label: firstLine(text) };
    }

    case 'table': {
      const id = await resolveTab(a);
      const action = String(a.action || '').toLowerCase();
      if (action === 'read') {
        if (a.from_row != null) {
          // Reads run in parallel, and two of these would scroll one grid against each other: one at a time per tab.
          const before = tableCollects.get(id) || Promise.resolve();
          const mine = before.catch(() => {}).then(() => collectTable(id, a));
          tableCollects.set(id, mine);
          const s = await mine.finally(() => { if (tableCollects.get(id) === mine) tableCollects.delete(id); });
          return { text: s, label: `Read table${a.table ? ` ${a.table}` : ''} from row ${a.from_row}` };
        }
        const s = await cs(id, 'tableRead', { table: a.table, maxRows: a.max_rows || 100 });
        return { text: s ?? 'Page is navigating; try again.', label: `Read table${a.table ? ` ${a.table}` : 's'}` };
      }
      if (action === 'write') {
        const s = await cs(id, 'tableWrite', { table: a.table, edits: a.edits });
        if (s == null) throw new Error('Page is navigating; try again.');
        return { text: await afterAction(id, t0, s), label: firstLine(s) };
      }
      throw new Error('table action must be "read" or "write".');
    }

    case 'ask_user': {
      const questions = cleanQuestions(a);
      if (askMode() === 'off') return { text: 'Nobody was asked: Full Access is on, and the user isn\'t there to answer. Go on with the most sensible choice for each question, and say in your answer which you made. Don\'t ask again.', label: 'Went on without asking' };
      if (!agent.ask) throw new Error('There is no one to ask right now. Go on with the most sensible choice and say which you made, or stop and say what you need.');
      const answers = await agent.ask(questions);
      const n = questions.length;
      return {
        text: answerText(questions, answers),
        label: answers ? `You answered ${n > 1 ? `${n} questions` : 'a question'}` : 'You skipped the question' + (n > 1 ? 's' : ''),
        asked: { questions, answers: answers || null },
      };
    }

    case 'ask_secret': {
      const ask = SECRETS.cleanAsk(a);
      if (!agent.askSecret) throw new Error('There is no one to ask for a secret in this run. Go on without it, or request_help.');
      const id = await resolveTab(a).catch(() => null), tab = id == null ? null : await chrome.tabs.get(id).catch(() => null), url = tab?.url || '';
      const site = siteOfUrl(url), values = await agent.askSecret({ ...ask, site: /^https?:/.test(url) ? hostOf(url) : '', tab, open: !SAFE_URL.test(url) && !!site });
      const given = ask.secrets.map((label, i) => [label, String(values?.[i] ?? '')]).filter(([, v]) => v);
      const asked = { secret: true, questions: ask.secrets.map((question) => ({ question, options: [] })), answers: given.length ? ask.secrets.map((l) => ({ picked: [], other: given.some(([x]) => x === l) ? 'Hidden' : '' })) : null };
      if (!given.length) return { text: 'The user gave nothing. Don\'t ask for it in the chat: go on without it, or say what you need it for.', label: 'You skipped it', asked };
      await SECRETS.ready;
      return { text: given.map(([label, v]) => `${label}: ${SECRETS.placeOf(SECRETS.keep(v, label, site).name)}`).join('\n'), label: `You gave ${given.length > 1 ? `${given.length} secrets` : 'a secret'}`, asked };
    }

    case 'sign_in': {
      signingIn = true;
      try { return await signInStep(a, t0); } finally { signingIn = false; }
    }

    case 'fill_saved': {
      if (!agent.saved) throw new Error('fill_saved is off: the user hasn\'t connected 1Password. request_help if a card is needed.');
      const id = await resolveTab(a), state = { tabId: id };
      const r = await fillSaved(a, { saved: agent.saved, agreed: savedOk, page: cs, sleep, unattended: askMode() === 'off', ...docsOf(id) });
      return { text: await afterAction(id, t0, r.text, state), label: r.label };
    }

    case 'request_help': {
      const reason = String(a.reason || '').trim();
      const needed = String(a.needed_from_user || '').trim();
      if (!reason || !needed) throw new Error('request_help needs both reason and needed_from_user.');
      return {
        text: `Waiting for user input.\nReason: ${reason}\nNeeded from user: ${needed}`,
        label: 'Waiting for user',
        requestHelp: { reason, needed_from_user: needed },
      };
    }

    case 'output_file': {
      const r = validateTextOutput(a);
      if (r.error) throw new Error(r.error);
      const f = r.file;
      // upload output_file attaches it by name.
      madeFiles.delete(f.name);
      madeFiles.set(f.name, f);
      if (madeFiles.size > MADE_MAX) madeFiles.delete(madeFiles.keys().next().value);
      return {
        text: `Created output file "${f.name}" (${f.mime}, ${formatBytes(f.bytes)}, ${f.lines} line${f.lines === 1 ? '' : 's'}). It will be presented to the user with a preview and download button at the end of your reply.`,
        label: `Created ${f.name} (${formatBytes(f.bytes)})`,
        outputFile: f,
      };
    }

    case 'consult': {
      const cfg = agent.consult;
      if (!cfg) throw new Error('consult is turned off. Turn it on in Settings, or work this out yourself.');
      // Attachments are captured here, in the page's own tab, and go only to the expert.
      const capture = async (spec) => {
        const id = await resolveTab({ [TOOL]: 'consult' });
        const [, s] = normalize('screenshot', spec);
        s[TOOL] = 'screenshot';
        let crop = validateRegion(s.region);
        const hasEl = ['ref', 'target', 'selector'].some((k) => s[k] != null);
        if (!crop && hasEl) {
          const at = await FR.place(id, s);
          crop = await FR.rectToTop(at, await cs(at, 'elementRect', s));
          if (!crop) throw new Error('Page is navigating; no screenshot was taken.');
        }
        const shot = await captureView(id, { detail: s.detail || (crop ? 'high' : 'normal'), labels: false, crop, register: false });
        const what = s.region ? `area ${crop.w}×${crop.h} CSS px at origin (${crop.x}, ${crop.y})`
          : s.ref ? `element ${s.ref}${crop ? ` (${crop.w}×${crop.h} CSS px at origin (${crop.x}, ${crop.y}))` : ''}`
          : s.target ? `element “${clip(s.target, 40)}”` : s.selector ? `element ${clip(s.selector, 40)}` : 'the visible viewport';
        const dim = shot.view ? ` (${shot.view.width}×${shot.view.height} image)` : '';
        // The expert answers "where" in this image's pixels, and the agent never
        // sees the image: as a view of its own, those pixels can be aimed at as
        // they are (space:"image"), with the usual stale-view refusal. Without it
        // the agent converted twelve route points to CSS by hand, from a scale it
        // had guessed. Only the registry gains an entry: no click rings are drawn
        // on the expert's copy and no snapshot delta leans on it.
        const view_id = shot.view ? views.add(shot.view, shot.image).view_id : undefined;
        return {
          url: shot.image,
          caption: `${crop ? 'area screenshot of' : 'screenshot of'} ${what}${dim}`,
          view_id,
          ...(shot.view ? { width: shot.view.width, height: shot.view.height } : {}),
        };
      };
      const pageText = async ({ selector, maxChars, meta } = {}) => {
        const id = await resolveTab({ [TOOL]: 'consult' });
        const tab = await chrome.tabs.get(id);
        if (meta) return { text: '', title: tab.title || '', url: tab.url || '' };
        const pdf = await pdfTabOf(id);
        const t = pdf ? await pdfGetText(pdf, { maxChars }, callSignal()) : await cs(id, 'text', { maxChars, selector });
        return { text: t ?? '', title: tab.title || '', url: tab.url || '' };
      };
      return runConsult(a, { cfg, capture, pageText, signal: callSignal(), onProgress: hooks.onProgress });
    }

    case 'surface_inspect': {
      const id = await resolveTab(a);
      const info = await cs(id, 'surfaceInspect', a);
      if (!info) throw new Error('Page is navigating; no surface was inspected.');
      let text = clip(JSON.stringify(info), 12000), image, imageText, metrics;
      if (a.view === 'full') {
        const crop = info.region && info.scale
          ? {
            x: info.rect.x + info.region.x * info.scale.x,
            y: info.rect.y + info.region.y * info.scale.y,
            w: info.region.w * info.scale.x,
            h: info.region.h * info.scale.y,
          }
          : info.rect;
        const shot = await captureView(id, { detail: a.detail || 'normal', labels: false, crop });
        text += `\n\n${shot.text}`; image = shot.image; imageText = shot.imageText; metrics = shot.metrics;
      }
      return { text, image, imageText, metrics, label: `Inspected ${info.kind} (${a.operation || 'info'})` };
    }

    case 'run_js': {
      const id = await resolveTab(a);
      const code = String(a.code || '');
      // Best effort: code that submits, sends or clicks past the click approval asks too.
      const does = askMode() ? jsAsks(code, askMode()) : '';
      if (does) await askUser(id, `Run JavaScript that ${does}`, `The user denied running JavaScript that ${does}, so it did not run.`);
      let frameIds;
      if (a.frame) {
        const want = String(a.frame).toLowerCase();
        const frames = (await chrome.webNavigation.getAllFrames({ tabId: id })) || [];
        const ruled = (x) => (agent.siteRules?.length ? chainRule(frames, x.frameId, (u) => siteRuleFor(agent.siteRules, u)) : null);
        const byUrl = frames.find((x) => x.frameId !== 0 && (String(x.frameId) === want || x.url.toLowerCase().includes(want)));
        const names = byUrl ? new Map() : await frameNames(id, frames.filter((x) => x.frameId && !ruled(x)).map((x) => x.frameId));
        const f = byUrl || frames.find((x) => x.frameId !== 0 && names.get(x.frameId)?.toLowerCase().includes(want));
        // Frames of one site share the start of their URL: the end is what tells them apart.
        const say = (x) => `${names.get(x.frameId) ? `"${clip(names.get(x.frameId), 40)}" ` : ''}${x.url.length > 80 ? `${x.url.slice(0, 40)}…${x.url.slice(-39)}` : x.url}`;
        if (!f) throw new Error(`No frame matches "${a.frame}". Frames: ${frames.filter((x) => x.frameId).map(say).join(' | ') || 'none (run it without frame)'}`);
        const r = ruled(f);
        if (r) throw new Error(`That frame is from ${r.host}. ${r.rule === 'blocked' ? blockedText(r.host) : readOnlyText(r.host, 'run_js')}`);
        frameIds = [f.frameId];
      }
      if (await veilCards(id, null, true)) throw new Error('A field on this page holds a secret you typed by its placeholder, and a script could read it, so run_js is off here until that form is gone. Nothing ran. Use find, read_page, click and type.');
      const jsId = `${Date.now().toString(36)}.${++jsSeq}`;
      liveJs.set(jsId, { id: jsId, tabId: id, frameIds });
      // A snippet that waits on the user (a clipboard read opens a browser "Paste"
      // prompt) held one run for 155 s. Past RUN_JS_TIMEOUT_MS it is stopped in the page.
      let jsTimer;
      const timedOut = new Promise((_, reject) => { jsTimer = setTimeout(() => reject(Object.assign(new Error(`run_js was still waiting after ${RUN_JS_TIMEOUT_MS / 1000} s, so it was stopped. Code that waits on the user (navigator.clipboard.readText, a permission prompt, a dialog) never returns here: do that another way.`), { jsTimeout: true })), RUN_JS_TIMEOUT_MS); });
      try {
        return await Promise.race([timedOut, (async () => {
        // Trusted mode already holds the debugger: evaluate there first (no CSP/Trusted Types).
        let r = null, cdpErr = null;
        const sent = {};
        // Injected instead only when the evaluation was never sent (attaching failed):
        // once sent, the code may be running, and a second copy would run it twice.
        if (agent.trusted && !frameIds) r = await jsCdp(id, code, jsId, sent).catch((e) => { if (sent.started) throw e; cdpErr = e; return null; });
        if (!r) {
          try {
            const inject = () => chrome.scripting.executeScript({
              target: frameIds ? { tabId: id, frameIds } : { tabId: id }, world: 'MAIN', args: [code, String(jsScope), JS_NAMES, jsId],
              func: async (code, scopeSrc, names, jsId) => {
                const ser = (v) => {
                  if (v === undefined) return 'undefined';
                  if (typeof v === 'function') return String(v).slice(0, 500);
                  if (v instanceof Node) return (v.outerHTML || v.textContent || String(v)).slice(0, 4000);
                  try { const s = JSON.stringify(v, (k, x) => (x instanceof Node ? `<${x.nodeName.toLowerCase()}>` : x), 1); return s === undefined ? String(v) : s; }
                  catch { return String(v); }
                };
                let f, scope;
                try { scope = new Function(`return (${scopeSrc})`)(); } catch { return { csp: 1 }; }
                try { f = new Function(...names, `return (async () => (${code}\n))()`); }
                catch (e) {
                  if (e instanceof SyntaxError) {
                    try { f = new Function(...names, `return (async () => {${code}\n})()`); }
                    catch (e2) { return e2 instanceof SyntaxError ? { err: 'SyntaxError: ' + e2.message } : { csp: 1 }; }
                  } else return { csp: 1 };
                }
                const sc = scope(jsId);
                try {
                  const v = await Promise.race([f(...sc.vals), sc.stopped]);
                  return v === sc.mark ? { err: 'Stopped' } : { ok: ser(v) };
                } catch (e) { return { err: String(e?.stack || e).slice(0, 1500) }; }
                finally { sc.done(); }
              },
            });
            [{ result: r } = {}] = await (agent.trusted ? withFocus(id, inject) : inject());
          } catch (e) { const f = friendly(e); if (f) throw f; }
          if (r?.csp && frameIds) throw new Error('That frame blocks eval (CSP); run_js without frame can still reach same-origin frames.');
          if (r?.csp) {
            // Page CSP blocks eval — fall back to the DevTools protocol.
            if (cdpErr) throw new Error(`Page blocks eval and DevTools failed: ${cdpErr.message}`);
            if (!CAN_DEBUG) throw new Error('This page blocks eval (CSP), so run_js cannot run here. Use read_page, find and the other tools instead.');
            r = await jsCdp(id, code, jsId);
            if (!agent.trusted) await detach(id);
          }
        }
        if (r?.err) throw new Error(r.err + jsHint(r.err));
        return { text: await afterAction(id, t0, clip(r?.ok ?? 'undefined', 12000)), label: 'Ran JavaScript' };
        })()]);
      } catch (e) {
        if (e?.jsTimeout) await stopJs(liveJs.get(jsId)).catch(() => {});
        throw e;
      } finally { clearTimeout(jsTimer); liveJs.delete(jsId); }
    }

    case 'bookmarks': {
      const fmt = (b) => `[${b.id}] ${clip(b.title || '(untitled)', 70)}${b.url ? ' — ' + clip(b.url, 90) : ' (folder)'}`;
      switch (a.action) {
        case 'search': {
          const res = (await chrome.bookmarks.search(a.query || '')).slice(0, 40);
          return { text: res.map(fmt).join('\n') || 'No bookmarks found.', label: `Found ${res.length} bookmark${res.length === 1 ? '' : 's'}` };
        }
        case 'recent': {
          const res = await chrome.bookmarks.getRecent(25);
          return { text: res.map(fmt).join('\n') || 'No bookmarks.', label: 'Read recent bookmarks' };
        }
        case 'tree': {
          const roots = a.parent_id ? await chrome.bookmarks.getSubTree(a.parent_id) : await chrome.bookmarks.getTree();
          const out = [];
          const walk = (n, d) => {
            if (out.length > 400) return;
            if (n.title || n.url) out.push('  '.repeat(d) + fmt(n));
            for (const c of n.children || []) walk(c, d + (n.title ? 1 : 0));
          };
          roots.forEach((r) => walk(r, 0));
          return { text: clip(out.join('\n'), 14000) || 'Empty.', label: 'Read bookmarks' };
        }
        case 'create': {
          if (askMode() === 'all') await askUser(null, `Add the bookmark “${clip(String(a.title || a.url || ''), 60)}”`, 'The user denied adding the bookmark, so nothing was added.');
          const b = await chrome.bookmarks.create({ title: a.title, url: a.url ? toUrl(a.url) : undefined, parentId: a.parent_id });
          return { text: `Created ${fmt(b)}`, label: `Bookmarked “${clip(b.title, 30)}”` };
        }
        case 'remove': {
          if (askMode()) {
            const [b] = await chrome.bookmarks.get(String(a.id));
            await askUser(null, `Delete the bookmark “${clip(b?.title || b?.url || String(a.id), 60)}”`, 'The user denied deleting the bookmark, so it is still there.');
          }
          await chrome.bookmarks.remove(String(a.id));
          return { text: `Removed bookmark ${a.id}`, label: 'Removed bookmark' };
        }
      }
      throw new Error('Unknown bookmarks action');
    }

    case 'history_search': {
      if (a.source === 'chats') {
        const { chats: index = [] } = await chrome.storage.local.get('chats');
        const since = Date.now() - (a.days || 365) * 864e5;
        const current = typeof agent.chatId === 'function' ? agent.chatId() : agent.chatId;
        const metas = index.filter((c) => c.id !== current && (c.updated || c.created || 0) >= since).slice(0, 200);
        const got = metas.length ? await chrome.storage.local.get(metas.map((c) => 'chat:' + c.id)) : {};
        const found = recallChats(metas.map((c) => ({ ...c, ...(got['chat:' + c.id] || {}) })), a.query, { max: Math.max(1, Math.min(+a.max_results || 5, 10)) });
        return { text: found.length ? `Earlier chats (not this one), best match first:\n${found.join('\n')}` : 'No earlier chat matches.', label: `Found ${found.length} past chat${found.length === 1 ? '' : 's'}` };
      }
      const res = await chrome.history.search({
        text: a.query || '', maxResults: Math.min(a.max_results || 30, 100),
        startTime: Date.now() - (a.days || 30) * 864e5,
      });
      const text = res.map((h) => `${clip(h.title || '(untitled)', 70)} — ${clip(h.url, 90)} · ${ago(h.lastVisitTime)} · ${h.visitCount} visits`).join('\n');
      return { text: text || 'No history matches.', label: `Found ${res.length} history item${res.length === 1 ? '' : 's'}` };
    }

    case 'downloads': {
      const q = { orderBy: ['-startTime'], limit: Math.max(1, Math.min(+a.limit || 10, 50)) };
      if (agent.lockedTabId != null && agent.lockedAt) q.startedAfter = new Date(agent.lockedAt).toISOString();
      const list = await chrome.downloads.search(q);
      return { text: list.map(fmtDownload).join('\n') || 'No downloads.', label: `Found ${list.length} download${list.length === 1 ? '' : 's'}` };
    }

    case 'paste': {
      const id = await resolveTab(a);
      const text = await pasteContent(id, a);
      return { text: await afterAction(id, t0, text), label: firstLine(text) };
    }

    case 'menu': {
      const id = await resolveTab(a);
      if (agent.trusted) await ready(id);
      const path = (Array.isArray(a.path) ? a.path : String(a.path || '').split(/\s*[>›]\s*/)).map(String).filter(Boolean);
      if (!path.length) throw new Error('menu needs a path');
      await approveRisk(id, a, path.at(-1));
      let diff = '';
      const notes = [];
      let prefetched = null;
      for (let i = 0; i < path.length; i++) {
        let p = prefetched;
        prefetched = null;
        if (!p) try { p = await cs(id, 'menuFind', { label: path[i], strict: true }); }
        catch (e) {
          // If step 0 missed while a stray context/popup menu was left open, dismiss it and retry once.
          if (i === 0 && /Open menu has:/.test(e.message || '')) {
            await (agent.trusted ? cdpKeys(id, 'Escape') : cs(id, 'key', { keys: 'Escape' })).catch(() => {});
            await cs(id, 'quiet', 60, 250).catch(() => {});
            try {
              p = await cs(id, 'menuFind', { label: path[0], strict: true });
            } catch (e2) {
              e = e2;
            }
          }
          // The menu is open but the item sits in one of its submenus (Docs moved "Table of
          // contents" under Insert › Page elements): look inside them, exact label only.
          if (!p && i && /No visible menu item matching/.test(e.message || '')) {
            for (const sub of (await cs(id, 'menuSubs').catch(() => null)) || []) {
              if (agent.trusted) await mouseEv(id, 'mouseMoved', sub.x, sub.y, {});
              else await cs(id, 'hover', { ref: sub.ref, fast: true });
              await cs(id, 'quiet', 60, 300);
              const hit = await cs(id, 'menuHas', { label: path[i] });
              if (hit?.exact) { p = hit; notes.push(` (“${path[i]}” is under “${sub.name}”)`); break; }
            }
          }
          if (!p) {
            // Don't leave half-opened menus behind: they swallow the next keys and clicks.
            if (i) await (agent.trusted ? cdpKeys(id, `Escape*${i}`) : cs(id, 'key', { keys: `Escape*${i}` })).catch(() => {});
            let docsHint = '';
            if (i === 0 && /\b(?:table|merge|unmerge|row|column|cell)\b/i.test(path.join(' '))) {
              const menuTab = await chrome.tabs.get(id).catch(() => null);
              if (packsForUrl(menuTab?.url).some((pk) => pk.id === 'gdocs')) {
                docsHint = ' Google Docs has no top-level "Table" menu — table commands live under ["Format", "Table", ...] (e.g. ["Format", "Table", "Merge cells"]), or use gdocs_table / gdocs_command.';
              }
            }
            throw new Error(`${e.message}${i ? ` (closed the menu after “${path.slice(0, i).join(' › ')}”)` : ''}${docsHint}`);
          }
        }
        if (!p) throw new Error('Page is navigating; try again.');
        const used = p.desc.match(/ \(no exact match for .*\)$/);
        if (used) notes.push(used[0]);
        const last = i === path.length - 1;
        let openedByHover = false;
        if (agent.trusted) {
          await mouseEv(id, 'mouseMoved', p.x, p.y, {});
          if (!last) {
            await cs(id, 'quiet', 50, 200);
            const next = await cs(id, 'menuHas', { label: path[i + 1] });
            openedByHover = !!next;
            if (next && typeof next === 'object' && next.x != null) prefetched = next;
          }
          if (!openedByHover) await cdpClick(id, p.x, p.y);
        } else {
          if (!last) {
            await cs(id, 'hover', { ref: p.ref, fast: true });
            const next = await cs(id, 'menuHas', { label: path[i + 1] });
            openedByHover = !!next;
            if (next && typeof next === 'object' && next.x != null) prefetched = next;
          }
          if (!openedByHover) await cs(id, 'click', { ref: p.ref });
        }
        // Submenus open on hover/click; wait until the DOM settles before the next label.
        // If hover already found the next item, skip the extra quiet wait too.
        if (last) diff = await settleAfter(id, t0, 60, 700);
        else if (!openedByHover) await cs(id, 'quiet', 60, 450);
      }
      const text = `Clicked ${path.join(' › ')}${notes.length ? notes.join('') : ''}` + diff;
      return { text: await afterAction(id, t0, text), label: `Clicked ${clip(path.join(' › '), 70)}` };
    }

    case 'dialog': {
      const id = await resolveTab(a);
      const action = String(a.action || '').toLowerCase();
      if (action !== 'accept' && action !== 'dismiss') throw new Error('dialog needs action "accept" or "dismiss". Nothing was changed.');
      const accept = action === 'accept';
      // Accepting "Delete this? It can't be undone" is the delete itself.
      const approveDialog = async (d) => {
        if (accept && askMode() && dialogAsks(d, askMode())) {
          await askUser(id, `Accept the ${KIND[d.type] || d.type} dialog “${clip(String(d.message || '').trim(), 80)}”`, 'The user denied accepting the dialog, so it is still open: dismiss it or leave it.');
        }
      };
      if (!CAN_DEBUG) {
        const d = fxDialogs.get(id);
        if (!d) throw new Error('No page dialog is waiting for an answer in this tab. Nothing was changed.');
        await approveDialog(d);
        fxDialogs.delete(id);
        if (!accept) return { text: `Left the ${d.type} answered with cancel.`, label: 'Dismissed dialog' };
        const allow = { type: d.type, message: d.message, text: a.text };
        // In the document that asked: a frame has its own dialog functions.
        if (d.frameId) await chrome.scripting.executeScript({ target: { tabId: id, frameIds: [d.frameId] }, func: (x) => window.__tuff?.allowDialog(x), args: [allow] });
        else await cs(id, 'allowDialog', allow);
        return { text: `The next ${d.type} with this message will be accepted${a.text != null ? ` with “${clip(String(a.text), 80)}”` : ''}. Repeat the action that opened it.`, label: 'Allowed dialog' };
      }
      const d = dialogs.get(id);
      if (!d) throw new Error('No page dialog is open in this tab (it may have been answered already). Nothing was changed.');
      await approveDialog(d);
      const kind = KIND[d.type] || d.type;
      const answer = accept && d.type === 'prompt' ? String(a.text ?? d.defaultPrompt ?? '') : undefined;
      try { await chrome.debugger.sendCommand({ tabId: id }, 'Page.handleJavaScriptDialog', { accept, ...(answer != null ? { promptText: answer } : {}) }); }
      catch (e) {
        // It closed on its own: remembered as open, it would refuse every later call on this tab.
        if (!/no dialog is showing/i.test(String(e?.message || e))) throw e;
        dialogs.delete(id);
        return { text: await afterAction(id, t0, `The ${kind} dialog had already closed by itself, so it was not answered. The page can be used again.`), label: 'Dialog already closed' };
      }
      dialogs.delete(id);
      let text = `${accept ? 'Accepted' : 'Dismissed'} the ${kind} dialog “${clip(String(d.message || '').trim(), 120)}”${answer != null ? ` with “${clip(answer, 80)}”` : ''}.`;
      text += await settleAfter(id, t0).catch(() => '');
      return { text: await afterAction(id, t0, text), label: `${accept ? 'Accepted' : 'Dismissed'} ${kind} dialog` };
    }

    case 'read_context': {
      const r = findFile(agent.contextFiles || [], a.name ?? a.file ?? a.path);
      if (r.error) throw new Error(r.error);
      const f = r.file;
      // Still in full further up this run (the panel never trims these mid-run).
      if (agent.contextRead.has(f.id)) return { text: `"${f.name}" was already read in this run and is unchanged: its full text is in the earlier read_context result. Use that.`, label: `Already read ${f.name}` };
      // A picked file (PDF or text): its text is pulled out the first time it is read this run.
      // A scanned PDF's pages come back as pictures too (they aren't kept with the file).
      let scans = null;
      if (f.user && f.content == null) {
        const got = await userFileText(f.name, callSignal());
        if (typeof got === 'string') f.content = got;
        else { f.content = got.text; scans = got.images; }
      }
      agent.contextRead.add(f.id);
      return { text: readText(f), label: `Read ${f.name}`, context: f.name,
        ...(scans?.length ? { image: scans[0].url, imageText: scans[0].text, images: scans } : {}) };
    }

    case 'checklist': {
      const res = plan.apply(a);
      const text = plan.format(res.miss);
      return { text, label: firstLine(text), ...(res.userInputNeeded ? { userInputNeeded: true } : {}) };
    }

    case 'wait': {
      if (a.stable) return waitStable(await resolveTab(a), a);
      if (a.url) {
        const id = await resolveTab(a);
        const want = String(a.url);
        const cap = Math.min(+a.timeout_ms || 5000, WAIT_MAX);
        const deadline = performance.now() + cap;
        const cur = (await chrome.tabs.get(id).catch(() => null))?.url || '';
        if (cur.includes(want)) return { text: `URL already contains "${want}" (${cur})`, label: `URL matches “${clip(want, 30)}”` };
        while (performance.now() < deadline) {
          if (halted()) throw stoppedError();
          await sleep(150);
          const u = (await chrome.tabs.get(id).catch(() => null))?.url || '';
          if (u.includes(want)) return { text: `URL now contains "${want}" (${u})`, label: `URL matched “${clip(want, 30)}”` };
        }
        const finalUrl = (await chrome.tabs.get(id).catch(() => null))?.url || '';
        return { text: `Timed out waiting for URL to contain "${want}" (still at ${finalUrl})`, label: `Timed out waiting for URL` };
      }
      if (a.idle) {
        const id = await resolveTab(a);
        const cap = Math.min(+a.timeout_ms || 5000, WAIT_MAX);
        const end = performance.now() + cap;
        const still = await netIdle(id, cap);
        const w = await acrossDocs(id, Math.max(100, end - performance.now()), (left) => cs(id, 'waitFor', { idle: true, timeout: left }));
        if (still.length) {
          const names = [...new Set(still.map((r) => r.key.replace(/^\w+:\/\/[^/]+/, '') || r.key))];
          return { text: `Timed out after ${cap / 1000}s: ${still.length === 1 ? 'a request is' : `${still.length} requests are`} still open (${clip(names.slice(0, 5).join(', '), 300)}${names.length > 5 ? ', …' : ''}).${w.note}`, label: 'Timed out: requests still open' };
        }
        const s = w.value ?? `Timed out after ${cap / 1000}s: the page was still loading another document.`;
        return { text: s + w.note, label: w.value == null ? 'Timed out waiting for idle' : 'Page idle' };
      }
      if (a.text || a.selector) {
        const id = await resolveTab(a);
        const cap = Math.min(+a.timeout_ms || 5000, WAIT_MAX);
        const q = { text: a.text, selector: a.selector, gone: !!a.gone };
        // Text counts as on the page when a cross-origin frame of it shows it.
        const w = await acrossDocs(id, cap, (left) => (a.text && !a.selector && FR.any(id) ? waitWithFrames(id, { ...q, timeout: left }) : cs(id, 'waitFor', { ...q, timeout: left })));
        const s = w.value ?? `Timed out waiting for ${a.gone ? 'the page to drop ' : ''}${JSON.stringify(String(a.text ?? a.selector))}: after ${cap / 1000}s the page was still loading another document.`;
        return { text: s + w.note, label: firstLine(s) };
      }
      const ms = fixedWait(a);
      // Long "just in case" waits (after a share, a save, a failed read) cost
      // a run 10–25s each. A known duration (a video's next stop) is fine.
      if (ms > FIXED_WAIT_FREE && !String(a.reason ?? '').trim()) {
        throw new Error(`No wait happened: fixed waits over ${FIXED_WAIT_FREE / 1000}s need reason, naming the duration the page shows (e.g. "video at 1:10, next question at 2:34" → ms 84000). To wait for something to appear or finish, use wait with text, selector, url, idle or stable and timeout_ms; it returns as soon as that happens.`);
      }
      await sleep(ms);
      return { text: `Waited ${ms}ms`, label: `Waited ${spanLabel(ms)}` };
    }
  }
  if (isMcpTool(name)) return runMcp(name, a);
  if (isMore(name)) return { text: moreText(name, a), label: `Looked up ${a.tool}` };
  const pack = packOf(name);
  if (pack) return pack.exec(name, a, API);
  throw new Error(`Unknown tool ${name}`);
}

// Encrypted on the way, or never leaving this network.
const SAFE_URL = /^(?:https:|http:\/\/(?:localhost|127\.|10\.|192\.168\.|\[::1\]|[^/]+\.local\b))/i;

// ── sign_in (signin.js) ──
let signingIn = false;
// A tab's documents that may hold a form, and the addresses from the page down to each.
const docsOf = (id) => ({
  // Frames the user's site rules leave alone have no place here.
  places: async () => { await FR.scan(id); return [id, ...FR.live(id).filter((f) => !FR.ruleOf(f))]; },
  urls: async (at) => { const out = []; for (let f = typeof at === 'object' ? at : null; f; f = f.parent) out.unshift(f.url); return [(await chrome.tabs.get(id)).url || '', ...out]; },
});
async function signInStep(a, t0) {
  if (!agent.logins) throw new Error('sign_in is off: the user hasn\'t connected 1Password or Bitwarden. request_help if they must sign in.');
  const id = await resolveTab(a), state = { tabId: id };
  let r;
  try {
    r = await signIn(a, {
      logins: agent.logins, allowed: loginOk, sleep, page: cs, unattended: askMode() === 'off' || !!agent.signsAlone?.(),
      loading: async () => (await chrome.tabs.get(id)).status === 'loading',
      ...docsOf(id),
    });
  } catch (e) {
    if (e?.name === 'AbortError' || e?.code === 'DIALOG_OPEN') throw e;
    // What the page says about it, read once the password is out of it.
    throw Object.assign(new Error(e.message + (/still there/.test(e.message) ? await quickSnapshot(id) : '')), { code: e.code });
  }
  const text = await afterAction(id, t0, r.text, state);
  return { text: text.includes('\nPage now:') ? text : text + await quickSnapshot(state.tabId || id), label: r.label };
}
// What a run shows of itself to the agent that started it: its page now, and the tabs it has worked in.
// Not while signing in: a code stands in its field as plain text.
export async function runView() {
  const no = () => { if (signingIn) throw new Error('It is signing in, so the page can’t be shown. Try again in a moment.'); };
  no();
  const id = agent.tabId, tabs = [];
  for (const tabId of new Set([id, ...agent.touched])) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (t && /^https?:/.test(t.url || '')) tabs.push({ title: t.title || '', url: t.url, ...(tabId === id ? { now: true } : {}) });
  }
  if (!tabs.some((t) => t.now)) throw new Error('No web page is open in its tab.');
  let { image } = await captureView(id, { labels: false, register: false });
  // More than goes to the agent in one message.
  if (image?.length > 800000) ({ image } = await captureView(id, { labels: false, register: false, detail: 'fast' }));
  no();
  return { image, tabs };
}

// ── What the run is buying ──
// Pictures of the products it put in a cart, for the card an agent's app shows the user
// with a payment. Kept only where agent.goods is a list: a run such an agent started.
const GOODS_MAX = 8, GOODS_BYTES = 12e6, GOODS_PX = 640;
async function goodsPicture(src) {
  const r = await fetch(src, { credentials: 'omit', signal: AbortSignal.timeout(15000) });
  const blob = r.ok ? await r.blob() : null;
  if (!blob || blob.size > GOODS_BYTES || !/^image\//.test(blob.type)) throw new Error('No picture.');
  const url = URL.createObjectURL(blob);
  // An <img> runs nothing that may be in an SVG.
  try { const img = new Image(); img.src = url; await img.decode(); return img; } finally { URL.revokeObjectURL(url); }
}
chrome.runtime?.onMessage?.addListener((m, sender) => {
  const g = m?.tuffGoods, tabId = sender?.tab?.id;
  if (!g || !agent.goods || sender.id !== chrome.runtime.id || (tabId !== agent.tabId && !agent.touched.has(tabId))) return;
  const src = String(g.src || ''), name = String(g.name || '').slice(0, 120);
  if (!/^(https?:|data:image\/)/.test(src)) return;
  // Pressed twice, it is still one thing.
  agent.goods = agent.goods.filter((x) => x.src !== src && (!name || x.name !== name)).slice(1 - GOODS_MAX);
  agent.goods.push({ src, name, img: goodsPicture(src).catch(() => null) });
});
// One picture of them, side by side when there are several, and what they are called.
// image is '' when none is known: the caller has the page's own picture (runView) instead.
export async function goodsView() {
  let all = [];
  for (const g of agent.goods || []) { const img = await g.img; if (img) all.push({ name: g.name, img }); }
  if (!all.length) return { goods: true, image: '', name: '' };
  // Something it took out of the cart again isn't on the page any more. A page that names none of them says nothing.
  const shown = await cs(agent.tabId, 'namesShown', all.map((g) => g.name)).catch(() => []);
  if (shown?.some?.(Boolean)) all = all.filter((_, i) => shown[i]);
  const name = all.map((g) => g.name).filter(Boolean).join(', ').slice(0, 300);
  all = all.slice(-4);
  const many = all.length > 1, size = (i) => [i.naturalWidth || 300, i.naturalHeight || 300];
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d'), cell = GOODS_PX / 2;
  if (many) { canvas.width = GOODS_PX; canvas.height = cell * Math.ceil(all.length / 2); }
  else { const [w, h] = size(all[0].img), k = Math.min(1, GOODS_PX / Math.max(w, h)); canvas.width = Math.max(1, Math.round(w * k)); canvas.height = Math.max(1, Math.round(h * k)); }
  // Many shops cut their products out.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  all.forEach(({ img }, i) => {
    const [w, h] = size(img), bw = many ? cell : canvas.width, bh = many ? cell : canvas.height, k = Math.min(bw / w, bh / h);
    ctx.drawImage(img, (many ? (i % 2) * cell : 0) + (bw - w * k) / 2, (many ? (i >> 1) * cell : 0) + (bh - h * k) / 2, w * k, h * k);
  });
  return { goods: true, image: canvas.toDataURL('image/jpeg', 0.85), name };
}

// ── MCP servers (E5, mcp.js) ──
// Clients by server (URL, token and headers), kept for the panel session; the tools
// found when a run starts, and their definitions in the order the servers are.
const mcpClients = new Map();
const mcpTools = new Map();
let mcpDefs = [];
const mcpOk = new Set();
const mcpKey = (s) => `${s.url}\n${s.token}\n${s.oauth?.client || ''}\n${JSON.stringify(s.headers || {})}`;
const clientFor = (server, onOauth) => {
  const key = mcpKey(server);
  if (!mcpClients.has(key)) {
    const local = localName(server.url);
    mcpClients.set(key, new McpClient({ url: server.url, token: server.token, headers: server.headers, ...(local ? { local: localTransport(local) } : {}) }));
  }
  // The settings have the newest sign-in: another window may have renewed it.
  return Object.assign(mcpClients.get(key), { oauth: server.oauth || null, onOauth: onOauth ? (o) => onOauth(server, o) : null });
};
// Connects the enabled servers and lists their tools (each server once a panel
// session unless `fresh`). Returns per server: { name, tools } or { name, error },
// plus `left` (tools not offered), with `auth` when the server wants a sign-in. onOauth(server, oauth) keeps a renewed one.
// check: only connect and list (Settings trying one server): the tools a run has stay as they are.
export async function loadMcp(servers = [], { fresh = false, signal, onOauth, check = false } = {}) {
  const on = servers.filter((s) => s.enabled !== false);
  const before = new Set(mcpClients.values());
  // A run keeps only the servers it uses: the rest end, if they are programs on this computer.
  const wanted = new Set(on.map(mcpKey));
  for (const key of [...mcpClients.keys()]) if (wanted.has(key) ? fresh : !check) mcpClients.delete(key);
  const results = await Promise.all(on.map(async (server) => {
    const client = clientFor(server, onOauth);
    // Trying one out may have to download it first; a run doesn't wait for that.
    if (client.local) client.timeoutMs = check ? LOCAL_FIRST_MS : 30000;
    try {
      if (fresh || !client.tools) client.tools = await client.listTools(signal);
      return { server, client, tools: client.tools };
    } catch (e) { return { server, error: e.message, auth: e.auth }; } finally { if (client.local) client.timeoutMs = LOCAL_CALL_MS; }
  }));
  if (!check) { mcpTools.clear(); mcpDefs = []; }
  const taken = new Set();
  for (const r of check ? [] : results) {
    if (!r.tools) continue;
    const named = offeredTools(r.server, r.tools);
    mcpToolDefs(r.server, named, taken).forEach((d, i) => { mcpTools.set(d.function.name, { server: r.server, client: r.client, tool: named[i] }); mcpDefs.push(d); });
  }
  const used = new Set([...mcpClients.values(), ...[...mcpTools.values()].map((t) => t.client)]);
  for (const c of before) if (!used.has(c)) c.close();
  return results.map((r) => (r.error ? { name: r.server.name, error: r.error, ...(r.auth ? { auth: r.auth } : {}) } : listed(r)));
}
// left: tools the server has that the agent isn't offered, switched off or over the limit.
function listed({ server, tools }) {
  const on = offeredTools(server, tools).map((t) => t.name), left = namedTools(tools).map((t) => t.name).filter((n) => !on.includes(n));
  return { name: server.name, tools: on, ...(left.length ? { left } : {}) };
}
export const mcpServerOf = (name) => mcpTools.get(name)?.server || null;
async function runMcp(name, a) {
  const m = mcpTools.get(name);
  if (!m) throw new Error(`${name} is not available: its MCP server is off, removed, or did not answer when this run started.`);
  const mode = askMode();
  if (mode && !mcpOk.has(name) && mcpAsks(m.tool.annotations, mode)) {
    await askUser(m.server.url, `Use “${m.tool.title || m.tool.name}” on the MCP server ${m.server.name} (asked once per tool this run)`, `The user denied using ${m.tool.name} on ${m.server.name}, so it did not run.`);
    mcpOk.add(name);
  }
  const r = mcpResult(await m.client.run(m.tool, a, callSignal()));
  if (r.error) throw new Error(`${m.server.name} › ${m.tool.name} failed: ${r.text}`);
  return { text: r.text, label: `${m.tool.title || m.tool.name} (${m.server.name})`, ...(r.image ? { image: r.image } : {}) };
}

// What site packs get to work with.
const API = {
  agent, MAC, sleep, clip, resolveTab, cs, cdp, page, afterAction, askMode, askUser,
  exec: (n, args, hooks = {}) => exec(n, args, { ...hooks, _internal: true }),
  downloadsSince, fmtDownload,
  sameValue: (shown, typed, replace) => globalThis.TuffKeys.sameValue(shown, typed, replace),
  mouseEv, paste: pasteContent, mdToHtml, htmlToText,
  // Without the DevTools protocol the page's own script makes the input, at the same point or caret.
  ...(CAN_DEBUG ? { keys: cdpKeys, click: cdpClick, insertText: (tabId, text) => cdp(tabId, 'Input.insertText', { text }) } : {
    keys: (tabId, keys) => cs(tabId, 'key', { keys, more: true }),
    click: (tabId, x, y, clicks = 1) => cs(tabId, 'click', { x, y, clicks, defer: true, force: true }),
    insertText: (tabId, text) => cs(tabId, 'insertAtCaret', text),
  }),
};

// say: what the pill says for a moment before it goes ("Done").
export async function overlayOff(say = '') {
  const ids = [...agent.touched];
  agent.touched.clear();
  await Promise.all(ids.map((tabId) => chrome.scripting.executeScript({
    target: { tabId }, func: (s) => window.__tuff?.overlay(false, s), args: [say],
  }).catch(() => {})));
}

export async function currentTabInfo() {
  try {
    const id = await resolveTab();
    const t = await chrome.tabs.get(id);
    await SECRETS.ready;
    return { ...t, title: SECRETS.mask(t.title, { find: false }), url: SECRETS.mask(t.url, { find: false }) };
  } catch { return null; }
}

export async function pickElementOnTab(tabId) {
  if (tabId == null) return null;
  const check = await chrome.scripting.executeScript({
    target: { tabId }, func: () => !!window.__tuff?.pickElement,
  }).catch(() => null);
  if (!check) return null;
  if (!check[0]?.result) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['src/content/keys.js', 'src/content/obstacles.js', 'src/content/cards.js', 'src/content/secrets.js', 'src/content/content.js'] });
  }
  const [res] = await chrome.scripting.executeScript({
    target: { tabId }, func: () => window.__tuff?.pickElement?.(),
  });
  return res?.result || null;
}

export async function cancelPickOnTab(tabId) {
  if (tabId == null) return;
  await chrome.scripting.executeScript({
    target: { tabId }, func: () => window.__tuff?.cancelPick?.(),
  }).catch(() => {});
}
