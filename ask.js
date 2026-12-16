// The ask_user tool's questions and answers. The agent asks the user one or
// more questions, each with choices and an "Other" box the panel always adds,
// and the run waits for the answers. This module only checks the questions and
// words the answers for the model; tools.js runs the tool and the panel draws
// the card (sidepanel.js askCard).

export const ASK = { MAX_QUESTIONS: 4, MAX_OPTIONS: 6, QUESTION: 300, HEADER: 24, LABEL: 80, DESCRIPTION: 200, OTHER: 2000 };

const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
// The panel's own "Other" box covers these; a second one would be confusing.
const OTHERISH = /^(?:other|something else|none of (?:the|these|above)|none|custom|type your own)\b/i;

// One question from what models write: { question, header, options, multi_select }
// with options as strings or { label, description }, and the usual aliases.
function cleanQuestion(q, i) {
  if (typeof q === 'string') q = { question: q };
  if (!q || typeof q !== 'object') throw new Error(`Question ${i + 1} must be an object with question and options.`);
  const question = text(q.question ?? q.text ?? q.prompt ?? q.title, ASK.QUESTION);
  if (!question) throw new Error(`Question ${i + 1} has no question text.`);
  const raw = q.options ?? q.choices ?? q.answers ?? [];
  if (!Array.isArray(raw)) throw new Error(`Question ${i + 1}: options must be a list.`);
  const options = [];
  const seen = new Set();
  for (const o of raw) {
    const label = text(typeof o === 'object' && o ? o.label ?? o.value ?? o.text ?? o.title : o, ASK.LABEL);
    if (!label || OTHERISH.test(label) || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    const description = typeof o === 'object' && o ? text(o.description ?? o.detail, ASK.DESCRIPTION) : '';
    options.push(description ? { label, description } : { label });
  }
  if (options.length > ASK.MAX_OPTIONS) throw new Error(`Question ${i + 1} has ${options.length} options; give at most ${ASK.MAX_OPTIONS} (the user can type anything else).`);
  const header = text(q.header ?? q.label ?? q.short, ASK.HEADER);
  const multi = !!(q.multi_select ?? q.multiSelect ?? q.multiple ?? q.allow_multiple);
  return { question, ...(header ? { header } : {}), options, multi: multi && options.length > 1 };
}

// The call's questions, checked. Throws with a message for the model.
export function cleanQuestions(a = {}) {
  let list = a.questions ?? a.question_list;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { list = [list]; } }
  if (list == null && (a.question != null || a.options != null)) list = [a];
  if (list && !Array.isArray(list)) list = [list];
  if (!list?.length) throw new Error('ask_user needs questions: [{question, options: [{label, description}]}]. Nothing was asked.');
  if (list.length > ASK.MAX_QUESTIONS) throw new Error(`ask_user takes at most ${ASK.MAX_QUESTIONS} questions at once; ask the ones that matter most. Nothing was asked.`);
  try { return list.map(cleanQuestion); }
  catch (e) { throw new Error(`${e.message} Nothing was asked.`); }
}

// One answer: { picked: [labels], other: 'their own words' }. Valid when it says something.
export const answered = (ans) => !!(ans && ((ans.picked?.length) || String(ans.other ?? '').trim()));

// What the user chose, said in one line.
export function answerLine(ans) {
  const parts = (ans?.picked || []).map((l) => `“${l}”`);
  const other = String(ans?.other ?? '').trim();
  if (other) parts.push(`their own answer: “${other.slice(0, ASK.OTHER)}”`);
  return parts.join(', ') || '(no answer)';
}

// The tool result: each question with its answer, that the user skipped, or
// what they typed in the chat instead ({ reply }).
export function answerText(questions, answers) {
  if (answers?.reply != null) {
    return `The user didn't pick from the card; they replied in the chat instead: “${String(answers.reply).slice(0, ASK.OTHER)}”\nTake that as their answer to your question${questions.length > 1 ? 's' : ''} and go on.`;
  }
  if (!Array.isArray(answers)) {
    return 'The user skipped the question' + (questions.length > 1 ? 's' : '') + ' without answering. Don\'t ask again: go on with the most sensible choice and say which you made, or stop and say what you need.';
  }
  const lines = questions.map((q, i) => `${questions.length > 1 ? `${i + 1}. ` : ''}${q.question}\n   → ${answerLine(answers[i])}`);
  return `The user answered:\n${lines.join('\n')}\nGo on with these answers. Their own words are their choice, even where they differ from the options.`;
}
