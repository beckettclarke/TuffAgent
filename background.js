// The agent loop lives in the side panel (no message hops = lower latency).
// The worker only wires the toolbar button to the panel.

// After an update the panel shows a one-line "what's new" note until dismissed.
chrome.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  if (reason !== 'update') return;
  const to = chrome.runtime.getManifest().version;
  if (previousVersion && previousVersion !== to) chrome.storage.local.set({ whatsNew: { from: previousVersion, to } }).catch(() => {});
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
