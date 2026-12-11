// Model-declared postconditions (`expect`) for click, type, key, and batch steps.
// Validates strictly before dispatch (all keys declared, additionalProperties:false)
// and evaluates observed evidence after dispatch. Text checks require an
// absent-to-present transition so pre-existing text can never verify an input.
// An unmet expectation is a diagnostic report, never proof that the action failed.

const MAX_EXPECT_TEXT = 4000;
const STYLE_KEYS = ['bold', 'font', 'font_size', 'italic', 'paragraph_style', 'underline'];
const PARAGRAPH_STYLES = ['Normal text', 'Title', 'Subtitle', 'Heading 1', 'Heading 2', 'Heading 3', 'Heading 4', 'Heading 5', 'Heading 6'];

export const EXPECT_DIRECT_CHECKS = Object.freeze({
  click: Object.freeze(['dialog', 'pixel_changed', 'text_landed']),
  type: Object.freeze(['dialog', 'pixel_changed', 'text_landed']),
  key: Object.freeze(['dialog', 'pixel_changed', 'text_landed']),
  gdocs_write: Object.freeze(['export_contains']),
  gdocs_format: Object.freeze(['export_contains', 'toolbar_style']),
  gdocs_table: Object.freeze(['export_contains']),
});

export const EXPECT_BATCH_CHECKS = Object.freeze({
  click: Object.freeze(['dialog', 'text_landed']),
  type: Object.freeze(['dialog', 'text_landed']),
  key: Object.freeze(['dialog', 'text_landed']),
});

const TOOLBAR_STYLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  description: 'Expected Google Docs toolbar state after formatting',
  properties: {
    bold: { type: 'boolean' },
    font: { type: 'string' },
    font_size: { type: 'integer', minimum: 1, maximum: 400 },
    italic: { type: 'boolean' },
    paragraph_style: { type: 'string', enum: PARAGRAPH_STYLES },
    underline: { type: 'boolean' },
  },
};

export const EXPECT_PROPERTIES = Object.freeze({
  dialog: { type: 'string', enum: ['open', 'closed'], description: 'Expected dialog state after dispatch' },
  export_contains: { type: 'string', description: 'Exact substring absent before and present in Docs export after' },
  pixel_changed: { type: 'boolean', description: 'Require visual pixel change (true only; diagnostic)' },
  text_landed: { type: 'string', description: 'Exact case-sensitive substring absent before and present after' },
  toolbar_style: TOOLBAR_STYLE_SCHEMA,
});

export function expectSchemaFor(tool, { batch = false } = {}) {
  const keys = (batch ? EXPECT_BATCH_CHECKS[tool] : EXPECT_DIRECT_CHECKS[tool]) || ['dialog', 'text_landed'];
  const properties = {};
  for (const k of [...keys].sort()) properties[k] = EXPECT_PROPERTIES[k];
  return {
    type: 'object',
    additionalProperties: false,
    description: 'Optional postconditions checked after dispatch (diagnostic report, not proof of failure).',
    properties,
  };
}

export function expectBatchStepSchema() {
  const keys = ['dialog', 'text_landed'];
  const properties = {};
  for (const k of keys) properties[k] = EXPECT_PROPERTIES[k];
  return {
    type: 'object',
    additionalProperties: false,
    description: 'Optional postconditions for click/type/key steps',
    properties,
  };
}

function expectError(code, message) {
  return Object.assign(new Error(`${code}: ${message}`), { code });
}

// Strip constrained-decoder zero/empty placeholder values before validating.
export function cleanExpect(raw) {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v == null) continue;
    if (typeof v === 'string' && !v.trim()) continue;
    if (k === 'pixel_changed' && v === false) continue;
    out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

export function validateExpect(raw, tool, { batch = false } = {}) {
  if (raw == null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw expectError('BAD_EXPECT', 'expect must be an object with at least one expectation key.');
  }
  const supported = new Set((batch ? EXPECT_BATCH_CHECKS[tool] : EXPECT_DIRECT_CHECKS[tool]) || []);
  const keys = Object.keys(raw);
  if (!keys.length) throw expectError('BAD_EXPECT', 'expect must contain at least one expectation.');
  const out = {};
  for (const k of keys) {
    if (!Object.hasOwn(EXPECT_PROPERTIES, k)) {
      throw expectError('BAD_EXPECT', `expect.${k} is an unknown expectation key.`);
    }
    if (!supported.has(k)) {
      const avail = [...supported].join(', ') || 'none';
      throw expectError('EXPECT_UNSUPPORTED', `expect.${k} is not available on ${tool}${batch ? ' inside batch' : ''} (available: ${avail}); nothing was dispatched.`);
    }
    const v = raw[k];
    if (k === 'text_landed' || k === 'export_contains') {
      if (typeof v !== 'string' || !v.trim() || v.length > MAX_EXPECT_TEXT) {
        throw expectError('BAD_EXPECT', `expect.${k} must be a non-whitespace string of at most ${MAX_EXPECT_TEXT} characters.`);
      }
      out[k] = v;
    } else if (k === 'dialog') {
      if (v !== 'open' && v !== 'closed') {
        throw expectError('BAD_EXPECT', 'expect.dialog must be "open" or "closed".');
      }
      out[k] = v;
    } else if (k === 'pixel_changed') {
      if (v !== true) {
        throw expectError('BAD_EXPECT', 'expect.pixel_changed must be true; unchanged pixels cannot prove an action outcome.');
      }
      out[k] = true;
    } else if (k === 'toolbar_style') {
      if (!v || typeof v !== 'object' || Array.isArray(v) || !Object.keys(v).length) {
        throw expectError('BAD_EXPECT', 'expect.toolbar_style must be a non-empty object.');
      }
      const st = {};
      for (const sk of Object.keys(v)) {
        if (!STYLE_KEYS.includes(sk)) throw expectError('BAD_EXPECT', `expect.toolbar_style.${sk} is unknown.`);
        const sv = v[sk];
        if (sk === 'paragraph_style') {
          if (!PARAGRAPH_STYLES.includes(sv)) throw expectError('BAD_EXPECT', `expect.toolbar_style.paragraph_style must be one of ${PARAGRAPH_STYLES.join(', ')}.`);
          st[sk] = sv;
        } else if (sk === 'font_size') {
          if (!Number.isInteger(sv) || sv < 1 || sv > 400) throw expectError('BAD_EXPECT', 'expect.toolbar_style.font_size must be an integer 1–400.');
          st[sk] = sv;
        } else if (sk === 'font') {
          if (typeof sv !== 'string' || !sv.trim()) throw expectError('BAD_EXPECT', 'expect.toolbar_style.font must be a non-empty string.');
          st[sk] = sv.trim();
        } else {
          if (typeof sv !== 'boolean') throw expectError('BAD_EXPECT', `expect.toolbar_style.${sk} must be a boolean.`);
          st[sk] = sv;
        }
      }
      out[k] = st;
    }
  }
  return out;
}

// Evaluate declared expectations against before/after evidence.
export function evaluateExpect(expect, ev = {}) {
  if (!expect) return null;
  const checks = [];
  if (expect.text_landed != null) {
    const want = expect.text_landed;
    const before = typeof ev.beforeText === 'string' ? ev.beforeText : null;
    const after = typeof ev.afterText === 'string' ? ev.afterText : null;
    if (before == null || after == null) {
      checks.push({ key: 'text_landed', met: false, status: 'unknown', detail: `"${want}" could not be checked (page text unavailable)` });
    } else if (before.includes(want)) {
      checks.push({ key: 'text_landed', met: false, status: 'preexisting', detail: `"${want}" was already present before the action (pre-existing text cannot verify input)` });
    } else if (after.includes(want)) {
      checks.push({ key: 'text_landed', met: true, status: 'met', detail: `"${want}" newly appeared` });
    } else {
      checks.push({ key: 'text_landed', met: false, status: 'missing', detail: `"${want}" did not appear after the action` });
    }
  }
  if (expect.export_contains != null) {
    const want = expect.export_contains;
    const before = typeof ev.beforeExport === 'string' ? ev.beforeExport : null;
    const after = typeof ev.afterExport === 'string' ? ev.afterExport : null;
    if (before == null || after == null) {
      checks.push({ key: 'export_contains', met: false, status: 'unknown', detail: `"${want}" could not be checked (export unavailable)` });
    } else if (before.includes(want)) {
      checks.push({ key: 'export_contains', met: false, status: 'preexisting', detail: `"${want}" was already in the document export before the action` });
    } else if (after.includes(want)) {
      checks.push({ key: 'export_contains', met: true, status: 'met', detail: `"${want}" newly appeared in export` });
    } else {
      checks.push({ key: 'export_contains', met: false, status: 'missing', detail: `"${want}" is not in the export after the action` });
    }
  }
  if (expect.dialog != null) {
    const open = !!ev.afterDialog;
    const met = expect.dialog === 'open' ? open : !open;
    checks.push({
      key: 'dialog',
      met,
      status: met ? 'met' : 'mismatch',
      detail: `expected dialog ${expect.dialog}, observed ${open ? 'open' : 'closed'}`,
    });
  }
  if (expect.pixel_changed === true) {
    const px = ev.pixelChanged;
    if (px === true) {
      checks.push({ key: 'pixel_changed', met: true, status: 'met', detail: 'pixels changed (diagnostic)' });
    } else if (px === false) {
      checks.push({ key: 'pixel_changed', met: false, status: 'unchanged', detail: 'pixel_changed=false (diagnostic only)' });
    } else {
      checks.push({ key: 'pixel_changed', met: false, status: 'unknown', detail: 'pixel_changed=null (no compatible baseline or view skipped)' });
    }
  }
  if (expect.toolbar_style) {
    const obs = ev.toolbarStyle || null;
    if (!obs) {
      checks.push({ key: 'toolbar_style', met: false, status: 'unknown', detail: 'toolbar state unavailable' });
    } else {
      const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
      const misses = [];
      for (const [k, want] of Object.entries(expect.toolbar_style)) {
        const got = obs[k];
        const ok = typeof want === 'string'
          ? (got != null && [norm(want), norm(want) + ' text'].includes(norm(got)))
          : got === want;
        if (!ok) misses.push(`${k}: want ${JSON.stringify(want)}, got ${JSON.stringify(got ?? null)}`);
      }
      checks.push({
        key: 'toolbar_style',
        met: misses.length === 0,
        status: misses.length === 0 ? 'met' : 'mismatch',
        detail: misses.length === 0 ? 'all requested toolbar attributes match' : misses.join('; '),
      });
    }
  }
  const allMet = checks.every((c) => c.met);
  return { allMet, checks };
}

export function formatExpectReport(result) {
  if (!result || !result.checks.length) return '';
  const met = result.checks.filter((c) => c.met);
  const unmet = result.checks.filter((c) => !c.met);
  const lines = [];
  if (met.length) lines.push(`Expectations met: ${met.map((c) => `${c.key} (${c.detail})`).join('; ')}.`);
  if (unmet.length) lines.push(`Expectations unmet: ${unmet.map((c) => `${c.key}: ${c.detail}`).join('; ')}. (Unmet expectation is diagnostic only, not proof the action failed.)`);
  return '\n' + lines.join('\n');
}
