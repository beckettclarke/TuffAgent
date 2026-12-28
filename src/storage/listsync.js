// Settings › Usage and data › Sync › Sync notes and prompts: site notes, saved prompts and
// scheduled tasks, kept the same on the user's browsers through chrome.storage.sync.
// Off by default and set on each browser, apart from Sync settings (settingsync.js).
//
// One sync item per entry ("n:<id>", "p:<id>", "t:<id>"), each compared with what this
// browser and sync last agreed on (storage.local "listSync"), so a change on either side
// travels and two different ones don't undo each other. A deleted entry leaves { gone }
// behind for a while: an entry that is merely missing from sync (cleared by the account,
// or by a browser that turned this off) was not deleted, and goes up again.
//
// What a task has done, and whether it is on, stay here: one that arrives is off, or two
// browsers would both do it. Pure helpers; the panel does the storage calls.

import { validateNote, looksSecret, MEMORY_MAX_ENTRIES } from '../agent/memory.js';
import { validatePrompt, PROMPT_MAX } from '../agent/prompts.js';
import { validateSchedule, sameTimes, nextRun, SCHEDULE_MAX } from '../agent/schedules.js';
import { ITEM_BYTES, TOTAL_BYTES } from './settingsync.js';

export const LISTS = ['memory', 'savedPrompts', 'schedules'];
const PREFIX = { memory: 'n:', savedPrompts: 'p:', schedules: 't:' };
const MAX = { memory: MEMORY_MAX_ENTRIES, savedPrompts: PROMPT_MAX, schedules: SCHEDULE_MAX };
export const isListKey = (k) => /^[npt]:/.test(k);
// Room left for the settings, which share the same small space.
const ROOM = TOTAL_BYTES - 20000;
const GONE_MS = 90 * 86400e3;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const bytes = (s) => new TextEncoder().encode(s).length;

// An entry as sync holds it, checked, with its keys in one order; null when it isn't one.
// builtins: command names a prompt can't have.
function pack(kind, x, builtins) {
  if (!isObj(x)) return null;
  if (kind === 'memory') {
    const { entry } = validateNote({ content: x.content, sites: x.sites });
    return entry ? { sites: entry.sites, content: entry.content, enabled: x.enabled !== false } : null;
  }
  if (kind === 'savedPrompts') {
    const { entry } = validatePrompt({ name: x.name, text: x.text, sites: Array.isArray(x.sites) ? x.sites : [] }, [], { builtins });
    return entry && !looksSecret(entry.text) ? { name: entry.name, text: entry.text, ...(entry.sites ? { sites: entry.sites } : {}) } : null;
  }
  const { entry } = validateSchedule({ ...x, model: '', amount: x.minutes, unit: 'minutes' });
  return entry && !looksSecret(entry.prompt) ? entry : null;
}
// The entry here after `rec` came in for it. old: what is here, if anything.
function unpack(kind, id, rec, old, now) {
  if (kind !== 'schedules') {
    const { sites, ...rest } = old || {};
    return { ...rest, id, ...rec, created: old?.created || now };
  }
  const { prompt, url, every, time, day, minutes, cron, confirm, ...own } = old || { on: false, chats: [], runs: [] };
  const next = { ...own, id, ...rec };
  if (next.on && !sameTimes(old, rec)) next.next = nextRun(rec, now);
  return next;
}

// One list brought together with sync.
// raw: all of sync; base: { key: JSON } last agreed. Returns { list, changed, up: items to write,
// drop: keys to remove, base: what is agreed once `up` is written, left: how many stay only here }.
export function mergeList(kind, local, raw, base = {}, { now = Date.now(), builtins = [] } = {}) {
  const pre = PREFIX[kind], known = Array.isArray(local);
  // The list itself is missing, not empty: nothing was deleted.
  if (!known) base = {};
  const agreed = {}, up = {}, drop = [], here = new Map(), out = new Set();
  let left = 0, changed = false, took = false;
  for (const x of known ? local : []) here.set(typeof x?.id === 'string' && x.id ? x.id : Symbol('no id'), x);
  const packed = (id) => { const r = here.has(id) && !out.has(id) ? pack(kind, here.get(id), builtins) : null; return r && JSON.stringify(r); };
  const remote = new Map(Object.entries(raw || {}).filter(([k]) => k.startsWith(pre)).map(([k, v]) => [k.slice(pre.length), v]));
  const ids = new Set([...[...here.keys()].filter((k) => typeof k === 'string'), ...remote.keys(), ...Object.keys(base).filter((k) => k.startsWith(pre)).map((k) => k.slice(pre.length))]);
  left += [...here.keys()].filter((k) => typeof k !== 'string').length;
  for (const id of ids) {
    const theirs = remote.get(id), gone = isObj(theirs) && 'gone' in theirs, was = base[pre + id];
    const mine = packed(id), rec = theirs === undefined || gone ? null : pack(kind, theirs, builtins);
    const got = rec && JSON.stringify(rec);
    // One that can't be sent (it looks like a password) or read (a newer version's) is left as it is.
    if (here.has(id) && !mine) { out.add(id); left++; continue; }
    if (theirs !== undefined && !gone && !rec) { if (was) agreed[pre + id] = was; if (mine) left++; continue; }
    if (mine) {
      if (gone && was && mine === was) { here.delete(id); changed = true; continue; }
      // Changed on both sides: sync's, the same choice on every browser.
      if (rec && got !== mine && got !== was) { here.set(id, unpack(kind, id, rec, here.get(id), now)); changed = took = true; }
    } else if (rec) {
      if (was && got === was) { up[pre + id] = { gone: now }; continue; }
      if (here.size >= MAX[kind]) { left++; continue; }
      here.set(id, unpack(kind, id, rec, null, now));
      changed = took = true;
    } else if (gone && !(now - theirs.gone < GONE_MS)) drop.push(pre + id);
  }
  // Two browsers meeting for the first time: the same entry twice becomes one, and of two
  // prompts of one name the later id gets a number. Every browser picks the same way.
  if (took) {
    const seen = new Map();
    for (const id of [...here.keys()].filter((k) => packed(k)).sort()) {
      const { enabled, ...what } = JSON.parse(packed(id)), same = JSON.stringify(what), first = seen.get(same);
      if (first === undefined) { seen.set(same, id); continue; }
      if (kind === 'schedules' && here.get(id).on && !here.get(first).on) here.set(first, { ...here.get(id), id: first });
      here.delete(id);
      if (remote.has(id)) up[pre + id] = { gone: now };
    }
    if (kind === 'savedPrompts') {
      const names = new Set();
      for (const id of [...here.keys()].filter((k) => typeof k === 'string').sort()) {
        const p = here.get(id);
        let { name } = p;
        for (let n = 2; names.has(name); n++) name = `${p.name.slice(0, 28)}-${n}`;
        names.add(name);
        if (name !== p.name) here.set(id, { ...p, name });
      }
    }
  }
  for (const id of here.keys()) {
    if (typeof id !== 'string' || out.has(id)) continue;
    const mine = packed(id), theirs = remote.get(id);
    if (!mine || (theirs !== undefined && !('gone' in Object(theirs)) && !pack(kind, theirs, builtins))) continue;
    if (theirs === undefined || 'gone' in theirs || JSON.stringify(pack(kind, theirs, builtins)) !== mine) up[pre + id] = JSON.parse(mine);
    agreed[pre + id] = mine;
  }
  return { list: [...here.values()], changed, up, drop, base: agreed, left };
}

// All three lists. lists: { memory, savedPrompts, schedules } as stored. What doesn't fit in sync's
// space stays here only, and is tried again next time.
export function mergeLists(lists, raw, base = {}, opts = {}) {
  const res = { lists: {}, changed: [], up: {}, drop: [], base: {}, left: 0 };
  let used = Object.entries(raw || {}).reduce((n, [k, v]) => n + (isListKey(k) ? bytes(k) + bytes(JSON.stringify(v)) : 0), 0);
  for (const kind of LISTS) {
    const r = mergeList(kind, lists[kind], raw, base, opts);
    res.lists[kind] = r.list;
    if (r.changed) res.changed.push(kind);
    res.drop.push(...r.drop);
    res.left += r.left;
    for (const [k, v] of Object.entries(r.up)) {
      const size = bytes(k) + bytes(JSON.stringify(v)), had = k in (raw || {}) ? bytes(k) + bytes(JSON.stringify(raw[k])) : 0;
      if (!('gone' in v) && (size > ITEM_BYTES || used + size - had > ROOM)) {
        res.left++;
        if (base[k]) r.base[k] = base[k]; else delete r.base[k];
        continue;
      }
      used += size - had;
      res.up[k] = v;
    }
    Object.assign(res.base, r.base);
  }
  return res;
}
