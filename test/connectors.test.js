import test from 'node:test'
import assert from 'node:assert/strict'
import { allowedConnector, connectorCall, connectorTools, sealCredential } from '../worker/connectors.js'

const url = 'https://tools.example.com/mcp'
const token = 'secret-bearer-04'
const env = { MCP_ENDPOINTS: JSON.stringify([url]), MCP_VAULT_KEY: btoa('k'.repeat(32)), PRIVATE: 'ignore' }
const owner = 'tenant-one'
const entry = { id: 'my-api', version: 'v1', config: { type: 'http', url }, sealed: null }
const tool = {
  name: 'data.find',
  description: 'Find data',
  inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
  annotations: { readOnlyHint: true },
  _meta: { private: 'discard' },
}
const unavailable = { isError: true, content: [{ type: 'text', text: 'Tool unavailable' }] }

async function privateEntry() {
  const sealed = await sealCredential(env, owner, entry.id, entry.version, token)
  return { ...entry, sealed, config: { ...entry.config, tokenEnv: 'PRIVATE' } }
}

function upstream(t) {
  const peer = {
    calls: [],
    initialize: { protocolVersion: '2025-06-18', capabilities: { tools: {} } },
    'tools/list': { tools: [tool] },
    'tools/call': {
      content: [{ type: 'text', text: 'found', _meta: 'hidden' }],
      structuredContent: { hidden: true },
    },
  }
  t.mock.method(globalThis, 'fetch', async (endpoint, init) => {
    const message = JSON.parse(init.body)
    peer.calls.push({ endpoint, init, message })
    if (peer.respond) return peer.respond(message)
    if (message.method === 'notifications/initialized') return new Response(null, { status: 202 })
    return Response.json({ jsonrpc: '2.0', id: message.id, result: peer[message.method] })
  })
  return peer
}

test('default off, exact operator allowlist and strict HTTPS configs', () => {
  assert.equal(allowedConnector(env, entry.config), true)
  for (const MCP_ENDPOINTS of [
    undefined,
    '{',
    '[]',
    '{}',
    JSON.stringify([url, null]),
    JSON.stringify([url + '/']),
  ])
    assert.equal(allowedConnector({ MCP_ENDPOINTS }, entry.config), false)
  for (const config of [
    null,
    {},
    { type: 'stdio' },
    { ...entry.config, tokenEnv: 'x-y' },
    { ...entry.config, token: 'bad' },
  ])
    assert.equal(allowedConnector(env, config), false)
  for (const bad of [
    'http://tools.example.com',
    'https://localhost',
    'https://a.localhost',
    'https://server',
    'https://host.local',
    'https://metadata.google.internal',
    'https://router.home.arpa',
    'https://127.1',
    'https://0x7f000001',
    'https://2130706433',
    'https://[::1]',
    'https://[::ffff:10.1.1.1]',
    'https://10.1.1.1',
    'https://8.8.8.8',
    'https://127.0.0.1.nip.io',
    'https://tools.example.com.',
    'https://user:pass@tools.example.com',
    'https://@tools.example.com',
    'https://tools.example.com\\@example.com',
    url + '/../other',
    url + '/%2e%2e/admin',
    url + '?a=1',
    url + '?',
    url + '#x',
    url + '#',
    url + '\n',
  ])
    assert.equal(
      allowedConnector({ MCP_ENDPOINTS: JSON.stringify([bad]) }, { type: 'http', url: bad }),
      false,
      bad,
    )
})

test('tenant, item, version and key are required to open randomized credentials', async (t) => {
  const peer = upstream(t)
  const secured = await privateEntry()
  assert.notEqual(secured.sealed, (await privateEntry()).sealed)
  assert.ok(!secured.sealed.includes(token))
  for (const key of [undefined, 'not base64', btoa('a'.repeat(16))])
    await assert.rejects(
      sealCredential({ MCP_VAULT_KEY: key }, owner, entry.id, entry.version, token),
      /Credential unavailable/,
    )
  for (const bad of ['', 'a\rb', 'a b', 'x'.repeat(4097)])
    await assert.rejects(sealCredential(env, owner, entry.id, entry.version, bad), /Credential unavailable/)
  for (const patch of [
    { id: 'other' },
    { version: 'v2' },
    { sealed: null },
    { sealed: '' },
    { sealed: (secured.sealed[0] === 'A' ? 'B' : 'A') + secured.sealed.slice(1) },
  ])
    assert.deepEqual(await connectorTools(env, owner, { ...secured, ...patch }, 'editor'), [])
  assert.deepEqual(await connectorTools(env, 'other', secured, 'editor'), [])
  assert.deepEqual(
    await connectorTools({ ...env, MCP_VAULT_KEY: btoa('a'.repeat(32)) }, owner, secured, 'editor'),
    [],
  )
  assert.equal(peer.calls.length, 0)
})

test('editor performs stateless discovery before each call and sends only the sealed bearer', async (t) => {
  const peer = upstream(t)
  const secured = await privateEntry()
  const [definition] = await connectorTools(env, owner, secured, 'editor')
  assert.match(definition.name, /^my-api__data_find_[0-9a-f]{20}$/)
  assert.deepEqual(definition, {
    name: definition.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  })
  const args = { q: 'sample' }
  assert.deepEqual(await connectorCall(env, owner, secured, 'editor', definition.name, args), {
    content: [{ type: 'text', text: 'found' }],
  })
  const discovery = ['initialize', 'notifications/initialized', 'tools/list']
  assert.deepEqual(
    peer.calls.map((c) => c.message.method),
    [...discovery, ...discovery, 'tools/call'],
  )
  assert.deepEqual(peer.calls.at(-1).message.params, { name: tool.name, arguments: args })
  for (const { endpoint, init, message } of peer.calls) {
    assert.equal(endpoint, url)
    assert.equal(init.redirect, 'manual')
    assert.equal(init.method, 'POST')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.headers.get('authorization'), 'Bearer ' + token)
    assert.equal(
      init.headers.get('mcp-protocol-version'),
      message.method === 'initialize' ? null : '2025-06-18',
    )
    assert.equal(init.headers.get('cookie'), null)
    assert.equal(init.body.includes(token), false)
    assert.equal(message.id === undefined, message.method === 'notifications/initialized')
  }
})

test('read-only hints cannot authorize readers, and policy removal disables existing names', async (t) => {
  const peer = upstream(t)
  const [listed] = await connectorTools({ MCP_ENDPOINTS: env.MCP_ENDPOINTS }, owner, entry, 'editor')
  assert.ok(peer.calls.every((c) => !c.init.headers.has('authorization')))
  peer.calls.length = 0
  for (const [policy, role] of [
    [env, 'reader'],
    [env, 'unknown'],
    [{}, 'editor'],
  ]) {
    assert.deepEqual(await connectorTools(policy, owner, entry, role), [])
    assert.deepEqual(await connectorCall(policy, owner, entry, role, listed.name), unavailable)
  }
  assert.deepEqual(await connectorCall(env, owner, entry, 'editor', 'other__find'), unavailable)
  assert.equal(peer.calls.length, 0)
})

test('reject unknown, changed, ambiguous or unsafe definitions before tools/call', async (t) => {
  const peer = upstream(t)
  const [listed] = await connectorTools(env, owner, entry, 'editor')
  const call = (patch, name = listed.name, args) =>
    connectorCall(env, owner, { ...entry, ...patch }, 'editor', name, args)
  assert.deepEqual(await call({}, 'my-api__unknown'), unavailable)
  assert.deepEqual(await call({ version: 'v2' }), unavailable)
  assert.deepEqual(await call({}, listed.name, { q: 'a'.repeat(65536) }), unavailable)
  for (const tools of [
    [],
    [tool, tool],
    [{ ...tool, description: 'Updated' }],
    [{ ...tool, inputSchema: { type: 'object' } }],
    [{ ...tool, name: '../bad' }],
    [{ ...tool, execution: { taskSupport: 'required' } }],
    [{ ...tool, inputSchema: { type: 'object', $ref: 'https://example.com' } }],
  ]) {
    peer['tools/list'] = { tools }
    assert.deepEqual(await call({}), unavailable)
  }
  assert.ok(!peer.calls.some((c) => c.message.method === 'tools/call'))
})

test('timeouts, session state, redirects, protocol failures and oversized streams fail closed', async (t) => {
  const peer = upstream(t)
  const reply = { id: 1, jsonrpc: '2.0', result: peer.initialize }
  for (const respond of [
    () => {
      throw Error(token)
    },
    () => Response.redirect('https://elsewhere.example.com'),
    () => Response.json(reply, { headers: { 'Mcp-Session-Id': 'state' } }),
    () => Response.json({ ...reply, id: 7 }),
    () => Response.json({ ...reply, error: { message: token } }),
    () => Response.json({ ...reply, result: { ...peer.initialize, protocolVersion: 'other' } }),
    () => Response.json({ ...reply, padding: 'x'.repeat(131072) }),
    () => new Response('data: {}', { headers: { 'Content-Type': 'text/event-stream' } }),
  ]) {
    peer.respond = respond
    assert.deepEqual(await connectorTools(env, owner, entry, 'editor'), [])
    assert.equal(peer.calls.length, 1)
    peer.calls.length = 0
  }
  t.mock.timers.enable({ apis: ['setTimeout'] })
  peer.respond = () =>
    new Promise((resolve, reject) => {
      peer.calls[0].init.signal.addEventListener('abort', () => reject(Error('aborted')))
      t.mock.timers.tick(10001)
    })
  assert.deepEqual(await connectorTools(env, owner, entry, 'editor'), [])
})

test('suppress reflected credentials, upstream errors and non-text output', async (t) => {
  const peer = upstream(t)
  const secured = await privateEntry()
  const [listed] = await connectorTools(env, owner, secured, 'editor')
  for (const result of [
    { content: [{ type: 'text', text: 'Bearer ' + token }] },
    {
      content: [
        { type: 'text', text: token.slice(0, 6) },
        { type: 'text', text: token.slice(6) },
      ],
    },
    { content: [{ type: 'text', text: 'private error' }], isError: true },
    { content: [{ type: 'image', data: 'data' }] },
  ]) {
    peer['tools/call'] = result
    assert.deepEqual(await connectorCall(env, owner, secured, 'editor', listed.name), unavailable)
  }
  peer['tools/list'] = { tools: [{ ...tool, description: token }] }
  assert.deepEqual(await connectorTools(env, owner, secured, 'editor'), [])
})
