import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildMemoryGraph, memoryLinks } from '../public/memory-graph.js'

test('memory links use SharingMD identifiers and deduplicate by first appearance', () => {
  const max = 'x'.repeat(64)
  const body = [
    '[[ola-mundo]] [[ola-mundo]] [[a_2]] [[123]] [[a_2]]',
    '[[Título]] [[a b]] [[a--b]] [[_x]] [[x-]] [[constructor]] [[a/b]] [[x|alias]]',
    '\\[[literal]] \\\\[[real]] [[incompleto]',
    `[[${max}]] [[${max}x]]`,
  ].join('\n')
  assert.deepEqual([...memoryLinks(body)], ['ola-mundo', 'a_2', '123', 'real', max])
})

test('links inside fenced code including longer and unclosed fences are ignored', () => {
  const body = [
    '[[inicio]]',
    '  ````md',
    '[[exemplo]]',
    '```',
    '[[ainda-codigo]]',
    '`````  ',
    '[[meio]]',
    '~~~text',
    '```',
    '[[exemplo]]',
    '~~~',
    '[[fim]]',
    '```',
    '[[sem-fim]]',
  ].join('\r\n')
  assert.deepEqual([...memoryLinks(body)], ['inicio', 'meio', 'fim'])
})

test('inline code can have nested backticks and soft breaks; literal backticks do not hide links', () => {
  const body = [
    '[[antes]] `[[inline]]` ``[[codigo]] ` interno`` [[depois]]',
    '`texto',
    '[[outra-linha]]`',
    '',
    'um ` isolado [[visivel]]',
  ].join('\n')
  assert.deepEqual([...memoryLinks(body)], ['antes', 'depois', 'visivel'])
})

test('forward references, backlinks, cycles, self links, shared missing IDs and isolated notes', () => {
  const first = { id: 'a', title: 'Mesmo título', body: '[[b]] [[b]] [[a]] [[falta]]' }
  const second = { id: 'b', title: 'Mesmo título', body: '[[falta]] [[a]]' }
  const nodes = buildMemoryGraph([first, second, first, { id: 'c', title: 'Isolada', body: '`[[a]]`' }])
  assert.equal(nodes.size, 4)
  assert.equal(nodes.get('b').item, second)
  assert.deepEqual([...nodes.get('a').outgoing], ['b', 'a', 'falta'])
  assert.deepEqual([...nodes.get('a').incoming], ['a', 'b'])
  assert.deepEqual([...nodes.get('b').incoming], ['a'])
  assert.deepEqual([...nodes.get('falta').incoming], ['a', 'b'])
  assert.equal(nodes.get('falta').item, undefined)
  assert.equal(nodes.get('c').incoming.size + nodes.get('c').outgoing.size, 0)
  assert.equal(buildMemoryGraph([]).size, 0)
})
