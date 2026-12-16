import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { parse } from 'smol-toml'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const root = mkdtempSync(join(tmpdir(), 'sharingmd-'))
after(() => rmSync(root, { recursive: true, force: true }))
const cli = resolve('src/cli.js')
const run = (user, ...args) =>
  execFileSync(process.execPath, [cli, ...args], {
    env: { PATH: process.env.PATH, HOME: user },
    encoding: 'utf8',
    stdio: 'pipe',
  })
const read = (file) => readFileSync(file, 'utf8')
function put(file, content) {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, content)
}
const lib = (user, path) => join(user, '.sharingmd/library', path)
const skill = '---\nname: build\ndescription: Check the project\n---\n\nRun tests.\n'

test('two independent MCP clients share notes and reject a stale write', async (t) => {
  const dir = join(root, 'mcp')
  async function connect() {
    const client = new Client({ name: 'test', version: '1' })
    await client.connect(
      new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp', '--home', dir] }),
    )
    t.after(() => client.close())
    return async (name, args) => {
      const result = await client.callTool({ name, arguments: args })
      if (result.isError) throw Error(result.content[0].text)
      return JSON.parse(result.content[0].text)
    }
  }
  const a = await connect(),
    b = await connect()
  const note = { id: 'preferences', title: 'Preferências', body: 'Responda em português.' }
  await a('save_memory', note)
  const { version } = await b('read_memory', { id: note.id })
  assert.equal((await b('search_memories', { query: 'PORTUGUÊS' })).total, 1)
  await b('save_memory', { ...note, body: 'Português do Brasil.', version })
  await assert.rejects(a('save_memory', { ...note, version }), /outra sessão/)
  await assert.rejects(a('save_memory', { ...note, id: '../unsafe' }))
  assert.equal((await a('read_memory', { id: note.id })).body, 'Português do Brasil.')
})

test('apply preserves native settings, handles both transports and detaches cleanly', () => {
  const user = join(root, 'agents')
  const claude = join(user, '.claude.json'),
    codex = join(user, '.codex/config.toml')
  const original = { projects: { '/tmp': { trusted: true } }, mcpServers: { local: { command: 'private' } } }
  const existing = '# Keep comment\nmodel = "local"\n[mcp_servers.local]\ncommand = "private"\n'
  put(claude, JSON.stringify(original))
  put(codex, existing)
  put(join(user, '.claude/CLAUDE.md'), 'Keep me\n')
  put(
    lib(user, 'mcps/remote.json'),
    JSON.stringify({ type: 'http', url: 'https://example.test/mcp', tokenEnv: 'SERVICE_KEY' }),
  )
  put(
    lib(user, 'mcps/docs.json'),
    JSON.stringify({ type: 'stdio', command: 'node', args: ['doc.js'], env: ['TOKEN'] }),
  )
  const src = join(user, '.claude/skills/build')
  put(join(src, 'SKILL.md'), skill)
  put(join(src, 'scripts/test.sh'), 'echo OK')
  run(user, 'import', 'claude', 'build')
  run(user, 'apply', 'all', '--dry-run')
  assert.equal(read(codex), existing)
  run(user, 'apply', 'all')
  const cc = JSON.parse(read(claude))
  assert.equal(cc.mcpServers.remote.headers.Authorization, 'Bearer ${SERVICE_KEY}')
  assert.equal(cc.mcpServers.docs.env.TOKEN, '${TOKEN}')
  assert.equal(cc.mcpServers.sharingmd.type, 'stdio')
  assert.ok(read(codex).startsWith(existing))
  assert.equal(parse(read(codex)).mcp_servers.remote.bearer_token_env_var, 'SERVICE_KEY')
  assert.deepEqual(parse(read(codex)).mcp_servers.docs.env_vars, ['TOKEN'])
  assert.equal(read(join(user, '.agents/skills/build/scripts/test.sh')), 'echo OK')
  assert.deepEqual(JSON.parse(run(user, 'apply', 'all')).claude.changes, [])
  run(user, 'disconnect', 'all')
  assert.deepEqual(JSON.parse(read(claude)), original)
  assert.equal(read(codex), existing)
  assert.equal(read(join(user, '.claude/CLAUDE.md')), 'Keep me\n')
  assert.ok(existsSync(src))
  assert.ok(!existsSync(join(user, '.agents/skills/build')))
})

test('refuses unmanaged name collisions, symlinks, secrets and local skill drift', () => {
  const user = join(root, 'conflict')
  const config = join(user, '.claude.json')
  put(config, '{"mcpServers":{"sharingmd":{"command":"other"}}}')
  assert.throws(() => run(user, 'apply', 'claude'), /Já existe/)
  const path = join(user, '.claude/skills/build')
  put(join(path, 'SKILL.md'), skill)
  symlinkSync(config, join(path, 'link'))
  assert.throws(() => run(user, 'import', 'claude', 'build'), /Link ou arquivo/)
  rmSync(join(path, 'link'))
  put(join(path, '.env'), 'TOKEN=private')
  assert.throws(() => run(user, 'import', 'claude', 'build'), /.env/)
  rmSync(join(path, '.env'))
  run(user, 'import', 'claude', 'build')
  run(user, 'apply', 'codex')
  const native = join(user, '.agents/skills/build/SKILL.md')
  put(native, skill + 'edited')
  assert.throws(() => run(user, 'apply', 'codex'), /Skill local diferente/)
  assert.equal(read(native), skill + 'edited')
})

test('Git round trip, offline edits, conflict recovery and deletion across two homes', () => {
  const a = join(root, 'server'),
    b = join(root, 'mac'),
    bare = join(root, 'library.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  const file = 'memories/context.md'
  put(lib(a, file), '# Project\n\nFirst\n')
  put(lib(a, 'skills/build/SKILL.md'), skill)
  put(lib(a, 'mcps/http.json'), '{"type":"http","url":"https://example.test/mcp"}')
  run(a, 'sync', bare)
  run(b, 'sync', bare)
  assert.equal(read(lib(b, file)), read(lib(a, file)))
  assert.equal(read(lib(b, 'skills/build/SKILL.md')), skill)
  assert.equal(read(lib(b, 'mcps/http.json')), read(lib(a, 'mcps/http.json')))
  assert.ok(!existsSync(join(b, '.claude.json')))
  put(lib(a, 'memories/second.md'), 'Note from the server')
  put(lib(b, 'memories/third.md'), 'Note from the Mac')
  run(a, 'sync')
  const rev = JSON.parse(run(b, 'sync')).revision
  assert.equal(JSON.parse(run(a, 'sync')).revision, rev)
  assert.equal(JSON.parse(run(b, 'sync')).revision, rev)
  assert.equal(read(lib(a, 'memories/third.md')), 'Note from the Mac')
  assert.equal(read(lib(b, 'memories/second.md')), 'Note from the server')
  rmSync(lib(a, 'skills/build'), { recursive: true })
  run(a, 'sync')
  run(b, 'sync')
  assert.ok(!existsSync(lib(b, 'skills/build')))
  put(lib(a, file), '# Project\n\nLinux\n')
  put(lib(b, file), '# Project\n\nMac\n')
  run(a, 'sync')
  assert.throws(() => run(b, 'sync'), /Conflito em memories\/context.md/)
  assert.equal(read(lib(b, file)), '# Project\n\nMac\n')
  assert.equal(read(lib(a, file)), '# Project\n\nLinux\n')
  assert.ok(!existsSync(lib(b, '.git/MERGE_HEAD')))
  assert.equal(JSON.parse(run(b, 'status')).sync.pending, true)
})

test('web API requires a session key, checks origin and writes into its own library', async (t) => {
  process.env.SHARINGMD_HOME = join(root, 'web')
  process.env.HOME = join(root, 'web-home')
  delete process.env.CODEX_HOME
  delete process.env.CLAUDE_CONFIG_DIR
  const { start } = await import('../src/web.js')
  const server = await start(0)
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port
  const key = server.sessionToken
  const post = (action, body, headers) =>
    fetch(url + '/api/' + action, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-sharingmd': key, ...headers },
      body: JSON.stringify(body),
    })
  const html = await (await fetch(url)).text()
  assert.ok(!html.includes(key))
  assert.match(html, /src="\/theme.js"[\s\S]*href="\/style.css"/)
  for (const file of ['/theme.js', '/artwork.js']) {
    const asset = await fetch(url + file)
    assert.equal(asset.status, 200)
    assert.match(asset.headers.get('content-type'), /javascript/)
  }
  assert.equal((await post('state', {}, { 'x-sharingmd': 'no' })).status, 403)
  assert.equal((await post('state', {}, { origin: 'https://example.com' })).status, 403)
  assert.equal(
    (await post('save', { kind: 'memories', id: 'ok', data: { title: 'Title', body: 'Body' } })).status,
    200,
  )
  const { memories } = await (await post('state', {})).json()
  assert.equal(memories[0].body, 'Body')
  assert.equal(
    (await post('remove', { kind: 'memories', id: 'ok', version: memories[0].version })).status,
    200,
  )
  assert.equal((await (await post('state', {})).json()).memories.length, 0)
})

test('existing MCP import shares variable names while retaining native secrets on disconnect', () => {
  const user = join(root, 'native')
  const config = join(user, '.claude.json')
  const original = {
    mcpServers: {
      documents: { command: 'node', args: ['docs.mjs'], env: { MY_KEY: 'sensitive-value' } },
      sensitive: {
        type: 'http',
        url: 'https://example.test/mcp',
        headers: { Authorization: 'Bearer sensitive-value' },
      },
    },
  }
  put(config, JSON.stringify(original))
  const toml = join(user, '.codex/config.toml')
  put(toml, '[mcp_servers.wiki]\nurl = "https://example.test/mcp"\nbearer_token_env_var = "WIKI_TOKEN"\n')
  assert.ok(!run(user, 'servers').includes('sensitive-value'))
  assert.throws(() => run(user, 'import-mcp', 'claude', 'sensitive'))
  run(user, 'import-mcp', 'claude', 'documents')
  run(user, 'import-mcp', 'codex', 'wiki')
  assert.deepEqual(JSON.parse(read(lib(user, 'mcps/documents.json'))).env, ['MY_KEY'])
  assert.ok(!read(lib(user, 'mcps/documents.json')).includes('sensitive-value'))
  run(user, 'apply', 'all')
  assert.equal(JSON.parse(read(config)).mcpServers.wiki.headers.Authorization, 'Bearer ${WIKI_TOKEN}')
  assert.deepEqual(parse(read(toml)).mcp_servers.documents.env_vars, ['MY_KEY'])
  run(user, 'disconnect', 'all')
  assert.deepEqual(JSON.parse(read(config)), original)
  assert.equal(parse(read(toml)).mcp_servers.wiki.bearer_token_env_var, 'WIKI_TOKEN')
})

test('local skill search requires the agent manifest and the current approved version', async (t) => {
  const user = join(root, 'skill-search')
  const file = lib(user, 'skills/build/SKILL.md')
  put(file, skill + 'Intro. '.repeat(500) + '\n## Release\nExecutar verificação final.')
  run(user, 'apply', 'codex')
  const config = parse(read(join(user, '.codex/config.toml'))).mcp_servers.sharingmd
  const client = new Client({ name: 'skill-search', version: '1' })
  await client.connect(new StdioClientTransport({ ...config, env: { HOME: user } }))
  t.after(() => client.close())
  const search = async () =>
    JSON.parse(
      (
        await client.callTool({
          name: 'search_skills',
          arguments: { query: 'release verificacao' },
        })
      ).content[0].text,
    )
  assert.equal((await search()).items[0].excerpt, '## Release Executar verificação final.')
  const policy = { gateway: false, disabledServers: [], denied: {}, cacheSeconds: 0 }
  const disable = (disabledSkills) =>
    put(join(user, '.sharingmd/access.json'), JSON.stringify({ codex: { ...policy, disabledSkills } }))
  disable(['build'])
  assert.equal((await search()).total, 0)
  disable([])
  assert.equal((await search()).total, 1)
  put(file, read(file) + 'changed')
  assert.equal((await search()).total, 0)
  run(user, 'apply', 'codex')
  assert.equal((await search()).total, 1)
  run(user, 'disconnect', 'codex')
  assert.equal((await search()).total, 0)
})
