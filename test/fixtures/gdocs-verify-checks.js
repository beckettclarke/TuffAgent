// Checks for the Docs pack (sites/gdocs.js) that need a real DOMParser: verify claims
// whose text spans several formatting runs. Run from test/gdocs-verify.html.
globalThis.chrome = { tabs: { get: async () => ({ id: 1, url: 'https://docs.google.com/document/d/abc123/edit' }) } };
const { verifyDocClaims, viewText } = await import('../../sites/gdocs.js');

window.runGdocsVerifyChecks = async () => {
  const out = [];
  const check = async (name, fn) => {
    try { const r = await fn(); out.push({ name, pass: r === true, detail: r === true ? '' : String(r?.detail ?? r) }); }
    catch (e) { out.push({ name, pass: false, detail: 'threw: ' + e.message }); }
  };
  const has = (s, ...parts) => {
    const miss = parts.filter((p) => !String(s).includes(p));
    return miss.length ? { detail: `missing ${JSON.stringify(miss)} in:\n${s}` } : true;
  };
  const both = (...rs) => rs.find((r) => r !== true) || true;

  // "Hello " bold, "World" bold italic, then plain text: the export's runs.
  const RUNS = `<html><head><style>.c1{font-weight:700}.c2{font-weight:700;font-style:italic}.c3{font-weight:400}.r{color:#ff0000}.f{font-family:"Roboto"}</style></head><body>
<p><span class="c1">Deadline: Friday</span><span class="c3"> is final.</span></p>
<p><span class="c1">Hello </span><span class="c2">World</span><span class="c3"> and more text here</span></p>
<p><span class="c3">Totally plain sentence.</span></p>
<p><span class="c1">Half </span><span class="c3">bold</span></p>
<p><span class="r">Red </span><span>black</span></p>
<p><span class="f c1">Same</span><span class="c3"> </span><span class="f c1">font</span></p>
<p><span class="c3">plain once, </span><span class="c1">plain once</span></p>
</body></html>`;
  const verdicts = (claims) => verifyDocClaims(RUNS, claims, {}).results.map((r) => r.ok);

  await check('verify: text over several runs checks exactly the runs it overlaps', () => {
    const v = verifyDocClaims(RUNS, [{ bold: true, text: 'Hello World' }, { bold: false, text: 'Hello World' }, 'Hello World: bold', { italic: true, text: 'Hello World' }, { italic: true, text: 'World' }], {});
    return both(
      JSON.stringify(v.results.map((r) => r.ok)) === '[true,false,true,false,true]' || { detail: v.text },
      has(v.text, 'FAIL  2. "Hello World" — bold=true', 'FAIL  4. "Hello World" — italic=mixed', 'italic mixed'),
    );
  });
  await check('verify: runs that disagree are mixed, for flags and for colour and font', () => {
    const v = verifyDocClaims(RUNS, [{ bold: true, text: 'Half bold' }, { bold: false, text: 'Half bold' }, { color: '#ff0000', text: 'Red black' }, { font: 'Roboto', text: 'Same font' }], {});
    return both(
      JSON.stringify(v.results.map((r) => r.ok)) === '[false,false,false,true]' || { detail: v.text },
      has(v.text, 'bold=mixed', 'color=mixed #ff0000/#000000 (expected #ff0000)'),
    );
  });
  await check('verify: a repeat of the text elsewhere in the paragraph can pass on its own runs', () => {
    const r = verdicts([{ bold: true, text: 'plain once' }, { bold: false, text: 'plain once' }]);
    return JSON.stringify(r) === '[true,true]' || { detail: JSON.stringify(r) };
  });
  await check('verify: a claim string whose text has a colon splits at the last one', () => {
    const v = verifyDocClaims(RUNS, ['Deadline: Friday: bold', 'Deadline: Friday: not bold', 'Totally plain: not bold'], {});
    return JSON.stringify(v.results.map((r) => r.ok)) === '[true,false,true]' || { detail: v.text };
  });
  await check('partial read: the mobile view as text, headings marked, lists and tables kept, scripts dropped', () => {
    const html = '<html><head><style>p{}</style></head><body><script>x("<p>no</p>")</script><div class="doc-content"><h2>Plan</h2><p>First <b>step</b>.</p><ol><li>One</li><li>Two</li></ol><table><tr><td><p>A</p></td><td><p>1</p></td></tr></table></div></body></html>';
    const t = viewText(html);
    return t === '## Plan\nFirst step.\n• One\n• Two\nA | 1' || { detail: JSON.stringify(t) };
  });
  await check('verify: suggestions and resolved comments are counted from the page, not the cards on screen', () => {
    const model = { suggestions: [{ add: 'new', del: 'old' }, { add: '', del: 'gone' }], threads: [{ on: 'a' }, { on: 'b' }], checks: new Map() };
    const v = verifyDocClaims(RUNS, ['Suggestions:2', 'Suggestions:3', 'Comments:2 (2 resolved, 0 open)', 'Comments:2 (1 resolved, 1 open)'], { model, threads: ['Add: new'] });
    return both(JSON.stringify(v.results.map((r) => r.ok)) === '[true,false,true,false]' || { detail: v.text }, has(v.text, 'replace “old” with “new”; delete “gone”', '0 open (0 replies), 2 resolved'));
  });
  return out.sort((a, b) => a.pass - b.pass);
};
