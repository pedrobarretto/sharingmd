import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'smd-pin-'))
after(() => rmSync(root, { recursive: true, force: true }))
process.env.SHARINGMD_HOME = root
const { locked, save, pinMemory, getItem, remove, restore, search } = await import('../src/store.js')

test('pins move memories up without modifying the Markdown or granting access to a new version', async () => {
  await locked(() => {
    const data = { title: 'Teste', body: 'texto' }
    const first = save({ kind: 'memories', id: 'one', data })
    const second = save({ kind: 'memories', id: 'two', data })
    pinMemory({ id: 'two', version: second.version, pinned: true })
    assert.equal(search()[0].id, 'two')
    assert.equal(search()[0].pinned, true)
    assert.deepEqual(getItem('memories', 'two'), second)
    assert.equal(existsSync(join(root, 'library', 'pins.json')), false)
    const update = save({
      kind: 'memories',
      id: 'one',
      data: { ...data, title: 'novo' },
      version: first.version,
    })
    assert.throws(() => pinMemory({ id: 'one', version: first.version, pinned: true }))
    assert.equal(search()[0].id, 'two')
    pinMemory({ id: 'one', version: update.version, pinned: true })
    pinMemory({ id: 'two', version: second.version, pinned: false })
    assert.equal(search()[0].id, 'one')
    remove({ kind: 'memories', id: 'one', version: update.version })
    save({ kind: 'memories', id: 'one', data })
    assert.ok(search().every((item) => !item.pinned))
  })
})

test('a removed item comes back as it was, and never over another one', async () => {
  await locked(() => {
    const memory = save({ kind: 'memories', id: 'undo', data: { title: 'Undo', body: 'text' } })
    pinMemory({ id: 'undo', version: memory.version, pinned: true })
    const removed = remove({ kind: 'memories', id: 'undo', version: memory.version })
    assert.equal(getItem('memories', 'undo'), null)
    assert.equal(restore({ kind: 'memories', id: 'undo', ...removed }).version, memory.version)
    assert.equal(search().find(({ id }) => id === 'undo').pinned, true)
    // It left the trash, and only names inside the trash are accepted.
    assert.throws(() => restore({ kind: 'memories', id: 'undo', ...removed }), /já existe/)
    assert.throws(() => restore({ kind: 'memories', id: 'gone', ...removed }), /lixeira/)
    assert.throws(() => restore({ kind: 'memories', id: 'undo2', trash: '../library/memories' }))

    const source = '---\nname: build\ndescription: Build\n---\n\nRun\n'
    const skill = save({ kind: 'skills', id: 'build', data: source })
    const first = remove({ kind: 'skills', id: 'build', version: skill.version })
    save({ kind: 'skills', id: 'build', data: source.replace('Run', 'Other') })
    assert.throws(() => restore({ kind: 'skills', id: 'build', ...first }), /já existe/)
    assert.match(getItem('skills', 'build').source, /Other/)
  })
})
