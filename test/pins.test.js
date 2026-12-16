import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'smd-pin-'))
after(() => rmSync(root, { recursive: true, force: true }))
process.env.SHARINGMD_HOME = root
const { locked, save, pinMemory, getItem, remove, search } = await import('../src/store.js')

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
