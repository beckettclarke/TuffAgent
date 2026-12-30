// The picture on the companion's sheet (src/panel/compmap.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appOf, agentIcon, agentLabel, mapSides, companionMap, mapWords } from '../../src/panel/compmap.js';

const agents = (...names) => names.map((name, at) => ({ name, at }));
const names = (nodes) => nodes.map((n) => (n.more ? `+${n.more}` : n.name));

test('companion picture: agents are known by the names programs send', () => {
  assert.deepEqual(['claude-code', 'codex_cli', 'T3 Code', 'Raycast', 'zed', 'claudette'].map(appOf), ['claude', 'chatgpt', 't3code', 'raycast', '', '']);
  assert.deepEqual(['claude-code', 'zed', 'My-Agent', 'T3 Code'].map(agentLabel), ['Claude Code', 'Zed', 'My-Agent', 'T3 Code']);
});

test('companion picture: an agent’s name is never markup', () => {
  assert.match(agentIcon('<img src=x>', 'set-app'), /&lt;<\/span>$/);
  assert.doesNotMatch(companionMap(mapSides({ agents: agents('<script>x') })), /<script/);
});

test('companion picture: three places a side, the newest agents first, each app once, Raycast in its own', () => {
  assert.deepEqual(names(mapSides({ agents: agents('claude-code', 'T3 Code', 'claude-code', 'Raycast'), raycast: true }).left), ['Claude Code', 'T3 Code', 'Raycast']);
  assert.deepEqual(names(mapSides({ agents: agents('a', 'b', 'c', 'd') }).left), ['D', 'C', '+2']);
  assert.deepEqual(names(mapSides({ agents: agents('a', 'b', 'c'), raycast: false }).left), ['C', '+2', 'Raycast']);
});

test('companion picture: only what is on is lit, and nothing is while the companion isn’t connected', () => {
  const lit = (o) => { const { left, right } = mapSides(o); return [...left, ...right].filter((n) => n.on).map((n) => n.name); };
  const some = { agents: agents('claude-code'), raycast: false, op: true, bw: false };
  assert.deepEqual(lit(some), ['Claude Code', '1Password']);
  assert.deepEqual(lit({ ...some, live: false }), []);
  assert.deepEqual(lit({ ...some, setup: true }), []);
  assert.deepEqual(lit({}), []);
  assert.equal((companionMap(mapSides(some)).match(/<g class="[lr] off"/g) || []).length, 2);
  assert.equal(mapWords(mapSides(some)), 'Gives TuffAgent tasks: Claude Code. TuffAgent signs in with: 1Password.');
  assert.match(mapWords(mapSides({})), /^Nothing is connected/);
});
