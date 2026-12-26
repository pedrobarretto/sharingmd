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
  assert.deepEqual(result.issues, { unreadable: 0, invalid: 1, oversized: 1, limited: false })
  assert.equal(result.totals.mcps, 3)
  const extra = join(codex, 'new.jsonl')
  writeFileSync(extra, JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg',
    payload: { type: 'item_completed', item: { type: 'McpToolCall', server: 'added', tool: 'test', status: 'completed', id: 'added' } },
  }))
  const ask = async (filters) => (await request(server.sessionToken, filters)).json()
  const cached = await ask({ server: 'added' })
  assert.equal(cached.totals.mcps, 0)
  const [fresh, combined] = await Promise.all([ask({ agent: 'codex', refresh: true }), ask({ server: 'added', refresh: true })])
  assert.equal(fresh.totals.mcps, 4)
  assert.equal(combined.totals.mcps, 1)
  rmSync(extra)
  assert.doesNotMatch(JSON.stringify(result), /secret/)
})

test('tokens are counted once per request, and results by size, without keeping their text', () => {
  const home = mkdtempSync(join(root, 'tokens-'))
  const own = { ...env, CODEX_HOME: join(home, 'cx'), CLAUDE_CONFIG_DIR: join(home, 'cc') }
  const report = (...args) =>
    JSON.parse(execFileSync(process.execPath, [resolve('src/cli.js'), 'usage', ...args], { env: own, stdio: 'pipe' }))
  const store = (path, rows) => {
    mkdirSync(join(home, path, '..'), { recursive: true })
    writeFileSync(join(home, path), rows.map((row) => JSON.stringify(row)).join('\n') + '\n')
  }
  const at = (minutes) => new Date(Date.now() - minutes * 60000).toISOString()
  const usage = { input_tokens: 10, cache_creation_input_tokens: 200, cache_read_input_tokens: 5000, output_tokens: 40 }
  // Claude Code writes one row per block, each with the usage of the whole message.
  const message = (id, block) => ({ timestamp: at(5), type: 'assistant', requestId: 'r' + id, message: { id, usage, content: [block] } })
  store('cc/projects/one/a.jsonl', [
    message('m1', { type: 'text', text: 'hidden' }),
    message('m1', { type: 'tool_use', id: 't1', name: 'mcp__docs__search', input: { q: 'hidden' } }),
    { timestamp: at(4), type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'hidden'.repeat(100) }] }] } },
    message('m2', { type: 'text', text: 'hidden' }),
  ])
  // Codex repeats the last request when only its limits change.
  const count = (total, minutes) => ({
    timestamp: at(minutes),
    type: 'event_msg',
    payload: { type: 'token_count', info: { total_token_usage: { total_tokens: total }, last_token_usage: { input_tokens: 900, cached_input_tokens: 600, output_tokens: 50, total_tokens: 950 } } },
  })
  const rows = [
    count(500, 8 * 24 * 60),
    count(500, 10),
    count(950, 9),
    count(950, 8),
    { timestamp: at(7), type: 'event_msg', payload: { type: 'token_count', info: null } },
    { timestamp: at(7), type: 'event_msg', payload: { type: 'mcp_tool_call_end', call_id: 'c1', invocation: { server: 'docs', tool: 'read' }, result: { Ok: { content: [{ type: 'text', text: 'hidden' }, { type: 'image', data: 'hidden' }] } } } },
    count(1900, 6),
  ]
  store('cx/sessions/one.jsonl', rows)
  // A session continued in another file starts with a copy of the first one.
  store('cx/sessions/two.jsonl', [...rows, count(2850, 3)])

  const { tokens, daily, mcps, tools, recent } = report()
  assert.deepEqual(tokens, {
    claude: { requests: 2, input: 420, cached: 10000, output: 80 },
    codex: { requests: 3, input: 900, cached: 1800, output: 150 },
  })
  const sum = (kind) => daily.reduce((total, row) => total + row[kind], 0)
  assert.equal(sum('requests'), tokens.claude.requests + tokens.codex.requests)
  assert.deepEqual([sum('input'), sum('cached'), sum('output')], [1320, 11800, 230])
  assert.equal(mcps.find(({ name }) => name === 'docs').size, 606)
  assert.equal(tools.find(({ name }) => name === 'docs / search').size, 600)
  assert.doesNotMatch(JSON.stringify([tokens, daily, mcps, tools, recent]), /hidden/)
  // Agents record tokens per request, so a server filter has none to show.
  assert.equal(report('7', 'all', 'docs').tokens, null)
  assert.deepEqual(Object.keys(report('7', 'codex').tokens), ['codex'])
})

test('central skills count successful instruction reads once while retaining MCP metrics', () => {
  const home = mkdtempSync(join(root, 'central-'))
  const timestamp = new Date().toISOString()
  function put(dir, rows) {
    mkdirSync(join(home, dir), { recursive: true })
    writeFileSync(join(home, dir, 'session.jsonl'), rows.map(row => JSON.stringify({ timestamp, ...row })).join('\n'))
  }
  const call = (id, input, failed) => [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'mcp__sharingmd__read_skill', input }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: failed }] } },
  ]
  put('.claude/projects', [...call('a', { id: 'build' }), ...call('page', { id: 'build', offset: 16000 }), ...call('b', { id: 'hidden' }, true), ...call('c', { id: 'build', path: 'hidden.md' })])
  put('.codex/sessions', [
    { type: 'response_item', payload: { type: 'function_call', call_id: 'd', namespace: 'mcp__sharingmd', name: 'read_skill', arguments: '{"id":"build"}' } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'McpToolCall', id: 'd', server: 'sharingmd', tool: 'read_skill', status: 'completed' } } },
  ])
  const result = JSON.parse(execFileSync(process.execPath, [resolve('src/cli.js'), 'usage'], { env: { HOME: home } }))
  assert.deepEqual(result.totals, { skills: 2, reads: 2, mcps: 5, known: 5, errors: 1 })
  assert.equal(result.skills[0].name, 'build')
  assert.doesNotMatch(JSON.stringify(result), /hidden/)
})
