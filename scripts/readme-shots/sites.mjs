// Stand-in pages for the README screenshots. The browser maps these hosts to a
// local server (--host-resolver-rules in shoot.mjs), so the panel's step labels
// name real-looking sites while nothing leaves the machine. Plain, unstyled pages:
// only the panel is ever photographed.
import http from 'node:http';

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:15px/1.5 system-ui;margin:24px;max-width:900px}li{margin:6px 0}.hit{border:1px solid #ccc;padding:12px;margin:10px 0}</style></head>
<body>${body}</body></html>`;

const MONITORS = [
  ['Dell S2725QS', '$279.99', '8.4', 'Sharp text, 120Hz, good factory calibration.'],
  ['LG 27US550-W', '$299.99', '8.1', 'Great value, weaker contrast.'],
  ['ASUS ProArt PA279CRV', '$349.99', '8.0', 'Accurate colors, 60Hz only.'],
  ['Samsung ViewFinity S70D', '$329.99', '7.7', 'Bright, but slow response time.'],
  ['Gigabyte M27U', '$399.99', '8.3', 'Fast 160Hz panel, over budget.'],
];

const routes = {
  'www.rtings.com': {
    '/monitor/reviews/best/by-size/27-inch': () => page('The 6 Best 27-Inch Monitors of 2026 - RTINGS.com',
      `<h1>The 6 Best 27-Inch Monitors</h1><p>Updated Dec 2, 2026. Our picks for 27-inch 4K monitors at every budget.</p>
      <ol>${MONITORS.map(([n, p, s, why]) => `<li><h2>${n}</h2><p>27-inch 4K UHD · Mixed usage score ${s} · ${p}</p><p>${why}</p></li>`).join('')}</ol>
      <h2>Best 27-inch 4K monitor under $350</h2><p>The Dell S2725QS is the best 27-inch 4K monitor under $350 we've tested.</p>`),
  },
  'www.bestbuy.com': {
    // The search fills in results in place (a form that navigated stalled the shot's headless tab).
    '/': () => page('Best Buy | Official Online Store | Shop Now & Save',
      `<h1>Best Buy</h1><form role="search" onsubmit="event.preventDefault();document.getElementById('results').hidden=false">
      <input name="st" aria-label="Search" placeholder="What can we help you find today?"><button>Search</button></form>
      <div id="results" hidden><p id="count">24 results</p><div id="cart" role="status"></div>
      ${['Dell - 27" 4K UHD Monitor (S2725QS) - Ash White|$279.99', 'Dell - 27" 4K UHD IPS USB-C Monitor (S2725QC)|$329.99', 'Dell - 32" 4K UHD Monitor (S3225QS)|$379.99']
        .map((x) => { const [n, p] = x.split('|'); return `<div class="hit"><h3>${n}</h3><p>${p}</p><button onclick="document.getElementById('cart').textContent='Added to cart (1 item)';this.textContent='Added'">Add to Cart</button></div>`; }).join('')}</div>`),
  },
};

// Hosts whose pages never finish loading: the live-run shot catches a step mid-way.
const HANG = new Set(['www.google.com']);

export function startSites() {
  const server = http.createServer((req, res) => {
    const host = String(req.headers.host || '').split(':')[0];
    const url = new URL(req.url, `http://${host}`);
    if (HANG.has(host)) return; // left open
    const route = routes[host]?.[url.pathname];
    if (!route) { res.writeHead(404, { 'Content-Type': 'text/html' }); res.end(page('Not found', '<h1>Not found</h1>')); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(route(url.searchParams));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, hosts: [...Object.keys(routes), ...HANG] })));
}
