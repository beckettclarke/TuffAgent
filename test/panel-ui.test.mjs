// Panel UI pieces that run without a browser: markdown lists and code blocks,
// the bundled icon set, model-picker sorting, and the custom-endpoint test.
import './stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { md, mdBlocks } from '../md.js';
import { sortModels } from '../modelsort.js';
import { endpointReport, probeEndpoint, toolSupport } from '../endpoint.js';

const { fa, iconName, ALIAS, toolIcon, providerIcon } = await import('../icons.js');
const { SYMBOLS } = await import('../iconset.js');
const { COMMANDS } = await import('../slash.js');
const root = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');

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

test('icons: every name the panel uses draws a bundled symbol', () => {
  const names = new Set();
  const add = (re, src) => { for (const m of src.matchAll(re)) names.add(m[1]); };
  const icons = read('icons.js');
  add(/'([a-z0-9-]+)'/g, icons.slice(icons.indexOf('const KEY')));
  for (const f of ['sites/gdocs.js', 'sites/gsheets.js', 'sites/canva.js']) {
    const s = read(f);
    const at = s.indexOf('icon(name, a)');
    add(/'([a-z0-9-]+)'/g, s.slice(at, s.indexOf('tools: [', at)));
  }
  for (const a of ['left', 'center', 'right', 'justify']) names.add(`align-${a}`);
  const sp = read('sidepanel.js');
  add(/\bfa\('([a-z0-9-]+)'/g, sp);
  add(/icon: '([a-z0-9-]+)'/g, sp);
  add(/icon: '([a-z0-9-]+)'/g, read('inputs.js'));
  add(/, '([a-z0-9-]+)'\],/g, sp.slice(sp.indexOf('const SUGGESTIONS'), sp.indexOf('const SUGGESTIONS') + 4000));
  add(/: '([a-z0-9-]+)'/g, read('activity.js').match(/const ICONS = \{[^}]*\}/)[0]);
  for (const c of COMMANDS) names.add(c.icon);
  // Tool names that are switch cases, not icons.
  const cases = new Set([...icons.matchAll(/case '([a-z_]+)'/g)].map((m) => m[1]));
  const missing = [...names].filter((n) => !cases.has(n) && !/_/.test(n) && !SYMBOLS[ALIAS[n] || n]);
  assert.deepEqual(missing.filter((n) => !['interactive', 'dismiss', 'select', 'navigate', 'find', 'click', 'batch', 'drag', 'reorder', 'hover', 'screenshot', 'bookmarks', 'downloads', 'consult', 'checklist', 'dialog', 'wait'].includes(n)), []);
  for (const v of Object.values(ALIAS)) assert.ok(SYMBOLS[v], `alias target ${v} is bundled`);
  // Static markup only points at bundled symbols (plus the logo).
  for (const [, id] of read('sidepanel.html').matchAll(/href="#i-([a-z0-9-]+)"/g)) assert.ok(id === 'mark' || SYMBOLS[id], `#i-${id}`);
  assert.equal(iconName(toolIcon('click', { ref: 'e1' })), 'mouse-pointer-2');
  assert.equal(iconName('no-such-icon'), 'file');
  assert.match(providerIcon('subq'), /data-provider="subq"/);
  assert.match(providerIcon('subq-savant-1.4'), /data-provider="subq"/);
});

test('icons: no remote icon stylesheet, no Font Awesome classes left', () => {
  const html = read('sidepanel.html');
  assert.ok(!/<link[^>]+https?:/i.test(html), 'no remote stylesheet');
  for (const f of ['sidepanel.html', 'sidepanel.js', 'activity.js', 'icons.js', 'sidepanel.css']) assert.ok(!/fa-(sharp|regular|solid)/.test(read(f)), f);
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
