// MCP client (mcp.js, E5): JSON-RPC over Streamable HTTP against a fake server
// that answers in JSON or as an event stream, and the tools joining the agent's.
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { settingSecrets } from '../../src/storage/backup.js';
import { McpClient, mcpToolName, isMcpTool, parseHeaders, offeredTools, cleanServers, localName, rpcAnswer, mcpToolDefs, mcpResult, mcpAsks } from '../../src/agent/mcp.js';

// A server with two tools. sse: answer as an event stream. Records each request.
function fakeServer({ sse = false, token = '' } = {}) {
  const seen = [];
  const tools = [
    { name: 'search_issues', description: 'Search issues', inputSchema: { type: 'object', properties: { query: { type: 'string' } } }, annotations: { readOnlyHint: true } },
    { name: 'create-issue', title: 'Create issue', inputSchema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] } },
  ];
  const fetch = async (url, { headers, body }) => {
    const msg = JSON.parse(body);
    seen.push({ method: msg.method, session: headers['Mcp-Session-Id'] || '', auth: headers.Authorization || '' });
    const h = new Map([['content-type', sse ? 'text/event-stream' : 'application/json']]);
    if (token && headers.Authorization !== `Bearer ${token}`) return { status: 401, ok: false, headers: h, text: async () => 'unauthorized' };
    if (msg.method === 'initialize') h.set('mcp-session-id', 'S1');
    if (msg.id == null) return { status: 202, ok: true, headers: h, text: async () => '' };
    const result = msg.method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fake' } }
      : msg.method === 'tools/list' ? { tools }
        : msg.method === 'tools/call' ? (msg.params.name === 'create-issue'
          ? { content: [{ type: 'text', text: `Created “${msg.params.arguments.title}” as ISS-9` }] }
          : { content: [{ type: 'text', text: 'No issues match.' }], isError: msg.params.arguments.query === 'boom' })
          : null;
    const reply = { jsonrpc: '2.0', id: msg.id, ...(result ? { result } : { error: { code: -32601, message: 'Method not found' } }) };
    const text = sse ? `event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\nevent: message\ndata: ${JSON.stringify(reply)}\n\n` : JSON.stringify(reply);
    return { status: 200, ok: true, headers: { get: (k) => h.get(k.toLowerCase()) ?? null }, text: async () => text };
  };
  return { fetch: (u, o) => fetch(u, o).then((r) => ({ ...r, headers: r.headers.get ? r.headers : { get: (k) => r.headers.get(k.toLowerCase()) ?? null } })), seen };
}

for (const sse of [false, true]) {
  test(`mcp: initialize, list and call tools over ${sse ? 'an event stream' : 'JSON'}, keeping the session`, async () => {
    const srv = fakeServer({ sse });
    const c = new McpClient({ url: 'https://mcp.test/mcp', fetch: srv.fetch });
    const tools = await c.listTools();
    assert.deepEqual(tools.map((t) => t.name), ['search_issues', 'create-issue']);
    const r = await c.callTool('create-issue', { title: 'Fix login' });
    assert.equal(mcpResult(r).text, 'Created “Fix login” as ISS-9');
    assert.deepEqual(srv.seen.map((x) => x.method), ['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
    assert.deepEqual(srv.seen.slice(1).map((x) => x.session), ['S1', 'S1', 'S1']);
  });
}

test('mcp: a token goes as a bearer token; a refusal explains itself', async () => {
  const srv = fakeServer({ token: 'tok' });
  await assert.rejects(new McpClient({ url: 'https://mcp.test/', fetch: srv.fetch }).listTools(), /refused the request \(401\): it needs a token/);
  const tools = await new McpClient({ url: 'https://mcp.test/', token: 'tok', fetch: srv.fetch }).listTools();
  assert.equal(tools.length, 2);
  assert.equal(srv.seen.at(-1).auth, 'Bearer tok');
});

test('mcp: names, servers, definitions, results and when to ask', () => {
  assert.equal(mcpToolName('My Linear!', 'create-issue'), 'mcp_my_linear__create-issue');
  assert.ok(mcpToolName('x'.repeat(40), 'y'.repeat(80)).length <= 64);
  assert.ok(isMcpTool('mcp_linear__search') && !isMcpTool('read_page') && !isMcpTool('mcp_'));
  assert.deepEqual(cleanServers([{ name: 'A', url: 'https://a.test/mcp', token: ' t ' }, { name: 'a', url: 'https://b.test' }, { name: 'B', url: 'ftp://x' }, { name: '', url: 'https://c.test' }, { name: 'D', url: 'https://d.test', enabled: false }]),
    [{ name: 'A', url: 'https://a.test/mcp', token: 't', enabled: true }, { name: 'D', url: 'https://d.test/', token: '', enabled: false }]);
  assert.deepEqual(rpcAnswer('[{"id":1,"result":1},{"id":2,"result":2}]', 'application/json', 2), { id: 2, result: 2 });
  assert.equal(rpcAnswer('not json', 'application/json', 1), null);
  const [def] = mcpToolDefs({ name: 'Linear' }, [{ name: 'q', description: 'Find', inputSchema: { properties: {} } }]);
  assert.equal(def.function.name, 'mcp_linear__q');
  assert.equal(def.function.description, '[MCP server "Linear"] Find');
  assert.equal(def.function.parameters.type, 'object');
  const img = mcpResult({ content: [{ type: 'image', data: 'AAA', mimeType: 'image/jpeg' }, { type: 'resource', resource: { uri: 'x', text: 'body' } }] });
  assert.equal(img.image, 'data:image/jpeg;base64,AAA');
  assert.equal(img.text, 'body');
  assert.equal(mcpResult({ structuredContent: { n: 1 } }).text, '{"n":1}');
  assert.equal(mcpAsks({ readOnlyHint: true }, 'all'), false);
  assert.equal(mcpAsks({}, 'risky'), true);
  assert.equal(mcpAsks({ destructiveHint: false }, 'risky'), false);
  assert.equal(mcpAsks({ destructiveHint: false }, 'all'), true);
  assert.equal(mcpAsks({}, 'off'), false);
});

test('mcp: a server’s own headers go with every request, never over the transport’s', async () => {
  assert.deepEqual(parseHeaders('X-API-Key: abc: 1\n\n Authorization : Basic zz '), { headers: { 'X-API-Key': 'abc: 1', Authorization: 'Basic zz' } });
  assert.match(parseHeaders('nonsense').error, /isn’t a header/);
  assert.match(parseHeaders('Content-Type: x').error, /set by TuffAgent/);
  assert.match(parseHeaders('mcp-session-id: x').error, /set by TuffAgent/);
  assert.match(parseHeaders('X-A: caf\u00e9').error, /can’t carry/);
  assert.deepEqual(cleanServers([{ name: 'A', url: 'https://a.test/', headers: { 'X-A': 'b' } }])[0].headers, { 'X-A': 'b' });
  assert.ok(settingSecrets({ mcp: [{ headers: { Authorization: 'Basic secret99' } }] }).includes('secret99'), 'kept out of exports');
  const got = [];
  const fetch = async (u, o) => { got.push(o.headers); return fakeServer().fetch(u, o); };
  await new McpClient({ url: 'https://a.test/', headers: { 'X-API-Key': 'k' }, fetch }).listTools();
  assert.ok(got.length >= 3 && got.every((h) => h['X-API-Key'] === 'k' && h['Content-Type'] === 'application/json'));
});

test('mcp: tools switched off are not offered, and make room under the limit', () => {
  const many = Array.from({ length: 45 }, (_, i) => ({ name: `t${i}` }));
  assert.equal(offeredTools({}, many).length, 40);
  const on = offeredTools({ off: ['t0', 't1'] }, many).map((t) => t.name);
  assert.equal(on.length, 40); assert.equal(on[0], 't2'); assert.equal(on.at(-1), 't41');
  assert.deepEqual(cleanServers([{ name: 'A', url: 'https://a.test/', off: ['x', 'x', 3, ''] }])[0].off, ['x']);
});

test('mcp: a server’s resources and prompts are one tool each', async () => {
  const asked = [];
  const answer = {
    initialize: { capabilities: { resources: {}, prompts: {} } },
    'resources/list': { resources: [{ uri: 'file:///a.md', name: 'A', description: 'Notes' }], nextCursor: 'p2' },
    'resources/templates/list': { resourceTemplates: [{ uriTemplate: 'db://{table}', name: 'Table' }] },
    'resources/read': { contents: [{ uri: 'file:///a.md', text: 'hello' }, { uri: 'x', blob: 'QUJD', mimeType: 'image/png' }, { uri: 'y', blob: 'QUJD', mimeType: 'application/zip' }] },
    'prompts/list': { prompts: [{ name: 'review', description: 'Review code', arguments: [{ name: 'lang', required: true }, { name: 'depth' }] }] },
    'prompts/get': { messages: [{ role: 'user', content: { type: 'text', text: 'Review this.' } }] },
  };
  const fetch = async (u, { body }) => {
    const { id, method, params } = JSON.parse(body); asked.push([method, params]);
    return new Response(id == null ? null : JSON.stringify({ jsonrpc: '2.0', id, ...(answer[method] ? { result: answer[method] } : { error: { message: 'Method not found' } }) }), { status: id == null ? 202 : 200, headers: { 'content-type': 'application/json' } });
  };
  const c = new McpClient({ url: 'https://r.test/', fetch });
  const [res, pro] = await c.listTools();
  assert.deepEqual([res.name, pro.name], ['resources', 'prompts']);
  assert.ok(!asked.some(([m]) => m === 'tools/list'), 'it says it has no tools');
  assert.equal(mcpResult(await c.run(res)).text, '- file:///a.md · A: Notes\n- db://{table} · Table (template: fill in the {parts})\nMore: pass cursor "p2"');
  const read = mcpResult(await c.run(res, { uri: 'file:///a.md' }));
  assert.equal(read.text, 'hello\n[application/zip file y, not text]'); assert.equal(read.image, 'data:image/png;base64,QUJD');
  assert.equal(mcpResult(await c.run(pro)).text, '- review: Review code (args: lang, depth?)');
  assert.equal(mcpResult(await c.run(pro, { name: 'review', args: '{"lang":"go","depth":2}' })).text, 'Review this.');
  assert.deepEqual(asked.at(-1)[1], { name: 'review', arguments: { lang: 'go', depth: '2' } });
  await assert.rejects(c.run(pro, { name: 'review', args: '[1]' }), /not a JSON object/);
});

test('mcp: tools whose names come out the same after cutting are all offered', () => {
  const long = 'z'.repeat(70);
  const names = mcpToolDefs({ name: 'S' }, [{ name: `${long}a` }, { name: `${long}b` }, { name: 'x.y' }, { name: 'x y' }]).map((d) => d.function.name);
  assert.equal(new Set(names).size, 4);
  assert.ok(names.every((n) => n.length <= 64));
  assert.deepEqual(names.slice(2), ['mcp_s__x_y', 'mcp_s__x_y_2']);
});

test('mcp: server tools join the agent’s for a run, ask once per tool, and report failures', async () => {
  const { exec, agent, toolsFor, loadMcp, bindRun } = await import('../../src/tools/tools.js');
  const srv = fakeServer();
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, o) => (String(url).includes('down.test') ? Promise.reject(new TypeError('Failed to fetch')) : srv.fetch(url, o));
  const keep = { approve: agent.approve, confirm: agent.confirm };
  try {
    const status = await loadMcp([{ name: 'Tracker', url: 'https://mcp.test/', token: '', enabled: true }, { name: 'Down', url: 'https://down.test/', token: '', enabled: true }], { fresh: true });
    assert.deepEqual(status, [{ name: 'Tracker', tools: ['search_issues', 'create-issue'] }, { name: 'Down', error: 'Failed to fetch' }]);
    const names = toolsFor(true, [], { mcp: true }).map((t) => t.function.name);
    assert.ok(names.includes('mcp_tracker__search_issues') && names.includes('mcp_tracker__create-issue'));
    assert.ok(!toolsFor(true).some((t) => isMcpTool(t.function.name)), 'only when asked for');
    // Settings trying another server leaves the run's tools alone.
    assert.deepEqual(await loadMcp([{ name: 'Other', url: 'https://mcp.test/', token: 't', enabled: true }], { fresh: true, check: true }), [{ name: 'Other', tools: ['search_issues', 'create-issue'] }]);
    assert.deepEqual(toolsFor(true, [], { mcp: true }).map((t) => t.function.name), names);
    const asked = [];
    Object.assign(agent, { confirm: 'risky', approve: async (r) => { asked.push(r.action); return true; } });
    bindRun(new AbortController().signal);
    const r1 = await exec('mcp_tracker__create-issue', { title: 'Fix login' });
    assert.equal(r1.text, 'Created “Fix login” as ISS-9');
    await exec('mcp_tracker__create-issue', { title: 'Again' });
    await exec('mcp_tracker__search_issues', { query: 'login' });
    assert.deepEqual(asked, ['Use “Create issue” on the MCP server Tracker (asked once per tool this run)']);
    await assert.rejects(exec('mcp_tracker__search_issues', { query: 'boom' }), /Tracker › search_issues failed: No issues match\./);
    await assert.rejects(exec('mcp_gone__x', {}), /is not available: its MCP server is off/);
  } finally { globalThis.fetch = realFetch; Object.assign(agent, keep); }
});

test('mcp: a server on this computer is kept by name alone', () => {
  assert.deepEqual(cleanServers([{ name: 'My files', url: 'companion:My%20files', token: 'x', headers: { A: 'b' }, command: ['rm'], off: ['t'] }, { name: 'B', url: 'companion:' }]),
    [{ name: 'My files', url: 'companion:My%20files', token: '', enabled: true, off: ['t'] }]);
  assert.equal(localName('companion:My%20files'), 'My files');
  for (const u of ['https://a.test/', 'companion:', 'companion:%', null]) assert.equal(localName(u), null);
});
