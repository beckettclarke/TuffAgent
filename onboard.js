// First-run setup: the screens, in order, and the models each one suggests.
// Pure data and helpers; the panel (sidepanel.js) draws the screens and saves
// what is chosen. A setup left part-way (the panel closed after a provider was
// connected) resumes at the screen it reached, kept as "setupStep" in local storage.

export const SETUP_STEPS = [
  { id: 'model', label: 'Model' },
  { id: 'expert', label: 'Expert' },
  { id: 'limits', label: 'Spend limits' },
  { id: 'safety', label: 'Safety' },
  { id: 'tabs', label: 'Tab access' },
  { id: 'ready', label: 'Good to know' },
];
export const LAST_STEP = SETUP_STEPS.length - 1;

// Main models offered on the first screen. The first is selected; `best` gets the trophy.
const MAIN = {
  openrouter: [
    { id: 'deepseek/deepseek-v4.1-flash-1017', name: 'DeepSeek V4.1 Flash 1017', best: true },
    { id: 'openai/gpt-6-luna', name: 'GPT-6 Luna' },
    { id: 'anthropic/claude-haiku-5.5', name: 'Claude Haiku 5.5' },
  ],
};
// Experts: stronger (and dearer) models the agent can ask on hard steps.
const EXPERT = {
  openrouter: [
    { id: 'openai/gpt-6.2-sol', name: 'GPT-6.2 Sol' },
    { id: 'anthropic/claude-opus-5.5', name: 'Claude Opus 5.5' },
    { id: 'google/gemini-4-neon', name: 'Gemini 4 Neon' },
  ],
  anthropic: [
    { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
    { id: 'claude-fable-5-2', name: 'Claude Fable 5.2' },
    { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
  ],
  openai: [{ id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol' }, { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra' }],
};
const NAMES = {
  'claude-haiku-5-5': 'Claude Haiku 5.5', 'claude-sonnet-5-5': 'Claude Sonnet 5.5', 'claude-opus-5-5': 'Claude Opus 5.5',
  'claude-fable-5-2': 'Claude Fable 5.2', 'gpt-6.1-terra': 'GPT-6.1 Terra', 'gpt-6.1-sol': 'GPT-6.1 Sol', 'kimi-k3': 'Kimi K3',
  'gemini-3.8-flash': 'Gemini 3.8 Flash', 'gemini-4-neon': 'Gemini 4 Neon', 'qwen3.8-flash': 'Qwen3.8 Flash', 'deepseek-v4.1-flash': 'DeepSeek V4.1 Flash', 'subq-savant-latest': 'SubQ Savant',
  'subq-savant-1.4': 'SubQ Savant 1.4',
};

// Up to three { id, name, best? } for a provider: its own list for this role, else
// the provider's suggested ids. None for a provider with nothing to suggest (custom).
export function setupModels(backend, role = 'main', backends = {}) {
  const own = (role === 'expert' ? EXPERT : MAIN)[backend];
  if (own) return own.slice(0, 3);
  return (backends[backend]?.suggest || []).slice(0, 3).map((id) => ({ id, name: NAMES[id] || id }));
}

// The step to resume at, from what was stored: 1..LAST_STEP, or null for none.
export function resumeStep(v) {
  const n = Math.round(+v);
  return Number.isFinite(n) && n >= 1 && n <= LAST_STEP ? n : null;
}

// Where a dot may take you: any screen already reached, never past the first
// screen until a provider is connected.
export const canJump = (to, reached, connected) => to >= 0 && to <= reached && (to === 0 || connected);
