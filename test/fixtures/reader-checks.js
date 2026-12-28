// Checks for background reads (reader.js) where they need a real DOM: page
// sources parsed with DOMParser and turned into text, and whole reads through
// fetch of the pages under e2e/fixtures/research/. Serve the repo, open
// /test/reader.html and run `await runReaderChecks()`: one row per check.
// The pure half of reader.js is covered in Node (test/reader.test.mjs).
import * as R from '../../src/tools/reader.js';

const T = window.__tuff;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SITE = 'https://shop.example/laptops/';
// The text the model would get for a page source: main content, lone links only.
const read = (html, o = {}) => {
  const page = R.extractPage(R.parseHtml(html), { url: SITE + 'page.html', ...o });
  return { ...page, text: R.renderLines(page.lines, o.links || 'lone').join('\n') };
};
const wrap = (body, head = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fixture</title>${head}</head><body>${body}</body></html>`;

const ARTICLE = wrap(`
<header class="site-header"><a href="/">The Daily Ledger</a><nav><a href="/world">World</a><a href="/business">Business</a><a href="/subscribe">Subscribe</a></nav></header>
<div id="onetrust-banner" class="cookie-consent">We value your privacy. <button>Accept all cookies</button></div>
<main>
  <article>
    <header><h1>Harbour bridge reopens after <em>two-year</em> repair</h1><p class="byline">By Mara Lindqvist · 4 March 2026</p></header>
    <p>The bridge reopened on Tuesday, <a href="/2024/closure">two years after it closed</a> for repairs that cost 48 million and ran 10<sup>6</sup> hours over three shifts, the port authority said in its long-awaited statement on the works.</p>
    <figure><img src="/img/bridge.jpg" alt="The bridge at dawn"><figcaption>The bridge on its first morning back.</figcaption></figure>
    <blockquote><p>We said two years and it took two years.</p></blockquote>
    <h2>What changes for drivers</h2>
    <ul><li>Tolls stay at <s>4.50</s> 3.80 until June</li><li>Lorries over 30 tonnes use the tunnel<ul><li>except at night</li></ul></li></ul>
    <ol start="3"><li>Third step</li><li>Fourth step</li></ol>
    <p><a href="https://port.example/report.pdf">Read the full report</a></p>
    <p hidden>Hidden draft note.</p><div style="display: none">Invisible tracking text.</div>
    <span aria-hidden="true">chevron_right</span>
    <footer><p>Filed under Transport.</p></footer>
  </article>
  <aside><h3>Most read</h3><a href="/a">Ferry strike enters second week</a></aside>
</main>
<footer class="site-footer"><p>© 2026 The Daily Ledger. <a href="/privacy">Privacy</a> <a href="/contact">Contact the newsroom: desk@ledger.example</a></p>
  <p>The Daily Ledger is published by Ledger Media Group. Registered office: 12 Quay Street. Reproduction in whole or in part without written permission is prohibited. Prices and availability in advertisements are the advertisers' own.</p></footer>
<script>window.__readerRan = 'article';</script>`);

const PRODUCT = wrap(`
<nav><a href="/">Home</a><a href="/laptops">Laptops</a></nav>
<div role="main">
  <h1>Dune 13 Air</h1>
  <p class="price">List price <del>$1,449</del> <strong>Now $1,249</strong></p>
  <select><option>Silver</option><option>Graphite</option></select><input type="text" value="typed"><button>Add to basket</button>
  <table><caption>Specifications</caption>
    <tr><th>Weight</th><td>0.98 kg</td></tr>
    <tr><th>Display</th><td>13-inch<br>450 nits</td></tr>
    <tr><th>Ports</th><td><ul><li>2 × USB-C</li><li>headphone</li></ul></td></tr>
    <tr hidden><th>Internal SKU</th><td>X-99</td></tr>
  </table>
  <dl><dt>Warranty</dt><dd>2 years</dd><dt>Returns</dt><dd>30 days</dd></dl>
  <a href="/laptops/ember-16"><div class="card"><img alt="Ember 16 photo" src="e.jpg"><h3>Ember 16</h3><p>From $1,799</p></div></a>
  <iframe src="https://video.example/embed/42" width="560" height="315"></iframe><iframe src="https://track.example/px" width="0" height="0"></iframe>
</div>`);

const SEARCH = wrap(`
<header><form role="search"><input name="q" value="lightest laptop"></form></header>
<div id="results">
  <div class="result"><h3><a href="https://reviews.example/lightest-laptops-2026">The lightest laptops of 2026</a></h3><cite>reviews.example</cite><p>We weighed forty machines. The lightest came in under a kilogram.</p></div>
  <div class="result"><h3><a href="/url?q=second">Ultralight buyers' guide</a></h3><p>What to give up for a lighter bag: ports, battery, sometimes the fan.</p></div>
  <div class="result"><h3><a href="relative/third.html">Forum: is 0.98 kg too light?</a></h3><p>Long thread, 214 replies.</p></div>
</div>
<nav aria-label="Pagination"><a href="?q=lightest+laptop&page=2">Next page</a></nav>
<footer><a href="/settings">Search settings</a></footer>`);

const DOCS = wrap(`
<nav class="sidebar"><ul><li><a href="/docs/install">Install</a></li><li><a href="/docs/config">Config</a></li></ul></nav>
<main>
  <h1>Configuration</h1>
  <p>Set <code>retries</code> in <code>tuff.config.js</code>, or pass <kbd>--retries</kbd>.</p>
  <pre><code class="language-js">export default {
  retries: 3,
  hosts: ['a', 'b'],
};
</code></pre>
  <pre>$ tuff run<br>done in 2s</pre>
  <div class="highlight"><pre><span class="line">first line</span>
<span class="line">  indented line</span></pre></div>
  <h2>Options</h2>
  <table><thead><tr><th>Option</th><th>Default</th><th>Meaning</th></tr></thead><tbody><tr><td><code>retries</code></td><td>3</td><td>How often a failed step is tried again</td></tr></tbody></table>
  <details><summary>Why three?</summary><p>Because two was too few.</p></details>
</main>`);

const SHELL = wrap(`<noscript>You need to enable JavaScript to run this app.</noscript><div id="root"></div><script src="/static/js/main.8f3a.js"></script><script src="/static/js/vendor.js"></script>`,
  `<meta name="description" content="Dune 13 Air, the laptop under a kilogram."><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Dune 13 Air","offers":{"@type":"Offer","price":"1249.00","priceCurrency":"USD","availability":"https://schema.org/InStock"}}</script>`);
const LOGIN = wrap(`<main><h1>Sign in to Fernhill</h1><form><label>Email <input type="email" name="email"></label><label>Password <input type="password" name="password"></label><button>Sign in</button></form><p><a href="/forgot">Forgot your password?</a></p></main>`);
const CAPTCHA = `<!doctype html><html><head><title>Just a moment...</title></head><body><h1>Checking your browser before accessing shop.example</h1><div class="cf-turnstile"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></body></html>`;
const INERT = `<!doctype html><html><head><title>Inert</title><link rel="stylesheet" href="/test/reader-beacon.css"><script>window.__readerRan = 1;</script><script src="/test/reader-beacon.js"></script></head>
<body onload="window.__readerRan = 5"><img src="/test/reader-beacon.gif" onerror="window.__readerRan = 2" onload="window.__readerRan = 3"><iframe src="/test/reader-beacon.html"></iframe><video src="/test/reader-beacon.mp4" autoplay></video><p onclick="window.__readerRan = 4">Text stays.</p><script>document.title = 'Changed by script'; window.__readerRan = 6;</script></body></html>`;
const LAYOUT = wrap(`<table><tr><td><table><tr><td>1.</td><td><a href="https://news.example/story-one">Story one</a> (news.example)</td></tr><tr><td>2.</td><td><a href="https://blog.example/story-two">Story two</a> (blog.example)</td></tr></table></td></tr></table>
<table><tr><td>Menu</td><td><h2>Old-school content</h2><p>First paragraph of a page laid out with a table.</p><p>Second paragraph.</p></td></tr></table>`);

// What real sites did to the first version (Wikipedia, GitHub, BBC, Amazon, MDN, Python docs).
const REAL = wrap(`
<main>
  <header class="page-titlebar"><h1>Laptop</h1><div class="lang-menu"><ul>
    <li><a href="https://af.wiki.example/wiki/Skootrekenaar">Afrikaans</a></li><li><a href="https://de.wiki.example/wiki/Notebook">Deutsch</a></li>
    <li><a href="https://fr.wiki.example/wiki/Portable">Français</a></li><li><a href="https://es.wiki.example/wiki/Portatil">Español</a></li></ul></div></header>
  <div class="aok-hidden"><h3>Sorry, there was a problem.</h3></div><div class="d-none">Never shown.</div><div class="js-hide">Hidden until asked for.</div>
  <div class="hidden md:block">Shown on desktop.</div><div class="d-none d-md-block">Bootstrap desktop text.</div><div class="overflow-hidden">Clipped, not hidden.</div>
  <p>The first sentence
     runs over several source lines and has a
     <a href="/wiki/Clamshell">clamshell</a> link in it, which stays text because the paragraph around it is prose and not a list of places to go.</p>
  <p class="topics"><a href="/t/js">
      javascript
    </a><a href="/t/linux">
      linux
    </a></p>
  ${[1, 2, 3, 4, 5].map((n) => `<h2>Section ${n}</h2><span class="editsection">[<a href="/w/index.php?action=edit&section=${n}">edit</a>]</span><p>Text of section ${n}.</p>`).join('\n  ')}
  <div class="card"><a href="/story/1"><img alt="A photo of the bridge" src="x.jpg"></a><h3><a href="/story/1">Bridge reopens</a></h3></div>
  <div class="card"><a href="/story/2"><img alt="A lone picture link" src="y.jpg"></a></div>
</main>`);
const REPO = wrap(`<main><div class="repo"><h2>Repository navigation</h2><ul><li>Code</li><li>Issues 1.2k</li><li>Pull requests 340</li></ul><p>About this repository: topics, releases and contributors.</p></div>
  <article class="markdown-body"><h1>Project</h1>${'<p>The README explains what the project is, how to build it and how to send a patch, at some length, so it is most of what this page says.</p>'.repeat(6)}</article></main>`);

window.runReaderChecks = async () => {
  const out = [];
  const check = async (name, fn) => {
    try {
      const r = await fn();
      out.push({ name, pass: r === true || r?.pass === true, detail: r === true ? '' : r?.detail ?? String(r) });
    } catch (e) { out.push({ name, pass: false, detail: 'threw: ' + (e.stack || e.message) }); }
  };
  const has = (s, ...parts) => {
    const miss = parts.filter((p) => !s.includes(p));
    return miss.length ? { pass: false, detail: `missing ${JSON.stringify(miss)} in:\n${s.slice(0, 2500)}` } : true;
  };
  const lacks = (s, ...parts) => {
    const hit = parts.filter((p) => s.includes(p));
    return hit.length ? { pass: false, detail: `should not contain ${JSON.stringify(hit)}:\n${s.slice(0, 2500)}` } : true;
  };
  const both = (...rs) => rs.find((r) => r !== true) || true;
  const eq = (a, b) => (a === b ? true : { pass: false, detail: `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}` });

  // ── An article ──
  const art = read(ARTICLE);
  await check('article: headings, prose, quote and lists in snapshot conventions', () => has(art.text,
    '# Harbour bridge reopens after two-year repair', 'By Mara Lindqvist · 4 March 2026', '## What changes for drivers',
    '> We said two years and it took two years.', '- Lorries over 30 tonnes use the tunnel', '  - except at night', '3. Third step', '4. Fourth step',
    'img "The bridge at dawn"', 'The bridge on its first morning back.'));
  await check('article: a link in prose is read as text, a line that is a link keeps its URL', () => both(
    has(art.text, 'The bridge reopened on Tuesday, two years after it closed for repairs', '[Read the full report](https://port.example/report.pdf)'),
    lacks(art.text, '/2024/closure')));
  await check('article: a struck-through price and a raised number are marked', () => has(art.text, 'Tolls stay at ~~4.50~~ 3.80 until June', 'ran 10^6 hours'));
  await check('article: navigation, site header and footer, cookie banner and aside are left out; the article\'s own header and footer stay', () => both(
    lacks(art.text, 'Subscribe', 'We value your privacy', 'Accept all cookies', 'Most read', 'Ferry strike', 'Contact the newsroom', 'The Daily Ledger. '),
    has(art.text, 'By Mara Lindqvist', 'Filed under Transport.'),
    eq(art.dropped, true)));
  await check('article: scripts, hidden nodes and decoration are never text', () => lacks(art.text, '__readerRan', 'Hidden draft note', 'Invisible tracking text', 'chevron_right'));
  await check('article: a query searches the whole page, furniture included, and prints links', () => {
    const whole = R.extractPage(R.parseHtml(ARTICLE), { url: SITE + 'page.html', whole: true });
    const hit = R.grepLines(whole.lines, 'contact newsroom', 4000);
    const closure = R.grepLines(whole.lines, 'closed for repairs', 4000);
    return both(has(hit, '1 matching line', '[Contact the newsroom: desk@ledger.example](https://shop.example/contact)'),
      has(closure, '[two years after it closed](https://shop.example/2024/closure)'));
  });
  await check('article: selector reads one element, and says when nothing matches', () => {
    const one = read(ARTICLE, { selector: 'aside' });
    const none = read(ARTICLE, { selector: '#nope' });
    return both(has(one.text, '### Most read', '[Ferry strike enters second week](https://shop.example/a)'), lacks(one.text, 'Harbour bridge'), eq(none.missing, true));
  });
  await check('article: its numbers say an ordinary page', () => {
    const d = R.diagnose({ ...art.stats, title: art.title, htmlChars: ARTICLE.length }, { status: 200 });
    return both(eq(d.kind, 'ok'), eq(art.stats.passwords, 0), art.stats.textChars > 600 || { pass: false, detail: JSON.stringify(art.stats) });
  });

  // ── A product page ──
  const prod = read(PRODUCT);
  await check('product: spec table rows on one line, hidden rows out, cell lines joined', () => both(
    has(prod.text, 'Specifications', '| Weight | 0.98 kg |', '| Display | 13-inch; 450 nits |', '| Ports | - 2 × USB-C; - headphone |'),
    lacks(prod.text, 'Internal SKU')));
  await check('product: the old price is marked as struck, the current one is plain', () => has(prod.text, 'List price ~~$1,449~~ Now $1,249'));
  await check('product: term and value pairs read on one line', () => has(prod.text, 'Warranty: 2 years', 'Returns: 30 days'));
  await check('product: a card link puts its URL on the card\'s heading', () => both(
    has(prod.text, '### [Ember 16](https://shop.example/laptops/ember-16)', 'From $1,799', 'img "Ember 16 photo"'),
    lacks(prod.text, '[Ember 16 photo]')));
  await check('product: form controls are not text; an embedded frame is named, a tracking pixel is not', () => both(
    lacks(prod.text, 'Silver', 'Graphite', 'typed', 'track.example'), has(prod.text, 'Add to basket', '[frame](https://video.example/embed/42)')));

  // ── Search results ──
  const res = read(SEARCH);
  await check('search results: every result is a heading link with an absolute URL and its snippet', () => has(res.text,
    '### [The lightest laptops of 2026](https://reviews.example/lightest-laptops-2026)', 'We weighed forty machines. The lightest came in under a kilogram.',
    '### [Ultralight buyers\' guide](https://shop.example/url?q=second)', '### [Forum: is 0.98 kg too light?](https://shop.example/laptops/relative/third.html)', 'Long thread, 214 replies.'));
  await check('search results: pagination is furniture in a plain read and found by a query', () => {
    const whole = R.extractPage(R.parseHtml(SEARCH), { url: SITE + 'page.html', whole: true });
    return both(lacks(res.text, 'Next page', 'Search settings'), has(R.grepLines(whole.lines, 'next page', 2000), '[Next page](https://shop.example/laptops/page.html?q=lightest+laptop&page=2)'));
  });

  // ── Documentation ──
  const docs = read(DOCS);
  await check('docs: code blocks keep their lines and indentation, with the language', () => has(docs.text,
    '```js\nexport default {\n  retries: 3,\n  hosts: [\'a\', \'b\'],\n};\n```', '```\n$ tuff run\ndone in 2s\n```', '```\nfirst line\n  indented line\n```'));
  await check('docs: inline code is marked, the options table is rows, closed details are read', () => has(docs.text,
    'Set `retries` in `tuff.config.js`, or pass `--retries`.', '| Option | Default | Meaning |', '| `retries` | 3 | How often a failed step is tried again |', 'Why three?', 'Because two was too few.'));
  await check('docs: the sidebar navigation is left out', () => lacks(docs.text, 'Install', '/docs/config'));
  await check('docs: a query finds a line inside a code block', () => has(R.grepLines(docs.lines, 'hosts', 2000), "» hosts: ['a', 'b'],"));

  // ── Real markup ──
  const real = read(REAL);
  await check('real markup: line breaks in the source are spaces, only <br> breaks a line', () => has(real.text, 'The first sentence runs over several source lines and has a clamshell link in it, which stays text'));
  await check('real markup: spaces around a link\'s text stay outside the link', () => has(real.text, '[javascript](https://shop.example/t/js) [linux](https://shop.example/t/linux)'));
  await check('real markup: a header inside the content that is a menu of links is furniture', () => lacks(real.text, 'Afrikaans', 'Deutsch'));
  await check('real markup: utility classes hide an element, unless it is shown again at desktop widths', () => both(
    lacks(real.text, 'Sorry, there was a problem', 'Never shown.', 'Hidden until asked for.'), has(real.text, 'Shown on desktop.', 'Bootstrap desktop text.', 'Clipped, not hidden.')));
  await check('real markup: a link text the page repeats everywhere ("edit") names no destination and stays text', () => {
    const c = {};
    R.renderLines(real.lines, 'lone', c);
    return both(lacks(real.text, 'action=edit'), has(real.text, '## Section 3', '[edit]', 'Text of section 5.'), c.left >= 5 || { pass: false, detail: `left ${c.left}` },
      has(R.grepLines(real.lines, 'edit', 4000), '[edit](https://shop.example/w/index.php?action=edit&section=1)'));
  });
  await check('real markup: a picture linking where a headline already links gives way; a picture link on its own keeps its URL', () => both(
    has(real.text, 'img "A photo of the bridge"', '### [Bridge reopens](https://shop.example/story/1)', '[img "A lone picture link"](https://shop.example/story/2)'), lacks(real.text, '[img "A photo of the bridge"]')));
  await check('real markup: one article holding most of <main> is the content (a README among repository furniture)', () => {
    const p = read(REPO);
    return both(has(p.text, '# Project', 'The README explains'), lacks(p.text, 'Repository navigation', 'Pull requests'), eq(p.dropped, false));
  });

  // ── Pages a tab would show differently ──
  await check('JS shell: an empty app root with a noscript notice is called a shell, and its metadata is offered', () => {
    const p = read(SHELL);
    const d = R.diagnose({ ...p.stats, title: p.title, htmlChars: SHELL.length }, { status: 200 }, 'Open it in a tab.');
    return both(eq(d.kind, 'shell'), has(d.note, 'JavaScript', 'Open it in a tab.'), eq(p.stats.emptyRoot, true), lacks(p.text, 'You need to enable JavaScript'),
      has((p.about || []).join('\n'), 'description: Dune 13 Air, the laptop under a kilogram.', 'Product name: Dune 13 Air', 'Offer price: 1249.00', 'Offer priceCurrency: USD', 'Offer availability: InStock'));
  });
  await check('login wall: a password field and little else is a sign-in page', () => {
    const p = read(LOGIN);
    const d = R.diagnose({ ...p.stats, title: p.title, htmlChars: LOGIN.length }, { status: 200 });
    return both(eq(p.stats.passwords, 1), eq(d.kind, 'login'), has(d.note, 'sign-in page'));
  });
  await check('captcha: a challenge page is called a block', () => {
    const p = read(CAPTCHA);
    const d = R.diagnose({ ...p.stats, title: p.title, htmlChars: CAPTCHA.length }, { status: 403 });
    return both(eq(d.kind, 'blocked'), has(d.note, 'HTTP 403'), p.stats.captcha > 0 || { pass: false, detail: JSON.stringify(p.stats) });
  });
  await check('meta refresh: the forward address is reported, but not one meant for browsers without scripts', () => {
    const fwd = read(wrap('<p>Moved.</p>', '<meta http-equiv="refresh" content="0; url=/new/place.html">'));
    const nojs = read(wrap('<p>App</p>', '<noscript><meta http-equiv="refresh" content="0; url=/nojs"></noscript>'));
    return both(eq(fwd.stats.refresh, '/new/place.html'), eq(nojs.stats.refresh, ''));
  });

  // ── Tables that are layout ──
  await check('layout tables are read as blocks, the data table inside them as rows with its links', () => {
    const p = read(LAYOUT);
    return both(has(p.text, '| 1. | [Story one](https://news.example/story-one) (news.example) |', '| 2. | [Story two](https://blog.example/story-two) (blog.example) |',
      '## Old-school content', 'First paragraph of a page laid out with a table.', 'Second paragraph.'), lacks(p.text, '| Menu |'));
  });

  // ── Nothing in a read page runs, loads or joins this document ──
  await check('parsed pages are inert: no script runs, no handler fires, nothing is fetched, nothing is attached', async () => {
    delete window.__readerRan;
    const before = performance.getEntriesByType('resource').length;
    const doc = R.parseHtml(INERT);
    const page = R.extractPage(doc, { url: location.origin + '/test/inert.html' });
    doc.querySelector('p').click?.();
    await sleep(400);
    const fetched = performance.getEntriesByType('resource').slice(before).filter((e) => /reader-beacon/.test(e.name)).map((e) => e.name);
    if (window.__readerRan !== undefined) return { pass: false, detail: `page code ran: ${window.__readerRan}` };
    if (fetched.length) return { pass: false, detail: `fetched ${fetched.join(', ')}` };
    if (doc.defaultView !== null) return { pass: false, detail: 'the parsed document has a window' };
    if (document.contains(doc.body) || document.querySelector('iframe, video')) return { pass: false, detail: 'parsed nodes are in the live document' };
    return both(eq(page.title, 'Inert'), has(R.renderLines(page.lines).join('\n'), 'Text stays.'));
  });

  // ── Bytes in other character sets ──
  const bytes = (prefix, body, suffix = '</p></body></html>') => new Uint8Array([...new TextEncoder().encode(prefix), ...body, ...new TextEncoder().encode(suffix)]);
  const decoded = (b, ct = '') => { const d = R.decodeBytes(b, R.sniffCharset(ct, b)); return { ...d, text: read(d.text).text }; };
  await check('charset: windows-1251 named in a <meta>', () => {
    const d = decoded(bytes('<html><head><meta charset="windows-1251"><title>t</title></head><body><p>', [0xCF, 0xF0, 0xE8, 0xE2, 0xE5, 0xF2, 0x2C, 0x20, 0xEC, 0xE8, 0xF0]));
    return both(eq(d.charset, 'windows-1251'), has(d.text, 'Привет, мир'));
  });
  await check('charset: Shift_JIS named in the Content-Type header', () => {
    const d = decoded(bytes('<html><head><title>t</title></head><body><p>', [0x93, 0xFA, 0x96, 0x7B, 0x8C, 0xEA]), 'text/html; charset=Shift_JIS');
    return both(eq(d.charset, 'shift_jis'), has(d.text, '日本語'));
  });
  await check('charset: an old http-equiv <meta> with ISO-8859-1', () => {
    const d = decoded(bytes('<html><head><meta http-equiv="Content-Type" content="text/html; charset=iso-8859-1"></head><body><p>caf', [0xE9]));
    return has(d.text, 'café');
  });
  await check('charset: no label at all is UTF-8 when the bytes are, Windows-1252 when they are not', () => {
    const utf = decoded(bytes('<html><body><p>', [...new TextEncoder().encode('naïve — 12 €')]));
    const latin = decoded(bytes('<html><body><p>na', [0xEF, 0x76, 0x65, 0x20, 0x80]));
    return both(eq(utf.charset, 'utf-8'), has(utf.text, 'naïve — 12 €'), eq(latin.charset, 'windows-1252'), has(latin.text, 'naïve €'));
  });
  await check('charset: a UTF-16 byte-order mark beats everything', () => {
    const src = '<html><head><meta charset="utf-8"></head><body><p>Zürich</p></body></html>';
    const b = new Uint8Array(2 + src.length * 2);
    b[0] = 0xFF; b[1] = 0xFE;
    for (let i = 0; i < src.length; i++) { b[2 + i * 2] = src.charCodeAt(i) & 0xFF; b[3 + i * 2] = src.charCodeAt(i) >> 8; }
    const d = decoded(b, 'text/html; charset=utf-8');
    return both(eq(d.charset, 'utf-16le'), has(d.text, 'Zürich'));
  });

  // ── The query is get_text's own ──
  await check('query: same lines and wording as get_text on a tab, for the same text', () => {
    const lines = document.body.innerText.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().split('\n');
    const bad = [];
    for (const [query, any] of [['light one', false], ['heavy', false], ['kilograms port', false], ['third word unicorn', false], ['third word unicorn', true], ['zebra', false]]) {
      const tab = T.text({ query, any, maxChars: 15000 }).split('\n\n').slice(1).join('\n\n');
      const mine = R.grepLines(lines, query, 15000, any);
      if (tab !== mine) bad.push(`${query} (any ${any}):\n--- tab\n${tab}\n--- reader\n${mine}`);
    }
    return bad.length ? { pass: false, detail: bad.join('\n\n') } : true;
  });

  // ── Whole reads, through fetch ──
  const FIX = `${location.origin}/e2e/fixtures/research/`;
  const five = ['aster-13', 'borealis-14', 'cinder-15', 'dune-13-air', 'ember-16'].map((f) => `${FIX}${f}.html`);
  await check('read: five pages in one call, fetched at the same time, each with its URL, status and type', async () => {
    let flying = 0, most = 0;
    const fetchFn = (...x) => { flying++; most = Math.max(most, flying); return fetch(...x).finally(() => { flying--; }); };
    const r = await R.readUrls({ urls: five }, { fetchFn });
    if (most < 5) return { pass: false, detail: `at most ${most} requests were in flight together` };
    return both(has(r.text, 'Background read of 5 URLs (no tab opened, page scripts not run):',
      `[1/5] Aster 13 | Fernhill Laptops — ${five[0]}`, `[4/5] Dune 13 Air | Fernhill Laptops — ${five[3]}`, 'HTTP 200 · text/html',
      '| Weight | 0.98 kg |', 'List price ~~$1,449~~ Now $1,249 In stock', '| Weight | 2.10 kg |', 'navigation and boilerplate left out'),
    lacks(r.text, 'We use cookies', 'Careers', 'Refurbished', 'dataLayer'), eq(r.label, 'Read 5 pages'), eq(r.metrics.read_ok, 5));
  });
  await check('read: a query is answered per page, in one call', async () => {
    const r = await R.readUrls({ urls: five, query: 'weight' });
    const rows = r.text.match(/» \| Weight \| [\d.]+ kg \|/g) || [];
    return rows.length === 5 ? has(r.text, '» | Weight | 1.19 kg |', '» | Weight | 1.74 kg |') : { pass: false, detail: r.text };
  });
  await check('read: the budget is shared, and a cut page says how to read on', async () => {
    const r = await R.readUrls({ urls: five, max_chars: 400 });
    const cut = r.text.match(/more chars; pass offset:\d+ with this URL alone/g) || [];
    const next = await R.readUrls({ urls: [five[3]], offset: +/\[4\/5\][\s\S]*?pass offset:(\d+)/.exec(r.text)[1], max_chars: 400 });
    return both(eq(cut.length, 5), r.text.length < 5 * 400 + 2200 || { pass: false, detail: `${r.text.length} chars` }, has(next.text, '[chars '), lacks(next.text, '# Dune 13 Air'));
  });
  await check('read: what is not a page is said plainly (404, JSON, an image, a PDF, a bad address)', async () => {
    const r = await R.readUrls({ urls: [`${FIX}missing.html`, `${location.origin}/manifest.json`, `${location.origin}/icons/16.png`, `${location.origin}/test/fixtures/reader-sample.pdf`, 'not a url', 'chrome://settings'] });
    return both(has(r.text, '[1/6]', 'HTTP 404', 'error page, not the content', 'Not found',
      '[2/6]', 'application/json', '"manifest_version": 3', '[3/6]', 'image/png', 'This is not text',
      '[4/6]', 'This is a PDF: open it in a tab (tab_open or navigate) to read it.',
      '[5/6] not a url — not read: is not a URL', '[6/6] chrome://settings — not read: is a chrome: address'), eq(r.metrics.read_ok, 2));
  });
  await check('read: a connected PDF extractor gets the bytes, and its text is budgeted and searched like a page', async () => {
    let got = null;
    R.setPdfExtractor(async (b, info) => { got = { head: String.fromCharCode(...b.slice(0, 5)), url: info.url, truncated: info.truncated }; return { title: 'Sample PDF', text: 'Page one of the sample.\nThe warranty is 2 years.\nPage two.' }; });
    try {
      const url = `${location.origin}/test/fixtures/reader-sample.pdf`;
      const r = await R.readUrls({ urls: [url], query: 'warranty' });
      return both(eq(got?.head, '%PDF-'), eq(got?.url, url), eq(got?.truncated, false), has(r.text, `Sample PDF — ${url}`, '» The warranty is 2 years.'));
    } finally { R.setPdfExtractor(null); }
  });
  await check('read: more than six URLs reads six and names the rest', async () => {
    const r = await R.readUrls({ urls: [...five, `${FIX}index.html`, `${FIX}seventh.html`] });
    return has(r.text, '[6/6] Laptop shortlist', `Not read, over the limit of 6 URLs per call: ${FIX}seventh.html`);
  });
  await check('read: a stopped run ends the read at once', async () => {
    const ctl = new AbortController();
    const p = R.readUrls({ urls: five }, { signal: ctl.signal, fetchFn: (u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))) });
    ctl.abort();
    const e = await p.catch((x) => x);
    return eq(e?.name, 'AbortError');
  });

  // ── The open page: link refs, relative links, and itself ──
  const snap = await T.snapshot({ mode: 'all', maxChars: 20000 });
  const refOf = (label) => new RegExp(`\\[${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]\\((e\\d+)\\)`).exec(snap)?.[1];
  await check('refs: a link ref from the snapshot leads to its URL; a heading that holds a link does too; an unknown ref does not', () => {
    const dune = refOf('Dune 13 Air'), ember = refOf('Ember 16');
    const heading = /\[(e\d+)\] h2 "Aster 13 review"/.exec(snap)?.[1];
    if (!dune || !ember || !heading) return { pass: false, detail: snap };
    return eq(JSON.stringify(T.hrefs([dune, ember, heading, 'e99999'])), JSON.stringify([`${FIX}dune-13-air.html`, `${FIX}ember-16.html`, `${FIX}aster-13.html`, null]));
  });
  await check('read: refs and relative links are read as the open page\'s links, and the open page itself through its tab', async () => {
    const opts = { base: location.href, refs: (list) => T.hrefs(list), tab: { url: location.href, read: () => T.text({ maxChars: 15000 }) } };
    const r = await R.readUrls({ urls: [refOf('Dune 13 Air'), '../../e2e/fixtures/research/ember-16.html', '/e2e/fixtures/research/aster-13.html', location.href + '#top', 'e99999'] }, opts);
    return both(has(r.text, `[1/5] Dune 13 Air | Fernhill Laptops — ${FIX}dune-13-air.html`, `[2/5] Ember 16 | Fernhill Laptops — ${FIX}ember-16.html`, `[3/5] Aster 13 | Fernhill Laptops — ${FIX}aster-13.html`,
      `[4/5] ${location.href} is the open tab, read as it is rendered:`, 'Battery life of the light one is sixteen hours.', '[5/5] e99999 — not read: is not a link on the open page'), eq(r.metrics.read_kinds, 'html,html,html,tab,error'));
  });

  return out.sort((a, b) => a.pass - b.pass);
};
