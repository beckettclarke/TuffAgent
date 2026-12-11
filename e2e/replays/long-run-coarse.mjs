// The long-run replay with each reply streamed in a few large pieces (some
// providers batch their output this way): the same text, calls and page, so a
// difference from `long-run` is what token-sized streaming costs the panel.
import run from './long-run.mjs';

export default { ...run, name: 'long-run-coarse', stream: { chunk: 600 } };
