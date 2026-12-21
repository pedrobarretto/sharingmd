import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, readlinkSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const home = mkdtempSync(join(tmpdir(), 'sharingmd-lock-'))
process.env.SHARINGMD_HOME = home
after(() => rmSync(home, { recursive: true, force: true }))
const { locked } = await import('../src/store.js')
const lock = join(home, '.lock')
const child = (code) =>
  spawn(process.execPath, ['--input-type=module', '-e', code], {
    env: { ...process.env, STORE: new URL('../src/store.js', import.meta.url).href },
    stdio: ['ignore', 'pipe', 'inherit'],
  })

test('others wait their turn while the library is in use', async () => {
  const order = []
  await Promise.all([
    locked(async () => {
      order.push('first')
      await delay(150)
      order.push('done')
    }),
    locked(() => order.push('second')),
  ])
  assert.deepEqual(order, ['first', 'done', 'second'])
})

test('a lock left by a killed process is recovered', async () => {
  const holder = child(`const { locked } = await import(process.env.STORE)
    await locked(async () => { console.log('held'); await new Promise((done) => setTimeout(done, 30000)) })`)
  await once(holder.stdout, 'data')
  await assert.rejects(locked(() => {}, { wait: 100 }), /ocupada/)
  holder.kill('SIGKILL')
  await once(holder, 'exit')
  assert.ok(existsSync(lock))
  assert.equal(await locked(() => 'recovered', { wait: 0 }), 'recovered')
  assert.ok(!existsSync(lock))
})

test('a lock without a verifiable owner is kept until it is clearly old', async () => {
  const { pid } = spawnSync(process.execPath, ['-e', ''])
  // A process in another container and content written by something else.
  for (const content of [pid + ' pid:[1]', 'busy', '']) {
    writeFileSync(lock, content)
    await assert.rejects(locked(() => {}, { wait: 0 }), /ocupada/)
    assert.equal(readFileSync(lock, 'utf8'), content)
    const old = Date.now() / 1000 - 660
    utimesSync(lock, old, old)
    assert.equal(await locked(() => 'recovered', { wait: 0 }), 'recovered')
  }
})

// Without this step, two processes that saw the same abandoned lock could each delete the other's new one.
test('only one process at a time recovers an abandoned lock', async () => {
  const guard = lock + '.recover'
  const owner = (pid) => {
    let space = ''
    try {
      space = ' ' + readlinkSync('/proc/self/ns/pid')
    } catch {
      /* Only Linux separates pids by namespace. */
    }
    return pid + space
  }
  const { pid } = spawnSync(process.execPath, ['-e', ''])
  writeFileSync(lock, owner(pid))
  writeFileSync(guard, owner(process.pid))
  await assert.rejects(locked(() => {}, { wait: 100 }), /ocupada/)
  assert.equal(readFileSync(lock, 'utf8'), owner(pid))
  // The process that was recovering it also died.
  writeFileSync(guard, owner(pid))
  assert.equal(await locked(() => 'recovered', { wait: 1000 }), 'recovered')
  assert.ok(!existsSync(lock) && !existsSync(guard))
})
