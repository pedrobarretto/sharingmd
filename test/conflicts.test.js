import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { device, library, run } from './sync-fixture.js'

describe('conflicts', { concurrency: 3 }, () => {
  // Both devices change the same items after a first sync.
  async function diverge(items) {
    const { url } = library()
    const [a, b] = [device('a'), device('b')]
    for (const [path, [start]] of Object.entries(items)) if (start !== null) a.write(path, start)
    await a.sync(url)
    await b.sync(url)
    for (const [path, [, onA, onB]] of Object.entries(items))
      for (const [each, text] of [[a, onA], [b, onB]])
        text === null ? rmSync(each.file(path), { recursive: true, force: true }) : each.write(path, text)
    await a.sync()
    return { a, b }
  }
  const ask = (device) =>
    run(process.execPath, ['--input-type=module', '-e', `console.log(JSON.stringify(await (await import(${JSON.stringify(resolve('src/sync.js'))})).conflicts()))`], { env: device.env }).then(({ stdout }) => JSON.parse(stdout))
  const answer = (device, keep) =>
    run(process.execPath, ['--input-type=module', '-e', `await (await import(${JSON.stringify(resolve('src/sync.js'))})).sync(undefined, { keep: ${JSON.stringify(keep)} })`], { env: device.env })

  test('a conflict shows both versions and is settled with the chosen one', async () => {
    const { a, b } = await diverge({
      'memories/plan.md': ['# Plan\n\nOne\n', '# Plan\n\nFrom A\n', '# Plan\n\nFrom B\n'],
      'memories/notes.md': ['# Notes\n\nOne\n', '# Notes\n\nNotes from A\n', '# Notes\n\nNotes from B\n'],
    })
    await assert.rejects(b.sync(), /Conflito em memories\/notes.md, memories\/plan.md/)
    assert.match(b.read('memories/plan.md'), /From B/)
    const [notes, plan] = await ask(b)
    assert.deepEqual([plan.item, plan.local.text, plan.remote.text], ['memories/plan.md', '# Plan\n\nFrom B', '# Plan\n\nFrom A'])
    // The person learns which device each version came from.
    const id = (each) => JSON.parse(readFileSync(join(each.user, '.sharingmd/device.json'), 'utf8')).id
    assert.deepEqual([plan.local.device, plan.remote.device], [id(b), id(a)])
    assert.ok(Date.parse(plan.remote.at))

    const choose = ({ item, local, remote }, keep) => [item, { keep, local: local.version, remote: remote.version }]
    // One answer is not enough for two items.
    await assert.rejects(answer(b, Object.fromEntries([choose(plan, 'remote')])), /Conflito em/)
    // Text edited after the person compared the versions is not replaced.
    const both = Object.fromEntries([choose(plan, 'remote'), choose(notes, 'local')])
    b.write('memories/plan.md', '# Plan\n\nEdited since\n')
    await assert.rejects(answer(b, both), /Conflito em/)
    assert.match(b.read('memories/plan.md'), /Edited since/)

    b.write('memories/plan.md', '# Plan\n\nFrom B\n')
    await assert.rejects(b.sync(), /Conflito em/)
    await answer(b, both)
    await a.sync()
    for (const each of [a, b]) {
      assert.match(each.read('memories/plan.md'), /From A/)
      assert.match(each.read('memories/notes.md'), /Notes from B/)
    }
    assert.equal((await b.status()).failure, undefined)
    assert.deepEqual(await ask(b), [])
  })

  test('an edit against a deletion, and a skill, follow the chosen version as a whole', async () => {
    const skill = (text) => `---\nname: build\ndescription: Build\n---\n\n${text}\n`
    const { a, b } = await diverge({
      'memories/gone.md': ['# Gone\n\nOne\n', null, '# Gone\n\nEdited on B\n'],
      'skills/build/SKILL.md': [skill('Run v1'), skill('Run v2'), skill('Run v3')],
      'skills/build/run.sh': ['echo 1\n', 'echo 2\n', 'echo 1\n'],
    })
    await assert.rejects(b.sync(), /Conflito em memories\/gone.md, skills\/build\./)
    const [gone, build] = await ask(b)
    assert.equal(gone.remote.text, null)
    assert.deepEqual(build.files, ['SKILL.md', 'run.sh'])
    // Git alone would take the new script from A and keep the old instructions from B.
    const result = JSON.parse(
      (await run(process.execPath, [resolve('src/cli.js'), 'sync', '--keep', 'local'], { env: b.env })).stdout,
    )
    assert.deepEqual(result.sent, { memories: 1, skills: 1, mcps: 0 })
    assert.deepEqual([b.read('skills/build/SKILL.md'), b.read('skills/build/run.sh')], [skill('Run v3'), 'echo 1\n'])
    await a.sync()
    assert.match(a.read('memories/gone.md'), /Edited on B/)
    assert.equal(a.read('skills/build/run.sh'), 'echo 1\n')
  })

  test('a deletion can win, and a sync says how many items moved', async () => {
    const { a, b } = await diverge({ 'memories/gone.md': ['# Gone\n\nOne\n', null, '# Gone\n\nEdited on B\n'] })
    await assert.rejects(b.sync(), /Conflito em/)
    await run(process.execPath, [resolve('src/cli.js'), 'sync', '--keep', 'remote'], { env: b.env })
    assert.equal(b.read('memories/gone.md'), null)
    a.write('memories/one.md', 'One')
    a.write('memories/two.md', 'Two')
    a.write('mcps/issues.json', JSON.stringify({ type: 'http', url: 'https://issues.example/mcp' }))
    assert.deepEqual((await a.sync()).sent, { memories: 2, skills: 0, mcps: 1 })
    const { received, sent } = await b.sync()
    assert.deepEqual([received, sent], [{ memories: 2, skills: 0, mcps: 1 }, { memories: 0, skills: 0, mcps: 0 }])
  })
})
