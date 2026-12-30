// Realistic typing engine: pure keystroke cadence, natural pauses/slowdowns,
// self-corrected QWERTY typos, local word hesitations, markdown-to-shortcut
// compilation, activation detection, and pre-flight revision simulation.
// Zero DOM or Chrome API dependencies so every behavior can be unit-tested
// deterministically with an injectable PRNG.

export const HUMAN_TYPE_DEFAULTS = Object.freeze({
  wpm: 130,
  pauses: 'normal',     // 'low' | 'normal' | 'high'
  typos: 'light',       // 'off' | 'light' | 'medium'
  drafts: true,         // go back to earlier sections to revise/polish
  revisions: 'normal',  // 'light' | 'normal' | 'heavy'
  hesitations: true,    // local mid-word false starts ($0 extra tokens)
  shortcuts: true,      // keyboard shortcuts for headings/bold/italic/lists
});

export const WPM_MIN = 15;
export const WPM_MAX = 240;
export const STEP_MAX = 30;

const PAUSE_SCALES = { low: 0.5, normal: 0.85, high: 1.35 };
const TYPO_RATES = { off: 0, light: 0.022, medium: 0.05 };
const REV_LEVELS = new Set(['light', 'normal', 'heavy']);

export function cleanHumanType(raw = {}) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const wpmNum = Number(s.wpm);
  return {
    wpm: Number.isFinite(wpmNum) ? Math.max(WPM_MIN, Math.min(WPM_MAX, Math.round(wpmNum))) : HUMAN_TYPE_DEFAULTS.wpm,
    pauses: s.pauses in PAUSE_SCALES ? s.pauses : HUMAN_TYPE_DEFAULTS.pauses,
    typos: s.typos in TYPO_RATES ? s.typos : HUMAN_TYPE_DEFAULTS.typos,
    drafts: typeof s.drafts === 'boolean' ? s.drafts : HUMAN_TYPE_DEFAULTS.drafts,
    revisions: REV_LEVELS.has(s.revisions) ? s.revisions : HUMAN_TYPE_DEFAULTS.revisions,
    hesitations: typeof s.hesitations === 'boolean' ? s.hesitations : HUMAN_TYPE_DEFAULTS.hesitations,
    shortcuts: typeof s.shortcuts === 'boolean' ? s.shortcuts : HUMAN_TYPE_DEFAULTS.shortcuts,
  };
}

export function pauseScaleOf(v) {
  return PAUSE_SCALES[v] ?? PAUSE_SCALES.normal;
}

export function typoRateOf(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.max(0, Math.min(0.12, v));
  return TYPO_RATES[v] ?? TYPO_RATES.light;
}

// Estimated minutes to type `words` words at this pace (accounting for pauses/slowdowns).
export function estimateMinutes(words, { wpm = HUMAN_TYPE_DEFAULTS.wpm, pauses = HUMAN_TYPE_DEFAULTS.pauses } = {}) {
  const speed = Math.max(WPM_MIN, Number(wpm) || HUMAN_TYPE_DEFAULTS.wpm);
  // Real pacing includes pauses, slowdowns and self-corrections.
  const mult = pauses === 'high' ? 1.45 : pauses === 'low' ? 1.12 : 1.25;
  return (Math.max(0, words) / speed) * mult;
}

export function formatEstDuration(words, cfg) {
  const mins = estimateMinutes(words, cfg);
  if (mins < 1) return `<1 min per ${words} words`;
  return `~${Math.round(mins)} min per ${words} words`;
}

// ── On-demand activation detector ──
// Checked once at run start against typed user messages, pinned rules, and custom
// instructions so normal runs carry zero extra tool/prompt overhead.
const WANT_PATTERNS = [
  /\b(?:realistic(?:ally)?|human[- ]?like|human|natural(?:ly)?|organic(?:ally)?|simulated?|fake)\s+(?:typ(?:e|ing)|keystrokes?)\b/i,
  /\btyp(?:e|ing)\s+(?:[\w'’-]+\s+){0,4}(?:realistically|slowly|naturally|like\s+a\s+human|as\s+a\s+human|manually|organically|key(?:stroke)?\s+by\s+key(?:stroke)?|char(?:acter)?\s+by\s+char(?:acter)?|letter\s+by\s+letter)\b/i,
  /\bslow(?:ly)?\s+typ(?:e|ing)\b/i,
  /\b(?:don['’]?t|do\s+not|without|instead\s+of|no)\s+past(?:e|ing)\b/i,
  /\b(?:keystroke\s+by\s+keystroke|character\s+by\s+character|letter\s+by\s+letter)\b/i,
  /\b\d{2,3}\s*wpm\b/i,
  /\bgo(?:ing)?\s+back\s+(?:to\s+earlier\s+\w+\s+)?(?:and|to)\s+(?:edit|revis\w*|polish)\b/i,
];

export function wantsHumanType(text) {
  const s = String(text ?? '');
  if (!s.trim()) return false;
  return WANT_PATTERNS.some((re) => re.test(s));
}

// ── Conditional system prompt block (injected ONLY when realistic typing is requested) ──
export function humanTypePrompt(rawCfg = {}, { gdocs = false } = {}) {
  const cfg = cleanHumanType(rawCfg);
  const revCounts = { light: '1–2', normal: '2–4', heavy: '4–6' }[cfg.revisions];
  const draftLine = cfg.drafts
    ? `- Drafts and revisions are ON (${cfg.revisions}: ${revCounts} back-edits). Plan ONE human_type call with steps:[...] so all typing and revisions run locally in one turn (zero extra model calls):
  - When the user gave you exact final text to type: draft several sentences/paragraphs slightly rougher first (shorter, simpler phrasing, or missing a detail), then weave in replace/after/before steps that revisit those earlier passages and revise them into the EXACT final wording the user provided. Pass expected_final (plain text) on a single-doc write so the tool verifies your steps converge to the exact text before typing.
  - When you write the text yourself: draft naturally and interleave ${revCounts} back-edit steps (replace/after/before) that revisit earlier sections to tighten wording, add a detail, or refine a transition, then return to at:"end" to continue.`
    : '- Drafts and revisions are OFF: type the final text straight through in one human_type call (local pauses, slowdowns and self-corrected typos still run automatically).';
  const fmtLine = cfg.shortcuts
    ? `- Formatting: pass markdown (# headings, **bold**, *italic*, <u>underline</u>, - / 1. lists) to human_type so formatting is applied via keyboard shortcuts while typing, never pasted.${gdocs ? ' Use gdocs_format only afterwards for fonts, colors, or alignment if asked.' : ''}`
    : '- Formatting: pass plain text to human_type (keyboard formatting shortcuts are off).';
  return `Realistic typing is active for this request (user defaults: ${cfg.wpm} WPM, pauses:${cfg.pauses}, typos:${cfg.typos}, drafts:${cfg.drafts ? cfg.revisions : 'off'}, hesitations:${cfg.hesitations ? 'on' : 'off'}). Override any default only if the user's message asks for something different.
- Use human_type (NEVER paste, instant type, or bulk gdocs_write) to write and revise body text. Match the length the user asked for (e.g. for "a paragraph", write one paragraph and revise sentences inside it). Omit trailing blank lines at the end of the final paragraph. The local engine handles slowdowns, pauses, typos and cursor jumps at zero extra token cost.
${draftLine}
- Documents with existing questions (question / <work> / question / <work>): read the document first if not already supplied, then answer all questions in ONE human_type call using steps:[...]. Use below:"<unique end of question>" to place each answer cleanly beneath its question (or per-step ref/target on multi-box web forms). With drafts ON, include a step or two that goes back to an earlier answer to expand or polish it before continuing.
${fmtLine}`;
}

// ── QWERTY layout & bigram models ──
const NEIGHBORS = {
  q: 'wa', w: 'qeas', e: 'wrsd', r: 'etdf', t: 'ryfg', y: 'tugh', u: 'yihj', i: 'uojk', o: 'ipkl', p: 'ol',
  a: 'qwsz', s: 'wedxza', d: 'erfcxs', f: 'rtgvcd', g: 'tyhbvf', h: 'yujnbg', j: 'uikmnh', k: 'iolmj', l: 'opk',
  z: 'asx', x: 'zsdc', c: 'xdfv', v: 'cfgb', b: 'vghn', n: 'bhjm', m: 'njk',
};

const FAST_BIGRAMS = new Set([
  'th', 'he', 'in', 'er', 'an', 're', 'on', 'en', 'at', 'nd', 'ti', 'es', 'or', 'te', 'of',
  'ed', 'is', 'it', 'al', 'ar', 'st', 'to', 'nt', 'ng', 'se', 'ha', 'as', 'ou', 'io', 'le',
  've', 'co', 'me', 'de', 'hi', 'ri', 'ro', 'ic', 'ne', 'ea', 'ra', 'ce', 'ch', 'sh', 'll',
  'ss', 'ee', 'oo', 'tt', 'ff', 'li', 'la', 'el', 'ta', 'no', 'ma', 'si', 'ri', 'ca', 'di',
]);

const HESITATION_STARTERS = ['th', 'wh', 'in', 'to', 'fo', 'so', 'an', 'co', 're', 'be', 'pr', 'ma', 'st', 'de'];

const SHIFT_CHARS = new Set('~!@#$%^&*()_+{}|:"<>?ABCDEFGHIJKLMNOPQRSTUVWXYZ');

// Deterministic PRNG (Mulberry32) for tests and reproducible previews.
export function mulberry32(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Approximate standard normal via Box-Muller (clamped).
function gauss(rng) {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.max(-2.4, Math.min(2.4, Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)));
}

const randBetween = (rng, lo, hi) => lo + rng() * (hi - lo);

// ── Pure keystroke planner for plain text ──
// Returns an array of ops:
//   { op: 'char', ch, dwell, delay }   — press ch, hold `dwell` ms, wait `delay` ms after
//   { op: 'key', keys, dwell, delay }  — press named key (Enter, Shift+Enter, Backspace, etc.)
//   { op: 'shortcut', keys, delay }    — formatting/navigation shortcut
//   { op: 'pause', ms }                — pure thinking/punctuation pause
export function planTextOps(rawText, rawOpts = {}) {
  const text = String(rawText ?? '').replace(/\r\n?/g, '\n');
  if (!text) return [];
  const cfg = cleanHumanType(rawOpts);
  const wpm = cfg.wpm;
  const pauseScale = pauseScaleOf(rawOpts.pauses ?? cfg.pauses);
  const typoRate = typoRateOf(rawOpts.typos ?? cfg.typos);
  const hesitations = rawOpts.hesitations ?? cfg.hesitations;
  const newlineKey = rawOpts.newlineKey || 'Enter';
  const rng = rawOpts.rng || Math.random;

  // Burst keystroke interval calibrated ~20% brisker than raw WPM so that after
  // slowdowns, punctuation/thinking pauses, and self-corrected typos, sustained
  // typing pace lands right around the requested WPM.
  const baseMs = (60000 / (wpm * 5)) * 0.8;
  const ops = [];

  // Split into word/non-word tokens so typos, hesitations, and slowdown stretches stay realistic.
  const chars = [...text];
  let pace = 1.0;          // slow natural speed drift (0.8..1.35)
  let slowLeft = 0;        // chars remaining in a momentary slowdown stretch
  let wordsTyped = 0;
  let nextThinkAt = Math.round(randBetween(rng, 28, 62));
  let sinceHesit = 20;
  let sinceTypo = 10;

  const charTiming = (ch, prevCh) => {
    const bg = (prevCh + ch).toLowerCase();
    let mult = pace;
    if (slowLeft > 0) { mult *= randBetween(rng, 1.22, 1.52); slowLeft--; }
    if (FAST_BIGRAMS.has(bg)) mult *= randBetween(rng, 0.72, 0.88);
    else if (ch === prevCh && /[a-z]/i.test(ch)) mult *= randBetween(rng, 0.78, 0.92);
    if (SHIFT_CHARS.has(ch)) mult *= randBetween(rng, 1.15, 1.36);
    else if (/\d/.test(ch)) mult *= randBetween(rng, 1.12, 1.3);
    else if (/[,.;:!?'"()\-/]/.test(ch)) mult *= randBetween(rng, 1.08, 1.26);
    const jitter = Math.exp(gauss(rng) * 0.24);
    const total = Math.max(22, Math.min(420, Math.round(baseMs * mult * Math.max(0.58, Math.min(1.75, jitter)))));
    const dwell = Math.max(16, Math.min(Math.round(total * 0.48), Math.round(randBetween(rng, 22, 56))));
    return { dwell, delay: Math.max(6, total - dwell) };
  };

  const emitChar = (ch, prevCh) => {
    const { dwell, delay } = charTiming(ch, prevCh);
    ops.push({ op: 'char', ch, dwell, delay });
  };

  const emitBackspace = (count) => {
    for (let k = 0; k < count; k++) {
      // Consecutive backspaces speed up slightly after the first tap.
      const total = Math.round(randBetween(rng, k === 0 ? 85 : 58, k === 0 ? 135 : 102));
      const dwell = Math.round(randBetween(rng, 22, 42));
      ops.push({ op: 'key', keys: 'Backspace', dwell, delay: Math.max(10, total - dwell) });
    }
  };

  const isAlphaWord = (start) => {
    let end = start;
    while (end < chars.length && /^[a-zA-Z]$/.test(chars[end])) end++;
    return end;
  };

  let i = 0;
  let prev = '';
  while (i < chars.length) {
    const ch = chars[i];

    // Newline handling
    if (ch === '\n') {
      const next = chars[i + 1];
      const dwell = Math.round(randBetween(rng, 28, 56));
      ops.push({ op: 'key', keys: newlineKey, dwell, delay: Math.round(randBetween(rng, 70, 150)) });
      // Blank line (paragraph break) gets a longer natural pause before the next paragraph.
      if (next === '\n') {
        const dwell2 = Math.round(randBetween(rng, 22, 44));
        ops.push({ op: 'key', keys: newlineKey, dwell: dwell2, delay: Math.round(randBetween(rng, 50, 100)) });
        ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 650, 1650) * pauseScale) });
        i += 2;
      } else {
        ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 260, 720) * pauseScale) });
        i += 1;
      }
      prev = '\n';
      continue;
    }

    // Word start: update drift, slowdowns, periodic pauses, local hesitations, and typos.
    const atWordStart = /^[a-zA-Z]$/.test(ch) && (!prev || /[\s(\["'—-]/.test(prev));
    if (atWordStart) {
      wordsTyped++;
      sinceHesit++;
      sinceTypo++;
      // Gentle random walk on typing pace (bursts vs slight slowdowns).
      pace = Math.max(0.82, Math.min(1.24, pace + randBetween(rng, -0.1, 0.1)));

      const wordEnd = isAlphaWord(i);
      const word = chars.slice(i, wordEnd).join('');
      const wordLen = word.length;
      const followedByUrl = chars[wordEnd] === ':' || chars[wordEnd] === '/' || chars[wordEnd] === '@';

      // Periodic "re-read / think" pause every ~35-70 words.
      if (wordsTyped >= nextThinkAt) {
        ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 950, 2400) * pauseScale) });
        nextThinkAt = wordsTyped + Math.round(randBetween(rng, 35, 70));
      } else if (wordLen >= 8 && rng() < 0.14 * Math.min(1.2, pauseScale)) {
        // Brief hesitation before a longer/more deliberate word + slowdown across it.
        ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 160, 480) * pauseScale) });
        slowLeft = Math.min(wordLen, Math.round(randBetween(rng, 3, 7)));
      } else if (rng() < 0.08) {
        // Occasional natural slowdown stretch mid-sentence (simulates composing while typing).
        slowLeft = Math.round(randBetween(rng, 4, 8));
      }

      // Optional local mid-word hesitation / false start ($0 extra LLM cost).
      if (hesitations && !followedByUrl && wordLen >= 5 && sinceHesit >= 26 && rng() < 0.032) {
        sinceHesit = 0;
        const starter = HESITATION_STARTERS[Math.floor(rng() * HESITATION_STARTERS.length)];
        const falseStart = /^[A-Z]/.test(word[0]) ? starter[0].toUpperCase() + starter.slice(1) : starter;
        if (!word.toLowerCase().startsWith(starter)) {
          let fp = prev;
          for (const fc of falseStart) { emitChar(fc, fp); fp = fc; }
          ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 320, 740) * pauseScale) });
          emitBackspace(falseStart.length);
          ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 110, 240) * pauseScale) });
        }
      }

      // Self-corrected typo inside this word (exact final text guaranteed!).
      const allLowerBody = wordLen >= 4 && !followedByUrl && /^[a-z]+$/.test(word.slice(1));
      if (typoRate > 0 && allLowerBody && sinceTypo >= 6 && rng() < typoRate) {
        sinceTypo = 0;
        const pos = Math.floor(randBetween(rng, 1, wordLen - 1));
        const target = word[pos];
        const kindRoll = rng();
        let errTyped = '';
        let correctTailStart = pos;

        if (kindRoll < 0.45 && NEIGHBORS[target]) {
          // 1. Adjacent QWERTY key substitution
          const nbs = NEIGHBORS[target];
          const wrong = nbs[Math.floor(rng() * nbs.length)];
          const lag = Math.min(wordLen - pos - 1, Math.floor(rng() * 3)); // 0..2 extra chars
          errTyped = wrong + word.slice(pos + 1, pos + 1 + lag);
          correctTailStart = pos;
        } else if (kindRoll < 0.72 && pos + 1 < wordLen && word[pos] !== word[pos + 1]) {
          // 2. Adjacent transposition ("teh")
          const lag = Math.min(wordLen - pos - 2, Math.floor(rng() * 2));
          errTyped = word[pos + 1] + word[pos] + word.slice(pos + 2, pos + 2 + lag);
          correctTailStart = pos;
        } else if (kindRoll < 0.88) {
          // 3. Double-tap ("wiith")
          const lag = Math.min(wordLen - pos - 1, Math.floor(rng() * 2));
          errTyped = target + target + word.slice(pos + 1, pos + 1 + lag);
          correctTailStart = pos;
        } else {
          // 4. Dropped letter ("becuse")
          const lag = Math.min(wordLen - pos - 1, Math.max(1, Math.floor(randBetween(rng, 1, 3))));
          errTyped = word.slice(pos + 1, pos + 1 + lag);
          correctTailStart = pos;
        }

        // Type prefix cleanly up to pos
        let p = prev;
        for (let k = 0; k < pos; k++) { emitChar(word[k], p); p = word[k]; }
        // Type mistake + lag chars
        for (const ec of errTyped) { emitChar(ec, p); p = ec; }
        // Notice pause -> backspace mistake -> brief beat -> retype remainder cleanly
        ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 150, 380) * Math.max(0.7, pauseScale)) });
        emitBackspace(errTyped.length);
        ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 75, 175) * Math.max(0.7, pauseScale)) });
        p = pos > 0 ? word[pos - 1] : prev;
        for (let k = correctTailStart; k < wordLen; k++) { emitChar(word[k], p); p = word[k]; }

        prev = word[wordLen - 1];
        i = wordEnd;
        continue;
      }
    }

    emitChar(ch, prev);

    // Post-punctuation natural pauses.
    const next = chars[i + 1] || '';
    if ((ch === '.' || ch === '!' || ch === '?') && (!next || /[\s"'”)]/.test(next)) && !/\d/.test(prev)) {
      ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 260, 820) * pauseScale) });
    } else if ((ch === ',' || ch === ';' || ch === ':' || ch === '—') && (!next || next === ' ')) {
      ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 110, 320) * pauseScale) });
    }

    prev = ch;
    i++;
  }

  return ops;
}

// ── Inline & block Markdown-to-keystroke compiler ──
// Parses **bold**, *italic*, <u>underline</u> into runs: [{ text, bold, italic, underline }].
export function parseInlineMarkdown(line) {
  const s = String(line ?? '');
  const runs = [];
  const RE = /(\*\*([^*]+?)\*\*|__([^_]+?)__|<u>([\s\S]+?)<\/u>|\*([^*]+?)\*|_([^_]+?)_)/g;
  let last = 0, m;
  while ((m = RE.exec(s))) {
    if (m.index > last) runs.push({ text: s.slice(last, m.index) });
    if (m[2] != null || m[3] != null) runs.push({ text: m[2] ?? m[3], bold: true });
    else if (m[4] != null) runs.push({ text: m[4], underline: true });
    else runs.push({ text: m[5] ?? m[6], italic: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) runs.push({ text: s.slice(last) });
  return runs.length ? runs : [{ text: '' }];
}

// Strip markdown markup to plain text (for expected_final comparison and plain-field fallback).
export function stripMarkdown(md) {
  return String(md ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      const stripped = line
        .replace(/^#{1,6}\s+/, '')
        .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '');
      return parseInlineMarkdown(stripped).map((r) => r.text).join('');
    })
    .join('\n');
}

// Compiles Markdown into realistic keystrokes + native editor formatting shortcuts.
// mode: 'gdocs' | 'rich' | 'plain'
export function planMarkdownOps(md, rawOpts = {}) {
  const mode = rawOpts.mode || 'plain';
  const shortcuts = rawOpts.shortcuts !== false && mode !== 'plain';
  if (!shortcuts) return planTextOps(stripMarkdown(md), rawOpts);

  const M = rawOpts.mac ? 'Meta' : 'Control';
  const rng = rawOpts.rng || Math.random;
  const pauseScale = pauseScaleOf(rawOpts.pauses ?? HUMAN_TYPE_DEFAULTS.pauses);
  const newlineKey = rawOpts.newlineKey || 'Enter';
  const lines = String(md ?? '').replace(/\r\n?/g, '\n').split('\n');
  const ops = [];

  const pushShortcut = (keys, delay = 90) => ops.push({ op: 'shortcut', keys, delay });
  const pushEnter = (delay = 110) => ops.push({ op: 'key', keys: newlineKey, dwell: 36, delay });

  const emitInline = (text, { allowBold = true } = {}) => {
    for (const run of parseInlineMarkdown(text)) {
      if (!run.text) continue;
      const b = allowBold && !!run.bold;
      const it = !!run.italic;
      const u = !!run.underline;
      if (b) pushShortcut(`${M}+b`, 65);
      if (it) pushShortcut(`${M}+i`, 65);
      if (u) pushShortcut(`${M}+u`, 65);
      ops.push(...planTextOps(run.text, { ...rawOpts, rng }));
      if (u) pushShortcut(`${M}+u`, 60);
      if (it) pushShortcut(`${M}+i`, 60);
      if (b) pushShortcut(`${M}+b`, 60);
    }
  };

  let inList = null; // 'ul' | 'ol' | null
  const exitList = () => {
    if (!inList) return;
    // Empty Enter exits a list cleanly in Google Docs and most rich editors.
    if (mode === 'gdocs') pushEnter(140);
    inList = null;
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const nextLine = idx + 1 < lines.length ? lines[idx + 1] : null;

    if (!line.trim()) {
      exitList();
      if (idx > 0 && idx < lines.length - 1) {
        pushEnter(120);
        ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 700, 1800) * pauseScale) });
      }
      continue;
    }

    const head = line.match(/^(#{1,6})\s+(.+)$/);
    const ul = !head && line.match(/^\s*[-*•]\s+(.+)$/);
    const ol = !head && !ul && line.match(/^\s*\d+[.)]\s+(.+)$/);

    if (head) {
      exitList();
      const level = head[1].length;
      if (mode === 'gdocs') {
        pushShortcut(`${M}+Alt+${level}`, 110);
        emitInline(head[2]);
        if (nextLine !== null) {
          pushEnter(150);
          ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 550, 1400) * pauseScale) });
        }
      } else {
        pushShortcut(`${M}+b`, 70);
        emitInline(head[2], { allowBold: false });
        pushShortcut(`${M}+b`, 70);
        if (nextLine !== null) {
          pushEnter(140);
          ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 450, 1100) * pauseScale) });
        }
      }
      continue;
    }

    if (ul || ol) {
      const kind = ul ? 'ul' : 'ol';
      const body = (ul || ol)[1];
      if (inList && inList !== kind) exitList();
      if (mode === 'gdocs') {
        if (!inList) {
          pushShortcut(kind === 'ul' ? `${M}+Shift+8` : `${M}+Shift+7`, 120);
          inList = kind;
        }
        emitInline(body);
        if (nextLine !== null) {
          pushEnter(130);
          // If the next line isn't the same list kind, exit the list cleanly.
          const nextSame = kind === 'ul' ? /^\s*[-*•]\s+/.test(nextLine) : /^\s*\d+[.)]\s+/.test(nextLine);
          if (!nextSame) exitList();
        }
      } else {
        // General rich editors: type literal bullet/number prefix safely.
        ops.push(...planTextOps(ul ? '- ' : line.match(/^\s*(\d+[.)]\s+)/)[1], { ...rawOpts, typos: 'off', hesitations: false, rng }));
        emitInline(body);
        if (nextLine !== null) pushEnter(130);
      }
      continue;
    }

    exitList();
    emitInline(line);
    if (nextLine !== null) {
      pushEnter(120);
      if (nextLine.trim()) ops.push({ op: 'pause', ms: Math.round(randBetween(rng, 420, 1200) * pauseScale) });
    }
  }

  return ops;
}

// Replay plain char/Backspace/Enter ops into the resulting string (for tests & verification).
export function applyOps(ops) {
  let out = '';
  for (const op of ops) {
    if (op.op === 'char') out += op.ch;
    else if (op.op === 'key') {
      if (op.keys === 'Backspace') out = out.slice(0, -1);
      else if (op.keys === 'Enter' || op.keys === 'Shift+Enter') out += '\n';
    }
  }
  return out;
}

// Total estimated duration of an op stream in ms.
export function estimateOpsMs(ops) {
  let total = 0;
  for (const op of ops) {
    if (op.op === 'pause') total += op.ms || 0;
    else total += (op.dwell || 0) + (op.delay || 0);
  }
  return total;
}

// ── Step normalization & pre-flight simulation ──
const ANCHOR_KEYS = ['after', 'before', 'below', 'replace'];
const AT_VALUES = new Set(['cursor', 'start', 'end']);

export function normalizeSteps(a = {}) {
  const rawSteps = Array.isArray(a.steps) ? a.steps : null;
  if (rawSteps) {
    if (rawSteps.length < 1 || rawSteps.length > STEP_MAX) {
      throw new Error(`INVALID_ARGUMENT: human_type steps must contain 1–${STEP_MAX} step objects. Nothing was changed.`);
    }
    if (a.text != null || a.markdown != null || a.replace != null || a.after != null || a.before != null || a.below != null) {
      throw new Error('INVALID_ARGUMENT: pass either steps:[...] or top-level text/markdown/anchor arguments, not both. Nothing was changed.');
    }
  }
  const list = rawSteps || [a];
  const steps = [];
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!s || typeof s !== 'object' || Array.isArray(s)) {
      throw new Error(`INVALID_ARGUMENT: steps[${i}] must be an object. Nothing was changed.`);
    }
    const anchors = ANCHOR_KEYS.filter((k) => s[k] != null && String(s[k]) !== '');
    if (anchors.length > 1) {
      throw new Error(`INVALID_ARGUMENT: steps[${i}] cannot combine ${anchors.join(' and ')}. Nothing was changed.`);
    }
    if (s.at != null && !AT_VALUES.has(s.at)) {
      throw new Error(`INVALID_ARGUMENT: steps[${i}].at must be "cursor", "start", or "end". Nothing was changed.`);
    }
    if (anchors.length && s.at != null) {
      throw new Error(`INVALID_ARGUMENT: steps[${i}] cannot combine ${anchors[0]} with at. Nothing was changed.`);
    }
    const hasText = s.text != null;
    const hasMd = s.markdown != null;
    if (hasText && hasMd) {
      throw new Error(`INVALID_ARGUMENT: steps[${i}] cannot have both text and markdown. Nothing was changed.`);
    }
    const isDelete = s.replace != null && String(s.replace) !== '' && hasText && String(s.text) === '';
    const isPauseOnly = !hasText && !hasMd && !anchors.length && Number(s.pause_ms) > 0;
    if (!hasText && !hasMd && !isPauseOnly) {
      throw new Error(`INVALID_ARGUMENT: steps[${i}] needs text, markdown, or pause_ms. Nothing was changed.`);
    }
    if (hasText && !String(s.text) && !isDelete && !s.clear) {
      throw new Error(`INVALID_ARGUMENT: steps[${i}].text is empty (use replace:"..." with text:"" to delete). Nothing was changed.`);
    }
    const pauseMs = s.pause_ms != null ? Math.max(0, Math.min(30000, Math.round(Number(s.pause_ms) || 0))) : 0;
    const prev = steps[i - 1];
    const sameField = prev && prev.ref === (s.ref ?? a.ref) && prev.target === (s.target ?? a.target) && prev.selector === (s.selector ?? a.selector);
    const prevWasAnchor = !!(prev && (prev.replace || prev.after || prev.before || prev.below));
    // After a back-edit (replace/after/before/below), a plain continuation step with no anchor
    // and no explicit `at` returns to the end of the document instead of typing into the middle
    // of the edited paragraph. Step 0 also inherits top-level `at` if given alongside `steps`.
    let resolvedAt = s.at || null;
    if (!anchors.length && !resolvedAt) {
      if (i === 0 && rawSteps && a.at && AT_VALUES.has(a.at)) resolvedAt = a.at;
      else if (sameField && prevWasAnchor) resolvedAt = 'end';
    }
    steps.push({
      ref: s.ref ?? a.ref,
      target: s.target ?? a.target,
      near: s.near ?? a.near,
      nth: s.nth ?? a.nth,
      selector: s.selector ?? a.selector,
      at: resolvedAt,
      after: s.after != null && String(s.after) !== '' ? String(s.after) : null,
      before: s.before != null && String(s.before) !== '' ? String(s.before) : null,
      below: s.below != null && String(s.below) !== '' ? String(s.below) : null,
      replace: s.replace != null && String(s.replace) !== '' ? String(s.replace) : null,
      occurrence: s.occurrence,
      in: s.in || null,
      clear: s.clear != null ? !!s.clear : (i === 0 ? !!a.clear : false),
      text: hasText ? String(s.text) : null,
      markdown: hasMd ? String(s.markdown) : null,
      pause_ms: pauseMs,
      submit: s.submit != null ? !!s.submit : (i === list.length - 1 ? !!a.submit : false),
    });
  }
  return steps;
}

// Find all case-insensitive occurrences of needle in haystack.
function findMatches(haystack, needle) {
  const h = haystack.toLowerCase(), n = needle.toLowerCase();
  if (!n) return [];
  const out = [];
  let pos = 0;
  while ((pos = h.indexOf(n, pos)) !== -1) {
    out.push({ start: pos, end: pos + needle.length });
    pos += Math.max(1, needle.length);
  }
  return out;
}

function pickMatch(matches, occurrence, label) {
  if (!matches.length) return { error: `${label} not found in the document text so far.` };
  if (occurrence != null && occurrence !== '') {
    const raw = String(occurrence).trim().toLowerCase();
    if (raw === 'last' || raw === '-1') return { match: matches[matches.length - 1] };
    const n = Math.floor(Number(raw));
    if (!(n >= 1 && n <= matches.length)) return { error: `${label} matched ${matches.length} time(s); occurrence ${occurrence} is out of range.` };
    return { match: matches[n - 1] };
  }
  if (matches.length > 1) return { error: `${label} matched ${matches.length} places; pass occurrence (1–${matches.length}) or a more specific phrase.` };
  return { match: matches[0] };
}

const normCompare = (s) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

// Simulates single-document steps in memory before typing starts.
// Catches broken back-edit anchors upfront and verifies expected_final convergence
// when the user supplied exact final text.
export function simulateSteps(steps, { initialText = null, expectedFinal = null } = {}) {
  const multiField = new Set(steps.map((s) => `${s.ref || ''}|${s.target || ''}|${s.selector || ''}`)).size > 1;
  if (multiField) return { ok: true, skipped: true };

  let buf = initialText != null ? String(initialText).replace(/\r\n?/g, '\n') : '';
  const hasKnownBase = initialText != null;
  let caret = buf.length;

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const insert = s.markdown != null ? stripMarkdown(s.markdown) : (s.text ?? '');
    if (s.clear) { buf = ''; caret = 0; }

    const anchor = s.replace || s.after || s.before || s.below;
    if (anchor) {
      const matches = findMatches(buf, anchor);
      // If we don't know the pre-existing page text and this anchor isn't in what we've
      // typed so far, it may be pre-existing text on the page — skip strict check unless expectedFinal is set.
      if (!matches.length && !hasKnownBase && !expectedFinal) {
        caret = buf.length;
        continue;
      }
      const picked = pickMatch(matches, s.occurrence, `steps[${i}] anchor "${anchor.slice(0, 48)}"`);
      if (picked.error) return { ok: false, step: i, error: `${picked.error} Nothing was changed.` };
      const { start, end } = picked.match;
      if (s.replace) {
        buf = buf.slice(0, start) + insert + buf.slice(end);
        caret = start + insert.length;
      } else if (s.before) {
        buf = buf.slice(0, start) + insert + buf.slice(start);
        caret = start + insert.length;
      } else if (s.after) {
        buf = buf.slice(0, end) + insert + buf.slice(end);
        caret = end + insert.length;
      } else if (s.below) {
        // Insert on the line below the matched question line.
        const lineEnd = buf.indexOf('\n', end);
        const at = lineEnd === -1 ? buf.length : lineEnd;
        const prefix = lineEnd === -1 ? '\n' : '\n';
        buf = buf.slice(0, at) + prefix + insert + buf.slice(at);
        caret = at + prefix.length + insert.length;
      }
    } else {
      if (s.at === 'start') caret = 0;
      else if (s.at === 'end') caret = buf.length;
      buf = buf.slice(0, caret) + insert + buf.slice(caret);
      caret += insert.length;
    }
  }

  if (expectedFinal != null && String(expectedFinal).trim()) {
    const got = normCompare(buf);
    const want = normCompare(expectedFinal);
    if (got !== want) {
      // Find first differing spot to help the model fix its steps cleanly.
      let diffAt = 0;
      while (diffAt < got.length && diffAt < want.length && got[diffAt] === want[diffAt]) diffAt++;
      const gotSnip = got.slice(Math.max(0, diffAt - 25), diffAt + 55);
      const wantSnip = want.slice(Math.max(0, diffAt - 25), diffAt + 55);
      return {
        ok: false,
        error: `Pre-flight check failed: your draft + revision steps do not converge to expected_final (first mismatch near "${gotSnip}" vs expected "${wantSnip}"). Fix the steps and retry. Nothing was changed.`,
      };
    }
  }

  return { ok: true, result: buf };
}
