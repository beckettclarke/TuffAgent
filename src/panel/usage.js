// The chat footer and a finished run use the same numbers and formatting.
import { avgLatency, avgTps } from '../llm/backends.js';
import { creditsText } from '../llm/credits.js';
import { fa } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const time = (ms) => ms < 1000 ? [Math.round(ms), 'ms'] : [(ms / 1000).toFixed(ms < 10000 ? 1 : 0), 's'];
export const fmtMs = (ms) => time(ms).join('');
export const fmtTok = (n = 0) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
export const fmtCost = (c = 0, est) => `${est ? '≈' : ''}$${c === 0 ? '0' : c < 0.01 ? c.toFixed(4) : c < 1 ? c.toFixed(3) : c.toFixed(2)}`;
// Money, credits, or both for a chat that used a key and the plan. plan: which of them nothing is said in.
export const fmtSpend = (cost = 0, credits = 0, est = false, plan = false) =>
  [credits || (plan && !cost) ? creditsText(credits) : '', cost || !(credits || plan) ? fmtCost(cost, est) : ''].filter(Boolean).join(' + ');
const rate = (r) => r >= 100 ? String(Math.round(r)) : r.toFixed(1);
const calls = (n) => `${n.toLocaleString()} ${n === 1 ? 'call' : 'calls'}`;
const tiles = (inner) => inner ? `<div class="tip-tiles">${inner}</div>` : '';

// Only OpenRouter names providers. A chat can also contain direct calls, so
// the named providers need not account for the whole primary total.
function spending(primary, expert, providers, run) {
  const rows = Object.entries(providers || {}).sort((a, b) => b[1].cost - a[1].cost);
  let cost = 0, tokens = 0, totalCalls = 0;
  for (const [, o] of rows) {
    cost += o.cost;
    tokens += o.tokens;
    totalCalls += o.calls;
  }
  const complete = tokens === primary.tokens && Math.abs(cost - primary.cost) < 1e-9;
  const count = complete && totalCalls ? totalCalls : null;
  const single = complete && rows.length === 1;
  const model = (name, o, n) => {
    const amount = fmtSpend(o.cost, o.credits, o.est, primary.credits > 0 || expert?.credits > 0);
    const tokens = fmtTok(o.tokens);
    if (run) return `<div class="tip-model">
      <div><b>${name}</b><strong>${amount}</strong></div>
      <small>${tokens} tokens${n == null ? '' : `<span>${calls(n)}</span>`}</small></div>`;
    return `<div><div class="tip-label">${name}</div><strong>${amount}</strong>
      <small>${tokens} tok${n == null ? '' : ` · ${calls(n)}`}</small></div>`;
  };
  const label = single ? `${esc(rows[0][0])} <span>· Primary</span>` : 'Primary';
  const models = model(label, primary, count) + (expert ? model('Expert', expert, expert.calls || 0) : '');
  const breakdown = single || !rows.length ? '' : `<div class="tip-providers"><small>Primary providers</small>${rows.map(([name, o]) =>
    `<div><span>${esc(name)}</span><small>${fmtTok(o.tokens)}${o.calls ? ` · ${calls(o.calls)}` : ''}</small><strong>${fmtCost(o.cost)}</strong></div>`
  ).join('')}</div>`;
  return { html: (run ? models : tiles(models)) + breakdown, count };
}

export function costTip(primary, expert, providers) {
  return spending(primary, expert, providers, false).html;
}

// Speed is token-weighted. Latency and speed can cover different sets of calls.
export function perfTip(p, runCalls, version) {
  const metric = (icon, label, [value, unit], lo, hi, format) => `<div>
    <div class="tip-label">${fa(icon)}${label}</div>
    <strong>${value} <span>${unit}</span></strong>
    ${lo < hi ? `<small>${format(lo)} – ${format(hi)}</small>` : ''}</div>`;
  const speed = p?.n && p.ms > 0 ? metric('gauge', 'Speed', [rate(avgTps(p)), 'tok/s'], p.min, p.max, rate) : '';
  const latency = p?.ln && p.lat > 0 ? metric('timer', 'First token', time(avgLatency(p)), p.latMin, p.latMax, (ms) => time(ms).join(' ')) : '';
  let samples = '', note = '';
  if (runCalls && latency && p.ln === runCalls) {
    if (speed && p.n !== runCalls) note = `Speed from ${calls(p.n)}`;
  } else if (speed || latency) {
    const avg = (n) => n ? `<span>Avg. of ${calls(n)}</span>` : '';
    samples = `<div class="tip-samples">${speed && avg(p.n)}${latency && avg(p.ln)}</div>`;
  }
  const build = version ? `<span class="tip-build"><svg aria-hidden="true"><use href="#i-mark"/></svg>v${esc(version)}</span>` : '';
  const foot = note || build ? `<div class="tip-foot">${note}${build}</div>` : '';
  return tiles(speed + latency) + samples + foot;
}

export function runTip({ cost = 0, credits = 0, tokens = 0, est, consult, providers, perf, version }) {
  const expert = consult?.calls ? { ...consult, est: consult.estimated } : null;
  const spent = tokens || cost || expert ? spending({ cost, credits, tokens, est }, expert, providers, true) : null;
  return (spent?.html || '') + perfTip(perf, spent?.count, version);
}

export const contextPct = (share) => share == null ? '' : share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`;

export function contextTip({ used, window, share, lines }) {
  const compact = (n) => fmtTok(n).replace(/\.0+([kM])$/, '$1');
  const meter = window ? '<div class="tip-meter" aria-hidden="true"></div>' : '';
  const detail = window ? `${compact(used)} of ${compact(window)} tokens in last request` : 'Tokens in last request. Model window unknown.';
  return `<div class="tip-context">Context used<strong>${esc(contextPct(share) || fmtTok(used))}</strong></div>
    ${meter}<small>${detail}</small>` +
    lines.map((line) => `<div class="tip-trim">${fa('layers')}${esc(line)}</div>`).join('');
}
