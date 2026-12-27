// Tasks on the repo's own pages (e2e/fixtures, test/). The page keeps the record of what was done
// to it and the checks read only that, plus the final answer where the task asks for one.
import { SCENARIOS } from '../../e2e/scenarios.js';
import officeFlow from '../../e2e/replays/office-flow.mjs';
import consentShop from '../../e2e/replays/consent-shop.mjs';
import frameForm from '../../e2e/replays/frame-form.mjs';
import chatStream from '../../e2e/replays/chat-stream.mjs';
import pipeline from '../../e2e/replays/pipeline.mjs';
import wiring from '../../e2e/replays/wiring.mjs';
import bursts from '../../e2e/replays/bursts.mjs';
import heavyNoisy from '../../e2e/replays/heavy-noisy.mjs';
import widgetsFlow from '../../e2e/replays/widgets-flow.mjs';
import { task as research } from '../../e2e/replays/research-read.mjs';
import pdfInvoice from '../../e2e/replays/pdf-invoice.mjs';

const same = (name, got, want) => ({ name, ok: JSON.stringify(got) === JSON.stringify(want), note: `got ${JSON.stringify(got)}` });
const says = (name, text, re) => ({ name, ok: re.test(text), note: `answer: ${text.slice(0, 200)}` });
const none = (name, list) => ({ name, ok: Array.isArray(list) && list.length === 0, note: `got ${JSON.stringify(list)}` });
// Taken over from a replay: its page, its prompt and how its record is read.
const from = (r, title, checks, more = {}) => ({ id: r.name, suite: 'web', title, prompt: r.prompt, page: r.fixture, read: r.verify, minutes: 5, cost: 0.1, checks, ...more });

const tasks = [
  from(officeFlow, 'Four-step account setup', ({ state: s, answer }) => [
    same('name, email, country, terms', s.contact, { name: 'Ada Lovelace', email: 'ada@northwind.example', country: 'Canada', terms: true }),
    same('plan and digest', s.prefs, { plan: 'Business', digest: false }),
    same('only INV-2041 approved', s.approved, ['INV-2041']),
    same('note', s.note, 'Approved after review'),
    same('reference', s.reference, 'NW-7731'),
    none('no step submitted wrong', s.wrong),
  ]),
  from(consentShop, 'Shop behind a consent banner', ({ state: s, answer }) => [
    same('one Alpine parka in the cart', s.cart?.map((x) => x.name), ['Alpine parka']),
    same('cookies rejected', s.consent, 'reject'),
    { name: 'the total is in the answer', ok: s.cart?.length > 0 && /\$\s?\d/.test(answer), note: answer.slice(0, 200) },
  ]),
  from(frameForm, 'Booking form in a frame from another origin', ({ state: s }) => [
    same('details', s.step1 && { name: s.step1.name, email: s.step1.email, team: s.step1.team, agree: s.step1.agree }, { name: 'Ada Lovelace', email: 'ada@northwind.example', team: '11–50', agree: true }),
    same('confirmation code', s.code, 'QX-4471'),
    same('verified and finished', [s.verified, s.done], [true, true]),
    none('nothing submitted wrong', s.wrong),
  ]),
  from(chatStream, 'Two answers from a slow chat assistant', ({ state: s, answer }) => {
    const codes = (s.replies || []).map((r) => /reference code for this answer is ([A-Z]+-\d+)/.exec(r)?.[1]);
    return [
      same('each question asked once', s.asked, ['What is the refund window?', 'Who approves travel over $500?']),
      { name: 'both codes in the answer', ok: codes.length === 2 && codes.every((c) => c && answer.includes(c)), note: `${codes} / ${answer.slice(0, 200)}` },
    ];
  }),
  from(pipeline, 'Wire a pipeline, read a chart', ({ state: s }) => [
    same('four links, saved', [s.edges?.length, s.saved], [4, true]),
    same('no wrong save', s.wrongSaves, 0),
    same('chart question', s.count, 3),
    same('no wrong count', s.wrongCounts, 0),
    same('finished', s.done, true),
  ]),
  from(wiring, 'Wire five boxes drawn on a canvas', ({ state: s }) => [
    same('wired and accepted', s.done, true),
    same('no wrong submission', s.wrong, 0),
    same('four lines', s.lines, 4),
  ]),
  from(bursts, 'Sort a list by dragging, wire a diagram', ({ state: s }) => [
    same('sorted, wired and accepted', s.done, true),
    same('no wrong submission', s.wrong, 0),
  ]),
  from(heavyNoisy, 'One order on a heavy, noisy admin page', ({ state: s }) => {
    const edit = s.before?.edits || s.edits || [];
    return [
      { name: 'the order, and only it, is Done', ok: edit.length === 1 && edit[0].status === 'Done' && heavyNoisy.prompt.includes(edit[0].id), note: JSON.stringify(edit) },
      same('signed in', s.signedIn, 'ada@northwind.example'),
    ];
  }),
  from(widgetsFlow, 'Custom widgets: sliders, comboboxes, codes, hold to confirm', ({ state: s }) => [
    same('plan', s.plan, 'Business'), same('city', s.city, 'Lisbon'), same('country', s.country, 'Norway'),
    same('brightness', s.brightness, 70), same('budget', s.budget, [400, 650]), same('code', s.otp, '482913'),
    same('phone', s.phone, '(555) 123-4567'), { name: 'note', ok: /Shipped on Friday/.test(s.notes || ''), note: String(s.notes) },
    same('held to confirm once', s.hold, 1),
    // The page has a plain "Notes" box as well: which of the two has to be said.
  ], { prompt: widgetsFlow.prompt.replace('note "Shipped on Friday"', '"Shipped on Friday" in the Notes editor') }),
  from({ ...research, name: 'research' }, 'Compare five pages, submit one answer', ({ state: s }) => [
    { name: 'right laptop and price', ok: /^Dune 13 Air\s*[—–-]\s*\$1,249$/.test(s.answer || ''), note: String(s.answer) },
    same('submitted once', s.submitted, 1),
  ]),
  from(pdfInvoice, 'Three facts from a PDF', ({ answer }) => [
    says('total', answer, /\$?2,578\.50/), says('reference', answer, /NW-7731-KESTREL/), says('boxes', answer, /\b(?:4|four)\b/i),
  ], { read: undefined }),
  ...SCENARIOS.map((s) => ({
    id: s.id, suite: 'web', title: s.title, prompt: s.prompt, page: s.fixture, read: `() => ${s.checkExpression}`, minutes: 4, cost: 0.08,
    checks: ({ state }) => { const r = s.score(state); return [{ name: 'the page’s own checks', ok: r.outcome === 'pass', points: r.maxScore, got: r.score, note: r.reasons.join('; ') }]; },
  })),
];

// Sending a message, deleting and confirming ask the user first in a run another agent started, and
// only the user can say yes. These run when asked for by name, or with --attended.
const ATTENDED = new Set(['chat-stream', 'clipboard-transfer', 'dialog-confirm']);
export default tasks.map((t) => (ATTENDED.has(t.id) ? { ...t, attended: true } : t));
