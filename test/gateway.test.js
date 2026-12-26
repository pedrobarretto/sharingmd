import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, writeFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'

const dir = mkdtempSync(join(tmpdir(), 'sharingmd-gateway-'))
after(() => rmSync(dir, { recursive: true, force: true }))

async function connect(t, policy) {
  const home = mkdtempSync(join(dir, 'home-'))
  const servers = join(home, 'library', 'mcps')
  mkdirSync(servers, { recursive: true })
  const save = (path, data) => writeFileSync(path, JSON.stringify(data))
  const configPath = (id) => join(servers, id + '.json')
  const approved = {}
  for (const { id, config } of policy.servers) {
    save(configPath(id), config)
    approved[id] = config
  }
  save(join(home, 'codex.json'), { gatewayServers: approved })
  const update = () =>
    save(join(home, 'access.json'), {
      codex: {
        gateway: !policy.revoked,
        disabledSkills: [],
        disabledServers: policy.disabledServers ?? [],
        denied: policy.denied,
        cacheSeconds: policy.cacheSeconds,
      },
    })
  update()
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve('src/cli.js'), 'gateway', 'codex', '--home', home],
    env: { HOME: home, FIXTURE_KEY: 'example-credential', PRIVATE_KEY_FOR_TEST: 'unrelated' },
    stderr: 'pipe',
  })
  let stderr = ''
  transport.stderr.on('data', (data) => {
    stderr += data
  })
  const client = new Client({ name: 'test', version: '1' })
  t.after(async () => {
    await client.close()
    assert.equal(stderr, '')
  })
  await client.connect(transport)
  const activity = join(home, 'activity')
  return {
    update,
    discovery: () => JSON.parse(readFileSync(join(home, 'tools-codex.json'), 'utf8')),
    close: () => client.close(),
    change: (id, config) => save(configPath(id), config),
    events: () =>
      readdirSync(activity)
        .sort()
        .flatMap((file) =>
          readFileSync(join(activity, file), 'utf8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line)),
        ),
    list: async () => (await client.listTools()).tools,
    call: (name, args = {}) => client.callTool({ name, arguments: args }),
  }
}

test('gateway shares memory actions, enforces live denials and records metadata only', async (t) => {
  const policy = { servers: [], cacheSeconds: 0, denied: {} }
  const { call, list, events, update } = await connect(t, policy)
  assert.deepEqual(
    (await list()).map((tool) => tool.name),
    ['search_memories', 'search_skills', 'read_skill', 'read_memory', 'save_memory'],
  )
  const note = { id: 'my-note', title: 'Private title', body: 'Private body' }
  assert.ok(!(await call('save_memory', note)).isError)
  assert.equal(JSON.parse((await call('search_memories')).content[0].text).total, 1)
  assert.equal(JSON.parse((await call('read_memory', { id: note.id })).content[0].text).body, note.body)
  assert.equal((await call('save_memory', note)).isError, true)
  assert.equal((await call('read_memory', { id: '../unsafe' })).isError, true)
  policy.denied.sharingmd = ['read_memory']
  update()
  assert.equal((await call('read_memory', { id: note.id })).isError, true)
  assert.equal((await list()).length, 4)
  assert.equal(events()[0].server, 'sharingmd')
  assert.equal(events()[0].agent, 'codex')
  assert.equal(events()[0].ok, true)
  assert.equal(events()[3].ok, false)
  assert.doesNotMatch(JSON.stringify(events()), /Private|my-note/)
  policy.denied.sharingmd.push('search_skills')
  update()
  assert.equal((await call('search_skills')).isError, true)
  policy.revoked = true
  update()
  assert.deepEqual(await list(), [])
  assert.equal((await call('search_memories')).isError, true)
})

test('stdio discovery, routing, read cache, revocation and cleanup are isolated per peer', async (t) => {
  const log = join(dir, 'fixture.log')
  const config = {
    type: 'stdio',
    command: process.execPath,
    args: [resolve('test/fixtures/gateway-upstream.js'), log],
    env: ['FIXTURE_KEY'],
  }
  const policy = {
    servers: [
      { id: 'demo', config },
      { id: 'missing', config: { ...config, env: ['UNSET_FIXTURE_KEY'] } },
      { id: 'broken', config: { ...config, command: join(dir, 'missing-command') } },
    ],
    denied: { demo: ['hidden'] },
    cacheSeconds: 60,
  }
  const { call, list, events, update, change, discovery } = await connect(t, policy)
  assert.ok(!existsSync(log))
  const [tools, again] = await Promise.all([list(), list()])
  assert.deepEqual(again, tools)
  assert.equal(readFileSync(log, 'utf8'), 'started\n')
  assert.equal(tools.length, 10)
  const snapshot = discovery()
  assert.ok(snapshot.demo.names.includes('lookup'))
  assert.ok(snapshot.demo.names.includes('hidden'))
  assert.equal(snapshot.missing.names, null)
  assert.doesNotMatch(JSON.stringify(snapshot), /example-credential|FIXTURE_KEY|gateway-upstream|inputSchema/)
  assert.ok(tools.every(({ name }) => /^[a-zA-Z0-9_-]{1,64}$/.test(name)))
  assert.equal(tools.find(({ name }) => name === 'demo__lookup').inputSchema.properties.query.type, 'string')
  assert.equal((await call('demo__hidden')).isError, true)
  const lookup = async () => (await call('demo__lookup', { query: 'private' })).content[0].text
  assert.equal(await lookup(), 'private:1')
  assert.equal(await lookup(), 'private:1')
  assert.equal(events().at(-1).cached, true)
  assert.equal(events().at(-1).tool, 'lookup')
  assert.equal(events().at(-1).server, 'demo')
  await call('demo__write')
  assert.equal(await lookup(), 'private:3')
  policy.denied.demo.push('lookup')
  update()
  assert.equal((await call('demo__lookup', { query: 'private' })).isError, true)
  policy.denied.demo.pop()
  policy.cacheSeconds = 0
  update()
  assert.equal(await lookup(), 'private:4')
  assert.equal(await lookup(), 'private:5')
  for (const name of ['demo__fail', 'demo__echo']) {
    const result = await call(name)
    assert.equal(result.isError, true)
    assert.doesNotMatch(JSON.stringify(result), /example-credential/)
  }
  assert.doesNotMatch(JSON.stringify(events()), /private|example-credential/)
  change('demo', { ...config, args: [...config.args, 'changed'] })
  assert.equal((await call('demo__write')).isError, true)
  for (let i = 0; i < 50 && !readFileSync(log, 'utf8').includes('closed'); i++) await delay(20)
  assert.match(readFileSync(log, 'utf8'), /closed/)
  assert.doesNotMatch(readFileSync(log, 'utf8'), /hidden/)
})

test('Streamable HTTP forwards configured bearer auth and terminates revoked sessions', async (t) => {
  const upstream = new McpServer({ name: 'http-fixture', version: '1' })
  upstream.registerTool('lookup', { inputSchema: { query: z.string() } }, ({ query }) => ({
    content: [{ type: 'text', text: query.toUpperCase() }],
  }))
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => 'fixture-session' })
  await upstream.connect(transport)
  const methods = []
  const http = createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer example-credential') return res.writeHead(401).end()
    methods.push(req.method)
    return transport.handleRequest(req, res)
  })
  await new Promise((done) => http.listen(0, '127.0.0.1', done))
  t.after(async () => {
    await upstream.close()
    http.close()
    http.closeAllConnections()
  })
  const config = { type: 'http', url: 'http://127.0.0.1:' + http.address().port, tokenEnv: 'FIXTURE_KEY' }
  const policy = { servers: [{ id: 'remote', config }], denied: {}, cacheSeconds: 0 }
  const { call, list, update } = await connect(t, policy)
  assert.ok((await list()).some(({ name }) => name === 'remote__lookup'))
  assert.equal((await call('remote__lookup', { query: 'hello' })).content[0].text, 'HELLO')
  policy.disabledServers = ['remote']
  update()
  assert.equal((await call('remote__lookup')).isError, true)
  for (let i = 0; i < 50 && !methods.includes('DELETE'); i++) await delay(20)
  assert.ok(methods.includes('DELETE'))
})

test('closing the agent connection releases a running child', async (t) => {
  const log = join(dir, 'shutdown.log')
  const config = {
    type: 'stdio',
    command: process.execPath,
    args: [resolve('test/fixtures/gateway-upstream.js'), log],
    env: ['FIXTURE_KEY'],
  }
  const { close, list } = await connect(t, { servers: [{ id: 'demo', config }], denied: {}, cacheSeconds: 0 })
  assert.ok((await list()).some(({ name }) => name === 'demo__lookup'))
  await close()
  assert.equal(readFileSync(log, 'utf8'), 'started\nclosed\n')
})
