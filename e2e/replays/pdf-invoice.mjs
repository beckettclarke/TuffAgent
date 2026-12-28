// Replay script for scripts/bench-replay.mjs: questions about a PDF open in the
// browser's own viewer (test/pdf/invoice.pdf, printed by Chrome from invoice.html).
// The viewer has no DOM text, so a build that cannot read PDFs sees nothing. The
// script answers only with what the engine showed it: the amount due (page 2, after
// a get_text query) and the line item on page 1 (from the opening view).
const call = (name, args) => ({ name, args });
let found = {};
export default {
  name: 'pdf-invoice',
  fixture: 'test/fixtures/pdf/invoice.pdf',
  prompt: 'From this PDF invoice: what is the total amount due, what is its reference code, and how many boxes of punch cards were ordered?',
  window: [1200, 900],
  timeout: 90000,
  reply(ctx, k) {
    if (k === 0) {
      found = { qty: /Punch cards \(box of 500\)\s+(\d+)/.exec(ctx.text)?.[1] || null };
      return { calls: [call('get_text', { query: 'amount due' })] };
    }
    if (k === 1) {
      found.total = /total amount due is (\$[\d,.]+\d)/.exec(ctx.last)?.[1] || null;
      return { calls: [call('find', { query: 'Reference code' })] };
    }
    if (!found.code) found.code = /Reference code for this invoice: ([A-Z0-9-]+)/.exec(ctx.last)?.[1] || null;
    return { content: found.total && found.code && found.qty ? `The total due is ${found.total}, reference ${found.code}; ${found.qty} boxes of punch cards.` : `Could not read the PDF (${JSON.stringify(found)}).` };
  },
  passed: () => found.total === '$2,578.50' && found.code === 'NW-7731-KESTREL' && found.qty === '4',
};
