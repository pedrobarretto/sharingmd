import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  statSync,
  rmSync,
  existsSync,
  mkdirSync,
  symlinkSync,
  appendFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'gateway-activity-'))
after(() => rmSync(root, { recursive: true, force: true }))
process.env.SHARINGMD_HOME = root
const { activity, recordCall, clearActivity } = await import('../src/activity.js')
const folder = join(root, 'activity')
const path = (date = new Date()) => join(folder, date.toISOString().slice(0, 10) + '.jsonl')
const event = { agent: 'claude', server: 'docs', tool: 'search', durationMs: 100, ok: true, cached: false }

test('activity is private, bounded, counts actual calls and never stores tool data', async () => {
  mkdirSync(folder)
  const stale = path(new Date(0))
  writeFileSync(stale, '{}')
  const file = path()
  for (let i = 1; i <= 100; i++)
    recordCall({
      ...event,
      durationMs: i,
      ok: i % 2 === 0,
      cached: i % 3 === 0,
      arguments: 'secret',
      response: 'sensitive',
      sessionId: 'private-id',
    })
  assert.equal(existsSync(stale), false)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.doesNotMatch(readFileSync(file, 'utf8'), /secret|sensitive|private-id/)
  recordCall({ ...event, agent: 'codex', server: 'sharingmd', tool: 'search_memories' })
  recordCall({ ...event, server: '../nope' })
  const result = await activity({ agent: 'claude', days: 30 })
  assert.equal(result.daily.length, 30)
  assert.deepEqual(result.totals, { calls: 100, errors: 50, cached: 33, averageMs: 51, p95Ms: 95 })
  assert.equal(result.recent.length, 50)
  assert.deepEqual(result.servers, ['docs'])
  assert.equal(result.tools[0].calls, 100)
  assert.equal(result.agents[0].agent, 'claude')
  assert.equal(result.partial, false)
  assert.equal((await activity({ server: 'sharingmd' })).totals.calls, 1)
  assert.equal(
    (await activity()).daily.reduce((total, row) => total + row.calls, 0),
    101,
  )
  await assert.rejects(activity({ days: 1 }))
  await assert.rejects(activity({ server: '../test' }))
  appendFileSync(file, 'bad\n' + JSON.stringify({ ...event, at: Date.now(), extra: 'secret' }) + '\n')
  const report = await activity()
  assert.equal(report.partial, true)
  assert.doesNotMatch(JSON.stringify(report), /secret/)
  clearActivity()
  assert.equal((await activity()).totals.calls, 0)
  const unrelated = join(root, 'other')
  writeFileSync(unrelated, 'do not touch')
  symlinkSync(unrelated, file)
  recordCall(event)
  assert.equal((await activity()).partial, true)
  clearActivity()
  assert.equal(readFileSync(unrelated, 'utf8'), 'do not touch')
})
