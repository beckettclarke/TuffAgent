// The agent loop lives in the side panel (no message hops = lower latency).
// The worker only wires the toolbar button to the panel.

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
