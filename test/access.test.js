import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { parse } from 'smol-toml'

const root = mkdtempSync(join(tmpdir(), 'sharing-access-'))
after(() => rmSync(root, { recursive: true, force: true }))
const home = join(root, '.sharingmd')
const env = {
  HOME: root,
  PATH: process.env.PATH,
  SHARINGMD_HOME: home,
  CODEX_HOME: join(root, '.codex'),
  CLAUDE_CONFIG_DIR: join(root, '.claude'),
}
Object.assign(process.env, env)
const { start } = await import('../src/web.js')
const { gatewayAccess } = await import('../src/access.js')
const run = (...args) =>
  execFileSync(process.execPath, [resolve('src/cli.js'), ...args], { env, stdio: 'pipe', encoding: 'utf8' })
const read = (file) => readFileSync(file, 'utf8')

test('a reviewed gateway manifest is required and sessions honor restrictions without losing native MCPs', async (t) => {
  const panel = await start(0)
  t.after(() => panel.close())
  async function post(action, body = {}, status = 200) {
    const response = await fetch('http://127.0.0.1:' + panel.address().port + '/api/' + action, {
      method: 'POST',
      headers: { 'X-SharingMD': panel.sessionToken, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await response.json()
    assert.equal(response.status, status, JSON.stringify(data))
    return data
  }
  const key = 'codex'
  const first = await post('state')
  assert.equal(first.access.codex.gateway, true)
  for (const agent of ['codex', 'claude']) run('access', agent, 'direct')
  const config = {
    type: 'stdio',
    command: process.execPath,
    args: [resolve('test/fixtures/gateway-upstream.js'), join(root, 'log')],
    env: ['FIXTURE_KEY'],
  }
  const entry = await post('save', { kind: 'mcps', id: 'source', data: config })
  await post('save', { kind: 'mcps', id: 'original', data: { type: 'stdio', command: 'native' } })
  await post('save', {
    kind: 'skills',
    id: 'build',
    data: '---\nname: build\ndescription: Check\n---\nRun tests.',
  })
  const toml = join(env.CODEX_HOME, 'config.toml')
  const original = '[mcp_servers.original]\ncommand = "native"\n'
  const { mkdirSync } = await import('node:fs')
  mkdirSync(env.CODEX_HOME, { recursive: true })
  writeFileSync(toml, original)
  run('apply', 'all')
  const skill = join(root, '.agents/skills/build/SKILL.md')
  assert.ok(existsSync(skill))
  const state = async () => (await post('state')).agents.find((a) => a.id === key)
  const old = await state()
  const previous = (await post('state')).access.codex
  const settings = {
    ...previous,
    gateway: true,
    disabledSkills: ['build'],
    denied: { source: ['hidden'] },
    cacheSeconds: 60,
  }
  await post('access', { key, settings, previous })
  await post('access', { key, settings, previous }, 400)
  await post(
    'access',
    { key, previous: settings, settings: { ...settings, disabledServers: ['../unsafe'] } },
    400,
  )
  await post('apply', { key, revision: old.revision }, 400)
  assert.throws(() => gatewayAccess(key), /não autorizado/)
  assert.equal(parse(read(toml)).mcp_servers.source.command, process.execPath)
  const preview = await state()
  assert.deepEqual(preview.review.external, ['original'])
  assert.deepEqual(preview.review.servers, ['source'])
  await post('apply', { key, revision: preview.revision })
  assert.equal(statSync(join(home, 'access.json')).mode & 0o777, 0o600)
  const applied = parse(read(toml)).mcp_servers
  assert.deepEqual(Object.keys(applied).sort(), ['original', 'sharingmd'])
  assert.deepEqual(applied.sharingmd.env_vars, ['FIXTURE_KEY'])
  assert.equal(existsSync(skill), false)
  assert.equal(existsSync(join(env.CLAUDE_CONFIG_DIR, 'skills/build/SKILL.md')), true)
  assert.equal((await state()).changes.length, 0)
  assert.throws(() => gatewayAccess('claude'))
  assert.deepEqual(gatewayAccess(key).servers, [{ id: 'source', config }])
  const client = new Client({ name: 'access-test', version: '1' })
  await client.connect(
    new StdioClientTransport({ ...applied.sharingmd, env: { ...env, FIXTURE_KEY: 'example-credential' } }),
  )
  t.after(() => client.close())
  const tools = (await client.listTools()).tools.map((row) => row.name)
  assert.ok(tools.includes('source__lookup') && !tools.includes('source__hidden'))
  const names = await post('tools', { key })
  assert.ok(names.source.includes('lookup') && names.source.includes('hidden'))
  assert.deepEqual(await post('tools', { key: 'claude' }), {})
  const query = () => client.callTool({ name: 'source__lookup', arguments: { query: 'private-input' } })
  assert.equal((await query()).content[0].text, 'private-input:1')
  assert.equal((await query()).content[0].text, 'private-input:1')
  const report = await post('activity')
  assert.equal(report.totals.calls, 2)
  assert.equal(report.totals.cached, 1)
  assert.doesNotMatch(JSON.stringify(report), /private-input|credential|fixture.log/)
  const blocked = { ...settings, denied: { source: ['lookup'] } }
  await post('access', { key, previous: settings, settings: blocked })
  assert.equal((await query()).isError, true)
  const disabled = { ...settings, disabledServers: ['source'] }
  await post('access', { key, previous: blocked, settings: disabled })
  assert.equal(gatewayAccess(key).servers.length, 0)
  assert.equal((await query()).isError, true)
  await post('access', { key, previous: disabled, settings })
  await post('save', {
    kind: 'mcps',
    id: 'source',
    data: { ...config, args: ['changed'] },
    version: entry.version,
  })
  assert.equal(gatewayAccess(key).servers.length, 0)
  assert.equal((await query()).isError, true)
  assert.deepEqual(await post('tools', { key }), {})
  assert.ok((await state()).changes.length)
  await post('clearActivity')
  assert.equal((await post('activity')).totals.calls, 0)
  run('disconnect', 'codex')
  assert.equal(read(toml), original)
  assert.throws(() => gatewayAccess(key))
  assert.equal((await client.callTool({ name: 'search_memories', arguments: {} })).isError, true)
})

test('CLI changes only the selected profile, direct mode stays available', () => {
  const profile = (name) => JSON.parse(run('access', name))
  run('access', 'claude', 'gateway', '--dry-run')
  assert.equal(profile('claude').gateway, false)
  run('access', 'claude', 'gateway')
  assert.equal(profile('claude').gateway, true)
  assert.throws(() => run('access', 'claude', 'enabled'))
  run('access', 'claude', 'direct')
  assert.equal(profile('claude').gateway, false)
  assert.throws(() => run('gateway', 'unknown'))
})
