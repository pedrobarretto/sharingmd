import { after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

const root = mkdtempSync(join(tmpdir(), 'sharingmd-sync-'))
after(() => rmSync(root, { recursive: true, force: true }))
const run = promisify(execFile)
const bin = join(root, 'bin')
mkdirSync(bin)
// Stands in for the network. It logs each connection and holds the ones that $HOLD matches.
writeFileSync(
  join(bin, 'ssh'),
  `#!/bin/sh
for last; do :; done
echo "$last" >> "$HOME/connections"
case "$last" in $HOLD) touch "$HOME/waiting"; while [ ! -e "$HOME/go" ]; do sleep 0.02; done;; esac
exec sh -c "$last"
`,
  { mode: 0o755 },
)

let count = 0
function library() {
  const path = join(root, 'library-' + count++ + '.git')
  execFileSync('git', ['init', '--quiet', '--bare', '-b', 'main', path])
  return { path, url: 'git@example:' + path }
}
function device(name) {
  const user = join(root, name + '-' + count++)
  mkdirSync(user)
  const env = { PATH: bin + ':' + process.env.PATH, HOME: user, HOLD: 'nothing' }
  const cli = async (args, extra) =>
    JSON.parse((await run(process.execPath, [resolve('src/cli.js'), ...args], { env: { ...env, ...extra } })).stdout)
  const file = (path) => join(user, '.sharingmd/library', path)
  return {
    user,
    env,
    file,
    sync: (remote, extra) => cli(remote ? ['sync', remote] : ['sync'], extra),
    status: async () => (await cli(['status'])).sync,
    reached: async () => {
      while (!existsSync(join(user, 'waiting'))) await delay(10)
    },
    release: () => writeFileSync(join(user, 'go'), ''),
    connections: () => readFileSync(join(user, 'connections'), 'utf8').trim().split('\n').length,
    read: (path) => (existsSync(file(path)) ? readFileSync(file(path), 'utf8') : null),
    write(path, text) {
      mkdirSync(join(file(path), '..'), { recursive: true })
      writeFileSync(file(path), text)
    },
  }
}

// Each test has its own library and devices.
describe('sync', { concurrency: 3 }, () => {
  test('agents can read and save memories while Git talks to the remote', async () => {
    const { url } = library()
    const a = device('a')
    a.write('memories/first.md', '# First\n\nBody\n')
    const syncing = a.sync(url, { HOLD: '*upload-pack*' })
    await a.reached()
    await run(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const { locked, save, search } = await import(${JSON.stringify(resolve('src/store.js'))})
         await locked(() => { if (search().length !== 1) throw Error() }, { wait: 0 })
         await locked(() => save({ kind: 'memories', id: 'meanwhile', data: { title: 'Meanwhile', body: 'Saved' } }), { wait: 0 })`,
      ],
      { env: a.env },
    )
    a.release()
    await syncing
    assert.match(a.read('memories/meanwhile.md'), /Saved/)
    assert.equal((await a.status()).pending, false)
  })

  test('two devices that publish at the same time both succeed', async () => {
    const { url } = library()
    const [a, b] = [device('a'), device('b')]
    await a.sync(url)
    await b.sync(url)
    a.write('memories/from-a.md', 'A')
    b.write('memories/from-b.md', 'B')
    // B has already fetched when A publishes, so the remote rejects its first attempt.
    const late = b.sync(null, { HOLD: '*receive-pack*' })
    await b.reached()
    await a.sync()
    b.release()
    await late
    await a.sync()
    for (const each of [a, b]) assert.deepEqual([each.read('memories/from-a.md'), each.read('memories/from-b.md')], ['A', 'B'])
  })

  test('a sync without changes needs a single connection', async () => {
    const { url } = library()
    const a = device('a')
    await a.sync(url)
    const before = a.connections()
    await a.sync()
    assert.equal(a.connections() - before, 1)
  })

  test('the reason for a failed background sync stays visible until a sync works', async () => {
    const { path, url } = library()
    const a = device('a')
    await a.sync(url)
    rmSync(path, { recursive: true })
    await assert.rejects(a.sync())
    const { failure, lastSync } = await a.status()
    assert.ok(failure.at > lastSync)
    assert.match(failure.message, /not appear to be a git repository|does not appear|repositor/i)
    execFileSync('git', ['init', '--quiet', '--bare', '-b', 'main', path])
    await a.sync()
    assert.equal((await a.status()).failure, undefined)
  })

  test('files that Finder leaves in the library do not block it and are never sent', async () => {
    const { path, url } = library()
    const a = device('a')
    a.write('skills/build/SKILL.md', '---\nname: build\ndescription: Build\n---\n\nRun.\n')
    for (const folder of ['memories', 'skills', 'skills/build', 'mcps', 'logins', 'devices']) a.write(folder + '/.DS_Store', 'x')
    await a.sync(url)
    assert.equal((await a.status()).pending, false)
    const { stdout } = await run('git', ['--git-dir', path, 'ls-tree', '-r', '--name-only', 'main'])
    assert.match(stdout, /skills\/build\/SKILL.md/)
    assert.doesNotMatch(stdout, /DS_Store/)
  })

  test('a sync that was killed during a merge does not block the next one, and manual merges are kept', async () => {
    const { url } = library()
    const [a, b] = [device('a'), device('b')]
    await a.sync(url)
    await b.sync(url)
    a.write('memories/from-a.md', 'A')
    b.write('memories/from-b.md', 'B')
    await a.sync()
    const killer = join(b.user, 'bin')
    mkdirSync(killer)
    const git = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
    writeFileSync(
      join(killer, 'git'),
      `#!/bin/sh\ncase "$*" in *--no-commit*) ${git} "$@"; kill -9 $PPID;; *) exec ${git} "$@";; esac\n`,
      { mode: 0o755 },
    )
    const pending = b.file('.git/MERGE_HEAD')
    await assert.rejects(b.sync(null, { PATH: killer + ':' + b.env.PATH }))
    assert.ok(existsSync(pending))
    await b.sync()
    assert.deepEqual([b.read('memories/from-a.md'), b.read('memories/from-b.md')], ['A', 'B'])

    a.write('memories/from-a.md', 'A2')
    await a.sync()
    b.write('memories/from-b.md', 'B2')
    const manual = (...args) => run(git, ['-c', 'user.name=x', '-c', 'user.email=x@x', ...args], { cwd: b.file(''), env: b.env })
    await manual('commit', '-am', 'Local')
    await manual('fetch', url, 'refs/heads/main')
    await manual('merge', '--no-ff', '--no-commit', 'FETCH_HEAD')
    await assert.rejects(b.sync(), /Conclua a operação Git/)
    assert.ok(existsSync(pending))
  })

  test('watch mode finishes the current sync before it stops', async () => {
    const { url } = library()
    const a = device('a')
    const watch = spawn(process.execPath, [resolve('src/cli.js'), 'sync', url, '--watch'], {
      env: { ...a.env, HOLD: '*upload-pack*' },
      stdio: 'ignore',
    })
    await a.reached()
    watch.kill('SIGTERM')
    a.release()
    assert.deepEqual(await once(watch, 'exit'), [0, null])
    assert.equal((await a.status()).pending, false)
    assert.ok((await a.status()).lastSync)
  })

  test('a device reports itself once a day even without changes', async () => {
    const { path, url } = library()
    const a = device('a')
    await a.sync(url)
    const [inventory] = (await run('git', ['--git-dir', path, 'ls-tree', '-r', '--name-only', 'main', 'devices/'])).stdout.trim().split('\n')
    const revisions = async () => (await run('git', ['--git-dir', path, 'rev-list', '--count', 'main'])).stdout.trim()
    const before = await revisions()
    await a.sync()
    assert.equal(await revisions(), before)
    const yesterday = new Date(Date.now() - 25 * 3600000).toISOString()
    a.write(inventory, JSON.stringify({ ...JSON.parse(a.read(inventory)), updated: yesterday }, null, 2) + '\n')
    await a.sync()
    assert.ok(Date.parse(JSON.parse(a.read(inventory)).updated) > Date.now() - 60000)
    const settled = await revisions()
    await a.sync()
    assert.equal(await revisions(), settled)
  })
})
