// The extension-API stand-in test/unit.mjs uses, for test/*.test.mjs files that load
// tools.js or another module touching chrome.* at import time:
//   import './stub-chrome.mjs';   // first import
//   const { exec } = await import('../../src/tools/tools.js');
// Every chrome.x.y() resolves to undefined and every chrome.x.onY is a listener
// registry; a test replaces what it needs (globalThis.chrome.tabs = {...}).
const listeners = {};
const ev = (key) => ({
  addListener(fn) { (listeners[key] ||= []).push(fn); },
  removeListener(fn) { const l = listeners[key]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } },
});
globalThis.chrome ??= new Proxy({}, { get: (_, ns) => new Proxy({}, { get: (_, k) => (/^on[A-Z]/.test(k) ? ev(`${String(ns)}.${String(k)}`) : () => Promise.resolve()) }) });
globalThis.navigator ??= { platform: 'MacIntel' };
export { listeners };
