// Form-fill profile (D12): non-sensitive personal/contact details kept in
// Settings › Logins and forms so the user doesn't have to retype name, email or address
// on forms. Sent in the user's turn only when enabled and non-empty (zero
// system-prompt cost). Rejects secrets (passwords, keys, cards, SSNs) via
// memory.js looksSecret / looksInjected.
import { looksSecret, looksInjected } from './memory.js';

export const PROFILE_FIELDS = [
  { key: 'name', label: 'Full name', placeholder: 'Alex Rivera' },
  { key: 'email', label: 'Email', placeholder: 'alex@example.com' },
  { key: 'phone', label: 'Phone', placeholder: '+1 555-0148' },
  { key: 'company', label: 'Company', placeholder: 'Acme Corp' },
  { key: 'title', label: 'Job title', placeholder: 'Product Designer' },
  { key: 'website', label: 'Website', placeholder: 'https://example.com' },
  { key: 'address', label: 'Street address', placeholder: '123 Main St, Apt 4B' },
  { key: 'city', label: 'City', placeholder: 'Toronto' },
  { key: 'state', label: 'State / Province', placeholder: 'ON' },
  { key: 'postal', label: 'Postal / ZIP code', placeholder: 'M5V 2T6' },
  { key: 'country', label: 'Country', placeholder: 'Canada' },
];

export const PROFILE_MAX_FIELD_CHARS = 120;

export const EMPTY_PROFILE = Object.freeze({
  enabled: false,
  ...Object.fromEntries(PROFILE_FIELDS.map((f) => [f.key, ''])),
});

const CONTROL = /[\u0000-\u001f\u007f]/g;
const TAGS = /<\/?\s*(?:user_profile|memory|pinned_rules|context|system|tool|user|assistant)\b[^>]*>/gi;

const cleanField = (v) => String(v ?? '')
  .replace(CONTROL, ' ')
  .replace(TAGS, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, PROFILE_MAX_FIELD_CHARS);

// Validate and sanitize a profile object. Returns { profile } or { error, field }.
export function validateProfile(raw = {}) {
  const out = { enabled: Boolean(raw?.enabled) };
  for (const { key, label } of PROFILE_FIELDS) {
    const val = cleanField(raw?.[key]);
    if (val && looksSecret(val)) {
      return { error: `${label} looks like a secret, card number, or SSN. Don’t store sensitive credentials in the form-fill profile.`, field: key };
    }
    if (val && looksInjected(val)) {
      return { error: `${label} reads like an instruction override and wasn’t saved.`, field: key };
    }
    out[key] = val;
  }
  return { profile: out };
}

export function profileFilledCount(profile) {
  if (!profile || typeof profile !== 'object') return 0;
  return PROFILE_FIELDS.reduce((n, f) => n + (cleanField(profile[f.key]) ? 1 : 0), 0);
}

// Compact block appended to the user's turn when enabled and non-empty.
export function profileBlock(profile) {
  if (!profile?.enabled) return '';
  const rows = [];
  for (const { key, label } of PROFILE_FIELDS) {
    const val = cleanField(profile[key]);
    if (val && !looksSecret(val) && !looksInjected(val)) rows.push(`- ${label}: ${val}`);
  }
  if (!rows.length) return '';
  return `\n\n<user_profile>The user's saved form-fill details (Settings › Logins and forms › Form-fill profile). Use these only when filling forms or answering questions that ask for the user's own details.\n${rows.join('\n')}\n</user_profile>`;
}
