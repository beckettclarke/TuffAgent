// Voice input (D13): a side panel can't show the microphone prompt, so the
// panel opens this page once. Allowing it here allows it for the extension, and
// the panel's speech input works from then on. Nothing is recorded or kept.
const say = (head, msg) => { document.getElementById('head').textContent = head; document.getElementById('msg').textContent = msg; };
navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
  for (const t of stream.getTracks()) t.stop();
  say('Microphone allowed', 'Go back to the panel and press the microphone button again. This tab closes by itself.');
  setTimeout(() => window.close(), 1500);
}, (e) => {
  say('The microphone was not allowed', `${e?.message || 'The browser refused.'} To change it, open this browser's site settings for TuffAgent and allow the microphone, then try again.`);
});
