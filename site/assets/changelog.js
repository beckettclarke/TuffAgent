// The changelog page: renders the repository's CHANGELOG.md.
// The page ships a snapshot (written by scripts/site-changelog.mjs from the local file) and, in the browser,
// swaps in the current file from GitHub, so the page stays current without republishing the site.
// Handles the subset CHANGELOG.md uses: ## version (date), ### headings, paragraphs, - lists (nested by two
// spaces), **bold**, `code` and [links](url).

export const SOURCE = 'https://raw.githubusercontent.com/beckettclarke/TuffAgent/main/CHANGELOG.md';
const REPO = 'https://github.com/beckettclarke/TuffAgent/blob/main/';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(text) {
  const codes = [];
  let s = text.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(esc(c)) - 1}\u0000`);
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
    const href = /^(https?:|mailto:)/.test(url) ? url : /^#/.test(url) ? url : REPO + url.replace(/^\.?\//, '');
    return `<a href="${href.replace(/"/g, '%22')}">${label}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}

// One release's body: headings, paragraphs and lists nested by indentation.
function body(lines) {
  let out = '';
  const stack = []; // indent of each open <ul>
  let para = [];
  const flushPara = () => { if (para.length) { out += `<p>${inline(para.join(' '))}</p>`; para = []; } };
  const closeTo = (depth) => { while (stack.length > depth) { out += '</li></ul>'; stack.pop(); } };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    const item = line.match(/^(\s*)[-*] (.*)$/);
    if (item) {
      flushPara();
      const indent = item[1].length;
      if (!stack.length || indent > stack[stack.length - 1]) { out += '<ul><li>'; stack.push(indent); }
      else {
        while (stack.length > 1 && indent < stack[stack.length - 1]) { out += '</li></ul>'; stack.pop(); }
        out += '</li><li>';
      }
      out += inline(item[2]);
      continue;
    }
    if (!line.trim()) { flushPara(); continue; }
    if (stack.length && /^\s+\S/.test(line)) { out += ' ' + inline(line.trim()); continue; } // a wrapped list line
    closeTo(0);
    const h = line.match(/^###\s+(.*)$/);
    if (h) { flushPara(); out += `<h3>${inline(h[1])}</h3>`; continue; }
    para.push(line.trim());
  }
  flushPara();
  closeTo(0);
  return out;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; };

// Every "## 1.2.3 (yyyy-mm-dd)" entry, newest first, as <article class="release">.
export function render(md) {
  const parts = md.split(/^## /m).slice(1);
  let html = '';
  let first = true;
  for (const part of parts) {
    const [head, ...rest] = part.split('\n');
    const m = head.match(/^(\d+\.\d+\.\d+)\s*\((\d{4}-\d{2}-\d{2})\)/);
    if (!m) continue; // "1.8.1 and earlier" and the like: the page lists those releases itself
    const [, version, date] = m;
    html += `<article class="release" id="v${version}">`
      + `<div><div class="v">${version}${first ? '<span class="tag">Latest</span>' : ''}</div><time datetime="${date}">${longDate(date)}</time></div>`
      + `<div>${body(rest)}</div></article>\n`;
    first = false;
  }
  return html;
}

// In the browser: replace the snapshot with the current file, when it is newer.
if (typeof document !== 'undefined') {
  const box = document.querySelector('[data-changelog]');
  if (box) {
    fetch(SOURCE, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.status))))
      .then((md) => {
        const html = render(md);
        if (!html) return;
        const now = box.querySelector('.release')?.id;
        const live = html.match(/id="(v[\d.]+)"/)?.[1];
        if (live && live !== now) box.innerHTML = html;
      })
      .catch(() => {}); // the snapshot stays
  }
}
