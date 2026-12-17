import { test, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'

const root = mkdtempSync(join(tmpdir(), 'smd-memory-'))
const claude = join(root, 'claude')
const codex = join(root, 'codex')
const project = join(claude, 'projects/demo/memory')
const memories = join(codex, 'memories')
Object.assign(process.env, {
  CLAUDE_CONFIG_DIR: claude,
  CODEX_HOME: codex,
  SHARINGMD_HOME: join(root, 'store'),
})
beforeEach(() => rmSync(root, { recursive: true, force: true }))
after(() => rmSync(root, { recursive: true, force: true }))
const { locked, list, save } = await import('../src/store.js')
const { discoverMemories, importMemories } = await import('../src/memory-import.js')
const preview = () => locked(discoverMemories)
const copy = (keys) => locked(() => importMemories(keys))
function put(file, content) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}

test('preview respects agent homes, excludes indexes, sessions, secrets and symlinks, preserves originals', async () => {
  const file = join(project, 'tests.md')
  const raw = '---\nname: Testes\ntype: feedback\n---\n\nUse npm test.\n'
  put(file, raw)
  put(join(project, 'MEMORY.md'), '# Index\n- [test](tests.md) — description')
  put(join(project, 'secret.md'), 'token=' + 'example'.repeat(4))
  put(join(project, 'invalid.md'), '---\nbad: [\n---\nerror')
  put(join(claude, 'projects/demo/transcript.jsonl'), 'private')
  put(join(memories, 'memory_summary.md'), 'summary')
  put(join(memories, 'rollout_summaries/session.md'), 'session')
  put(join(root, 'other/note.md'), 'private')
  symlinkSync(join(root, 'other/note.md'), join(project, 'link.md'))
  symlinkSync(join(root, 'other'), join(claude, 'projects/link'))
  const { notes, skipped } = await preview()
  assert.equal(notes.length, 1)
  assert.equal(skipped, 2)
  assert.equal(notes[0].title, 'demo · Testes')
  assert.equal(notes[0].body, 'Use npm test.')
  assert.deepEqual(list('memories'), [])
  await copy([notes[0].key])
  assert.equal(readFileSync(file, 'utf8'), raw)
  assert.equal(list('memories')[0].body, notes[0].body)
  assert.equal((await preview()).notes[0].duplicate, true)
  await assert.rejects(copy([notes[0].key]), /seleção mudou/)
})

test('Codex task groups, matching bodies and changed previews never overwrite or partially apply a stale batch', async () => {
  put(join(project, 'MEMORY.md'), 'Keep the logs.\r\n')
  put(join(memories, 'MEMORY.md'), '# Task Group: Demo\n\nKeep the logs.\n# Task Group: API\nNew note.')
  put(join(memories, 'raw_memories.md'), '## Thread xyz\nredundant')
  const { notes } = await preview()
  assert.deepEqual(
    notes.map((n) => n.duplicate),
    [false, true, false],
  )
  assert.equal(notes[2].title, 'API')
  const keys = [notes[0].key, notes[2].key]
  put(join(project, 'MEMORY.md'), 'Changed')
  await assert.rejects(copy(keys), /seleção mudou/)
  await assert.rejects(copy(['../../etc/passwd']))
  assert.deepEqual(list('memories'), [])
  await locked(() =>
    save({ kind: 'memories', id: notes[2].id, data: { title: 'User', body: 'Do not replace' } }),
  )
  await assert.rejects(copy([notes[2].key]))
  assert.equal(list('memories')[0].body, 'Do not replace')
})

test('Codex reads generated memories from SQLite only when files are absent', async () => {
  mkdirSync(codex, { recursive: true })
  const db = new DatabaseSync(join(codex, 'memories_1.sqlite'))
  db.exec(
    "CREATE TABLE stage1_outputs(thread_id TEXT, raw_memory TEXT); INSERT INTO stage1_outputs VALUES ('thread', 'Saved note')",
  )
  db.close()
  assert.deepEqual(
    (await preview()).notes.map((n) => n.body),
    ['Saved note'],
  )
  put(join(memories, 'raw_memories.md'), '# Raw memories\n## Thread abc\ncwd: /demo\nSaved text')
  const { notes } = await preview()
  assert.equal(notes.length, 1)
  assert.equal(notes[0].project, '/demo')
})

test('the Mac CLI protocol imports only selected keys across a large preview', () => {
  for (let i = 0; i < 420; i++) put(join(project, i + '.md'), 'Demo ' + i)
  const run = (args, input) =>
    JSON.parse(execFileSync(process.execPath, ['src/cli.js', 'import-memories', ...args], { input }))
  const { notes } = run(['--dry-run'])
  assert.equal(notes.length, 420)
  const selected = notes.slice(1).map((n) => n.key)
  assert.equal(run([], JSON.stringify(selected)).imported.length, selected.length)
  assert.deepEqual(
    run(['--dry-run'])
      .notes.filter((n) => !n.duplicate)
      .map((n) => n.key),
    [notes[0].key],
  )
})
