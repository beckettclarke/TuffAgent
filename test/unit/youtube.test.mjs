// YouTube metadata and timed-transcript extraction (youtube.js) plus
// integration with background get_text urls (reader.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  youtubeVideoId, formatTimestamp, extractJsonObject, parsePlayerResponse,
  pickCaptionTrack, decodeEntities, parseCaptionXml, parseCaptionJson3,
  groupCues, fetchYouTubeTranscript,
} from '../../src/tools/youtube.js';
import { readUrls } from '../../src/tools/reader.js';

test('youtubeVideoId: matches watch, shorts, live, embed and youtu.be URLs only', () => {
  assert.equal(youtubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'), 'dQw4w9WgXcQ');
  assert.equal(youtubeVideoId('https://m.youtube.com/watch?v=abcDEF_12-9'), 'abcDEF_12-9');
  assert.equal(youtubeVideoId('https://youtu.be/dQw4w9WgXcQ?si=xyz'), 'dQw4w9WgXcQ');
  assert.equal(youtubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeVideoId('https://www.youtube.com/embed/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeVideoId('https://www.youtube.com/live/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeVideoId('https://www.youtube.com/results?search_query=test'), null);
  assert.equal(youtubeVideoId('https://www.youtube.com/watch?v=short'), null);
  assert.equal(youtubeVideoId('https://example.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(youtubeVideoId('javascript:alert(1)'), null);
});

test('formatTimestamp: formats minutes and hours cleanly', () => {
  assert.equal(formatTimestamp(0), '0:00');
  assert.equal(formatTimestamp(65.9), '1:05');
  assert.equal(formatTimestamp(3661), '1:01:01');
});

test('extractJsonObject and parsePlayerResponse handle nested braces and escaped strings', () => {
  const sample = {
    videoDetails: {
      videoId: 'dQw4w9WgXcQ',
      title: 'Test {Braces} "Quoted" Video',
      author: 'Channel One',
      lengthSeconds: '125',
      shortDescription: 'Line 1\nLine 2 with } brace',
    },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [
          { baseUrl: 'https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en', languageCode: 'en', kind: 'asr', name: { simpleText: 'English (auto-generated)' } },
          { baseUrl: 'https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en&t=man', languageCode: 'en', name: { simpleText: 'English' } },
        ],
      },
    },
  };
  const html = `<html><head><title>YouTube</title></head><body><script>var ytInitialPlayerResponse = ${JSON.stringify(sample)}; var x = 1;</script></body></html>`;
  const info = parsePlayerResponse(html);
  assert.equal(info.videoId, 'dQw4w9WgXcQ');
  assert.equal(info.title, 'Test {Braces} "Quoted" Video');
  assert.equal(info.author, 'Channel One');
  assert.equal(info.lengthSeconds, 125);
  assert.equal(info.captionTracks.length, 2);
  assert.equal(extractJsonObject('{"a":"}"}', 0), '{"a":"}"}');
  assert.equal(extractJsonObject('nope', 0), null);
});

test('pickCaptionTrack: prefers manual over auto-generated and preferred language first', () => {
  const tracks = [
    { baseUrl: 'https://x/fr', languageCode: 'fr', kind: '', name: 'French' },
    { baseUrl: 'https://x/en-asr', languageCode: 'en', kind: 'asr', name: 'English' },
    { baseUrl: 'https://x/en-man', languageCode: 'en', kind: '', name: 'English' },
  ];
  assert.equal(pickCaptionTrack(tracks)?.baseUrl, 'https://x/en-man');
  assert.equal(pickCaptionTrack(tracks.slice(0, 2))?.baseUrl, 'https://x/en-asr');
  assert.equal(pickCaptionTrack(tracks, { lang: 'fr' })?.baseUrl, 'https://x/fr');
  assert.equal(pickCaptionTrack([]), null);
});

test('decodeEntities and caption parsers handle XML, srv3, json3 and double-encoded entities', () => {
  assert.equal(decodeEntities('It&amp;#39;s &quot;fine&quot; &amp; &lt;ok&gt;'), 'It\'s "fine" & <ok>');
  const xml = '<transcript><text start="1.2" dur="2.5">Hello &amp;#39;world&amp;#39;</text><text start="4.0" dur="3">Next line</text></transcript>';
  assert.deepEqual(parseCaptionXml(xml), [
    { start: 1.2, text: "Hello 'world'" },
    { start: 4, text: 'Next line' },
  ]);
  const srv3 = '<timedtext><body><p t="12500" d="3000"><s>First </s><s>part</s></p></body></timedtext>';
  assert.deepEqual(parseCaptionXml(srv3), [{ start: 12.5, text: 'First part' }]);
  const json3 = JSON.stringify({
    events: [
      { tStartMs: 0, segs: [{ utf8: 'Intro ' }, { utf8: 'text' }] },
      { tStartMs: 25000, segs: [{ utf8: 'Later part' }] },
    ],
  });
  assert.deepEqual(parseCaptionJson3(json3), [
    { start: 0, text: 'Intro text' },
    { start: 25, text: 'Later part' },
  ]);
});

test('groupCues merges short fragments into readable timestamped lines', () => {
  const lines = groupCues([
    { start: 0, text: 'Hello' },
    { start: 4, text: 'everyone' },
    { start: 22, text: 'next section' },
  ]);
  assert.deepEqual(lines, [
    '[0:00] Hello everyone',
    '[0:22] next section',
  ]);
});

test('fetchYouTubeTranscript falls back from json3 to XML and handles captionless videos', async () => {
  const playerData = {
    videoDetails: { videoId: 'dQw4w9WgXcQ', title: 'Demo Talk', author: 'Speaker', lengthSeconds: '90', shortDescription: 'Talk notes' },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [{ baseUrl: 'https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en', languageCode: 'en', name: { simpleText: 'English' } }],
      },
    },
  };
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.includes('fmt=json3')) return { ok: false, status: 404, text: async () => '' };
    return { ok: true, status: 200, text: async () => '<transcript><text start="5.0" dur="3.0">Welcome back</text></transcript>' };
  };
  const res = await fetchYouTubeTranscript('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { playerData, fetchFn });
  assert.equal(res.hasCaptions, true);
  assert.equal(calls.length, 2);
  assert.ok(res.lines.some((l) => l === '[0:05] Welcome back'));

  const noCap = await fetchYouTubeTranscript('https://www.youtube.com/watch?v=dQw4w9WgXcQ', {
    playerData: { videoDetails: { videoId: 'dQw4w9WgXcQ', title: 'Silent Video' } },
    fetchFn,
  });
  assert.equal(noCap.hasCaptions, false);
  assert.ok(noCap.lines.some((l) => /No captions\/transcript available/.test(l)));
});

test('reader.js readUrls extracts YouTube transcripts instead of reporting a JS shell', async () => {
  const player = {
    videoDetails: { videoId: 'dQw4w9WgXcQ', title: 'How Caching Works', author: 'Dev Channel', lengthSeconds: '180', shortDescription: 'Deep dive.' },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [{ baseUrl: 'https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en', languageCode: 'en', name: { simpleText: 'English' } }],
      },
    },
  };
  const html = `<!doctype html><html><head><title>YouTube</title></head><body><div id="root"></div><script>var ytInitialPlayerResponse = ${JSON.stringify(player)};</script></body></html>`;
  const json3 = JSON.stringify({ events: [{ tStartMs: 10000, segs: [{ utf8: 'Prompt caching saves tokens.' }] }] });
  const enc = new TextEncoder();
  const fetchFn = async (url) => {
    if (url.includes('timedtext')) {
      return { ok: true, status: 200, text: async () => json3 };
    }
    return {
      ok: true, status: 200, statusText: 'OK', url, redirected: false,
      headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
      arrayBuffer: async () => enc.encode(html).buffer,
    };
  };
  const out = await readUrls({ urls: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ'] }, { fetchFn });
  assert.match(out.text, /How Caching Works/);
  assert.match(out.text, /\[0:10\] Prompt caching saves tokens\./);
  assert.ok(!/JavaScript, which a background read does not run/.test(out.text), 'must not flag YouTube as an unreadable JS shell');
  assert.equal(out.metrics.read_kinds, 'youtube');
});
