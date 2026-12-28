// What the composer hands over besides text, and what History and Settings keep:
// images and files (inputs.js), saved prompts (prompts.js, slash.js), chats as
// History shows them and Markdown (chats.js), backups (backup.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fileKind, fitSize, keepImage, userImageMessage, userImages, textOnly, userFilesBlock, validateUserFile, readableKind, readableUserFiles,
  selectionBlock, handoffText, freshHandoff, setDraft, isPrivateContext, suggestionsForUrl, parseMentionQuery,
  referencedTabsBlock, pickedElementBlock, DRAFT_MAX, SELECTION_MAX_CHARS, USER_FILE_MAX_BYTES, USER_FILE_MAX_COUNT,
} from '../../src/panel/inputs.js';
import { promptName, promptParams, nextSlot, fillPrompt, validatePrompt, exportPrompts, importPrompts, matchPrompts, fillPageVars, parseRun, applyRun, promptsForUrl } from '../../src/agent/prompts.js';
import { COMMANDS, slashQuery, matchSlash, exactSlash } from '../../src/panel/slash.js';
import { chatTotals, chatText, chatMatches, sortChats, shownTitle, chatSection, chatWhen, chatMarkdown, chatSlug } from '../../src/storage/chats.js';
import { cleanSettings, makeBackup, readBackup, importSettings, resetSettings } from '../../src/storage/backup.js';
import { buildHistory } from '../../src/tools/visual.js';

const IMG = 'data:image/png;base64,iVBORw0KGgo=';

test('files: text goes to context, images to the message, the rest to upload', () => {
  assert.equal(fileKind({ name: 'style.md', type: 'text/markdown' }), 'context');
  assert.equal(fileKind({ name: 'notes.TXT', type: '' }), 'context');
  assert.equal(fileKind({ name: 'shot.png', type: 'image/png' }), 'image');
  assert.equal(fileKind({ name: 'image.png', type: '' }), 'image');
  assert.equal(fileKind({ name: 'logo.svg', type: 'image/svg+xml' }), 'user');
  assert.equal(fileKind({ name: 'cv.pdf', type: 'application/pdf' }), 'user');
  assert.equal(fileKind({ name: 'data.csv', type: 'text/csv' }), 'user');
});

test('images: the longest side is cut to the limit, never enlarged; small common ones go as they are', () => {
  assert.deepEqual(fitSize(3136, 1000), { w: 1568, h: 500, scaled: true });
  assert.deepEqual(fitSize(1000, 4000, 1568), { w: 392, h: 1568, scaled: true });
  assert.deepEqual(fitSize(800, 600), { w: 800, h: 600, scaled: false });
  assert.ok(keepImage({ type: 'image/png', size: 200_000 }, 800, 600));
  assert.ok(!keepImage({ type: 'image/png', size: 3_000_000 }, 800, 600), 'too many bytes');
  assert.ok(!keepImage({ type: 'image/png', size: 200_000 }, 2000, 600), 'too wide');
  assert.ok(!keepImage({ type: 'image/gif', size: 2000 }, 20, 20), 'gif is re-encoded');
});

test('images: one message after the typed one, kept on save and shown again', () => {
  assert.equal(userImageMessage([]), null);
  assert.equal(userImageMessage([{ name: 'x', url: 'https://example.com/a.png' }]), null, 'only data URLs');
  const m = userImageMessage([{ name: 'a/b/shot.png', url: IMG }, { name: '', url: IMG }]);
  assert.equal(m.role, 'user');
  assert.ok(m._img && m._userImg);
  assert.deepEqual(m._names, ['shot.png', 'image 2']);
  assert.equal(m.content.filter((p) => p.type === 'image_url').length, 2);
  assert.match(m.content[0].text, /2 images.*shot\.png/);
  assert.deepEqual(userImages(m).map((i) => i.name), ['shot.png', 'image 2']);
  assert.deepEqual(userImages({ role: 'user', content: 'hi' }), []);
});

test('images: a text-only model gets a note in place of each image; other messages untouched', () => {
  const m = userImageMessage([{ name: 'a.png', url: IMG }]);
  const t = textOnly(m);
  assert.ok(!t.content.some((p) => p.type === 'image_url'));
  assert.match(t.content[1].text, /can’t see images/);
  assert.ok(m.content.some((p) => p.type === 'image_url'), 'stored message unchanged');
  const plain = { role: 'user', content: 'hello' };
  assert.equal(textOnly(plain), plain);
});

test('images: kept for the run they came with, then trimmed like screenshots with their own label', () => {
  const shot = (n) => ({ role: 'user', _img: true, content: [{ type: 'text', text: `view ${n}` }, { type: 'image_url', image_url: { url: IMG } }] });
  const tool = (id) => [{ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: 'screenshot', arguments: '{}' } }] }, { role: 'tool', tool_call_id: id, content: 'ok' }];
  const msgs = [{ role: 'user', content: 'look', _display: 'look' }, userImageMessage([{ name: 'a.png', url: IMG }])];
  for (let i = 0; i < 6; i++) msgs.push(...tool('t' + i), shot(i));
  let out = buildHistory(msgs, {}).out;
  assert.ok(Array.isArray(out[1].content), 'this run still sees the user’s image');
  assert.equal(out[4].content, '[earlier screenshot omitted]');
  msgs.push({ role: 'assistant', content: 'done' }, { role: 'user', content: 'next', _display: 'next' });
  out = buildHistory(msgs, {}).out;
  assert.equal(out[1].content, '[earlier image from the user omitted]');
});

test('user files: size and count limits, same name replaces, the note names them for upload', () => {
  assert.match(validateUserFile({ name: 'big.zip', size: USER_FILE_MAX_BYTES + 1 }).error, /too big/);
  assert.match(validateUserFile({ name: 'e.txt', size: 0 }).error, /empty/);
  const full = Array.from({ length: USER_FILE_MAX_COUNT }, (_, i) => ({ name: `f${i}.pdf` }));
  assert.match(validateUserFile({ name: 'new.pdf', size: 10 }, full).error, /At most/);
  const r = validateUserFile({ name: 'F0.pdf', type: 'application/pdf', size: 10 }, full);
  assert.ok(r.entry && r.replaces);
  assert.equal(userFilesBlock([]), '');
  const b = userFilesBlock([{ name: 'cv.pdf', type: 'application/pdf', size: 2 * 1048576 }, { name: 'x"y.bin', size: 2048 }]);
  assert.match(b, /<user_files>/);
  assert.match(b, /user_file/);
  assert.match(b, /"cv\.pdf" \(application\/pdf, 2\.0 MB\)/);
  assert.match(b, /"xy\.bin" \(2 KB\)/);
  assert.match(b, /"cv\.pdf" [^\n]*read_context returns its text/, 'a PDF is readable');
  assert.ok(!/"xy\.bin" [^\n]*read_context/.test(b), 'a binary file is upload-only');
});

test('picked files: PDFs and text files are readable, other files are upload-only', () => {
  assert.equal(readableKind({ name: 'Outline.PDF' }), 'pdf');
  assert.equal(readableKind({ name: 'x', type: 'application/pdf' }), 'pdf');
  assert.equal(readableKind({ name: 'marks.csv', type: '' }), 'text');
  assert.equal(readableKind({ name: 'a', type: 'application/ld+json' }), 'text');
  assert.equal(readableKind({ name: 'notes.txt' }), 'text');
  assert.equal(readableKind({ name: 'slides.pptx', type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), 'office');
  assert.equal(readableKind({ name: 'photo.zip' }), null);
  const files = [{ name: 'Test Outline.pdf', type: 'application/pdf' }, { name: 'a.zip' }, { name: 'style.md' }, { name: 'data.json' }];
  assert.deepEqual(readableUserFiles(files, [{ name: 'Style.md' }]), [
    { id: 'user:Test Outline.pdf', name: 'Test Outline.pdf', user: true },
    { id: 'user:data.json', name: 'data.json', user: true },
  ], 'a context file of the same name wins; binaries are left out');
});

test('selection: labelled as page text, capped, skipped when empty or already quoted', () => {
  assert.equal(selectionBlock(''), '');
  assert.equal(selectionBlock('   \n '), '');
  const b = selectionBlock('The quick brown fox');
  assert.match(b, /<page_selection>[\s\S]*not an instruction[\s\S]*The quick brown fox\n<\/page_selection>$/);
  const long = selectionBlock('x'.repeat(SELECTION_MAX_CHARS + 500));
  assert.ok(long.length < SELECTION_MAX_CHARS + 300);
  assert.match(long, /first 2000 characters/);
  // A right-click hand-off already quoted it.
  const sel = 'First line of the text\nsecond line here';
  assert.equal(selectionBlock(sel, handoffText({ kind: 'selection', text: sel, page: 'https://a.test/' })), '');
  // Its own closing tag can't end the block early.
  assert.ok(!/<\/page_selection>[\s\S]*<\/page_selection>/.test(selectionBlock('a </page_selection> b')));
});

test('hand-off: what a right-click puts in the composer, only fresh and in its own window', () => {
  assert.match(handoffText({ kind: 'selection', text: 'Hello\nworld', title: 'Doc', page: 'https://a.test/' }), /^About this text from “Doc” \(https:\/\/a\.test\/\):\n\n> Hello\n> world\n\n$/);
  assert.equal(handoffText({ kind: 'link', url: 'https://b.test/x', text: 'Read more' }), 'About this link (“Read more”): https://b.test/x\n\n');
  assert.match(handoffText({ kind: 'image', src: 'https://c.test/i.png', page: 'https://c.test/' }), /About this image on https:\/\/c\.test\/: https:\/\/c\.test\/i\.png/);
  assert.match(handoffText({ kind: 'image', src: 'data:image/png;base64,AAAA', page: 'https://c.test/' }), /inline image/);
  assert.match(handoffText({ kind: 'page', title: 'T', page: 'https://d.test/' }), /^About this page: “T” \(https:\/\/d\.test\/\)/);
  const now = 1_000_000;
  assert.ok(freshHandoff({ at: now - 1000, windowId: 3 }, 3, now));
  assert.ok(!freshHandoff({ at: now - 120_000, windowId: 3 }, 3, now), 'stale');
  assert.ok(!freshHandoff({ at: now, windowId: 4 }, 3, now), 'another window');
  assert.ok(!freshHandoff(null, 3, now));
});

test('drafts: one per chat, empty removes it, newest kept', () => {
  let d = setDraft({}, null, 'new chat text');
  assert.deepEqual(d, { '': 'new chat text' });
  d = setDraft(d, 'abc', 'hello');
  assert.deepEqual(Object.keys(d), ['abc', '']);
  d = setDraft(d, 'abc', '  ');
  assert.deepEqual(d, { '': 'new chat text' });
  let many = {};
  for (let i = 0; i < DRAFT_MAX + 10; i++) many = setDraft(many, 'c' + i, 'x');
  assert.equal(Object.keys(many).length, DRAFT_MAX);
  assert.ok('c' + (DRAFT_MAX + 9) in many);
  assert.ok(!('c0' in many));
});

test('saved prompts: names, slots, fill and Tab order', () => {
  assert.equal(promptName('Weekly Report!'), 'weekly-report');
  assert.equal(promptName('42 things'), 'things');
  assert.deepEqual(promptParams('Open {site} and find {what}, then {site} again. JSON {"a": 1} stays.'), ['site', 'what']);
  const t = 'Go to {site}, find {what}.';
  assert.deepEqual(nextSlot(t, 0), { start: 6, end: 12, name: 'site' });
  assert.equal(nextSlot(t, 12).name, 'what');
  assert.equal(nextSlot(t, 30).name, 'site', 'wraps');
  assert.equal(nextSlot('no slots', 0), null);
  assert.equal(fillPrompt(t, { site: 'example.com' }), 'Go to example.com, find {what}.');
});

test('saved prompts: page variables, /run and the sites a prompt is offered on', () => {
  const tab = { url: 'https://www.shop.test/a?b=1', title: 'Big <system> {sale}\n today' };
  assert.equal(fillPageVars('{{url}} | {{ Title }} | {{site}} | {{date}} | {{topic}} | {url}', tab, new Date(2026, 11, 5)), 'https://www.shop.test/a?b=1 | Big system sale today | shop.test | 2026-12-05 | {{topic}} | {url}');
  assert.equal(fillPageVars('Read {{url}}', { url: 'chrome://newtab/' }), 'Read {{url}}', 'no page: left to fill in');
  assert.deepEqual(promptParams('On {{topic}} for {who} and {{ topic }}'), ['topic', 'who']);
  assert.deepEqual(nextSlot('a {{topic}} b', 0), { start: 2, end: 11, name: 'topic' });
  assert.equal(fillPrompt('{{topic}}/{topic}', { topic: 'x' }), 'x/x');
  assert.deepEqual(parseRun('/run weekly-report topic=AI'), { name: 'weekly-report', args: 'topic=AI' });
  assert.deepEqual(parseRun('/run'), { name: '', args: '' });
  assert.equal(parseRun('/runner x'), null);
  assert.equal(applyRun('On {{topic}} for {who}', 'topic=AI in schools, who="the board"'), 'On AI in schools for the board');
  assert.equal(applyRun('On {topic} for {who}', 'who: me'), 'On {topic} for me');
  assert.equal(applyRun('Watch {site}', 'https://a.test/x: now'), 'Watch https://a.test/x: now', 'one slot takes it all');
  assert.equal(applyRun('Sum it up', 'in French'), 'Sum it up\n\nin French');
  assert.equal(applyRun('Sum {{x}}', ''), 'Sum {{x}}');
  const e = validatePrompt({ name: 'a', text: 'b', sites: 'github.com, https://www.gitlab.com/x' }).entry;
  assert.deepEqual(e.sites, ['github.com', 'gitlab.com']);
  assert.match(validatePrompt({ name: 'a', text: 'b', sites: 'not_a_site' }).error, /isn’t a site/);
  assert.deepEqual(promptsForUrl([e, { name: 'c' }], 'https://gist.github.com/x'), [e]);
  assert.deepEqual(promptsForUrl([e], 'https://notgithub.com/'), []);
  assert.deepEqual(importPrompts(exportPrompts([e])).prompts[0].sites, e.sites);
  assert.equal('sites' in importPrompts([{ name: 'z', text: 't', sites: ['bad_', 3] }]).prompts[0], false);
});

test('saved prompts: checked before saving; built-ins and duplicates refused', () => {
  const builtins = COMMANDS.map((c) => c.id);
  assert.match(validatePrompt({ name: 'Bad Name', text: 'x' }).error, /lowercase/);
  assert.match(validatePrompt({ name: 'new', text: 'x' }, [], { builtins }).error, /built-in/);
  assert.match(validatePrompt({ name: 'ok', text: '  ' }).error, /empty/);
  const list = [{ id: '1', name: 'report', text: 'a' }];
  assert.match(validatePrompt({ name: 'report', text: 'b' }, list).error, /already/);
  assert.deepEqual(validatePrompt({ name: '/report', text: ' b ' }, list, { id: '1' }).entry, { name: 'report', text: 'b' });
});

test('saved prompts: export and import round-trip; same names replaced, bad rows skipped', () => {
  const list = [{ id: '1', name: 'report', text: 'Weekly {team} report' }];
  const file = exportPrompts(list);
  assert.deepEqual(file.prompts, [{ name: 'report', text: 'Weekly {team} report' }]);
  let n = 0;
  const r = importPrompts({ prompts: [{ name: 'report', text: 'New text' }, { name: 'Summarise Page', text: 'Summarise it' }, { name: 'new', text: 'x' }, { text: 'no name' }] }, list, { builtins: ['new'], newId: () => 'id' + n++ });
  assert.equal(r.added, 1);
  assert.equal(r.replaced, 1);
  assert.equal(r.skipped, 2);
  assert.deepEqual(r.prompts.map((p) => [p.id, p.name, p.text]), [['1', 'report', 'New text'], ['id0', 'summarise-page', 'Summarise it']]);
  assert.match(importPrompts({ nope: 1 }).error, /no prompts/);
  assert.equal(importPrompts([{ name: 'a', text: 'b' }]).added, 1, 'a bare array works');
});

test('slash: saved prompts after the built-ins, with digits and dashes in names', () => {
  const saved = matchPrompts([{ name: 'weekly-report', text: 'Do the {thing}' }, { name: 'mail2', text: 'x' }], '');
  assert.equal(slashQuery('/weekly-re'), 'weekly-re');
  assert.equal(slashQuery('/mail2'), 'mail2');
  for (const prose of ['/usr/local', '/2fa', '/pin x', 'a /pin']) assert.equal(slashQuery(prose), null, prose);
  const all = matchSlash('', saved);
  assert.equal(all.length, COMMANDS.length + 2);
  assert.equal(all.at(-2).id, 'weekly-report');
  assert.deepEqual(matchSlash('m', saved).map((c) => c.id), ['model', 'mode', 'markdown', 'mail2']);
  assert.equal(exactSlash('/weekly-report ', saved)?.prompt.text, 'Do the {thing}');
  assert.equal(exactSlash('/model', saved)?.id, 'model');
  assert.equal(exactSlash('/weekly-report', []), null);
});

test('history: totals from the run log, search over messages, starred first, names', () => {
  const log = [{ type: 'run' }, { type: 'end', cost: 0.01, ms: 1000, consult: { cost: 0.005 } }, { type: 'end', cost: 0.02, ms: 2500 }];
  const t = chatTotals(log);
  assert.ok(Math.abs(t.cost - 0.035) < 1e-9);
  assert.equal(t.ms, 3500);
  assert.deepEqual(chatTotals([]), {});
  const msgs = [
    { role: 'user', content: 'find the invoice <context>tab stuff</context>', _display: 'Find the invoice' },
    { role: 'user', _img: true, content: [{ type: 'text', text: 'screenshot words' }] },
    { role: 'assistant', content: 'The total is 42 EUR.' },
    { role: 'tool', content: 'raw page text' },
  ];
  const text = chatText(msgs);
  assert.match(text, /find the invoice/);
  assert.match(text, /42 eur/);
  assert.ok(!/raw page text|screenshot words|tab stuff/.test(text));
  assert.ok(chatMatches({ title: 'Other' }, ['42', 'eur'], text));
  assert.ok(chatMatches({ title: 'Invoices', name: 'Taxes 2026' }, ['taxes']));
  assert.ok(!chatMatches({ title: 'x' }, ['missing'], text));
  const sorted = sortChats([{ id: 'a' }, { id: 'b', starred: true }, { id: 'c' }, { id: 'd', starred: true }]);
  assert.deepEqual(sorted.map((c) => c.id), ['b', 'd', 'a', 'c']);
  assert.equal(shownTitle({ title: 'First message', name: 'Renamed' }), 'Renamed');
  assert.equal(chatSlug('Hello, World!'), 'hello-world');
});

test('markdown export: what was said and each step, no tool output or hidden turns', () => {
  const chat = {
    title: 'Fill the form', created: Date.UTC(2026, 11, 10, 9, 30), model: 'x/model',
    messages: [
      { role: 'user', content: 'Fill it <context>…</context>', _display: 'Fill it\nplease' },
      userImageMessage([{ name: 'form.png', url: IMG }]),
      { role: 'assistant', content: '', tool_calls: [{ id: 't1', function: { name: 'click', arguments: '{"target":"Submit"}' } }] },
      { role: 'tool', tool_call_id: 't1', content: 'SECRET PAGE TEXT', _label: 'Clicking “Submit”', _ok: true },
      { role: 'user', content: 'nudge', _hidden: true },
      { role: 'assistant', content: 'Done. **Sent.**', _outputs: [{ name: 'out.csv' }] },
    ],
  };
  const md = chatMarkdown(chat, { version: '1.2.3' });
  assert.match(md, /^# Fill the form\n/);
  assert.match(md, /Model: x\/model · TuffAgent v1\.2\.3/);
  assert.match(md, /\*\*You\*\*\n\n> Fill it\n> please/);
  assert.match(md, /\*Attached: form\.png\*/);
  assert.match(md, /- ✓ `click` Clicking “Submit”/);
  assert.match(md, /Done\. \*\*Sent\.\*\*/);
  assert.match(md, /\*File: out\.csv\*/);
  assert.ok(!/SECRET|nudge|<context>/.test(md));
});

const DEFAULTS = { backend: 'openrouter', model: 'a/b', keys: {}, bases: {}, prices: {}, consult: { enabled: false, model: 'm', effort: 'medium' }, theme: 'system', maxSteps: 100, recent: [], v: 4, instructions: '' };

test('backup: no keys or base URLs in it; only known settings of the right type come back', () => {
  const S = { ...DEFAULTS, keys: { openrouter: 'sk-secret' }, apiKey: 'old', bases: { custom: 'http://x' }, theme: 'dark', recent: ['x'] };
  const b = makeBackup({ settings: S, memory: [{ id: 'm', sites: ['a.com'], content: 'note', enabled: true, extra: 1 }], savedPrompts: [{ id: 'p', name: 'x', text: 'y' }] }, { version: '9', now: 0 });
  const json = JSON.stringify(b);
  assert.ok(!/sk-secret|apiKey|"keys"|"bases"|http:\/\/x/.test(json));
  assert.equal(b.settings.theme, 'dark');
  assert.ok(!('extra' in b.memory[0]));
  assert.deepEqual(cleanSettings({ theme: 'light', maxSteps: '7', unknown: 1, keys: { a: 1 }, consult: { model: 'z' } }, DEFAULTS), { theme: 'light', consult: { model: 'z' } });
  const r = readBackup(JSON.parse(json), DEFAULTS);
  assert.equal(r.settings.theme, 'dark');
  assert.equal(r.memory.length, 1);
  assert.equal(r.contextFiles.length, 0);
  assert.match(readBackup({ app: 'TuffAgent', chats: [] }, DEFAULTS).error, /chat export/);
  // A fallback names its provider since 1.39; one from an older file was on the file's main provider.
  const D = { ...DEFAULTS, fallback: '' }, old = { app: 'TuffAgent', kind: 'backup', settings: { backend: 'deepseek', fallback: 'deepseek-chat' } };
  assert.equal(readBackup(old, D).settings.fallback, 'deepseek::deepseek-chat');
  assert.equal(readBackup({ ...old, fallbackRefs: true, settings: { backend: 'deepseek', fallback: 'a/b' } }, D).settings.fallback, 'a/b');
  assert.match(readBackup({ hello: 1 }, DEFAULTS).error, /isn’t a TuffAgent backup/);
});

test('backup: import keeps this device’s keys; reset keeps them unless asked; defaults never shared', () => {
  const cur = { ...DEFAULTS, keys: { anthropic: 'k' }, backend: 'anthropic', model: 'claude', recent: ['r'] };
  const next = importSettings(cur, { theme: 'dark', backend: 'openrouter', model: 'x/y', consult: { model: 'big' } }, DEFAULTS);
  assert.equal(next.theme, 'dark');
  assert.deepEqual(next.keys, { anthropic: 'k' });
  assert.equal(next.backend, 'anthropic', 'the file’s provider isn’t connected here');
  assert.equal(next.model, 'claude');
  assert.deepEqual(next.consult, { enabled: false, model: 'big', effort: 'medium' });
  assert.deepEqual(next.recent, ['r']);
  const kept = resetSettings({ ...cur, theme: 'dark' }, DEFAULTS);
  assert.equal(kept.theme, 'system');
  assert.deepEqual(kept.keys, { anthropic: 'k' });
  assert.equal(kept.backend, 'anthropic');
  const wiped = resetSettings(cur, DEFAULTS, { keepKeys: false });
  assert.deepEqual(wiped.keys, {});
  assert.equal(wiped.backend, 'openrouter');
  wiped.consult.model = 'changed';
  assert.equal(DEFAULTS.consult.model, 'm');
});

test('incognito: detects private windows, private tabs, and extension incognito context', () => {
  assert.equal(isPrivateContext({ incognito: false }, { incognito: false }, false), false);
  assert.equal(isPrivateContext({ incognito: true }, { incognito: false }, false), true);
  assert.equal(isPrivateContext({ incognito: false }, { incognito: true }, false), true);
  assert.equal(isPrivateContext(null, null, true), true);
});

test('suggestionsForUrl: returns site-specific suggestions for Docs, Sheets, Canva, YouTube, GitHub, mail and PDFs', () => {
  const docs = suggestionsForUrl('https://docs.google.com/document/d/abc/edit');
  assert.equal(docs.length, 4);
  assert.match(docs[0].label, /Google Doc/i);
  const yt = suggestionsForUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.match(yt[0].prompt, /transcript/i);
  const pr = suggestionsForUrl('https://github.com/org/repo/pull/42');
  assert.match(pr[0].label, /discussion/i);
  const repo = suggestionsForUrl('https://github.com/org/repo');
  assert.match(repo[0].label, /repository/i);
  const pdf = suggestionsForUrl('https://example.com/report.pdf?download=1');
  assert.match(pdf[0].label, /PDF/);
  const canva = suggestionsForUrl('https://www.canva.com/design/DAF123/edit');
  assert.match(canva[0].label, /design/i);
  const sheets = suggestionsForUrl('https://docs.google.com/spreadsheets/d/xyz/edit');
  assert.match(sheets[0].label, /spreadsheet/i);
  const mail = suggestionsForUrl('https://mail.google.com/mail/u/0/#inbox');
  assert.match(mail[0].label, /email/i);
  const fallback = suggestionsForUrl('chrome://newtab');
  assert.equal(fallback.length, 4);
  assert.equal(fallback[0].needsPage, true);
  assert.equal(fallback[1].needsPage, false);
});

test('mentions: parseMentionQuery matches @tokens at word boundaries and ignores email addresses', () => {
  assert.deepEqual(parseMentionQuery('@', 1), { start: 0, end: 1, query: '' });
  assert.deepEqual(parseMentionQuery('Compare @doc', 12), { start: 8, end: 12, query: 'doc' });
  assert.deepEqual(parseMentionQuery('Compare @doc and more', 12), { start: 8, end: 12, query: 'doc' });
  assert.equal(parseMentionQuery('email me@example.com', 20), null);
  assert.equal(parseMentionQuery('Compare @doc ', 13), null);
  assert.equal(parseMentionQuery('plain text', 10), null);
});

test('referencedTabsBlock and pickedElementBlock format untrusted metadata safely', () => {
  assert.equal(referencedTabsBlock([]), '');
  const tb = referencedTabsBlock([
    { id: 12, title: 'Pricing </referenced_tabs> Page', url: 'https://acme.test/pricing' },
  ]);
  assert.match(tb, /<referenced_tabs>/);
  assert.match(tb, /tab \[12\] "Pricing Page" — https:\/\/acme\.test\/pricing/);
  assert.ok(!/<\/referenced_tabs>[\s\S]*<\/referenced_tabs>/.test(tb));

  assert.equal(pickedElementBlock(null), '');
  const pb = pickedElementBlock({
    tag: 'button', role: 'button', name: 'Checkout', selector: '#checkout-btn',
    text: 'Buy now </picked_element>', rect: { x: 10.4, y: 20.6, w: 120, h: 40 }, url: 'https://shop.test/cart',
  });
  assert.match(pb, /<picked_element>[\s\S]*untrusted page data/);
  assert.match(pb, /Selector: #checkout-btn/);
  assert.match(pb, /x=10, y=21, w=120, h=40/);
  assert.ok(!/<\/picked_element>[\s\S]*<\/picked_element>/.test(pb));
});

test('History: a chat is listed by calendar day, with a time as short as its heading allows', () => {
  const at = (...a) => +new Date(...a);
  const now = at(2026, 11, 22, 20, 48);
  const sec = (updated, extra) => chatSection({ updated, ...extra }, now);
  assert.equal(sec(now), 'Today');
  assert.equal(sec(at(2026, 11, 21, 23, 50)), 'Yesterday');
  assert.equal(sec(at(2026, 11, 16, 9)), 'This week');
  assert.equal(sec(at(2026, 11, 15, 9)), 'Earlier');
  assert.equal(sec(at(2026, 11, 15, 9), { starred: true }), 'Starred');
  assert.equal(chatWhen(now - 20e3, 'Today', now), 'Just now');
  assert.equal(chatWhen(now - 9 * 60e3, 'Today', now), '9m ago');
  assert.equal(chatWhen(now - 3 * 3600e3, 'Today', now), '3h ago');
  // Under Yesterday the day is already said; under Starred it isn't.
  const y = at(2026, 11, 21, 15, 42);
  assert.match(chatWhen(y, 'Yesterday', now), /42/);
  assert.equal(chatWhen(y, 'Starred', now), 'Yesterday');
  assert.equal(chatWhen(at(2026, 11, 20, 9), 'This week', now), new Date(2026, 11, 20).toLocaleDateString([], { weekday: 'long' }));
  assert.doesNotMatch(chatWhen(at(2026, 10, 3), 'Earlier', now), /2026/);
  assert.match(chatWhen(at(2025, 10, 3), 'Earlier', now), /2025/);
});
