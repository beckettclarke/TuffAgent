// Fetches what a run made in Google Docs, Sheets or Slides, as anyone with its link would: no
// account, no cookies, no browser. So it is independent of the agent, and shows the sharing works.
const KINDS = {
  document: { host: 'document', format: 'docx' },
  spreadsheets: { host: 'spreadsheets', format: 'xlsx' },
  presentation: { host: 'presentation', format: 'pptx' },
};

// The file's id: from the answer, else from the pages the run's log says it was on.
export function findId(kind, { answer = '', log } = {}) {
  const re = new RegExp(`docs\\.google\\.com/${kind}/(?:u/\\d+/)?d/([\\w-]{20,})`, 'g');
  const last = (s) => [...String(s).matchAll(re)].at(-1)?.[1];
  const shared = last(answer);
  if (shared) return { id: shared, shared: true };
  const urls = (log?.log || []).filter((e) => e.type === 'tool').map((e) => e.url || '').join('\n');
  return { id: last(urls) || last(JSON.stringify(log?.log || [])) || '', shared: false };
}

const get = (url) => fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(45000) });

// { title, file: Buffer | null, role: 'none' | 'viewer' | 'commenter' | 'editor' | '?' }
export async function fetchGoogle(kind, id) {
  const { host, format } = KINDS[kind], base = `https://docs.google.com/${host}/d/${id}`;
  // Google turns down exports asked for too often: a few tries, further apart each time.
  let res;
  for (let i = 0; i < 4; i++) {
    res = await get(`${base}/export${kind === 'presentation' ? `/${format}` : `?format=${format}`}`);
    if (res.status !== 429 && res.status < 500) break;
    await new Promise((r) => setTimeout(r, 4000 * (i + 1)));
  }
  const type = res.headers.get('content-type') || '';
  if (!res.ok || /text\/html/.test(type)) return { title: '', file: null, role: 'none', status: res.status };
  const file = Buffer.from(await res.arrayBuffer());
  const page = await get(`${base}/edit`).then((r) => r.text(), () => '');
  const title = /<meta property="og:title" content="([^"]*)"/.exec(page)?.[1] || /<title>([^<]*?)(?: - Google \w+)?<\/title>/.exec(page)?.[1] || '';
  return { title: title.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&'), file, role: roleIn(page), status: res.status, page };
}

// What the page lets someone who isn't signed in do: a list of what is allowed, in which the
// first is seeing it, the next two commenting, and the fourth editing.
export function roleIn(page) {
  const can = /access_capabilities(?:\\x22|\\?")((?:,(?:\d|null))+)/.exec(page)?.[1].split(',').slice(1).map((v) => v === '1');
  return !can ? '?' : can[3] ? 'editor' : can[1] ? 'commenter' : can[0] ? 'viewer' : 'none';
}

// Whether each slide fades in, in order. Google leaves transitions out of the .pptx, but the
// page that plays the deck says how each slide comes in: a list of [property, from, to, start,
// end, curve], and Fade is property 0 (how solid it is) going from 0 to 1.
export async function slideFades(id) {
  return fadesIn(await get(`https://docs.google.com/presentation/d/${id}/mobilepresent`).then((r) => r.text(), () => ''));
}
export function fadesIn(page) {
  const slides = [];
  for (const m of String(page).matchAll(/\["([\w-]+)",(\d+),"(?:[^"\\]|\\.)*",\[/g)) if (+m[2] === slides.length) slides.push(m);
  return slides.map((m, i) => {
    const own = page.slice(m.index, slides[i + 1]?.index ?? m.index + 20000);
    const steps = new RegExp(`\\[((?:\\[[\\d.,-]+\\],?)+)\\],"${m[1]}",\\d+,`).exec(own)?.[1] || '';
    return [...steps.matchAll(/\[([\d.,-]+)\]/g)].some((x) => { const [prop, from, to] = x[1].split(',').map(Number); return prop === 0 && from === 0 && to === 1; });
  });
}
