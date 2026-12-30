// Post-run chat naming and main-site selection: at the end of a run, a compact
// call asks the model for a short descriptive chat name based on the result and
// the single main website the run used (from the sites observed during the run),
// so History shows the site's favicon in place of the provider icon and a useful
// title instead of a vague prompt. Pure helpers, no browser APIs.

const MULTI_APP_HOSTS = new Set(['docs.google.com']);
const MAX_SITES = 30;
const MAX_NAME = 70;
const MAX_URL = 300;
const MAX_ICON_URL = 1000;
const MAX_ICON_DATA = 16000;

export const RUN_META_SYSTEM =
  'You summarize a finished browser-agent run for the chat history list.\n' +
  'Reply with ONLY a compact JSON object, no markdown fences or extra text:\n' +
  '{"name":"<short title>","site":"<main site URL or empty string>"}\n\n' +
  'Rules:\n' +
  '- "name": 2 to 6 words (max 50 chars) describing what was accomplished or answered, based on the result. Be specific and concrete (e.g. "Duolingo French Lesson", "Tokyo Flight Prices", "Invoice Form Submitted"). Do not repeat a vague prompt like "do easy" and do not wrap in quotes.\n' +
  '- "site": Pick the single main website from the Sites list that the run primarily used (copy its URL or hostname from the list). Ignore search engines, login/SSO redirects, and open tabs that the run did not actually use. Set "site" to "" if the run did not use any website (for example, a greeting or general question answered without using a site).';

export function isRunMetaRequest(body) {
  return !body?.tools?.length && typeof body?.messages?.[0]?.content === 'string'
    && body.messages[0].content.startsWith('You summarize a finished browser-agent run');
}

const stripControls = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ');
const clip = (s, n) => {
  const t = stripControls(s).replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** Valid http(s) URL without query, fragment or credentials; '' otherwise. */
export function cleanSiteUrl(raw) {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  if (!s) return '';
  let u;
  try { u = new URL(s); } catch { return ''; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
  if (!u.hostname) return '';
  const path = u.pathname && u.pathname !== '/' ? u.pathname.replace(/\/+$/, '') : '';
  return `${u.origin}${path}`.slice(0, MAX_URL);
}

/** A favicon URL safe to keep in chrome.storage.local (no blob:, no oversized data URI). */
export function persistableFavIcon(raw) {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  if (!s || /[\u0000-\u001f\u007f]/.test(s)) return '';
  if (/^https?:\/\//i.test(s)) return s.length <= MAX_ICON_URL ? s : '';
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon)[;,]/i.test(s)) {
    return s.length <= MAX_ICON_DATA ? s : '';
  }
  return '';
}

const bareHost = (h) => String(h || '').toLowerCase().replace(/^www\./, '');

/** Grouping key: origin, except multi-app hosts like docs.google.com which also keep the first path segment. */
export function siteBucket(url) {
  let u;
  try { u = new URL(url); } catch { return ''; }
  const host = u.hostname.toLowerCase();
  if (MULTI_APP_HOSTS.has(host)) {
    const seg = u.pathname.split('/').filter(Boolean)[0] || '';
    return seg ? `${u.origin}/${seg.toLowerCase()}` : u.origin;
  }
  return u.origin;
}

/** Record an observed tab or URL in `map` during a run. */
export function noteRunSite(map, entry, { hit = true } = {}) {
  const rawUrl = typeof entry === 'string' ? entry : entry?.url;
  const url = cleanSiteUrl(rawUrl);
  if (!url) return null;
  let u;
  try { u = new URL(url); } catch { return null; }
  const bucket = siteBucket(url);
  if (!bucket) return null;
  const title = typeof entry === 'object' && entry?.title ? clip(entry.title, 100) : '';
  const favIconUrl = typeof entry === 'object' ? persistableFavIcon(entry?.favIconUrl) : '';
  const prev = map.get(bucket);
  if (prev) {
    if (hit) prev.hits++;
    if (hit || !prev.url) prev.url = url;
    if (title && (hit || !prev.title)) prev.title = title;
    if (favIconUrl) prev.favIconUrl = favIconUrl;
    return prev;
  }
  if (map.size >= MAX_SITES) return null;
  const rec = { bucket, origin: u.origin, host: bareHost(u.hostname), url, title, favIconUrl, hits: hit ? 1 : 0 };
  map.set(bucket, rec);
  return rec;
}

/** Sorted observed sites (most-used first, 0-hit start/prior tabs last). */
export function listRunSites(map, { max = 12 } = {}) {
  return [...(map?.values?.() || [])].sort((a, b) => (b.hits || 0) - (a.hits || 0)).slice(0, max);
}

/** Brief summary of non-auto tool steps in this run. */
export function compactRunSteps(logSlice = [], { max = 12, maxChars = 700 } = {}) {
  const lines = [];
  let chars = 0;
  for (const e of logSlice || []) {
    if (e?.type !== 'tool' || e.auto || !e.name) continue;
    const host = e.url ? (() => { try { return bareHost(new URL(e.url).hostname); } catch { return ''; } })() : '';
    const line = `${e.name}${e.label ? `: ${clip(e.label, 64)}` : ''}${host ? ` (${host})` : ''}`;
    if (chars + line.length > maxChars) break;
    lines.push(line);
    chars += line.length + 1;
    if (lines.length >= max) break;
  }
  return lines;
}

export function buildRunMetaMessages({ task = '', firstTask = '', summary = '', steps = [], sites = [], prevName = '', prevSite = '' } = {}) {
  const parts = [];
  const t = clip(task, 400);
  const f = clip(firstTask, 250);
  if (f && f !== t) parts.push(`First chat request: ${f}`);
  if (t) parts.push(`Latest request: ${t}`);
  parts.push(`Result: ${clip(summary, 1200) || '(no final text)'}`);
  if (steps?.length) parts.push(`Key steps:\n${steps.slice(0, 12).map((s) => `- ${clip(s, 100)}`).join('\n')}`);
  if (sites?.length) {
    const rows = sites.slice(0, 12).map((s) => {
      const note = s.hits > 0 ? `${s.hits} action${s.hits === 1 ? '' : 's'}` : 'open tab, no browser actions';
      return `- ${s.url}${s.title ? ` — "${clip(s.title, 70)}"` : ''} (${note})`;
    });
    parts.push(`Sites:\n${rows.join('\n')}`);
  } else {
    parts.push('Sites: (none)');
  }
  if (prevName || prevSite) {
    parts.push(`Earlier in this chat: ${[prevName && `name="${clip(prevName, 70)}"`, prevSite && `site=${cleanSiteUrl(prevSite) || prevSite}`].filter(Boolean).join(', ')}`);
  }
  return [
    { role: 'system', content: RUN_META_SYSTEM },
    { role: 'user', content: parts.join('\n\n') },
  ];
}

const GENERIC_NAME = /^(?:new chat|untitled|chat|none|n\/a|null|unknown|no title)$/i;
const EMPTY_SITE = /^(?:none|null|n\/a|no site|unknown|empty|-)$/i;

function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  const s = stripControls(raw)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'`“‘]+|["'`”’]+$/g, '')
    .replace(/\.+$/, '')
    .trim();
  if (!s || GENERIC_NAME.test(s)) return '';
  return s.length > MAX_NAME ? `${s.slice(0, MAX_NAME - 1).trimEnd()}…` : s;
}

function parseCandidateSite(raw) {
  if (typeof raw !== 'string') return null;
  let s = stripControls(raw).trim().replace(/^["'`<]+|["'`>]+$/g, '').trim();
  if (!s || EMPTY_SITE.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    if (!/^[a-z0-9.-]+(?::\d+)?(?:\/.*)?$/i.test(s)) return null;
    s = `https://${s}`;
  }
  const url = cleanSiteUrl(s);
  if (!url) return null;
  try {
    const u = new URL(url);
    return { url, origin: u.origin, bucket: siteBucket(url), host: bareHost(u.hostname) };
  } catch {
    return null;
  }
}

const sameOrSubdomain = (a, b) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);

/** Match a candidate site URL/host against the sites actually observed in this chat. */
export function matchObservedSite(rawSite, sites = []) {
  if (!sites?.length) return null;
  const cand = parseCandidateSite(rawSite);
  if (!cand) return null;
  const sorted = [...sites].sort((a, b) => (b.hits || 0) - (a.hits || 0));
  return sorted.find((s) => s.url === cand.url)
    || sorted.find((s) => s.bucket && s.bucket === cand.bucket)
    || sorted.find((s) => s.origin === cand.origin)
    || sorted.find((s) => s.host === cand.host)
    || sorted.find((s) => s.host && cand.host && sameOrSubdomain(s.host, cand.host))
    || null;
}

/** Parse and sanitize the model's JSON reply into { name, site, siteIcon }. */
export function parseRunMeta(raw, { sites = [] } = {}) {
  const text = String(raw ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return { name: '', site: '', siteIcon: '' };
  let obj;
  try { obj = JSON.parse(m[0]); } catch { return { name: '', site: '', siteIcon: '' }; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { name: '', site: '', siteIcon: '' };
  const name = cleanName(obj.name ?? obj.title ?? '');
  const matched = matchObservedSite(obj.site ?? obj.url ?? '', sites);
  return {
    name,
    site: matched?.url || '',
    siteIcon: persistableFavIcon(matched?.favIconUrl || ''),
  };
}
