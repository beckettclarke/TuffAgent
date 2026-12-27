// GitHub site pack (trusted CDP input in Chrome, the page script's in Firefox).
// GitHub pages carry heavy navigation chrome and virtualized PR diffs. This pack
// extracts issues, PRs, comments, CI checks, files and unified diffs cleanly,
// jumps straight to filtered search views, and verifies comments and issue edits.

import { control, escapeRe, pageFind } from './controls.js';

// github.com, GitHub Enterprise Cloud on its own domain (acme.ghe.com), and a company's
// own server where it goes by the usual name (github.acme.com, ghe.acme.com).
const GH_HOST = /^(?:github\.com|[a-z0-9-]+\.ghe\.com|(?:github|ghe)\.(?:[a-z0-9-]+\.)+[a-z]{2,})$/i;
const hostOf = (raw) => { try { const u = new URL(String(raw || '')); return u.protocol === 'https:' ? u.hostname.toLowerCase() : ''; } catch { return ''; } };
export const isGitHub = (url) => GH_HOST.test(hostOf(url)) && !/^github\.(?:githubassets|githubusercontent)\./i.test(hostOf(url));
const originOf = (url) => (isGitHub(url) ? new URL(url).origin : 'https://github.com');

export function parseGitHubUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return { kind: 'other', path: '' }; }
  if (!isGitHub(u.href)) return { kind: 'other', path: '' };
  const parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  if (!parts.length) return { kind: 'home', path: '/' };
  if (parts[0] === 'search') {
    return { kind: 'search', query: u.searchParams.get('q') || '', type: u.searchParams.get('type') || 'repositories' };
  }
  const [owner, repo, section, rest, sub] = parts;
  if (!repo || ['settings', 'notifications', 'explore', 'marketplace', 'pulls', 'issues', 'orgs', 'users', 'login', 'new'].includes(owner)) {
    return { kind: 'other', path: u.pathname };
  }
  if (!section) return { kind: 'repo', owner, repo };
  if (section === 'pull' && /^\d+$/.test(rest || '')) {
    const tab = sub === 'changes' ? 'files' : ['files', 'commits', 'checks'].includes(sub) ? sub : 'conversation';
    return { kind: 'pr', owner, repo, number: parseInt(rest, 10), tab };
  }
  if (section === 'issues' && /^\d+$/.test(rest || '')) {
    return { kind: 'issue', owner, repo, number: parseInt(rest, 10) };
  }
  if (section === 'issues' && rest === 'new') return { kind: 'new_issue', owner, repo };
  if (section === 'issues') return { kind: 'issues', owner, repo, query: u.searchParams.get('q') || '' };
  if (section === 'pulls') return { kind: 'pulls', owner, repo, query: u.searchParams.get('q') || '' };
  if (section === 'blob' && parts.length >= 5) {
    return { kind: 'blob', owner, repo, ref: parts[3], path: parts.slice(4).join('/') };
  }
  if (section === 'tree' && parts.length >= 4) {
    return { kind: 'tree', owner, repo, ref: parts[3], path: parts.slice(4).join('/') };
  }
  if (section === 'commit' && rest) return { kind: 'commit', owner, repo, sha: rest };
  if (section === 'actions') return { kind: 'actions', owner, repo, runId: rest === 'runs' ? sub || null : null };
  return { kind: 'repo_section', owner, repo, section, path: parts.slice(2).join('/') };
}

export function parseDiffFiles(diffText) {
  const s = String(diffText || '').replace(/\r\n?/g, '\n');
  if (!s.trim()) return [];
  const chunks = s.split(/^diff --git /m).slice(1);
  return chunks.map((chunk) => {
    const lines = chunk.split('\n');
    const head = lines[0] || '';
    const m = /^a\/(.+?)\s+b\/(.+)$/.exec(head);
    const path = m ? m[2] : head.trim();
    let status = 'modified';
    if (lines.some((l) => l.startsWith('new file mode '))) status = 'added';
    else if (lines.some((l) => l.startsWith('deleted file mode '))) status = 'deleted';
    else if (lines.some((l) => l.startsWith('rename to '))) status = 'renamed';
    let additions = 0, deletions = 0;
    for (const l of lines) {
      if (l.startsWith('+') && !l.startsWith('+++')) additions++;
      else if (l.startsWith('-') && !l.startsWith('---')) deletions++;
    }
    return { path, status, additions, deletions, patch: `diff --git ${chunk}`.trimEnd() };
  });
}

export function formatDiff(files, { file = '', query = '', offset = 0, maxChars = 14000, header = '' } = {}) {
  const list = Array.isArray(files) ? files : [];
  if (!list.length) return header ? `${header}\n\n(empty diff)` : '(empty diff)';
  const totalAdd = list.reduce((s, f) => s + f.additions, 0);
  const totalDel = list.reduce((s, f) => s + f.deletions, 0);
  const summary = [
    header,
    `Changed files (${list.length}, +${totalAdd} -${totalDel}):`,
    ...list.slice(0, 60).map((f) => `  ${f.path} (${f.status}, +${f.additions} -${f.deletions})`),
    list.length > 60 ? `  … (+${list.length - 60} more files)` : '',
  ].filter(Boolean).join('\n');

  let picked = list;
  if (file) {
    const want = String(file).toLowerCase();
    picked = picked.filter((f) => f.path.toLowerCase().includes(want));
    if (!picked.length) return `${summary}\n\n(no changed file matched "${file}")`;
  }
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) {
    picked = picked.filter((f) => {
      const hay = `${f.path}\n${f.patch}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
    if (!picked.length) return `${summary}\n\n(no diff hunks matched "${query}")`;
  }
  const fullPatch = picked.map((f) => f.patch).join('\n\n');
  const start = Math.max(0, Math.floor(+offset || 0));
  const budget = Math.max(400, maxChars - summary.length - 4);
  const slice = fullPatch.slice(start, start + budget);
  const more = fullPatch.length - (start + slice.length);
  const tail = more > 0 ? `\n… (${more} more diff chars; pass offset:${start + slice.length} or file:"...")` : '';
  return `${summary}\n\n${slice}${tail}`;
}

export function buildSearchUrl({ query = '', repo = '', type = 'issues', state = '', label = '', author = '', origin = 'https://github.com' } = {}) {
  const kind = String(type || 'issues').toLowerCase();
  const cleanRepo = String(repo || '').trim().replace(/^\/+|\/+$/g, '');
  const parts = [];
  if (kind === 'issues' || kind === 'prs') {
    if (cleanRepo) {
      if (state && state !== 'all') parts.push(`is:${state}`);
      else if (!/\bis:(?:open|closed|merged)\b/i.test(query)) parts.push('is:open');
      if (label) parts.push(`label:${/\s/.test(label) ? `"${label}"` : label}`);
      if (author) parts.push(`author:${author}`);
      if (query.trim()) parts.push(query.trim());
      const path = kind === 'prs' ? 'pulls' : 'issues';
      return `${origin}/${cleanRepo}/${path}?q=${encodeURIComponent(parts.join(' '))}`;
    }
    parts.push(kind === 'prs' ? 'is:pr' : 'is:issue');
    if (state && state !== 'all') parts.push(`is:${state}`);
    if (label) parts.push(`label:${/\s/.test(label) ? `"${label}"` : label}`);
    if (author) parts.push(`author:${author}`);
    if (query.trim()) parts.push(query.trim());
    return `${origin}/search?q=${encodeURIComponent(parts.join(' '))}&type=${kind === 'prs' ? 'pullrequests' : 'issues'}`;
  }
  if (cleanRepo) parts.push(`repo:${cleanRepo}`);
  if (author) parts.push(`author:${author}`);
  if (query.trim()) parts.push(query.trim());
  const ghType = { code: 'code', repos: 'repositories', commits: 'commits' }[kind] || 'repositories';
  return `${origin}/search?q=${encodeURIComponent(parts.join(' '))}&type=${ghType}`;
}

const clip = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

export function formatGitHubPage(data, { query = '', offset = 0, maxChars = 14000 } = {}) {
  if (!data) return '(could not read GitHub page)';
  const lines = [];
  if (data.kind === 'issue' || data.kind === 'pr') {
    const tag = data.kind === 'pr' ? 'PR' : 'Issue';
    lines.push(`${tag} #${data.number}: ${data.title || '(untitled)'}`);
    const meta = [
      data.state ? `State: ${data.state}` : '',
      data.author ? `Author: ${data.author}` : '',
      data.baseBranch && data.headBranch ? `Branches: ${data.headBranch} → ${data.baseBranch}` : '',
      data.labels?.length ? `Labels: ${data.labels.join(', ')}` : '',
      data.assignees?.length ? `Assignees: ${data.assignees.join(', ')}` : '',
      data.reviewers?.length ? `Reviewers: ${data.reviewers.join(', ')}` : '',
    ].filter(Boolean);
    if (meta.length) lines.push(meta.join(' | '));
    if (data.checks?.length) {
      lines.push(`Checks (${data.checks.length}): ${data.checks.slice(0, 12).map((c) => `${c.name}: ${c.status}`).join('; ')}`);
    }
    lines.push('');
    if (data.body) {
      lines.push('--- Description ---');
      lines.push(data.body);
      lines.push('');
    }
    const comments = data.comments || [];
    if (comments.length) {
      lines.push(`--- Comments (${comments.length}) ---`);
      comments.forEach((c, i) => {
        lines.push(`[${i + 1}] ${c.author || 'unknown'}${c.time ? ` (${c.time})` : ''}${c.file ? ` on ${c.file}` : ''}:`);
        lines.push(c.body || '(empty)');
        lines.push('');
      });
    } else {
      lines.push('(no comments)');
    }
  } else if (data.kind === 'issues' || data.kind === 'pulls' || data.kind === 'search') {
    const heading = data.heading || `${data.kind} (${(data.items || []).length} shown)`;
    lines.push(heading);
    lines.push('');
    (data.items || []).forEach((it, i) => {
      const meta = [it.state, it.author ? `by ${it.author}` : '', it.labels?.length ? `[${it.labels.join(', ')}]` : '', it.meta].filter(Boolean).join(' · ');
      lines.push(`${i + 1}. ${it.number ? `#${it.number} ` : ''}${it.title}${meta ? ` — ${meta}` : ''}${it.href ? ` (${it.href})` : ''}`);
    });
    if (!(data.items || []).length) lines.push('(no matching items)');
  } else if (data.kind === 'blob') {
    lines.push(`File: ${data.path || ''}${data.lineCount ? ` (${data.lineCount} lines)` : ''}`);
    lines.push('');
    lines.push(data.content || '(empty file)');
  } else if (data.kind === 'tree' || data.kind === 'repo') {
    lines.push(`Repo: ${data.repo || ''}${data.branch ? ` @ ${data.branch}` : ''}${data.path ? ` / ${data.path}` : ''}`);
    if (data.description) lines.push(data.description);
    lines.push('');
    if (data.entries?.length) {
      lines.push('Files:');
      for (const e of data.entries) {
        lines.push(`  ${e.type === 'dir' ? '[dir] ' : ''}${e.name}${e.message ? ` — ${clip(e.message, 80)}` : ''}`);
      }
      lines.push('');
    }
    if (data.readme) {
      lines.push('--- README ---');
      lines.push(data.readme);
    }
  } else {
    lines.push(data.title || 'GitHub');
    lines.push('');
    lines.push(data.text || '');
  }

  let full = lines.join('\n').trimEnd();
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) {
    const matched = full.split('\n').filter((l) => terms.every((t) => l.toLowerCase().includes(t)));
    if (!matched.length) return `(no lines matched "${query}")`;
    full = matched.join('\n');
  }
  const start = Math.max(0, Math.floor(+offset || 0));
  const slice = full.slice(start, start + maxChars);
  const more = full.length - (start + slice.length);
  return more > 0 ? `${slice}\n… (${more} more chars; pass offset:${start + slice.length} or query)` : slice;
}

// ── Page-side DOM helpers (run inside the GitHub tab via api.page) ──

function pageGitHubRead(parsed) {
  const txt = (el) => (el?.innerText || el?.textContent || '').replace(/\r\n?/g, '\n').trim();
  const one = (sel, root = document) => root.querySelector(sel);
  const all = (sel, root = document) => [...root.querySelectorAll(sel)];
  const kind = parsed.kind;

  if (kind === 'issue' || kind === 'pr') {
    const title = txt(one('.js-issue-title, [data-testid="issue-title"], h1.gh-header-title bdi, h1 bdi'));
    const state = txt(one('.gh-header-meta .State, [data-testid="header-state"], .State'));
    const author = txt(one('.gh-header-meta .author, [data-testid="issue-author"]'));
    const headBranch = txt(one('.head-ref'));
    const baseBranch = txt(one('.base-ref'));
    const labels = [...new Set(all('.js-issue-labels .IssueLabel, [data-testid="issue-labels"] a, a[data-testid="issue-label"]').map(txt).filter(Boolean))];
    const assignees = [...new Set(all('.js-issue-assignees .assignee, [data-testid="issue-assignees"] a').map(txt).filter(Boolean))];
    const reviewers = [...new Set(all('.discussion-sidebar-item [data-testid="reviewers-section"] a, .js-issue-sidebar-form .css-truncate-target').map(txt).filter(Boolean))].slice(0, 10);

    const bodyEl = one('[data-testid="issue-body-viewer"], .js-comment-container .comment-body, .comment-body');
    const body = txt(bodyEl);
    const commentNodes = all('.timeline-comment, [data-testid="issue-comment"], .review-comment');
    const comments = [];
    const seen = new Set();
    for (const n of commentNodes) {
      const b = one('.comment-body, [data-testid="markdown-body"]', n);
      if (!b || b === bodyEl || seen.has(b)) continue;
      seen.add(b);
      const who = txt(one('.author, [data-testid="comment-author"], a[data-hovercard-type="user"]', n));
      const time = one('relative-time', n)?.getAttribute('datetime') || txt(one('relative-time', n));
      const file = txt(one('.file-info a, summary .Link--primary', n.closest('.review-thread-component, .file') || n));
      comments.push({ author: who, time, file, body: txt(b) });
    }
    const checks = all('.merge-status-item').map((el) => ({
      name: txt(one('strong, .text-emphasized', el)) || txt(el).split('\n')[0],
      status: el.querySelector('.octicon-check, .color-fg-success') ? 'pass'
        : el.querySelector('.octicon-x, .color-fg-danger') ? 'fail'
          : el.querySelector('.octicon-dot-fill, .color-fg-attention') ? 'pending' : 'info',
    })).filter((c) => c.name);
    return { kind, number: parsed.number, title, state, author, headBranch, baseBranch, labels, assignees, reviewers, body, comments, checks };
  }

  if (kind === 'issues' || kind === 'pulls' || kind === 'search') {
    const items = [];
    const links = all('[data-testid="issue-pr-title-link"], .js-issue-row a.js-navigation-open, [data-testid="results-list"] h3 a, .search-title a');
    for (const a of links) {
      const row = a.closest('.js-issue-row, [role="listitem"], li, .search-match') || a.parentElement;
      const href = a.getAttribute('href') || '';
      const numM = /\/(?:issues|pull)\/(\d+)/.exec(href);
      const labels = row ? all('.IssueLabel, [data-testid="issue-label"]', row).map(txt).filter(Boolean) : [];
      const author = row ? txt(one('.opened-by a, [data-testid="issue-author"]', row)) : '';
      const state = row?.querySelector('.octicon-issue-opened, .octicon-git-pull-request') ? 'open'
        : row?.querySelector('.octicon-git-merge') ? 'merged'
          : row?.querySelector('.octicon-issue-closed, .octicon-git-pull-request-closed') ? 'closed' : '';
      items.push({ number: numM ? +numM[1] : null, title: txt(a), href, author, labels, state });
      if (items.length >= 60) break;
    }
    return { kind, heading: document.title, items };
  }

  if (kind === 'blob') {
    const ta = one('#read-only-cursor-text-area');
    let content = ta ? ta.value : '';
    if (!content) {
      const codeLines = all('.react-code-line-contents, table.highlight td.blob-code');
      content = codeLines.map((l, i) => `${i + 1}: ${l.textContent || ''}`).join('\n');
    } else {
      content = content.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');
    }
    const lineCount = content ? content.split('\n').length : 0;
    return { kind, path: parsed.path, content, lineCount };
  }

  if (kind === 'tree' || kind === 'repo') {
    const branch = parsed.ref || txt(one('[data-testid="anchor-button"] span, #branch-select-menu span.css-truncate-target'));
    const description = txt(one('.f4.my-3, [data-testid="about-description"]'));
    const entries = [];
    for (const row of all('.react-directory-row, .js-navigation-item')) {
      const link = one('.react-directory-truncate a, .js-navigation-open', row);
      if (!link) continue;
      const name = txt(link);
      if (!name || name === '..') continue;
      const isDir = !!one('.icon-directory, .octicon-file-directory-fill, svg[aria-label="Directory"]', row);
      const message = txt(one('.react-directory-commit-message, .text-truncate a[data-pjax="true"]', row));
      entries.push({ name, type: isDir ? 'dir' : 'file', message });
      if (entries.length >= 120) break;
    }
    const readme = txt(one('article.markdown-body, #readme article'));
    return { kind, repo: `${parsed.owner}/${parsed.repo}`, branch, path: parsed.path || '', description, entries, readme };
  }

  return { kind, title: document.title, text: txt(one('main') || document.body).slice(0, 15000) };
}

// GitHub sends a .diff on to patch-diff.githubusercontent.com, which a page may
// not read: the panel fetches it, with the page as the way back in.
async function fetchDiff(api, id, path, origin) {
  try {
    const res = await fetch(`${origin}${path}`, { credentials: 'include' });
    if (res.ok) return { ok: true, status: res.status, text: await res.text() };
  } catch {}
  return api.page(id, pageGitHubFetch, [path]);
}
async function pageGitHubFetch(path) {
  const res = await fetch(`${location.origin}${path}`, { credentials: 'include' });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

// reveal: the control about to be pressed, brought into view first (a tall comment box pushes the buttons off).
function pageCommentControls(reveal = 'box') {
  const box = document.querySelector('textarea#new_comment_field, textarea[name="comment[body]"], textarea[placeholder*="Add your comment" i], textarea[placeholder*="Leave a comment" i]');
  if (!box) return null;
  const form = box.closest('form') || box.closest('[data-testid="comment-composer"]') || document;
  const btns = [...form.querySelectorAll('button, [role=button]')];
  const RE = { submit: /^comment$/i, close: /^close (?:issue|pull request|with comment)/i, reopen: /^reopen (?:issue|pull request|with comment)/i };
  const byName = (re) => btns.find((x) => re.test((x.getAttribute('aria-label') || x.textContent || '').replace(/\s+/g, ' ').trim()));
  const aim = (RE[reveal] && byName(RE[reveal])) || box;
  aim.scrollIntoView({ block: aim === box && box.getBoundingClientRect().height > innerHeight * 0.8 ? 'start' : 'center', inline: 'nearest', behavior: 'instant' });
  const r = box.getBoundingClientRect();
  const findBtn = (re) => {
    const b = byName(re);
    if (!b) return null;
    const br = b.getBoundingClientRect();
    return br.width > 2 ? { x: Math.round(br.left + br.width / 2), y: Math.round(br.top + br.height / 2), label: (b.textContent || '').trim(), disabled: !!b.disabled } : null;
  };
  return {
    box: { x: Math.round(r.left + Math.min(r.width / 2, 120)), y: Math.round(r.top + Math.min(r.height / 2, 40)), value: box.value || '' },
    submit: findBtn(RE.submit),
    close: findBtn(RE.close),
    reopen: findBtn(RE.reopen),
  };
}

// The template chooser some repositories put in front of the form: the link to a
// blank issue, if they allow one, and the templates' names.
function pageIssueChooser() {
  const txt = (e) => (e.textContent || '').replace(/\s+/g, ' ').trim();
  const links = [...document.querySelectorAll('a[href*="/issues/new"]')];
  const blank = links.find((l) => /blank issue/i.test(txt(l)) || /[?&]template=BLANK_ISSUE\b/i.test(l.href));
  const names = links.filter((l) => l !== blank && /[?&]template=/.test(l.href)).map((l) => ({ name: txt(l).slice(0, 60), url: l.href })).filter((t) => t.name);
  return { blank: blank?.href || '', templates: names.slice(0, 12) };
}

function pageNewIssueControls(reveal = 'title') {
  const title = document.querySelector('input#issue_title, input[name="issue[title]"], input[placeholder*="Title" i]');
  const body = document.querySelector('textarea#issue_body, textarea[name="issue[body]"], textarea[placeholder*="Type your description" i], textarea[placeholder*="Leave a comment" i]');
  if (!title) return null;
  const btns = [...document.querySelectorAll('button[type="submit"], button[data-testid="create-issue-button"], button')];
  const sub = btns.find((b) => /^(?:create|submit new issue)$/i.test((b.textContent || '').replace(/\s+/g, ' ').trim()));
  const aim = { title, body, submit: sub }[reveal] || title;
  aim.scrollIntoView({ block: aim.getBoundingClientRect().height > innerHeight * 0.8 ? 'start' : 'center', inline: 'nearest', behavior: 'instant' });
  const tr = title.getBoundingClientRect();
  const br = body ? body.getBoundingClientRect() : null;
  const sr = sub ? sub.getBoundingClientRect() : null;
  return {
    title: { x: Math.round(tr.left + Math.min(tr.width / 2, 120)), y: Math.round(tr.top + tr.height / 2) },
    body: br && br.width > 2 ? { x: Math.round(br.left + Math.min(br.width / 2, 120)), y: Math.round(br.top + Math.min(br.height / 2, 40)) } : null,
    submit: sr && sr.width > 2 ? { x: Math.round(sr.left + sr.width / 2), y: Math.round(sr.top + sr.height / 2), disabled: !!sub.disabled } : null,
  };
}

// Why a pull request can't be merged now, in the page's own words.
function pageMergeBox() {
  const box = [...document.querySelectorAll('[data-testid*="mergebox" i], .merge-pr, #partial-pull-merging, [class*="MergeBox"]')].find((el) => el.getBoundingClientRect().height > 1);
  return (box?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 400);
}

// ── Pack orchestration ──

const REVIEWS = { approve: ['^approve', 'Approved'], request_changes: ['^request changes', 'Requested changes on'], review_comment: ['^comment', 'Left a review on'] };
const MERGES = { merge: ['^merge pull request$', '^create a merge commit'], squash: ['^squash and merge$', '^squash and merge'], rebase: ['^rebase and merge$', '^rebase and merge'] };

async function review(api, id, a, { parsed, origin }) {
  const [radio, done] = REVIEWS[a.action], body = String(a.body ?? '').trim();
  if (a.action !== 'approve' && !body) throw new Error(`github_pr action:"${a.action}" needs body, what the review says.`);
  const open = { name: '^(?:review changes|submit review)\\b' };
  let btn = parsed.tab === 'files' ? await control(api, id, open, 500) : null;
  if (!btn) {
    await api.exec('navigate', { url: `${origin}/${parsed.owner}/${parsed.repo}/pull/${parsed.number}/files`, tab_id: id });
    btn = await control(api, id, open, 5000);
  }
  if (!btn) throw new Error('Could not find the "Review changes" button (are you signed in, with this pull request open?). Nothing was submitted.');
  await api.click(id, btn.x, btn.y);
  const pick = await control(api, id, { name: radio, roles: ['radio'], form: true });
  if (!pick || pick.disabled) {
    await api.keys(id, 'Escape');
    throw new Error(`GitHub does not offer "${a.action.replace(/_/g, ' ')}" here${pick ? ' (nobody can approve or request changes on their own pull request)' : ''}. Nothing was submitted.`);
  }
  if (body) {
    const box = await control(api, id, { roles: ['textbox'], form: true });
    if (!box) throw new Error('Could not find the review\'s text box. Nothing was submitted.');
    await api.click(id, box.x, box.y);
    await api.keys(id, `${api.MAC ? 'Meta' : 'Control'}+a`);
    await api.insertText(id, body);
  }
  const choice = await control(api, id, { name: radio, roles: ['radio'], form: true });
  if (choice && !choice.on) await api.click(id, choice.x, choice.y);
  await api.sleep(150);
  const chosen = await control(api, id, { name: radio, roles: ['radio'], form: true }, 500);
  if (!chosen?.on) throw new Error(`Could not choose "${a.action.replace(/_/g, ' ')}" in the review form. Nothing was submitted.`);
  const send = await control(api, id, { name: '^submit review', form: true });
  if (!send || send.disabled) throw new Error('The "Submit review" button is not enabled. Nothing was submitted.');
  await api.click(id, send.x, send.y);
  // The form closes once GitHub has taken the review.
  for (let i = 0; i < 16; i++) {
    await api.sleep(300);
    if (!(await api.page(id, pageFind, [{ name: '^submit review', form: true }]))?.length) {
      return { text: `${done} PR #${parsed.number} in ${parsed.owner}/${parsed.repo}${body ? ', with a comment' : ''}. The review form closed, so GitHub took it.`, label: `${done} #${parsed.number}` };
    }
  }
  throw new Error('Pressed "Submit review", but the form is still open, so it was most likely not sent. Look at the page for what GitHub says.');
}

async function merge(api, id, a, { parsed, origin, pr }) {
  if (parsed.tab !== 'conversation') await api.exec('navigate', { url: `${origin}/${parsed.owner}/${parsed.repo}/pull/${parsed.number}`, tab_id: id });
  const here = { ...parsed, tab: 'conversation' };
  const state = (await api.page(id, pageGitHubRead, [here]))?.state || '';
  if (/merged|closed/i.test(state)) throw new Error(`PR #${parsed.number} is already ${state.toLowerCase()}. Nothing was changed.`);
  const why = async (what) => new Error(`${what} Nothing was merged.${await api.page(id, pageMergeBox).then((t) => (t ? ` GitHub says: ${t}` : ''), () => '')}`);
  const any = { name: Object.values(MERGES).map(([n]) => n).join('|') };
  let btn = await control(api, id, any, 5000);
  if (!btn) throw await why('There is no merge button on this pull request.');
  const method = a.method || Object.keys(MERGES).find((k) => new RegExp(MERGES[k][0], 'i').test(btn.name));
  if (!new RegExp(MERGES[method][0], 'i').test(btn.name)) {
    const more = await control(api, id, { name: '(?:select|other|choose) merge (?:method|options?)|merge options' });
    if (more) await api.click(id, more.x, more.y);
    const item = more && await control(api, id, { name: MERGES[method][1], roles: ['menuitemradio', 'menuitem', 'option', 'radio', 'button'], scope: '[role=menu], [role=listbox], .select-menu-modal, .SelectMenu, [role=dialog]' });
    if (!item || item.disabled) { await api.keys(id, 'Escape'); throw await why(`This repository does not offer "${method}" here (it shows "${btn.name}").`); }
    await api.click(id, item.x, item.y);
    await api.sleep(250);
    btn = await control(api, id, { name: MERGES[method][0] });
  }
  if (!btn || btn.disabled) throw await why('The merge button is not enabled.');
  await api.click(id, btn.x, btn.y);
  const sure = await control(api, id, { name: '^confirm (?:merge|squash and merge|rebase and merge)$' }, 4000);
  if (!sure || sure.disabled) throw await why('Pressed the merge button, but GitHub did not ask to confirm.');
  await api.click(id, sure.x, sure.y);
  for (let i = 0; i < 24; i++) {
    await api.sleep(500);
    if (/merged/i.test((await api.page(id, pageGitHubRead, [here]))?.state || '')) return { text: `Merged ${pr} (${method}). The page shows it as merged.`, label: `Merged #${parsed.number}` };
  }
  throw new Error(`Confirmed the merge of ${pr}, but the page does not show it as merged yet. Read it again before trying anything else.`);
}

// Adds or removes labels through the sidebar's own picker, then reads the sidebar back.
async function setLabels(api, id, a, parsed) {
  const add = a.action === 'add_labels', want = [...new Set((Array.isArray(a.labels) ? a.labels : String(a.labels || '').split(',')).map((s) => String(s).trim()).filter(Boolean))];
  if (!want.length) throw new Error(`github_issue action:"${a.action}" needs labels, e.g. ["bug"].`);
  const has = async () => ((await api.page(id, pageGitHubRead, [parsed]))?.labels || []).map((l) => l.toLowerCase());
  const before = await has(), left = want.filter((l) => before.includes(l.toLowerCase()) !== add);
  const on = `${parsed.owner}/${parsed.repo}#${parsed.number}`;
  if (!left.length) return { text: `${on} already ${add ? 'has' : 'is without'} ${want.join(', ')}.`, label: 'Labels already set' };
  const gear = await control(api, id, { name: '^(?:edit |select |apply )?labels\\b' });
  if (!gear) throw new Error('Could not find the Labels control in the sidebar (it needs triage or write access). Nothing was changed.');
  await api.click(id, gear.x, gear.y);
  const missing = [];
  for (const l of left) {
    const box = await control(api, id, { name: 'label|filter', roles: ['textbox', 'combobox', 'searchbox'], scope: '[role=dialog], .select-menu-modal, .SelectMenu-modal, details[open]' });
    if (!box) throw new Error('The label picker did not open. Nothing was changed.');
    await api.click(id, box.x, box.y);
    await api.keys(id, `${api.MAC ? 'Meta' : 'Control'}+a`);
    await api.insertText(id, l);
    await api.sleep(500);
    // A row reads "bug Something isn't working": its name, then its description.
    const rows = await api.page(id, pageFind, [{ name: `^${escapeRe(l)}(?:\\s|$)`, roles: ['option', 'menuitemcheckbox', 'checkbox'], scope: '[role=listbox], [role=menu], .select-menu-modal, .SelectMenu-modal', limit: 20 }]) || [];
    // "bug" must not take "bug bash".
    const row = rows.find((r) => [r.head, r.name].some((n) => n.toLowerCase() === l.toLowerCase()));
    if (!row) { missing.push(l); continue; }
    if (row.on !== add) { await api.click(id, row.x, row.y); await api.sleep(150); }
  }
  // Closing the picker saves the choice.
  await api.keys(id, 'Escape');
  let now = [], wrong = [];
  for (let i = 0; i < 8; i++) {
    await api.sleep(400);
    now = await has();
    wrong = left.filter((l) => !missing.includes(l) && now.includes(l.toLowerCase()) !== add);
    if (!wrong.length) break;
  }
  const set = left.filter((l) => !missing.includes(l) && !wrong.includes(l));
  const text = [
    set.length ? `${add ? 'Added' : 'Removed'} ${set.join(', ')} on ${on}. Read back: ${now.join(', ') || 'no labels'}.` : `No label changed on ${on}.`,
    missing.length ? `This repository has no label ${missing.map((m) => `"${m}"`).join(', ')}.` : '',
    wrong.length ? `WARNING: ${wrong.join(', ')} did not read back as ${add ? 'added' : 'removed'}.` : '',
  ].filter(Boolean).join(' ');
  if (!set.length) throw new Error(text);
  return { text, label: `${add ? 'Labelled' : 'Unlabelled'} #${parsed.number}` };
}

async function run(name, a, api) {
  const id = await api.resolveTab(a);
  const tab = await chrome.tabs.get(id);
  const parsed = parseGitHubUrl(tab.url), origin = originOf(tab.url);
  const mod = api.MAC ? 'Meta' : 'Control';

  switch (name) {
    case 'github_read': {
      if (!isGitHub(tab.url)) throw new Error('This tab is not on GitHub.');
      const maxChars = Math.max(500, Math.min(40000, Math.floor(+a.max_chars || 14000)));
      const offset = Math.max(0, Math.floor(+a.offset || 0));
      const inc = String(a.include || 'auto').toLowerCase();
      const wantDiff = inc === 'diff' || inc === 'files'
        || (inc === 'auto' && ((parsed.kind === 'pr' && parsed.tab === 'files') || parsed.kind === 'commit'))
        || !!a.file;

      if (wantDiff && (parsed.kind === 'pr' || parsed.kind === 'commit')) {
        const diffPath = parsed.kind === 'pr'
          ? `/${parsed.owner}/${parsed.repo}/pull/${parsed.number}.diff`
          : `/${parsed.owner}/${parsed.repo}/commit/${parsed.sha}.diff`;
        const res = await fetchDiff(api, id, diffPath, origin);
        if (!res?.ok) throw new Error(`Could not fetch diff from ${diffPath} (HTTP ${res?.status || '?'}).`);
        const files = parseDiffFiles(res.text);
        const header = parsed.kind === 'pr'
          ? `PR #${parsed.number} diff (${parsed.owner}/${parsed.repo})`
          : `Commit ${parsed.sha.slice(0, 10)} diff (${parsed.owner}/${parsed.repo})`;
        const text = formatDiff(files, { file: a.file || '', query: a.query || '', offset, maxChars, header });
        return { text, label: `Read ${parsed.kind === 'pr' ? `PR #${parsed.number}` : 'commit'} diff (${files.length} files)` };
      }

      const data = await api.page(id, pageGitHubRead, [parsed]);
      const text = formatGitHubPage(data, { query: a.query || '', offset, maxChars });
      const lbl = parsed.kind === 'pr' ? `Read PR #${parsed.number}`
        : parsed.kind === 'issue' ? `Read issue #${parsed.number}`
          : parsed.kind === 'blob' ? `Read ${api.clip(parsed.path, 30)}`
            : `Read GitHub ${parsed.kind}`;
      return { text, label: lbl };
    }

    case 'github_search': {
      const repo = a.repo || (parsed.owner && parsed.repo ? `${parsed.owner}/${parsed.repo}` : '');
      const url = buildSearchUrl({
        query: a.query || '',
        repo,
        type: a.type || 'issues',
        state: a.state || '',
        label: a.label || '',
        author: a.author || '',
        origin,
      });
      await api.exec('navigate', { url, tab_id: id });
      await api.sleep(300);
      const nowTab = await chrome.tabs.get(id);
      const nowParsed = parseGitHubUrl(nowTab.url);
      const data = await api.page(id, pageGitHubRead, [nowParsed]);
      const text = `Search URL: ${nowTab.url}\n\n` + formatGitHubPage(data, { maxChars: 12000 });
      return { text, label: `Searched GitHub ${a.type || 'issues'}` };
    }

    case 'github_comment': {
      if (parsed.kind !== 'issue' && parsed.kind !== 'pr') {
        throw new Error('github_comment requires an open GitHub issue or pull request page.');
      }
      const body = String(a.body ?? '').trim();
      const stateAction = a.state_action ? String(a.state_action).toLowerCase() : '';
      if (!body && !stateAction) throw new Error('github_comment needs body and/or state_action ("close" or "reopen").');
      if (stateAction && !['close', 'reopen'].includes(stateAction)) throw new Error('state_action must be "close" or "reopen".');

      const desc = `${stateAction ? `${stateAction} ` : 'comment on '}${parsed.owner}/${parsed.repo}#${parsed.number}`;
      if (api.askMode?.() && api.askMode() !== 'off' && api.askUser) {
        await api.askUser(id, `Post on GitHub: ${desc}`, `The user denied posting on GitHub (${desc}), so nothing was posted.`);
      }

      const ctl = await api.page(id, pageCommentControls);
      if (!ctl) throw new Error('Could not find the GitHub comment box on this page (are you signed in and on the Conversation tab?).');
      if (body) {
        await api.click(id, ctl.box.x, ctl.box.y);
        await api.keys(id, `${mod}+a`);
        await api.insertText(id, body);
        await api.sleep(150);
      }
      const refreshed = await api.page(id, pageCommentControls, [stateAction || 'submit']);
      const targetBtn = stateAction === 'close' ? refreshed?.close : stateAction === 'reopen' ? refreshed?.reopen : refreshed?.submit;
      if (!targetBtn || targetBtn.disabled) {
        throw new Error(`Could not find an enabled "${stateAction || 'Comment'}" button. Nothing was submitted.`);
      }
      await api.click(id, targetBtn.x, targetBtn.y);
      await api.sleep(600);
      const after = await api.page(id, pageGitHubRead, [parsed]);
      const snippet = body.slice(0, 60);
      const landed = !snippet || (after?.comments || []).some((c) => c.body?.includes(snippet));
      return {
        text: `${stateAction ? `${stateAction === 'close' ? 'Closed' : 'Reopened'}${body ? ' with comment' : ''}` : 'Posted comment'} on ${parsed.owner}/${parsed.repo}#${parsed.number}.${landed ? ' Verified in thread.' : ' Warning: new comment was not read back yet.'}`,
        label: `Commented on #${parsed.number}`,
      };
    }

    case 'github_issue': {
      const action = String(a.action || '').toLowerCase();
      if (action === 'create') {
        const title = String(a.title || '').trim();
        if (!title) throw new Error('github_issue action:"create" needs title.');
        const repo = a.repo || (parsed.owner && parsed.repo ? `${parsed.owner}/${parsed.repo}` : '');
        if (!repo) throw new Error('github_issue action:"create" needs repo ("owner/repo") or an open repository tab.');
        if (api.askMode?.() && api.askMode() !== 'off' && api.askUser) {
          await api.askUser(id, `Create GitHub issue “${clip(title, 50)}” in ${repo}`, 'The user denied creating the GitHub issue, so nothing was created.');
        }
        if (parsed.kind !== 'new_issue' || `${parsed.owner}/${parsed.repo}`.toLowerCase() !== repo.toLowerCase()) {
          await api.exec('navigate', { url: `${origin}/${repo}/issues/new`, tab_id: id });
          await api.sleep(400);
        }
        let form = await api.page(id, pageNewIssueControls);
        if (!form && /\/issues\/new\/choose\b/.test((await chrome.tabs.get(id)).url || '')) {
          const pick = await api.page(id, pageIssueChooser);
          if (!pick?.blank) {
            throw new Error(`${repo} only takes issues through its templates${pick?.templates?.length ? `: ${pick.templates.map((t) => `“${t.name}” ${t.url}`).join('; ')}` : ''}. Nothing was submitted: navigate to the one that fits, then call github_issue again or fill in its form.`);
          }
          await api.exec('navigate', { url: pick.blank, tab_id: id });
          await api.sleep(400);
          form = await api.page(id, pageNewIssueControls);
        }
        if (!form) throw new Error('Could not find the GitHub new-issue form (are you signed in?).');
        await api.click(id, form.title.x, form.title.y);
        await api.keys(id, `${mod}+a`);
        await api.insertText(id, title);
        if (a.body && form.body) {
          const at = (await api.page(id, pageNewIssueControls, ['body']))?.body || form.body;
          await api.click(id, at.x, at.y);
          await api.keys(id, `${mod}+a`);
          await api.insertText(id, String(a.body));
        }
        await api.sleep(150);
        const ready = await api.page(id, pageNewIssueControls, ['submit']);
        if (!ready?.submit || ready.submit.disabled) throw new Error('Create issue button is not enabled. Nothing was submitted.');
        await api.click(id, ready.submit.x, ready.submit.y);
        await api.sleep(700);
        const nowTab = await chrome.tabs.get(id);
        const created = parseGitHubUrl(nowTab.url);
        return {
          text: created.kind === 'issue'
            ? `Created issue #${created.number} "${title}" at ${nowTab.url}.`
            : `Submitted new issue "${title}" (current URL: ${nowTab.url}).`,
          label: created.kind === 'issue' ? `Created #${created.number}` : 'Submitted issue',
        };
      }
      if (action === 'close' || action === 'reopen') {
        return run('github_comment', { state_action: action, body: a.body, tab_id: a.tab_id }, api);
      }
      if (action === 'add_labels' || action === 'remove_labels') {
        if (parsed.kind !== 'issue' && parsed.kind !== 'pr') throw new Error(`github_issue action:"${action}" needs an open issue or pull request page.`);
        if (api.askMode?.() === 'all' && api.askUser) await api.askUser(id, `Change the labels of ${parsed.owner}/${parsed.repo}#${parsed.number}`, 'The user denied changing the labels, so nothing was changed.');
        return setLabels(api, id, { ...a, action }, parsed.kind === 'pr' ? { ...parsed, tab: 'conversation' } : parsed);
      }
      throw new Error('github_issue action must be "create", "close", "reopen", "add_labels", or "remove_labels".');
    }

    case 'github_pr': {
      const action = String(a.action || '').toLowerCase();
      if (parsed.kind !== 'pr') throw new Error('github_pr needs an open GitHub pull request page.');
      if (action !== 'merge' && !REVIEWS[action]) throw new Error('github_pr action must be "approve", "request_changes", "review_comment", or "merge".');
      if (a.method && !MERGES[a.method]) throw new Error('method must be "merge", "squash", or "rebase".');
      const pr = `${parsed.owner}/${parsed.repo}#${parsed.number}`;
      if (api.askMode?.() && api.askMode() !== 'off' && api.askUser) {
        await api.askUser(id, `${action === 'merge' ? `Merge${a.method ? ` (${a.method})` : ''}` : action === 'approve' ? 'Approve' : 'Review'} pull request ${pr}`, `The user denied this on ${pr}, so nothing was changed.`);
      }
      return (action === 'merge' ? merge : review)(api, id, { ...a, action }, { parsed, origin, pr });
    }

    default:
      throw new Error(`Unknown GitHub tool ${name}`);
  }
}

const fn = (name, description, properties, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

const tabProp = { tab_id: { type: 'integer', description: 'Optional tab id; defaults to current tab' } };

export default {
  id: 'github',
  title: 'GitHub',
  match: isGitHub,
  prompt: `GitHub tools are loaded:
- Read issues, PRs, code files, directories and lists cleanly with github_read (strips chrome; on a PR pass include:"diff" or file:"path" to fetch the full unified diff directly without scrolling).
- Jump straight to filtered issues, PRs, code, repos or commits with github_search(query:"...", type:"prs").
- Post comments or close/reopen an issue or PR with github_comment(body:"..."), create an issue with github_issue(action:"create", body:"...", title:"..."), or change labels with github_issue(action:"add_labels", labels:["bug"]).
- Review or merge the open pull request with github_pr(action:"approve") or github_pr(action:"merge", method:"squash"), only when the user asked for that.`,
  icon(name) {
    switch (name) {
      case 'github_read': return 'file-code';
      case 'github_search': return 'search';
      case 'github_comment': return 'message-square-text';
      case 'github_issue': return 'circle-dot';
      case 'github_pr': return 'circle-check';
      default: return 'code';
    }
  },
  preLabel(name, a = {}) {
    switch (name) {
      case 'github_read': return a.include === 'diff' || a.file ? 'Reading GitHub diff' : 'Reading GitHub page';
      case 'github_search': return `Searching GitHub ${a.type || 'issues'}`;
      case 'github_comment': return a.state_action ? `${a.state_action === 'close' ? 'Closing' : 'Reopening'} on GitHub` : 'Commenting on GitHub';
      case 'github_issue': return a.action === 'create' ? 'Creating GitHub issue' : 'Updating GitHub issue';
      case 'github_pr': return a.action === 'merge' ? 'Merging pull request' : a.action === 'approve' ? 'Approving pull request' : 'Reviewing pull request';
      default: return name;
    }
  },
  tools: [
    fn('github_read', 'Read the current GitHub issue, pull request (metadata, description, comments, CI checks, or unified diff), file, directory tree, or list cleanly.', {
      file: { type: 'string', description: 'Filter a PR or commit diff to files whose path contains this text' },
      include: { type: 'string', enum: ['auto', 'conversation', 'diff', 'files'], description: 'On a PR: "conversation" for body/comments/checks, "diff" for the unified patch (default auto)' },
      max_chars: { type: 'integer', description: 'Character cap (default 14000, max 40000)' },
      offset: { type: 'integer', minimum: 0, description: 'Start reading at this character offset' },
      query: { type: 'string', description: 'Optional space-separated terms to filter output lines or diff files' },
      ...tabProp,
    }),
    fn('github_search', 'Navigate straight to a filtered GitHub search or repo issues/PRs listing and return the structured results.', {
      author: { type: 'string', description: 'Filter by GitHub username' },
      label: { type: 'string', description: 'Filter issues/PRs by label' },
      query: { type: 'string', description: 'Search terms or qualifiers' },
      repo: { type: 'string', description: 'Optional "owner/repo" (defaults to the current repo when open)' },
      state: { type: 'string', enum: ['open', 'closed', 'merged', 'all'], description: 'Filter issues/PRs by state' },
      ...tabProp,
      type: { type: 'string', enum: ['issues', 'prs', 'code', 'repos', 'commits'], description: 'What to search (default issues)' },
    }),
    fn('github_comment', 'Post a markdown comment on the open GitHub issue or pull request, and optionally close or reopen it, with thread readback.', {
      body: { type: 'string', description: 'Markdown comment text' },
      state_action: { type: 'string', enum: ['close', 'reopen'], description: 'Optionally close or reopen the issue/PR' },
      ...tabProp,
    }),
    fn('github_issue', 'Create a new GitHub issue, close/reopen the current one, or add/remove labels on the open issue or pull request.', {
      action: { type: 'string', enum: ['create', 'close', 'reopen', 'add_labels', 'remove_labels'], description: 'Issue action to perform' },
      body: { type: 'string', description: 'Markdown issue body (or closing comment)' },
      labels: { type: 'array', items: { type: 'string' }, description: 'Label names for add_labels or remove_labels' },
      repo: { type: 'string', description: 'Optional "owner/repo" for create (defaults to current repo)' },
      ...tabProp,
      title: { type: 'string', description: 'Issue title for action:"create"' },
    }, ['action']),
    fn('github_pr', 'Submit a review on the open GitHub pull request (approve, request changes, or comment) or merge it, and check that GitHub took it.', {
      action: { type: 'string', enum: ['approve', 'request_changes', 'review_comment', 'merge'], description: 'What to do' },
      body: { type: 'string', description: 'Markdown review text (needed except for approve and merge)' },
      method: { type: 'string', enum: ['merge', 'squash', 'rebase'], description: 'For merge: how (default: what the page offers first)' },
      ...tabProp,
    }, ['action']),
  ],
  exec: run,
};
