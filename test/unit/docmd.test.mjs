// docmd.js: markdown → HTML for pasting into rich editors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mdToHtml, safeTag } from '../../src/formats/docmd.js';

test('angle brackets that are not formatting tags stay as text', () => {
  assert.equal(mdToHtml('Use Vec<String> or Map<K, V>'), '<p>Use Vec&lt;String&gt; or Map&lt;K, V&gt;</p>');
  assert.equal(mdToHtml('If a<b and c>d'), '<p>If a&lt;b and c&gt;d</p>');
  assert.equal(mdToHtml('Type <name> in the box'), '<p>Type &lt;name&gt; in the box</p>');
  assert.equal(mdToHtml('<name> is required'), '<p>&lt;name&gt; is required</p>');
  assert.equal(mdToHtml('one\n<name> two\nthree'), '<p>one</p>\n<p>&lt;name&gt; two</p>\n<p>three</p>');
  // A lone "tag" without its closing tag is a type parameter, not bold.
  assert.equal(mdToHtml('Box<B> holds it'), '<p>Box&lt;B&gt; holds it</p>');
  assert.equal(mdToHtml('`Vec<String>`'), '<p><code>Vec&lt;String&gt;</code></p>');
});

test('autolinks become links', () => {
  assert.equal(mdToHtml('Docs at <https://example.com/x> today.'), '<p>Docs at <a href="https://example.com/x">https://example.com/x</a> today.</p>');
  assert.equal(mdToHtml('<https://example.com> first'), '<p><a href="https://example.com">https://example.com</a> first</p>');
  assert.equal(mdToHtml('Mail <me@x.com>'), '<p>Mail <a href="mailto:me@x.com">me@x.com</a></p>');
});

test('formatting tags the tools promise still pass, inline and as raw HTML lines', () => {
  assert.equal(mdToHtml('Some <b>bold</b>, <u>under</u> and <span style="color:#c00">red</span>'),
    '<p>Some <b>bold</b>, <u>under</u> and <span style="color:#c00">red</span></p>');
  assert.equal(mdToHtml('<p style="text-align:center">Centered</p>'), '<p style="text-align:center">Centered</p>');
  const t = '<table border="1"><tr><td colspan="2" style="background-color:#eee"><b>H</b></td></tr></table>';
  assert.equal(mdToHtml(t), t);
  assert.equal(mdToHtml('<!--pagebreak-->'), '<!--pagebreak-->');
  assert.equal(mdToHtml('a <br/> b'), '<p>a <br> b</p>');
  assert.equal(mdToHtml('<img src="https://x.com/a.png" width="200" alt="A">'), '<img src="https://x.com/a.png" width="200" alt="A">');
});

test('script-like tags and unsafe attributes do not get through', () => {
  const html = [
    '<script>alert(1)</script>', '<iframe src="https://e.com"></iframe>', '<svg onload=alert(1)>', '<style>p{}</style>',
    '<span onclick="x()" style="color:red">r</span>', '<a href="javascript:alert(1)">x</a>', '<a href="jav&#x61;script:alert(1)">y</a>',
    '<img src=x onerror=alert(1)>', '<img src="javascript:x">', '<p style="background:url(http://x)">s</p>',
    '<p>Hi <script>x()</script></p>', '<!--><script>alert(1)</script>-->', '[x](javascript:alert(1))', '![i](javascript:x)',
    '<p style="width:expression(alert(1))">e</p>', '<a href=" javascript:alert(1)">z</a>',
  ].map(mdToHtml).join('\n');
  assert.doesNotMatch(html, /<(?:script|iframe|svg|style)\b/i);
  // Escaped text may show them; real tags may not carry them.
  for (const t of html.match(/<[a-z][^>]*>/gi)) assert.doesNotMatch(t, /\son\w+=|javascript:|expression\(|url\(/i, t);
  assert.match(html, /<span style="color:red">r<\/span>/);
  assert.equal(safeTag('<b and c>'), null);
  assert.equal(safeTag('<a href="https://x.com" target="_blank">').html, '<a href="https://x.com">');
});

test('a character code that does not exist is not an error', () => {
  assert.match(mdToHtml('<a href="https://x.test/&#x110000;&#99999999;">x</a>'), /x\.test/);
});
