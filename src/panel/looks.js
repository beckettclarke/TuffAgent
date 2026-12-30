// Settings › Appearance: the themes, accents and backgrounds on offer, and how much
// of the canvas goes over a background so text on it can be read. The colours of a
// theme are worked out in sidepanel.css from [data-tone]; those of an accent from [data-accent].

export const TONES = { obsidian: 'Obsidian', graphite: 'Graphite', midnight: 'Midnight', forest: 'Forest', plum: 'Plum', ember: 'Ember' };

// glow: the accent as "r g b", for the frame and pill on the pages the agent controls (content.js fx).
export const ACCENTS = {
  mono: { name: 'Mono', glow: '255 255 255' },
  blue: { name: 'Blue', glow: '96 165 255' },
  violet: { name: 'Violet', glow: '177 145 255' },
  pink: { name: 'Pink', glow: '247 125 176' },
  orange: { name: 'Orange', glow: '245 145 66' },
  green: { name: 'Green', glow: '92 200 122' },
};

// Backgrounds are links, and a picture is fetched from its site only while it is shown. The default's
// picture is bundled (file), so a new install asks no other site for anything; its link is still its
// name in the settings. The user's own links go in the settings (S.walls).
export const WALLS = [
  { name: 'Fern', url: 'https://images.unsplash.com/photo-1531156992292-d36397ee9184' },
  { name: 'Ocean', url: 'https://images.unsplash.com/photo-1620245605605-8ab2cdd2ba91' },
  { name: 'Dunes', url: 'https://images.unsplash.com/photo-1616272963049-da2d8efc0c57' },
  { name: 'Curves', url: 'https://images.unsplash.com/photo-1663517768994-a65e6ab3a40a', file: 'curves.webp' },
];
// S.wall: its link (or UPLOAD) and its darkest and brightest greys (greyRange).
export const NO_WALL = { url: '', lo: 0, hi: 255 };
export const DEFAULT_WALL = { url: WALLS.find((w) => w.file).url, lo: 0, hi: 17 };
export const WALLS_MAX = 8;
// The address of the picture uploaded on this device, which is kept apart from the settings.
export const UPLOAD = 'upload';

// A link as a background's address, '' when it can't be one. https only: the panel never asks for a picture in the clear.
export function wallUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    return u.protocol === 'https:' && !u.username && !u.password && u.href.length <= 2000 ? u.href : '';
  } catch { return ''; }
}
// The same picture at the size it is needed: 'full', 'tile' (its square) or 'probe' (to read how bright it is). Unsplash's links are to the full photo (often over 5 MB)
// unless they say otherwise; any other link is used as it is.
export function wallAt(url, size = 'full') {
  const file = WALLS.find((w) => w.url === url)?.file;
  if (file) return new URL(file, import.meta.url).href;
  const u = new URL(url);
  if (u.hostname !== 'images.unsplash.com') return url;
  const [w, h] = { tile: [240, 170], probe: [150, 270] }[size] || [1000, 1800];
  u.search = new URLSearchParams({ w, h, fit: 'crop', crop: 'entropy', q: 60, fm: 'webp' });
  return u.href;
}

export const pickOf = (of, id, fallback) => (Object.hasOwn(of, id) ? id : fallback);

// The darkest and brightest parts of a picture, as grey levels as light as they are.
// px: RGBA bytes of a small copy, whose pixels are each the average of a patch. The odd speck is left out.
export function greyRange(px) {
  const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const greys = [];
  for (let i = 0; i < px.length; i += 4) {
    const y = 0.2126 * lin(px[i]) + 0.7152 * lin(px[i + 1]) + 0.0722 * lin(px[i + 2]);
    greys.push(Math.round(255 * (y <= 0.0031308 ? y * 12.92 : 1.055 * y ** (1 / 2.4) - 0.055)));
  }
  greys.sort((a, b) => a - b);
  const at = (q) => greys[Math.floor(q * (greys.length - 1))] ?? 0;
  return { lo: at(0.005), hi: at(0.995) };
}

// How much canvas (0 to 1) goes over a picture. It is a hint of the picture, not the picture: its
// worst part (the brightest in dark, the darkest in light) ends up only a little off the canvas,
// so a bright photo is dimmed hard and a nearly black one hardly. That is also well within what
// 4.5:1 text needs. canvas: the grey the picture is mixed with. chat, home: the grey its worst
// part may reach behind a conversation, and behind the empty chat, which has less text.
const LIMITS = { dark: { canvas: 24, chat: 40, home: 48 }, light: { canvas: 242, chat: 222, home: 212 } };
export function wallDim({ lo = 0, hi = 255 } = {}, mode = 'dark') {
  const { canvas, ...limits } = LIMITS[mode === 'light' ? 'light' : 'dark'];
  const worst = mode === 'light' ? lo : hi;
  const dim = (limit, least) => {
    const past = mode === 'light' ? limit - worst : worst - limit;
    return Math.max(least, past > 0 ? Math.ceil((100 * past) / Math.abs(canvas - worst)) / 100 : 0);
  };
  return { chat: dim(limits.chat, 0.5), home: dim(limits.home, 0.3) };
}
