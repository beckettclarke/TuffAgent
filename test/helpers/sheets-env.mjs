// A stand-in Google Sheets tab for sites/gsheets.js tests: the page state the
// pack reads, a Name Box that follows typed ranges, and per-gid exports
// (a string, or a function of the format: 'tsv', 'csv', 'xlsx').
export function sheetsEnv({ title = 'Book', tabs, activeCell = 'A1', formula = '', exportsByGid = {}, url = 'https://docs.google.com/spreadsheets/d/SHEET123/edit#gid=0' } = {}) {
  const state = {
    title, saving: false, activeCell, formula,
    tabs: tabs || [
      { name: 'Sheet1', gid: '0', active: true, x: 80, y: 780, visible: true },
      { name: 'Summary', gid: '123', active: false, x: 160, y: 780, visible: true },
    ],
    nameBox: { x: 40, y: 120 }, addBtn: { x: 25, y: 780 }, titleBox: { x: 150, y: 30 },
  };
  const log = [];
  let inNameBox = false;
  globalThis.chrome = { tabs: { get: async (id) => ({ id, url }) } };
  const api = {
    agent: { tabId: 5 }, MAC: true,
    resolveTab: async () => 5,
    sleep: async () => {},
    clip: (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || ''),
    click: async (_id, x, y) => {
      log.push({ op: 'click', x, y });
      inNameBox = x === state.nameBox.x && y === state.nameBox.y;
      const tabHit = state.tabs.find((t) => t.x === x && t.y === y);
      if (tabHit) state.tabs.forEach((t) => { t.active = t === tabHit; });
    },
    keys: async (_id, keys) => { log.push({ op: 'keys', keys }); },
    insertText: async (_id, text) => {
      log.push({ op: 'insertText', text });
      if (inNameBox) { state.activeCell = text.toUpperCase(); inNameBox = false; }
    },
    paste: async (_id, payload) => { log.push({ op: 'paste', text: payload.text }); },
    exec: async (name, args) => { log.push({ op: 'exec', name, args }); return { text: 'ok' }; },
    page: async (_id, fn, args = []) => {
      if (fn.name === 'pageSheetState') return structuredClone(state);
      if (fn.name === 'pageExportSheet' || fn.name === 'pageExportSheetBytes') {
        const [, gid, fmt] = args;
        log.push({ op: 'export', gid, fmt });
        const val = exportsByGid[String(gid ?? '0')] ?? '';
        const body = typeof val === 'function' ? val(fmt) : val;
        if (body == null) return { ok: false, status: 404, text: '' };
        return fn.name === 'pageExportSheetBytes' ? { ok: true, status: 200, b64: body } : { ok: true, status: 200, text: body };
      }
      return null;
    },
  };
  return { api, state, log };
}
