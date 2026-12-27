// Notion site pack (trusted CDP input in Chrome, the page script's in Firefox).
// Notion renders pages as deeply nested [data-block-id] React trees, toggles
// and inline databases. This pack extracts structured Markdown (breadcrumbs,
// properties, headings, to-dos, lists, code and databases), appends or edits
// blocks with readback, toggles to-dos, and jumps to pages via Quick Find.

const NOTION_RE = /^https:\/\/(?:www\.)?notion\.so\/|^https:\/\/[a-z0-9-]+\.notion\.site\//i;

export function parseNotionUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return { valid: false, pageId: null, viewId: null, workspace: '' }; }
  if (!NOTION_RE.test(u.href)) return { valid: false, pageId: null, viewId: null, workspace: '' };
  const parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  const peek = u.searchParams.get('p');
  const idFrom = (s) => {
    const m = /([0-9a-f]{32})$/i.exec(String(s || '').replace(/-/g, ''));
    return m ? m[1].toLowerCase() : null;
  };
  const pageId = idFrom(peek) || idFrom(parts.at(-1)) || null;
  const viewId = idFrom(u.searchParams.get('v'));
  const workspace = u.hostname.endsWith('.notion.site') ? u.hostname.replace(/\.notion\.site$/i, '') : (parts.length > 1 ? parts[0] : '');
  return { valid: true, pageId, viewId, workspace };
}

const clip = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

export function formatNotionPage(data, { query = '', offset = 0, maxChars = 14000 } = {}) {
  if (!data) return '(could not read Notion page)';
  const lines = [];
  if (data.breadcrumbs?.length) lines.push(`Path: ${data.breadcrumbs.join(' / ')}`);
  lines.push(`# ${data.title || 'Untitled'}`);
  if (data.properties?.length) {
    lines.push('');
    lines.push('Properties:');
    for (const p of data.properties) {
      lines.push(`  ${p.name}: ${p.value || '(empty)'}`);
    }
  }
  lines.push('');
  const blocks = Array.isArray(data.blocks) ? data.blocks : [];
  if (!blocks.length) {
    lines.push('(empty page)');
  } else {
    blocks.forEach((b, i) => {
      const idx = b.index || (i + 1);
      const t = (b.text || '').trim();
      switch (b.kind) {
        case 'heading1': lines.push(`[${idx}] # ${t}`); break;
        case 'heading2': lines.push(`[${idx}] ## ${t}`); break;
        case 'heading3': lines.push(`[${idx}] ### ${t}`); break;
        case 'todo': lines.push(`[${idx}] - [${b.checked ? 'x' : ' '}] ${t}`); break;
        case 'bullet': lines.push(`[${idx}] - ${t}`); break;
        case 'numbered': lines.push(`[${idx}] 1. ${t}`); break;
        case 'toggle': lines.push(`[${idx}] ${b.expanded ? '▾' : '▸'} ${t}`); break;
        case 'quote': lines.push(`[${idx}] > ${t}`); break;
        case 'callout': lines.push(`[${idx}] [callout] ${t}`); break;
        case 'code': lines.push(`[${idx}] \`\`\`${b.lang || ''}\n${b.text || ''}\n\`\`\``); break;
        case 'divider': lines.push(`[${idx}] ---`); break;
        case 'page_link': lines.push(`[${idx}] [page] ${t}`); break;
        case 'table':
          lines.push(`[${idx}] Table${b.title ? `: ${b.title}` : ''}`);
          if (b.headers?.length) lines.push(`  | ${b.headers.join(' | ')} |`);
          for (const row of (b.rows || []).slice(0, 40)) {
            lines.push(`  | ${row.join(' | ')} |`);
          }
          if ((b.rows || []).length > 40) lines.push(`  … (+${b.rows.length - 40} more rows)`);
          break;
        default:
          if (t) lines.push(`[${idx}] ${t}`);
          break;
      }
    });
  }

  let full = lines.join('\n').trimEnd();
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) {
    const hits = full.split('\n').filter((l) => terms.every((t) => l.toLowerCase().includes(t)));
    if (!hits.length) return `(no lines matched "${query}" on "${data.title || 'Untitled'}")`;
    full = hits.join('\n');
  }
  const start = Math.max(0, Math.floor(+offset || 0));
  const slice = full.slice(start, start + maxChars);
  const more = full.length - (start + slice.length);
  return more > 0 ? `${slice}\n… (${more} more chars; pass offset:${start + slice.length} or query)` : slice;
}

// ── Page-side DOM helpers (run inside the Notion tab via api.page) ──

function pageNotionRead() {
  const txt = (el) => (el?.innerText || el?.textContent || '').replace(/\u200B/g, '').replace(/\r\n?/g, '\n').trim();
  const visible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden';
  };
  const center = (el) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + Math.min(r.width / 2, 120)), y: Math.round(r.top + Math.min(r.height / 2, 20)) };
  };

  const breadcrumbs = [...document.querySelectorAll('.notion-topbar [role="button"], .notion-topbar a')]
    .filter(visible)
    .map(txt)
    .filter((s) => s && s.length < 60 && !/^(Share|Updates|Favorite|More|Search|Comments)$/i.test(s))
    .slice(0, 8);

  const titleEl = document.querySelector('.notion-page-block h1[contenteditable], .notion-page-block [placeholder="Untitled"], h1.notranslate[contenteditable="true"], [data-content-editable-root="true"][placeholder="Untitled"]');
  const title = txt(titleEl) || document.title.replace(/\s*\|\s*Notion$/i, '').trim() || 'Untitled';
  const titleBox = titleEl && visible(titleEl) ? center(titleEl) : null;

  const properties = [];
  for (const row of document.querySelectorAll('[data-testid="property-row"], .notion-page-details-controls [role="row"], div[role="table"] [role="row"]')) {
    if (row.closest('.notion-page-content')) continue;
    const cells = [...row.querySelectorAll('[role="cell"], [role="rowheader"], :scope > div')].filter(visible);
    if (cells.length >= 2) {
      const name = txt(cells[0]);
      const value = txt(cells[1]);
      if (name && name.length < 60 && !properties.some((p) => p.name === name)) {
        properties.push({ name, value, ...center(cells[1]) });
      }
    }
  }

  const root = document.querySelector('.notion-page-content') || document.querySelector('.notion-frame main') || document.body;
  const blockNodes = [...root.querySelectorAll('[data-block-id]')].filter((el) => {
    if (!visible(el)) return false;
    // Skip nested blocks inside a database collection view (read as table rows instead).
    const parentCol = el.parentElement?.closest('.notion-collection_view-block, .notion-collection_view_page-block');
    return !parentCol;
  });

  const ownBlockText = (el) => {
    const leaf = el.querySelector(':scope > div [contenteditable="true"], :scope [data-content-editable-leaf="true"]');
    if (leaf && !leaf.closest('[data-block-id]')?.isSameNode(el) === false) return txt(leaf);
    // Collect direct text excluding nested [data-block-id] descendants.
    const clone = el.cloneNode(true);
    clone.querySelectorAll('[data-block-id]').forEach((d) => d.remove());
    return (clone.innerText || clone.textContent || '').replace(/\u200B/g, '').trim();
  };

  const blocks = [];
  for (const el of blockNodes) {
    const cls = typeof el.className === 'string' ? el.className : '';
    const blockId = el.getAttribute('data-block-id') || '';
    const r = el.getBoundingClientRect();
    let kind = 'text';
    if (/notion-header-block/.test(cls)) kind = 'heading1';
    else if (/notion-sub_header-block/.test(cls)) kind = 'heading2';
    else if (/notion-sub_sub_header-block/.test(cls)) kind = 'heading3';
    else if (/notion-to_do-block/.test(cls)) kind = 'todo';
    else if (/notion-bulleted_list-block/.test(cls)) kind = 'bullet';
    else if (/notion-numbered_list-block/.test(cls)) kind = 'numbered';
    else if (/notion-toggle-block/.test(cls)) kind = 'toggle';
    else if (/notion-quote-block/.test(cls)) kind = 'quote';
    else if (/notion-callout-block/.test(cls)) kind = 'callout';
    else if (/notion-code-block/.test(cls)) kind = 'code';
    else if (/notion-divider-block/.test(cls)) kind = 'divider';
    else if (/notion-collection_view/.test(cls)) kind = 'table';
    else if (/notion-page-block/.test(cls)) kind = 'page_link';

    if (kind === 'table') {
      const tblTitle = txt(el.querySelector('.notion-collection-view-select, h2, h3, [placeholder="Untitled"]'));
      const headers = [...el.querySelectorAll('.notion-table-view-header-cell, [role="columnheader"]')].map(txt).filter(Boolean);
      const rows = [...el.querySelectorAll('.notion-collection-item, [role="row"]')].map((row) => {
        const cells = [...row.querySelectorAll('.notion-table-view-cell, [role="cell"]')].map((c) => txt(c).replace(/\n+/g, ' '));
        return cells.length ? cells : null;
      }).filter(Boolean);
      blocks.push({ index: blocks.length + 1, blockId, kind, title: tblTitle, headers, rows, x: Math.round(r.left + 40), y: Math.round(r.top + 16) });
      continue;
    }

    const text = kind === 'divider' ? '' : ownBlockText(el);
    if (kind === 'text' && !text) continue;
    const rec = {
      index: blocks.length + 1,
      blockId,
      kind,
      text,
      x: Math.round(r.left + Math.min(r.width / 2, 120)),
      y: Math.round(r.top + Math.min(r.height / 2, 16)),
    };
    if (kind === 'todo') {
      const cb = el.querySelector('input[type="checkbox"], [role="checkbox"]');
      rec.checked = !!(cb?.checked || cb?.getAttribute('aria-checked') === 'true' || el.querySelector('svg.check'));
      if (cb) rec.checkBox = center(cb);
    }
    if (kind === 'toggle') {
      const btn = el.querySelector('[role="button"]');
      rec.expanded = btn?.getAttribute('aria-expanded') === 'true';
      if (btn) rec.toggleBox = center(btn);
    }
    blocks.push(rec);
    if (blocks.length >= 200) break;
  }

  const contentRect = root.getBoundingClientRect();
  const lastBlock = blocks.at(-1);
  // The read stops at 200 blocks; what is appended goes after the page's own last one.
  const lastNode = blocks.length >= 200 ? blockNodes.at(-1) : null;
  const appendBox = lastBlock
    ? { blockId: lastNode?.getAttribute('data-block-id') || lastBlock.blockId, afterBlock: true }
    : contentRect.width > 20 ? { x: Math.round(contentRect.left + 80), y: Math.round(contentRect.top + 40), afterBlock: false } : null;

  return { breadcrumbs, title, titleBox, properties, blocks, appendBox };
}

// Brings one part of a block (or the title) into view and says where to press it.
// Reads give places as the page was then; a press off the screen goes nowhere.
function pageNotionPoint(blockId, part) {
  const visible = (el) => { const r = el?.getBoundingClientRect(); return !!r && r.width > 1 && r.height > 1; };
  let el = null, dy = 16;
  if (part === 'title') el = document.querySelector('.notion-page-block h1[contenteditable], .notion-page-block [placeholder="Untitled"], h1.notranslate[contenteditable="true"], [data-content-editable-root="true"][placeholder="Untitled"]');
  else {
    el = [...document.querySelectorAll('[data-block-id]')].find((b) => b.getAttribute('data-block-id') === blockId && visible(b)) || null;
    if (el && part === 'check') el = el.querySelector('input[type="checkbox"], [role="checkbox"]');
    if (el && part === 'toggle') el = el.querySelector('[role="button"]');
  }
  if (!visible(el)) return null;
  if (part !== 'text') dy = 20;
  el.scrollIntoView({ block: el.getBoundingClientRect().height > innerHeight * 0.8 ? 'start' : 'center', inline: 'nearest', behavior: 'instant' });
  // A block taller than the window starts under Notion's own top bar.
  const at = () => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + Math.min(r.width / 2, 120)), y: Math.round(r.top + Math.min(r.height / 2, dy)) }; };
  let p = at();
  if (p.y < 60) { const sc = el.closest('.notion-scroller') || document.scrollingElement; sc?.scrollBy({ top: p.y - 120, behavior: 'instant' }); p = at(); }
  return p.x >= 0 && p.y >= 0 && p.x < innerWidth && p.y < innerHeight ? p : null;
}
// Whether the caret is in that block: select-all anywhere else takes the whole page.
function pageNotionCaretIn(blockId) {
  const node = getSelection()?.anchorNode;
  const el = node?.nodeType === 1 ? node : node?.parentElement;
  const mine = (e) => e?.closest?.('[data-block-id]')?.getAttribute('data-block-id') === blockId;
  return mine(el) || mine(document.activeElement);
}

// The blocks Notion shows as selected (Escape in a block selects that block).
function pageNotionSelected() {
  return [...new Set([...document.querySelectorAll('.notion-selectable-halo')].filter((h) => h.getBoundingClientRect().width > 1).map((h) => h.closest('[data-block-id]')?.getAttribute('data-block-id')).filter(Boolean))];
}

function pageNotionQuickFindState() {
  const input = document.querySelector('.notion-quick-find-menu input, [role="dialog"] input[placeholder*="Search" i], input[aria-label*="Search" i]');
  if (!input || input.getBoundingClientRect().width < 2) return null;
  const dlg = input.closest('[role="dialog"], .notion-quick-find-menu') || document;
  const ir = input.getBoundingClientRect();
  const items = [...dlg.querySelectorAll('[role="option"], [role="button"]')]
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 40 && r.height > 16 && !el.contains(input);
    })
    .slice(0, 12)
    .map((el) => {
      const r = el.getBoundingClientRect();
      return {
        title: (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim(),
        x: Math.round(r.left + Math.min(r.width / 2, 140)),
        y: Math.round(r.top + r.height / 2),
      };
    })
    .filter((it) => it.title);
  return {
    input: { x: Math.round(ir.left + Math.min(ir.width / 2, 120)), y: Math.round(ir.top + ir.height / 2), value: input.value || '' },
    items,
  };
}

// ── Pack orchestration ──

async function press(api, id, blockId, part, what) {
  const p = await api.page(id, pageNotionPoint, [blockId, part]);
  if (!p) throw new Error(`Could not bring ${what} into view, so nothing was clicked or changed. notion_read again.`);
  await api.click(id, p.x, p.y);
}

// Text or Markdown put where the caret is.
async function putText(api, id, a) {
  if (a.markdown != null && api.paste && api.mdToHtml) await api.paste(id, { html: api.mdToHtml(String(a.markdown)), text: String(a.markdown) });
  else await api.insertText(id, String(a.markdown ?? a.text));
}

// A new block beside `hit`: the caret goes to that end of it, Enter makes the block.
async function insertBeside(api, id, a, hit, mod) {
  const after = a.action === 'insert_after';
  if (!String(a.markdown ?? a.text ?? '').trim()) throw new Error(`notion_write action:"${a.action}" needs markdown or text.`);
  // Enter types a line in a code block, opens a page link, and goes inside an open toggle.
  if (['code', 'divider', 'page_link', 'table'].includes(hit.kind) || (after && hit.kind === 'toggle' && hit.expanded)) {
    throw new Error(`Block [${hit.index}] is ${hit.kind === 'toggle' ? 'an open toggle' : `a ${hit.kind.replace('_', ' ')}`}, which text cannot be put ${after ? 'after' : 'before'} from the keyboard. Use the block ${after ? 'below it with action:"insert_before"' : 'above it with action:"insert_after"'}. Nothing was changed.`);
  }
  await press(api, id, hit.blockId, 'text', `block [${hit.index}]`);
  await api.sleep(80);
  if (!await api.page(id, pageNotionCaretIn, [hit.blockId])) throw new Error(`Block [${hit.index}] did not take the caret, so nothing was inserted.`);
  if (hit.text) {
    await api.keys(id, `${mod}+a`);
    await api.keys(id, after ? 'ArrowRight' : 'ArrowLeft');
  }
  await api.keys(id, 'Enter');
  await api.sleep(100);
  // Enter at the start pushes the block down and leaves the caret in it.
  if (!after) await api.keys(id, 'ArrowUp');
  await api.sleep(60);
  await putText(api, id, a);
  await api.sleep(300);
  const blocks = (await api.page(id, pageNotionRead))?.blocks || [];
  const at = blocks.findIndex((b) => b.blockId === hit.blockId);
  const probe = String(a.markdown ?? a.text).replace(/^[\s#>*+-]+(?:\[[ x]\]\s*)?/i, '').split('\n')[0].replace(/[*_`~[\]]+/g, '').trim().slice(0, 40);
  const seen = blocks.findIndex((b, i) => (after ? i > at : i < at || at < 0) && (b.text || '').includes(probe));
  const kept = !hit.text || blocks.some((b) => b.text === hit.text);
  return {
    text: seen >= 0 && kept
      ? `Inserted ${after ? 'after' : 'before'} block [${hit.index}] "${clip(hit.text, 50)}"; the new text is block [${blocks[seen].index}]. Read back.`
      : `Typed the new text ${after ? 'after' : 'before'} block [${hit.index}], but ${kept ? 'it was not read back there' : `that block no longer reads "${clip(hit.text, 50)}"`}: call notion_read before going on (${mod}+z undoes it).`,
    label: 'Inserted in Notion',
  };
}

async function deleteBlock(api, id, hit, mod) {
  // A page link's block is the page itself, and a table's is its whole database.
  if (['page_link', 'table', 'divider'].includes(hit.kind)) throw new Error(`Block [${hit.index}] is a ${hit.kind.replace('_', ' ')}: delete it on the page itself${hit.kind === 'divider' ? '' : ' (that would delete everything in it)'}. Nothing was changed.`);
  if (api.askMode?.() && api.askMode() !== 'off' && api.askUser) await api.askUser(id, `Delete the Notion block “${clip(hit.text || hit.kind, 60)}” and anything nested in it`, 'The user denied deleting the block, so nothing was changed.');
  await press(api, id, hit.blockId, 'text', `block [${hit.index}]`);
  await api.sleep(80);
  if (!await api.page(id, pageNotionCaretIn, [hit.blockId])) throw new Error(`Block [${hit.index}] did not take the caret, so nothing was deleted.`);
  await api.keys(id, 'Escape');
  await api.sleep(120);
  const picked = await api.page(id, pageNotionSelected) || [];
  if (picked.length !== 1 || picked[0] !== hit.blockId) throw new Error(`Notion did not select just block [${hit.index}], so nothing was deleted.`);
  await api.keys(id, 'Backspace');
  await api.sleep(300);
  const blocks = (await api.page(id, pageNotionRead))?.blocks || [];
  if (blocks.some((b) => b.blockId === hit.blockId)) throw new Error(`Pressed Backspace on block [${hit.index}], but it is still on the page. Call notion_read before trying again.`);
  return { text: `Deleted block [${hit.index}] "${clip(hit.text, 60)}" (${blocks.length} blocks now; the ones after it moved up). ${mod}+z undoes it.`, label: `Deleted block #${hit.index}` };
}

async function run(name, a, api) {
  const id = await api.resolveTab(a);
  const tab = await chrome.tabs.get(id);
  if (!NOTION_RE.test(tab.url || '')) {
    throw new Error('This tab is not open on Notion.');
  }
  const mod = api.MAC ? 'Meta' : 'Control';

  switch (name) {
    case 'notion_read': {
      const maxChars = Math.max(500, Math.min(40000, Math.floor(+a.max_chars || 14000)));
      const offset = Math.max(0, Math.floor(+a.offset || 0));
      let data = await api.page(id, pageNotionRead);
      if (a.expand_toggles && data?.blocks?.length) {
        const collapsed = data.blocks.filter((b) => b.kind === 'toggle' && !b.expanded && b.toggleBox);
        for (const t of collapsed.slice(0, 10)) {
          await press(api, id, t.blockId, 'toggle', `toggle [${t.index}]`);
          await api.sleep(150);
        }
        if (collapsed.length) data = await api.page(id, pageNotionRead);
      }
      const text = formatNotionPage(data, { query: a.query || '', offset, maxChars });
      return { text, label: `Read Notion “${api.clip(data?.title || 'page', 30)}”` };
    }

    case 'notion_write': {
      const action = String(a.action || '').toLowerCase();
      if (!['append', 'delete_block', 'insert_after', 'insert_before', 'replace_block', 'toggle_todo', 'set_title'].includes(action)) {
        throw new Error('notion_write action must be "append", "delete_block", "insert_after", "insert_before", "replace_block", "toggle_todo", or "set_title".');
      }
      const data = await api.page(id, pageNotionRead);
      if (action === 'set_title') {
        const title = String(a.text ?? '').trim();
        if (!title) throw new Error('notion_write action:"set_title" needs text.');
        if (!data?.titleBox) throw new Error('Could not find the editable Notion page title.');
        await press(api, id, '', 'title', 'the page title');
        await api.sleep(80);
        await api.keys(id, `${mod}+a`);
        await api.insertText(id, title);
        await api.keys(id, 'Enter');
        await api.sleep(250);
        const after = await api.page(id, pageNotionRead);
        const ok = after?.title === title;
        return {
          text: `Set Notion page title to "${after?.title || title}".${ok ? ' Read back.' : ` Warning: title reads "${after?.title || ''}".`}`,
          label: `Titled “${api.clip(title, 28)}”`,
        };
      }

      if (action === 'append') {
        const md = a.markdown != null ? String(a.markdown) : null;
        const plain = a.text != null ? String(a.text) : null;
        if (md == null && plain == null) throw new Error('notion_write action:"append" needs markdown or text.');
        if (!data?.appendBox) throw new Error('Could not find the Notion page content area to append to.');
        if (data.appendBox.afterBlock) await press(api, id, data.appendBox.blockId, 'text', 'the end of the page');
        else await api.click(id, data.appendBox.x, data.appendBox.y);
        await api.sleep(80);
        if (data.appendBox.afterBlock) {
          await api.keys(id, api.MAC ? 'Meta+ArrowDown' : 'Control+End');
          await api.keys(id, 'Enter');
          await api.sleep(80);
        }
        const payload = md ?? plain;
        if (md != null && api.paste && api.mdToHtml) {
          await api.paste(id, { html: api.mdToHtml(md), text: md });
        } else {
          await api.insertText(id, payload);
        }
        await api.sleep(300);
        const after = await api.page(id, pageNotionRead);
        const probe = payload.replace(/[#*_`>\-\[\]]+/g, '').trim().split('\n')[0]?.slice(0, 50) || '';
        const landed = !probe || (after?.blocks || []).some((b) => (b.text || '').includes(probe));
        return {
          text: `Appended content to "${after?.title || data.title}" (${after?.blocks?.length || 0} blocks now).${landed ? ' Read back from page.' : ' Warning: appended text was not read back.'}`,
          label: 'Appended to Notion',
        };
      }

      // Locate the block to work on
      const blocks = data?.blocks || [];
      let hit = null;
      if (a.block != null) {
        hit = blocks.find((b) => b.index === Math.floor(+a.block));
        if (!hit) throw new Error(`Block #${a.block} is out of range (page has ${blocks.length} blocks).`);
      } else if (a.match) {
        const want = String(a.match).trim().toLowerCase();
        const matches = blocks.filter((b) => (b.text || '').toLowerCase().includes(want) && (action !== 'toggle_todo' || b.kind === 'todo'));
        if (!matches.length) throw new Error(`No ${action === 'toggle_todo' ? 'to-do ' : ''}block matched "${a.match}".`);
        if (matches.length > 1) {
          throw new Error(`${matches.length} blocks matched "${a.match}" — pass block index:\n${matches.slice(0, 6).map((m) => `[${m.index}] ${clip(m.text, 70)}`).join('\n')}`);
        }
        hit = matches[0];
      } else {
        throw new Error(`notion_write action:"${action}" needs block (1-based index) or match (unique text in the block).`);
      }

      if (action === 'delete_block') return deleteBlock(api, id, hit, mod);
      if (action.startsWith('insert_')) return insertBeside(api, id, { ...a, action }, hit, mod);
      if (action === 'toggle_todo') {
        if (hit.kind !== 'todo' || !hit.checkBox) throw new Error(`Block [${hit.index}] is not a to-do checkbox.`);
        if (a.checked != null && hit.checked === !!a.checked) {
          return { text: `To-do [${hit.index}] "${clip(hit.text, 60)}" is already ${hit.checked ? 'checked' : 'unchecked'}.`, label: 'To-do already set' };
        }
        await press(api, id, hit.blockId, 'check', `to-do [${hit.index}]`);
        await api.sleep(200);
        const after = await api.page(id, pageNotionRead);
        const now = (after?.blocks || []).find((b) => b.blockId === hit.blockId) || (after?.blocks || []).find((b) => b.index === hit.index);
        return {
          text: `To-do [${hit.index}] "${clip(hit.text, 60)}" is now ${now?.checked ? 'checked' : 'unchecked'}.`,
          label: `${now?.checked ? 'Checked' : 'Unchecked'} to-do`,
        };
      }

      // replace_block
      const md = a.markdown != null ? String(a.markdown) : null;
      const plain = a.text != null ? String(a.text) : null;
      if (md == null && plain == null) throw new Error('notion_write action:"replace_block" needs text or markdown.');
      await press(api, id, hit.blockId, 'text', `block [${hit.index}]`);
      await api.sleep(80);
      if (!await api.page(id, pageNotionCaretIn, [hit.blockId])) throw new Error(`Block [${hit.index}] did not take the caret, so nothing was replaced.`);
      // In an empty block select-all takes the whole page.
      if (hit.text) await api.keys(id, `${mod}+a`);
      const payload = md ?? plain;
      if (md != null && api.paste && api.mdToHtml) {
        await api.paste(id, { html: api.mdToHtml(md), text: md });
      } else if (payload) {
        await api.insertText(id, payload);
      } else {
        await api.keys(id, 'Backspace');
      }
      await api.sleep(250);
      const after = await api.page(id, pageNotionRead);
      const now = (after?.blocks || []).find((b) => b.blockId === hit.blockId) || (after?.blocks || []).find((b) => b.index === hit.index);
      return {
        text: `Updated block [${hit.index}]: now reads "${clip(now?.text || '', 120)}".`,
        label: `Updated block #${hit.index}`,
      };
    }

    case 'notion_navigate': {
      const q = String(a.query || '').trim();
      if (!q) throw new Error('notion_navigate needs query (the page title to open).');
      await api.keys(id, `${mod}+p`);
      await api.sleep(300);
      let qf = await api.page(id, pageNotionQuickFindState);
      if (!qf) throw new Error('Could not open Notion Quick Find (Cmd/Ctrl+P).');
      await api.click(id, qf.input.x, qf.input.y);
      await api.keys(id, `${mod}+a`);
      await api.insertText(id, q);
      await api.sleep(450);
      qf = await api.page(id, pageNotionQuickFindState);
      const items = qf?.items || [];
      if (!items.length) {
        await api.keys(id, 'Escape');
        throw new Error(`Quick Find returned no Notion pages for "${q}".`);
      }
      const ql = q.toLowerCase();
      const pick = items.find((it) => it.title.toLowerCase() === ql) || items.find((it) => it.title.toLowerCase().includes(ql)) || items[0];
      await api.click(id, pick.x, pick.y);
      await api.sleep(500);
      const pageData = await api.page(id, pageNotionRead);
      return {
        text: formatNotionPage(pageData, { maxChars: 14000 }),
        label: `Opened Notion “${api.clip(pageData?.title || pick.title, 28)}”`,
      };
    }

    default:
      throw new Error(`Unknown Notion tool ${name}`);
  }
}

const fn = (name, description, properties, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

const tabProp = { tab_id: { type: 'integer', description: 'Optional tab id; defaults to current tab' } };

export default {
  id: 'notion',
  title: 'Notion',
  match: (url) => NOTION_RE.test(String(url || '')),
  finalCheck: 'notion_read',
  prompt: `Notion tools are loaded:
- Read the open Notion page cleanly as numbered Markdown blocks, properties and inline databases with notion_read (pass expand_toggles:true to expand collapsed toggles).
- Append formatted content, insert it before or after a block, replace or delete a block, toggle a to-do or rename the page with notion_write(action:"append", markdown:"- [ ] Task") or notion_write(action:"toggle_todo", checked:true, match:"Task").
- Jump directly to another workspace page with notion_navigate(query:"Q2 Roadmap").`,
  icon(name, a = {}) {
    switch (name) {
      case 'notion_read': return 'file-text';
      case 'notion_write': return a.action === 'toggle_todo' ? 'list-todo' : a.action === 'set_title' ? 'type' : a.action === 'delete_block' ? 'trash-2' : 'square-pen';
      case 'notion_navigate': return 'compass';
      default: return 'file-text';
    }
  },
  preLabel(name, a = {}) {
    switch (name) {
      case 'notion_read': return 'Reading Notion page';
      case 'notion_write': return a.action === 'toggle_todo' ? 'Toggling Notion to-do' : a.action === 'set_title' ? 'Renaming Notion page' : 'Editing Notion page';
      case 'notion_navigate': return a.query ? `Opening Notion “${a.query}”` : 'Navigating Notion';
      default: return name;
    }
  },
  tools: [
    fn('notion_read', 'Read the open Notion page as structured Markdown with breadcrumbs, database properties, numbered blocks (headings, to-dos, lists, toggles, code) and inline tables.', {
      expand_toggles: { type: 'boolean', description: 'Expand collapsed toggle blocks before reading (default false)' },
      max_chars: { type: 'integer', description: 'Character cap (default 14000, max 40000)' },
      offset: { type: 'integer', minimum: 0, description: 'Start reading at this character offset' },
      query: { type: 'string', description: 'Optional space-separated terms to filter output lines' },
      ...tabProp,
    }),
    fn('notion_write', 'Append Markdown/text to the Notion page, insert it before or after a block, replace or delete a block, check/uncheck a to-do item, or set the page title, with readback.', {
      action: { type: 'string', enum: ['append', 'delete_block', 'insert_after', 'insert_before', 'replace_block', 'toggle_todo', 'set_title'], description: 'Edit action to perform' },
      block: { type: 'integer', minimum: 1, description: '1-based block index from notion_read (every action but append and set_title)' },
      checked: { type: 'boolean', description: 'Desired state for action:"toggle_todo" (omit to toggle)' },
      markdown: { type: 'string', description: 'Formatted Markdown for append, insert_* or replace_block' },
      match: { type: 'string', description: 'Unique text inside the target block, in place of block' },
      ...tabProp,
      text: { type: 'string', description: 'Plain text for append, insert_*, replace_block, or set_title' },
    }, ['action']),
    fn('notion_navigate', 'Jump directly to another Notion page using Quick Find (Cmd/Ctrl+P) and return its structured content.', {
      query: { type: 'string', description: 'Page title or search text' },
      ...tabProp,
    }, ['query']),
  ],
  exec: run,
};
