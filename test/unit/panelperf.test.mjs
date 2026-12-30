// The side panel's own overhead: what was changed to cut it must not change what
// is shown or sent. Streamed markdown parsed piece by piece equals a parse of the
// whole text at every step; a step's details built on demand are the HTML that
// used to be built up front; a request body assembled around its screenshots is
// byte for byte what JSON.stringify writes.
import '../helpers/stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { md, mdBlocks, MdStream } from '../../src/panel/md.js';
import { stepBodyHtml } from '../../src/panel/stepbody.js';
import { encodeBody } from '../../src/llm/wire.js';
import { longNote, finalReport } from '../../e2e/replays/long-run.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Markdown as models write it, including the shapes that arrive half-written.
export const MD_CORPUS = [
  longNote(5), finalReport(),
  '# Title\n\nA paragraph with **bold**, *italic*, _also italic_, ~~gone~~, `code` and a [link](https://example.com/a?b=1).\nSecond line of it.\n\nNext paragraph.',
  'Intro\n```js\nconst a = `tick`;\n// # not a heading\n| not | a table |\n```\nafter the fence\n```\nno language\n```',
  'An unclosed fence:\n```python\ndef f():\n    return 1\n',
  '| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\ntext right after\n\n| lonely | row |\nnot a separator',
  '| a | b |\n|:--|--:|',
  '- one\n- two\n  continued\n- [ ] todo\n- [x] done\n1. first\n2) second\n\n* star\n+ plus',
  '> quoted **text**\n> - a list\n> - inside\n>\n> ```\n> code\n> ```\nout again',
  'a\n\n---\n\nb\n***\n___\n-- not a rule',
  '#nospace\n# \n#### four\n##### five is a paragraph\ntext\n# heading after text',
  'line one\r\nline two\r\n\r\n- item\r\n',
  'Misnested _a **b_ c** and <b>raw</b> & "quotes" <script>alert(1)</script>',
  'https://example.com/x, (https://example.com/y). [t](http://z.example/q?a=1&b=2)',
  '\n\n\n  leading blanks\n\n\n\ntrailing blanks\n\n\n',
  '1. a\n\n2. b\n\n   not a continuation\n   - nested looking',
  'Inline $a_i + b^2$ and \\(\\frac{1}{2}\\) with ![pic](https://example.com/p.png).\n\n$$\nx = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n$$\n\n$$E = mc^2$$\n\nCosts $5 to $10.',
  'Unclosed math:\n$$\n\\sum_{i=1}^n x_i\n',
  '',
  '|',
  '`',
  '```',
];

test('mdBlocks: md() is its blocks joined, and each block is one top-level element', () => {
  for (const doc of MD_CORPUS) {
    const blocks = mdBlocks(doc);
    assert.equal(blocks.join(''), md(doc));
    for (const b of blocks) {
      const tag = b.match(/^<(pre|h[3-6]|hr|blockquote|div|ul|ol|p)\b/)?.[1];
      assert.ok(tag, `block starts with a block element: ${b.slice(0, 40)}`);
      if (tag !== 'hr') assert.ok(b.endsWith(`</${tag}>`), `block ends where it began: ${b.slice(-40)}`);
    }
  }
});

// Feeds a document in pieces and checks every step against a parse from scratch.
function streamEquals(doc, sizes) {
  const s = new MdStream();
  let at = 0, k = 0, steps = 0;
  for (;;) {
    const shown = doc.slice(0, at);
    assert.deepEqual(s.update(shown), mdBlocks(shown), `after ${at} of ${doc.length} chars: ${JSON.stringify(shown.slice(-60))}`);
    steps++;
    if (at >= doc.length) return steps;
    at = Math.min(doc.length, at + sizes[k++ % sizes.length]);
  }
}

test('MdStream: a text parsed as it grows equals a parse of the whole at every step', () => {
  let steps = 0;
  for (const doc of MD_CORPUS) for (const sizes of [[1], [2], [3, 1, 7], [5], [16, 1], [64], [400]]) steps += streamEquals(doc, sizes);
  assert.ok(steps > 15000, `${steps} steps checked`);
});

test('MdStream: random documents in random pieces', () => {
  // The same documents every run: lines drawn from the shapes that start, continue or end a block.
  let seed = 20261208;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const LINES = ['', '', 'plain text', 'more **bold** text', '# head', '## head 2', '#', '- item', '  continued', '1. num', '* star', '> quote', '> - q item', '>',
    '```', '```js', '~~~', '| a | b |', '|---|---|', '|--', '| 1 | 2 |', '|', '---', '***', '- [ ] box', 'text | with | pipes', '    indented', '`code` and _em_', 'https://example.com/p', '\r'];
  for (let d = 0; d < 300; d++) {
    const doc = Array.from({ length: 2 + rnd(24) }, () => LINES[rnd(LINES.length)]).join('\n');
    streamEquals(doc, [1 + rnd(9), 1 + rnd(3), 1 + rnd(30)]);
  }
});

test('MdStream: only the unsettled tail is parsed again, and settled blocks keep their identity', () => {
  const doc = finalReport();
  const s = new MdStream();
  let prev = [];
  let kept = 0, total = 0;
  for (let at = 0; at <= doc.length; at += 4) {
    const blocks = s.update(doc.slice(0, at));
    let same = 0;
    while (same < prev.length && same < blocks.length && prev[same] === blocks[same]) same++;
    kept += same; total += blocks.length;
    prev = blocks.slice();
  }
  // A long report settles block by block: nearly all of each update is carried over.
  assert.ok(kept / total > 0.9, `kept ${kept} of ${total} blocks across updates`);
  // Text that is not a continuation starts over.
  assert.deepEqual(s.update('other text'), mdBlocks('other text'));
  assert.deepEqual(s.update(''), []);
});

test('ordinary step details: built on demand, the same HTML as before', () => {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  // What Turn.step's done() wrote into the step body up to 1.22.0.
  const before = ({ ok, args, result, reasoning }) => {
    const argStr = args && Object.keys(args).length ? JSON.stringify(args, null, 1) : '';
    return (argStr ? `<span class="k">Input</span><pre>${esc(argStr)}</pre>` : '') +
      (reasoning ? `<span class="k">Thinking</span><pre>${esc(reasoning)}</pre>` : '') +
      (result ? `<span class="k">${ok ? 'Result' : 'Error'}</span><pre>${esc(result.length > 6000 ? result.slice(0, 6000) + '\n…' : result)}</pre>` : '');
  };
  const cases = [
    { ok: true, args: { ref: 'e12', text: 'a <b> & "c"' }, result: 'Clicked [e12] button "Save"\n<done>' },
    { ok: false, args: { query: 'x' }, result: 'Error: nothing matched' },
    { ok: true, args: {}, result: 'x'.repeat(6000) },
    { ok: true, args: {}, result: 'y'.repeat(6001) },
    { ok: true, args: undefined, result: '' },
    { ok: true, args: null, result: undefined },
    { ok: true, args: { a: 1 }, result: 'r', reasoning: 'thought <i>hard</i>' },
    { ok: false, args: { nested: { list: [1, 2, { deep: '"' }] } }, result: 'Skipped', reasoning: '' },
  ];
  for (const c of cases) assert.equal(stepBodyHtml(c), before(c));
});

test('expert details show the question in plain text and keep the complete JSON available', () => {
  const args = { last_view: true, questions: ['A < B & C?'], screenshots: [{ region: [1, 2, 3, 4] }] };
  const html = stepBodyHtml({ name: 'consult', ok: true, args, result: 'Yes <indeed>' });
  assert.match(html, /Question<span>JSON/);
  assert.match(html, /<div dir="auto">A &lt; B &amp; C\?<\/div>/);
  assert.match(html, /Last view/);
  assert.match(html, /1 screenshot</);
  assert.match(html, /Answer<\/span>.*Yes &lt;indeed&gt;/);
  const raw = html.match(/<pre>([\s\S]*?)<\/pre>/)[1];
  assert.deepEqual(JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&amp;', '&')), args);
  assert.doesNotMatch(stepBodyHtml({ name: 'ask_user', args }), /expert-input/);
  assert.match(stepBodyHtml({ name: 'consult', args: { questions: [] } }), /Input<\/span><pre>/);
});

test('expert details number batches and escape context, reasoning and errors', () => {
  const args = { question: 'First?', questions: ['<second>'], context: '<context>', text_selector: 'p', effort: 'high' };
  const html = stepBodyHtml({ name: 'consult', ok: false, args, reasoning: '<thought>', result: '<error>' });
  assert.match(html, /Questions<span>JSON/);
  assert.match(html, /<ol>.*First\?.*&lt;second&gt;.*<\/ol>/);
  assert.match(html, /Context<\/span>.*&lt;context&gt;/);
  assert.match(html, /Page text.*High effort/);
  assert.match(html, /Thinking<\/span>.*&lt;thought&gt;.*Error<\/span>.*&lt;error&gt;/);
  assert.doesNotMatch(html, /<(second|context|thought|error)>/);
});

test('stopped steps keep the question and any thinking without an error message', () => {
  const html = stepBodyHtml({ name: 'consult', ok: false, cancelled: true, args: { question: 'Which one?' },
    reasoning: 'Comparing', result: 'Cancelled: the user stopped the agent.' });
  assert.match(html, /Which one\?.*Comparing.*You stopped the agent\./s);
  assert.doesNotMatch(html, /Error|Cancelled:/);
  assert.match(stepBodyHtml({ ok: false, cancelled: true }), /You stopped the agent\./);
});

test('encodeBody: byte for byte what JSON.stringify writes', async () => {
  const img = (n, seed = 'Ab9+/xYz') => `data:image/jpeg;base64,${seed.repeat(Math.ceil(n / seed.length)).slice(0, n)}`;
  const text = async (v) => (typeof v === 'string' ? v : await v.text());
  const shot = (url, extra = {}) => ({ role: 'user', content: [{ type: 'text', text: 'View 3 “quoted” — dash' }, { type: 'image_url', image_url: { url, ...extra } }] });
  const base = { model: 'm', stream: true, tools: [{ type: 'function', function: { name: 'click', description: 'Click — “it”', parameters: { type: 'object', properties: {} } } }] };
  const bodies = [
    { ...base, messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'hi' }] },
    { ...base, messages: [{ role: 'user', content: 'x' }, shot(img(5000)), { role: 'assistant', content: 'ok' }, shot(img(80000, 'Zz09+/')), shot(img(5000))] },
    // The same capture twice, a tiny one, one with a field beside the URL.
    { ...base, messages: [shot(img(300)), shot(img(300)), shot(img(64)), shot(img(9000), { detail: 'high' })] },
    // URLs JSON has to escape, or that aren't captures at all: written the ordinary way.
    { ...base, messages: [shot('data:image/png;base64,AA"BB'), shot('data:image/png;base64,AA\\BB'), shot('https://example.com/a.png'), shot(`data:image/png;base64,${'é'.repeat(3000)}`), shot('data:image/png;base64,AA\nBB' + 'C'.repeat(3000))] },
    // Text that looks like the markers a splice could leave behind.
    { ...base, messages: [{ role: 'user', content: '\u0000IMG0\u0000 "@@img:0@@" \\u0000 {"url":"data:image/png;base64,AAAA"}' }, shot(img(4096))] },
    // Anthropic's shape: the bytes without the data: prefix.
    { model: 'c', system: [{ type: 'text', text: 's' }], messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img(7000).split(',')[1] } }, { type: 'text', text: 't' }] }] },
    { ...base, messages: [] },
  ];
  let spliced = 0;
  for (const b of bodies) {
    const want = JSON.stringify(b);
    const got = encodeBody(b);
    if (typeof got !== 'string') spliced++;
    assert.equal(await text(got), want);
    if (typeof got !== 'string') {
      assert.equal(got.type, 'application/json');
      assert.equal(got.size, Buffer.byteLength(want), 'the same number of bytes on the wire');
    }
  }
  assert.ok(spliced >= 3, `${spliced} bodies took the spliced path`);
  // Small bodies and bodies without captures stay plain strings.
  assert.equal(typeof encodeBody(bodies[0]), 'string');
  // The object handed in is not changed.
  const b = bodies[1], before = JSON.stringify(b);
  encodeBody(b);
  assert.equal(JSON.stringify(b), before);
});

test('the panel streams through MdStream and builds step details on demand', () => {
  const panel = fs.readFileSync(path.join(ROOT, 'src/panel/sidepanel.js'), 'utf8');
  assert.match(panel, /new MdStream\(\)/);
  assert.match(panel, /stepBodyHtml\(/);
  assert.match(panel, /replaySlices\(/);
  assert.match(panel, /slimMessagesForStorage\(/);
  // A sibling rule with a bare tag on its left makes the browser restyle every
  // such tag under a parent whenever a child comes or goes, and a rule under
  // body[data-phase] that ends in a bare tag does it on every phase change.
  const css = fs.readFileSync(path.join(ROOT, 'src/panel/sidepanel.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...css.matchAll(/(^|[{}])\s*([^{}@]+)\{/g)].flatMap((m) => m[2].split(',')).map((s) => s.trim()).filter(Boolean);
  const bareSibling = selectors.filter((s) => /(^|[\s>+~])[a-z][a-z0-9]*\s*[+~]\s*[^=]/i.test(s.replace(/\([^()]*\)/g, '()')));
  assert.deepEqual(bareSibling, [], 'no sibling rule whose left side is only a tag');
  const phaseTag = selectors.filter((s) => /\[data-phase/.test(s) && /(^|[\s>+~])[a-z][a-z0-9]*(::?[a-z-]+)*$/i.test(s));
  assert.deepEqual(phaseTag, [], 'no rule under body[data-phase] that ends in a bare tag');
});
