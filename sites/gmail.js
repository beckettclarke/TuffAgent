// Gmail site pack (trusted CDP input in Chrome, the page script's in Firefox).
// Gmail uses obfuscated class names, collapsed message threads and layered
// compose popups. This pack extracts clean thread lists and full expanded
// conversations, jumps directly to searches/folders/labels, opens threads in
// one call, and composes drafts (or asks before sending/deleting).

import { control, pageFind, escapeRe } from './controls.js';

const GMAIL_RE = /^https:\/\/mail\.google\.com\/mail\/(?:u\/\d+\/)?/i;

export function parseGmailUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return { kind: 'other', account: '0', folder: '', threadId: '' }; }
  if (u.hostname.toLowerCase() !== 'mail.google.com') return { kind: 'other', account: '0', folder: '', threadId: '' };
  const accM = /\/mail\/u\/(\d+)\//.exec(u.pathname);
  const account = accM ? accM[1] : '0';
  const hash = (u.hash || '').replace(/^#/, '');
  const parts = hash.split('/').filter(Boolean);
  if (!parts.length) return { kind: 'list', account, folder: 'inbox', query: '', label: '', threadId: '' };
  const head = parts[0].toLowerCase();
  if (head === 'search') {
    const query = decodeURIComponent((parts[1] || '').replace(/\+/g, ' '));
    const threadId = parts[2] || '';
    return { kind: threadId ? 'thread' : 'list', account, folder: 'search', query, label: '', threadId };
  }
  if (head === 'label') {
    const label = decodeURIComponent((parts[1] || '').replace(/\+/g, ' '));
    const threadId = parts[2] || '';
    return { kind: threadId ? 'thread' : 'list', account, folder: 'label', query: '', label, threadId };
  }
  const threadId = parts[1] || '';
  return { kind: threadId ? 'thread' : 'list', account, folder: head, query: '', label: '', threadId };
}

export function buildGmailUrl(baseUrl, { folder = '', label = '', query = '' } = {}) {
  const parsed = parseGmailUrl(baseUrl);
  const prefix = `https://mail.google.com/mail/u/${parsed.account}/`;
  if (query && String(query).trim()) {
    return `${prefix}#search/${encodeURIComponent(String(query).trim())}`;
  }
  if (label && String(label).trim()) {
    return `${prefix}#label/${encodeURIComponent(String(label).trim())}`;
  }
  const f = String(folder || 'inbox').trim().toLowerCase();
  const map = { inbox: 'inbox', sent: 'sent', drafts: 'drafts', starred: 'starred', snoozed: 'snoozed', all: 'all', spam: 'spam', trash: 'trash', important: 'imp' };
  return `${prefix}#${map[f] || 'inbox'}`;
}

const clip = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

export function formatGmailList(data, { query = '', maxChars = 14000 } = {}) {
  const rows = Array.isArray(data?.rows) ? data.rows : [];
  const head = [
    `Gmail — ${data?.view || 'Inbox'} (${rows.length} thread${rows.length === 1 ? '' : 's'} shown)`,
    data?.drafts?.length ? `Open compose draft${data.drafts.length === 1 ? '' : 's'}: ${data.drafts.map((d) => `"${clip(d.subject || '(no subject)', 40)}" → ${d.to || '(no recipient)'}`).join('; ')}` : '',
  ].filter(Boolean).join('\n');

  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const lines = [head, ''];
  let chars = head.length + 2;
  let shown = 0, matched = 0, cut = false;
  for (const r of rows) {
    const flags = [r.unread ? 'UNREAD' : '', r.starred ? '★' : '', r.hasAttachment ? '📎' : ''].filter(Boolean).join(' ');
    const line = `${r.index}. ${flags ? `[${flags}] ` : ''}${r.sender || '(unknown)'} — ${r.subject || '(no subject)'}${r.snippet ? ` — ${clip(r.snippet, 120)}` : ''}${r.date ? ` (${r.date})` : ''}`;
    if (terms.length) {
      if (!terms.every((t) => line.toLowerCase().includes(t))) continue;
      matched++;
    }
    if (chars + line.length + 1 > maxChars && shown > 0) { cut = true; break; }
    lines.push(line);
    chars += line.length + 1;
    shown++;
  }
  if (!rows.length) lines.push('(no threads visible in this view)');
  else if (terms.length && !matched) lines.push(`(no visible threads matched "${query}")`);
  if (cut) lines.push(`… (${(terms.length ? matched : rows.length) - shown} more threads cut at ${maxChars} chars)`);
  return lines.join('\n');
}

export function formatGmailThread(data, { query = '', offset = 0, maxChars = 14000 } = {}) {
  const msgs = Array.isArray(data?.messages) ? data.messages : [];
  const lines = [
    `Subject: ${data?.subject || '(no subject)'}`,
    data?.labels?.length ? `Labels: ${data.labels.join(', ')}` : '',
    `Messages: ${msgs.length}${data?.collapsedCount ? ` (${data.collapsedCount} still collapsed)` : ''}`,
    '',
  ].filter((l, i) => i >= 3 || l !== '');

  msgs.forEach((m, i) => {
    lines.push(`--- [${i + 1}] From: ${m.from || '(unknown)'}${m.to ? ` | To: ${m.to}` : ''}${m.date ? ` | ${m.date}` : ''} ---`);
    if (m.attachments?.length) lines.push(`Attachments: ${m.attachments.map((f) => (f.url ? `${f.name} <${f.url}>` : f.name || f)).join(', ')}`);
    lines.push(m.body || '(collapsed or empty message)');
    lines.push('');
  });
  if (data?.drafts?.length) {
    lines.push('--- Open compose/reply draft ---');
    for (const d of data.drafts) {
      lines.push(`To: ${d.to || '(empty)'} | Subject: ${d.subject || '(empty)'}`);
      if (d.body) lines.push(clip(d.body, 500));
    }
  }
  let full = lines.join('\n').trimEnd();
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) {
    const hits = full.split('\n').filter((l) => terms.every((t) => l.toLowerCase().includes(t)));
    if (!hits.length) return `(no lines matched "${query}" in thread "${data?.subject || ''}")`;
    full = hits.join('\n');
  }
  const start = Math.max(0, Math.floor(+offset || 0));
  const slice = full.slice(start, start + maxChars);
  const more = full.length - (start + slice.length);
  return more > 0 ? `${slice}\n… (${more} more chars; pass offset:${start + slice.length} or query)` : slice;
}

// ── Page-side DOM helpers (run inside the Gmail tab via api.page) ──

function pageGmailRead() {
  const txt = (el) => (el?.innerText || el?.textContent || '').replace(/\r\n?/g, '\n').trim();
  const visible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== 'hidden';
  };
  const drafts = [...document.querySelectorAll('div[role="dialog"], .M9')].map((dlg) => {
    const bodyEl = dlg.querySelector('div[role="textbox"][aria-label*="Message Body" i], div.Am.Al.editable');
    if (!bodyEl || !visible(bodyEl)) return null;
    const toVals = [...dlg.querySelectorAll('[data-hovercard-id], span[email]')].map((x) => x.getAttribute('email') || x.getAttribute('data-hovercard-id') || txt(x)).filter(Boolean);
    const subj = dlg.querySelector('input[name="subjectbox"]')?.value || '';
    return { to: [...new Set(toVals)].join(', '), subject: subj, body: txt(bodyEl) };
  }).filter(Boolean);

  const subjectEl = document.querySelector('h2.hP');
  const inThread = !!(subjectEl && visible(subjectEl));
  if (inThread) {
    const labels = [...document.querySelectorAll('.hN')].filter(visible).map(txt).filter(Boolean);
    const expandBtn = document.querySelector('button[aria-label*="Expand all" i], .adx');
    const collapsed = [...document.querySelectorAll('.kv, .kQ')].filter(visible);
    const msgNodes = [...document.querySelectorAll('.adn, .h7, .gs')].filter((el) => visible(el) && el.querySelector('.a3s, .gD'));
    const seenBody = new Set();
    const messages = [];
    for (const n of msgNodes) {
      const bodyEl = n.querySelector('.a3s.aiL, .a3s');
      if (bodyEl && seenBody.has(bodyEl)) continue;
      if (bodyEl) seenBody.add(bodyEl);
      const fromEl = n.querySelector('.gD');
      const fromName = txt(fromEl);
      const fromEmail = fromEl?.getAttribute('email') || '';
      const from = fromEmail && fromName && fromName !== fromEmail ? `${fromName} <${fromEmail}>` : (fromEmail || fromName);
      const toEls = [...n.querySelectorAll('.g2')];
      const to = [...new Set(toEls.map((x) => x.getAttribute('email') || txt(x)).filter(Boolean))].join(', ');
      const date = n.querySelector('.g3')?.getAttribute('title') || txt(n.querySelector('.g3'));
      // download_url reads "type:name:address".
      const files = [...n.querySelectorAll('[download_url]')].map((el) => /^[^:]*:(.+?):(https:\/\/.+)$/.exec(el.getAttribute('download_url') || '')).filter(Boolean).map((m) => {
        let name = m[1];
        try { name = decodeURIComponent(name); } catch {}
        return { name, url: m[2] };
      });
      const named = [...new Set([...n.querySelectorAll('.aZo .aV3, .aQH span.aV3, [download_url]')].map(txt).filter(Boolean))];
      const attachments = files.length ? files.filter((f, i) => files.findIndex((g) => g.url === f.url) === i) : named;
      messages.push({ from, to, date, attachments, body: txt(bodyEl) });
    }
    return {
      kind: 'thread',
      subject: txt(subjectEl),
      labels,
      collapsedCount: collapsed.length,
      hasExpandAll: !!(expandBtn && visible(expandBtn)),
      messages,
      drafts,
    };
  }

  const rowEls = [...document.querySelectorAll('div[role="main"] tr.zA, tr.zA')].filter(visible);
  const rows = rowEls.slice(0, 50).map((tr, i) => {
    const r = tr.getBoundingClientRect();
    const senderEl = tr.querySelector('.yX .yW span[email], .yX .yW');
    const sender = txt(senderEl) || senderEl?.getAttribute('email') || '';
    const subject = txt(tr.querySelector('.bog, .y6 span:first-child'));
    const snippet = txt(tr.querySelector('.y2')).replace(/^\s*[-–—]\s*/, '');
    const date = tr.querySelector('.xW span')?.getAttribute('title') || txt(tr.querySelector('.xW'));
    const unread = tr.classList.contains('zE');
    const starred = !!tr.querySelector('.T-KT-Jp, [aria-label="Starred"]');
    const hasAttachment = !!tr.querySelector('.yf img, [aria-label*="Attachment" i]');
    return {
      index: i + 1,
      sender,
      subject,
      snippet,
      date,
      unread,
      starred,
      hasAttachment,
      x: Math.round(r.left + Math.min(r.width * 0.45, 280)),
      y: Math.round(r.top + r.height / 2),
    };
  });
  return {
    kind: 'list',
    view: document.title.replace(/\s*-\s*[^-]+@[^-]+\s*-\s*Gmail$/i, '').replace(/\s*-\s*Gmail$/i, '').trim() || 'Inbox',
    rows,
    drafts,
  };
}

function pageGmailExpandThread() {
  // Off the screen or under something else: bring it into view, or the press lands elsewhere.
  const show = (el) => {
    const r = el.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!at || !(el.contains(at) || at.contains(el))) el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  };
  const btn = document.querySelector('button[aria-label*="Expand all" i]');
  if (btn && btn.getBoundingClientRect().width > 2) {
    show(btn);
    const r = btn.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), kind: 'expand_all' };
  }
  const collapsed = [...document.querySelectorAll('.kv, .kQ')].filter((el) => el.getBoundingClientRect().width > 2);
  if (collapsed.length) {
    show(collapsed[0]);
    const r = collapsed[0].getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), kind: 'one', remaining: collapsed.length };
  }
  return null;
}

// The labels on the open thread, or on one row of the list (null: no such row).
function pageGmailLabels(index) {
  const txt = (el) => (el?.innerText || el?.textContent || '').trim();
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2; };
  let from = [...document.querySelectorAll('.hN')].filter(visible);
  if (index != null) {
    const tr = [...document.querySelectorAll('div[role="main"] tr.zA, tr.zA')].filter(visible)[index - 1];
    if (!tr) return null;
    from = [...tr.querySelectorAll('.at[title], .ar .av')];
  }
  return [...new Set(from.map((el) => el.getAttribute('title') || txt(el)).filter(Boolean))];
}

// Where to press a row of the list now: the read's own places are as old as the read.
function pageGmailRowPoint(index) {
  // Off the screen or under something else: bring it into view, or the press lands elsewhere.
  const show = (el) => {
    const r = el.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!at || !(el.contains(at) || at.contains(el))) el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  };
  const tr = [...document.querySelectorAll('div[role="main"] tr.zA, tr.zA')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== 'hidden';
  })[index - 1];
  if (!tr) return null;
  show(tr);
  const r = tr.getBoundingClientRect();
  return { x: Math.round(r.left + Math.min(r.width * 0.45, 280)), y: Math.round(r.top + r.height / 2) };
}

function pageGmailComposeTrigger(mode) {
  // Off the screen or under something else: bring it into view, or the press lands elsewhere.
  const show = (el) => {
    const r = el.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!at || !(el.contains(at) || at.contains(el))) el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  };
  const visible = (el) => el && el.getBoundingClientRect().width > 2 && el.getBoundingClientRect().height > 2;
  const center = (el) => { show(el); const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; };
  if (mode === 'new') {
    const btn = [...document.querySelectorAll('div[role="button"], button')].find((b) => visible(b) && /^compose$/i.test((b.textContent || '').trim()));
    return btn ? center(btn) : null;
  }
  const want = mode === 'reply_all' ? /^reply all$/i : mode === 'forward' ? /^forward$/i : /^reply$/i;
  const btn = [...document.querySelectorAll('span[role="link"], div[role="button"], button')].find((b) => visible(b) && want.test((b.getAttribute('aria-label') || b.textContent || '').trim()));
  return btn ? center(btn) : null;
}

// reveal: the control about to be pressed, brought into view before any place is read.
function pageGmailComposeControls(reveal = 'body') {
  // Off the screen or under something else: bring it into view, or the press lands elsewhere.
  const show = (el) => {
    const r = el.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!at || !(el.contains(at) || at.contains(el))) el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  };
  const visible = (el) => el && el.getBoundingClientRect().width > 2 && el.getBoundingClientRect().height > 2;
  const center = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + Math.min(r.width / 2, 120)), y: Math.round(r.top + Math.min(r.height / 2, 30)) }; };
  const bodies = [...document.querySelectorAll('div[role="textbox"][aria-label*="Message Body" i], div.Am.Al.editable')].filter(visible);
  // The draft being worked on, else one that has just opened, else the last.
  const mark = (el) => el.getAttribute('data-tuff-draft');
  const bodyEl = bodies.find((el) => mark(el) === 'current') || bodies.filter((el) => !mark(el)).at(-1) || bodies.at(-1);
  if (!bodyEl) return null;
  const dlg = bodyEl.closest('div[role="dialog"], .M9, .AD') || document;
  const toEl = dlg.querySelector('input[aria-label*="To recipients" i], input[peoplekit-id], textarea[name="to"], input[aria-label="To" i]');
  const ccEl = dlg.querySelector('input[aria-label*="Cc recipients" i]:not([aria-label*="Bcc" i]), textarea[name="cc"], input[aria-label="Cc" i]');
  const bccEl = dlg.querySelector('input[aria-label*="Bcc recipients" i], textarea[name="bcc"], input[aria-label="Bcc" i]');
  const ccToggle = [...dlg.querySelectorAll('span[role="link"], button')].find((x) => visible(x) && /^cc$/i.test((x.textContent || '').trim()));
  const bccToggle = [...dlg.querySelectorAll('span[role="link"], button')].find((x) => visible(x) && /^bcc$/i.test((x.textContent || '').trim()));
  const subjEl = dlg.querySelector('input[name="subjectbox"]');
  const sendBtn = [...dlg.querySelectorAll('div[role="button"], button')].find((b) => visible(b) && /^send\b/i.test((b.getAttribute('aria-label') || b.textContent || '').trim()));
  // With the caret elsewhere Gmail folds the address fields into one line, which opens when pressed.
  const area = [...dlg.querySelectorAll('.aoD.hl, .aoD')].find(visible);
  const aim = { to: toEl, cc: ccEl, bcc: bccEl, ccToggle, bccToggle, subject: subjEl, send: sendBtn, body: bodyEl }[reveal];
  if (aim === bodyEl && bodyEl.getBoundingClientRect().height > innerHeight * 0.8) bodyEl.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
  else show(aim && visible(aim) ? aim : bodyEl);
  const files = [...new Set([...dlg.querySelectorAll('[aria-label^="Attachment:" i], .dL')].filter(visible).map((el) => (el.querySelector('.vI')?.textContent || (el.getAttribute('aria-label') || '').replace(/^attachment:\s*/i, '').replace(/\.\s*press .*$/i, '')).trim()).filter(Boolean))];
  const fileInput = bodies.length && dlg !== document ? dlg.querySelector('input[type="file"]') : null;
  for (const el of document.querySelectorAll('[data-tuff-attach]')) el.removeAttribute('data-tuff-attach');
  fileInput?.setAttribute('data-tuff-attach', '');
  const toChips = [...dlg.querySelectorAll('[data-hovercard-id], span[email]')].map((x) => x.getAttribute('email') || x.getAttribute('data-hovercard-id') || '').filter(Boolean);
  return {
    to: toEl && visible(toEl) ? { ...center(toEl), value: toEl.value || '' } : null,
    cc: ccEl && visible(ccEl) ? center(ccEl) : null,
    bcc: bccEl && visible(bccEl) ? center(bccEl) : null,
    recipientsArea: area ? center(area) : null,
    ccToggle: ccToggle ? center(ccToggle) : null,
    bccToggle: bccToggle ? center(bccToggle) : null,
    subject: subjEl && visible(subjEl) ? { ...center(subjEl), value: subjEl.value || '' } : null,
    body: { ...center(bodyEl), text: (bodyEl.innerText || bodyEl.textContent || '').trim() },
    send: sendBtn ? center(sendBtn) : null,
    recipients: [...new Set(toChips)],
    draft: mark(bodyEl) || '',
    files,
    fileInput: !!fileInput,
    uploading: [...dlg.querySelectorAll('[role="progressbar"]')].some(visible),
  };
}

// 'old' sets every open draft aside, so the next one to open can be told apart;
// 'current' takes the one the controls above point at.
function pageGmailMarkDraft(as) {
  const bodies = [...document.querySelectorAll('div[role="textbox"][aria-label*="Message Body" i], div.Am.Al.editable')].filter((el) => el.getBoundingClientRect().width > 2 && el.getBoundingClientRect().height > 2);
  const mark = (el) => el.getAttribute('data-tuff-draft');
  if (as === 'old') { for (const el of bodies) el.setAttribute('data-tuff-draft', 'old'); return true; }
  const el = bodies.find((b) => mark(b) === 'current') || bodies.filter((b) => !mark(b)).at(-1) || bodies.at(-1);
  el?.setAttribute('data-tuff-draft', 'current');
  return !!el;
}

function pageGmailActionButton(action) {
  const patterns = {
    archive: /^archive$/i,
    delete: /^delete$/i,
    mark_read: /^mark as read$/i,
    mark_unread: /^mark as unread$/i,
    star: /^(?:add star|not starred)$/i,
    unstar: /^(?:remove star|starred)$/i,
  };
  // Off the screen or under something else: bring it into view, or the press lands elsewhere.
  const show = (el) => {
    const r = el.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!at || !(el.contains(at) || at.contains(el))) el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  };
  const re = patterns[action];
  if (!re) return null;
  const btns = [...document.querySelectorAll('div[role="button"], button, span[role="button"]')];
  const hit = btns.find((b) => {
    const r = b.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const lbl = (b.getAttribute('aria-label') || b.getAttribute('data-tooltip') || b.textContent || '').trim();
    return re.test(lbl);
  });
  if (!hit) return null;
  show(hit);
  const r = hit.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), label: (hit.getAttribute('aria-label') || hit.getAttribute('data-tooltip') || '').trim() };
}

function pageGmailRowCheckbox(index) {
  const rows = [...document.querySelectorAll('div[role="main"] tr.zA, tr.zA')].filter((tr) => tr.getBoundingClientRect().width > 2);
  const tr = rows[index - 1];
  if (!tr) return null;
  const cb = tr.querySelector('div[role="checkbox"]');
  if (!cb) return null;
  // Off the screen or under something else: bring it into view, or the press lands elsewhere.
  const show = (el) => {
    const r = el.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!at || !(el.contains(at) || at.contains(el))) el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  };
  show(cb);
  const r = cb.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), checked: cb.getAttribute('aria-checked') === 'true' };
}

// The star of one row of the list, or null when there is no such row.
function pageGmailRowStar(index) {
  // Off the screen or under something else: bring it into view, or the press lands elsewhere.
  const show = (el) => {
    const r = el.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!at || !(el.contains(at) || at.contains(el))) el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  };
  const tr = [...document.querySelectorAll('div[role="main"] tr.zA, tr.zA')].filter((el) => el.getBoundingClientRect().width > 2 && el.getBoundingClientRect().height > 2)[index - 1];
  const el = tr?.querySelector('.T-KT, [role="button"][aria-label*="star" i]');
  if (!el) return null;
  show(el);
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), starred: el.classList.contains('T-KT-Jp') || /^starred$/i.test(el.getAttribute('aria-label') || '') };
}

// ── Pack orchestration ──

// Ticks or clears one label in the toolbar's Labels menu, then reads the labels back.
async function setLabel(api, id, { label, on, index }) {
  const read = () => api.page(id, pageGmailLabels, [index ?? null]);
  const where = index != null ? `thread #${index}` : 'the open thread';
  const same = (l) => l.toLowerCase() === label.toLowerCase();
  const btn = await control(api, id, { name: '^labels$' });
  if (!btn) throw new Error('Could not find the "Labels" button in the Gmail toolbar. Nothing was changed.');
  await api.click(id, btn.x, btn.y);
  const menu = { roles: ['menuitemcheckbox', 'option', 'checkbox'], scope: '[role=menu]' };
  const box = await control(api, id, { roles: ['textbox', 'combobox', 'searchbox'], scope: '[role=menu]' });
  const shut = async (msg) => { await api.keys(id, 'Escape'); throw new Error(`${msg} Nothing was changed.`); };
  if (!box) await shut('The Labels menu did not open.');
  await api.click(id, box.x, box.y);
  // A label inside another ("Work/Bills") is listed by its last part.
  const leaf = label.split('/').at(-1).trim();
  await api.insertText(id, leaf);
  await api.sleep(300);
  const item = { ...menu, name: `^(?:.*/)?\\s*${escapeRe(leaf)}$` };
  await control(api, id, item, 1500);
  const hits = await api.page(id, pageFind, [{ ...item, limit: 5 }]) || [];
  const hit = hits.find((h) => same(h.name)) || (hits.length === 1 ? hits[0] : null);
  if (!hit) await shut(hits.length ? `Several labels are called "${leaf}".` : `There is no label "${label}" in Gmail's list.`);
  if (hit.on === on) {
    await api.keys(id, 'Escape');
    return { text: `"${label}" was already ${on ? 'on' : 'off'} ${where}.`, label: 'Label already set' };
  }
  await api.click(id, hit.x, hit.y);
  await api.sleep(200);
  const apply = await control(api, id, { name: '^apply$', roles: ['menuitem', 'button'], scope: '[role=menu]' }, 1000);
  if (apply) await api.click(id, apply.x, apply.y);
  let now = [];
  for (let i = 0; i < 8; i++) {
    await api.sleep(300);
    now = await read() || [];
    if (now.some((l) => same(l) || same(`${label.split('/').slice(0, -1).join('/')}/${l}`)) === on) {
      return { text: `${on ? 'Added' : 'Removed'} the label "${label}" ${on ? 'to' : 'from'} ${where}.${now.length ? ` Labels shown now: ${now.join(', ')}.` : ''}`, label: `${on ? 'Labelled' : 'Unlabelled'} “${api.clip(label, 24)}”` };
    }
  }
  return { text: `Chose "${label}" in the Labels menu${apply ? ' and pressed Apply' : ''}, but ${where} ${on ? 'does not show it' : 'still shows it'} (Gmail can hide a label from the list): check with gmail_search(label:"${label}").`, label: `Label “${api.clip(label, 24)}”: check it` };
}

async function expandIfRequested(api, id, expand) {
  if (!expand) return;
  for (let i = 0; i < 6; i++) {
    const hit = await api.page(id, pageGmailExpandThread);
    if (!hit) break;
    await api.click(id, hit.x, hit.y);
    await api.sleep(250);
    if (hit.kind === 'expand_all') break;
  }
}

async function enterAddresses(api, id, pt, raw) {
  const list = String(raw || '').split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  if (!list.length) return;
  await api.click(id, pt.x, pt.y);
  await api.sleep(80);
  for (const addr of list) {
    await api.insertText(id, addr);
    await api.keys(id, 'Enter');
    await api.sleep(60);
  }
}

async function fillAddresses(api, id, key, raw) {
  if (!String(raw || '').trim()) return;
  const read = () => api.page(id, pageGmailComposeControls, [key]);
  let ctl = await read();
  for (const way of ['recipientsArea', `${key}Toggle`]) {
    if (ctl?.[key] || !ctl?.[way]) continue;
    await api.click(id, ctl[way].x, ctl[way].y);
    await api.sleep(150);
    ctl = await read();
  }
  if (!ctl?.[key]) throw new Error(`Could not open the ${key[0].toUpperCase()}${key.slice(1)} field, so ${raw} was not added. The draft is open and was not sent.`);
  await enterAddresses(api, id, ctl[key], raw);
}

// Puts files in the open draft, each named the way the upload tool names them, and waits
// until Gmail lists every one and has finished uploading it.
async function attachFiles(api, id, list) {
  for (const f of list) {
    const src = Object.fromEntries(['content', 'download_id', 'filename', 'output_file', 'user_file'].filter((k) => f?.[k] != null).map((k) => [k, f[k]]));
    const before = (await api.page(id, pageGmailComposeControls))?.files?.length || 0;
    const ctl = await api.page(id, pageGmailComposeControls);
    await api.exec('upload', { ...src, selector: ctl?.fileInput ? '[data-tuff-attach]' : '[data-tuff-draft="current"]', tab_id: id });
    let now = null;
    for (let i = 0; i < 80; i++) {
      now = await api.page(id, pageGmailComposeControls);
      if ((now?.files?.length || 0) > before && !now.uploading) break;
      await api.sleep(500);
    }
    const what = src.filename || src.output_file || src.user_file || `download ${src.download_id}`;
    if ((now?.files?.length || 0) <= before) throw new Error(`Gmail does not list "${what}" in the draft, so it was most likely not attached. The draft is open and was not sent.`);
    if (now.uploading) throw new Error(`"${what}" is still uploading after 40 seconds. The draft is open and was not sent: wait, then call gmail_compose with send:true.`);
  }
}

async function run(name, a, api) {
  const id = await api.resolveTab(a);
  const tab = await chrome.tabs.get(id);
  if (!GMAIL_RE.test(tab.url || '')) {
    throw new Error('This tab is not open on Gmail (mail.google.com).');
  }
  const mod = api.MAC ? 'Meta' : 'Control';

  switch (name) {
    case 'gmail_read': {
      const maxChars = Math.max(500, Math.min(40000, Math.floor(+a.max_chars || 14000)));
      const offset = Math.max(0, Math.floor(+a.offset || 0));
      let data = await api.page(id, pageGmailRead);
      if (data?.kind === 'thread' && a.expand !== false && (data.hasExpandAll || data.collapsedCount > 0)) {
        await expandIfRequested(api, id, true);
        data = await api.page(id, pageGmailRead);
      }
      if (data?.kind === 'thread') {
        return {
          text: formatGmailThread(data, { query: a.query || '', offset, maxChars }),
          label: `Read email “${api.clip(data.subject || 'thread', 30)}”`,
        };
      }
      return {
        text: formatGmailList(data, { query: a.query || '', maxChars }),
        label: `Read Gmail (${data?.rows?.length || 0} threads)`,
      };
    }

    case 'gmail_search': {
      const url = buildGmailUrl(tab.url, { folder: a.folder || '', label: a.label || '', query: a.query || '' });
      await api.exec('navigate', { url, tab_id: id });
      await api.sleep(400);
      const data = await api.page(id, pageGmailRead);
      return {
        text: formatGmailList(data, { maxChars: 14000 }),
        label: a.query ? `Searched Gmail “${api.clip(a.query, 24)}”` : `Opened Gmail ${a.label || a.folder || 'inbox'}`,
      };
    }

    case 'gmail_open': {
      const data = await api.page(id, pageGmailRead);
      if (data?.kind === 'thread') {
        return run('gmail_read', { expand: a.expand, tab_id: a.tab_id }, api);
      }
      const rows = data?.rows || [];
      let hit = null;
      if (a.index != null) {
        const idx = Math.floor(+a.index);
        hit = rows.find((r) => r.index === idx);
        if (!hit) throw new Error(`Thread index ${a.index} is out of range (${rows.length} threads visible).`);
      } else if (a.match) {
        const terms = String(a.match).trim().toLowerCase().split(/\s+/).filter(Boolean);
        hit = rows.find((r) => terms.every((t) => `${r.sender} ${r.subject} ${r.snippet}`.toLowerCase().includes(t)));
        if (!hit) throw new Error(`No visible thread matched "${a.match}".`);
      } else {
        throw new Error('gmail_open needs index (1-based row) or match (sender/subject words).');
      }
      const at = await api.page(id, pageGmailRowPoint, [hit.index]) || hit;
      await api.click(id, at.x, at.y);
      await api.sleep(450);
      if (a.expand !== false) await expandIfRequested(api, id, true);
      const thread = await api.page(id, pageGmailRead);
      if (thread?.kind !== 'thread') throw new Error(`Clicked thread "${clip(hit.subject, 50)}", but the thread view did not open.`);
      return {
        text: formatGmailThread(thread, { maxChars: 14000 }),
        label: `Opened “${api.clip(thread.subject || hit.subject, 30)}”`,
      };
    }

    case 'gmail_compose': {
      const mode = String(a.mode || 'new').toLowerCase();
      if (!['new', 'reply', 'reply_all', 'forward'].includes(mode)) {
        throw new Error('gmail_compose mode must be "new", "reply", "reply_all", or "forward".');
      }
      let ctl = await api.page(id, pageGmailComposeControls);
      // An open draft with something in it is only written to when it is the one from the last call,
      // or when the call names nothing to write (send the draft that is open).
      const written = ctl && (ctl.recipients?.length || ctl.subject?.value || ctl.body?.text);
      const attach = Array.isArray(a.attach) ? a.attach : a.attach ? [a.attach] : [];
      for (const f of attach) if (!['content', 'download_id', 'output_file', 'user_file'].some((k) => f?.[k] != null)) throw new Error('Each gmail_compose attach item needs user_file, output_file, download_id, or content with filename. Nothing was written.');
      const writes = attach.length > 0 || [a.to, a.cc, a.bcc, a.subject, a.markdown, a.body].some((v) => v != null && v !== '');
      const whole = a.to && (a.body != null || a.markdown != null);
      const reply = mode !== 'new';
      const reuse = ctl && (!writes || (ctl.draft === 'current' ? !(written && whole) : !(reply ? ctl.body?.text : written)));
      if (!reuse) {
        if (ctl) await api.page(id, pageGmailMarkDraft, ['old']);
        const trig = await api.page(id, pageGmailComposeTrigger, [mode]);
        if (!trig) throw new Error(`Could not find the "${mode}" button on this Gmail view.`);
        await api.click(id, trig.x, trig.y);
        await api.sleep(350);
        ctl = await api.page(id, pageGmailComposeControls);
      }
      if (!ctl) throw new Error('Could not open the Gmail compose box.');
      if (!reuse && ctl.draft === 'old') throw new Error('Another draft is already open here and no new one opened, so nothing was written. Close that draft first (Gmail keeps it in Drafts).');
      await api.page(id, pageGmailMarkDraft, ['current']);

      for (const key of ['to', 'cc', 'bcc']) await fillAddresses(api, id, key, a[key]);
      if (a.subject != null && ctl?.subject) {
        const at = (await api.page(id, pageGmailComposeControls, ['subject']))?.subject || ctl.subject;
        await api.click(id, at.x, at.y);
        await api.keys(id, `${mod}+a`);
        await api.insertText(id, String(a.subject));
      }
      if (a.markdown != null || a.body != null) {
        const at = (await api.page(id, pageGmailComposeControls, ['body']))?.body || ctl.body;
        await api.click(id, at.x, at.y);
        if (a.markdown != null && api.paste && api.mdToHtml) {
          await api.paste(id, { html: api.mdToHtml(String(a.markdown)), text: String(a.markdown) });
        } else {
          await api.insertText(id, String(a.body ?? ''));
        }
      }
      if (attach.length) await attachFiles(api, id, attach);
      await api.sleep(200);
      const after = await api.page(id, pageGmailComposeControls, ['send']);
      const files = after?.files?.length ? ` | Attached: ${after.files.join(', ')}` : '';
      const toSummary = after?.recipients?.length ? after.recipients.join(', ') : '(none shown)';
      const shown = new Set((after?.recipients || []).map((r) => r.toLowerCase()));
      const missing = [a.to, a.cc, a.bcc].flatMap((v) => String(v || '').match(/[^\s<>,;]+@[^\s<>,;]+/g) || []).filter((r) => !shown.has(r.toLowerCase()));
      const subjSummary = after?.subject?.value || a.subject || '(current thread)';

      if (a.send === true) {
        if (missing.length) throw new Error(`The draft does not show ${missing.join(', ')} as a recipient, so it was not sent. It is open: check the recipients there.`);
        if (api.askMode?.() && api.askMode() !== 'off' && api.askUser) {
          await api.askUser(id, `Send email “${clip(subjSummary, 40)}” to ${clip(toSummary, 50)}${after?.files?.length ? ` with ${clip(after.files.join(', '), 60)}` : ''}`, 'The user denied sending the email, so it remains saved as a draft.');
        }
        if (!after?.send) throw new Error('Could not find the Send button; the email remains saved as a draft.');
        await api.click(id, after.send.x, after.send.y);
        let open = true;
        for (let i = 0; open && i < 12; i++) {
          await api.sleep(i ? 500 : 300);
          open = (await api.page(id, pageGmailComposeControls))?.draft === 'current';
        }
        if (open) throw new Error('Pressed Send, but the message is still open, so it was most likely not sent. Look at the page for what Gmail says about it before trying again.');
        return {
          text: `Sent email "${subjSummary}" to ${toSummary}.${files.replace(' | ', ' ')}`,
          label: `Sent “${api.clip(subjSummary, 28)}”`,
        };
      }
      return {
        text: `Draft ready (${mode}) — To: ${toSummary} | Subject: ${subjSummary} | Body: ${after?.body?.text?.length || 0} chars${files}. (Not sent; pass send:true to send.)${missing.length ? ` WARNING: ${missing.join(', ')} does not show as a recipient; check the To field.` : ''}`,
        label: `Drafted “${api.clip(subjSummary, 28)}”`,
      };
    }

    case 'gmail_action': {
      const action = String(a.action || '').toLowerCase();
      if (!['archive', 'delete', 'label', 'mark_read', 'mark_unread', 'star', 'unlabel', 'unstar'].includes(action)) {
        throw new Error('gmail_action action must be "archive", "delete", "label", "mark_read", "mark_unread", "star", "unlabel", or "unstar".');
      }
      const labels = /label$/.test(action), label = String(a.label || '').trim();
      if (labels && !label) throw new Error(`gmail_action action:"${action}" needs label, the label's name.`);
      if (labels && api.askMode?.() === 'all' && api.askUser) {
        await api.askUser(id, `Gmail: ${action} “${clip(label, 40)}”${a.index ? ` on thread #${a.index}` : ''}`, 'The user denied it, so nothing was changed.');
      }
      if ((action === 'delete' || (action === 'archive' && api.askMode?.() === 'all')) && api.askMode?.() !== 'off' && api.askUser) {
        await api.askUser(id, `Gmail: ${action.replace('_', ' ')}${a.index ? ` thread #${a.index}` : ' current thread'}`, `The user denied ${action.replace('_', ' ')}, so nothing was changed.`);
      }
      if (action === 'star' || action === 'unstar') {
        const want = action === 'star';
        if (a.index != null) {
          const row = Math.floor(+a.index);
          const star = await api.page(id, pageGmailRowStar, [row]);
          if (!star) throw new Error(`Could not find the star of thread row ${a.index}.`);
          if (star.starred !== want) {
            await api.click(id, star.x, star.y);
            await api.sleep(300);
            if ((await api.page(id, pageGmailRowStar, [row]))?.starred !== want) throw new Error(`Pressed the star of thread #${row}, but it did not change.`);
          }
          return { text: `Thread #${row} is ${want ? 'starred' : 'not starred'}${star.starred === want ? ' (it already was)' : ''}.`, label: want ? 'Starred the email' : 'Removed the star' };
        }
        if ((await api.page(id, pageGmailRead))?.kind !== 'thread') throw new Error(`No thread is open: pass index, the row to ${action}.`);
      }
      if (a.index != null) {
        const cb = await api.page(id, pageGmailRowCheckbox, [Math.floor(+a.index)]);
        if (!cb) throw new Error(`Could not find checkbox for thread row ${a.index}.`);
        if (!cb.checked) {
          await api.click(id, cb.x, cb.y);
          await api.sleep(200);
        }
      }
      if (labels) {
        if (a.index == null && (await api.page(id, pageGmailRead))?.kind !== 'thread') throw new Error(`No thread is open: pass index, the row to ${action}.`);
        const row = a.index != null ? Math.floor(+a.index) : null;
        try { return await setLabel(api, id, { label, on: action === 'label', index: row }); }
        finally {
          // A row left ticked would be taken along by the next action.
          const cb = row != null && await api.page(id, pageGmailRowCheckbox, [row]).catch(() => null);
          if (cb?.checked) await api.click(id, cb.x, cb.y).catch(() => {});
        }
      }
      const btn = await api.page(id, pageGmailActionButton, [action]);
      if (!btn) throw new Error(`Could not find the Gmail "${action.replace('_', ' ')}" toolbar button.`);
      await api.click(id, btn.x, btn.y);
      await api.sleep(300);
      return {
        text: `Applied "${btn.label || action}"${a.index != null ? ` to thread #${a.index}` : ''}.`,
        label: `Gmail: ${btn.label || action}`,
      };
    }

    default:
      throw new Error(`Unknown Gmail tool ${name}`);
  }
}

const fn = (name, description, properties, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

const tabProp = { tab_id: { type: 'integer', description: 'Optional tab id; defaults to current tab' } };

export default {
  id: 'gmail',
  title: 'Gmail',
  match: (url) => GMAIL_RE.test(String(url || '')),
  prompt: `Gmail tools are loaded:
- Read the current inbox/search list or full open email thread with gmail_read (expands collapsed messages automatically). Attachments come with their address: get_text(urls:[...]) reads one, download(url) saves it.
- Jump to a folder, label or Gmail search in one call with gmail_search(query:"from:alice has:attachment") or gmail_search(folder:"sent").
- Open and read a thread from the list in one call with gmail_open(index:1) or gmail_open(match:"Invoice").
- Compose a draft, reply or forward with gmail_compose(body:"...", subject:"...", to:"a@b.com") (saves as a draft by default; set send:true only when asked to send).
- Archive, delete, star, label or mark read/unread with gmail_action(action:"archive").`,
  icon(name, a = {}) {
    switch (name) {
      case 'gmail_read': return 'message-square-text';
      case 'gmail_search': return 'search';
      case 'gmail_open': return 'message-square';
      case 'gmail_compose': return a.send ? 'send' : a.mode === 'reply' || a.mode === 'reply_all' ? 'reply' : 'square-pen';
      case 'gmail_action': return a.action === 'delete' ? 'trash-2' : a.action === 'archive' ? 'archive' : a.action === 'star' ? 'star' : 'tag';
      default: return 'message-square';
    }
  },
  preLabel(name, a = {}) {
    switch (name) {
      case 'gmail_read': return 'Reading Gmail';
      case 'gmail_search': return a.query ? `Searching Gmail “${a.query}”` : `Opening ${a.label || a.folder || 'Gmail'}`;
      case 'gmail_open': return a.index ? `Opening thread #${a.index}` : 'Opening email thread';
      case 'gmail_compose': return a.send ? 'Sending email' : 'Drafting email';
      case 'gmail_action': return `Gmail: ${(a.action || 'action').replace('_', ' ')}`;
      default: return name;
    }
  },
  tools: [
    fn('gmail_read', 'Read the visible Gmail thread list (with 1-based row indexes, unread/starred state and senders) or the open email thread (expanding collapsed messages).', {
      expand: { type: 'boolean', description: 'Expand collapsed messages in an open thread (default true)' },
      max_chars: { type: 'integer', description: 'Character cap (default 14000, max 40000)' },
      offset: { type: 'integer', minimum: 0, description: 'Start reading a long thread at this character offset' },
      query: { type: 'string', description: 'Optional space-separated terms to filter visible rows or thread lines' },
      ...tabProp,
    }),
    fn('gmail_search', 'Jump directly to a Gmail search query, folder (inbox, sent, drafts, starred, trash, spam, all) or label and return the thread list.', {
      folder: { type: 'string', enum: ['inbox', 'sent', 'drafts', 'starred', 'snoozed', 'all', 'spam', 'trash'], description: 'Standard Gmail folder' },
      label: { type: 'string', description: 'Gmail label name' },
      query: { type: 'string', description: 'Gmail search query (e.g. "from:alice is:unread")' },
      ...tabProp,
    }),
    fn('gmail_open', 'Open a thread from the visible Gmail list by 1-based index or sender/subject words and return the full expanded conversation.', {
      expand: { type: 'boolean', description: 'Expand collapsed messages (default true)' },
      index: { type: 'integer', minimum: 1, description: '1-based row index from gmail_read' },
      match: { type: 'string', description: 'Words matching the thread sender, subject or snippet' },
      ...tabProp,
    }),
    fn('gmail_compose', 'Compose a new email, reply, reply-all, or forward in Gmail. Saves as a draft by default; set send:true only when sending is requested.', {
      attach: { type: 'array', items: { type: 'object', properties: { content: { type: 'string' }, download_id: { type: 'integer' }, filename: { type: 'string' }, output_file: { type: 'string' }, user_file: { type: 'string' } } }, description: 'Files to attach, each by one source as in upload: {"user_file":"cv.pdf"}, {"output_file":"report.csv"}, {"download_id":3} or {"content":"...","filename":"notes.txt"}' },
      bcc: { type: 'string', description: 'Comma-separated Bcc addresses' },
      body: { type: 'string', description: 'Plain text message body' },
      cc: { type: 'string', description: 'Comma-separated Cc addresses' },
      markdown: { type: 'string', description: 'Optional formatted markdown body (pasted as rich HTML)' },
      mode: { type: 'string', enum: ['new', 'reply', 'reply_all', 'forward'], description: 'Compose mode (default new)' },
      send: { type: 'boolean', description: 'Send immediately (default false; leaves a draft)' },
      subject: { type: 'string', description: 'Email subject line' },
      ...tabProp,
      to: { type: 'string', description: 'Comma-separated To addresses' },
    }),
    fn('gmail_action', 'Archive, delete, star/unstar, add or remove a label, or mark read/unread the open Gmail thread or a numbered row in the list.', {
      action: { type: 'string', enum: ['archive', 'delete', 'label', 'mark_read', 'mark_unread', 'star', 'unlabel', 'unstar'], description: 'Action to perform' },
      index: { type: 'integer', minimum: 1, description: 'Optional 1-based thread row in list view (omit for open thread)' },
      label: { type: 'string', description: 'For label/unlabel: the name of an existing label' },
      ...tabProp,
    }, ['action']),
  ],
  exec: run,
};
