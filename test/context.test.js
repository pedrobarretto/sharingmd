import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ContextIndex } from '../src/context.js'

const note = (id, body, title = id) => ({ id, version: 'v1', title, body })

test('rank before paging, preserve tie order and find a late passage instead of the first word', () => {
  const index = new ContextIndex()
  const topic = 'Publicação canário'
  const filler = 'Outro tópico. '.repeat(80)
  const distractors = Array.from({ length: 31 }, (_, i) => note('n' + i, 'Publicação ' + filler + 'canário'))
  const relevant = note('recipe', 'Publicação ' + filler + '\n## Procedimento\nPublicação   canário: 5%.')
  const exact = note('rollout', 'Ver [[recipe]]', topic)
  const rows = [...distractors, relevant, exact]
  const query = 'PUBLICACAO canario'
  const result = index.search(rows, query, 0, 2)
  assert.equal(result.total, rows.length)
  assert.deepEqual(
    result.items.map((row) => row.id),
    ['rollout', 'recipe'],
  )
  assert.equal(result.items[1].excerpt, '## Procedimento Publicação canário: 5%.')
  assert.deepEqual(result.items[1].backlinks, ['rollout'])
  assert.equal(index.search(rows, query, 2, 1).items[0].id, 'n0')
  assert.equal(index.search(rows, '').items[0].id, 'n0')
  assert.equal(index.search(rows, 'canario missing').total, 0)
})

test('links and backlinks use only the current snapshot including non-hits, never older versions', () => {
  const index = new ContextIndex()
  const target = note('target', 'decisão [[a]] [[a]] [[target]] [[missing]] `[[b]]` [[c]] [[d]] [[e]]')
  const refs = ['a', 'b', 'c', 'd', 'e'].map((id) => note(id, '[[target]]'))
  const [hit] = index.search([target, ...refs], 'decisao').items
  assert.deepEqual(hit.links, ['a', 'c', 'd'])
  assert.deepEqual(hit.backlinks, ['a', 'b', 'c'])
  const [isolated] = index.search([target]).items
  assert.ok(!isolated.links && !isolated.backlinks)
  const edited = { ...target, version: 'v2', body: 'alterada' }
  assert.equal(index.search([edited], 'decisao').total, 0)
  assert.equal(index.search([edited], 'alterada').items[0].excerpt, 'alterada')
})

test('overlapping skill excerpts preserve a match at a cut, omit YAML and never split surrogate pairs', () => {
  const source =
    '---\r\nname: build\r\ndescription: Tests\r\n---\r\n' +
    'x'.repeat(159) +
    '🌿' +
    'y'.repeat(75) +
    'smoke tests ' +
    '🌿'.repeat(400)
  const index = new ContextIndex()
  const [hit] = index.search(
    [{ id: 'build', version: 'one', description: 'Tests', source }],
    'smoke tests',
  ).items
  assert.ok(hit.excerpt.length <= 240 && hit.excerpt.isWellFormed())
  assert.match(hit.excerpt, /smoke tests/)
  assert.doesNotMatch(hit.excerpt, /description:/)
  assert.ok(!('source' in hit))
})
