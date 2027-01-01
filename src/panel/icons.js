// The panel's icons, and the icon for each tool step, picked from the tool and,
// where it changes what the step does, its arguments. Site packs answer for
// their own tools through `pack.icon(name, args)`.
//
// Icons are bundled Lucide symbols (iconset.js, ISC), drawn with <use>, so the
// panel makes no outside request for them. Callers name icons the way they
// always have (Font Awesome names such as 'trash-can' or 'clock-rotate-left');
// ALIAS maps those to the Lucide symbol. A Lucide name works directly too.
import { normalize, searchOf } from '../tools/tools.js';
import { outputIcon } from '../formats/outputs.js';
import { packOf } from '../../sites/index.js';
import { PLAN, PLAN_MODELS } from '../llm/backends.js';
import { PROVIDER_SVGS } from './providers.js';
import { SYMBOLS } from './iconset.js';

export const ALIAS = {
  'arrow-turn-down-left': 'corner-down-left', xmark: 'x', 'delete-left': 'delete', 'arrows-up-down': 'arrow-up-down',
  'angles-up': 'chevrons-up', 'angles-down': 'chevrons-down', 'angles-left': 'chevrons-left', 'angles-right': 'chevrons-right',
  'arrow-rotate-right': 'rotate-cw', 'book-bookmark': 'book-marked', 'trash-can': 'trash-2', 'keyboard-brightness': 'keyboard',
  browsers: 'app-window', 'arrow-up-right-from-square': 'external-link', 'arrow-right-arrow-left': 'arrow-right-left',
  'rectangle-xmark': 'square-x', 'object-ungroup': 'ungroup', 'object-group': 'group', 'list-radio': 'list-todo',
  'file-lines': 'file-text', 'text-size': 'a-large-small', paragraph: 'pilcrow', 'magnifying-glass': 'search',
  crosshairs: 'crosshair', 'computer-mouse': 'mouse', 'arrow-pointer': 'mouse-pointer-2', 'list-ol': 'list-ordered',
  'paper-plane': 'send', paste: 'clipboard-paste', 'bars-staggered': 'menu', 'sliders-simple': 'sliders-horizontal',
  'arrows-up-down-left-right': 'move', 'arrow-down-1-9': 'arrow-down-1-0', 'arrows-to-eye': 'scan-eye', 'hand-pointer': 'pointer',
  'square-caret-down': 'square-chevron-down', 'camera-viewfinder': 'scan', 'file-arrow-up': 'file-up', 'file-arrow-down': 'file-down',
  'circle-question': 'circle-help', 'vector-square': 'frame', 'clock-rotate-left': 'history', 'user-graduate': 'graduation-cap',
  'square-xmark': 'square-x', 'note-sticky': 'sticky-note', 'list-check': 'list-checks', 'message-xmark': 'message-square-x',
  'message-check': 'circle-check', 'hourglass-end': 'hourglass', 'hourglass-half': 'hourglass', 'hourglass-start': 'hourglass',
  'file-csv': 'file-spreadsheet', 'file-magnifying-glass': 'file-search', 'pen-to-square': 'square-pen', 'pen-nib': 'pen-tool',
  'i-cursor': 'text-cursor', 'highlighter-line': 'highlighter', 'list-ul': 'list', 'text-slash': 'remove-formatting',
  font: 'type', text: 'type', 'comment-check': 'check-check', comment: 'message-square', 'comment-pen': 'message-square-text',
  'square-root-variable': 'radical', 'eye-slash': 'eye-off', sliders: 'sliders-horizontal', 'layer-group': 'layers',
  'fill-drip': 'paint-bucket', 'droplet-percent': 'droplet', 'up-down-left-right': 'move', 'bring-front': 'bring-to-front',
  'bring-forward': 'bring-to-front', 'send-back': 'send-to-back', 'send-backward': 'send-to-back', 'file-pdf': 'file-text',
  bolt: 'zap', microchip: 'cpu', thumbtack: 'pin', 'thumbtack-slash': 'pin-off', 'file-export': 'file-output',
  'display-arrow-down': 'monitor-down', 'triangle-exclamation': 'triangle-alert', 'arrow-up-from-bracket': 'upload',
  key: 'key-round', 'message-arrow-up': 'message-square-share', stopwatch: 'timer', 'circle-half-stroke': 'contrast',
  'wave-pulse': 'activity', bars: 'menu', 'cookie-bite': 'cookie', stairs: 'footprints', scroll: 'scroll-text',
  'gauge-high': 'gauge', 'chart-simple': 'chart-column', 'box-archive': 'archive', retry: 'refresh-cw',
};

// The Lucide symbol a name draws ('file' when it names nothing we bundle).
export const iconName = (name) => {
  const n = ALIAS[name] || name;
  return SYMBOLS[n] ? n : 'file';
};

// One icon, sized by the surrounding font-size (1em box) and drawn in currentColor.
// `cls` adds classes to the wrapper, which stays an <i> so `.x i` rules still apply.
export const fa = (name, cls = '') =>
  `<i class="ic${cls ? ` ${cls}` : ''}" aria-hidden="true"><svg><use href="#i-${iconName(name)}"/></svg></i>`;

// Adds every bundled symbol to the page's sprite (once). The page's own
// <svg><defs> holds #i-mark; the icons go beside it.
export function installIcons(doc = globalThis.document) {
  if (!doc || doc.getElementById('i-x')) return;
  const html = Object.entries(SYMBOLS).map(([n, body]) => `<symbol id="i-${n}" viewBox="0 0 24 24">${body}</symbol>`).join('');
  let host = doc.querySelector('svg > defs');
  if (!host) {
    const svg = doc.body.appendChild(doc.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
    svg.style.position = 'absolute';
    host = svg.appendChild(doc.createElementNS('http://www.w3.org/2000/svg', 'defs'));
  }
  host.insertAdjacentHTML('beforeend', html);
}
if (globalThis.document?.querySelector) installIcons();

let _provUid = 0;
function uniqueSvgIds(svg) {
  if (!svg.includes('url(#')) return svg;
  const tag = `p${++_provUid}_`;
  return svg
    .replace(/\bid="([^"]+)"/g, (_, id) => `id="${tag}${id}"`)
    .replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${tag}${id})`);
}

function providerKey(id = '') {
  const s = String(id || '').toLowerCase();
  const [prov = '', slug = ''] = s.includes('/') ? s.split('/') : [s, s];
  if (prov === 'anthropic' || slug.includes('claude')) return 'claude';
  if (prov === 'google' || slug.includes('gemini') || slug.includes('gemma')) return 'gemini';
  if (prov === 'openai' || /^(gpt|o[134]|chatgpt)/.test(slug)) return 'openai';
  if (prov === 'deepseek' || slug.includes('deepseek')) return 'deepseek';
  if (prov === 'x-ai' || prov === 'xai' || slug.includes('grok')) return 'xai';
  if (prov === 'meta-llama' || prov === 'meta' || slug.includes('llama')) return 'meta';
  if (prov === 'mistralai' || prov === 'mistral' || slug.includes('mistral') || slug.includes('codestral') || slug.includes('mixtral')) return 'mistral';
  if (prov === 'qwen' || slug.includes('qwen')) return 'qwen';
  if (prov === 'moonshotai' || prov === 'moonshot' || slug.includes('kimi')) return 'kimi';
  if (prov === 'perplexity' || slug.includes('sonar')) return 'perplexity';
  if (prov === 'cohere' || slug.includes('command')) return 'cohere';
  if (prov === 'nvidia' || slug.includes('nemotron')) return 'nvidia';
  if (prov === 'microsoft' || slug.includes('phi-')) return 'microsoft';
  if (prov === 'amazon' || slug.includes('nova')) return 'amazon';
  if (prov === 'z-ai' || prov === 'thudm' || prov === 'zhipu' || slug.includes('glm')) return 'zhipu';
  if (prov === 'minimax' || slug.includes('minimax')) return 'minimax';
  if (prov === 'subq' || prov === 'subquadratic' || slug.startsWith('subq-') || slug.includes('savant')) return 'subq';
  if (prov === 'openrouter') return 'openrouter';
  return '';
}

// 1Password's mark (its keyhole from simple-icons, CC0), in the app's colours.
export const ONEPASSWORD = '<span class="prov-wrap onepass"><svg class="prov-ic" aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="#0A6CFF"/><circle cx="12" cy="12" r="8.6" fill="#fff"/><path fill="#1A1C2B" d="M11.107 4.86c-.485 0-.727.001-.913.095a.87.87 0 0 0-.378.379c-.094.185-.095.428-.095.912v2.747c0 .12 0 .182.016.238q.02.075.065.138a1 1 0 0 0 .175.162l.695.564c.113.092.17.139.19.194a.22.22 0 0 1 0 .15c-.02.056-.077.102-.19.194l-.695.564a1 1 0 0 0-.175.162.4.4 0 0 0-.065.138 1 1 0 0 0-.016.238v6.019c0 .485 0 .728.095.913a.87.87 0 0 0 .378.378c.186.094.428.094.913.094h1.786c.485 0 .727 0 .913-.094a.87.87 0 0 0 .378-.378c.095-.185.095-.428.095-.913v-2.747c0-.12 0-.182-.016-.238a.4.4 0 0 0-.065-.138 1 1 0 0 0-.175-.162l-.695-.564c-.113-.092-.17-.138-.191-.193a.22.22 0 0 1 0-.152c.02-.055.078-.1.19-.193l.696-.564a1 1 0 0 0 .175-.162.4.4 0 0 0 .065-.138 1 1 0 0 0 .016-.238V6.246c0-.484 0-.727-.095-.912a.87.87 0 0 0-.378-.379c-.186-.094-.428-.094-.913-.094Z"/></svg></span>';

// Bitwarden's shield in two halves, as on its app icon.
export const BITWARDEN = '<span class="prov-wrap onepass"><svg class="prov-ic" aria-hidden="true" viewBox="0 0 24 24"><rect width="24" height="24" rx="5.5" fill="#0B73F7"/><path fill="#fff" d="M12 4.1H6a.8.8 0 0 0-.8.8V12c0 3.9 3.8 6.8 6.8 8.3z"/><path fill="#8DBBFF" d="M12 4.1h6a.8.8 0 0 1 .8.8V12c0 3.9-3.8 6.8-6.8 8.3z"/></svg></span>';

// The plan's models have TuffAgent's own mark.
export function providerIcon(id = '') {
  if (id === PLAN || PLAN_MODELS.some((m) => m.id === id)) return '<span class="prov-wrap"><svg class="prov-ic own" aria-hidden="true" viewBox="0 0 175 158"><use href="#i-mark"/></svg></span>';
  const k = providerKey(id);
  if (k && PROVIDER_SVGS[k]) {
    return `<span class="prov-wrap" data-provider="${k}">${uniqueSvgIds(PROVIDER_SVGS[k])}</span>`;
  }
  const raw = String(id || 'AI').split('/')[0].replace(/^~/, '').slice(0, 2).toUpperCase() || 'AI';
  return `<span class="prov-mono">${raw.replace(/[<>&"]/g, '')}</span>`;
}

const KEY = [
  [/^(enter|return)$/i, 'arrow-turn-down-left'],
  [/^(escape|esc)$/i, 'xmark'],
  [/^tab$/i, 'arrow-right-to-line'],
  [/^(backspace|delete)$/i, 'delete-left'],
  [/^(arrow)?up$/i, 'arrow-up'],
  [/^(arrow)?down$/i, 'arrow-down'],
  [/^(arrow)?left$/i, 'arrow-left'],
  [/^(arrow)?right$/i, 'arrow-right'],
  [/^(page_?up|page_?down|home|end)$/i, 'arrows-up-down'],
  [/^space$/i, 'square-dashed'],
];

const SCROLL = { up: 'angles-up', down: 'angles-down', left: 'angles-left', right: 'angles-right', top: 'arrow-up-to-line', bottom: 'arrow-down-to-line' };
const NAV = { back: 'arrow-left', forward: 'arrow-right', reload: 'arrow-rotate-right' };
const BOOKMARK = { search: 'book-bookmark', recent: 'bookmark', tree: 'folder-tree', create: 'bookmark', remove: 'trash-can' };

function forKey(keys) {
  const k = String(keys || '').trim();
  if (/[+\s]/.test(k) && /(cmd|meta|ctrl|control|alt|option|shift)/i.test(k)) return 'command';
  return KEY.find(([re]) => re.test(k))?.[1] || 'keyboard-brightness';
}

export function toolIcon(name, a = {}) {
  [name, a] = normalize(name, a || {});
  if (searchOf(name, a)) return 'magnifying-glass';
  switch (name) {
    case 'tabs_list': return 'browsers';
    case 'tab_open': return 'arrow-up-right-from-square';
    case 'tab_switch': return 'arrow-right-arrow-left';
    case 'tab_close': return 'rectangle-xmark';
    case 'tab_group': return a.ungroup ? 'object-ungroup' : 'object-group';
    case 'navigate': return NAV[String(a.url).toLowerCase()] || 'compass';
    case 'read_page': return a.mode === 'interactive' ? 'list-radio' : 'file-lines';
    case 'get_text': return a.query ? 'text-size' : 'paragraph';
    case 'find': return 'magnifying-glass';
    case 'click': return a.x != null && !(a.ref || a.target) ? 'crosshairs' : a.clicks > 1 ? 'computer-mouse' : 'arrow-pointer';
    case 'click_points': return 'crosshairs';
    case 'batch': return 'list-ol';
    case 'type': return a.submit ? 'paper-plane' : 'keyboard';
    case 'human_type': return 'keyboard';
    case 'key': return forKey(a.keys);
    case 'paste': return a.html || a.markdown ? 'clipboard-list' : 'paste';
    case 'menu': return 'bars-staggered';
    case 'drag': return a.dx != null || a.dy != null ? 'sliders-simple' : 'arrows-up-down-left-right';
    case 'drag_paths': return 'arrows-up-down-left-right';
    case 'reorder': return 'arrow-down-1-9';
    case 'scroll': return (a.ref || a.target) && !a.direction ? 'arrows-to-eye' : SCROLL[a.direction] || SCROLL.down;
    case 'hover': return 'hand-pointer';
    case 'select_option': return 'square-caret-down';
    case 'screenshot': return a.save_as ? 'image' : a.labels ? 'camera-viewfinder' : 'camera';
    case 'output_file': return outputIcon({ kind: 'text', name: a.filename || '' });
    case 'upload': return 'file-arrow-up';
    case 'download': return 'file-arrow-down';
    case 'clipboard': return a.action === 'copy' ? 'copy' : a.action === 'paste' ? 'paste' : 'clipboard';
    case 'table': return 'table';
    case 'request_help': return 'circle-question';
    case 'ask_user': return 'list-checks';
    case 'sign_in': case 'ask_secret': return 'key';
    case 'fill_saved': return 'credit-card';
    case 'surface_inspect': return 'vector-square';
    case 'run_js': return 'code';
    case 'bookmarks': return BOOKMARK[a.action] || 'bookmark';
    case 'downloads': return 'download';
    case 'history_search': return 'clock-rotate-left';
    case 'consult': return 'user-graduate';
    case 'read_context': return 'file-lines';
    case 'checklist': return a.failed ? 'square-xmark' : a.done ? 'square-check' : a.note ? 'note-sticky' : 'list-check';
    case 'dialog': return a.action === 'dismiss' ? 'message-xmark' : 'message-check';
    case 'wait': return a.gone ? 'hourglass-end' : a.text || a.selector ? 'hourglass-half' : 'hourglass-start';
    default: return packOf(name)?.icon?.(name, a) || 'terminal';
  }
}
