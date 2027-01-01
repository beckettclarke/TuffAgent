// Asks the user whether an agent may use TuffAgent in this browser, or turn on 1Password in it (companionbg.js consent).
// Closing the window is a no.
const $ = (id) => document.getElementById(id);
const port = chrome.runtime.connect({ name: `companion-pair:${new URLSearchParams(location.search).get('ask') || ''}` });
const over = () => { $('head').textContent = 'This request is over'; $('msg').textContent = 'Nothing was allowed. The agent can ask again.'; $('msg').hidden = false; $('more').hidden = $('logins').hidden = $('setup').hidden = true; $('ok').hidden = true; $('no').textContent = 'Close'; $('no').onclick = () => window.close(); };
port.onMessage.addListener((m) => {
  if (m.gone) { over(); return; }
  // The name is the agent's own word for itself.
  $('head').textContent = m.logins ? `Let “${m.name}” turn on 1Password?` : `Allow “${m.name}”?`;
  if (m.logins) { $('msg').hidden = true; $('logins').hidden = false; }
  if (m.setup) {
    $('msg').textContent = 'It can start tasks in this browser, on sites you’re signed in to.';
    $('setup').hidden = false;
    $('opRow').hidden = !m.setup.app;
    $('free').checked = m.setup.free === true;
    $('pays').checked = m.setup.pays === true;
  }
  if (m.reload) $('more').hidden = false;
  // A moment before Allow works: a click or key meant for the window underneath doesn't count.
  setTimeout(() => { $('ok').disabled = false; }, 700);
});
port.onDisconnect.addListener(over);
$('ok').onclick = () => port.postMessage({ ok: true, logins: !$('setup').hidden && !$('opRow').hidden && $('op').checked, free: !$('setup').hidden && $('free').checked, pays: !$('setup').hidden && $('pays').checked });
$('no').onclick = () => port.postMessage({ ok: false });
$('no').focus();
