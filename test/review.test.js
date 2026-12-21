import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'sharingmd-review-'))
Object.assign(process.env, {
  HOME: home,
  SHARINGMD_HOME: join(home, 'data'),
  CLAUDE_CONFIG_DIR: join(home, 'claude'),
  CODEX_HOME: join(home, 'codex'),
})
after(() => rmSync(home, { recursive: true, force: true }))
const { catalog, initialize, json, location, write } = await import('../src/store.js')
const { apply, status } = await import('../src/agents.js')
const { access, saveAccess } = await import('../src/access.js')

initialize()

const skill = (text) => `---\nname: build\ndescription: Build\n---\n\n${text}\n`
const server = (id, config) => write(location('mcps', id), json(config))
const changes = (key) => status(key, catalog()).review.changes
const issues = { type: 'http', url: 'https://issues.example/mcp', tokenEnv: 'ISSUES_TOKEN' }
const files = { type: 'stdio', command: 'npx', args: ['-y', 'files@1'], env: ['FILES_ROOT'] }

for (const key of ['claude', 'codex'])
  for (const gateway of [false, true])
    test(`${key} reviews what changed since the last approval, ${gateway ? 'through the gateway' : 'directly'}`, () => {
      const previous = access()[key]
      saveAccess({ key, settings: { ...previous, gateway }, previous })
      server('issues', issues)
      server('files', files)
      write(join(location('skills', 'build'), 'SKILL.md'), skill('Run v1'))
      if (!gateway)
        assert.deepEqual(
          changes(key).servers.map(({ id, before }) => [id, before]),
          [['files', null], ['issues', null]],
        )
      apply(key)
      assert.deepEqual(changes(key), { servers: [], skills: [] })

      // The same name now runs something else, one server left and another arrived.
      const changed = { ...files, args: ['-y', 'files@2'] }
      server('files', changed)
      rmSync(location('mcps', 'issues'))
      server('search', { type: 'http', url: 'https://search.example/mcp' })
      write(join(location('skills', 'build'), 'SKILL.md'), skill('Run v2'))
      const { servers, skills } = changes(key)
      assert.deepEqual(servers, [
        { id: 'files', before: files, after: changed },
        { id: 'issues', before: issues, after: null },
        { id: 'search', before: null, after: { type: 'http', url: 'https://search.example/mcp' } },
      ])
      assert.deepEqual(skills.map(({ id }) => id), ['build'])
      apply(key)
      rmSync(location('mcps', 'search'))
      apply(key)
    })
