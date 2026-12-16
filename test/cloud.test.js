import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { testPortal } from './worker-fixture.js'

const memory = (id, body = 'context') => ({ action: 'save', kind: 'memories', id, data: { title: id, body } })
const skill = {
  action: 'save',
  kind: 'skills',
  id: 'testing',
  data: '---\nname: testing\ndescription: Tests\n---\nExample',
}
const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' }
const call = (name, args) => ({ ...list, method: 'tools/call', params: { name, arguments: args } })
const content = (result) => JSON.parse(result.content[0].text)
async function fixture(t) {
  const { close, send, mcp } = await testPortal()
  t.after(close)
  const owner = (input) => send('alice', input)
  const other = (input) => send('bob', input)
  for (const data of [
    memory('note'),
    memory('hidden', 'private'),
    skill,
    { action: 'save', kind: 'mcps', id: 'external', data: { type: 'http', url: 'https://example.org/' } },
    { action: 'save', kind: 'mcps', id: 'shell', data: { type: 'stdio', command: 'never-run' } },
  ])
    assert.equal((await owner(data)).status, 200)
  await other(memory('note', 'bob-only'))
  const grants = async () => (await owner({ action: 'grants' })).json()
  const { items } = await grants()
  assert.deepEqual(
    items.map((i) => i.id),
    ['hidden', 'note', 'testing'],
  )
  const scope = items.filter((i) => i.id !== 'hidden').map(({ title, ...ref }) => ref)
  const grant = { action: 'grant', name: 'Team member', role: 'reader', items: scope }
  const create = async (data = {}) => {
    const res = await owner({ ...grant, ...data })
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'private, no-store')
    return res.json()
  }
  const rpc = async (key, msg) => (await mcp(key, msg)).json()
  return { owner, other, grants, grant, create, mcp, rpc }
}

test('Streamable HTTP SDK negotiates JSON, receives scoped tools and records sanitized activity', async (t) => {
  const { mcp, grants, create } = await fixture(t)
  const { key } = await create()
  const client = new Client({ name: 'fixture', version: '1' })
  const transport = new StreamableHTTPClientTransport(new URL('https://sharingmd.com/api/mcp'), {
    requestInit: { headers: { Authorization: 'Bearer ' + key } },
    fetch: async (_, init) => {
      const headers = Object.fromEntries(new Headers(init.headers))
      assert.equal(headers.authorization, 'Bearer ' + key)
      const res = await mcp(key, init.body ? JSON.parse(init.body) : undefined, headers, init.method)
      return new Response((await res.text()) || null, {
        status: res.status,
        headers: Object.fromEntries(res.headers),
      })
    },
  })
  t.after(() => client.close())
  await client.connect(transport)
  assert.equal(transport.sessionId, undefined)
  assert.deepEqual(
    (await client.listTools()).tools.map((t) => t.name),
    ['search_memories', 'read_memory', 'search_skills', 'read_skill'],
  )
  const run = (name, args = {}) => client.callTool({ name, arguments: args })
  assert.deepEqual(
    content(await run('search_memories')).items.map((i) => i.id),
    ['note'],
  )
  assert.equal(content(await run('search_memories', { query: 'private' })).total, 0)
  assert.equal(content(await run('read_memory', { id: 'note' })).body, 'context')
  assert.equal(content(await run('read_skill', { id: 'testing' })).source, skill.data)
  assert.equal((await run('read_memory', { id: 'hidden' })).isError, true)
  await assert.rejects(
    run('save_memory', { id: 'note', title: 'note', body: 'sensitive' }),
    /Tool unavailable/,
  )
  const [stats] = (await grants()).grants
  assert.equal(stats.calls, 6)
  assert.equal(stats.failures, 2)
  assert.deepEqual(stats.usage.map((row) => row.kind + '/' + row.id).sort(), [
    'memories/note',
    'skills/testing',
  ])
  assert.ok(stats.elapsed >= 0 && stats.lastUsed >= stats.created)
  assert.doesNotMatch(JSON.stringify(stats), /smd_|digest|context|private|hidden|sensitive/)
})

test('Only selected existing items can be edited, with optimistic concurrency and schema validation', async (t) => {
  const { owner, other, create, rpc, grant, grants } = await fixture(t)
  const { key } = await create({ role: 'editor' })
  const run = (name, args) => rpc(key, call(name, args))
  const [note, skillRef] = grant.items
  const args = { id: note.id, version: note.version, title: 'edited', body: 'new body' }
  assert.ok((await run('save_memory', { ...args, owner: 'bob' })).error)
  assert.ok((await run('save_memory', { ...args, version: undefined })).error)
  const hidden = (await grants()).items[0]
  for (const ref of [hidden, { id: 'new', version: note.version }])
    assert.equal(
      (await run('save_memory', { ...args, id: ref.id, version: ref.version })).result.isError,
      true,
    )
  const concurrent = await Promise.all([run('save_memory', args), run('save_memory', args)])
  assert.equal(concurrent.filter((r) => r.result.isError).length, 1)
  const read = content((await run('read_memory', { id: 'note' })).result)
  assert.equal(read.body, args.body)
  assert.notEqual(read.version, args.version)
  const update = { id: skillRef.id, version: skillRef.version, source: skill.data + ' changed' }
  assert.ok((await run('save_skill', { ...update, source: 'invalid' })).result.isError)
  assert.ok(content((await run('save_skill', update)).result).version)
  assert.equal((await (await owner({ action: 'state' })).json()).skills[0].source, update.source)
  assert.equal((await (await other({ action: 'state' })).json()).memories[0].body, 'bob-only')
  assert.equal((await owner(grant)).status, 409)
  await owner({ action: 'remove', kind: 'memories', id: 'note', version: read.version })
  await owner(memory('note', 'replacement'))
  assert.ok((await run('read_memory', { id: 'note' })).error)
  assert.deepEqual((await grants()).grants[0].items, [{ kind: 'skills', id: 'testing' }])
})

test('Keys cannot cross accounts or manage grants, and revocation is immediate and independent', async (t) => {
  const { owner, other, grant, grants, create, mcp, rpc } = await fixture(t)
  const { id, key } = await create()
  const second = await create({ name: 'Codex', items: [grant.items[0]] })
  const bob = (await (await other({ action: 'grants' })).json()).items[0]
  const bobKey = (
    await (await other({ ...grant, items: [{ id: bob.id, kind: bob.kind, version: bob.version }] })).json()
  ).key
  const forged = bobKey.split('.')[0] + '.' + key.split('.')[1]
  assert.equal((await mcp(forged, list)).status, 401)
  assert.equal((await other({ action: 'revoke', id })).status, 200)
  assert.equal((await mcp(key, list)).status, 200)
  assert.ok((await rpc(key, call('grant', grant))).error)
  assert.ok((await rpc(second.key, call('read_skill', { id: 'testing' }))).error)
  assert.equal((await owner({ action: 'revoke', id })).status, 200)
  assert.equal((await mcp(key, list)).status, 401)
  assert.equal((await mcp(second.key, list)).status, 200)
  assert.equal((await grants()).grants.length, 1)
  for (const overrides of [
    { role: 'owner' },
    { items: [] },
    { items: [{ ...grant.items[0], kind: 'mcps' }] },
    { user: 'bob' },
  ])
    assert.equal((await owner({ ...grant, ...overrides })).status, 400)
})

test('Gateway rejects unsafe HTTP requests and ignores notifications without executing them', async (t) => {
  const { create, mcp, grants } = await fixture(t)
  const { key } = await create()
  assert.equal((await mcp('invalid', list)).status, 401)
  assert.equal((await mcp(key, list, {}, 'GET')).status, 405)
  assert.equal((await mcp(key, list, { Origin: 'https://malicious.test' })).status, 403)
  assert.equal((await mcp(key, list, { 'MCP-Protocol-Version': 'bad' })).status, 400)
  assert.equal((await mcp(key, list, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await mcp(key, list, { Accept: 'text/event-stream' })).status, 406)
  assert.equal((await mcp(key, ['batch'])).status, 400)
  assert.equal((await mcp(key, 'x'.repeat(1024 * 1024))).status, 413)
  const res = await mcp(key, { ...call('read_memory', { id: 'note' }), id: undefined })
  assert.equal(res.status, 202)
  assert.equal(await res.text(), '')
  assert.equal((await grants()).grants[0].calls, 0)
})

test('Gateway logs only the fixed route and status on authentication and routing errors', async (t) => {
  const { default: worker } = await import('../worker/index.js')
  const warn = t.mock.method(console, 'warn', () => {})
  const send = (authorization, path, env) =>
    worker.fetch(
      new Request('https://sharingmd.com' + path, {
        method: 'POST',
        headers: { authorization, 'content-type': 'application/json' },
        body: JSON.stringify(call('save_memory', { title: 'private-title', body: 'private-body' })),
      }),
      env,
    )
  assert.equal((await send('Bearer private-token', '/api/mcp?private=query', {})).status, 401)
  const fakeKey = 'smd_' + 'a'.repeat(64) + '.' + 'b'.repeat(64)
  const env = {
    LIBRARIES: {
      idFromString: () => ({}),
      get: () => {
        throw Error('private-error')
      },
    },
  }
  const failure = await send('Bearer ' + fakeKey, '/api/mcp', env)
  assert.equal(failure.status, 500)
  assert.equal(await failure.text(), '')
  assert.deepEqual(
    warn.mock.calls.map((call) => call.arguments),
    [
      [{ event: 'api_error', path: '/api/mcp', status: 401 }],
      [{ event: 'api_error', path: '/api/mcp', status: 500 }],
    ],
  )
})

test('search excerpts and edges follow grants, edits and revocation even after a broader search', async (t) => {
  const { owner, grants, create, rpc, mcp } = await fixture(t)
  const refs = (await grants()).items.map(({ title, ...ref }) => ref)
  const broad = await create({ items: refs, role: 'editor' })
  const narrow = await create({ name: 'Restricted' })
  const run = async (grant, name, args) => content((await rpc(grant.key, call(name, args))).result)
  const [hidden, note, testing] = refs
  await run(broad, 'save_memory', {
    id: hidden.id,
    version: hidden.version,
    title: 'Private',
    body: '[[note]]',
  })
  const query = { query: 'context' }
  const [visible] = (await run(broad, 'search_memories', query)).items
  assert.deepEqual(visible.backlinks, ['hidden'])
  const [restricted] = (await run(narrow, 'search_memories', query)).items
  assert.equal(restricted.excerpt, 'context')
  assert.ok(!restricted.version && !restricted.backlinks)
  await run(broad, 'save_memory', { id: note.id, version: note.version, title: 'New', body: '[[hidden]]' })
  assert.equal((await run(narrow, 'search_memories', query)).total, 0)
  assert.deepEqual((await run(broad, 'search_memories', { query: 'new' })).items[0].links, ['hidden'])
  assert.ok(!(await run(narrow, 'search_memories')).items[0].links)
  const source = skill.data + ' '.repeat(300) + 'Intro. '.repeat(1000) + '\n## Reversão\nRestaurar réplica.'
  await run(broad, 'save_skill', { id: testing.id, version: testing.version, source })
  const [hit] = (await run(narrow, 'search_skills', { query: 'reversao replica' })).items
  assert.equal(hit.excerpt, '## Reversão Restaurar réplica.')
  assert.ok(!hit.source && !hit.version)
  assert.equal((await run(narrow, 'read_skill', { id: testing.id })).source, source)
  await owner({ action: 'revoke', id: narrow.id })
  assert.equal((await mcp(narrow.key, call('search_skills', {}))).status, 401)
})
