#!/usr/bin/env node
// Where a run's prompt tokens go. Reads chat logs exported from the panel
// (History › Export) and splits each model call's prompt into its sources:
// system prompt, tool definitions, page snapshot lines, change reports, other
// tool output, screenshots, kept reasoning, assistant turns and user text.
// It also counts how many snapshot lines repeat between successive views of
// the same page, which decides whether snapshot deltas are worth building.
//
//   node scripts/analyze/analyze-log.mjs ~/Downloads/tuffagent-*.json [--json] [--image-tokens 1100]
//
// Estimates come from character counts, then get scaled so each call's total
// matches the prompt_tokens the provider reported. Screenshots are counted at a
// flat per-image cost (exports keep only a placeholder for them). Nothing from
// the page, the prompt or the user is printed: only counts.
import fs from 'node:fs';
import path from 'node:path';
import { trimCutoffs, staleImages } from '../../src/tools/visual.js';

// Rough characters per token for each kind of text (snapshot lines are dense
// with brackets, refs and short words, so they tokenize worse than prose).
export const CHARS_PER_TOKEN = { system: 4, tools: 3.6, snapshot: 3.2, changes: 3.4, toolText: 3.6, reasoning: 4.1, assistant: 3.8, user: 4 };
export const SOURCES = ['system', 'tools', 'snapshot', 'changes', 'toolText', 'screenshots', 'reasoning', 'assistant', 'user'];

// A line that belongs to a page snapshot: a ref'd control, the viewport header,
// or plain text inside a snapshot block.
const REF_LINE = /^\s*(?:[│|]\s*)?\[(?:e|f\d+e)\d+\] /;
const SNAP_START = /^(?:Page now:|Page context after major update:|Initial page context|Fresh view:|Tagged elements:)/;
const VIEWPORT = /^viewport \d+×\d+/;
const CHANGE_START = /^(?:New on screen|Changed|New text|Gone|Removed)\b/;

// Split one tool result (or user text) into snapshot, change-report and other lines.
export function splitToolText(text) {
  const out = { snapshot: [], changes: [], other: [], views: [] };
  const lines = String(text ?? '').split('\n');
  let mode = 'other', view = null;
  // read_page and navigate results open with "Title — url" then "viewport …".
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (SNAP_START.test(line) || (VIEWPORT.test(lines[i + 1] || '') && / — \S+/.test(line)) || VIEWPORT.test(line)) {
      if (mode !== 'snapshot' || VIEWPORT.test(line) && !view) {
        view = { url: (line.match(/ — (\S+)$/) || lines[i - 1]?.match(/ — (\S+)$/) || [])[1] || '', lines: [] };
        out.views.push(view);
      }
      mode = 'snapshot';
    } else if (CHANGE_START.test(line)) { mode = 'changes'; view = null; }
    else if (/^Note: |^Reminder of the task|^\s*$/.test(line) && mode !== 'snapshot') mode = 'other';
    if (mode === 'snapshot') { out.snapshot.push(line); view?.lines.push(line); }
    else if (mode === 'changes' || REF_LINE.test(line)) out.changes.push(line);
    else out.other.push(line);
  }
  return out;
}

const len = (arr) => arr.reduce((n, l) => n + l.length + 1, 0);
const reasoningChars = (m) => (m.reasoning_content?.length || 0) +
  (m.reasoning_details || []).reduce((n, d) => n + (d.text?.length || 0) + (d.summary?.length || 0) + (d.data?.length || 0), 0);

// The panel trims history the same way every round (see buildMessages in
// sidepanel.js). Rebuild what one request carried, as character counts per source.
export function requestComposition(messages, upTo, { squeeze = 0, imgFloor = 0, block, imageTokens = 1100 } = {}) {
  const typed = (m) => m.role === 'user' && !m._img && !m._hidden && !m._steer;
  const msgs = messages.slice(0, upTo);
  let lastUser = -1;
  msgs.forEach((m, i) => { if (typed(m)) lastUser = i; });
  const toolOrd = new Map(), imgOrd = new Map();
  let lastPriorKeep = -1;
  msgs.forEach((m, i) => {
    if (m.role === 'tool') {
      toolOrd.set(i, toolOrd.size);
      if (m._keepCap > 0 && i < lastUser) lastPriorKeep = i;
    }
    if (m._img) imgOrd.set(i, imgOrd.size);
  });
  const { fullFrom, briefFrom, midCap, imgFrom } = trimCutoffs(toolOrd.size, imgOrd.size, squeeze, Math.max(imgFloor, staleImages(msgs)), block);
  const reasonFrom = fullFrom ? [...toolOrd].find(([, n]) => n === fullFrom)[0] : 0;
  const chars = Object.fromEntries(SOURCES.map((s) => [s, 0]));
  let images = 0;
  msgs.forEach((m, i) => {
    if (m.role === 'tool') {
      const n = toolOrd.get(i);
      const baseCap = i < lastUser || n < briefFrom ? 300 : n < fullFrom ? midCap : Infinity;
      const keepFloor = m._keepCap > 0 && (i >= lastUser || i === lastPriorKeep)
        ? (squeeze === 0 ? m._keepCap : squeeze === 1 ? Math.round(m._keepCap / 2) : 0)
        : 0;
      const cap = Math.max(baseCap, keepFloor);
      const text = String(m.content ?? '');
      const kept = text.length > cap ? text.slice(0, cap) : text;
      const s = splitToolText(kept);
      chars.snapshot += len(s.snapshot); chars.changes += len(s.changes); chars.toolText += len(s.other);
    } else if (m._img) {
      if (imgOrd.get(i) >= imgFrom || (m._userImg && i > lastUser)) images++;
    } else if (m.role === 'user') {
      const s = splitToolText(typeof m.content === 'string' ? m.content : (m.content || []).map((c) => c.text || '').join('\n'));
      chars.snapshot += len(s.snapshot); chars.changes += len(s.changes); chars.user += len(s.other);
    } else if (m.role === 'assistant') {
      chars.assistant += (m.content?.length || 0) + (m.tool_calls || []).reduce((n, tc) => n + tc.function.name.length + (tc.function.arguments?.length || 0), 0);
      // Plain reasoning is dropped before the trim cut-off; signed reasoning stays.
      const keep = (i >= lastUser && i >= reasonFrom) || (m.reasoning_details || []).some((d) => d.signature || d.data || d.type === 'reasoning.encrypted');
      if (keep) chars.reasoning += reasoningChars(m);
    }
  });
  return { chars, images, screenshotTokens: images * imageTokens };
}

const msgText = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((p) => p?.text || '').join('\n') : '');
const parseCallArgs = (raw) => { try { return JSON.parse(raw || '{}'); } catch { return {}; } };

// C6: How often the very first round of a run re-reads the page it was already
// supplied in the initial context (DOM snapshot or visual screenshot).
export function round1Rereads(messages) {
  let runs = 0, rereads = 0;
  const byTool = { read_page: 0, get_text: 0, screenshot: 0 };
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (!(m.role === 'user' && !m._img && !m._hidden && !m._steer)) continue;
    const text = msgText(m);
    const hasDomInit = /Initial page context \(/.test(text);
    let hasVisualInit = false;
    let firstAssistant = null;
    for (let j = i + 1; j < messages.length; j++) {
      const n = messages[j];
      if (n.role === 'user' && !n._img && !n._hidden && !n._steer) break;
      if (n._img && /Initial visual page context/.test(msgText(n))) hasVisualInit = true;
      if (n.role === 'assistant') { firstAssistant = n; break; }
    }
    if (!hasDomInit && !hasVisualInit) continue;
    runs++;
    if (!firstAssistant?.tool_calls?.length) continue;
    const hitTools = new Set();
    for (const tc of firstAssistant.tool_calls) {
      const name = tc.function?.name;
      const a = parseCallArgs(tc.function?.arguments);
      if (a.tab_id != null) continue;
      if (name === 'read_page' && hasDomInit && !a.selector && !a.frame) hitTools.add('read_page');
      else if (name === 'get_text' && hasDomInit && !a.urls && !a.selector && !a.frame) hitTools.add('get_text');
      else if (name === 'screenshot' && hasVisualInit && !a.region && !a.regions && a.scope !== 'full_page' && !a.save_as && !a.to_clipboard) hitTools.add('screenshot');
    }
    if (hitTools.size) {
      rereads++;
      for (const name of hitTools) byTool[name]++;
    }
  }
  return { runs, rereads, rate: runs ? rereads / runs : 0, byTool };
}

// Snapshot lines seen again in the next view of the same page (same URL).
export function snapshotRepeats(messages) {
  const last = new Map();
  let views = 0, lines = 0, repeated = 0, chars = 0, repeatedChars = 0;
  for (const m of messages) {
    if (m.role !== 'tool' && !(m.role === 'user' && typeof m.content === 'string')) continue;
    for (const v of splitToolText(m.content).views) {
      const body = v.lines.filter((l) => l.trim() && !SNAP_START.test(l) && !VIEWPORT.test(l));
      if (!body.length) continue;
      views++;
      const key = v.url.split('#')[0];
      const prev = last.get(key);
      for (const l of body) {
        lines++; chars += l.length + 1;
        if (prev?.has(l)) { repeated++; repeatedChars += l.length + 1; }
      }
      last.set(key, new Set(body));
    }
  }
  return { views, lines, repeated, chars, repeatedChars, share: lines ? repeated / lines : 0 };
}

async function toolDefinitionChars(packs = []) {
  try {
    globalThis.chrome ??= new Proxy({}, { get: () => new Proxy({}, { get: (_, k) => (/^on[A-Z]/.test(k) ? { addListener() {}, removeListener() {} } : () => Promise.resolve()) }) });
    globalThis.navigator ??= { platform: 'MacIntel' };
    const { toolsFor } = await import('../../src/tools/tools.js');
    return JSON.stringify(toolsFor(true, packs)).length;
  } catch { return 0; }
}

export async function analyzeExport(data, { imageTokens = 1100 } = {}) {
  const systemChars = String(data.systemPrompt || '').length;
  const report = { chats: [] };
  for (const chat of data.chats || []) {
    const messages = chat.messages || [];
    const logEntries = chat.log || [];
    const llm = logEntries.filter((e) => e.type === 'llm');
    const retries = logEntries.filter((e) => e.type === 'retry');
    const toolChars = await toolDefinitionChars(chat.packs || []);
    const assistantByCallId = new Map();
    const assistantAt = [];
    messages.forEach((m, i) => {
      if (m.role !== 'assistant') return;
      if (m._callId) assistantByCallId.set(m._callId, i);
      if (!m._partial) assistantAt.push(i);
    });
    const totals = Object.fromEntries(SOURCES.map((s) => [s, 0]));
    let reported = 0, cached = 0, rounds = 0, fallbackIdx = 0, failedAttempts = 0, hasLoggedAttempts = false;
    llm.forEach((e) => {
      let at = null;
      if (e.call_id) {
        if (assistantByCallId.has(e.call_id)) at = assistantByCallId.get(e.call_id);
        else if (Number.isInteger(e.msg_count)) at = Math.min(Math.max(0, e.msg_count), messages.length);
      } else {
        at = assistantAt[fallbackIdx++] ?? null;
      }
      if (e.failed_attempts != null) { failedAttempts += e.failed_attempts; hasLoggedAttempts = true; }
      if (at == null) return;
      const { chars, screenshotTokens } = requestComposition(messages, at, { squeeze: e.squeeze || 0, imgFloor: e.img_floor || 0, block: e.trim_block, imageTokens });
      chars.system = systemChars; chars.tools = toolChars;
      const est = Object.fromEntries(SOURCES.map((s) => [s, s === 'screenshots' ? screenshotTokens : chars[s] / CHARS_PER_TOKEN[s]]));
      const sum = Object.values(est).reduce((a, b) => a + b, 0) || 1;
      const actual = e.usage?.prompt_tokens || 0;
      // Scale to the reported total so every round counts at its true size.
      const scale = actual ? actual / sum : 1;
      for (const s of SOURCES) totals[s] += est[s] * scale;
      reported += actual || sum; cached += e.usage?.cached_tokens || e.usage?.prompt_tokens_details?.cached_tokens || 0; rounds++;
    });
    if (!hasLoggedAttempts) failedAttempts = retries.length;
    report.chats.push({ id: chat.id, model: chat.model, rounds, failedAttempts, promptTokens: Math.round(reported), cachedTokens: cached,
      bySource: Object.fromEntries(SOURCES.map((s) => [s, Math.round(totals[s])])), repeats: snapshotRepeats(messages), round1: round1Rereads(messages) });
  }
  return report;
}

function merge(reports) {
  const all = {
    rounds: 0, failedAttempts: 0, promptTokens: 0, cachedTokens: 0,
    bySource: Object.fromEntries(SOURCES.map((s) => [s, 0])),
    repeats: { views: 0, lines: 0, repeated: 0, chars: 0, repeatedChars: 0 },
    round1: { runs: 0, rereads: 0, rate: 0, byTool: { read_page: 0, get_text: 0, screenshot: 0 } },
  };
  for (const r of reports) for (const c of r.chats) {
    all.rounds += c.rounds; all.failedAttempts += c.failedAttempts || 0; all.promptTokens += c.promptTokens; all.cachedTokens += c.cachedTokens;
    for (const s of SOURCES) all.bySource[s] += c.bySource[s];
    for (const k of Object.keys(all.repeats)) all.repeats[k] += c.repeats[k];
    if (c.round1) {
      all.round1.runs += c.round1.runs;
      all.round1.rereads += c.round1.rereads;
      for (const t of Object.keys(all.round1.byTool)) all.round1.byTool[t] += c.round1.byTool?.[t] || 0;
    }
  }
  all.repeats.share = all.repeats.lines ? all.repeats.repeated / all.repeats.lines : 0;
  all.round1.rate = all.round1.runs ? all.round1.rereads / all.round1.runs : 0;
  return all;
}

const pct = (a, b) => (b ? `${(100 * a / b).toFixed(1)}%` : '—');
const num = (n) => Math.round(n).toLocaleString('en-US');
function print(label, r) {
  const retryNote = r.failedAttempts ? `, ${r.failedAttempts} failed attempt${r.failedAttempts === 1 ? '' : 's'}` : '';
  console.log(`\n${label}: ${r.rounds} model calls${retryNote}, ${num(r.promptTokens)} prompt tokens (${pct(r.cachedTokens, r.promptTokens)} read from cache)`);
  const width = Math.max(...SOURCES.map((s) => s.length));
  for (const s of [...SOURCES].sort((a, b) => r.bySource[b] - r.bySource[a])) {
    console.log(`  ${s.padEnd(width)}  ${num(r.bySource[s]).padStart(12)}  ${pct(r.bySource[s], r.promptTokens).padStart(6)}`);
  }
  const rp = r.repeats;
  console.log(`  snapshot views: ${rp.views}, lines: ${num(rp.lines)}, repeated from the previous view of the same page: ${num(rp.repeated)} (${pct(rp.repeated, rp.lines)} of lines, ${pct(rp.repeatedChars, rp.chars)} of characters)`);
  if (r.round1?.runs) {
    const r1 = r.round1;
    const parts = Object.entries(r1.byTool).filter(([, n]) => n).map(([k, n]) => `${k}:${n}`).join(', ');
    console.log(`  round-1 page re-reads: ${r1.rereads}/${r1.runs} runs (${pct(r1.rereads, r1.runs)})${parts ? ` [${parts}]` : ''}`);
  }
}

async function main(argv) {
  const files = [], opts = { imageTokens: 1100, json: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') opts.json = true;
    else if (argv[i] === '--image-tokens') opts.imageTokens = +argv[++i] || opts.imageTokens;
    else if (fs.existsSync(argv[i]) && fs.statSync(argv[i]).isDirectory()) files.push(...fs.readdirSync(argv[i]).filter((f) => /^tuffagent-.*\.json$/.test(f)).map((f) => path.join(argv[i], f)));
    else files.push(argv[i]);
  }
  if (!files.length) { console.error('Usage: node scripts/analyze/analyze-log.mjs <export.json|dir>... [--json] [--image-tokens N]'); process.exit(2); }
  const reports = [];
  for (const f of files) {
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (data.app !== 'TuffAgent') { console.error(`skip ${path.basename(f)}: not a TuffAgent export`); continue; }
    const r = await analyzeExport(data, opts);
    r.file = path.basename(f);
    reports.push(r);
  }
  const all = merge(reports);
  if (opts.json) { console.log(JSON.stringify({ files: reports, total: all }, null, 2)); return; }
  for (const r of reports) print(r.file, merge([r]));
  if (reports.length > 1) print('All files', all);
  console.log(`\nScreenshots are estimated at ${opts.imageTokens} tokens each (--image-tokens to change). Tool definitions are measured from the current code.`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main(process.argv.slice(2));
