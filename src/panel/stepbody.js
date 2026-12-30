// What a finished step shows when it is opened: the call's input, what the tool
// thought along the way (the expert), and its result. The panel builds this
// when a step is first opened, not when it finishes: a run of 80 steps would
// otherwise put 80 results (up to 6,000 characters each) into the page for the
// browser to lay out and keep, nearly all of them never looked at.
import { fa } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const STEP_RESULT_CHARS = 6000;

function stepInput(name, args) {
  if (!args || !Object.keys(args).length) return '';
  const raw = `<pre>${esc(JSON.stringify(args, null, 1))}</pre>`;
  const input = '<span class="k">Input</span>' + raw;
  if (name !== 'consult') return input;

  // Keep the exact call available, including crop coordinates and selectors.
  const questions = [args.question].concat(args.questions || []).filter((q) => typeof q === 'string' && q.trim());
  if (!questions.length) return input;
  const multiple = questions.length > 1;
  const prompt = multiple
    ? `<ol>${questions.map((q) => `<li dir="auto">${esc(q)}</li>`).join('')}</ol>`
    : `<div dir="auto">${esc(questions[0])}</div>`;
  const shots = Array.isArray(args.screenshots) ? args.screenshots.length : 0;
  const info = [
    args.last_view && `${fa('image')}Last view`,
    shots && `${fa('camera')}${shots} screenshot${shots === 1 ? '' : 's'}`,
    (args.page_text || args.text_selector) && `${fa('file-lines')}Page text`,
    ['low', 'medium', 'high'].includes(args.effort) && `${fa('brain')}${args.effort[0].toUpperCase() + args.effort.slice(1)} effort`,
  ].filter(Boolean);
  const context = args.context ? `<span class="k">Context</span><div dir="auto">${esc(args.context)}</div>` : '';
  const meta = info.length ? `<div class="expert-info">${info.map((item) => `<span>${item}</span>`).join('')}</div>` : '';
  return `<details class="expert-input">
    <summary class="k">${fa('comment')}${multiple ? 'Questions' : 'Question'}<span>JSON${fa('chevron-right')}</span></summary>
    ${raw}
  </details><div class="expert-prompt"><div class="expert-copy">${prompt}${context}</div>${meta}</div>`;
}

export function stepBodyHtml({ name, ok, cancelled, args, result, reasoning } = {}) {
  const section = (label, icon, text) => {
    if (!text) return '';
    if (name !== 'consult') return `<span class="k">${label}</span><pre>${esc(text)}</pre>`;
    return `<span class="k expert-heading${label === 'Error' ? ' error' : ''}">${fa(icon)}${label}</span><div class="expert-copy" dir="auto">${esc(text)}</div>`;
  };
  const body = stepInput(name, args) + section('Thinking', 'brain', reasoning);
  if (cancelled) return body + `<div class="step-stopped">${fa('circle-slash')}You stopped the agent.</div>`;
  const answer = result?.length > STEP_RESULT_CHARS ? result.slice(0, STEP_RESULT_CHARS) + '\n…' : result;
  return body + (ok ? section(name === 'consult' ? 'Answer' : 'Result', 'comment-pen', answer) : section('Error', 'circle-alert', answer));
}
