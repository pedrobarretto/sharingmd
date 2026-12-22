import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { parse } from 'smol-toml'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'sharing-bundled-')))
after(() => rmSync(root, { recursive: true, force: true }))
const contents = join(root, 'My Apps/SharingMD.app/Contents')
const gateway = join(contents, 'Resources/Gateway')
const launcher = join(gateway, 'sharingmd')
const helper = join(contents, 'Helpers/SharingMCP')
mkdirSync(join(contents, 'Resources'), { recursive: true })
execFileSync(process.execPath, ['scripts/build-mac-gateway.js', gateway], { stdio: 'pipe' })

function sandbox(name) {
  const user = join(root, name)
  const home = join(user, '.sharingmd')
  mkdirSync(user)
  const env = { HOME: user, PATH: process.env.PATH }
  const spawn = (...args) =>
    spawnSync(process.execPath, [join(gateway, 'cli.mjs'), ...args], { env, encoding: 'utf8', timeout: 20000 })
  const run = (...args) => {
    const { status, stdout, stderr } = spawn(...args)
    assert.equal(status, 0, stderr)
    return stdout
  }
  const file = (path) => join(user, path)
  const read = (path) => readFileSync(file(path), 'utf8')
  const pending = (key) => {
    const { error, changes } = JSON.parse(run('status')).agents.find((agent) => agent.id === key)
    assert.equal(error, undefined)
    return changes
  }
  return { home, spawn, run, file, read, pending }
}

test('the app CLI connects agents through the launcher, as the app does', () => {
  const { home, run, read, pending } = sandbox('gateway')
  for (const key of ['claude', 'codex']) run('access', key, 'gateway')
  run('apply', 'all')
  const claude = JSON.parse(read('.claude.json')).mcpServers.sharingmd
  assert.deepEqual(claude, { type: 'stdio', command: launcher, args: ['gateway', 'claude', '--home', home] })
  const codex = parse(read('.codex/config.toml')).mcp_servers.sharingmd
  assert.deepEqual({ ...codex }, { command: launcher, args: ['gateway', 'codex', '--home', home] })
  const digest = createHash('sha256').update(readFileSync(launcher)).digest('hex')
  for (const key of ['claude', 'codex']) {
    assert.equal(JSON.parse(read('.sharingmd/' + key + '.json')).gatewayCLIDigest, digest)
    assert.deepEqual(pending(key), [])
  }
})

test('the app CLI uses the native helper for direct connections', () => {
  const { home, run, read, pending } = sandbox('direct')
  run('apply', 'claude')
  const { sharingmd } = JSON.parse(read('.claude.json')).mcpServers
  assert.deepEqual(sharingmd, { type: 'stdio', command: helper, args: ['--agent', 'claude', '--home', home] })
  assert.equal(JSON.parse(run('apply', 'claude', '--dry-run')).claude.changes.length, 0)
  assert.deepEqual(pending('claude'), [])
})

test('a connection written by the app has nothing to apply until something changes', () => {
  const { run, file, read, pending } = sandbox('native')
  run('access', 'codex', 'gateway')
  run('apply', 'codex')
  // The app sorts the fields, spaces its TOML another way and notes the servers it left alone.
  const manifest = JSON.parse(read('.sharingmd/codex.json'))
  const { command, args } = parse(manifest.toml).mcp_servers.sharingmd
  const list = JSON.stringify(args)
  const block = `# SharingMD begin\n[mcp_servers.sharingmd]\nargs = ${list}\ncommand = ${JSON.stringify(command)}\n# SharingMD end`
  assert.notEqual(block, manifest.toml)
  writeFileSync(file('.codex/config.toml'), read('.codex/config.toml').replace(manifest.toml, block))
  writeFileSync(file('.sharingmd/codex.json'), JSON.stringify({ ...manifest, toml: block, preserved: ['other'] }))
  assert.deepEqual(pending('codex'), [])
  run('access', 'codex', 'direct')
  assert.notDeepEqual(pending('codex'), [])
  run('apply', 'codex')
  assert.equal(parse(read('.codex/config.toml')).mcp_servers.sharingmd.command, helper)
})

test('the app CLI explains that the dashboard is not included', () => {
  const { spawn, run } = sandbox('dashboard')
  for (const args of [[], ['web'], ['app']]) {
    const { status, stdout, stderr } = spawn(...args)
    assert.equal(status, 1)
    assert.equal(stdout, '')
    assert.match(stderr, /não inclui o painel/)
  }
  assert.doesNotMatch(run('--help'), /sharingmd (web|app) /)
  const source = execFileSync(process.execPath, ['src/cli.js', '--help'], {
    env: { HOME: root, PATH: process.env.PATH },
    encoding: 'utf8',
  })
  assert.match(source, /sharingmd app .*\n {2}sharingmd web /)
})
