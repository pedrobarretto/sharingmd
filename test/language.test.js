import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { chooseLanguage, errorMessage } from '../public/language.js'

test('language uses an explicit choice first, then Portuguese or English by default', () => {
  assert.equal(chooseLanguage('en', 'pt-BR'), 'en')
  assert.equal(chooseLanguage('pt-BR', 'en-US'), 'pt-BR')
  for (const language of ['pt', 'PT-br', 'pt-PT']) assert.equal(chooseLanguage(null, language), 'pt-BR')
  for (const language of ['fr', 'en-GB', undefined]) assert.equal(chooseLanguage('invalid', language), 'en')
})

test('localized API failures preserve the identifier and pass through unknown diagnostics', () => {
  const message = 'Conflito no MCP Memórias'
  assert.equal(errorMessage(message, 'en'), 'MCP conflict for Memórias')
  assert.equal(errorMessage(message, 'pt-BR'), message)
  assert.equal(errorMessage('Git exited 128', 'en'), 'Git exited 128')
})

test('the English dashboard has every message that its server can return', () => {
  const missing = []
  for (const name of readdirSync('src')) {
    // The CLI and the agents read these directly. The dashboard never shows them.
    if (['cli.js', 'mcp.js', 'gateway.js', 'reconcile.js'].includes(name)) continue
    const source = readFileSync('src/' + name, 'utf8')
    for (const [, message] of source.matchAll(/(?:\bError\(|\bbusy: |\breason: |\berror: )\s*'([^']*[^']) *'/g)) {
      const terminal = /^(?:Use |Emissor|Revise o servidor|Falha no|Comando|git )/.test(message)
      if (/\s/.test(message) && !terminal && errorMessage(message, 'en') === message) missing.push(name + ': ' + message)
    }
  }
  assert.deepEqual(missing, [])
})

test('names inside a message survive translation, whatever comes after them', () => {
  assert.equal(
    errorMessage('MCP não encontrado em build-server. Sincronize e tente de novo.', 'en'),
    'MCP server not found in build-server. Sync and try again.',
  )
  assert.equal(
    errorMessage('Já existe um pedido de remoção pendente para old-tracker.', 'en'),
    'A removal request is already pending for old-tracker.',
  )
})
