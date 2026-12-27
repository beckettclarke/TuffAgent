// Asks the user whether an agent may use TuffAgent in this browser (companionbg.js pair).
// Closing the window is a no.
const $ = (id) => document.getElementById(id);
const port = chrome.runtime.connect({ name: `companion-pair:${new URLSearchParams(location.search).get('ask') || ''}` });
const over = () => { $('head').textContent = 'This request is over'; $('msg').textContent = 'Nothing was allowed. The agent can ask again.'; $('ok').hidden = true; $('no').textContent = 'Close'; $('no').onclick = () => window.close(); };
port.onMessage.addListener((m) => {
  if (m.gone) { over(); return; }
  // The name is the agent's own word for itself.
  $('head').textContent = `Allow “${m.name}”?`;
  if (m.reload) $('more').hidden = false;
  // A moment before Allow works: a click or key meant for the window underneath doesn't count.
  setTimeout(() => { $('ok').disabled = false; }, 700);
});
port.onDisconnect.addListener(over);
$('ok').onclick = () => port.postMessage({ ok: true });
$('no').onclick = () => port.postMessage({ ok: false });
$('no').focus();
