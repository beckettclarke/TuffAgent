// The fill_saved tool: puts the user's own card and address into a checkout page, from 1Password
// through the optional companion, or from an app the user approves payments in (docs/invariants/companion.md).
//
// A card goes from there to the page and nowhere else: never into the tool's arguments or result,
// the log, the chat or storage. On the page its number and security code are dots, so neither a read
// nor a picture shows them. Nothing is submitted: paying is a click of its own, which asks again.
import { hide, settled, loginName } from './signin.js';

// where: what they can come from, as "1Password or TuffAssistant".
export const fillTool = (tabId, where = '1Password') => ({
  type: 'function',
  function: {
    name: 'fill_saved',
    description: `Fill in the user's card and address on the open checkout page with the ones they keep in ${where}. The user picks and approves; you never see the card. Use it at every checkout step that shows such fields, also over what the browser had filled in, instead of typing or asking for them. Submits nothing. If a payment choice hides the card fields, open it first.`,
    parameters: {
      type: 'object',
      properties: {
        only: { type: 'string', enum: ['card', 'address'], description: 'Leave out the other one' },
        card: { type: 'string', description: 'Which card, only if the user said' },
        address: { type: 'string', description: 'Which address, only if the user said' },
        tab_id: tabId,
      },
    },
  },
});

const KINDS = ['card', 'address'];
const CARD = ['name', 'number', 'month', 'year', 'csc'];
const ADDRESS = ['name', 'email', 'phone', 'company', 'line1', 'line2', 'city', 'state', 'postal', 'country'];
const tidy = (s) => String(s ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 120);

const BRANDS = [['Visa', /^4/], ['Mastercard', /^(?:5[1-5]|2[2-7])/], ['Amex', /^3[47]/], ['Discover', /^6(?:011|5|4[4-9])/], ['JCB', /^35/], ['Diners Club', /^3(?:0|6|8)/], ['UnionPay', /^62/]];
export const brandOf = (number) => BRANDS.find(([, is]) => is.test(number))?.[0] || 'Card';
// The check digit every card number ends in.
export function isCardNumber(number) {
  if (!/^\d{12,19}$/.test(number)) return false;
  return [...number].reverse().reduce((n, d, i) => n + (i % 2 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : +d), 0) % 10 === 0;
}

// What was handed over, as the page is given it: known fields alone, or null when it can't be one.
export function cleanDetails(kind, raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const k of kind === 'card' ? CARD : ADDRESS) { const v = tidy(raw[k]); if (v) out[k] = v; }
  if (kind === 'address') return out.line1 ? out : null;
  out.number = (out.number || '').replace(/\D/g, '');
  if (!isCardNumber(out.number)) return null;
  const month = +out.month, year = +out.year;
  delete out.month; delete out.year;
  if (month >= 1 && month <= 12 && year > 0) { out.month = String(month).padStart(2, '0'); out.year = String(year < 100 ? 2000 + year : year); }
  if (!/^\d{3,4}$/.test(out.csc || '')) delete out.csc;
  return out;
}

// States and provinces as their codes and names, as a form can want either.
const STATES = 'AB Alberta|BC British Columbia|MB Manitoba|NB New Brunswick|NL Newfoundland and Labrador|NS Nova Scotia|NT Northwest Territories|NU Nunavut|ON Ontario|PE Prince Edward Island|QC Quebec|SK Saskatchewan|YT Yukon|AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming'
  .split('|').map((s) => [s.slice(0, 2), s.slice(3)]);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
let countries = null;
function countryNames() {
  if (countries) return countries;
  countries = [];
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) { const code = String.fromCharCode(a, b), name = names.of(code); if (name && name !== code && !/unknown/i.test(name)) countries.push([code, name]); }
  return countries;
}
const pairOf = (list, v) => list.find(([code, name]) => same(code, v) || same(name, v));
const COUNTRY_ALSO = { US: ['USA', 'United States of America'], GB: ['UK', 'Great Britain'] };

// Each field's ways of being written, the likeliest first. The page takes the first that fits it.
export function waysOf(kind, d) {
  const out = {}, put = (k, ...all) => { const list = [...new Set(all.filter(Boolean))]; if (list.length) out[k] = list; };
  const names = (d.name || '').split(' ');
  put('name', d.name);
  put('given', names.length > 1 ? names.slice(0, -1).join(' ') : d.name);
  put('family', names.length > 1 ? names.at(-1) : '');
  if (kind === 'card') {
    put('number', d.number);
    put('csc', d.csc);
    if (d.month) {
      const yy = d.year.slice(-2), month = new Date(2000, +d.month - 1, 15).toLocaleString('en', { month: 'long' });
      put('exp', `${d.month}/${yy}`, `${d.month}/${d.year}`, `${d.year}-${d.month}`);
      put('month', d.month, String(+d.month), month, month.slice(0, 3));
      put('year', d.year, yy);
    }
    return out;
  }
  for (const k of ['email', 'phone', 'company', 'line1', 'line2', 'city', 'postal']) put(k, d[k]);
  put('street', [d.line1, d.line2].filter(Boolean).join('\n'));
  const code = d.country && pairOf(countryNames(), Object.keys(COUNTRY_ALSO).find((c) => COUNTRY_ALSO[c].some((x) => same(x, d.country))) || d.country);
  put('country', ...(code ? [code[1], code[0], ...(COUNTRY_ALSO[code[0]] || [])] : [d.country]));
  const state = d.state && pairOf(STATES, d.state);
  put('state', d.state, ...(state || []));
  return out;
}

export const labelOf = (kind, d) => (kind === 'card' ? `${brandOf(d.number)} ending ${d.number.slice(-4)}` : d.label || d.line1);
const hostOf = (url) => { try { return new URL(url).host; } catch { return ''; } };
const SAFE = (url) => { try { const u = new URL(url); return u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)); } catch { return false; } };
const WORDS = { number: 'card number', csc: 'security code', exp: 'expiry date', month: 'expiry month', year: 'expiry year', line1: 'address', line2: 'address line 2', street: 'address', postal: 'postal code', given: 'first name', family: 'last name', state: 'state or province' };

// api: places(), urls(at), page(at, method, …), sleep(ms) as in signin.js; saved { name, list(urls), choose(wants, choices, where), get(id, urls) }
// (sidepanel.js). choose resolves { card, address }, each { id } of a choice or { values }, or null for a no; agreed: a Map kept for the run.
export async function fillSaved(a, api) {
  const { saved, agreed, unattended } = api;
  const look = async () => {
    const found = [];
    for (const at of await api.places()) {
      const f = await api.page(at, 'checkoutForm');
      if (f?.card?.length || f?.address?.length) found.push({ at, card: f.card, address: f.address, urls: await api.urls(at) });
    }
    const of = (kind, main) => {
      const first = found.find((f) => f[kind].includes(main));
      // A payment company can give each field a frame of its own: those from the same place go together.
      return first ? found.filter((f) => f[kind].length && new URL(f.urls.at(-1)).origin === new URL(first.urls.at(-1)).origin) : [];
    };
    const address = of('address', 'line1');
    return { card: of('card', 'number'), address: address.length ? address : of('address', 'street') };
  };
  const form = await look(), wants = KINDS.filter((k) => form[k].length && (!a.only || a.only === k));
  if (!wants.length) throw new Error(`No ${a.only || 'card or address'} fields are showing. Open the checkout step that has them first.`);
  const all = wants.flatMap((k) => form[k]);
  if (!all.every((f) => f.urls.every(SAFE))) throw new Error('This page isn\'t https, so nothing is filled in on it.');
  const site = hostOf(all[0].urls[0]), inside = [...new Set(wants.flatMap((k) => form[k].map((f) => hostOf(f.urls.at(-1)))))].filter((h) => h !== site);
  const key = (k) => `${k} ${site} ${form[k].map((f) => hostOf(f.urls.at(-1))).join()}`;
  const open = wants.filter((k) => !agreed.has(key(k)) || a[k]);
  if (open.length) {
    const choices = (await saved.list(all[0].urls)).filter((c) => open.includes(c.kind));
    let picked = null;
    if (unattended) {
      picked = {};
      for (const k of open) {
        const mine = choices.filter((c) => c.kind === k).map((c) => ({ ...c, username: c.title, title: c.detail }));
        if (!mine.length) continue;
        const one = settled(mine, a[k]);
        if (!one) return { text: `Nothing was filled in yet. ${saved.name} has these:\n${mine.map((c) => `- ${loginName(c)}`).join('\n')}\nCall fill_saved again with ${k} set to the one that fits the task, and say at the end which you used.`, label: `Found ${mine.length} to choose from` };
        picked[k] = { id: one[0].id };
      }
      if (!Object.keys(picked).length) throw new Error(`There is no ${open.join(' or ')} saved in ${saved.name}. request_help so the user can fill it in.`);
    } else picked = await saved.choose(open, choices, { site, inside: inside.join(', ') });
    if (!picked) throw new Error('The user didn\'t allow filling in their details, so nothing was filled in. Don\'t do it another way: move on, or ask what they want instead.');
    for (const k of open) {
      const p = picked[k], choice = p?.id && choices.find((c) => c.kind === k && c.id === p.id);
      const raw = choice ? await saved.get(choice.id, form[k][0].urls) : p?.values;
      const values = cleanDetails(k, raw);
      if (values) agreed.set(key(k), { values, label: k === 'address' && choice ? choice.title : labelOf(k, values) });
      else if (p) throw new Error(`The ${k} the user picked ${k === 'card' ? 'has no valid card number' : 'has no street address'}. Nothing was filled in.`);
    }
    // The question may have been open for a while.
    const now = await look();
    for (const k of wants) {
      if (agreed.has(key(k)) && form[k].map((f) => f.urls.at(-1)).join() !== now[k].map((f) => f.urls.at(-1)).join()) throw new Error('The form changed while the user was asked, so nothing was filled in. Call fill_saved again.');
      form[k] = now[k];
    }
  }
  const did = [], left = new Set();
  for (const k of wants) {
    const use = agreed.get(key(k));
    if (!use) continue;
    if (k === 'card') hide(use.values.number);
    const ways = waysOf(k, use.values);
    let any = false;
    for (const f of form[k]) {
      const r = await api.page(f.at, 'checkoutFill', k, ways, new URL(f.urls.at(-1)).origin);
      any ||= !!r?.filled.length;
      for (const x of r ? r.left : f[k]) left.add(WORDS[x] || x);
    }
    if (any) did.push(use.label);
  }
  if (!did.length) throw new Error('The form didn\'t take what was filled in. Look at it again, then try fill_saved once more.');
  const skipped = wants.filter((k) => !agreed.has(key(k)));
  return {
    text: `Filled in ${did.join(' and ')} on ${site}. The card's number and code show as dots; don't retype them.${left.size ? ` Still to fill in or choose yourself: ${[...left].join(', ')}.` : ''}${skipped.length ? ` The user gave no ${skipped.join(' or ')}.` : ''} Nothing was submitted. Check the page, then go on.`,
    label: `Filled in ${did.join(' and ')}`,
  };
}
