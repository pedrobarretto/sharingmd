import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, symlinkSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

const root = mkdtempSync(join(tmpdir(), 'sharing-usage-'))
after(() => rmSync(root, { recursive: true, force: true }))
const env = { HOME: root, CODEX_HOME: join(root, 'cx'), CLAUDE_CONFIG_DIR: join(root, 'cc') }
const cli = (...args) =>
  JSON.parse(
    execFileSync(process.execPath, [resolve('src/cli.js'), 'usage', ...args], { env, stdio: 'pipe' }),
  )
const today = Date.now()
const past = today - 10 * 86400000
function fixture(name, time) {
  return readFileSync('macos/Tests/Fixtures/' + name + '.jsonl', 'utf8').replace(
    /2026-12-10T12:(\d+):(\d+)\.000Z/g,
    (_, m, s) => new Date(time - 600000 + m * 60000 + s * 1000).toISOString(),
  )
}
const codex = join(env.CODEX_HOME, 'sessions/2026/01/01')
const claude = join(env.CLAUDE_CONFIG_DIR, 'projects/project')
mkdirSync(codex, { recursive: true })
mkdirSync(claude, { recursive: true })
writeFileSync(join(codex, 'one.jsonl'), fixture('codex', today).trim())
writeFileSync(join(claude, 'two.jsonl'), fixture('claude', today))
writeFileSync(
  join(claude, 'old.jsonl'),
  fixture('claude', past).replaceAll('shared-id', 'older').replaceAll('skill-secret', 'oldskill'),
)
writeFileSync(
  join(root, 'private.jsonl'),
  fixture('claude', today).replaceAll('docs', 'secret').replaceAll('shared-id', 'link'),
)
symlinkSync(join(root, 'private.jsonl'), join(claude, 'link.jsonl'))
symlinkSync(root, join(codex, 'loop'))

test('usage deduplicates results, separates reads and keeps session content private', () => {
  const report = cli()
  assert.equal(report.files, 3)
  assert.equal(report.partial, false)
  assert.deepEqual(report.totals, { skills: 3, reads: 1, mcps: 4, known: 3, errors: 2 })
  assert.equal(report.daily.length, 7)
  assert.equal(
    report.daily.reduce((sum, d) => sum + d.mcps, 0),
    4,
  )
  assert.equal(report.skills[0].name, 'build')
  assert.equal(report.skills[0].reads, 1)
  assert.equal(report.tools[0].count, 2)
  assert.equal(report.tools[0].errors, 1)
  assert.equal(report.agents[0].name, 'codex')
  assert.equal(report.recent[0].name, 'review')
  assert.doesNotMatch(JSON.stringify(report), /secret|shared-id|\.jsonl|SKILL\.md|private/)
  assert.equal(existsSync(join(root, '.sharingmd')), false)
})

test('filters by agent, days and server and rejects untrusted input', () => {
  const report = cli('30', 'claude')
  assert.equal(report.files, 2)
  assert.equal(report.daily.length, 30)
  assert.equal(report.totals.mcps, 2)
  assert.equal(report.totals.errors, 2)
  const filtered = cli('7', 'codex', 'docs')
  assert.equal(filtered.totals.skills, 0)
  assert.equal(filtered.totals.mcps, 2)
  assert.equal(filtered.totals.known, 1)
  assert.throws(() => cli('0'))
  assert.throws(() => cli('7', '../'))
})

test('only an authenticated local request can read usage, even with a busy library', async (t) => {
  Object.assign(process.env, env)
  const { start } = await import('../src/web.js')
  const server = await start(0)
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port + '/api/usage'
  const request = (key, data) =>
    fetch(url, {
      method: 'POST',
      headers: { 'X-SharingMD': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
  assert.equal((await request('wrong', {})).status, 403)
  assert.equal((await request(server.sessionToken, { days: 100 })).status, 400)
  mkdirSync(join(root, '.sharingmd'))
  writeFileSync(join(root, '.sharingmd/.lock'), 'busy')
  writeFileSync(join(codex, 'bad.jsonl'), '{"type":"mcp_tool_call_end"\n' + 'x'.repeat(2200000) + '\n')
  const result = await (await request(server.sessionToken, { agent: 'codex' })).json()
  assert.equal(result.partial, true)
  assert.equal(result.totals.mcps, 3)
  assert.doesNotMatch(JSON.stringify(result), /secret/)
})
