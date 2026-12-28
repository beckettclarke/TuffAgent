// Serves one local task's page to the browser, and takes down what the page says was done to it.
// Each run has a server of its own, on a port of its own, so runs can't mix.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { netNoise, streamReply } from '../scripts/bench/bench-replay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Nothing else of the repo is handed to the browser.
const OPEN = ['e2e/fixtures/', 'test/', 'bench/pages/'];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf' };

// Runs in the task's page: sends its record whenever that changed. The tab is closed as soon as
// the run ends, so not only on a timer (slow in a background tab) but after input and on the way out.
const watcher = (read) => `<script>(() => {
  let last = '';
  const send = () => { let s; try { s = JSON.stringify((${read})()); } catch { return; } if (!s || s === last) return; last = s; navigator.sendBeacon('/__bench', s); };
  setInterval(send, 250);
  for (const e of ['click', 'input', 'change', 'pointerup', 'keyup', 'message']) addEventListener(e, () => { send(); setTimeout(send, 60); }, true);
  addEventListener('pagehide', send);
})();</script>`;

// page: a file under ROOT; read: source of a function that returns the page's record.
export async function serve(page, read) {
  const seen = { state: null, posts: 0 };
  const server = http.createServer((req, res) => {
    if (req.url === '/__bench' && req.method === 'POST') {
      let body = '';
      req.on('data', (d) => { body += d; if (body.length > 1e6) req.destroy(); });
      req.on('end', () => { try { seen.state = JSON.parse(body); seen.posts++; } catch {} res.writeHead(204); res.end(); });
      return;
    }
    if ((req.url || '').startsWith('/__stream')) { streamReply(req, res); return; }
    if (netNoise(req, res)) return;
    let name = '';
    try { name = path.posix.normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^\/+/, ''); } catch {}
    const full = path.join(ROOT, name);
    if (!OPEN.some((o) => name.startsWith(o)) || !fs.existsSync(full) || !fs.statSync(full).isFile()) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    if (name !== page.split('?')[0] || !read) { fs.createReadStream(full).pipe(res); return; }
    const html = fs.readFileSync(full, 'utf8'), at = html.lastIndexOf('</body>');
    res.end(at < 0 ? html + watcher(read) : html.slice(0, at) + watcher(read) + html.slice(at));
  });
  await new Promise((ok, no) => { server.on('error', no); server.listen(0, '127.0.0.1', ok); });
  return { url: `http://127.0.0.1:${server.address().port}/${page}`, seen, close() { server.closeAllConnections(); server.close(); } };
}
