// GitHub site pack tests (sites/github.js).
import '../helpers/stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import github, { parseGitHubUrl, parseDiffFiles, formatDiff, buildSearchUrl, formatGitHubPage } from '../../sites/github.js';
import { isReadOnlyCall } from '../../src/agent/guard.js';
import { mutates } from '../../src/agent/safety.js';

test('parseGitHubUrl classifies issues, PRs, blobs, trees, commits and search', () => {
  assert.deepEqual(parseGitHubUrl('https://github.com/octo/app/pull/42/files'), { kind: 'pr', owner: 'octo', repo: 'app', number: 42, tab: 'files' });
  assert.deepEqual(parseGitHubUrl('https://github.com/octo/app/issues/7'), { kind: 'issue', owner: 'octo', repo: 'app', number: 7 });
  assert.deepEqual(parseGitHubUrl('https://github.com/octo/app/blob/main/src/index.js'), { kind: 'blob', owner: 'octo', repo: 'app', ref: 'main', path: 'src/index.js' });
  assert.deepEqual(parseGitHubUrl('https://github.com/octo/app/commit/abc123def'), { kind: 'commit', owner: 'octo', repo: 'app', sha: 'abc123def' });
  assert.equal(parseGitHubUrl('https://example.com/octo/app').kind, 'other');
});

test('parseDiffFiles and formatDiff summarize and filter unified diffs', () => {
  const diff = [
    'diff --git a/src/a.js b/src/a.js',
    '--- a/src/a.js',
    '+++ b/src/a.js',
    '@@ -1,2 +1,3 @@',
    ' const a = 1;',
    '-const b = 2;',
    '+const b = 3;',
    '+const c = 4;',
    'diff --git a/README.md b/README.md',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/README.md',
    '@@ -0,0 +1 @@',
    '+Hello',
  ].join('\n');
  const files = parseDiffFiles(diff);
  assert.equal(files.length, 2);
  assert.equal(files[0].additions, 2);
  assert.equal(files[0].deletions, 1);
  assert.equal(files[1].status, 'added');

  const onlyA = formatDiff(files, { file: 'a.js', header: 'PR #42 diff' });
  assert.match(onlyA, /Changed files \(2, \+3 -1\)/);
  assert.match(onlyA, /\+const c = 4;/);
  assert.ok(!onlyA.includes('+Hello'));
});

test('buildSearchUrl builds repo-scoped and global GitHub search URLs', () => {
  assert.equal(
    buildSearchUrl({ repo: 'octo/app', type: 'prs', state: 'open', label: 'bug fix', query: 'crash' }),
    'https://github.com/octo/app/pulls?q=is%3Aopen%20label%3A%22bug%20fix%22%20crash',
  );
  assert.equal(
    buildSearchUrl({ repo: 'octo/app', type: 'code', query: 'resolveTab' }),
    'https://github.com/search?q=repo%3Aocto%2Fapp%20resolveTab&type=code',
  );
});

function makeGitHubEnv({ url = 'https://github.com/octo/app/pull/42', askMode = 'off' } = {}) {
  let currentUrl = url;
  const comments = [{ author: 'alice', time: '2026-12-20', body: 'Looks good overall.' }];
  let draft = '';
  let newTitle = '';
  let focus = '';
  const log = [];
  globalThis.chrome = { tabs: { get: async (id) => ({ id, url: currentUrl }) } };
  const api = {
    MAC: true,
    resolveTab: async () => 9,
    sleep: async () => {},
    clip: (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || ''),
    askMode: () => askMode,
    askUser: async (_id, action) => { log.push({ op: 'askUser', action }); },
    click: async (_id, x, y) => {
      log.push({ op: 'click', x, y });
      if (x === 200 && y === 400) { focus = 'comment'; return; }
      if (x === 300 && y === 450) { comments.push({ author: 'me', time: 'now', body: draft }); return; }
      if (x === 200 && y === 120) { focus = 'issue_title'; return; }
      if (x === 200 && y === 220) { focus = 'issue_body'; return; }
      if (x === 320 && y === 340) { currentUrl = 'https://github.com/octo/app/issues/99'; return; }
    },
    keys: async (_id, keys) => { log.push({ op: 'keys', keys }); },
    insertText: async (_id, text) => {
      log.push({ op: 'insertText', text });
      if (focus === 'comment') draft = text;
      else if (focus === 'issue_title') newTitle = text;
    },
    exec: async (name, args) => {
      log.push({ op: 'exec', name, args });
      if (name === 'navigate') currentUrl = args.url;
      return { text: 'ok' };
    },
    page: async (_id, fn, args = []) => {
      if (fn.name === 'pageGitHubFetch') {
        return { ok: true, status: 200, text: 'diff --git a/app.js b/app.js\n--- a/app.js\n+++ b/app.js\n@@ -1 +1 @@\n-old\n+new\n' };
      }
      if (fn.name === 'pageGitHubRead') {
        const p = args[0];
        if (p.kind === 'pr') {
          return { kind: 'pr', number: 42, title: 'Fix crash', state: 'Open', author: 'bob', headBranch: 'fix', baseBranch: 'main', labels: ['bug'], body: 'Fixes #1', comments: structuredClone(comments), checks: [{ name: 'CI', status: 'pass' }] };
        }
        return { kind: p.kind, heading: 'Issues', items: [{ number: 12, title: 'Memory leak', state: 'open', author: 'carol', labels: ['bug'], href: '/octo/app/issues/12' }] };
      }
      if (fn.name === 'pageCommentControls') {
        return { box: { x: 200, y: 400, value: draft }, submit: { x: 300, y: 450, label: 'Comment', disabled: false } };
      }
      if (fn.name === 'pageNewIssueControls') {
        return { title: { x: 200, y: 120 }, body: { x: 200, y: 220 }, submit: { x: 320, y: 340, disabled: !newTitle } };
      }
      return null;
    },
  };
  return { api, log };
}

test('github_read reads PR conversation and unified diff directly', async () => {
  const env = makeGitHubEnv();
  const conv = await github.exec('github_read', {}, env.api);
  assert.match(conv.text, /PR #42: Fix crash/);
  assert.match(conv.text, /Checks \(1\): CI: pass/);
  assert.match(conv.text, /Looks good overall\./);

  // The panel fetches it (a page may not follow GitHub's redirect); the page is the way back in.
  const realFetch = globalThis.fetch, asked = [];
  let diff;
  try {
    globalThis.fetch = async (url) => { asked.push(url); return { ok: true, status: 200, text: async () => 'diff --git a/p.js b/p.js\n--- a/p.js\n+++ b/p.js\n@@ -1 +1 @@\n-a\n+panel\n' }; };
    assert.match((await github.exec('github_read', { include: 'diff' }, env.api)).text, /\+panel/);
    assert.deepEqual(asked, ['https://github.com/octo/app/pull/42.diff']);
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    diff = await github.exec('github_read', { include: 'diff' }, env.api);
  } finally { globalThis.fetch = realFetch; }
  assert.match(diff.text, /PR #42 diff \(octo\/app\)/);
  assert.match(diff.text, /\+new/);
});

test('github_search, github_comment and github_issue execute with approval and readback', async () => {
  const env = makeGitHubEnv({ askMode: 'risky' });
  const c = await github.exec('github_comment', { body: 'Ship it!' }, env.api);
  assert.match(c.text, /Posted comment on octo\/app#42\. Verified in thread\./);
  assert.ok(env.log.some((l) => l.op === 'askUser'));

  const s = await github.exec('github_search', { type: 'issues', query: 'leak' }, env.api);
  assert.match(s.text, /#12 Memory leak/);

  const cr = await github.exec('github_issue', { action: 'create', repo: 'octo/app', title: 'Add dark mode', body: 'Details' }, env.api);
  assert.match(cr.text, /Created issue #99 "Add dark mode"/);
});

test('github: Enterprise hosts get the pack and keep their own address', () => {
  for (const u of ['https://github.com/a/b', 'https://acme.ghe.com/a/b', 'https://github.acme.com/a/b', 'https://ghe.corp.acme.io/a/b']) assert.equal(github.match(u), true, u);
  for (const u of ['https://github.io/a', 'https://docs.github.com/en', 'https://gist.github.com/x', 'http://github.com/a/b', 'https://github.blog/x', 'https://notgithub.com/a/b', 'https://acme.ghe.com.evil/a', 'https://github.githubassets.com/x']) assert.equal(github.match(u), false, u);
  assert.equal(parseGitHubUrl('https://github.acme.com/octo/app/pull/42/changes').tab, 'files');
  assert.match(buildSearchUrl({ repo: 'o/r', query: 'x', origin: 'https://github.acme.com' }), /^https:\/\/github\.acme\.com\/o\/r\/issues/);
});

test('github_pr and label changes refuse what they cannot do, and ask before a review or a merge', async () => {
  const env = makeGitHubEnv({ askMode: 'risky' });
  await assert.rejects(github.exec('github_pr', { action: 'close' }, env.api), /must be "approve"/);
  await assert.rejects(github.exec('github_pr', { action: 'merge', method: 'fast' }, env.api), /method must be/);
  await assert.rejects(github.exec('github_pr', { action: 'request_changes' }, env.api), /needs body/);
  // Nothing on this stand-in page is a merge button.
  await assert.rejects(github.exec('github_pr', { action: 'merge', method: 'squash' }, env.api), /no merge button.*Nothing was merged/);
  assert.ok(env.log.some((l) => l.op === 'askUser' && /Merge \(squash\) pull request octo\/app#42/.test(l.action)));
  assert.match((await github.exec('github_issue', { action: 'add_labels', labels: ['Bug'] }, env.api)).text, /already has Bug/);
  await assert.rejects(github.exec('github_issue', { action: 'add_labels', labels: ['new'] }, env.api), /Labels control/);
  await assert.rejects(github.exec('github_issue', { action: 'add_labels' }, env.api), /needs labels/);
  const other = makeGitHubEnv({ url: 'https://github.com/octo/app/issues/7' });
  await assert.rejects(github.exec('github_pr', { action: 'approve' }, other.api), /needs an open GitHub pull request/);
  assert.equal(mutates('github_pr', { action: 'approve' }), true);
  assert.equal(isReadOnlyCall('github_pr', { action: 'approve' }), false);
});

test('github pack contracts: read-only guards, matching, and alphabetical tool schemas', () => {
  assert.equal(github.match('https://github.com/beckettclarke/TuffAgent/pulls'), true);
  assert.equal(github.match('https://gitlab.com/foo/bar'), false);
  assert.equal(isReadOnlyCall('github_read', {}), true);
  assert.equal(mutates('github_read', {}), false);
  assert.equal(mutates('github_search', {}), false);
  assert.equal(mutates('github_comment', {}), true);
  assert.equal(mutates('github_issue', { action: 'create' }), true);

  for (const t of github.tools) {
    const keys = Object.keys(t.function.parameters.properties);
    assert.deepEqual(keys, [...keys].sort(), `schema keys for ${t.function.name} must be alphabetical`);
  }
});
