import { test } from 'node:test'
import assert from 'node:assert/strict'
import { testPortal } from './worker-fixture.js'

test('owner explicitly connects an allowed HTTPS server and changes revoke the grant', async (t) => {
  const url = 'https://api.example.org/mcp'
  const token = 'private-test-credential'
  const requests = []
  const portal = await testPortal({
    bindings: { MCP_ENDPOINTS: JSON.stringify([url]), MCP_VAULT_KEY: btoa('A'.repeat(32)) },
    outbound: async (request) => {
      assert.equal(request.url, url)
      assert.equal(request.headers.get('authorization'), 'Bearer ' + token)
      const { id, method } = await request.json()
      requests.push(method)
      if (method === 'notifications/initialized') return new Response(null, { status: 202 })
      const result = {
        initialize: {
          protocolVersion: '2025-11-25',
          serverInfo: { name: 'example', version: '1' },
          capabilities: { tools: {} },
        },
        'tools/list': { tools: [{ name: 'query', inputSchema: { type: 'object', properties: {} } }] },
        'tools/call': { content: [{ type: 'text', text: 'done' }] },
      }[method]
      return Response.json({ jsonrpc: '2.0', id, result })
    },
  })
  t.after(portal.close)
  const owner = (input) => portal.send('alice', input)
  const manager = async () => (await owner({ action: 'grants' })).json()
  const save = {
    action: 'save',
    kind: 'mcps',
    id: 'docs',
    data: { type: 'http', url, tokenEnv: 'SERVICE_KEY' },
  }
  const { version } = (await (await owner(save)).json()).mcps[0]
  const ref = { id: 'docs', version }
  const choice = { action: 'connect', ...ref }
  const grant = { action: 'grant', name: 'project', role: 'editor', items: [{ ...ref, kind: 'mcps' }] }
  assert.equal((await owner(grant)).status, 400)
  assert.equal((await owner(choice)).status, 400)
  assert.equal((await portal.send('bob', { ...choice, token })).status, 409)
  const approved = await owner({ ...choice, token })
  assert.equal(approved.status, 200)
  assert.ok(!(await approved.text()).includes(token))
  const state = await manager()
  assert.equal(state.connections[0].connected, true)
  assert.equal(JSON.stringify(state).includes(token), false)
  assert.equal((await owner({ ...grant, role: 'reader' })).status, 400)
  const { key } = await (await owner(grant)).json()
  assert.equal(requests.length, 0)
  const rpc = async (method, params = {}) =>
    (await portal.mcp(key, { id: 1, jsonrpc: '2.0', method, params })).json()
  const [tool] = (await rpc('tools/list')).result.tools
  assert.match(tool.name, /^docs__/)
  const call = () => rpc('tools/call', { name: tool.name, arguments: {} })
  assert.equal((await call()).result.content[0].text, 'done')
  assert.equal(requests.filter((method) => method === 'tools/call').length, 1)
  await owner({ ...save, version })
  assert.equal((await manager()).connections[0].connected, false)
  assert.ok((await call()).error)
  assert.deepEqual((await manager()).grants[0].items, [])
  assert.equal(requests.filter((method) => method === 'tools/call').length, 1)
})

test('portal pins belong to the owner and are removed with the note', async (t) => {
  const portal = await testPortal()
  t.after(portal.close)
  const send = async (input) => (await portal.send('alice', input)).json()
  const note = { action: 'save', kind: 'memories', id: 'note', data: { title: 'One', body: 'body' } }
  const { version } = (await send(note)).memories[0]
  await send({ ...note, id: 'second' })
  const pin = { action: 'pin', id: 'note', version, pinned: true }
  assert.equal((await portal.send('bob', pin)).status, 409)
  assert.equal((await send(pin)).memories[0].pinned, true)
  assert.equal(
    (await send({ ...pin, pinned: false })).memories.some((i) => i.pinned),
    false,
  )
  await send(pin)
  await send({ action: 'remove', kind: 'memories', id: 'note', version })
  assert.equal(
    (await send(note)).memories.some((i) => i.pinned),
    false,
  )
})
