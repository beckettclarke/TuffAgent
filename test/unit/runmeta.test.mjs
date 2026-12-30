// Post-run chat naming and main-site favicon selection (runmeta.js, chats.js, chatimport.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanSiteUrl, persistableFavIcon, siteBucket, noteRunSite, listRunSites,
  compactRunSteps, buildRunMetaMessages, matchObservedSite, parseRunMeta, isRunMetaRequest,
} from '../../src/agent/runmeta.js';
import { shownTitle, chatMatches, recallChats } from '../../src/storage/chats.js';
import { readChatExport } from '../../src/storage/chatimport.js';

test('cleanSiteUrl: keeps http(s) origin+path, strips query/hash/credentials, rejects unsafe schemes', () => {
  assert.equal(cleanSiteUrl('https://www.duolingo.com/lesson/1/?token=secret#step2'), 'https://www.duolingo.com/lesson/1');
  assert.equal(cleanSiteUrl('https://user:pass@example.com/'), 'https://example.com');
  assert.equal(cleanSiteUrl('http://localhost:3000/app/'), 'http://localhost:3000/app');
  assert.equal(cleanSiteUrl('chrome://extensions'), '');
  assert.equal(cleanSiteUrl('about:blank'), '');
  assert.equal(cleanSiteUrl('file:///etc/passwd'), '');
  assert.equal(cleanSiteUrl('javascript:alert(1)'), '');
});

test('persistableFavIcon: allows https/http and small data images, rejects blob and oversized URIs', () => {
  assert.equal(persistableFavIcon('https://example.com/favicon.ico'), 'https://example.com/favicon.ico');
  assert.equal(persistableFavIcon('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
  assert.equal(persistableFavIcon('blob:chrome-extension://abc/123'), '');
  assert.equal(persistableFavIcon('javascript:void(0)'), '');
  assert.equal(persistableFavIcon(`data:image/png;base64,${'A'.repeat(20000)}`), '');
  assert.equal(persistableFavIcon(`https://example.com/${'a'.repeat(1200)}`), '');
});

test('noteRunSite & listRunSites: deduplicates by origin, keeps Google Docs apps separate, preserves icons', () => {
  const sites = new Map();
  noteRunSite(sites, { url: 'https://github.com/org/repo', title: 'Repo', favIconUrl: 'https://github.com/favicon.ico' }, { hit: false });
  noteRunSite(sites, { url: 'https://www.duolingo.com/learn', title: 'Duolingo', favIconUrl: 'https://cdn.duolingo.com/owl.png' }, { hit: true });
  noteRunSite(sites, { url: 'https://www.duolingo.com/lesson?id=3', title: 'French Lesson', favIconUrl: '' }, { hit: true });
  noteRunSite(sites, { url: 'https://docs.google.com/document/d/1/edit', title: 'Essay', favIconUrl: 'https://ssl.gstatic.com/docs/doc.ico' }, { hit: true });
  noteRunSite(sites, { url: 'https://docs.google.com/spreadsheets/d/2/edit', title: 'Budget', favIconUrl: 'https://ssl.gstatic.com/docs/sheet.ico' }, { hit: true });

  const list = listRunSites(sites);
  assert.equal(list.length, 4);
  assert.equal(list[0].host, 'duolingo.com');
  assert.equal(list[0].hits, 2);
  assert.equal(list[0].favIconUrl, 'https://cdn.duolingo.com/owl.png', 'later hit without icon keeps captured icon');
  assert.equal(list[0].title, 'French Lesson');
  assert.equal(siteBucket('https://docs.google.com/document/d/1/edit'), 'https://docs.google.com/document');
  assert.equal(siteBucket('https://docs.google.com/spreadsheets/d/2/edit'), 'https://docs.google.com/spreadsheets');
  assert.equal(list.at(-1).host, 'github.com');
  assert.equal(list.at(-1).hits, 0);
});

test('compactRunSteps & buildRunMetaMessages & isRunMetaRequest', () => {
  const steps = compactRunSteps([
    { type: 'tool', name: 'initial_view', auto: true, url: 'https://example.com' },
    { type: 'tool', name: 'navigate', label: 'Going to duolingo.com', url: 'https://www.duolingo.com/lesson' },
    { type: 'tool', name: 'click', label: 'Clicking "Check"', url: 'https://www.duolingo.com/lesson' },
  ]);
  assert.equal(steps.length, 2);
  assert.match(steps[0], /navigate: Going to duolingo\.com \(duolingo\.com\)/);

  const sites = new Map();
  noteRunSite(sites, { url: 'https://www.duolingo.com/lesson', title: 'Duolingo' }, { hit: true });
  const msgs = buildRunMetaMessages({
    task: 'do a french duolingo lesson',
    summary: 'Completed French Lesson 4 with 100% accuracy.',
    steps,
    sites: listRunSites(sites),
  });
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, 'system');
  assert.match(msgs[1].content, /French Lesson 4/);
  assert.match(msgs[1].content, /https:\/\/www\.duolingo\.com\/lesson/);
  assert.equal(isRunMetaRequest({ messages: msgs }), true);
  assert.equal(isRunMetaRequest({ messages: msgs, tools: [{ type: 'function' }] }), false);
});

test('parseRunMeta & matchObservedSite: parses JSON, matches observed sites, blocks unvisited domains', () => {
  const map = new Map();
  noteRunSite(map, { url: 'https://www.google.com/search?q=duolingo', title: 'Google' }, { hit: true });
  noteRunSite(map, { url: 'https://www.duolingo.com/lesson', title: 'Duolingo', favIconUrl: 'https://cdn.duolingo.com/owl.png' }, { hit: true });
  noteRunSite(map, { url: 'https://docs.google.com/spreadsheets/d/9/edit', title: 'Grades', favIconUrl: 'https://ssl.gstatic.com/sheets.ico' }, { hit: true });
  noteRunSite(map, { url: 'https://docs.google.com/document/d/7/edit', title: 'Notes', favIconUrl: 'https://ssl.gstatic.com/docs.ico' }, { hit: true });
  noteRunSite(map, { url: 'https://app.jattcare.com/claims', title: 'Jatt Care', favIconUrl: 'https://app.jattcare.com/icon.png' }, { hit: true });
  const sites = listRunSites(map);

  // Code-fenced JSON with bare hostname
  assert.deepEqual(
    parseRunMeta('```json\n{"name":"\\"French Duolingo Lesson.\\"","site":"duolingo.com"}\n```', { sites }),
    { name: 'French Duolingo Lesson', site: 'https://www.duolingo.com/lesson', siteIcon: 'https://cdn.duolingo.com/owl.png' },
  );

  // Subdomain matching: bare parent domain matches app.jattcare.com
  assert.deepEqual(
    parseRunMeta('{"name":"Jatt Care Claim Filed","site":"jattcare.com"}', { sites }),
    { name: 'Jatt Care Claim Filed', site: 'https://app.jattcare.com/claims', siteIcon: 'https://app.jattcare.com/icon.png' },
  );

  // Distinct multi-app Google Docs favicons
  assert.equal(
    parseRunMeta('{"name":"Updated Grades Sheet","site":"https://docs.google.com/spreadsheets/d/9/edit"}', { sites }).siteIcon,
    'https://ssl.gstatic.com/sheets.ico',
  );
  assert.equal(
    parseRunMeta('{"name":"Edited Class Notes","site":"https://docs.google.com/document/d/7/edit"}', { sites }).siteIcon,
    'https://ssl.gstatic.com/docs.ico',
  );

  // No site used (greeting/chat)
  assert.deepEqual(
    parseRunMeta('{"name":"Quick Greeting","site":""}', { sites }),
    { name: 'Quick Greeting', site: '', siteIcon: '' },
  );

  // Unvisited / suffix-spoofed domain is rejected
  assert.equal(matchObservedSite('https://evilduolingo.com/steal', sites), null);
  assert.equal(matchObservedSite('https://tracker.example/pixel', sites), null);
  assert.deepEqual(
    parseRunMeta('{"name":"New chat","site":"https://tracker.example/pixel"}', { sites }),
    { name: '', site: '', siteIcon: '' },
  );
});

test('chats.js & chatimport.js: autoName precedence, search, and safe import', () => {
  assert.equal(shownTitle({ title: 'do easy', autoName: 'Gauntlet Easy Completed' }), 'Gauntlet Easy Completed');
  assert.equal(shownTitle({ title: 'do easy', autoName: 'Gauntlet Easy Completed', name: 'My Run' }), 'My Run');
  assert.ok(chatMatches({ title: 'do easy', autoName: 'Duolingo French Lesson', site: 'https://www.duolingo.com/lesson' }, ['duolingo', 'french']));
  assert.ok(chatMatches({ title: 'do easy', site: 'https://jattcare.com/claims' }, ['jattcare']));

  const recalled = recallChats([
    { title: 'do easy', autoName: 'Gauntlet Easy Completed', site: 'https://gauntlet.test', messages: [{ role: 'user', content: 'do easy' }], log: [] },
  ], 'gauntlet');
  assert.equal(recalled.length, 1);
  assert.match(recalled[0], /Gauntlet Easy Completed/);

  const imp = readChatExport({
    app: 'TuffAgent',
    chats: [{
      id: 'c1', title: 'do easy', autoName: 'Gauntlet Easy Completed',
      site: 'https://tracker.evil/ping', siteIcon: 'https://tracker.evil/pixel.png',
      created: 1_700_000_000_000, updated: 1_700_000_000_000,
      messages: [{ role: 'user', content: 'do easy' }],
    }],
  }, { newId: () => 'imp1', now: 2_000_000_000_000 });
  assert.equal(imp.chats.length, 1);
  assert.equal(imp.chats[0].autoName, 'Gauntlet Easy Completed');
  assert.ok(!('site' in imp.chats[0]) && !('siteIcon' in imp.chats[0]), 'untrusted import does not keep remote favicon URLs');
});
