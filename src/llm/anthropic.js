// Anthropic Messages API, spoken from the OpenAI-style messages the rest of the
// panel keeps. toAnthropic() turns a chat-completions request body into a Messages
// request; anthropicParser() turns Messages stream events back into the assembled
// assistant message. Pure functions, no network.

const FORMAT = 'anthropic-claude-v1';
const STOP = { end_turn: 'stop', stop_sequence: 'stop', tool_use: 'tool_calls', max_tokens: 'length', pause_turn: 'stop' };

const safeJson = (s) => { try { const v = JSON.parse(s || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };

function imageBlock(url) {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(url || '');
  return m
    ? { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } }
    : { type: 'image', source: { type: 'url', url } };
}

// OpenAI content (string or parts) → Messages content blocks.
function blocksOf(content) {
  if (content == null || content === '') return [];
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  const out = [];
  for (const p of content) {
    if (p?.type === 'text') {
      if (p.text) out.push({ type: 'text', text: p.text, ...(p.cache_control ? { cache_control: p.cache_control } : {}) });
    } else if (p?.type === 'image_url') {
      out.push({ ...imageBlock(p.image_url?.url), ...(p.cache_control ? { cache_control: p.cache_control } : {}) });
    }
  }
  return out;
}

// Thinking blocks the model produced earlier must go back unchanged. They are
// stored in OpenRouter's reasoning_details shape; only ones from Claude qualify.
function thinkingBlocks(details) {
  const out = [];
  for (const d of details || []) {
    if (d.format !== FORMAT) continue;
    if (d.type === 'reasoning.text' && d.signature) out.push({ type: 'thinking', thinking: d.text || '', signature: d.signature });
    else if (d.type === 'reasoning.encrypted' && d.data) out.push({ type: 'redacted_thinking', data: d.data });
  }
  return out;
}

export function toAnthropic(body, { effort } = {}) {
  const system = [];
  const turns = [];
  const push = (role, blocks) => {
    if (!blocks.length) return;
    const last = turns.at(-1);
    if (last?.role === role) last.content.push(...blocks); else turns.push({ role, content: [...blocks] });
  };
  for (const m of body.messages || []) {
    if (m.role === 'system') system.push(...blocksOf(m.content));
    else if (m.role === 'user') push('user', blocksOf(m.content));
    else if (m.role === 'assistant') {
      const blocks = [...thinkingBlocks(m.reasoning_details), ...blocksOf(m.content)];
      for (const tc of m.tool_calls || []) blocks.push({ type: 'tool_use', id: tc.id, name: tc.function?.name, input: safeJson(tc.function?.arguments) });
      push('assistant', blocks);
    } else if (m.role === 'tool') {
      const inner = blocksOf(m.content);
      // Breakpoints sit on the result itself rather than on its nested text.
      const mark = inner.find((b) => b.cache_control)?.cache_control;
      for (const b of inner) delete b.cache_control;
      push('user', [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: inner.length ? inner : '', ...(mark ? { cache_control: mark } : {}) }]);
    }
  }
  const req = { model: body.model, max_tokens: body.max_tokens || 8192, messages: turns, stream: true };
  if (system.length) req.system = system;
  if (body.tools?.length) {
    req.tools = body.tools.map((t) => ({ name: t.function.name, description: t.function.description || '', input_schema: t.function.parameters || { type: 'object', properties: {} } }));
    if (body.tool_choice === 'none') req.tool_choice = { type: 'none' };
    else req.tool_choice = { type: 'auto', ...(body.parallel_tool_calls === false ? { disable_parallel_tool_use: true } : {}) };
  }
  // Claude's effort levels are low, medium, high and max; the finer and the
  // "off" levels map onto them (off leaves it unset).
  const want = effort ?? body.reasoning?.effort;
  const level = { minimal: 'low', xhigh: 'high' }[want] || want;
  if (level && !['auto', 'none', 'off'].includes(level)) req.output_config = { effort: level };
  return req;
}

// An error inside a stream names its class but carries no status: the one it has
// as a response. Without it a refused request looked like a dropped connection and
// was sent again.
const ERROR_STATUS = {
  invalid_request_error: 400, authentication_error: 401, billing_error: 402, permission_error: 403, not_found_error: 404,
  request_too_large: 413, rate_limit_error: 429, api_error: 500, timeout_error: 504, overloaded_error: 529,
};
// Builds the stream consumer. h = { onText(full), onReasoning(full), onToolStart(i, name), onToolReady(i, call) }.
// event(j) takes one parsed SSE event; result() returns what complete() resolves with
// (minus timing). Throws through `fail(message, status)` on stream errors.
export function anthropicParser(h = {}, fail = (m) => new Error(m)) {
  const msg = { role: 'assistant', content: '', tool_calls: [] };
  const details = [];
  const open = new Map();
  // Thinking blocks that streamed to their end (their signature is whole).
  const whole = new WeakSet();
  let ended = false, reasoning = '', finish = null, id = null, model = null, refusal = false;
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const take = (u) => {
    if (!u) return;
    for (const k of Object.keys(usage)) if (Number.isFinite(u[k])) usage[k] = u[k];
  };
  return {
    event(j) {
      switch (j.type) {
        case 'message_start':
          id = j.message?.id ?? id; model = j.message?.model ?? model; take(j.message?.usage);
          break;
        case 'content_block_start': {
          const b = j.content_block || {};
          const st = { type: b.type };
          if (b.type === 'text' && b.text) { msg.content += b.text; h.onText?.(msg.content, b.text); }
          else if (b.type === 'tool_use') {
            st.i = msg.tool_calls.length;
            const call = { id: b.id, type: 'function', function: { name: b.name, arguments: '' } };
            msg.tool_calls.push(call);
            st.call = call;
            h.onToolStart?.(st.i, b.name);
          } else if (b.type === 'thinking') {
            st.detail = { type: 'reasoning.text', text: b.thinking || '', signature: b.signature || '', format: FORMAT, index: details.length };
            details.push(st.detail);
          } else if (b.type === 'redacted_thinking') {
            const d = { type: 'reasoning.encrypted', data: b.data, format: FORMAT, index: details.length };
            details.push(d);
            whole.add(d);
          }
          open.set(j.index, st);
          break;
        }
        case 'content_block_delta': {
          const d = j.delta || {}, st = open.get(j.index);
          if (d.type === 'text_delta') { msg.content += d.text; h.onText?.(msg.content, d.text); }
          else if (d.type === 'thinking_delta' && st?.detail) { st.detail.text += d.thinking; reasoning += d.thinking; h.onReasoning?.(reasoning); }
          else if (d.type === 'signature_delta' && st?.detail) st.detail.signature += d.signature;
          else if (d.type === 'input_json_delta' && st?.call) st.call.function.arguments += d.partial_json;
          break;
        }
        case 'content_block_stop': {
          const st = open.get(j.index);
          if (st?.call) {
            if (!st.call.function.arguments.trim()) st.call.function.arguments = '{}';
            h.onToolReady?.(st.i, st.call);
          }
          if (st?.detail) whole.add(st.detail);
          open.delete(j.index);
          break;
        }
        case 'message_delta':
          if (j.delta?.stop_reason) { finish = STOP[j.delta.stop_reason] || j.delta.stop_reason; refusal = j.delta.stop_reason === 'refusal'; }
          take(j.usage);
          break;
        case 'message_stop': ended = true; break;
        case 'error':
          throw fail(`Provider error: ${j.error?.message || 'unknown'}`.slice(0, 400), ERROR_STATUS[j.error?.type] || 0);
        default: break;
      }
    },
    // What arrived before a stream broke (tool calls whose arguments completed are kept by the caller).
    // Thinking that finished goes with it: the calls it led to are refused without it.
    partial() {
      const out = { role: 'assistant', content: msg.content, tool_calls: msg.tool_calls.filter(Boolean) };
      const kept = details.filter((d) => d && whole.has(d) && (d.type === 'reasoning.encrypted' ? !!d.data : !!d.signature));
      if (kept.length) out.reasoning_details = kept;
      return out;
    },
    result() {
      // Cut off before its end: a tool call or thinking block may be half there, and
      // unsigned thinking is refused when it is sent back.
      if (!ended && !finish) throw fail('The connection ended before the reply did', 0);
      if (refusal) throw fail('The model declined this request (safety refusal).', 400);
      const calls = msg.tool_calls.filter(Boolean);
      const out = { role: 'assistant', content: msg.content };
      if (calls.length) out.tool_calls = calls;
      const clean = details.filter((d) => d && whole.has(d));
      if (clean.length) out.reasoning_details = clean;
      const prompt = usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens;
      return {
        msg: out, reasoning, finish, id, model,
        usage: { prompt_tokens: prompt, completion_tokens: usage.output_tokens, total_tokens: prompt + usage.output_tokens, cached_tokens: usage.cache_read_input_tokens, cache_write_tokens: usage.cache_creation_input_tokens },
      };
    },
  };
}
