import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const home = mkdtempSync(join(tmpdir(), 'sharingmd-web-'))
const bin = join(home, 'bin')
mkdirSync(bin)
const git = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
// Holds every Git command while the file "hold" exists.
writeFileSync(
  join(bin, 'git'),
  `#!/bin/sh
touch "${home}/reached"
while [ -e "${home}/hold" ]; do sleep 0.02; done
exec "${git}" "$@"
`,
  { mode: 0o755 },
)
Object.assign(process.env, {
  HOME: home,
  SHARINGMD_HOME: join(home, 'data'),
  CLAUDE_CONFIG_DIR: join(home, 'claude'),
  CODEX_HOME: join(home, 'codex'),
  PATH: bin + ':' + process.env.PATH,
})
const { start } = await import('../src/web.js')
const { locked, save } = await import('../src/store.js')
const server = await start(0)
const url = 'http://127.0.0.1:' + server.address().port
const post = (action, body = {}) =>
  fetch(url + '/api/' + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sharingmd': server.sessionToken },
    body: JSON.stringify(body),
  })
after(() => {
  server.close()
  rmSync(home, { recursive: true, force: true })
})

test('the browser keeps the dashboard files and only asks if they changed', async () => {
  for (const path of ['/', '/app.js', '/style.css', '/icons.js', '/inter.woff2', '/providers.js', '/providers/registry.json', '/providers/figma.png']) {
    const first = await fetch(url + path)
    assert.equal(first.status, 200)
    assert.equal(first.headers.get('cache-control'), 'no-cache')
    assert.ok((await first.arrayBuffer()).byteLength)
    const again = await fetch(url + path, { headers: { 'if-none-match': first.headers.get('etag') } })
    assert.equal(again.status, 304)
    assert.equal((await again.arrayBuffer()).byteLength, 0)
    assert.equal((await fetch(url + path, { headers: { 'if-none-match': '"old"' } })).status, 200)
  }
  // The library itself is never stored by the browser.
  const state = await post('state')
  assert.equal(state.status, 200)
  assert.equal(state.headers.get('cache-control'), 'no-store')
  assert.equal(state.headers.get('etag'), null)
})

test('only the icons in use are sent', async () => {
  const text = await (await fetch(url + '/icons.js')).text()
  assert.ok(text.length < 60000, text.length + ' characters')
  const window = {}
  new Function('window', text)(window)
  for (const name of ['LayoutDashboard', 'NotebookText', 'CircleHelp', 'Trash2', 'ChartNoAxesColumn', 'X'])
    assert.ok(window.lucide.icons[name]?.length, name)
})

test('large answers are compressed when the browser accepts it', async () => {
  await locked(() => save({ kind: 'memories', id: 'long', data: { title: 'Long', body: 'word '.repeat(4000) } }))
  const packed = await post('state')
  assert.equal(packed.headers.get('content-encoding'), 'gzip')
  assert.equal((await packed.json()).memories[0].body.length, 19999)
})

test('agents reach the library while the dashboard waits for Git', async () => {
  // A saved remote makes the dashboard ask Git for the repository status.
  execFileSync(git, ['init', '--quiet', '-b', 'main', join(home, 'data/library')])
  writeFileSync(
    join(home, 'data/sync.json'),
    JSON.stringify({ remote: 'git@example:library.git', lastSync: Date.now() }),
  )
  rmSync(join(home, 'reached'), { force: true })
  writeFileSync(join(home, 'hold'), '')
  const state = post('state')
  try {
    while (!existsSync(join(home, 'reached'))) await delay(10)
    await delay(100)
    assert.equal(await locked(() => 'open', { wait: 0 }), 'open')
  } finally {
    rmSync(join(home, 'hold'))
  }
  assert.equal((await (await state).json()).sync.remote, 'git@example:library.git')
})

test('local skill selection keeps existing files and imports a batch only after every folder has passed review', async () => {
  const first = { key: 'claude', id: 'first' }
  const other = { key: 'codex', id: 'other' }
  for (const { key, id } of [first, other]) {
    const folder = join(home, key === 'claude' ? 'claude' : '.agents', 'skills', id)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'SKILL.md'), `---\nname: ${id}\ndescription: Sample\n---\nKeep notes.md`)
    writeFileSync(join(folder, 'notes.md'), id)
  }
  const run = (items) => post('import', { items })
  const ready = (id) => existsSync(join(home, 'data/library/skills', id, 'notes.md'))
  assert.equal((await run([first, { key: 'codex', id: 'missing' }])).status, 400)
  assert.equal((await run([first, first])).status, 400)
  assert.equal(ready('first'), false)
  const result = await (await run([first, other])).json()
  assert.deepEqual(result.items.map(({ id }) => id), ['first', 'other'])
  assert.ok(ready('first') && ready('other'))
  assert.equal((await run([first, other])).status, 400)
})
