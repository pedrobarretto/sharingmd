import { after } from 'node:test'
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

// Throwaway libraries and devices for the sync tests.
const root = mkdtempSync(join(tmpdir(), 'sharingmd-sync-'))
after(() => rmSync(root, { recursive: true, force: true }))
export const run = promisify(execFile)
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
export function library() {
  const path = join(root, 'library-' + count++ + '.git')
  execFileSync('git', ['init', '--quiet', '--bare', '-b', 'main', path])
  return { path, url: 'git@example:' + path }
}
export function device(name) {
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

