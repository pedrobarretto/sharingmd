import { execFile } from 'node:child_process'
import { rmSync } from 'node:fs'
import { promisify } from 'node:util'
import { join, isAbsolute } from 'node:path'
import { catalog, directory, home, initialize, json, library, locked, read, stat, write } from './store.js'
import { devicePaths, processRequests, publishInventory } from './devices.js'
import { exclusive } from './lock.js'

const settings = join(home, 'sync.json')
const problem = join(home, 'sync-error.json')
const mergeHead = join(library, '.git/MERGE_HEAD')
const merging = join(home, '.merging')
const synced = ['memories', 'skills', 'mcps', 'logins', 'devices', ':(exclude,glob)**/.DS_Store']
const allowed = new RegExp(
  String.raw`^(memories/[^/]+\.md|skills/[^/]+/.+|mcps/[^/]+\.json|logins/[a-f0-9]{64}\.enc|` + devicePaths + ')$',
)
const run = promisify(execFile)

const git = (...args) => runGit(args)
async function runGit(args, timeout = 90000) {
  const env = { ...process.env }
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY'])
    delete env[key]
  try {
    const { stdout } = await run(
      'git',
      [
        '-c',
        'user.name=SharingMD',
        '-c',
        'user.email=local@sharingmd',
        '-c',
        'commit.gpgSign=false',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      {
        cwd: library,
        timeout,
        maxBuffer: 8 * 1024 * 1024,
        env: {
          ...env,
          GIT_TERMINAL_PROMPT: '0',
          // Reading the status must not compete with a command that changes the repository.
          GIT_OPTIONAL_LOCKS: '0',
          GIT_ALLOW_PROTOCOL: 'file:ssh:https',
          GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=15',
        },
      },
    )
    return stdout.trimEnd()
  } catch (e) {
    throw Error(e.stderr?.trim() || e.message)
  }
}

function validateRemote(remote) {
  if (typeof remote === 'string' && !/[\s\0]/.test(remote)) {
    if (
      isAbsolute(remote) ||
      (/^(?:[\w][\w.-]*@)?[\w][\w.-]*:[\w.~/+-]+$/.test(remote) && !remote.includes('://'))
    )
      return
    if (/^(ssh|https):\/\//.test(remote)) {
      const url = new URL(remote)
      if (!url.password && (url.protocol === 'ssh:' || !url.username) && !url.search && !url.hash) return
    }
  }
  throw Error('Informe um remoto Git SSH, HTTPS sem credenciais ou um caminho absoluto.')
}

// One Git call answers for the branch, the revision and local changes, including ignored files.
async function inspect() {
  const status = await git('status', '--porcelain=v2', '--branch', '--untracked-files=all', '--ignored', '--', ...synced)
  const lines = status.split('\n')
  const field = (name) => lines.find((line) => line.startsWith('# branch.' + name + ' '))?.split(' ')[2]
  return {
    branch: field('head'),
    revision: field('oid'),
    changed: lines.some((line) => line && !line.startsWith('#')),
  }
}

// Only reads, so it does not need the library lock.
export async function syncInfo() {
  const info = JSON.parse(read(settings) || '{}')
  const failure = info.remote ? JSON.parse(read(problem) || 'null') : null
  const { revision, changed } = stat(join(library, '.git')) ? await inspect() : {}
  return {
    ...info,
    pending: !!changed || !!(info.revision && revision && info.revision !== revision),
    // The Mac app also syncs, so an older failure may no longer matter.
    ...(failure?.at > info.lastSync && { failure }),
  }
}

function validateTree(tree) {
  for (const entry of tree.split('\0').filter(Boolean)) {
    const [mode, file] = entry.split('\t')
    if (
      entry.split('\t').length !== 2 ||
      !/^100(644|755) blob /.test(mode) ||
      !allowed.test(file) ||
      /(^|\/)\.(git|gitattributes|gitmodules)(\/|$)/i.test(file) ||
      entry.includes('\n')
    )
      throw Error('Conteúdo inesperado no Git. Use um repositório exclusivo para a biblioteca.')
  }
}

// The library lock is held only while files change. OAuth renewals, Git transfers and login
// checks wait for other computers, and agents must be able to save a memory meanwhile.
// "keep" answers a conflict: 'local' or 'remote' for all of it, or a choice for each item.
export async function sync(remote, { keep, onStep = () => {} } = {}) {
  const { renewShared, reconcileAll } = await import('./reconcile.js')
  onStep('logins')
  const renewalFailures = await renewShared()
  directory(home)
  try {
    const result = await exclusive(join(home, '.syncing'), () => synchronize(remote, keep, onStep), {
      wait: 60000,
      busy: 'Outra sincronização está em andamento. Aguarde e tente de novo.',
    })
    onStep('agents')
    return { ...result, renewalFailures, logins: await reconcileAll() }
  } catch (error) {
    // A sync that runs in the background has nobody watching. Keep the reason for the dashboard.
    const { message, conflicts, head } = error
    write(problem, json({ at: new Date().toISOString(), message, ...(conflicts && { conflicts, head }) }))
    throw error
  }
}

async function synchronize(remote, keep, onStep) {
  const url = remote ?? JSON.parse(read(settings) || '{}').remote
  validateRemote(url)
  onStep('check')
  await locked(prepare)
  const removals = []
  const received = new Set()
  let head = await remoteHead(url)
  let revision, sent
  for (let attempt = 1; ; attempt++) {
    if (head) {
      onStep('receive')
      await download(url, head)
    }
    revision = await locked(() => integrate(head, { removals, received, keep }))
    sent = await touched(head, revision)
    if (revision === head) break
    try {
      onStep('send')
      await git('push', url, revision + ':refs/heads/main')
      break
    } catch (error) {
      // Another device may have published first. Include its changes and try again.
      const latest = await remoteHead(url)
      if (latest === head || attempt === 5) throw error
      head = latest
    }
  }
  const result = { remote: url, lastSync: new Date().toISOString(), revision }
  write(settings, json(result))
  return { ...result, received: tally(received), sent: tally(sent), ...(removals.length && { removals }) }
}

// Library items, not files, that differ between two revisions.
async function touched(from, to) {
  if (from === to) return new Set()
  const names = from
    ? await git('diff', '--name-only', '-z', from, to)
    : await git('ls-tree', '-r', '--name-only', '-z', to)
  return new Set(names.split('\0').filter((name) => /^(memories|skills|mcps)\//.test(name)).map(itemOf))
}
const itemOf = (path) => (path.startsWith('skills/') ? path.split('/', 2).join('/') : path)
const tally = (items) =>
  Object.fromEntries(
    ['memories', 'skills', 'mcps'].map((kind) => [kind, [...items].filter((item) => item.startsWith(kind)).length]),
  )

// Find problems in the local files before contacting the remote.
async function prepare() {
  catalog()
  if (!stat(join(library, '.git'))) {
    await git('init', '-b', 'main')
    await git('commit', '--allow-empty', '-m', 'SharingMD')
  }
  await ready()
}

async function ready() {
  // A sync was stopped halfway. The mark tells it apart from a conflict someone is resolving by hand.
  if (stat(mergeHead) && read(mergeHead).trim() === read(merging)) await git('merge', '--abort')
  const state = await inspect()
  if (state.branch !== 'main' || stat(mergeHead))
    throw Error('Conclua a operação Git pendente e volte à branch main em ' + library)
  return state
}

// Testing the saved destination never publishes a device or touches the working tree.
export async function checkRemote() {
  const { remote, revision } = JSON.parse(read(settings) || '{}')
  validateRemote(remote)
  const head = await remoteHead(remote, 10000)
  return { remote, status: !head ? 'empty' : revision === head ? 'same' : 'different' }
}

async function remoteHead(url, timeout) {
  const heads = await runGit(['ls-remote', '--heads', url], timeout)
  if (!heads) return null
  const main = heads.split('\n').find((line) => line.endsWith('\trefs/heads/main'))
  if (!main) throw Error('O remoto precisa estar vazio ou conter uma branch main do SharingMD.')
  return main.split('\t')[0]
}

// This device may already have the revision, usually because it published it.
async function download(url, head) {
  const known = await git('cat-file', '-e', head + '^{commit}').then(
    () => true,
    () => false,
  )
  if (!known) await git('fetch', '--no-tags', url, 'refs/heads/main')
}

// The files may have changed since the previous step, so start by saving them again.
async function integrate(head, { removals, received, keep }) {
  catalog()
  publishInventory()
  const { changed } = await ready()
  // Something will be published anyway, so also say that this device is active.
  if (changed) publishInventory([], true)
  await commit(changed)
  const mine = await git('rev-parse', 'HEAD')
  if (head) await merge(head, keep)
  for (const item of await touched(mine, await git('rev-parse', 'HEAD'))) received.add(item)
  // Removals other devices asked for, then this device's updated list.
  const applied = processRequests()
  if (applied.length) await commit(true)
  removals.push(...applied)
  return git('rev-parse', 'HEAD')
}

async function merge(head, keep) {
  if ((await git('rev-parse', 'HEAD')) === head) return
  validateTree(await git('ls-tree', '-r', '-z', head))
  write(merging, head)
  try {
    await git('merge', '--allow-unrelated-histories', '--no-ff', '--no-commit', head).catch(async (error) => {
      const found = await conflicting(head)
      if (!found.length) throw error
      if (!(await settle(found, head, keep)))
        throw conflict(found.filter(({ local, remote }) => local !== remote), head)
    })
    initialize()
    catalog()
    if (stat(mergeHead)) {
      // Validate even fast-forwards before moving the local branch.
      if ((await git('rev-list', '--count', head + '..HEAD')) === '0') {
        await git('merge', '--abort')
        await git('merge', '--ff-only', head)
        initialize()
      } else await git('commit', '-m', 'SharingMD · sincronização')
    }
  } catch (e) {
    if (stat(mergeHead)) await git('merge', '--abort')
    initialize()
    throw e
  } finally {
    rmSync(merging, { force: true })
  }
}

// A skill is one item with many files. Mixing files from both versions could break it.
const versionOf = (revision, item) => git('rev-parse', '--verify', '--quiet', revision + ':' + item).catch(() => null)
async function conflicting(head) {
  const names = await git('diff', '--name-only', '--diff-filter=U', '-z')
  const items = new Set(names.split('\0').filter(Boolean).map(itemOf))
  return Promise.all(
    [...items].map(async (item) => ({
      item,
      local: await versionOf('HEAD', item),
      remote: await versionOf(head, item),
    })),
  )
}

function conflict(conflicts, head) {
  const message =
    'Conflito em ' +
    conflicts.map(({ item }) => item).join(', ') +
    '. Versão local preservada. Escolha qual manter na página Sincronização do painel ou use sharingmd sync --keep local (ou --keep remote).'
  return Object.assign(Error(message), { conflicts, head })
}

// Each choice names both versions, so it never replaces text the person has not seen.
async function settle(conflicts, head, keep) {
  const side = ({ item, local, remote }) => {
    if (local === remote) return 'local' // Deleted on both sides, for example.
    if (typeof keep === 'string') return keep
    const choice = keep && Object.hasOwn(keep, item) && keep[item]
    return choice && choice.local === local && choice.remote === remote ? choice.keep : null
  }
  if (!conflicts.every((entry) => ['local', 'remote'].includes(side(entry)))) return false
  for (const entry of conflicts) {
    const local = side(entry) === 'local'
    await git('rm', '-r', '-f', '-q', '--ignore-unmatch', '--', entry.item)
    if (local ? entry.local : entry.remote) await git('checkout', local ? 'HEAD' : head, '--', entry.item)
  }
  return true
}

// Both versions of each conflicting item, for a person to compare. The transfer already
// brought the other version, so this only reads local objects.
export async function conflicts() {
  const { failure } = await syncInfo()
  const text = async (version, item) => {
    if (!version) return null
    const file = item.startsWith('skills/') ? version + ':SKILL.md' : version
    return (await git('cat-file', 'blob', file).catch(() => '')).slice(0, 200000)
  }
  // Every commit that changes the library also updates the list of the device that made it.
  const origin = async (revision, item) => {
    const [id, at] = (await git('log', '-1', '--format=%H %cI', revision, '--', item)).split(' ')
    if (!id) return {}
    const files = await git('show', '--format=', '--name-only', '-m', '--first-parent', id)
    const from = /^devices\/([a-f0-9]{32})\/inventory\.json$/m.exec(files)?.[1]
    return { at, device: from ?? null }
  }
  return Promise.all(
    (failure?.conflicts ?? []).map(async ({ item, local, remote }) => {
      const [here, there] = await Promise.all([origin('HEAD', item), origin(failure.head, item)])
      const files = item.startsWith('skills/')
        ? (await git('diff', '--name-only', 'HEAD', failure.head, '--', item)).split('\n').filter(Boolean)
        : []
      return {
        item,
        files: files.map((file) => file.slice(item.length + 1)),
        local: { version: local, text: await text(local, item), ...here },
        remote: { version: remote, text: await text(remote, item), ...there },
      }
    }),
  )
}

// Check the complete tree every time, even without changes to save.
async function commit(changed) {
  if (changed) await git('add', '-f', '-A', '--', ...synced)
  validateTree(await git('ls-tree', '-r', '-z', changed ? await git('write-tree') : 'HEAD'))
  if (changed && (await git('diff', '--cached', '--name-only')))
    await git('commit', '-m', 'SharingMD · ' + new Date().toISOString())
}
