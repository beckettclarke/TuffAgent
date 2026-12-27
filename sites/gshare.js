// Sharing a Google Doc, Sheet or Slides deck: all three open the same Share dialog, from Drive.

// The Share dialog as read_page shows it (it is a frame from Drive, so the page's own script can't look inside).
export function parseShareSnapshot(snapshotText) {
  const s = String(snapshotText || '');
  const lines = s.split('\n');
  let access = '', accessRef = null, role = '', roleRef = null, doneRef = null, sawGeneral = false;
  const updating = /\bupdating\b|\bsaving\b/i.test(s);
  const open = /general access|share\s+[“"']|anyone with the link|restricted change general access|copy link/i.test(s);
  for (const line of lines) {
    if (/general access/i.test(line)) sawGeneral = true;
    const m = line.match(/^\s*\[((?:f\d+)?e\d+)\]\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const [, ref, kind, rest] = m;
    const rl = rest.toLowerCase();
    const isCtrl = /^(?:button|combobox|listbox|menuitem|menuitemradio|option|select)$/.test(kind);
    if (!isCtrl) continue;
    if (!accessRef && (/change general access/.test(rl) || (sawGeneral && /"(?:restricted|anyone with the link)\b/.test(rl)))) {
      accessRef = ref;
      if (/anyone with the link/.test(rl)) access = 'anyone';
      else if (/restricted/.test(rl)) access = 'restricted';
    }
    if (!roleRef && (/change role|change link permission|viewer role|commenter role|editor role|role\b/.test(rl) || (access === 'anyone' && /"(?:viewer|commenter|editor)(?:\s+change role)?"/i.test(rl)))) {
      if (/"commenter\b|value="commenter"/.test(rl)) { role = 'commenter'; roleRef = ref; }
      else if (/"editor\b|value="editor"/.test(rl)) { role = 'editor'; roleRef = ref; }
      else if (/"viewer\b|value="viewer"/.test(rl)) { role = 'viewer'; roleRef = ref; }
    }
    if (!doneRef && kind === 'button' && /"(?:done|save)"/i.test(rl)) doneRef = ref;
  }
  return { open: open || !!(accessRef || doneRef), access, accessRef, role, roleRef, doneRef, updating };
}

// The top-right Share button in the title bar.
function pageShareButton() {
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none'; };
  const el = document.getElementById('docs-titlebar-share-client-button')
    || [...document.querySelectorAll('[role=button], button')].find((b) => vis(b) && /^share\b/i.test((b.getAttribute('aria-label') || b.innerText || '').trim()) && b.getBoundingClientRect().top < 120);
  if (!el || !vis(el)) return null;
  const r = el.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, label: (el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').trim() };
}

const ACCESS = { restricted: 'Restricted', anyone: 'Anyone with the link' };
const ROLE = { viewer: 'Viewer', commenter: 'Commenter', editor: 'Editor' };
// An entry of the dialog's open menu: [e775] menuitemradio "Anyone with the link"
const entryRef = (text, label) => new RegExp(`^\\s*\\[((?:f\\d+)?e\\d+)\\] (?:menuitemradio|menuitem|option|radio) "(?:check )?${label}\\b`, 'm').exec(text)?.[1];

// Reads or sets who can open the file with its link. `before` and `after` are the pack's own
// ways to close open menus and to give the file the keyboard back.
export async function shareFile(tool, a, api, id, { before = async () => {}, after = async () => {} } = {}) {
  const { sleep } = api, now = () => performance.now();
  const wantAccess = a.access != null ? String(a.access).trim().toLowerCase() : null;
  const wantRole = a.role != null ? String(a.role).trim().toLowerCase() : null;
  if (wantAccess && !ACCESS[wantAccess]) throw new Error(`${tool} access must be "restricted" or "anyone". Nothing was changed.`);
  if (wantRole && !ROLE[wantRole]) throw new Error(`${tool} role must be "viewer", "commenter", or "editor". Nothing was changed.`);
  if (wantAccess === 'restricted' && wantRole) throw new Error(`${tool} role only applies when access is "anyone" (not "restricted"). Nothing was changed.`);
  const access = wantAccess || (wantRole ? 'anyone' : null);
  const view = async () => (await api.exec('read_page', { mode: 'interactive', viewport_only: true, max_chars: 20000, tab_id: id }).catch(() => null))?.text || '';
  // The dialog, once `ready` holds, or as it last was when the time is up.
  const until = async (ready, ms = 5000) => {
    const end = now() + ms;
    for (;;) {
      const st = parseShareSnapshot(await view());
      if (ready(st) || now() >= end) return st;
      await sleep(200);
    }
  };
  // Opens one of the dialog's two menus and picks an entry. The menu takes a moment to come,
  // and longer on a slow connection.
  const pick = async (ref, label) => {
    await api.exec('click', { ref, tab_id: id });
    for (let i = 0; i < 20; i++) {
      await sleep(200);
      const entry = entryRef(await view(), label);
      if (entry) { await api.exec('click', { ref: entry, tab_id: id }); return; }
    }
    throw new Error(`The Share dialog's menu did not show “${label}”.`);
  };
  const close = async (st) => {
    if (st?.doneRef) await api.exec('click', { ref: st.doneRef, tab_id: id }).catch(() => {});
    else await api.keys(id, 'Escape').catch(() => {});
    await sleep(250);
    await after().catch(() => {});
  };

  await before();
  const button = await api.page(id, pageShareButton).catch(() => null);
  if (button) await api.click(id, button.x, button.y);
  else await api.exec('click', { target: 'Share', tab_id: id });
  let st = await until((s) => s.open && !s.updating && s.access && (s.access !== 'anyone' || s.role), 6000);
  if (!st.open) throw new Error('The Share dialog did not open. Click the Share button directly and retry.');
  const changed = [];
  try {
    if (access) {
      if (st.access !== access) {
        if (!st.accessRef) throw new Error('Could not find the General access control in the Share dialog.');
        await pick(st.accessRef, ACCESS[access]);
        st = await until((s) => !s.updating && s.access === access && (access !== 'anyone' || s.role));
        if (st.access !== access) throw new Error(`General access in the Share dialog still shows "${st.access || 'unknown'}" instead of "${access}".`);
        changed.push('access');
      }
      if (wantRole && st.role !== wantRole) {
        if (!st.roleRef) throw new Error('Could not find the role menu (Viewer/Commenter/Editor) in the Share dialog.');
        await pick(st.roleRef, ROLE[wantRole]);
        st = await until((s) => !s.updating && s.role === wantRole);
        if (st.role !== wantRole) throw new Error(`Link role in the Share dialog still shows "${st.role || 'unknown'}" instead of "${wantRole}".`);
        changed.push('role');
      }
    }
    await close(st);
  } catch (e) {
    for (let i = 0; i < 2; i++) { await api.keys(id, 'Escape').catch(() => {}); await sleep(120); }
    throw changed.length ? new Error(`${e.message} General access was already set to "${access}".`) : e;
  }
  const url = String((await chrome.tabs.get(id).catch(() => null))?.url || '').match(/^https:\/\/docs\.google\.com\/\w+\/(?:u\/\d+\/)?d\/[\w-]+/)?.[0].replace(/\/u\/\d+\//, '/');
  const role = st.access === 'anyone' ? st.role || wantRole || '' : '';
  return {
    text: `${!access ? 'Share settings' : changed.length ? 'Updated Share settings' : 'Already matched Share settings'} (verified in Share dialog): General access = ${st.access || 'unknown'}${role ? `, role = ${role}` : ''}.${st.access === 'anyone' && url ? ` Link: ${url}/edit?usp=sharing` : ''} (The Share button's own tooltip can lag behind the dialog.)`,
    label: `${access ? 'Sharing:' : 'Checked sharing:'} ${st.access || '?'}${role ? ` (${role})` : ''}`,
  };
}

export const shareTool = (name) => ({
  type: 'function',
  function: {
    name,
    description: 'Read or set who can open this file with its link (Restricted, or Anyone with the link as viewer, commenter or editor), checked in the Share dialog. Returns the link.',
    parameters: { type: 'object', required: [], properties: {
      access: { type: 'string', enum: ['restricted', 'anyone'], description: 'General access: "restricted" or "anyone" (Anyone with the link). Omit both access and role to read current settings.' },
      role: { type: 'string', enum: ['viewer', 'commenter', 'editor'], description: 'Role when access is "anyone" (implies access:"anyone" if access is omitted)' },
    } },
  },
});
