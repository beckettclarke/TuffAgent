#!/usr/bin/env node
// Latency analyzer for exported TuffAgent chat JSON files.
// Breaks down TTFT, generation speed, provider latency, tool latency by name,
// capture/encode overhead, and build versions across runs.
//
// Usage:
//   node scripts/analyze/analyze-latency.mjs <export1.json> [export2.json ...]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function summarizeMs(values) {
  if (!values.length) return { n: 0, avg: 0, p50: 0, p95: 0, max: 0, total: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const total = sorted.reduce((a, b) => a + b, 0);
  return {
    n: sorted.length,
    avg: Math.round(total / sorted.length),
    p50: Math.round(percentile(sorted, 50)),
    p95: Math.round(percentile(sorted, 95)),
    max: Math.round(sorted.at(-1)),
    total: Math.round(total),
  };
}

export function analyzeLatency(exportsList = []) {
  const ttfts = [];
  const llmMs = [];
  const captureMs = [];
  const encodeMs = [];
  const byTool = new Map();
  const byProvider = new Map();
  const versions = new Set();
  let runs = 0, totalWallMs = 0, totalTokens = 0, totalOutTokens = 0, totalGenMs = 0;
  // Where a run's time went, and what the provider cost it: first-token waits cut
  // and resent, and hosts the run left for being slow (routing.js).
  let toolMs = 0, slowResends = 0, slowLostMs = 0, routeMoves = 0, reasoningTokens = 0, promptTokens = 0;
  // The expert (consult): what its calls cost and how they ended. set: the level
  // the user chose; raised: calls the agent ran above it. firstMs, retried, timedOut
  // and cut are logged from 1.23 on; open is a call the run ended in.
  const expert = { calls: 0, ms: 0, failed: 0, firstMs: 0, retried: 0, timedOut: 0, cut: 0, raised: 0, images: 0, efforts: {}, open: 0, openMs: 0 };
  const RANK = ['minimal', 'low', 'medium', 'high', 'xhigh'];
  let expertSet = '';

  for (const data of exportsList) {
    // An exported file holds its chats' logs ({ chats: [{ log }] }); a bare { log } is taken too.
    const log = [...(Array.isArray(data?.chats) ? data.chats.flatMap((c) => (Array.isArray(c?.log) ? c.log : [])) : []), ...(Array.isArray(data?.log) ? data.log : [])];
    for (const ev of log) {
      if (ev.type === 'run') {
        runs++;
        if (ev.version) versions.add(ev.version);
        expertSet = ev.consult?.effort || '';
      } else if (ev.type === 'end') {
        if (ev.version) versions.add(ev.version);
        if (Number.isFinite(ev.ms)) totalWallMs += ev.ms;
        slowResends += ev.slow_resends || 0; slowLostMs += ev.slow_lost_ms || 0;
        if (ev.consult_open) { expert.open++; expert.openMs += ev.consult_open.ms || 0; }
      } else if (ev.type === 'route') {
        if (ev.action === 'avoid') routeMoves++;
      } else if (ev.type === 'llm') {
        if (Number.isFinite(ev.ttft) && ev.ttft > 0) ttfts.push(ev.ttft);
        if (Number.isFinite(ev.ms) && ev.ms > 0) llmMs.push(ev.ms);
        const u = ev.usage || {};
        totalTokens += u.total_tokens || 0;
        promptTokens += u.prompt_tokens || 0;
        reasoningTokens += +(u.completion_tokens_details?.reasoning_tokens ?? u.reasoning_tokens ?? 0) || 0;
        const genWindow = Math.max(0, (ev.ms || 0) - (ev.ttft || 0));
        if (u.completion_tokens > 0 && genWindow > 0) {
          totalOutTokens += u.completion_tokens;
          totalGenMs += genWindow;
        }
        const prov = ev.provider || ev.backend || 'unknown';
        const row = byProvider.get(prov) || { calls: 0, ttfts: [], ms: [] };
        row.calls++;
        if (ev.ttft > 0) row.ttfts.push(ev.ttft);
        if (ev.ms > 0) row.ms.push(ev.ms);
        byProvider.set(prov, row);
      } else if (ev.type === 'tool') {
        const name = ev.name || 'unknown';
        const row = byTool.get(name) || { calls: 0, ms: [] };
        row.calls++;
        if (Number.isFinite(ev.ms)) { row.ms.push(ev.ms); toolMs += ev.ms; }
        byTool.set(name, row);
        if (Number.isFinite(ev.capture_ms)) captureMs.push(ev.capture_ms);
        if (Number.isFinite(ev.encode_ms)) encodeMs.push(ev.encode_ms);
        if (name === 'consult') {
          // A stopped call logs no effort of its own: what the agent asked for stands in.
          const effort = ev.consult_effort || ev.args?.effort || '';
          expert.calls++; expert.ms += ev.ms || 0; expert.images += ev.consult_images || 0;
          if (ev.ok === false) expert.failed++;
          expert.firstMs += ev.consult_first_ms || 0;
          if (ev.consult_attempts > 1) expert.retried++;
          if (ev.consult_timeout) expert.timedOut++;
          if (ev.consult_cut) expert.cut++;
          if (effort) expert.efforts[effort] = (expert.efforts[effort] || 0) + 1;
          if (expertSet && RANK.indexOf(effort) > RANK.indexOf(expertSet)) expert.raised++;
        }
      }
    }
  }

  const tools = [...byTool.entries()]
    .map(([name, d]) => ({ name, ...summarizeMs(d.ms) }))
    .sort((a, b) => b.total - a.total);
  const providers = [...byProvider.entries()]
    .map(([name, d]) => ({ name, calls: d.calls, ttft: summarizeMs(d.ttfts), ms: summarizeMs(d.ms) }))
    .sort((a, b) => b.calls - a.calls);

  return {
    versions: [...versions],
    runs,
    totalWallMs: Math.round(totalWallMs),
    totalTokens,
    avgTps: totalGenMs > 0 ? +(totalOutTokens / (totalGenMs / 1000)).toFixed(1) : 0,
    ttft: summarizeMs(ttfts),
    llm: summarizeMs(llmMs),
    toolMs: Math.round(toolMs), slowResends, slowLostMs: Math.round(slowLostMs), routeMoves,
    outTokens: totalOutTokens, reasoningTokens, promptPerCall: llmMs.length ? Math.round(promptTokens / llmMs.length) : 0,
    capture: summarizeMs(captureMs),
    encode: summarizeMs(encodeMs),
    expert: { ...expert, set: expertSet },
    providers,
    tools,
  };
}

export function formatLatencyReport(r) {
  const lines = [
    `Latency report — ${r.runs} run(s), versions: ${r.versions.join(', ') || 'unknown'}`,
    `Wall time: ${(r.totalWallMs / 1000).toFixed(1)}s | Tokens: ${r.totalTokens.toLocaleString()} | Avg gen speed: ${r.avgTps} tok/s`,
    `TTFT (${r.ttft.n} calls): avg ${r.ttft.avg}ms · p50 ${r.ttft.p50}ms · p95 ${r.ttft.p95}ms · max ${r.ttft.max}ms`,
    `LLM round (${r.llm.n} calls): avg ${r.llm.avg}ms · p50 ${r.llm.p50}ms · p95 ${r.llm.p95}ms · total ${(r.llm.total / 1000).toFixed(1)}s`,
  ];
  if (r.totalWallMs > 0) {
    const pct = (ms) => `${Math.round((100 * ms) / r.totalWallMs)}%`;
    const gen = Math.max(0, r.llm.total - r.ttft.total);
    lines.push(`Where the time went: waiting for the first token ${pct(r.ttft.total)} · the model writing ${pct(gen)} · tools ${pct(r.toolMs)} · prompt ${r.promptPerCall.toLocaleString()} tokens a call` +
      (r.reasoningTokens ? ` · ${Math.round((100 * r.reasoningTokens) / Math.max(1, r.outTokens || r.reasoningTokens))}% of output was reasoning` : ''));
  }
  if (r.slowResends || r.routeMoves) {
    lines.push(`Slow provider: ${r.slowResends} repl${r.slowResends === 1 ? 'y' : 'ies'} resent after ${(r.slowLostMs / 1000).toFixed(1)}s of waiting · ${r.routeMoves} move${r.routeMoves === 1 ? '' : 's'} to another host`);
  }
  if (r.expert?.calls) {
    const x = r.expert, s = (ms) => `${(ms / 1000).toFixed(1)}s`;
    lines.push(`Expert: ${x.calls} call${x.calls === 1 ? '' : 's'} · ${s(x.ms)} (${r.totalWallMs ? Math.round((100 * x.ms) / r.totalWallMs) : 0}% of the run) · ${x.images} image${x.images === 1 ? '' : 's'} · effort ${Object.entries(x.efforts).map(([k, n]) => `${k} ×${n}`).join(', ') || 'default'}` +
      (x.set ? ` (user set ${x.set}; raised on ${x.raised})` : '') + ` · ${x.failed} without an answer` +
      (x.firstMs ? ` · ${s(x.firstMs)} before its first piece` : '') + (x.retried ? ` · ${x.retried} retried` : '') + (x.timedOut ? ` · ${x.timedOut} out of time` : '') + (x.cut ? ` · ${x.cut} cut while answering` : '') +
      (x.open ? ` · the run ended inside a call ${s(x.openMs)} old` : ''));
  }
  if (r.capture.n) {
    lines.push(`Captures (${r.capture.n}): capture avg ${r.capture.avg}ms (p95 ${r.capture.p95}ms), encode avg ${r.encode.avg}ms (p95 ${r.encode.p95}ms)`);
  }
  if (r.providers.length) {
    lines.push('\nBy provider:');
    for (const p of r.providers) lines.push(`  ${p.name}: ${p.calls} calls · TTFT p50 ${p.ttft.p50}ms · round avg ${p.ms.avg}ms`);
  }
  if (r.tools.length) {
    lines.push('\nTop tools by total time:');
    for (const t of r.tools.slice(0, 15)) {
      lines.push(`  ${t.name.padEnd(20)} ${String(t.n).padStart(4)}× · total ${(t.total / 1000).toFixed(2)}s · avg ${t.avg}ms · p95 ${t.p95}ms`);
    }
  }
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('Usage: node scripts/analyze/analyze-latency.mjs <export1.json> [export2.json ...]');
    process.exit(1);
  }
  const exportsList = files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
  console.log(formatLatencyReport(analyzeLatency(exportsList)));
}
