// Replay script for scripts/bench-replay.mjs and scripts/bench-panel.mjs: a long
// run on a local page (e2e/fixtures/long-run.html), made to load the side panel
// itself rather than the tools. 66 rounds and a final answer; every reply
// streams about 1,000 characters of reasoning in token-sized pieces, every
// sixth a long markdown note (table, code fence, lists) beside its call, and the
// last a long report. Screenshots, page reads and searches fill the history
// (about 200 messages by the end). The calls are cheap and read-only apart from
// eleven clicks, which the page records; `passed` checks that record.
// `long-run-coarse` is the same run streamed in a few large pieces.
const call = (name, args) => ({ name, args });
const pad = (n) => String(n).padStart(2, '0');
export const ROUNDS = 66;

const WORDS = 'the page shows a table of readings and the queue below it so next check each row against its note then confirm the count before moving on because earlier values may have shifted after the last review and nothing else changed'.split(' ');
// The same text for the same round, every run.
function prose(seed, chars) {
  let s = seed * 2654435761 % 2147483647 || 7, out = '', line = 0;
  while (out.length < chars) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const w = WORDS[s % WORDS.length];
    out += (line ? ' ' : '') + (line ? w : w[0].toUpperCase() + w.slice(1));
    if (++line > 9 + (s % 7)) { out += s % 5 === 0 ? '.\n\n' : '.\n'; line = 0; }
  }
  return out.slice(0, chars).trimEnd() + '.';
}

// A note the way models write them: every block kind md.js knows.
export function longNote(k) {
  const rows = Array.from({ length: 8 }, (_, i) => `| Day ${pad(k + i)} | ${prose(k + i, 14).replace(/\W+$/, '')} | ${(k * 7 + i * 3) % 40 - 5} | ${30 + (k + i * 11) % 60}% |`).join('\n');
  return `### Progress after round ${k + 1}

${prose(k + 1, 260)}

- **Reviewed** so far: \`${Math.floor(k / 6) + 1}\` items, none repeated
- The readings table is *unchanged* since the last read
  and still lists 90 days
- [ ] Remaining rows in the queue
- [x] Chart checked against the table

| Day | Note | Temp | Humidity |
|---|---|---:|---:|
${rows}

1. Read the next block of text with \`get_text\`
2. Find the row, then **review** it
3. Capture the view to confirm ~~nothing~~ the button changed

\`\`\`js
// what the page does on a review
state.reviewed.push(${k});
button.textContent = \`Reviewed item ${pad(k)}\`;
if (state.reviewed.length > 80) throw new Error('queue overflow <${k}>');
\`\`\`

> ${prose(k + 3, 120)}
> See https://example.com/archive/${k} and [the notes](https://example.com/notes?round=${k}).

---

${prose(k + 5, 200)}`;
}

export function finalReport() {
  const table = Array.from({ length: 11 }, (_, i) => `| ${i + 1} | Item ${pad(i + 1)} | reviewed | round ${i * 6 + 5} |`).join('\n');
  return `## Review complete

${prose(901, 420)}

### What was done

${Array.from({ length: 11 }, (_, i) => `${i + 1}. Reviewed **Item ${pad(i + 1)}** and confirmed its button now reads \`Reviewed item ${pad(i + 1)}\``).join('\n')}

### Queue

| # | Item | State | When |
|---:|---|---|---|
${table}

### How it was checked

\`\`\`python
def check(queue):
    done = [row for row in queue if row.state == "reviewed"]
    assert len(done) == 11, f"expected 11, got {len(done)}"
    return {row.item: row.when for row in done}
\`\`\`

- The header counts \`11 reviewed\`
- No row was reviewed twice
  (the page records repeats, and it has none)
- The readings table still has *90* days

> ${prose(902, 300)}

${prose(903, 900)}

---

${[904, 905, 906, 907].map((s) => prose(s, 520)).join('\n\n')}`;
}

function step(k) {
  const m = k % 6;
  if (m === 0) return [call('read_page', {})];
  if (m === 1) return [call('screenshot', {})];
  if (m === 2) return [call('get_text', { offset: 400 * k, max_chars: 5000 })];
  if (m === 3) return [call('find', { query: `Item ${pad(k)}` }), call('get_text', { query: `Day ${pad(k)}` })];
  if (m === 4) return [call('click', { target: `Review item ${pad((k - 4) / 6 + 1)}` })];
  return [call('screenshot', { detail: 'fast' })];
}

export default {
  name: 'long-run',
  fixture: 'e2e/fixtures/long-run.html',
  prompt: 'Go through the archive page: read it, check the readings, and review the first eleven items in the queue one at a time, keeping notes as you go. Then give me a full report.',
  window: [1300, 900],
  timeout: 900000,
  // Token-sized pieces, sent as fast as they can be written (--pace spreads them out).
  stream: { chunk: 4 },
  reply(ctx, k) {
    if (k >= ROUNDS) return { reasoning: prose(k + 500, 1400), content: finalReport() };
    return {
      reasoning: prose(k + 100, 900 + (k % 5) * 120),
      content: k % 6 === 5 ? longNote(k) : `Round ${k + 1}: ${prose(k + 300, 150)}`,
      calls: step(k),
    };
  },
  verify: '() => window.__evalState',
  passed: (v) => !!v && v.reviewed?.length === 11 && v.reviewed.every((n, i) => n === i + 1) && v.wrong?.length === 0,
};
