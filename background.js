// The agent loop lives in the side panel (no message hops = lower latency).
// The worker only wires the toolbar button to the panel, starts scheduled tasks, and
// holds the optional companion's connection (companionbg.js; Firefox lists it in the manifest).
if (typeof importScripts === 'function') importScripts('companionbg.js');

// After an update to a public release the panel shows a one-line "what's new" note until
// dismissed. Lettered builds between releases ("version" with a fourth number) don't, since
// CHANGELOG.md only has releases.
chrome.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  if (reason !== 'update') return;
  const { version, version_name } = chrome.runtime.getManifest();
  if (version.split('.').length > 3) return;
  const to = version_name || version;
  if (previousVersion && previousVersion !== version) chrome.storage.local.set({ whatsNew: { from: previousVersion, to } }).catch(() => {});
});
if (chrome.sidePanel) {
  const enablePanel = () => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  chrome.runtime.onInstalled.addListener(enablePanel);
  chrome.runtime.onStartup.addListener(enablePanel);
  enablePanel();
} else {
  // Firefox: the panel is a sidebar, toggled from the toolbar button (or its shortcut).
  chrome.action.onClicked.addListener(() => browser.sidebarAction.toggle());
}

// Right-click "Ask TuffAgent about this selection / link / image / page": opens
// the panel and leaves what was clicked in storage.session ("handoff"); the
// panel puts it in the composer (inputs.js handoffText) without sending it.
// Firefox names the API menus; contextMenus is its alias there.
const menus = globalThis.browser?.menus || chrome.contextMenus;
const MENU = [
  ['ask-selection', 'Ask TuffAgent about this selection', ['selection']],
  ['ask-link', 'Ask TuffAgent about this link', ['link']],
  ['ask-image', 'Ask TuffAgent about this image', ['image']],
  ['ask-page', 'Ask TuffAgent about this page', ['page']],
];
function makeMenus() {
  if (!menus) return;
  // Items outlive the worker (Chrome) but not always the event page (Firefox): make them afresh.
  Promise.resolve(menus.removeAll()).catch(() => {}).then(() => {
    for (const [id, title, contexts] of MENU) {
      try { menus.create({ id, title, contexts, documentUrlPatterns: ['http://*/*', 'https://*/*', 'file:///*'] }, () => void chrome.runtime.lastError); } catch {}
    }
  });
}
if (menus) {
  chrome.runtime.onInstalled.addListener(makeMenus);
  chrome.runtime.onStartup.addListener(makeMenus);
  menus.onClicked.addListener((info, tab) => {
    // Opening the panel needs the click's user gesture: before anything is awaited.
    try {
      if (chrome.sidePanel?.open) chrome.sidePanel.open({ windowId: tab?.windowId }).catch(() => {});
      else globalThis.browser?.sidebarAction?.open?.().catch?.(() => {});
    } catch {}
    const kind = String(info.menuItemId).replace(/^ask-/, '');
    const handoff = {
      kind, at: Date.now(), windowId: tab?.windowId ?? null,
      text: kind === 'selection' ? String(info.selectionText || '').slice(0, 4000) : kind === 'link' ? String(info.linkText || '').slice(0, 300) : '',
      url: kind === 'link' ? info.linkUrl || '' : '',
      src: kind === 'image' ? String(info.srcUrl || '').slice(0, 2000) : '',
      page: info.pageUrl || tab?.url || '', title: tab?.title || '',
    };
    chrome.storage.session?.set({ handoff }).catch(() => {});
  });
}

// Scheduled tasks (schedules.js, Settings › Instructions and library). One alarm, for the soonest: when it
// goes off, the panel's page opens in a background tab and runs the task there. The
// panel sets the alarm when the list changes; this never watches storage, so it stays
// asleep during ordinary runs.
const ALARM = 'schedules', MINUTE = 60000;
// The list is read, changed and written under the lock the panel edits it with
// (sidepanel.js editSchedules), so neither writes over the other's change.
async function checkSchedules(opts) {
  const task = await navigator.locks.request('tuff-schedules', () => dueSchedule(opts));
  if (!task) return;
  const url = chrome.runtime.getURL(`sidepanel.html?task=${encodeURIComponent(task.id)}`);
  const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
  if (win && !win.incognito) await chrome.tabs.create({ url, active: false, windowId: win.id });
  else await chrome.windows.create({ url, focused: false });
}
// The task to run now, its next time already moved on, or nothing.
async function dueSchedule({ wait = 0 } = {}) {
  const { schedules = [] } = await chrome.storage.local.get('schedules');
  const on = schedules.filter((s) => s?.on && s.next), now = Date.now();
  const arm = (when) => chrome.alarms.create(ALARM, { when: Math.max(when, now + MINUTE / 2) });
  if (!on.length) return;
  const task = on.sort((a, b) => a.next - b.next)[0];
  if (wait || task.next > now) { arm(Math.max(task.next, now + wait)); return; }
  // One run at a time, and never on top of the user's own: a live run's panel says so
  // every few seconds (shared.js runClaims).
  const live = await (chrome.storage.session || chrome.storage.local).get(null);
  if (Object.entries(live).some(([k, v]) => k.startsWith('liveRun:') && now - v?.at < 75000)) { arm(now + 2 * MINUTE); return; }
  // The page sets the real next time. Until it has, not again for half an hour.
  task.next = now + 30 * MINUTE;
  await chrome.storage.local.set({ schedules });
  arm(Math.max(Math.min(...on.map((s) => s.next)), now + 2 * MINUTE));
  return task;
}
chrome.alarms?.onAlarm.addListener((a) => { if (a.name === ALARM) checkSchedules().catch(() => {}); });
// The browser was closed or updated: a time that passed meanwhile is made up for once, a minute in.
chrome.runtime.onStartup.addListener(() => { checkSchedules({ wait: MINUTE }).catch(() => {}); });
chrome.runtime.onInstalled.addListener(() => { checkSchedules({ wait: MINUTE }).catch(() => {}); });
