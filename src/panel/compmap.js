// The picture at the top of the companion's sheet: the agents that give TuffAgent tasks on the
// left, the password managers it signs in with on the right, and strings between them. What is
// off, or not there yet, is grey.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// The apps there are icons for, by what they call themselves. An agent picks its own name, so this
// is only ever for the look of its row.
const APPS = [['claude', /\bclaude\b/i], ['chatgpt', /\b(codex|chatgpt|openai)\b/i], ['t3code', /\bt3\b/i], ['raycast', /\braycast\b/i]];
export const appOf = (name) => APPS.find(([, is]) => is.test(String(name).replace(/[_-]+/g, ' ')))?.[0] || '';
// Programs tend to send a name like claude-code: shown as Claude Code. Any other name is left as it is.
export const agentLabel = (name) => (/^[a-z0-9]+([-_][a-z0-9]+)*$/.test(name) ? name.split(/[-_]/).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') : String(name));
export const appIcon = (app) => `/icons/apps/${app}.png`;
// An agent without an icon has its first letter on a tile.
export const agentIcon = (name, cls) => {
  const app = appOf(name);
  return app ? `<img class="${cls}" src="${appIcon(app)}" alt="">` : `<span class="${cls} comp-letter" aria-hidden="true">${esc([...String(name).trim()][0]?.toUpperCase() || '?')}</span>`;
};

const MOST = 3; // on one side
// What stands on each side, as { name, app, on } or { more }. setup: nothing is there yet, so it shows what could be.
export function mapSides({ agents = [], raycast = null, bitwarden = true, op = false, bw = false, live = true, setup = false } = {}) {
  const managers = [{ name: '1Password', app: '1password', on: op }, ...(bitwarden ? [{ name: 'Bitwarden', app: 'bitwarden', on: bw }] : [])];
  const could = (...apps) => apps.map(([name, app]) => ({ name, app, on: false }));
  if (setup) return { left: could(['Claude Code', 'claude'], ['T3 Code', 't3code'], raycast !== null ? ['Raycast', 'raycast'] : ['Codex', 'chatgpt']), right: managers.map((m) => ({ ...m, on: false })) };
  // The newest first, and one place for an app however many of its agents were allowed.
  const seen = new Set();
  const left = [...agents].sort((a, b) => b.at - a.at).filter((a) => {
    const key = appOf(a.name) || a.name.toLowerCase();
    return !(raycast !== null && key === 'raycast') && !seen.has(key) && seen.add(key);
  }).map((a) => ({ name: agentLabel(a.name), app: appOf(a.name), on: live }));
  if (!left.length) left.push(...could(['Claude Code', 'claude'], ['Codex', 'chatgpt']));
  // raycast: null where there is none, otherwise whether it is on.
  const own = raycast === null ? [] : [{ name: 'Raycast', app: 'raycast', on: live && raycast }];
  const room = MOST - own.length;
  const shown = left.length > room ? [...left.slice(0, room - 1), { more: left.length - room + 1, on: live }] : left;
  return { left: [...shown, ...own], right: managers.map((m) => ({ ...m, on: live && m.on })) };
}

// Strings: wide apart at the icon, nearly one line at TuffAgent. x runs from the middle of the icon (0) to the middle of the picture (160).
const HIGH = 168, MID = HIGH / 2, n2 = (v) => +v.toFixed(2);
const place = (i, count, gap) => MID + (i - (count - 1) / 2) * gap;
function strings(node, i, count, right) {
  const x = (v) => (right ? 320 - v : v), y = place(i, count, 58), port = place(i, count, 13.8);
  const at = (k) => [n2(y + k * 5.4), n2(port + k * .55)];
  const line = (a, b) => `M${x(16)} ${a}C${x(70)} ${a} ${x(70)} ${b} ${x(121)} ${b}H${x(150)}`;
  const [a, b] = at(-2), [c, d] = at(2);
  return `<g class="${right ? 'r' : 'l'}${node.on ? '' : ' off'}"><path class="fill" d="${line(a, b)}V${d}H${x(121)}C${x(70)} ${d} ${x(70)} ${c} ${x(16)} ${c}Z"/>${[-2, 2, -1, 1, 0].map((k) => `<path d="${line(...at(k))}" opacity="${[1, .62, .36][Math.abs(k)]}"/>`).join('')}</g>`;
}
const shade = (id, from, to, stops) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${from}" y1="0" x2="${to}" y2="0">${stops.map(([at, color, see]) => `<stop offset="${at}" stop-color="var(--str-${color})" stop-opacity="${see}"/>`).join('')}</linearGradient>`;
const SHADES = shade('compL', 16, 124, [[0, 'a', .5], [.6, 'a', .85], [1, 'a2', 1]]) + shade('compLf', 16, 124, [[0, 'a', .05], [.45, 'a', .17], [1, 'a', .3]])
  + shade('compR', 304, 196, [[0, 'b', .95], [.55, 'b2', .95], [1, 'b3', 1]]) + shade('compRf', 304, 196, [[0, 'b', .12], [.5, 'b2', .17], [1, 'b2', .3]]);

export function companionMap({ left, right }) {
  const side = (nodes, isRight) => nodes.map((n, i) => {
    const cls = `comp-node${isRight ? ' r' : ''}${n.on ? '' : ' off'}`;
    const inner = n.more ? `<span class="comp-letter">+${n.more}</span>` : n.app ? `<img src="${appIcon(n.app)}" alt="">` : agentIcon(n.name, '');
    return `<span class="${cls}" style="top:${place(i, nodes.length, 58) - 19}px">${inner}</span>`;
  }).join('');
  return `<svg viewBox="0 0 320 ${HIGH}" preserveAspectRatio="none" aria-hidden="true"><defs>${SHADES}</defs>${left.map((n, i) => strings(n, i, left.length, false)).join('')}${right.map((n, i) => strings(n, i, right.length, true)).join('')}</svg>${side(left, false)}${side(right, true)}<span class="comp-hub"><img src="/icons/128.png" alt=""></span>`;
}
// The same in words.
export function mapWords({ left, right }) {
  const on = (nodes) => nodes.filter((n) => n.on).map((n) => (n.more ? `${n.more} more` : n.name)).join(', ');
  const agents = on(left), managers = on(right);
  return [agents && `Gives TuffAgent tasks: ${agents}.`, managers && `TuffAgent signs in with: ${managers}.`].filter(Boolean).join(' ') || 'Nothing is connected to TuffAgent yet.';
}
