import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'sharingmd-context-cost-'))
Object.assign(process.env, {
  HOME: home,
  SHARINGMD_HOME: join(home, 'data'),
  CLAUDE_CONFIG_DIR: join(home, 'claude'),
  CODEX_HOME: join(home, 'codex'),
})
after(() => rmSync(home, { recursive: true, force: true }))
const { catalog, initialize, json, location, locked, save, write } = await import('../src/store.js')
const { apply, guide } = await import('../src/agents.js')
const { access, gatewayAccess, saveAccess } = await import('../src/access.js')
const { registerContext } = await import('../src/mcp.js')
const { saveToolList, toolList } = await import('../src/tool-list.js')
const { contextCost } = await import('../src/context-cost.js')
initialize()

const cost = (key) => contextCost(key, catalog().skills)
const change = (key, settings) => saveAccess({ key, settings: { ...access()[key], ...settings }, previous: access()[key] })
const tool = (name, words) => ({ name, description: 'word '.repeat(words), inputSchema: { type: 'object', properties: {} } })

test('the context cost follows what an agent loads, and counts blocked tools apart', () => {
  save({ kind: 'mcps', id: 'issues', data: { type: 'http', url: 'https://issues.example/mcp' } })
  save({ kind: 'mcps', id: 'silent', data: { type: 'http', url: 'https://silent.example/mcp' } })
  save({ kind: 'skills', id: 'build', data: '---\nname: build\ndescription: Builds it\n---\n\nRun\n' })
  assert.equal(cost('codex'), null)

  change('claude', { gateway: false })
  apply('claude')
  const direct = cost('claude')
  assert.equal(direct.direct, true)
  assert.equal(direct.instructions, guide.length)
  assert.deepEqual(direct.skills, { build: 'build Builds it'.length })
  assert.ok(direct.sharingmd > 1000 && direct.sharingmd < 6000, String(direct.sharingmd))

  change('codex', { gateway: true, denied: { issues: ['large'] } })
  apply('codex')
  assert.deepEqual(cost('codex').skills, {})
  assert.deepEqual(cost('codex').centralSkills, ['build'])
  const full = cost('codex').sharingmd
  change('codex', { denied: { ...access().codex.denied, sharingmd: ['read_skill'] } })
  assert.ok(cost('codex').sharingmd < full)
  assert.deepEqual(cost('codex').servers, { issues: null, silent: null })
  const peers = new Map([['issues', { tools: [tool('small', 2), tool('large', 200)] }]])
  saveToolList('codex', gatewayAccess('codex').servers, peers)
  const { issues, silent } = cost('codex').servers
  assert.equal(silent, false)
  assert.deepEqual([issues.tools, issues.blocked], [1, 1])
  assert.ok(issues.size > 50 && issues.size < 120, String(issues.size))
  assert.ok(issues.saved - issues.size === 198 * 5)

  // Listings from earlier versions have names only. They are measured in the next session.
  const file = join(home, 'data/tools-codex.json')
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  delete saved.issues.sizes
  write(file, json(saved))
  assert.equal(cost('codex').servers.issues, null)
  assert.deepEqual(toolList('codex').issues, ['large', 'small'])
})

test('search results leave out what only a full read needs', async () => {
  await locked(() => save({ kind: 'memories', id: 'plan', data: { title: 'Plan', body: 'Canary first' } }))
  const tools = {}
  registerContext('claude', ({ name }, run) => (tools[name] = run))
  const call = async (name, input) => JSON.parse((await tools[name](input)).content[0].text)
  const { items } = await call('search_memories', { query: 'canary', offset: 0 })
  assert.deepEqual([items[0].id, items[0].version], ['plan', undefined])
  assert.equal((await call('read_memory', { id: 'plan' })).version.length, 64)
  const skills = await call('search_skills', { query: 'builds', offset: 0 })
  assert.deepEqual([skills.items[0].id, skills.items[0].version], ['build', undefined])
})
