// Gmail site pack tests (sites/gmail.js).
import './stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import gmail, { parseGmailUrl, buildGmailUrl, formatGmailList, formatGmailThread } from '../sites/gmail.js';
import { isReadOnlyCall } from '../guard.js';
import { mutates } from '../safety.js';

test('parseGmailUrl and buildGmailUrl preserve account index and parse folders/threads', () => {
  assert.deepEqual(parseGmailUrl('https://mail.google.com/mail/u/2/#inbox/FMfcgz123'), {
    kind: 'thread', account: '2', folder: 'inbox', query: '', label: '', threadId: 'FMfcgz123',
  });
  assert.deepEqual(parseGmailUrl('https://mail.google.com/mail/u/1/#search/from%3Aalice'), {
    kind: 'list', account: '1', folder: 'search', query: 'from:alice', label: '', threadId: '',
  });
  assert.equal(buildGmailUrl('https://mail.google.com/mail/u/2/#inbox', { query: 'from:bob is:unread' }),
    'https://mail.google.com/mail/u/2/#search/from%3Abob%20is%3Aunread');
  assert.equal(buildGmailUrl('https://mail.google.com/mail/u/0/#inbox', { label: 'Receipts' }),
    'https://mail.google.com/mail/u/0/#label/Receipts');
  assert.equal(buildGmailUrl('https://mail.google.com/mail/u/0/#inbox', { folder: 'sent' }),
    'https://mail.google.com/mail/u/0/#sent');
});

test('formatGmailList and formatGmailThread produce clean bounded output', () => {
  const list = formatGmailList({
    view: 'Inbox',
    rows: [
      { index: 1, sender: 'Alice', subject: 'Q4 Invoice', snippet: 'Attached is the PDF', date: 'Dec 24', unread: true, starred: true, hasAttachment: true },
      { index: 2, sender: 'Bob', subject: 'Lunch', snippet: 'Noon works?', date: 'Dec 23', unread: false, starred: false, hasAttachment: false },
    ],
  });
  assert.match(list, /1\. \[UNREAD ★ 📎\] Alice — Q4 Invoice/);
  assert.match(list, /2\. Bob — Lunch/);

  const thread = formatGmailThread({
    subject: 'Q4 Invoice',
    labels: ['Finance'],
    messages: [{ from: 'Alice <a@co.test>', to: 'me@co.test', date: 'Dec 24', attachments: ['q4.pdf'], body: 'Please pay by Friday.' }],
  });
  assert.match(thread, /Subject: Q4 Invoice/);
  assert.match(thread, /Attachments: q4\.pdf/);
  assert.match(thread, /Please pay by Friday\./);
});

function makeGmailEnv({ mode = 'list', askMode = 'risky', stuck = false, open = null, folded = false, deaf = false, refuses = false } = {}) {
  let currentUrl = 'https://mail.google.com/mail/u/0/#inbox';
  let viewKind = mode;
  let composeOpen = false;
  let toList = [];
  let subjVal = '';
  let bodyVal = '';
  let focus = '';
  let draft = '';
  const stars = [false, false, false];
  if (open) { composeOpen = true; toList = [open.to]; bodyVal = open.body; }
  const log = [];
  globalThis.chrome = { tabs: { get: async (id) => ({ id, url: currentUrl }) } };
  const api = {
    MAC: true,
    resolveTab: async () => 11,
    sleep: async () => {},
    clip: (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || ''),
    askMode: () => askMode,
    askUser: async (_id, action) => { log.push({ op: 'askUser', action }); },
    click: async (_id, x, y) => {
      log.push({ op: 'click', x, y });
      if (x === 250 && y === 150) { viewKind = 'thread'; currentUrl = 'https://mail.google.com/mail/u/0/#inbox/T1'; return; }
      if (x === 60) { stars[y / 100 - 1] = !stars[y / 100 - 1]; return; }
      if (x === 40 && y === 90) { if (composeOpen && stuck) return; composeOpen = true; toList = []; subjVal = ''; bodyVal = ''; draft = ''; return; }
      if (x === 600 && y === 400) { folded = false; return; }
      if (x === 600 && y === 420) { focus = 'to'; return; }
      if (x === 600 && y === 460) { focus = 'subject'; return; }
      if (x === 600 && y === 520) { focus = 'body'; return; }
      if (x === 620 && y === 680) { if (refuses) return; log.push({ op: 'sent' }); composeOpen = false; return; }
    },
    keys: async (_id, keys) => { log.push({ op: 'keys', keys }); },
    insertText: async (_id, text) => {
      log.push({ op: 'insertText', text });
      if (focus === 'to') { if (!deaf) toList.push(text); }
      else if (focus === 'subject') subjVal = text;
      else if (focus === 'body') bodyVal += text;
    },
    exec: async (name, args) => {
      log.push({ op: 'exec', name, args });
      if (name === 'navigate') { currentUrl = args.url; viewKind = 'list'; }
      return { text: 'ok' };
    },
    page: async (_id, fn, args = []) => {
      if (fn.name === 'pageGmailRead') {
        if (viewKind === 'thread') {
          return { kind: 'thread', subject: 'Q4 Invoice', labels: ['Inbox'], collapsedCount: 0, hasExpandAll: false, messages: [{ from: 'Alice', to: 'me', date: 'Dec 24', attachments: [], body: 'Hello from Alice.' }], drafts: [] };
        }
        return { kind: 'list', view: 'Inbox', rows: [{ index: 1, sender: 'Alice', subject: 'Q4 Invoice', snippet: 'Hello', date: 'Dec 24', unread: true, starred: false, hasAttachment: false, x: 250, y: 150 }], drafts: [] };
      }
      if (fn.name === 'pageGmailExpandThread') return null;
      if (fn.name === 'pageGmailComposeTrigger') return { x: 40, y: 90 };
      if (fn.name === 'pageGmailComposeControls') {
        if (!composeOpen) return null;
        return { to: folded ? null : { x: 600, y: 420, value: '' }, recipientsArea: folded === true ? { x: 600, y: 400 } : null, subject: { x: 600, y: 460, value: subjVal }, body: { x: 600, y: 520, text: bodyVal }, send: { x: 620, y: 680 }, recipients: [...toList], draft };
      }
      if (fn.name === 'pageGmailMarkDraft') { draft = args[0]; return true; }
      if (fn.name === 'pageGmailRowStar') return stars[args[0] - 1] == null ? null : { x: 60, y: args[0] * 100, starred: stars[args[0] - 1] };
      if (fn.name === 'pageGmailActionButton') return { x: 300, y: 80, label: args[0] === 'delete' ? 'Delete' : 'Archive' };
      if (fn.name === 'pageGmailRowCheckbox') return { x: 30, y: 150, checked: false };
      return null;
    },
  };
  return { api, log, stars };
}

test('gmail_read, gmail_open, gmail_search, gmail_compose and gmail_action work end-to-end', async () => {
  const env = makeGmailEnv({ mode: 'list', askMode: 'risky' });
  const r = await gmail.exec('gmail_read', {}, env.api);
  assert.match(r.text, /1\. \[UNREAD\] Alice — Q4 Invoice/);

  const opened = await gmail.exec('gmail_open', { index: 1 }, env.api);
  assert.match(opened.text, /Hello from Alice\./);

  // Draft by default: never asks or clicks Send.
  const draft = await gmail.exec('gmail_compose', { to: 'bob@co.test', subject: 'Hi', body: 'Checking in' }, env.api);
  assert.match(draft.text, /Draft ready \(new\).*Not sent/);
  assert.ok(!env.log.some((l) => l.op === 'sent'));

  // send:true asks for approval in risky mode before clicking Send.
  const sent = await gmail.exec('gmail_compose', { send: true }, env.api);
  assert.match(sent.text, /Sent email "Hi" to bob@co\.test/);
  assert.ok(env.log.some((l) => l.op === 'askUser' && /Send email/.test(l.action)));
  assert.ok(env.log.some((l) => l.op === 'sent'));

  // delete asks for approval in risky mode.
  const del = await gmail.exec('gmail_action', { action: 'delete' }, env.api);
  assert.match(del.text, /Applied "Delete"/);
  assert.ok(env.log.some((l) => l.op === 'askUser' && /delete/.test(l.action)));
});

test('gmail_compose leaves a draft the user has open alone', async () => {
  const open = { to: 'mum@co.test', body: 'Half a letter' };
  const env = makeGmailEnv({ open });
  const r = await gmail.exec('gmail_compose', { to: 'bob@co.test', body: 'Hi Bob' }, env.api);
  assert.match(r.text, /To: bob@co\.test \|/, 'written in a draft of its own');
  const stuck = makeGmailEnv({ open, stuck: true });
  await assert.rejects(gmail.exec('gmail_compose', { to: 'bob@co.test', body: 'Hi Bob' }, stuck.api), /already open/);
  assert.ok(!stuck.log.some((l) => l.op === 'insertText'));
});

test('gmail_compose never drops a recipient without saying so', async () => {
  const folded = makeGmailEnv({ folded: true });
  assert.match((await gmail.exec('gmail_compose', { to: 'bob@co.test', body: 'Hi' }, folded.api)).text, /To: bob@co\.test/, 'the folded line is opened first');
  await assert.rejects(gmail.exec('gmail_compose', { to: 'bob@co.test', body: 'Hi' }, makeGmailEnv({ folded: 'shut' }).api), /was not added/);
  const deaf = makeGmailEnv({ deaf: true });
  await assert.rejects(gmail.exec('gmail_compose', { to: 'bob@co.test', body: 'Hi', send: true }, deaf.api), /does not show bob@co\.test/);
  assert.ok(!deaf.log.some((l) => l.op === 'sent'));
});

test('gmail_compose only reports a message as sent once its box has closed', async () => {
  await assert.rejects(gmail.exec('gmail_compose', { to: 'bob@co.test', body: 'Hi', send: true }, makeGmailEnv({ refuses: true }).api), /still open/);
});

test('gmail_action stars the row it was given', async () => {
  const env = makeGmailEnv();
  await gmail.exec('gmail_action', { action: 'star', index: 3 }, env.api);
  await gmail.exec('gmail_action', { action: 'star', index: 3 }, env.api);
  assert.deepEqual(env.stars, [false, false, true]);
  await gmail.exec('gmail_action', { action: 'unstar', index: 3 }, env.api);
  assert.deepEqual(env.stars, [false, false, false]);
  await assert.rejects(gmail.exec('gmail_action', { action: 'star' }, env.api), /pass index/);
});

test('gmail pack contracts: read-only guards, matching, and alphabetical tool schemas', () => {
  assert.equal(gmail.match('https://mail.google.com/mail/u/0/#inbox'), true);
  assert.equal(gmail.match('https://docs.google.com/document/d/1/edit'), false);
  assert.equal(isReadOnlyCall('gmail_read', {}), true);
  assert.equal(mutates('gmail_read', {}), false);
  assert.equal(mutates('gmail_search', {}), false);
  assert.equal(mutates('gmail_compose', {}), true);
  assert.equal(mutates('gmail_action', { action: 'archive' }), true);

  for (const t of gmail.tools) {
    const keys = Object.keys(t.function.parameters.properties);
    assert.deepEqual(keys, [...keys].sort(), `schema keys for ${t.function.name} must be alphabetical`);
  }
});
