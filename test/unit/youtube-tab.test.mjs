// get_text on a YouTube video whose caption address answers with an empty
// body (as YouTube now does): the transcript is read from the video's own
// transcript panel in the tab; when that fails too, the result says the
// captions exist but could not be fetched, and the page text is returned.
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { exec, agent, bindRun, resetCallGuard } = await import('../../src/tools/tools.js');
const { fetchYouTubeTranscript } = await import('../../src/tools/youtube.js');

const player = {
  videoDetails: { videoId: 'dQw4w9WgXcQ', title: 'Demo Talk', author: 'Speaker', lengthSeconds: '90' },
  captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: 'https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en&kind=asr', languageCode: 'en', kind: 'asr', name: { simpleText: 'English' } }] } },
};
const empty200 = async () => ({ ok: true, status: 200, text: async () => '' });

test('captions listed but answered empty: said so, not "no captions"', async () => {
  const r = await fetchYouTubeTranscript('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { playerData: player, fetchFn: empty200 });
  assert.equal(r.hasCaptions, false);
  assert.equal(r.captionsListed, true);
  assert.ok(r.lines.includes('(This video has captions (English, auto-generated), but they could not be fetched.)'));
  assert.ok(!r.lines.some((l) => /No captions/.test(l)));
});

async function getText(panel) {
  const stub = globalThis.chrome, oldFetch = globalThis.fetch;
  globalThis.fetch = empty200;
  globalThis.chrome = new Proxy({
    tabs: { get: async (id) => ({ id, windowId: 1, active: true, title: 'Demo Talk - YouTube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }), query: async () => [] },
    scripting: { executeScript: async ({ world, args, func }) => {
      if (world === 'MAIN' && func?.name === 'readTranscriptPanel') { panelCalls.push(args); return [{ result: panel }]; }
      if (world === 'MAIN') return [{ result: player }];
      if (func && !args) return [{ result: 'text/html' }];
      return [{ result: { v: args?.[0] === 'text' ? 'Demo Talk - YouTube — https://www.youtube.com/watch?v=dQw4w9WgXcQ\n\nDemo Talk\n1.2M views\nSpeaker\nTalk notes and chapters' : '' } }];
    } },
  }, { get: (t, k) => t[k] ?? stub[k] });
  Object.assign(agent, { tabId: 1, windowId: 1, trusted: false, overlay: false, lockedTabId: null, siteRules: [] });
  bindRun(new AbortController().signal);
  resetCallGuard();
  try { return await exec('get_text', {}); }
  finally { globalThis.chrome = stub; globalThis.fetch = oldFetch; }
}
const panelCalls = [];

test('get_text on the video tab reads the transcript panel when the caption address answers nothing', async () => {
  const r = await getText({ segs: [{ start: 4, text: 'This is a 3.' }, { start: 75, text: 'Next part.' }], how: 'panel' });
  assert.equal(panelCalls.length, 1);
  assert.match(r.text, /## Transcript \(English, auto-generated\)\n\[0:04\] This is a 3\.\n\[1:15\] Next part\./);
  assert.match(r.label, /^Read YouTube transcript/);
});

test('when the panel fails too, get_text returns the page text after a note that says so', async () => {
  const r = await getText({ err: 'no transcript button' });
  assert.match(r.text, /^\(YouTube: this video has captions \(English, auto-generated\), but they could not be fetched\. The page text follows\.\)\n\nDemo Talk - YouTube — /);
  assert.match(r.text, /Talk notes and chapters/);
});
