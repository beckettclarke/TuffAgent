// /explain: a short report on this chat's runs, built from its log with no
// model call. Where the time went (waiting for the first token, the model
// writing, tools, the rest), failed calls, screenshots, expert calls, retries
// and cost. The same sums as scripts/analyze-latency.mjs, for one chat.

import { creditsText } from '../llm/credits.js';

const sec = (ms) => {
  const s = Math.round((ms || 0) / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
};
const usd = (c) => `$${c < 0.01 ? c.toFixed(4) : c < 1 ? c.toFixed(3) : c.toFixed(2)}`;
const tok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const pct = (part, whole) => (whole > 0 ? `${Math.round((100 * part) / whole)}%` : '—');
const clip = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
// Text from the log, kept from turning into emphasis or code (md.js has no
// backslash escapes; it escapes HTML itself, and leaves links unwritten).
const plain = (s) => String(s).replace(/\*/g, '∗').replace(/`/g, '\'');

// The log split into runs: each from its "run" entry up to the next one.
export function splitRuns(log = []) {
  const runs = [];
  let cur = null;
  for (const e of Array.isArray(log) ? log : []) {
    if (e?.type === 'run') { cur = { run: e, events: [] }; runs.push(cur); continue; }
    if (!cur) continue;
    cur.events.push(e);
    if (e.type === 'end') { cur.end = e; cur = null; }
  }
  return runs;
}

// The numbers for one run.
export function runFacts({ run, events, end }, now = Date.now()) {
  const f = {
    version: end?.version || run.version || '', model: run.model || '', prompt: run.prompt || '',
    wall: end?.ms ?? Math.max(0, now - (run.t ?? now)), live: !end,
    rounds: 0, firstToken: 0, writing: 0, tools: 0, toolCalls: 0, failed: [], shots: 0, askedShots: 0,
    expert: { calls: 0, ms: 0, failed: 0, cost: end?.consult?.cost || 0, credits: end?.consult?.credits || 0 },
    retries: 0, retryWhy: {}, slow: end?.slow_resends || 0, routeMoves: 0, stalls: 0, offline: { n: 0, ms: 0 }, caps: 0, fallback: '',
    approvals: 0, cost: (end?.cost || 0) + (end?.consult?.cost || 0), credits: (end?.credits || 0) + (end?.consult?.credits || 0), tokens: (end?.tokens || 0) + (end?.consult?.tokens || 0),
    ending: end ? (end.error ? 'ended on an error' : end.stopped ? 'stopped by you' : end.hitLimit ? 'paused at the step limit' : 'finished') : 'still running',
    error: '', byTool: new Map(),
  };
  for (const e of events) {
    if (e.type === 'llm') {
      f.rounds++;
      const ttft = Math.max(0, e.ttft || 0);
      f.firstToken += ttft;
      f.writing += Math.max(0, (e.ms || 0) - ttft);
    } else if (e.type === 'tool') {
      if (e.name === 'initial_view') { if (e.visual) f.shots++; continue; }
      f.toolCalls++;
      f.tools += e.ms || 0;
      const t = f.byTool.get(e.name) || { n: 0, ms: 0 };
      t.n++; t.ms += e.ms || 0;
      f.byTool.set(e.name, t);
      if (e.ok === false) f.failed.push({ name: e.name, why: String(e.result || e.label || '').split('\n')[0] });
      if (e.name === 'screenshot') { f.shots++; f.askedShots++; } else if (e.capture_ms != null) f.shots++;
      if (e.name === 'consult') { f.expert.calls++; f.expert.ms += e.ms || 0; if (e.ok === false) f.expert.failed++; }
    } else if (e.type === 'retry') {
      f.retries++;
      const why = clip(String(e.message || 'error').replace(/^Connection to .{1,40} failed: /, ''), 40);
      f.retryWhy[why] = (f.retryWhy[why] || 0) + 1;
    } else if (e.type === 'route') { if (e.action === 'avoid') f.routeMoves++; }
    else if (e.type === 'stall') f.stalls++;
    else if (e.type === 'offline') { f.offline.n++; f.offline.ms += e.ms || 0; }
    else if (e.type === 'cap') f.caps++;
    else if (e.type === 'fallback') f.fallback = e.to || '';
    else if (e.type === 'approval') f.approvals++;
    else if (e.type === 'error') f.error = e.message || '';
  }
  // When the cost wasn't logged at the end (a run still going), the rounds say.
  if (!end) f.tokens = events.reduce((n, e) => n + (e.type === 'llm' ? e.usage?.total_tokens || 0 : 0), 0);
  return f;
}

// The report, as Markdown (md.js draws it). `max` runs at most, newest last.
export function explainLog(log = [], { max = 3, now = Date.now() } = {}) {
  const runs = splitRuns(log);
  if (!runs.length) return 'Nothing to explain yet: this chat has no runs.';
  const shown = runs.slice(-max);
  const out = [];
  if (runs.length > shown.length) out.push(`This chat has ${runs.length} runs; here are the last ${shown.length}.`, '');
  shown.forEach((r, k) => {
    const f = runFacts(r, now);
    const n = runs.length - shown.length + k + 1;
    out.push(`**Run ${n}${runs.length > 1 ? ` of ${runs.length}` : ''}** · ${plain(f.ending)}${f.version ? ` · v${plain(f.version)}` : ''}${f.model ? ` · ${plain(f.model.split('/').pop())}` : ''}`);
    if (f.prompt) out.push(`> ${plain(clip(f.prompt, 140))}`, '');
    const lines = [];
    lines.push(`Took ${sec(f.wall)} over ${f.rounds} round${f.rounds === 1 ? '' : 's'} and ${f.toolCalls} tool call${f.toolCalls === 1 ? '' : 's'}${f.credits ? `, ${creditsText(f.credits)}` : ''}${f.cost ? `, ${usd(f.cost)}` : ''}${f.tokens ? ` (${tok(f.tokens)} tokens)` : ''}.`);
    if (f.wall > 0) {
      // Tools start while the model is still writing, so the parts can overlap: "the rest" is what none of them covers.
      const rest = Math.max(0, f.wall - f.firstToken - f.writing - f.tools);
      lines.push(`Where the time went: waiting for the first token ${pct(f.firstToken, f.wall)} (${sec(f.firstToken)}) · the model writing ${pct(f.writing, f.wall)} (${sec(f.writing)}) · tools ${pct(f.tools, f.wall)} (${sec(f.tools)})` +
        (rest > 1000 ? ` · the rest ${pct(rest, f.wall)} (${sec(rest)}: waiting on you, offline, or the panel)` : '') + '.');
    }
    const slowest = [...f.byTool.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 3).filter(([, t]) => t.ms >= 1000);
    if (slowest.length) lines.push(`Slowest tools: ${slowest.map(([name, t]) => `${plain(name)} ×${t.n} ${sec(t.ms)}`).join(', ')}.`);
    if (f.failed.length) {
      const list = f.failed.slice(0, 6).map((x) => `${plain(x.name)} (${plain(clip(x.why, 70))})`).join('; ');
      lines.push(`Failed calls: ${f.failed.length}. ${list}${f.failed.length > 6 ? `; and ${f.failed.length - 6} more` : ''}.`);
    } else if (f.toolCalls) lines.push('Failed calls: none.');
    lines.push(f.shots ? `Screenshots: ${f.shots}${f.askedShots && f.askedShots !== f.shots ? ` (${f.askedShots} asked for, ${f.shots - f.askedShots} returned with an action or the first view)` : ''}.` : 'Screenshots: none; it worked from the page text.');
    if (f.expert.calls) lines.push(`Expert: ${f.expert.calls} call${f.expert.calls === 1 ? '' : 's'}, ${sec(f.expert.ms)}${f.expert.credits ? `, ${creditsText(f.expert.credits)}` : ''}${f.expert.cost ? `, ${usd(f.expert.cost)}` : ''}${f.expert.failed ? `, ${f.expert.failed} without an answer` : ''}.`);
    else lines.push('Expert: not asked.');
    const hiccups = [];
    if (f.retries) hiccups.push(`${f.retries} retr${f.retries === 1 ? 'y' : 'ies'} (${Object.entries(f.retryWhy).map(([w, c]) => `${plain(w)}${c > 1 ? ` ×${c}` : ''}`).join(', ')})`);
    if (f.slow) hiccups.push(`${f.slow} slow start${f.slow === 1 ? '' : 's'} resent`);
    if (f.routeMoves) hiccups.push(`${f.routeMoves} move${f.routeMoves === 1 ? '' : 's'} to a faster host`);
    if (f.offline.n) hiccups.push(`offline ${f.offline.n}× for ${sec(f.offline.ms)}`);
    if (f.stalls) hiccups.push(`${f.stalls} stall warning${f.stalls === 1 ? '' : 's'} to the model`);
    if (f.caps) hiccups.push(`${f.caps} cap pause${f.caps === 1 ? '' : 's'}`);
    if (f.approvals) hiccups.push(`${f.approvals} approval${f.approvals === 1 ? '' : 's'} asked`);
    if (f.fallback) hiccups.push(`switched to ${plain(f.fallback)}`);
    if (hiccups.length) lines.push(`Along the way: ${hiccups.join(' · ')}.`);
    if (f.error) lines.push(`Error: ${plain(clip(f.error, 200))}`);
    out.push(...lines.map((l) => `- ${l}`));
    if (k < shown.length - 1) out.push('');
  });
  return out.join('\n');
}
