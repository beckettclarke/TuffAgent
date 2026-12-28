#!/usr/bin/env node
// Round analyzer for exported TuffAgent chat JSON files: which model rounds
// need not have happened. Model rounds are most of a run's time, so a round
// that only re-read what a result had already carried, recovered from a tool
// error, or sent one action that could have ridden in the batch before it is
// the first thing to look for when a run is slow.
//
// Every assistant turn is one round. It is sorted by what it did and what the
// turn before it had been told:
//   act       a new action (or a first look at something new)
//   failed    every call in it failed (grouped by the error's wording)
//   reread    only reads, right after an action whose result carried the page
//   next-read only reads, right after an action whose result did not carry it
//   recheck   only reads, right after another round of only reads
//   zoom      an area screenshot right after a result that carried an image
//   redo      repeats a type / select / drag / key that had already succeeded
//   again     the same click as the round before (click repeat:N, or a batch)
//   single    one aimed action whose target was already listed before the
//             round before it, when that round was actions a batch takes and
//             returned no picture to look at: it could have gone in that batch
//   answer / answer-again / empty   the reply, the reply written a second time
//             after the automatic final check, a turn with nothing in it
// "Wasted" is failed + reread + next-read + recheck + redo + answer-again +
// empty; zoom, again and single are reported beside it as rounds a different
// call would have saved. Nothing from the page or the user is printed unless
// --examples is given.
//
// Usage:
//   node scripts/analyze/analyze-rounds.mjs <export.json>... [--examples N] [--json]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const READS = new Set(['read_page', 'get_text', 'find', 'screenshot']);
const isRead = (c) => READS.has(c.name) || /_read$/.test(c.name);
// What a result prints when it already carries the page (or a view of it) as it is now.
const CARRIED = /(?:^|\n)(?:Page context after major update:|Page now:|Fresh view:|On screen now:)|a capture of it is attached/;
const HAS_IMAGE = /(?:^|\n)(?:Fresh view:|(?:Area s|S)creenshot of )|a capture of it is attached/;
export const WASTED = ['failed', 'reread', 'next-read', 'recheck', 'redo', 'answer-again', 'empty'];
export const AVOIDABLE = ['zoom', 'again', 'single'];
const REDO_TOOLS = new Set(['type', 'select_option', 'drag', 'key', 'paste', 'menu']);
// What a batch takes: a lone action only "could have ridden" with a round of these.
const BATCHABLE = new Set(['batch', 'click', 'type', 'key', 'select_option', 'drag', 'scroll', 'hover', 'wait']);

const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`
    : JSON.stringify(v ?? null));
const parse = (s) => { try { const v = JSON.parse(s || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => p?.text || '').join('\n') : String(c ?? ''));
// What a call does, without the arguments that only shape its result.
function callKey(name, args) {
  const { view, tab_id, settle_ms, detail, action, tool, ...rest } = args || {};
  return `${name} ${canon(rest)}`;
}
// An error's wording with its particulars taken out, so the same fault groups together.
export function errorClass(text) {
  return String(text || '').split('\n')[0].replace(/^Error:\s*/, '')
    .replace(/Got \{.*$/, 'Got {…}').replace(/"[^"]*"|“[^”]*”/g, '"…"').replace(/\be\d+\b/g, 'eN').replace(/-?\d+(?:\.\d+)?/g, 'N')
    .replace(/\s+/g, ' ').trim().slice(0, 110);
}
const typed = (m) => m.role === 'user' && !m._img && !m._hidden;

// One chat's rounds, run by run. Each: { run, round, build, ms, calls:[{name,args,ok,text}], kind, why }.
export function classifyRounds(chat = {}) {
  const messages = chat.messages || [];
  const log = chat.log || [];
  const llm = log.filter((e) => e.type === 'llm');
  const builds = log.filter((e) => e.type === 'run').map((e) => e.version || '');
  const byId = new Map();
  messages.forEach((m, i) => { if (m.role === 'tool') byId.set(m.tool_call_id, { m, i }); });
  const out = [];
  let run = -1, k = 0, n = 0, section = '';
  let prev = null;            // the round before this one, in the same run
  let seenText = '';          // everything the model had been shown before the round before this one
  let pendingText = '';       // what the last round's results added
  let done = new Map();       // callKey → round, for calls (and batch steps) that succeeded this run
  let lastAnswer = -1, checkSince = false;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (typed(m)) { run++; n = 0; prev = null; done = new Map(); seenText = ''; pendingText = textOf(m.content); lastAnswer = -1; checkSince = false; continue; }
    if (m.role === 'user') { if (m._hidden && /final check/i.test(textOf(m.content))) checkSince = true; pendingText += '\n' + textOf(m.content); continue; }
    if (m.role !== 'assistant') continue;
    const e = llm[k++];
    const calls = (m.tool_calls || []).map((tc) => {
      const r = byId.get(tc.id)?.m;
      return { name: tc.function?.name || '', args: parse(tc.function?.arguments), ok: r ? r._ok !== false && !/^Error: /.test(textOf(r.content)) : null, text: r ? textOf(r.content) : '' };
    });
    const row = { run: Math.max(0, run), round: n++, build: builds[Math.max(0, run)] || '', ms: e?.ms || 0, section, calls, kind: 'act', why: '' };
    const said = String(m.content || '').trim();
    const acted = calls.filter((c) => c.ok !== null);
    if (!calls.length) {
      if (!said) row.kind = 'empty';
      else if (lastAnswer >= 0 && checkSince) { row.kind = 'answer-again'; row.why = 'the answer was written again after the final check'; }
      else row.kind = 'answer';
      lastAnswer = row.round; checkSince = false;
    } else if (acted.length && acted.every((c) => c.ok === false)) {
      row.kind = 'failed'; row.why = `${acted[0].name}: ${errorClass(acted[0].text)}`;
    } else if (calls.every(isRead)) {
      const before = prev?.calls.filter((c) => c.ok) || [];
      const prevText = before.map((c) => c.text).join('\n');
      const names = calls.map((c) => c.name).join('+');
      if (prev && prev.calls.length && prev.calls.every(isRead)) { row.kind = 'recheck'; row.why = `${prev.calls.map((c) => c.name).join('+')} → ${names}`; }
      else if (before.length && calls.every((c) => c.name === 'screenshot' && (c.args.region || c.args.regions || c.args.ref || c.args.target || c.args.selector)) && HAS_IMAGE.test(prevText)) { row.kind = 'zoom'; row.why = `after ${before.at(-1).name}`; }
      else if (before.length && CARRIED.test(prevText)) { row.kind = 'reread'; row.why = `${names} after ${before.at(-1).name}, whose result carried the page`; }
      else if (before.length) { row.kind = 'next-read'; row.why = `${names} after ${before.at(-1).name}, whose result did not carry the page`; }
    } else {
      const steps = calls.flatMap((c) => (c.name === 'batch' && Array.isArray(c.args.actions) ? c.args.actions.map((s) => ({ name: s?.action || s?.tool || '', args: s || {} })) : [c]));
      const redo = steps.find((s) => REDO_TOOLS.has(s.name) && done.has(callKey(s.name, s.args)));
      const one = calls.length === 1 && calls[0].name !== 'batch' ? calls[0] : null;
      const prevOne = prev?.calls.length === 1 ? prev.calls[0] : null;
      if (redo) { row.kind = 'redo'; row.why = `${redo.name} had already succeeded in round ${done.get(callKey(redo.name, redo.args))}`; }
      else if (one && prevOne?.ok && one.name === 'click' && callKey(one.name, one.args) === callKey(prevOne.name, prevOne.args) && !one.args.x) { row.kind = 'again'; row.why = 'the same click as the round before'; }
      else if (one && ['click', 'type', 'select_option', 'key', 'hover'].includes(one.name) && typeof one.args.ref === 'string'
        && prev && prev.calls.length && prev.calls.every((c) => c.ok && BATCHABLE.has(c.name) && !HAS_IMAGE.test(c.text)) && seenText.includes(`[${one.args.ref}]`)) {
        row.kind = 'single'; row.why = `[${one.args.ref}] was listed before round ${prev.round}`;
      }
    }
    for (const c of calls) {
      if (!c.ok) continue;
      const steps = c.name === 'batch' && Array.isArray(c.args.actions) ? c.args.actions.map((s) => [s?.action || s?.tool || '', s || {}]) : [[c.name, c.args]];
      for (const [nm, a] of steps) if (!done.has(callKey(nm, a))) done.set(callKey(nm, a), row.round);
      const hs = [...c.text.matchAll(/\] h[12] "([^"]+)"/g)];
      if (hs.length) section = hs.at(-1)[1];
    }
    out.push(row);
    seenText += '\n' + pendingText;
    pendingText = calls.map((c) => c.text).join('\n');
    prev = row;
  }
  return out;
}

export function analyzeRounds(exportsList = []) {
  const rounds = exportsList.flatMap((data, f) => (Array.isArray(data?.chats) ? data.chats : data?.messages ? [data] : [])
    .flatMap((chat, c) => classifyRounds(chat).map((r) => ({ ...r, file: data?._file || `#${f + 1}`, chat: c }))));
  const byBuild = new Map(), byKind = new Map(), failures = new Map();
  for (const r of rounds) {
    const b = byBuild.get(r.build) || { build: r.build, rounds: 0, ms: 0, wasted: 0, wastedMs: 0, avoidable: 0, kinds: {} };
    b.rounds++; b.ms += r.ms; b.kinds[r.kind] = (b.kinds[r.kind] || 0) + 1;
    if (WASTED.includes(r.kind)) { b.wasted++; b.wastedMs += r.ms; }
    if (AVOIDABLE.includes(r.kind)) b.avoidable++;
    byBuild.set(r.build, b);
    const kd = byKind.get(r.kind) || { kind: r.kind, rounds: 0, ms: 0, examples: [] };
    kd.rounds++; kd.ms += r.ms; kd.examples.push(r);
    byKind.set(r.kind, kd);
    if (r.kind === 'failed') failures.set(r.why, (failures.get(r.why) || 0) + 1);
  }
  const total = rounds.length;
  const wasted = rounds.filter((r) => WASTED.includes(r.kind));
  return {
    rounds: total, ms: rounds.reduce((a, r) => a + r.ms, 0),
    wasted: wasted.length, wastedMs: wasted.reduce((a, r) => a + r.ms, 0),
    avoidable: rounds.filter((r) => AVOIDABLE.includes(r.kind)).length,
    builds: [...byBuild.values()].sort((a, b) => a.build.localeCompare(b.build, undefined, { numeric: true })),
    kinds: [...byKind.values()].sort((a, b) => b.rounds - a.rounds),
    failures: [...failures.entries()].sort((a, b) => b[1] - a[1]),
    all: rounds,
  };
}

const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '—');
const brief = (r) => `${r.file} r${r.round}${r.build ? ` v${r.build}` : ''}: ${r.calls.map((c) => `${c.name}(${JSON.stringify(c.args).slice(1, 90)})`).join(' + ') || '(no call)'}${r.why ? ` — ${r.why}` : ''}`;
export function formatRoundReport(r, { examples = 0 } = {}) {
  const lines = [`Round report — ${r.rounds} model rounds, ${(r.ms / 1000).toFixed(1)}s of model time`,
    `Wasted: ${r.wasted} rounds (${pct(r.wasted, r.rounds)}), ${(r.wastedMs / 1000).toFixed(1)}s (${pct(r.wastedMs, r.ms)}) · a different call would have saved ${r.avoidable} more (${pct(r.avoidable, r.rounds)})`,
    '', 'By build:'];
  const kinds = [...WASTED, ...AVOIDABLE];
  lines.push(`  ${'build'.padEnd(8)} ${'rounds'.padStart(6)} ${'wasted'.padStart(10)}  ${kinds.map((k) => k.padStart(Math.max(6, k.length))).join(' ')}`);
  for (const b of r.builds) {
    lines.push(`  ${(b.build || '?').padEnd(8)} ${String(b.rounds).padStart(6)} ${`${b.wasted} (${pct(b.wasted, b.rounds)})`.padStart(10)}  ${kinds.map((k) => String(b.kinds[k] || 0).padStart(Math.max(6, k.length))).join(' ')}`);
  }
  lines.push('', 'By kind:');
  for (const k of r.kinds) {
    lines.push(`  ${k.kind.padEnd(13)} ${String(k.rounds).padStart(4)} rounds  ${pct(k.rounds, r.rounds).padStart(4)}  ${(k.ms / 1000).toFixed(1).padStart(7)}s`);
    for (const ex of k.examples.slice(0, examples)) lines.push(`      ${brief(ex)}`);
  }
  if (r.failures.length) {
    lines.push('', 'Failed rounds by error:');
    for (const [why, n] of r.failures) lines.push(`  ${String(n).padStart(3)}× ${why}`);
  }
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), files = [];
  let examples = 0, json = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--examples') examples = +argv[++i] || 3;
    else if (argv[i] === '--json') json = true;
    else files.push(argv[i]);
  }
  if (!files.length) { console.error('Usage: node scripts/analyze/analyze-rounds.mjs <export.json>... [--examples N] [--json]'); process.exit(1); }
  const report = analyzeRounds(files.map((f) => ({ ...JSON.parse(fs.readFileSync(f, 'utf8')), _file: path.basename(f).replace(/^tuffagent-|\.json$/g, '') })));
  if (json) { const { all, kinds, ...rest } = report; console.log(JSON.stringify({ ...rest, kinds: kinds.map(({ examples: ex, ...k }) => k), rounds_list: all.map(({ calls, ...x }) => ({ ...x, calls: calls.map((c) => c.name) })) }, null, 2)); }
  else console.log(formatRoundReport(report, { examples }));
}
