import test from 'node:test'
import assert from 'node:assert/strict'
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
