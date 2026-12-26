import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'sharingmd-install-'))
after(() => rmSync(root, { recursive: true, force: true }))
process.env.SHARINGMD_HOME = root
const { installSkill } = await import('../src/skill-install.js')
const { addConnector, addConnectors, connectors } = await import('../src/official-connectors.js')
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
    assert.throws(() => addConnectors(['vercel', 'unknown']), /desconhecido/)
    assert.throws(() => addConnectors(['vercel', 'vercel']), /desconhecido/)
    const batch = connectors.slice(0, 2).map(({ id }) => id)
    assert.deepEqual(addConnectors(batch).map(({ id }) => id), batch)
    assert.throws(() => addConnectors([connectors[2].id, batch[0]]), /existe/)
    for (const { id, url, tokenEnv } of connectors.slice(2)) {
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

test('batch review reuses a pinned tree and commits nothing if any selection is stale or already present', async () => {
  const sources = ['one', 'two'].map((name) => ({ source: 'https://github.com/org/repo/blob/' + commit + '/' + name + '/SKILL.md' }))
  let trees = 0
  let replacement = 'two'
  const contents = (id) => Buffer.from('---\nname: ' + id + '\ndescription: Batch test\n---\nA skill')
  const load = async (url) => {
    if (url.includes('/git/trees/')) {
      trees++
      return Buffer.from(JSON.stringify({ tree: ['one', 'two'].map((name) => ({
        path: name + '/SKILL.md', type: 'blob', mode: '100644', size: contents(name).length,
      })) }))
    }
    assert.ok(url.startsWith('https://raw.githubusercontent.com/org/repo/' + commit))
    return contents(url.endsWith('/two/SKILL.md') ? replacement : 'one')
  }
  const { items } = await installSkill({ sources }, load)
  assert.deepEqual(items.map(({ id }) => id), ['one', 'two'])
  assert.equal(trees, 1)
  const confirmed = sources.map((entry, index) => ({ ...entry, confirm: items[index].version }))
  replacement = 'six'
  await assert.rejects(installSkill({ sources: confirmed }, load), /mudou/)
  assert.equal(getItem('skills', 'one'), null)
  replacement = 'two'
  await installSkill(confirmed[1], load)
  await assert.rejects(installSkill({ sources: confirmed }, load), /já está/)
  assert.equal(getItem('skills', 'one'), null)
  assert.equal(getItem('skills', 'two').source, contents('two').toString())
  await assert.rejects(installSkill({ sources: [confirmed[0], confirmed[0]] }, load), /mesmo nome/)
  await assert.rejects(installSkill({ sources: [confirmed[0], sources[1]] }, load), /mudou/)
  const { items: added } = await installSkill({ sources: [confirmed[0]] }, load)
  assert.equal(added[0].version, getItem('skills', 'one').version)
})

test('large selections read a single pinned archive and verify only the requested blobs before saving', async () => {
  const cwd = mkdtempSync(join(root, 'remote-'))
  const git = (...args) => execFileSync('git', args, { cwd })
  git('init', '-q')
  const names = ['archive-one', 'archive-two', 'unselected']
  for (const name of names) {
    mkdirSync(join(cwd, name))
    writeFileSync(join(cwd, name, 'SKILL.md'), `---\nname: ${name}\ndescription: Archive test\n---\nReview me.`)
    for (let i = 0; i < 6; i++) writeFileSync(join(cwd, name, 'ref-' + i), Buffer.from([i, 0, 255]))
  }
  git('add', '.')
  const treeID = git('write-tree').toString().trim()
  const tree = git('ls-tree', '-rl', treeID).toString().trim().split('\n').map((line) => {
    const [mode, type, sha, size, path] = line.split(/\s+/)
    return { mode, type, sha, size: Number(size), path }
  })
  const zip = git('archive', '--format=zip', '--prefix=demo-' + commit + '/', treeID)
  const sources = names.slice(0, 2).map((name) => ({ source: `https://github.com/org/repo/tree/${commit}/${name}` }))
  const calls = []
  const load = async (url) => {
    calls.push(url)
    if (url.endsWith('/git/trees/' + commit + '?recursive=1')) return Buffer.from(JSON.stringify({ tree }))
    assert.equal(url, 'https://codeload.github.com/org/repo/zip/' + commit)
    return zip
  }
  const { items } = await installSkill({ sources }, load)
  assert.equal(calls.length, 2)
  assert.deepEqual(items.map(({ files }) => files.length), [7, 7])
  const confirmed = sources.map((entry, i) => ({ ...entry, confirm: items[i].version }))
  const ref = tree.find((file) => file.path === 'archive-two/ref-3')
  const correct = ref.sha
  ref.sha = '0'.repeat(40)
  await assert.rejects(installSkill({ sources: confirmed }, load), /mudou/)
  assert.equal(getItem('skills', 'archive-one'), null)
  ref.sha = correct
  await installSkill({ sources: confirmed }, load)
  assert.deepEqual(readFileSync(join(root, 'library/skills/archive-two/ref-3')), Buffer.from([3, 0, 255]))
  assert.equal(getItem('skills', 'unselected'), null)
})
