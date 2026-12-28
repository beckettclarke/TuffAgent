// The slash palette: what opens above the composer when the message starts
// with "/". This module only decides which commands match a draft; the panel
// draws the menu and runs them. /pin, /unpin and /rules with text after them
// are parsed by rules.js.
export const COMMANDS = [
  { id: 'new', icon: 'plus', desc: 'Start a new chat' },
  { id: 'model', icon: 'microchip', desc: 'Choose the model and reasoning' },
  { id: 'run', icon: 'bookmark', desc: 'Send a saved prompt', arg: 'name, slot=value' },
  { id: 'pin', icon: 'thumbtack', desc: 'Pin a rule for this chat', arg: 'rule' },
  { id: 'unpin', icon: 'thumbtack-slash', desc: 'Remove a pinned rule', arg: 'n | all | words' },
  { id: 'rules', icon: 'list-ul', desc: 'Show this chat’s pinned rules' },
  { id: 'attach', icon: 'paperclip', desc: 'Attach a file (style guide, notes) to this chat' },
  { id: 'mode', icon: 'browsers', desc: 'Change permission and tab access' },
  { id: 'history', icon: 'clock-rotate-left', desc: 'Open past chats' },
  { id: 'export', icon: 'file-export', desc: 'Export this chat’s log' },
  { id: 'markdown', icon: 'file-lines', desc: 'Export this chat as Markdown' },
  { id: 'explain', icon: 'chart-simple', desc: 'Explain this chat’s runs: time, failures, screenshots, cost' },
  { id: 'settings', icon: 'sliders', desc: 'Open settings' },
];

// The prefix a draft is filtering by ('' for a bare "/"), or null when it is
// ordinary text. Only a lone leading slash and a name count: "/", "/pi" and
// "/pin" do; "/pin x", "/usr/local" and "a /pin" don't. Names may carry digits
// and dashes after the first letter (saved prompts: "/weekly-report").
export function slashQuery(text) {
  const m = /^\/([a-z][a-z0-9-]{0,31})?$/i.exec(String(text ?? ''));
  return m ? (m[1] || '').toLowerCase() : null;
}

// Commands whose name starts with the prefix, in menu order, then the user's
// saved prompts (prompts.js matchPrompts rows) that do.
export function matchSlash(query, saved = []) {
  const q = String(query ?? '').toLowerCase();
  return [...COMMANDS.filter((c) => c.id.startsWith(q)), ...(saved || []).filter((c) => c.id.startsWith(q))];
}

// The command a whole draft names exactly ("/new", "/Model "), for when it is
// sent without picking from the menu. Commands with an `arg` then just fill
// the composer for the rest, as a saved prompt does.
export function exactSlash(text, saved = []) {
  const m = /^\/([a-z][a-z0-9-]*)\s*$/i.exec(String(text ?? ''));
  if (!m) return null;
  const id = m[1].toLowerCase();
  return COMMANDS.find((c) => c.id === id) || (saved || []).find((c) => c.id === id) || null;
}

// Move a selection by `d` rows, wrapping at both ends.
export const wrapIndex = (i, n, d) => (n > 0 ? (((i + d) % n) + n) % n : 0);
