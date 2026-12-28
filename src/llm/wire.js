// A request body, as the bytes JSON.stringify would write.
//
// Screenshots ride in every request of a visual run as base64 data URLs, a few
// hundred kilobytes each, and the text around them (the prompt, the tools)
// holds characters outside Latin-1. JSON.stringify then writes the whole body
// as a two-byte string, re-reading every screenshot character, and fetch turns
// it back into UTF-8: about 5 ms of the panel's thread per megabyte, on every
// round. Here the screenshots are lifted out first, the rest is stringified,
// and the pieces go to fetch as a Blob. Each screenshot's bytes are made into a
// Blob of their own once and reused while it stays in the history, so a round
// costs the text alone. The bytes on the wire are the same (test/panelperf.test.mjs).

// Printable ASCII without " and \: JSON writes a string of these as it stands.
const PLAIN = /^[\x20\x21\x23-\x5B\x5D-\x7E]*$/;
// Shorter strings are not worth lifting out.
const MIN_CHARS = 4096;
// The bytes of the screenshots seen lately (a request carries the newest two to
// four): string → Blob, or null for one JSON has to escape. Oldest out first.
const MAX_KEPT = 8;
const kept = new Map();
function bytesOf(s) {
  let b = kept.get(s);
  if (b === undefined) {
    b = PLAIN.test(s) ? new Blob([s]) : null;
    kept.set(s, b);
    if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value);
  }
  return b;
}

export function encodeBody(payload) {
  const messages = payload?.messages;
  if (!Array.isArray(messages) || typeof Blob === 'undefined') return JSON.stringify(payload);
  // A marker no text can hold by chance: checked below, all the same.
  const nonce = `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const taken = [];
  const mark = (s) => `@@tuff:${nonce}:${taken.push(bytesOf(s)) - 1}@@`;
  const big = (s) => typeof s === 'string' && s.length >= MIN_CHARS && !!bytesOf(s);
  // Copies only what holds a lifted string; the caller's objects are not touched.
  const swap = (parts) => {
    let out = parts;
    parts.forEach((p, i) => {
      let q = p;
      if (p && typeof p === 'object') {
        // OpenAI: { type: 'image_url', image_url: { url } }. Anthropic: { type: 'image', source: { data } },
        // also inside a tool_result's own content.
        if (big(p.image_url?.url)) q = { ...p, image_url: { ...p.image_url, url: mark(p.image_url.url) } };
        else if (big(p.source?.data)) q = { ...p, source: { ...p.source, data: mark(p.source.data) } };
        else if (Array.isArray(p.content)) { const c = swap(p.content); if (c !== p.content) q = { ...p, content: c }; }
      }
      if (q !== p) { if (out === parts) out = parts.slice(); out[i] = q; }
    });
    return out;
  };
  let msgs = messages;
  messages.forEach((m, i) => {
    if (!Array.isArray(m?.content)) return;
    const c = swap(m.content);
    if (c !== m.content) { if (msgs === messages) msgs = messages.slice(); msgs[i] = { ...m, content: c }; }
  });
  if (!taken.length) return JSON.stringify(payload);
  const text = JSON.stringify({ ...payload, messages: msgs });
  // Each marker sits once, as a whole string; cut the text there, in the order they come.
  const cuts = [];
  for (let i = 0; i < taken.length; i++) {
    const q = `"@@tuff:${nonce}:${i}@@"`;
    const at = text.indexOf(q);
    if (at < 0 || text.indexOf(q, at + 1) >= 0) return JSON.stringify(payload);
    cuts.push({ at: at + 1, len: q.length - 2, s: taken[i] });
  }
  cuts.sort((a, b) => a.at - b.at);
  const pieces = [];
  let from = 0;
  for (const c of cuts) { pieces.push(text.slice(from, c.at), c.s); from = c.at + c.len; }
  pieces.push(text.slice(from));
  return new Blob(pieces, { type: 'application/json' });
}
