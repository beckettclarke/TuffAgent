// Panel UI pieces that run without a browser: markdown lists and code blocks,
// the bundled icon set, model-picker sorting, and the custom-endpoint test.
import '../helpers/stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { md, mdBlocks, MdStream } from '../../src/panel/md.js';
import { slimMessagesForStorage, replaySlices, replayWindowStart, hiddenReplaySummary, MAX_SAVED_THUMBS } from '../../src/storage/chats.js';
import { sortModels } from '../../src/panel/modelsort.js';
import { shortModelName } from '../../src/llm/backends.js';
import { endpointReport, probeEndpoint, toolSupport } from '../../src/llm/endpoint.js';

const { fa, iconName, ALIAS, toolIcon, providerIcon } = await import('../../src/panel/icons.js');
const { costTip, perfTip, runTip, contextTip } = await import('../../src/panel/usage.js');
const { SYMBOLS } = await import('../../src/panel/iconset.js');
const { COMMANDS } = await import('../../src/panel/slash.js');
const root = new URL('../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');

test('run summary: a single provider, separate speed samples and the recorded build', () => {
  const primary = { cost: 0.0052, tokens: 216100 };
  const perf = { n: 4, tok: 572, ms: 1000, min: 492, max: 728, ln: 12, lat: 7800, latMin: 362, latMax: 1000 };
  const html = runTip({ ...primary, providers: { '<Reka>': { ...primary, calls: 12 } }, perf, version: '1.39.0by' });
  assert.match(html, /&lt;Reka&gt;.*Primary/);
  assert.equal(html.match(/\$0\.0052/g).length, 1);
  assert.match(html, /216\.1k tokens.*12 calls/);
  assert.match(html, /572 .*tok\/s/);
  assert.match(html, /650 .*ms/);
  assert.match(html, /362 ms – 1\.0 s/);
  assert.match(html, /Speed from 4 calls.*v1\.39\.0by/);
  assert.match(perfTip(perf), /Avg\. of 4 calls.*Avg\. of 12 calls/);
  assert.equal(runTip({}), '');
  assert.match(runTip({ version: '<old>' }), /v&lt;old&gt;/);
});

test('cost popup: keep partial provider totals, expert estimates and provider order', () => {
  const primary = { cost: 0.012, tokens: 366200 };
  const provider = { cost: 0.0072, tokens: 300100, calls: 18 };
  const partial = costTip(primary, null, { Reka: provider });
  assert.match(partial, /\$0\.012/);
  assert.match(partial, /Reka.*18 calls.*\$0\.0072/);
  assert.doesNotMatch(partial, /Expert|21 calls/);
  const expert = { cost: 0.006, tokens: 18000, calls: 2, est: true };
  const html = costTip(primary, expert, { Together: { cost: 0.0048, tokens: 66100, calls: 3 }, Reka: provider });
  assert.match(html, /366\.2k tok · 21 calls.*Expert.*≈\$0\.0060/s);
  assert.match(html, /Primary providers.*Reka.*Together/s);
});

test('performance popup: only show measurements and ranges that exist', () => {
  const latency = perfTip({ ln: 1, lat: 1250, latMin: 1250, latMax: 1250 });
  assert.match(latency, /First token.*1\.3 .*Avg\. of 1 call</s);
  assert.doesNotMatch(latency, /Speed| – /);
  const speed = perfTip({ n: 2, tok: 45, ms: 2000 });
  assert.match(speed, /22\.5 .*tok\/s/);
  assert.doesNotMatch(speed, /First token|NaN| – /);
  assert.equal(perfTip(), '');
});

test('context popup: keep trimming notices and omit the meter for unknown windows', () => {
  const known = contextTip({ used: 512, window: 128000, share: 0.004, lines: ['2 older results shortened'] });
  assert.match(known, /&lt;1%.*tip-meter.*512 of 128k tokens.*2 older results shortened/s);
  const unknown = contextTip({ used: 1024, share: null, lines: [] });
  assert.match(unknown, /1\.0k.*window unknown/s);
  assert.doesNotMatch(unknown, /tip-meter|%/);
});

test('md: nested lists nest', () => {
  assert.equal(md('- a\n  - b\n    - c\n  - d\n- e'), '<ul><li>a<ul><li>b<ul><li>c</li></ul></li><li>d</li></ul></li><li>e</li></ul>');
  assert.equal(md('1. one\n2. two\n   - sub\n3. three'), '<ol><li>one</li><li>two<ul><li>sub</li></ul></li><li>three</li></ol>');
  assert.equal(md('- a\n\t- tab'), '<ul><li>a<ul><li>tab</li></ul></li></ul>');
  // A one-space indent is still the same level; continuation lines still join.
  assert.equal(md('- a\n - b'), '<ul><li>a</li><li>b</li></ul>');
  assert.equal(md('- a\n  continued'), '<ul><li>a continued</li></ul>');
  // Under a nested item, an indented line continues that item.
  assert.equal(md('- a\n  - b\n    more'), '<ul><li>a<ul><li>b more</li></ul></li></ul>');
  // Each list is still one block.
  assert.equal(mdBlocks('- a\n  - b\n\npara').length, 2);
});

test('md: ordered lists keep their first number', () => {
  assert.equal(md('3. x\n4. y'), '<ol start="3"><li>x</li><li>y</li></ol>');
  assert.equal(md('1. x'), '<ol><li>x</li></ol>');
});

test('md: code blocks carry a language label and a copy button, escaped', () => {
  const h = md('```js\nif (a < b) x = "y";\n```');
  assert.match(h, /^<div class="code"><span class="code-lang">js<\/span><button type="button" class="code-copy"[^>]*aria-label="Copy code"/);
  assert.match(h, /<pre><code data-lang="js">if \(a &lt; b\) x = &quot;y&quot;;<\/code><\/pre><\/div>$/);
  assert.match(md('```\nplain\n```'), /<span class="code-lang"><\/span>.*<pre><code>plain<\/code><\/pre>/);
  assert.ok(!md('```<img onerror=x>\nz\n```').includes('<img'));
});

test('md: data images render; remote images are a click-to-load placeholder; unsafe URLs stay escaped', () => {
  // A remote image makes no request until clicked: no <img>, no src, the host named.
  const h = md('Chart: ![Sales](https://example.com/chart.png?d=1&e=2) done');
  assert.ok(!/<img|\ssrc=/.test(h), h);
  assert.equal(h, '<p>Chart: <button type="button" class="md-img-ask" data-src="https://example.com/chart.png?d=1&amp;e=2" data-alt="Sales" title="Load this image from example.com">'
    + '<svg aria-hidden="true"><use href="#i-image"/></svg><span>Image from <b>example.com</b> · Sales</span><span class="md-img-go">Load</span></button> done</p>');
  for (const src of ['![x](http://evil.example/c?d=SECRET)', '- ![a](https://a.b/c)', '| h |\n|--|\n| ![a](https://a.b/c) |', '> ![a](https://a.b/c)', '[![a](https://a.b/c)](https://d.e)']) {
    assert.ok(!/<img/.test(md(src)), src);
  }
  // Streamed, a remote image is never an <img> either.
  const st = new MdStream(); let out = '';
  for (const part of 'Here ![c](https://evil.example/x?d=abc) and more\n\nnext'.split('')) out = st.update((st.src || '') + part).join('');
  assert.ok(!/<img/.test(out) && out.includes('md-img-ask'), out);
  const dataImg = md('![dot](data:image/png;base64,iVBORw0KGgo=)');
  assert.match(dataImg, /<img class="md-img" src="data:image\/png;base64,iVBORw0KGgo=" alt="dot"/);
  // Reject javascript:, svg data URIs, and HTML injection in alt/URL.
  assert.ok(!md('![x](javascript:alert(1))').includes('<img'));
  assert.ok(!md('![x](data:image/svg+xml;base64,PHN2Zz4=)').includes('<img'));
  const xss = md('![" onerror="alert(1)](https://example.com/a.png)');
  assert.match(xss, /alt="&quot; onerror=&quot;alert\(1\)"/);
});

test('md: inline and display math render cleanly without breaking currency or code', () => {
  const quad = md('$$\nx = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n$$');
  assert.match(quad, /^<div class="math-block"/);
  assert.match(quad, /<span class="m-frac"><span class="m-num">−b ± <span class="m-sqrt"><span class="m-rad-sign">√<\/span><span class="m-rad">b<sup>2<\/sup> − 4ac<\/span><\/span><\/span><span class="m-den">2a<\/span><\/span>/);
  assert.match(md('$$E = mc^2$$'), /^<div class="math-block"[^>]*>E = mc<sup>2<\/sup><\/div>$/);
  assert.match(md('\\[\\sum_{i=1}^{n} \\alpha_i \\le \\infty\\]'), /∑<sub>i=1<\/sub><sup>n<\/sup> α<sub>i<\/sub> ≤ ∞/);
  // Inline $...$ and \(...\) protect underscores from emphasis.
  const inl = md('Compute $a_i + b_j$ and \\(\\sqrt[3]{x}\\)');
  assert.match(inl, /<span class="math"[^>]*>a<sub>i<\/sub> \+ b<sub>j<\/sub><\/span>/);
  assert.doesNotMatch(inl, /<em>/);
  assert.match(inl, /<sup class="m-root">3<\/sup><span class="m-rad-sign">√<\/span><span class="m-rad">x<\/span>/);
  // Currency amounts stay plain text, never math.
  assert.equal(md('Costs $5 to $10, or $10-$20 ($3.50 each).'), '<p>Costs $5 to $10, or $10-$20 ($3.50 each).</p>');
  assert.equal(md('Code `$x^2$` stays code.'), '<p>Code <code>$x^2$</code> stays code.</p>');
  // HTML inside math is always escaped.
  assert.ok(!md('$<script>x</script>$').includes('<script>'));
});

test('icons: every name the panel uses draws a bundled symbol', () => {
  const names = new Set();
  const add = (re, src) => { for (const m of src.matchAll(re)) names.add(m[1]); };
  const icons = read('src/panel/icons.js');
  add(/'([a-z0-9-]+)'/g, icons.slice(icons.indexOf('const KEY')));
  for (const f of ['sites/gdocs.js', 'sites/gsheets.js', 'sites/canva.js']) {
    const s = read(f);
    const at = s.indexOf('icon(name, a)');
    add(/'([a-z0-9-]+)'/g, s.slice(at, s.indexOf('tools: [', at)));
  }
  for (const a of ['left', 'center', 'right', 'justify']) names.add(`align-${a}`);
  const sp = read('src/panel/sidepanel.js');
  add(/\bfa\('([a-z0-9-]+)'/g, sp);
  add(/icon: '([a-z0-9-]+)'/g, sp);
  add(/icon: '([a-z0-9-]+)'/g, read('src/panel/inputs.js'));
  add(/, '([a-z0-9-]+)'\],/g, sp.slice(sp.indexOf('const SUGGESTIONS'), sp.indexOf('const SUGGESTIONS') + 4000));
  for (const c of COMMANDS) names.add(c.icon);
  // Tool names that are switch cases, not icons.
  const cases = new Set([...icons.matchAll(/case '([a-z_]+)'/g)].map((m) => m[1]));
  const missing = [...names].filter((n) => !cases.has(n) && !/_/.test(n) && !SYMBOLS[ALIAS[n] || n]);
  assert.deepEqual(missing.filter((n) => !['interactive', 'dismiss', 'select', 'navigate', 'find', 'click', 'batch', 'drag', 'reorder', 'hover', 'screenshot', 'bookmarks', 'downloads', 'consult', 'checklist', 'dialog', 'wait'].includes(n)), []);
  for (const v of Object.values(ALIAS)) assert.ok(SYMBOLS[v], `alias target ${v} is bundled`);
  // Static markup only points at bundled symbols (plus the logo).
  for (const [, id] of read('src/panel/sidepanel.html').matchAll(/href="#i-([a-z0-9-]+)"/g)) assert.ok(id === 'mark' || id === 'logo' || SYMBOLS[id], `#i-${id}`);
  assert.equal(iconName(toolIcon('click', { ref: 'e1' })), 'mouse-pointer-2');
  assert.equal(iconName('no-such-icon'), 'file');
  assert.match(providerIcon('subq'), /data-provider="subq"/);
  assert.match(providerIcon('subq-savant-1.4'), /data-provider="subq"/);
});

test('styles: every comment is whole (a stray end of one makes the browser drop the next rule)', () => {
  const css = read('src/panel/sidepanel.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!css.includes('*/') && !css.includes('/*'));
  assert.match(css, /\n\.step\.boxed \{/);
});

test('settings: every page has a row that opens it, every setting says what it does, and pointers name real places', () => {
  const html = read('src/panel/sidepanel.html');
  const sheet = html.slice(html.indexOf('<section id="settings"'), html.indexOf('<div id="live"'));
  const cats = (re) => [...sheet.matchAll(re)].map((m) => m[1]);
  // Sections with data-find are only for the search: the menu itself sets what is in them.
  const all = [...sheet.matchAll(/<section class="set-sec" data-cat="(\w+)"(?: data-parent="(\w+)")?( data-find)?/g)];
  const pages = all.filter((m) => !m[3]).map((m) => [m[1], m[2] || '']);
  assert.deepEqual(all.filter((m) => m[3]).map((m) => m[1]), ['models', 'access', 'prov']);
  assert.deepEqual(cats(/data-open="(\w+)"/g), ['account', 'picker', 'providers']);
  assert.deepEqual(cats(/data-acc="(\w+)"/g), ['mode', 'perm']);
  // One row per page: on the menu, or on the page Back goes to.
  const rows = (html) => [...html.matchAll(/class="set-nav[^"]*" data-cat="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(rows(sheet).sort(), pages.map(([c]) => c).sort());
  assert.deepEqual(rows(sheet.slice(0, sheet.indexOf('<section class="set-sec"'))), pages.filter(([, p]) => !p).map(([c]) => c));
  for (const [c, p] of pages) if (p) assert.ok(rows(sheet.split(`<section class="set-sec" data-cat="${p}"`)[1].split('</section>')[0]).includes(c), c);
  const items = sheet.split('<div class="set-item"').slice(1);
  const names = items.map((x) => x.match(/<button type="button" class="set-name" aria-expanded="false"><b>([^<]+)<\/b>/)?.[1]);
  // Only those the menu itself sets open from their name. On the .plain ones the explanation is
  // always there, and a .page is a list or a form, which says first what it is for.
  const plain = sheet.split('<div class="set-item plain').slice(1);
  const lists = sheet.split('<div class="set-item page').slice(1);
  assert.ok(names.length + plain.length + lists.length > 40 && names.every(Boolean), `${names.length} + ${plain.length} + ${lists.length}`);
  for (const x of lists) assert.match(x, /^[^>]*>\s*<p class="set-lead">\S/);
  for (const x of items) assert.match(x, /<div class="set-more" hidden>/);
  for (const x of plain) assert.match(x, /class="set-line"[^]*?<b>[^<]+<\/b><small/);
  // A form behind a button: the button names a form that is there and starts hidden.
  for (const id of cats(/data-add="(\w+)"/g)) assert.match(sheet, new RegExp(`<form id="${id}"[^>]* hidden>`), id);
  // Names settings had before 1.39.0s are still found by search.
  const words = sheet.replace(/<[^>]*data-words="([^"]*)"[^>]*>/g, ' $1 ').toLowerCase();
  for (const w of ['fastest providers', 'latency', 'price cap', 'routing', 'trusted input', 'no step limit', 'max steps', 'spending cap', 'time cap', 'memory', 'misc', 'technical details', 'activity rows', 'ask an expert']) assert.ok(words.includes(w), w);
  assert.match(sheet, /<select id="setHosts"[^>]*>[^<]*<option value="fastest">[^<]*<\/option><option value="latency">/);
  // "Settings › Section › Setting" anywhere in the app is a section, and a setting in it.
  const secs = new Map(sheet.split('<section class="set-sec"').slice(1).map((s) => [s.match(/<\/i>([^<]+)<\/h3>/)[1], [...s.matchAll(/<b>([^<]+)<\/b>/g)].map((m) => m[1])]));
  for (const f of ['src/panel/sidepanel.html', 'src/panel/sidepanel.js', 'src/agent/safety.js', 'src/tools/tools.js', 'src/agent/mcp.js', 'src/agent/context.js', 'src/llm/consult.js', 'src/agent/profile.js', 'src/background/companionbg.js', 'src/panel/pair.html', 'PRIVACY.md', 'README.md', 'STORE.md', 'companion/README.md']) {
    for (const [, rest] of read(f).matchAll(/Settings › ((?!Developer)[^\n]{0,80})/g)) {
      const sec = [...secs.keys()].find((k) => rest.startsWith(k));
      assert.ok(sec, `${f}: Settings › ${rest}`);
      const more = rest.slice(sec.length).match(/^ › (.+)/)?.[1];
      if (more) assert.ok(secs.get(sec).some((n) => more.startsWith(n)), `${f}: Settings › ${rest}`);
    }
  }
});

test('icons: no remote icon stylesheet, no Font Awesome classes left', () => {
  const html = read('src/panel/sidepanel.html');
  assert.ok(!/<link[^>]+https?:/i.test(html), 'no remote stylesheet');
  for (const f of ['src/panel/sidepanel.html', 'src/panel/sidepanel.js', 'src/panel/activity.js', 'src/panel/icons.js', 'src/panel/sidepanel.css']) assert.ok(!/fa-(sharp|regular|solid)/.test(read(f)), f);
  assert.equal(fa('xmark', 'x1'), '<i class="ic x1" aria-hidden="true"><svg><use href="#i-x"/></svg></i>');
  for (const body of Object.values(SYMBOLS)) assert.ok(!/<script|on\w+=|href=/i.test(body));
});

test('sortModels: default keeps order, price is cheapest input first, name is A–Z', () => {
  const list = [{ id: 'c', name: 'Gamma', p: [3, 1] }, { id: 'a', name: 'alpha', p: [1, 9] }, { id: 'n', name: 'None', p: null }, { id: 'b', name: 'Beta 10', p: [1, 2] }, { id: 'b2', name: 'Beta 9', p: [0, 0] }];
  const price = (m) => (m.p ? { in: m.p[0], out: m.p[1] } : null);
  assert.equal(sortModels(list, 'default', price), list);
  assert.deepEqual(sortModels(list, 'price', price).map((m) => m.id), ['b2', 'b', 'a', 'c', 'n']);
  assert.deepEqual(sortModels(list, 'name', price).map((m) => m.id), ['a', 'b2', 'b', 'c', 'n']);
});

test('endpoint: report counts models and what they say about tools', () => {
  assert.equal(toolSupport({ supported_parameters: ['tools', 'temperature'] }), true);
  assert.equal(toolSupport({ capabilities: ['tool_use'] }), true);
  assert.equal(toolSupport({ capabilities: ['completion'] }), false);
  assert.equal(toolSupport({ id: 'x' }), null);
  const r = endpointReport({ data: [{ id: 'llama3.1' }, { id: 'qwen2.5' }] });
  assert.equal(r.models, 2);
  assert.equal(r.tools, 'unknown');
  assert.match(r.text, /2 models \(llama3\.1, qwen2\.5\)/);
  assert.equal(endpointReport({ data: [{ id: 'a', capabilities: ['tool_use'] }, { id: 'b', capabilities: [] }] }).tools, 'yes');
  assert.match(endpointReport({ data: [] }).text, /lists no models/);
});

test('endpoint: probe explains failures, with the Ollama note where it fits', async () => {
  assert.equal((await probeEndpoint('')).ok, false);
  const refused = await probeEndpoint('http://localhost:11434/v1', '', async () => { throw new TypeError('Failed to fetch'); });
  assert.match(refused.text, /OLLAMA_ORIGINS/);
  const forbidden = await probeEndpoint('http://localhost:11434/v1/', '', async () => ({ ok: false, status: 403 }));
  assert.match(forbidden.text, /answered 403.*OLLAMA_ORIGINS/);
  let asked, headers;
  const ok = await probeEndpoint('http://localhost:1234/v1/', 'k', async (u, o) => { asked = u; headers = o.headers; return { ok: true, json: async () => ({ data: [{ id: 'm' }] }) }; });
  assert.equal(asked, 'http://localhost:1234/v1/models');
  assert.equal(headers.Authorization, 'Bearer k');
  assert.equal(ok.models, 1);
});

test('chats: slimMessagesForStorage strips full screenshots while keeping capped recent step thumbnails', () => {
  const thumb = (i) => `data:image/jpeg;base64,thumb${i}`;
  const msgs = [
    { role: 'user', content: 'Inspect page' },
    { role: 'user', _img: true, content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,HUGE' } }] },
    { role: 'user', _img: true, _userImg: true, content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,USER' } }] },
    ...Array.from({ length: 5 }, (_, i) => ({ role: 'tool', tool_call_id: `t${i}`, content: 'ok', _thumb: thumb(i) })),
  ];
  const slim = slimMessagesForStorage(msgs, { maxThumbs: 3 });
  assert.equal(slim[1].content, '[screenshot]', 'model screenshot turn is stripped');
  assert.ok(Array.isArray(slim[2].content), 'user-attached image turn is preserved');
  const kept = slim.filter((m) => m.role === 'tool').map((m) => m._thumb || null);
  assert.deepEqual(kept, [null, null, thumb(2), thumb(3), thumb(4)]);
  assert.equal(MAX_SAVED_THUMBS, 24);
  // Original array and objects are not mutated.
  assert.equal(msgs[3]._thumb, thumb(0));
});

test('chats: virtualized replay slices and windowing bound upfront DOM work for long chats', () => {
  const msgs = [];
  for (let u = 0; u < 20; u++) {
    msgs.push({ role: 'user', content: `Prompt ${u}` });
    msgs.push({ role: 'assistant', content: '', tool_calls: Array.from({ length: 4 }, (_, k) => ({ id: `${u}-${k}`, function: { name: 'click', arguments: '{}' } })) });
    for (let k = 0; k < 4; k++) msgs.push({ role: 'tool', tool_call_id: `${u}-${k}`, content: 'done' });
    msgs.push({ role: 'assistant', content: `Answer ${u}` });
  }
  const slices = replaySlices(msgs);
  assert.equal(slices.length, 40, '20 user slices + 20 turn slices');
  const start = replayWindowStart(slices, slices.length);
  assert.ok(start > 0 && start < slices.length, `long chat starts windowed at ${start} of ${slices.length}`);
  const summary = hiddenReplaySummary(slices, start);
  assert.match(summary, /\d+ earlier messages? · \d+ steps?/);
  // Stepping backward reaches 0 cleanly.
  let cur = start, hops = 0;
  while (cur > 0 && hops < 20) { const next = replayWindowStart(slices, cur); assert.ok(next < cur); cur = next; hops++; }
  assert.equal(cur, 0);
  // Short chats render completely upfront without a sentinel.
  const short = replaySlices([{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }]);
  assert.equal(replayWindowStart(short, short.length), 0);
});

test('chats: recall finds earlier chats by most of the query, with the answer and steps by site', async () => {
  const { recallChats } = await import('../../src/storage/chats.js');
  const chats = [
    { id: 'a', title: 'Book a table at Luigi', updated: Date.UTC(2026, 11, 1), messages: [
      { role: 'user', content: 'Book a table at Luigi for 2 at 7pm', _display: 'Book a table at Luigi for 2 at 7pm' },
      { role: 'assistant', content: 'Booked for 7pm, confirmation LX-22.' },
    ], log: [
      { type: 'tool', name: 'initial_view', auto: true, ok: true },
      { type: 'tool', name: 'navigate', ok: true, label: 'Opened opentable.com', url: 'https://www.opentable.com/' },
      { type: 'tool', name: 'click', ok: false, label: 'Clicked “Find a table”', url: 'https://www.opentable.com/r/luigi' },
      { type: 'tool', name: 'batch', ok: true, label: 'Picked 2 people, 7:00 PM', url: 'https://www.opentable.com/r/luigi' },
    ] },
    { id: 'b', title: 'Summarize the news', updated: Date.UTC(2026, 11, 5), messages: [{ role: 'user', content: 'Summarize the news' }], log: [] },
  ];
  const [hit, ...rest] = recallChats(chats, 'how did I book the table at Luigi’s');
  assert.equal(rest.length, 0);
  assert.match(hit, /^• "Book a table at Luigi" \(2026-12-01\)/);
  assert.match(hit, /Answer: Booked for 7pm, confirmation LX-22\./);
  assert.match(hit, /Steps on opentable\.com:\n {4}✓ navigate: Opened opentable\.com\n {4}✗ click: Clicked “Find a table”\n {4}✓ batch: Picked 2 people, 7:00 PM/);
  assert.doesNotMatch(hit, /initial_view/);
  // An empty query lists the most recent.
  assert.match(recallChats(chats, '')[0], /Summarize the news/);
  assert.deepEqual(recallChats(chats, 'quantum chromodynamics'), []);
});

test('replay: a run that failed on its first call keeps its error card after the user message', () => {
  const err = { text: 'Invalid API key', status: 401 };
  // Error on the typed message itself, and on the images sent with it.
  for (const msgs of [
    [{ role: 'user', content: 'hello', _display: 'hello', _error: err }],
    [{ role: 'user', content: 'hello', _display: 'hello' }, { role: 'user', _img: true, _userImg: true, content: [], _error: err }],
  ]) {
    const slices = replaySlices(msgs);
    assert.deepEqual(slices.map((s) => s.kind), ['user', 'turn']);
    assert.deepEqual(slices[0].indices, msgs.map((_, i) => i), 'the images stay with the message');
    assert.deepEqual(slices[1].indices, [msgs.length - 1]);
  }
  // Earlier ones too, and the chat goes on after them.
  const msgs = [
    { role: 'user', content: 'a', _error: err }, { role: 'user', content: 'b' }, { role: 'assistant', content: 'ok' },
  ];
  assert.deepEqual(replaySlices(msgs).map((s) => `${s.kind}:${s.indices}`), ['user:0', 'turn:0', 'user:1', 'turn:2']);
});

test('md: links keep balanced parentheses and are safe from later emphasis', () => {
  assert.equal(md('[Mercury](https://en.wikipedia.org/wiki/Mercury_(planet))'),
    '<p><a href="https://en.wikipedia.org/wiki/Mercury_(planet)" target="_blank" rel="noopener">Mercury</a></p>');
  assert.equal(md('[here](https://shop.com/x) for $5 _(estimate)_'),
    '<p><a href="https://shop.com/x" target="_blank" rel="noopener">here</a> for $5 <em>(estimate)</em></p>');
  assert.match(md('see https://en.wikipedia.org/wiki/Mercury_(planet).'), /href="https:\/\/en\.wikipedia\.org\/wiki\/Mercury_\(planet\)"[^>]*>https:\/\/en\.wikipedia\.org\/wiki\/Mercury_\(planet\)<\/a>\.<\/p>$/);
  assert.match(md('(see https://x.com/a)'), /href="https:\/\/x\.com\/a"[^>]*>https:\/\/x\.com\/a<\/a>\)<\/p>$/);
  assert.equal(md('https://a.com/a_b_c and _em_'), '<p><a href="https://a.com/a_b_c" target="_blank" rel="noopener">https://a.com/a_b_c</a> and <em>em</em></p>');
  assert.equal(md('[`c` **b**](https://a.b/c_d) _x_'), '<p><a href="https://a.b/c_d" target="_blank" rel="noopener"><code>c</code> <strong>b</strong></a> <em>x</em></p>');
  assert.equal(md('[see https://evil.com](https://good.com)'), '<p><a href="https://good.com" target="_blank" rel="noopener">see https://evil.com</a></p>');
});

test('md: hostile input never yields unescaped HTML or a broken attribute', () => {
  const inputs = [
    '[x](javascript:alert(1))', '[x](https://a.b/"onmouseover="alert(1))', '[x](https://a.b/<img src=x onerror=1>)',
    '[<img src=x onerror=1>](https://a.b)', '_[a](https://a.b/_x_)_ *[b](https://c.d/*y*)*', 'a\u00000\u0000b `c` \u00001\u0000',
    '[a](https://x.com/(((((()))))) ', '**[a](https://x.com/_)** __ _ [b](https://y.com/_blank_)_', '![x](https://a.b/(c)) _y_',
  ];
  for (const src of inputs) {
    const h = md(src);
    // Every tag the renderer makes is one of its own, with only its own attributes.
    for (const tag of h.match(/<[^>]*>/g) || []) {
      assert.match(tag, /^<\/?(?:p|a|em|strong|del|code|button|svg|use|span|b)(?: (?:href|target|rel|type|class|data-src|data-alt|title|aria-hidden)="[^"<>]*")*\/?>$/, `${src} → ${tag}`);
    }
    assert.ok(!/\u0000|undefined/.test(h), h);
  }
});

test('md: long link-like input renders quickly', () => {
  for (const src of ['https://' + 'a.'.repeat(30000), '[x](https://' + '('.repeat(30000) + ')', ('https://a.b/_(x)_ ').repeat(5000), 'https://' + '(a)'.repeat(20000) + '!']) {
    const t0 = performance.now();
    md(src);
    assert.ok(performance.now() - t0 < 1500, src.slice(0, 30));
  }
});

test('shortModelName: drops leading provider/brand names when space is tight', () => {
  assert.equal(shortModelName('DeepSeek V4.1 Flash 1017', 'deepseek/deepseek-v4.1-flash-1017'), 'V4.1 Flash 1017');
  assert.equal(shortModelName('Claude Opus 5.6', 'anthropic/claude-opus-5.6'), 'Opus 5.6');
  assert.equal(shortModelName('Anthropic: Claude Opus 5.6', 'anthropic/claude-opus-5.6'), 'Opus 5.6');
  assert.equal(shortModelName('Anthropic Claude Sonnet 5.5', 'claude-sonnet-5-5'), 'Sonnet 5.5');
  assert.equal(shortModelName('claude-opus-5-6', 'claude-opus-5-6'), 'opus-5-6');
  assert.equal(shortModelName('deepseek-v4.1-flash:free', 'deepseek/deepseek-v4.1-flash:free'), 'v4.1-flash:free');
  assert.equal(shortModelName('Gemini 4 Neon', 'google/gemini-4-neon'), '4 Neon');
  assert.equal(shortModelName('Google Gemma 3 27B', 'google/gemma-3-27b'), 'Gemma 3 27B');
  assert.equal(shortModelName('Qwen3.8 Flash', 'qwen/qwen3.8-flash'), '3.8 Flash');
  assert.equal(shortModelName('Kimi K2.5 Thinking', 'moonshotai/kimi-k2.5'), 'K2.5 Thinking');
  assert.equal(shortModelName('Grok 4.7 Fast', 'x-ai/grok-4.7-fast'), '4.7 Fast');
  assert.equal(shortModelName('Mistral Large 2411', 'mistralai/mistral-large-2411'), 'Large 2411');
  assert.equal(shortModelName('SubQ Savant 1.4', 'subq-savant-1.4'), 'Savant 1.4');
  assert.equal(shortModelName('StepFun Step 3', 'stepfun/step-3'), 'Step 3');
  assert.equal(shortModelName('Arcee Trinity Large', 'arcee-ai/trinity-large'), 'Trinity Large');
  // Non-provider names and bare provider names stay intact.
  assert.equal(shortModelName('GPT-6.2 Sol', 'openai/gpt-6.2-sol'), 'GPT-6.2 Sol');
  assert.equal(shortModelName('Codestral 2501', 'mistralai/codestral-2501'), 'Codestral 2501');
  assert.equal(shortModelName('Llama 4 Maverick', 'meta-llama/llama-4-maverick'), 'Llama 4 Maverick');
  assert.equal(shortModelName('DeepSeek', 'deepseek/deepseek'), 'DeepSeek');
  assert.equal(shortModelName('Claude', 'anthropic/claude'), 'Claude');
  assert.equal(shortModelName('', ''), '');
});

test('companion button: shows a green connected circle when connected without an update', () => {
  const html = read('src/panel/sidepanel.html');
  const css = read('src/panel/sidepanel.css');
  const js = read('src/panel/sidepanel.js');
  assert.match(html, /id="companionBtn"[\s\S]*?<span class="conn-dot" id="companionConnDot" hidden aria-hidden="true"><\/span><span class="upd-dot" id="companionDot" hidden><\/span>/);
  assert.match(css, /\.conn-dot \{ background: var\(--ok\); \}/);
  assert.match(css, /--ok:\s*#[0-9a-f]{6};/i);
  assert.match(js, /\$\('#companionConnDot'\)\.hidden = !here \|\| old;/);
});

test('composer, boxed chips & user bubbles: use a blurred background over a wallpaper without a gradient overlay or blocking nested menus', () => {
  const css = read('src/panel/sidepanel.css');
  assert.match(css, /\[data-wall\] main#scroll \{[^}]*var\(--wall\) center \/ cover fixed/);
  assert.match(css, /\[data-wall\] \.composer \{[^}]*background: transparent;/);
  const before = css.match(/\[data-wall\] \.composer::before \{([^}]*)\}/)?.[1] || '';
  assert.match(before, /backdrop-filter: var\(--glass-blur\);/);
  assert.doesNotMatch(before, /linear-gradient/);
  const chip = css.match(/\[data-wall\] \.step\.boxed \{([^}]*)\}/)?.[1] || '';
  assert.match(chip, /background: transparent;/);
  assert.match(chip, /backdrop-filter: var\(--glass-blur\);/);
  assert.doesNotMatch(chip, /linear-gradient/);
  const bubble = css.match(/\[data-wall\] \.bubble \{([^}]*)\}/)?.[1] || '';
  assert.match(bubble, /background: transparent;/);
  assert.match(bubble, /backdrop-filter: var\(--glass-blur\);/);
  assert.doesNotMatch(bubble, /linear-gradient/);
  assert.match(css, /prefers-reduced-transparency: reduce[\s\S]*?\[data-wall\] \.composer::before, \[data-wall\] \.step\.boxed \{[^}]*backdrop-filter: none !important;/);
  assert.match(css, /prefers-reduced-transparency: reduce[\s\S]*?\[data-wall\] \.bubble \{[^}]*backdrop-filter: none !important;/);
});

test('usage popups: blur the same wallpaper as the composer unless transparency is reduced', () => {
  const css = read('src/panel/sidepanel.css');
  const glass = css.match(/@media not \(prefers-reduced-transparency: reduce\) \{([\s\S]*?)\n\}/)?.[1] || '';
  assert.match(glass, /\[data-wall\] \.turn, \[data-wall\] \.totals \{ animation-fill-mode: backwards;/);
  const tip = glass.match(/\[data-wall\] \.has-tip \.tip \{([^}]*)\}/)?.[1] || '';
  assert.match(tip, /--tooltip-bg: transparent;/);
  assert.match(tip, /background: transparent;/);
  assert.match(tip, /backdrop-filter: var\(--glass-blur\);/);
  assert.match(tip, /--tip-border: var\(--wall-rim\);/);
});

test('slash palette: uses a borderless selected highlight with no keystroke hint footer', () => {
  const html = read('src/panel/sidepanel.html');
  const css = read('src/panel/sidepanel.css');
  assert.doesNotMatch(html, /class="slash-hint"/);
  const sel = css.match(/\.slash-opt\[aria-selected="true"\] \{([^}]*)\}/)?.[1] || '';
  assert.match(sel, /background:/);
  assert.doesNotMatch(sel, /box-shadow|border/);
});

test('box loader: uses borderless 3x3 matrix and label shimmer with no perimeter tracer or bouncer', () => {
  const html = read('src/panel/sidepanel.html');
  const css = read('src/panel/sidepanel.css');
  const js = read('src/panel/sidepanel.js');
  const act = read('src/panel/activity.js');
  assert.doesNotMatch(html, /class="tracer"|class="bouncer"/);
  assert.doesNotMatch(js, /step-tracer/);
  assert.doesNotMatch(css, /\.tracer\b|\.bouncer\b|\.step-tracer\b/);
  assert.match(html, /id="actIcon"[^>]*><span class="mtx">/);
  assert.match(act, /export const MATRIX_HTML/);
  assert.match(js, /boxed \? MATRIX_HTML : icon/);
  const actIcon = css.match(/\.act-icon \{([^}]*)\}/)?.[1] || '';
  assert.doesNotMatch(actIcon, /border|background/);
  const chipRunIcon = css.match(/\.step\.boxed\.running \.sicon \{([^}]*)\}/)?.[1] || '';
  assert.match(chipRunIcon, /background: transparent/);
  assert.match(chipRunIcon, /border-color: transparent/);
  assert.match(css, /body\.running:not\(\.paused\) \.act-label \{[^}]*textShimmer/);
  assert.match(css, /\.step\.boxed\.running \.slabel \{[^}]*textShimmer/);
});
