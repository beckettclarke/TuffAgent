// Credits, as the plan counts them. Tasks use fractions of one, so they are shown with decimals.
// What a credit is worth is the server's business: nothing here turns one into money.

/** 0.2, 12.5, 1,000: two decimals below ten, one above, none kept that say nothing. */
export function fmtCredits(n = 0) {
  const v = Math.max(0, +n || 0);
  if (v > 0 && v < 0.01) return '<0.01';
  return v.toLocaleString('en-US', { maximumFractionDigits: v < 10 ? 2 : 1 });
}
export const creditsText = (n) => { const t = fmtCredits(n); return `${t} credit${t === '1' ? '' : 's'}`; };

/** What is left, never rounded up: "0.1 left" when 0.09 is would promise too much. */
export const fmtLeft = (n = 0) => { const v = Math.max(0, +n || 0), k = v < 10 ? 100 : 10; return fmtCredits(Math.floor(v * k + 1e-6) / k); };
