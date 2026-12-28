// "Test connection" for a custom OpenAI-compatible endpoint (Ollama, LM Studio,
// vLLM…): asks its /models list and reports what it found, including whether
// the models say they take tools, where the server reports that at all.

// Tool support as a model entry states it: OpenRouter-style supported_parameters,
// or a capabilities list (LM Studio says "tool_use", others "tools" or
// "function_calling"). null when the entry doesn't say.
export function toolSupport(m = {}) {
  const lists = [m.supported_parameters, m.capabilities, m.features].filter(Array.isArray);
  if (!lists.length) return null;
  return lists.some((l) => l.some((x) => /^(tools?|tool_use|tool_calling|function_calling|functions)$/i.test(String(x))));
}

// What a /models response says, in one or two lines for the provider card.
export function endpointReport(json) {
  const data = Array.isArray(json?.data) ? json.data : Array.isArray(json?.models) ? json.models : Array.isArray(json) ? json : [];
  const ids = data.map((m) => m?.id || m?.name || m?.model).filter(Boolean);
  if (!ids.length) return { ok: true, models: 0, text: 'Reached it, but it lists no models. Type a model id in the picker to use one anyway.' };
  const said = data.map(toolSupport);
  const yes = said.filter((v) => v === true).length, no = said.filter((v) => v === false).length;
  const shown = ids.slice(0, 4).join(', ') + (ids.length > 4 ? `, +${ids.length - 4} more` : '');
  const tools = yes || no
    ? no && !yes ? 'None say they take tools: TuffAgent needs tool calling, so pick a model that has it.'
      : no ? `${yes} say they take tools, ${no} don’t (TuffAgent needs tool calling).` : 'They say they take tools.'
    : 'It doesn’t say which take tools; TuffAgent needs a model with tool calling.';
  return { ok: true, models: ids.length, tools: yes ? 'yes' : no ? 'no' : 'unknown', text: `Reached it: ${ids.length} model${ids.length === 1 ? '' : 's'} (${shown}). ${tools}` };
}

const looksOllama = (base) => /:11434(\/|$)/.test(base) || /ollama/i.test(base);
export const OLLAMA_NOTE = 'Ollama: if the browser is refused (403 or a failed fetch), set OLLAMA_ORIGINS=chrome-extension://*,moz-extension://* and restart Ollama.';

// Fetches base/models. Returns endpointReport's result, or { ok: false, text }.
export async function probeEndpoint(base, key = '', fetchFn = globalThis.fetch) {
  base = String(base || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) return { ok: false, text: 'Set the base URL first, e.g. http://localhost:11434/v1.' };
  let r;
  try { r = await fetchFn(`${base}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {} }); }
  catch (e) {
    return { ok: false, text: `Couldn’t reach ${base}: ${e?.message || e}.${looksOllama(base) ? ` ${OLLAMA_NOTE}` : ' Is the server running, and does it allow requests from the browser (CORS)?'}` };
  }
  if (!r.ok) {
    const hint = r.status === 401 || r.status === 403
      ? looksOllama(base) && r.status === 403 ? ` ${OLLAMA_NOTE}` : ' Check the API key.'
      : r.status === 404 ? ' The base URL usually ends in /v1.' : '';
    return { ok: false, text: `${base}/models answered ${r.status}.${hint}` };
  }
  let json;
  try { json = await r.json(); } catch { return { ok: false, text: `${base}/models didn’t return JSON. The base URL usually ends in /v1.` }; }
  return endpointReport(json);
}
