import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'sharingmd-install-'))
after(() => rmSync(root, { recursive: true, force: true }))
process.env.SHARINGMD_HOME = root
const { installSkill } = await import('../src/skill-install.js')
const { addConnector, connectors } = await import('../src/official-connectors.js')
const { getItem, locked } = await import('../src/store.js')

const document = Buffer.from('---\nname: demo\ndescription: Hello\n---\nCheck docs.')
const script = Buffer.from('#!/bin/sh\nexit 1')
const commit = 'c'.repeat(40)
function repository(mode = '100755', scriptData = script) {
  return async (url) => {
    if (url.endsWith('/commits/HEAD')) return Buffer.from(commit)
    if (url.endsWith('/git/trees/' + commit + '?recursive=1'))
      return Buffer.from(JSON.stringify({ tree: [
        { path: 'skills/demo/SKILL.md', type: 'blob', mode: '100644', size: document.length },
        { path: 'skills/demo/bin/run', type: 'blob', mode, size: scriptData.length },
        { path: 'other/SKILL.md', type: 'blob', mode: '100644', size: document.length },
      ] }))
    const prefix = 'https://raw.githubusercontent.com/org/repo/' + commit + '/skills/demo/'
    if (url === prefix + 'SKILL.md') return document
    if (url === prefix + 'bin/run') return scriptData
    assert.fail(url)
  }
}

test('GitHub picker pins the commit and checks the entire folder again before installation', async () => {
  const { choices } = await installSkill({ source: 'org/repo' }, repository())
  assert.equal(choices.length, 2)
  const source = choices[0].url
  assert.ok(source.includes(commit))
  const { files, version: confirm } = await installSkill({ source }, repository())
  assert.equal(files.length, 2)
  assert.equal(files[1].executable, true)
  await assert.rejects(installSkill({ source, confirm }, repository('120000')), /simbólico/)
  await assert.rejects(installSkill({ source, confirm }, repository('100644')), /mudou/)
  await assert.rejects(installSkill({ source, confirm }, repository('100755', Buffer.from('changed'))), /mudou/)
  assert.equal(existsSync(join(root, 'library/skills/demo')), false)
  const result = await installSkill({ source, confirm }, repository())
  const path = join(root, 'library/skills/demo/bin/run')
  assert.deepEqual(readFileSync(path), script)
  assert.ok(statSync(path).mode & 0o100)
  assert.equal(result.version, getItem('skills', 'demo').version)
  await assert.rejects(installSkill({ source, confirm }, repository()), /já está/)
})

test('URL preview accepts Markdown, rejects unsafe locations before download and never treats HTML as a skill', async () => {
  for (const source of ['http://example.org/a', 'https://127.0.0.1/a', 'https://[::1]/a',
    'https://user@example.org/a', 'https://example.org/a?q=1', 'https://localhost/a', 'https://example.org:8080/a'])
    await assert.rejects(installSkill({ source }, () => assert.fail('download attempted')), /HTTPS/)
  const source = 'https://example.org/SKILL.md'
  await assert.rejects(installSkill({ source }, () => Buffer.from('<html>')), /YAML/)
  const preview = await installSkill({ source }, () => document)
  assert.equal(preview.source, document.toString())
  assert.equal(preview.files.length, 1)
})

test('official connectors save portable definitions without modifying existing entries or approving agents', async () => {
  await locked(() => {
    for (const { id, url, tokenEnv } of connectors) {
      assert.equal(new URL(url).protocol, 'https:')
      const config = addConnector(id, true)
      assert.equal(getItem('mcps', id), null)
      assert.deepEqual(addConnector(id).config, config)
      assert.equal(config.tokenEnv, tokenEnv)
      assert.throws(() => addConnector(id), /existe/)
    }
    assert.throws(() => addConnector('unknown'), /desconhecido/)
  })
  for (const file of ['claude.json', 'codex.json', 'access.json']) assert.equal(existsSync(join(root, file)), false)
})
