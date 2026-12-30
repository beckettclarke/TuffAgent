// Reading pages in the background (get_text urls): the panel fetches each URL
// itself, parses it with DOMParser and hands back its text in the conventions
// page reads use. No tab, no render, no settle, and several pages in one call.
//
// What comes back is page content like any other. Nothing in it is run, loaded
// or attached to the panel's own document, and it reaches the model as an
// ordinary tool result (prompt.js: the user's directions beat anything a site says).
//
// Everything up to "The parsed document" is pure and is tested in Node
// (test/reader.test.mjs). extractPage needs a DOM: test/reader.html runs it in
// the browser gate.

import { youtubeVideoId, fetchYouTubeTranscript } from './youtube.js';
import { OFFICE_NAMES, officeKind } from '../formats/office.js';
import { searchedOn } from '../agent/prompt.js';

export const READ = {
  MAX_URLS: 6,
  // Per URL, headers and body together. A body still arriving at the limit is
  // read as far as it got, and the result says so.
  TIMEOUT_MS: 12000,
  MAX_BYTES: 3_000_000,
  // Only fetched when a PDF extractor is connected (setPdfExtractor).
  PDF_MAX_BYTES: 20_000_000,
  // One page gets what get_text gives a tab; several share TOTAL_CHARS, and an
  // explicit max_chars can lift the sum to TOTAL_MAX.
  PAGE_CHARS: 15000,
  TOTAL_CHARS: 30000,
  TOTAL_MAX: 60000,
  // A page that only forwards (<meta http-equiv=refresh>) is followed this often.
  REFRESH_HOPS: 2,
  // HTTP redirects followed per URL, each hop checked on its own (Site rules,
  // cookies), and how long to wait for the browser to say where one leads.
  REDIRECT_HOPS: 8,
  REDIRECT_LEARN_MS: 1000,
};

// ── PDF HOOK ─────────────────────────────────────────────────────────────────
// The PDF text extractor plugs in here:
//   setPdfExtractor(async (bytes, info) => text)
//     bytes: Uint8Array, the file (at most READ.PDF_MAX_BYTES of it)
//     info:  { url, truncated, signal }
//     resolves to the document's plain text, or { text, title?, pages? },
//     or null / '' when it holds no text that can be read.
// The text then goes through the same budget, offset and query as any page.
// With none connected a PDF's body is not downloaded and the read says
// "is a PDF: open it in a tab".
let pdfExtractor = null, officeExtractor = null;
export function setPdfExtractor(fn) { pdfExtractor = typeof fn === 'function' ? fn : null; }
// The same for Word, Excel, PowerPoint and EPUB files (office.js officeText):
//   setOfficeExtractor(async (bytes, kind, { signal }) => ({ text, title, warnings }))
export function setOfficeExtractor(fn) { officeExtractor = typeof fn === 'function' ? fn : null; }
// ─────────────────────────────────────────────────────────────────────────────

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return String(u); } };
const size = (n) => (n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} kB` : `${(n / 1e6).toFixed(1)} MB`);

// ── Which URLs ──

// A link ref of the open page, or of a frame in it (f2e7).
const REF = /^(?:f\d+)?e\d+$/;
// What the model asked for, as a list: urls (an array, or one string), or url.
// Fillers ("" and [] from decoders that fill every field) leave nothing.
export function wantedUrls(a = {}) {
  let list = a?.urls ?? a?.url;
  if (typeof list === 'string') list = list.split(/[\s,]+(?=https?:\/\/)|\n+/);
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const u of list) {
    const s = String(u ?? '').trim().replace(/^<(.*)>$/, '$1').replace(/^\[((?:f\d+)?e\d+)\]$/, '$1');
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

// One of them, made absolute: { url } to fetch, { ref } for the page to look
// up, or { error }. A path is a link of the page the model is looking at (a
// snapshot prints same-site links as paths). Search terms are not a URL.
export function resolveUrl(raw, base = '') {
  const s = String(raw ?? '').trim();
  if (REF.test(s)) return { ref: s };
  if (/…|\.\.\.$/.test(s)) return { error: 'is cut short ("…"), so it is not the whole URL: pass the link\'s ref (e12) from the page instead' };
  let u = null;
  try {
    if (/^[\w.-]+:\d+(\/|$)/.test(s)) u = new URL((/^(localhost|127\.|\[)/i.test(s) ? 'http://' : 'https://') + s);
    else if (/^[a-z][a-z0-9+.-]*:/i.test(s)) u = new URL(s);
    else if (s.startsWith('//')) u = new URL('https:' + s);
    else if (/^(\/|\.\.?\/|\?|#)/.test(s)) {
      if (!/^https?:/i.test(base)) return { error: 'is a relative link, and there is no page to read it against: pass the full URL' };
      u = new URL(s, base);
    } else if (/^(localhost|127\.0\.0\.1|\[::1\])(\/|$)/i.test(s)) u = new URL('http://' + s);
    else if (/^[^\s/]+\.[a-z]{2,}([/?#]|$)/i.test(s)) u = new URL('https://' + s);
  } catch {}
  if (!u) return { error: 'is not a URL (pass a full https:// address, or a link ref from the page)' };
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: `is a ${u.protocol} address: only http(s) pages can be read in the background` };
  return { url: u.href };
}

const noHash = (u) => String(u || '').replace(/#.*$/, '');

// ── Bytes to text ──

const ascii = (bytes, n) => { let s = ''; for (let i = 0; i < Math.min(bytes.length, n); i++) s += String.fromCharCode(bytes[i]); return s; };

// The character set, in the order the HTML standard gives it: a byte-order
// mark, the Content-Type header, a <meta> (or XML declaration) in the first
// bytes. null when nothing says: decodeBytes then tries UTF-8.
export function sniffCharset(contentType = '', bytes = new Uint8Array(0)) {
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return 'utf-8';
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return 'utf-16le';
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) return 'utf-16be';
  const header = /charset\s*=\s*["']?([^\s;"']+)/i.exec(contentType || '')?.[1];
  if (header) return header.toLowerCase();
  const head = ascii(bytes, 4096);
  const meta = (/<meta[^>]+charset\s*=\s*["']?\s*([\w.:-]+)/i.exec(head) || /<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)/i.exec(head))?.[1]?.toLowerCase();
  // A <meta> naming UTF-16 was itself read as ASCII, so the page is not UTF-16.
  return meta ? (/^utf-?16/.test(meta) ? 'utf-8' : meta) : null;
}

// Unlabelled bytes: UTF-8 if they are valid UTF-8, else Windows-1252 (what a
// browser falls back to). A label no decoder knows is treated as no label.
export function decodeBytes(bytes, label) {
  if (label) {
    try { const d = new TextDecoder(label); return { text: d.decode(bytes), charset: d.encoding }; } catch {}
  }
  // stream: a body cut at the size cap may end inside a character.
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true }), charset: 'utf-8' }; }
  catch { return { text: new TextDecoder('windows-1252').decode(bytes), charset: 'windows-1252' }; }
}

// The file name a response gives (Content-Disposition), else its address's.
function fileNameOf(disposition, url) {
  const m = /filename\*\s*=\s*[\w-]*'[^']*'([^;]+)|filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(disposition || '');
  let n = m && (m[1] || m[2] || m[3]);
  if (!n) { try { n = new URL(url).pathname.split('/').pop(); } catch { n = ''; } }
  try { n = decodeURIComponent(n); } catch {}
  return n.trim();
}

// What a Content-Type means for reading: html, json, xml, text, pdf, binary,
// or unknown (no type, or a generic one: sniffKind looks at the bytes).
export function kindOf(contentType = '') {
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (ct === 'application/pdf' || ct === 'application/x-pdf') return 'pdf';
  if (ct === 'text/html' || ct === 'application/xhtml+xml') return 'html';
  if (ct === 'application/json' || ct === 'text/json' || ct.endsWith('+json')) return 'json';
  if (ct === 'application/xml' || ct === 'text/xml' || ct.endsWith('+xml')) return 'xml';
  if (ct.startsWith('text/') || /^application\/(javascript|ecmascript|x-javascript|x-ndjson|ndjson|yaml|x-yaml|toml|csv|sql|graphql|x-sh)$/.test(ct)) return 'text';
  if (/^(image|audio|video|font)\//.test(ct) || /^application\/(zip|gzip|x-tar|x-7z|x-rar|vnd\.|msword|wasm|epub|java-archive|x-msdownload)/.test(ct)) return 'binary';
  return 'unknown';
}
export function sniffKind(bytes = new Uint8Array(0)) {
  const head = ascii(bytes, 1024);
  if (head.startsWith('%PDF-')) return 'pdf';
  const utf16 = (bytes[0] === 0xFF && bytes[1] === 0xFE) || (bytes[0] === 0xFE && bytes[1] === 0xFF);
  if (!utf16 && /[\x00-\x08\x0E-\x1A]/.test(head)) return 'binary';
  const t = head.replace(/^\xEF\xBB\xBF/, '').trimStart();
  if (/^<\?xml|^<(rss|feed|svg)[\s>]/i.test(t)) return 'xml';
  if (/^<!doctype html|^<html[\s>]|<(head|body|title|div|p|h1)[\s>]/i.test(t)) return 'html';
  if (/^[[{]/.test(t)) return 'json';
  return 'text';
}

export function prettyJson(text) {
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return null; }
}

// ── Lines ──
// extractPage writes a link as OPEN text MID url CLOSE and an image's alt as
// IMG alt GMI (private-use characters no page text keeps), so what to print
// is decided here: a line that is mostly links keeps their URLs, prose does not.
export const MARK = { OPEN: '\uE000', MID: '\uE001', CLOSE: '\uE002', IMG: '\uE003', GMI: '\uE004' };
const LINK = /\uE000([^\uE000-\uE002]*)\uE001([^\uE000-\uE002]*)\uE002/g;
const ANY_MARK = /[\uE000-\uE004]/g;
const LINK_MARKS = /[\uE000-\uE002]/g;
const SPACES = /[ \t\r\f\v\u00a0]+/g;
const letters = (s) => (s.match(/[\p{L}\p{N}]/gu) || []).length;

export const hasLink = (raw) => raw.includes(MARK.MID);
// A link that is only a picture: its text is the picture's alt.
const PICTURE = /^\s*([^]*)\s*$/;
// A line that is its links (a headline, a result, a list of pages) rather than
// prose that happens to link somewhere: little else is written on it.
export function loneLinks(raw) {
  if (!hasLink(raw)) return false;
  const rest = letters(raw.replace(LINK, '').replace(ANY_MARK, ''));
  if (rest <= 30) return true;
  return rest <= 0.4 * letters(raw.replace(LINK, '$1').replace(ANY_MARK, ''));
}
// links: 'all' writes every link as [text](url), 'lone' only on lines that are
// mostly links, 'none' writes none. ctx (from renderLines) knows the page:
//   seen   URLs already written (a URL is written once),
//   named  URLs some link names in words (a picture linking there gives way),
//   chrome link texts the page repeats over and over ("edit", "reply", "share"):
//          they name a control, not a destination, and stay text.
export function renderLine(raw, links = 'lone', ctx = null) {
  const picture = (alt) => `img "${alt}"`;
  if (!hasLink(raw)) {
    // A block holding nothing but one picture reads as the snapshot's img "alt".
    const only = /^([^]*)([^]*)$/.exec(raw);
    return only && !letters(only[1]) ? only[1] + picture(only[2]) : raw.replace(/[]/g, '');
  }
  const keep = links === 'all' || (links === 'lone' && loneLinks(raw));
  return raw.replace(LINK, (_, text, url) => {
    const pic = PICTURE.exec(text);
    const shown = pic ? picture(pic[1]) : text.replace(/[]/g, '');
    if (!keep || !url || ctx?.seen.has(url) || (pic && ctx?.named?.has(url)) || ctx?.chrome?.has(shown.trim().toLowerCase())) return shown;
    ctx?.seen.add(url);
    return `[${shown || url}](${url})`;
  }).replace(/[]/g, '');
}
// A page's lines as printed. count (optional) receives how many of its link
// URLs the rendering left out, for the result to say so.
export function renderLines(lines, links = 'lone', count = null) {
  const ctx = { seen: new Set(), named: new Set(), chrome: new Set() };
  const all = new Set(), texts = new Map();
  for (const raw of lines) {
    if (!hasLink(raw)) continue;
    for (const [, text, url] of raw.matchAll(LINK)) {
      if (!url) continue;
      all.add(url);
      if (PICTURE.test(text)) continue;
      ctx.named.add(url);
      const t = text.replace(/[]/g, '').trim().toLowerCase();
      if (t && letters(t) <= 12) texts.set(t, (texts.get(t) || new Set()).add(url));
    }
  }
  // Said of five or more places: not the name of any of them.
  if (links === 'lone') for (const [t, urls] of texts) if (urls.size >= 5) ctx.chrome.add(t);
  const out = lines.map((l) => renderLine(l, links, ctx));
  if (count) count.left = all.size - ctx.seen.size;
  return out;
}
export const linksLeftOut = (lines) => { const c = {}; renderLines(lines, 'lone', c); return c.left; };

// ── Query (get_text's own, content.js grep) ──
// Kept in step with content.js: same terms, same all-terms default, same any,
// same wording. A line is matched on its words (URLs don't count) and printed
// with its links, since a query is how a link in the prose is found.
const norm = (s) => clean(s).toLowerCase().replace(/[‘’'"“”…►▸▶◄◀▾▴▼▲›‹]|\.\.\.$/g, '').replace(/\s+/g, ' ').trim();
export function grepLines(lines, query, maxChars, any = false) {
  const balanced = (l) => (l.split(MARK.OPEN).length === l.split(MARK.CLOSE).length ? l : l.replace(LINK_MARKS, ''));
  const raw = lines.flatMap((l) => l.split('\n')).flatMap((l) => (l.length <= 500 ? [l] : l.split(/(?<=[.!?。！？])\s+/).map(balanced))).map((l) => l.trim());
  const plain = raw.map((l) => renderLine(l, 'none'));
  const terms = norm(query).split(' ').filter((w) => w.length > 1 || /\d/.test(w));
  if (!terms.length) throw new Error('Empty query');
  const score = (l) => { const x = l.toLowerCase(); return terms.filter((w) => x.includes(w)).length; };
  const scored = plain.map((l, i) => ({ i, n: l ? score(l) : 0 })).filter((x) => x.n);
  if (!scored.length) return `No lines mention "${query}". Try other words, or read the page.`;
  const top = Math.max(...scored.map((x) => x.n));
  if (!any && top < terms.length) return `No line contains every query term for "${query}" (${terms.length} terms). Partial matches are omitted; use any:true explicitly for a partial-word search.`;
  const need = any && top < terms.length ? Math.max(1, Math.ceil(terms.length / 2)) : top;
  const hits = scored.filter((x) => x.n >= need).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, 30).sort((a, b) => a.i - b.i);
  const out = [], ctx = { seen: new Set() };
  let last = -2, used = 0;
  for (const h of hits) {
    const from = Math.max(0, h.i - 1), to = Math.min(raw.length - 1, h.i + 1);
    if (from > last + 1 && out.length) out.push('---');
    for (let k = Math.max(from, last + 1); k <= to; k++) {
      if (!plain[k]) continue;
      // The hit keeps its links while it fits; a long line is clipped as text.
      const rich = k === h.i ? renderLine(raw[k], 'all', ctx) : plain[k];
      const l = (k === h.i ? '» ' : '  ') + (rich.length <= 700 ? rich : clip(plain[k], 500));
      out.push(l); used += l.length;
    }
    last = to;
    if (used > maxChars) { out.push('…'); break; }
  }
  const note = top < terms.length ? ` (explicit any:true; no line has every word, showing lines with ${need}+ of ${terms.length})` : '';
  return `${hits.length} matching line${hits.length === 1 ? '' : 's'} for "${query}"${note}:\n${out.join('\n')}`;
}

// ── Budget ──
// One cap per page out of what each would print: short pages keep all of
// theirs, and what they leave goes to the long ones.
export function shareBudget(needs, { each = READ.PAGE_CHARS, total = READ.TOTAL_CHARS } = {}) {
  const want = needs.map((n) => Math.min(Math.max(0, n | 0), each));
  let left = total, open = want.length;
  const caps = new Array(want.length).fill(0);
  for (const i of want.map((_, k) => k).sort((a, b) => want[a] - want[b])) {
    caps[i] = Math.min(want[i], Math.floor(left / open));
    left -= caps[i]; open--;
  }
  return caps;
}
// The caps for one call: max_chars is per page, as it is for a tab.
export function budgetFor(a = {}, count = 1) {
  const asked = +a.max_chars > 0 ? Math.floor(+a.max_chars) : 0;
  const each = asked || READ.PAGE_CHARS;
  const total = count <= 1 ? each : asked ? Math.min(each * count, Math.max(READ.TOTAL_MAX, each)) : READ.TOTAL_CHARS;
  return { each, total };
}

// A page's text from offset, cut at a line end near the cap, with what is left
// and how to get it (content.js text() wording, plus the URL when it matters).
export function slicePage(t, { cap, offset = 0, alone = true } = {}) {
  const total = t.length;
  const start = Math.max(0, Math.floor(+offset || 0));
  if (start >= total && total > 0) return `(offset ${start} is past end of text; total ${total} chars)`;
  let end = Math.min(total, start + Math.max(0, cap));
  if (end < total) { const nl = t.lastIndexOf('\n', end); if (nl > start + cap * 0.7) end = nl; }
  const rem = total - end;
  const meta = start > 0 ? `[chars ${start}–${end} of ${total}]\n` : '';
  const more = rem > 0 ? `\n… (${rem} more chars; pass offset:${end}${alone ? '' : ' with this URL alone'}, query, a selector, or a larger max_chars)` : '';
  return `${meta}${start > 0 ? t.slice(start, end).replace(/^\n+/, '') : t.slice(start, end)}${more}`;
}

// ── Is this what a tab would show? ──
// From numbers extractPage takes off the document (s) and what the server said
// (h): a page that only bots get, a sign-in page, an error page, or a shell
// its scripts would have filled in. Best effort, and worded as such.
const BLOCKED = /\b(captcha|are you a (?:robot|human)|verify(?:ing)? (?:that )?you(?:'| a)re (?:a |not a )?(?:human|robot)|not a robot|unusual traffic|just a moment|checking your browser|attention required|access (?:to this page has been )?denied|pardon our interruption|request (?:was |has been )?blocked|you have been blocked|bot (?:detection|protection)|press (?:&|and) hold|enable javascript and cookies|security check(?:point)?|automated (?:access|queries|requests))\b/i;
export function loginUrl(u) {
  try {
    const x = new URL(u);
    return /^(login|signin|sso|auth|accounts)\./i.test(x.hostname) || /\/(?:log-?in|sign-?in|sso|authwall|uas\/login|users\/sign_in|session\/new|oauth2?\/authorize)(?:[/?#.]|$)/i.test(x.pathname);
  } catch { return false; }
}
export function diagnose(s = {}, h = {}, how = 'Open it in a tab to read it.') {
  const status = +h.status || 0, text = s.textChars || 0;
  const said = `${s.title || ''} ${s.sample || ''}`;
  // 403 or 429 with next to nothing in it is a refusal, not a page.
  const refused = (status === 403 || status === 429) && text < 200;
  if (h.challenge || refused || ((status === 403 || status === 429 || status === 503 || text < 1500) && BLOCKED.test(said)) || (s.captcha > 0 && text < 600)) {
    return { kind: 'blocked', note: `The site answered with a bot check or a block${status >= 400 ? ` (HTTP ${status})` : ''}, which a background read cannot get past. ${how}` };
  }
  if (h.redirected && /^consent\./i.test(hostOf(h.finalUrl)) && hostOf(h.finalUrl) !== hostOf(h.requested)) {
    return { kind: 'blocked', note: `The site sent this read to its consent page (${hostOf(h.finalUrl)}) instead of the content. ${how}` };
  }
  const sentToLogin = h.redirected && loginUrl(h.finalUrl) && !loginUrl(h.requested);
  if (status === 401 || status === 407 || sentToLogin || (s.passwords > 0 && text < 2500)) {
    return { kind: 'login', note: `This is a sign-in page${sentToLogin ? ' the site redirected to' : ''}, not the content: it needs a signed-in session. ${how} If it asks to sign in there too, that is for the user to do.` };
  }
  if (status >= 400) return { kind: 'error', note: `The server answered HTTP ${status}${h.statusText ? ' ' + h.statusText : ''}: what follows is its error page, not the content.` };
  const noscript = /javascript|enable js/i.test(s.noscript || '');
  const shell = text < 250 && s.scripts > 0 && (s.emptyRoot || noscript);
  // Hardly any words in a lot of markup that is mostly script.
  const hollow = text < 600 && s.scripts >= 3 && (s.htmlChars || 0) > 30000 && text < 0.02 * s.htmlChars;
  if (shell || hollow) {
    return { kind: 'shell', note: `This page draws its content with JavaScript, which a background read does not run: only ${text} characters of text came back. ${how}` };
  }
  if (text < 80) return { kind: 'thin', note: `Almost no text came back (${text} characters). If the page shows more than this in a browser, its scripts draw it. ${how}` };
  return { kind: 'ok', note: '' };
}

// A schema.org block's facts worth a line: what a shell of a product, article
// or video page still says about itself.
const LD_KEYS = ['name', 'headline', 'description', 'price', 'lowPrice', 'highPrice', 'priceCurrency', 'availability', 'ratingValue', 'reviewCount', 'brand', 'author', 'datePublished', 'dateModified', 'duration', 'sku'];
export function ldFacts(node, out = [], depth = 0) {
  if (!node || typeof node !== 'object' || depth > 4 || out.length > 40) return out;
  if (Array.isArray(node)) { for (const x of node.slice(0, 20)) ldFacts(x, out, depth + 1); return out; }
  const type = [].concat(node['@type'] || []).join('/');
  for (const k of LD_KEYS) {
    let v = node[k];
    if (Array.isArray(v)) v = v.map((x) => x?.name ?? x).filter((x) => typeof x !== 'object').join(', ');
    else if (v && typeof v === 'object') v = v.name ?? v['@value'] ?? null;
    if (v == null || typeof v === 'object' || !String(v).trim()) continue;
    const line = `${type ? type + ' ' : ''}${k}: ${clip(clean(String(v).replace(/^https?:\/\/schema\.org\//, '')), 300)}`;
    if (!out.includes(line)) out.push(line);
  }
  for (const k of ['@graph', 'offers', 'aggregateRating', 'mainEntity', 'itemListElement', 'item']) ldFacts(node[k], out, depth + 1);
  return out;
}

// ── The result ──

// One page's lines for the model: its head (what was read, and how it went),
// then its text within cap. p is what readOne made of the URL.
export function pageBody(p, a = {}, cap = READ.PAGE_CHARS, alone = true) {
  if (p.error || p.lines == null) return '';
  if (p.fromTab) return p.lines.join('\n').length > cap ? `${p.lines.join('\n').slice(0, cap)}\n… (cut; get_text on the tab itself reads on)` : p.lines.join('\n');
  if (a.query) return grepLines(p.lines, a.query, cap, !!a.any);
  if (!p.lines.length) return p.empty || '(no text)';
  return slicePage(renderLines(p.lines, p.links || 'lone').join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, ''), { cap, offset: a.offset, alone });
}
// A page line must not pass for the start of the next page's section.
const SECTION = /^\[\d+\/\d+\] /gm;
export function formatPage(p, body, i = 0, n = 1) {
  const tag = n > 1 ? `[${i + 1}/${n}] ` : '';
  if (p.error) return `${tag}${p.raw} — not read: ${p.error}`;
  if (p.fromTab) return `${tag}${p.finalUrl} is the open tab, read as it is rendered:\n${body.replace(SECTION, '\\$&')}`;
  const facts = [`HTTP ${p.status}`, p.type || 'no content type'];
  if (p.bytes) facts.push(size(p.bytes));
  if (p.charset && !/^utf-?8$/i.test(p.charset)) facts.push(p.charset);
  if (p.redirected && noHash(p.finalUrl) !== noHash(p.url)) facts.push(`redirected from ${p.url}`);
  if (p.truncated) facts.push(p.truncated === 'time' ? `still loading after ${READ.TIMEOUT_MS / 1000} s, read as far as it got` : `only the first ${size(p.capBytes || READ.MAX_BYTES)} read`);
  if (p.dropped) facts.push('navigation and boilerplate left out (selector:"body" reads all)');
  if (p.linksOut) facts.push(`${p.linksOut} in-text link URL${p.linksOut === 1 ? '' : 's'} left out (a query shows them)`);
  const head = [`${tag}${p.title ? clip(clean(p.title), 200) + ' — ' : ''}${p.finalUrl}`, facts.join(' · ')];
  if (p.note) head.push(p.note);
  return `${head.join('\n')}${body ? `\n\n${body.replace(SECTION, '\\$&')}` : ''}`;
}
export function formatAll(pages, a = {}, over = []) {
  const { each, total } = budgetFor(a, pages.length);
  const alone = pages.length === 1;
  // What each page would print at its own cap decides how the budget is shared.
  const whole = pages.map((p) => pageBody(p, a, each, alone));
  const caps = shareBudget(whole.map((b) => b.length), { each, total });
  const parts = pages.map((p, i) => formatPage(p, caps[i] >= whole[i].length ? whole[i] : pageBody(p, a, caps[i], alone), i, pages.length));
  const fetched = pages.filter((p) => !p.error && !p.fromTab).length;
  const head = fetched ? `Background read of ${pages.length} URL${alone ? '' : 's'} (no tab opened, page scripts not run):` : '';
  const tail = over.length ? `\n\nNot read, over the limit of ${READ.MAX_URLS} URLs per call: ${over.join(', ')}. Send them in another get_text call.` : '';
  return `${head ? head + '\n' : ''}${parts.join('\n\n')}${tail}`;
}

// ── Fetching ──

const stopped = () => new DOMException('Stopped', 'AbortError');

// ── Where a redirect leads ──
// Redirects are taken one hop at a time (redirect:"manual"), so each address is
// checked against the Site rules and given cookies only when its own site may
// have them. A browser hands the panel an opaque redirect with no Location, but
// webRequest shows the panel's own request and its headers (checked in Chrome
// for Testing 147: onHeadersReceived carries the 302 and its Location, with the
// extension as initiator). The listener is on only while a background read runs.
const located = new Map(); // URL without hash → [{ at, to }]
let watching = 0;
const ownOrigin = () => { try { return new URL(chrome.runtime.getURL('')).origin; } catch { return ''; } };
function onHeaders(d) {
  const from = d.initiator || (d.originUrl ? new URL(d.originUrl).origin : '');
  if (!(d.statusCode >= 300 && d.statusCode < 400) || from !== ownOrigin()) return;
  const loc = (d.responseHeaders || []).find((h) => /^location$/i.test(h.name))?.value;
  if (!loc) return;
  let to;
  try { to = new URL(loc, d.url).href; } catch { return; }
  const k = noHash(d.url);
  located.set(k, [...(located.get(k) || []), { at: performance.now(), to }].slice(-4));
  if (located.size > 200) located.delete(located.keys().next().value);
}
function watchRedirects() {
  const ev = globalThis.chrome?.webRequest?.onHeadersReceived;
  if (!ev) return () => {};
  if (!watching++) {
    try { ev.addListener(onHeaders, { urls: ['<all_urls>'], types: ['xmlhttprequest', 'other'] }, ['responseHeaders']); }
    catch { watching--; return () => {}; }
  }
  return () => { if (!--watching) { ev.removeListener(onHeaders); located.clear(); } };
}
// The target of a redirect the browser answered for url since t0, or null.
async function learnRedirect(url, t0, signal) {
  const k = noHash(url), end = performance.now() + READ.REDIRECT_LEARN_MS;
  for (;;) {
    const hit = (located.get(k) || []).find((x) => x.at >= t0 - 5);
    if (hit) { located.set(k, located.get(k).filter((x) => x !== hit)); return hit.to; }
    if (!watching || performance.now() > end || signal?.aborted) return null;
    await new Promise((r) => setTimeout(r, 20));
  }
}

// One GET, as the user's browser would send it (their cookies, redirects
// followed), ended by the run's stop, the time limit or the size cap.
// → { status, type, finalUrl, redirected, kind, bytes, truncated, … } or { error }.
// credentials: 'include' sends the user's cookies (a site they have open);
// 'omit' reads it signed out (tools.js decides, safety.js credentialsFor).
// redirect "manual": a redirect ends the call as { redirect: target } (or
// target null when it can't be learnt), and the caller decides the next hop.
async function fetchOne(url, { signal, fetchFn, wantBody, credentials = 'include', redirect = 'follow' }) {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  if (signal?.aborted) throw stopped();
  signal?.addEventListener('abort', stop, { once: true });
  let late = false;
  const timer = setTimeout(() => { late = true; ctl.abort(); }, READ.TIMEOUT_MS);
  const chunks = [];
  const t0 = performance.now();
  let got = 0, res = null, truncated = null, capBytes = READ.MAX_BYTES, kind = null, office = null;
  try {
    res = await fetchFn(url, {
      method: 'GET', credentials, redirect, referrerPolicy: 'no-referrer', signal: ctl.signal,
      // What a navigation asks for, so a server that negotiates sends the page a tab would get.
      headers: { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
    });
    if (redirect === 'manual' && (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400 && res.headers.get('location')))) {
      const loc = res.headers.get('location');
      let to = null;
      try { to = loc ? new URL(loc, url).href : await learnRedirect(url, t0, signal); } catch {}
      if (signal?.aborted) throw stopped();
      return { redirect: to, status: res.status };
    }
    const type = res.headers.get('content-type') || '';
    // An Office file by its type, or by its name when the type is a generic one.
    office = officeKind({ name: fileNameOf(res.headers.get('content-disposition'), res.url || url), type });
    kind = office ? 'office' : kindOf(type);
    const want = wantBody(kind);
    if (want) {
      capBytes = want;
      const reader = res.body?.getReader?.();
      if (!reader) {
        const all = new Uint8Array(await res.arrayBuffer());
        chunks.push(all.subarray(0, capBytes)); got = Math.min(all.length, capBytes);
        if (all.length > capBytes) truncated = 'size';
      } else {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value?.length) continue;
          // A type that says nothing: the first bytes decide whether to go on.
          if (!got && kind === 'unknown') { kind = sniffKind(value); const w = wantBody(kind); if (!w) break; capBytes = w; }
          const room = capBytes - got;
          if (value.length >= room) { chunks.push(value.subarray(0, room)); got += room; truncated = value.length > room ? 'size' : null; if (truncated) break; continue; }
          chunks.push(value); got += value.length;
        }
        if (truncated) { try { await reader.cancel(); } catch {} }
      }
    }
  } catch (e) {
    if (signal?.aborted) throw stopped();
    // Headers came and the body ran out of time: what arrived is still the page's start.
    if (late && res && got) truncated = 'time';
    else return { error: late ? `no answer within ${READ.TIMEOUT_MS / 1000} s` : `the request failed (${e?.message || e}): the address may be wrong, or the site is down or refuses the connection`, network: !late };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
    ctl.abort(); // whatever is still arriving is not wanted
  }
  const bytes = new Uint8Array(got);
  let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.length; }
  return {
    status: res.status, statusText: res.statusText || '', type: (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(),
    contentType: res.headers.get('content-type') || '', finalUrl: res.url || url, redirected: !!res.redirected,
    challenge: /challenge/i.test(res.headers.get('cf-mitigated') || ''), length: +res.headers.get('content-length') || 0,
    kind, office, bytes, truncated, capBytes,
  };
}

// One URL, fetched and turned into lines. Never throws for the page's own
// trouble (that is the result); only a stopped run ends it.
async function readOne(raw, url, a, o) {
  const p = { raw, url, finalUrl: url };
  let target = url, redirects = 0, ytNote = '';
  const wantBody = (k) => (k === 'binary' ? 0 : k === 'pdf' ? (pdfExtractor ? READ.PDF_MAX_BYTES : 0) : k === 'office' ? (officeExtractor ? READ.PDF_MAX_BYTES : 0) : READ.MAX_BYTES);
  for (let hop = 0; ; hop++) {
    // The user's Site rules: a blocked site is not fetched, and a redirect to one is not read.
    const no = o.allow?.(target);
    if (no) { p.finalUrl = target; p.error = no; return p; }
    // Cookies are decided for each address, the first and every one a redirect leads to.
    let r = await fetchOne(target, { signal: o.signal, fetchFn: o.fetchFn, credentials: o.credentials?.(target) || 'include', redirect: 'manual', wantBody });
    if (r.redirect !== undefined) {
      if (r.redirect && /^https?:/i.test(r.redirect)) {
        if (++redirects > READ.REDIRECT_HOPS) { p.finalUrl = r.redirect; p.error = `it redirected more than ${READ.REDIRECT_HOPS} times`; return p; }
        p.redirected = true;
        target = r.redirect;
        hop--;
        continue;
      }
      // Where it leads could not be learnt (a browser that doesn't show the panel
      // its own redirects): follow it signed out, so no site gets cookies unseen.
      r = await fetchOne(target, { signal: o.signal, fetchFn: o.fetchFn, credentials: 'omit', redirect: 'follow', wantBody });
    }
    if (r.error) {
      p.error = r.network && (await Promise.resolve(o.denied?.(target)).catch(() => false))
        ? 'TuffAgent is not allowed on this site. In Firefox, open about:addons › TuffAgent › Permissions and turn on "Access your data for all websites".'
        : r.error;
      return p;
    }
    const landed = r.finalUrl !== target && o.allow?.(r.finalUrl);
    if (landed) { p.finalUrl = r.finalUrl; p.error = landed; return p; }
    // bytes: what was read, or what the server said the body weighs when it was not.
    Object.assign(p, { status: r.status, statusText: r.statusText, type: r.type, finalUrl: r.finalUrl, redirected: r.redirected || hop > 0 || redirects > 0, bytes: r.bytes.length || r.length, truncated: r.truncated, capBytes: r.capBytes });
    const h = { status: r.status, statusText: r.statusText, requested: url, finalUrl: r.finalUrl, redirected: p.redirected, challenge: r.challenge };
    let kind = r.kind === 'unknown' ? sniffKind(r.bytes) : r.kind;
    if (kind !== 'pdf' && r.bytes.length && ascii(r.bytes, 5) === '%PDF-') kind = 'pdf';
    // A sign-in or error page served in the file's place is read as the page it is.
    if (kind === 'office' && r.bytes.length && !/^(PK|\xD0\xCF)/.test(ascii(r.bytes, 2))) kind = sniffKind(r.bytes);
    p.kind = kind;
    if (kind === 'binary') {
      p.note = `This is not text (${r.type || 'binary data'}${r.length ? ', ' + size(r.length) : ''}), so there is nothing to read. Use download for the file${o.single ? '' : ', or open it in a tab'}.`;
      p.bytes = r.length; return p;
    }
    if (kind === 'office') {
      const what = OFFICE_NAMES[r.office], save = `Use download for the file.`;
      if (!officeExtractor) { p.note = `This is a ${what}. ${save}`; return p; }
      if (r.truncated) { p.note = `This ${what} ${r.truncated === 'time' ? 'did not finish downloading in time' : `is over the ${size(r.capBytes)} that can be read`}. ${save}`; return p; }
      let doc = null;
      try { doc = await officeExtractor(r.bytes, r.office, { signal: o.signal }); }
      catch (e) { if (o.signal?.aborted) throw stopped(); p.note = `This ${what} could not be read: ${e?.message || e}. ${save}`; return p; }
      if (!doc.text.trim()) { p.note = `This ${what} has no text in it. ${save}`; return p; }
      p.title = doc.title || ''; p.lines = doc.text.replace(ANY_MARK, '').split('\n'); p.links = 'none';
      p.note = [r.status >= 400 ? diagnose({ textChars: 1e6 }, h, o.how).note : '', ...(doc.warnings || []).map((w) => `Note: ${w}.`)].filter(Boolean).join(' ');
      return p;
    }
    if (kind === 'pdf') {
      let doc = null;
      if (pdfExtractor && r.bytes.length) { try { doc = await pdfExtractor(r.bytes, { url: r.finalUrl, truncated: !!r.truncated, signal: o.signal }); } catch (e) { if (o.signal?.aborted) throw stopped(); doc = null; } }
      const text = typeof doc === 'string' ? doc : doc?.text;
      if (!text?.trim()) { p.note = pdfExtractor ? `This is a PDF with no text that could be read (scanned or protected). ${o.how}` : `This is a PDF: ${o.how.replace(/^O/, 'o')}`; return p; }
      p.title = (typeof doc === 'object' && doc?.title) || ''; p.lines = String(text).replace(ANY_MARK, '').split('\n'); p.links = 'none';
      if (r.status >= 400) p.note = diagnose({ textChars: 1e6 }, h, o.how).note;
      return p;
    }
    const { text, charset } = decodeBytes(r.bytes, sniffCharset(r.contentType, r.bytes));
    p.charset = charset;
    if (kind === 'html') {
      if (!a.selector && youtubeVideoId(r.finalUrl)) {
        const yt = await fetchYouTubeTranscript(r.finalUrl, { html: text, fetchFn: o.fetchFn, signal: o.signal, credentials: o.credentials?.(r.finalUrl) || 'include' });
        // Without a transcript the page itself is read, with a line that says why.
        if (yt && !yt.hasCaptions) ytNote = yt.captionsListed ? 'This video has captions, but they could not be fetched; the page text follows.' : 'This video has no captions; the page text follows.';
        if (yt?.hasCaptions) {
          p.title = yt.title || '';
          p.lines = yt.lines;
          p.kind = 'youtube';
          p.links = 'none';
          if (r.status >= 400) p.note = diagnose({ textChars: 1e6 }, h, o.how).note;
          return p;
        }
      }
      let page;
      try { page = o.extract(text, { url: r.finalUrl, selector: a.selector, whole: !!a.query }); }
      catch (e) { p.note = e?.badSelector ? `${e.message}.` : `The page could not be parsed (${e?.message || e}). ${o.how}`; return p; }
      // A page that only forwards: read where it sends the reader.
      const fwd = page.stats?.refresh;
      if (fwd && hop < READ.REFRESH_HOPS && (page.stats.textChars || 0) < 500) {
        let next = '';
        try { next = new URL(fwd, r.finalUrl).href; } catch {}
        if (/^https?:/i.test(next) && noHash(next) !== noHash(r.finalUrl)) { target = next; continue; }
      }
      p.title = page.title || '';
      const d = diagnose({ ...page.stats, title: page.title, htmlChars: text.length }, h, o.how);
      if (d.kind !== 'ok') p.kind = d.kind;
      p.note = [ytNote, d.note].filter(Boolean).join(' ');
      if (a.selector && page.missing) { p.lines = []; p.empty = `(no element matches ${a.selector} on this page)`; return p; }
      p.lines = page.lines; p.dropped = !!page.dropped;
      // A shell's few words are still shown, but its metadata says more.
      if ((d.kind === 'shell' || d.kind === 'thin') && page.about) p.lines = [...page.lines, ...page.about];
      if (!a.query) p.linksOut = linksLeftOut(p.lines);
      return p;
    }
    const cleaned = text.replace(ANY_MARK, '');
    const json = kind === 'json' || (kind === 'text' && /^\s*[[{]/.test(cleaned)) ? prettyJson(cleaned) : null;
    if (kind === 'json' && json == null && !r.truncated) p.note = 'This did not parse as JSON; it is shown as sent.';
    p.lines = (json ?? cleaned).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().split('\n');
    p.links = 'none';
    const d = diagnose({ textChars: cleaned.trim().length, sample: cleaned.slice(0, 400) }, h, o.how);
    if (d.kind === 'blocked' || d.kind === 'login' || d.kind === 'error') { p.kind = d.kind; p.note = p.note ? `${d.note} ${p.note}` : d.note; }
    return p;
  }
}

// get_text urls. o: { signal, base (the open page's URL), single, refs(list) →
// hrefs, tab: { url, read() }, denied(url), credentials(url) → 'include' |
// 'omit', allow(url) → null or why it may not be read, fetchFn, extract } —
// the last two are the browser's own unless a test passes others.
export async function readUrls(a = {}, o = {}) {
  const all = wantedUrls(a);
  if (!all.length) throw new Error('get_text urls needs at least one URL.');
  const wanted = all.slice(0, READ.MAX_URLS), over = all.slice(READ.MAX_URLS);
  const opts = {
    ...o, fetchFn: o.fetchFn || ((...x) => fetch(...x)), extract: o.extract || ((html, x) => extractPage(parseHtml(html), x)),
    how: o.single ? 'Open it with navigate to read it.' : 'Open it in a tab (tab_open or navigate) to read it.',
  };
  const t0 = performance.now();
  const found = wanted.map((raw) => resolveUrl(raw, o.base));
  // Link refs are the open page's: it says where they lead.
  const refs = found.filter((f) => f.ref).map((f) => f.ref);
  if (refs.length) {
    let hrefs = null;
    try { hrefs = await o.refs?.(refs); } catch (e) { if (o.signal?.aborted) throw stopped(); }
    found.forEach((f) => {
      if (!f.ref) return;
      const href = hrefs?.[refs.indexOf(f.ref)];
      Object.assign(f, href ? resolveUrl(href, o.base) : { error: 'is not a link on the open page (or the ref is stale): read_page for fresh refs, or pass the URL' });
    });
  }
  // The same page asked for twice (a ref and its URL) is fetched once.
  const jobs = new Map();
  const unwatch = o.fetchFn ? () => {} : watchRedirects();
  const pages = await Promise.all(found.map((f, i) => {
    const raw = wanted[i];
    if (!f.url) return { raw, error: f.error };
    const key = noHash(f.url);
    if (!jobs.has(key)) {
      jobs.set(key, o.tab?.url && noHash(o.tab.url) === key
        // The page the model is on: its tab has it rendered, scripts and all.
        ? Promise.resolve().then(() => o.tab.read()).then((text) => ({ raw, url: f.url, finalUrl: o.tab.url, fromTab: true, lines: String(text ?? 'Page is navigating; try again.').split('\n') }), (e) => { if (o.signal?.aborted) throw stopped(); return { raw, url: f.url, error: String(e?.message || e) }; })
        : readOne(raw, f.url, a, opts));
    }
    return jobs.get(key).then((p) => (p.raw === raw ? p : { ...p, raw }));
  })).finally(unwatch);
  const ok = pages.filter((p) => !p.error && p.lines != null).length;
  const one = pages.length === 1 ? pages[0] : null;
  const engine = one && ok ? searchedOn(one.finalUrl) : null;
  return {
    text: formatAll(pages, a, over),
    label: engine ? `${/^(blocked|login|error|shell|thin)$/.test(one.kind) ? 'Could not search' : 'Searched'} ${engine}` : one ? (ok ? `Read ${hostOf(one.finalUrl)}` : `Could not read ${hostOf(one.finalUrl || one.raw)}`) : `Read ${ok === pages.length ? ok : `${ok} of ${pages.length}`} pages`,
    metrics: { read_urls: pages.length, read_ok: ok, read_ms: Math.round(performance.now() - t0), read_bytes: pages.reduce((n, p) => n + (p.fromTab ? 0 : p.bytes || 0), 0), read_kinds: pages.map((p) => (p.error ? 'error' : p.fromTab ? 'tab' : p.kind || (p.lines ? 'text' : 'none'))).join(',') },
  };
}

// ── The parsed document (needs a DOM) ──

// An inert document: DOMParser runs no script, loads no subresource and has no
// window. It is read and dropped, never adopted into the panel's own document.
export const parseHtml = (html) => new DOMParser().parseFromString(String(html ?? ''), 'text/html');

// Never read: not text, or controls whose text is not the page's.
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'HEAD', 'TITLE', 'LINK', 'META', 'BASE', 'svg', 'SVG', 'CANVAS', 'OBJECT', 'EMBED', 'AUDIO', 'VIDEO', 'MAP',
  'SELECT', 'DATALIST', 'TEXTAREA', 'INPUT', 'PROGRESS', 'METER', 'FRAME', 'FRAMESET']);
// Inline elements (content.js INLINE, plus the old and rare ones a static read meets).
const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'BDO', 'BIG', 'CITE', 'CODE', 'DATA', 'DEL', 'DFN', 'EM', 'FONT', 'I', 'INS', 'KBD', 'LABEL', 'MARK', 'NOBR', 'PICTURE', 'Q', 'RB', 'RUBY',
  'S', 'SAMP', 'SMALL', 'SPAN', 'STRIKE', 'STRONG', 'SUB', 'SUP', 'TIME', 'TT', 'U', 'VAR', 'WBR']);
const BLOCKS = 'div, p, h1, h2, h3, h4, h5, h6, ul, ol, li, table, pre, blockquote, section, article, figure, figcaption, header, footer, dl';
// Page furniture left out of a plain read: 1 always; 2 outside the content
// (article/main); 3 outside the content or a section. Inside, 2 and 3 go only
// when they are mostly links (related stories, tags, a language menu), not a
// note or a byline.
const LANDMARK = { NAV: 1, FOOTER: 2, ASIDE: 2, HEADER: 3 };
const ROLE = { navigation: 1, search: 1, contentinfo: 2, complementary: 2, banner: 3 };
const CONSENT = /cookie|consent|gdpr|onetrust|didomi|cookiebot|usercentrics|truste|cc-window|cc-banner|privacy-banner/i;
const APP_ROOTS = '#root, #app, #__next, #__nuxt, #___gatsby, #svelte, #app-root, #react-root, #main-app, #q-app, [data-reactroot], [ng-app], [ng-version], app-root';
const CAPTCHA = '.g-recaptcha, .h-captcha, .cf-turnstile, #challenge-form, #challenge-running, #cf-wrapper, #px-captcha, iframe[src*="captcha" i], script[src*="challenges.cloudflare.com"], script[src*="captcha-delivery"]';

// What a parsed page can say about being hidden (it has no styles applied):
// the attribute, an inline style, or the utility classes frameworks hide with
// (hidden, hide, d-none, is-hidden, js-hidden…), unless the same element is
// shown again at desktop widths (Tailwind "hidden md:block", Bootstrap "d-none d-md-block").
const HIDES = /(?:^|\s)(?:(?:(?!(?:xs|sm|md|lg|xl)-)[a-z]{1,4}-)?(?:hidden|hide)|d-none|display-none|invisible)(?:\s|$)/;
const SHOWS = /(?:^|\s)(?:(?:sm|md|lg|xl|2xl):|d-(?:sm|md|lg|xl|xxl)-)(?:block|flex|grid|inline|inline-block|inline-flex|table|contents|visible)(?:\s|$)/;
const hiddenEl = (el) => (el.hasAttribute('hidden') && el.getAttribute('hidden') !== 'until-found')
  || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(el.getAttribute('style') || '')
  || (el.hasAttribute('class') && HIDES.test(el.getAttribute('class')) && !SHOWS.test(el.getAttribute('class')))
  // Hidden from assistive tech is decoration or a duplicate, unless it is most
  // of a page (the page behind an open modal).
  || (el.getAttribute('aria-hidden') === 'true' && el.textContent.length < 400)
  || (el.tagName === 'DIALOG' && !el.hasAttribute('open'));

function furniture(el) {
  const k = LANDMARK[el.tagName] || ROLE[el.getAttribute('role')];
  if (k === 1) return true;
  if (k === 2 || k === 3) {
    if (!el.parentElement?.closest(k === 2 ? 'article, main, [role=main]' : 'article, main, [role=main], section')) return true;
    const linked = [...el.querySelectorAll('a[href]')].reduce((n, a) => n + textLen(a), 0);
    return linked > 0 && linked >= 0.5 * textLen(el);
  }
  const idc = `${el.id || ''} ${el.getAttribute('class') || ''}`;
  // A consent banner, not a page that is about cookies.
  return idc.length > 5 && CONSENT.test(idc) && el.tagName !== 'BODY' && el.textContent.length < 3000 && !el.querySelector('main, article, h1');
}

// Text under el, scripts and styles aside (for comparing parts of a page).
function textLen(el) {
  const w = el.ownerDocument.createTreeWalker(el, 4);
  let n = 0;
  for (let t = w.nextNode(); t; t = w.nextNode()) if (!/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(t.parentNode?.nodeName)) n += t.data.trim().length;
  return n;
}

// The page as lines, in reading order, in the conventions of a snapshot
// without refs: "# heading", "- item", "| cell | cell |", ``` code ```, and
// links as OPEN text MID url CLOSE for renderLine to print or not.
//   selector: only that element. whole: no furniture left out (a query
//   searches everything). Otherwise the main content, minus furniture.
// → { title, lines, dropped, missing, about, stats }
export function extractPage(doc, { url = '', selector = '', whole = false } = {}) {
  const strip = (s) => String(s ?? '').replace(ANY_MARK, '');
  let base = url;
  try { const b = doc.querySelector('base[href]')?.getAttribute('href'); if (b) base = new URL(b, url).href; } catch {}
  // Where a link leads, absolute; '' for one that leads nowhere else (an
  // anchor on this page, a script) or is too long to be worth its characters.
  const abs = (href) => {
    const h = String(href ?? '').trim();
    if (!h || h.startsWith('#') || /^(javascript|data|blob|about):/i.test(h)) return '';
    try { const u = new URL(h, base || undefined).href; return u.length > 400 || noHash(u) === noHash(url) ? '' : strip(u).replace(/\s/g, '%20'); } catch { return ''; }
  };
  // Spaces around a link's text stay outside it ("[ Docs ]" would glue to its neighbours).
  const link = (text, href) => { const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text.replace(LINK_MARKS, '')); return `${m[1]}${MARK.OPEN}${m[2]}${MARK.MID}${href}${MARK.CLOSE}${m[3]}`; };

  // out: finished lines. buf: the open block's text. lists/bullet/quote: what
  // the next line is prefixed with.
  let out = [], buf = '', lists = [], bullet = null, quote = 0, drop = () => false, lastTerm = -1;
  const push = (t, lead = '') => {
    let pre = '  '.repeat(Math.max(0, lists.length - 1));
    if (bullet != null) { pre += bullet; bullet = null; } else if (lists.length) pre += '  ';
    out.push('> '.repeat(quote) + pre + lead + t);
  };
  const flush = (lead = '') => {
    const s = buf; buf = '';
    for (const part of s.split('\n')) { const t = part.replace(SPACES, ' ').trim(); if (t) push(t, lead); }
  };
  // A part of the page as one line of its own (a table cell, a heading).
  const inner = (el, sep) => {
    const keep = [out, buf, lists, bullet, quote];
    out = []; buf = ''; lists = []; bullet = null; quote = 0;
    walk(el); flush();
    const got = out.join(sep);
    [out, buf, lists, bullet, quote] = keep;
    return got;
  };
  // Code keeps its line breaks, whichever way the page made them.
  const preText = (el) => {
    let s = '';
    const go = (n) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) s += c.data;
        else if (c.nodeType !== 1) continue;
        else if (c.tagName === 'BR') s += '\n';
        else { go(c); if (/^(DIV|P|LI|TR)$/.test(c.tagName) && !s.endsWith('\n')) s += '\n'; }
      }
    };
    go(el);
    return strip(s).replace(/\r/g, '').replace(/^\n+|\s+$/g, '');
  };
  const table = (tbl) => {
    const rows = [...tbl.rows];
    // A table that lays the page out is read as the blocks in it: nested
    // tables, one cell a row, or cells that hold whole passages.
    const passage = (c) => c.textContent.length > 800 || c.querySelector('h1, h2, h3, h4, h5, h6, pre, blockquote, p:nth-of-type(3)');
    if (tbl.getAttribute('role') === 'presentation' || tbl.querySelector('table') || rows.every((r) => r.cells.length < 2) || rows.some((r) => [...r.cells].some(passage))) { walk(tbl); flush(); return; }
    if (tbl.caption && !hiddenEl(tbl.caption)) { const c = inner(tbl.caption, ' '); if (c) push(c); }
    for (const tr of rows) {
      if (hiddenEl(tr)) continue;
      const cells = [...tr.cells].filter((c) => !hiddenEl(c)).map((c) => inner(c, '; '));
      if (cells.some(Boolean)) push(`| ${cells.join(' | ')} |`);
    }
  };
  // Inline marks (`code`, ~~struck~~) around the text an element left, if any.
  const wrapped = (el, mark) => {
    if (el.querySelector(BLOCKS)) { walk(el); return; }
    const at = buf.length;
    walk(el);
    const got = buf.slice(at);
    if (got.trim()) buf = `${buf.slice(0, at)}${mark}${got}${mark}`;
  };
  function walk(node) {
    for (let n = node.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) { buf += strip(n.data).replace(/\s+/g, ' '); continue; }
      if (n.nodeType !== 1) continue;
      const t = n.tagName;
      // Declarative shadow DOM arrives as a template: its content is the element's.
      if (t === 'TEMPLATE') { if (n.hasAttribute('shadowrootmode') && n.content) walk(n.content); continue; }
      if (SKIP.has(t) || hiddenEl(n) || drop(n)) continue;
      if (t === 'BR') { buf += '\n'; continue; }
      if (t === 'IMG') { const alt = clean(strip(n.getAttribute('alt'))); if (alt.length > 2) buf += MARK.IMG + alt + MARK.GMI; continue; }
      if (t === 'IFRAME') {
        // Not read (another document); named, so the model knows it is there.
        const src = abs(n.getAttribute('src')), tiny = (v) => v != null && +v <= 1;
        if (/^https?:/.test(src) && !tiny(n.getAttribute('width')) && !tiny(n.getAttribute('height'))) { flush(); push(link('frame', src)); }
        continue;
      }
      if (t === 'A' && n.hasAttribute('href')) {
        const href = abs(n.getAttribute('href')), card = !!n.querySelector(BLOCKS);
        if (card) flush();
        const at = buf.length, lines = out.length;
        walk(n);
        if (card) flush();
        if (!href) continue;
        if (out.length === lines) {
          const text = buf.slice(at);
          if (text.trim()) buf = buf.slice(0, at) + link(text.replace(/\n/g, ' '), href);
        } else {
          // A link around whole blocks (a card): its heading, or else its
          // first line, carries the URL.
          const lead = /^((?:> )*\s*(?:(?:-|\d+\.) )?(#{1,6} )?)(.*)$/s;
          let k = lines;
          for (let j = lines; j < out.length; j++) if (lead.exec(out[j])[2]) { k = j; break; }
          const m = lead.exec(out[k]);
          if (m[3].trim() && !hasLink(out[k]) && !out[k].startsWith('```')) out[k] = m[1] + link(m[3], href);
        }
        continue;
      }
      if (INLINE.has(t)) {
        if (t === 'CODE' || t === 'KBD' || t === 'SAMP' || t === 'TT') wrapped(n, '`');
        else if (t === 'S' || t === 'DEL' || t === 'STRIKE') wrapped(n, '~~');
        else if (t === 'SUP') {
          // 10 to the 6th is not 106: a number raised after a word is marked.
          const at = buf.length;
          walk(n);
          const sup = buf.slice(at);
          if (/^[+-]?\d{1,4}$/.test(sup) && /[\w)]$/.test(buf.slice(0, at))) buf = `${buf.slice(0, at)}^${sup}`;
        } else walk(n);
        continue;
      }
      flush();
      if (/^H[1-6]$/.test(t) || n.getAttribute('role') === 'heading') {
        const level = /^H[1-6]$/.test(t) ? +t[1] : Math.min(6, Math.max(1, +n.getAttribute('aria-level') || 2));
        const text = inner(n, ' ');
        if (text) push(text, '#'.repeat(level) + ' ');
      } else if (t === 'UL' || t === 'OL' || t === 'MENU') {
        lists.push({ ordered: t === 'OL', n: +n.getAttribute('start') || 1 });
        walk(n); flush();
        lists.pop(); bullet = null;
      } else if (t === 'LI') {
        const l = lists.at(-1);
        bullet = l?.ordered ? `${l.n++}. ` : '- ';
        walk(n); flush();
        bullet = null;
      } else if (t === 'PRE') {
        const code = preText(n);
        if (code.trim()) {
          const lang = /\blang(?:uage)?-([\w+#-]+)/.exec(`${n.getAttribute('class') || ''} ${n.querySelector('code')?.getAttribute('class') || ''}`)?.[1] || '';
          bullet = null;
          // One entry, so its lines stay together and as they are.
          out.push(`\`\`\`${lang}\n${code}\n\`\`\``);
        }
      } else if (t === 'TABLE') table(n);
      else if (t === 'BLOCKQUOTE') { quote++; walk(n); flush(); quote--; } else if (t === 'DT') { walk(n); flush(); lastTerm = out.length - 1; } else if (t === 'DD') {
        const at = out.length;
        walk(n); flush();
        // A term and its one-line value read as "term: value".
        if (out.length === at + 1 && lastTerm === at - 1 && at > 0 && out[at - 1].length + out[at].length < 300) {
          const v = out.pop();
          out[at - 1] = `${out[at - 1].replace(/\s*:\s*$/, '')}: ${v.trim()}`;
        }
      } else if (t !== 'HR') { walk(n); flush(); }
    }
  }
  const read = (root, furnitureOut) => {
    out = []; buf = ''; lists = []; bullet = null; quote = 0; lastTerm = -1;
    drop = furnitureOut ? furniture : () => false;
    walk(root); flush();
    // A picture's alt text twice running (a gallery's thumbnails) is said once.
    return out.filter((l, i) => l !== out[i - 1] || !l.includes(MARK.IMG));
  };
  const chars = (lines) => lines.reduce((n, l) => n + renderLine(l, 'none').length, 0);

  const body = doc.body || doc.documentElement;
  const title = clean(strip(doc.title || doc.querySelector('meta[property="og:title"]')?.getAttribute('content') || doc.querySelector('h1')?.textContent || ''));
  const full = body ? read(body, false) : [];
  const fullChars = chars(full);
  const q = (s) => { try { return doc.querySelectorAll(s); } catch { return []; } };
  // A noscript refresh is for browsers without scripts, and leads to the "turn JavaScript on" page.
  const refresh = [...q('meta[http-equiv="refresh" i]')].filter((m) => !m.closest('noscript')).map((m) => /url\s*=\s*["']?([^"']+)/i.exec(m.getAttribute('content') || '')?.[1]).find(Boolean) || '';
  const stats = {
    textChars: fullChars,
    sample: clip(clean(full.slice(0, 12).map((l) => renderLine(l, 'none')).join(' ')), 400),
    scripts: q('script').length,
    noscript: clip(clean([...q('noscript')].map((n) => n.textContent).join(' ')), 300),
    emptyRoot: [...q(APP_ROOTS)].some((el) => textLen(el) < 40),
    passwords: q('input[type=password]').length,
    captcha: q(CAPTCHA).length,
    links: q('a[href]').length,
    refresh: strip(refresh).trim(),
  };
  // What the page says about itself in its metadata, for when it shows nothing.
  const facts = [];
  const desc = clean(strip(doc.querySelector('meta[name="description" i]')?.getAttribute('content') || doc.querySelector('meta[property="og:description"]')?.getAttribute('content') || ''));
  if (desc) facts.push(`description: ${clip(desc, 500)}`);
  for (const s of q('script[type="application/ld+json"]')) { try { ldFacts(JSON.parse(s.textContent), facts); } catch {} }
  const about = facts.length ? ['', 'From the page\'s metadata (what it tells search engines, not the rendered page):', ...facts.slice(0, 30).map(strip)] : null;

  if (selector) {
    let el = null;
    try { el = doc.querySelector(selector); } catch { throw Object.assign(new Error(`"${selector}" is not a valid selector`), { badSelector: true }); }
    return { title, lines: el ? read(el, false) : [], missing: !el, dropped: false, about, stats };
  }
  if (whole || !body) return { title, lines: full, dropped: false, about, stats };
  // The main content: the page's <main>, or its one article, when most of what
  // the page says is in there; else the body. Furniture is left out of either.
  let lines = read(body, true);
  const kept = chars(lines);
  const mains = [...q('main, [role=main]')].filter((el) => !hiddenEl(el)).sort((a, b) => textLen(b) - textLen(a));
  let main = mains[0] && textLen(mains[0]) >= Math.max(200, 0.3 * kept) ? mains[0] : null;
  // One article that holds most of it (a story among related links, a README
  // among a repository's furniture) is the content.
  const arts = [...(main || body).querySelectorAll('article')].filter((el) => !el.parentElement?.closest('article') && !hiddenEl(el)).sort((a, b) => textLen(b) - textLen(a));
  if (arts[0] && textLen(arts[0]) >= Math.max(200, 0.6 * (main ? textLen(main) : kept)) && (!arts[1] || textLen(arts[1]) < 0.2 * textLen(arts[0]))) main = arts[0];
  if (main) { const inMain = read(main, true); if (chars(inMain) >= 200) lines = inMain; }
  // Nothing left (a page that is all navigation): the furniture is the page.
  if (chars(lines) < 200 && fullChars >= 400) return { title, lines: full, dropped: false, about, stats };
  return { title, lines, dropped: fullChars - chars(lines) > 300, about, stats };
}
