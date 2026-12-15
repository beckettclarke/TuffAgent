// get_text on a YouTube video whose caption address answers with an empty
// body (as YouTube now often does): it says the captions exist but could not
// be fetched, and the page text is still returned.
import './stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { exec, agent, bindRun, resetCallGuard } = await import('../tools.js');
const { fetchYouTubeTranscript } = await import('../youtube.js');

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

test('get_text on the video tab returns the page text after that note', async () => {
  const stub = globalThis.chrome, oldFetch = globalThis.fetch;
  globalThis.fetch = empty200;
  globalThis.chrome = new Proxy({
    tabs: { get: async (id) => ({ id, windowId: 1, active: true, title: 'Demo Talk - YouTube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }), query: async () => [] },
    scripting: { executeScript: async ({ world, args, func }) => {
      if (world === 'MAIN') return [{ result: player }];
      if (func && !args) return [{ result: 'text/html' }];
      return [{ result: { v: args?.[0] === 'text' ? 'Demo Talk - YouTube — https://www.youtube.com/watch?v=dQw4w9WgXcQ\n\nDemo Talk\n1.2M views\nSpeaker\nTalk notes and chapters' : '' } }];
    } },
  }, { get: (t, k) => t[k] ?? stub[k] });
  Object.assign(agent, { tabId: 1, windowId: 1, trusted: false, overlay: false, lockedTabId: null, siteRules: [] });
  bindRun(new AbortController().signal);
  resetCallGuard();
  try {
    const r = await exec('get_text', {});
    assert.match(r.text, /^\(YouTube: this video has captions \(English, auto-generated\), but they could not be fetched\. The page text follows\.\)\n\nDemo Talk - YouTube — /);
    assert.match(r.text, /Talk notes and chapters/);
  } finally { globalThis.chrome = stub; globalThis.fetch = oldFetch; }
});
