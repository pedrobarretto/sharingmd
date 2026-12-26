import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

test('manual discovery only starts a reviewed, current and enabled server and never calls a tool', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'sharingmd-probe-'))
  t.after(() => rmSync(home, { force: true, recursive: true }))
  const env = { HOME: home, CODEX_HOME: join(home, '.codex'), PATH: process.env.PATH }
  const run = (...args) => JSON.parse(execFileSync(process.execPath,
    [resolve('src/cli.js'), ...args, '--home', home], { env, stdio: 'pipe', encoding: 'utf8' }))
  const log = join(home, 'events')
  const servers = join(home, 'library', 'mcps')
  mkdirSync(servers, { recursive: true })
  const config = JSON.stringify({ type: 'stdio', command: process.execPath,
    args: [resolve('test/fixtures/gateway-upstream.js'), log], env: ['FIXTURE_KEY'] })
  const path = join(servers, 'docs.json')
  writeFileSync(path, config)
  const version = createHash('sha256').update(config).digest('hex')
  const check = () => run('probe', 'codex', 'docs', version)
  const policy = { gateway: true, disabledSkills: [], disabledServers: [], denied: { docs: ['hidden'] }, cacheSeconds: 0 }
  const save = () => writeFileSync(join(home, 'access.json'), JSON.stringify({ codex: policy }))
  save()
  assert.equal(check().error, 'approval')
  run('apply', 'codex')
  assert.equal(check().error, 'environment')
  env.FIXTURE_KEY = 'example-credential'
  env.PRIVATE_KEY_FOR_TEST = 'unrelated'
  assert.equal(run('probe', 'codex', 'docs', '0'.repeat(64)).error, 'approval')
  assert.ok(!existsSync(log))
  assert.deepEqual(check(), { id: 'docs', status: 'verified', tools: '5' })
  policy.disabledServers.push('docs')
  save()
  assert.equal(check().error, 'approval')
  policy.disabledServers = []
  save()
  writeFileSync(path, config + '\n')
  assert.equal(check().error, 'approval')
  writeFileSync(path, config)
  writeFileSync(join(env.CODEX_HOME, 'config.toml'), '')
  assert.equal(check().error, 'approval')
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), ['started', 'closed'])
})
