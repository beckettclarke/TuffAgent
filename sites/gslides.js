// Google Slides site pack (Chrome / trusted CDP).
// Google Slides draws slide content as SVG/canvas ("sketchy"), so DOM snapshots
// miss slide text and layout. This pack reads decks cleanly through Slides'
// /export/txt and /export/html endpoints, reads/navigates the filmstrip and
// speaker notes in the DOM, and verifies edits against readback and export.

const PRES_RE = /^https:\/\/docs\.google\.com\/presentation\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/;
const NEW_RE = /^https:\/\/(?:slides\.new|docs\.google\.com\/presentation\/create)\b/i;

export function presIdOf(url) {
  return PRES_RE.exec(String(url || ''))?.[1] || null;
}

export function slideIdOf(url) {
  const m = /[?#&]slide=id\.([a-zA-Z0-9_-]+)/.exec(String(url || ''));
  return m ? m[1] : null;
}

// Parse a 1-based slide selector: "3", "2-5", "1,3,5-7". Returns sorted unique indices.
export function parseSlideRange(raw, total = Infinity) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  if (!s) return null;
  const out = new Set();
  for (const part of s.split(',')) {
    const p = part.trim();
    if (!p) continue;
    let m;
    if ((m = /^(\d+)$/.exec(p))) {
      const n = parseInt(m[1], 10);
      if (n < 1 || n > total) throw new Error(`Slide ${n} is out of range (deck has ${total} slide${total === 1 ? '' : 's'}).`);
      out.add(n);
    } else if ((m = /^(\d+)\s*[-–]\s*(\d+)$/.exec(p))) {
      let a = parseInt(m[1], 10), b = parseInt(m[2], 10);
      if (a > b) [a, b] = [b, a];
      if (a < 1 || b > total) throw new Error(`Slide range ${a}-${b} is out of range (deck has ${total} slide${total === 1 ? '' : 's'}).`);
      for (let i = a; i <= b; i++) out.add(i);
    } else {
      throw new Error(`Invalid slide range "${raw}". Use e.g. "3", "1-5", or "1,3,5".`);
    }
  }
  return out.size ? [...out].sort((a, b) => a - b) : null;
}

// Parse Google Slides /export/txt into per-slide records.
// Slides separates slides with form-feed (\f) or leading/trailing blank runs around slide breaks.
export function parseExportText(txt) {
  const clean = String(txt || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!clean.trim()) return [];
  const rawSlides = clean.includes('\f')
    ? clean.split('\f')
    : clean.split(/\n-{3,}\n/);
  // Trim trailing empty page after final form-feed.
  while (rawSlides.length > 1 && !rawSlides.at(-1).trim()) rawSlides.pop();
  return rawSlides.map((chunk, i) => {
    const lines = chunk.split('\n').map((l) => l.trimEnd());
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines.at(-1).trim()) lines.pop();
    const title = lines.find((l) => l.trim())?.trim() || '(blank slide)';
    return { index: i + 1, title, lines, text: lines.join('\n') };
  });
}

// Extract plain text per slide from /export/html as a structured fallback.
export function parseExportHtml(html) {
  const s = String(html || '');
  const sections = [...s.matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/gi)];
  const chunks = sections.length ? sections.map((m) => m[1]) : [s];
  const decode = (t) => t
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return chunks.map((c, i) => {
    const lines = decode(c);
    return { index: i + 1, title: lines[0] || '(blank slide)', lines, text: lines.join('\n') };
  });
}

const clip = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

export function formatSlides(slides, {
  title = '', activeIndex = null, total = null, notes = '',
  indices = null, query = '', format = 'outline', maxChars = 12000, partial = '',
} = {}) {
  const all = Array.isArray(slides) ? slides : [];
  const count = total || all.length;
  const header = [
    `"${title || 'Untitled presentation'}" — ${count} slide${count === 1 ? '' : 's'}${activeIndex ? ` (active: slide ${activeIndex})` : ''}`,
    partial ? `PARTIAL READ: ${partial}` : '',
    notes ? `Active slide notes: ${clip(notes.replace(/\s+/g, ' ').trim(), 400)}` : '',
  ].filter(Boolean).join('\n');

  let list = indices ? all.filter((sl) => indices.includes(sl.index)) : all;
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) {
    list = list.filter((sl) => {
      const hay = `${sl.title}\n${sl.text}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
    if (!list.length) return `${header}\n\n(no slides matched "${query}" in ${all.length} slides)`;
  }

  const lines = [header, ''];
  let chars = header.length + 2;
  let shown = 0, cut = false;
  for (const sl of list) {
    const mark = sl.index === activeIndex ? '*' : '';
    let block;
    if (format === 'outline') {
      const rest = sl.lines.slice(1).filter((l) => l.trim());
      const preview = rest.slice(0, 6).map((l) => `  ${clip(l.trim(), 160)}`).join('\n');
      const more = rest.length > 6 ? `\n  … (+${rest.length - 6} more line${rest.length - 6 === 1 ? '' : 's'})` : '';
      block = `${mark}Slide ${sl.index}: ${clip(sl.title, 160)}${preview ? '\n' + preview : ''}${more}`;
    } else {
      block = `--- ${mark}Slide ${sl.index} ---\n${sl.text || '(blank slide)'}`;
    }
    if (chars + block.length + 2 > maxChars && shown > 0) { cut = true; break; }
    lines.push(block);
    chars += block.length + 2;
    shown++;
  }
  if (!list.length) lines.push('(no slide text available)');
  if (cut) {
    const left = list.length - shown;
    const nextIdx = list[shown]?.index;
    const lastIdx = list.at(-1)?.index;
    lines.push(`… (${left} more slide${left === 1 ? '' : 's'} cut at ${maxChars} chars; pass slides:"${nextIdx}-${lastIdx}" or query)`);
  }
  return lines.join('\n');
}

// ── Page-side DOM helpers (run inside the Slides tab via api.page) ──

function pageSlidesState() {
  const titleEl = document.querySelector('input.docs-title-input');
  const title = (titleEl?.value || document.title.replace(/\s*-\s*Google Slides$/i, '') || '').trim();
  const saveEl = document.querySelector('#docs-save-indicator-badge, .docs-title-save-label, [aria-label*="Saving"]');
  const saveText = (saveEl?.getAttribute?.('aria-label') || saveEl?.textContent || '').trim();
  const saving = /saving/i.test(saveText);

  const thumbEls = [...document.querySelectorAll('.punch-filmstrip-thumbnail, [role=option][aria-label*="Slide" i]')]
    .filter((el, _, all) => !all.some((o) => o !== el && o.contains(el))); // one slide can match twice, one inside the other
  const seen = new Set();
  const thumbs = [];
  for (const el of thumbEls) {
    if (seen.has(el)) continue;
    seen.add(el);
    const r = el.getBoundingClientRect();
    const label = (el.getAttribute('aria-label') || el.querySelector?.('[role=option][aria-label]')?.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
    const active = el.getAttribute('aria-selected') === 'true'
      || el.classList.contains('punch-filmstrip-selected-thumbnail')
      || !!el.querySelector?.('.punch-filmstrip-selected-thumbnail, [aria-selected="true"]');
    thumbs.push({
      index: thumbs.length + 1,
      label,
      active,
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2),
      visible: r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight,
    });
  }
  const activeThumb = thumbs.find((t) => t.active);
  const notesEl = document.querySelector('#speakernotes .sketchy-text-content-text, .punch-viewer-speakernotes-text-body, #speakernotes [contenteditable="true"], #speakernotes');
  const notes = (notesEl?.innerText || notesEl?.textContent || '').replace(/\u200B/g, '').trim();
  const nr = notesEl ? notesEl.getBoundingClientRect() : null;
  const tr = titleEl ? titleEl.getBoundingClientRect() : null;
  const slideCanvas = document.querySelector('.punch-viewer-svgpage-svgcontainer, #workspace-container svg');
  const cr = slideCanvas ? slideCanvas.getBoundingClientRect() : null;

  return {
    title,
    saving,
    saveText,
    totalSlides: thumbs.length,
    activeIndex: activeThumb ? activeThumb.index : (thumbs.length ? 1 : null),
    thumbs,
    notes,
    notesBox: nr && nr.width > 10 && nr.height > 10 ? { x: Math.round(nr.left + Math.min(nr.width / 2, 120)), y: Math.round(nr.top + Math.min(nr.height / 2, 40)) } : null,
    titleBox: tr && tr.width > 0 ? { x: Math.round(tr.left + tr.width / 2), y: Math.round(tr.top + tr.height / 2) } : null,
    canvasBox: cr && cr.width > 20 ? { x: Math.round(cr.left + cr.width / 2), y: Math.round(cr.top + cr.height / 2) } : null,
  };
}

function pageScrollThumb(index) {
  const thumbEls = [...document.querySelectorAll('.punch-filmstrip-thumbnail, [role=option][aria-label*="Slide" i]')]
    .filter((el, _, all) => !all.some((o) => o !== el && o.contains(el)));
  const el = thumbEls[index - 1];
  if (!el) return null;
  el.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), visible: r.width > 4 && r.height > 4 };
}

async function pageExportSlides(presId, fmt) {
  // A second signed-in account keeps its number in the address (/u/1/).
  const user = (location.pathname.match(/^\/presentation\/(u\/\d+\/)/) || [])[1] || '';
  const url = `${location.origin}/presentation/${user}d/${presId}/export/${fmt || 'txt'}`;
  const res = await fetch(url, { credentials: 'include' });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

function pageFindReplaceState() {
  const find = document.querySelector('input.docs-findinput-input, input[aria-label="Find" i]');
  const repl = document.querySelector('input.docs-replaceinput-input, input[aria-label="Replace with" i]');
  if (!find || !repl) return null;
  const fr = find.getBoundingClientRect();
  const rr = repl.getBoundingClientRect();
  if (fr.width < 2 || rr.width < 2) return null;
  const dlg = find.closest('[role=dialog], .docs-findandreplacedialog') || document;
  const btns = [...dlg.querySelectorAll('button, [role=button]')];
  const findBtn = (re) => {
    const b = btns.find((x) => re.test((x.getAttribute('aria-label') || x.textContent || '').trim()));
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return r.width > 2 ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), disabled: !!b.disabled || b.getAttribute('aria-disabled') === 'true' } : null;
  };
  const cb = dlg.querySelector('input[type=checkbox], [role=checkbox]');
  const cbr = cb ? cb.getBoundingClientRect() : null;
  const countEl = dlg.querySelector('.docs-findinput-count, [aria-live]');
  return {
    findBox: { x: Math.round(fr.left + fr.width / 2), y: Math.round(fr.top + fr.height / 2), value: find.value || '' },
    replBox: { x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2), value: repl.value || '' },
    matchCase: cbr && cbr.width > 2 ? { x: Math.round(cbr.left + cbr.width / 2), y: Math.round(cbr.top + cbr.height / 2), checked: !!(cb.checked || cb.getAttribute('aria-checked') === 'true') } : null,
    replaceAll: findBtn(/^replace all$/i),
    replaceOne: findBtn(/^replace$/i),
    countText: (countEl?.textContent || '').trim(),
  };
}

// ── Pack orchestration helpers ──

const TRANSIENT = /Load failed|Failed to fetch|NetworkError/i;
async function exportSlides(api, tabId, presId, fmt = 'txt') {
  let last = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await api.page(tabId, pageExportSlides, [presId, fmt]);
      if (r?.ok) return r.text;
      if (r && (r.status === 429 || r.status >= 500) && attempt < 2) {
        await api.sleep(800 * (attempt + 1));
        continue;
      }
      last = new Error(`Google Slides export (${fmt}) returned HTTP ${r?.status || '?'}.`);
      break;
    } catch (e) {
      last = e;
      if (TRANSIENT.test(e?.message || '') && attempt < 2) {
        await api.sleep(800 * (attempt + 1));
        continue;
      }
      break;
    }
  }
  throw last || new Error('Could not export the Google Slides presentation.');
}

async function waitSaved(api, tabId, capMs = 4000) {
  const deadline = performance.now() + capMs;
  while (performance.now() < deadline) {
    const st = await api.page(tabId, pageSlidesState);
    if (!st?.saving) return st;
    await api.sleep(250);
  }
  return api.page(tabId, pageSlidesState);
}

async function goToSlide(api, tabId, targetIndex) {
  const n = Math.floor(+targetIndex);
  const st = await api.page(tabId, pageSlidesState);
  const total = st?.totalSlides || 0;
  if (!(n >= 1) || (total > 0 && n > total)) {
    throw new Error(`Slide ${targetIndex} is out of range${total ? ` (deck has ${total} slide${total === 1 ? '' : 's'})` : ''}.`);
  }
  if (st?.activeIndex === n) return st;
  let pt = st?.thumbs?.[n - 1];
  if (!pt || !pt.visible) pt = await api.page(tabId, pageScrollThumb, [n]);
  if (!pt || !pt.visible) throw new Error(`Could not locate slide ${n} thumbnail in the filmstrip.`);
  await api.click(tabId, pt.x, pt.y);
  await api.sleep(250);
  const after = await api.page(tabId, pageSlidesState);
  if (after?.activeIndex != null && after.activeIndex !== n) {
    throw new Error(`Clicked slide ${n}, but slide ${after.activeIndex} is active.`);
  }
  return after;
}

async function run(name, a, api) {
  const id = await api.resolveTab(a);
  const tab = await chrome.tabs.get(id);
  const pid = presIdOf(tab.url);
  if (!pid) {
    throw new Error('This tab is not an open Google Slides presentation. Open a deck (or slides.new) first.');
  }
  const mod = api.MAC ? 'Meta' : 'Control';

  switch (name) {
    case 'gslides_read': {
      const fmt = ['outline', 'text', 'html'].includes(a.format) ? a.format : 'outline';
      const maxChars = Math.max(500, Math.min(40000, Math.floor(+a.max_chars || 12000)));
      const st = await api.page(id, pageSlidesState);
      let slides = [];
      let partial = '';
      if (fmt === 'html') {
        try {
          const html = await exportSlides(api, id, pid, 'html');
          slides = parseExportHtml(html);
        } catch (e) {
          partial = `HTML export unavailable (${e.message}); showing filmstrip labels only.`;
          slides = (st?.thumbs || []).map((t) => ({ index: t.index, title: t.label || `Slide ${t.index}`, lines: [t.label || `Slide ${t.index}`], text: t.label || '' }));
        }
      } else {
        try {
          const txt = await exportSlides(api, id, pid, 'txt');
          slides = parseExportText(txt);
        } catch (e) {
          partial = `Text export unavailable (${e.message}); showing filmstrip labels only.`;
          slides = (st?.thumbs || []).map((t) => ({ index: t.index, title: t.label || `Slide ${t.index}`, lines: [t.label || `Slide ${t.index}`], text: t.label || '' }));
        }
      }
      const total = Math.max(st?.totalSlides || 0, slides.length);
      const indices = parseSlideRange(a.slides, total || Infinity);
      const text = formatSlides(slides, {
        title: st?.title || '',
        activeIndex: st?.activeIndex ?? null,
        total,
        notes: st?.notes || '',
        indices,
        query: a.query || '',
        format: fmt,
        maxChars,
        partial,
      });
      return { text, label: `Read “${api.clip(st?.title || 'Slides', 32)}” (${total} slides)` };
    }

    case 'gslides_slide': {
      const action = String(a.action || '').toLowerCase();
      if (action === 'go') {
        if (a.slide == null) throw new Error('gslides_slide action:"go" needs slide (1-based index).');
        const after = await goToSlide(api, id, a.slide);
        return {
          text: `Moved to slide ${after?.activeIndex || a.slide} of ${after?.totalSlides || '?'}.${after?.notes ? `\nNotes: ${clip(after.notes, 300)}` : ''}`,
          label: `Slide ${after?.activeIndex || a.slide}`,
        };
      }
      if (action === 'add') {
        const before = a.slide != null ? await goToSlide(api, id, a.slide) : await api.page(id, pageSlidesState);
        const prevCount = before?.totalSlides || 0;
        await api.exec('menu', { path: ['Slide', 'New slide'], tab_id: id });
        await api.sleep(300);
        if (a.layout) {
          await api.exec('menu', { path: ['Slide', 'Apply layout', String(a.layout)], tab_id: id });
          await api.sleep(200);
        }
        const after = await waitSaved(api, id, 3000);
        const nowCount = after?.totalSlides || prevCount;
        const ok = !prevCount || nowCount > prevCount;
        return {
          text: `${ok ? 'Added' : 'Requested'} new slide${a.layout ? ` (layout "${a.layout}")` : ''}: now on slide ${after?.activeIndex || '?'} of ${nowCount}.${ok ? '' : ' Warning: slide count did not increase.'}`,
          label: `Added slide ${after?.activeIndex || ''}`.trim(),
        };
      }
      if (action === 'duplicate') {
        const before = a.slide != null ? await goToSlide(api, id, a.slide) : await api.page(id, pageSlidesState);
        const prevCount = before?.totalSlides || 0;
        await api.exec('menu', { path: ['Slide', 'Duplicate slide'], tab_id: id });
        await api.sleep(300);
        const after = await waitSaved(api, id, 3000);
        const nowCount = after?.totalSlides || prevCount;
        return {
          text: `Duplicated slide ${before?.activeIndex || a.slide || '?'}: now on slide ${after?.activeIndex || '?'} of ${nowCount}.`,
          label: `Duplicated slide ${before?.activeIndex || a.slide || ''}`.trim(),
        };
      }
      if (action === 'delete') {
        const before = a.slide != null ? await goToSlide(api, id, a.slide) : await api.page(id, pageSlidesState);
        const idx = before?.activeIndex || a.slide || '?';
        if (api.askMode?.() && api.askMode() !== 'off' && api.askUser) {
          await api.askUser(id, `Delete slide ${idx} from “${clip(before?.title || 'presentation', 40)}”`, `The user denied deleting slide ${idx}, so nothing was changed.`);
        }
        const prevCount = before?.totalSlides || 0;
        await api.exec('menu', { path: ['Slide', 'Delete slide'], tab_id: id });
        await api.sleep(300);
        const after = await waitSaved(api, id, 3000);
        const nowCount = after?.totalSlides || 0;
        return {
          text: `Deleted slide ${idx}: deck now has ${nowCount} slide${nowCount === 1 ? '' : 's'} (was ${prevCount}).`,
          label: `Deleted slide ${idx}`,
        };
      }
      if (action === 'move') {
        if (a.to == null) throw new Error('gslides_slide action:"move" needs to ("up", "down", "start", "end", or a 1-based slide number).');
        const before = a.slide != null ? await goToSlide(api, id, a.slide) : await api.page(id, pageSlidesState);
        const cur = before?.activeIndex || 1;
        const total = before?.totalSlides || 0;
        const raw = String(a.to).trim().toLowerCase();
        if (raw === 'start' || raw === 'beginning' || raw === 'first') {
          await api.exec('menu', { path: ['Slide', 'Move', 'Move slide to beginning'], tab_id: id });
        } else if (raw === 'end' || raw === 'last') {
          await api.exec('menu', { path: ['Slide', 'Move', 'Move slide to end'], tab_id: id });
        } else if (raw === 'up') {
          await api.exec('menu', { path: ['Slide', 'Move', 'Move slide up'], tab_id: id });
        } else if (raw === 'down') {
          await api.exec('menu', { path: ['Slide', 'Move', 'Move slide down'], tab_id: id });
        } else {
          const dest = Math.floor(+raw);
          if (!(dest >= 1) || (total && dest > total)) throw new Error(`Invalid destination slide "${a.to}" (deck has ${total} slides).`);
          if (dest === 1) await api.exec('menu', { path: ['Slide', 'Move', 'Move slide to beginning'], tab_id: id });
          else if (total && dest === total) await api.exec('menu', { path: ['Slide', 'Move', 'Move slide to end'], tab_id: id });
          else {
            const step = dest > cur ? 'Move slide down' : 'Move slide up';
            for (let i = 0; i < Math.abs(dest - cur); i++) {
              await api.exec('menu', { path: ['Slide', 'Move', step], tab_id: id });
              await api.sleep(150);
            }
          }
        }
        const after = await waitSaved(api, id, 3000);
        return {
          text: `Moved slide ${cur} → slide ${after?.activeIndex || a.to}.`,
          label: `Moved slide ${cur} → ${after?.activeIndex || a.to}`,
        };
      }
      if (action === 'rename') {
        const title = String(a.title || '').trim();
        if (!title) throw new Error('gslides_slide action:"rename" needs title.');
        const st = await api.page(id, pageSlidesState);
        if (!st?.titleBox) throw new Error('Could not find the presentation title box.');
        await api.click(id, st.titleBox.x, st.titleBox.y);
        await api.sleep(80);
        await api.keys(id, `${mod}+a`);
        await api.insertText(id, title);
        await api.keys(id, 'Enter');
        const after = await waitSaved(api, id, 3000);
        return {
          text: `Renamed presentation to "${after?.title || title}".`,
          label: `Renamed to “${api.clip(after?.title || title, 28)}”`,
        };
      }
      throw new Error('gslides_slide action must be "go", "add", "duplicate", "delete", "move", or "rename".');
    }

    case 'gslides_edit': {
      const hasNotes = a.notes != null;
      const hasReplace = a.replace != null;
      if (!hasNotes && !hasReplace) {
        throw new Error('gslides_edit needs notes (to set speaker notes) or replace + text (for find-and-replace across the deck).');
      }
      if (hasNotes && hasReplace) {
        throw new Error('Pass either notes or replace + text in one gslides_edit call, not both.');
      }
      if (hasNotes) {
        if (a.slide != null) await goToSlide(api, id, a.slide);
        let st = await api.page(id, pageSlidesState);
        if (!st?.notesBox) {
          await api.exec('menu', { path: ['View', 'Show speaker notes'], tab_id: id });
          await api.sleep(250);
          st = await api.page(id, pageSlidesState);
        }
        if (!st?.notesBox) throw new Error('Speaker notes area is not visible on screen.');
        await api.click(id, st.notesBox.x, st.notesBox.y);
        await api.sleep(80);
        if (a.append_notes) {
          await api.keys(id, api.MAC ? 'Meta+ArrowDown' : 'Control+End');
          if (st.notes) await api.keys(id, 'Enter');
        } else {
          await api.keys(id, `${mod}+a`);
          await api.keys(id, 'Backspace');
        }
        const want = String(a.notes);
        if (want) await api.insertText(id, want);
        const after = await waitSaved(api, id, 3000);
        const got = after?.notes || '';
        const matched = !want || got.includes(want.trim().slice(0, 80));
        return {
          text: `Updated speaker notes on slide ${after?.activeIndex || a.slide || '?'}.${matched ? ' Read back from speaker notes.' : ` Warning: notes now read "${clip(got, 120)}".`}`,
          label: `Updated slide ${after?.activeIndex || a.slide || ''} notes`.trim(),
        };
      }
      // Find & Replace across the deck.
      const findStr = String(a.replace);
      if (!findStr) throw new Error('gslides_edit replace cannot be empty.');
      const replStr = String(a.text ?? '');
      await api.keys(id, api.MAC ? 'Meta+Shift+h' : 'Control+h');
      await api.sleep(300);
      let dlg = await api.page(id, pageFindReplaceState);
      if (!dlg) {
        await api.exec('menu', { path: ['Edit', 'Find and replace'], tab_id: id });
        await api.sleep(300);
        dlg = await api.page(id, pageFindReplaceState);
      }
      if (!dlg) throw new Error('Could not open the Google Slides Find and replace dialog. Nothing was changed.');
      await api.click(id, dlg.findBox.x, dlg.findBox.y);
      await api.keys(id, `${mod}+a`);
      await api.insertText(id, findStr);
      await api.click(id, dlg.replBox.x, dlg.replBox.y);
      await api.keys(id, `${mod}+a`);
      if (replStr) await api.insertText(id, replStr);
      else await api.keys(id, 'Backspace');
      if (a.match_case != null && dlg.matchCase && dlg.matchCase.checked !== !!a.match_case) {
        await api.click(id, dlg.matchCase.x, dlg.matchCase.y);
      }
      await api.sleep(250);
      dlg = await api.page(id, pageFindReplaceState);
      const countText = dlg?.countText || '';
      if (!dlg?.replaceAll || dlg.replaceAll.disabled) {
        await api.keys(id, 'Escape');
        throw new Error(`No matches found for "${clip(findStr, 60)}"${countText ? ` (${countText})` : ''}. Nothing was changed.`);
      }
      await api.click(id, dlg.replaceAll.x, dlg.replaceAll.y);
      await api.sleep(300);
      await api.keys(id, 'Escape');
      await waitSaved(api, id, 3500);
      let verifyNote = '';
      try {
        const afterTxt = await exportSlides(api, id, pid, 'txt');
        const hasNew = !replStr || afterTxt.includes(replStr);
        const stillOld = afterTxt.includes(findStr);
        verifyNote = hasNew && !stillOld
          ? ' Verified against export.'
          : !hasNew ? ' Warning: replacement text was not found in the export.' : ' Note: some occurrences of the original text remain in the export.';
      } catch {
        verifyNote = ' Export readback unavailable.';
      }
      return {
        text: `Replaced "${clip(findStr, 60)}" with "${clip(replStr, 60)}"${countText ? ` (${countText})` : ''}.${verifyNote}`,
        label: `Replaced “${api.clip(findStr, 24)}”`,
      };
    }

    default:
      throw new Error(`Unknown Google Slides tool ${name}`);
  }
}

const fn = (name, description, properties, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

const tabProp = { tab_id: { type: 'integer', description: 'Optional tab id; defaults to current tab' } };

export default {
  id: 'gslides',
  title: 'Google Slides',
  match: (url) => PRES_RE.test(String(url || '')) || NEW_RE.test(String(url || '')),
  opening: 'gslides_read',
  finalCheck: 'gslides_read',
  prompt: `Google Slides tools are loaded (slides render on SVG/canvas, so DOM snapshots miss slide text and notes):
- Read slides cleanly with gslides_read (reads the deck via export, shows slide count, active slide and speaker notes; pass slides:"1-5" or query to focus). Never screenshot just to read slide text.
- Manage slides with gslides_slide(action:"go", slide:3), action:"add" (optional layout), "duplicate", "delete", "move" (to:"up"|"down"|"start"|"end"|number), or "rename" (title).
- Edit speaker notes with gslides_edit(notes:"...", slide:2) or find-and-replace text across the deck with gslides_edit(replace:"old", text:"new").`,
  icon(name, a = {}) {
    switch (name) {
      case 'gslides_read': return 'layers';
      case 'gslides_slide': return a.action === 'add' ? 'plus' : a.action === 'delete' ? 'trash-2' : a.action === 'rename' ? 'type' : a.action === 'move' ? 'move' : 'layers';
      case 'gslides_edit': return a.notes != null ? 'sticky-note' : 'square-pen';
      default: return 'layers';
    }
  },
  preLabel(name, a = {}) {
    switch (name) {
      case 'gslides_read': return a.slides ? `Reading slides ${a.slides}` : 'Reading presentation';
      case 'gslides_slide': return a.action === 'go' ? `Going to slide ${a.slide || ''}` : a.action === 'add' ? 'Adding slide' : a.action === 'delete' ? `Deleting slide ${a.slide || ''}` : a.action === 'rename' ? 'Renaming presentation' : 'Updating slides';
      case 'gslides_edit': return a.notes != null ? 'Editing speaker notes' : 'Replacing text in slides';
      default: return name;
    }
  },
  tools: [
    fn('gslides_read', 'Read a Google Slides presentation from its export with slide numbers, titles, text, active slide and speaker notes.', {
      format: { type: 'string', enum: ['outline', 'text', 'html'], description: 'Output detail; default outline' },
      max_chars: { type: 'integer', description: 'Character cap (default 12000, max 40000)' },
      query: { type: 'string', description: 'Optional space-separated terms to filter slides' },
      slides: { type: 'string', description: 'Optional 1-based slide selector, e.g. "3", "1-5", or "1,4,6"' },
      ...tabProp,
    }),
    fn('gslides_slide', 'Navigate to, add, duplicate, delete, reorder slides, or rename the Google Slides presentation.', {
      action: { type: 'string', enum: ['go', 'add', 'duplicate', 'delete', 'move', 'rename'], description: 'Slide operation to perform' },
      layout: { type: 'string', description: 'Optional layout name for action:"add", e.g. "Title and Body"' },
      slide: { type: 'integer', minimum: 1, description: '1-based slide index' },
      ...tabProp,
      title: { type: 'string', description: 'New presentation title for action:"rename"' },
      to: { type: 'string', description: 'Destination for action:"move": "up", "down", "start", "end", or a 1-based slide number' },
    }, ['action']),
    fn('gslides_edit', 'Set or append speaker notes on a slide, or find-and-replace text across the Google Slides deck with export verification.', {
      append_notes: { type: 'boolean', description: 'Append to existing speaker notes instead of replacing them' },
      match_case: { type: 'boolean', description: 'Case-sensitive match for replace' },
      notes: { type: 'string', description: 'Speaker notes text to write on the current or specified slide' },
      replace: { type: 'string', description: 'Exact text to find across the presentation' },
      slide: { type: 'integer', minimum: 1, description: 'Optional 1-based slide number for notes' },
      ...tabProp,
      text: { type: 'string', description: 'Replacement text for replace' },
    }),
  ],
  exec: run,
};
