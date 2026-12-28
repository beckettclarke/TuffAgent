// A chat export ("Export log", /export, Markdown) carries no connection details
// and nothing typed into the form-fill profile (backup.js exportSettings / scrubExport).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportSettings, settingSecrets, scrubExport, scrubText, REMOVED } from '../../src/storage/backup.js';
import { profileBlock } from '../../src/agent/profile.js';
import { chatMarkdown } from '../../src/storage/chats.js';

const S = {
  backend: 'custom', model: 'm', keys: { custom: 'sk-provider-secret-1' }, apiKey: 'legacy-key-123', recent: ['x'],
  bases: { custom: 'https://llm.internal.example/v1' },
  mcp: [{ name: 'notes', url: 'https://mcp.example.com/mcp', token: 'SECRET-MCP-BEARER-TOKEN-123', enabled: true }],
  profile: { enabled: true, name: 'Pat Example', email: 'pat@example.com', phone: '+1 555 0100' },
  instructions: 'be brief', mode: 'full',
};
const LEAKS = /sk-provider-secret-1|legacy-key-123|llm\.internal\.example|mcp\.example\.com|SECRET-MCP-BEARER|Pat Example|pat@example\.com|555 0100/;

test('export: settings keep preferences, drop keys, mark connection and profile', () => {
  const out = exportSettings(S);
  assert.ok(!LEAKS.test(JSON.stringify(out)), JSON.stringify(out));
  assert.equal(out.model, 'm');
  assert.equal(out.instructions, 'be brief');
  assert.ok(!('keys' in out) && !('apiKey' in out) && !('recent' in out));
  assert.equal(out.bases, REMOVED);
  assert.match(out.mcp, /removed.*1 server/);
  assert.equal(out.profile, REMOVED);
  // Nothing set: nothing to mark.
  assert.deepEqual(exportSettings({ model: 'm', bases: {}, mcp: [] }), { model: 'm' });
});

test('export: the profile block and typed secrets go from messages, log and prompt', () => {
  const content = 'fill the form' + profileBlock(S.profile) + '\n<context>tab</context>';
  const data = {
    settings: exportSettings(S),
    systemPrompt: 'prompt',
    chats: [{
      log: [{ type: 'error', message: 'fetch https://llm.internal.example/v1/chat/completions failed' }, { type: 'mcp', note: 'Bearer SECRET-MCP-BEARER-TOKEN-123' }],
      messages: [{ role: 'user', content, _display: 'fill the form' }, { role: 'assistant', content: 'ok' }],
    }],
  };
  const out = scrubExport(data, settingSecrets(S));
  const json = JSON.stringify(out);
  assert.ok(!LEAKS.test(json), json);
  assert.match(out.chats[0].messages[0].content, /^fill the form\n\n<user_profile>\[removed from export\]<\/user_profile>\n<context>tab<\/context>$/);
  assert.equal(out.chats[0].messages[1].content, 'ok');
  assert.equal(out.chats[0].log[0].type, 'error');
  // Markdown: a message saved without _display falls back to content.
  const md = scrubText(chatMarkdown({ title: 't', messages: [{ role: 'user', content }] }), settingSecrets(S));
  assert.ok(!LEAKS.test(md), md);
});

test('export: short or empty values are not treated as secrets', () => {
  assert.deepEqual(settingSecrets({ keys: { a: '' }, bases: { b: 'x' }, mcp: [{ url: '', token: '' }] }), []);
  assert.equal(scrubText('nothing here', []), 'nothing here');
});
