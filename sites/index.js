// Site packs: extra tools and prompt notes for one site, offered to the model
// only once a matching page is open in the chat, so other sites keep a lean
// tool list. A pack is { id, title, match(url), prompt, tools, icon(name, args), preLabel(name, args), exec(name, args, api) },
// plus optional finalCheck (a read tool run once before the agent's final answer),
// opening (a read tool whose result opens a run that starts on the site),
// parts (tools offered only when the request points at them, see packTools)
// and selection(api, tabId) (what a click on the page selected, for canvas apps).
import { CAN_DEBUG } from '../src/panel/compat.js';
import gdocs from './gdocs.js';
import gsheets from './gsheets.js';
import gslides from './gslides.js';
import github from './github.js';
import gmail from './gmail.js';
import notion from './notion.js';
import canva from './canva.js';

// Every pack tool works on the current tab, or on the one named by tab_id. Said here for
// the packs that leave it out of their own lists; keys stay in alphabetical order.
const TAB_ID = { type: 'integer', description: 'Tab id; default the current tab' };
const withTabId = (pack) => ({
  ...pack,
  tools: pack.tools.map((t) => {
    const { name, description, parameters: p } = t.function;
    if (p.properties.tab_id) return t;
    const properties = Object.fromEntries(Object.entries({ ...p.properties, tab_id: TAB_ID }).sort(([a], [b]) => (a < b ? -1 : 1)));
    return { ...t, function: { name, description, parameters: { ...p, properties } } };
  }),
});

// Without the DevTools protocol (Firefox), the apps drawn on a canvas and Canva take no input an
// extension can send: those packs only read there. The others are ordinary pages, and work whole.
function readOnly(pack) {
  const tools = pack.tools.filter((t) => t.function.name === `${pack.id}_read`), name = tools[0].function.name;
  const { parts, selection, ...rest } = pack;
  return { ...rest, tools, prompt: `${pack.title}: ${name} reads it, exactly and in full; use it rather than screenshots. This browser has no tools for editing it. If the task needs an edit, try the ordinary page tools and read back with ${name}; when an edit doesn't land, say that editing here takes Chrome.` };
}
export const packsFor = (canDebug) => (canDebug ? [gdocs, gsheets, gslides, github, gmail, notion, canva]
  : [readOnly(gdocs), readOnly(gsheets), readOnly(gslides), github, gmail, notion, readOnly(canva)]).map(withTabId);
export const PACKS = packsFor(CAN_DEBUG);

const byTool = new Map(PACKS.flatMap((p) => p.tools.map((t) => [t.function.name, p])));
export const packOf = (toolName) => byTool.get(toolName);
export const packsForUrl = (url) => PACKS.filter((p) => p.match(String(url || '')));

// ── Tools offered in parts ──
// The tool list goes out with every call, ahead of everything else, so it has to stay
// the same for a whole run: a change makes the provider read the entire prompt again
// at full price. So what a pack leaves out is settled from the chat's own messages
// when the run starts, and what was left out stays reachable through one small tool,
// whose answers land at the end of the context.
// ask: what the user typed in this chat; null offers everything.
export function packTools(pack, ask = null) {
  if (!pack.parts || ask == null || pack.parts.all.test(ask)) return pack.tools;
  const held = Object.entries(pack.parts.tools).filter(([, p]) => !p.when.test(ask));
  // One left out saves less than the tool that stands in for it costs.
  if (held.length < 2) return pack.tools;
  const names = new Set(held.map(([n]) => n));
  return [...pack.tools.filter((t) => !names.has(t.function.name)), moreTool(pack, held)];
}
const moreTool = (pack, held) => ({
  type: 'function', function: {
    name: `${pack.id}_more`,
    description: `Runs ${pack.title} tools that are not listed separately: ${held.map(([n, p]) => `${n} (${p.does})`).join('; ')}. Give tool alone to get its arguments, then tool and args to run it.`,
    // A string: some providers refuse an object whose keys aren't declared.
    parameters: { type: 'object', properties: { tool: { type: 'string', enum: held.map(([n]) => n) }, args: { type: 'string', description: "The tool's arguments as a JSON object" } }, required: ['tool'] },
  },
});
const morePack = (name) => (/_more$/.test(name) ? PACKS.find((p) => p.parts && name === `${p.id}_more`) : undefined);
export const isMore = (name) => !!morePack(String(name));
const moreTarget = (name, a) => morePack(String(name))?.tools.find((t) => t.function.name === String(a?.tool ?? '').trim());
// gdocs_more({ args, tool }) → the call it stands for. Anything else, and a question
// about a tool's arguments, comes back as it was.
export function unwrapMore(name, a, parse = JSON.parse) {
  const t = moreTarget(name, a);
  if (!t || a.args == null || a.args === '') return [name, a];
  let args = a.args;
  if (typeof args === 'string') { try { args = parse(args); } catch { args = null; } }
  return args && typeof args === 'object' && !Array.isArray(args) ? [t.function.name, { ...args }] : [name, a];
}
// What the tool answers itself: one tool's arguments.
export function moreText(name, a) {
  const pack = morePack(String(name)), t = moreTarget(name, a);
  if (!t) throw new Error(`${name} runs these tools: ${Object.keys(pack.parts.tools).join(', ')}. Nothing was changed.`);
  const { name: n, description, parameters } = t.function;
  if (a.args != null && a.args !== '') throw new Error(`args is not a JSON object, so ${n} did not run. Nothing was changed. Its arguments: ${JSON.stringify(parameters)}`);
  return `${n}: ${description}\nArguments: ${JSON.stringify(parameters)}\nRun it with ${name}, tool "${n}" and args.`;
}
