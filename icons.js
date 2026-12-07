// Font Awesome icon for each tool step, picked from the tool and, where it
// changes what the step does, its arguments. Site packs answer for their own
// tools through `pack.icon(name, args)`.
import { normalize } from './tools.js';
import { outputIcon } from './outputs.js';
import { packOf } from './sites/index.js';
import { PROVIDER_SVGS } from './providers.js';

export const fa = (name) => `<i class="fa-sharp fa-regular fa-${name}" aria-hidden="true"></i>`;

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
  if (prov === 'openrouter') return 'openrouter';
  return '';
}

export function providerIcon(id = '') {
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
