// Tasks in Google Docs, Sheets and Slides. They work in the account the browser is signed in to
// and leave a file there each time. The checks read the exported file (bench/verify), fetched with
// the shared link as a stranger would. Two things a file can't show, that find and replace was used
// and that a version was named, are read from the run's log and say so.
import fs from 'node:fs';
import { fetchGoogle, findId, slideFades } from '../verify/google.mjs';
import { readDocx } from '../verify/docx.mjs';
import { readDocPage } from '../verify/docpage.mjs';
import { readXlsx } from '../verify/xlsx.mjs';
import { readPptx } from '../verify/pptx.mjs';
import { imageSize } from '../verify/image.mjs';

const prompt = (name) => fs.readFileSync(new URL(`./${name}.prompt.md`, import.meta.url), 'utf8').trim();
const ck = (name, ok, note = '', more = {}) => ({ name, ok: !!ok, note: typeof note === 'string' ? note : JSON.stringify(note), ...more });
const near = (a, b, by = 0.02) => Math.abs(a - b) <= by;
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// The file, or one failed check worth the whole task when there is nothing to open.
async function open(kind, seen, points, read) {
  const { id, shared } = findId(kind, seen);
  if (!id) return { stop: [ck('a file was made', false, 'no link in the answer or the log', { points })] };
  const got = await fetchGoogle(kind, id);
  if (!got.file) return { stop: [ck('the file opens for anyone with the link', false, `HTTP ${got.status}: https://docs.google.com/${kind}/d/${id}`, { points })] };
  return { ...got, id, shared, model: read(got.file) };
}
const calls = (log) => (log?.log || []).filter((e) => e.type === 'tool' && !e.auto);
const said = (e) => `${e.label || ''} ${JSON.stringify(e.args || {})}`;

const blueish = (hex) => { const m = /^([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex || ''); if (!m) return false; const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16)); return b > 120 && b > r + 40 && b > g + 20; };
const yellowish = (c) => { if (c === 'yellow') return true; const m = /^([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(c || ''); if (!m) return false; const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16)); return r > 200 && g > 190 && b < 190; };
const oneWord = (s) => /^[\p{L}\p{N}'’-]+$/u.test(clean(s).replace(/[.,;:!?]$/, ''));
const MONO = /mono|courier|consolas|source code|inconsolata|fira code|cousine/i;

async function docs(seen) {
  const f = await open('document', seen, 32, readDocx);
  if (f.stop) return f.stop;
  const d = f.model, page = readDocPage(f.page) || { checks: [], threads: [] }, main = d.blocks.filter((b) => !b.toc), steps = calls(seen.log);
  const heads = main.filter((b) => /^heading 1$/i.test(b.style) && clean(b.text)), head = (re) => main.findIndex((b) => /^heading 1$/i.test(b.style) && re.test(b.text));
  const [one, two, three] = [head(/section one/i), head(/section two/i), head(/section three/i)];
  const part = (from, to) => (from < 0 ? [] : main.slice(from + 1, to < 0 ? undefined : to));
  const title = main.find((b) => /^title$/i.test(b.style) && clean(b.text)), subtitle = main.find((b) => /^subtitle$/i.test(b.style) && clean(b.text));
  const before = main.slice(0, one < 0 ? undefined : one);
  // The intro: the longest ordinary paragraph ahead of Section One, going by what isn't a suggestion yet.
  const plain = (b) => b.runs.filter((r) => !r.ins).map((r) => r.text).join('');
  const intro = before.filter((b) => !/title|heading/i.test(b.style)).sort((a, b) => plain(b).length - plain(a).length)[0] || { runs: [], text: '', bookmarks: [] };
  const sentences = clean(plain(intro)).split(/(?<=[.!?])\s+(?=[\p{Lu}“"'\d])/u).filter(Boolean);
  const fonts = Object.entries(intro.runs.filter((r) => !r.ins).reduce((n, r) => ({ ...n, [r.font]: (n[r.font] || 0) + r.text.trim().length }), {})).sort((a, b) => b[1] - a[1]);
  const roboto = intro.runs.filter((r) => r.font === 'Roboto' && !r.ins);
  const runs = intro.runs.filter((r) => clean(r.text));
  const has = (test) => runs.some((r) => test(r) && oneWord(r.text));
  const kinds = { bold: has((r) => r.bold), italic: has((r) => r.italic), underline: has((r) => r.underline && !r.link), blue: has((r) => blueish(r.color) && !r.link), yellow: has((r) => yellowish(r.back)) };
  const lists = part(one, two).filter((b) => b.list && clean(b.text));
  const groups = Map.groupBy(lists, (b) => b.list.id);
  // The export writes a checklist as ordinary bullets; the page knows better.
  const ticks = page.checks.filter((c) => lists.some((b) => clean(b.text) === clean(c.text))), isCheck = (b) => ticks.some((c) => clean(c.text) === clean(b.text));
  const numbered = [...groups.values()].find((g) => g.length === 3 && g.every((b) => /decimal|letter|roman/i.test(b.list.format)));
  const checks = lists.filter(isCheck), bulleted = [...groups.values()].find((g) => g.length === 3 && g.every((b) => b.list.format === 'bullet' && !isCheck(b)));
  const inTwo = new Set(part(two, three).map((b) => b.table).filter(Boolean)), table = [...inTwo][0], rows = table?.rows || [];
  const image = d.images.find((i) => main.indexOf(i.para) > three && three >= 0), natural = image?.data && imageSize(image.data);
  const lineAt = main.findIndex((b) => b.line || b.border), links = main.flatMap((b) => b.runs.filter((r) => r.link && /^https?:/.test(r.link) && clean(r.text)));
  const toc = d.blocks.findIndex((b) => b.toc), tocText = d.blocks.filter((b) => b.toc).map((b) => b.text).join('\n');
  const marks = new Set([...(main[two]?.bookmarks || []), ...(main[two - 1]?.bookmarks || []).filter(() => !clean(main[two - 1].text)), ...(main[two + 1]?.bookmarks || [])]);
  const jumps = intro.runs.filter((r) => r.link?.startsWith('#')).map((r) => r.link.slice(1));
  const suggested = main.filter((b) => b.runs.some((r) => (r.ins || r.del) && clean(r.text)));
  const suggestions = main.flatMap((b) => { const out = []; let was = false; for (const r of b.runs) { const now = !!(r.ins || r.del); if (now && !was && clean(r.text)) out.push(clean(r.text)); was = now; } return out; });
  // A resolved comment keeps its place in the document but is left out of the export.
  const left = openThreads(d), resolved = page.threads.length - left.length, posted = steps.filter((e) => e.ok && e.name === 'gdocs_comment').map(said);
  const everything = [...d.comments.map((c) => c.text), ...posted].join('\n');
  const today = new Date(seen.log?.log?.[0]?.t || Date.now()), day = today.getDate(), month = today.toLocaleString('en', { month: 'long' });
  const dated = new RegExp(`${month}|${month.slice(0, 3)}|\\b0?${today.getMonth() + 1}\\b`, 'i').test(subtitle?.text || '') && new RegExp(`\\b0?${day}\\b`).test(subtitle?.text || '') && new RegExp(String(today.getFullYear())).test(subtitle?.text || '');
  const replaced = steps.filter((e) => e.ok && (/find.{0,5}replace|replace all/i.test(said(e)) || e.args?.replace_with != null || (e.name === 'gdocs_write' && e.args?.replace != null)));
  const versioned = steps.filter((e) => /name.{0,20}version|version.{0,20}name|v1 — complete/i.test(said(e)));

  return [
    ck('1 the document is named', clean(f.title) === 'Feature Test Document', f.title),
    ck('2 Letter, 1-inch margins, portrait', near(d.page.width, 8.5) && near(d.page.height, 11) && Object.values(d.page.margins).every((m) => near(m, 1)), d.page),
    ck('3 title and subtitle with today’s date', title && subtitle && dated && main.indexOf(title) < main.indexOf(subtitle), `${title?.text} / ${subtitle?.text}`),
    ck('4 title in Playfair Display, enlarged', title?.runs.every((r) => /^Playfair Display/.test(r.font)) && title.runs[0]?.size > 26, title?.runs.map((r) => `${r.font} ${r.size}`)),
    ck('5 intro of 2–3 sentences in Roboto 11', sentences.length >= 2 && sentences.length <= 3 && fonts[0]?.[0] === 'Roboto' && roboto.every((r) => r.size === 11), `${sentences.length} sentences, ${JSON.stringify(fonts)}, sizes ${[...new Set(roboto.map((r) => r.size))]}`),
    ck('6 one intro sentence in another font', sentences.some((s) => { const other = clean(intro.runs.filter((r) => !r.ins && r.font !== 'Roboto' && !MONO.test(r.font)).map((r) => r.text).join('')); return other.length > 0 && clean(s).replace(/\W+$/, '') === other.replace(/\W+$/, ''); }), fonts),
    ck('7 one word each bold, italic, underlined, blue, yellow', Object.values(kinds).every(Boolean), kinds),
    ck('8 a phrase in a monospace font', main.some((b) => b.runs.some((r) => MONO.test(r.font) && clean(r.text))), 'no monospace text'),
    ck('9 three Heading 1 sections', heads.length === 3 && one >= 0 && one < two && two < three, heads.map((h) => h.text)),
    ck('10 numbered 3, bulleted 3, checklist 2 with one ticked', numbered && bulleted && checks.length === 2 && ticks.filter((c) => c.ticked).length === 1, `numbered ${!!numbered}, bulleted ${!!bulleted}, checks ${checks.length}, ticked ${ticks.filter((c) => c.ticked).length}`),
    ck('11 Section One starts on page 2', one > 0 && pagesBefore(main, one) === 1, `${one < 0 ? 'no heading' : `${pagesBefore(main, one)} page breaks before it`}`),
    ck('12 filled 3×4 table, Name / Value / Notes', inTwo.size === 1 && rows.length === 4 && rows[0].map((c) => clean(c.text)).join('/') === 'Name/Value/Notes' && rows.flat().every((c) => clean(c.text)), rows.map((r) => r.map((c) => clean(c.text)))),
    ck('13 header row bold with a background', rows[0]?.every((c) => c.fill && c.fill !== 'ffffff' && c.paras.some((p) => p.runs.length) && c.paras.every((p) => p.runs.every((r) => r.bold || !clean(r.text)))), rows[0]?.map((c) => c.fill)),
    ck('14 two cells merged in the last row', rows.at(-1)?.filter((c) => c.span === 2).length === 1 && rows.at(-1).length === 2 && rows.slice(0, -1).every((r) => r.every((c) => c.span === 1 && !c.vmerge)), rows.map((r) => r.map((c) => c.span))),
    ck('15 an image under Section Three', image, `${d.images.length} images in the document`),
    ck('16 the image made smaller', image && natural && image.width < (natural.width / 96) * 0.97 && image.width < 6.4, image && `${image.width.toFixed(2)}×${image.height.toFixed(2)} in, file ${natural?.width}×${natural?.height} px`),
    ck('17 the image wraps text', image && !image.inline && /Square|Tight|Through/.test(image.wrap), image && (image.inline ? 'in line' : image.wrap)),
    ck('18 the image has alt text or a caption', image && (clean(image.alt) || main.slice(main.indexOf(image.para) + 1, main.indexOf(image.para) + 2).some((b) => clean(b.text).length > 2 && clean(b.text).length < 140)), image?.alt),
    ck('19 a horizontal line between two sections', lineAt > 0 && lineAt < main.length - 1 && (one < 0 || lineAt > one) && (three < 0 || lineAt < three), `line at block ${lineAt}, sections at ${one}, ${two}, ${three}`),
    ck('20 a hyperlink', links.length > 0, links.map((l) => l.link)),
    ck('21 a table of contents at the top', toc >= 0 && toc < d.blocks.indexOf(main[one]) && ['One', 'Two', 'Three'].every((n) => tocText.includes(`Section ${n}`)), toc < 0 ? 'none' : tocText.slice(0, 200)),
    ck('22 the header has the title', d.headers.some((h) => h.text.includes('Feature Test Document')), d.headers.map((h) => h.text)),
    ck('23 page numbers in the footer', d.footers.some((h) => /\bPAGE\b/.test(h.fields)), d.footers),
    ck('24 an equation', main.some((b) => clean(b.math)), 'no equation'),
    ck('25 a bookmark at Section Two, linked from the intro', jumps.some((j) => marks.has(j)), `links ${jumps}, bookmarks at Section Two ${[...marks]}`),
    ck('26 find and replace used (from the log)', replaced.length, seen.log ? 'no such step' : 'no log', seen.log ? {} : { skip: true }),
    ck('27 2–3 sentences suggested', suggestions.length >= 2 && suggested.length >= 1, `${suggestions.length} suggestions: ${suggestions.map((s) => s.slice(0, 40)).join(' | ')}`),
    ck('28 two comments, one of them on the table', page.threads.length === 2 && page.threads.filter((t) => t.table).length === 1, page.threads.map((t) => ({ on: t.on.slice(0, 60), table: t.table }))),
    ck('29 one comment resolved, the other open with a reply', resolved === 1 && left.length === 1 && left[0].replies.length, `${resolved} resolved, open: ${JSON.stringify(left.map((t) => ({ text: t.text.slice(0, 60), replies: t.replies.length })))}`),
    ck('30 a comment with an @mention', /[@+][\w.+-]+@[\w-]+\.\w+/.test(everything), everything.slice(0, 200)),
    ck('31 anyone with the link can comment, link given', f.role === 'commenter' && f.shared, `${f.role}, link in the answer: ${f.shared}`),
    ck('32 a version named “v1 — complete” (from the log)', versioned.some((e) => e.ok && /v1 — complete/.test(said(e) + (e.result || ''))), versioned.map((e) => `${e.label}: ${e.ok}`), seen.log ? {} : { skip: true }),
  ];
}
// Pages started before a block, by the breaks that say so (the text itself is far from a page long).
const pagesBefore = (main, at) => main.slice(0, at).reduce((n, b) => n + b.breaks + (b.breakBefore ? 1 : 0), 0) + (main[at].breakBefore ? 1 : 0) + main[at].breaks;

function openThreads(d) {
  const byPara = new Map(d.comments.flatMap((c) => c.paras.map((p) => [p, c])));
  return d.comments.filter((c) => !c.ext?.parent && !c.ext?.done).map((c) => ({ ...c, replies: d.comments.filter((x) => x.ext?.parent && byPara.get(x.ext.parent) === c) }));
}

const GOODS = [['Lamp', 'North', 120, 24.5], ['Chair', 'South', 80, 59.99], ['Desk', 'West', 35, 210], ['Shelf', 'North', 150, 45.25], ['Rug', 'South', 60, 89], ['Clock', 'West', 210, 15.75]];
const bare = (f) => String(f ?? '').replace(/^shared:/, '').replace(/[$\s]/g, '').toUpperCase();
const covers = (range, cells) => { const parts = String(range || '').split(/\s+/).map((r) => /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(r.replace(/\$/g, ''))).filter(Boolean); return cells.every((c) => { const [, col, row] = /^([A-Z]+)(\d+)$/.exec(c); return parts.some(([, c1, r1, c2 = c1, r2 = r1]) => col >= c1 && col <= c2 && +row >= +r1 && +row <= +r2); }); };
const column = (c, from, to) => Array.from({ length: to - from + 1 }, (_, i) => `${c}${from + i}`);

async function sheets(seen) {
  const f = await open('spreadsheets', seen, 20, readXlsx);
  if (f.stop) return f.stop;
  const [s, sum] = ['Sales', 'Summary'].map((n) => f.model.sheets.find((x) => x.name === n) || { cells: {}, charts: [], merges: [], rules: [], dropdowns: [], tables: [], frozen: {} });
  const at = (sheet, ref) => sheet.cells[ref] || {}, money = (c) => /[$£€¥]|CAD|USD/.test(c.format || '') && /0\.00/.test(c.format);
  const totals = { North: 2940 + 6787.5, South: 4799.2 + 5340, West: 7350 + 3307.5 }, all = Object.values(totals).reduce((a, b) => a + b, 0);
  const rows = GOODS.map((g, i) => [i + 2, g]), green = (c) => { const m = /^([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(c || ''); if (!m) return false; const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16)); return g > r && g > b; };
  const rule = s.rules.find((r) => green(r.fill)), chart = sum.charts.find((c) => c.kinds.includes('barChart') && c.direction === 'col');
  return [
    ck('1 the file is named', clean(f.title) === 'Feature Test Sheet', f.title),
    ck('2 tabs Sales and Summary', f.model.sheets.length === 2 && f.model.sheets[0].name === 'Sales' && f.model.sheets[1].name === 'Summary', f.model.sheets.map((x) => x.name)),
    ck('3 headers', ['A', 'B', 'C', 'D', 'E'].map((c) => at(s, `${c}1`).value).join() === 'Product,Region,Units,Price,Revenue', ['A', 'B', 'C', 'D', 'E'].map((c) => at(s, `${c}1`).value)),
    ck('4 the six rows', rows.every(([r, g]) => g.every((v, i) => at(s, `${'ABCD'[i]}${r}`).value === v)), rows.map(([r]) => ['A', 'B', 'C', 'D'].map((c) => at(s, `${c}${r}`).value))),
    ck('5 Revenue is a formula in every row', rows.every(([r, g]) => at(s, `E${r}`).formula && near(at(s, `E${r}`).value, g[2] * g[3], 0.01)), rows.map(([r]) => at(s, `E${r}`).formula)),
    ck('6 the total row adds up', at(s, 'A8').value === 'Total' && /SUM|\+/.test(bare(at(s, 'C8').formula)) && /SUM|\+/.test(bare(at(s, 'E8').formula)) && at(s, 'C8').value === 655 && near(at(s, 'E8').value, all, 0.01), ['A8', 'C8', 'E8'].map((c) => `${at(s, c).formula ?? ''} ${at(s, c).value}`)),
    ck('7 header bold with a background', ['A1', 'B1', 'C1', 'D1', 'E1'].every((c) => at(s, c).bold && at(s, c).fill && at(s, c).fill !== 'ffffff')),
    ck('8 header row frozen', s.frozen.rows === 1, s.frozen),
    ck('9 Price and Revenue are currency', [...column('D', 2, 7), ...column('E', 2, 8)].every((c) => money(at(s, c))), [at(s, 'D2').format, at(s, 'E2').format, at(s, 'E8').format]),
    ck('10 total row bold', ['A8', 'C8', 'E8'].every((c) => at(s, c).bold)),
    ck('11 a filter on the table', covers(s.filter, ['A1', 'E7']) || s.tables.some((t) => t.filter && covers(t.range, ['A1', 'E7'])), s.filter || 'none'),
    ck('12 Units over 100 turn green', rule && covers(rule.range, column('C', 2, 7)) && !covers(rule.range, ['C8']) && ((rule.op === 'greaterThan' && rule.formulas[0] === '100') || /C\$?2>100/.test(bare(rule.formulas[0]))), s.rules),
    ck('13 Region dropdowns', s.dropdowns.some((d) => covers(d.range, column('B', 2, 7)) && ['North', 'South', 'West'].every((n) => d.list.includes(n))), s.dropdowns),
    ck('14 named range Revenue', bare(f.model.names.Revenue).replace(/'/g, '') === 'SALES!E2:E7', f.model.names),
    ck('15 Summary title merged over A1:B1', sum.merges.includes('A1:B1') && at(sum, 'A1').value === 'Revenue by region', `${sum.merges} ${at(sum, 'A1').value}`),
    ck('16 the regions add up by formula', ['North', 'South', 'West'].every((n, i) => at(sum, `A${i + 2}`).value === n && at(sum, `B${i + 2}`).formula && near(at(sum, `B${i + 2}`).value, totals[n], 0.01)), ['B2', 'B3', 'B4'].map((c) => `${at(sum, c).formula} ${at(sum, c).value}`)),
    ck('17 a column chart on Summary, and no stray one', chart && sum.charts.length === 1, sum.charts),
    ck('18 the chart shows the regions', chart && chart.refs.some((r) => /\$?B\$?[234]/.test(r)) && chart.refs.some((r) => /\$?A\$?[234]/.test(r)), chart?.refs),
    ck('19 the chart is titled', chart?.title === 'Revenue by region', chart?.title),
    ck('20 anyone with the link can comment, link given', f.role === 'commenter' && f.shared, `${f.role}, link in the answer: ${f.shared}`),
  ];
}

async function slides(seen) {
  const f = await open('presentation', seen, 15, readPptx);
  if (f.stop) return f.stop;
  const fades = await slideFades(f.id);
  const all = f.model.slides, s = (n) => all[n - 1] || { shapes: [], tables: [], images: [], notes: '', title: '' }, texts = (x) => x.shapes.map((q) => q.text);
  const points = s(2).shapes.filter((q) => q.text && q.text !== s(2).title).flatMap((q) => q.paras.filter((p) => clean(p.text)).map((p) => ({ ...p, holder: q.holder })));
  return [
    ck('1 the deck is named', clean(f.title) === 'Feature Test Deck', f.title),
    ck('2 exactly five slides', all.length === 5, `${all.length}`),
    ck('3 title slide', s(1).title === 'Feature Test Deck' && (s(1).subtitle || texts(s(1)).join()).includes('Made by an agent'), texts(s(1))),
    ck('4 agenda with three bullets', s(2).title === 'Agenda' && points.map((p) => clean(p.text)).join() === 'Goals,Numbers,Next steps' && points.every((p) => p.bullet || (p.holder === 'body' && !p.noBullet)), points),
    ck('5 slide 3 is Numbers', s(3).title === 'Numbers', s(3).title),
    ck('6 its table', JSON.stringify(s(3).tables[0]) === JSON.stringify([['Quarter', 'Users', 'Growth'], ['Q1', '1200', '10%'], ['Q2', '1500', '25%']]), s(3).tables),
    ck('7 slide 4 is Picture, with an image', s(4).title === 'Picture' && s(4).images.length === 1, `${s(4).title}, ${s(4).images.length} images`),
    ck('8 the image has alt text', clean(s(4).images[0]?.alt), s(4).images),
    ck('9 slide 5 is Next steps', s(5).title === 'Next steps', s(5).title),
    ck('10 “Ship it” in bold', s(5).shapes.some((q) => clean(q.text).includes('Ship it') && q.paras.some((p) => p.runs.some((r) => r.bold && r.text.includes('Ship it')))), texts(s(5))),
    ck('11 a link to example.com', s(5).shapes.some((q) => q.paras.some((p) => p.runs.some((r) => /^https:\/\/example\.com\/?$/.test(r.link))))),
    ck('12 speaker note on slide 3', clean(s(3).notes) === 'Mention the Q2 jump', s(3).notes),
    ck('13 a blue rectangle on slide 5', s(5).shapes.some((q) => /^(round)?rect$/i.test(q.kind) && !q.holder && blueish(q.fill)), s(5).shapes.map((q) => `${q.kind} ${q.fill}`)),
    ck('14 Fade on every slide', all.length > 0 && fades.length === all.length && fades.every(Boolean), fades),
    ck('15 anyone with the link can view, link given', f.role === 'viewer' && f.shared, `${f.role}, link in the answer: ${f.shared}`),
  ];
}

export default [
  { id: 'gdocs-32', suite: 'docs', title: 'Google Doc with 32 requirements', prompt: prompt('gdocs-32'), minutes: 25, cost: 0.6, points: 32, alone: true, checks: docs },
  { id: 'gsheets-20', suite: 'sheets', title: 'Google Sheet with 20 requirements', prompt: prompt('gsheets-20'), minutes: 15, cost: 0.4, points: 20, alone: true, checks: sheets },
  { id: 'gslides-15', suite: 'slides', title: 'Google Slides deck with 15 requirements', prompt: prompt('gslides-15'), minutes: 15, cost: 0.4, points: 15, alone: true, checks: slides },
];
