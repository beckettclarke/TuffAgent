// What a finished step shows when it is opened: the call's input, what the tool
// thought along the way (the expert), and its result. The panel builds this
// when a step is first opened, not when it finishes: a run of 80 steps would
// otherwise put 80 results (up to 6,000 characters each, wrapped in <pre>) into
// the page for the browser to lay out and keep, nearly all of them never looked at.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// The thinking as the running chip shows it: a few plain lines. Summaries come as
// sections, "**Heading**\n\ntext", which can follow one another with no break between.
export function peekText(reasoning) {
  return String(reasoning ?? '')
    .replace(/\*\*([^*\n]+)\*\*(?=\s*(?:\n|$))/g, '\n$1\n')
    .replace(/\*\*/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[ \t]*\n\s*/g, '\n')
    .trim();
}

export const STEP_RESULT_CHARS = 6000;

export function stepBodyHtml({ ok, args, result, reasoning } = {}) {
  const argStr = args && Object.keys(args).length ? JSON.stringify(args, null, 1) : '';
  return (argStr ? `<span class="k">Input</span><pre>${esc(argStr)}</pre>` : '') +
    (reasoning ? `<span class="k">Thinking</span><pre>${esc(reasoning)}</pre>` : '') +
    (result ? `<span class="k">${ok ? 'Result' : 'Error'}</span><pre>${esc(result.length > STEP_RESULT_CHARS ? result.slice(0, STEP_RESULT_CHARS) + '\n…' : result)}</pre>` : '');
}
