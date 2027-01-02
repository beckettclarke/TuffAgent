import { CAN_DEBUG, FIREFOX } from './compat.js';
import { resetSnapshots, agent, bindRun, setLockedTab, exec, normalize, preLabel, waitSpan, toolsFor, overlayOff, detachAll, scheduleIdleDetach, currentTabInfo, runView, goodsView, restoreChecklist, openChecklist, plan, parseArgs, callOf, TOOLS, initialView, pickElementOnTab, cancelPickOnTab, loadMcp, pauseTools, resumeTools, clearPause, pillPress, pillState } from '../tools/tools.js';
import { HUMAN_TYPE_DEFAULTS, cleanHumanType, wantsHumanType, formatEstDuration, planTextOps } from '../tools/humantype.js';
import { cleanServers, serverSlug, localName, localUrl, parseHeaders, MAX_TOOLS as MCP_MAX } from '../agent/mcp.js';
import { signIn } from '../agent/mcpauth.js';
import { pickLogin, findIn, whose } from '../agent/signin.js';
import { tighten, runNote, answersFrom, filesFor, logFile, LOG_FILE, runLink, askLogins, localServers, addServerCommand, installCommand, systemOf, isOutdated, shouldUpdate, COMPANION_VERSION, HELP_MS, adAfterLaunch } from '../agent/companion.js';
import { validateSchedule, nextRun, describeSchedule, armSchedules, scheduleNote, steadyTimers, gapParts, sameTimes, pastRuns, KEEP_CHATS, TASK_LIMIT_MS } from '../agent/schedules.js';
import { PACKS, packOf, packsForUrl } from '../../sites/index.js';
import { complete, checkBackend, listModels, listBackendModels, firstTokenLimit, honestWait, requestClass, fetchHosts, warmTarget, warmConnection, WARM } from '../llm/llm.js';
import { BACKENDS, BACKEND_IDS, OPENROUTER, PLAN, PLAN_MODELS, setPlanKey, backendOf, modelRef, parseRef, fallbackRef, catalogMatch, knownModel, shortModelName, priceFor, priceKey, priceCap, usageCost, canReason, withEfforts, cacheMarks, sessionKey, outputCap, applyRoutingSuffix, providerRouting, mergePerf, addProvider, mergeProviders } from '../llm/backends.js';
import { HostRouter, PICK, pickHosts, mergeHostStats, nextBase, nextTps } from '../llm/routing.js';
import { DEFAULT_MAX_CALLS, ConsultRaiseGate } from '../llm/consult.js';
import { md, mdBlocks, MdStream, mdPatch, growText } from './md.js';
import { stepBodyHtml } from './stepbody.js';
import { fold, glide, places, closeThumb } from './motion.js';
import { fmtMs, fmtTok, fmtCost, fmtSpend, costTip, perfTip, contextPct, contextTip, runTip } from './usage.js';
import { appOf, agentIcon, agentLabel, mapSides, companionMap, mapWords } from './compmap.js';
import { fa, toolIcon, providerIcon, ONEPASSWORD, BITWARDEN } from './icons.js';
import { activity, MATRIX_HTML } from './activity.js';
import { systemPrompt as buildPrompt, searchEngine, SEARCH_ENGINES } from '../agent/prompt.js';
import { parseSlash, addRule, removeRule, rulesBlock, rulesOutCode, MAX_RULES } from '../agent/rules.js';
import { slashQuery, matchSlash, exactSlash, wrapIndex } from './slash.js';
import { sortModels, SORTS } from './modelsort.js';
import { probeEndpoint, OLLAMA_NOTE } from '../llm/endpoint.js';
import { StallWatch, ScriptLoop, isSelectionKeys, isPageRejection } from '../agent/stall.js';
import { isIndependentAfterFailure } from '../agent/guard.js';
import { callKind, closingStretch, verifyRound, verifyStart } from '../agent/converge.js';
import { BatchHint, BlockHint } from '../agent/batch.js';
import { validateFile, activeFiles, filesBlock, fileSummary, normalizeFile, fileListed, filesOfChats, CONTEXT_MAX_FILES, CONTEXT_MAX_BYTES, CONTEXT_ACCEPT } from '../agent/context.js';
import { mergeOutputs, formatBytes, fileExtLabel, outputIcon, outputBlob, slimOutputsForExport, OUTPUT_PREVIEW_CHARS } from '../formats/outputs.js';
import { confirmMode, moneyAsks, plainAction, approvalQuestion, cleanSiteRules, SUGGESTED_SITE_RULES, SITE_RULES } from '../agent/safety.js';
import { validateNote, memoryFor, hostOfUrl, buildMemorySuggestionMessages, parseMemorySuggestions, MEMORY_RUN_BUDGET, MEMORY_MAX_ENTRIES, MEMORY_MAX_CHARS } from '../agent/memory.js';
import { cleanSiteUrl, persistableFavIcon, noteRunSite, listRunSites, compactRunSteps, buildRunMetaMessages, parseRunMeta } from '../agent/runmeta.js';
import { reasoningEffort, escalateReasoning, ProbeCount, effortAfter, fitEffort, summarizeRun, initialTurnMessages, admitImages, imageInView, buildHistory, contextUse, deltaFloor, trimBlock, MAX_SQUEEZE, isContinuation } from '../tools/visual.js';
import { wantedUrls } from '../tools/reader.js';
import { CAP_DEFAULTS, capLimits, capReached, liftCap, capText, spentToday, addDaySpend, looksOffline, probeDelay, fallbackReason, progressReport, resumeMessage, BADGE, runNotification, diagnostics, startInGroup, startsTogether, PARALLEL, mergeSteers, steerExtras } from '../agent/runlife.js';
import { explainLog } from './explain.js';
import { TONES, ACCENTS, WALLS, WALLS_MAX, UPLOAD, NO_WALL, DEFAULT_WALL, wallUrl, wallAt, pickOf, greyRange, wallDim } from './looks.js';
import { setUserFiles } from '../tools/tools.js';
import { fileKind, fitSize, keepImage, userImageMessage, userImages, textOnly, userFilesBlock, readableKind, readableUserFiles, validateUserFile, selectionBlock, handoffText, freshHandoff, setDraft, isPrivateContext, suggestionsForUrl, parseMentionQuery, referencedTabsBlock, pickedElementBlock, IMAGE_MAX_SIDE, IMAGE_QUALITY, IMAGE_MAX_COUNT, IMAGE_MAX_BYTES } from './inputs.js';
import { promptParams, nextSlot, validatePrompt, exportPrompts, importPrompts, matchPrompts, fillPageVars, parseRun, applyRun, promptsForUrl, PROMPT_MAX } from '../agent/prompts.js';
import { chatTotals, chatText, chatMatches, sortChats, shownTitle, chatSection, chatWhen, chatMarkdown, chatSlug, slimMessagesForStorage, replaySlices, replayWindowStart, hiddenReplaySummary } from '../storage/chats.js';
import { makeBackup, readBackup, importSettings, resetSettings, exportSettings, settingSecrets, scrubExport, scrubText } from '../storage/backup.js';
import { SYNC_PREFIX, syncItems, changedItems, readSynced, applySynced, unsentKeys } from '../storage/settingsync.js';
import { mergeLists, isListKey } from '../storage/listsync.js';
import { sharedWrites, mergeDrafts, lockFor, runClaims } from '../storage/shared.js';
import { headKey, planChat, commitChat, assembleChat, cacheFromRead, chatKeys, keysOf, migrateChat, STORE } from '../storage/chatstore.js';
import { readChatExport, importSummary, IMPORT_LIMITS } from '../storage/chatimport.js';
import { cutVersion, switchVersion, pruneVersions, versionOf } from './versions.js';
import { SETUP_STEPS, LAST_STEP, setupModels, resumeStep, canJump } from './onboard.js';
import { PROFILE_FIELDS, EMPTY_PROFILE, validateProfile, profileFilledCount, profileBlock } from '../agent/profile.js';
import { COMMANDS as SLASH_COMMANDS } from './slash.js';
import { ACCOUNT_KEY, createAccount, dayOf, planProblem } from './account.js';
import { createAccountSheet, createPlanScreen } from './planscreen.js';
import { fmtCredits, fmtLeft } from '../llm/credits.js';

const $ = (s) => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const DEFAULTS = {
  // Where the main model runs, and the keys and base-URL overrides for every provider.
  backend: OPENROUTER, model: 'deepseek/deepseek-v4.1-flash-1017', keys: {}, bases: {},
  // Prices typed in for models no catalog knows, as [input, output] USD per million tokens.
  prices: {},
  // A stronger model the agent can ask, on any provider.
  // strict: the level set here is the level; off, the agent may ask for a higher one.
  consult: { enabled: false, backend: OPENROUTER, model: 'anthropic/claude-sonnet-5.5', effort: 'medium', strict: false, maxCalls: DEFAULT_MAX_CALLS },
  reasoning: 'auto', fast: true, capPrice: true, routing: 'default', overlay: true, technical: false, density: 'compact', memSuggest: false,
  // Cookie banners: 'reject' (decline where the banner offers it, never accept), 'accept', or 'off' (left to the agent).
  cookies: 'reject',
  // Web search (prompt.js SEARCH_ENGINES): the results URL in the prompt and for a plain-text navigate.
  search: 'google',
  // Ask before acting (safety.js): 'off', 'risky' (pay, send, delete) or 'all'. Saved booleans are migrated at boot.
  // runJs: offer run_js. siteRules: [{ host, rule: 'blocked' | 'readonly' }].
  confirm: 'risky', runJs: true, siteRules: [],
  // A desktop notification when a run ends while the panel isn't in view (C1).
  notify: false,
  // The chat totals under the message box: 'auto' (shown unless the TuffAgent plan runs the chat), 'show' or 'hide'.
  totals: 'auto',
  // Remote MCP servers (E5): [{ name, url, token, headers, enabled, oauth, off }]. Per device, never backed up.
  mcp: [],
  trusted: true, mode: 'full', maxSteps: 300, unlimited: true, instructions: '', theme: 'system', tone: 'obsidian', accent: 'mono', textSize: 'm', recent: [], v: 5,
  // The background (looks.js): its link (or UPLOAD) and how dark and bright it gets. walls: links the user added.
  wall: { ...DEFAULT_WALL }, walls: [],
  // Spending and time caps (runlife.js): a run that reaches one pauses with Continue / Stop. 0 is off.
  ...CAP_DEFAULTS,
  // The model, on any connected provider (a modelRef), the run switches to when its own can't go on ('' for none).
  fallback: '',
  // Form-fill profile (profile.js): non-sensitive contact details shared when enabled.
  profile: { ...EMPTY_PROFILE },
  // Settings › Browsing › Realistic typing (humantype.js): only used when requested in chat.
  humanType: { ...HUMAN_TYPE_DEFAULTS },
  // Settings › Usage and data › Sync › Sync settings (settingsync.js): mirror preferences to chrome.storage.sync. Per device.
  syncSettings: true,
  // Sync notes and prompts, scheduled tasks too (listsync.js). Off until the user turns it on. Per device.
  syncLists: false,
};
// Settings › Browsing › Cookie banners, as the engine and the prompt take it.
const cookieChoice = () => (['reject', 'accept', 'off'].includes(S.cookies) ? S.cookies : 'reject');
// Settings › Access › Permission, and the Site rules list, as the engine takes them.
// This page runs a scheduled task in a tab of its own and closes (schedules.js): the task's id.
// Or a run another agent started through the companion (companion.js): the run's id. It is
// unattended like a task, except that there is someone to ask.
const BRIDGED = new URLSearchParams(location.search).get('run') || '';
const TASK = BRIDGED || new URLSearchParams(location.search).get('task') || '';
// That run's reports to its agent, set by runBridged.
let bridge = null;
// Waits on fn (a card in this page) while the agent is told what the run waits for.
const asking = (kind, about, fn) => (bridge ? bridge.during(kind, about, fn) : fn());
let taskNote = '';
// How the last run ended: 'done', 'wait', 'fail', or '' when stopped.
let lastEnding = '';
// Full Access is the user's yes to their own tasks, scheduled ones too. A run another agent started
// always asks before paying, sending and deleting (docs/invariants/companion.md).
const confirmChoice = () => (BRIDGED && confirmMode(S.confirm) === 'off' ? 'risky' : confirmMode(S.confirm));
// Unless the user trusts that agent: then Full Access holds for its runs too, except about money
// (moneyAsks). The run's own mode stays 'risky', so that everything is still looked at.
// The user can also say so for that one agent alone (free), whatever Permission is on.
const freeRun = () => !!bridge?.trusted && (bridge.free || confirmMode(S.confirm) === 'off');
// How long a password manager may keep a Full Access run waiting.
const VAULT_MS = 90e3;
// After how long one that hasn't answered counts as waiting for the user.
const VAULT_SLOW_MS = 4000;
// How long an agent has to say it is looking for a code the site sent, and then to find it.
const CODE_ASK_MS = 10e3, CODE_MS = 150e3;
const siteRulesNow = () => cleanSiteRules(S.siteRules);
// Settings › Browsing › Search engine.
const searchChoice = () => searchEngine(S.search);
// What the pill on the page says during a step. Typed text stays off the page,
// and steps that aren't about this page (lookups, opening tabs) just say Working.
function pageLabel(name, args) {
  const [n] = normalize(name, args);
  if (PARALLEL.has(n) || n === 'checklist' || n === 'consult') return '';
  if (n === 'type' || n === 'paste' || n === 'human_type') return 'Typing';
  return preLabel(name, args);
}
// Retries per model call (rate limits, overloaded providers, dropped streams).
const RETRIES = 4;
function isParallelCall(tc) {
  return startsTogether(...normalize(tc.function.name, parseArgs(tc.function.arguments) || {}));
}
// Always listed first in the model picker. Of the DeepSeek V4.1 Flash versions only 1017 is:
// in the logs it wrote 243 tokens/s over 1,255 calls against 93 for 1214 (38 calls, other
// hosts), and the undated name is the September version, not the newest one.
const PINNED = ['deepseek/deepseek-v4.1-flash-1017', 'anthropic/claude-haiku-5.5', 'openai/gpt-6-luna'];
const FEATURED = ['anthropic/claude-sonnet-5.5', 'anthropic/claude-opus-5.5', 'openai/gpt-5.6-terra', 'google/gemini-3.8-flash', 'x-ai/grok-4.7', 'moonshotai/kimi-k3', 'qwen/qwen3.8-flash'];

let S = { ...DEFAULTS };
let messages = [];
let models = [];
let running = false;
let ctrl = null;
let runEnded = Promise.resolve();
// Cache breakpoint on the newest (tool) message; switched off if a provider rejects it.
let cacheTail = true;
// Cleared for the rest of a run if OpenRouter finds no host under the price cap.
let capActive = true;
// model → { prompt, completion } max_price (or null), looked up once per model.
const capCache = new Map();
// model → its hosts ([{ name, slug, … }]), from the same lookup: a run that
// leaves a slow host names it by slug (routing.js).
const hostCache = new Map();
// Host speeds are the last half hour's: a list older than this is asked for again.
const HOSTS_FRESH_MS = 10 * 60e3;
const hostsAt = new Map();
async function loadCap(model = curModel()) {
  if (mainBackend().id !== OPENROUTER) return;
  const had = hostCache.get(model);
  if (!had || (Array.isArray(had) && Date.now() - (hostsAt.get(model) || 0) > HOSTS_FRESH_MS)) {
    hostsAt.set(model, Date.now());
    hostCache.set(model, fetchHosts(model, mainBackend().key).then((h) => { const got = h.length || !had ? h : had; hostCache.set(model, got); return got; }));
  }
  // Only the price cap has to be known before the first request goes out.
  if (!S.capPrice || capCache.has(model)) return;
  capCache.set(model, priceCap(await hostCache.get(model)));
}
// The run's host router (OpenRouter only), read by requestBody like squeeze is.
let route = null;
// How hard buildMessages trims history: raised when a request overflows the
// model's context window, reset when a new run starts.
let squeeze = 0;
// How many tool results one cut of the history takes, from the model's prices (visual.js trimBlock). Fixed for a run.
let block = trimBlock();
let imgFloor = 0;
let llmCallSeq = 0;
// What the last request's history looked like (buildHistory's state): where the
// next one rewrites it is where a cache breakpoint is worth having.
let sentShape = null;
let sentReused = false;
let sentCut = 0; // results and images the last request shortened
// Set for the rest of a run once a reply came back cut off with nothing in it:
// the output limit went on reasoning, and the same request would end the same way.
let moreOutput = false;
// This build's version, stamped on every run's log and its line in the chat. Builds between
// releases carry a letter (1.35.0b) in version_name; "version" only takes numbers (AGENTS.md).
const VERSION = chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version;
const MAC = /Mac/i.test(navigator.userAgentData?.platform || navigator.platform);
// Whether there can be a companion (companion/): not where a browser can't start a program.
const COMPANION = !/Android|CrOS/.test(navigator.userAgent);
// Shortcut text for this platform: ⌘⇧O on macOS, Ctrl+Shift+O elsewhere.
const keyCombo = (...k) => (MAC ? k.map((x) => ({ Mod: '⌘', Shift: '⇧', Alt: '⌥' })[x] || x).join('') : k.map((x) => (x === 'Mod' ? 'Ctrl' : x)).join('+'));
// Current chat: messages above, plus a debug log of every run.
let chatId = null;
let chatCreated = 0;
let chatLog = [];
// The open chat's last run was cut off mid-way (see saveThread's live): replay offers Resume.
let resumable = false;
// The main model the run in progress is on, { backend, model }. Another one picked meanwhile is taken up
// between two requests (followMain), with its provider, key and price: never the model by itself.
let runMain = null;
// The fallback model a run switched to (Settings › Routing and fallback), for the rest of that run only.
let runModel = '';
// And its provider: '' while the run is on the main one.
let runBackend = '';
// Site packs this chat has used. Sticky, so the tool list (and the prompt cache) stays put.
let chatPacks = new Set();
// What the user typed in this chat when the run started, for the site tools it is
// offered (sites/index.js packTools). null: all of them.
let packAsk = null;
// Resolved realistic typing config for the active run, or null when not requested.
let runHumanType = null;
// Rules pinned with /pin, sent along with each of this chat's messages.
let chatRules = [];
// Context files attached to this chat (ids in the contextFiles library).
let chatFiles = [];
// Earlier versions of edited messages (versions.js): { id: [messages] }, saved with the chat.
let chatAlts = {};
// History's name, auto-generated title, main site/favicon and star for this chat (kept across saves).
const metaOf = (c) => ({
  name: typeof c?.name === 'string' ? c.name : '',
  autoName: typeof c?.autoName === 'string' ? c.autoName : '',
  site: typeof c?.site === 'string' ? c.site : '',
  siteIcon: typeof c?.siteIcon === 'string' ? c.siteIcon : '',
  starred: !!c?.starred,
});
let chatMeta = metaOf(null);
// Generation counter per chat so a late post-run summary never overwrites a newer run or manual rename.
const chatMetaGen = new Map();
const bumpChatMeta = (id) => { const n = (chatMetaGen.get(id) || 0) + 1; if (id) chatMetaGen.set(id, n); return n; };
// Files picked for this chat that upload may attach ([{ name, type, size, data }],
// stored apart from the chat under "userFiles:<id>"), and images waiting to go
// with the next message ([{ name, url, w, h }]).
let chatUserFiles = [];
let pendingImages = [];
// Private / incognito window (B8): chats, drafts, prompts and files stay in memory only.
let isPrivateWindow = false;
// Composer @tab mentions and picked page element (D13), sent with the next message.
let pendingTabs = [];
let pickedElement = null;
let pickingElement = false;
// Messages typed while a run works ("steer"), as { id, text }, delivered
// together before its next model call; steerCall aborts the model call in
// flight when the user sends them now.
let steerQueue = [];
let steerCall = null;
let steerUrgent = false;
let steerWake = null;

// Values this panel writes that another panel (another window) may write too (shared.js, A9).
const ownWrites = sharedWrites();
const putShared = (key, value) => { ownWrites.note(key, value); return chrome.storage.local.set({ [key]: value }).catch(() => {}); };
const writeSettings = () => (TASK ? Promise.resolve() : putShared('settings', S));
// The chats a live panel is running, known to every window's panel (shared.js runClaims).
const runs = runClaims({ store: chrome.storage.session || chrome.storage.local, priv: !!chrome.extension?.inIncognitoContext });
const save = () => { queueSettingsSync(); return writeSettings(); };
// Step labels name elements as `[e12] button "Save"`. Unless technical details are on,
// show just the quoted name (or the bare role when the element has none).
const plainLabel = (t) => (S.technical || !t ? t : t.replace(/\[[a-z]*\d+\] ([\w-]+)(?: ("[^"]*"))?/g, (_, role, name) => name || role));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
// User turns the person typed (not screenshots or the agent's own nudges).
const typed = (m) => m.role === 'user' && !m._img && !m._hidden;
const firstUser = (msgs) => msgs.find(typed);
const chatTitle = (msgs) => { const u = firstUser(msgs); return String(u?._display ?? u?.content ?? 'New chat').replace(/\s+/g, ' ').slice(0, 90); };

// Every read-then-write of the `chats` index, one panel at a time (A9).
const withLock = lockFor();
const chatsLocked = (fn) => withLock('tuff-chats', fn);
async function saveThread() {
  // A chat another window is running: its copy is the one that counts.
  if (!messages.length || isPrivateWindow || (elsewhere && elsewhere === chatId)) return;
  chatId ||= newId();
  chatCreated ||= Date.now();
  const meta = {
    id: chatId, title: chatTitle(messages), created: chatCreated, updated: Date.now(), model: S.model,
    steps: messages.filter((m) => m.role === 'tool').length,
    // History: a manual or auto-generated name, main site/favicon, a star, and what the runs cost and took.
    ...(chatMeta.name ? { name: chatMeta.name } : {}),
    ...(chatMeta.autoName ? { autoName: chatMeta.autoName } : {}),
    ...(chatMeta.site ? { site: chatMeta.site } : {}),
    ...(chatMeta.siteIcon ? { siteIcon: chatMeta.siteIcon } : {}),
    ...(chatMeta.starred ? { starred: true } : {}), ...chatTotals(chatLog),
  };
  const id = chatId;
  await chatsLocked(async () => {
    const area = chrome.storage.local;
    const got = await area.get('chats');
    const cache = storeCache.id === id ? storeCache.cache : null;
    // The index row carries the head's write stamp: when it is the one this panel
    // wrote, the head needn't be read (it is rewritten below anyway).
    const row = (got.chats || []).find((c) => c.id === id);
    const stored = cache && row?.w === cache.w ? { store: STORE, w: row.w } : (await area.get(headKey(id)))[headKey(id)];
    // First save of this chat here: strays of an interrupted save are swept up too.
    const keys = !cache && area.getKeys ? await area.getKeys().catch(() => null) : null;
    // Images the user attached stay (downscaled, at most a few): the chat shows them and can send them again.
    // Full model-turn screenshots are stripped, while up to MAX_SAVED_THUMBS small step thumbnails (_thumb) stay for reopened chats (A8).
    // Written in pieces: only what changed since the last save (chatstore.js).
    const plan = planChat({
      id,
      // live: saved while a run works on it. A chat opened with it still set was cut
      // off (the panel closed, the browser quit) and offers Resume.
      meta: { ...meta, packs: [...chatPacks], rules: chatRules, files: chatFiles, live: running || starting || undefined },
      messages: slimMessagesForStorage(messages), log: chatLog, alts: chatAlts,
    }, cache, stored, { keys });
    try {
      const next = await commitChat(area, id, plan, { chats: [{ ...meta, w: plan.head.w }, ...(got.chats || []).filter((c) => c.id !== id)], ...(TASK ? {} : { currentChat: id }) });
      storeCache = { id, cache: next };
    } catch (e) {
      // Storage unchanged for this chat (chatstore.js): the next save tries again.
      saveFailed(e);
    }
  });
}
// What this panel last wrote for the open chat (chatstore.js planChat), so a save writes only what changed.
let storeCache = { id: null, cache: null };
let saveWarned = 0;
function saveFailed(e) {
  if (Date.now() - saveWarned < 60000) return;
  saveWarned = Date.now();
  toast(`Couldn’t save this chat: ${String(e?.message || e).slice(0, 80)}`, 4000);
}
// A saved chat, whole, from its head (chatstore.js). Remembers where its pieces are,
// so the first save after opening it rewrites only what changes.
async function readStoredChat(id) {
  const area = chrome.storage.local;
  const head = (await area.get(headKey(id)).catch(() => ({})))[headKey(id)];
  const c = await assembleChat(area, head).catch(() => null);
  if (c) readCaches.set(c, cacheFromRead(head, c));
  return c;
}
const readCaches = new WeakMap();
// Saved after every round of a run, so closing the panel loses at most one. The
// write waits for idle time (the next request is already out), one at a time; a
// round that ends while one is queued rides along with it. Each save writes only
// the pieces of the chat that changed (chatstore.js).
let saveQueued = false, saveChain = Promise.resolve();
function saveSoon() {
  if (saveQueued || !messages.length) return;
  saveQueued = true;
  const id = chatId;
  const go = () => {
    saveChain = saveChain.then(() => { saveQueued = false; if (chatId === id) return saveThread(); }).catch(() => {});
  };
  if (globalThis.requestIdleCallback) requestIdleCallback(go, { timeout: 2000 });
  else setTimeout(go, 250);
}
// Every save so far written: before the final one, and before switching chats.
const savesDone = () => saveChain;

// A run cut short (panel closed mid-tool) leaves calls without results.
function repair(msgs) {
  const answered = new Set(msgs.filter((m) => m.role === 'tool').map((m) => m.tool_call_id));
  for (let i = msgs.length - 1; i >= 0; i--) {
    for (const tc of msgs[i].tool_calls || []) {
      if (!answered.has(tc.id)) msgs.splice(i + 1, 0, { role: 'tool', tool_call_id: tc.id, content: 'Interrupted.', _label: 'Interrupted', _ok: false });
    }
  }
  return msgs;
}

function loadChat(c) {
  // What was typed stays with the chat it was typed in (D6).
  stashDraft();
  chatId = c?.id || null;
  chatMeta = metaOf(c);
  endEdit();
  pendingImages = [];
  pendingTabs = [];
  pickedElement = null;
  paintMentions();
  loadUserFiles(chatId);
  takeChat(c);
  paintThumbs();
  restoreDraft();
  if (c?.lost) toast('Part of this chat couldn’t be read back from storage. The gap is marked.', 4000);
}
// The chat's stored state, without touching the composer.
function takeChat(c) {
  storeCache = { id: c?.id || null, cache: (c && readCaches.get(c)) || null };
  chatCreated = c?.created || 0;
  chatLog = c?.log || [];
  messages = repair(Array.isArray(c?.messages) ? c.messages : []);
  // Versions whose stored piece is gone leave their group (versions.js).
  chatAlts = pruneVersions(messages, c?.alts && typeof c.alts === 'object' ? c.alts : {});
  sentShape = null;
  chatPacks = new Set(c?.packs || []);
  chatRules = Array.isArray(c?.rules) ? c.rules.slice(0, MAX_RULES) : [];
  chatFiles = Array.isArray(c?.files) ? c.files.filter((id) => typeof id === 'string') : [];
  // A run was still working on it when it was last saved: offer to pick it up.
  resumable = !!c?.live && messages.length > 0;
  restoreChecklist(messages);
  paintPlan();
  paintRules();
  paintFiles();
}

// ── A chat another window's panel is running (A9, shared.js runClaims) ──
// Shown as running there, in place of Resume; nothing is sent, edited or saved
// here until that run ends (then its result shows) or its window closes (then
// Resume does). elsewhere: the id of that chat.
let elsewhere = null, elsewhereT = 0;
async function checkElsewhere() {
  const id = chatId;
  if (elsewhere && elsewhere !== id) { elsewhere = null; clearInterval(elsewhereT); document.body.classList.remove('elsewhere'); }
  const busy = !!id && !running && !starting && await runs.othersRun(id);
  const paused = busy && await runs.pausedThere(id);
  if (id !== chatId || running || starting) return;
  if (paused !== elsewherePaused) { elsewherePaused = paused; paintElsewhere(); }
  if (busy && elsewhere !== id) {
    elsewhere = id;
    document.body.classList.add('elsewhere');
    if (editing) cancelEdit();
    updateSend();
    await reloadChat();
    clearInterval(elsewhereT);
    // The lock wakes this at once; the poll covers a run seen only by its heartbeat.
    elsewhereT = setInterval(checkElsewhere, 3000);
    runs.freed(id).then(() => setTimeout(checkElsewhere, 50));
  } else if (!busy && elsewhere === id) {
    elsewhere = null;
    clearInterval(elsewhereT);
    document.body.classList.remove('elsewhere');
    updateSend();
    await reloadChat();
  }
}
// The open chat again as stored (the other window's copy), the composer left as it is.
async function reloadChat() {
  const id = chatId;
  if (!id) return;
  const c = await readStoredChat(id);
  if (!c || chatId !== id || running || starting) return;
  chatMeta = metaOf(c);
  takeChat(c);
  replay();
}
function elsewhereCard() {
  const turn = new Turn();
  turn.root.style.animation = 'none';
  turn.root.appendChild(el('div', 'approve-card elsewhere-card', `<div class="ap-text"><b>${fa('app-window')}<span class="ew-title"></span></b><span class="ew-text"></span></div>`));
  paintElsewhere();
}
// Paused there (Take over): say so, and where to go on with it.
let elsewherePaused = false;
function paintElsewhere() {
  const card = thread.querySelector('.elsewhere-card');
  if (!card) return;
  card.querySelector('.ew-title').textContent = elsewherePaused ? 'Paused in another window' : 'Running in another window';
  card.querySelector('.ew-text').textContent = elsewherePaused
    ? 'The run on this chat is paused while someone works on the page. Continue or Stop it in that window.'
    : 'This chat is being worked on in another window. It shows the result here when that run ends.';
}

// ── Pinned rules (/pin, /unpin, /rules) ──
// The row above the composer: pinned rules and files, and what is queued.
function paintTray() { $('#tray').hidden = ['#rules', '#files', '#queued'].every((s) => $(s).hidden); }
function paintRules() {
  const box = $('#rules');
  if (!box) return;
  box.innerHTML = '';
  box.hidden = !chatRules.length;
  chatRules.forEach((r, i) => {
    const pill = el('div', 'rule', `${fa('thumbtack')}<span></span><button type="button" aria-label="Unpin this rule" title="Unpin">${fa('xmark')}</button>`);
    pill.querySelector('span').textContent = r;
    pill.title = r;
    pill.querySelector('button').onclick = () => setRules(chatRules.filter((_, k) => k !== i), 'Rule unpinned');
    box.appendChild(pill);
  });
  paintTray();
}
function setRules(next, msg) {
  chatRules = next;
  paintRules();
  if (msg) toast(msg);
  if (messages.length) saveThread();
}
// A slash command typed in the composer. Returns true when it was one.
function slashCommand(text) {
  const c = parseSlash(text);
  if (!c) return false;
  if (c.cmd === 'pin') {
    const r = addRule(chatRules, c.arg);
    if (r.error) toast(r.error); else setRules(r.rules, 'Pinned for this chat');
  } else if (c.cmd === 'unpin') {
    const r = removeRule(chatRules, c.arg);
    if (r.error) toast(r.error); else setRules(r.rules, r.removed.length > 1 ? `Unpinned ${r.removed.length} rules` : 'Rule unpinned');
  } else {
    if (!chatRules.length) toast('No rules pinned. Add one with /pin');
    else { paintRules(); toast(`${chatRules.length} rule${chatRules.length === 1 ? '' : 's'} pinned for this chat`); }
  }
  return true;
}

const waitingOn = () => `Waiting on ${modelInfo()?.name || curModel().split('/').pop()}`;
const log = (type, data) => chatLog.push({ t: Date.now(), type, ...data });

// ── TuffAgent's plan ──
// The account (account.js) and its screens (planscreen.js). A key of the user's own is the other
// way to run it, and the two never stand in for each other: each is paid for separately.
const account = createAccount({ onChange: () => { fitPlanModels(); paintAccount(); } });
const planScreen = createPlanScreen({
  box: $('#plan'), account, shade: () => shadeUnderOnboard(), done: () => { paintAccount(); input.focus(); },
  active: usePlan, fresh: () => !ownKeys().length && S.backend !== PLAN,
  // Also where someone lands when the plans can't be loaded. With a key already there, only told.
  ownKey: (err) => { if (err && ownKeys().length) toast(err.message, 4500); else if (ownKeys().length) openProviders(); else showOnboard(); },
  saveSafety(choice, rules) {
    S.confirm = confirmMode(choice);
    if (rules) S.siteRules = cleanSiteRules([...siteRulesNow(), ...SUGGESTED_SITE_RULES]);
    save();
    paintMode();
  },
  // Firefox lists an email address among what an extension may send, and asks for it by itself.
  askEmail: async () => {
    if (!FIREFOX) return true;
    try { return await chrome.permissions.request({ data_collection: ['personallyIdentifyingInfo'] }); } catch { return true; }
  },
});
const accountSheet = createAccountSheet({
  sheet: $('#account'), account, toast, hasKeys: () => ownKeys().length > 0,
  show: (on) => { if (on) openSheet('#account'); else closeSheets(); },
  choosePlan: () => { closeSheets(true); scrim.classList.remove('show'); planScreen.open(); },
  ownKey: () => openProviders(),
});
// The plan runs the tasks from now on, and its stronger model is the expert.
function usePlan() {
  if (S.backend !== PLAN) {
    S.backend = PLAN;
    S.model = PLAN_MODELS[0].id;
    S.consult = { ...S.consult, enabled: true, backend: PLAN, model: PLAN_MODELS[1].id };
    save();
  }
  paintModel();
}
// The server can add, rename or take away the plan's models. Whatever used one that is gone moves to
// the one a new plan starts with in its place.
let planSeen = PLAN_MODELS;
function fitPlanModels() {
  if (!account.signedIn) return;
  const gone = (backend, id) => backend === PLAN && !PLAN_MODELS.some((m) => m.id === id);
  const main = gone(S.backend, S.model), expert = gone(S.consult.backend, S.consult.model), spare = S.fallback ? parseRef(S.fallback) : null;
  const noSpare = !!spare && gone(spare.backend, spare.model);
  if (main) S.model = PLAN_MODELS[0].id;
  if (expert) S.consult = { ...S.consult, model: PLAN_MODELS[1].id };
  if (noSpare) S.fallback = '';
  if (main || expert || noSpare) save();
  if (planSeen === PLAN_MODELS && !main && !expert && !noSpare) return;
  planSeen = PLAN_MODELS;
  paintModel();
  if ($('#picker').classList.contains('show') && pick.backend === PLAN) renderPicker();
}
function paintAccount() {
  paintLeft();
  updateSend();
  accountSheet.paint();
  const me = account.me, c = me?.credits;
  $('#setNavPlanName').textContent = !me ? 'TuffAgent plan' : me.plan ? `${me.plan.name} plan` : 'No plan';
  const num = $('#setNavPlanNum'), sub = $('#setNavPlanSub');
  if (c && !me.payment_failed) {
    num.textContent = fmtLeft(c.left);
    num.hidden = false;
    sub.textContent = `of ${fmtCredits(c.total)} credits left`;
  } else {
    num.textContent = '';
    num.hidden = true;
    sub.textContent = !me ? 'Credits every month, no API key' : me.payment_failed ? 'Payment didn’t go through' : me.email;
  }
  $('#setNavPlan').classList.toggle('low', !!c && c.left <= c.total * 0.2);
  $('#setNavPlan').classList.toggle('warn', !!me?.payment_failed);
  $('#setNavPlanBar').style.setProperty('--left', c ? Math.min(1, c.left / c.total) : 0);
  $('#setNavPlanBar').hidden = !c;
  // Without a key of their own the Providers page is an extra, reached from Account.
  $('#settings .set-cell.t-prov').hidden = isConnected(PLAN) && !ownKeys().length;
  if ($('#settings').classList.contains('show')) { paintCaps(); paintSetNav(); }
}
// What is left, under the composer: on a new chat, and in any once it runs low.
function paintLeft() {
  const c = S.backend === PLAN && account.me?.credits, low = !!c && c.left <= c.total * 0.2;
  const b = $('#planLeft');
  b.hidden = !c || !(low || !hasTotals());
  if (b.hidden) return;
  b.classList.toggle('low', low);
  b.textContent = c.left > 0 ? `${fmtLeft(c.left)} credits left` : `Out of credits. ${account.me.ends ? 'Your plan ends' : 'More'} on ${dayOf(account.me.period_ends)}`;
}
$('#planLeft').onclick = () => accountSheet.open();
function openAccount() {
  if (account.signedIn) { accountSheet.open(); return; }
  closeSheets(true);
  scrim.classList.remove('show');
  planScreen.open();
}
$('#accountClose').onclick = () => closeSheets();
chrome.storage.onChanged?.addListener((ch, area) => { if (area === 'local' && ch[ACCOUNT_KEY]) account.seen(ch[ACCOUNT_KEY].newValue); });

// ── Providers ──
// OpenRouter models come straight from its catalog; a model on any other provider
// borrows capabilities and prices from the catalog entry with the same name.
// Asked several times a round (the prompt, the request, every label): the answer
// is kept until the catalog is replaced. A direct provider's model is matched by
// name against the whole catalog, which is the costly one.
const infoCache = new Map();
let infoModels = null;
function infoFor(backend, id) {
  if (infoModels !== models) { infoCache.clear(); infoModels = models; }
  const k = `${backend}\n${id}`;
  if (backend === PLAN) return PLAN_MODELS.find((m) => m.id === id);
  if (!infoCache.has(k)) infoCache.set(k, (backend === OPENROUTER ? models.find((m) => m.id === id) : withEfforts(BACKENDS[backend], id, catalogMatch(models, id) || knownModel(id))) || undefined);
  return infoCache.get(k);
}
// The model the run in progress is using: the main one, or the fallback it switched to.
const curModel = () => runModel || runMain?.model || S.model;
const curBackend = () => runBackend || runMain?.backend || S.backend;
const modelInfo = (id = curModel(), backend = curBackend()) => infoFor(backend, id);
// The main model as chosen, which a run in progress may not be on yet: what the settings show.
const mainInfo = () => infoFor(S.backend, S.model);
const isConnected = (id) => (id === PLAN ? account.ready() : !!S.keys[id] || (id === 'custom' && !!S.bases.custom));
// Providers with a key of the user's own, and everything a model can be picked from: the plan first.
const ownKeys = () => BACKEND_IDS.filter(isConnected);
const connectedIds = () => [PLAN, ...BACKEND_IDS].filter(isConnected);
const anyConnected = () => connectedIds().length > 0;
// The main model has nothing to run on: the plan's screens for the plan, its provider's sheet for a key.
function connectMain() {
  if (S.backend === PLAN) { planScreen.open(); return; }
  toast(`Connect ${BACKENDS[S.backend].name} first`);
  openProviders();
}
const mainBackend = () => backendOf(curBackend(), S);
const priceOf = (backend, model) => priceFor(backend, model, { catalog: models, overrides: S.prices });
const modelName = (id, backend = curBackend()) => infoFor(backend, id)?.name || PLAN_MODELS.find((m) => m.id === id)?.name || String(id).split('/').pop();
// Whether this provider takes Anthropic-style cache breakpoints.
const cachesPrompts = () => cacheMarks(mainBackend(), curModel());

// The expert the consult tool asks, or null when it is off or not usable.
function consultInfo() {
  const c = S.consult;
  if (!c?.enabled || !c.model || !isConnected(c.backend)) return null;
  const be = backendOf(c.backend, S);
  if (!be.base) return null;
  const info = infoFor(c.backend, c.model);
  return { be, model: c.model, info, name: info?.name || modelName(c.model, c.backend), vision: info ? info.vision !== false : true,
    // Pinned: the level set in Settings is the level, and the agent isn't offered the choice.
    strict: !!c.strict && !!c.effort && c.effort !== 'auto',
    // The level the user set (none on Auto, or for a model that takes none): the tool names it.
    level: c.effort && c.effort !== 'auto' && canReason(be, c.model, info, true) ? c.effort : '',
    max: Math.max(1, Math.min(50, Math.round(+c.maxCalls) || DEFAULT_MAX_CALLS)) };
}
// What the tool list and system prompt say about it; fixed for the length of a run so the prompt cache stays put.
let runSpec = null;
const consultSpec = () => runSpec || (() => { const i = consultInfo(); return i && { name: i.name, vision: i.vision, max: i.max, effort: !i.strict, level: i.level }; })();
// ── Icons & labels for tool steps ──
const consultModelId = (id) => id || agent.consult?.model || S.consult?.model || S.consult?.backend || '';
const consultLabel = () => {
  const name = agent.consult?.name || consultInfo()?.name;
  return name ? `Asking ${name}` : 'Consulting expert';
};
const stepLabel = (name, args) => (name === 'consult' ? consultLabel() : preLabel(name, args));
// The password managers that are on (the companion's sheet), and the mark sign_in has for them.
const managersIn = (c) => [...(c?.op?.on && c.op.account ? [{ id: '1password', name: '1Password', icon: ONEPASSWORD }] : []), ...(c?.bw?.on ? [{ id: 'bitwarden', name: 'Bitwarden', icon: BITWARDEN }] : [])];
let signIcon = ONEPASSWORD;
const setSignIcon = (list) => { signIcon = list.length > 1 ? fa('key') : list[0]?.icon || ONEPASSWORD; };
const icon = (name, args, modelId) => (name === 'consult' ? providerIcon(consultModelId(modelId)) : name === 'sign_in' ? signIcon : fa(toolIcon(name, args)));
// An icon's name, or a logo's own markup.
const iconOf = (x) => (x.startsWith('<') ? x : fa(x));
// Steps shown as a chip with a logo.
const BOXED = new Set(['consult', 'sign_in']);
const CHEV = fa('chevron-right', 'scaret');
const XMARK = fa('xmark', 'xmark');

// ── Scroll management: follow output unless the user scrolled up ──
const scroller = $('#scroll');
let stick = true;
// The start screen can be taller than a short panel, but it has no end to go to.
const paintJump = () => $('#jump').classList.toggle('show', !stick && thread.children.length > 0);
scroller.addEventListener('scroll', () => {
  const below = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
  stick = below < 60;
  scroller.classList.toggle('at-end', below < 4);
  paintJump();
  if (replayCursor > 0 && !scrollQueued && !stick && scroller.scrollTop < 160) loadMoreReplay();
}, { passive: true });
let scrollQueued = false;
function follow(force) {
  if (force) { stick = true; paintJump(); }
  if (!stick || scrollQueued) return;
  scrollQueued = true;
  requestAnimationFrame(() => { scrollQueued = false; scroller.scrollTop = thread.children.length ? scroller.scrollHeight : 0; });
}
$('#jump').onclick = () => { scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' }); };

// ── Rendering ──
const thread = $('#thread');
const setEmpty = () => { $('#empty').hidden = thread.children.length > 0; paintJump(); };

// A button's "done" state over (its colour, its opacity), then its usual face back:
// the two at once would flash "Copy" as the button fades away.
const undone = (b, face, ms = 1400) => {
  clearTimeout(b._t);
  b._t = setTimeout(() => { b.classList.remove('done'); b._t = setTimeout(face, 160); }, ms);
};
// Copy button that sits under a message and shows on hover.
function copyBtn(text) {
  const b = el('button', 'copy', `${fa('copy')}<span>Copy</span>`);
  b.title = 'Copy';
  b.onclick = async () => {
    try { await navigator.clipboard.writeText(text); } catch { toast('Couldn’t copy'); return; }
    b.classList.add('done');
    b.innerHTML = `${fa('check')}<span>Copied</span>`;
    undone(b, () => { b.innerHTML = `${fa('copy')}<span>Copy</span>`; });
  };
  return b;
}
// Code blocks in answers (md.js) carry their own copy button; one listener serves them all.
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('.code-copy');
  if (!b) return;
  const code = b.closest('.code')?.querySelector('pre code');
  try { await navigator.clipboard.writeText(code?.textContent || ''); } catch { toast('Couldn’t copy'); return; }
  b.classList.add('done');
  b.querySelector('use')?.setAttribute('href', '#i-check');
  undone(b, () => b.querySelector('use')?.setAttribute('href', '#i-copy'));
  announce('Code copied');
});
// Remote images in answers (md.js imageHtml) are placeholders until clicked: an
// answer steered by a page could otherwise send data out through an image URL.
// One loaded stays loaded in this chat while the panel is open, through re-renders.
const imgLoaded = new Set();
const imgKey = (url) => `${chatId || ''}\n${url}`;
function showLoadedImages(root) {
  if (!imgLoaded.size || !root) return;
  for (const ph of root.querySelectorAll('.md-img-ask')) {
    if (!imgLoaded.has(imgKey(ph.dataset.src))) continue;
    const img = el('img', 'md-img');
    img.alt = ph.dataset.alt || '';
    img.referrerPolicy = 'no-referrer';
    img.src = ph.dataset.src;
    const refocus = document.activeElement === ph;
    ph.replaceWith(img);
    // Opened from the keyboard: focus stays where it was, not lost to the page.
    if (refocus) { img.tabIndex = -1; img.focus(); }
  }
}
document.addEventListener('click', (e) => {
  const ph = e.target.closest?.('.md-img-ask');
  if (!ph) return;
  // Inside a link, the click loads the image rather than following the link.
  e.preventDefault();
  imgLoaded.add(imgKey(ph.dataset.src));
  showLoadedImages(ph.closest('.md') || ph.parentElement);
});

// msg: the stored message, for Edit and Run again (D4); images: [{ url, name }] sent with it.
function userBubble(text, { msg = null, images = [], host = thread } = {}) {
  const w = el('div', 'msg-user');
  if (images.length) bubbleImages(w, images);
  const bubble = w.appendChild(el('div', 'bubble'));
  bubble.dir = 'auto';
  bubble.textContent = text;
  const acts = w.appendChild(el('div', 'msg-acts'));
  acts.appendChild(copyBtn(text));
  if (msg) attachMsg(w, msg);
  host.appendChild(w);
  if (host === thread) {
    markLastUser();
    setEmpty();
  }
  return w;
}
// Edit and Run again on a bubble, once its message is stored.
function attachMsg(w, msg) {
  w._msg = msg;
  const acts = w.querySelector('.msg-acts');
  if (!acts || acts.querySelector('.msg-edit')) return;
  const ed = acts.appendChild(el('button', 'copy msg-edit', `${fa('pen')}<span>Edit</span>`));
  ed.title = 'Edit and send again';
  ed.onclick = () => startEdit(w._msg);
  const again = acts.appendChild(el('button', 'copy msg-again', `${fa('retry')}<span>Run again</span>`));
  again.title = 'Send this message again (the reply now is kept as a version)';
  again.onclick = () => runAgain(w._msg);
  paintVersions(w, msg);
}
// Thumbnails of the images a message carried, above its bubble.
function bubbleImages(w, images) {
  const box = w.querySelector('.bubble-imgs') || w.insertBefore(el('div', 'bubble-imgs'), w.firstChild);
  for (const im of images) {
    const img = box.appendChild(el('img'));
    img.src = im.url; img.alt = im.name || 'Attached image'; img.title = im.name || '';
    img.loading = 'lazy';
  }
}
// Run again sits on the last message the user typed only.
function markLastUser() {
  const all = thread.querySelectorAll('.msg-user');
  all.forEach((b, i) => b.classList.toggle('last', i === all.length - 1));
}

const fmtCount = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}k` : n.toLocaleString());
function fmtDur(ms) {
  const s = Math.floor(ms / 1000), m = Math.floor(s / 60), h = Math.floor(m / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}h ${pad(m % 60)}m` : m ? `${m}m ${pad(s % 60)}s` : `${s}s`;
}

const tipBox = (inner) => (inner ? `<div class="tip" role="tooltip">${inner}</div>` : '');
// Keeps a tooltip inside whatever clips it (the panel, a scroller): nudges it sideways,
// and flips it below its anchor when there's no room above.
function clipBox(node) {
  let box = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  for (let a = node.parentElement; a && a !== document.body; a = a.parentElement) {
    const cs = getComputedStyle(a);
    if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
    const r = a.getBoundingClientRect();
    box = { left: Math.max(box.left, r.left), top: Math.max(box.top, r.top), right: Math.min(box.right, r.right), bottom: Math.min(box.bottom, r.bottom) };
  }
  return box;
}
function placeTip(host) {
  const tip = host.querySelector(':scope > .tip');
  if (!tip || !tip.firstChild) return;
  tip.style.setProperty('--tip-dx', '0px');
  tip.classList.remove('below');
  const box = clipBox(host), r = tip.getBoundingClientRect(), pad = 8;
  const dx = r.left < box.left + pad ? box.left + pad - r.left : r.right > box.right - pad ? box.right - pad - r.right : 0;
  tip.style.setProperty('--tip-dx', `${Math.round(dx)}px`);
  if (r.top < box.top + pad) tip.classList.add('below');
}
for (const type of ['pointerover', 'focusin']) {
  document.addEventListener(type, (e) => {
    const host = e.target.closest?.('.has-tip');
    if (host && !host.contains(e.relatedTarget)) placeTip(host);
  });
}
// Sets a tooltip's content only when it changed, so hovering it doesn't flicker while totals tick.
function setTip(el, html) {
  if (el.dataset.tip === html) return;
  el.dataset.tip = html;
  el.innerHTML = html;
  const host = el.closest('.has-tip');
  if (host?.matches(':hover, :focus-visible')) placeTip(host);
}

// ── Lifetime stats (persisted across chats; seeded once from saved history) ──
// cost and tokens are the primary model's. The expert's calls, tokens and cost (ccalls,
// ctokens, ccost) are stored apart; the panel shows them together and splits them on hover.
// input/cached/output/reasoning split the main model's tokens (cached is part of
// input, reasoning part of output); since is when counting began. Deleting chat
// history leaves all of this alone.
const EMPTY_STATS = { tokens: 0, cost: 0, steps: 0, ms: 0, longestMs: 0, runs: 0, ccalls: 0, ctokens: 0, ccost: 0, cms: 0, credits: 0, ccredits: 0, input: 0, cached: 0, output: 0, reasoning: 0, since: 0, perf: undefined };
let stats = { ...EMPTY_STATS };
// Settings › Usage and data: what it all cost, the tokens by kind as a bar and its key, then time and the expert.
// Totals from before the split by kind have only the sum: no bar then.
function paintUsage() {
  const box = $('#usageRows');
  if (!box) return;
  const since = stats.since ? new Date(stats.since).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : 'today';
  const plural = (n, one) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
  const { runs = 0, input = 0, cached = 0, output = 0, reasoning = 0, tokens = 0, ms = 0, longestMs = 0, ccalls = 0, ctokens = 0, ccost = 0, credits = 0, ccredits = 0 } = stats;
  $('#setUsageN').textContent = fmtSpend((stats.cost || 0) + ccost, credits + ccredits);
  $('#usageSince').textContent = `${plural(runs, 'run')} since ${since}`;
  const kinds = [['cached', 'Cached input', cached], ['fresh', 'New input', Math.max(0, input - cached)], ['output', 'Output', output, reasoning && `${fmtTok(reasoning)} reasoning`]];
  const bar = $('#usageBar');
  bar.hidden = !(input + output);
  bar.innerHTML = kinds.filter(([, , n]) => n).map(([k, , n]) => `<i class="k-${k}" style="flex-grow:${n}"></i>`).join('');
  const row = (name, value, sub = '', kind = '') => `<div>${kind && `<i class="k-${kind}" aria-hidden="true"></i>`}<dt>${name}${sub ? ` <small>${sub}</small>` : ''}</dt><dd>${value}</dd></div>`;
  box.innerHTML = (bar.hidden ? '' : kinds.map(([k, name, n, sub]) => row(name, fmtTok(n), sub, k)).join('')) +
    row('Total tokens', fmtTok(tokens)) +
    (ccalls ? row('Expert', fmtSpend(ccost, ccredits, false, credits > 0), `${plural(ccalls, 'call')}, ${fmtTok(ctokens)} tokens`) : '') +
    row('Time working', fmtDur(ms), longestMs ? `longest run ${fmtDur(longestMs)}` : '');
}
async function loadStats() {
  const { stats: saved, chats = [] } = await chrome.storage.local.get(['stats', 'chats']);
  if (saved && typeof saved.tokens === 'number') {
    stats = { ...EMPTY_STATS, ...saved };
    // Totals from before the split by kind began: date them from the oldest chat.
    if (!stats.since) {
      stats.since = chats.reduce((m, c) => Math.min(m, c.created || c.updated || Date.now()), Date.now());
      putShared('stats', stats);
    }
    paintUsage();
    return;
  }
  const acc = { ...EMPTY_STATS };
  if (chats.length) {
    for (const c of chats) {
      const rec = await readStoredChat(c.id);
      const ends = (rec?.log || []).filter((e) => e.type === 'end');
      if (ends.length) {
        for (const e of ends) {
          acc.runs += 1;
          acc.steps += e.steps || 0;
          acc.ms += e.ms || 0;
          acc.longestMs = Math.max(acc.longestMs || 0, e.ms || 0);
          acc.cost += e.cost || 0;
          acc.credits += e.credits || 0;
          acc.ccredits += e.consult?.credits || 0;
          acc.tokens += e.tokens || 0;
          acc.ccalls += e.consult?.calls || 0;
          acc.ctokens += e.consult?.tokens || 0;
          acc.ccost += e.consult?.cost || 0;
          acc.cms += e.consult?.ms || 0;
          acc.perf = mergePerf(acc.perf, e.perf);
        }
      } else if (rec?.messages) {
        const metas = rec.messages.map((m) => m._meta).filter(Boolean);
        for (const m of metas) {
          acc.runs += 1;
          acc.steps += m.steps || 0;
          acc.ms += m.ms || 0;
          acc.cost += m.cost || 0;
          acc.credits += m.credits || 0;
          acc.tokens += m.tokens || 0;
          acc.perf = mergePerf(acc.perf, m.perf);
        }
      }
    }
  }
  acc.since = chats.reduce((m, c) => Math.min(m, c.created || c.updated || Date.now()), Date.now());
  stats = acc;
  putShared('stats', stats);
  paintUsage();
}
function recordStats({ steps = 0, ms = 0, cost = 0, credits = 0, tokens = 0, consult, usage, perf }) {
  stats = {
    perf: mergePerf(stats.perf, perf),
    since: stats.since || Date.now(),
    input: (stats.input || 0) + (usage?.input || 0),
    cached: (stats.cached || 0) + (usage?.cached || 0),
    output: (stats.output || 0) + (usage?.output || 0),
    reasoning: (stats.reasoning || 0) + (usage?.reasoning || 0),
    ccalls: (stats.ccalls || 0) + (consult?.calls || 0),
    ctokens: (stats.ctokens || 0) + (consult?.tokens || 0),
    ccost: (stats.ccost || 0) + (consult?.cost || 0),
    credits: (stats.credits || 0) + credits,
    ccredits: (stats.ccredits || 0) + (consult?.credits || 0),
    cms: (stats.cms || 0) + Math.round(consult?.ms || 0),
    runs: (stats.runs || 0) + 1,
    steps: (stats.steps || 0) + steps,
    ms: (stats.ms || 0) + Math.round(ms),
    longestMs: Math.max(stats.longestMs || 0, Math.round(ms)),
    cost: (stats.cost || 0) + cost,
    tokens: (stats.tokens || 0) + tokens,
  };
  putShared('stats', stats);
  paintUsage();
}

// ── Chat totals: agent working time (not time waiting on the user), tokens and
// cost across every run in this chat. Finished runs come from the log's "end"
// entries; the run in progress is added live.
let live = null;
let liveTick = 0;
// The run's working time so far; it stands still while the run waits on the user or the connection.
const liveMs = () => Math.max(0, (live.holding || performance.now()) - live.t0 - live.held);
const hasTotals = () => !!live || chatLog.some((e) => e.type === 'end' && e.ms);
const totalsAuto = () => S.backend !== PLAN;
const totalsOn = () => (['show', 'hide'].includes(S.totals) ? S.totals === 'show' : totalsAuto());
function paintTotals() {
  let ms = 0, cost = 0, credits = 0, tokens = 0, est = false, ccalls = 0, ccost = 0, ccredits = 0, ctokens = 0, cest = false, perf, via = {};
  for (const e of chatLog) {
    if (e.type !== 'end') continue;
    ms += e.ms || 0; cost += e.cost || 0; credits += e.credits || 0; ccredits += e.consult?.credits || 0; tokens += e.tokens || 0; est ||= !!e.estimated;
    perf = mergePerf(perf, e.perf); via = mergeProviders(via, e.providers);
    ccalls += e.consult?.calls || 0; ccost += e.consult?.cost || 0; ctokens += e.consult?.tokens || 0; cest ||= !!e.consult?.estimated;
  }
  if (live) {
    ms += liveMs(); cost += live.cost; credits += live.credits || 0; ccredits += live.consult.credits || 0; tokens += live.tokens;
    perf = mergePerf(perf, live.perf); via = mergeProviders(via, live.providers);
    ccalls += live.consult.calls; ccost += live.consult.cost; ctokens += live.consult.tokens; cest ||= !!live.consult.estimated;
  }
  $('#totals').hidden = !totalsOn() || !hasTotals();
  $('#totTime').textContent = fmtDur(ms);
  $('#totTok').textContent = fmtTok(tokens + ctokens);
  const timing = perfTip(perf);
  $('#totTokWrap').classList.toggle('has-tip', !!timing);
  setTip($('#totPerfTip'), timing);
  $('#totCost').textContent = fmtSpend(cost + ccost, credits + ccredits, est || cest, S.backend === PLAN);
  paintLeft();
  paintContext();
  const expert = ccalls || S.consult?.enabled ? { cost: ccost, credits: ccredits, tokens: ctokens, est: cest, calls: ccalls } : null;
  setTip($('#totTip'), costTip({ cost, credits, tokens, est }, expert, via));
}
// How much of the model's window the last request took, beside the cost.
function paintContext() {
  const e = chatLog.findLast((x) => x.type === 'llm' && x.usage?.prompt_tokens);
  const use = e && contextUse(e, infoFor(e.backend || S.backend, e.requested_model || S.model)?.ctx);
  const box = $('#totCtx');
  box.hidden = !use;
  if (!use) return;
  $('#totCtxN').textContent = contextPct(use.share) || fmtTok(use.used);
  box.dataset.level = use.level;
  box.style.setProperty('--ctx', use.share ?? 0);
  box.classList.toggle('unknown', use.share == null);
  setTip($('#totCtxTip'), contextTip(use));
}
function liveTotals(on) {
  clearInterval(liveTick);
  live = on ? { t0: performance.now(), held: 0, holding: 0, cost: 0, tokens: 0, perf: undefined, providers: {}, consult: { calls: 0, cost: 0, tokens: 0 } } : null;
  if (on) liveTick = setInterval(paintTotals, 1000);
  paintTotals();
}

// Times under a second say nothing at a glance: a step has its own on hover.
const LONG_MS = 1000;
const thoughtFor = (ms) => (ms >= LONG_MS ? `Thought for ${fmtMs(ms)}` : 'Thought');

// Finished steps whose details are not in the page yet: step element → the
// function that builds them (run on its first opening, or when Verbose is switched on).
const stepBodies = new WeakMap();
// Turn.fold: a turn with FOLD_AT steps or more shows only its latest FOLD_KEEP.
const FOLD_AT = 24, FOLD_KEEP = 8;
// Steps on show: a checklist step that went well is left to the plan bar.
const seenStep = (s) => !s.matches('.plan-step:not(.fail, .cancelled)');
class Turn {
  constructor(host = thread) {
    this.root = host.appendChild(el('div', 'turn'));
    this.steps = null;
    if (host === thread) setEmpty();
  }
  stepsGroup() {
    const last = this.root.lastElementChild;
    if (last?.classList.contains('steps')) return (this.steps = last);
    return (this.steps = this.root.appendChild(el('div', 'steps')));
  }
  // A long run folds its earlier steps (and the thinking between them) behind one
  // "▸ N earlier steps" row, keeping the latest FOLD_KEEP in view. Once the user
  // opens the fold it stays open for this turn.
  fold() {
    if (this.unfolded) return;
    const steps = this.root.querySelectorAll(':scope > .steps > .step');
    if (steps.length < FOLD_AT) return;
    const cut = steps[steps.length - FOLD_KEEP];
    let n = 0;
    for (const s of steps) { if (s === cut) break; if (!s.classList.contains('fold-old')) s.classList.add('fold-old'); if (seenStep(s)) n++; }
    // Thinking and step groups wholly before the cut fold too; text answers stay.
    for (const c of this.root.children) {
      if (c.contains(cut)) break;
      if (c.classList.contains('think') || c.classList.contains('steps')) c.classList.add('fold-old');
    }
    if (!this.foldBtn) {
      this.foldBtn = el('button', 'step-fold', `${fa('chevron-right')}<span></span>`);
      this.foldBtn.type = 'button';
      this.foldBtn.onclick = () => {
        this.unfolded = this.root.classList.toggle('folding') === false;
        this.foldBtn.setAttribute('aria-expanded', String(this.unfolded));
      };
      this.foldBtn.setAttribute('aria-expanded', 'false');
      this.root.classList.add('folding');
    }
    const first = [...this.root.children].find((c) => c.classList.contains('fold-old') || c.querySelector(':scope > .step.fold-old'));
    if (first && this.foldBtn.nextElementSibling !== first) first.before(this.foldBtn);
    this.foldBtn.querySelector('span').textContent = `${n} earlier step${n === 1 ? '' : 's'}`;
  }
  // The run is over: its steps and thinking go behind one "▸ 7 steps · 12s" row
  // above the answer, with what it cost and the build that ran it on hover. Left
  // open when there is no answer to show instead, in Verbose, and when the user
  // is looking at them (one is open, or they scrolled up). ms: how long it took;
  // steps: the run's own count, which is more than this turn's after a steer.
  wrapUp({ ms = 0, steps = 0, tip = '', live = false, answered = true } = {}) {
    const seen = [...this.root.querySelectorAll(':scope > .steps > .step')].filter(seenStep).length;
    if (!seen) return;
    const open = this.unfolded || document.body.classList.contains('verbose') || (live && !stick)
      || (answered && !this.root.querySelector(':scope > .md')) || !!this.root.querySelector(':scope > .think.open, :scope > .steps > .step.open');
    this.foldBtn?.remove();
    this.foldBtn = null;
    this.root.classList.remove('folding');
    for (const e of this.root.querySelectorAll('.fold-old')) e.classList.remove('fold-old');
    // A resumed run replays into the same turn: one row for both.
    this.ms = (this.ms || 0) + ms;
    this.sumBtn?.remove();
    const n = Math.min(steps || seen, seen);
    const label = `${n} step${n === 1 ? '' : 's'}`, took = this.ms >= LONG_MS ? fmtDur(this.ms) : '';
    // Only mark a delivered answer or output, not a stop, error or handoff.
    const check = answered && this.root.lastElementChild?.matches('.copy, .outputs') ? fa('circle-check', 'rf-check') : '';
    const b = this.sumBtn = el('button', `step-fold run-fold${tip ? ' has-tip' : ''}`,
      `${check}<span>${label}${took ? ` · <span class="rf-time">${took}</span>` : ''}</span>${fa('chevron-right', 'rf-caret')}${tipBox(tip)}`);
    b.type = 'button';
    b.setAttribute('aria-label', took ? `${label}, ${took}` : label);
    b.onclick = () => this.showSteps(this.root.classList.contains('shut'), true);
    this.root.querySelector(':scope > :is(.think, .steps:not(.only-plan))').before(b);
    b.classList.toggle('fresh', live);
    for (const s of this.root.querySelectorAll(':scope > .think, :scope > .steps > .step')) s.classList.add('was-seen');
    this.showSteps(open, live && !open);
  }
  // ease: folded into the row, or out of it, rather than at once.
  showSteps(on, ease = false) {
    if (ease) fold(this.root, [...this.root.querySelectorAll(':scope > :is(.steps:not(.only-plan), .think)')], on, scroller);
    this.root.classList.toggle('shut', !on);
    this.sumBtn.setAttribute('aria-expanded', String(on));
  }
  // Said in the strip on the composer only, like everything that is going on now.
  waiting(label = 'Thinking') {
    activity.set('wait', /^(Thinking|Working)$/.test(label) ? waitingOn() : label);
  }

  // Thinking from a saved reply, finished and closed (a reopened chat).
  thought({ text, ms } = {}) {
    if (!text?.trim()) return;
    const d = this.root.appendChild(el('div', 'think', `<button type="button" class="think-head" aria-expanded="false">${fa('chevron-right')}<span></span></button><div class="think-body"><div><div class="tbody"></div></div></div>`));
    d.dataset.done = 1;
    d.style.animation = 'none';
    d.querySelector('.think-head span').textContent = thoughtFor(ms);
    d.querySelector('.tbody').textContent = text;
    const head = d.querySelector('.think-head');
    head.onclick = () => head.setAttribute('aria-expanded', String(d.classList.toggle('open')));
  }

  // One LLM response: thinking, streaming text, then tool steps.
  response() {
    const t = this;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let thinkEl, thinkBody, textEl, rafT = 0, thinkOpenRaf = 0, thinkScrollRaf = 0, thinkRaf = 0, pendingThink = '';
    // The reply's text as it streams: parsed from where it can still change, and
    // only the blocks that changed are put into the page (shown: what is there now).
    let mdStream = null, shown = [];
    // Reasoning streams in many small deltas: write it to the page once a frame.
    const paintThink = () => {
      thinkRaf = 0;
      if (!thinkBody) return;
      growText(thinkBody, pendingThink);
      if (thinkStick && !thinkScrollRaf) thinkScrollRaf = requestAnimationFrame(scrollThink);
      follow();
    };
    let pendingText = '', thinkStart = 0, thinkMs = 0, thinkStick = true, lastThinkTop = 0;
    const pending = new Map();
    const setThinkOpen = (open) => {
      if (!thinkEl) return;
      thinkEl.classList.toggle('open', open);
      thinkEl.querySelector('.think-head')?.setAttribute('aria-expanded', String(open));
    };
    const scrollThink = () => {
      thinkScrollRaf = 0;
      if (!thinkEl || !thinkBody || !thinkStick || thinkEl.dataset.done || !thinkEl.classList.contains('open')) return;
      const target = thinkBody.scrollHeight - thinkBody.clientHeight;
      const diff = target - thinkBody.scrollTop;
      if (diff <= 0.5 || reducedMotion) {
        if (diff > 0) { thinkBody.scrollTop = target; lastThinkTop = thinkBody.scrollTop; }
        return;
      }
      // Glide smoothly toward the newest reasoning lines instead of snapping per chunk.
      thinkBody.scrollTop += Math.max(1.5, diff * 0.18);
      lastThinkTop = thinkBody.scrollTop;
      follow();
      thinkScrollRaf = requestAnimationFrame(scrollThink);
    };
    return {
      reasoning(r) {
        if (!r.trim()) return;
        activity.set('think');
        if (!thinkEl) {
          thinkStart = performance.now();
          thinkStick = true;
          lastThinkTop = 0;
          thinkEl = t.root.appendChild(el('div', 'think', `<button type="button" class="think-head" aria-expanded="false">${fa('chevron-right')}<span>Thinking</span></button><div class="think-body"><div><div class="tbody"></div></div></div>`));
          thinkBody = thinkEl.querySelector('.tbody');
          const head = thinkEl.querySelector('.think-head');
          head.onclick = () => setThinkOpen(!thinkEl.classList.contains('open'));
          thinkBody.addEventListener('scroll', () => {
            const top = thinkBody.scrollTop;
            const atBottom = thinkBody.scrollHeight - top - thinkBody.clientHeight < 16;
            if (top < lastThinkTop - 2) thinkStick = false;
            else if (atBottom) thinkStick = true;
            lastThinkTop = top;
          }, { passive: true });
          thinkOpenRaf = requestAnimationFrame(() => {
            thinkOpenRaf = 0;
            if (!thinkEl || thinkEl.dataset.done) return;
            void thinkEl.offsetHeight;
            setThinkOpen(true);
            follow();
            if (!thinkScrollRaf) thinkScrollRaf = requestAnimationFrame(scrollThink);
          });
        }
        pendingThink = r;
        if (!thinkRaf) thinkRaf = requestAnimationFrame(paintThink);
      },
      text(s) {
        if (!s.trim()) return;
        activity.set('write');
        this.endThinking();
        if (!textEl) { textEl = t.root.appendChild(el('div', 'md streaming')); textEl.dir = 'auto'; mdStream = new MdStream(); shown = []; }
        pendingText = s;
        if (!rafT) rafT = requestAnimationFrame(() => { rafT = 0; shown = mdPatch(textEl, shown, mdStream.update(pendingText)); showLoadedImages(textEl); follow(); });
      },
      endThinking() {
        if (thinkRaf) { cancelAnimationFrame(thinkRaf); paintThink(); }
        if (thinkOpenRaf) cancelAnimationFrame(thinkOpenRaf), thinkOpenRaf = 0;
        if (thinkScrollRaf) cancelAnimationFrame(thinkScrollRaf), thinkScrollRaf = 0;
        if (thinkEl && !thinkEl.dataset.done) {
          thinkEl.dataset.done = 1;
          const s = thinkEl.querySelector('.think-head span');
          s.className = '';
          thinkMs = Math.round(performance.now() - thinkStart);
          s.textContent = thoughtFor(thinkMs);
          setThinkOpen(false);
        }
      },
      toolStart(i, name) {
        activity.set('plan', stepLabel(name), icon(name));
        this.endThinking();
        pending.set(i, t.step(name, stepLabel(name)));
      },
      stepAt(i, name) {
        if (!pending.has(i)) pending.set(i, t.step(name, stepLabel(name)));
        return pending.get(i);
      },
      finish(msg) {
        this.endThinking();
        // Kept with the reply (never sent: _ fields stay local) so a reopened chat shows it.
        if (thinkEl && pendingThink.trim()) msg._think = { text: pendingThink, ms: thinkMs };
        if (rafT) cancelAnimationFrame(rafT), rafT = 0;
        const text = (msg.content || '').trim();
        if (textEl && text) {
          textEl.classList.remove('streaming');
          shown = mdPatch(textEl, shown, mdBlocks(text));
          showLoadedImages(textEl);
          textEl.after(copyBtn(text));
        } else if (textEl) {
          textEl.remove();
          textEl = null;
        } else if (text) {
          const d = t.root.appendChild(el('div', 'md', md(text)));
          d.dir = 'auto';
          showLoadedImages(d);
          d.after(copyBtn(text));
        }
        return (msg.tool_calls || []).map((tc, i) => this.stepAt(i, tc.function.name));
      },
      // A failed attempt that will be retried: take its partial output off screen.
      discard() {
        if (rafT) cancelAnimationFrame(rafT), rafT = 0;
        if (thinkOpenRaf) cancelAnimationFrame(thinkOpenRaf), thinkOpenRaf = 0;
        if (thinkScrollRaf) cancelAnimationFrame(thinkScrollRaf), thinkScrollRaf = 0;
        thinkEl?.remove(); textEl?.remove();
        for (const s of pending.values()) s.el.remove();
        if (t.steps && !t.steps.children.length) { t.steps.remove(); t.steps = null; }
        thinkEl = thinkBody = textEl = mdStream = null;
        pendingThink = '';
        shown = [];
        pending.clear();
      },
    };
  }

  step(name, label, { model } = {}) {
    const isConsult = name === 'consult', boxed = BOXED.has(name);
    // The plan bar shows the checklist: its own steps appear only when one fails (or in Verbose).
    const planStep = name === 'checklist';
    const s = el('div', `step${boxed ? ' boxed' : ''}${planStep ? ' plan-step' : ''} running`);
    if (isConsult) s.classList.add('expert-step');
    s.innerHTML = `<button type="button" class="step-head" aria-expanded="false"><span class="sicon">${boxed ? MATRIX_HTML : icon(name, undefined, model)}</span><span class="slabel"></span><span class="stime"></span><span class="sstate"></span></button><div class="step-body"><div></div></div>`;
    const setLabel = (l) => {
      const txt = plainLabel(l);
      const elLab = s.querySelector('.slabel');
      const m = isConsult && txt.match(/^(.+?)(\s·\s≈?\$[\d.]+)$/);
      if (m) elLab.innerHTML = `${esc(m[1])}<span class="consult-cost">${esc(m[2])}</span>`;
      else elLab.textContent = txt;
    };
    setLabel(label);
    const head = s.querySelector('.step-head');
    head.onclick = () => { stepBodies.get(s)?.(); head.setAttribute('aria-expanded', String(s.classList.toggle('open'))); };
    if (this.sumBtn) this.showSteps(true);
    const group = this.stepsGroup();
    if (!planStep) group.classList.remove('only-plan');
    else if (!group.children.length) group.classList.add('only-plan');
    group.appendChild(s);
    this.fold();
    follow();
    // Output streamed by a tool that thinks as it goes (the expert): shown live if the user opens the step.
    let streamed = { reasoning: '', text: '' }, streamRaf = 0, streamEl = null;
    const paintStream = () => {
      streamRaf = 0;
      const body = s.querySelector('.step-body > div');
      if (!streamEl) streamEl = body.appendChild(el('div', 'live', '<span class="k lk-think">Thinking</span><pre class="lv-think"></pre><span class="k lk-text">Answer</span><pre class="lv-text"></pre>'));
      for (const [k, v] of [['think', streamed.reasoning], ['text', streamed.text]]) {
        const pre = streamEl.querySelector(`.lv-${k}`);
        const stick = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 24;
        growText(pre, v);
        pre.hidden = streamEl.querySelector(`.lk-${k}`).hidden = !v;
        if (stick) pre.scrollTop = pre.scrollHeight;
      }
      follow();
    };
    const api = {
      el: s,
      stream(p) {
        streamed = { reasoning: p.reasoning || '', text: p.text || '' };
        if (!streamRaf) streamRaf = requestAnimationFrame(paintStream);
      },
      label(l, args) {
        setLabel(l);
        if (args && (!boxed || !s.classList.contains('running'))) s.querySelector('.sicon').innerHTML = icon(name, args, model);
      },
      done(ok, { label, args, result, ms, image }) {
        if (streamRaf) cancelAnimationFrame(streamRaf), streamRaf = 0;
        s.classList.remove('running');
        const cancelled = !ok && label === 'Cancelled';
        s.classList.add(ok ? 'ok' : cancelled ? 'cancelled' : 'fail');
        if (!ok) s.parentElement?.classList.remove('only-plan');
        if (boxed) s.querySelector('.sicon').innerHTML = icon(name, args, model);
        if (label || args) api.label(label || s.querySelector('.slabel').textContent, args);
        const rawLab = plainLabel(label) || '';
        s.querySelector('.slabel').title = [isConsult ? rawLab.replace(/\s·\s≈?\$[\d.]+$/, '') : rawLab, ms != null && fmtMs(ms)].filter(Boolean).join(' · ');
        s.querySelector('.sstate').innerHTML = ok || cancelled ? CHEV : XMARK;
        if (ms >= LONG_MS) s.querySelector('.stime').textContent = fmtMs(ms);
        const body = s.querySelector('.step-body > div');
        streamEl = null;
        // The details are built when the step is first opened (stepbody.js), or now
        // if they already show: the step is open, or the panel is set to Verbose.
        const reasoning = streamed.reasoning;
        const fill = () => {
          stepBodies.delete(s);
          body.innerHTML = stepBodyHtml({ name, ok, cancelled, args, result, reasoning });
          if (image) {
            body.appendChild(el('span', 'k', 'View'));
            // Opens full size in the same lightbox as output images.
            const zoom = body.appendChild(el('button', 'shot-btn'));
            zoom.type = 'button';
            zoom.title = 'View full size';
            const img = zoom.appendChild(el('img', 'shot'));
            img.src = image;
            img.alt = label || 'Captured view';
            zoom.onclick = () => {
              const mime = String(image).match(/^data:([^;,]+)/)?.[1] || 'image/png';
              const b64 = String(image).split(',')[1] || '';
              openLightbox({ kind: 'image', name: `step-view.${mime.split('/')[1] || 'png'}`, mime, dataUrl: image, bytes: Math.floor(b64.length * 3 / 4), width: img.naturalWidth, height: img.naturalHeight, description: img.alt });
            };
          }
        };
        if (s.classList.contains('open') || document.body.classList.contains('verbose')) fill();
        else { body.textContent = ''; stepBodies.set(s, fill); }
        follow();
      },
    };
    return api;
  }

  outputs(files, { silent = false } = {}) {
    if (!Array.isArray(files) || !files.length) return;
    const wrap = el('div', 'outputs');
    if (silent) wrap.style.animation = 'none';
    if (files.length > 1) {
      const bar = el('div', 'out-bar', `<span>${files.length} output files</span><button type="button" class="btn ghost sm out-all">${fa('download')}<span>Download all</span></button>`);
      bar.querySelector('.out-all').onclick = (e) => {
        const btn = e.currentTarget;
        files.forEach((f, idx) => setTimeout(() => downloadFile(f), idx * 120));
        flashSaved(btn, 'Saved all', 'Download all');
      };
      wrap.appendChild(bar);
    }
    for (const f of files) wrap.appendChild(renderOutputCard(f));
    this.root.appendChild(wrap);
    follow();
  }

  // What a run took, from its totals: on hover on its row (the chat's own are in the footer).
  meta(data, { live = false } = {}) {
    this.wrapUp({ ms: data.ms, steps: data.steps, live, tip: runTip(data) });
    follow();
  }
  notice(text) { this.root.appendChild(el('div', 'notice', esc(text))); follow(); }
  // progress: what the checklist says is done and left (runlife.js progressReport).
  error(text, retry, status, { progress = '', code = '', resetsAt = 0 } = {}) {
    const help = (code && planHelp(code, text, resetsAt)) || errorHelp(status, text);
    const c = el('div', 'err-card', `<div class="et"><b>${fa('triangle-exclamation')}${esc(help.title)}</b>${help.hint ? `${esc(help.hint)}${help.raw === false ? '' : `<br><small class="raw">${esc(text)}</small>`}` : esc(text)}</div>`);
    c.setAttribute('role', 'alert');
    if (progress) c.querySelector('.et').appendChild(el('div', 'err-progress')).textContent = progress;
    const acts = el('div', 'err-acts');
    for (const a of help.actions) {
      const b = a.href ? el('a', 'btn ghost sm', esc(a.label)) : el('button', 'btn ghost sm', esc(a.label));
      if (a.href) Object.assign(b, { href: a.href, target: '_blank', rel: 'noopener' });
      else b.onclick = () => { if (a.keep !== true) c.remove(); a.run(); };
      acts.appendChild(b);
    }
    if (retry && help.retry !== false) {
      const b = el('button', 'btn ghost sm', 'Retry');
      b.onclick = () => { c.remove(); retry(); };
      acts.appendChild(b);
    }
    // For a bug report: build, model, the error and the last log entries (never keys).
    const diag = el('button', 'btn ghost sm', 'Copy diagnostics');
    diag.onclick = async () => {
      try { await navigator.clipboard.writeText(diagnosticsText(text, status)); } catch { toast('Couldn’t copy'); return; }
      toast('Diagnostics copied');
    };
    acts.appendChild(diag);
    c.appendChild(acts);
    this.root.appendChild(c);
    follow();
  }

  // A card asking the user something, with buttons, in the bottom bar in place
  // of the composer; resolves with the id of the one pressed, or null when the
  // run is stopped. The chat keeps a record of what was decided.
  // question: said large in place of the title, when the strip above already
  // says why it is asking (the title is still read out).
  // remote: handed a function that presses a button in the user's place (runBridged).
  ask({ icon = 'hand', title, detail = '', question = '', sub = '', buttons }, signal, remote) {
    return new Promise((resolve) => {
      const card = dockCard({ icon, title, cls: question ? 'dk-question' : '' });
      card.setAttribute('role', 'alertdialog');
      const body = el('div', 'dk-body', '<span></span><small></small>');
      body.querySelector('span').textContent = question || detail;
      body.querySelector('small').textContent = sub;
      const acts = el('div', 'ap-acts');
      card.append(body, acts);
      const head = card.querySelector('.dk-head b');
      head.id = 'ask-' + newId(); body.id = head.id + 'd';
      card.setAttribute('aria-labelledby', head.id);
      card.setAttribute('aria-describedby', body.id);
      let over = false;
      const done = (id, label) => {
        if (over) return;
        over = true;
        signal?.removeEventListener('abort', onAbort);
        if (badgeOn === 'wait') badge('');
        dockClose(card);
        this.root.appendChild(recordCard({ icon, title, detail, sub, state: label || 'Stopped', ok: !!id }));
        follow();
        resolve(id);
      };
      const onAbort = () => done(null);
      signal?.addEventListener('abort', onAbort, { once: true });
      for (const b of buttons) {
        const btn = el('button', `btn sm ${b.primary ? 'ap-ok' : 'ghost'}`, esc(b.label));
        btn.type = 'button';
        btn.onclick = () => done(b.id, b.done || b.label);
        acts.appendChild(btn);
      }
      remote?.((ok) => { const b = buttons.find((x) => x.id === (ok ? 'ok' : 'deny')); done(b.id, b.done || b.label); });
      dockOpen(card);
      follow(true);
      attention(card, `${title}. ${detail}`);
    });
  }
}

// ── The bottom bar: a card that needs the user takes the composer's place ──
// Questions (ask_user), approvals, caps and request_help. The newest shows; the
// one under it comes back when it closes. The status row above stays.
const composerBox = $('#composer'), dockSlot = $('#dockCard');
const docked = [];
function dockOpen(card) {
  docked.push(card);
  paintDock();
}
function dockClose(card) {
  const i = docked.indexOf(card);
  if (i < 0) return;
  const hadFocus = card.contains(document.activeElement);
  docked.splice(i, 1);
  card.remove();
  paintDock();
  // Focus was on the card: it goes back to the composer, not to the page body.
  if (hadFocus) (docked.at(-1)?.querySelector('button, input, textarea') || input).focus();
}
function paintDock() {
  const top = docked.at(-1);
  if (top) { if (dockSlot.firstChild !== top) dockSlot.replaceChildren(top); }
  else dockSlot.replaceChildren();
  dockSlot.hidden = !top;
  composerBox.classList.toggle('asking', !!top);
  composerBox.classList.toggle('asking-secret', !!top?.classList.contains('dk-secret'));
  if (top) { closeSlash(); closeMention(); }
}
// A bottom-bar card: its head (icon, title, and Stop while a run waits on it);
// the caller adds the body and buttons.
function dockCard({ icon, title, cls = '', canStop = false }) {
  const card = el('div', `dock-card ${cls}`.trim(), `<div class="dk-head">${iconOf(icon)}<b></b>${canStop ? '<button type="button" class="dk-stop" title="Stop the agent (Esc)" aria-label="Stop the agent"><span class="sq"></span></button>' : ''}</div>`);
  card.querySelector('.dk-head b').textContent = title;
  card.querySelector('.dk-stop')?.addEventListener('click', () => stop());
  return card;
}
// What a bottom-bar card leaves in the chat: what was asked and how it ended.
function recordCard({ icon, title, detail = '', sub = '', state = '', ok = true, cls = '', silent = false }) {
  const rec = el('div', `approve-card rec ${ok ? 'approved' : 'denied'} ${cls}`.trim(), `<div class="ap-text"><b>${iconOf(icon)}</b><span></span><small></small></div><div class="ap-acts"><span class="ap-state"></span></div>`);
  rec.querySelector('b').append(title);
  rec.querySelector('.ap-text > span').textContent = detail;
  rec.querySelector('small').textContent = sub;
  rec.querySelector('.ap-state').textContent = state;
  if (silent) rec.style.animation = 'none';
  return rec;
}

// The text "Copy diagnostics" puts on the clipboard (runlife.js diagnostics).
function diagnosticsText(error, status) {
  const { keys, bases, prices, instructions, recent, consult, ...rest } = S;
  const settings = Object.fromEntries(Object.entries(rest).filter(([, v]) => v == null || typeof v !== 'object'));
  return diagnostics({
    version: VERSION, browser: navigator.userAgent, backend: S.backend, model: S.model, fallback: S.fallback,
    settings: { ...settings, consult: consult?.enabled ? `${consult.backend}:${consult.model}` : 'off' },
    error, status, log: chatLog, secrets: settingSecrets(S),
  });
}

// A card that needs the user: announced, badged, and focused. It stands in for
// the composer, so focus that was there (a steer message being typed) goes to it.
function attention(card, text, { focus = true } = {}) {
  badge('wait');
  notifyRun('wait', text);
  announce(text);
  // The first button is always the safe one (Deny, Stop).
  if (focus || (composerBox.contains(document.activeElement) && !card.contains(document.activeElement))) card.querySelector('.ap-acts button')?.focus();
}

// ── Toolbar badge: "!" waiting on you, "✓" done, "×" failed (runlife.js BADGE) ──
// One badge for the whole browser (a run can move between tabs). Cleared when the
// next run starts and when the panel is looked at. Firefox shows it on the
// toolbar button too; anything without chrome.action just has no badge.
let badgeOn = '';
function badge(kind) {
  const a = globalThis.chrome?.action;
  if (!a?.setBadgeText) return;
  // Done or failed while the user is looking at the panel: nothing to point at.
  if (kind && kind !== 'wait' && document.hasFocus()) kind = '';
  if (kind === badgeOn) return;
  badgeOn = kind;
  const b = BADGE[kind];
  try {
    a.setBadgeText({ text: b ? b.text : '' })?.catch?.(() => {});
    if (b) a.setBadgeBackgroundColor?.({ color: b.color })?.catch?.(() => {});
  } catch {}
}
// The same moments as a desktop notification (C1), when the setting is on and
// the browser gave the permission. Only while the panel isn't being looked at.
let noteId = '';
function notifyRun(kind, detail = '') {
  const n = globalThis.chrome?.notifications;
  if (!S.notify || !n?.create || document.hasFocus()) return;
  const opts = runNotification(kind, { about: messages.length ? chatTitle(messages) : '', detail });
  if (!opts) return;
  if (noteId) n.clear(noteId)?.catch?.(() => {});
  noteId = `tuff-run-${Date.now()}`;
  try { n.create(noteId, opts)?.catch?.(() => {}); } catch {}
}
// Clicking it brings this panel's window forward.
globalThis.chrome?.notifications?.onClicked?.addListener((id) => {
  if (id !== noteId) return;
  if (agent.windowId != null) chrome.windows.update(agent.windowId, { focused: true }).catch(() => {});
  chrome.notifications.clear(id)?.catch?.(() => {});
});
addEventListener('focus', () => { if (badgeOn && badgeOn !== 'wait') badge(''); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && badgeOn && badgeOn !== 'wait') badge(''); });

// Plain-language help for the errors people can fix themselves (key, credits, model).
// What TuffAgent's own server refused a call over (account.js), with the button that sorts it out.
function planHelp(code, text, resetsAt) {
  const p = planProblem(code, text, { me: account.me, resetsAt });
  if (code === 'no_model') account.refresh(); // brings the new list, which moves this off the old model
  const run = {
    signin: ['Sign in', () => planScreen.open('email')], plans: ['Choose a plan', () => planScreen.open()],
    upgrade: ['Upgrade', () => accountSheet.open('change')], card: ['Update card', () => accountSheet.portal()], account: ['Open Account', () => accountSheet.open()], models: ['Change model', () => openPicker()],
  };
  const actions = p.actions.map((a) => ({ label: run[a][0], keep: true, run: run[a][1] }));
  if (p.actions.length && code !== 'no_model' && ownKeys().length) actions.push({ label: 'Use my own key', keep: true, run: () => openPicker() });
  return { ...p, actions, raw: false };
}
function errorHelp(status, text) {
  const be = BACKENDS[S.backend] || BACKENDS.openrouter;
  if (status === 401 || /\b401\b|invalid api key|no auth/i.test(text)) {
    return { title: 'Key rejected', hint: `${be.name} didn’t accept your key. It may have been revoked or deleted.`, retry: false,
      actions: [{ label: 'Update key', run: () => openProviders() }] };
  }
  if (status === 402 || /\b402\b|insufficient (credits|balance|quota)|more credits|exceeded your current quota/i.test(text)) {
    return { title: 'Out of credits', hint: `Your ${be.name} account needs more credit for this model. Add some, or switch to a free or cheaper model.`,
      actions: [...(be.billUrl ? [{ label: 'Add credits', href: be.billUrl }] : []), { label: 'Change model', keep: true, run: () => openPicker() }] };
  }
  if (status === 404 || /no endpoints found|not a valid model|model.{0,20}not (found|available)/i.test(text)) {
    return { title: 'Model unavailable', hint: 'This model can’t take the request right now (or doesn’t support tools). Pick another one.',
      actions: [{ label: 'Change model', keep: true, run: () => openPicker() }] };
  }
  if (status === 429) return { title: 'Rate limited', hint: 'The provider is busy. Wait a moment and retry, or try another model.', actions: [] };
  if (/Connection to .{1,40} failed/.test(text) && !navigator.onLine) return { title: 'You’re offline', hint: 'Reconnect, then retry.', actions: [] };
  return { title: 'Something went wrong', actions: [] };
}

// Small JPEG thumbnail for a step screenshot (A8): stored locally on tool results
// so reopened chats keep a visual preview without keeping multi-hundred-KB frames.
const STEP_THUMB_MAX_W = 320, STEP_THUMB_QUALITY = 0.5, STEP_THUMB_MAX_CHARS = 24000;
async function makeStepThumb(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return '';
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return '';
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const bmp = await createImageBitmap(blob);
    try {
      const scale = bmp.width > STEP_THUMB_MAX_W ? STEP_THUMB_MAX_W / bmp.width : 1;
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const cv = new OffscreenCanvas(w, h);
      cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
      const out = await cv.convertToBlob({ type: 'image/jpeg', quality: STEP_THUMB_QUALITY });
      const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(out); });
      return typeof url === 'string' && url.length <= STEP_THUMB_MAX_CHARS ? url : '';
    } finally { bmp.close?.(); }
  } catch { return ''; }
}

// Rebuild the transcript from saved messages, mounting only the tail upfront
// for long chats and prepending earlier slices on demand (G5).
let replayCursor = 0, replayState = null;
function renderReplayRange(slices, from, to, results, { lastTyped, lastReply }) {
  const frag = document.createDocumentFragment();
  let turn = null, bubble = null;
  for (let s = from; s < to; s++) {
    const slice = slices[s];
    if (slice.kind === 'user') {
      turn = null;
      for (const at of slice.indices) {
        const m = messages[at];
        if (typed(m)) bubble = userBubble(m._display ?? m.content, { msg: m._steer ? null : m, host: frag });
        else if (m._userImg && bubble) bubbleImages(bubble, userImages(m));
      }
    } else {
      turn = null;
      for (const at of slice.indices) {
        const m = messages[at];
        if (m.role === 'assistant') turn = replayReply(m, turn, results, { open: at === lastReply && at > lastTyped && !running, host: frag });
        if (m._error) {
          turn ||= new Turn(frag);
          turn.root.style.animation = 'none';
          turn.error(m._error.text, at === messages.length - 1 && !running && !m._gap ? retryRun : null, m._error.status, { progress: m._error.progress, code: m._error.code, resetsAt: m._error.resetsAt });
          turn.root.lastElementChild.style.animation = 'none';
        }
      }
      // Steered, or saved without its totals: folded all the same once something follows it.
      if (turn && !turn.sumBtn && s < slices.length - 1) turn.wrapUp({ answered: false });
    }
  }
  return frag;
}
function updateReplayBar(bar, slices, cursor) {
  const btn = bar.querySelector('button');
  if (btn) btn.textContent = `Show earlier (${hiddenReplaySummary(slices, cursor)})`;
}
function loadMoreReplay() {
  if (replayCursor <= 0 || !replayState) return;
  stick = false;
  const prevH = scroller.scrollHeight, prevTop = scroller.scrollTop;
  const { slices, results, lastTyped, lastReply, bar } = replayState;
  const nextStart = replayWindowStart(slices, replayCursor);
  const frag = renderReplayRange(slices, nextStart, replayCursor, results, { lastTyped, lastReply });
  replayCursor = nextStart;
  if (bar?.parentNode === thread) {
    bar.after(frag);
    if (replayCursor <= 0) { bar.remove(); replayState.bar = null; }
    else updateReplayBar(bar, slices, replayCursor);
  }
  markLastUser();
  scroller.scrollTop = prevTop + (scroller.scrollHeight - prevH);
}
function replay() {
  waitDock?.close();
  thread.innerHTML = '';
  replayCursor = 0;
  replayState = null;
  const results = new Map(messages.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, m]));
  // Cards that still want an answer: only on the chat's last reply, with nothing typed after it.
  const lastTyped = messages.findLastIndex(typed), lastReply = messages.findLastIndex((m) => m.role === 'assistant');
  const slices = replaySlices(messages);
  const start = replayWindowStart(slices, slices.length);
  if (start > 0) {
    const bar = el('div', 'replay-more', '<button type="button" class="btn ghost sm"></button>');
    updateReplayBar(bar, slices, start);
    bar.querySelector('button').onclick = () => loadMoreReplay();
    thread.appendChild(bar);
    replayCursor = start;
    replayState = { slices, results, lastTyped, lastReply, bar };
  }
  thread.appendChild(renderReplayRange(slices, start, slices.length, results, { lastTyped, lastReply }));
  markLastUser();
  if (elsewhere && elsewhere === chatId) elsewhereCard();
  else if (resumable && !running) offerResume();
  setEmpty();
  paintTotals();
  follow(true);
}
function replayReply(m, turn, results, { open, host = thread }) {
  turn ||= new Turn(host);
  turn.root.style.animation = 'none';
  if (m._think) turn.thought(m._think);
  const text = (m.content || '').trim();
  if (text) { const d = el('div', 'md', md(text)); d.dir = 'auto'; showLoadedImages(d); turn.root.append(d, copyBtn(text)); }
  for (const tc of m.tool_calls || []) {
    const r = results.get(tc.id);
    const [name, parsed] = callOf(tc), args = parsed || {};
    const st = turn.step(name, r?._label || stepLabel(name, args), { model: r?._model });
    st.el.style.animation = 'none';
    const stepArgs = name === 'output_file' && typeof args?.content === 'string' && args.content.length > 600
      ? { ...args, content: args.content.slice(0, 600) + `\n…(${args.content.length} chars)` } : args;
    st.done(r?._ok !== false, { label: r?._label, args: stepArgs, result: r?.content, ms: r?._ms, image: r?._thumb });
    if (r?._ask) askReplay(turn, r._ask);
  }
  if (m._wait) waitCard(turn, m._wait, { open, quiet: true });
  if (m._outputs?.length) turn.outputs(m._outputs, { silent: true });
  if (m._meta) turn.meta(m._meta);
  return turn;
}

// request_help: what the agent needs. The chat keeps a record; while it is
// still waiting, the bottom bar has a reply box, "Done, continue" and Dismiss
// (back to the composer, where any message answers it too). The run has ended;
// the answer is sent as the user's next message. open: still waiting (the live
// card, or a reopened chat's last reply).
let waitDock = null;
function waitCard(turn, w, { open = true, quiet = false } = {}) {
  const needed = String(w?.needed_from_user || w?.reason || 'Reply to continue.');
  const sub = w?.reason && w.reason !== needed ? w.reason : '';
  const rec = recordCard({ icon: 'hand', title: 'Waiting for you', detail: needed, sub, state: open ? 'Waiting' : 'Answered', cls: 'wait-rec', silent: quiet });
  turn.root.appendChild(rec);
  if (!open) return;
  waitDock?.close();
  const card = dockCard({ icon: 'hand', title: 'Waiting for you', cls: 'dk-wait' });
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', 'Waiting for you');
  const body = el('div', 'dk-body', '<span></span><small></small>');
  body.querySelector('span').textContent = needed;
  body.querySelector('small').textContent = sub;
  const form = el('form', 'wait-reply', `<textarea rows="1" placeholder="Reply to the agent" aria-label="Reply to the agent"></textarea>
    <div class="ap-acts"><button type="button" class="btn ghost sm w-later">Dismiss</button><span class="aq-gap"></span><button type="button" class="btn ghost sm w-done">Done, continue</button><button type="submit" class="btn sm ap-ok">Send</button></div>`);
  card.append(body, form);
  const box = form.querySelector('textarea');
  const api = {
    close(state) {
      if (waitDock === api) waitDock = null;
      if (state) rec.querySelector('.ap-state').textContent = state;
      dockClose(card);
    },
  };
  waitDock = api;
  const answer = (text) => {
    if (running || starting || !text.trim()) return;
    api.close('Answered');
    badge('');
    send(text);
  };
  form.onsubmit = (e) => { e.preventDefault(); answer(box.value); };
  box.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); answer(box.value); } };
  box.oninput = () => { box.style.height = 'auto'; box.style.height = Math.min(box.scrollHeight, 120) + 'px'; };
  form.querySelector('.w-done').onclick = () => answer('Done. Continue.');
  form.querySelector('.w-later').onclick = () => { api.close(); input.focus(); };
  const hadFocus = composerBox.contains(document.activeElement);
  dockOpen(card);
  follow(true);
  if (hadFocus) box.focus();
  if (!quiet) attention(card, `Waiting for you: ${needed}`, { focus: false });
}

// ask_user: the agent's questions in the bottom bar, one at a time when there
// are several (tabs to move between them), each with its choices and an Other
// box for the user's own words. Resolves with one { picked, other } per
// question, or null when skipped or stopped. The chat keeps what was answered.
// remote: handed a function that answers in the user's place (a companion run's agent).
// A question with `fixed` has no Other box.
function askCard(turn, questions, signal, remote) {
  return new Promise((resolve) => {
    const n = questions.length;
    const state = questions.map(() => ({ picked: [], other: '', useOther: false }));
    let at = 0, moving = 0;
    const card = dockCard({ icon: questions[0].icon || 'circle-question', title: '', cls: 'dk-q', canStop: true });
    card.insertAdjacentHTML('beforeend', `<div class="aq-tabs" role="tablist" aria-label="Questions"></div>
      <div class="aq-body"><div class="aq-q"></div><small class="aq-hint"></small><div class="aq-opts"></div></div>
      <div class="ap-acts"><button type="button" class="btn ghost sm aq-skip">Skip</button><span class="aq-gap"></span><button type="button" class="btn ghost sm aq-back">Back</button><button type="button" class="btn sm ap-ok aq-next"><span class="aq-next-l">Next</span><kbd class="aq-key" aria-hidden="true">⏎</kbd></button></div>`);
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', n > 1 ? `${n} questions from the agent` : 'Question from the agent');
    const $c = (sel) => card.querySelector(sel);
    const title = $c('.dk-head b'), tabs = $c('.aq-tabs'), opts = $c('.aq-opts'), nextB = $c('.aq-next'), backB = $c('.aq-back');
    tabs.hidden = n < 2;
    const done = (i) => state[i].picked.length > 0 || (state[i].useOther && !!state[i].other.trim());
    const allDone = () => state.every((_, i) => done(i));
    // Checks, tabs and buttons, without redrawing the question (the Other box keeps focus).
    const refresh = () => {
      const q = questions[at], st = state[at];
      opts.querySelectorAll('.aq-opt:not(.aq-other)').forEach((b, i) => b.setAttribute('aria-checked', String(st.picked.includes(q.options[i].label))));
      opts.querySelector('.aq-other')?.setAttribute('aria-checked', String(st.useOther && !!st.other.trim()));
      tabs.querySelectorAll('button').forEach((t, i) => { t.setAttribute('aria-selected', String(i === at)); t.classList.toggle('done', done(i)); });
      backB.hidden = at === 0;
      const last = at === n - 1;
      nextB.querySelector('.aq-next-l').textContent = last ? 'Submit' : 'Next';
      keyHint();
      nextB.disabled = last ? !allDone() : !done(at);
    };
    const paint = () => {
      const q = questions[at], st = state[at];
      title.textContent = n > 1 ? `Question ${at + 1} of ${n}` : q.title || 'Question';
      $c('.aq-q').textContent = q.question;
      $c('.aq-hint').textContent = q.fixed ? q.hint : !q.options.length ? 'Type your answer.' : q.multi ? 'Pick any that apply, or add your own.' : 'Pick one, or type your own.';
      opts.innerHTML = '';
      opts.setAttribute('role', q.multi ? 'group' : 'radiogroup');
      opts.setAttribute('aria-label', q.question);
      q.options.forEach((o, i) => {
        const b = el('button', `aq-opt${q.multi ? ' multi' : ''}`, `<span class="aq-mark"></span><span class="aq-l"><span></span><small></small></span>${i < 9 ? `<kbd>${i + 1}</kbd>` : ''}`);
        b.type = 'button';
        b.setAttribute('role', q.multi ? 'checkbox' : 'radio');
        b.querySelector('.aq-l span').textContent = o.label;
        b.querySelector('.aq-l small').textContent = o.description || '';
        b.onclick = () => pick(i);
        opts.appendChild(b);
      });
      if (q.fixed) { refresh(); return; }
      const row = el('label', `aq-opt aq-other${q.multi ? ' multi' : ''}`, '<span class="aq-mark"></span><textarea rows="1" maxlength="2000" autocomplete="off"></textarea>');
      row.setAttribute('role', q.multi ? 'checkbox' : 'radio');
      const box = row.querySelector('textarea');
      const fit = () => { box.style.height = 'auto'; box.style.height = Math.min(box.scrollHeight, 120) + 'px'; };
      box.placeholder = q.options.length ? 'Other: type your own answer' : 'Your answer';
      box.setAttribute('aria-label', q.options.length ? 'Other answer' : 'Your answer');
      box.value = st.other;
      box.oninput = () => {
        fit();
        st.other = box.value;
        st.useOther = !!box.value.trim();
        if (st.useOther && !q.multi) st.picked = [];
        refresh();
      };
      // In a multi-select, the mark turns the typed answer on and off.
      row.querySelector('.aq-mark').onclick = (e) => { if (q.multi && st.other.trim()) { e.preventDefault(); st.useOther = !st.useOther; refresh(); } };
      opts.appendChild(row);
      fit();
      refresh();
    };
    const go = (i) => { clearTimeout(moving); at = Math.max(0, Math.min(n - 1, i)); paint(); opts.querySelector('[aria-checked="true"], .aq-opt')?.focus(); };
    const pick = (i, { advance = true } = {}) => {
      const q = questions[at], st = state[at], label = q.options[i].label;
      if (q.multi) st.picked = st.picked.includes(label) ? st.picked.filter((l) => l !== label) : [...st.picked, label];
      else { st.picked = [label]; st.useOther = false; }
      refresh();
      // One pick answers a single-choice question: on to the next one still open.
      if (advance && !q.multi && at < n - 1) {
        const from = at;
        clearTimeout(moving);
        moving = setTimeout(() => {
          if (at !== from || !card.isConnected) return;
          const open = state.findIndex((_, j) => j > from && !done(j));
          go(open < 0 ? from + 1 : open);
        }, 220);
      }
    };
    questions.forEach((q, i) => {
      const t = el('button', 'aq-tab', `${fa('check')}<span></span>`);
      t.type = 'button';
      t.setAttribute('role', 'tab');
      t.querySelector('span').textContent = q.header || `Q${i + 1}`;
      t.title = q.question;
      t.onclick = () => go(i);
      tabs.appendChild(t);
    });
    const finish = (answers, label) => {
      clearTimeout(moving);
      signal?.removeEventListener('abort', onAbort);
      if (badgeOn === 'wait') badge('');
      dockClose(card);
      turn.root.appendChild(askRecord(questions, answers, label));
      follow();
      resolve(answers);
    };
    const onAbort = () => finish(null, 'Stopped');
    signal?.addEventListener('abort', onAbort, { once: true });
    $c('.aq-skip').onclick = () => finish(null, 'Skipped');
    backB.onclick = () => go(at - 1);
    nextB.onclick = () => {
      if (at < n - 1) { go(at + 1); return; }
      if (!allDone()) { go(state.findIndex((_, i) => !done(i))); return; }
      finish(state.map((st) => ({ picked: [...st.picked], other: st.useOther ? st.other.trim() : '' })), 'Answered');
    };
    // Enter is Next / Submit (on a choice of a single-choice question, it picks
    // that one first); Skip, Back, Stop and the tabs keep Enter for themselves.
    // In the Other box Enter is a new line, and ⌘⏎ (Ctrl+Enter off a Mac) is
    // Next / Submit: the hint on the button says which.
    // 1–9 pick a choice, unless the user is typing in the Other box.
    const keyHint = () => {
      const typing = document.activeElement?.tagName === 'TEXTAREA' && card.contains(document.activeElement);
      nextB.querySelector('.aq-key').textContent = typing ? (MAC ? '⌘⏎' : 'Ctrl ⏎') : '⏎';
      nextB.title = `${nextB.querySelector('.aq-next-l').textContent} (${typing ? (MAC ? '⌘⏎' : 'Ctrl+Enter') : '⏎'})`;
    };
    card.addEventListener('focusin', keyHint);
    card.addEventListener('focusout', () => setTimeout(keyHint));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && !e.shiftKey && !e.altKey) {
        const typing = e.target.tagName === 'TEXTAREA';
        const mod = MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
        if (typing ? !mod : (e.metaKey || e.ctrlKey) && !mod) return;
        if (e.target.closest('.aq-skip, .aq-back, .dk-stop, .aq-tab')) return;
        e.preventDefault();
        const q = questions[at], opt = e.target.closest('.aq-opt:not(.aq-other)');
        if (opt && !q.multi) {
          const i = [...opts.querySelectorAll('.aq-opt:not(.aq-other)')].indexOf(opt);
          if (i >= 0 && !state[at].picked.includes(q.options[i].label)) pick(i, { advance: false });
        }
        clearTimeout(moving);
        if (!nextB.disabled) nextB.click();
        return;
      }
      if (e.target.tagName === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey || !/^[1-9]$/.test(e.key)) return;
      const i = +e.key - 1;
      if (i < questions[at].options.length) { e.preventDefault(); pick(i); }
    });
    paint();
    remote?.((answers) => finish(answers, `Answered by ${bridge.by}`));
    dockOpen(card);
    follow(true);
    attention(card, `${n > 1 ? `${n} questions` : 'A question'} from the agent: ${questions[0].question}`, { focus: false });
    opts.querySelector('.aq-opt')?.focus();
  });
}
// What the chat keeps of the questions: each with what the user chose.
function askRecord(questions, answers, label, { silent = false, secret = false } = {}) {
  const n = questions.length;
  const rec = recordCard({ icon: secret ? 'key' : 'circle-question', title: secret ? (n > 1 ? `${n} secrets` : 'Secret') : n > 1 ? `${n} questions` : 'Question', state: label, ok: Array.isArray(answers), cls: 'ask-rec', silent });
  const sum = el('ul', 'aq-sum');
  questions.forEach((q, i) => {
    const li = el('li', '', '<span class="aq-sq"></span><span class="aq-sa"></span>');
    li.querySelector('.aq-sq').textContent = q.question;
    const a = Array.isArray(answers) ? answers[i] : null;
    const said = a ? [...a.picked, ...(a.other ? [a.other] : [])].join(', ') : '';
    li.querySelector('.aq-sa').textContent = said || '—';
    if (!said) li.querySelector('.aq-sa').classList.add('none');
    sum.appendChild(li);
  });
  rec.querySelector('.ap-text').replaceChildren(rec.querySelector('.ap-text b'), sum);
  return rec;
}
// A reopened chat: the questions as they were answered.
function askReplay(turn, { questions = [], answers = null, secret = false } = {}) {
  if (!Array.isArray(questions) || !questions.length) return;
  turn.root.appendChild(askRecord(questions, answers, Array.isArray(answers) ? (secret ? 'Given' : 'Answered') : 'Skipped', { silent: true, secret }));
}

// ask_secret: each secret in a box of its own, hidden as it is typed. They go from here to tools.js, which
// gives the model a placeholder (secrets.js). Resolves one value per secret, or null when skipped or stopped.
// The site leads, as the panel sees it and not as the model names it. Stop is in the status row above (#askStop).
function secretCard(turn, { reason, secrets, site, tab, open }, signal) {
  return new Promise((resolve) => {
    const many = secrets.length > 1;
    const card = el('div', 'dock-card dk-secret', `<div class="sec-head"><span class="sec-site" aria-hidden="true">${fa('key')}</span><div><b><bdi></bdi></b><small></small></div></div>`);
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', `The agent asks for ${secrets.join(', ')}`);
    card.querySelector('bdi').textContent = site || (many ? 'Enter these secrets' : 'Enter this secret');
    card.querySelector('b').title = site;
    card.querySelector('small').textContent = open ? 'The AI can’t see it. This page isn’t encrypted.' : 'The AI can’t see what you type.';
    if (site) siteIconInto(card.querySelector('.sec-site'), tab);
    const form = el('form', 'sec-form');
    form.autocomplete = 'off';
    const boxes = secrets.map((label) => {
      const row = el('div', 'sec-box', `<label></label><textarea rows="1" autocomplete="off" autocapitalize="off" spellcheck="false" data-1p-ignore data-bwignore></textarea><button type="button" class="reveal" aria-pressed="false"></button>`);
      const box = row.querySelector('textarea'), eye = row.querySelector('.reveal');
      box.id = `sec-${newId()}`;
      row.querySelector('label').htmlFor = box.id;
      row.querySelector('label').textContent = row.querySelector('label').title = label;
      const show = (on) => { box.classList.toggle('shown', on); eye.setAttribute('aria-pressed', String(on)); eye.title = on ? 'Hide' : 'Show'; eye.setAttribute('aria-label', `${eye.title} ${label}`); eye.innerHTML = fa(on ? 'eye-slash' : 'eye'); };
      eye.onclick = () => { show(!box.classList.contains('shown')); box.focus(); };
      row.onclick = (e) => { if (e.target === row) box.focus(); };
      show(false);
      form.appendChild(row);
      return box;
    });
    form.appendChild(el('div', 'ap-acts', '<button type="button" class="btn ghost sec-skip">Skip</button><button type="submit" class="btn ap-ok" disabled>Continue<kbd class="aq-key" aria-hidden="true">⏎</kbd></button>'));
    card.append(form);
    const go = form.querySelector('[type=submit]');
    const finish = (values, label) => {
      signal?.removeEventListener('abort', onAbort);
      if (badgeOn === 'wait') badge('');
      const given = values?.map((v) => (v ? 'Hidden' : ''));
      boxes.forEach((b) => { b.value = ''; });
      dockClose(card);
      turn.root.appendChild(askRecord(secrets.map((question) => ({ question })), given?.map((other) => ({ picked: [], other })) || null, label, { secret: true }));
      follow();
      resolve(values);
    };
    const onAbort = () => finish(null, 'Stopped');
    signal?.addEventListener('abort', onAbort, { once: true });
    form.oninput = () => {
      go.disabled = !boxes.some((b) => b.value.trim());
      for (const b of boxes) { b.style.height = 'auto'; b.style.height = `${Math.min(b.scrollHeight, 76)}px`; }
    };
    // Enter goes on to the next empty box, then uses them. A key of several lines is pasted, not typed.
    form.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.target.tagName !== 'TEXTAREA') return;
      e.preventDefault();
      const next = boxes.slice(boxes.indexOf(e.target) + 1).find((b) => !b.value.trim());
      if (next) next.focus(); else if (!go.disabled) form.requestSubmit();
    };
    form.onsubmit = (e) => { e.preventDefault(); if (!go.disabled) finish(boxes.map((b) => b.value.trim()), 'Given'); };
    form.querySelector('.sec-skip').onclick = () => finish(null, 'Skipped');
    dockOpen(card);
    follow(true);
    attention(card, `The agent asks for ${secrets.join(', ')}. ${reason}`, { focus: false });
    boxes[0].focus();
  });
}

// Take over: the run is paused while the user works on the page. The same
// choices as the pill on the page; settle() closes it with what happened.
function holdCard(turn) {
  const card = el('div', 'approve-card hold-card', `<div class="ap-text"><b>${fa('hand')}You’re in control</b><span>The agent is paused and sends nothing to the page. Do what you need there, then Continue.</span></div>
    <div class="ap-acts"><button type="button" class="btn ghost sm">Stop</button><button type="button" class="btn sm ap-ok">Continue</button></div>`);
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', 'Paused: you’re in control');
  const [stopB, goB] = card.querySelectorAll('button');
  stopB.onclick = () => stop();
  goB.onclick = () => letGo();
  turn.root.appendChild(card);
  follow(true);
  // The user paused it: no notification, just said for a screen reader.
  announce('Paused. You’re in control of the page');
  return {
    settle(label) {
      if (card.contains(document.activeElement)) input.focus();
      card.classList.add(label === 'Stopped' ? 'denied' : 'approved');
      card.querySelector('.ap-acts').innerHTML = `<span class="ap-state">${esc(label)}</span>`;
    },
  };
}

// Resume only once it is known that no other window is running the chat: its
// stored copy says live while that run works, and checkElsewhere shows it instead.
async function offerResume() {
  const id = chatId;
  if (await runs.othersRun(id)) return;
  if (id !== chatId || !resumable || running || starting || elsewhere || thread.querySelector('.resume-card')) return;
  resumeCard();
  follow(true);
}
// A chat whose run was cut off (panel closed, browser quit): pick it up again.
function resumeCard() {
  const turn = new Turn();
  turn.root.style.animation = 'none';
  const card = el('div', 'approve-card resume-card', `<div class="ap-text"><b>${fa('arrow-rotate-right')}Interrupted</b><span>This run stopped before it finished: the panel was closed or the browser quit.</span></div>
    <div class="ap-acts"><button type="button" class="btn sm ap-ok">Resume</button></div>`);
  card.querySelector('button').onclick = () => { turn.root.remove(); setEmpty(); resume(); };
  turn.root.appendChild(card);
}
// Resume: a hidden message to carry on from the checklist, then a run.
async function resume() {
  if (running || starting || elsewhere) return;
  starting = true;
  try {
    await runEnded;
    if (await runs.othersRun(chatId)) { starting = false; checkElsewhere(); return; }
    resumable = false;
    // Unless the user's own message is still the last word (the run died before its first reply).
    const last = messages.at(-1);
    if (!last || !typed(last)) messages.push({ role: 'user', _hidden: true, _resume: true, content: resumeMessage(checklistOpen()) + (await contextLine()) });
    log('resume', {});
    await saveThread();
  } finally { starting = false; }
  if (!running) run({ resume: true });
}
// Every item not done (the run that was cut off may not have marked its work).
const checklistOpen = () => (plan.items || []).filter((x) => x.status !== 'done');

// ── Prompt + request assembly ──
const activePacks = () => PACKS.filter((p) => chatPacks.has(p.id));
const isSingleTab = () => agent.lockedTabId != null;

// The permission the running run's prompt was written with (agent.confirm follows the setting).
let promptConfirm = 'risky';
function systemPrompt() {
  return buildPrompt({
    single: isSingleTab(), follow: S.mode === 'monitor' && !TASK, firefox: FIREFOX, mac: MAC, vision: modelInfo()?.vision !== false,
    consult: consultSpec(), packs: activePacks(), instructions: S.instructions, confirm: running ? promptConfirm : confirmChoice(),
    // Fixed for the run (as the engine's agent.consent is): the prompt stays byte-stable if the setting changes mid-run.
    cookies: running ? agent.consent : cookieChoice(),
    search: running ? agent.search : searchChoice(),
    files: agent.contextFiles.length > 0,
    humanType: running ? runHumanType : null,
  });
}

// Tool results and screenshots are trimmed in coarse cache-aligned batches so
// earlier messages stay byte-identical between rounds and provider prompt caches
// keep hitting. After a context overflow (squeeze 1–3) cutoffs tighten. The
// trimming and the cache breakpoints are buildHistory's (visual.js).
function buildMessages() {
  const marks = cachesPrompts();
  const built = buildHistory(messages, { squeeze, imgFloor, block, marks, tail: cacheTail, last: sentShape });
  // Whether this request repeats the last one's messages unchanged (the host router's cache check).
  sentReused = !!sentShape && built.first < 0;
  sentCut = built.cut;
  sentShape = built.state;
  const sys = marks
    ? { role: 'system', content: [{ type: 'text', text: systemPrompt(), cache_control: { type: 'ephemeral' } }] }
    : { role: 'system', content: systemPrompt() };
  // A model that takes no images gets none (an image the user attached under a
  // vision model, then switched): the provider would refuse the whole request.
  return [sys, ...(modelInfo()?.vision === false ? built.out.map(textOnly) : built.out)];
}

// Section headings in snapshot text: h1/h2, or h3 when there are none.
function headingsIn(text) {
  const main = [...text.matchAll(/\] h[12] "([^"]+)"/g)].map((m) => m[1]);
  return main.length ? main : [...text.matchAll(/\] h3 "([^"]+)"/g)].map((m) => m[1]);
}
const FINAL_CHECKS = 2;
// After the check the model used to write its whole summary out again (about
// 300 tokens, a second or two) even when nothing had changed. Now it can say so.
const FINAL_OK = 'If nothing is off and your last reply already says what this read shows, with every number matching it, reply with only: OK (your last reply then stands as the answer). Otherwise give the corrected final summary, with every number taken from this read or another tool result.';
// "OK", and nothing else worth showing: the model confirming the answer it already gave.
const confirmsAnswer = (m) => !m?.tool_calls?.length && /^\s*ok(?:ay)?\b[\s.!]*$/i.test(String(m?.content || ''));
// Core tools that read the page as it is (a later edit makes the page stale
// again), and those that put content into it (the final summary is checked
// against a fresh read after them, as it is after a site pack's edits).
const READ_TOOLS = new Set(['read_page', 'get_text', 'find', 'screenshot', 'navigate', 'tab_switch', 'tab_open', 'table']);
const EDIT_TOOLS = new Set(['type', 'human_type', 'paste', 'select_option', 'key', 'batch', 'menu', 'dialog', 'run_js', 'drag', 'drag_paths', 'reorder', 'click_points', 'upload', 'clipboard']);
// Screenshots a request carries (they slow its first token).
const countImages = (msgs = []) => msgs.reduce((n, m) => n + (Array.isArray(m.content) ? m.content.filter((p) => p?.type === 'image_url' || p?.type === 'image').length : 0), 0);
function requestBody(effort = S.reasoning) {
  const info = modelInfo();
  const be = mainBackend();
  const body = {
    model: applyRoutingSuffix(be.id, curModel(), S.routing),
    messages: buildMessages(),
    tools: toolsFor(info?.vision !== false, [...chatPacks], { singleTab: isSingleTab(), consult: consultSpec(), context: agent.contextFiles.map((f) => f.name), runJs: agent.runJs !== false, mcp: !!agent.mcpOn, ask: packAsk, signIn: agent.logins?.name || false, saved: agent.saved?.name || false, secrets: !!agent.askSecret, humanType: !!runHumanType }),
    tool_choice: 'auto',
    parallel_tool_calls: true,
    max_tokens: outputCap(info, moreOutput),
    usage: { include: true },
  };
  // Keeps the chat on the host its first reply came from (and so on its prompt cache).
  const session = sessionKey(be.id, chatId);
  if (session) body.session_id = session;
  // Hosts are tried in the order of how long a whole round takes there, once the run
  // knows enough of them (routing.js pickHosts); until then, by first-token time.
  // Sorting by latency can land on a fast host that charges many times the usual
  // price, so hosts above PRICE_CAP_FACTOR x the model's median host price are skipped.
  // A run that left a slow host keeps it out of its requests (routing.js).
  const provider = providerRouting({
    backendId: be.id, model: curModel(), fast: S.fast, routing: S.routing,
    cap: S.capPrice && capActive ? capCache.get(curModel()) : null, avoid: route?.avoid, order: route?.prefer,
  });
  if (provider) body.provider = provider;
  // Providers that can't take an effort setting get none. The rest get the
  // level asked for, fitted to what the model supports (OpenRouter lists it).
  const asked = S.reasoning !== 'auto';
  if (canReason(be, curModel(), info, asked)) {
    const e = fitEffort(asked ? S.reasoning : effort, info || {});
    // Auto asks for little; a model with only "high" above that is left on its own default.
    if (e && (asked || !(info?.efforts?.length === 2 && e === 'high' && effort !== 'high'))) body.reasoning = { effort: e === 'off' ? 'none' : e };
  }
  return body;
}

async function contextLine() {
  const t = await currentTabInfo();
  if (!t) return '';
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (isSingleTab()) {
    return `\n\n<context>Time: ${time}. Locked tab [${t.id}]: ${t.title || ''} — ${t.url || ''}\nSingle-tab mode: you can only see and control this tab${t.active ? '' : ' (currently in the background while the user works in another tab)'}.</context>`;
  }
  const count = (await chrome.tabs.query({ windowId: agent.windowId })).length;
  return `\n\n<context>Time: ${time}. Current tab [${t.id}]: ${t.title || ''} — ${t.url || ''}\n${count} tab${count === 1 ? '' : 's'} open in this window.</context>`;
}

// Firefox lets people switch off (or never grant) "all websites" access, which
// leaves the agent unable to read or click anything. Ask while we still hold the
// click or keypress that sent the message: Firefox only shows the prompt then.
// Firefox's clipboard fallback for paste (tools.js) is asked for once, alongside.
const ALL_SITES = ['<all_urls>'];
const CLIPBOARD = ['clipboardRead', 'clipboardWrite'];
let hostOk = true;
let clipOk = true;
function checkHost() {
  chrome.permissions.contains({ origins: ALL_SITES }).then((ok) => { hostOk = ok; }, () => {});
  chrome.permissions.contains({ permissions: CLIPBOARD }).then((ok) => { clipOk = ok; }, () => {});
}
if (FIREFOX) {
  chrome.permissions.onAdded.addListener(checkHost);
  chrome.permissions.onRemoved.addListener(checkHost);
  checkHost();
}
function askHostAccess() {
  if (!FIREFOX) return;
  const want = {};
  if (!hostOk) want.origins = ALL_SITES;
  if (!clipOk && !S.clipAsked) want.permissions = CLIPBOARD;
  if (!want.origins && !want.permissions) return;
  chrome.permissions.request(want).then(checkHost, () => {});
  if (want.permissions) { S.clipAsked = true; save(); }
}

// ── Connection warm-up ──
// A run's first request otherwise opens its connection first: DNS, TCP and TLS,
// 50–300 ms from a good network and more from a slow one, before a byte of the
// prompt leaves. A preconnect hint opens it while the user types and while the
// page is read. Nothing is sent on it: no request, no key, only the handshake
// with the one provider the model is set to (warmTarget in llm.js has the rules).
// A connection that is still open makes the hint a no-op.
let warmed = null;
function warmUp(maxAge = WARM.EVERY_MS) {
  const origin = warmTarget(mainBackend(), { connected: isConnected(S.backend), running, last: warmed, maxAge });
  if (!origin) return;
  warmed = { origin, at: Date.now() };
  warmConnection(document, origin);
}

// Whether the provider's host answers at all, for the offline wait: any reply
// will do (no-cors, no key, nothing billed); only a network failure throws.
async function reachable(base, signal) {
  let origin;
  try { origin = new URL(base).origin; } catch { return navigator.onLine !== false; }
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 5000);
  const stop = () => ac.abort();
  signal?.addEventListener('abort', stop, { once: true });
  try { await fetch(origin + '/', { method: 'HEAD', mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: ac.signal }); return true; }
  catch { return false; }
  finally { clearTimeout(t); signal?.removeEventListener('abort', stop); }
}

// ── Agent loop ──
// Set from the moment a send is accepted until run() takes over, so a second
// Enter during the awaits below can't start an overlapping run.
let starting = false;
// images: attached in the composer (D1). cut: the stored message an Edit or
// Run again replaces; it and everything after it go first (D4).
async function send(text, { images = [], cut = null, tabs = [], picked = null } = {}) {
  // Sending ends listening: what was said so far is in the message.
  stopVoice();
  text = text.trim();
  if (!text || running || starting) return;
  if (elsewhere || !isConnected(S.backend) || !S.model) {
    input.value = text; autosize(); updateSend();
    if (images.length && !pendingImages.length) { pendingImages = images; paintThumbs(); }
    if (tabs.length && !pendingTabs.length) { pendingTabs = tabs; paintMentions(); }
    if (picked && !pickedElement) { pickedElement = picked; paintMentions(); }
    if (elsewhere) toast('This chat is running in another window');
    else if (!isConnected(S.backend)) connectMain(); else openPicker('main');
    return;
  }
  if (cut && !cutChat(cut)) return;
  // Firefox only grants permission prompts from inside the user's input handler: before any await.
  askHostAccess();
  // The connection opens while the page is read.
  warmUp(WARM.FRESH_MS);
  starting = true;
  try {
    // Another window started on this chat since this panel last looked: hand
    // everything back and show that run instead of starting a second one.
    if (await runs.othersRun(chatId)) {
      if (cut) uncut();
      input.value = text; autosize(); updateSend();
      if (images.length && !pendingImages.length) { pendingImages = images; paintThumbs(); }
      if (tabs.length && !pendingTabs.length) { pendingTabs = tabs; paintMentions(); }
      if (picked && !pickedElement) { pickedElement = picked; paintMentions(); }
      toast('This chat is running in another window');
      starting = false;
      checkElsewhere();
      return;
    }
    await prepareSend(text, images, tabs, picked);
  }
  finally {
    starting = false;
    // An edit whose message never went out (an error before it was added): the chat goes back as it was.
    if (cutState) uncut();
  }
}
async function prepareSend(text, images = [], tabs = [], picked = null) {
  // The last run's cleanup (debugger detach, overlay) lands before this one attaches.
  await runEnded;
  if (S.mode === 'tab' && agent.lockedTabId == null && !TASK) await setMode('tab', { silent: true });
  agent.shown = null;
  if (!TASK) remember(text);
  // A message answers whatever was waiting: the request_help card, or Resume.
  waitDock?.close();
  for (const st of thread.querySelectorAll('.wait-rec .ap-state')) if (st.textContent === 'Waiting') st.textContent = 'Answered';
  thread.querySelector('.resume-card')?.closest('.turn')?.remove();
  resumable = false;
  const bubble = userBubble(text, { images });
  follow(true);
  runMemory = { given: new Set(), used: 0 };
  const tab = await currentTabInfo();
  const url = tab?.url;
  const mem = memoryNow(url);
  if (mem) {
    log('memory', { host: hostOfUrl(url), ids: mem.ids, chars: mem.used });
    thread.appendChild(el('div', 'notice', esc(`Memory: ${mem.ids.length} note${mem.ids.length === 1 ? '' : 's'} for ${hostOfUrl(url)}`)));
  }
  const files = activeFiles(contextFiles, chatFiles);
  if (files.length) log('files', { names: files.map((f) => f.name), chars: files.reduce((n, f) => n + f.content.length, 0) });
  // The page's selected text (D7) and the files upload may use (D5) go in the
  // user's turn, not the system prompt, so the cached prefix stays put.
  const sel = selectionBlock(await pageSelection(tab), text);
  if (sel) log('selection', { chars: sel.length });
  const refTabs = referencedTabsBlock(tabs);
  const pickedBlk = pickedElementBlock(picked);
  const profBlk = profileBlock(S.profile);
  if (refTabs) log('referenced_tabs', { count: tabs.length });
  if (pickedBlk) log('picked_element', { tag: picked.tag, role: picked.role });
  const msg = { role: 'user', content: text + rulesBlock(chatRules) + filesBlock(files) + userFilesBlock(chatUserFiles) + refTabs + pickedBlk + profBlk + (mem?.text || '') + sel + taskNote + (await contextLine()), _display: text, ...(mem ? { _memory: mem.ids.length } : {}) };
  // An edit or Run again: the new message is the newest version of the one it replaced.
  if (cutState) { msg._alt = cutState.alt; cutState = null; }
  messages.push(msg);
  attachMsg(bubble, msg);
  // Images ride in a message of their own just after it (visual.js trims them with screenshots).
  if (images.length) {
    if (modelInfo()?.vision === false) {
      thread.appendChild(el('div', 'notice', esc(`${modelName(curModel())} can’t see images, so ${images.length === 1 ? 'the image was' : 'the images were'} not sent. Pick a vision model to use them.`)));
    } else {
      const im = userImageMessage(images);
      if (im) { messages.push(im); log('images', { count: images.length, names: im._names }); }
    }
  }
  saveThread();
  // A chat's first message gives it an id: picked files are stored under it from now on.
  if (chatUserFiles.length) saveUserFiles();
  run();
}

// resume: picking up a run that was cut off (Resume), so its checklist is live.
async function run({ resume = false } = {}) {
  let ended;
  runEnded = new Promise((r) => (ended = r));
  running = true;
  // Other windows' panels see this chat as running until its last save is written.
  const runChat = chatId;
  bumpChatMeta(runChat);
  runs.hold(runChat);
  runMain = { backend: S.backend, model: S.model };
  runModel = runBackend = '';
  badge('');
  document.body.classList.add('running');
  activity.set('wait', waitingOn());
  updateSend();
  paintMode();
  let turn = new Turn();
  ctrl = new AbortController();
  const signal = ctrl.signal;
  bindRun(signal);
  agent.trusted = S.trusted && CAN_DEBUG;
  agent.overlay = S.overlay;
  // The pill's Stop and Take over answer to this run alone: its key, checked on every press.
  agent.pill = S.overlay ? { key: crypto.randomUUID(), paused: false, glow: ACCENTS[pickOf(ACCENTS, S.accent, 'mono')].glow } : null;
  agent.consent = cookieChoice();
  agent.search = searchChoice();
  agent.vision = modelInfo()?.vision !== false;
  // Ask before acting: the action waits here for Approve or Deny. With Full Access (tools.js askUser)
  // nothing gets here: a disk-path upload, or a password the user didn't give, is only noted in the log.
  agent.confirm = promptConfirm = confirmChoice();
  agent.siteRules = siteRulesNow();
  agent.runJs = S.runJs !== false;
  // The chat being run, left out of history_search source:"chats" (it is saved as it goes).
  agent.chatId = () => chatId;
  agent.userText = () => messages.filter((m) => m.role === 'user' && typeof m._display === 'string').map((m) => m._display).join('\n');
  agent.unasked = (req) => log('approval', { action: req.action, site: req.site, ok: true, auto: true });
  agent.approve = async (req, urls = []) => {
    if (TASK && !BRIDGED) { log('approval', { action: req.action, site: req.site, ok: false, auto: true }); return false; }
    const money = moneyAsks(req.action, ...urls);
    if (freeRun() && !money) { log('approval', { action: req.action, site: req.site, ok: true, auto: true }); return true; }
    watch.hold();
    activity.set('wait', 'Waiting for your approval', fa('hand'));
    const h0 = startHold(), seq0 = holdSeq;
    const ok0 = await asking('approval', { text: `${plainAction(req.action)}${req.site ? ` on ${req.site}` : ''}`, answerable: !money || !!bridge?.pays, money }, () => askApproval(turn, req, signal, money && !bridge?.pays ? null : bridge?.nodder));
    endHold(h0);
    // Asked before the user took over: the page it was about may be another now.
    const ok = ok0 && holdSeq === seq0;
    log('approval', { action: req.action, site: req.site, ok });
    activity.set('act', ok ? 'Approved' : 'Denied');
    return ok;
  };
  // ask_user: the run waits for the answers; the time isn't the run's working time.
  agent.ask = async (questions) => {
    if (TASK && !BRIDGED) { log('ask', { questions: questions.length, answered: false, auto: true }); return null; }
    watch.hold();
    activity.set('wait', questions.length > 1 ? 'Waiting for your answers' : 'Waiting for your answer');
    const h0 = startHold();
    const answers = await asking('question', { questions }, () => askCard(turn, questions, signal, bridge?.answerer));
    endHold(h0);
    log('ask', { questions: questions.length, answered: Array.isArray(answers), ms: Math.round(performance.now() - h0) });
    activity.set('act', answers ? 'Answered' : 'Skipped');
    return answers;
  };
  // ask_secret: only ever the user, in this panel. Also with Full Access, where the one other way is request_help,
  // which ends the run to wait for them. Nobody is there for a scheduled task.
  agent.askSecret = TASK && !BRIDGED ? null : async (req) => {
    watch.hold();
    activity.set('wait', 'Waiting for you', fa('key'));
    const h0 = startHold();
    const values = await asking('approval', { text: `Give ${req.secrets.join(', ')}${req.site ? ` for ${req.site}` : ''}` }, () => secretCard(turn, req, signal));
    endHold(h0);
    log('ask', { secrets: req.secrets.length, answered: !!values, ms: Math.round(performance.now() - h0) });
    activity.set('act', values ? 'Got it' : 'Skipped');
    return values;
  };
  const t0 = performance.now(), logStart = chatLog.length;
  // Time spent waiting on the user (approval, a cap's pause) or offline: not the run's working time.
  let heldMs = 0, heldUntil = 0;
  const startHold = () => { const h0 = performance.now(); if (live) live.holding ||= h0; return h0; };
  // Waits can overlap (a take over during an approval): no moment counts twice.
  const endHold = (h0) => {
    const now = performance.now();
    heldMs += now - Math.max(h0, heldUntil);
    heldUntil = now;
    if (live) { live.held = heldMs; live.holding = hold ? hold.at : 0; }
  };
  const workedMs = () => Math.max(0, performance.now() - t0 - heldMs);
  liveTotals(true);
  let steps = 0, cost = 0, credits = 0, tokens = 0, estimated = false, lastAssistant = null, hitLimit = true, stopped = false;
  let turnOutputs = [];
  const runUsage = { input: 0, cached: 0, output: 0, reasoning: 0 };
  let perf;
  const providers = {};
  // The fallback model, if the run switches to it, comes with its own provider and price.
  let be = mainBackend();
  const fallback = S.fallback && parseRef(S.fallback);
  const otherProvider = () => !!fallback && fallback.backend !== runMain.backend;
  // Between the plan and a key of the user's own, never: the other one is a different bill.
  const canFallBack = () => !runModel && !!fallback && (fallback.backend === PLAN) === (runMain.backend === PLAN) && isConnected(fallback.backend) && (otherProvider() || fallback.model !== runMain.model);
  let price = priceOf(runMain.backend, runMain.model);
  // Spending and time caps (Settings › Spending): Continue raises the one hit for this run.
  const capBase = capLimits(S);
  let caps = capBase;
  const { daySpend, companion } = await chrome.storage.local.get(['daySpend', 'companion']).catch(() => ({}));
  // Logins from 1Password and Bitwarden (signin.js), for a run the user is there to agree to, or has with Full Access.
  const full = () => confirmMode(agent.confirm) === 'off';
  agent.signsAlone = freeRun;
  const managers = companion?.on ? managersIn(companion) : [];
  setSignIcon(managers);
  let askVault = null;
  const canSave = companion?.on && managers.length > 0;
  if (managers.length && (!TASK || BRIDGED || full())) {
    const tries = new Map();
    // It can hold a question of its own (it is locked). With nobody there, that isn't waited on for ever.
    const vault = async (m, method, params) => {
      const stuck = (why) => Object.assign(new Error(`${m.name} ${why}, and only the user can unlock it, with the Companion button at the top of TuffAgent. Go on without the account, or request_help.`), { code: 'locked' });
      const late = full() ? AbortSignal.timeout(VAULT_MS) : null;
      try { return await askLogins(method, { ...params, from: m.id }, late ? AbortSignal.any([signal, late]) : signal); }
      catch (e) {
        if (late?.aborted && !signal.aborted) throw stuck('didn\'t answer: it is probably locked');
        if (e.code === 'locked') throw stuck('is locked');
        throw e;
      }
    };
    const held = async (text, fn, mark = signIcon) => {
      watch.hold();
      activity.set('wait', text, mark);
      const h0 = startHold();
      try { return await fn(); } finally { endHold(h0); activity.set('act', 'Signing in', mark); }
    };
    const ask = (m, method, params) => held(`Waiting for ${m.name}`, () => (bridge ? bridge.waitsFor(m.name, () => vault(m, method, params)) : vault(m, method, params)), m.icon);
    askVault = ask;
    const unlock = async (m) => !full() && held('Waiting for you to unlock Bitwarden', () => asking('approval', { text: `Unlock ${m.name}` }, () => askUnlock(turn, m, signal)), m.icon);
    agent.logins = {
      name: managers.map((m) => m.name).join(' or '),
      some: !!companion.op?.vaults && managers[0].id === '1password',
      find: (urls) => findIn(managers, urls, ask, unlock),
      get: (id, urls, want) => { const { manager, login } = whose(managers, id); return ask(manager, 'get', { login, urls, want }); },
      choose: async (logins, where) => {
        const froms = [...new Set(logins.map((l) => l.from))].join(' or ');
        if (full() || freeRun()) {
          const id = pickLogin(logins, where.site, tries);
          log('approval', { action: `Sign in with ${froms}`, site: where.site, ok: !!id, auto: true });
          return id;
        }
        const seq0 = holdSeq;
        const id = await held('Waiting for your approval', () => asking('approval', { text: `Sign in with ${froms} on ${where.site}`, answerable: logins.length === 1 }, () => askLogin(turn, logins, where, signal)));
        // Asked before the user took over: the page it was about may be another now.
        const ok = !!id && holdSeq === seq0;
        log('approval', { action: `Sign in with ${froms}`, site: where.site, ok });
        return ok ? id : null;
      },
      // A code the site sent, from the agent this run is for, if the user trusts it. Never for a bank or a payment.
      ...(bridge?.trusted ? { code: async ({ urls, site, since }, gone) => {
        if (!bridge.trusted || moneyAsks('', ...urls)) return '';
        const seq0 = holdSeq;
        const code = await held('Waiting for the code', () => bridge.codeFor({ site, since }, AbortSignal.any([signal, gone])));
        log('code', { site, from: bridge.by, ok: !!code });
        return holdSeq === seq0 ? code : '';
      } } : {}),
    };
  }
  // Cards and addresses for a checkout (checkout.js): from 1Password, and from the app of an agent that may pay.
  const keeper = canSave ? managers.find((m) => m.id === '1password') : null;
  if ((keeper && (!TASK || BRIDGED || full())) || bridge?.pays) {
    agent.saved = {
      name: [keeper?.name, bridge?.pays && bridge.by].filter(Boolean).join(' or '),
      list: async (urls) => {
        if (!keeper) return [];
        try { return (await askVault(keeper, 'saved', { urls })).saved || []; }
        // The app may still have some.
        catch (e) { if (e?.name === 'AbortError' || !bridge?.pays) throw e; return []; }
      },
      get: (id, urls) => askVault(keeper, 'details', { login: id, urls }),
      choose: async (wants, choices, where) => {
        const seq0 = holdSeq, what = wants.map((k) => `your ${k}`).join(' and ');
        watch.hold();
        activity.set('wait', 'Waiting for your approval', fa('hand'));
        const h0 = startHold(), pays = !!bridge?.pays;
        const picked = await asking('approval', { text: `Fill in ${what} on ${where.site}${where.inside ? `, through ${where.inside}` : ''}`, answerable: pays, money: true, ...(pays ? { wants, choices } : {}) },
          () => askSaved(turn, wants, choices, where, signal, pays ? bridge.nodder : null));
        endHold(h0);
        const ok = picked && holdSeq === seq0;
        log('approval', { action: `Fill in ${what}`, site: where.site, ok: !!ok });
        activity.set('act', ok ? 'Filling in your details' : 'Denied');
        return ok ? picked : null;
      },
    };
  }
  const spentBefore = spentToday(daySpend);
  // Recoveries left this run: retried model calls, and nudges back to work
  // (cut-off replies, quitting with checklist items open).
  let recoveries = 12, nudges = 3, nudgedFor = '';
  // First-token waits of this run's replies ({ ms, cls }), for spotting one stuck
  // in a queue; slow-start resends and the time they cost. Once a resend turns
  // out no faster than the wait it cut, the run stops resending.
  const ttfts = [];
  const slowStats = { resends: 0, lostMs: 0, off: false };
  // Recent calls, to notice the model repeating one that keeps giving the same result.
  const recent = [];
  // Broader stall signals (slow tools, actions that change nothing, a few
  // calls on repeat, a long stretch failing on one page): model-only advice,
  // never a stop or popup banner.
  const watch = new StallWatch({ consult: !!consultInfo() });
  // Take over (see takeOver): the card and the line for the model on Continue.
  let pendingHold = '';
  holdHooks = {
    chat: runChat,
    begin(h) {
      watch.hold();
      startHold();
      log('takeover', { via: h.via, round: steps });
      activity.set('wait', 'Paused: you’re in control');
      h.card = holdCard(turn);
    },
    end(h, ms) {
      endHold(h.at);
      const closed = [...h.closed];
      pendingHold = holdNote(closed);
      log('takeover', { continued: true, ms: Math.round(ms), closed: closed.length || undefined });
      h.card?.settle('Continued');
      activity.set('wait', waitingOn());
    },
  };
  // Waits while the user has the page; true if it did.
  const held = async () => {
    if (!hold) return false;
    await Promise.race([hold.done, new Promise((r) => (signal.aborted ? r() : signal.addEventListener('abort', r, { once: true })))]);
    return true;
  };
  // Small steps repeated toward one goal (arrow-key nudges, drags that move
  // nothing, scripts that fail or answer the same again), counted since the checklist last
  // changed. Past a limit the model is told to change approach.
  const grind = { keys: 0, selectKeys: 0, drags: 0, js: 0, next: {} };
  const scripts = new ScriptLoop();
  const GRIND = {
    keys: [20, 'key presses', 'Tapping keys to nudge or step through things is the slow path: type the value into the app\'s number field, or use a menu command.'],
    selectKeys: [6, 'range-selection key calls', 'Highlighting text by stepping Shift+Arrow keys is fragile: use gdocs_select/gdocs_format with text:"…" (on Google Docs) or triple-click / shift-click instead.'],
    drags: [5, 'drags that moved nothing', 'Dragging is not working here: use the app\'s size and position fields, or a site tool.'],
    js: [5, 'run_js calls that failed or repeated an answer', 'These scripts are not getting anywhere: use read_page, find, screenshot, a site tool, or act on what you already know.'],
  };
  // Edits and reads, for the check before the final answer: a site pack's own
  // tools, and the core tools that put content into the page. A plain click is
  // left out: its result already reports what it changed. It runs again if the
  // model edits after it (at most FINAL_CHECKS times a run, so it can't loop).
  let seq = 0, lastEdit = 0, lastRead = 0, finalChecks = 0;
  // Rounds that only checked once the work looks finished (converge.js, C4).
  let verify = verifyStart();
  const task = messages.findLast((m) => typed(m) && !m._steer)?._display || '';
  // The checklist is rebuilt from the whole chat, so items an earlier, stopped
  // run left open are still there. They only drive nudges and reminders when
  // this message continues that work, or this run uses the checklist itself.
  let checklistLive = resume || isContinuation(task);
  let autoSeededCount = 0;
  if (!checklistLive && !plan.items.length) {
    autoSeededCount = plan.seedFromTask(task);
    if (autoSeededCount) { checklistLive = true; paintPlan(); }
  }
  const openItems = () => (checklistLive ? openChecklist() : []);
  squeeze = 0;
  block = trimBlock(price, modelInfo()?.ctx);
  moreOutput = false;
  capActive = true;
  // The host and price lookup (a network call, once per model) runs while the
  // page is read below; only the first request waits for it.
  const capReady = loadCap().catch(() => {});
  // What this model's first token usually takes, from earlier runs: a host that
  // is far slower than that today is left for another.
  const baseKey = modelRef(runMain.backend, runMain.model);
  route = null;
  let hostStats = {};
  if (be.id === OPENROUTER) {
    const { routeBase = {} } = await chrome.storage.local.get('routeBase').catch(() => ({}));
    const hosts = hostCache.get(runMain.model);
    route = new HostRouter({ base: routeBase[baseKey]?.ms || 0, tps: hostChoice() === 'latency' ? 0 : (routeBase[baseKey]?.tps || 0), hosts: Array.isArray(hosts) ? hosts : [] });
    hostStats = routeBase[baseKey]?.hosts || {};
    if (hosts?.then) hosts.then((h) => { if (route) route.hosts = h; }, () => {});
  }
  imgFloor = 0;
  // Earlier results are cut short once a new message starts a run, so no
  // snapshot from before can be a base for a delta.
  resetSnapshots();
  // A site's tools stay for the run that needed them (the tool list is part of
  // the cached prefix, so it doesn't change mid-run), not for the rest of the
  // chat: a chat that once opened a document would otherwise send those tools
  // on every later request, on any site. A run that returns to the site gets
  // them back within a round (packsForUrl, at the top of each round).
  const startTab = await currentTabInfo();
  const startUrl = startTab?.url;
  // Sites seen during this chat/run, with their latest tab title and favicon URL,
  // so the post-run summary can name the main site and History can show its favicon.
  const runSites = new Map();
  const noteTab = (t, opts) => {
    if (!t?.url) return;
    const cached = t.id ? tabFavCache.get(`${t.id}|${t.url}`) : '';
    noteRunSite(runSites, { url: t.url, title: t.title, favIconUrl: t.favIconUrl || cached }, opts);
  };
  if (chatMeta.site) noteRunSite(runSites, { url: chatMeta.site, favIconUrl: chatMeta.siteIcon }, { hit: false });
  for (const e of chatLog.slice(0, logStart)) if (e?.type === 'tool' && e.url) noteRunSite(runSites, e.url, { hit: false });
  noteTab(startTab, { hit: false });
  chatPacks = new Set(packsForUrl(startUrl).map((p) => p.id));
  // Attached files and pictures can hold the actual task, so with any of them nothing is left out.
  const askedText = [...chatRules, ...messages.filter((m) => typed(m) && !m._steer).map((m) => m._display ?? '')].join('\n');
  packAsk = chatFiles.length || chatUserFiles.length || messages.some((m) => m._userImg) ? null : askedText;
  // Settled here for the whole run, like the tools above.
  agent.runJs = S.runJs !== false && !rulesOutCode(askedText);
  agent.humanType = cleanHumanType(S.humanType);
  runHumanType = wantsHumanType(`${askedText}\n${S.instructions || ''}`) ? { ...agent.humanType } : null;
  // MCP servers' tools (E5): listed while the opening view is read, then fixed for the run.
  const mcpServers = cleanServers(S.mcp).filter((x) => x.enabled);
  const mcpLoad = mcpServers.length ? loadMcp(mcpServers, { signal, onOauth: keepMcpAuth }).catch((e) => [{ name: 'MCP', error: e.message }]) : Promise.resolve([]);
  let initial = { visual: false, text: '' };
  try {
    initial = await Promise.race([
      initialView({ tabId: agent.tabId, vision: modelInfo()?.vision !== false }),
      new Promise((_, j) => signal.addEventListener('abort', () => j(new DOMException('Stopped', 'AbortError')), { once: true })),
    ]);
  } catch (e) { initial = { visual: false, text: signal.aborted ? '' : `Initial page context unavailable: ${e.message}` }; }
  const mcpStatus = await mcpLoad;
  if (mcpStatus.some((x) => x.auth)) paintMcp({ ...paintMcp.status, ...Object.fromEntries(mcpStatus.filter((x) => x.auth).map((x) => [serverSlug(x.name), x])) });
  agent.mcpOn = mcpStatus.some((x) => x.tools?.length);
  if (mcpStatus.length) log('mcp', { servers: mcpStatus.map((x) => (x.error ? { name: x.name, error: x.error } : { name: x.name, tools: x.tools.length, ...(x.left ? { left: x.left.length } : {}) })) });
  for (const x of mcpStatus) if (x.error) toast(`MCP server ${x.name} is unavailable this run: ${x.error}`, 4200);
  const typedMessage = messages.findLast(typed);
  if (initial.visual && initial.image) messages.push(initialTurnMessages(task, '', initial)[1]);
  else if (typedMessage && initial.text) typedMessage.content += `\n\n${initial.text}`;
  if (autoSeededCount && typedMessage) {
    typedMessage.content += `\n\n<context>Auto-created a ${autoSeededCount}-item checklist from the numbered requirements in this prompt (rev ${plan.revision}). Tick items off as you verify them with checklist({done:[...]}), or refine the list with checklist({set:[...]}). The run checks for open items before finishing.</context>`;
  }
  let lastModelImage = initial.image || null;
  let lastModelImageText = initial.imageText || '';
  // The expert for this run: its own key, model, price and running totals.
  const ci = consultInfo();
  const consultGate = new ConsultRaiseGate();
  const consultCfg = ci && {
    name: ci.name, model: ci.model, backend: ci.be, vision: ci.vision, maxCalls: ci.max, complete,
    canReason: !!canReason(ci.be, ci.model, ci.info, !!S.consult.effort && S.consult.effort !== 'auto'), maxOut: ci.info?.maxOut || 0,
    effort: S.consult.effort && S.consult.effort !== 'auto' && canReason(ci.be, ci.model, ci.info, true) ? S.consult.effort : null,
    efforts: { efforts: ci.info?.efforts, mandatory: ci.info?.mandatory }, strict: ci.strict,
    canRaise: () => consultGate.canRaise(),
    price: priceOf(S.consult.backend, ci.model),
    lastImage: () => (lastModelImage ? { url: lastModelImage, caption: lastModelImageText } : null),
    stats: { calls: 0, cost: 0, tokens: 0, ms: 0 },
  };
  agent.consult = consultCfg;
  // The files read_context offers this run. Fixed for the run so the tool list
  // (and the prompt cache) doesn't change if a file is attached mid-run.
  agent.contextFiles = activeFiles(contextFiles, chatFiles).map(({ id, name, content }) => ({ id, name, content }));
  // PDFs and text files picked for this chat are read the same way (text pulled out on first read).
  agent.contextFiles.push(...readableUserFiles(chatUserFiles, agent.contextFiles));
  agent.contextRead = new Set();
  runSpec = ci && { name: ci.name, vision: ci.vision, max: ci.max, effort: !ci.strict, level: ci.level };
  // Auto: from the prompt, but not back down to minimal right after a run that
  // was stopped or left unfinished while reasoning hard.
  const prevRun = chatLog.slice(0, logStart).findLast((e) => e.type === 'end');
  // A seeing expert with calls left does the looking, so visual work doesn't raise effort.
  const expertCanLook = () => !!consultCfg?.vision && consultCfg.stats.calls < consultCfg.maxCalls;
  // Canva opens as text, but the work there is visual from the first capture on.
  let effort = reasoningEffort(task, S.reasoning, { visual: initial.visual || chatPacks.has('canva'), expert: expertCanLook() });
  if (S.reasoning === 'auto' && prevRun) effort = effortAfter({ unfinished: prevRun.stopped || prevRun.hitLimit || prevRun.error, stopped: prevRun.stopped, effort: prevRun.effort }, effort, task);
  const baseEffort = effort;
  let errored = false;
  // Seeded from the initial view, so the first task's heading change is seen.
  let lastHeading = headingsIn(initial.text || '').at(-1) || '';
  consultGate.see(`${String(startUrl || '').split('#')[0]}|${lastHeading}`);
  const probes = new ProbeCount();
  const batchHint = new BatchHint(), blockHint = new BlockHint();
  batchHint.see(initial?.text);
  if (initial.text) log('tool', { name: 'initial_view', auto: true, ok: true, visual: initial.visual, ...initial.metrics,
    result: initial.visual && initial.image ? `Initial visual context, view_id ${initial.view_id}` : initial.text.slice(0, 4000) });
  const limit = S.unlimited ? Infinity : S.maxSteps;
  log('run', {
    prompt: messages.findLast(typed)?._display, model: runMain.model, backend: runMain.backend, version: VERSION,
    consult: consultCfg ? { backend: S.consult.backend, model: ci.model, effort: consultCfg.effort, maxCalls: ci.max } : null,
    settings: { reasoning: S.reasoning, resolvedReasoning: effort, fast: S.fast, routing: hostChoice(), capPrice: S.capPrice, trusted: S.trusted, overlay: S.overlay, cookies: cookieChoice(), search: searchChoice(), mode: S.mode, maxSteps: S.unlimited ? 'unlimited' : S.maxSteps },
  });
  const nudge = (text) => { messages.push({ role: 'user', content: text, _hidden: true }); nudges--; };
  // Abortable pause between retries (also wakes immediately on "Send now").
  const pause = (ms) => new Promise((r) => {
    const done = () => { clearTimeout(t); signal.removeEventListener('abort', done); if (steerWake === done) steerWake = null; r(); };
    const t = setTimeout(done, ms);
    steerWake = done;
    signal.addEventListener('abort', done, { once: true });
  });
  // A spending or time cap reached: the run waits for Continue (that cap goes up
  // for this run) or Stop. Returns false to stop.
  const capCheck = async () => {
    const hit = capReached({ cost: cost + (consultCfg?.stats.cost || 0), credits: credits + (consultCfg?.stats.credits || 0), ms: workedMs(), today: spentBefore }, caps);
    if (!hit) return true;
    const { title, detail } = capText(hit);
    log('cap', { kind: hit.kind, value: hit.kind === 'time' ? Math.round(hit.value) : +hit.value.toFixed(4), limit: hit.limit });
    if (TASK) { hitLimit = true; return false; }
    activity.set('wait', title);
    const h0 = startHold();
    const id = await turn.ask({
      icon: 'hourglass', title, detail, sub: 'Continue raises it for this run. Caps are in Settings › Spending.',
      buttons: [{ id: 'stop', label: 'Stop', done: 'Stopped' }, { id: 'go', label: 'Continue', done: 'Continued', primary: true }],
    }, signal);
    endHold(h0);
    if (id !== 'go') return false;
    caps = liftCap(caps, hit, capBase);
    log('cap', { kind: hit.kind, continued: true });
    return true;
  };
  // The run goes on with another model: all that was worked out for the last one is worked out again.
  const moveModel = async (elsewhere) => {
    be = mainBackend();
    price = priceOf(curBackend(), curModel());
    // Another provider hasn't refused the cache marks, and its prompt cache is empty anyway.
    if (elsewhere) { cacheTail = true; capActive = true; sentShape = null; }
    agent.vision = modelInfo()?.vision !== false;
    // The host list and its slow hosts were the other model's.
    route = null;
    moreOutput = false;
    await loadCap().catch(() => {});
  };
  // Another main model picked while the run works or waits (at a cap, say): the run goes on with it from
  // its next request. This is the user's own choice, so it may cross between the plan and a key.
  // One with nothing to run on is left for the next message to say.
  const followMain = async () => {
    if ((S.backend === runMain.backend && S.model === runMain.model) || !S.model || !isConnected(S.backend)) return false;
    const from = modelRef(curBackend(), curModel()), elsewhere = S.backend !== curBackend();
    runMain = { backend: S.backend, model: S.model };
    runModel = runBackend = '';
    // How long the last one took to start says nothing about this one.
    ttfts.length = 0;
    log('model', { from, to: modelRef(runMain.backend, runMain.model) });
    turn.notice(`Switched to ${modelName(runMain.model)}${elsewhere ? ` on ${shortName(runMain.backend)}` : ''}.`);
    await moveModel(elsewhere);
    return true;
  };
  // Settings › Routing and fallback › Fallback model: the rest of this run goes to that model, and the chat says so.
  const switchModel = async (why, err) => {
    const from = modelName(curModel()), fromRef = modelRef(curBackend(), curModel());
    runModel = fallback.model;
    runBackend = fallback.backend;
    await moveModel(otherProvider());
    log('fallback', { from: fromRef, to: S.fallback, reason: why, status: err?.status || undefined, message: String(err?.message || '').slice(0, 200) });
    turn.notice(`${from}: ${why}. Switched to ${modelName(runModel)}${otherProvider() ? ` on ${shortName(runBackend)}` : ''} for the rest of this run.`);
  };
  // The network (or the machine) went away: wait for it to come back without
  // spending the call's retries. Waits for the browser's online event, probing
  // the provider (no key, no tokens) with a growing gap in case the event never
  // comes. Returns once a probe gets any answer; throws if the run is stopped.
  // 'down': only this provider is gone, and the fallback's answers.
  const waitOnline = async (err) => {
    const h0 = startHold();
    let note = null;
    for (let n = 0; ; n++) {
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      if (navigator.onLine !== false && await reachable(be.base, signal)) break;
      if (n >= 2 && otherProvider() && canFallBack() && navigator.onLine !== false && await reachable(backendOf(fallback.backend, S).base, signal)) { endHold(h0); return 'down'; }
      if (!note) {
        note = true;
        turn.waiting('Offline, waiting for the connection');
        activity.set('wait', 'Offline, waiting');
      }
      await new Promise((r) => {
        const done = () => { clearTimeout(t); removeEventListener('online', done); signal.removeEventListener('abort', done); r(); };
        const t = setTimeout(done, probeDelay(n));
        addEventListener('online', done);
        signal.addEventListener('abort', done, { once: true });
      });
    }
    const ms = performance.now() - h0;
    endHold(h0);
    if (note) log('offline', { ms: Math.round(ms), message: String(err?.message || '').slice(0, 160) });
    return !!note;
  };

  // The answer a final check is being run against: a bare "OK" to the check
  // means it stands, and nothing is written out a second time.
  let checked = null;
  try {
    await capReady;
    // The hosts this run goes to first, picked once: a change later would leave the prompt cache behind.
    if (route && hostChoice() === 'fastest') {
      const hosts = await Promise.race([hostCache.get(curModel()), new Promise((r) => setTimeout(r, 500))]);
      const last = chatLog.slice(0, logStart).findLast((e) => e.type === 'llm' && e.provider);
      const stay = last?.requested_model === curModel() && Date.now() - (last.t || 0) < PICK.STAY_MS ? last.provider : '';
      if (Array.isArray(hosts)) route.order = pickHosts({ hosts, own: hostStats, cap: S.capPrice && capActive ? capCache.get(curModel()) : null, stay });
      if (route.order.length) log('route', { action: 'pick', order: route.order, stay: stay || undefined });
    }
    for (let i = 0; i < limit; i++) {
      await held();
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      await followMain();
      // Back from a Take over: the model looks again before it acts.
      if (pendingHold) { messages.push({ role: 'user', _hidden: true, content: pendingHold }); pendingHold = ''; }
      // A reply asked for before a Take over that ends after it was planned on a page the user has changed.
      const roundHold = holdSeq;
      // Something the user typed while the agent worked: it goes in now, as
      // their own message, so the next step already follows it.
      if (steerQueue.length) {
        const count = steerQueue.length;
        const { text: said, images: sImages, tabs: sTabs, picked: sPicked } = takeQueue();
        // What comes next answers this message, not a final check before it.
        checked = null;
        steerUrgent = false;
        paintQueue();
        // Its @tab mentions, picked element and images go with it, as with any message.
        const refTabs = referencedTabsBlock(sTabs), pickedBlk = pickedElementBlock(sPicked);
        messages.push({ role: 'user', _display: said, _steer: true,
          content: said + rulesBlock(chatRules) + refTabs + pickedBlk + '\n\n<context>Sent while you were working. Adjust to it from your next action; where it conflicts with the earlier request, it wins.</context>' });
        log('steer', { round: i, chars: said.length, messages: count });
        if (refTabs) log('referenced_tabs', { count: sTabs.length });
        if (pickedBlk) log('picked_element', { tag: sPicked.tag, role: sPicked.role });
        if (sImages.length) {
          if (modelInfo()?.vision === false) turn.notice(`${modelName(curModel())} can’t see images, so ${sImages.length === 1 ? 'the image was' : 'the images were'} not sent.`);
          else {
            const im = userImageMessage(sImages);
            if (im) { messages.push(im); log('images', { count: sImages.length, names: im._names }); }
          }
        }
        verify = verifyRound(verify, { steered: true }).state;
        if (turnOutputs.length) {
          turn.outputs(turnOutputs);
          if (lastAssistant) lastAssistant._outputs = turnOutputs;
          turnOutputs = [];
        }
        userBubble(said, { images: sImages });
        turn.wrapUp({ live: true, answered: false });
        turn = new Turn();
        follow(true);
        saveThread();
      }
      // A spending or time cap reached: paused until Continue or Stop.
      if (!(await capCheck())) { hitLimit = false; stopped = true; turn.notice('Stopped at the cap.'); break; }
      // The cap's card is where a cheaper model, or the plan, gets picked.
      await followMain();
      turn.waiting(i === 0 ? 'Thinking' : 'Working');
      // Offer a site's tools once its page is open (and keep them for the rest of the chat).
      for (const p of packsForUrl((await currentTabInfo())?.url)) chatPacks.add(p.id);
      let view = turn.response();
      // Each tool call starts as soon as its arguments finish streaming, so the
      // browser works while the model is still writing the next call. Calls run
      // in order, except that a run of independent ones (opening tabs, lookups)
      // starts together.
      const calls = [], results = [], images = [];
      let waitingForUser = null;
      // The calls in one response are a plan; once one fails, the rest act on a
      // page that isn't what the model expected (typing into the wrong place).
      let chain = Promise.resolve(), group = null, started = 0, failed = null, failedInfo = null, skippedCount = 0, cutOff = false, acting = 0;
      const parses = (tc) => { try { JSON.parse(tc.function.arguments?.trim() || '{}'); return true; } catch { return false; } };
      const pump = (final) => {
        while (started < calls.length && calls[started] && (final || parses(calls[started]))) {
          const k = started++;
          if (isParallelCall(calls[k])) {
            // A read of the current tab waits for a tab_open before it (runlife.js).
            group ||= { before: chain, all: [], opens: [] };
            const [n, a] = normalize(calls[k].function.name, parseArgs(calls[k].function.arguments) || {});
            startInGroup(group, n, a, () => runTool(k, calls[k]));
            chain = Promise.all(group.all);
          } else {
            group = null;
            chain = chain.then(() => runTool(k, calls[k]));
          }
        }
      };
      const runTool = async (k, tc) => {
        // The tool that runs, whichever way it was called (the history keeps the call as sent).
        const [name, args] = callOf(tc);
        const sv = view.stepAt(k, name);
        if (signal.aborted) {
          results[k] = { role: 'tool', tool_call_id: tc.id, content: 'Cancelled: the user stopped the agent.', _label: 'Cancelled', _ok: false };
          sv.done(false, { label: 'Cancelled' });
          return;
        }
        // The user took over while this reply was coming: none of its calls that
        // hadn't started run (they were planned on the page as it was).
        if (hold || holdSeq !== roundHold) {
          await held();
          if (signal.aborted) {
            results[k] = { role: 'tool', tool_call_id: tc.id, content: 'Cancelled: the user stopped the agent.', _label: 'Cancelled', _ok: false };
            sv.done(false, { label: 'Cancelled' });
            return;
          }
          results[k] = { role: 'tool', tool_call_id: tc.id, content: 'Not run: the user took over the page before this call started.', _label: 'Not run (you took over)', _ok: false };
          sv.done(false, { label: 'Not run (you took over)' });
          return;
        }
        const [normName, normArgs] = normalize(name, args || {});
        if (failed && !isIndependentAfterFailure(failedInfo, normName, normArgs)) {
          skippedCount++;
          results[k] = { role: 'tool', tool_call_id: tc.id, content: `Skipped (${name} did NOT run): ${failed}. Re-issue this call if it is still needed.`, _label: 'Skipped', _ok: false };
          sv.done(false, { label: 'Skipped' });
          return;
        }
        if (steerUrgent && steerQueue.length) {
          results[k] = { role: 'tool', tool_call_id: tc.id, content: 'Skipped: the user sent a steering message, so remaining queued calls were skipped.', _label: 'Skipped (steered)', _ok: false };
          sv.done(false, { label: 'Skipped (steered)' });
          return;
        }
        sv.label(stepLabel(name, args || {}), args);
        watch.start(name, args);
        acting++;
        // What the step and the strip show: this call, or the wait a batch has got to.
        const showing = (n, a) => {
          const span = waitSpan(n, a);
          activity.set('act', stepLabel(n, a), icon(n, a), span);
        };
        showing(name, args || {});
        const onWait = (n, a) => {
          if (hold || signal.aborted) return;
          sv.label(stepLabel(n || name, n ? a : args), n ? a : args);
          showing(n || name, n ? a : args);
        };
        agent.label = pageLabel(name, args || {});
        const s0 = performance.now();
        let content, label, ok = true, image, imageText, multiImages, metrics, preview, ctxName, outputFile, asked;
        try {
          if (!args) {
            throw new Error(`Invalid JSON arguments: ${tc.function.arguments?.slice(0, 200)}` +
              (cutOff ? ' — your response hit the output token limit mid-call. Send long content in smaller pieces.' : ''));
          }
          const r = await exec(name, args, { onProgress: (p) => sv.stream?.(p), onWait, view: viewSlot(k) });
          content = r.text; label = r.label; image = r.image; imageText = r.imageText; multiImages = r.images; metrics = r.metrics; preview = r.preview; ctxName = r.context; outputFile = r.outputFile; asked = r.asked;
          if (r.requestHelp) waitingForUser = r.requestHelp;
          else if (r.userInputNeeded) waitingForUser = { reason: args?.reason || args?.note || 'User input needed', needed_from_user: args?.reason || args?.note || 'Please reply to continue.' };
        } catch (e) {
          // A confirm or prompt the action opened: not a failure, but the page is
          // frozen until it is answered, so the rest of the plan waits too.
          const dialog = e.code === 'DIALOG_OPEN' && !signal.aborted;
          ok = dialog;
          const noSideEffects = !dialog && e.code !== 'DOCS_FAILURE_CIRCUIT' && (e.noSideEffects === true || /Nothing was changed\b/i.test(e.message || ''));
          if (!failed || dialog) {
            failed = dialog ? 'a page dialog opened earlier in this response' : `${name} failed earlier in this response`;
            failedInfo = { dialog, name: normName, tabId: normArgs?.tab_id ?? null, noSideEffects };
          } else if (failedInfo && !noSideEffects) {
            failedInfo.noSideEffects = false;
          }
          // Cut off by a Take over: it may have partly happened.
          const cut = e?.paused && !signal.aborted;
          content = signal.aborted ? 'Cancelled: the user stopped the agent.' : cut ? 'Cut off: the user took over the page while this ran, so it may have partly happened.' : dialog ? e.message : `Error: ${e.message}`;
          label = signal.aborted ? 'Cancelled' : cut ? `${stepLabel(name, args || {})} — cut off (you took over)` : dialog ? `${stepLabel(name, args || {})} — page opened a ${e.dialog?.type === 'beforeunload' ? 'leave-page' : e.dialog?.type || ''} dialog` : `${stepLabel(name, args || {})} — failed`;
          image = e.image; imageText = e.imageText; metrics = e.metrics; preview = e.preview;
        }
        const ms = performance.now() - s0;
        // The expert's bill, kept apart from the main model's, shows up as soon as it lands.
        if (name === 'consult' && consultCfg && live) { const { open, ...totals } = consultCfg.stats; live.consult = totals; paintTotals(); }
        if (ok && outputFile) turnOutputs = mergeOutputs(turnOutputs, outputFile);
        // The step shows the clean capture; the model gets the one with coordinate aids.
        const stepArgs = name === 'output_file' && typeof args?.content === 'string' && args.content.length > 600
          ? { ...args, content: args.content.slice(0, 600) + `\n…(${args.content.length} chars)` } : args;
        sv.done(ok, { label, args: stepArgs, result: content, ms, image: preview || image });
        if (!--acting) activity.set('wait', hold ? 'Paused: you’re in control' : waitingOn());
        // Same call, same result, again: the model is stuck in a loop. Say so (to the
        // model only) so it changes approach instead of burning rounds.
        const sig = name + ' ' + JSON.stringify(args);
        const same = recent.filter((r) => r.sig === sig && r.content === content).length;
        recent.push({ sig, content });
        if (recent.length > 12) recent.shift();
        let said = content;
        if (((!ok && same >= 1) || same >= 2) && name !== 'wait' && name !== 'checklist') {
          said += !ok
            ? `\n\nNote: ${name} failed ${same + 1} times with these exact arguments. Fix the missing/invalid parameter or switch approach instead of repeating the same call.`
            : `\n\nNote: this is call number ${same + 1} of ${name} with these exact arguments and the same result. Repeating it won't help: take a different approach (another element, find, scroll, keyboard, run_js, or another route to the goal).`;
        }
        if (name === 'checklist' && ok) { checklistLive = true; paintPlan(); }
        else if (checklistLive && name !== 'checklist') plan.noteActivity();
        if (name === 'checklist' && ok && (args?.set || args?.done?.length || args?.failed?.length || args?.blocked?.length)) Object.assign(grind, { keys: 0, selectKeys: 0, drags: 0, js: 0, next: {} });
        if (checklistLive && name !== 'checklist' && plan.shouldRemindStale()) {
          said += `\n\n<plan_reminder>The checklist (rev ${plan.revision}) has not been updated for several steps. Update completed/in_progress/blocked items if progress changed.</plan_reminder>`;
        }
        if (name === 'key' && args?.keys) {
          if (isSelectionKeys(name, args)) grind.selectKeys++;
          else grind.keys += globalThis.TuffKeys.parse(String(args.keys)).reduce((n, k) => n + (k.text ? 0 : k.n), 0);
        }
        if (name === 'drag' && /nothing moved|did not move/.test(content)) grind.drags++;
        const kind = callKind(normName, normArgs, ok, content);
        if (scripts.note({ name, sig, ok, text: content, edited: kind === 'edit' })) grind.js++;
        probes.note({ name, sig, ok, text: content, kind });
        for (const [k, [max, what, tip]] of Object.entries(GRIND)) {
          if (grind[k] <= Math.max(max, grind.next[k] || 0)) continue;
          said += `\n\nNote: ${grind[k]} ${what} since the checklist last changed. ${tip} Stop and take a different approach.`;
          grind.next[k] = grind[k] + max;
        }
        seq++;
        const pack = packOf(name);
        // A result that ends with a fresh read of the page (the context after a
        // major update, a fresh view) already showed the model what is there.
        const isTableWrite = name === 'table' && args?.action === 'write';
        const isClipRead = name === 'clipboard' && args?.action === 'read';
        // Other pages read in the background say nothing about this one.
        const isUrlRead = name === 'get_text' && wantedUrls(args).length > 0;
        const read = ok && !isTableWrite && !isUrlRead && (READ_TOOLS.has(name) || isClipRead || /Page context after major update|Fresh view:/.test(content));
        if (pack?.finalCheck === name || read) lastRead = seq;
        else if (ok && (pack || isTableWrite || (EDIT_TOOLS.has(name) && !isClipRead))) lastEdit = seq;
        const tab = agent.tabId != null ? await chrome.tabs.get(agent.tabId).catch(() => null) : null;
        noteTab(tab, { hit: true });
        if (typeof args?.url === 'string') noteRunSite(runSites, args.url, { hit: true });
        if (Array.isArray(args?.urls)) for (const u of args.urls) if (typeof u === 'string') noteRunSite(runSites, u, { hit: true });
        if (name === 'consult' && ok) consultGate.noteCall();
        if (!ok || isPageRejection(content)) consultGate.noteSetback();
        const stall = watch.finish({ name, args, ok, text: content, page: tab?.url, heading: lastHeading });
        const advice = watch.advice();
        if (advice) { said += advice; log('stall', { kind: stall?.kind || 'slow', round: steps }); }
        const logArgs = name === 'output_file' && typeof args?.content === 'string' && args.content.length > 1000
          ? { ...args, content: `[${args.content.length} chars]` } : (args ?? tc.function.arguments);
        log('tool', {
          name, args: logArgs, ok, ms: Math.round(ms), label, url: tab?.url, ...metrics,
          ...(outputFile ? { output: { name: outputFile.name, kind: outputFile.kind, mime: outputFile.mime, bytes: outputFile.bytes, ...(outputFile.width ? { width: outputFile.width, height: outputFile.height } : {}) } } : {}),
          // A context file is the user's own writing: the log notes it, not its text.
          result: ctxName ? `[context file "${ctxName}", ${content.length} chars]` : content.length > 4000 ? content.slice(0, 4000) + `…[${content.length} chars]` : content,
        });
        if (Array.isArray(multiImages) && multiImages.length) {
          for (const im of multiImages) images.push({ url: im.url, text: im.text || `${name} returned a cropped image.`, view_id: im.view_id ?? metrics?.view_id });
        } else if (image) images.push({ url: image, text: imageText || `${name} returned a viewport image.`, view_id: metrics?.view_id });
        const keepCap = ok && name === 'gdocs_read' && !['text', 'html'].includes(String(args?.format || '').toLowerCase()) ? 8000 : 0;
        const toolMsg = { role: 'tool', tool_call_id: tc.id, content: said, _label: label, _ok: ok, _ms: Math.round(ms), ...(ctxName ? { _ctx: ctxName } : {}), ...(asked ? { _ask: asked } : {}), ...(keepCap ? { _keepCap: keepCap } : {}), ...(metrics?.consult_model ? { _model: metrics.consult_model } : {}) };
        results[k] = toolMsg;
        const stepImg = (Array.isArray(multiImages) && multiImages[0]?.url) || image || '';
        if (stepImg) makeStepThumb(stepImg).then((thumb) => { if (thumb) { toolMsg._thumb = thumb; saveSoon(); } }).catch(() => {});
        steps++;
      };

      // Where this round's k-th result will sit among the run's tool results, and
      // the oldest result a snapshot delta in it may lean on (visual.js deltaFloor).
      function viewSlot(k) {
        const lastUser = messages.findLastIndex((m) => typed(m) && !m._steer);
        let done = 0, before = 0;
        messages.forEach((m, j) => { if (m.role === 'tool') { done++; if (j < lastUser) before++; } });
        const ordinal = done + k;
        return { ordinal, floor: deltaFloor(ordinal, squeeze, before, block) };
      }

      // The round's tool screenshots as one user turn (exact repeats left out).
      const imageTurn = () => {
        // "The same as the last one" only helps while the last one is still in the request.
        const inView = !messages.some((m) => m._img) || imageInView(messages, { squeeze, imgFloor });
        const admitted = admitImages(images, inView ? lastModelImage : null, { vision: agent.vision });
        lastModelImage = admitted.previous;
        if (admitted.admitted.length) lastModelImageText = admitted.admitted.at(-1).text || '';
        // A model without image input still hands its last capture to an expert that has it.
        else if (!agent.vision && images.length) lastModelImageText = images.at(-1).text || '';
        const content = [];
        for (const item of admitted.admitted) content.push({ type: 'text', text: item.text }, { type: 'image_url', image_url: { url: item.url } });
        for (const note of admitted.notes) content.push({ type: 'text', text: note });
        return admitted.admitted.length ? { role: 'user', _img: true, content } : { role: 'user', _hidden: true, content: content.map((c) => c.text).join('\n\n') };
      };
      const callId = `llm-${Date.now().toString(36)}-${++llmCallSeq}`;
      // A reply cut short after some of its actions ran: keep those calls, their
      // results and any screenshots they returned, as a finished reply would.
      const commitPartial = async (err) => {
        await chain;
        const partial = err?.partial || { role: 'assistant', content: '' };
        partial.tool_calls = calls.slice(0, started);
        partial._partial = true;
        partial._callId = callId;
        view.finish(partial);
        lastAssistant = partial;
        messages.push(partial, ...results.slice(0, started));
        if (images.length) messages.push(imageTurn());
      };

      // One model call, retried on rate limits, provider errors, dropped or stalled
      // streams, empty replies and context overflow (with a tighter history).
      let res, resumed = false;
      // A reply that is far slower than usual to start is resent (twice at most,
      // waiting twice as long each time; the last try has no limit).
      // A zero-action transport failure gets one free retry without spending recoveries.
      let slowResends = 0, lastSlowLimit = 0, lastImages = 0, freeTransportRetry = true, malformedRetries = 0, failedAttempts = 0;
      for (let attempt = 0; ; attempt++) {
        let err = null, offline = false, fellBack = '', waited;
        const call = steerCall = new AbortController();
        const body = requestBody(effort);
        const reqClass = { images: countImages(body.messages), effort };
        lastImages = reqClass.images;
        const firstTokenMs = slowResends < 2 && !slowStats.off ? firstTokenLimit(ttfts, reqClass, route?.base) * 2 ** slowResends : 0;
        try {
          res = await complete({
            backend: be, body, firstTokenMs, signal: AbortSignal.any ? AbortSignal.any([signal, call.signal]) : signal,
            onText: (s) => view.text(s), onReasoning: (r) => view.reasoning(r), onToolStart: (idx, name) => view.toolStart(idx, name),
            onToolReady: (idx, tc) => { calls[idx] = tc; pump(false); },
          });
          const u = res.usage;
          if (u) {
            const c = usageCost(u, price, { anthropic: be.kind === 'anthropic' });
            cost += c.cost; credits += c.credits || 0; tokens += u.total_tokens || 0; if (c.estimated) estimated = true;
            runUsage.input += u.prompt_tokens || 0; runUsage.cached += u.cached_tokens || 0; runUsage.output += u.completion_tokens || 0;
            runUsage.reasoning += +(u.completion_tokens_details?.reasoning_tokens ?? u.reasoning_tokens ?? 0) || 0;
            perf = mergePerf(perf, { ...res.speed, ttft: res.ttft });
            // The wait was the host's own unless the model thought out of sight first.
            // Known only when it shows: reasoning that streamed, or a count of zero. A
            // provider that reports neither may have been thinking, so it isn't assumed.
            const thought = u.completion_tokens_details?.reasoning_tokens ?? u.reasoning_tokens;
            const honest = honestWait({ streamed: !!res.reasoning, thought });
            if (res.ttft > 0) ttfts.push({ ms: res.ttft, cls: requestClass(reqClass), honest });
            const moved = route?.note({ provider: res.provider, ttft: res.ttft, promptTokens: u.prompt_tokens, images: reqClass.images, honest, speed: res.speed });
            if (moved) {
              log('route', { round: i, ...moved });
              if (moved.action === 'avoid' && moved.tps) turn.notice(`${moved.host} is writing slowly right now (${moved.tps} tok/s, usually ${moved.usual}): trying another host`);
              else if (moved.action === 'avoid') turn.notice(`${moved.host} is slow right now (${fmtMs(moved.ms)} to start, usually ${fmtMs(moved.base)}): trying another host`);
            }
            const uncached = !moved && route?.noteCache({ provider: res.provider, prompt: u.prompt_tokens || 0, cached: u.cached_tokens || 0, reused: sentReused });
            if (uncached) {
              log('route', { round: i, ...uncached });
              turn.notice(`${uncached.host} isn't reusing the prompt cache, so every round pays full price: trying another host`);
            }
            // The resend took as long to start as the wait it cut: resending doesn't help here.
            if (slowResends && res.ttft >= lastSlowLimit) slowStats.off = true;
            // Only OpenRouter routes between providers, each with its own price.
            if (be.id === OPENROUTER) addProvider(providers, res.provider, c.cost, u.total_tokens);
            live.cost = cost; live.credits = credits; live.tokens = tokens; live.perf = perf; live.providers = providers; paintTotals();
          }
          const m = res.msg;
          // Malformed mid-run reply: model emitted tool calls whose JSON arguments are all unparseable
          // and zero actions started — retry once instead of letting bad markup fail the turn.
          if (!started && m.tool_calls?.length && m.tool_calls.every((tc) => !parseArgs(tc.function?.arguments)) && malformedRetries < 1 && !signal.aborted) {
            malformedRetries++;
            err = Object.assign(new Error('The model sent malformed tool arguments'), { retriable: true, leaked: true });
          } else if (m.content?.trim() || m.tool_calls?.length || signal.aborted) break;
          // Cut off by the output limit with nothing said: it all went on reasoning,
          // and the same request ends the same way. Once more with more room; after
          // that it is the user's to fix (a lower reasoning level, another model).
          else if (res.finish === 'length') {
            const again = !moreOutput && outputCap(modelInfo(), true) > body.max_tokens;
            moreOutput = true;
            err = Object.assign(new Error(again ? 'The reply ran out of output tokens before it said anything' : 'The model spent its whole output limit on reasoning and said nothing. Lower the reasoning level or pick a model with a larger output limit.'), { retriable: again, leaked: true });
          }
          else err = Object.assign(new Error('The model sent an empty reply'), { retriable: true });
        } catch (e) {
          err = e;
          // A reply thrown away (call markup as text) still cost its tokens.
          if (e?.usage) {
            const c = usageCost(e.usage, price, { anthropic: be.kind === 'anthropic' });
            cost += c.cost; credits += c.credits || 0; tokens += e.usage.total_tokens || 0; if (c.estimated) estimated = true;
            runUsage.input += e.usage.prompt_tokens || 0; runUsage.cached += e.usage.cached_tokens || 0; runUsage.output += e.usage.completion_tokens || 0;
            live.cost = cost; live.credits = credits; live.tokens = tokens; paintTotals();
          }
        }
        finally { if (steerCall === call) steerCall = null; }
        if ((call.signal.aborted || steerUrgent) && !signal.aborted && steerQueue.length) {
          // "Send now": drop this reply and start the next round with the
          // user's message. Actions that already started finish and are kept.
          if (started) await commitPartial(err);
          else view.discard();
          log('steer', { round: i, interrupted: true, kept: started });
          resumed = true;
          break;
        }
        if (started) {
          // Some actions already ran: keep history consistent with what happened
          // (screenshots included), then let the model pick up from those results.
          await commitPartial(err);
          if (!err.retriable || recoveries-- <= 0) throw err;
          log('retry', { round: i, message: err.message, resumed: true });
          resumed = true;
          break;
        }
        if (signal.aborted) throw err;
        const anthropicCache = cacheTail && /^400\b/.test(err.message) && /cache/i.test(err.message) && cachesPrompts();
        // Refused with hosts left out (none left that fit, or the list itself):
        // send again without the list before anything else is blamed.
        const routed = !!(route?.avoid.length || route?.order.length) && !err.slowStart && !err.overflow
          && ([400, 404, 422].includes(err.status) || /no (?:allowed |available )?(?:endpoints|providers)|max.?price/i.test(err.message));
        if (routed) { const ev = route.giveUp(String(err.message).slice(0, 120)); if (ev) log('route', { round: i, ...ev }); }
        // No host is within the price cap: run on without it rather than fail. Only when
        // OpenRouter says so: "any second failed try" also counted slow starts and dropped
        // connections, which turned the cap off for a whole run ($0.46 on 1.25.0).
        const noCapHost = !routed && capActive && be.id === OPENROUTER && S.capPrice && !!body.provider?.max_price
          && !err.slowStart && !err.transport && /no (?:allowed |available )?(?:endpoints|providers)|max.?price/i.test(err.message);
        if (noCapHost) { capActive = false; toast('No cheap provider available, price cap off for this run'); }
        if (anthropicCache) cacheTail = false;
        else if (routed || noCapHost) { /* resend below */ }
        else if (err.overflow && squeeze < MAX_SQUEEZE) { squeeze++; resetSnapshots(); }
        // A slow start is the provider queueing, not failing: resend right away
        // without spending the run's recoveries.
        else if (err.slowStart) {
          slowResends++; slowStats.resends++; slowStats.lostMs += firstTokenMs; lastSlowLimit = firstTokenMs;
          // The host it was sent to is the one holding it: the resend goes elsewhere.
          const moved = route?.slowStart(firstTokenMs);
          if (moved) log('route', { round: i, ...moved });
        }
        // The network (or the machine) went away: wait until it is back, then send
        // again without spending a retry (1.25.0 burned five in 15 s and died).
        else if (looksOffline(err, navigator.onLine) && (view.discard(), waited = await waitOnline(err)) === true) { offline = true; attempt--; }
        // One zero-action transport failure retries without counting against recoveries.
        else if (err.transport && freeTransportRetry && waited !== 'down') { freeTransportRetry = false; }
        // The model can't go on (no tool support, gone, its provider failing after
        // every retry): the fallback model takes the rest of the run, if one is set.
        else if (canFallBack()
          && (fellBack = fallbackReason(err, { elsewhere: otherProvider(), exhausted: waited === 'down' || !err.retriable || attempt - slowResends >= RETRIES || recoveries <= 0 }))) {
          await switchModel(fellBack, err);
          attempt = -1; slowResends = 0; freeTransportRetry = true;
        }
        else if (!err.retriable || attempt - slowResends >= RETRIES || recoveries-- <= 0) throw err;
        const tries = attempt - slowResends;
        const wait = anthropicCache || routed || noCapHost || err.overflow || err.slowStart || err.leaked || offline || fellBack ? 0
          : err.retryAfter ? Math.min(err.retryAfter * 1000, 30000) : Math.min(1000 * 2 ** tries, 16000) * (0.75 + Math.random() / 2);
        failedAttempts++;
        log('retry', { round: i, call_id: callId, attempt: attempt + 1, message: err.message, overflow: !!err.overflow, slow: !!err.slowStart, squeeze, img_floor: imgFloor, wait: Math.round(wait), ...(offline ? { offline: true } : {}), ...(fellBack ? { fallback: runModel } : {}) });
        view.discard();
        calls.length = 0;
        turn.waiting(err.overflow ? 'Trimming context' : err.slowStart ? 'Slow to start, resending' : offline ? 'Back online, sending again' : fellBack ? `Switching to ${modelName(runModel)}` : `Retrying (${tries + 1}/${RETRIES})`);
        if (wait) await pause(wait);
        if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
        if (steerUrgent && steerQueue.length) { resumed = true; break; }
        // Picked while this one kept failing: it gets a full set of tries.
        if (await followMain()) { attempt = -1; slowResends = 0; freeTransportRetry = true; }
        view = turn.response();
      }
      if (resumed) continue;
      const { msg, usage, finish, ttft, ms: llmMs, provider, genId, model: resolvedModel } = res;
      msg._callId = callId;
      cutOff = finish === 'length';
      log('llm', {
        round: i, call_id: callId, msg_count: messages.length, backend: curBackend(), requested_model: curModel(), model: resolvedModel || null, reasoning: effort, provider, id: genId, finish, ms: Math.round(llmMs), ttft: Math.round(ttft), usage, squeeze, trimmed: sentCut || undefined, img_floor: imgFloor, trim_block: block,
        images: lastImages, failed_attempts: failedAttempts || undefined, slow_resends: slowResends || undefined, adjusted: res.adjusted,
        text: msg.content || '', toolCalls: (msg.tool_calls || []).map((tc) => tc.function.name),
      });
      // The final check found nothing to fix: the answer it checked is the
      // answer. The check and this reply leave the history, so the chat ends on
      // the answer itself, as it does after a run with no check.
      if (checked && confirmsAnswer(msg) && !steerQueue.length && !signal.aborted) {
        view.discard();
        messages.splice(checked.at);
        lastAssistant = checked.answer;
        log('final', { round: i, confirmed: true });
        hitLimit = false;
        break;
      }
      checked = null;
      view.finish(msg);
      lastAssistant = msg;
      (msg.tool_calls || []).forEach((tc, k) => { calls[k] = tc; });
      calls.length = msg.tool_calls?.length || 0;
      pump(true);
      await chain;
      if (skippedCount > 0 && results.length) {
        const skippedNames = calls.map((tc, k) => (results[k]?._label === 'Skipped' ? tc.function.name : null)).filter(Boolean);
        if (skippedNames.length) {
          results[results.length - 1].content += `\n\nNote: ${skippedNames.length} call${skippedNames.length === 1 ? '' : 's'} skipped in this response (${skippedNames.join(', ')}) — re-issue any that are still needed.`;
        }
      }
      const resultText = results.filter(Boolean).map((r) => r.content).join('\n');
      const mainHeadings = [...resultText.matchAll(/\] h[12] "([^"]+)"/g)].map((m) => m[1]);
      const headings = headingsIn(resultText);
      const heading = headings.at(-1) || lastHeading;
      if (heading && lastHeading && heading !== lastHeading) probes.reset();
      const hasSurface = images.length > 0 || /\] (?:canvas|svg)\b/i.test(resultText);
      // Moving to a new non-visual section makes earlier screenshots dead weight:
      // drop them so later DOM rounds don't pay vision-encoding latency on every call.
      // Only a new h1/h2 counts: an h3 (a toast, a card title) is not a new task.
      if (mainHeadings.length && heading && lastHeading && heading !== lastHeading && !hasSurface) {
        imgFloor = Math.max(imgFloor, messages.filter((m) => m._img).length);
      }
      const nextEffort = escalateReasoning(effort, S.reasoning, { heading, prevHeading: lastHeading, visual: hasSurface, probes: probes.n, base: baseEffort, expert: expertCanLook(), closing: closingStretch(verify) });
      if (nextEffort !== effort) {
        log('reasoning', { from: effort, to: nextEffort, heading, probes: probes.n });
        effort = nextEffort;
      }
      lastHeading = heading;
      const roundUrl = results.length ? (await currentTabInfo())?.url : null;
      consultGate.see(`${String(roundUrl || '').split('#')[0]}|${heading}`);
      // The run moved to a site with notes it hasn't been given yet: add them to
      // the newest result, where the model reads next.
      if (results.length) {
        const url = roundUrl;
        const mem = memoryNow(url);
        if (mem) {
          results[results.length - 1].content += mem.text;
          log('memory', { host: hostOfUrl(url), ids: mem.ids, chars: mem.used, round: i });
          turn.notice(`Memory: ${mem.ids.length} note${mem.ids.length === 1 ? '' : 's'} for ${hostOfUrl(url)}`);
        }
      }
      // Every 20 rounds, the request again, at the end of the newest message (the
      // cached prefix stays put): long runs drift away from what was asked.
      if (i && i % 20 === 0 && results.length) {
        const open = openItems();
        results[results.length - 1].content += `\n\nReminder of the task: "${task.length > 800 ? task.slice(0, 799) + '…' : task}"` +
          (open.length ? `\nOpen checklist items: ${open.map((x) => `${x.id}: ${x.text}`).join('; ')}` : '');
      }
      // converge.js: ask for checklist ticks after a stretch of edits (C5), and
      // for the answer once a finished run has only been checking (C4).
      if (results.length) {
        const kinds = calls.map((tc, k) => {
          const r = results[k];
          if (!r || /^(Skipped|Cancelled)/.test(r._label || '')) return 'neutral';
          const [n, a] = normalize(tc.function.name, parseArgs(tc.function.arguments) || {});
          return callKind(n, a, r._ok !== false, r.content);
        });
        if (checklistLive) calls.forEach((tc, k) => { if (kinds[k] === 'edit') plan.noteEdit(normalize(...callOf(tc))[0]); });
        const tick = checklistLive && !results.some((r) => r?.content?.includes('<plan_reminder>')) ? plan.tickNudge() : '';
        const round = calls.map((tc, k) => {
          const [name, args] = normalize(tc.function.name, parseArgs(tc.function.arguments) || {});
          return { name, args, ok: results[k]?._ok !== false, text: results[k]?.content };
        });
        const tip = blockHint.round(round) || batchHint.round(round);
        const v = verifyRound(verify, { kinds, plan: checklistLive && plan.items.length ? { total: plan.items.length, open: openItems().length } : null });
        verify = v.state;
        if (tick || v.note || tip) results[results.length - 1].content += tick + v.note + tip;
        if (tip) log('converge', { kind: 'batch', round: i });
        if (tick) log('converge', { kind: 'tick', round: i, edits: plan.editsSinceRevision });
        if (v.note) log('converge', { kind: 'verify', note: v.state.notes, quiet: v.state.quiet, round: i });
      }
      messages.push(msg, ...results);
      // Saved every round (in idle time), so a closed panel loses at most this one.
      saveSoon();
      if (waitingForUser) {
        // A card with a reply box (announced by waitCard); kept with the reply for a reopened chat.
        msg._wait = waitingForUser;
        waitCard(turn, waitingForUser);
        hitLimit = false;
        break;
      }
      if (!msg.tool_calls?.length) {
        if (signal.aborted) { hitLimit = false; stopped = true; turn.notice('Stopped.'); break; }
        if (steerQueue.length) continue;
        // The user took over before this answer: it goes on after Continue, looking again.
        if (hold || holdSeq !== roundHold) continue;
        // A reply cut off by the output limit isn't an answer.
        if (cutOff && nudges > 0) {
          nudge('Your last reply was cut off by the output token limit. Continue from where it stopped, in shorter pieces.');
          continue;
        }
        // Quitting with requirements still open is the usual way long tasks fail.
        // Governed by PLAN_LIMITS per-stretch and lifetime budgets; user_input_needed stops cleanly.
        const open = plan.autoSeeded && seq === 0 && lastEdit === 0 ? [] : openItems();
        const openIds = open.map((x) => x.id).join(',');
        if (open.length && nudges > 0 && plan.canCompletionNudge() && openIds !== nudgedFor) {
          nudgedFor = openIds;
          plan.consumeCompletionNudge();
          nudge(`The checklist (rev ${plan.revision}) still has ${open.length} open item${open.length === 1 ? '' : 's'}: ${open.map((x) => x.id).join(', ')}. ` +
            `Keep working on them. If one truly cannot be done, mark it failed or blocked with a reason.${full() ? '' : ' If you need the user to act or provide something, call request_help or checklist with user_input_needed:true and stop.'}`);
          continue;
        }
        // Edits since the last read: read the page once more before accepting the
        // answer, so the summary is checked against what is there. A site with a
        // pack is read with its own tool; any other page with a viewport snapshot.
        const url = lastEdit > lastRead && finalChecks < FINAL_CHECKS ? (await currentTabInfo())?.url || '' : '';
        const site = url && activePacks().find((p) => p.match(url));
        const checkTool = site ? site.finalCheck : 'read_page';
        if (url && checkTool && !signal.aborted) {
          finalChecks++;
          lastRead = ++seq;
          const sv = turn.step(checkTool, 'Final check');
          const s0 = performance.now();
          let out, ok = true;
          try { out = (await exec(checkTool, site ? {} : { viewport_only: true, max_chars: 3000 })).text; } catch (e) { ok = false; out = `Error: ${e.message}`; }
          sv.done(ok, { label: ok ? 'Final check' : 'Final check — failed', result: out, ms: performance.now() - s0 });
          log('tool', { name: checkTool, auto: true, ok, ms: Math.round(performance.now() - s0), result: out.length > 4000 ? out.slice(0, 4000) + '…' : out });
          checked = ok ? { answer: msg, at: messages.length } : null;
          messages.push({
            role: 'user', _hidden: true,
            content: `Automatic final check (${checkTool}${site ? '' : ', what is on screen now'}):\n${out}\n\nCompare every requirement with this. If something is off, fix it. ${ok ? FINAL_OK : 'Otherwise give the final summary, with every number taken from this read or another tool result.'}`,
          });
          continue;
        }
        hitLimit = false;
        break;
      }
      if (images.length) messages.push(imageTurn());
      refreshTab();
      if (signal.aborted) { hitLimit = false; stopped = true; turn.notice('Stopped.'); break; }
    }
    if (hitLimit) turn.notice(`Paused after ${S.maxSteps} rounds. Say “continue” to keep going, or clear Steps per run in Settings › Spending.`);
  } catch (e) {
    hitLimit = false;
    if (e.name === 'AbortError' || signal.aborted) { stopped = true; turn.notice('Stopped.'); }
    else {
      errored = true;
      log('error', { message: e.message, status: e.status, stack: e.stack });
      // What the checklist says is done and left, so a run that dies isn't a blank.
      const progress = progressReport(plan.items || []);
      if (e.code === 'signed_out') account.forget();
      turn.error(e.message, retryRun, e.status, { progress, code: e.code, resetsAt: e.resetsAt });
      // Kept with the chat, so it reopens with its error (replay draws it).
      const last = messages.at(-1);
      if (last) last._error = { text: e.message, status: e.status || undefined, code: e.code || undefined, resetsAt: e.resetsAt || undefined, progress: progress || undefined };
    }
  } finally {
    // open: an expert call the run ended in. Its tool entry only says "Cancelled",
    // so how far it got is logged here (a stop during a 4.5-minute call left no
    // trace of whether the expert had started, or was on its third try).
    // Stopped while the user had the page: that time was theirs.
    if (hold) endHold(hold.at);
    const { open, ...cstats } = consultCfg?.stats || {};
    const consult = consultCfg && cstats.calls ? { ...cstats, ms: Math.round(cstats.ms), estimated: !!cstats.estimated || undefined } : null;
    const consultOpen = open ? { ms: Date.now() - open.at, effort: open.effort, images: open.images, attempts: open.how.attempts, first_ms: open.how.firstMs } : undefined;
    log('end', { version: VERSION, steps, ms: Math.round(workedMs()), cost, ...(credits ? { credits } : {}), tokens, estimated: estimated || undefined, perf, providers: Object.keys(providers).length ? providers : undefined, consult, consult_open: consultOpen, stopped, hitLimit, error: errored || undefined, effort,
      slow_resends: slowStats.resends || undefined, slow_lost_ms: slowStats.lostMs ? Math.round(slowStats.lostMs) : undefined,
      held_ms: heldMs ? Math.round(heldMs) : undefined, fallback: runModel ? modelRef(runBackend, runModel) : undefined,
      route: route?.events.length ? { base: Math.round(route.base), avoided: route.avoid.slice(), moves: route.events.length } : undefined, tasks: summarizeRun(chatLog.slice(logStart)) });
    // This run's usual first-token time becomes part of what the next one expects.
    // So do its writing speed and what each host did, for picking the next run's.
    const typical = route?.typical() || 0, typicalTps = route?.typicalTps() || 0, ran = route?.stats() || {};
    route = null;
    if (typical || Object.keys(ran).length) {
      chrome.storage.local.get('routeBase').then(({ routeBase = {} }) => {
        const was = routeBase[baseKey] || {};
        routeBase[baseKey] = { ms: nextBase(was.ms || 0, typical), tps: nextTps(was.tps || 0, typicalTps), hosts: mergeHostStats(was.hosts, ran), at: Date.now() };
        return chrome.storage.local.set({ routeBase });
      }).catch(() => {});
    }
    agent.consult = null;
    agent.contextFiles = [];
    agent.approve = agent.unasked = null;
    agent.ask = null;
    agent.logins = agent.saved = null;
    agent.pill = null;
    dropHold();
    runSpec = null;
    liveTotals(false);
    steerUrgent = false;
    steerWake = null;
    running = false;
    ctrl = null;
    document.body.classList.remove('running');
    activity.stop();
    updateSend();
    // Errors announce themselves (the error card is role="alert"); waiting is said where it starts.
    if (stopped) announce('Stopped');
    else if (!errored && !(Date.now() - (announce.last?.at || 0) < 5000 && /^Waiting for you/.test(announce.last.text))) announce(hitLimit ? 'Stopped at the step limit' : 'Finished');
    const meta = { version: VERSION, steps, ms: workedMs(), cost, ...(credits ? { credits } : {}), tokens, est: estimated || undefined, consult: consult || undefined, perf, providers: Object.keys(providers).length ? providers : undefined };
    if (turnOutputs.length) {
      turn.outputs(turnOutputs);
      if (lastAssistant) lastAssistant._outputs = turnOutputs;
      turnOutputs = [];
    }
    turn.meta(meta, { live: true });
    recordStats({ ...meta, usage: runUsage });
    if (credits || consult?.credits) account.refresh();
    // Today's spend, for the daily cap (the expert's bill included).
    chrome.storage.local.get('daySpend').then(({ daySpend: d }) => chrome.storage.local.set({ daySpend: addDaySpend(d, cost + (consult?.cost || 0)) })).catch(() => {});
    if (lastAssistant) lastAssistant._meta = meta;
    paintPlan();
    // Toolbar badge: "!" when it ended waiting on the user, "×" on an error, "✓" done.
    const ending = errored ? 'fail' : stopped ? '' : hitLimit || badgeOn === 'wait' ? 'wait' : 'done';
    lastEnding = ending;
    // Already notified for a card still waiting on the user: not again.
    if (ending && !(ending === 'wait' && badgeOn === 'wait')) notifyRun(ending, ending === 'done' ? lastAssistant?.content : '');
    badge(ending);
    const endBe = mainBackend(), endModel = curModel();
    const endTab = agent.tabId != null ? await chrome.tabs.get(agent.tabId).catch(() => null) : null;
    if (endTab?.url && (steps > 0 || runSites.size > 0)) noteTab(endTab, { hit: false });
    runMain = null;
    runModel = runBackend = '';
    await savesDone();
    await saveThread();
    runs.drop(runChat);
    // Ask the agent for a short chat name and the main site used, for History (async, never slows the run).
    if (!TASK && !isPrivateWindow && !stopped && !errored && !hitLimit && !steerQueue.length && runChat && (lastAssistant?.content || steps > 0)) {
      const myGen = bumpChatMeta(runChat);
      const first = firstUser(messages);
      summarizeChatMeta({
        id: runChat,
        gen: myGen,
        task,
        firstTask: String(first?._display ?? first?.content ?? ''),
        summary: lastAssistant?.content || '',
        steps: compactRunSteps(chatLog.slice(logStart)),
        sites: listRunSites(runSites),
        prevName: chatMeta.autoName,
        prevSite: chatMeta.site,
        prevIcon: chatMeta.siteIcon,
        be: endBe,
        model: endModel,
      }).catch((e) => { console.warn('TuffAgent: chat summary failed', e); });
    }
    // Optional post-run memory suggestions (one compact extra call when enabled).
    if (S.memSuggest && !isPrivateWindow && !stopped && !errored && !hitLimit && lastAssistant?.content) {
      const visited = [...new Set(chatLog.slice(logStart).filter((e) => e.type === 'tool' && e.url).map((e) => hostOfUrl(e.url)).filter(Boolean))];
      if (visited.length) {
        // A failure is logged, not swallowed: the call was made and paid for.
        proposeMemoryNotes({ task, summary: lastAssistant.content, hosts: visited, be: endBe, turn }).catch((e) => {
          // Only in the chat it was about: another may be open by now.
          if (chatId === runChat) log('memory_suggest', { ok: false, message: String(e?.message || e).slice(0, 200) });
          console.warn('TuffAgent: site-note suggestions failed', e);
        });
      }
    }
    // The page says so too, unless a queued message sets off another run at once.
    const done = ending === 'done' && !steerQueue.length ? 'Done' : '';
    await Promise.all([overlayOff(done), stopped || !S.trusted ? detachAll() : scheduleIdleDetach()]).catch(() => {});
    if (S.mode === 'tab') {
      const alive = agent.lockedTabId != null ? await chrome.tabs.get(agent.lockedTabId).catch(() => null) : null;
      if (!alive) {
        const [active] = await chrome.tabs.query({ active: true, windowId: agent.windowId ?? undefined }).catch(() => []);
        await setLockedTab(active?.id ?? null);
      }
    } else if (activeTabId != null && !TASK) {
      // A page that runs one task keeps to the tab it worked in: the one in front is the user's.
      agent.tabId = activeTabId;
    }
    paintMode();
    refreshTab();
    ended();
    // Typed while it worked but never delivered: send it as the next request,
    // or, after a stop, hand it back to the composer.
    if (steerQueue.length) {
      const left = takeQueue();
      if (stopped) giveBack(left, '\n');
      else send(left.text, { images: left.images, tabs: left.tabs, picked: left.picked });
    }
  }
}

// Retry after an error, once the failed run has finished cleaning up.
async function retryRun() {
  if (running || starting || elsewhere) return;
  starting = true;
  let busy = false;
  try { await runEnded; busy = await runs.othersRun(chatId); } finally { starting = false; }
  if (busy) checkElsewhere();
  else if (!running) run();
}
// Closing the panel mid-run: stop, and don't leave the debugger attached or
// the overlay up (detaching also lets go of a held mouse button). The run's
// claim goes too, so another window offers Resume at once.
addEventListener('pagehide', () => { stop(); overlayOff(); detachAll(); if (running) runs.drop(chatId); });

function stop() { ctrl?.abort(); }
// Abort and let the run finish writing to its own chat before switching.
async function halt() { if (running) { stop(); await runEnded; } }

// ── Take over: the user pauses the run to work on the page, then lets it go on ──
// From the pill on the page (its Take over button) or the panel's. Built on the
// run's own waits, as a cap's pause is: a call that hasn't started waits and is
// then not run; the one in progress is cut off at its next step (tools.js
// pauseTools), and nothing goes to any page; the debugger and focus emulation let
// go, so the page is the user's. The time doesn't count toward the time cap or a
// slow tool (heldMs). Continue tells the model in one line to look again, and
// tools.js has made its refs, views and coordinates stale. Stop works throughout.
// hold: { at, done, go, via, tabs, closed, card } while paused.
let hold = null, holdSeq = 0;
// The running run's part: begin(hold), end(hold, ms).
let holdHooks = null;
// The tabs the pause concerns: the pill's, and the one the agent was on.
const holdTabs = () => [...new Set([...agent.touched, agent.tabId].filter((id) => id != null))];
function takeOver(via = 'panel') {
  if (!running || !ctrl || ctrl.signal.aborted || hold || !holdHooks) return false;
  let go;
  const done = new Promise((r) => { go = r; });
  hold = { at: performance.now(), done, go, via, tabs: new Set(holdTabs()), closed: new Set() };
  holdSeq++;
  document.body.classList.add('paused');
  holdHooks.begin(hold);
  hold.pausing = pauseTools().catch(() => {});
  pillState({ paused: true }).catch(() => {});
  runs.state(holdHooks.chat, { paused: true });
  updateSend();
  return true;
}
async function letGo() {
  const h = hold;
  if (!h || h.going) return false;
  h.going = true;
  await h.pausing;
  await resumeTools([...h.tabs].filter((id) => !h.closed.has(id)));
  if (hold !== h) return false;
  hold = null;
  document.body.classList.remove('paused');
  holdHooks?.end(h, performance.now() - h.at);
  if (holdHooks) runs.state(holdHooks.chat, { paused: false });
  pillState({ paused: false }).catch(() => {});
  updateSend();
  h.go();
  return true;
}
// The run ended (Stop, an error): nothing is held any more.
function dropHold() {
  const h = hold;
  hold = null;
  holdHooks = null;
  clearPause();
  document.body.classList.remove('paused');
  if (h) { h.card?.settle('Stopped'); h.go(); }
}
// A press on the pill's buttons: only this run's pill, on a tab it works in, in
// the top frame, and never the agent's own input (tools.js pillPress). Anything
// else gets no answer, so the pill says the panel is gone instead of pretending.
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m?.tuffPill || !running) return;
  const p = pillPress(m, sender);
  if (!p) return;
  log('pill', { op: p.op });
  if (p.op === 'stop') { stop(); reply({ ok: true, stopped: true }); return; }
  if (p.op === 'pause') takeOver('page');
  else letGo();
  reply({ ok: true, paused: p.op === 'pause' });
});
// The user went to another page of a paused tab (logged in, say): the pill comes back there as it was.
chrome.tabs.onUpdated.addListener((id, info) => {
  if (hold && info.status === 'complete' && hold.tabs.has(id)) pillState({ paused: true }, [id]).catch(() => {});
});
chrome.tabs.onRemoved.addListener((id) => { if (hold?.tabs.has(id)) hold.closed.add(id); });
// What the model is told on Continue: one line, plus any tab the user closed.
function holdNote(closed = []) {
  return 'The user took over and worked on the page while you were paused. Look at it again before acting: earlier refs, views and coordinates are void.' +
    (closed.length ? ` The user closed ${closed.length === 1 ? 'tab' : 'tabs'} ${closed.join(', ')}.` : '');
}

// ── Composer ──
// `#input` is a plain-text contenteditable with inline `.ctx-pill` nodes for
// @tab mentions and picked elements, exposing `.value`, `.placeholder`,
// `.selectionStart`, `.selectionEnd` and `.setSelectionRange` like a textarea.
const input = $('#input');
const sendBtn = $('#sendBtn');
const pillData = new WeakMap();
let lastCaret = null;

const ZWS = '\u200B';
const isZwsNode = (n) => n?.nodeType === 3 && n.nodeValue === ZWS;
const isEmptyOrZws = (n) => n?.nodeType === 3 && !(n.nodeValue || '').replace(/\u200B/g, '');

function walkInput(fn, root = input) {
  if (root === input && input.childNodes.length === 1 && input.firstChild.nodeName === 'BR') return;
  let emitted = false;
  for (const node of root.childNodes) {
    if (node.nodeType === 3) {
      const text = (node.nodeValue || '').replace(/\u00A0/g, ' ').replace(/\u200B/g, '');
      if (text) emitted = true;
      fn({ type: 'text', node, text });
    } else if (node.nodeType === 1) {
      if (node.classList.contains('ctx-pill')) {
        emitted = true;
        fn({ type: 'pill', node, text: node.dataset.text || '' });
      } else if (node.nodeName === 'BR') {
        if (node.dataset.sentinel === '1') continue;
        emitted = true;
        fn({ type: 'br', node, text: '\n' });
      } else if (node.nodeName === 'DIV' || node.nodeName === 'P') {
        if (emitted) fn({ type: 'sep', node: null, text: '\n' });
        emitted = true;
        walkInput(fn, node);
      } else {
        walkInput(fn, node);
      }
    }
  }
}
function getInputValue() {
  let out = '';
  walkInput((p) => { out += p.text; });
  return out;
}
function getPlainDraftText() {
  let out = '';
  walkInput((p) => { if (p.type !== 'pill') out += p.text; });
  return out.replace(/^ +/, '');
}
function captureInputParts() {
  const parts = [];
  walkInput((p) => {
    if (p.type === 'pill') {
      const d = pillData.get(p.node);
      if (d?.type === 'tab') parts.push({ type: 'tab', tab: d.tab });
      else if (d?.type === 'el') parts.push({ type: 'el', picked: d.picked });
    } else if (p.text) {
      const prev = parts[parts.length - 1];
      if (prev?.type === 'text') prev.text += p.text;
      else parts.push({ type: 'text', text: p.text });
    }
  });
  return parts;
}
function restoreInputParts(parts) {
  input.textContent = '';
  for (const p of parts) {
    if (p.type === 'text' && p.text) input.appendChild(document.createTextNode(p.text));
    else if (p.type === 'tab') input.appendChild(makeTabPill(p.tab));
    else if (p.type === 'el') input.appendChild(makeElPill(p.picked));
  }
  cleanEditorDom();
  syncMentionsFromDom();
  autosize();
  updateSend();
  lastCaret = getInputValue().length;
}
function cleanSentinel() {
  const brs = [...input.querySelectorAll('br[data-sentinel="1"]')];
  const endsNl = getInputValue().endsWith('\n');
  if (!endsNl) { brs.forEach((b) => b.remove()); return; }
  for (let i = 0; i < brs.length - 1; i++) brs[i].remove();
  const last = brs[brs.length - 1];
  if (!last || last !== input.lastChild) {
    last?.remove();
    const br = document.createElement('br');
    br.dataset.sentinel = '1';
    input.appendChild(br);
  }
}
// Keep a zero-width text anchor beside any pill edge that lacks real text so
// Blink anchors the caret cleanly outside the pill instead of behind/inside it.
function normalizePillAnchors() {
  const sel = window.getSelection();
  const inInput = !!(sel && sel.rangeCount && input.contains(sel.anchorNode));
  // Strip ZWS out of any Text node that also holds real characters (adjusting caret).
  for (const node of [...input.childNodes]) {
    if (node.nodeType !== 3) continue;
    const raw = node.nodeValue || '';
    if (!raw.includes(ZWS)) continue;
    const clean = raw.replace(/\u200B/g, '');
    if (!clean) continue;
    let newOff = null;
    if (inInput && sel.isCollapsed && sel.anchorNode === node) {
      newOff = raw.slice(0, sel.anchorOffset).replace(/\u200B/g, '').length;
    }
    node.nodeValue = clean;
    if (newOff != null) {
      const r = document.createRange();
      r.setStart(node, newOff);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    }
  }
  const pills = [...input.querySelectorAll('.ctx-pill')];
  if (!pills.length) {
    for (const node of [...input.childNodes]) if (isEmptyOrZws(node)) node.remove();
    return;
  }
  const isRealText = (n) => n?.nodeType === 3 && !!(n.nodeValue || '').replace(/\u200B/g, '');
  // Remove stray empty/ZWS nodes not needed beside a pill.
  for (const node of [...input.childNodes]) {
    if (!isEmptyOrZws(node)) continue;
    const prevPill = node.previousSibling?.classList?.contains('ctx-pill');
    const nextPill = node.nextSibling?.classList?.contains('ctx-pill');
    if (!prevPill && !nextPill) {
      if (!(inInput && (sel.anchorNode === node || sel.focusNode === node))) node.remove();
    } else if (node.nodeValue !== ZWS) {
      const keepCaret = inInput && sel.isCollapsed && sel.anchorNode === node;
      node.nodeValue = ZWS;
      if (keepCaret) {
        const r = document.createRange();
        r.setStart(node, prevPill && !nextPill ? 1 : 0);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
    }
  }
  // Ensure every pill edge without real text has a single ZWS anchor.
  for (const pill of pills) {
    if (!isRealText(pill.previousSibling) && !isZwsNode(pill.previousSibling)) {
      pill.before(document.createTextNode(ZWS));
    }
    if (!isRealText(pill.nextSibling) && !isZwsNode(pill.nextSibling)) {
      pill.after(document.createTextNode(ZWS));
    }
  }
}
// Blink inserts a bogus <br> (or wraps lines in <div>) when deleting text right
// before a contenteditable="false" inline pill. Because every real newline in
// `#input` is a '\n' text character (with `<br data-sentinel="1">` only at the
// very end after '\n'), any other <br> or block wrapper is always spurious.
function cleanEditorDom() {
  for (const node of [...input.children]) {
    if (node.classList.contains('ctx-pill') || node.nodeName === 'BR') continue;
    if (node.nodeName === 'DIV' || node.nodeName === 'P') {
      const frag = document.createDocumentFragment();
      if (node.previousSibling) frag.appendChild(document.createTextNode('\n'));
      while (node.firstChild) frag.appendChild(node.firstChild);
      node.replaceWith(frag);
    }
  }
  for (const br of [...input.querySelectorAll('br:not([data-sentinel="1"])')]) br.remove();
  normalizePillAnchors();
  cleanSentinel();
}
function syncEmpty() {
  const hasPill = !!input.querySelector('.ctx-pill');
  const empty = !hasPill && !getInputValue();
  input.classList.toggle('is-empty', empty);
  if (empty && input.childNodes.length === 1 && input.firstChild.nodeName === 'BR') input.textContent = '';
}
function domPosToOffset(container, offset) {
  if (!input.contains(container)) return getInputValue().length;
  const r = document.createRange();
  r.setStart(input, 0);
  try { r.setEnd(container, offset); } catch { return getInputValue().length; }
  let total = 0, done = false;
  walkInput((p) => {
    if (done) return;
    if (p.type === 'text') {
      if (p.node === container) { total += (p.node.nodeValue || '').slice(0, offset).replace(/\u200B/g, '').length; done = true; return; }
      if (r.comparePoint(p.node, 0) > 0) { done = true; return; }
      if (r.comparePoint(p.node, (p.node.nodeValue || '').length) <= 0) total += p.text.length;
      else done = true;
    } else if (p.node) {
      if (p.node === container || p.node.contains(container)) { total += offset > 0 ? p.text.length : 0; done = true; return; }
      const parent = p.node.parentNode;
      const idx = [...parent.childNodes].indexOf(p.node);
      if (r.comparePoint(parent, idx + 1) <= 0) total += p.text.length;
      else done = true;
    } else {
      total += p.text.length;
    }
  });
  return total;
}
function offsetToDomPos(target) {
  let pos = Math.max(0, target);
  let found = null;
  walkInput((p) => {
    if (found) return;
    if (p.type === 'text') {
      if (pos <= p.text.length) {
        if (isZwsNode(p.node)) { found = { node: p.node, offset: p.node.previousSibling?.classList?.contains('ctx-pill') && !p.node.nextSibling?.classList?.contains('ctx-pill') ? 1 : 0 }; return; }
        found = { node: p.node, offset: pos };
        return;
      }
      pos -= p.text.length;
    } else if (p.node) {
      const parent = p.node.parentNode;
      const idx = [...parent.childNodes].indexOf(p.node);
      if (pos === 0) {
        const prev = p.node.previousSibling;
        found = isZwsNode(prev) ? { node: prev, offset: 0 } : { node: parent, offset: idx };
        return;
      }
      if (pos <= p.text.length) {
        const next = p.node.nextSibling;
        found = isZwsNode(next) ? { node: next, offset: 1 } : next?.nodeType === 3 ? { node: next, offset: 0 } : { node: parent, offset: idx + 1 };
        return;
      }
      pos -= p.text.length;
    } else {
      pos = Math.max(0, pos - p.text.length);
    }
  });
  if (found) return found;
  const sentinel = input.lastChild?.nodeName === 'BR' && input.lastChild.dataset?.sentinel === '1';
  return { node: input, offset: sentinel ? input.childNodes.length - 1 : input.childNodes.length };
}
function getSelectionOffsets() {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !input.contains(sel.anchorNode)) {
    const n = getInputValue().length;
    return { start: n, end: n };
  }
  const r = sel.getRangeAt(0);
  return { start: domPosToOffset(r.startContainer, r.startOffset), end: domPosToOffset(r.endContainer, r.endOffset) };
}
function setInputSelection(start, end = start) {
  const s = offsetToDomPos(start);
  const e = end === start ? s : offsetToDomPos(end);
  const sel = window.getSelection();
  if (!sel) return;
  const r = document.createRange();
  try {
    r.setStart(s.node, s.offset);
    r.setEnd(e.node, e.offset);
    sel.removeAllRanges();
    sel.addRange(r);
    lastCaret = end;
  } catch {}
}
function syncMentionsFromDom() {
  const tabs = [];
  let picked = null;
  for (const node of input.querySelectorAll('.ctx-pill')) {
    const d = pillData.get(node);
    if (!d) continue;
    if (d.type === 'tab' && !tabs.some((x) => x.id === d.tab.id)) tabs.push(d.tab);
    else if (d.type === 'el') picked = d.picked;
  }
  pendingTabs = tabs;
  pickedElement = picked;
  $('#pickElBtn')?.classList.toggle('on', !!pickedElement);
}
function insertPlainText(text) {
  const clean = String(text ?? '').replace(/\r\n?/g, '\n');
  if (!clean) return;
  const sel = window.getSelection();
  let r;
  if (sel && sel.rangeCount && input.contains(sel.anchorNode)) {
    r = sel.getRangeAt(0);
  } else {
    r = document.createRange();
    const p = offsetToDomPos(getInputValue().length);
    r.setStart(p.node, p.offset);
    r.collapse(true);
  }
  r.deleteContents();
  const node = document.createTextNode(clean);
  r.insertNode(node);
  r.setStart(node, node.nodeValue.length);
  r.collapse(true);
  if (sel) { sel.removeAllRanges(); sel.addRange(r); }
  cleanSentinel();
  syncMentionsFromDom();
  autosize(); updateSend(); recall.i = -1; paintSlash(); paintMention(); warmUp(); draftChanged();
  lastCaret = input.selectionEnd;
}
function adjacentPill(dir) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed || !input.contains(sel.anchorNode)) return null;
  const { startContainer: c, startOffset: o } = sel.getRangeAt(0);
  let node = null;
  if (c === input) node = dir < 0 ? input.childNodes[o - 1] : input.childNodes[o];
  else if (c.nodeType === 3) {
    if (isZwsNode(c)) node = dir < 0 ? c.previousSibling : c.nextSibling;
    else if (dir < 0 && o === 0) node = c.previousSibling;
    else if (dir > 0 && o === c.nodeValue.length) node = c.nextSibling;
  }
  while (node && isEmptyOrZws(node)) node = dir < 0 ? node.previousSibling : node.nextSibling;
  return node?.nodeType === 1 && node.classList.contains('ctx-pill') ? node : null;
}
function handlePillArrow(dir) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed || !input.contains(sel.anchorNode)) return false;
  const pill = adjacentPill(dir);
  if (pill) {
    if (dir < 0) placeCaretBeforePill(pill);
    else placeCaretAfterPill(pill);
    return true;
  }
  const { startContainer: c, startOffset: o } = sel.getRangeAt(0);
  if (isZwsNode(c)) {
    if (dir < 0 && o === 1 && !adjacentPill(-1)) {
      const r = document.createRange();
      r.setStart(c, 0); r.collapse(true);
      sel.removeAllRanges(); sel.addRange(r);
      return true;
    }
    if (dir > 0 && o === 0 && !adjacentPill(1)) {
      const r = document.createRange();
      r.setStart(c, 1); r.collapse(true);
      sel.removeAllRanges(); sel.addRange(r);
      return true;
    }
  }
  return false;
}
function handleEdgeDelete(dir) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed || !input.contains(sel.anchorNode)) return false;
  const pill = adjacentPill(dir);
  if (pill) { removePillNode(pill); return true; }
  const pos = getSelectionOffsets();
  if (dir < 0 && pos.start === 0) return true;
  if (dir > 0 && pos.end >= getInputValue().length) return true;
  const { startContainer: c, startOffset: o } = sel.getRangeAt(0);
  const nextNonEmpty = (n) => {
    let cur = n;
    while (cur && isEmptyOrZws(cur)) cur = cur.nextSibling;
    return cur;
  };
  let txt = null, delAt = -1;
  if (c.nodeType === 3 && !isZwsNode(c)) {
    if (dir < 0 && o > 0) { txt = c; delAt = o - 1; }
    else if (dir > 0 && o < c.nodeValue.length) { txt = c; delAt = o; }
  } else if (c === input) {
    const cand = dir < 0 ? input.childNodes[o - 1] : input.childNodes[o];
    if (cand?.nodeType === 3 && !isZwsNode(cand) && cand.nodeValue.length > 0) {
      txt = cand;
      delAt = dir < 0 ? cand.nodeValue.length - 1 : 0;
    }
  }
  if (txt && delAt >= 0) {
    const after = nextNonEmpty(txt.nextSibling);
    const beforePill = after?.nodeType === 1 && after.classList.contains('ctx-pill');
    if (beforePill && (txt.nodeValue.length === 1 || txt.nodeValue[delAt] === '\n')) {
      const r = document.createRange();
      if (txt.nodeValue.length === 1) {
        if (isZwsNode(txt.nextSibling)) {
          const z = txt.nextSibling;
          txt.remove();
          r.setStart(z, 0);
        } else {
          txt.nodeValue = ZWS;
          r.setStart(txt, 0);
        }
      } else {
        txt.deleteData(delAt, 1);
        r.setStart(txt, delAt);
      }
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
      cleanEditorDom();
      syncMentionsFromDom();
      autosize(); updateSend(); recall.i = -1; paintSlash(); paintMention(); draftChanged();
      lastCaret = input.selectionEnd;
      return true;
    }
  }
  return false;
}
function wirePillPointer(pill) {
  pill.onpointerdown = (e) => {
    if (e.target.closest('.ctx-x')) return;
    e.preventDefault();
    const rect = pill.getBoundingClientRect();
    if (e.clientX < rect.left + rect.width / 2) placeCaretBeforePill(pill);
    else placeCaretAfterPill(pill);
  };
}
Object.defineProperties(input, {
  value: {
    get: getInputValue,
    set(v) {
      const s = String(v ?? '').replace(/\r\n?/g, '\n');
      input.textContent = '';
      if (s) input.appendChild(document.createTextNode(s));
      cleanSentinel();
      syncMentionsFromDom();
      syncEmpty();
      lastCaret = s.length;
    },
  },
  placeholder: {
    get: () => input.dataset.placeholder || '',
    set: (v) => { input.dataset.placeholder = String(v ?? ''); },
  },
  selectionStart: { get: () => getSelectionOffsets().start },
  selectionEnd: { get: () => getSelectionOffsets().end },
});
input.setSelectionRange = setInputSelection;
function autosize() { cleanEditorDom(); syncEmpty(); }
function updateSend() {
  const has = !!input.value.trim();
  const steer = running && has;
  sendBtn.disabled = !running && !has;
  sendBtn.classList.toggle('steer', steer);
  sendBtn.title = steer ? 'Add to the run (⏎)' : running ? 'Stop (Esc)' : sendBtn.getAttribute('aria-label') === 'Apply edit' ? 'Apply edit (⏎)' : 'Send (⏎)';
  input.placeholder = hold ? 'Paused: type to tell the agent, then Continue' : running ? 'Steer: type to redirect the agent' : elsewhere ? 'This chat is running in another window' : 'Tell it what to do';
}
// ── Approve / Deny for an irreversible action (Settings › Access) ──
// Focus stays in the composer if the user is typing there (a Space or Enter meant
// for a steer message must not approve a payment); otherwise it goes to Deny.
async function askApproval(turn, { action, site }, signal, remote) {
  // A run another agent started says so: its prompt isn't something the user typed.
  const { question, note } = approvalQuestion(action);
  const sub = [site && `on ${site}`, bridge && `asked by ${bridge.by}`, note].filter(Boolean).join(' · ');
  const id = await turn.ask({
    icon: 'hand', title: 'Approve this action?', detail: plainAction(action), question, sub,
    buttons: [{ id: 'deny', label: 'Deny', done: 'Denied' }, { id: 'ok', label: 'Approve', done: 'Approved', primary: true }],
  }, signal, remote);
  return id === 'ok';
}

// sign_in: which login goes into which site. Resolves the login's id, or null.
async function askLogin(turn, logins, { site, inside }, signal) {
  const on = `on ${site}${inside ? `, inside ${inside}` : ''}`, name = (l) => l.username || l.title;
  const froms = [...new Set(logins.map((l) => l.from))], only = froms.length === 1 ? froms[0] : '', mark = only === 'Bitwarden' ? BITWARDEN : only ? ONEPASSWORD : 'key';
  if (logins.length > 1) {
    const labels = logins.map((l, i) => (logins.some((x, j) => j !== i && name(x) === name(l)) ? `${name(l)} (${i + 1})` : name(l)));
    const got = await askCard(turn, [{ question: `Sign in ${on} with which ${only ? `${only} ` : ''}login?${bridge ? ` Asked by ${bridge.by}.` : ''}`, icon: mark, title: only ? `Sign in with ${only}?` : 'Sign in with a saved login?', hint: 'Pick a login, or skip to not sign in.', multi: false, fixed: true, options: logins.map((l, i) => ({ label: labels[i], description: only ? l.title : `${l.title} · ${l.from}` })) }], signal);
    return logins[labels.indexOf(got?.[0]?.picked[0])]?.id || null;
  }
  const [l] = logins;
  const id = await turn.ask({
    icon: mark, title: `Sign in with ${only}?`, detail: l.username ? `${l.username} (${l.title})` : l.title, sub: [on, bridge && `asked by ${bridge.by}`].filter(Boolean).join(' · '),
    buttons: [{ id: 'deny', label: 'Deny', done: 'Denied' }, { id: 'ok', label: 'Sign in', done: 'Approved', primary: true }],
  }, signal, bridge?.nodder);
  return id === 'ok' ? l.id : null;
}

// fill_saved: which card and address go into the page. Resolves { card, address }, each { id } of a choice
// or { values } from the app of the agent that asked, or null for a no.
async function askSaved(turn, wants, choices, { site, inside }, signal, remote) {
  const of = (k) => choices.filter((c) => c.kind === k), some = wants.filter((k) => of(k).length), ask = some.length ? some : wants;
  const names = (k) => { const all = of(k), name = (c) => [c.title, c.detail].filter(Boolean).join(', '); return all.map((c, i) => (all.some((x, j) => j !== i && name(x) === name(c)) ? `${name(c)} (${i + 1})` : name(c))); };
  let given = null;
  const got = await askCard(turn, ask.map((k) => ({
    question: `Fill in ${some.length ? `which ${k}` : `your ${wants.join(' and ')}`} on ${site}${inside ? `, through ${inside}` : ''}?${bridge ? ` Asked by ${bridge.by}.` : ''}`,
    icon: some.length ? ONEPASSWORD : 'credit-card', title: 'Fill in your details?', header: k === 'card' ? 'Card' : 'Address', multi: false, fixed: true,
    hint: some.length ? `Pick one, or skip to fill in nothing.${remote ? ` ${bridge.by} has the ones you saved there.` : ''}` : `Choose in ${bridge?.by}, or skip to fill in nothing.`, options: names(k).map((label) => ({ label })),
  })).slice(0, some.length || 1), signal, remote && ((finish) => remote((ok, fill) => { given = ok ? fill : null; finish(ok ? ask.slice(0, some.length || 1).map(() => ({ picked: ['Chosen there'], other: '' })) : null); })));
  if (given) return Object.fromEntries(wants.filter((k) => given[k]).map((k) => [k, given[k]]));
  return got && some.length ? Object.fromEntries(some.map((k, i) => [k, { id: of(k)[names(k).indexOf(got[i].picked[0])]?.id }])) : null;
}

// sign_in: a password manager that is locked. The user unlocks it in the companion's sheet, the
// one place its password is typed. Resolves whether they did.
async function askUnlock(turn, m, signal) {
  const id = await turn.ask({
    icon: m.icon, title: `Unlock ${m.name}?`, detail: `${m.name} is locked, so its logins can’t be used.`, sub: bridge ? `asked by ${bridge.by}` : '',
    buttons: [{ id: 'deny', label: 'Not now', done: 'Left locked' }, { id: 'ok', label: 'Unlock', done: 'Unlocking', primary: true }],
  }, signal);
  if (id !== 'ok') return false;
  bitwardenNow = null; // what was known may be old
  openCompanion();
  openItem($('#bitwardenRow'));
  $('#bitwardenRow').scrollIntoView({ block: 'center' });
  checkBitwarden();
  // Until it is open, or the user closes the sheet.
  while (!signal.aborted && bitwardenNow?.state !== 'unlocked' && $('#companion').classList.contains('show')) await new Promise((r) => setTimeout(r, 200));
  signal.throwIfAborted();
  const open = bitwardenNow?.state === 'unlocked';
  if (open) closeSheets();
  return open;
}

// ── Steering: messages typed while the agent works ──
// One row per message; they all go in together at the next step.
const queueBox = $('#queued');
const queueList = $('#queueList');
let queueOpen = false;
function paintQueue() {
  const n = steerQueue.length;
  queueBox.hidden = !n;
  if (!n) queueOpen = false;
  queueList.hidden = !queueOpen;
  const count = queueBox.querySelector('.q-count');
  count.setAttribute('aria-expanded', String(queueOpen));
  const said = count.querySelector('span');
  if (n && said.textContent !== `${n} queued`) said.textContent = `${n} queued`;
  paintTray();
  const nowBtn = queueBox.querySelector('.q-now');
  nowBtn.disabled = !n || steerUrgent;
  nowBtn.textContent = steerUrgent ? 'Sending…' : 'Send now';
  queueList.innerHTML = '';
  for (const q of steerQueue) {
    const row = el('li', 'q-item', `<span class="q-text"></span>
      <button type="button" class="q-edit" title="Edit" aria-label="Edit this queued message">${fa('pen')}</button>
      <button type="button" class="q-drop" title="Remove" aria-label="Remove this queued message">${fa('xmark')}</button>`);
    const extras = steerExtras(q);
    row.querySelector('.q-text').textContent = extras ? `${q.text} (+ ${extras})` : q.text;
    row.title = q.text;
    // Once it's on its way it can't be taken back.
    for (const b of row.querySelectorAll('button')) b.disabled = steerUrgent;
    row.querySelector('.q-edit').onclick = () => editQueued(q.id);
    row.querySelector('.q-drop').onclick = () => { dropQueued(q.id); input.focus(); };
    queueList.appendChild(row);
  }
}
// Empties the queue and returns its messages as one ({ text, images, tabs, picked }).
function takeQueue() {
  const all = mergeSteers(steerQueue);
  steerQueue = [];
  paintQueue();
  return all;
}
// A queued message: its text and what was attached in the composer when it was sent.
function queueSteer(text, { images = [], tabs = [], picked = null, parts = null } = {}) {
  steerQueue.push({ id: newId(), text: text.trim(), images, tabs, picked, parts });
  paintQueue();
}
// Queued messages back into the composer, ahead of anything typed there, with
// their images, tabs and picked element.
function giveBack(q, sep = '\n\n') {
  const mine = q.parts || [{ type: 'text', text: q.text }];
  const typed = input.value.trim() ? captureInputParts() : [];
  restoreInputParts(typed.length ? [...mine, { type: 'text', text: sep }, ...typed] : mine);
  if (q.images?.length) { pendingImages = [...q.images, ...pendingImages]; paintThumbs(); }
  autosize(); updateSend();
}
function dropQueued(id) {
  steerQueue = steerQueue.filter((q) => q.id !== id);
  paintQueue();
}
// Back into the composer, ahead of anything already typed there.
function editQueued(id) {
  const q = steerQueue.find((x) => x.id === id);
  if (!q) return;
  dropQueued(id);
  giveBack(q);
  input.focus();
  input.setSelectionRange(q.text.length, q.text.length);
}
// Deliver the queue now: stops the model reply being written, skips remaining
// queued calls in the current batch, or wakes a retry pause.
function steerNow() {
  if (!steerQueue.length) return;
  steerUrgent = true;
  paintQueue();
  if (steerCall && !steerCall.signal.aborted) steerCall.abort();
  steerWake?.();
}
queueBox.querySelector('.q-now').onclick = steerNow;
queueBox.querySelector('.q-count').onclick = () => { queueOpen = !queueOpen; paintQueue(); };

// ── Slash palette: "/" at the start of the composer (slash.js) ──
const slashMenu = $('#slashMenu');
const slashList = slashMenu.querySelector('.slash-list');
const slash = { open: false, items: [], i: 0, q: null };
function closeSlash() {
  if (!slash.open) return;
  Object.assign(slash, { open: false, items: [], i: 0, q: null });
  slashMenu.hidden = true;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
}
function paintSlash() {
  const q = slashQuery(input.value);
  const items = q == null ? [] : matchSlash(q, savedSlash(q));
  if (!items.length) return closeSlash();
  if (!slash.open || q !== slash.q) slash.i = 0;
  Object.assign(slash, { open: true, items, q, i: Math.min(slash.i, items.length - 1) });
  slashList.innerHTML = '';
  items.forEach((c, k) => {
    const o = el('div', 'slash-opt', `${fa(c.icon)}<b>/${c.id}${c.arg ? ` <em>${esc(c.arg)}</em>` : ''}</b><span>${esc(c.desc)}</span>`);
    o.id = 'slash-' + c.id;
    o.setAttribute('role', 'option');
    // Keep focus in the composer, and keep the click from reaching the
    // document's outside-click handlers (it would close /mode's menu at once).
    o.onpointerdown = (e) => e.preventDefault();
    o.onclick = (e) => { e.stopPropagation(); runSlash(c); };
    o.onpointermove = () => { if (slash.i !== k) { slash.i = k; markSlash(); } };
    slashList.appendChild(o);
  });
  slashMenu.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  markSlash();
}
function markSlash() {
  [...slashList.children].forEach((o, k) => o.setAttribute('aria-selected', String(k === slash.i)));
  const cur = slashList.children[slash.i];
  if (cur) { input.setAttribute('aria-activedescendant', cur.id); cur.scrollIntoView({ block: 'nearest' }); }
}
// Commands that take text fill the composer for the rest; the others run now.
function runSlash(c) {
  closeSlash();
  if (c.prompt) { usePrompt(c.prompt); return; }
  if (c.arg) {
    input.value = `/${c.id} `;
    autosize(); updateSend();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    return;
  }
  input.value = '';
  autosize(); updateSend();
  if (c.id === 'new') newChat();
  else if (c.id === 'model') openPicker('main');
  else if (c.id === 'rules') slashCommand('/rules');
  else if (c.id === 'attach') openAttach();
  else if (c.id === 'mode') openModeMenu(true);
  else if (c.id === 'history') $('#historyBtn').click();
  else if (c.id === 'settings') openSettings();
  else if (c.id === 'export') { if (chatId) exportChats([chatId]); else toast('Nothing to export yet'); }
  else if (c.id === 'markdown') { if (chatId) exportMarkdown(chatId); else toast('Nothing to export yet'); }
  else if (c.id === 'explain') explainChat();
  draftChanged();
}
// /explain: where this chat's runs spent their time, what failed, screenshots,
// expert calls and cost, from the log alone (explain.js; no model call). Shown in
// the thread, not sent to the model and not saved: /explain again rebuilds it.
function explainChat() {
  const turn = new Turn();
  const head = el('div', 'notice', `${fa('chart-simple')}<span>Run report · from this chat’s log, no model call</span>`);
  const body = el('div', 'md explain', md(explainLog(chatLog)));
  turn.root.append(head, body);
  follow(true);
  setEmpty();
}
// ── @tab mentions and element picker (D13) ──
const mentionMenu = $('#mentionMenu');
const mentionList = $('#mentionList');
const mention = { open: false, items: [], i: 0, q: null, range: null, seq: 0 };
function closeMention() {
  if (!mention.open) return;
  Object.assign(mention, { open: false, items: [], i: 0, q: null, range: null });
  mentionMenu.hidden = true;
  if (!slash.open) {
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
}
const safeFavIcon = (u) => (typeof u === 'string' && /^(?:https?:|data:image\/|blob:)/i.test(u) ? u : '');
const tabFavCache = new Map();
const tabFavInflight = new Map();
function cacheTabFav(key, href) {
  if (tabFavCache.size >= 200) tabFavCache.delete(tabFavCache.keys().next().value);
  tabFavCache.set(key, href);
}
async function resolveTabFavIcon(tab) {
  if (!tab?.id || !tab.url || NO_PAGE.test(tab.url)) return '';
  if (safeFavIcon(tab.favIconUrl)) return safeFavIcon(tab.favIconUrl);
  const key = `${tab.id}|${tab.url}`;
  if (tabFavCache.has(key)) return tabFavCache.get(key);
  if (tabFavInflight.has(key)) return tabFavInflight.get(key);
  const p = (async () => {
    try {
      const res = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          const links = [...document.querySelectorAll('link[rel*="icon" i][href]')];
          if (!links.length) return '';
          const rank = (l) => {
            const rel = (l.getAttribute('rel') || '').toLowerCase();
            if (rel.includes('mask-icon')) return 9;
            if (rel.includes('apple-touch')) return 4;
            const sz = parseInt((l.getAttribute('sizes') || '').split('x')[0], 10);
            if (sz >= 16 && sz <= 64) return 0;
            if (/\.svg(?:$|[?#])/i.test(l.href)) return 1;
            return 2;
          };
          links.sort((a, b) => rank(a) - rank(b));
          return links[0].href || '';
        },
      });
      const href = safeFavIcon(res?.[0]?.result || '');
      cacheTabFav(key, href);
      return href;
    } catch {
      cacheTabFav(key, '');
      return '';
    } finally {
      tabFavInflight.delete(key);
    }
  })();
  tabFavInflight.set(key, p);
  return p;
}
function favIconCandidates(favIconUrl, pageUrl) {
  const list = [];
  const push = (u) => { if (u && !list.includes(u)) list.push(u); };
  push(safeFavIcon(favIconUrl));
  try {
    const u = new URL(pageUrl || '');
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      push(`${u.origin}/favicon.ico`);
      push(`${u.origin}/favicon.svg`);
      push(`${u.origin}/apple-touch-icon.png`);
      push(`${u.origin}/favicon.png`);
    }
  } catch {}
  return list;
}
// A tab's site icon in place of what `box` holds, once one loads.
function siteIconInto(box, tab) {
  const srcs = favIconCandidates(tab?.favIconUrl || tabFavCache.get(`${tab?.id}|${tab?.url}`), tab?.url);
  const img = new Image();
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  const next = () => { if (srcs.length) img.src = srcs.shift(); };
  img.onerror = next;
  img.onload = () => { if (img.naturalWidth) box.replaceChildren(img); else next(); };
  next();
}
function tabIconNode(tab, cls = 'ctx-ic') {
  const key = tab?.id && tab?.url ? `${tab.id}|${tab.url}` : '';
  const initialFav = safeFavIcon(tab?.favIconUrl) || (key ? tabFavCache.get(key) : '') || '';
  const srcs = favIconCandidates(initialFav, tab?.url);
  const makeFallback = () => el('span', '', fa('app-window', cls)).firstElementChild;
  let currentEl = null;
  const makeImg = (list) => {
    const img = document.createElement('img');
    img.className = 'ctx-fav';
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    let i = 0;
    const next = () => {
      if (++i < list.length) img.src = list[i];
      else {
        const f = makeFallback();
        if (f && img.parentNode) img.replaceWith(f);
        currentEl = f;
      }
    };
    img.onerror = next;
    img.onload = () => { if (!img.naturalWidth) next(); };
    img.src = list[0];
    return img;
  };
  currentEl = srcs.length ? makeImg(srcs) : makeFallback();
  // When the browser omits favIconUrl, read <link rel*="icon"> directly from the live tab.
  if (!initialFav && key && !NO_PAGE.test(tab.url) && !tabFavCache.has(key)) {
    resolveTabFavIcon(tab).then((href) => {
      if (!href) return;
      if (tab && !tab.favIconUrl) tab.favIconUrl = href;
      if (!currentEl?.isConnected) return;
      if (currentEl.tagName !== 'IMG' || currentEl.src !== href) {
        const fresh = makeImg([href, ...srcs.filter((s) => s !== href)]);
        currentEl.replaceWith(fresh);
        currentEl = fresh;
      }
    });
  }
  return currentEl;
}
function pickedChipParts(picked) {
  const kind = (picked.role && picked.role !== picked.tag ? picked.role : picked.tag) || '';
  let name = (picked.name || '').trim();
  if (!name && picked.selector) {
    const sel = picked.selector.trim();
    const prefix = picked.tag && sel.toLowerCase().startsWith(picked.tag.toLowerCase()) ? sel.slice(picked.tag.length) : '';
    name = prefix && /^[.#\[:]/.test(prefix) ? prefix : (sel !== kind ? sel : '');
  }
  if (!name && picked.text) name = picked.text.trim();
  return { kind: kind || 'element', name: name.slice(0, 60) };
}
function removePillNode(pill) {
  const parent = pill.parentNode;
  if (!parent) return;
  const idx = [...parent.childNodes].indexOf(pill);
  const off = domPosToOffset(parent, idx);
  pill.remove();
  syncMentionsFromDom();
  autosize(); updateSend(); draftChanged();
  input.focus();
  setInputSelection(off, off);
}
function makeTabPill(t) {
  let host = '';
  try { host = new URL(t.url || '').hostname.replace(/^www\./, ''); } catch {}
  const label = (t.title || host || t.url || `Tab ${t.id}`).replace(/\s+/g, ' ').trim();
  const pill = el('span', 'ctx-pill tab-ref');
  pill.contentEditable = 'false';
  pill.dataset.kind = 'tab';
  pill.dataset.tabId = String(t.id);
  pill.dataset.text = label.slice(0, 36);
  pill.title = [t.title || 'Tab', t.url].filter(Boolean).join(' — ');
  const name = el('span', 'ctx-name');
  name.textContent = label;
  const rm = el('span', 'ctx-x', fa('xmark'));
  rm.setAttribute('role', 'button');
  rm.setAttribute('aria-label', `Remove tab reference ${label}`);
  rm.title = 'Remove';
  rm.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); };
  rm.onclick = (e) => { e.preventDefault(); e.stopPropagation(); removePillNode(pill); };
  pill.append(tabIconNode(t), name, rm);
  wirePillPointer(pill);
  pillData.set(pill, { type: 'tab', tab: t });
  return pill;
}
function makeElPill(picked) {
  const { kind, name: label } = pickedChipParts(picked);
  const pill = el('span', 'ctx-pill picked-el', `${fa('crosshairs', 'ctx-ic')}<span class="ctx-kind"></span>`);
  pill.contentEditable = 'false';
  pill.dataset.kind = 'el';
  pill.dataset.text = [kind, label ? `“${label.slice(0, 26)}”` : ''].filter(Boolean).join(' ') || 'element';
  pill.querySelector('.ctx-kind').textContent = kind;
  if (label) {
    const name = el('span', 'ctx-name');
    name.textContent = label;
    pill.appendChild(name);
  }
  const rm = el('span', 'ctx-x', fa('xmark'));
  rm.setAttribute('role', 'button');
  rm.setAttribute('aria-label', `Remove picked element ${[kind, label].filter(Boolean).join(' ')}`);
  rm.title = 'Remove';
  rm.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); };
  rm.onclick = (e) => { e.preventDefault(); e.stopPropagation(); removePillNode(pill); };
  pill.title = `${picked.selector || [kind, label].filter(Boolean).join(' ')}${picked.text ? ` — ${picked.text.slice(0, 120)}` : ''}`;
  pill.appendChild(rm);
  wirePillPointer(pill);
  pillData.set(pill, { type: 'el', picked });
  return pill;
}
function placeCaretBeforePill(pill) {
  normalizePillAnchors();
  input.focus();
  const sel = window.getSelection();
  if (!sel || !pill.parentNode) return;
  const r = document.createRange();
  const prev = pill.previousSibling;
  if (isZwsNode(prev)) r.setStart(prev, 0);
  else if (prev?.nodeType === 3) r.setStart(prev, prev.nodeValue.length);
  else r.setStartBefore(pill);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
  lastCaret = input.selectionEnd;
}
function placeCaretAfterPill(pill, { skipSpace = false } = {}) {
  normalizePillAnchors();
  input.focus();
  const sel = window.getSelection();
  if (!sel || !pill.parentNode) return;
  const r = document.createRange();
  const next = pill.nextSibling;
  if (isZwsNode(next)) r.setStart(next, 1);
  else if (next?.nodeType === 3) r.setStart(next, skipSpace && /^\s/.test(next.nodeValue || '') ? 1 : 0);
  else r.setStartAfter(pill);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
  lastCaret = input.selectionEnd;
}
function insertInlinePill(pill, { range = null, focus = true } = {}) {
  const r = document.createRange();
  let needLeadSpace = false;
  if (range) {
    const s = offsetToDomPos(range.start);
    const e = offsetToDomPos(range.end);
    r.setStart(s.node, s.offset);
    r.setEnd(e.node, e.offset);
    r.deleteContents();
  } else {
    const val = getInputValue();
    const sel = window.getSelection();
    const active = document.activeElement === input && sel?.rangeCount && input.contains(sel.anchorNode);
    let at;
    if (active) {
      const sr = sel.getRangeAt(0);
      sr.deleteContents();
      at = domPosToOffset(sr.startContainer, sr.startOffset);
    } else {
      at = lastCaret != null && lastCaret <= val.length ? lastCaret : val.length;
    }
    const curVal = getInputValue();
    needLeadSpace = at > 0 && !/\s/.test(curVal[at - 1]);
    const p = offsetToDomPos(at);
    r.setStart(p.node, p.offset);
    r.collapse(true);
  }
  if (needLeadSpace) {
    const lead = document.createTextNode(' ');
    r.insertNode(lead);
    r.setStartAfter(lead);
    r.collapse(true);
  }
  r.insertNode(pill);
  const next = pill.nextSibling;
  if (!(next?.nodeType === 3 && /^\s/.test(next.nodeValue || ''))) {
    pill.after(document.createTextNode(' '));
  }
  cleanEditorDom();
  syncMentionsFromDom();
  autosize(); updateSend(); draftChanged();
  if (focus) placeCaretAfterPill(pill, { skipSpace: true });
}
function paintMentions({ focus = false } = {}) {
  const wantTabs = [...pendingTabs];
  const wantPicked = pickedElement;
  for (const node of [...input.querySelectorAll('.ctx-pill.tab-ref')]) {
    if (!wantTabs.some((t) => String(t.id) === node.dataset.tabId)) node.remove();
  }
  const existingEl = input.querySelector('.ctx-pill.picked-el');
  if (!wantPicked) {
    existingEl?.remove();
  } else if (existingEl) {
    if (pillData.get(existingEl)?.picked !== wantPicked) {
      const next = makeElPill(wantPicked);
      existingEl.replaceWith(next);
      if (focus) placeCaretAfterPill(next, { skipSpace: true });
    } else if (focus) {
      placeCaretAfterPill(existingEl, { skipSpace: true });
    }
  } else {
    insertInlinePill(makeElPill(wantPicked), { focus });
  }
  for (const t of wantTabs) {
    if (!input.querySelector(`.ctx-pill.tab-ref[data-tab-id="${CSS.escape(String(t.id))}"]`)) {
      insertInlinePill(makeTabPill(t), { focus });
    }
  }
  syncMentionsFromDom();
  autosize();
  updateSend();
}
function markMention() {
  [...mentionList.children].forEach((o, k) => {
    const on = k === mention.i;
    o.classList.toggle('on', on);
    o.setAttribute('aria-selected', on);
  });
  const cur = mentionList.children[mention.i];
  if (cur) { input.setAttribute('aria-activedescendant', cur.id); cur.scrollIntoView({ block: 'nearest' }); }
}
function pickMention(t) {
  const range = mention.range;
  closeMention();
  if (!t) return;
  const tab = { id: t.id, title: t.title || 'Untitled', url: t.url || '', favIconUrl: safeFavIcon(t.favIconUrl) };
  if (!pendingTabs.some((x) => x.id === tab.id)) {
    const existing = [...input.querySelectorAll('.ctx-pill.tab-ref')];
    while (existing.length >= 8) existing.shift().remove();
    insertInlinePill(makeTabPill(tab), { range, focus: true });
  } else {
    input.focus();
  }
}
async function paintMention() {
  if (slash.open) return closeMention();
  const hit = parseMentionQuery(input.value, input.selectionStart);
  if (!hit) return closeMention();
  const seq = ++mention.seq;
  let tabs = [];
  try {
    tabs = await chrome.tabs.query(agent.windowId != null ? { windowId: agent.windowId } : {});
  } catch { tabs = []; }
  if (seq !== mention.seq) return;
  const q = hit.query.toLowerCase();
  const items = tabs
    .filter((t) => t?.id != null && !pendingTabs.some((x) => x.id === t.id))
    .filter((t) => !q || (t.title || '').toLowerCase().includes(q) || (t.url || '').toLowerCase().includes(q))
    .slice(0, 10);
  if (!items.length) return closeMention();
  if (!mention.open || hit.query !== mention.q) mention.i = 0;
  Object.assign(mention, { open: true, items, q: hit.query, range: hit, i: Math.min(mention.i, items.length - 1) });
  mentionList.innerHTML = '';
  items.forEach((t, k) => {
    let host = '';
    try { host = new URL(t.url || '').hostname.replace(/^www\./, ''); } catch {}
    const o = el('div', 'slash-opt', `<b>${esc((t.title || 'Untitled').slice(0, 44))}</b><span>${esc(host || t.url || '')}</span>`);
    o.prepend(tabIconNode(t, ''));
    o.id = `mention-opt-${k}`;
    o.setAttribute('role', 'option');
    o.onpointerdown = (e) => { e.preventDefault(); pickMention(t); };
    o.onpointerenter = () => { mention.i = k; markMention(); };
    mentionList.appendChild(o);
  });
  mentionMenu.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  markMention();
}

// ── Voice input (D13) ──
// The browser's own speech recognition (Chrome's sends the audio to Google to
// turn it into text). Where there is none (Firefox) the button stays hidden.
// Everything heard goes straight into the composer at the caret, including the
// phrase still being heard: that part is rewritten in place as the browser
// revises it, so pressing send mid-sentence sends what's shown. The first time,
// a side panel can't ask for the microphone, so mic.html opens in a tab to ask once.
const Speech = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
const micBtn = $('#micBtn');
let voice = null;
// The not-yet-final words in the composer: { start, end, text } offsets.
let voiceDraft = null;
// How it looks, drawn with CSS highlights so the composer's DOM stays plain
// text: words still being revised are grey (voice-draft), and each new word
// blurs in through five steps (voice-in-1…5) before settling.
const voiceHl = globalThis.Highlight && globalThis.CSS?.highlights
  ? { draft: new Highlight(), tiers: [1, 2, 3, 4, 5].map(() => new Highlight()) }
  : null;
if (voiceHl) {
  CSS.highlights.set('voice-draft', voiceHl.draft);
  voiceHl.tiers.forEach((h, i) => { h.priority = 1; CSS.highlights.set(`voice-in-${i + 1}`, h); });
}
const VOICE_FADE_MS = 380;
const voiceFades = [];
let voiceFadeRaf = 0;
function voiceRange(a, b) {
  const s = offsetToDomPos(a), e = offsetToDomPos(b), r = document.createRange();
  try { r.setStart(s.node, s.offset); r.setEnd(e.node, e.offset); } catch { return null; }
  return r;
}
function stepVoiceFade(now) {
  voiceFadeRaf = 0;
  for (const h of voiceHl.tiers) h.clear();
  for (let i = voiceFades.length - 1; i >= 0; i--) {
    const f = voiceFades[i], k = (now - f.t0) / VOICE_FADE_MS;
    if (k >= 1 || f.r.collapsed) { voiceFades.splice(i, 1); continue; }
    voiceHl.tiers[Math.max(0, Math.floor(k * 5))].add(f.r);
  }
  if (voiceFades.length) voiceFadeRaf = requestAnimationFrame(stepVoiceFade);
}
function paintVoice(fadeFrom = 0, fadeTo = 0) {
  if (!voiceHl) return;
  voiceHl.draft.clear();
  const d = voiceDraft && voiceRange(voiceDraft.start, voiceDraft.end);
  if (d) voiceHl.draft.add(d);
  if (fadeTo <= fadeFrom || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = voiceRange(fadeFrom, fadeTo);
  if (!r) return;
  voiceFades.push({ r, t0: performance.now() });
  voiceHl.tiers[0].add(r);
  if (!voiceFadeRaf) voiceFadeRaf = requestAnimationFrame(stepVoiceFade);
}
function stopVoice() { try { voice?.stop(); } catch {} }
// Sending: stop at once and drop anything still to come, so the last phrase's
// final result doesn't land again in the emptied composer.
function dropVoice() {
  const rec = voice;
  if (!rec) return;
  voice = null;
  voiceDraft = null;
  paintVoice();
  try { rec.abort(); } catch {}
}
function startVoice() {
  const rec = new Speech();
  rec.lang = navigator.language || 'en-US';
  rec.interimResults = true;
  rec.continuous = true;
  voiceDraft = null;
  rec.onresult = (e) => {
    if (voice !== rec) return;
    let done = '', heard = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i], said = (r[0]?.transcript || '').trim();
      if (!said) continue;
      if (r.isFinal) done += (done ? ' ' : '') + said;
      else heard += (heard ? ' ' : '') + said;
    }
    // The words shown last time get replaced, unless they were edited by hand.
    const d = voiceDraft;
    voiceDraft = null;
    const keep = d && getInputValue().slice(d.start, d.end) === d.text;
    if (!done && !heard && !keep) return;
    input.focus();
    if (keep) setInputSelection(d.start, d.end);
    const text = [done, heard].filter(Boolean).join(' ');
    if (text) {
      const before = getInputValue().slice(0, getSelectionOffsets().start);
      insertPlainText((before && !/\s$/.test(before) ? ' ' : '') + text);
    } else {
      window.getSelection()?.deleteFromDocument();
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const end = getSelectionOffsets().start;
    if (heard) voiceDraft = { start: end - heard.length, end, text: heard };
    // Only words that weren't there before blur in: what matches the old draft
    // up to its last whole word stays put.
    const old = keep ? d.text : '';
    let same = 0;
    while (same < old.length && same < text.length && old[same] === text[same]) same++;
    if (same < old.length || same < text.length) same = text.lastIndexOf(' ', same) + 1;
    paintVoice(end - text.length + same, end);
  };
  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      chrome.tabs.create({ url: chrome.runtime.getURL('src/panel/mic.html') }).catch(() => {});
      toast('Allow the microphone in the tab that opened, then press the mic again', 4200);
    } else if (e.error === 'network') toast('Voice input needs a connection: the browser’s speech service couldn’t be reached', 3600);
    else if (e.error !== 'no-speech' && e.error !== 'aborted') toast(`Voice input stopped (${e.error})`, 2600);
  };
  rec.onend = () => {
    if (voice && voice !== rec) return; // a newer one is listening
    if (voice === rec) { voice = null; voiceDraft = null; paintVoice(); }
    micBtn.classList.remove('listening');
    micBtn.setAttribute('aria-pressed', 'false');
  };
  voice = rec;
  try { rec.start(); } catch { voice = null; return; }
  micBtn.classList.add('listening');
  micBtn.setAttribute('aria-pressed', 'true');
  announce('Listening');
}
if (Speech && micBtn) {
  micBtn.hidden = false;
  micBtn.onclick = () => (voice ? stopVoice() : startVoice());
}

const pickElBtn = $('#pickElBtn');
if (pickElBtn) {
  pickElBtn.onclick = async () => {
    const tab = await currentTabInfo();
    if (pickingElement) {
      pickingElement = false;
      pickElBtn.classList.remove('picking');
      pickElBtn.setAttribute('aria-pressed', 'false');
      if (tab?.id != null) cancelPickOnTab(tab.id);
      return;
    }
    if (!tab?.id || !tab.url || NO_PAGE.test(tab.url)) {
      toast('Open a web page first to pick an element', 2600);
      return;
    }
    pickingElement = true;
    pickElBtn.classList.add('picking');
    pickElBtn.setAttribute('aria-pressed', 'true');
    toast('Click an element on the page (Esc to cancel)', 2800);
    try {
          if (picked) {
        pickedElement = picked;
        paintMentions({ focus: true });
        announce(`Picked ${picked.role || picked.tag} ${picked.name || ''}`);
      }
    } catch {
      toast('Couldn’t attach element picker on this page', 2600);
    } finally {
      pickingElement = false;
      pickElBtn.classList.remove('picking');
      pickElBtn.setAttribute('aria-pressed', 'false');
    }
  };
}

input.addEventListener('beforeinput', (e) => {
  if (/^format/i.test(e.inputType || '')) e.preventDefault();
});
input.addEventListener('blur', () => {
  const sel = window.getSelection();
  if (sel?.rangeCount && input.contains(sel.anchorNode)) lastCaret = input.selectionEnd;
  closeSlash(); closeMention();
});
input.addEventListener('input', () => {
  cleanEditorDom();
  syncMentionsFromDom();
  autosize(); updateSend(); recall.i = -1; paintSlash(); paintMention(); warmUp(); draftChanged();
  lastCaret = input.selectionEnd;
});
input.addEventListener('keyup', () => { lastCaret = input.selectionEnd; });
input.addEventListener('mouseup', () => { lastCaret = input.selectionEnd; });
input.addEventListener('focus', () => warmUp());

// ↑ / ↓ in an empty composer (or at its first / last line) steps through earlier prompts.
const recall = { list: [], i: -1, draft: '' };
chrome.storage.local.get('prompts').then(({ prompts }) => { if (Array.isArray(prompts)) recall.list = prompts; });
function remember(text) {
  recall.list = [text, ...recall.list.filter((p) => p !== text)].slice(0, 50);
  recall.i = -1;
  if (!isPrivateWindow) putShared('prompts', recall.list);
}
function stepRecall(dir) {
  const next = recall.i + dir;
  if (next < -1 || next >= recall.list.length) return false;
  if (recall.i === -1) recall.draft = input.value;
  recall.i = next;
  input.value = next === -1 ? recall.draft : recall.list[next];
  autosize(); updateSend();
  const end = input.value.length;
  input.setSelectionRange(end, end);
  return true;
}
input.addEventListener('keydown', (e) => {
  if (slash.open && !e.isComposing) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      slash.i = wrapIndex(slash.i, slash.items.length, e.key === 'ArrowDown' ? 1 : -1);
      markSlash();
      return;
    }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); runSlash(slash.items[slash.i]); return; }
    // Esc closes the menu, not the run.
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSlash(); return; }
  }
  if (mention.open && !e.isComposing) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      mention.i = wrapIndex(mention.i, mention.items.length, e.key === 'ArrowDown' ? 1 : -1);
      markMention();
      return;
    }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); pickMention(mention.items[mention.i]); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMention(); return; }
  }
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && !e.isComposing) {
    const v = input.value, at = input.selectionStart, to = input.selectionEnd;
    const edge = at === to && (e.key === 'ArrowUp' ? !v.slice(0, at).includes('\n') : !v.slice(at).includes('\n'));
    if ((!v || recall.i !== -1 || (e.key === 'ArrowUp' && at === 0)) && edge && stepRecall(e.key === 'ArrowUp' ? 1 : -1)) { e.preventDefault(); return; }
  }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && !e.isComposing) {
    if (handlePillArrow(e.key === 'ArrowLeft' ? -1 : 1)) { e.preventDefault(); return; }
  }
  if ((e.key === 'Backspace' || e.key === 'Delete') && !e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing) {
    if (handleEdgeDelete(e.key === 'Backspace' ? -1 : 1)) { e.preventDefault(); return; }
  }
  // Tab moves through a saved prompt's {slots} while it has any left.
  if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && promptFill.on && selectSlot(input.selectionEnd)) { e.preventDefault(); return; }
  if (e.key === 'Enter' && e.shiftKey && !e.isComposing) {
    e.preventDefault();
    insertPlainText('\n');
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    submit();
  }
});
function submit() {
  const v = input.value;
  // Enter on an empty composer with a message queued: deliver it now.
  if (!v.trim()) { if (running) steerNow(); return; }
  closeSlash();
  closeMention();
  // A command typed out in full and sent with the menu closed still runs.
  // ("/pin " with the space is already filled in: rules.js answers it.)
  const c = exactSlash(v, savedSlash(''));
  if (c && (!c.arg || v === v.trimEnd())) { runSlash(c); return; }
  const named = parseRun(v);
  if (named) { runPrompt(named); return; }
  if (slashCommand(v)) { input.value = ''; autosize(); updateSend(); draftChanged(); return; }
  // A saved prompt's {slots} left as they were: point at the first, once (D3).
  if (slotsWarn(v)) return;
  // Whatever was being said is already in v: stop listening for more.
  dropVoice();
  if (running || starting) {
    // A message sent while the run works takes its attachments with it.
    queueSteer(v, { images: pendingImages, tabs: pendingTabs, picked: pickedElement, parts: captureInputParts() });
    pendingImages = []; paintThumbs();
    pendingTabs = []; pickedElement = null; paintMentions();
    input.value = ''; autosize(); updateSend(); draftChanged();
    return;
  }
  const images = pendingImages, tabs = pendingTabs, picked = pickedElement, cut = editing;
  pendingImages = []; paintThumbs();
  pendingTabs = []; pickedElement = null; paintMentions();
  const aside = endEdit();
  draftParts.delete(chatId || '');
  input.value = '';
  // An edit sent: what was in the composer before it comes back.
  if (aside) restoreAside(aside);
  autosize(); updateSend(); draftChanged();
  send(v, { images, cut, tabs, picked });
}
sendBtn.onclick = () => (running && !input.value.trim() ? stop() : submit());
$('#takeOver').onclick = () => takeOver('panel');
$('#askStop').onclick = () => stop();
document.querySelectorAll('.sugg').forEach((b) => {
  b.onclick = () => {
    if (b.getAttribute('aria-disabled') === 'true') { toast('Open a web page first: TuffAgent can’t work on this one', 3000); return; }
    send(b.dataset.prompt);
  };
});
// "Updated to vX. What's new" after an update (background.js stores whatsNew), until dismissed.
async function showWhatsNew() {
  const { whatsNew } = await chrome.storage.local.get('whatsNew').catch(() => ({}));
  if (!whatsNew?.to) return;
  const box = $('#whatsNew');
  $('#wnVer').textContent = 'v' + whatsNew.to;
  const home = chrome.runtime.getManifest().homepage_url || 'https://github.com/beckettclarke/TuffAgent';
  $('#wnLink').href = `${home.replace(/\/$/, '')}/blob/live/CHANGELOG.md`;
  box.hidden = false;
  const done = () => { box.hidden = true; chrome.storage.local.remove('whatsNew').catch(() => {}); };
  $('#wnClose').onclick = () => { done(); input.focus(); };
  $('#wnLink').addEventListener('click', done);
}
// The companion's banner on the empty chat (companion.js adAfterLaunch). Pressing or closing it is
// the answer: it isn't there the next time. An update note goes first, and it waits its turn.
async function showCompanionAd() {
  if (!COMPANION || isPrivateWindow || !anyConnected()) return;
  const { companionAd, companion, whatsNew } = await chrome.storage.local.get(['companionAd', 'companion', 'whatsNew']).catch(() => ({}));
  const { ad, show } = adAfterLaunch(companionAd, !!companion);
  const keep = (v) => chrome.storage.local.set({ companionAd: v }).catch(() => {});
  if (JSON.stringify(ad) !== JSON.stringify(companionAd)) keep(ad);
  if (!show || whatsNew?.to) return;
  $('#compAd').hidden = false;
  $('#compAdGo').onclick = () => { keep({ done: true }); openCompanion(); };
  $('#compAdClose').onclick = () => { keep({ done: true }); $('#compAd').hidden = true; input.focus(); };
}
// Browser pages, a new tab and the extension stores can't be read or acted on, so
// suggestions adapt to the active site (G7) and grey out page-bound items there.
const NO_PAGE = /^(chrome|edge|brave|opera|vivaldi|about|chrome-extension|moz-extension|view-source|devtools|resource|chrome-search):|^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com|microsoftedge\.microsoft\.com\/addons|addons\.mozilla\.org)(\/|$)/i;
// The tab the panel is on, for a prompt's {{url}}, {{title}} and {{site}}.
let pageNow = { url: '', title: '' };
function paintSuggestions(url = paintSuggestions.url) {
  if (url === undefined) return;
  paintSuggestions.url = url;
  const blocked = !url || NO_PAGE.test(url);
  const mine = blocked ? [] : promptsForUrl(savedPrompts, url).map((p) => ({ label: `/${p.name}`, prompt: p.text, icon: 'bookmark', saved: p }));
  const list = [...mine, ...suggestionsForUrl(blocked ? '' : url)].slice(0, 4);
  const sig = `${blocked ? '1' : '0'}|${list.map((s) => s.label + (s.saved ? s.prompt : '')).join('|')}`;
  if (paintSuggestions.sig === sig) return;
  paintSuggestions.sig = sig;
  const box = $('#empty .suggestions');
  if (!box) return;
  box.innerHTML = '';
  list.forEach((s) => {
    const off = blocked && !!s.needsPage;
    const b = el('button', `sugg${off ? ' off' : ''}`,
      `<span class="go">${fa(s.icon)}</span><span class="st">${esc(s.label)}</span>`);
    b.dataset.prompt = s.prompt;
    b.setAttribute('aria-disabled', String(off));
    b.title = off ? 'Open a web page first: TuffAgent can’t work on this one' : s.saved ? s.prompt.slice(0, 300) : '';
    b.onclick = () => {
      if (b.getAttribute('aria-disabled') === 'true') { toast('Open a web page first: TuffAgent can’t work on this one', 3000); return; }
      if (s.saved) { runPrompt({ name: s.saved.name, args: '' }); return; }
      send(b.dataset.prompt);
    };
    box.appendChild(b);
  });
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const lb = document.querySelector('.lightbox');
    closePop();
    if (lb) lb.remove();
    else if (document.querySelector('.sheet.show')) closeSheets();
    // A draft in the composer goes first: Esc while typing a steer message
    // clears it, and stops the run only once the composer is empty.
    else if (running && input.value.trim() && !docked.length) { input.value = ''; autosize(); updateSend(); closeSlash(); recall.i = -1; draftChanged(); }
    // Esc while editing a message gives up the edit.
    else if (editing) $('#editCancel').click();
    else if (running) stop();
  }
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); newChat(); }
});

// "Stop the current run?" in the panel, before something that would end it (New
// chat, opening another chat). Resolves true to stop. Keep running has focus, so
// a stray Enter doesn't end the run; Esc and a click outside keep it running too.
function confirmStop() {
  if (!running) return Promise.resolve(true);
  document.querySelector('.stop-ask')?.remove();
  return new Promise((resolve) => {
    const from = document.activeElement;
    const box = el('div', 'stop-ask', `<div class="sa-card" role="alertdialog" aria-modal="true" aria-labelledby="saTitle" aria-describedby="saBody">
      <b id="saTitle">Stop the current run?</b><small id="saBody">The agent is still working. It stops where it is; what it did so far stays in this chat.</small>
      <div class="sa-acts"><button type="button" class="btn ghost sm sa-keep">Keep running</button><button type="button" class="btn sm sa-stop">Stop</button></div></div>`);
    const done = (ok) => {
      box.remove();
      if (!ok && from?.isConnected) from.focus?.();
      resolve(ok);
    };
    box.querySelector('.sa-keep').onclick = () => done(false);
    box.querySelector('.sa-stop').onclick = () => done(true);
    box.onclick = (e) => { if (e.target === box) done(false); };
    box.onkeydown = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
      // Two buttons: Tab stays between them.
      if (e.key === 'Tab') { e.preventDefault(); const b = [...box.querySelectorAll('button')]; b[(b.indexOf(document.activeElement) + 1) % b.length].focus(); }
    };
    document.body.appendChild(box);
    box.querySelector('.sa-keep').focus();
    announce('Stop the current run?');
  });
}

// ask: false when the caller has already decided (deleting the chat being run).
async function newChat({ ask = true } = {}) {
  if (ask && running && !(await confirmStop())) return;
  await halt();
  loadChat(null);
  checkElsewhere();
  if (!isPrivateWindow) chrome.storage.local.set({ currentChat: null });
  waitDock?.close();
  thread.innerHTML = '';
  paintTotals();
  setEmpty();
  const em = $('#empty');
  em.style.animation = 'none'; void em.offsetWidth; em.style.animation = '';
  em.querySelectorAll('.sugg').forEach((s) => { s.style.animation = 'none'; void s.offsetWidth; s.style.animation = ''; });
  input.focus();
}
$('#newBtn').onclick = newChat;

// ── Permission, tab access mode (Whole Browser / Active Tab / This Tab) & current tab chip ──
// S.mode keeps its stored values: 'full', 'monitor', and 'tab' (This Tab).
let activeTabId = null;

// Permission: S.confirm's stored values, by the names the menu and Settings show.
// short: on the button in Settings. about: under the name in that button's menu.
const PERMISSIONS = {
  off: { icon: 'bolt', name: 'Full Access', about: 'Never asks, even before paying, sending or deleting.' },
  risky: { icon: 'hand', name: 'Ask before risky actions', short: 'Ask if risky', about: 'Asks before paying, sending, posting or deleting.' },
  all: { icon: 'shield-check', name: 'Always ask', about: 'Also asks before submitting, saving, booking and downloads.' },
};
const MODES = {
  full: { icon: 'browsers', name: 'Whole Browser', about: 'Works in any tab, and opens its own.' },
  monitor: { icon: 'display-arrow-down', name: 'Active Tab', about: 'Brings you to each tab it works in.' },
  tab: { icon: 'lock', name: 'This Tab', about: 'Keeps to a single tab, even while you look at another.' },
};

const SUGGESTIONS = {
  full: {
    sub: 'Reads pages, clicks, types, works your tabs and bookmarks, runs JavaScript.',
    items: [
      ['Summarize this page', 'Summarize this page in a few bullet points.', 'file-lines'],
      ['Open the top 3 Hacker News stories', 'Open the top 3 stories on Hacker News in new background tabs and tell me what each is about.', 'newspaper'],
      ['Group my tabs by topic', 'Look at all my open tabs and group them by topic with short, clear names.', 'object-group'],
      ['Bookmark something interesting here', "Find links on this page I haven't visited before and bookmark the most interesting one into a folder called TuffAgent.", 'bookmark'],
    ],
  },
  monitor: {
    sub: 'Works across your tabs and brings you along, so you always see the tab it is working in.',
    items: [
      ['Summarize this page', 'Summarize this page in a few bullet points.', 'file-lines'],
      ['Open the top 3 Hacker News stories', 'Open the top 3 stories on Hacker News in new background tabs and tell me what each is about.', 'newspaper'],
      ['Group my tabs by topic', 'Look at all my open tabs and group them by topic with short, clear names.', 'object-group'],
      ['Bookmark something interesting here', "Find links on this page I haven't visited before and bookmark the most interesting one into a folder called TuffAgent.", 'bookmark'],
    ],
  },
  tab: {
    sub: 'Locked to one tab — keeps working in the background while you use other tabs.',
    items: [
      ['Summarize this page', 'Summarize this page in a few bullet points.', 'file-lines'],
      ['Extract key data into a table', 'Extract the main items, numbers, or facts on this page into a clean markdown table.', 'table'],
      ['List key takeaways & action items', 'List the main takeaways and any action items from this page.', 'list-check'],
      ['Map out sections & useful links', 'List the main sections and most useful links on this page.', 'compass'],
    ],
  },
};

function paintMode() {
  const locked = isSingleTab();
  const inBg = locked && activeTabId != null && activeTabId !== agent.lockedTabId;
  const mode = MODES[S.mode] ? S.mode : 'full';
  const m = MODES[mode];
  const btn = $('#modeBtn');
  btn.classList.toggle('locked', locked);
  btn.classList.toggle('monitor', mode === 'monitor');
  btn.querySelector('.mode-ic').outerHTML = fa(m.icon, 'mode-ic');
  const perm = confirmChoice();
  btn.title = `Permission: ${PERMISSIONS[perm].name}\nTab access: ${m.name}`;
  btn.setAttribute('aria-label', `Permission: ${PERMISSIONS[perm].name}. Tab access: ${m.name}`);
  document.querySelectorAll('#modeMenu .mode-opt, #accMenu .mode-opt').forEach((o) => o.setAttribute('aria-checked', String(o.dataset.mode ? o.dataset.mode === mode : o.dataset.perm === perm)));
  $('#setConfirm').value = perm;
  paintAccess(mode, perm);
  const chip = $('#tabChip');
  chip.classList.toggle('locked', locked);
  chip.classList.toggle('bg', inBg);
  $('#tabBg').hidden = !inBg;
  $('#pinBtn').hidden = !inBg || running;
  const set = $('#setMode');
  if (set) set.value = mode;
  const copy = SUGGESTIONS[mode];
  const sub = $('#empty .sub');
  if (sub && sub.textContent !== copy.sub) {
    sub.textContent = copy.sub;
    document.querySelectorAll('#empty .sugg').forEach((b, i) => {
      const it = copy.items[i];
      if (!it) return;
      b.dataset.prompt = it[1];
      b.querySelector('.st').textContent = it[0];
      b.querySelector('.go').innerHTML = fa(it[2]);
    });
    paintSuggestions();
  }
  fitModelName();
}

// Counts from the agent's next action, also mid-run.
function setPermission(v) {
  S.confirm = confirmMode(v);
  if (running) agent.confirm = confirmChoice();
  save();
  // Synced at once: the other browsers shouldn't keep a looser permission until this panel opens again.
  if (syncTimer) { clearTimeout(syncTimer); pushSettings(); }
  paintMode();
}

async function setMode(mode, { tabId, silent = false } = {}) {
  if (mode === 'tab') {
    let target = tabId ?? (running ? agent.tabId : activeTabId ?? agent.tabId);
    if (target == null) {
      const [active] = await chrome.tabs.query({ active: true, windowId: agent.windowId ?? undefined }).catch(() => []);
      target = active?.id ?? null;
    }
    if (target == null) { if (!silent) toast('No tab to lock'); return; }
    await setLockedTab(target);
    agent.follow = false;
    S.mode = 'tab';
    save();
    paintMode();
    refreshTab();
    if (!silent) toast('Locked to this tab');
    return;
  }
  mode = mode === 'monitor' ? 'monitor' : 'full';
  await setLockedTab(null);
  if (!running && activeTabId != null) agent.tabId = activeTabId;
  agent.follow = mode === 'monitor';
  // Starting to monitor mid-run: show the tab the agent is in on its next step.
  agent.shown = null;
  S.mode = mode;
  save();
  paintMode();
  refreshTab();
  if (!silent) toast(mode === 'monitor' ? 'You\'ll follow the agent from tab to tab' : 'Working across all tabs');
}

async function pinActiveTab() {
  if (running || S.mode !== 'tab' || activeTabId == null || activeTabId === agent.lockedTabId) return;
  await setLockedTab(activeTabId);
  paintMode();
  refreshTab();
  toast('Locked to active tab');
}

// Permission and tab access: a small menu above the composer.
const modeMenu = $('#modeMenu');
const modeRows = (key, of, about = false) => Object.entries(of).map(([id, m]) =>
  `<button type="button" class="mode-opt" role="menuitemradio" aria-checked="false" data-${key}="${id}">${fa(m.icon)}<span><b>${esc(m.name)}</b>${about ? `<small>${esc(m.about)}</small>` : ''}</span>${fa('check', 'ck')}</button>`).join('');
modeMenu.innerHTML = [['perm', 'Permission', PERMISSIONS], ['mode', 'Tab Access', MODES]].map(([key, title, of]) =>
  `<div role="group" aria-labelledby="menuH-${key}"><div class="mode-head" id="menuH-${key}">${title}</div>${modeRows(key, of)}</div>`).join('');
const modeOpts = () => [...modeMenu.querySelectorAll('.mode-opt')];
function openModeMenu(open = modeMenu.hidden) {
  if (open) paintMode();
  modeMenu.hidden = !open;
  $('#modeBtn').setAttribute('aria-expanded', String(open));
  if (open) (modeOpts().find((o) => o.getAttribute('aria-checked') === 'true') || modeOpts()[0]).focus();
}
$('#modeBtn').onclick = (e) => { e.stopPropagation(); openModeMenu(); };
async function pickMode(o) {
  if (o.dataset.perm) { if (o.dataset.perm !== confirmChoice()) setPermission(o.dataset.perm); }
  else if (o.dataset.mode !== S.mode) await setMode(o.dataset.mode);
}
modeMenu.onclick = async (e) => {
  const o = e.target.closest('.mode-opt');
  if (!o) return;
  openModeMenu(false);
  $('#modeBtn').focus();
  await pickMode(o);
};
// close(true) also puts focus back on the button that opened the menu.
function modeKeys(e, opts, close) {
  const i = opts.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    opts[(i + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length].focus();
  } else if (e.key === 'Escape') {
    e.stopPropagation();
    close(true);
  } else if (e.key === 'Tab') close(false);
}
modeMenu.onkeydown = (e) => modeKeys(e, modeOpts(), (back) => { openModeMenu(false); if (back) $('#modeBtn').focus(); });
document.addEventListener('click', (e) => {
  if (!modeMenu.hidden && !e.target.closest('#modeMenu')) openModeMenu(false);
  if (!accMenu.hidden && !e.target.closest('#accMenu, .set-acc')) openAccess('');
});

// The same two choices on the Settings menu: a button each, that opens its options.
const accMenu = $('#accMenu');
const accBtn = (key) => $(`.set-acc[data-acc="${key}"]`);
function paintAccess(mode, perm) {
  for (const [key, title, m, v] of [['mode', 'Tab access', MODES[mode], mode], ['perm', 'Permission', PERMISSIONS[perm], perm]]) {
    const b = accBtn(key);
    // Drawn only when it changes: redrawing under a click takes away what was clicked, which then counts as a click outside the menu and closes it.
    if (b.dataset.v === v) continue;
    b.dataset.v = v;
    b.innerHTML = `${fa(key === 'mode' ? 'globe' : 'shield-check')}<span>${esc(m.short || m.name)}</span>${fa('chevron-down')}`;
    b.setAttribute('aria-label', `${title}: ${m.name}`);
  }
  $('#setAccAbout').textContent = `${MODES[mode].about} ${PERMISSIONS[perm].about}`;
}
function openAccess(key) {
  for (const b of document.querySelectorAll('.set-acc')) b.setAttribute('aria-expanded', String(b.dataset.acc === key));
  accMenu.hidden = !key;
  if (!key) return;
  accMenu.dataset.acc = key;
  accMenu.setAttribute('aria-label', key === 'mode' ? 'Tab access' : 'Permission');
  accMenu.innerHTML = modeRows(key, key === 'mode' ? MODES : PERMISSIONS, true);
  paintMode();
  accMenu.querySelector('[aria-checked="true"]').focus();
}
for (const b of document.querySelectorAll('.set-acc')) b.onclick = () => openAccess(b.getAttribute('aria-expanded') === 'true' ? '' : b.dataset.acc);
const closeAccess = (back) => { const key = accMenu.dataset.acc; openAccess(''); if (back) accBtn(key).focus(); };
accMenu.onclick = async (e) => {
  const o = e.target.closest('.mode-opt');
  if (!o) return;
  closeAccess(true);
  await pickMode(o);
};
accMenu.onkeydown = (e) => modeKeys(e, [...accMenu.querySelectorAll('.mode-opt')], closeAccess);
$('#pinBtn').onclick = () => pinActiveTab();
$('#tabChip').onclick = () => {
  if (isSingleTab() && activeTabId !== agent.lockedTabId && agent.lockedTabId != null) {
    chrome.tabs.update(agent.lockedTabId, { active: true }).catch(() => {});
  }
};

async function refreshTab() {
  const t = await currentTabInfo();
  const chip = $('#tabChip');
  const title = t ? t.title || t.url || 'Untitled' : 'No tab';
  const span = $('#tabTitle');
  if (span.textContent !== title) {
    span.textContent = title;
    chip.classList.remove('flash'); void chip.offsetWidth; chip.classList.add('flash');
  }
  const img = $('#tabIcon');
  const cachedFav = t?.id && t?.url ? tabFavCache.get(`${t.id}|${t.url}`) : '';
  const applyTabFav = (fav) => {
    const srcs = favIconCandidates(fav, t?.url);
    const key = `${t?.id || ''}|${srcs.join('|')}`;
    if (img.dataset.favKey === key) return;
    img.dataset.favKey = key;
    img.referrerPolicy = 'no-referrer';
    let i = 0;
    const next = () => {
      if (img.dataset.favKey !== key) return;
      if (++i < srcs.length) img.src = srcs[i];
      else img.removeAttribute('src');
    };
    img.onerror = next;
    img.onload = () => { if (!img.naturalWidth) next(); };
    if (srcs.length) img.src = srcs[0];
    else img.removeAttribute('src');
  };
  applyTabFav(t?.favIconUrl || cachedFav);
  if (t?.id && t?.url && !safeFavIcon(t.favIconUrl) && !cachedFav && !NO_PAGE.test(t.url)) {
    const wantId = t.id, wantUrl = t.url;
    resolveTabFavIcon(t).then((href) => {
      if (href && (agent.lockedTabId ?? agent.tabId) === wantId && t.url === wantUrl) applyTabFav(href);
    });
  }
  const inBg = isSingleTab() && activeTabId != null && activeTabId !== agent.lockedTabId;
  chip.title = inBg
    ? `Locked background tab — click to view\n${t?.url || ''}`.trim()
    : isSingleTab()
      ? `Locked tab\n${t?.url || ''}`.trim()
      : (t?.url || '');
  paintMode();
  pageNow = { url: t?.url || '', title: t?.title || '' };
  paintSuggestions(pageNow.url);
}
chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  if (windowId !== agent.windowId) return;
  activeTabId = tabId;
  if (!running && !TASK && !isSingleTab()) agent.tabId = tabId;
  paintMode();
  refreshTab();
});
chrome.tabs.onUpdated.addListener((id, info) => {
  if (id === (agent.lockedTabId ?? agent.tabId) && (info.title || info.favIconUrl || info.url)) refreshTab();
});
chrome.tabs.onRemoved.addListener(async (id) => {
  if (id !== agent.lockedTabId || running) return;
  const [next] = await chrome.tabs.query({ active: true, windowId: agent.windowId ?? undefined }).catch(() => []);
  activeTabId = next?.id ?? null;
  await setLockedTab(next?.id ?? null);
  paintMode();
  refreshTab();
  if (next) toast('Locked tab closed — pinned to active tab');
});

// ── Sheets ──
const scrim = $('#scrim');
// A sheet is modal: everything else in the panel is inert while it is open (so
// Tab stays inside it), and closing it puts focus back on what opened it.
// Going from one sheet straight to another keeps the first opener.
let sheetOpener = null;
function openSheet(id) {
  const from = document.activeElement;
  if (!from?.closest?.('.sheet')) sheetOpener = from && from !== document.body ? from : null;
  closeSheets(true);
  scrim.classList.add('show');
  const s = $(id);
  s.classList.add('show');
  s.setAttribute('aria-hidden', 'false');
  for (const n of $('#app').children) if (n !== s && n !== scrim) n.inert = true;
  if (!s.hasAttribute('tabindex')) s.tabIndex = -1;
  setTimeout(() => { if (s.classList.contains('show') && !s.contains(document.activeElement)) s.focus({ preventScroll: true }); }, 80);
}
// Setup covers the panel, so what is under it can't be reached while it is up.
function shadeUnderOnboard() {
  const box = $('#onboard');
  const up = [box, $('#plan')].find((b) => !b.hidden);
  for (const n of $('#app').children) n.inert = !!up && n !== up;
}
function closeSheets(silent) {
  const fromProviders = $('#providers').classList.contains('show');
  document.querySelectorAll('.sheet.show').forEach((s) => { s.classList.remove('show'); s.setAttribute('aria-hidden', 'true'); });
  for (const n of $('#app').children) n.inert = false;
  shadeUnderOnboard();
  if (!silent) {
    scrim.classList.remove('show');
    const back = sheetOpener?.isConnected && !sheetOpener.closest('.sheet') && !sheetOpener.closest('[hidden]') ? sheetOpener : input;
    sheetOpener = null;
    if (fromProviders && !anyConnected()) planScreen.open(); else back.focus();
  }
}
scrim.onclick = () => closeSheets();

// Model picker. One sheet picks two things: the main model (role "main") and the
// expert the consult tool asks (role "consult"). Each can sit on any connected provider.
const pickQ = $('#pickQ');
const pickList = $('#pickList');
let kbIndex = -1;
const pick = { role: 'main', backend: OPENROUTER };
const roleModel = () => (pick.role === 'consult' ? { backend: S.consult.backend, model: S.consult.model }
  : pick.role === 'fallback' ? (S.fallback ? parseRef(S.fallback) : { backend: S.backend, model: '' }) : { backend: S.backend, model: S.model });
const price = (p) => (p == null ? '—' : p === 0 ? 'free' : p * 1e6 < 0.1 ? `$${(p * 1e6).toFixed(3)}` : `$${(p * 1e6).toFixed(2)}`);
const ctxFmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : `${Math.round(n / 1000)}K`);
const shortName = (id) => BACKENDS[id].name.replace(/ \(.*\)$/, '').replace(/ endpoint$/, '');
// Picker preferences, kept apart from settings: the models the user starred
// (refs, shown with the pinned ones) and how the list is sorted.
const pickPrefs = { starred: [], sort: 'default' };
chrome.storage.local.get('pickPrefs').then(({ pickPrefs: p }) => {
  if (Array.isArray(p?.starred)) pickPrefs.starred = p.starred.filter((r) => typeof r === 'string');
  if (SORTS.includes(p?.sort)) pickPrefs.sort = p.sort;
  paintSort();
}).catch(() => {});
const SORT_NAME = { default: 'Default', price: 'Cheapest', name: 'A to Z' };
const paintSort = () => { $('#pickSort span').textContent = SORT_NAME[pickPrefs.sort]; };
paintSort();
const savePickPrefs = () => chrome.storage.local.set({ pickPrefs }).catch(() => {});
const starredOn = (backend) => pickPrefs.starred.map(parseRef).filter((r) => r.backend === backend).map((r) => r.model);
function toggleStar(backend, id) {
  const ref = modelRef(backend, id);
  const on = !pickPrefs.starred.includes(ref);
  pickPrefs.starred = on ? [...pickPrefs.starred, ref] : pickPrefs.starred.filter((r) => r !== ref);
  savePickPrefs();
  return on;
}
const inPrice = (bid) => (m) => (bid === OPENROUTER ? { in: m.pin, out: m.pout } : priceOf(bid, m.id));

// What each direct provider says it offers, fetched when its tab first opens and kept six hours.
const backendModels = {};
async function loadBackendModels(id, force = false) {
  const st = (backendModels[id] ||= {});
  if (st.loading) return;
  if (!st.list) {
    const got = (await chrome.storage.local.get('bm:' + id))['bm:' + id];
    if (got?.list) { st.list = got.list; st.at = got.at; }
  }
  if (st.list && !force && Date.now() - st.at < 6 * 3600e3) return;
  st.loading = true;
  st.error = '';
  const repaint = () => { if (pick.backend === id && $('#picker').classList.contains('show')) renderPicker(); };
  repaint();
  try {
    st.list = await listBackendModels(backendOf(id, S));
    st.at = Date.now();
    chrome.storage.local.set({ ['bm:' + id]: { at: st.at, list: st.list } }).catch(() => {});
  } catch (e) { st.error = e.message; }
  st.loading = false;
  repaint();
}

// TuffAgent's mark with its amber dot: the plan's everyday model.
const PLAN_MARK = '<span class="prov-wrap"><svg class="prov-ic own" aria-hidden="true" viewBox="0 0 181 165"><use href="#i-logo"/></svg></span>';
function modelRow(backend, m) {
  const cur = roleModel();
  const info = backend === OPENROUTER ? m : infoFor(backend, m.id);
  const p = backend === OPENROUTER ? { in: m.pin, out: m.pout } : priceOf(backend, m.id);
  const name = backend === OPENROUTER ? m.name : (m.name && m.name !== m.id ? m.name : info?.name || m.id);
  const b = el('button', 'pick' + (cur.backend === backend && cur.model === m.id ? ' sel' : ''));
  // What it can hold and, when it can't see, that. The id is in the tooltip.
  const ours = pick.role !== 'consult' && backend === DEFAULTS.backend && m.id === DEFAULTS.model;
  const about = [ours && 'Our pick', info?.ctx && `${ctxFmt(info.ctx)} context`, info?.vision === false && 'No images'].filter(Boolean).join(' · ');
  const cost = p ? `<span class="pside" title="Input / output price per 1M tokens">${p.in === 0 && p.out === 0 ? 'Free' : `${price(p.in)} / ${price(p.out)}`}</span>` : '';
  b.title = m.id;
  b.innerHTML = `<span class="pav">${providerIcon(m.id)}</span>
    <span class="pmain"><span class="pname"><b>${esc(name)}</b></span>${about || cost ? `<small><span>${about}</span>${cost}</small>` : ''}</span><span class="pick-ck">${fa('check')}</span>`;
  b.onclick = () => chooseModel(backend, m.id);
  // The star sits beside the row button (a button can't hold another one).
  const row = el('div', 'pick-row');
  const on = pickPrefs.starred.includes(modelRef(backend, m.id));
  const star = el('button', 'pstar' + (on ? ' on' : ''), fa('star'));
  star.type = 'button';
  const label = (v) => { star.setAttribute('aria-pressed', String(v)); star.setAttribute('aria-label', `${v ? 'Unstar' : 'Star'} ${name}`); star.title = v ? 'Unstar' : 'Star: show with the pinned models'; };
  label(on);
  star.onclick = (e) => {
    e.stopPropagation();
    const v = toggleStar(backend, m.id);
    star.classList.toggle('on', v);
    star.classList.toggle('pop', v);
    label(v);
  };
  row.append(b, star);
  return row;
}

function renderBackendTabs() {
  const box = $('#pickBackends');
  box.innerHTML = '';
  for (const id of connectedIds()) {
    const b = el('button', 'chip' + (id === pick.backend ? ' on' : ''), `<span class="chip-ic">${providerIcon(id)}</span><span>${esc(shortName(id))}</span>`);
    b.type = 'button';
    b.onclick = () => {
      pick.backend = id;
      pickQ.value = '';
      renderPicker();
      pickList.scrollTop = 0;
      if (id !== OPENROUTER && id !== PLAN) loadBackendModels(id);
    };
    box.appendChild(b);
  }
  // On the plan alone there is nothing to choose between, and a key is an extra that lives in Account.
  box.hidden = !ownKeys().length && isConnected(PLAN);
  const add = el('button', 'chip add', fa('plus'));
  add.type = 'button';
  add.title = 'Connect another provider';
  add.setAttribute('aria-label', add.title);
  add.onclick = () => openProviders();
  box.appendChild(add);
}

function renderPicker() {
  if (!isConnected(pick.backend)) pick.backend = connectedIds()[0] || OPENROUTER;
  const bid = pick.backend;
  const q = pickQ.value.trim();
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  pickList.innerHTML = '';
  kbIndex = -1;
  renderBackendTabs();
  if (pick.role === 'fallback' && !q) {
    const none = el('button', 'pick none' + (S.fallback ? '' : ' sel'), `<span class="pav">${fa('x')}</span><span class="pmain"><span class="pname"><b>None</b></span><small>The run stops if the main model fails</small></span><span class="pick-ck">${fa('check')}</span>`);
    none.onclick = () => chooseModel(bid, '');
    pickList.appendChild(el('div', 'set-rows')).appendChild(none);
  }
  pickQ.closest('.search').hidden = bid === PLAN;
  // The plan's models come first, as they are the whole choice. A long list goes under its search.
  const effort = $('#pickEffortBox'), alone = bid === PLAN && $('#pickBackends').hidden;
  $('#picker').classList.toggle('short', alone);
  if (alone) pickList.after(effort); else pickQ.closest('.search').before(effort);
  if (bid === PLAN) {
    const duo = pickList.appendChild(el('div', 'pick-duo'));
    for (const m of PLAN_MODELS) {
      const cur = roleModel();
      const b = el('button', `pick own ${m.id}` + (cur.backend === PLAN && cur.model === m.id ? ' sel' : ''), `<span class="set-chip">${m.id === 'fast' ? PLAN_MARK : providerIcon(m.id)}</span><b>${esc(m.name)}</b><small>${esc(m.note)}</small><span class="pick-ck">${fa('check')}</span>`);
      b.onclick = () => chooseModel(PLAN, m.id);
      duo.appendChild(b);
    }
    return;
  }
  pickQ.placeholder = bid === OPENROUTER ? 'Search 300+ models…' : 'Search, or type a model id…';
  let legend = true;
  const sec = (title, list) => {
    if (!list.length) return;
    const h = pickList.appendChild(el('div', 'pick-sec', title));
    // The first heading says what the price column means.
    if (legend) { h.insertAdjacentHTML('beforeend', '<span class="pick-legend">Price in / out per 1M</span>'); legend = false; }
    const rows = pickList.appendChild(el('div', 'set-rows'));
    list.forEach((m) => rows.appendChild(modelRow(bid, m)));
  };
  const match = (m) => terms.every((t) => (m.id + ' ' + (m.name || '')).toLowerCase().includes(t));
  const st = backendModels[bid] || {};
  const all = bid === OPENROUTER ? models : st.list || [];
  // A list that failed to load says why and offers to try again.
  const failed = (msg, retry, extra = '') => {
    const e = pickList.appendChild(el('div', 'pick-empty', `${esc(msg)}${extra}`));
    e.style.lineHeight = '1.6';
    const r = e.appendChild(el('button', 'btn ghost sm pick-retry', `${fa('retry')}<span>Retry</span>`));
    r.type = 'button';
    r.onclick = retry;
  };
  if (bid === OPENROUTER && !models.length) {
    if (modelsError) failed(`Couldn’t load the model list: ${modelsError}`, () => { modelsError = ''; renderPicker(); loadModels(true); }, '<br>');
    else pickList.appendChild(el('div', 'pick-empty', 'Loading models…'));
    return;
  }
  if (bid !== OPENROUTER) {
    if (st.loading && !all.length) pickList.appendChild(el('div', 'pick-empty', `Loading ${esc(shortName(bid))} models…`));
    else if (st.error) failed(st.error, () => loadBackendModels(bid, true), '<br>Type a model id above to use it anyway.<br>');
  }
  const sorted = (list) => sortModels(list, pickPrefs.sort, inPrice(bid));
  const stars = starredOn(bid);
  if (!q) {
    if (bid === OPENROUTER) {
      const pinned = [...stars, ...PINNED.filter((id) => !stars.includes(id))];
      const taken = (id) => pinned.includes(id);
      const recents = S.recent.map(parseRef).filter((r) => r.backend === OPENROUTER).map((r) => r.model);
      sec('Pinned', pinned.map((id) => models.find((m) => m.id === id)).filter(Boolean));
      sec('Recent', recents.filter((id) => !taken(id)).map((id) => models.find((m) => m.id === id)).filter(Boolean));
      sec('Fast & capable', FEATURED.map((id) => models.find((m) => m.id === id)).filter((m) => m && !taken(m.id) && !recents.includes(m.id)));
      sec('All models', sorted([...models].sort((a, b) => b.created - a.created)));
    } else {
      const byId = new Map(all.map((m) => [m.id, m]));
      const mk = (id) => byId.get(id) || { id, name: id };
      const suggested = (BACKENDS[bid].suggest || []).filter((id) => (!all.length || byId.has(id)) && !stars.includes(id));
      const recents = S.recent.map(parseRef).filter((r) => r.backend === bid).map((r) => r.model).filter((id) => !suggested.includes(id) && !stars.includes(id));
      sec('Starred', stars.map(mk));
      sec('Suggested', suggested.map(mk));
      sec('Recent', recents.map(mk));
      sec('All models', sorted(all));
    }
    return;
  }
  const hits = sorted(all.filter(match).sort((a, b) => (b.created || 0) - (a.created || 0)));
  if (bid === OPENROUTER && !hits.length) pickList.appendChild(el('div', 'pick-empty', `No models match “${esc(q)}”`));
  sec(`${hits.length} result${hits.length === 1 ? '' : 's'}`, hits);
  // Direct providers: any id the list leaves out can still be typed in.
  if (bid !== OPENROUTER && !hits.some((m) => m.id.toLowerCase() === q.toLowerCase())) {
    const b = el('button', 'pick', `<span class="pav">${fa('keyboard')}</span><span class="pmain"><span class="pname"><b>Use “${esc(q)}”</b></span><small>Model id on ${esc(BACKENDS[bid].name)}</small></span>`);
    b.onclick = () => chooseModel(bid, q);
    pickList.appendChild(el('div', 'set-rows')).appendChild(b);
  }
}
pickQ.addEventListener('input', renderPicker);
$('#pickSort').onclick = (e) => {
  e.stopPropagation();
  popMenu($('#pickSort'), SORTS.map((sort) => ['', SORT_NAME[sort], () => {
    pickPrefs.sort = sort;
    savePickPrefs();
    paintSort();
    renderPicker();
    pickQ.focus({ preventScroll: true });
  }, { on: sort === pickPrefs.sort }]));
};
$('#pickClose').onclick = () => closeSheets();
pickQ.addEventListener('keydown', (e) => {
  const rows = [...pickList.querySelectorAll('.pick')];
  if (!rows.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    rows[kbIndex]?.classList.remove('kb');
    kbIndex = (kbIndex + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
    rows[kbIndex].classList.add('kb');
    rows[kbIndex].scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') {
    e.preventDefault();
    (rows[kbIndex] || rows[0]).click();
  }
});

const EFFORT_LABEL = { auto: 'Auto', off: 'Off', minimal: 'Min', low: 'Low', medium: 'Med', high: 'High', xhigh: 'XHigh', max: 'Max' };
const EFFORT_NAME = { auto: 'Auto', off: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
// The levels a model offers (OpenRouter lists them), Off shown but disabled when
// it can't stop reasoning. Unknown models, and the expert, get the classic three.
function effortChoices(info, role = 'main') {
  if (role === 'consult' || !info?.efforts?.length) return [['auto'], ['low'], ['medium'], ['high']];
  const list = info.efforts.map((e) => (e === 'none' ? 'off' : e));
  const off = list.includes('off') && !info.mandatory;
  return [['auto'], ['off', !off], ...['minimal', 'low', 'medium', 'high', 'xhigh', 'max'].filter((l) => list.includes(l)).map((l) => [l])];
}
function paintEffort() {
  const info = pick.role === 'consult' ? infoFor(S.consult.backend, S.consult.model) : mainInfo();
  const cur = pick.role === 'consult' ? S.consult.effort : S.reasoning;
  // A level this model doesn't take is sent as its nearest one; show that one.
  const shown = cur === 'auto' || pick.role === 'consult' ? cur : fitEffort(cur, info || {}) || cur;
  const tag = $('#effortTag');
  if (tag) tag.textContent = EFFORT_LABEL[S.reasoning === 'auto' ? 'auto' : fitEffort(S.reasoning, mainInfo() || {}) || S.reasoning] || 'Auto';
  const seg = $('#pickEffort');
  // The fallback uses the main model's reasoning setting.
  $('#pickEffortBox').hidden = pick.role === 'fallback';
  const choices = effortChoices(info, pick.role);
  seg.style.setProperty('--n', choices.length);
  seg.innerHTML = '';
  for (const [level, disabled] of choices) {
    const b = el('button', level === shown ? 'on' : '', EFFORT_LABEL[level]);
    b.type = 'button';
    b.dataset.effort = level;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(level === shown));
    b.title = disabled ? 'This model always reasons, so it can’t be turned off' : EFFORT_NAME[level];
    b.disabled = !!disabled;
    b.onclick = () => {
      if (pick.role === 'consult') S.consult = { ...S.consult, effort: level };
      else S.reasoning = level;
      save(); paintEffort(); paintConsult();
    };
    seg.appendChild(b);
  }
  const sel = $('#setReasoning');
  if (sel) {
    const main = effortChoices(mainInfo());
    const val = S.reasoning === 'auto' ? 'auto' : fitEffort(S.reasoning, mainInfo() || {}) || S.reasoning;
    sel.innerHTML = main.map(([l, off]) => `<option value="${l}"${off ? ' disabled' : ''}>${EFFORT_NAME[l]}</option>`).join('');
    if (!main.some(([l]) => l === val)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(val)}">${esc(EFFORT_NAME[val] || val)}</option>`);
    sel.value = val;
  }
}

function chooseModel(backend, id) {
  if (pick.role === 'fallback') {
    if (id && id === S.model && backend === S.backend) { toast('That’s the main model: pick another one'); return; }
    S.fallback = id && modelRef(backend, id);
    save();
    paintFallback();
    closeSheets();
    return;
  }
  const ref = modelRef(backend, id);
  if (pick.role === 'consult') S.consult = { ...S.consult, backend, model: id };
  else { S.backend = backend; S.model = id; }
  S.recent = [ref, ...S.recent.filter((x) => x !== ref)].slice(0, 8);
  save();
  paintModel();
  paintFallback();
  closeSheets();
  // A text-only model silently drops screenshots; say so when it is chosen.
  if (infoFor(backend, id)?.vision === false) {
    const msg = pick.role === 'consult' ? 'Text-only expert: it won’t see screenshots' : 'Text-only model: no screenshots with this model';
    toast(msg, 4500);
    announce(msg);
  }
}
let modelLabelFull = '', modelLabelShort = '';
function fitModelName() {
  const el = $('#modelName');
  if (!el || !modelLabelFull) return;
  if (!modelLabelShort || modelLabelShort === modelLabelFull) {
    if (el.textContent !== modelLabelFull) el.textContent = modelLabelFull;
    return;
  }
  const row = el.closest('.composer-row');
  if (!row || !row.clientWidth) {
    if (el.textContent !== modelLabelFull) el.textContent = modelLabelFull;
    return;
  }
  if (el.textContent !== modelLabelFull) el.textContent = modelLabelFull;
  const r = document.createRange();
  r.selectNodeContents(el);
  const overflows = r.getBoundingClientRect().width > el.getBoundingClientRect().width + 0.5
    || el.scrollWidth > el.clientWidth + 1;
  if (overflows) el.textContent = modelLabelShort;
}
{
  const row = $('.composer-row');
  if (row && typeof ResizeObserver === 'function') new ResizeObserver(() => fitModelName()).observe(row);
  document.fonts?.ready?.then(() => fitModelName());
}
function paintModel() {
  const m = mainInfo();
  $('#modelIcon').innerHTML = providerIcon(S.model);
  modelLabelFull = m?.name || S.model.split('/').pop();
  modelLabelShort = shortModelName(modelLabelFull, S.model);
  fitModelName();
  const where = S.backend === OPENROUTER ? '' : `${BACKENDS[S.backend].name} · `;
  $('#modelBtn').title = `${where}${S.model} · Reasoning: ${S.reasoning}`;
  setValue('#setModelBtn', '#setModelName', modelLabelFull, 'Main model', 'Change');
  $('#setModel').textContent = `${where}${S.model}`;
  $('#setModelIcon').innerHTML = providerIcon(S.model);
  paintEffort();
  paintConsult();
  paintFallback();
  // Attached images warn when the model chosen can't see them.
  paintThumbs();
  // The plan and the user's own key show different totals, or none.
  $('#setTotals').checked = totalsOn();
  paintTotals();
}
function openPicker(role = 'main') {
  pick.role = ['consult', 'fallback'].includes(role) ? role : 'main';
  const cur = roleModel();
  pick.backend = isConnected(cur.backend) ? cur.backend : connectedIds()[0] || OPENROUTER;
  openSheet('#picker');
  pickQ.value = '';
  $('#pickTitle').textContent = { consult: 'Expert model', fallback: 'Fallback model' }[pick.role] || 'Main model';
  paintEffort();
  renderPicker();
  pickList.scrollTop = 0;
  if (pick.backend === PLAN) account.refresh(); // for models added since
  else if (pick.backend !== OPENROUTER) loadBackendModels(pick.backend);
  setTimeout(() => { if (!pickQ.closest('.search').hidden) pickQ.focus({ preventScroll: true }); }, 60);
}
$('#modelBtn').onclick = () => openPicker('main');
$('#setModelBtn').onclick = () => openPicker('main');

// Why the OpenRouter model list last failed to load ('' when it didn't); the
// picker shows it with a Retry instead of "Loading models…" forever.
let modelsError = '';
async function loadModels(force = false) {
  const { modelCache } = await chrome.storage.local.get('modelCache');
  // v2 added cache-read and cache-write prices, v3 each model's reasoning levels.
  // A saved chat renders before its model's context window is known.
  if (modelCache?.list?.length) { models = modelCache.list; paintModel(); }
  if (force || !modelCache || modelCache.v !== 3 || Date.now() - modelCache.at > 6 * 3600e3) {
    try {
      models = await listModels();
      modelsError = '';
      chrome.storage.local.set({ modelCache: { at: Date.now(), v: 3, list: models } });
      paintModel();
      paintPrices();
    } catch (e) {
      modelsError = e?.message || 'the request failed';
      console.warn('TuffAgent: model list', e);
    }
    if ($('#picker').classList.contains('show')) renderPicker();
  }
}

// History + export
const histList = $('#histList');
const DL = fa('file-export');
const TRASH = fa('trash-can');

let toastT;
// Says `text` to screen readers through the one polite live region (#live).
// Cleared first so the same message twice is still read out.
let announceT;
function announce(text) {
  const live = $('#live');
  if (!live || !text) return;
  live.textContent = '';
  announce.last = { text: String(text), at: Date.now() };
  clearTimeout(announceT);
  announceT = setTimeout(() => { live.textContent = String(text); }, 60);
}
globalThis.announce = announce;
function toast(text, ms = 1800) {
  let t = $('.toast');
  if (!t) t = document.body.appendChild(el('div', 'toast'));
  t.textContent = text;
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), ms);
}

// Title text with the search terms marked.
const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function marked(text, terms) {
  if (!terms.length) return esc(text);
  const re = new RegExp('(' + terms.map(reEsc).join('|') + ')', 'gi');
  return text.split(re).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
}

const histQ = $('#histQ');
histQ.addEventListener('input', () => renderHistory());
histQ.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); histList.querySelector('.hmain')?.click(); }
});

// Message text of saved chats, for search (D9): { id → { updated, text } }, read on the first search.
// From the heads only: a head's messages are its search digest (chatstore.js); a chat
// saved before pieces is still one record and is read whole until it moves over.
const histText = new Map();
async function loadHistText(all) {
  const need = all.filter((c) => histText.get(c.id)?.updated !== c.updated);
  if (!need.length) return;
  const got = await chrome.storage.local.get(need.map((c) => headKey(c.id))).catch(() => ({}));
  for (const c of need) histText.set(c.id, { updated: c.updated, text: chatText(got[headKey(c.id)]?.messages) });
}
// how: 'enter' as the sheet opens (rows come in one after another), 'move' after a
// change to the list (rows glide to their new places), else drawn as it is (search).
// touched: the id of the chat whose star was just pressed.
const histRows = () => histList.querySelectorAll('.hist, .pick-sec');
const histKey = (e) => e.dataset.id || e.textContent;
async function renderHistory({ how = '', touched = '' } = {}) {
  closePop();
  const { chats: all = [] } = await chrome.storage.local.get('chats');
  const terms = histQ.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) await loadHistText(all);
  // A newer search was typed while the chats were read: it draws instead.
  if (terms.join(' ') !== histQ.value.trim().toLowerCase().split(/\s+/).filter(Boolean).join(' ')) return;
  const chats = sortChats(terms.length ? all.filter((c) => chatMatches(c, terms, histText.get(c.id)?.text)) : all);
  const before = how === 'move' ? places(histRows(), histKey, histList, $('#history')) : null;
  // The keyboard was on a star: it stays there in the new list.
  const onStar = document.activeElement?.matches?.('.hact.star:focus-visible') && document.activeElement.closest('.hist')?.dataset.id;
  histList.innerHTML = '';
  if (!all.length) { histList.appendChild(el('div', 'pick-empty', 'No chats yet.')); return; }
  if (!chats.length) { histList.appendChild(el('div', 'pick-empty', `No chats match “${esc(histQ.value.trim())}”`)); return; }
  let lastSec = '';
  chats.forEach((c, i) => {
    const sec = chatSection(c);
    if (sec !== lastSec) { histList.appendChild(el('div', 'pick-sec', sec)); lastSec = sec; }
    const cur = c.id === chatId;
    const row = el('div', 'hist' + (cur ? ' cur' : ''));
    row.dataset.id = c.id;
    if (how === 'enter') row.style.animationDelay = `${Math.min(i, 12) * 18}ms`;
    else row.style.animation = 'none';
    // It passes over the others on its way.
    if (c.id === touched) { row.classList.add('lift'); row.style.animation = 'histLift .34s ease'; }
    const id = String(c.model || '');
    const model = id ? modelName(id, id.includes('/') ? OPENROUTER : 'direct') : '';
    const steps = `${c.steps || 0} step${c.steps === 1 ? '' : 's'}`;
    const cost = c.cost > 0 || c.credits > 0 ? fmtSpend(c.cost, c.credits) : '', took = c.ms ? fmtDur(c.ms) : '';
    // The model is named only when it isn't the one in use now; the tooltip always has it.
    const facts = [took, cost].filter(Boolean).join(' · ') || steps;
    const siteHost = c.site ? hostOfUrl(c.site) : '';
    // What the row has no room for is in its tooltip: the first message, the site, the model's id, the steps and the full date.
    const tip = [c.title, siteHost, id, [steps, took, cost].filter(Boolean).join(' · '), new Date(c.updated).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join('\n');
    row.innerHTML = `<button class="hmain" title="${esc(tip)}"${cur ? ' aria-current="true"' : ''}>
        <span class="pav">${providerIcon(id)}</span>
        <span class="htext"><span class="htitle">${marked(shownTitle(c), terms)}</span>
          <span class="hsub">${model && id !== S.model ? `<span class="hmodel"><span class="full">${esc(model)}</span><span class="short">${esc(shortModelName(model, id))}</span></span><span class="hdot">·</span>` : ''}<span class="hrun">${esc(facts)}</span><span class="hwhen">${cur ? 'Open now' : esc(chatWhen(c.updated, sec))}</span></span></span>
      </button>
      <span class="hacts"><button class="hact star${c.starred ? ' on' : ''}${c.starred && c.id === touched ? ' pop' : ''}" title="${c.starred ? 'Unstar' : 'Star'}" aria-pressed="${!!c.starred}">${fa('star')}</button><button class="hact more" title="More" aria-haspopup="menu" aria-expanded="false">${fa('ellipsis')}</button><button class="hact del" title="Delete">${TRASH}</button></span>`;
    const fav = historyIconNode(c, id);
    if (fav) row.querySelector('.pav').replaceChildren(fav);
    row.querySelector('.hmain').onclick = () => openChat(c.id);
    row.querySelector('.star').onclick = async () => { await patchChat(c.id, { starred: !c.starred }); renderHistory({ how: 'move', touched: c.id }); };
    row.querySelector('.more').onclick = (e) => { e.stopPropagation(); histMenu(row, c); };
    row.querySelector('.del').onclick = async () => {
      row.classList.add('gone');
      const undo = await deleteChat(c.id);
      setTimeout(() => renderHistory({ how: 'move' }), 220);
      if (undo) undoToast(`Deleted “${shownTitle(c).slice(0, 40)}”`, async () => { await undo(); renderHistory({ how: 'move' }); });
    };
    histList.appendChild(row);
  });
  if (before) glide(histRows(), histKey, histList, $('#history'), before);
  if (onStar) [...histList.querySelectorAll('.hist')].find((r) => r.dataset.id === onStar)?.querySelector('.star').focus({ preventScroll: true });
}
// A small menu under a ⋯ button in History. Pressing the button again closes it.
// items: [icon, label, action, { note, disabled }]
function closePop() { closePop.now?.(); }
function popMenu(btn, items) {
  const again = closePop.btn === btn;
  closePop();
  if (again) return;
  const menu = el('div', 'mode-menu hist-menu');
  menu.setAttribute('role', 'menu');
  const close = () => {
    menu.remove();
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', close);
    histList.removeEventListener('scroll', close);
    if (closePop.now === close) closePop.now = closePop.btn = null;
  };
  // on: this is one of a set of choices, and whether it is the one picked.
  for (const [ic, label, fn, { note = '', disabled = false, on } = {}] of items) {
    const o = menu.appendChild(el('button', 'mode-opt', `${ic ? fa(ic) : ''}<span><b>${esc(label)}</b>${note ? `<small>${esc(note)}</small>` : ''}</span>${on === undefined ? '' : fa('check', 'ck')}`));
    o.type = 'button'; o.disabled = disabled; o.setAttribute('role', on === undefined ? 'menuitem' : 'menuitemradio');
    if (on !== undefined) o.setAttribute('aria-checked', String(on));
    o.onclick = (e) => { e.stopPropagation(); close(); fn(); };
  }
  // Fixed to the button, so the list's scroll box doesn't clip it; above when there's no room below.
  document.body.appendChild(menu);
  const r = btn.getBoundingClientRect();
  menu.style.right = `${Math.max(8, innerWidth - r.right)}px`;
  if (innerHeight - r.bottom < 150) { menu.style.bottom = `${innerHeight - r.top + 4}px`; menu.style.top = 'auto'; menu.style.transformOrigin = 'bottom right'; }
  else menu.style.top = `${r.bottom + 4}px`;
  histList.addEventListener('scroll', close, { once: true });
  btn.setAttribute('aria-expanded', 'true');
  closePop.now = close; closePop.btn = btn;
  menu.onkeydown = (e) => {
    const opts = [...menu.querySelectorAll('.mode-opt:not(:disabled)')];
    const i = opts.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); opts[(i + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length].focus(); }
    else if (e.key === 'Escape') { e.stopPropagation(); close(); btn.focus(); }
  };
  (menu.querySelector('[aria-checked="true"]') || menu.querySelector('.mode-opt:not(:disabled)'))?.focus();
  setTimeout(() => { if (closePop.now === close) document.addEventListener('click', close); }, 0);
}
const histMenu = (row, c) => popMenu(row.querySelector('.more'), [
  ['pen', 'Rename', () => renameRow(row, c)],
  ['file-lines', 'Export as Markdown', () => exportMarkdown(c.id)],
  ['file-export', 'Export log (JSON)', () => exportChats([c.id])],
]);
// Rename in place: Enter or leaving the field saves, Esc cancels, empty goes back to the first message.
function renameRow(row, c) {
  const curShown = c.name || c.autoName || c.title;
  const box = el('input', 'hrename');
  box.value = curShown;
  box.maxLength = 90;
  box.setAttribute('aria-label', 'Chat name');
  row.classList.add('renaming');
  row.querySelector('.hmain').replaceWith(box);
  box.focus(); box.select();
  let done = false;
  const finish = async (keep) => {
    if (done) return;
    done = true;
    const name = box.value.replace(/\s+/g, ' ').trim();
    if (keep && name !== curShown) {
      bumpChatMeta(c.id);
      const patch = !name || name === c.title ? { name: '', autoName: '' } : { name };
      await patchChat(c.id, patch);
      toast(patch.name ? 'Renamed' : 'Name cleared');
    }
    renderHistory();
  };
  box.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
  };
  box.onblur = () => finish(true);
}
// Site favicon for a History row, falling back to the provider model icon when unavailable.
function historyIconNode(c, modelId) {
  const srcs = c?.site || c?.siteIcon ? favIconCandidates(c.siteIcon, c.site) : [];
  if (!srcs.length) return null;
  const img = document.createElement('img');
  img.className = 'hfav';
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  let i = 0;
  const next = () => {
    if (++i < srcs.length) img.src = srcs[i];
    else {
      const pav = img.parentNode;
      if (pav) pav.innerHTML = providerIcon(modelId);
    }
  };
  img.onerror = next;
  img.onload = () => { if (!img.naturalWidth) next(); };
  img.src = srcs[0];
  return img;
}
// A history-only change (name, star) to a saved chat, in the list and in the chat itself.
async function patchChat(id, patch) {
  if (id === chatId) Object.assign(chatMeta, patch);
  // The head only: its pieces and their write stamp stay as they are (chatstore.js).
  const key = headKey(id);
  const apply = (o) => {
    const n = { ...o, ...patch };
    for (const [k, v] of Object.entries(patch)) if (v === '' || v === false || v == null) delete n[k];
    return n;
  };
  await chatsLocked(async () => {
    const got = await chrome.storage.local.get(['chats', key]);
    await chrome.storage.local.set({
      chats: (got.chats || []).map((c) => (c.id === id ? apply(c) : c)),
      ...(got[key] ? { [key]: apply(got[key]) } : {}),
    }).catch(() => {});
  });
}
// "Deleted … Undo" for a few seconds after a chat is deleted.
let undoT;
function undoToast(text, onUndo, ms = 6000) {
  document.querySelector('.toast-undo')?.remove();
  const t = document.body.appendChild(el('div', 'toast toast-undo', `<span></span><button type="button">Undo</button>`));
  t.setAttribute('role', 'status');
  t.querySelector('span').textContent = text;
  const close = () => { t.classList.remove('show'); setTimeout(() => t.remove(), 250); };
  t.querySelector('button').onclick = async () => { clearTimeout(undoT); close(); await onUndo(); toast('Restored'); };
  requestAnimationFrame(() => t.classList.add('show'));
  announce(`${text}. Undo is available for a few seconds.`);
  clearTimeout(undoT);
  undoT = setTimeout(close, ms);
}

async function openChat(id) {
  // The chat being run is already open: nothing to stop.
  if (running && id === chatId) { closeSheets(); return; }
  if (running && !(await confirmStop())) return;
  await halt();
  await savesDone();
  const c = await readStoredChat(id);
  if (!c) { toast('Chat not found'); return renderHistory(); }
  loadChat(c);
  chrome.storage.local.set({ currentChat: id });
  replay();
  closeSheets();
  checkElsewhere();
}

// Returns a function that puts the chat back (Undo), or null.
async function deleteChat(id) {
  // The run's own last save would otherwise write the deleted chat back.
  if (id === chatId) { await halt(); await savesDone(); }
  const key = headKey(id);
  const draft = drafts[id];
  const { got, meta, saved } = await chatsLocked(async () => {
    const area = chrome.storage.local;
    const got = await area.get(['chats', key, userFilesKey(id)]);
    const chats = got.chats || [];
    // The head, every piece it names and any stray (chatstore.js), kept for Undo.
    const keys = await chatKeys(area, id, got[key]);
    const saved = await area.get(keys);
    await area.set({ chats: chats.filter((c) => c.id !== id) });
    await area.remove(keys);
    return { got, meta: chats.find((c) => c.id === id), saved };
  });
  if (storeCache.id === id) storeCache = { id: null, cache: null };
  const files = forgetChatExtras([id]);
  if (id === chatId) newChat({ ask: false });
  if (!meta || !got[key]) return null;
  return async () => {
    if (files.length) { contextFiles = [...contextFiles, ...files.filter((f) => !contextFiles.some((x) => x.id === f.id))]; saveContextFiles(); paintFiles(); }
    await chatsLocked(async () => {
      const { chats: now = [] } = await chrome.storage.local.get('chats');
      const list = [...now.filter((c) => c.id !== id), meta].sort((a, b) => (b.updated || 0) - (a.updated || 0));
      // The pieces first, then the head that names them.
      const { [key]: head, ...pieces } = saved;
      if (Object.keys(pieces).length) await chrome.storage.local.set(pieces);
      await chrome.storage.local.set({ chats: list, [key]: head, ...(got[userFilesKey(id)] ? { [userFilesKey(id)]: got[userFilesKey(id)] } : {}) });
    });
    if (draft) { drafts = setDraft(drafts, id, draft); putShared('drafts', drafts); }
  };
}

function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = el('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function downloadFile(file) {
  const url = URL.createObjectURL(outputBlob(file));
  const a = el('a');
  a.href = url; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function flashSaved(btn, doneText = 'Saved', idleText = 'Download') {
  // As wide as it was, so the buttons beside it stay under the pointer.
  btn.style.minWidth = `${btn.offsetWidth}px`;
  btn.classList.add('done');
  btn.innerHTML = `${fa('check')}<span>${esc(doneText)}</span>`;
  undone(btn, () => { btn.innerHTML = `${fa('download')}<span>${esc(idleText)}</span>`; btn.style.minWidth = ''; }, 1500);
}

function openLightbox(file) {
  document.querySelector('.lightbox')?.remove();
  const lb = el('div', 'lightbox');
  lb.setAttribute('role', 'dialog');
  lb.setAttribute('aria-modal', 'true');
  lb.setAttribute('aria-label', file.name);
  const sub = `${file.width && file.height ? `${file.width}×${file.height} · ` : ''}${fileExtLabel(file.name, file.mime)} · ${formatBytes(file.bytes)}`;
  lb.innerHTML = `<div class="lb-top"><div class="lb-id"><b></b><small></small></div>
    <div class="lb-acts"><button type="button" class="btn ghost sm out-dl">${fa('download')}<span>Download</span></button>
    <button type="button" class="icon-btn lb-close" title="Close (Esc)" aria-label="Close">${fa('xmark')}</button></div></div>
    <div class="lb-stage"><img alt=""></div>`;
  lb.querySelector('.lb-id b').textContent = file.name;
  lb.querySelector('.lb-id small').textContent = sub;
  const img = lb.querySelector('img');
  img.src = file.dataUrl;
  img.alt = file.description || file.name;
  lb.querySelector('.out-dl').onclick = (e) => { downloadFile(file); flashSaved(e.currentTarget); };
  lb.querySelector('.lb-close').onclick = () => lb.remove();
  lb.querySelector('.lb-stage').onclick = (e) => { if (e.target === e.currentTarget) lb.remove(); };
  document.body.appendChild(lb);
}

function renderOutputCard(file) {
  const card = el('div', `out-card ${file.kind === 'image' ? 'out-img' : 'out-text'}`);
  const ext = fileExtLabel(file.name, file.mime);
  if (file.kind === 'image') {
    const shotBtn = el('button', 'out-shot-btn', `<img class="out-shot" alt=""><span class="out-zoom" aria-hidden="true">${fa('expand')}</span>`);
    shotBtn.type = 'button';
    shotBtn.title = 'View full size';
    const img = shotBtn.querySelector('img');
    img.src = file.dataUrl;
    img.alt = file.description || file.name;
    shotBtn.onclick = () => openLightbox(file);
    card.appendChild(shotBtn);

    const head = el('div', 'out-head', `<span class="out-ic">${fa('image')}</span>
      <div class="out-info"><div class="out-name"></div><div class="out-meta"></div></div>
      <div class="out-acts"><button type="button" class="btn ghost sm out-dl">${fa('download')}<span>Download</span></button></div>`);
    head.querySelector('.out-name').textContent = file.name;
    head.querySelector('.out-name').title = file.name;
    const dims = file.width && file.height ? `${file.width}×${file.height} · ` : '';
    head.querySelector('.out-meta').textContent = `${dims}${ext} · ${formatBytes(file.bytes)}`;
    head.querySelector('.out-dl').onclick = (e) => { downloadFile(file); flashSaved(e.currentTarget); };
    card.appendChild(head);
    if (file.description) {
      const desc = el('div', 'out-desc');
      desc.textContent = file.description;
      card.appendChild(desc);
    }
    return card;
  }

  const head = el('div', 'out-head', `<button type="button" class="out-toggle" aria-expanded="false">
      <span class="out-ic">${fa(outputIcon(file))}</span>
      <div class="out-info"><div class="out-name"></div><div class="out-meta"></div></div>
    </button>
    <div class="out-acts">
      <button type="button" class="out-act out-eye" title="Preview" aria-label="Preview" aria-expanded="false">${fa('eye')}</button>
      <button type="button" class="out-act out-cp" title="Copy contents" aria-label="Copy contents">${fa('copy')}</button>
      <button type="button" class="btn ghost sm out-dl">${fa('download')}<span>Download</span></button>
    </div>`);
  head.querySelector('.out-name').textContent = file.name;
  head.querySelector('.out-name').title = file.name;
  const linesText = file.lines ? ` · ${file.lines.toLocaleString()} line${file.lines === 1 ? '' : 's'}` : '';
  head.querySelector('.out-meta').textContent = `${ext} · ${formatBytes(file.bytes)}${linesText}`;
  card.appendChild(head);
  if (file.description) {
    const desc = el('div', 'out-desc');
    desc.textContent = file.description;
    card.appendChild(desc);
  }
  const drawer = el('div', 'out-preview', '<div></div>');
  card.appendChild(drawer);
  let rendered = false;
  const togglePreview = () => {
    const open = card.classList.toggle('open');
    head.querySelector('.out-toggle').setAttribute('aria-expanded', String(open));
    head.querySelector('.out-eye').setAttribute('aria-expanded', String(open));
    if (open && !rendered) {
      rendered = true;
      const body = drawer.firstElementChild;
      const raw = String(file.content ?? '');
      const clipped = raw.length > OUTPUT_PREVIEW_CHARS;
      const pre = el('pre');
      pre.textContent = clipped ? raw.slice(0, OUTPUT_PREVIEW_CHARS) + '\n…' : raw;
      body.appendChild(pre);
      if (clipped) {
        const note = el('div', 'out-clip');
        note.textContent = `Showing first ${OUTPUT_PREVIEW_CHARS.toLocaleString()} of ${raw.length.toLocaleString()} chars — full file included in download.`;
        body.appendChild(note);
      }
    }
  };
  head.querySelector('.out-toggle').onclick = togglePreview;
  head.querySelector('.out-eye').onclick = togglePreview;
  head.querySelector('.out-cp').onclick = async (e) => {
    const b = e.currentTarget;
    try { await navigator.clipboard.writeText(String(file.content ?? '')); } catch { toast('Couldn’t copy'); return; }
    b.classList.add('done');
    b.innerHTML = fa('check');
    undone(b, () => { b.innerHTML = fa('copy'); });
  };
  head.querySelector('.out-dl').onclick = (e) => { downloadFile(file); flashSaved(e.currentTarget); };
  return card;
}

async function exportChats(ids) {
  if (ids.includes(chatId)) await saveThread();
  // Each read whole from its pieces (chatstore.js).
  const chats = [];
  for (const id of ids) { const c = await readStoredChat(id); if (c) chats.push(c); }
  if (!chats.length) return toast('Nothing to export');
  // Keys never leave the device. Base URLs, MCP servers and the form-fill
  // profile become a marker, in the settings and anywhere else they show up.
  const settings = exportSettings(S);
  const secrets = settingSecrets(S);
  const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
  const slug = ids.length === 1 ? chats[0].title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'chat' : `${chats.length}-chats`;
  download(`tuffagent-${slug}-${stamp}.json`, scrubExport({
    app: 'TuffAgent',
    version: VERSION,
    exportedAt: new Date().toISOString(),
    browser: navigator.userAgent,
    settings,
    systemPrompt: systemPrompt(),
    tools: [...TOOLS, ...PACKS.flatMap((p) => p.tools)].map((t) => t.function.name),
    chats: chats.map(({ messages: msgs, log: lg, lost, alts, ...meta }) => ({
      ...meta,
      log: lg || [],
      messages: (msgs || []).map(exportMessage),
      // Earlier versions of edited messages (versions.js), each from that message on.
      ...(alts && Object.keys(alts).length ? { alts: Object.fromEntries(Object.entries(alts).map(([v, list]) => [v, list.map(exportMessage)])) } : {}),
    })),
  }, secrets));
  toast(ids.length === 1 ? 'Log exported' : `Exported ${chats.length} chats`);
}
function exportMessage(m) {
  if (m._outputs) return { ...m, _outputs: slimOutputsForExport(m._outputs) };
  // The user's own images: their names and sizes, not the pixels.
  if (m._userImg) return { ...m, content: `[${(m._names || []).length || 1} image(s) attached by the user: ${(m._names || []).join(', ')}]` };
  if (m._thumb) { const { _thumb, ...rest } = m; return rest; }
  return m;
}
// The chat as Markdown (D8): what was said and each step, no tool output.
async function exportMarkdown(id) {
  if (id === chatId) await saveThread();
  const c = await readStoredChat(id);
  if (!c?.messages?.length) return toast('Nothing to export');
  downloadText(`tuffagent-${chatSlug(shownTitle(c))}-${stampNow()}.md`, scrubText(chatMarkdown(c, { version: VERSION }), settingSecrets(S)), 'text/markdown');
  toast('Chat exported as Markdown');
}

$('#historyBtn').onclick = () => {
  openSheet('#history');
  histQ.value = '';
  renderHistory({ how: 'enter' });
  histList.scrollTop = 0;
  setTimeout(() => histQ.focus({ preventScroll: true }), 60);
};
$('#histClose').onclick = () => closeSheets();
$('#histMore').onclick = async (e) => {
  e.stopPropagation();
  const { chats = [] } = await chrome.storage.local.get('chats');
  popMenu($('#histMore'), [
    ['file-down', 'Import chats', pickChats, { note: 'From an exported JSON file' }],
    ['file-export', 'Export all chats', () => exportChats(chats.map((c) => c.id)), { note: 'One JSON file, no API keys', disabled: !chats.length }],
  ]);
};

// Settings
// Fills every field from S. Also run while the sheet is open, when settings change
// underneath it (another window, sync), so it leaves what is open, the search and the scroll alone.
function paintSettings() {
  $('#setHosts').value = hostChoice();
  $('#setCapPrice').checked = S.capPrice;
  $('#setMode').value = MODES[S.mode] ? S.mode : 'full';
  $('#setOverlay').checked = S.overlay;
  $('#setMemSuggest').checked = !!S.memSuggest;
  $('#setNotify').checked = !!S.notify;
  paintSync();
  $('#setTrusted').checked = S.trusted;
  pickRadio('setCookies', cookieChoice());
  pickRadio('setSearch', searchChoice());
  $('#setConfirm').value = confirmChoice();
  $('#setRunJs').checked = S.runJs !== false;
  paintSiteRules();
  paintHumanType();
  paintSchedules();
  paintMcp();
  if (COMPANION) { companionShown = ''; tellCompanion({ op: 'status' }); }
  $('#trustedRow').hidden = !CAN_DEBUG;
  paintCaps();
  paintFallback();
  $('#setInstr').value = S.instructions;
  paintMemory();
  paintFiles();
  paintPrompts();
  paintProfile();
  paintLook();
  paintStorage();
  paintProviderSummary();
  paintModel();
  paintSetNav();
}
// ── The Settings sheet: a short menu (#setHome), and a page per section (.set-sec) ──
// A setting is one line (.set-item.plain), its explanation under its name. A list or a form
// has a page of its own (.set-item.page). Those only the search shows open from their name.
// A row that opens a page (.set-nav) names it in data-cat, one that opens a sheet names
// it in data-open. A page opened from another one names that in data-parent, for Back.
// Sections with data-find are only for the search: the menu sets those things itself.
const setBody = $('#settings .set-body');
const setSecs = [...document.querySelectorAll('#settings .set-sec')];
let setPage = '';
function showSetPage(cat = '', move = '') {
  stopHtPreview();
  setBody.classList.remove('push', 'pop');
  setPage = cat;
  closeAdds();
  const on = setSecs.find((s) => s.dataset.cat === cat);
  for (const s of setSecs) s.classList.toggle('on', s === on);
  $('#settings').classList.toggle('paged', !!on);
  $('#setBack').hidden = !on;
  $('#setTitle').textContent = on ? on.querySelector('.set-head').textContent : 'Settings';
  setBody.scrollTop = 0;
  paintSetNav();
  if (move) { void setBody.offsetWidth; setBody.classList.add(move); }
}
function setPageBack() {
  const from = setPage;
  showSetPage(setSecs.find((s) => s.dataset.cat === from)?.dataset.parent || '', 'pop');
  // Back on the row it was opened from.
  setBody.querySelector(`${setPage ? '.set-sec.on' : '#setHome'} [data-cat="${from}"]`)?.focus();
}
$('#setBack').onclick = setPageBack;
// What the menu says is set, read from the controls on the pages.
function paintSetNav() {
  const text = (id) => $(id).textContent.trim();
  const count = (id, one) => { const n = parseInt(text(id), 10); return n ? `${n} ${one}${n === 1 ? '' : 's'}` : ''; };
  const linked = (id) => !!text(id) && text(id) !== 'Off';
  const money = (id, per) => (+$(id).value ? `$${(+$(id).value).toFixed(2).replace('.00', '')}/${per}` : '');
  const list = (...parts) => parts.filter(Boolean).join(' · ');
  const expert = S.consult, fallback = S.fallback && parseRef(S.fallback);
  const hosted = [S.backend, expert.enabled && expert.backend, fallback?.backend].includes(OPENROUTER);
  const says = {
    expert: !expert.enabled ? 'Expert, off' : $('#consultWarn').hidden ? 'Expert' : expert.model ? 'Expert, not connected' : 'Expert, not chosen',
    route: hosted ? { fastest: 'Fastest', latency: 'Lowest latency', nitro: 'Nitro', floor: 'Lowest price', default: 'OpenRouter’s pick' }[hostChoice()] : fallback ? modelName(fallback.model, fallback.backend) : 'No fallback',
    hosts: { fastest: 'Soonest done with a whole step', latency: `Quickest first token${S.capPrice ? ', within the price cap' : ', whatever it costs'}`, nitro: `Quickest at writing${S.capPrice ? '. Its fastest hosts need Block pricey hosts off' : ', whatever it costs'}`, floor: 'Cheapest first', default: 'OpenRouter decides' }[hostChoice()],
    look: list(S.tone !== 'obsidian' && TONES[S.tone], { light: 'Light', dark: 'Dark' }[S.theme] || 'System'),
    tone: TONES[pickOf(TONES, S.tone, 'obsidian')],
    accent: ACCENTS[pickOf(ACCENTS, S.accent, 'mono')].name,
    wall: !wallNow() ? 'None' : S.wall.url === UPLOAD ? 'Yours' : WALLS.find((w) => w.url === S.wall.url)?.name || linkName(S.wall.url),
    steps: { compact: 'One line a step', verbose: 'Each step’s details are open', technical: 'Open details, with element refs and roles' }[stepDetail()],
    spend: (S.backend === PLAN && +S.capRunCredits ? `${+S.capRunCredits} credits/run` : '') || money('#setCapRun', 'run') || money('#setCapDay', 'day') || 'No limit',
    web: list(SEARCH_ENGINES[searchChoice()].label, $('#setProfileOn').checked && 'Autofill'),
    conn: list(COMPANION && linked('#setLoginsName') && '1Password', COMPANION && linked('#setBitwardenName') && 'Bitwarden', COMPANION && linked('#setCompanionName') && 'Companion', count('#setMcpN', 'MCP server')) || 'No MCP servers',
    prov: text('#setProvName'),
    know: list(count('#setNotesN', 'note'), count('#setFilesN', 'file'), count('#setPromptsN', 'prompt'), count('#setSchedN', 'task')) || 'None yet',
    cookies: { reject: 'Declined if possible', accept: 'Accepted for you', off: 'Left on the page' }[cookieChoice()],
    search: SEARCH_ENGINES[searchChoice()].label,
    profile: $('#setProfileOn').checked ? 'On' : 'Off',
    typing: `${cleanHumanType(S.humanType).wpm} WPM`,
    data: `${text('#setUsageN')} ${S.backend === PLAN ? 'used' : 'spent'}`,
    sync: !$('#syncNote').hidden || !$('#syncListsNote').hidden ? 'Needs a look' : !$('#setSync').checked && !$('#setSyncLists').checked ? 'Off' : 'On',
    keys: 'All keys',
  };
  for (const n of document.querySelectorAll('#settings [data-sum]')) n.textContent = says[n.dataset.sum];
  $('#setNavModel').textContent = text('#setModelName');
  $('#setNavEffort').textContent = EFFORT_LABEL[$('#setReasoning').value] || '';
  $('#setNavModelIcon').innerHTML = S.backend === PLAN
    ? PLAN_MARK
    : $('#setModelIcon').innerHTML;
  $('#setNavExpert').textContent = text('#setConsultName');
  $('#setNavExpertEffort').textContent = expert.enabled ? EFFORT_LABEL[expert.effort] || '' : '';
  $('#setNavExpertIcon').innerHTML = $('#setConsultIcon').innerHTML;
  $('#setNavExpertRow').classList.toggle('off', !expert.enabled);
  // Choosing hosts is OpenRouter's: not shown while nothing runs there.
  document.querySelectorAll('#settings .or-only').forEach((n) => { n.hidden = !hosted; });
}
function openSettings() {
  document.querySelectorAll('#settings .set-item:not(.plain, .page)').forEach((it) => openItem(it, false));
  openAccess('');
  paintSettings();
  $('#chatImportMsg').hidden = true;
  closeBackupAsk();
  $('#setQ').value = '';
  filterSettings('');
  openSheet('#settings');
}
$('#settingsBtn').onclick = openSettings;
$('#setClose').onclick = () => { stopHtPreview(); closeSheets(); };

function openItem(item, on = true) {
  item.classList.toggle('open', on);
  item.querySelector('.set-name').setAttribute('aria-expanded', String(on));
  item.querySelector('.set-more').hidden = !on;
}
// The form that adds to a list stays behind its button until it is wanted.
function showAdd(form, on) {
  const f = document.getElementById(form);
  f.hidden = !on;
  document.querySelector(`#settings [data-add="${form}"]`).hidden = on;
  if (on) f.querySelector('input, textarea')?.focus();
}
function closeAdds() { document.querySelectorAll('#settings [data-add]').forEach((b) => showAdd(b.dataset.add, false)); }
const flipItem = (name) => { const it = name.closest('.set-item'); openItem(it, !it.classList.contains('open')); };
setBody.addEventListener('click', (e) => {
  const nav = e.target.closest('.set-nav');
  if (nav?.dataset.cat) { showSetPage(nav.dataset.cat, 'push'); $('#setBack').focus({ preventScroll: true }); return; }
  if (nav) { if (nav.dataset.open === 'picker') openPicker('main'); else if (nav.dataset.open === 'account') openAccount(); else openProviders(); return; }
  const name = e.target.closest('.set-name'), add = e.target.closest('[data-add]'), close = e.target.closest('[data-add-close]');
  if (name) flipItem(name);
  else if (add) showAdd(add.dataset.add, true);
  else if (close) { const f = close.closest('form'); showAdd(f.id, false); document.querySelector(`#settings [data-add="${f.id}"]`).focus(); }
});
// What a line shows at its right for a setting that is a list or a text.
const setCount = (id, v) => { $(id).textContent = v || 'None'; };
// A line whose button is its value: the button says what is chosen, and reads out as both.
function setValue(btn, text, value, name, act) {
  $(text).textContent = value;
  $(btn).setAttribute('aria-label', `${name}: ${value}. ${act}`);
}
// Settings search (G10): hides what doesn't match via data-search-hide="1", so the
// [hidden] logic on conditional rows stays intact. data-words holds other names a
// setting goes by, including the ones it had before.
function filterSettings(raw) {
  const sheet = $('#settings');
  const q = String(raw || '').trim().toLowerCase();
  $('#setQClear').hidden = !q;
  sheet.querySelectorAll('[data-search-hide]').forEach((n) => n.removeAttribute('data-search-hide'));
  sheet.classList.toggle('searching', !!q);
  if (!q) {
    $('#setEmpty').hidden = true;
    showSetPage();
    return;
  }
  const tokens = q.split(/\s+/);
  const matches = (txt) => { const lo = txt.toLowerCase(); return tokens.every((t) => lo.includes(t)); };
  const hide = (n) => n?.setAttribute('data-search-hide', '1');
  let any = false;
  for (const sec of setSecs) {
    const title = sec.querySelector('.set-head').textContent;
    let hits = 0;
    for (const row of sec.querySelectorAll('.keys > div')) if (matches(`${title} ${row.textContent}`)) hits++; else hide(row);
    for (const it of sec.querySelectorAll('.set-item')) {
      if (!it.hidden && matches(`${title} ${it.textContent} ${it.dataset.words || ''}`)) hits++; else hide(it);
    }
    for (const card of sec.querySelectorAll('.set-card')) if (!card.querySelector('.set-item:not([hidden], [data-search-hide]), .keys > div:not([data-search-hide])')) hide(card);
    if (hits) any = true; else hide(sec);
  }
  $('#setEmpty').hidden = any;
  setBody.scrollTop = 0;
}
$('#setQ').addEventListener('input', (e) => filterSettings(e.target.value));
$('#setQClear').addEventListener('click', () => { $('#setQ').value = ''; filterSettings(''); $('#setQ').focus(); });
$('#setReasoning').onchange = (e) => { S.reasoning = e.target.value; paintEffort(); save(); };
$('#setCapPrice').onchange = (e) => { S.capPrice = e.target.checked; save(); paintSetNav(); };
// Two settings in one menu: Latency, Nitro and Floor are sorts of their own, so they always win over fast.
const hostChoice = () => (['latency', 'nitro', 'floor'].includes(S.routing) ? S.routing : S.fast ? 'fastest' : 'default');
$('#setHosts').onchange = (e) => {
  const v = e.target.value;
  S.routing = ['latency', 'nitro', 'floor'].includes(v) ? v : 'default';
  if (S.routing === 'default') S.fast = v === 'fastest';
  save();
  paintSetNav();
};
$('#setMode').onchange = (e) => { setMode(e.target.value); };
$('#setOverlay').onchange = (e) => { S.overlay = e.target.checked; save(); };
// Two stored settings in one menu: Technical is Verbose with element refs and roles.
$('#setDensity').onchange = (e) => {
  S.technical = e.target.value === 'technical';
  S.density = e.target.value === 'compact' ? 'compact' : 'verbose';
  paintDensity();
  save();
  paintSetNav();
};
// Back at what the model in use gets anyway is 'auto' again, so a later change of provider still decides.
$('#setTotals').onchange = (e) => {
  const on = e.target.checked;
  S.totals = on === totalsAuto() ? 'auto' : on ? 'show' : 'hide';
  paintTotals();
  save();
};
$('#setMemSuggest').onchange = (e) => { S.memSuggest = e.target.checked; save(); };
// Notifications are an optional permission, asked for when the switch goes on
// (a click is the user gesture the request needs). Refused: the switch goes back off.
$('#setNotify').onchange = async (e) => {
  const on = e.target.checked;
  if (on) {
    const ok = await chrome.permissions.request({ permissions: ['notifications'] }).catch(() => false);
    if (!ok) { e.target.checked = false; toast('Notifications weren’t allowed'); return; }
  }
  S.notify = on;
  save();
};
$('#setTrusted').onchange = (e) => { S.trusted = e.target.checked; if (!S.trusted) detachAll().catch(() => {}); save(); };
$('#setCookies').onchange = (e) => { S.cookies = e.target.value; save(); paintSetNav(); };
$('#setSearch').onchange = (e) => { S.search = searchEngine(e.target.value); save(); paintSetNav(); };
$('#setConfirm').onchange = (e) => setPermission(e.target.value);
$('#setRunJs').onchange = (e) => { S.runJs = e.target.checked; save(); };

// ── Settings › Browsing › Realistic typing (humantype.js) ──
const HT_SAMPLE = 'Cells break down glucose into ATP.';
let htPreviewTimer = 0;
function stopHtPreview() {
  if (htPreviewTimer) { clearTimeout(htPreviewTimer); htPreviewTimer = 0; }
  const btn = $('#htTry'), stage = $('#htStage');
  if (btn) btn.textContent = 'Try';
  if (stage) stage.innerHTML = `${esc(HT_SAMPLE)}<span class="ht-caret"></span>`;
}
function paintHumanType() {
  const cfg = cleanHumanType(S.humanType);
  S.humanType = cfg;
  agent.humanType = cfg;
  const r = $('#setHtWpm');
  if (!r) return;
  const sliderVal = Math.max(40, Math.min(200, Math.round(cfg.wpm / 5) * 5));
  r.value = sliderVal;
  const pct = ((sliderVal - 40) / (200 - 40)) * 100;
  r.style.background = `linear-gradient(90deg, var(--fg-strong) ${pct}%, var(--set-line) ${pct}%)`;
  $('#htWpmVal').textContent = cfg.wpm;
  $('#htEst').textContent = formatEstDuration(500, cfg);
  pickRadio('setHtPauses', cfg.pauses);
  pickRadio('setHtTypos', cfg.typos);
  $('#setHtHesit').checked = cfg.hesitations;
  $('#setHtDrafts').checked = cfg.drafts;
  $('#htRevRow').hidden = !cfg.drafts;
  pickRadio('setHtRev', cfg.revisions);
  $('#setHtShortcuts').checked = cfg.shortcuts;
}
function updateHumanType(patch) {
  S.humanType = cleanHumanType({ ...cleanHumanType(S.humanType), ...patch });
  agent.humanType = S.humanType;
  paintHumanType();
  save();
  paintSetNav();
}
$('#setHtWpm').oninput = (e) => {
  const w = Number(e.target.value);
  const cfg = cleanHumanType({ ...S.humanType, wpm: w });
  const pct = ((w - 40) / (200 - 40)) * 100;
  e.target.style.background = `linear-gradient(90deg, var(--fg-strong) ${pct}%, var(--set-line) ${pct}%)`;
  $('#htWpmVal').textContent = cfg.wpm;
  $('#htEst').textContent = formatEstDuration(500, cfg);
};
$('#setHtWpm').onchange = (e) => updateHumanType({ wpm: Number(e.target.value) });
$('#setHtPauses').onchange = (e) => updateHumanType({ pauses: e.target.value });
$('#setHtTypos').onchange = (e) => updateHumanType({ typos: e.target.value });
$('#setHtHesit').onchange = (e) => updateHumanType({ hesitations: e.target.checked });
$('#setHtDrafts').onchange = (e) => updateHumanType({ drafts: e.target.checked });
$('#setHtRev').onchange = (e) => updateHumanType({ revisions: e.target.value });
$('#setHtShortcuts').onchange = (e) => updateHumanType({ shortcuts: e.target.checked });
$('#htTry').onclick = () => {
  if (htPreviewTimer) { stopHtPreview(); return; }
  const cfg = cleanHumanType(S.humanType);
  const ops = planTextOps(HT_SAMPLE, cfg);
  const stage = $('#htStage'), btn = $('#htTry');
  btn.textContent = 'Stop';
  let out = '', idx = 0;
  const draw = (active) => { stage.innerHTML = `${esc(out)}<span class="ht-caret${active ? ' typing' : ''}"></span>`; };
  draw(true);
  const step = () => {
    if (idx >= ops.length) { htPreviewTimer = 0; btn.textContent = 'Try'; draw(false); return; }
    const op = ops[idx++];
    if (op.op === 'char') out += op.ch;
    else if (op.op === 'key' && op.keys === 'Backspace') out = out.slice(0, -1);
    draw(true);
    htPreviewTimer = setTimeout(step, op.op === 'pause' ? op.ms : (op.dwell || 0) + (op.delay || 0));
  };
  htPreviewTimer = setTimeout(step, 160);
};
// Settings › Browsing › Site rules: one row per host, Blocked or Read-only (safety.js).
// ── Settings › Instructions › Scheduled tasks (schedules.js) ──
let schedules = [];
// Every change to the list, one page at a time; fn edits it in place. Sets the alarm to match.
const editSchedules = (fn) => withLock('tuff-schedules', async () => {
  const { schedules: list = [] } = await chrome.storage.local.get('schedules');
  const out = await fn(list);
  await chrome.storage.local.set({ schedules: list });
  schedules = list;
  armSchedules(list);
  queueListSync();
  return out;
});
async function loadSchedules() {
  ({ schedules = [] } = await chrome.storage.local.get('schedules').catch(() => ({})));
  if (!schedules.length) return;
  armSchedules(schedules);
  seeTaskBadge();
}
// A task's page put the badge up and is gone: looking at a panel clears it here, as for a run of its own.
async function seeTaskBadge() {
  if (running || badgeOn || !(await globalThis.chrome?.action?.getBadgeText?.({})?.catch?.(() => ''))) return;
  badgeOn = 'done';
  if (document.hasFocus()) badge('');
}
chrome.storage.onChanged?.addListener((ch, area) => {
  if (area !== 'local' || !ch.schedules || TASK) return;
  schedules = ch.schedules.newValue || [];
  if (document.querySelector('#settings.show')) paintSchedules();
  seeTaskBadge();
});
const openTask = (id) => chrome.tabs.create({ url: chrome.runtime.getURL(`src/panel/sidepanel.html?task=${encodeURIComponent(id)}`), active: false });
function paintSchedules() {
  const box = $('#schedList');
  if (!box) return;
  setCount('#setSchedN', schedules.length);
  box.innerHTML = '';
  for (const s of schedules) {
    const row = el('div', 'mem' + (s.on ? '' : ' off'), `<div class="mem-body"><div class="mem-sites"></div><div class="mem-text"></div><div class="sched-last"></div><div class="sched-acts"><button type="button" class="btn ghost sm">Run now</button><button type="button" class="btn ghost sm" data-edit>Edit</button></div></div>
      <input type="checkbox" class="switch" aria-label="Run this on its schedule"><button type="button" class="mem-del" title="Remove task" aria-label="Remove task">${fa('trash-can')}</button>`);
    row.querySelector('.mem-sites').textContent = [describeSchedule(s), s.url && hostOfUrl(s.url), s.model && modelName(parseRef(s.model).model, parseRef(s.model).backend),
      s.confirm && $(`#schedConfirm option[value="${s.confirm}"]`)?.textContent, s.on && s.next && `next ${schedWhen(s.next)}`].filter(Boolean).join(' · ');
    row.querySelector('.mem-text').textContent = s.prompt;
    const { last } = s;
    const how = { done: '', wait: 'Needs you: ', fail: 'Failed: ' };
    const told = (r) => (r.at ? `${schedWhen(r.at)}: ${how[r.ending] ?? 'Stopped: '}${r.text || 'no answer'}` : 'An earlier run');
    row.querySelector('.sched-last').textContent = last ? told(last) : 'Not run yet';
    const acts = row.querySelector('.sched-acts');
    acts.querySelector('button').onclick = () => { openTask(s.id).then(() => toast('Running in a background tab')).catch((e) => toast(`Couldn’t start it: ${e.message}`)); };
    if (last?.chat) {
      const see = el('button', 'btn ghost sm', 'Open last chat');
      see.type = 'button';
      see.onclick = () => openChat(last.chat);
      acts.appendChild(see);
    }
    acts.querySelector('[data-edit]').onclick = () => editSchedule(s);
    const past = pastRuns(s);
    if (past.length > 1) {
      const box = el('details', 'sched-runs', `<summary>Past runs (${past.length})</summary>`);
      box.open = schedOpen.has(s.id);
      box.ontoggle = () => { if (box.open) schedOpen.add(s.id); else schedOpen.delete(s.id); };
      for (const r of past) {
        const line = el(r.chat ? 'button' : 'div', 'sched-run');
        line.textContent = told(r).replace(/\s+/g, ' ');
        if (r.chat) { line.type = 'button'; line.title = 'Open this run’s chat'; line.onclick = () => openChat(r.chat); }
        box.appendChild(line);
      }
      row.querySelector('.mem-body').appendChild(box);
    }
    const sw = row.querySelector('.switch');
    sw.checked = s.on;
    sw.onchange = () => editSchedules((list) => { const x = list.find((y) => y.id === s.id); if (x) { x.on = sw.checked; x.next = nextRun(x); } }).then(paintSchedules);
    row.querySelector('.mem-del').onclick = () => editSchedules((list) => { const i = list.findIndex((y) => y.id === s.id); if (i >= 0) list.splice(i, 1); }).then(paintSchedules);
    box.appendChild(row);
  }
}
const schedWhen = (t) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const schedOpen = new Set(); // tasks whose past runs are unfolded
let schedEdit = ''; // the task the form is changing, '' for a new one
function paintSchedTimes() {
  const v = $('#schedEvery').value;
  $('#schedDay').hidden = v !== 'week';
  $('#schedTime').hidden = !['day', 'weekday', 'week'].includes(v);
  $('#schedAmount').hidden = $('#schedUnit').hidden = v !== 'gap';
  $('#schedCron').hidden = v !== 'cron';
}
$('#schedEvery').onchange = paintSchedTimes;
// The models to pick from: the ones used or starred, on providers that are connected.
function paintSchedModels(cur = '') {
  const refs = [...new Set([...pickPrefs.starred, ...S.recent])].filter((r) => { const { backend, model } = parseRef(r); return model && isConnected(backend); });
  if (cur && !refs.includes(cur)) refs.unshift(cur);
  const sel = $('#schedModel');
  sel.innerHTML = '<option value="">Your main model</option>';
  for (const r of refs) {
    const { backend, model } = parseRef(r), o = document.createElement('option');
    o.value = r; o.textContent = modelName(model, backend) + (backend === OPENROUTER ? '' : ` (${BACKENDS[backend]?.name || backend})`);
    sel.appendChild(o);
  }
  sel.value = cur;
}
// The form, empty for a new task or filled in to change one.
function fillSched(s = null) {
  schedEdit = s?.id || '';
  $('#schedPrompt').value = s?.prompt || ''; $('#schedUrl').value = s?.url || '';
  $('#schedEvery').value = s?.every || 'day'; $('#schedDay').value = String(s?.day ?? 1); $('#schedTime').value = s?.time || '08:00';
  const gap = gapParts(s?.minutes || 120);
  $('#schedAmount').value = gap.amount; $('#schedUnit').value = gap.unit; $('#schedCron').value = s?.cron || '';
  $('#schedConfirm').value = s?.confirm || '';
  paintSchedModels(s?.model);
  $('#schedSave').textContent = s ? 'Save' : 'Add';
  $('#schedErr').hidden = true;
  paintSchedTimes();
}
function editSchedule(s) { fillSched(s); showAdd('schedForm', true); }
document.querySelector('#settings [data-add="schedForm"]').addEventListener('click', () => fillSched());
$('#schedForm').onsubmit = async (e) => {
  e.preventDefault();
  const r = validateSchedule({ prompt: $('#schedPrompt').value, url: $('#schedUrl').value, every: $('#schedEvery').value, time: $('#schedTime').value, day: $('#schedDay').value,
    amount: $('#schedAmount').value, unit: $('#schedUnit').value, cron: $('#schedCron').value, model: $('#schedModel').value, confirm: $('#schedConfirm').value }, schedEdit ? 0 : schedules.length);
  const err = $('#schedErr');
  err.textContent = r.error || ''; err.hidden = !r.error;
  if (r.error) return;
  const id = schedEdit;
  await editSchedules((list) => {
    const i = id ? list.findIndex((x) => x.id === id) : -1;
    if (i < 0) { list.push({ id: newId(), ...r.entry, on: true, next: nextRun(r.entry), chats: [], runs: [] }); return; }
    // What it has done stays; what the form left out (a time, a model) goes.
    const { on, next, last, chats = [], runs } = list[i];
    list[i] = { id, ...r.entry, on, next: next && sameTimes(list[i], r.entry) ? next : nextRun(r.entry), chats, ...(last ? { last } : {}), ...(runs ? { runs } : {}) };
  });
  fillSched();
  showAdd('schedForm', false);
  paintSchedules();
  toast(`${id ? 'Saved' : 'Scheduled'}: ${describeSchedule(r.entry).toLowerCase()}`);
};
// What this page does when it was opened for a task: run it in a background tab of
// its own, note how it went, and close.
async function runTask() {
  steadyTimers();
  let work = null;
  const finish = async (ending, text) => {
    const old = await editSchedules((list) => {
      const s = list.find((x) => x.id === TASK);
      if (!s) return [];
      const before = pastRuns(s);
      s.last = { at: Date.now(), ending, text: String(text || '').trim().slice(0, 1500), ...(chatId ? { chat: chatId } : {}) };
      s.chats = [...new Set([...(chatId ? [chatId] : []), ...(s.chats || [])])];
      s.runs = [{ ...s.last, text: s.last.text.slice(0, 200) }, ...before].slice(0, KEEP_CHATS);
      return s.chats.splice(KEEP_CHATS);
    });
    const { chats = [] } = await chrome.storage.local.get('chats');
    for (const id of old) if (!chats.find((c) => c.id === id)?.starred) await deleteChat(id);
  };
  try {
    // Its next time first, so a page that dies isn't opened again and again.
    const task = await editSchedules((list) => { const s = list.find((x) => x.id === TASK); if (s) s.next = nextRun(s); return s && { ...s }; });
    if (!task) return;
    document.title = `TuffAgent: ${task.prompt.slice(0, 60)}`;
    S.memSuggest = false;
    agent.follow = false;
    // The task's own model and permission, for this page only: it never writes the settings.
    if (task.model) {
      const own = parseRef(task.model);
      if (!isConnected(own.backend)) { await finish('fail', `Its model is on ${BACKENDS[own.backend]?.name || own.backend}, which isn’t connected.`); return; }
      S.backend = own.backend; S.model = own.model;
    }
    if (task.confirm) S.confirm = task.confirm;
    if (!isConnected(S.backend) || !S.model) { await finish('fail', 'TuffAgent has no plan or model to run on.'); return; }
    await Promise.all([loadMemory(), loadContextFiles(), Promise.race([loadModels().catch(() => {}), new Promise((r) => setTimeout(r, 8000))])]);
    paintModel();
    work = await chrome.tabs.create({ url: task.url || 'about:blank', active: false });
    for (let i = 0; i < 60 && (await chrome.tabs.get(work.id)).status !== 'complete'; i++) await new Promise((r) => setTimeout(r, 250));
    await setLockedTab(work.id);
    chatMeta = metaOf({ name: `${task.prompt.replace(/\s+/g, ' ').slice(0, 70)} (scheduled)` });
    taskNote = scheduleNote(task, confirmChoice() === 'off');
    const limit = setTimeout(stop, TASK_LIMIT_MS);
    await send(task.prompt);
    await runEnded;
    clearTimeout(limit);
    const answer = messages.findLast((m) => m.role === 'assistant' && typeof m.content === 'string' && m.content.trim())?.content;
    const needs = lastEnding === 'wait' && messages.findLast((m) => m._wait)?._wait.needed_from_user;
    await finish(lastEnding, needs || (lastEnding === 'fail' && chatLog.findLast((e) => e.type === 'error')?.message) || answer);
  } catch (e) {
    await finish('fail', String(e?.message || e)).catch(() => {});
  } finally {
    // Waiting on the user (a sign-in): its tab stays for them.
    if (work && lastEnding !== 'wait') await chrome.tabs.remove(work.id).catch(() => {});
    const me = await chrome.tabs.getCurrent().catch(() => null);
    if (me) chrome.tabs.remove(me.id).catch(() => {}); else window.close();
  }
}
// ── Companion: a sheet of its own (companionbg.js holds the connection and what is stored) ──
let companionPort = null, companionShown = '', companionLate = 0, companionNow = null, asksDone = false;
let companionKnown = false; // whether it was ever turned on here
chrome.storage.local.get('companion').then(({ companion }) => {
  companionKnown = !!companion;
  setSignIcon(managersIn(companion));
  // For the dot on its button: from then on the background script says when anything changes.
  if (companion?.on && !BRIDGED) tellCompanion({ op: 'status' });
}).catch(() => {});
chrome.storage.onChanged?.addListener((ch, area) => {
  if (area !== 'local' || !ch.companion || BRIDGED) return;
  const c = ch.companion.newValue;
  companionKnown = !!c;
  setSignIcon(managersIn(c));
  if (c?.on && !companionPort) tellCompanion({ op: 'status' });
  else if (!c?.on && !companionPort) { $('#companionDot').hidden = $('#companionConnDot').hidden = true; }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && companionNow?.on && !companionPort && !BRIDGED) tellCompanion({ op: 'status' });
});
// Until when what the copied command installs is waited for.
let companionDue = 0, companionUpdating = false, companionOld = false, companionTold = false;
const companionAsked = [];
// Says something to it, and says it again on a new connection if nothing comes back: Tuff
// puts the background script to sleep without closing the port. Each can safely be said twice.
function tellCompanion(m, again = true) {
  if (again) companionAsked.push(m);
  try { companionLink().postMessage(m); } catch { companionPort = null; }
  clearTimeout(companionLate);
  companionLate = setTimeout(() => {
    try { companionPort?.disconnect(); } catch {}
    companionPort = null;
    if (again) for (const x of companionAsked.splice(0)) tellCompanion(x, false);
  }, 2000);
}
// How it stands is asked again while its sheet is open, or it is waited for: it may just have been installed.
let companionTick = 0;
setInterval(() => {
  const due = companionDue > Date.now();
  if (document.hidden || !companionNow?.on || companionAsked.length || !(due || $('#companion').classList.contains('show'))) return;
  // An older one still runs after its file was replaced, until it is started again.
  tellCompanion({ op: due && companionNow.state === 'connected' && ++companionTick % 2 ? 'again' : 'status' });
}, 3000);
function companionLink() {
  if (companionPort) return companionPort;
  companionPort = chrome.runtime.connect({ name: 'companion' });
  companionPort.onMessage.addListener((m) => { clearTimeout(companionLate); companionAsked.length = 0; if (m.error) toast(m.error, 4000); else if (m.status) paintCompanion(m.status); });
  companionPort.onDisconnect.addListener(() => { companionPort = null; });
  return companionPort;
}
const COMPANION_STATES = {
  connecting: () => 'Connecting…',
  connected: () => 'Connected.',
  missing: () => 'Not installed yet, or not for this browser.',
  lost: (s) => `Lost the connection${s.error ? `: ${s.error}` : ''}. Trying again.`,
  ungranted: () => 'The browser no longer lets TuffAgent talk to the companion. Some browsers forget this when they or the extension restart.',
  blocked: () => 'Allowed. Connecting can take a minute or two the first time.',
  version: (s) => (s.older ? 'The companion is too old for this version of TuffAgent.' : 'TuffAgent is too old for this companion. Update TuffAgent.'),
};
// The same in a word or two, at the right of a line.
const COMPANION_WORDS = { connecting: 'Connecting…', connected: 'Connected', missing: 'Not installed', lost: 'Reconnecting…', ungranted: 'Needs permission', blocked: 'Connecting…', version: 'Out of date' };
const SYSTEM = systemOf(navigator.userAgent);
const TERMINALS = {
  mac: ['Terminal', 'To open Terminal, press ⌘ Space, type Terminal and press Return. Then paste the command and press Return.'],
  windows: ['PowerShell', 'To open PowerShell, press the Windows key, type PowerShell and press Enter. Then paste the command and press Enter.'],
  linux: ['a terminal', 'On most systems Ctrl Alt T opens a terminal. Paste the command there and press Enter.'],
};
function paintCompanion(s) {
  const was = companionNow;
  companionNow = s;
  const here = s.on && s.state === 'connected';
  // A connection that is lost for a moment, or being made, says nothing new.
  if (!s.on || !['connecting', 'lost'].includes(s.state)) companionOld = isOutdated(s, SYSTEM);
  // TuffAgent was updated and it wasn't yet.
  if (shouldUpdate(s) && !companionTold) { companionTold = true; tellCompanion({ op: 'update' }); }
  const old = companionOld, name = old ? 'Companion: update available' : 'Companion';
  $('#companionDot').hidden = !old;
  $('#companionConnDot').hidden = !here || old;
  $('#companionBtn').title = name;
  $('#companionBtn').setAttribute('aria-label', name);
  if (here && !old && companionDue) { companionDue = 0; toast(companionUpdating ? 'The companion is up to date' : 'The companion is connected'); welcomeCompanion(s); }
  const due = companionDue > Date.now();
  const now = JSON.stringify([s, due]);
  if (now === companionShown) return;
  companionShown = now;
  $('#setCompanion').checked = s.on;
  if (s.on) $('#compAd').hidden = true;
  $('#companionStateN').textContent = s.on ? COMPANION_WORDS[s.state] || '' : 'Off';
  $('#companionRow').dataset.is = here ? 'on' : s.on && ['ungranted', 'version'].includes(s.state) ? 'warn' : '';
  setValue('#setCompanionBtn', '#setCompanionName', s.on ? (old ? 'Update available' : COMPANION_WORDS[s.state] || 'On') : 'Off', 'Companion', 'Open the companion');
  setValue('#setBitwardenBtn', '#setBitwardenName', s.bw?.on ? 'On' : 'Off', 'Bitwarden', 'Open the companion');
  setValue('#setLoginsBtn', '#setLoginsName', s.op.on ? s.op.name || s.op.account || 'On' : 'Off', '1Password', 'Open the companion');
  paintSetNav();
  $('#companionUpdate').hidden = !old;
  // The command, to install it.
  // Turned off after it was set up, its switch is what turns it on again.
  const setup = s.on ? (due && !old && !companionUpdating) || ['missing', 'blocked'].includes(s.state) : !companionKnown;
  $('#companionSetup').hidden = !setup;
  $('#companionRow').hidden = !s.on && setup;
  $('#companionFlip').hidden = s.on || !setup;
  $('#companionHead').textContent = `Paste this into ${TERMINALS[SYSTEM][0]}`;
  $('#companionCmd').textContent = installCommand(SYSTEM, chrome.runtime.id);
  $('#companionHow').textContent = TERMINALS[SYSTEM][1];
  const line = $('#companionState');
  line.hidden = !s.on || ((here || old) && !due);
  line.classList.toggle('busy', due);
  line.lastElementChild.textContent = due ? (companionUpdating ? `Paste it into ${TERMINALS[SYSTEM][0]}` : 'Waiting for the command to finish. The rest happens by itself.') : COMPANION_STATES[s.state]?.(s) || '';
  $('#companionAllow').hidden = !(s.on && s.state === 'ungranted');
  $('#companionMore').hidden = setup || (s.on && s.state === 'version');
  $('#companionMore').inert = !s.on;
  // 1Password
  $('#setLogins').checked = s.op.on;
  $('#loginsMore').hidden = !s.op.on;
  $('#loginsKeep').checked = s.op.keep === true;
  if (document.activeElement !== $('#loginsAccount') && (!was || was.op.name !== s.op.name || !$('#loginsAccount').value)) $('#loginsAccount').value = s.op.name || s.op.account;
  paintLoginsTest();
  paintVaults();
  $('#setBitwarden').checked = !!s.bw?.on;
  $('#bitwardenRow').hidden = !s.can?.includes('bitwarden') && !s.bw?.on;
  paintBitwarden();
  $('#raycastRow').hidden = !s.can?.includes('raycast');
  // Asked once it can answer: as the sheet opens, or when the companion connects under it.
  if (!here || !$('#companion').classList.contains('show')) asksDone = false;
  else if (!asksDone) { asksDone = true; checkBitwarden(); checkRaycast(); }
  paintLocal();
  paintSums();
  paintMap();
  // Raycast's agent goes with Raycast's own row, where there is one.
  const paired = $('#raycastPaired'), wasOpen = new Set([...document.querySelectorAll('#companionList .set-item.open')].map((x) => x.dataset.id));
  const own = $('#raycastRow').hidden ? [] : s.agents.filter((a) => appOf(a.name) === 'raycast'), rest = s.agents.filter((a) => !own.includes(a)).sort((a, b) => b.at - a.at);
  const since = (a) => `Allowed ${new Date(a.at).toLocaleDateString([], { dateStyle: 'medium' })}`;
  const truster = (a) => {
    const line = el('label', 'set-line', '<span class="set-two"><b>Trust it</b><small>Its tasks follow your Permission setting, signing in included. Paying still asks you.</small></span><input type="checkbox" class="switch">');
    const box = line.querySelector('input');
    box.checked = a.trusted;
    box.setAttribute('aria-label', `Trust ${agentLabel(a.name)}`);
    box.onchange = () => tellCompanion({ op: 'trust', id: a.id, on: box.checked });
    return line;
  };
  const freer = (a) => {
    const line = el('label', 'set-line', '<span class="set-two"><b>Work without asking</b><small>For its tasks only, whatever Permission is on. Paying still asks you.</small></span><input type="checkbox" class="switch">');
    const box = line.querySelector('input');
    box.checked = a.free;
    box.setAttribute('aria-label', `Let ${agentLabel(a.name)} work without asking`);
    box.onchange = () => tellCompanion({ op: 'free', id: a.id, on: box.checked });
    return line;
  };
  const payer = (a) => {
    const line = el('label', 'set-line', '<span class="set-two"><b>Approve payments in its app</b><small>It asks you every time. Off, you approve them here.</small></span><input type="checkbox" class="switch">');
    const box = line.querySelector('input');
    box.checked = a.pays;
    box.setAttribute('aria-label', `Approve payments in ${agentLabel(a.name)}`);
    box.onchange = () => tellCompanion({ op: 'pays', id: a.id, on: box.checked });
    return line;
  };
  const remover = (a, text) => {
    const line = el('div', 'comp-paired', '<span></span><button type="button" class="btn ghost sm">Remove</button>');
    line.firstChild.textContent = text;
    line.lastChild.setAttribute('aria-label', `Remove ${agentLabel(a.name)}`);
    line.lastChild.onclick = () => tellCompanion({ op: 'forget', id: a.id });
    return line;
  };
  paired.replaceChildren(...own.map((a) => remover(a, since(a))));
  $('#companionNone').hidden = rest.length > 0;
  $('#companionList').replaceChildren(...rest.map((a) => {
    const row = el('div', 'set-item', `<div class="set-line"><button type="button" class="set-name" aria-expanded="false">${agentIcon(a.name, 'set-app')}<span class="set-two"><b></b><small></small></span>${fa('chevron-right')}</button></div><div class="set-more" hidden></div>`);
    row.dataset.id = a.id;
    row.querySelector('b').textContent = agentLabel(a.name);
    row.querySelector('small').textContent = a.free ? 'Works without asking' : a.trusted ? 'Trusted' : since(a);
    row.querySelector('.set-more').append(truster(a), freer(a), payer(a), remover(a, 'If you remove it, it has to ask you again.'));
    if (wasOpen.has(a.id)) openItem(row);
    return row;
  }));
}
// What each app's row says under its name.
function paintSums() {
  const { op = {}, bw } = companionNow || {};
  $('#loginsSum').textContent = !op.on ? 'Off' : [op.name || op.account || 'No account chosen', op.vaults && `${op.vaults.length} vault${op.vaults.length === 1 ? '' : 's'}`].filter(Boolean).join(', ');
  $('#bitwardenSum').textContent = !bw?.on ? 'Off' : { missing: 'Not installed', out: 'Not logged in', locked: 'Locked', unlocked: 'Unlocked' }[bitwardenNow?.state] || 'On';
  $('#raycastSum').textContent = raycastNow?.added ? 'On' : 'Off';
}
function paintMap() {
  const s = companionNow, box = $('#companionMap');
  if (!s) return;
  const setup = !$('#companionSetup').hidden;
  const sides = mapSides({ agents: s.agents, raycast: s.can?.includes('raycast') || (setup && SYSTEM === 'mac') ? !!raycastNow?.added : null, bitwarden: setup || !$('#bitwardenRow').hidden, op: s.op.on, bw: !!s.bw?.on, live: s.on && s.state === 'connected', setup });
  box.classList.toggle('setup', setup);
  box.classList.toggle('waiting', setup && companionDue > Date.now());
  const now = JSON.stringify(sides);
  if (box.dataset.shown === now) return;
  box.dataset.shown = now;
  box.innerHTML = companionMap(sides);
  box.setAttribute('aria-label', setup ? 'Agents like Claude Code and T3 Code connect to TuffAgent, which connects to 1Password and Bitwarden.' : mapWords(sides));
}
function openCompanion() {
  document.querySelectorAll('#companion .set-item').forEach((it) => openItem(it, false));
  $('#loginsState').textContent = '';
  companionShown = '';
  asksDone = false;
  tellCompanion({ op: 'status' });
  openSheet('#companion');
}
$('#companionBtn').onclick = $('#setCompanionBtn').onclick = $('#setLoginsBtn').onclick = $('#setBitwardenBtn').onclick = openCompanion;
$('#companionClose').onclick = () => closeSheets();
$('#companionFlip').onclick = () => $('#setCompanion').click();
$('#companion .set-body').addEventListener('click', (e) => { const name = e.target.closest('.set-name'); if (name) flipItem(name); });
// macOS, Windows and Linux: elsewhere there is nothing to install.
$('#companionBtn').hidden = $('#setCompanionRow').hidden = $('#setLoginsRow').hidden = $('#setBitwardenRow').hidden = !COMPANION;
const askNative = () => chrome.permissions.request({ permissions: ['nativeMessaging'] }).catch(() => false);
const NOT_ALLOWED = 'The browser wasn’t allowed to talk to the companion';
$('#companionAllow').onclick = async () => {
  if (await askNative()) tellCompanion({ op: 'status' });
  else toast(NOT_ALLOWED, 3200);
};
// Copies the command and turns the companion on, so that running it is all that is left to do.
$('#companionCopy').onclick = $('#companionUpdateBtn').onclick = async (e) => {
  companionUpdating = e.currentTarget.id === 'companionUpdateBtn';
  // Both asked for from the click itself, before anything is awaited.
  const copied = navigator.clipboard.writeText($('#companionCmd').textContent).then(() => true, () => false), allowed = askNative();
  if (companionUpdating) toast(await copied ? 'Copied' : 'Couldn’t copy the command. Try again');
  else toast(await copied ? 'Copied. Now paste it into ' + TERMINALS[SYSTEM][0] : 'Couldn’t copy. Select the command to copy it yourself', 3200);
  if (!(await allowed)) { toast(NOT_ALLOWED, 3200); return; }
  companionDue = Date.now() + 15 * 60e3;
  tellCompanion({ op: 'set', on: true });
};
$('#setCompanion').onchange = async (e) => {
  const on = e.target.checked;
  // Asked for from the click itself, before anything is awaited (Firefox).
  const ok = on ? await askNative() : true;
  if (!ok) { e.target.checked = false; toast(`Not turned on: ${NOT_ALLOWED[0].toLowerCase()}${NOT_ALLOWED.slice(1)}`, 3200); return; }
  companionDue = 0;
  tellCompanion({ op: 'set', on });
  if (!on) chrome.permissions.remove({ permissions: ['nativeMessaging'] }).catch(() => {});
};

// ── 1Password, in the same sheet ──
let loginsFound = [], loginsAgain = 0;
const canFind = () => !!companionNow?.can?.includes('accounts');
// With no account given, the button looks for one.
function paintLoginsTest() {
  const typed = $('#loginsAccount').value.trim();
  $('#loginsTest').textContent = typed || !canFind() ? 'Test' : 'Find it';
  $('#loginsTest').disabled = !companionNow?.can?.includes('1password') || !(typed || canFind());
}
function saveLogins(on, { id = '', name = '' } = {}, vaults) {
  clearTimeout(loginsAgain);
  $('#loginsState').textContent = '';
  tellCompanion({ op: '1password', on, account: id, name, ...(vaults !== undefined ? { vaults } : {}) });
}
$('#loginsKeep').onchange = (e) => { const { on, account = '', name = '' } = companionNow?.op || {}; tellCompanion({ op: '1password', on, account, name, keep: e.target.checked }); };
// Which vaults it may use. Known once 1Password has answered; until then, the ones picked before.
let vaultsKnown = null; // { account, names: [{ id, name }] }
function paintVaults() {
  const box = $('#loginsVaults'), op = companionNow?.op || {}, picked = op.vaults;
  const names = vaultsKnown?.account === op.account ? vaultsKnown.names : picked || [];
  const can = companionNow?.can?.includes('vaults');
  $('#loginsOther').hidden = !op.account || !canFind();
  box.hidden = !can || !op.account || !(picked || names.length > 1);
  if (box.hidden) return;
  box.querySelector('summary span').textContent = picked ? `Uses only ${picked.map((v) => v.name).join(', ')}` : 'Uses every vault';
  const list = box.querySelector('div');
  list.innerHTML = '';
  for (const v of names) {
    const line = list.appendChild(el('label', 'mcp-tool')), tick = line.appendChild(el('input'));
    tick.type = 'checkbox'; tick.checked = !picked || picked.some((p) => p.id === v.id);
    line.append(v.name || v.id);
    tick.onchange = () => {
      const now = names.filter((_, i) => list.querySelectorAll('input')[i].checked);
      if (!now.length) { tick.checked = true; toast('Leave at least one vault, or turn 1Password off'); return; }
      // Every one ticked is no limit, so a vault made later counts too.
      saveLogins(op.on, { id: op.account, name: op.name }, now.length === names.length && names === vaultsKnown?.names ? null : now);
    };
  }
}
// What is in the field: an account that was found, or a name the user typed.
function typedLogin() {
  const name = $('#loginsAccount').value.trim(), op = companionNow?.op;
  return loginsFound.find((a) => a.label === name) || (op?.name === name ? { id: op.account, name } : { id: name, name });
}
function useLogin(a) {
  $('#loginsPick').hidden = true;
  $('#loginsNamed').hidden = false;
  $('#loginsAccount').value = a.label;
  saveLogins(true, { id: a.id, name: a.label });
  testLogins();
}
// Reads the account's name from the 1Password app, so that nobody has to type it.
async function findLogins() {
  const say = $('#loginsState'), pick = $('#loginsPick'), op = companionNow?.op;
  // Looking for another, the one in use stays until one is picked.
  saveLogins(true, op?.account ? { id: op.account, name: op.name } : {});
  openItem($('#loginsRow'));
  $('#loginsMore').hidden = false;
  pick.hidden = true;
  $('#loginsNamed').hidden = false;
  say.textContent = `Looking for your account…${SYSTEM === 'mac' ? ' If your Mac asks about data from other apps, press Allow.' : ''}`;
  try {
    const { accounts } = await askLogins('accounts');
    // Two of the same name are told apart by their address.
    loginsFound = accounts.map((a) => ({ ...a, label: accounts.some((b) => b !== a && b.name === a.name) ? `${a.name} (${a.address || a.id})` : a.name }));
  } catch (e) {
    loginsFound = [];
    say.textContent = `${e.message} You can also type the account’s name, as at the top of 1Password’s sidebar.`;
    return;
  }
  if (loginsFound.length === 1) { useLogin(loginsFound[0]); return; }
  pick.replaceChildren(new Option('Choose an account', ''), ...loginsFound.map((a, i) => new Option(a.label, i)));
  pick.hidden = false;
  $('#loginsNamed').hidden = true;
  say.textContent = 'You have more than one account. Which should TuffAgent use?';
}
async function testLogins() {
  const say = $('#loginsState'), btn = $('#loginsTest');
  clearTimeout(loginsAgain);
  btn.disabled = true;
  if (!/^In 1Password/.test(say.textContent)) say.textContent = 'Waiting for 1Password…';
  try { const { vaults, names } = await askLogins('check'); vaultsKnown = { account: companionNow?.op.account, names: names || [] }; paintVaults(); say.textContent = `Works: ${vaults} vault${vaults === 1 ? '' : 's'}.`; }
  catch (e) {
    // Turned on over there, it goes on by itself.
    const off = e.code === 'off' && $('#setLogins').checked && $('#companion').classList.contains('show');
    say.textContent = off ? 'In 1Password, open Settings › Developer and turn on “Integrate with 1Password SDKs”. This goes on by itself once you have.' : e.message;
    if (off) loginsAgain = setTimeout(testLogins, 3000);
  }
  paintLoginsTest();
}
// Just installed: 1Password is set up too, where it is on this computer and hasn't been already.
function welcomeCompanion(s) {
  if (s.onepassword && !s.op.on && !s.op.account && $('#companion').classList.contains('show')) findLogins();
}
$('#setLogins').onchange = (e) => {
  const on = e.target.checked, a = typedLogin();
  if (on) openItem($('#loginsRow'));
  if (on && !a.id && canFind()) findLogins(); else saveLogins(on, a);
};
$('#loginsAccount').onchange = () => saveLogins($('#setLogins').checked, typedLogin());
$('#loginsAccount').oninput = paintLoginsTest;
$('#loginsOther').onclick = findLogins;
$('#loginsPick').onchange = (e) => { const a = loginsFound[e.target.value]; if (a) useLogin(a); };
$('#loginsTest').onclick = () => {
  const a = typedLogin();
  if (!a.id) { findLogins(); return; }
  saveLogins(true, a);
  testLogins();
};

// ── Bitwarden, in the same sheet: its own command-line tool, which the companion runs ──
let bitwardenNow = null, bitwardenAgain = 0, bitwardenBusy = ''; // { state: missing | out | locked | unlocked, email, said? }
const TERMINAL = TERMINALS[SYSTEM][0];
const BITWARDEN_STATES = {
  missing: () => `Install Bitwarden’s command-line tool, then run <code>bw login</code> in ${TERMINAL}. This goes on by itself. <a class="set-link" href="https://bitwarden.com/help/cli/#download-and-install" target="_blank" rel="noopener">How to install it</a>`,
  out: () => `Run <code>bw login</code> in ${TERMINAL} to log in. This goes on by itself once you have.`,
  locked: () => 'Locked. Type your master password, or leave it empty to use the Bitwarden app’s fingerprint unlock.',
  unlocked: () => 'Unlocked until you quit the browser or leave it unused for an hour.',
};
function paintBitwarden() {
  const on = !!companionNow?.bw?.on, state = bitwardenNow?.state, say = $('#bitwardenState');
  $('#bitwardenMore').hidden = !on;
  $('#bitwardenForm').hidden = state !== 'locked';
  $('#bitwardenUnlock').disabled = $('#bitwardenPass').disabled = !!bitwardenBusy;
  $('#bitwardenLock').hidden = state !== 'unlocked';
  if (bitwardenBusy || bitwardenNow?.said) say.textContent = bitwardenBusy || bitwardenNow.said;
  else say.innerHTML = BITWARDEN_STATES[state]?.() || '';
  paintSums();
  paintMap();
}
async function askBitwarden(method, params, busy) {
  clearTimeout(bitwardenAgain);
  bitwardenBusy = busy;
  paintBitwarden();
  try { bitwardenNow = await askLogins(method, { ...params, from: 'bitwarden' }); }
  catch (e) { bitwardenNow = { state: ['locked', 'wrong'].includes(e.code) ? 'locked' : e.code === 'out' || e.code === 'missing' ? e.code : '', ...(['locked', 'out', 'missing'].includes(e.code) ? {} : { said: e.message }) }; }
  bitwardenBusy = '';
  paintBitwarden();
}
async function checkBitwarden() {
  if (!companionNow?.bw?.on || bitwardenBusy) return;
  await askBitwarden('status', {}, bitwardenNow ? '' : 'Looking for Bitwarden…');
  // Installed or logged in to over there, it goes on by itself.
  if (['missing', 'out'].includes(bitwardenNow.state) && $('#companion').classList.contains('show')) bitwardenAgain = setTimeout(checkBitwarden, 4000);
}
$('#setBitwarden').onchange = async (e) => {
  const on = e.target.checked;
  clearTimeout(bitwardenAgain);
  bitwardenNow = null;
  companionNow = { ...companionNow, bw: { on } };
  tellCompanion({ op: 'bitwarden', on });
  if (on) openItem($('#bitwardenRow'));
  paintBitwarden();
  await checkBitwarden();
  if (bitwardenNow?.state === 'locked') $('#bitwardenPass').focus();
};
$('#bitwardenForm').onsubmit = (e) => {
  e.preventDefault();
  const password = $('#bitwardenPass').value;
  $('#bitwardenPass').value = '';
  askBitwarden('unlock', password ? { password } : {}, password ? 'Unlocking…' : 'Waiting for the Bitwarden app…').then(() => { if (!password && bitwardenNow.state === 'locked' && !bitwardenNow.said) { bitwardenNow.said = 'The Bitwarden app didn’t unlock it. Type your master password.'; paintBitwarden(); } if (bitwardenNow.state === 'locked') $('#bitwardenPass').focus(); });
};
$('#bitwardenLock').onclick = async () => { await askLogins('lock', { from: 'bitwarden' }).catch(() => {}); checkBitwarden(); };

// ── Raycast, in the same sheet: a folder of commands for it, which the companion makes ──
let raycastNow = null; // { here, added, folder }
function paintRaycast(said = '') {
  const r = raycastNow;
  $('#setRaycast').checked = !!r?.added;
  $('#raycastMore').hidden = !r?.added;
  $('#raycastFolder').textContent = r?.folder || '';
  $('#raycastState').textContent = said || (r && !r.here && !r.added ? 'Raycast isn’t in your Applications folder.' : '');
  paintSums();
  paintMap();
}
async function askRaycast(method) {
  try { raycastNow = await askLogins(method, { from: 'raycast' }); paintRaycast(); } catch (e) { paintRaycast(e.message); }
}
const checkRaycast = () => { if (companionNow?.can?.includes('raycast')) askRaycast('status'); };
$('#setRaycast').onchange = (e) => { openItem($('#raycastRow')); askRaycast(e.target.checked ? 'add' : 'remove'); };
$('#raycastCopy').onclick = () => navigator.clipboard.writeText(raycastNow?.folder || '').then(() => toast('Copied the folder'), () => toast('Couldn’t copy. Select it to copy it yourself', 3200));
$('#raycastHow').textContent = SYSTEM === 'mac' ? 'In the window that opens, press ⌘ ⇧ G, paste it and press Return.' : 'Paste it at the top of the window that opens.';

// What this page does when an agent started it: works in a background tab of its own,
// tells the agent how it stands, takes its orders, and closes.
async function runBridged() {
  steadyTimers();
  let ask = null, give = null, nod = null, vault = '', code = null, take = null, reply = null, work = null, stopped = false, ended = null;
  const report = () => {
    if (ended) return;
    const step = chatLog.findLast((e) => e.type === 'tool' && e.label && !e.auto);
    link.say({
      status: hold ? 'paused' : ask ? ask.kind : running ? 'running' : 'starting',
      ask: hold ? { kind: 'paused', key: `hold${holdSeq}`, text: '' } : ask,
      step: step ? plainLabel(step.label) : '', steps: chatLog.filter((e) => e.type === 'tool' && !e.auto).length,
      cost: spent(), seconds: worked(), plan: plan.items.map((x) => ({ text: x.text, status: x.status })),
      // A password manager that has kept it waiting, so that the agent can tell the user.
      vault,
      // A form that waits for a code the site sent: { key, site, since }. Never the code.
      code: hold ? null : code,
    });
  };
  // This chat's runs so far: a run that asked for help goes on in a second one.
  const sum = (k) => chatLog.reduce((n, e) => n + (e.type === 'end' ? (k === 'cost' ? (e.cost || 0) + (e.consult?.cost || 0) : e.ms || 0) : 0), 0);
  const spent = () => sum('cost') + (live ? live.cost + live.consult.cost : 0);
  const worked = () => Math.round((sum('ms') + (live ? liveMs() : 0)) / 1000);
  // Never while the user has the page, or is asked to do something on it: they may be typing a password.
  const mayLook = () => { if (!running || hold) throw new Error(running ? 'The user has the page right now, so it can’t be shown.' : 'There is no picture: it isn’t working on a page right now.'); };
  const link = runLink(BRIDGED, async (o) => {
    if (o.op === 'look') { mayLook(); const seen = await (o.goods ? goodsView() : runView()); mayLook(); return seen; }
    if (o.op === 'stop') { stopped = true; reply?.(null); stop(); }
    else if (o.op === 'pause') { if (!hold && !takeOver('agent')) throw new Error('There is nothing to pause right now.'); }
    else if (o.op === 'resume') { if (!hold) throw new Error('It isn’t paused.'); letGo(); }
    else if (o.op === 'untrust') bridge.distrust();
    else if (o.op === 'approve') {
      // Checked here again: another question may have come up since.
      if (hold || !nod || !ask?.answerable || ask.key !== o.key) throw new Error('That isn’t being asked any more, or only the user can answer it in the browser.');
      nod(o.ok === true, o.fill);
    }
    else if (o.op === 'code') {
      if (hold || !take || code?.key !== o.key) throw new Error('No code is being waited for any more.');
      take(o.said, o.code);
    }
    else if (o.op === 'answer' && give) give(answersFrom(ask.questions, o.answers));
    else if ((o.op === 'answer' || o.op === 'steer') && reply) reply(o.text || o.answers.filter(Boolean).join('\n'));
    else if (o.op === 'answer') throw new Error('It isn’t asking anything right now.');
    else if (o.op === 'steer') { if (!running) throw new Error('It is still starting. Try again in a moment.'); queueSteer(o.text); }
    // What the agent gets back says how it stands after this.
    return new Promise((r) => setTimeout(() => { report(); r(); }, 60));
  });
  const spec = await link.spec;
  if (!spec) { window.close(); return; }
  const me = await chrome.tabs.getCurrent().catch(() => null);
  agent.goods = [];
  bridge = {
    by: spec.by,
    trusted: spec.trusted === true,
    free: spec.trusted === true && spec.free === true,
    pays: spec.trusted === true && spec.pays === true,
    distrust() { this.trusted = this.free = this.pays = false; if (ask) ask.answerable = false; nod = null; take?.('none'); },
    answerer: (fn) => { give = fn; },
    nodder: (fn) => { if (bridge.trusted) nod = fn; },
    async waitsFor(name, fn) {
      const slow = setTimeout(() => { vault = name; report(); }, VAULT_SLOW_MS);
      try { return await fn(); } finally { clearTimeout(slow); if (vault) { vault = ''; report(); } }
    },
    // The code the agent finds for a sign-in, or ''. Not waited on for long unless it says it is looking.
    codeFor: (about, signal) => new Promise((done) => {
      const end = (v = '') => { clearTimeout(timer); signal.removeEventListener('abort', stop); code = take = null; report(); done(v); };
      const stop = () => end();
      let timer = setTimeout(end, CODE_ASK_MS, '');
      if (signal.aborted) { end(); return; }
      signal.addEventListener('abort', stop);
      code = { key: newId(), ...about };
      take = (said, value) => { if (said !== 'looking') { end(said ? '' : value); return; } clearTimeout(timer); timer = setTimeout(end, CODE_MS, ''); };
      report();
    }),
    async during(kind, about, fn) {
      ask = { kind, key: newId(), ...about, ...(kind === 'approval' ? { answerable: bridge.trusted && about.answerable === true } : {}) };
      report();
      // An approval is the user's: this tab comes forward for it, and goes back after.
      const [was] = kind === 'approval' && me ? await chrome.tabs.query({ active: true, windowId: me.windowId }).catch(() => []) : [];
      if (was && was.id !== me.id) {
        await chrome.tabs.update(me.id, { active: true }).catch(() => {});
        chrome.windows.update(me.windowId, { drawAttention: true }).catch(() => {});
      }
      try { return await fn(); }
      finally {
        ask = give = nod = null;
        report();
        if (was && was.id !== me.id && (await chrome.tabs.get(me.id).catch(() => null))?.active) await chrome.tabs.update(was.id, { active: true }).catch(() => {});
      }
    },
  };
  // A stop that came before the run could be aborted is made good here.
  const ticking = setInterval(() => { if (stopped && running) stop(); report(); }, 1000);
  let out = { status: 'failed', error: '' };
  try {
    document.title = `TuffAgent: ${spec.prompt.slice(0, 60)}`;
    S.memSuggest = false;
    Object.assign(S, tighten(S, spec.limits));
    agent.follow = false;
    if (!isConnected(S.backend) || !S.model) { out.error = 'TuffAgent isn’t set up yet. The user has to choose a plan or connect a model in it.'; return; }
    await Promise.all([loadMemory(), loadContextFiles(), Promise.race([loadModels().catch(() => {}), new Promise((r) => setTimeout(r, 8000))])]);
    paintModel();
    work = await chrome.tabs.create({ url: spec.url || 'about:blank', active: false, ...(me ? { windowId: me.windowId } : {}) });
    for (let i = 0; i < 60 && !stopped && (await chrome.tabs.get(work.id)).status !== 'complete'; i++) await new Promise((r) => setTimeout(r, 250));
    await setLockedTab(work.id);
    chatMeta = metaOf({ name: `${spec.prompt.replace(/\s+/g, ' ').slice(0, 70)} (${spec.by})` });
    taskNote = runNote(spec, freeRun());
    for (let text = spec.prompt; !stopped;) {
      if (text != null) await send(text);
      taskNote = '';
      await runEnded;
      // request_help ended it: the answer, from the agent or from the user in this page, starts it again.
      const needs = lastEnding === 'wait' && messages.findLast((m) => m._wait || typed(m))?._wait;
      if (!needs || stopped) break;
      text = await bridge.during('help', { text: [needs.needed_from_user, needs.reason].filter(Boolean).join('\n') }, () => new Promise((done) => {
        const over = setTimeout(() => done(''), HELP_MS), look = setInterval(() => { if (running) end(null, true); }, 250);
        const end = (v, own) => { clearTimeout(over); clearInterval(look); reply = null; done(own ? undefined : v); };
        reply = (v) => end(v);
      }));
      if (text === null || text === '') { stopped = true; break; }
    }
    const answer = messages.findLast((m) => m.role === 'assistant' && typeof m.content === 'string' && m.content.trim())?.content || '';
    const tab = await chrome.tabs.get(agent.tabId ?? work.id).catch(() => null);
    out = {
      status: stopped ? 'stopped' : { done: 'done', fail: 'failed', wait: 'limit' }[lastEnding] || 'stopped', answer: answer.slice(0, 200000),
      error: lastEnding === 'fail' ? String(chatLog.findLast((e) => e.type === 'error')?.message || 'It failed.') : '',
      title: tab?.title || '', url: /^https?:/.test(tab?.url || '') ? tab.url : '',
    };
  } catch (e) {
    out = { status: 'failed', error: String(e?.message || e) };
  } finally {
    // Kept for the agent as long as the browser keeps the run: this page goes.
    const made = messages.flatMap((m) => m._outputs || []).reduce((all, f) => mergeOutputs(all, f), []);
    // Last, so that it never takes the room of a file the run made.
    if (chatLog.length) made.push(logFile(chatLog, { app: 'TuffAgent', version: VERSION, status: out.status }, (v) => scrubExport(v, settingSecrets(S))));
    if (made.length) {
      const { files, kept } = await filesFor(made);
      const keep = (all) => chrome.storage.session?.set({ [`companionFiles:${BRIDGED}`]: all }).then(() => true, () => false);
      const { [LOG_FILE]: _, ...own } = kept;
      // No room for all of it: without the log.
      const there = (await keep(kept)) ? files : (await keep(own)) ? files.filter((f) => f.name !== LOG_FILE) : null;
      out.files = there || files.map((f) => ({ ...f, left: true }));
    }
    clearInterval(ticking);
    report();
    ended = out;
    link.say({ steps: chatLog.filter((e) => e.type === 'tool' && !e.auto).length, cost: spent(), seconds: worked(), chat: chatId || '', ...out });
    link.close();
    // A tab the user stepped into (Take over, or their own Stop) is theirs now.
    const theirs = holdSeq > 0 || (out.status === 'stopped' && !stopped);
    if (work && !spec.keepTab && !theirs) await chrome.tabs.remove(work.id).catch(() => {});
    await new Promise((r) => setTimeout(r, 400));
    if (me) chrome.tabs.remove(me.id).catch(() => {}); else window.close();
  }
}
// ── Settings › Connectors › MCP servers (E5) ──
const mcpNow = () => cleanServers(S.mcp);
function keepMcpAuth(srv, oauth) {
  S.mcp = mcpNow().map((x) => (x.name === srv.name && x.url === srv.url ? { ...x, oauth } : x));
  save();
}
// Shows a sign-in page in a tab and resolves to the loopback address it returns
// to, read before the browser finds nothing there. The state names our request.
const SIGN_IN_MS = 5 * 60 * 1000;
async function signInTab(url, { redirect, state }) {
  const [from] = await chrome.tabs.query({ active: true, currentWindow: true });
  let tab = null, off = () => {};
  try {
    return await new Promise((resolve, reject) => {
      const see = (u) => { if (u?.startsWith(redirect) && new URL(u).searchParams.get('state') === state) resolve(u); };
      const request = (d) => { see(d.url); }, updated = (_, info) => see(info.url);
      const removed = (id) => { if (id === tab?.id) reject(new Error('The sign-in tab was closed.')); };
      const timer = setTimeout(() => reject(new Error('The sign-in took too long.')), SIGN_IN_MS);
      // Match patterns take no port; `see` checks the whole address.
      chrome.webRequest.onBeforeRequest.addListener(request, { urls: [`http://${new URL(redirect).hostname}/*`], types: ['main_frame'] });
      chrome.tabs.onUpdated.addListener(updated);
      chrome.tabs.onRemoved.addListener(removed);
      off = () => { clearTimeout(timer); chrome.webRequest.onBeforeRequest.removeListener(request); chrome.tabs.onUpdated.removeListener(updated); chrome.tabs.onRemoved.removeListener(removed); };
      chrome.tabs.create({ url, active: true }).then((t) => { tab = t; }, reject);
    });
  } finally {
    off();
    if (tab) await chrome.tabs.remove(tab.id).catch(() => {});
    if (from) await chrome.tabs.update(from.id, { active: true }).catch(() => {});
  }
}
// Signs in to a server and lists its tools: { oauth, status }, or an error thrown.
async function mcpSignIn(srv, auth) {
  $('#mcpNote').textContent = `Sign in to ${srv.name} in the new tab`;
  const oauth = await signIn({ url: srv.url, header: auth?.header, open: signInTab });
  $('#mcpNote').textContent = 'Connecting…';
  let kept = oauth;
  const [status] = await loadMcp([{ ...srv, enabled: true, oauth }], { fresh: true, check: true, onOauth: (_, o) => { kept = o; } });
  if (status?.error) throw new Error(status.error);
  return { oauth: kept, status };
}
// Servers that are programs on this computer, once there is a companion to run them: the ones
// the user gave it and hasn't added here. Adding one is trying it, as for any other.
let localKnown = null;
async function paintLocal(ask = true) {
  const box = $('#mcpLocal'), can = companionNow?.on && companionNow.state === 'connected' && companionNow.can?.includes('mcp');
  if (!can) { box.hidden = true; localKnown = null; return; }
  if (ask) localKnown = await localServers().catch(() => localKnown);
  box.hidden = !localKnown;
  if (!localKnown) return;
  $('#mcpLocalCmd').textContent = addServerCommand(SYSTEM, localKnown.program);
  const have = new Set(mcpNow().map((x) => localName(x.url))), list = $('#mcpLocalList');
  list.innerHTML = '';
  for (const name of (localKnown.servers || []).filter((n) => !have.has(n))) {
    const row = list.appendChild(el('div', 'mem', '<div class="mem-body"><div class="mem-sites"></div></div><button type="button" class="btn ghost sm">Add</button>'));
    row.querySelector('.mem-sites').textContent = name;
    const btn = row.querySelector('button');
    btn.setAttribute('aria-label', `Add ${name}`);
    btn.onclick = async () => {
      const err = $('#mcpErr2'), srv = { name, url: localUrl(name), token: '', enabled: true };
      err.hidden = true;
      if (mcpNow().some((x) => serverSlug(x.name) === serverSlug(name))) { err.textContent = 'There is already a server with that name.'; err.hidden = false; return; }
      btn.disabled = true; btn.textContent = 'Starting…';
      const [st] = await loadMcp([srv], { fresh: true, check: true }).catch((e) => [{ error: e.message }]);
      if (st.error) { err.textContent = `Couldn’t start ${name}: ${st.error}`; err.hidden = false; btn.disabled = false; btn.textContent = 'Add'; return; }
      S.mcp = [...mcpNow(), srv];
      save();
      paintMcp({ ...paintMcp.status, [serverSlug(name)]: st });
      toast(`Connected ${name}: ${st.tools.length} tool${st.tools.length === 1 ? '' : 's'}`);
    };
  }
}
// Back from the terminal, perhaps with a new one.
window.addEventListener('focus', () => { if (!$('#mcpLocal').hidden && $('#settings').classList.contains('show')) paintLocal(); });
function paintMcp(status = paintMcp.status || {}) {
  paintMcp.status = status;
  const box = $('#mcpList');
  if (!box) return;
  setCount('#setMcpN', mcpNow().length);
  paintLocal(false);
  box.innerHTML = '';
  for (const srv of mcpNow()) {
    const row = el('div', 'mem' + (srv.enabled ? '' : ' off'), `<div class="mem-body"><div class="mem-sites"></div><div class="mem-text"></div></div>
      <input type="checkbox" class="switch" aria-label="Use this server"><button type="button" class="mem-del" title="Remove server" aria-label="Remove server">${fa('trash-can')}</button>`);
    row.querySelector('.mem-sites').textContent = localName(srv.url) ? `${srv.name} · on this computer` : `${srv.name} · ${srv.url}`;
    const st = status[serverSlug(srv.name)];
    row.querySelector('.mem-text').textContent = !st ? (srv.oauth ? 'Signed in' : srv.token ? 'Token set' : srv.headers ? 'Headers set' : '') : st.error ? `Unavailable: ${st.error}` : `${st.tools.length} tool${st.tools.length === 1 ? '' : 's'}: ${st.tools.slice(0, 8).join(', ')}${st.tools.length > 8 ? '…' : ''}${srv.off?.length ? ` (${srv.off.length} switched off)` : ''}`;
    const sw = row.querySelector('.switch');
    sw.checked = srv.enabled;
    sw.onchange = () => { S.mcp = mcpNow().map((x) => (x.name === srv.name ? { ...x, enabled: sw.checked } : x)); save(); paintMcp(); };
    row.querySelector('.mem-del').onclick = () => { S.mcp = mcpNow().filter((x) => x.name !== srv.name); save(); paintMcp(); };
    const acts = row.querySelector('.mem-body').appendChild(el('div', 'sched-acts'));
    const edit = (fn) => { S.mcp = mcpNow().map((x) => (x.name === srv.name ? fn(x) : x)); save(); };
    // Asks the server for its tools again, so one that changed is up to date without a restart.
    const refresh = acts.appendChild(el('button', 'btn ghost sm', st?.tools ? 'Refresh tools' : 'Show tools'));
    refresh.type = 'button';
    refresh.onclick = async () => {
      refresh.disabled = true; refresh.textContent = 'Connecting…';
      const [now] = await loadMcp([{ ...srv, enabled: true }], { fresh: true, check: true, onOauth: keepMcpAuth }).catch((e) => [{ name: srv.name, error: e.message }]);
      paintMcp({ ...paintMcp.status, [serverSlug(srv.name)]: now });
    };
    if (st?.tools) {
      const all = [...st.tools, ...(st.left || [])].sort((a, b) => a.localeCompare(b));
      const over = (st.left || []).filter((n) => !srv.off?.includes(n));
      if (over.length) row.querySelector('.mem-body').insertBefore(el('p', 'set-warn', esc(`The agent gets at most ${MCP_MAX} tools of a server, so ${over.length} of these ${over.length === 1 ? 'is' : 'are'} left out. Switch off the ones you don’t need to make room.`)), acts);
      const pickTools = row.querySelector('.mem-body').appendChild(el('details', 'mcp-tools', '<summary>Choose tools</summary>'));
      pickTools.open = paintMcp.open === srv.name;
      pickTools.ontoggle = () => { if (pickTools.open) paintMcp.open = srv.name; else if (paintMcp.open === srv.name) paintMcp.open = ''; };
      for (const n of all) {
        const line = pickTools.appendChild(el('label', 'mcp-tool' + (over.includes(n) ? ' over' : '')));
        const box = line.appendChild(el('input'));
        box.type = 'checkbox'; box.checked = !srv.off?.includes(n);
        line.append(n);
        if (over.includes(n)) line.title = 'Over the limit: not offered';
        box.onchange = async () => {
          edit(({ off = [], ...x }) => ({ ...x, off: box.checked ? off.filter((y) => y !== n) : [...off, n] }));
          const at = pickTools.scrollTop;
          const [now] = await loadMcp([{ ...mcpNow().find((x) => x.name === srv.name), enabled: true }], { check: true, onOauth: keepMcpAuth });
          paintMcp({ ...paintMcp.status, [serverSlug(srv.name)]: now });
          const again = [...document.querySelectorAll('#mcpList .mcp-tools[open]')][0];
          if (again) { again.scrollTop = at; [...again.querySelectorAll('.mcp-tool')].find((l) => l.textContent === n)?.querySelector('input').focus({ preventScroll: true }); }
        };
      }
    }
    if (st?.auth && !srv.token) {
      const again = el('button', 'btn ghost sm', 'Sign in');
      again.type = 'button';
      again.onclick = async () => {
        const err = $('#mcpErr');
        again.disabled = true; err.hidden = true;
        try {
          const { oauth, status: now } = await mcpSignIn(srv, st.auth);
          keepMcpAuth(srv, oauth);
          paintMcp({ ...paintMcp.status, [serverSlug(srv.name)]: now });
        } catch (e) { err.textContent = `Couldn’t sign in to ${srv.name}: ${e.message}`; err.hidden = false; again.disabled = false; } finally { $('#mcpNote').textContent = ''; }
      };
      acts.prepend(again);
    }
    box.appendChild(row);
  }
}
$('#mcpForm').onsubmit = async (e) => {
  e.preventDefault();
  const err = $('#mcpErr'), btn = $('#mcpAdd');
  const extra = parseHeaders($('#mcpHeaders').value);
  const [added] = cleanServers([{ name: $('#mcpName').value, url: $('#mcpUrl').value, token: $('#mcpToken').value, headers: extra.headers }]);
  const fail = (t) => { err.textContent = t; err.hidden = !t; };
  if (extra.error) return fail(extra.error);
  if (!added) return fail('Give it a name and an http(s) address, like https://example.com/mcp.');
  if (mcpNow().some((x) => serverSlug(x.name) === serverSlug(added.name))) return fail('There is already a server with that name.');
  fail('');
  btn.disabled = true; $('#mcpNote').textContent = 'Connecting…';
  try {
    let [st] = await loadMcp([added], { fresh: true, check: true });
    if (st?.auth && !added.token) {
      const done = await mcpSignIn(added, st.auth);
      added.oauth = done.oauth; st = done.status;
    }
    if (st?.error) return fail(`Couldn’t connect: ${st.error}`);
    S.mcp = [...mcpNow(), added];
    save();
    paintMcp({ ...paintMcp.status, [serverSlug(added.name)]: st });
    for (const id of ['#mcpName', '#mcpUrl', '#mcpToken', '#mcpHeaders']) $(id).value = '';
    showAdd('mcpForm', false);
    toast(st.left ? `Connected ${added.name}: ${st.tools.length} of its ${st.tools.length + st.left.length} tools are offered. Choose which below.` : `Connected ${added.name}: ${st.tools.length} tool${st.tools.length === 1 ? '' : 's'}`, st.left ? 4500 : undefined);
  } catch (e) { fail(`Couldn’t sign in: ${e.message}`); } finally { btn.disabled = false; $('#mcpNote').textContent = ''; }
};
function paintSiteRules() {
  const box = $('#ruleList');
  if (!box) return;
  setCount('#setRulesN', siteRulesNow().length);
  box.innerHTML = '';
  for (const r of siteRulesNow()) {
    const row = el('div', 'mem', `<div class="mem-body"><div class="mem-sites"></div></div>
      <select aria-label="Rule"><option value="blocked">Blocked</option><option value="readonly">Read-only</option></select><button type="button" class="mem-del" title="Remove rule" aria-label="Remove rule">${fa('trash-can')}</button>`);
    row.querySelector('.mem-sites').textContent = r.host;
    const sel = row.querySelector('select');
    sel.value = r.rule;
    sel.onchange = () => { S.siteRules = siteRulesNow().map((x) => (x.host === r.host ? { host: x.host, rule: sel.value } : x)); save(); };
    row.querySelector('.mem-del').onclick = () => { S.siteRules = siteRulesNow().filter((x) => x.host !== r.host); save(); paintSiteRules(); };
    box.appendChild(row);
  }
}
$('#ruleForm').onsubmit = (e) => {
  e.preventDefault();
  const err = $('#ruleErr');
  const rule = SITE_RULES.includes($('#ruleKind').value) ? $('#ruleKind').value : 'blocked';
  const added = cleanSiteRules([{ host: $('#ruleHost').value, rule }]);
  err.textContent = added.length ? '' : 'Not a website. Try something like mybank.com.';
  err.hidden = !!added.length;
  if (!added.length) return;
  S.siteRules = cleanSiteRules([...added, ...siteRulesNow()]);
  save(); paintSiteRules();
  $('#ruleHost').value = '';
  showAdd('ruleForm', false);
};
$('#ruleSuggest').onclick = () => {
  const before = siteRulesNow();
  S.siteRules = cleanSiteRules([...before, ...SUGGESTED_SITE_RULES]);
  save(); paintSiteRules();
  toast(`Added ${S.siteRules.length - before.length} site rules`);
};
// The limits on a run (runlife.js for spending and time). An empty or 0 field is no limit.
$('#setSteps').onchange = (e) => {
  const n = Math.min(500, Math.round(+e.target.value) || 0);
  S.unlimited = n < 1;
  if (n >= 1) S.maxSteps = n;
  paintCaps();
  save();
};
const capField = (id, key, max) => {
  $(id).onchange = (e) => {
    const v = Math.max(0, Math.min(max, +e.target.value || 0));
    S[key] = Math.round(v * 100) / 100;
    paintCaps();
    save();
  };
};
capField('#setCapRun', 'capRunCost', 100);
capField('#setCapDay', 'capDayCost', 1000);
capField('#setCapTime', 'capRunMinutes', 600);
capField('#setCapCredits', 'capRunCredits', 1000);
function paintCaps() {
  const money = (v) => (+v > 0 ? (+v).toFixed(2) : '');
  $('#setCapRun').value = money(S.capRunCost);
  $('#setCapDay').value = money(S.capDayCost);
  $('#setCapTime').value = +S.capRunMinutes || '';
  $('#setCapCredits').value = +S.capRunCredits || '';
  // Credits for the plan, money for keys: only the ones that can be spent.
  const keys = ownKeys().length > 0 || !isConnected(PLAN);
  for (const n of document.querySelectorAll('#settings .cap-money')) n.hidden = !keys;
  $('#capCredits').hidden = !isConnected(PLAN);
  $('#setSteps').value = S.unlimited ? '' : S.maxSteps;
  // No step limit and nothing else to stop a runaway: say so plainly.
  const warn = $('#capWarn');
  const spend = S.backend === PLAN ? +S.capRunCredits > 0 : +S.capRunCost > 0 || +S.capDayCost > 0;
  warn.hidden = !S.unlimited || (spend && +S.capRunMinutes > 0);
  warn.textContent = !spend
    ? `No limit on steps or ${S.backend === PLAN ? 'credits' : 'money'}: a run that loops keeps paying for every round until you stop it. Set a limit above.`
    : 'No limit on steps or time: a run can keep working (and paying) for hours. A time limit pauses it.';
}
// The fallback model, on any connected provider (a modelRef), used when the main model
// can't go on (no tool support, unavailable, its provider failing after every retry).
function paintFallback() {
  const { backend, model: id } = parseRef(S.fallback);
  const where = id && `${BACKENDS[backend]?.name || backend}${isConnected(backend) ? '' : ', which isn’t connected, so it can’t be used now'}`;
  setValue('#setFallbackBtn', '#setFallbackName', id ? `${modelName(id, backend)}, on ${where}` : 'None. A failed model ends the run', 'Fallback model', id ? 'Change' : 'Choose');
  $('#setFallbackIcon').innerHTML = id ? providerIcon(id) : fa('route');
}
$('#setFallbackBtn').onclick = () => {
  if (!isConnected(S.backend)) { connectMain(); return; }
  openPicker('fallback');
};
$('#setInstr').oninput = (e) => { S.instructions = e.target.value; save(); };
// ── Settings › Appearance: looks.js ──
const prefersLight = matchMedia('(prefers-color-scheme: light)');
// The picture uploaded here: { url (a data: URL), lo, hi }, null for none, undefined until it is read. Never synced or backed up.
let upload;
async function loadUpload() {
  if (upload !== undefined) return;
  upload = (await chrome.storage.local.get('wallUpload').catch(() => ({}))).wallUpload || null;
  paintTheme(); paintLook();
}
// The background in use, as the address to draw it from; '' for none (also UPLOAD in a browser that has no such picture).
const wallNow = () => (S.wall?.url === UPLOAD ? upload?.url || '' : wallUrl(S.wall?.url));
function paintTheme() {
  const root = document.documentElement, mode = S.theme === 'light' || (S.theme !== 'dark' && prefersLight.matches) ? 'light' : 'dark';
  Object.assign(root.dataset, { theme: S.theme, mode, tone: pickOf(TONES, S.tone, 'obsidian'), accent: pickOf(ACCENTS, S.accent, 'mono'), size: pickOf({ s: 1, m: 1, l: 1 }, S.textSize, 'm') });
  if (S.wall?.url === UPLOAD) loadUpload();
  const url = wallNow(), own = S.wall?.url === UPLOAD;
  root.toggleAttribute('data-wall', !!url);
  if (!url) { root.style.removeProperty('--wall'); return; }
  const dim = wallDim(own ? upload : S.wall, mode);
  root.style.setProperty('--wall', `url(${JSON.stringify(own ? url : wallAt(url))})`);
  root.style.setProperty('--dim', `${Math.round(dim.chat * 100)}%`);
  root.style.setProperty('--dim-home', `${Math.round(dim.home * 100)}%`);
}
prefersLight.addEventListener('change', () => { if (S.theme === 'system') paintTheme(); });
const stepDetail = () => (S.technical ? 'technical' : S.density === 'verbose' ? 'verbose' : 'compact');
// One choice of a row: a radio button drawn as what it stands for.
const lookChoice = (id, value, name, art, named = true) => `<label title="${name}"><input type="radio" name="${id}" value="${value}" aria-label="${name}">${art}${named ? `<em>${name}</em>` : ''}</label>`;
const MINI = '<i></i><i></i><u></u>';
$('#setTone').innerHTML = Object.entries(TONES).map(([id, name]) => lookChoice('setTone', id, name, `<span class="mini" data-tone="${id}">${MINI}</span>`)).join('');
$('#setAccent').innerHTML = Object.entries(ACCENTS).map(([id, a]) => lookChoice('setAccent', id, a.name, `<span class="dot" data-accent="${id}"></span>`, false)).join('');
// The user's own links, checked: they may come from another browser through sync, or from a backup.
const ownWalls = () => [...new Set((Array.isArray(S.walls) ? S.walls : []).map(wallUrl))].filter((u) => u && !WALLS.some((w) => w.url === u)).slice(0, WALLS_MAX);
const linkName = (url, own = ownWalls()) => (own.length > 1 && own.includes(url) ? `Link ${own.indexOf(url) + 1}` : 'Your link');
let wallsShown = '';
// The tiles load once the page is opened: a lazy picture in a page that isn't shown is never asked for.
function paintWalls() {
  loadUpload();
  const own = ownWalls(), key = `${own.join(' ')} ${upload?.url.length || 0} ${upload?.url.slice(-64) || ''}`;
  if (key !== wallsShown || !$('#setWall').children.length) {
    wallsShown = key;
    const pic = (url, src = wallAt(url, 'tile')) => `<span class="mini pic"><img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>`;
    $('#setWall').innerHTML = lookChoice('setWall', '', 'None', `<span class="mini now">${MINI}</span>`)
      + WALLS.map((w) => lookChoice('setWall', w.url, w.name, pic(w.url))).join('')
      + own.map((u) => lookChoice('setWall', esc(u), linkName(u, own), pic(u))).join('')
      + (upload ? lookChoice('setWall', UPLOAD, 'Yours', pic('', upload.url)) : '')
      + `<button type="button" class="wall-add" id="wallAdd"><span class="mini">${fa('plus')}</span><em>Add</em></button>`;
  }
  $('#wallRemove').hidden = !own.includes(S.wall?.url) && !(S.wall?.url === UPLOAD && upload);
}
// A setting whose choices are all in view: radio buttons in the element with that id.
function pickRadio(id, v) { for (const r of document.querySelectorAll(`#${id} input`)) r.checked = r.value === v; }
function paintLook() {
  const at = { setTheme: ['light', 'dark'].includes(S.theme) ? S.theme : 'system', setTone: pickOf(TONES, S.tone, 'obsidian'), setAccent: pickOf(ACCENTS, S.accent, 'mono'),
    setWall: wallNow() && S.wall.url, setSize: pickOf({ s: 1, m: 1, l: 1 }, S.textSize, 'm'), setDensity: stepDetail() };
  paintWalls();
  for (const [id, v] of Object.entries(at)) pickRadio(id, v);
  paintSetNav();
}
const setLook = (key) => (e) => { S[key] = e.target.value; paintTheme(); paintLook(); save(); };
$('#setTheme').onchange = setLook('theme');
$('#setTone').onchange = setLook('tone');
$('#setAccent').onchange = setLook('accent');
$('#setSize').onchange = setLook('textSize');
// Reads the picture once, small, for how much to dim it (wallDim). Throws when the link isn't a picture that can be read.
async function readWall(url) {
  const res = await fetch(wallAt(url, 'probe'), { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { url, ...await rangeOf(await res.blob()) };
}
async function rangeOf(blob) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = 64; c.height = Math.max(1, Math.min(256, Math.round((64 * bmp.height) / bmp.width)));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return greyRange(g.getImageData(0, 0, c.width, c.height).data);
}
let wallAsked = 0;
async function setWall(url) {
  const turn = ++wallAsked;
  const wall = url === UPLOAD ? { ...NO_WALL, url } : url ? await readWall(url) : { ...NO_WALL };
  if (turn !== wallAsked) return false; // another was picked meanwhile
  S.wall = wall;
  paintTheme();
  save();
  return true;
}
$('#setWall').onchange = async (e) => {
  await setWall(e.target.value).catch(() => toast('Couldn’t load that picture', 2600));
  paintLook();
};
$('#setWall').addEventListener('click', (e) => { if (e.target.closest('#wallAdd')) showWallForm(true); });
function showWallForm(on) {
  $('#wallForm').hidden = !on;
  $('#wallErr').hidden = true;
  if (on) { $('#wallLink').value = ''; $('#wallLink').focus(); } else $('#wallAdd')?.focus();
}
$('#wallCancel').onclick = () => showWallForm(false);
$('#wallForm').onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); showWallForm(false); } };
$('#wallForm').onsubmit = async (e) => {
  e.preventDefault();
  const url = wallUrl($('#wallLink').value), err = $('#wallErr'), btn = $('#wallSave');
  const fail = (text) => { err.textContent = text; err.hidden = false; $('#wallLink').focus(); };
  if (!url) return fail('Use a link that starts with https://');
  btn.disabled = true;
  try {
    if (!await setWall(url)) return;
    S.walls = [...new Set([...ownWalls(), ...(WALLS.some((w) => w.url === url) ? [] : [url])])].slice(-WALLS_MAX);
    save(); paintLook(); showWallForm(false);
  } catch { fail('That link isn’t a picture. Right-click a picture and copy its image address.'); } finally { btn.disabled = false; }
};
$('#wallUpload').onclick = () => $('#wallFile').click();
$('#wallFile').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const { url } = await readImage(file, { redraw: true });
    upload = { url, ...await rangeOf(await (await fetch(url)).blob()) };
    putShared('wallUpload', upload);
    await setWall(UPLOAD);
    paintLook(); showWallForm(false);
  } catch (err) { $('#wallErr').textContent = err.message || 'Couldn’t use that picture.'; $('#wallErr').hidden = false; }
};
$('#wallRemove').onclick = async () => {
  if (S.wall.url === UPLOAD) { upload = null; putShared('wallUpload', null); }
  S.walls = ownWalls().filter((u) => u !== S.wall.url);
  await setWall('');
  paintLook();
  $('#setWall input').focus();
};
function paintDensity() {
  const verbose = S.density === 'verbose';
  document.body.classList.toggle('verbose', verbose);
  // Verbose shows every step's details, so the ones not built yet are built now.
  if (verbose) for (const s of thread.querySelectorAll('.step')) stepBodies.get(s)?.();
}

// ── Live Plan bar (renders current checklist state above the composer) ──
let planExpanded = false;
let planShown = null; // what the bar showed last: { chat, label, done: ids }
const PLAN_ICON = { todo: 'circle', in_progress: 'circle-dot', done: 'circle-check', failed: 'circle-x', blocked: 'circle-slash' };
function paintPlan() {
  const bar = $('#planBar');
  if (!bar) return;
  const items = plan.items || [];
  if (!items.length) { bar.hidden = true; bar.innerHTML = ''; planShown = null; return; }
  bar.hidden = false;
  const done = items.filter((x) => x.status === 'done').length;
  const now = items.find((x) => x.status === 'in_progress') || items.find((x) => x.status === 'blocked' || x.status === 'failed');
  const next = now || items.find((x) => x.status === 'todo');
  const lead = now ? (now.status === 'in_progress' ? '' : 'Blocked') : next ? 'Next' : '';
  const label = next
    ? `${lead ? `<em>${lead}</em>` : ''}<span class="plan-text">${esc(next.text)}</span>`
    : `<span class="plan-text">All ${items.length} done</span>`;
  bar.classList.toggle('open', planExpanded);
  bar.classList.toggle('stuck', !!now && now.status !== 'in_progress');
  // Progress moves; another chat's plan, or the list opened and closed, just shows.
  const was = planShown?.chat === chatId ? planShown : null;
  planShown = { chat: chatId, label, done: new Set(items.filter((x) => x.status === 'done').map((x) => x.id)) };
  bar.classList.toggle('moved', !!was && was.label !== label);
  bar.style.transition = was ? '' : 'none';
  bar.style.setProperty('--p', String(done / items.length));
  bar.innerHTML = `<button type="button" class="plan-head" aria-expanded="${planExpanded}" title="Plan · revision ${plan.revision}">
      <span class="plan-ring" aria-hidden="true"></span>
      <span class="plan-now">${label}</span>
      <span class="plan-count">${done}<i>/</i>${items.length}</span>
      ${fa('chevron-up', 'plan-caret')}
    </button>` + (planExpanded ? `<ul class="plan-list">${items.map((it) => `<li class="plan-item ${esc(it.status)}${was && it.status === 'done' && !was.done.has(it.id) ? ' just' : ''}">${fa(PLAN_ICON[it.status] || 'circle', 'pmark')}<span class="plan-id">${esc(it.id)}</span><span class="plan-text">${esc(it.text)}${it.note ? `<span class="pnote">${esc(it.note)}</span>` : ''}</span></li>`).join('')}</ul>` : '');
  bar.querySelector('.plan-head').onclick = () => { planExpanded = !planExpanded; paintPlan(); };
  // The list is rebuilt on every change, so keep the current item in view.
  const list = bar.querySelector('.plan-list');
  const cur = list?.querySelector('.in_progress, .blocked, .failed, .todo');
  if (cur) list.scrollTop = cur.offsetTop - list.clientHeight / 2 + cur.offsetHeight / 2;
}

async function resolveLiveFavIcon(siteUrl) {
  const want = cleanSiteUrl(siteUrl);
  if (!want) return '';
  let wantOrigin = '', wantHost = '';
  try {
    const u = new URL(want);
    wantOrigin = u.origin;
    wantHost = u.hostname.toLowerCase().replace(/^www\./, '');
  } catch { return ''; }
  const tabs = await chrome.tabs.query({}).catch(() => []);
  const match = tabs.find((t) => cleanSiteUrl(t.url) === want)
    || tabs.find((t) => { try { return new URL(t.url || '').origin === wantOrigin; } catch { return false; } })
    || tabs.find((t) => { try { return new URL(t.url || '').hostname.toLowerCase().replace(/^www\./, '') === wantHost; } catch { return false; } });
  if (!match) return '';
  const direct = persistableFavIcon(match.favIconUrl) || persistableFavIcon(tabFavCache.get(`${match.id}|${match.url}`));
  if (direct) return direct;
  const resolved = await resolveTabFavIcon(match).catch(() => '');
  return persistableFavIcon(resolved);
}

async function summarizeChatMeta({ id, gen, task, firstTask, summary, steps, sites, prevName, prevSite, prevIcon, be, model }) {
  const pickModel = be.id === PLAN ? 'fast' : model;
  if (!pickModel) return;
  const msgs = buildRunMetaMessages({ task, firstTask, summary, steps, sites, prevName, prevSite });
  const info = infoFor(be.id, pickModel);
  const level = canReason(be, pickModel, info) ? fitEffort('off', info || {}) : null;
  const r = await complete({
    backend: be,
    signal: AbortSignal.timeout(20_000),
    body: {
      model: applyRoutingSuffix(be.id, pickModel, S.routing),
      messages: msgs,
      // Without thinking where it can be turned off; else with enough room to emit the short JSON line.
      max_tokens: level === 'off' || !level ? 180 : 1200,
      ...(level ? { reasoning: { effort: level === 'off' ? 'none' : level } } : {}),
    },
  });
  if (r?.usage?.credits) account.refresh();
  if (chatMetaGen.get(id) !== gen) return;
  const parsed = parseRunMeta(r?.msg?.content || '', { sites });
  const patch = {};
  if (parsed.name) patch.autoName = parsed.name;
  if (parsed.site) {
    let icon = parsed.siteIcon;
    if (!icon && parsed.site === prevSite && prevIcon) icon = prevIcon;
    if (!icon) icon = await resolveLiveFavIcon(parsed.site);
    if (chatMetaGen.get(id) !== gen) return;
    patch.site = parsed.site;
    patch.siteIcon = icon || '';
  }
  if (!Object.keys(patch).length) return;
  await patchChat(id, patch);
  if (document.querySelector('#history.show') && !document.querySelector('.hist.renaming')) renderHistory();
}

async function proposeMemoryNotes({ task, summary, hosts, be, turn }) {
  const msgs = buildMemorySuggestionMessages({ task, summary, hosts, existing: memory });
  const info = infoFor(be.id, S.model);
  const level = canReason(be, S.model, info) ? fitEffort('off', info || {}) : null;
  const r = await complete({
    backend: be,
    body: {
      model: applyRoutingSuffix(be.id, S.model, S.routing), messages: msgs,
      // Without thinking, where it can be turned off; else with room for it before the few lines wanted.
      max_tokens: level === 'off' || !level ? 400 : 3000, ...(level ? { reasoning: { effort: level === 'off' ? 'none' : level } } : {}),
    },
  });
  const suggestions = parseMemorySuggestions(r?.msg?.content || '', { allowedHosts: hosts, existing: memory });
  if (!suggestions.length) return;
  const card = el('div', 'mem-sugg', `<div class="mem-sugg-head">${fa('sparkles')}<span>Suggested site memory</span></div>`);
  for (const s of suggestions) {
    const row = el('div', 'mem-sugg-row', `<div class="ms-body"><div class="ms-sites">${esc(s.sites.join(', '))}</div><div>${esc(s.content)}</div></div>
      <div class="ms-acts"><button type="button" class="btn ghost sm ms-save">Save</button><button type="button" class="btn ghost sm ms-drop">Dismiss</button></div>`);
    row.querySelector('.ms-save').onclick = () => {
      if (memory.length >= MEMORY_MAX_ENTRIES) { toast(`Memory full (${MEMORY_MAX_ENTRIES})`); return; }
      memory.push({ id: newId(), sites: s.sites, content: s.content, enabled: true, created: Date.now() });
      saveMemory(); paintMemory(); row.remove();
      if (!card.querySelector('.mem-sugg-row')) card.remove();
      toast('Saved site note');
    };
    row.querySelector('.ms-drop').onclick = () => {
      row.remove();
      if (!card.querySelector('.mem-sugg-row')) card.remove();
    };
    card.appendChild(row);
  }
  turn.root.appendChild(card);
  follow();
}

// ── Memory: site notes ──
// { id, sites, content, enabled, created } in chrome.storage.local "memory".
let memory = [];
// What memory has given the current run: note ids and characters used.
let runMemory = null;
const saveMemory = () => { queueListSync(); return putShared('memory', memory); };
async function loadMemory() {
  const { memory: saved } = await chrome.storage.local.get('memory');
  memory = Array.isArray(saved) ? saved : [];
}
function paintMemory() {
  const box = $('#memList');
  if (!box) return;
  setCount('#setNotesN', memory.length);
  box.innerHTML = '';
  for (const m of memory) {
    const row = el('div', 'mem' + (m.enabled === false ? ' off' : ''), `<div class="mem-body"><div class="mem-sites"></div><div class="mem-text"></div></div>
      <input type="checkbox" class="switch" aria-label="Use this note"${m.enabled === false ? '' : ' checked'}><button type="button" class="mem-del" title="Delete note" aria-label="Delete note">${fa('trash-can')}</button>`);
    row.querySelector('.mem-sites').textContent = m.sites.join(', ');
    row.querySelector('.mem-text').textContent = m.content;
    row.querySelector('.switch').onchange = (e) => { m.enabled = e.target.checked; row.classList.toggle('off', !m.enabled); saveMemory(); };
    row.querySelector('.mem-del').onclick = () => { memory = memory.filter((x) => x !== m); saveMemory(); paintMemory(); toast('Note deleted'); };
    box.appendChild(row);
  }
}
$('#memText').oninput = (e) => { $('#memCount').textContent = `${e.target.value.length}/${MEMORY_MAX_CHARS}`; };
$('#memForm').onsubmit = (e) => {
  e.preventDefault();
  const err = $('#memErr');
  const r = memory.length >= MEMORY_MAX_ENTRIES ? { error: `At most ${MEMORY_MAX_ENTRIES} notes. Delete one first.` } : validateNote({ content: $('#memText').value, sites: $('#memSites').value });
  err.textContent = r.error || '';
  err.hidden = !r.error;
  if (r.error) return;
  memory = [...memory, { id: newId(), ...r.entry, enabled: true, created: Date.now() }];
  saveMemory();
  paintMemory();
  $('#memText').value = ''; $('#memCount').textContent = `0/${MEMORY_MAX_CHARS}`;
  showAdd('memForm', false);
  toast('Note saved');
};
// Site notes for a URL not yet given to this run, within the run's budget.
function memoryNow(url) {
  if (!runMemory) return null;
  const m = memoryFor(memory, url, { given: runMemory.given, budget: MEMORY_RUN_BUDGET - runMemory.used });
  if (!m.text) return null;
  m.ids.forEach((id) => runMemory.given.add(id));
  runMemory.used += m.used;
  return m;
}

// ── Context files ──
// { id, name, content, chars, always, created } in chrome.storage.local
// "contextFiles". context.js has the rules; this draws the paperclip menu, the
// pills above the composer and the list in Settings › Instructions.
let contextFiles = [];
const saveContextFiles = () => putShared('contextFiles', contextFiles);
async function loadContextFiles() {
  const { contextFiles: saved } = await chrome.storage.local.get('contextFiles');
  contextFiles = Array.isArray(saved) ? saved.filter((f) => f && f.id && f.name && typeof f.content === 'string').map(normalizeFile) : [];
  paintFiles();
}
// Whether this chat's paperclip menu lists a saved file (context.js fileListed).
const listedHere = (f) => fileListed(f, chatId, chatFiles);
const charCount = (n) => (n < 1000 ? `${n} chars` : `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k chars`);
function setChatFiles(next) {
  chatFiles = next;
  paintFiles();
  if (messages.length) saveThread();
}
function paintFiles() {
  const box = $('#files');
  if (box) {
    box.innerHTML = '';
    const on = activeFiles(contextFiles, chatFiles);
    box.hidden = !on.length;
    for (const f of on) {
      const pill = el('div', 'rule file', `${fa(f.always ? 'file-check' : 'file-lines')}<span></span>${f.always ? '' : `<button type="button" aria-label="Detach this file" title="Detach">${fa('xmark')}</button>`}`);
      pill.querySelector('span').textContent = f.name;
      pill.title = f.always ? `${f.name}: on for every chat (Settings › Instructions)` : `${f.name}: attached to this chat`;
      pill.querySelector('button')?.addEventListener('click', () => { setChatFiles(chatFiles.filter((id) => id !== f.id)); toast(`Detached ${f.name}`); });
      box.appendChild(pill);
    }
    $('#attachBtn')?.classList.toggle('on', on.length > 0);
    // Then the files the agent may upload (they share the row).
    paintUserFiles();
  }
  const list = $('#ctxList');
  if (!list) return;
  setCount('#setFilesN', contextFiles.length);
  list.innerHTML = '';
  for (const f of contextFiles) {
    const row = el('div', 'mem ctx', `<div class="mem-body"><div class="mem-sites"></div><div class="mem-text"></div></div>
      <label class="ctx-every" title="Give it to every chat"><small>Every chat</small><input type="checkbox" class="switch" aria-label="Use in every chat"${f.always ? ' checked' : ''}></label>
      <button type="button" class="mem-del" title="Delete file" aria-label="Delete file">${fa('trash-can')}</button>`);
    row.querySelector('.mem-sites').textContent = f.name;
    row.querySelector('.mem-text').textContent = [charCount(f.content.length), fileSummary(f.content)].filter(Boolean).join(' · ');
    row.querySelector('.switch').onchange = (e) => { f.always = e.target.checked; saveContextFiles(); paintFiles(); };
    row.querySelector('.mem-del').onclick = () => {
      contextFiles = contextFiles.filter((x) => x !== f);
      saveContextFiles();
      if (chatFiles.includes(f.id)) setChatFiles(chatFiles.filter((id) => id !== f.id)); else paintFiles();
      toast(`Deleted ${f.name}`);
    };
    list.appendChild(row);
  }
  $('#ctxCount').textContent = contextFiles.length ? `${contextFiles.length}/${CONTEXT_MAX_FILES}` : '';
}
// Reads picked or dropped files into the library. From the composer they are
// attached to this chat; from Settings they are on for every chat.
async function addContextFiles(list, { everyChat = false } = {}) {
  const errs = [], done = [];
  for (const file of list) {
    const content = file.size > CONTEXT_MAX_BYTES ? '' : await file.text().catch(() => '');
    // A same-named file replaces one this chat lists, never another chat's own file.
    const r = validateFile({ name: file.name, content, size: file.size }, everyChat ? contextFiles : contextFiles.filter(listedHere));
    if (!r.error && !r.replaces && contextFiles.length >= CONTEXT_MAX_FILES) r.error = `At most ${CONTEXT_MAX_FILES} files. Delete one in Settings › Instructions first.`;
    if (r.error) { errs.push(r.error); continue; }
    let f = r.replaces && contextFiles.find((x) => x.id === r.replaces);
    if (f) Object.assign(f, r.entry, { updated: Date.now() }, everyChat ? { always: true, pinned: true } : {});
    // From the composer it belongs to this chat (a new chat takes its id now); from Settings, to every chat.
    else contextFiles = [...contextFiles, f = { id: newId(), ...r.entry, always: everyChat, pinned: everyChat, ...(everyChat ? {} : { chat: (chatId ||= newId()) }), created: Date.now() }];
    if (!everyChat && !f.always && !chatFiles.includes(f.id)) chatFiles = [...chatFiles, f.id];
    done.push(f.name);
  }
  if (done.length) {
    saveContextFiles();
    setChatFiles(chatFiles);
    toast(`${everyChat ? 'Added' : 'Attached'} ${done.length === 1 ? done[0] : `${done.length} files`}`);
  }
  if (everyChat) { const e = $('#ctxErr'); e.textContent = errs.join(' '); e.hidden = !errs.length; }
  else if (errs.length) toast(errs[0]);
}
const ctxInput = $('#ctxFile');
ctxInput.accept = CONTEXT_ACCEPT;
let ctxEveryChat = false;
// From the composer any file goes (addFiles sorts them); Settings › Instructions takes text only.
function pickFiles(everyChat) { ctxEveryChat = everyChat; ctxInput.accept = everyChat ? CONTEXT_ACCEPT : ''; ctxInput.value = ''; ctxInput.click(); }
ctxInput.onchange = () => {
  if (!ctxInput.files?.length) return;
  if (ctxEveryChat) addContextFiles([...ctxInput.files], { everyChat: true }); else addFiles([...ctxInput.files]);
};
$('#ctxAdd').onclick = () => pickFiles(true);

// The paperclip: with nothing saved yet it opens the file picker; otherwise a
// menu to attach saved files to this chat, or upload another.
const attachMenu = $('#attachMenu');
const attachOpts = () => [...attachMenu.querySelectorAll('.mode-opt:not([aria-disabled="true"]), .attach-pin:not(:disabled)')];
function openAttach(open = attachMenu.hidden, focusId = null) {
  if (open && !contextFiles.some(listedHere)) { pickFiles(false); return; }
  attachMenu.hidden = !open;
  $('#attachBtn').setAttribute('aria-expanded', String(open));
  if (!open) return;
  attachMenu.innerHTML = '';
  for (const f of contextFiles.filter(listedHere)) {
    const on = f.always || chatFiles.includes(f.id);
    const row = el('div', 'attach-row');
    const o = el('button', 'mode-opt', `${fa('file-lines')}<span><b></b><small></small></span>${fa('check', 'ck')}`);
    o.type = 'button';
    o.setAttribute('role', 'menuitemcheckbox');
    o.setAttribute('aria-checked', String(on));
    o.querySelector('b').textContent = f.name;
    o.querySelector('small').textContent = f.always ? 'On for every chat' : `${charCount(f.content.length)}${fileSummary(f.content) ? ` · ${fileSummary(f.content)}` : ''}`;
    if (f.always) o.setAttribute('aria-disabled', 'true');
    o.dataset.id = f.id;
    // The pin: listed in every chat's menu, or only in the chat it was uploaded in.
    const pinned = !!(f.pinned || f.always);
    const pin = el('button', `attach-pin${pinned ? ' on' : ''}`, fa('thumbtack'));
    pin.type = 'button';
    pin.dataset.pin = f.id;
    pin.setAttribute('aria-pressed', String(pinned));
    pin.setAttribute('aria-label', `${pinned ? 'Unpin' : 'Pin'} ${f.name}`);
    pin.title = f.always ? 'On for every chat (Settings › Instructions)' : pinned ? 'Pinned: listed in every chat. Unpin to keep it in the chat it came from' : 'Pin: list it in every chat';
    if (f.always) pin.disabled = true;
    row.append(o, pin);
    attachMenu.appendChild(row);
  }
  const up = el('button', 'mode-opt', `${fa('arrow-up-from-bracket')}<span><b>Attach a file…</b><small>Notes, PDFs and Office files to read, images to look at, or a file the agent can upload</small></span>`);
  up.type = 'button';
  up.setAttribute('role', 'menuitem');
  up.dataset.upload = '1';
  attachMenu.appendChild(up);
  (focusId && attachOpts().find((x) => x.dataset.pin === focusId || x.dataset.id === focusId) || attachOpts()[0])?.focus();
}
$('#attachBtn').onclick = (e) => { e.stopPropagation(); openAttach(); };
attachMenu.onclick = (e) => {
  e.stopPropagation();
  const o = e.target.closest('.mode-opt');
  if (o?.getAttribute('aria-disabled') === 'true') return;
  const pin = e.target.closest('.attach-pin');
  if (pin) {
    const f = contextFiles.find((x) => x.id === pin.dataset.pin);
    if (!f || f.always) return;
    f.pinned = !f.pinned;
    // A file from before chats owned files goes to the chat it is unpinned in.
    if (!f.pinned && !f.chat) f.chat = (chatId ||= newId());
    saveContextFiles();
    toast(f.pinned ? `Pinned ${f.name}: listed in every chat` : `Unpinned ${f.name}: listed only in the chat it came from`);
    if (contextFiles.some(listedHere)) openAttach(true, listedHere(f) ? f.id : null); else openAttach(false);
    return;
  }
  if (!o) return;
  if (o.dataset.upload) { openAttach(false); pickFiles(false); return; }
  const f = contextFiles.find((x) => x.id === o.dataset.id);
  if (!f) return;
  const on = !chatFiles.includes(f.id);
  setChatFiles(on ? [...chatFiles, f.id] : chatFiles.filter((id) => id !== f.id));
  o.setAttribute('aria-checked', String(on));
};
attachMenu.onkeydown = (e) => {
  const opts = attachOpts();
  const i = opts.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    opts[(i + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length].focus();
  } else if (e.key === 'Escape') {
    e.stopPropagation();
    openAttach(false);
    $('#attachBtn').focus();
  } else if (e.key === 'Tab') openAttach(false);
};
document.addEventListener('click', (e) => {
  if (!attachMenu.hidden && !e.target.closest('#attachMenu')) openAttach(false);
});
// A file dropped anywhere on the panel is attached to this chat (in Settings:
// added for every chat), rather than the panel navigating away to show it.
// While files are dragged over the panel, a veil over all of it says so. It
// lets the pointer through, so the drop still lands on what is under it (Settings).
{
  const veil = el('div', 'drop-veil', `<div class="dv-box">${fa('file-arrow-up', 'dv-ic')}<b class="dv-title"></b><span class="dv-sub"></span></div>`);
  veil.setAttribute('aria-hidden', 'true');
  document.body.appendChild(veil);
  const title = veil.querySelector('.dv-title'), sub = veil.querySelector('.dv-sub');
  let where = '', offT = 0;
  const hide = () => { clearTimeout(offT); veil.classList.remove('on'); };
  const show = (e) => {
    const every = !!e.target.closest?.('#settings');
    const now = every ? 'every' : 'chat';
    if (now !== where) {
      where = now;
      title.textContent = every ? 'Drop to add for every chat' : 'Drop to attach';
      sub.textContent = every ? 'They’re added for every chat.' : 'They’re added to this chat.';
    }
    veil.classList.add('on');
    // dragover repeats while the drag is over the panel, even standing still: when
    // it stops (dropped elsewhere, Esc, left the window) the veil goes.
    clearTimeout(offT);
    offT = setTimeout(hide, 350);
  };
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  // A dragged picture counts as a file: the panel's own icons aren't for attaching. Pictures in the chat still drag.
  document.addEventListener('dragstart', (e) => { if (e.target.closest?.('.sheet img, #tabIcon')) e.preventDefault(); });
  document.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); show(e); });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) hide(); });
  document.addEventListener('dragend', hide);
  document.addEventListener('drop', (e) => {
    hide();
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.target.closest?.('#settings')) addContextFiles([...e.dataTransfer.files], { everyChat: true });
    else addFiles([...e.dataTransfer.files]);
  });
}
// Pasted images (a screenshot on the clipboard) go with the message; pasted text stays plain text.
input.addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) {
    e.preventDefault();
    addFiles(files);
    return;
  }
  const text = e.clipboardData?.getData('text/plain');
  if (text != null) {
    e.preventDefault();
    insertPlainText(text);
  }
});

// ── What the composer hands over besides text (inputs.js) ──
// Sorts picked, dropped or pasted files: text to context files, images to the
// next message (D1), anything else to the files upload may use (D5).
async function addFiles(list) {
  const ctx = [], imgs = [], other = [];
  for (const f of list) (fileKind(f) === 'context' ? ctx : fileKind(f) === 'image' ? imgs : other).push(f);
  if (ctx.length) await addContextFiles(ctx);
  if (imgs.length) await addImages(imgs);
  if (other.length) await addUserFiles(other);
}

// Images: downscaled (longest side IMAGE_MAX_SIDE, JPEG) and shown as thumbnails until sent.
// redraw: at its new size even when it could be kept as it is, so what comes out is never large.
async function readImage(file, { redraw = false } = {}) {
  if (file.size > IMAGE_MAX_BYTES) throw new Error(`“${file.name}” is too big (${(file.size / 1048576).toFixed(0)} MB).`);
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error(`Couldn’t read “${file.name || 'the image'}” as an image.`);
  const asIs = !redraw && keepImage(file, bmp.width, bmp.height);
  const { w, h } = fitSize(bmp.width, bmp.height, IMAGE_MAX_SIDE);
  let url;
  if (asIs) {
    url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
  } else {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    // JPEG has no transparency: what was see-through shows white, as on most pages.
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.drawImage(bmp, 0, 0, w, h);
    url = c.toDataURL('image/jpeg', IMAGE_QUALITY);
  }
  bmp.close?.();
  return { name: file.name || `pasted-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.png`, url, w, h };
}
async function addImages(files) {
  const room = IMAGE_MAX_COUNT - pendingImages.length;
  if (room <= 0) { toast(`At most ${IMAGE_MAX_COUNT} images per message`); return; }
  if (files.length > room) toast(`At most ${IMAGE_MAX_COUNT} images per message: ${files.length - room} left out`, 2600);
  for (const f of files.slice(0, room)) {
    try { pendingImages = [...pendingImages, await readImage(f)]; }
    catch (e) { toast(e.message, 2600); }
  }
  paintThumbs();
  if (pendingImages.length && modelInfo()?.vision === false) toast(`${modelName(curModel())} can’t see images. Pick a vision model, or they won’t be sent.`, 3600);
  else if (pendingImages.length) announce(`${pendingImages.length} image${pendingImages.length === 1 ? '' : 's'} attached`);
  input.focus();
}
// Each image keeps its thumbnail from one painting to the next, so only what
// changed moves: a new one rises in, one taken off (left) closes up behind it.
const thumbOf = new Map();
function paintThumbs({ left = null } = {}) {
  const box = $('#thumbs');
  if (!box) return;
  box.querySelector('.thumb-warn')?.remove();
  for (const [im, t] of thumbOf) {
    if (pendingImages.includes(im)) continue;
    thumbOf.delete(im);
    if (im === left) closeThumb(box, t); else t.remove();
  }
  if (!pendingImages.length && !left) box.innerHTML = '';
  box.hidden = !box.children.length;
  if (!pendingImages.length) return;
  const blind = modelInfo()?.vision === false;
  let fresh = 0;
  pendingImages.forEach((im, i) => {
    let t = thumbOf.get(im);
    if (!t) {
      t = el('div', 'thumb', `<img alt=""><button type="button" aria-label="Remove this image" title="Remove">${fa('xmark')}</button>`);
      t.querySelector('img').src = im.url;
      t.querySelector('img').alt = im.name;
      t.title = im.w ? `${im.name} · ${im.w}×${im.h}` : im.name;
      t.style.animationDelay = `${Math.min(fresh++, 6) * 40}ms`;
      t.querySelector('button').onclick = () => { pendingImages = pendingImages.filter((x) => x !== im); paintThumbs({ left: im }); input.focus(); };
      thumbOf.set(im, t);
      // The ones already there stay put: an element moved in the page plays its entrance again.
      const before = thumbOf.get(pendingImages[i - 1]);
      if (before) before.after(t); else box.prepend(t);
    }
  });
  box.hidden = false;
  if (blind) box.appendChild(el('small', 'thumb-warn', `${fa('triangle-exclamation')}${esc(modelName(curModel()))} can’t see images`));
}

// Files the agent may upload, per chat: in memory, in tools.js, and stored apart
// from the chat ("userFiles:<id>") so the chat's own saves stay small.
const userFilesKey = (id) => 'userFiles:' + id;
function useUserFiles(files) {
  chatUserFiles = files;
  setUserFiles(files);
  paintUserFiles();
}
function loadUserFiles(id) {
  useUserFiles([]);
  if (!id) return;
  chrome.storage.local.get(userFilesKey(id)).then((got) => {
    const list = got[userFilesKey(id)];
    if (chatId === id && Array.isArray(list)) useUserFiles(list.filter((f) => f?.name && typeof f.data === 'string'));
  }).catch(() => {});
}
function saveUserFiles() {
  if (!chatId || isPrivateWindow) return;
  const k = userFilesKey(chatId);
  (chatUserFiles.length ? chrome.storage.local.set({ [k]: chatUserFiles }) : chrome.storage.local.remove(k)).catch(() => {});
}
const fileBase64 = (file) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).replace(/^data:[^,]*,/, ''));
  r.onerror = () => rej(r.error);
  r.readAsDataURL(file);
});
async function addUserFiles(files) {
  const errs = [], done = [];
  let next = [...chatUserFiles];
  for (const file of files) {
    const r = validateUserFile({ name: file.name, type: file.type, size: file.size }, next);
    if (r.error) { errs.push(r.error); continue; }
    try {
      const data = await fileBase64(file);
      next = [...next.filter((f) => f.name.toLowerCase() !== r.entry.name.toLowerCase()), { ...r.entry, data }];
      done.push(r.entry.name);
    } catch { errs.push(`Couldn’t read “${r.entry.name}”.`); }
  }
  if (done.length) {
    useUserFiles(next);
    saveUserFiles();
    toast(done.length === 1 ? `Attached ${done[0]}` : `Attached ${done.length} files`);
  }
  if (errs.length) toast(errs[0], 3000);
}
// Pills next to the context files: what the agent can upload in this chat.
function paintUserFiles() {
  const box = $('#files');
  if (!box) return;
  box.querySelectorAll('.ufile').forEach((p) => p.remove());
  for (const f of chatUserFiles) {
    const pill = el('div', 'rule file ufile', `${fa('file-arrow-up')}<span></span><button type="button" aria-label="Remove this file" title="Remove">${fa('xmark')}</button>`);
    pill.querySelector('span').textContent = f.name;
    pill.title = `${f.name}: ${readableKind(f) ? 'the agent can read it, or upload it to a page' : 'the agent can upload it to a page'}`;
    pill.querySelector('button').onclick = () => { useUserFiles(chatUserFiles.filter((x) => x !== f)); saveUserFiles(); toast(`Removed ${f.name}`); };
    box.appendChild(pill);
  }
  box.hidden = !box.children.length;
  paintTray();
  $('#attachBtn')?.classList.toggle('on', box.children.length > 0);
}

// The active tab's selected text, for the message (D7). Quiet on pages scripts can't reach.
async function pageSelection(tab) {
  if (tab?.id == null || NO_PAGE.test(tab.url || '')) return '';
  const read = chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const a = document.activeElement;
      if (a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && /^(text|search|url|email|tel)$/i.test(a.type))) && a.selectionEnd > a.selectionStart) {
        return a.value.slice(a.selectionStart, a.selectionEnd).slice(0, 4000);
      }
      return String(getSelection?.() || '').slice(0, 4000);
    },
  }).then((r) => String(r?.[0]?.result || '')).catch(() => '');
  return Promise.race([read, new Promise((r) => setTimeout(() => r(''), 400))]);
}

// ── Drafts kept per chat (D6): storage "drafts", { [chatId or '']: text } ──
let drafts = {};
// In-session structured drafts (keeps inline tab/element pills intact across chat switches).
const draftParts = new Map();
// draftFor: the chat the composer's text belongs to, taken when it changed (a
// first message gives the chat its id before the debounced write lands).
let draftDirty = false, draftT = 0, draftFor = null, draftsLoaded = false;
const draftsReady = chrome.storage.local.get('drafts').then(({ drafts: d }) => { if (d && typeof d === 'object') drafts = { ...d, ...drafts }; }).catch(() => {}).finally(() => { draftsLoaded = true; });
function writeDraft() {
  clearTimeout(draftT);
  if (!draftDirty) return;
  draftDirty = false;
  const key = draftFor || '';
  // While a sent message is being edited, the draft is what was put aside for it.
  const aside = editing && editAside;
  const parts = aside ? editAside.parts : captureInputParts();
  if (parts.length) draftParts.set(key, parts);
  else draftParts.delete(key);
  drafts = setDraft(drafts, draftFor, aside ? partsText(parts) : getPlainDraftText());
  if (isPrivateWindow) return;
  // Not before the stored drafts are in, or they would be written over.
  if (draftsLoaded) putShared('drafts', drafts);
  else draftsReady.then(() => putShared('drafts', drafts));
}
function draftChanged() {
  draftDirty = true;
  draftFor = chatId;
  clearTimeout(draftT);
  draftT = setTimeout(writeDraft, 500);
}
// Before switching chats: what was typed is kept for the chat it was typed in.
const stashDraft = () => writeDraft();
function restoreDraft() {
  const id = chatId;
  const key = id || '';
  if (draftParts.has(key)) {
    restoreInputParts(draftParts.get(key));
  } else {
    input.value = drafts[key] || '';
    autosize(); updateSend();
  }
  draftsReady.then(() => {
    if (chatId === id && !draftDirty && !draftParts.has(key) && !input.value && !input.querySelector('.ctx-pill') && drafts[key]) {
      input.value = drafts[key]; autosize(); updateSend();
    }
  });
}
// The panel closing mid-typing.
addEventListener('pagehide', writeDraft);
// A setting changed moments ago: sent now if there is time, else at the next launch.
addEventListener('pagehide', () => { if (syncTimer) { clearTimeout(syncTimer); pushSettings(); } });
// A chat that is deleted takes its draft and its files with it: the ones picked
// for it, and the saved files uploaded in it and never pinned (returned, for undo).
function forgetChatExtras(ids) {
  let changed = false;
  for (const id of ids) {
    draftParts.delete(id || '');
    if (id in drafts) { delete drafts[id]; changed = true; }
  }
  if (changed) putShared('drafts', drafts);
  chrome.storage.local.remove(ids.map(userFilesKey)).catch(() => {});
  const gone = filesOfChats(contextFiles, ids);
  if (gone.length) { contextFiles = contextFiles.filter((f) => !gone.includes(f)); saveContextFiles(); paintFiles(); }
  return gone;
}

// ── Edit and resend, Run again (D4) ──
// editing: the stored message the next send replaces (with everything after it).
let editing = null;
// What the composer held when the edit began (text with its pills, images),
// put back after Cancel or once the edit is sent; the stored draft keeps it meanwhile.
let editAside = null;
const partsText = (parts) => parts.filter((p) => p.type === 'text').map((p) => p.text).join('').replace(/^ +/, '');
function startEdit(msg) {
  if (running || starting) { toast('Wait for the run to finish, or stop it'); return; }
  if (elsewhere) { toast('This chat is running in another window'); return; }
  if (!messages.includes(msg)) return;
  if (!editing) {
    writeDraft();
    editAside = { parts: captureInputParts(), images: pendingImages };
  }
  editing = msg;
  input.value = msg._display ?? '';
  pendingTabs = []; pickedElement = null; paintMentions();
  // Its images come back too, to keep or remove.
  const at = messages.indexOf(msg);
  const imgs = messages[at + 1]?._userImg ? userImages(messages[at + 1]) : [];
  pendingImages = imgs.map((i) => ({ ...i, w: 0, h: 0 }));
  paintThumbs();
  $('#editing').hidden = false;
  editSendIcon(true);
  thread.querySelectorAll('.msg-user.is-editing').forEach((b) => b.classList.remove('is-editing'));
  [...thread.querySelectorAll('.msg-user')].find((b) => b._msg === msg)?.classList.add('is-editing');
  autosize(); updateSend();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}
// Returns what was put aside when the edit began (null if nothing was being edited).
function endEdit() {
  const aside = editing ? editAside : null;
  editing = null;
  editAside = null;
  const bar = $('#editing');
  if (bar) bar.hidden = true;
  editSendIcon(false);
  thread?.querySelectorAll('.msg-user.is-editing').forEach((b) => b.classList.remove('is-editing'));
  return aside;
}
// The composer as it was before an edit.
function restoreAside(aside) {
  restoreInputParts(aside?.parts || []);
  pendingImages = aside?.images || [];
  paintThumbs(); paintMentions();
}
// While editing, Send shows a pencil: it applies the edit rather than sending a new message.
function editSendIcon(on) {
  sendBtn.querySelector('.arrow use')?.setAttribute('href', on ? '#i-pen' : '#i-arrow-up');
  sendBtn.setAttribute('aria-label', on ? 'Apply edit' : 'Send');
  sendBtn.title = on ? 'Apply edit (⏎)' : 'Send (⏎)';
}
function cancelEdit() { restoreAside(endEdit()); autosize(); updateSend(); draftChanged(); }
$('#editCancel').onclick = () => { cancelEdit(); input.focus(); };
function runAgain(msg) {
  if (running || starting) { toast('Wait for the run to finish, or stop it'); return; }
  if (elsewhere) { toast('This chat is running in another window'); return; }
  if (!messages.includes(msg)) return;
  const at = messages.indexOf(msg);
  const images = messages[at + 1]?._userImg ? userImages(messages[at + 1]) : [];
  send(msg._display ?? '', { images, cut: msg });
}
// Sets `msg` and everything after it aside as an earlier version (versions.js),
// and redraws the chat. The message sent next takes cutState.alt. False when it is gone.
let cutState = null;
function cutChat(msg) {
  const at = messages.indexOf(msg);
  if (at < 0) { toast('That message is no longer in this chat'); return false; }
  const before = { messages, alts: chatAlts, resumable };
  const r = cutVersion(messages, at, chatAlts, newId, slimMessagesForStorage);
  messages = r.messages;
  chatAlts = r.alts;
  cutState = { alt: r.alt, before };
  // The checklist and the prompt-cache shape are rebuilt from what is left.
  sentShape = null;
  restoreChecklist(messages);
  paintPlan();
  resumable = false;
  log('cut', { at, kept: messages.length, versions: r.alt.list.length });
  replay();
  return true;
}
// The send didn't go ahead after all (another window took the chat): put it back as it was.
function uncut() {
  if (!cutState) return;
  ({ messages, alts: chatAlts, resumable } = cutState.before);
  cutState = null;
  sentShape = null;
  restoreChecklist(messages);
  paintPlan();
  replay();
}
// "‹ n/m ›" on an edited message: show another version. The one shown now is kept;
// only the shown one is in the chat's messages (and so goes to the model).
function showVersion(msg, dir) {
  if (running || starting) { toast('Wait for the run to finish, or stop it'); return; }
  if (elsewhere) { toast('This chat is running in another window'); return; }
  const at = messages.indexOf(msg);
  if (at < 0 || !msg._alt) return;
  if (editing) cancelEdit();
  const r = switchVersion(messages, at, msg._alt.cur + dir, chatAlts, newId, slimMessagesForStorage);
  if (!r) return;
  messages = repair(r.messages);
  chatAlts = r.alts;
  sentShape = null;
  restoreChecklist(messages);
  paintPlan();
  resumable = false;
  const v = versionOf(messages[at]);
  log('version', { at, shown: v.n, of: v.of });
  replay();
  saveThread();
  // Focus stays on the control (on the other arrow at either end).
  const ctl = [...thread.querySelectorAll('.msg-user')].find((b) => b._msg === messages[at])?.querySelector('.msg-ver');
  const want = ctl?.querySelector(dir < 0 ? '.ver-prev' : '.ver-next');
  (want && !want.disabled ? want : ctl?.querySelector('button:not(:disabled)'))?.focus();
  announce(`Version ${v.n} of ${v.of}`);
}
// The control under a message that has versions.
function paintVersions(w, msg) {
  w.querySelector('.msg-ver')?.remove();
  const v = versionOf(msg);
  const acts = w.querySelector('.msg-acts');
  if (!v || !acts) return;
  const box = el('div', 'msg-ver', `<button type="button" class="ver-btn ver-prev" aria-label="Previous version" title="Previous version">${fa('chevron-right')}</button><span aria-hidden="true">${v.n}/${v.of}</span><button type="button" class="ver-btn ver-next" aria-label="Next version" title="Next version">${fa('chevron-right')}</button>`);
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', `Version ${v.n} of ${v.of}`);
  const prev = box.querySelector('.ver-prev'), next = box.querySelector('.ver-next');
  prev.disabled = v.n === 1;
  next.disabled = v.n === v.of;
  prev.onclick = () => showVersion(w._msg, -1);
  next.onclick = () => showVersion(w._msg, 1);
  // Last: always shown, at the bubble's edge; the hover actions appear beside it.
  acts.appendChild(box);
}

// ── Saved prompts (D3): storage "savedPrompts", prompts.js ──
let savedPrompts = [];
const BUILTIN_NAMES = SLASH_COMMANDS.map((c) => c.id);
const saveSavedPrompts = () => { paintSuggestions(); queueListSync(); return putShared('savedPrompts', savedPrompts); };
chrome.storage.local.get('savedPrompts').then(({ savedPrompts: p }) => { if (Array.isArray(p)) savedPrompts = p.filter((x) => x?.name && typeof x.text === 'string'); paintSuggestions(); }).catch(() => {});
const savedSlash = (q) => matchPrompts(savedPrompts, q);
// While a saved prompt's slots are being filled, Tab moves between them and a send with one left asks once.
const promptFill = { on: false, warned: false };
function usePrompt(p, text = p.text) {
  input.value = fillPageVars(text, pageNow);
  autosize(); updateSend(); draftChanged();
  input.focus();
  promptFill.on = promptParams(input.value).length > 0;
  promptFill.warned = false;
  if (!promptFill.on || !selectSlot(0)) input.setSelectionRange(input.value.length, input.value.length);
}
// /run name …: fills the prompt's slots from what follows the name, then sends it. With a
// slot still open it waits in the composer instead.
function runPrompt({ name, args }) {
  const p = savedPrompts.find((x) => x.name === name);
  if (!p) {
    toast(name ? `There is no saved prompt called ${name}` : savedPrompts.length ? `Say which one: ${savedPrompts.slice(0, 4).map((x) => x.name).join(', ')}${savedPrompts.length > 4 ? '…' : ''}` : 'No saved prompts yet. Add one in Settings › Instructions', 3200);
    return;
  }
  usePrompt(p, applyRun(p.text, args));
  if (!promptFill.on) submit();
}
function selectSlot(from) {
  const s = nextSlot(input.value, from);
  if (!s) { promptFill.on = false; return false; }
  input.setSelectionRange(s.start, s.end);
  return true;
}
function slotsWarn(v) {
  if (!promptFill.on) return false;
  const s = nextSlot(v, 0);
  if (!s || promptFill.warned) { promptFill.on = false; return false; }
  promptFill.warned = true;
  input.focus();
  input.setSelectionRange(s.start, s.end);
  toast(`Fill in {${s.name}} first (Tab moves between them). Send again to send it as it is.`, 3200);
  return true;
}
// ── Form-fill profile (D12: profile.js) ──
function paintProfile() {
  const box = $('#profileFields');
  if (!box) return;
  const p = { ...EMPTY_PROFILE, ...(S.profile || {}) };
  if ($('#setProfileOn')) $('#setProfileOn').checked = !!p.enabled;
  const count = profileFilledCount(p);
  if ($('#profileStatus')) {
    $('#profileStatus').textContent = p.enabled
      ? (count ? `${count} detail${count === 1 ? '' : 's'} saved` : 'Add your details below')
      : (count ? `Off. ${count} detail${count === 1 ? '' : 's'} saved` : 'Off');
  }
  if (!box.children.length) {
    for (const f of PROFILE_FIELDS) {
      const wide = f.key === 'address' || f.key === 'website' ? ' wide' : '';
      const row = el('label', wide, `<span>${esc(f.label)}</span><input type="text" data-pkey="${f.key}" placeholder="${esc(f.placeholder)}" spellcheck="false" autocomplete="off" maxlength="120">`);
      box.appendChild(row);
    }
  }
  box.querySelectorAll('input[data-pkey]').forEach((inp) => { inp.value = p[inp.dataset.pkey] || ''; });
  if ($('#profileErr')) $('#profileErr').hidden = true;
}
$('#setProfileOn')?.addEventListener('change', (e) => {
  S.profile = { ...EMPTY_PROFILE, ...(S.profile || {}), enabled: e.target.checked };
  save();
  paintProfile();
  paintSetNav();
});
$('#profileForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const raw = { enabled: !!$('#setProfileOn')?.checked };
  $('#profileFields')?.querySelectorAll('input[data-pkey]').forEach((inp) => { raw[inp.dataset.pkey] = inp.value; });
  const r = validateProfile(raw);
  const err = $('#profileErr');
  if (r.error) {
    if (err) { err.textContent = r.error; err.hidden = false; }
    return;
  }
  if (err) err.hidden = true;
  S.profile = r.profile;
  save();
  paintProfile();
  toast('Form-fill profile saved');
});
$('#profileClear')?.addEventListener('click', () => {
  S.profile = { ...EMPTY_PROFILE };
  save();
  paintProfile();
  toast('Form-fill profile cleared');
});

let promptEditId = null;
function paintPrompts() {
  const box = $('#promptList');
  if (!box) return;
  setCount('#setPromptsN', savedPrompts.length);
  box.innerHTML = '';
  for (const p of savedPrompts) {
    const row = el('div', 'mem prompt-row', `<div class="mem-body"><div class="mem-sites"></div><div class="mem-text"></div></div>
      <button type="button" class="mem-del" title="Edit prompt" aria-label="Edit prompt">${fa('pen')}</button>
      <button type="button" class="mem-del" title="Delete prompt" aria-label="Delete prompt">${fa('trash-can')}</button>`);
    row.querySelector('.mem-sites').textContent = '/' + p.name + (p.sites?.length ? ` · ${p.sites.join(', ')}` : '');
    row.querySelector('.mem-text').textContent = p.text;
    const [edit, del] = row.querySelectorAll('.mem-del');
    edit.onclick = () => {
      promptEditId = p.id;
      $('#promptName').value = p.name; $('#promptText').value = p.text; $('#promptSites').value = (p.sites || []).join(', ');
      $('#promptSave').textContent = 'Save changes';
      showAdd('promptForm', true);
      $('#promptText').focus();
    };
    del.onclick = () => {
      savedPrompts = savedPrompts.filter((x) => x !== p);
      if (promptEditId === p.id) resetPromptForm();
      saveSavedPrompts(); paintPrompts(); toast(`Deleted /${p.name}`);
    };
    box.appendChild(row);
  }
  $('#promptCount').textContent = savedPrompts.length ? `${savedPrompts.length}/${PROMPT_MAX}` : '';
  $('#promptExport').disabled = !savedPrompts.length;
}
function resetPromptForm() {
  promptEditId = null;
  $('#promptName').value = ''; $('#promptText').value = ''; $('#promptSites').value = '';
  $('#promptSave').textContent = 'Save prompt';
  $('#promptErr').hidden = true;
  showAdd('promptForm', false);
}
$('#promptCancel').onclick = resetPromptForm;
$('#promptForm').onsubmit = (e) => {
  e.preventDefault();
  const r = validatePrompt({ name: $('#promptName').value, text: $('#promptText').value, sites: $('#promptSites').value }, savedPrompts, { builtins: BUILTIN_NAMES, id: promptEditId });
  const err = $('#promptErr');
  err.textContent = r.error || ''; err.hidden = !r.error;
  if (r.error) return;
  if (promptEditId) savedPrompts = savedPrompts.map((p) => (p.id === promptEditId ? { ...p, sites: undefined, ...r.entry, updated: Date.now() } : p));
  else savedPrompts = [...savedPrompts, { id: newId(), ...r.entry, created: Date.now() }];
  saveSavedPrompts();
  toast(promptEditId ? `Saved /${r.entry.name}` : `Saved: type /${r.entry.name} to use it`);
  resetPromptForm();
  paintPrompts();
};
// One file input for the JSON imports (saved prompts, backups); `onJson` says which.
const jsonFile = $('#jsonFile');
let onJson = null;
let jsonMax = 0;
// maxBytes: a file larger than this isn't read at all (an untrusted file, read whole into memory).
function pickJson(fn, { maxBytes = 0 } = {}) { onJson = fn; jsonMax = maxBytes; jsonFile.value = ''; jsonFile.click(); }
jsonFile.onchange = async () => {
  const f = jsonFile.files?.[0];
  if (!f || !onJson) return;
  if (jsonMax && f.size > jsonMax) { onJson(null, f, `That file is too large to import (over ${Math.round(jsonMax / 1048576)} MB).`); return; }
  let data;
  try { data = JSON.parse(await f.text()); } catch { if (jsonMax) onJson(null, f, 'That file isn’t a TuffAgent chat export (it isn’t JSON).'); else toast('That file isn’t valid JSON', 2600); return; }
  onJson(data, f);
};

// ── Import chats (Settings › Usage and data, History): chatimport.js checks the file ──
// Imported chats are written like any saved chat (chatstore.js), with new ids, and
// their rows go into the index in the same lock as every other index change.
async function importChats(data) {
  const area = chrome.storage.local;
  let rows = [];
  const r = await chatsLocked(async () => {
    const { chats = [] } = await area.get('chats');
    const res = readChatExport(data, { existing: chats, newId, packs: PACKS.map((p) => p.id) });
    if (res.error || !res.chats.length) return res;
    try {
      for (const c of res.chats) {
        const { messages: msgs, log: lg, alts, ...meta } = c;
        const plan = planChat({ id: c.id, meta, messages: msgs, log: lg, alts }, null, null);
        await commitChat(area, c.id, plan);
        rows.push({ id: c.id, title: c.title, created: c.created, updated: c.updated, model: c.model, steps: c.steps, print: c.print, w: plan.head.w,
          ...(c.name ? { name: c.name } : {}), ...(c.autoName ? { autoName: c.autoName } : {}), ...(c.starred ? { starred: true } : {}), ...chatTotals(lg) });
      }
    } catch (e) {
      res.failed = String(e?.message || e);
    } finally {
      // Whatever was written is listed (a full disk stops the rest).
      if (rows.length) await area.set({ chats: [...chats, ...rows].sort((a, b) => (b.updated || 0) - (a.updated || 0)) });
    }
    res.chats = res.chats.slice(0, rows.length);
    return res;
  });
  return r;
}
function showImport(text, { error = false } = {}) {
  const m = $('#chatImportMsg');
  if (m && document.querySelector('#settings.show')) { m.textContent = text; m.hidden = false; m.classList.toggle('err', error); }
  toast(text, error ? 4000 : 3200);
  announce(text);
}
function pickChats() {
  if (isPrivateWindow) { showImport('Chats aren’t saved in a private window, so they can’t be imported here.', { error: true }); return; }
  pickJson(async (data, f, err) => {
    if (err) { showImport(err, { error: true }); return; }
    const r = await importChats(data);
    if (r.error) { showImport(r.error, { error: true }); return; }
    showImport(importSummary(r) + (r.failed ? ` Storage refused the rest: ${r.failed.slice(0, 80)}` : ''), { error: !r.chats.length });
    paintStorage();
    if (document.querySelector('#history.show')) renderHistory({ how: 'move' });
  }, { maxBytes: IMPORT_LIMITS.fileBytes });
}
$('#importChats').onclick = pickChats;
function downloadText(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = el('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const stampNow = () => new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
$('#promptExport').onclick = () => download(`tuffagent-prompts-${stampNow()}.json`, exportPrompts(savedPrompts));
$('#promptImport').onclick = () => pickJson((data) => {
  const r = importPrompts(data, savedPrompts, { builtins: BUILTIN_NAMES, newId });
  const err = $('#promptErr');
  err.textContent = r.error || ''; err.hidden = !r.error;
  if (r.error) return;
  savedPrompts = r.prompts;
  saveSavedPrompts(); paintPrompts();
  toast([r.added && `${r.added} added`, r.replaced && `${r.replaced} replaced`, r.skipped && `${r.skipped} skipped`].filter(Boolean).join(', ') || 'Nothing to import', 2600);
});

// ── Right-click "Ask TuffAgent about…" (D2): background.js leaves it in storage.session ──
async function takeHandoff(h) {
  if (TASK || !freshHandoff(h, agent.windowId)) return;
  chrome.storage.session?.remove('handoff').catch(() => {});
  const text = handoffText(h);
  const cur = input.value.trim();
  input.value = cur ? `${text}${cur}` : text;
  autosize(); updateSend(); draftChanged();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  announce('Added to the message. Say what you want to know, then send.');
}
chrome.storage.onChanged?.addListener((ch, area) => { if (area === 'session' && ch.handoff?.newValue) takeHandoff(ch.handoff.newValue); });
// Another window started or ended a run on the open chat (its heartbeat, shared.js runClaims).
chrome.storage.onChanged?.addListener((ch) => { if (chatId && runs.key(chatId) in ch && ch[runs.key(chatId)].newValue?.by !== runs.me) checkElsewhere(); });
const checkHandoff = () => chrome.storage.session?.get('handoff').then(({ handoff }) => takeHandoff(handoff)).catch(() => {});

// ── Settings › Usage and data › Backup (D10): backup.js. Keys never go in or out. ──
let backupPending = null;
function askBackup(text, { yes = 'Replace', keys = false } = {}, fn) {
  backupPending = fn;
  $('#backupAskText').textContent = text;
  $('#backupYes').textContent = yes;
  $('#resetKeysRow').hidden = !keys;
  $('#resetKeys').checked = false;
  $('#backupErr').hidden = true;
  $('#backupAsk').hidden = false;
  $('#backupNo').focus();
}
const closeBackupAsk = () => { backupPending = null; $('#backupAsk').hidden = true; };
$('#backupNo').onclick = closeBackupAsk;
$('#backupYes').onclick = async () => { const fn = backupPending; closeBackupAsk(); await fn?.(); };
function backupError(text) { const e = $('#backupErr'); e.textContent = text; e.hidden = !text; }
// Everything the panel shows from settings, after they change underneath it.
function repaintAll() {
  paintTheme(); paintDensity(); paintModel();
  setMode(S.mode, { silent: true });
  if (document.querySelector('#settings.show')) paintSettings();
}
$('#backupExport').onclick = async () => {
  await draftsReady;
  download(`tuffagent-backup-${stampNow()}.json`, makeBackup({ settings: S, memory, savedPrompts, contextFiles }, { version: VERSION }));
  toast('Backup exported (no keys in it)');
};
$('#backupImport').onclick = () => pickJson((data) => {
  const b = readBackup(data, DEFAULTS);
  if (b.error) { backupError(b.error); return; }
  const parts = [b.settings && 'settings', b.memory && `${b.memory.length} site note${b.memory.length === 1 ? '' : 's'}`,
    b.savedPrompts && `${b.savedPrompts.length} saved prompt${b.savedPrompts.length === 1 ? '' : 's'}`,
    b.contextFiles && `${b.contextFiles.length} file${b.contextFiles.length === 1 ? '' : 's'}`].filter(Boolean);
  if (!parts.length) { backupError('That backup is empty.'); return; }
  const from = b.exportedAt ? ` from ${new Date(b.exportedAt).toLocaleDateString()}` : '';
  askBackup(`Replace your ${parts.join(', ')} with the backup${from}? Provider keys stay as they are.`, {}, async () => {
    if (running) await halt();
    if (b.settings) { S = importSettings(S, b.settings, DEFAULTS); save(); }
    if (b.memory) { memory = b.memory.map((m) => ({ ...m, id: m.id || newId() })); saveMemory(); }
    if (b.savedPrompts) { savedPrompts = b.savedPrompts.map((p) => ({ ...p, id: p.id || newId() })); saveSavedPrompts(); }
    if (b.contextFiles) {
      contextFiles = b.contextFiles.map((f) => normalizeFile({ ...f, id: f.id || newId(), chars: f.content.length }));
      saveContextFiles();
    }
    repaintAll();
    paintMemory(); paintFiles(); paintPrompts();
    toast('Backup imported');
  });
});
$('#settingsReset').onclick = () => askBackup('Put every setting back to its default? Site notes, saved prompts, files and chats are kept.', { yes: 'Reset', keys: true }, async () => {
  if (running) await halt();
  const keepKeys = !$('#resetKeys').checked;
  S = resetSettings(S, DEFAULTS, { keepKeys });
  save();
  repaintAll();
  toast(keepKeys ? 'Settings reset (keys kept)' : 'Settings reset and keys removed');
  if (isConnected(PLAN) && !isConnected(S.backend)) usePlan();
  if (!anyConnected()) planScreen.open();
});

// ── Settings › Usage and data › Sync › Sync settings (D10): settingsync.js. ──
// Preferences follow the user to their other browsers through chrome.storage.sync.
// Keys, the provider and model, and the form-fill profile stay on this device.
const SYNC = chrome.storage?.sync;
// 's:<name>' → the JSON sync storage last had for it (written here or read from it). Kept in local
// storage (settingsSent), so a change made just before the panel closed is still known as unsent.
let syncSent = {};
let syncTimer = 0;
let syncTooBig = [];
let syncFailed = '';
function queueSettingsSync() {
  if (!S.syncSettings || !SYNC || TASK) return;
  clearTimeout(syncTimer);
  // Typing in Custom instructions saves on every key: one write once it stops.
  syncTimer = setTimeout(pushSettings, 1500);
}
async function pushSettings() {
  syncTimer = 0;
  if (!S.syncSettings || !SYNC) return;
  const { items, tooBig } = syncItems(S, DEFAULTS);
  const diff = changedItems(items, syncSent);
  syncTooBig = tooBig;
  if (Object.keys(diff).length) {
    try {
      await SYNC.set(diff);
      for (const [k, v] of Object.entries(diff)) syncSent[k] = JSON.stringify(v);
      await keepSent();
      syncFailed = '';
    } catch (e) {
      syncFailed = String(e?.message || e);
    }
  }
  paintSync();
}
const keepSent = () => chrome.storage.local.set({ settingsSent: syncSent }).catch(() => {});
// Read what sync has and take it in. Settings changed here and not yet sent win. first (at boot, or
// when turning sync on): only those sync had before; it wins for the rest. Returns how many
// settings sync had.
async function pullSettings({ first = false, paint = true } = {}) {
  if (!S.syncSettings || !SYNC) return 0;
  const raw = await SYNC.get(null).catch(() => null);
  if (!raw) return 0;
  const skip = unsentKeys(S, DEFAULTS, syncSent, { known: first });
  const synced = readSynced(raw, DEFAULTS);
  for (const [k, v] of Object.entries(raw)) if (k.startsWith(SYNC_PREFIX)) syncSent[k] = JSON.stringify(v);
  const { next, changed } = applySynced(S, synced, DEFAULTS, { skip });
  if (changed.length) {
    S = next;
    const wrote = writeSettings();
    if (paint) { paintTheme(); paintDensity(); paintMode(); paintTotals(); if (document.querySelector('#settings.show')) paintSettings(); }
    await wrote;
  }
  // After the settings: the other way round, closing in between would make the old ones look new.
  await keepSent();
  return Object.keys(synced).length;
}
function paintSync() {
  const box = $('#setSync');
  if (!box) return;
  $('#syncRow').hidden = !SYNC;
  box.checked = !!S.syncSettings;
  const note = $('#syncNote');
  const names = { instructions: 'Custom instructions', siteRules: 'Site rules', prices: 'Model prices' };
  const text = !S.syncSettings ? ''
    : syncFailed ? `Couldn’t sync: ${syncFailed}`
    : syncTooBig.length ? `Too long to sync, kept on this browser: ${syncTooBig.map((k) => names[k] || k).join(', ')}` : '';
  note.textContent = text;
  note.hidden = !text;
  $('#syncListsRow').hidden = !SYNC;
  $('#setSyncLists').checked = !!S.syncLists;
  const lists = !S.syncLists ? '' : listsFailed ? `Couldn’t sync notes and prompts: ${listsFailed}`
    : listsLeft ? `${listsLeft} ${listsLeft === 1 ? 'entry stays' : 'entries stay'} on this browser: too big or too many for sync, or with what looks like a password.` : '';
  $('#syncListsNote').textContent = lists;
  $('#syncListsNote').hidden = !lists;
  $('#setSyncNav').hidden = !SYNC;
  paintSetNav();
}
async function setSettingsSync(on) {
  S.syncSettings = on;
  writeSettings();
  clearTimeout(syncTimer); syncTimer = 0;
  syncSent = {}; syncTooBig = []; syncFailed = '';
  await chrome.storage.local.remove('settingsSent').catch(() => {});
  if (on) {
    // Another browser already syncing: take its settings. Otherwise this one's go up.
    const had = await pullSettings({ first: true });
    await pushSettings();
    toast(had ? 'Using the settings synced from your other browser' : 'Settings will sync to your other browsers', 2600);
  }
  paintSync();
}
// ── Settings › Usage and data › Sync › Sync notes and prompts: listsync.js. ──
let listTimer = 0, listsLeft = 0, listsFailed = '', listsTurn = Promise.resolve();
function queueListSync(ms = 2000) {
  if (!S.syncLists || !SYNC || TASK || isPrivateWindow) return;
  clearTimeout(listTimer);
  listTimer = setTimeout(() => syncLists().catch(() => {}), ms);
}
// Brings the lists and sync together, one panel at a time. Read from storage, which has every
// panel's latest, under the lock the scheduler writes its list with.
const syncLists = () => (listsTurn = listsTurn.catch(() => {}).then(() => withLock('tuff-schedules', async () => {
  if (!S.syncLists || !SYNC || isPrivateWindow) return;
  const raw = await SYNC.get(null).catch((e) => { listsFailed = String(e?.message || e); return null; });
  if (!raw) { paintSync(); return; }
  const { listSync = {}, ...lists } = await chrome.storage.local.get(['memory', 'savedPrompts', 'schedules', 'listSync']);
  const r = mergeLists(lists, raw, listSync, { builtins: BUILTIN_NAMES });
  if (r.changed.includes('memory')) { memory = r.lists.memory; putShared('memory', memory); paintMemory(); }
  if (r.changed.includes('savedPrompts')) { savedPrompts = r.lists.savedPrompts; putShared('savedPrompts', savedPrompts); paintPrompts(); paintSuggestions(); }
  if (r.changed.includes('schedules')) {
    schedules = r.lists.schedules;
    await chrome.storage.local.set({ schedules });
    armSchedules(schedules);
    paintSchedules();
  }
  listsLeft = r.left; listsFailed = '';
  try {
    if (Object.keys(r.up).length) await SYNC.set(r.up);
    if (r.drop.length) await SYNC.remove(r.drop);
    await chrome.storage.local.set({ listSync: r.base });
  } catch (e) { listsFailed = String(e?.message || e); } // what was agreed before stands, and it is tried again
  paintSync();
})));
$('#setSyncLists').onchange = async (e) => {
  S.syncLists = e.target.checked;
  writeSettings();
  clearTimeout(listTimer);
  listsLeft = 0; listsFailed = '';
  if (S.syncLists) { await syncLists(); if (!listsFailed) toast('Notes and prompts will sync to your other browsers', 2600); }
  else {
    // Taken out of the account too. A browser that still syncs puts its own back.
    await listsTurn.catch(() => {});
    const keys = Object.keys(await SYNC.get(null).catch(() => ({}))).filter(isListKey);
    if (keys.length) await SYNC.remove(keys).catch(() => {});
    await chrome.storage.local.remove('listSync');
  }
  paintSync();
};
$('#setSync').onchange = (e) => setSettingsSync(e.target.checked);
chrome.storage.onChanged?.addListener((ch, area) => {
  if (area === 'sync' && Object.keys(ch).some(isListKey)) queueListSync(500);
  if (area !== 'sync' || TASK || !S.syncSettings || !Object.keys(ch).some((k) => k.startsWith(SYNC_PREFIX))) return;
  pullSettings();
});

// ── Two panels at once (A9): shared.js. ──
// A panel in another window wrote settings or a shared list: this panel takes it in, so its
// next save doesn't put the old copy back. This window's mode (a locked tab) stays its own.
chrome.storage.onChanged?.addListener((ch, area) => {
  if (area !== 'local' || TASK) return;
  const theirs = (k) => k in ch && ownWrites.foreign(k, ch[k].newValue);
  const nv = (k) => ch[k].newValue;
  if (theirs('settings') && nv('settings') && typeof nv('settings') === 'object') {
    S = { ...DEFAULTS, ...nv('settings'), mode: S.mode };
    paintTheme(); paintDensity(); paintModel(); paintMode(); paintKeys();
    if (document.querySelector('#settings.show')) paintSettings();
  }
  if (theirs('wallUpload')) { upload = nv('wallUpload') || null; paintTheme(); paintLook(); }
  if (theirs('memory')) { memory = Array.isArray(nv('memory')) ? nv('memory') : []; paintMemory(); }
  if (theirs('contextFiles')) {
    const saved = nv('contextFiles');
    contextFiles = Array.isArray(saved) ? saved.filter((f) => f && f.id && f.name && typeof f.content === 'string').map(normalizeFile) : [];
    paintFiles();
  }
  if (theirs('savedPrompts')) {
    const saved = nv('savedPrompts');
    savedPrompts = Array.isArray(saved) ? saved.filter((x) => x?.name && typeof x.text === 'string') : [];
    paintPrompts();
  }
  if (theirs('prompts') && Array.isArray(nv('prompts'))) recall.list = nv('prompts');
  if (theirs('stats') && typeof nv('stats')?.tokens === 'number') { stats = { ...EMPTY_STATS, ...nv('stats') }; paintUsage(); }
  if (theirs('drafts')) drafts = mergeDrafts(nv('drafts'), drafts, chatId);
});

// ── Expert consult ──
function paintConsult() {
  const c = S.consult;
  const on = $('#setConsult');
  if (!on) return;
  on.checked = !!c.enabled;
  $('#consultRows').classList.toggle('off', !c.enabled);
  $('#setConsultIcon').innerHTML = providerIcon(c.model || c.backend);
  setValue('#setConsultModelBtn', '#setConsultName', c.model ? modelName(c.model, c.backend) : 'Not chosen', 'Expert model', 'Change');
  $('#setConsultEffort').value = c.effort;
  $('#setConsultStrict').checked = !!c.strict;
  $('#setConsultStrictRow').classList.toggle('off', !c.effort || c.effort === 'auto');
  $('#setConsultMax').value = c.maxCalls;
  const warn = $('#consultWarn');
  warn.textContent = !c.enabled ? '' : !c.model ? 'Choose an expert model.' : !isConnected(c.backend) ? `${BACKENDS[c.backend]?.name} isn’t connected, so consult is off until it is.` : '';
  warn.hidden = !warn.textContent;
  paintPrices();
}
// The expert is on but its provider isn't connected: move it to the strongest model
// the connected providers can reach. Left as it is when none of them can.
function fitConsult() {
  if (!S.consult.enabled || isConnected(S.consult.backend)) return;
  if (isConnected('anthropic')) S.consult = { ...S.consult, backend: 'anthropic', model: 'claude-sonnet-5-5' };
  else if (isConnected(OPENROUTER)) S.consult = { ...S.consult, backend: OPENROUTER, model: 'anthropic/claude-sonnet-5.5' };
  else if (isConnected(PLAN)) S.consult = { ...S.consult, backend: PLAN, model: 'smart' };
}
$('#setConsult').onchange = (e) => {
  S.consult = { ...S.consult, enabled: e.target.checked };
  if (S.consult.enabled && !anyConnected()) { S.consult = { ...S.consult, enabled: false }; connectMain(); }
  fitConsult();
  save();
  paintConsult();
};
$('#setConsultModelBtn').onclick = () => openPicker('consult');
$('#setConsultEffort').onchange = (e) => { S.consult = { ...S.consult, effort: e.target.value }; save(); paintEffort(); paintConsult(); };
$('#setConsultStrict').onchange = (e) => { S.consult = { ...S.consult, strict: e.target.checked }; save(); };
$('#setConsultMax').onchange = (e) => {
  const n = Math.max(1, Math.min(50, Math.round(+e.target.value) || DEFAULT_MAX_CALLS));
  e.target.value = n;
  S.consult = { ...S.consult, maxCalls: n };
  save();
};

// Prices for models no catalog knows. OpenRouter reports its own cost, so only
// direct providers get fields. Typed prices are USD per million tokens.
function paintPrices() {
  const box = $('#priceList');
  if (!box) return;
  box.innerHTML = '';
  const rows = [['Main', S.backend, S.model]];
  if (S.consult.enabled && S.consult.model) rows.push(['Expert', S.consult.backend, S.consult.model]);
  const direct = rows.filter(([, b]) => b !== OPENROUTER && b !== PLAN);
  $('#priceBox').hidden = $('#priceNav').hidden = !direct.length;
  $('#setPricesN').textContent = direct.length || '';
  for (const [role, backend, model] of direct) {
    const p = priceOf(backend, model);
    const key = priceKey(backend, model);
    const ov = S.prices[key];
    const per = (v) => (v == null ? '' : +(v * 1e6).toFixed(4));
    const note = ov ? 'Using your price.' : p ? 'From the catalog. Type a price to override.' : 'No price known: cost counts as $0 until you add one.';
    const row = el('div', 'price-row', `<div class="price-name"><b>${esc(role)}</b><small>${esc(modelName(model, backend))}</small></div>
      <label>in<input class="num pr-in" type="number" min="0" step="any" inputmode="decimal" placeholder="${p ? per(p.in) : '0.00'}" value="${ov ? ov[0] : ''}"></label>
      <label>out<input class="num pr-out" type="number" min="0" step="any" inputmode="decimal" placeholder="${p ? per(p.out) : '0.00'}" value="${ov ? ov[1] : ''}"></label>
      <small class="price-note">${esc(note)}</small>`);
    const [pin, pout] = [row.querySelector('.pr-in'), row.querySelector('.pr-out')];
    const commit = () => {
      const a = pin.value.trim(), b = pout.value.trim();
      const next = { ...S.prices };
      if (a === '' && b === '') delete next[key];
      else if (a !== '' && b !== '' && +a >= 0 && +b >= 0) next[key] = [+a, +b];
      else return;
      S.prices = next;
      save();
    };
    pin.oninput = commit;
    pout.oninput = commit;
    box.appendChild(row);
  }
}

// ── Providers ──
let expandedProv = null;
function paintProviderSummary() {
  const on = BACKEND_IDS.filter(isConnected);
  setValue('#setProvBtn', '#setProvName', on.length ? shortName(on[0]) + (on.length > 1 ? ` +${on.length - 1}` : '') : 'None', 'Providers and keys', 'Manage');
  $('#setProviders').textContent = on.length ? `Connected: ${on.map(shortName).join(', ')}` : 'None connected';
}
function openProviders() {
  $('#onboard').hidden = true;
  shadeUnderOnboard();
  expandedProv = null;
  renderProviders();
  openSheet('#providers');
}
function maskKey(k) {
  if (!k) return '';
  return k.length > 10 ? `${k.slice(0, 6)}…${k.slice(-4)}` : '••••••';
}
function hostOf(url) {
  try { return new URL(url).host; } catch { return url; }
}
function renderProviders() {
  const box = $('#provList');
  const keep = box.scrollTop;
  box.innerHTML = '';
  const connected = BACKEND_IDS.filter(isConnected);
  const available = BACKEND_IDS.filter((id) => !isConnected(id));
  const addGroup = (label, ids) => {
    if (!ids.length) return;
    if (label) box.appendChild(el('h3', 'set-cap', label));
    const card = box.appendChild(el('div', 'set-rows'));
    for (const id of ids) card.appendChild(providerCard(id));
  };
  if (connected.length) {
    addGroup('Connected', connected);
    addGroup('Add a provider', available);
  } else {
    addGroup('', BACKEND_IDS);
  }
  box.appendChild(el('p', 'set-foot', 'The main model and the expert can each use a different provider. Keys stay in this browser.'));
  box.scrollTop = keep;
}
function providerCard(id) {
  const b = BACKENDS[id];
  const on = isConnected(id);
  const open = expandedProv === id;
  const saved = S.keys[id];
  const customBase = S.bases[id] || '';
  const sub = on
    ? (saved ? `${maskKey(saved)}${customBase ? ` · ${hostOf(customBase)}` : ''}` : hostOf(customBase))
    : '';
  const card = el('div', 'prov-card' + (on ? ' on' : '') + (open ? ' open' : ''));
  card.dataset.id = id;
  card.innerHTML = `<button type="button" class="prov-head" aria-expanded="${open}">
      <span class="set-prov">${id === 'custom' ? fa('plug') : providerIcon(id)}</span>
      <span class="prov-id"><b>${esc(b.name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${fa('chevron-right', 'prov-chev')}
    </button>
    <div class="prov-body"><div><div class="prov-form">
      <p class="prov-desc">${esc(b.blurb)}</p>
      <div class="field">${fa('key')}<input class="pk" type="password" autocomplete="off" spellcheck="false" aria-label="${esc(b.name)} API key" placeholder="${saved ? `${esc(maskKey(saved))}  (saved)` : esc(b.keyHint)}"><button class="reveal" type="button" title="Show key" aria-label="Show key" aria-pressed="false">${fa('eye')}</button></div>
      <details class="prov-adv"${b.editableBase || customBase ? ' open' : ''}><summary>${fa('chevron-right')}Base URL${b.editableBase ? '' : ' (optional)'}</summary>
        <input class="pb" type="text" spellcheck="false" autocomplete="off" aria-label="${esc(b.name)} base URL" placeholder="${esc(b.base || 'https://your-server/v1')}" value="${esc(customBase)}"></details>
      <div class="prov-acts"></div>
      <p class="prov-err"></p>
    </div></div></div>`;
  const head = card.querySelector('.prov-head');
  const keyIn = card.querySelector('.pk');
  const baseIn = card.querySelector('.pb');
  const reveal = card.querySelector('.reveal');
  const acts = card.querySelector('.prov-acts');
  const err = card.querySelector('.prov-err');
  const say = (t) => { err.textContent = t; };
  head.onclick = () => {
    const opening = !card.classList.contains('open');
    for (const c of $('#provList').querySelectorAll('.prov-card.open')) {
      if (c === card) continue;
      c.classList.remove('open');
      c.querySelector('.prov-head')?.setAttribute('aria-expanded', 'false');
    }
    card.classList.toggle('open', opening);
    head.setAttribute('aria-expanded', String(opening));
    expandedProv = opening ? id : null;
    if (opening) {
      setTimeout(() => {
        card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        (b.editableBase && !baseIn.value.trim() ? baseIn : keyIn).focus();
      }, 60);
    }
  };
  reveal.onclick = () => {
    const show = keyIn.type === 'password';
    keyIn.type = show ? 'text' : 'password';
    reveal.setAttribute('aria-pressed', String(show));
    reveal.title = show ? 'Hide key' : 'Show key';
    reveal.setAttribute('aria-label', reveal.title);
    reveal.innerHTML = fa(show ? 'eye-slash' : 'eye');
    keyIn.focus();
  };
  const connect = el('button', 'btn primary sm', `<span>${on ? 'Save' : 'Connect'}</span><i class="spin"></i>`);
  connect.type = 'button';
  acts.appendChild(connect);
  const submitOnEnter = (e) => { if (e.key === 'Enter') { e.preventDefault(); connect.click(); } };
  keyIn.addEventListener('keydown', submitOnEnter);
  baseIn.addEventListener('keydown', submitOnEnter);
  // Custom endpoint: check it answers, list what it has, and whether its models take tools.
  if (b.editableBase) {
    const test = el('button', 'btn ghost sm', '<span>Test connection</span><i class="spin"></i>');
    test.type = 'button';
    const note = card.querySelector('.prov-form').appendChild(el('p', 'prov-note'));
    note.textContent = OLLAMA_NOTE;
    test.onclick = async () => {
      say('');
      test.classList.add('loading');
      const r = await probeEndpoint(baseIn.value || S.bases[id] || '', keyIn.value.trim() || saved || '');
      test.classList.remove('loading');
      note.textContent = r.text;
      note.classList.toggle('bad', !r.ok);
      announce(r.text);
    };
    acts.appendChild(test);
  }
  if (b.keyUrl) {
    const get = el('a', 'btn ghost sm', `<span>Get a key</span>${fa('arrow-up-right-from-square')}`);
    Object.assign(get, { href: b.keyUrl, target: '_blank', rel: 'noopener' });
    acts.appendChild(get);
  }
  if (on) {
    const drop = el('button', 'btn ghost sm danger prov-drop', 'Disconnect');
    drop.type = 'button';
    drop.onclick = async () => {
      if (!drop.classList.contains('confirm')) {
        drop.classList.add('confirm'); drop.textContent = 'Sure?';
        setTimeout(() => { if (drop.isConnected) { drop.classList.remove('confirm'); drop.textContent = 'Disconnect'; } }, 2500);
        return;
      }
      const keys = { ...S.keys }, bases = { ...S.bases };
      delete keys[id]; delete bases[id];
      S.keys = keys; S.bases = bases;
      delete backendModels[id];
      chrome.storage.local.remove('bm:' + id).catch(() => {});
      expandedProv = null;
      save();
      paintProviderSummary(); paintModel(); renderProviders();
      toast(`${shortName(id)} disconnected`);
    };
    acts.appendChild(drop);
  }
  connect.onclick = async () => {
    const key = keyIn.value.trim() || saved || '';
    const base = baseIn.value.trim().replace(/\/+$/, '');
    say('');
    if (!key && !(id === 'custom' && base)) { say('Paste an API key.'); return; }
    const trial = backendOf(id, { keys: { [id]: key }, bases: { ...S.bases, [id]: base } });
    if (!trial.base) { say('Set the base URL.'); return; }
    connect.classList.add('loading');
    try { await checkBackend(trial); }
    catch (e) { say(e.message); connect.classList.remove('loading'); return; }
    connect.classList.remove('loading');
    const bases = { ...S.bases };
    if (base && base !== b.base) bases[id] = base; else delete bases[id];
    S.keys = { ...S.keys, [id]: key };
    S.bases = bases;
    delete backendModels[id];
    chrome.storage.local.remove('bm:' + id).catch(() => {});
    // First provider connected: make it the main one.
    let pickMain = false;
    if (!isConnected(S.backend) || S.backend === id && !S.model) {
      S.backend = id;
      S.model = b.suggest?.[0] || '';
      pickMain = !S.model;
    }
    // Expert turned on in onboarding before any provider was connected.
    fitConsult();
    expandedProv = null;
    save();
    paintProviderSummary(); paintModel(); renderProviders();
    toast(`${shortName(id)} connected`);
    if (pickMain) { closeSheets(true); openPicker('main'); }
  };
  return card;
}
$('#setProvBtn').onclick = () => openProviders();
$('#provClose').onclick = () => closeSheets();

// How many chats are saved and how much room they take.
async function paintStorage() {
  const { chats = [] } = await chrome.storage.local.get('chats');
  let size = '';
  try {
    const bytes = await chrome.storage.local.getBytesInUse(null);
    size = bytes >= 1048576 ? ` · ${(bytes / 1048576).toFixed(1)} MB` : ` · ${Math.max(1, Math.round(bytes / 1024))} KB`;
  } catch {}
  $('#setChats').textContent = chats.length ? `${chats.length} chat${chats.length === 1 ? '' : 's'}${size}` : 'Nothing saved yet';
  $('#clearChats').disabled = !chats.length;
  paintSetNav();
}
const clearBtn = $('#clearChats');
clearBtn.onclick = async () => {
  if (!clearBtn.classList.contains('confirm')) {
    clearBtn.classList.add('confirm'); clearBtn.textContent = 'Sure?';
    setTimeout(() => { if (clearBtn.classList.contains('confirm')) { clearBtn.classList.remove('confirm'); clearBtn.textContent = 'Delete all'; } }, 2500);
    return;
  }
  clearBtn.classList.remove('confirm'); clearBtn.textContent = 'Delete all';
  await halt();
  // Chats only: the prompt history (↑ in the composer) is kept, as the button says.
  const chats = await chatsLocked(async () => {
    const area = chrome.storage.local;
    const { chats = [] } = await area.get('chats');
    // Heads, their pieces, and pieces of chats no head names any more.
    const heads = await area.get(chats.map((c) => headKey(c.id)));
    const keys = new Set(['chats', ...chats.map((c) => headKey(c.id))]);
    for (const c of chats) for (const k of keysOf(heads[headKey(c.id)])) keys.add(k);
    if (area.getKeys) for (const k of await area.getKeys().catch(() => [])) if (k.startsWith('chatseg:')) keys.add(k);
    await area.remove([...keys]);
    return chats;
  });
  storeCache = { id: null, cache: null };
  // With their drafts and the files picked for them.
  forgetChatExtras(chats.map((c) => c.id));
  recall.i = -1;
  await newChat();
  paintStorage();
  toast(`Deleted ${chats.length} chat${chats.length === 1 ? '' : 's'}`);
};

// Shortcut list, using the browser's own binding for opening the panel (people can change it).
async function paintKeys() {
  const open = await panelShortcut();
  // What it does, the keys or the text, and what else there is to say.
  const groups = {
    'Anywhere': [
      [FIREFOX ? 'Show or hide the sidebar' : 'Open the panel', open], ['New chat', keyCombo('Mod', 'Shift', 'O')],
      ['Close or stop', 'Esc', 'A sheet, the draft, then the agent'],
    ],
    'In the message box': [
      ['Send', '⏎'], ['New line', MAC ? '⇧⏎' : 'Shift+⏎'], ['Earlier prompts', '↑ ↓'],
      ['Mention an open tab', '@'], ['All commands', '/', 'Model, permission, history and more'],
    ],
    'Commands': [
      ['Attach a file', '/attach', 'Like a style guide or notes, for this chat'], ['Pin a rule', '/pin', 'The agent keeps to it in this chat'],
      ['Show pinned rules', '/rules'], ['Remove a pinned rule', '/unpin', 'By number or words, or all of them'],
    ],
  };
  // "⌘⇧O" → one key cap per symbol, in the Mac's own order; "Ctrl+Shift+O", "↑ ↓" → one per part.
  const MODS = '⌃⌥⇧⌘';
  const kbd = (k) => {
    if (k === 'Not set') return `<span>${k}</span>`;
    if (/^\/./.test(k)) return `<kbd class="cmd">${esc(k)}</kbd>`;
    const caps = /[+ ]/.test(k) || /^[A-Za-z]{2,}$/.test(k) ? k.split(/\+| /) : [...k];
    const at = (c) => (MODS.includes(c) ? MODS.indexOf(c) : MODS.length);
    return caps.sort((x, y) => at(x) - at(y)).map((c) => `<kbd>${esc(c)}</kbd>`).join('');
  };
  $('#keyList').innerHTML = Object.entries(groups).map(([name, rows]) => `<p class="set-cap">${name}</p><dl class="set-card keys">${rows.map(([what, k, more]) =>
    `<div><dt class="set-two"><b>${esc(what)}</b>${more ? `<small>${esc(more)}</small>` : ''}</dt><dd>${kbd(k)}</dd></div>`).join('')}</dl>`).join('');
}
// ── Onboarding ──
// Six screens (onboard.js lists them): connect a provider and pick a model, the
// expert, spending caps, safety, tab access, then what to know. Each Continue
// saves its screen. Once a provider is connected, a panel closed part-way
// resumes at the screen reached ("setupStep" in local storage).
const ob = {
  step: 0, reached: 0, phase: 'pick', busy: false,
  backend: OPENROUTER, pick: '', other: '',
  expert: true, xInit: false, xSame: true, xBackend: OPENROUTER, xPick: '', xOther: '',
  confirm: 'risky', rules: true, offerRules: true, mode: 'full',
};
const obEl = (step) => document.querySelector(`#onboard .ob-screen[data-step="${step}"]`);
const obSay = (t) => {
  $('#obErr').textContent = t;
  if (!t) return;
  const err = $('#obErr');
  err.classList.remove('shake'); void err.offsetWidth; err.classList.add('shake');
};
// The backend the expert would use, and the model picked for a role ('' if none).
const obXBackend = () => (ob.xSame ? ob.backend : ob.xBackend);
const obPicked = (role) => {
  const [p, o] = role === 'expert' ? [ob.xPick, ob.xOther] : [ob.pick, ob.other];
  return (p === 'other' || !p ? o : p).trim();
};

function showOnboard(step = 0) {
  closeSheets(true);
  scrim.classList.remove('show');
  $('#onboard').hidden = false;
  shadeUnderOnboard();
  ob.backend = isConnected(S.backend) ? S.backend : OPENROUTER;
  ob.pick = ''; ob.other = '';
  if (isConnected(S.backend) && S.model) {
    const listed = setupModels(ob.backend, 'main', BACKENDS).some((m) => m.id === S.model);
    ob.pick = listed ? S.model : 'other';
    ob.other = listed ? '' : S.model;
  }
  ob.xInit = false;
  ob.confirm = confirmChoice();
  ob.rules = true;
  ob.offerRules = !siteRulesNow().length || siteRulesNow().every((r) => SUGGESTED_SITE_RULES.some((x) => x.host === r.host));
  ob.mode = MODES[S.mode] ? S.mode : 'full';
  ob.step = step; ob.reached = step;
  ob.phase = step ? 'key' : 'pick';
  obGo(step, { phase: ob.phase });
}

// Show a screen. Values already saved are read back into it.
function obGo(step, { phase } = {}) {
  ob.step = step;
  ob.reached = Math.max(ob.reached, step);
  if (phase) ob.phase = phase;
  obSay('');
  for (const s of document.querySelectorAll('#onboard .ob-screen')) s.hidden = +s.dataset.step !== step;
  ({ 0: obPaintModel, 1: obPaintExpert, 2: obPaintLimits, 3: obPaintSafety, 4: obPaintTabs, 5: obPaintReady })[step]?.();
  obPaintDots();
  const last = step === LAST_STEP;
  $('#obGoLabel').textContent = last ? 'Start' : step === 0 && ob.phase === 'key' ? 'Connect' : 'Continue';
  $('#onboard').scrollTop = 0;
  setTimeout(() => {
    const shown = (sel) => [...(obEl(step)?.querySelectorAll(sel) || [])].find((e) => e.offsetParent);
    const first = step === 0 ? (ob.phase === 'key' ? $('#obKey') : shown('.ob-prov.on'))
      : shown('.ob-choice[aria-checked="true"]') || shown('input.num') || shown('.switch');
    (first || $('#obGo')).focus({ preventScroll: true });
  }, 50);
}

function obPaintDots() {
  const box = $('#obDots');
  box.innerHTML = '';
  SETUP_STEPS.forEach((s, i) => {
    const d = el('button', `ob-dot${i === ob.step ? ' on' : ''}${i <= ob.reached ? ' seen' : ''}`);
    d.type = 'button';
    d.setAttribute('aria-label', `${s.label}, step ${i + 1} of ${SETUP_STEPS.length}`);
    if (i === ob.step) d.setAttribute('aria-current', 'step');
    d.disabled = i === ob.step || !canJump(i, ob.reached, anyConnected());
    d.onclick = () => (i < ob.step ? obGo(i, { phase: i === 0 ? 'key' : undefined }) : obNext(i));
    box.appendChild(d);
  });
}

// A row of suggested models, and a link to type any other model ID instead.
// Providers with none to suggest get just the ID box.
function obModelCards(box, role) {
  const backend = role === 'expert' ? obXBackend() : ob.backend;
  const list = setupModels(backend, role, BACKENDS);
  const [pk, ok] = role === 'expert' ? ['xPick', 'xOther'] : ['pick', 'other'];
  if (!ob[pk] || (ob[pk] !== 'other' && !list.some((m) => m.id === ob[pk]))) ob[pk] = list[0]?.id || 'other';
  const other = ob[pk] === 'other';
  box.innerHTML = '';
  box.appendChild(el('div', 'ob-label', list.length ? 'Suggested' : 'Model'));
  if (list.length) {
    const row = box.appendChild(el('div', 'ob-model-row'));
    row.setAttribute('role', 'radiogroup');
    row.setAttribute('aria-label', role === 'expert' ? 'Suggested expert models' : 'Suggested models');
    for (const m of list) {
      const on = ob[pk] === m.id;
      const b = el('button', `ob-model${on ? ' on' : ''}`,
        `<span class="ob-model-ic">${providerIcon(m.id)}</span><span class="ob-model-name">${esc(m.name)}</span>${m.best ? `<span class="ob-best" title="Our pick">${fa('trophy')}</span>` : ''}`);
      b.type = 'button';
      b.title = m.id;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(on));
      b.onclick = () => { ob[pk] = m.id; obModelCards(box, role); box.querySelector('.ob-model.on')?.focus(); };
      row.appendChild(b);
    }
    const alt = box.appendChild(el('button', 'ob-link ob-other-model', other ? 'Use a suggested model' : 'Use another model ID'));
    alt.type = 'button';
    alt.onclick = () => { ob[pk] = other ? list[0].id : 'other'; obModelCards(box, role); (box.querySelector('.ob-mid') || box.querySelector('.ob-other-model'))?.focus(); };
  }
  if (other) {
    const f = el('input', 'ob-mid');
    Object.assign(f, { type: 'text', spellcheck: false, autocomplete: 'off', value: ob[ok], placeholder: backend === OPENROUTER ? 'Model ID, e.g. x-ai/grok-4.7' : 'Model ID' });
    f.setAttribute('aria-label', 'Model ID');
    f.oninput = () => { ob[ok] = f.value; };
    box.insertBefore(f, box.querySelector('.ob-other-model'));
  }
}

function obPaintModel() {
  const pick = obEl(0).querySelector('[data-phase="pick"]'), keyed = obEl(0).querySelector('[data-phase="key"]');
  pick.hidden = ob.phase !== 'pick';
  keyed.hidden = ob.phase !== 'key';
  if (ob.phase === 'pick') {
    const box = $('#obProvs');
    box.innerHTML = '';
    for (const id of BACKEND_IDS) {
      const b = el('button', `ob-prov${id === ob.backend ? ' on' : ''}`, `<span class="set-prov">${providerIcon(id)}</span><span>${esc(shortName(id))}</span>${isConnected(id) ? fa('check', 'ob-prov-ok') : ''}`);
      b.type = 'button';
      b.title = BACKENDS[id].blurb;
      b.onclick = () => {
        if (ob.backend !== id) { ob.backend = id; ob.pick = ''; ob.other = ''; $('#obKey').value = ''; $('#obBase').value = ''; }
        obGo(0, { phase: 'key' });
      };
      box.appendChild(b);
    }
    return;
  }
  const b = BACKENDS[ob.backend];
  const saved = S.keys[ob.backend];
  $('#obChosenIcon').innerHTML = providerIcon(ob.backend);
  $('#obChosenName').textContent = b.name;
  $('#obKeyTitle').textContent = ob.backend === 'custom' ? 'Point it at your server' : `Paste your ${shortName(ob.backend)} key`;
  $('#obOrSteps').hidden = ob.backend !== OPENROUTER;
  $('#obBlurb').hidden = ob.backend === OPENROUTER;
  $('#obBlurb').textContent = b.blurb;
  $('#obBaseWrap').hidden = !b.editableBase;
  if (b.editableBase && !$('#obBase').value) $('#obBase').value = S.bases[ob.backend] || '';
  const k = $('#obKey');
  k.placeholder = saved ? `${maskKey(saved)}  (saved)` : ob.backend === 'custom' ? 'API key (optional)' : b.keyHint;
  k.setAttribute('aria-label', `${b.name} API key`);
  $('#obGetKey').hidden = !b.keyUrl;
  if (b.keyUrl) $('#obGetKey').href = b.keyUrl;
  obModelCards($('#obModels'), 'main');
}

function obPaintExpert() {
  if (!ob.xInit) {
    ob.xInit = true;
    const c = S.consult;
    // On by default here; someone resuming keeps what they had.
    ob.expert = ob.reached > 1 ? !!c.enabled : true;
    ob.xSame = !c.enabled || c.backend === S.backend;
    ob.xBackend = c.enabled ? c.backend : S.backend;
    ob.xPick = ''; ob.xOther = '';
    if (c.enabled && c.model) {
      const listed = setupModels(obXBackend(), 'expert', BACKENDS).some((m) => m.id === c.model);
      ob.xPick = listed ? c.model : 'other';
      ob.xOther = listed ? '' : c.model;
    }
  }
  $('#obExpert').checked = ob.expert;
  $('#obExpertBody').hidden = !ob.expert;
  obPaintExpertProv();
  const xb = obXBackend();
  const needKey = !isConnected(xb);
  $('#obExpertKeyWrap').hidden = !needKey;
  if (needKey) {
    $('#obExpertKey').placeholder = BACKENDS[xb].keyHint;
    $('#obExpertGetKey').hidden = !BACKENDS[xb].keyUrl;
    $('#obExpertGetKey').href = BACKENDS[xb].keyUrl || '#';
  }
  obModelCards($('#obExpertModels'), 'expert');
}
$('#obExpert').onchange = (e) => { ob.expert = e.target.checked; $('#obExpertBody').hidden = !ob.expert; };
// The expert's provider: a button and a list with each provider's icon.
// 'same' follows the main model's provider.
const obProvChoices = () => ['same', ...BACKEND_IDS.filter((id) => id !== ob.backend && (id !== 'custom' || isConnected(id)))];
function obProvLine(v) {
  const id = v === 'same' ? ob.backend : v;
  return {
    icon: providerIcon(id),
    name: v === 'same' ? 'Same as primary' : BACKENDS[id].name,
    sub: v === 'same' ? `${shortName(id)}, the main model's provider` : isConnected(id) ? 'Connected' : 'Needs a key',
  };
}
function obPaintExpertProv() {
  const cur = ob.xSame ? 'same' : ob.xBackend;
  const line = obProvLine(cur);
  $('#obExpertProvIcon').innerHTML = line.icon;
  $('#obExpertProvName').textContent = line.name;
  $('#obExpertProvSub').textContent = line.sub;
  const list = $('#obExpertProvList');
  list.innerHTML = '';
  for (const v of obProvChoices()) {
    const l = obProvLine(v), on = v === cur;
    const o = el('button', 'mode-opt ob-dd-opt', `<span class="set-prov">${l.icon}</span><span><b>${esc(l.name)}</b><small>${esc(l.sub)}</small></span>${fa('check', 'ck')}`);
    o.type = 'button';
    o.dataset.v = v;
    o.setAttribute('role', 'option');
    o.setAttribute('aria-selected', String(on));
    o.setAttribute('aria-checked', String(on));
    if (v === 'same') o.classList.add('ob-dd-same');
    list.appendChild(o);
  }
}
function obProvOpen(open = $('#obExpertProvList').hidden) {
  const list = $('#obExpertProvList');
  list.hidden = !open;
  $('#obExpertProv').setAttribute('aria-expanded', String(open));
  if (open) {
    const opts = [...list.querySelectorAll('.ob-dd-opt')];
    const on = opts.find((o) => o.getAttribute('aria-selected') === 'true') || opts[0];
    on.focus();
    on.scrollIntoView({ block: 'nearest' });
  }
}
$('#obExpertProv').onclick = (e) => { e.stopPropagation(); obProvOpen(); };
$('#obExpertProv').onkeydown = (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); obProvOpen(true); }
};
$('#obExpertProvList').onclick = (e) => {
  const o = e.target.closest('.ob-dd-opt');
  if (!o) return;
  e.stopPropagation();
  obProvOpen(false);
  $('#obExpertProv').focus();
  const v = o.dataset.v;
  if (v === (ob.xSame ? 'same' : ob.xBackend)) return;
  ob.xSame = v === 'same';
  if (!ob.xSame) ob.xBackend = v;
  ob.xPick = ''; ob.xOther = ''; $('#obExpertKey').value = '';
  obPaintExpert();
};
$('#obExpertProvList').onkeydown = (e) => {
  const opts = [...$('#obExpertProvList').querySelectorAll('.ob-dd-opt')];
  const i = opts.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    opts[(i + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length].focus();
  } else if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    opts[e.key === 'Home' ? 0 : opts.length - 1].focus();
  } else if (e.key === 'Escape') {
    e.preventDefault(); e.stopPropagation();
    obProvOpen(false);
    $('#obExpertProv').focus();
  } else if (e.key === 'Tab') obProvOpen(false);
};
document.addEventListener('click', (e) => {
  if (!$('#obExpertProvList').hidden && !e.target.closest('.ob-dd')) obProvOpen(false);
});

function obPaintLimits() {
  $('#obCapRun').value = +S.capRunCost || 0;
  $('#obCapDay').value = +S.capDayCost || 0;
  $('#obCapTime').value = +S.capRunMinutes || 0;
}

// A radio group of .ob-choice buttons: arrows move, a click picks.
function obChoices(box, value, onPick) {
  const opts = [...box.querySelectorAll('.ob-choice')];
  for (const o of opts) {
    const on = o.dataset.v === value;
    o.classList.toggle('on', on);
    o.setAttribute('aria-checked', String(on));
    o.tabIndex = on ? 0 : -1;
    o.onclick = () => { onPick(o.dataset.v); obChoices(box, o.dataset.v, onPick); };
    o.onkeydown = (e) => {
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      const next = opts[(opts.indexOf(o) + d + opts.length) % opts.length];
      next.click(); next.focus();
    };
  }
}
function obPaintSafety() {
  obChoices($('#obConfirm'), ob.confirm, (v) => { ob.confirm = v; });
  // People who already keep their own site rules aren't offered the list.
  $('#onboard .ob-rules').hidden = !ob.offerRules;
  $('#obRules').checked = ob.rules;
}
$('#obRules').onchange = (e) => { ob.rules = e.target.checked; };
function obPaintTabs() {
  obChoices($('#obMode'), ob.mode, (v) => { ob.mode = v; });
}

// The browser's own binding for opening the panel (people can change it).
async function panelShortcut() {
  let open = keyCombo('Mod', 'Shift', 'Y');
  try {
    const cmd = (await chrome.commands.getAll()).find((c) => c.name === '_execute_action' || c.name === '_execute_sidebar_action');
    if (cmd) open = cmd.shortcut ? (MAC ? cmd.shortcut.replace(/Command|MacCtrl/g, (m) => (m === 'Command' ? '⌘' : '⌃')).replace('Shift', '⇧').replace('Alt', '⌥').replace(/\+/g, '') : cmd.shortcut) : 'Not set';
  } catch {}
  return open;
}
async function obPaintReady() {
  $('#obFactDebug').hidden = FIREFOX || !CAN_DEBUG;
  $('#obFactPerms').hidden = FIREFOX;
  $('#obPinTip').textContent = FIREFOX ? 'Or click its toolbar icon to show the sidebar.' : 'Or pin TuffAgent to the toolbar from the puzzle-piece menu, then click its icon.';
  const open = await panelShortcut();
  $('#obShortcut').textContent = open === 'Not set' ? 'its toolbar icon' : open;
  if (FIREFOX) {
    const ok = await chrome.permissions.contains({ origins: ALL_SITES }).catch(() => true);
    $('#obFactHost').hidden = ok;
  }
}
// Firefox shows the prompt only while it holds the click.
$('#obHostBtn').onclick = () => {
  chrome.permissions.request({ origins: ALL_SITES }).then((ok) => { checkHost(); if (ok) $('#obFactHost').hidden = true; }, () => {});
};

$('#obChosen').onclick = () => obGo(0, { phase: 'pick' });
$('#obBack').onclick = () => {
  if (ob.busy) return;
  if (ob.step === 0 && ob.phase === 'pick') { $('#onboard').hidden = true; planScreen.open(); }
  else if (ob.step === 0) obGo(0, { phase: 'pick' });
  else obGo(ob.step - 1, { phase: ob.step - 1 === 0 ? 'key' : undefined });
};
$('#obReveal').onclick = () => {
  const k = $('#obKey'), b = $('#obReveal'), show = k.type === 'password';
  k.type = show ? 'text' : 'password';
  b.setAttribute('aria-pressed', String(show));
  b.title = show ? 'Hide key' : 'Show key';
  b.setAttribute('aria-label', b.title);
  b.innerHTML = fa(show ? 'eye-slash' : 'eye');
  k.focus();
};

// Saving each screen. Throws an Error whose message is shown over the button.
async function obSaveModel() {
  const id = ob.backend, b = BACKENDS[id];
  const key = $('#obKey').value.trim() || S.keys[id] || '';
  const base = b.editableBase ? $('#obBase').value.trim().replace(/\/+$/, '') : (S.bases[id] || '');
  if (!key && !(id === 'custom' && base)) throw new Error('Paste an API key.');
  const model = obPicked('main');
  if (!model) throw new Error('Choose a model, or type its ID.');
  const trial = backendOf(id, { keys: { [id]: key }, bases: { ...S.bases, [id]: base } });
  if (!trial.base) throw new Error('Set the base URL.');
  await checkBackend(trial);
  const bases = { ...S.bases };
  if (base && base !== b.base) bases[id] = base; else delete bases[id];
  S.keys = { ...S.keys, [id]: key };
  S.bases = bases;
  delete backendModels[id];
  chrome.storage.local.remove('bm:' + id).catch(() => {});
  S.backend = id;
  S.model = model;
  save();
  paintModel(); paintProviderSummary();
}
async function obSaveExpert() {
  if (!ob.expert) { S.consult = { ...S.consult, enabled: false }; save(); paintModel(); return; }
  const xb = obXBackend();
  const model = obPicked('expert');
  if (!model) throw new Error('Choose an expert model, or type its ID.');
  if (!isConnected(xb)) {
    const key = $('#obExpertKey').value.trim();
    if (!key) throw new Error(`Paste a ${shortName(xb)} key, or choose Same as primary.`);
    await checkBackend(backendOf(xb, { keys: { [xb]: key }, bases: S.bases }));
    S.keys = { ...S.keys, [xb]: key };
    paintProviderSummary();
  }
  S.consult = { ...S.consult, enabled: true, backend: xb, model };
  save();
  paintModel();
}
function obSaveLimits() {
  const read = (id, max) => Math.round(Math.max(0, Math.min(max, +$(id).value || 0)) * 100) / 100;
  S.capRunCost = read('#obCapRun', 100);
  S.capDayCost = read('#obCapDay', 1000);
  S.capRunMinutes = read('#obCapTime', 600);
  save();
  paintCaps();
}
function obSaveSafety() {
  S.confirm = confirmMode(ob.confirm);
  if (ob.offerRules) {
    const own = siteRulesNow().filter((r) => !SUGGESTED_SITE_RULES.some((x) => x.host === r.host));
    S.siteRules = cleanSiteRules(ob.rules ? [...own, ...SUGGESTED_SITE_RULES] : own);
  }
  save();
  paintMode();
}
async function obSaveTabs() {
  if (ob.mode !== S.mode) await setMode(ob.mode, { silent: true });
}

// Continue (or a dot ahead): save this screen, then go on.
async function obNext(to = ob.step + 1) {
  if (ob.busy) return;
  if (ob.step === 0 && ob.phase === 'pick') { obGo(0, { phase: 'key' }); return; }
  const btn = $('#obGo');
  ob.busy = true;
  btn.classList.add('loading');
  obSay('');
  try {
    await [obSaveModel, obSaveExpert, obSaveLimits, obSaveSafety, obSaveTabs, () => {}][ob.step]();
  } catch (e) {
    obSay(e.message);
    return;
  } finally {
    ob.busy = false;
    btn.classList.remove('loading');
  }
  if (ob.step === LAST_STEP) { obFinish(); return; }
  chrome.storage.local.set({ setupStep: to }).catch(() => {});
  obGo(to);
}
$('#obForm').onsubmit = (e) => { e.preventDefault(); obNext(); };

function obFinish() {
  chrome.storage.local.remove('setupStep').catch(() => {});
  const box = $('#onboard');
  box.style.transition = 'opacity .3s ease, transform .35s cubic-bezier(.2,.8,.2,1)';
  box.style.opacity = '0'; box.style.transform = 'scale(1.02)';
  setTimeout(() => {
    box.hidden = true; box.style.cssText = '';
    shadeUnderOnboard();
    $('#obKey').value = ''; $('#obKey').type = 'password'; $('#obExpertKey').value = '';
    input.focus();
  }, 320);
}

// ── Boot ──
(async () => {
  const [{ settings, settingsSent, thread: legacy, currentChat }, win] = await Promise.all([
    chrome.storage.local.get(['settings', 'settingsSent', 'thread', 'currentChat']),
    chrome.windows.getCurrent(),
  ]);
  S = { ...DEFAULTS, ...(settings || {}) };
  // Settings written before providers existed kept one OpenRouter key in apiKey.
  S.keys = { ...(settings?.keys || {}) };
  if (settings?.apiKey && !S.keys[OPENROUTER]) S.keys[OPENROUTER] = settings.apiKey;
  delete S.apiKey;
  S.bases = { ...(settings?.bases || {}) };
  S.prices = { ...(settings?.prices || {}) };
  S.consult = { ...DEFAULTS.consult, ...(settings?.consult || {}) };
  S.profile = { ...EMPTY_PROFILE, ...(settings?.profile || {}) };
  if (!BACKENDS[S.backend]) S.backend = OPENROUTER;
  S.fallback = fallbackRef(S.fallback, S.backend, settings?.v);
  // Another browser may have changed settings while this panel was closed (painted just below).
  syncSent = { ...settingsSent };
  if (S.syncSettings && !TASK) await pullSettings({ first: true, paint: false }).then(() => pushSettings()).catch(() => {});
  queueListSync(3000);
  paintTheme();
  paintDensity();
  paintKeys();
  $('#ver').textContent = 'v' + VERSION;
  $('#newBtn').title = `New chat (${keyCombo('Mod', 'Shift', 'O')})`;
  if ((settings?.v || 1) < 2) S.trusted = true;
  // 40 rounds was the old default and cut long tasks off mid-way.
  if ((settings?.v || 1) < 3 && S.maxSteps === 40) S.maxSteps = 100;
  // "Ask before irreversible actions" was a switch: on → 'all' (it covered Submit too), off stays off.
  if (typeof S.confirm === 'boolean') { S.confirm = confirmMode(S.confirm); save(); }
  if (S.v !== DEFAULTS.v) { S.v = DEFAULTS.v; save(); }
  agent.windowId = win.id;
  const [active] = await chrome.tabs.query({ active: true, windowId: win.id });
  isPrivateWindow = isPrivateContext(win, active, chrome.extension?.inIncognitoContext);
  if ($('#privateBadge')) $('#privateBadge').hidden = !isPrivateWindow;
  activeTabId = active?.id ?? null;
  agent.tabId = activeTabId;
  if (!MODES[S.mode]) S.mode = 'full';
  agent.follow = S.mode === 'monitor';
  await account.load();
  fitPlanModels();
  if (BRIDGED) { await runBridged(); return; }
  if (TASK) { await runTask(); return; }
  if (S.mode === 'tab' && activeTabId != null) await setLockedTab(activeTabId);
  if (!isPrivateWindow) {
    if (currentChat) loadChat(await readStoredChat(currentChat));
    else if (Array.isArray(legacy) && legacy.length) {
      loadChat({ messages: legacy });
      await saveThread();
    }
    chrome.storage.local.remove('thread');
  }
  paintModel();
  paintMode();
  paintAccount();
  refreshTab();
  replay();
  checkElsewhere();
  loadStats();
  loadMemory();
  loadContextFiles();
  loadModels();
  showWhatsNew();
  const { setupStep } = await chrome.storage.local.get('setupStep').catch(() => ({}));
  if (!resumeStep(setupStep)) showCompanionAd();
  if (!anyConnected()) planScreen.open();
  else if (resumeStep(setupStep)) showOnboard(resumeStep(setupStep));
  else input.focus();
  updateSend();
  // A right-click "Ask TuffAgent about…" that opened the panel (D2).
  checkHandoff();
  loadSchedules();
  account.refresh();
  if (!isPrivateWindow) setTimeout(moveOldChats, 5000);
})();

// Chats saved before pieces (one record each) are moved over in idle time, one at
// a time, so search reads heads only (chatstore.js). Not a chat being run, here or
// in another window (its saves move it); "chatStore" notes when none is left.
async function moveOldChats() {
  if ((await chrome.storage.local.get('chatStore').catch(() => ({}))).chatStore >= 2) return;
  const { chats = [] } = await chrome.storage.local.get('chats').catch(() => ({}));
  let left = 0;
  for (const c of chats) {
    await new Promise((r) => (globalThis.requestIdleCallback ? requestIdleCallback(r, { timeout: 5000 }) : setTimeout(r, 200)));
    if ((c.id === chatId && (running || starting)) || (await runs.othersRun(c.id))) { left++; continue; }
    try { await chatsLocked(() => migrateChat(chrome.storage.local, c.id)); } catch { left++; }
  }
  if (!left) chrome.storage.local.set({ chatStore: 2 }).catch(() => {});
}
