// YouTube video metadata and timed-transcript extraction for get_text (both
// live YouTube tabs and background get_text urls). Zero dependencies; pure
// parsing helpers are exported for Node unit tests.

const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be']);
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const CAPTION_TIMEOUT_MS = 8000;
const CUE_GROUP_SECS = 20;
const CUE_GROUP_CHARS = 280;

export function youtubeVideoId(rawUrl) {
  let u;
  try { u = new URL(String(rawUrl || '')); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase();
  if (!YT_HOSTS.has(host)) return null;
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const id = u.pathname.replace(/^\/+/, '').split('/')[0];
    return VIDEO_ID.test(id) ? id : null;
  }
  if (u.pathname === '/watch') {
    const id = u.searchParams.get('v') || '';
    return VIDEO_ID.test(id) ? id : null;
  }
  const m = /^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})(?:\/|$)/.exec(u.pathname);
  return m ? m[1] : null;
}

export function formatTimestamp(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${m}:${pad(rem)}`;
}

// Balanced-brace JSON object slice starting at `openIdx` (must point at `{`).
export function extractJsonObject(src, openIdx) {
  if (!src || src[openIdx] !== '{') return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = openIdx; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(openIdx, i + 1);
    }
  }
  return null;
}

function summarizePlayerData(data) {
  if (!data || typeof data !== 'object') return null;
  const vd = data.videoDetails || {};
  const micro = data.microformat?.playerMicroformatRenderer || {};
  const cap = data.captions?.playerCaptionsTracklistRenderer || {};
  const rawTracks = Array.isArray(cap.captionTracks) ? cap.captionTracks : [];
  const captionTracks = rawTracks
    .filter((t) => t && typeof t.baseUrl === 'string' && /^https?:\/\//i.test(t.baseUrl))
    .map((t) => ({
      baseUrl: t.baseUrl,
      languageCode: String(t.languageCode || ''),
      kind: String(t.kind || ''),
      name: String(t.name?.simpleText || (Array.isArray(t.name?.runs) ? t.name.runs.map((r) => r.text).join('') : '') || t.languageCode || ''),
      isTranslatable: !!t.isTranslatable,
    }));
  const title = String(vd.title || micro.title?.simpleText || '').trim();
  const author = String(vd.author || micro.ownerChannelName || '').trim();
  const videoId = String(vd.videoId || '').trim();
  const lengthSeconds = Number(vd.lengthSeconds || micro.lengthSeconds || 0) || 0;
  const shortDescription = String(vd.shortDescription || micro.description?.simpleText || '').trim();
  if (!title && !videoId && !captionTracks.length) return null;
  return { videoId, title, author, lengthSeconds, shortDescription, captionTracks };
}

export function parsePlayerResponse(html) {
  if (typeof html !== 'string' || !html) return null;
  const markers = [
    /var\s+ytInitialPlayerResponse\s*=\s*\{/g,
    /window\[["']ytInitialPlayerResponse["']\]\s*=\s*\{/g,
    /ytInitialPlayerResponse\s*=\s*\{/g,
  ];
  for (const re of markers) {
    let m;
    while ((m = re.exec(html)) !== null) {
      const openIdx = m.index + m[0].length - 1;
      const slice = extractJsonObject(html, openIdx);
      if (!slice) continue;
      try {
        const parsed = JSON.parse(slice);
        const info = summarizePlayerData(parsed);
        if (info) return info;
      } catch {}
    }
  }
  return null;
}

export function extractPlayerInfo(data) {
  return summarizePlayerData(data);
}

// Prefer manual captions over auto-generated (asr), and preferred language / English first.
export function pickCaptionTrack(tracks, { lang = 'en' } = {}) {
  if (!Array.isArray(tracks) || !tracks.length) return null;
  const want = String(lang || 'en').toLowerCase().split('-')[0];
  const score = (t) => {
    const code = String(t.languageCode || '').toLowerCase();
    const base = code.split('-')[0];
    const manual = t.kind !== 'asr';
    let s = 0;
    if (code === String(lang || 'en').toLowerCase()) s += 40;
    else if (base === want) s += 30;
    else if (base === 'en') s += 20;
    if (manual) s += 10;
    return s;
  };
  return [...tracks].sort((a, b) => score(b) - score(a))[0] || null;
}

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(raw) {
  const once = (s) => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, k) => {
    const lo = k.toLowerCase();
    if (NAMED_ENTITIES[lo] != null) return NAMED_ENTITIES[lo];
    if (lo.startsWith('#x')) {
      const cp = parseInt(lo.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    if (lo.startsWith('#')) {
      const cp = parseInt(lo.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return m;
  });
  // YouTube timedtext XML frequently double-encodes apostrophes (&amp;#39;).
  return once(once(raw));
}

const cleanCueText = (s) => decodeEntities(String(s || '').replace(/<[^>]+>/g, ' '))
  .replace(/[\r\n\t]+/g, ' ')
  .replace(/\s{2,}/g, ' ')
  .trim();

export function parseCaptionJson3(raw) {
  let obj;
  try { obj = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return []; }
  if (!obj || !Array.isArray(obj.events)) return [];
  const cues = [];
  for (const ev of obj.events) {
    if (!Array.isArray(ev?.segs)) continue;
    const text = cleanCueText(ev.segs.map((s) => s?.utf8 || '').join(''));
    if (!text) continue;
    const start = (Number(ev.tStartMs) || 0) / 1000;
    cues.push({ start, text });
  }
  return cues;
}

export function parseCaptionXml(xml) {
  if (typeof xml !== 'string' || !xml) return [];
  const cues = [];
  // Standard timedtext: <text start="12.3" dur="4.1">...</text>
  const textRe = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let m;
  while ((m = textRe.exec(xml)) !== null) {
    const start = Number(/\bstart=["']([^"']+)["']/i.exec(m[1])?.[1] || 0) || 0;
    const text = cleanCueText(m[2]);
    if (text) cues.push({ start, text });
  }
  if (cues.length) return cues;
  // srv3 format: <p t="12340" d="4100"><s>...</s></p>
  const pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  while ((m = pRe.exec(xml)) !== null) {
    const tMs = Number(/\bt=["']([^"']+)["']/i.exec(m[1])?.[1] || 0) || 0;
    const text = cleanCueText(m[2]);
    if (text) cues.push({ start: tMs / 1000, text });
  }
  return cues;
}

export function parseCaptions(body) {
  const s = String(body || '').trim();
  if (!s) return [];
  if (s.startsWith('{')) return parseCaptionJson3(s);
  return parseCaptionXml(s);
}

// Group short 2-4s caption fragments into clean timestamped lines (~20s or ~280 chars).
export function groupCues(cues, { maxSecs = CUE_GROUP_SECS, maxChars = CUE_GROUP_CHARS } = {}) {
  const lines = [];
  let start = null, buf = '';
  const flush = () => {
    if (!buf) return;
    lines.push(`[${formatTimestamp(start)}] ${buf}`);
    start = null;
    buf = '';
  };
  for (const c of cues || []) {
    const t = String(c?.text || '').trim();
    if (!t) continue;
    const sec = Math.max(0, Number(c.start) || 0);
    if (start == null) {
      start = sec;
      buf = t;
      continue;
    }
    const overTime = sec - start >= maxSecs;
    const overLen = buf.length + 1 + t.length > maxChars;
    if (overTime || overLen) {
      flush();
      start = sec;
      buf = t;
    } else {
      buf += ' ' + t;
    }
  }
  flush();
  return lines;
}

export function formatYouTubeLines(info, cues, track) {
  const lines = [];
  if (info?.title) lines.push(`# ${info.title}`);
  const meta = [];
  if (info?.author) meta.push(`Channel: ${info.author}`);
  if (info?.lengthSeconds > 0) meta.push(`Duration: ${formatTimestamp(info.lengthSeconds)}`);
  if (meta.length) lines.push(meta.join(' · '));
  if (info?.shortDescription) {
    const desc = info.shortDescription.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const clipped = desc.length > 800 ? desc.slice(0, 799) + '…' : desc;
    lines.push('', '## Description', ...clipped.split('\n'));
  }
  const grouped = groupCues(cues);
  if (grouped.length) {
    const label = track ? `${track.name || track.languageCode || 'captions'}${track.kind === 'asr' ? ', auto-generated' : ''}` : 'captions';
    lines.push('', `## Transcript (${label})`, ...grouped);
  } else if (track) {
    // Listed, but the caption address answered with nothing (YouTube now often
    // sends an empty 200): the captions exist, this read just didn't get them.
    lines.push('', `(This video has captions (${track.name || track.languageCode || 'captions'}${track.kind === 'asr' ? ', auto-generated' : ''}), but they could not be fetched.)`);
  } else {
    lines.push('', '(No captions/transcript available for this video.)');
  }
  return lines;
}

async function fetchTextBounded(url, { fetchFn, signal, credentials = 'omit', timeoutMs = CAPTION_TIMEOUT_MS }) {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { method: 'GET', credentials, redirect: 'follow', signal: ctl.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch (e) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

// ── The page's own transcript panel ──
// YouTube's caption addresses now answer an empty 200 to anyone without the
// player's proof-of-origin token, the page's own player included when it is
// asked again (checked in Chrome for Testing, Dec 2026). What still works is
// the panel a person opens with "Show transcript": runs in the tab (MAIN world,
// stringified, so self-contained), opens it, reads its lines and closes it
// again; a panel the user had open is read and left open.
// → { segs: [{ start, text }], how } or { err }.
export async function readTranscriptPanel(waitMs = 8000) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const SEG = 'transcript-segment-view-model, ytd-transcript-segment-renderer';
  const secs = (t) => String(t || '').trim().split(':').reduce((n, x) => n * 60 + (+x || 0), 0);
  const read = () => [...document.querySelectorAll(SEG)].map((el) => {
    const ts = el.querySelector('.ytwTranscriptSegmentViewModelTimestamp, .segment-timestamp')?.textContent || '';
    const txt = el.querySelector('.ytAttributedStringHost, .segment-text, yt-formatted-string')?.textContent || '';
    return { start: secs(ts), text: txt.replace(/\s+/g, ' ').trim() };
  }).filter((x) => x.text);
  const panelOf = (el) => el?.closest('ytd-engagement-panel-section-list-renderer');
  let segs = read();
  if (segs.length) return { segs, how: 'open' };
  const btn = document.querySelector('ytd-video-description-transcript-section-renderer button, button[aria-label="Show transcript"]');
  if (!btn) return { err: 'no transcript button' };
  btn.click();
  const end = performance.now() + waitMs;
  let last = -1;
  // Read when the lines have stopped coming (a long transcript arrives in parts).
  while (performance.now() < end) {
    await sleep(200);
    segs = read();
    if (segs.length && segs.length === last) break;
    last = segs.length;
  }
  const panel = panelOf(document.querySelector(SEG));
  if (panel) {
    const close = panel.querySelector('#visibility-button button, button[aria-label^="Close"]');
    if (close) close.click(); else panel.setAttribute('visibility', 'ENGAGEMENT_PANEL_VISIBILITY_HIDDEN');
  }
  return segs.length ? { segs, how: 'panel' } : { err: 'the transcript panel showed no lines' };
}

export async function fetchYouTubeTranscript(url, { html = null, playerData = null, fetchFn = (...x) => fetch(...x), signal, credentials = 'omit', lang = 'en', cues: given = null } = {}) {
  const videoId = youtubeVideoId(url);
  if (!videoId) return null;
  let info = playerData ? extractPlayerInfo(playerData) : null;
  if (info && info.videoId && info.videoId !== videoId) info = null;
  if (!info && html) info = parsePlayerResponse(html);
  if (!info) {
    const pageHtml = await fetchTextBounded(`https://www.youtube.com/watch?v=${videoId}`, { fetchFn, signal, credentials });
    if (pageHtml) info = parsePlayerResponse(pageHtml);
  }
  if (!info) return null;
  const track = pickCaptionTrack(info.captionTracks, { lang });
  let cues = given?.length ? given : [];
  if (!cues.length && track?.baseUrl) {
    // Prefer json3 when possible; fall back to default XML timedtext.
    let jsonUrl = track.baseUrl;
    try {
      const u = new URL(track.baseUrl);
      if (!u.searchParams.has('fmt')) u.searchParams.set('fmt', 'json3');
      jsonUrl = u.href;
    } catch {}
    const body = await fetchTextBounded(jsonUrl, { fetchFn, signal, credentials });
    cues = parseCaptions(body);
    if (!cues.length && jsonUrl !== track.baseUrl) {
      const fallback = await fetchTextBounded(track.baseUrl, { fetchFn, signal, credentials });
      cues = parseCaptions(fallback);
    }
  }
  const lines = formatYouTubeLines(info, cues, track);
  return {
    videoId,
    title: info.title,
    author: info.author,
    lengthSeconds: info.lengthSeconds,
    hasCaptions: cues.length > 0,
    // Captions are listed for the video, whether or not they could be fetched.
    captionsListed: !!track,
    track,
    lines,
  };
}
