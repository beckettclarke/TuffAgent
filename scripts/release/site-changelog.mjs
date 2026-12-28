// Writes the changelog page's snapshot from CHANGELOG.md, between the changelog markers in
// site/changelog.html. In the browser the page then swaps in the current file from GitHub
// (site/assets/changelog.js), so the snapshot only matters without script or offline.
//   node scripts/site-changelog.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { render } from '../../site/assets/changelog.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const md = await readFile(root + 'CHANGELOG.md', 'utf8');
const page = root + 'site/changelog.html';
const html = await readFile(page, 'utf8');
const start = '<!-- changelog:start -->', end = '<!-- changelog:end -->';
const a = html.indexOf(start), b = html.indexOf(end);
if (a < 0 || b < a) throw new Error('site/changelog.html has no changelog markers');
const out = html.slice(0, a + start.length) + '\n' + render(md) + '    ' + html.slice(b);
await writeFile(page, out);
console.log('site/changelog.html: snapshot of', (render(md).match(/<article/g) || []).length, 'releases');
