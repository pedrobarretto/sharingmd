import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'sharingmd-devices-'))
after(() => rmSync(root, { force: true, recursive: true }))
const run = promisify(execFile)
const remote = join(root, 'library.git')

// Two isolated devices: their own agents and SharingMD homes, one private repository.
function device(name) {
  const base = join(root, name)
  const env = {
    ...process.env,
    HOME: base,
    SHARINGMD_HOME: join(base, '.sharingmd'),
    CLAUDE_CONFIG_DIR: join(base, '.claude'),
    CODEX_HOME: join(base, '.codex'),
  }
  mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true })
  mkdirSync(env.CODEX_HOME, { recursive: true })
  mkdirSync(env.SHARINGMD_HOME, { recursive: true })
  writeFileSync(join(env.SHARINGMD_HOME, 'device.json'), JSON.stringify({ id: name.padEnd(32, '0').replace(/[^a-f0-9]/g, 'a'), name }))
  const cli = async (...args) => {
    const { stdout } = await run(process.execPath, [resolve('src/cli.js'), ...args], { env })
    return JSON.parse(stdout)
  }
  return { base, env, cli, claude: join(env.CLAUDE_CONFIG_DIR, '.claude.json'), codex: join(env.CODEX_HOME, 'config.toml') }
}

test('a device lists and removes MCPs on another device through the library', async () => {
  await run('git', ['init', '--bare', '-b', 'main', remote])
  const mac = device('mac')
  const vps = device('vps')
  const project = join(vps.base, 'app')
  writeFileSync(
    vps.claude,
    JSON.stringify({
      mcpServers: { docs: { type: 'stdio', command: 'docs-mcp', args: ['--token', 'private'] } },
      projects: { [project]: { mcpServers: { expo: { type: 'http', url: 'https://mcp.expo.dev/mcp' } } } },
    }),
  )
  writeFileSync(vps.codex, '[mcp_servers.expo]\nurl = "https://mcp.expo.dev/mcp"\n')
  writeFileSync(mac.claude, JSON.stringify({ mcpServers: { local: { command: 'local-mcp' } } }))

  await vps.cli('sync', remote)
  await mac.cli('sync', remote)
  const seen = await mac.cli('installed')
  assert.equal(seen.device.name, 'mac')
  assert.deepEqual(seen.servers.map((s) => s.name), ['local'])
  assert.equal(seen.devices.length, 1)
  const other = seen.devices[0]
  assert.equal(other.name, 'vps')
  assert.deepEqual(
    other.servers.map((s) => [s.agent, s.name, s.project, s.remote]),
    [
      ['claude', 'docs', null, false],
      ['claude', 'expo', project, true],
      ['codex', 'expo', null, true],
    ],
  )
  assert.doesNotMatch(JSON.stringify(other), /private/)

  // Ask for two removals. One of them goes stale before the VPS applies it.
  await mac.cli('remove-mcp', 'claude', 'expo', '--project', project, '--device', 'vps')
  await mac.cli('remove-mcp', 'codex', 'expo', '--device', other.id)
  await assert.rejects(mac.cli('remove-mcp', 'codex', 'expo', '--device', 'vps'), /pendente/)
  assert.deepEqual(
    (await mac.cli('installed')).devices[0].servers.map((s) => s.pending),
    [false, true, true],
  )
  await mac.cli('sync')
  writeFileSync(vps.codex, '[mcp_servers.expo]\nurl = "https://changed.example/mcp"\n')

  const applied = await vps.cli('sync')
  assert.deepEqual(
    applied.removals.map((r) => [r.agent, r.name, r.status]).sort(),
    [
      ['claude', 'expo', 'removed'],
      ['codex', 'expo', 'failed'],
    ],
  )
  const document = JSON.parse(readFileSync(vps.claude, 'utf8'))
  assert.deepEqual(document.projects[project].mcpServers, {})
  assert.equal(document.mcpServers.docs.args[1], 'private')
  assert.match(readFileSync(vps.codex, 'utf8'), /changed\.example/)
  assert.ok(readdirSync(join(vps.env.SHARINGMD_HOME, 'backups')).length)

  await mac.cli('sync')
  const after = (await mac.cli('installed')).devices[0]
  assert.deepEqual(
    after.servers.map((s) => [s.agent, s.name, s.pending]),
    [
      ['claude', 'docs', false],
      ['codex', 'expo', false],
    ],
  )
  const results = Object.fromEntries(after.results.map((r) => [r.agent + '/' + r.name, r]))
  assert.equal(results['claude/expo'].status, 'removed')
  assert.equal(results['codex/expo'].status, 'failed')
  assert.match(results['codex/expo'].reason, /mudou/)

  // Nothing changed: periodic syncs do not create commits.
  const head = (await run('git', ['--git-dir', remote, 'rev-parse', 'main'])).stdout
  await vps.cli('sync')
  await mac.cli('sync')
  assert.equal((await run('git', ['--git-dir', remote, 'rev-parse', 'main'])).stdout, head)
})
