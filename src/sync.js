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

async function git(...args) {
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
        timeout: 90000,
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
export async function sync(remote) {
  const { renewShared, reconcileAll } = await import('./reconcile.js')
  const renewalFailures = await renewShared()
  directory(home)
  try {
    const result = await exclusive(join(home, '.syncing'), () => synchronize(remote), {
      wait: 60000,
      busy: 'Outra sincronização está em andamento. Aguarde e tente de novo.',
    })
    return { ...result, renewalFailures, logins: await reconcileAll() }
  } catch (error) {
    // A sync that runs in the background has nobody watching. Keep the reason for the dashboard.
    write(problem, json({ at: new Date().toISOString(), message: error.message }))
    throw error
  }
}

async function synchronize(remote) {
  const url = remote ?? JSON.parse(read(settings) || '{}').remote
  validateRemote(url)
  await locked(prepare)
  const removals = []
  let head = await remoteHead(url)
  let revision
  for (let attempt = 1; ; attempt++) {
    if (head) await download(url, head)
    revision = await locked(() => integrate(head, removals))
    if (revision === head) break
    try {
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
  return removals.length ? { ...result, removals } : result
}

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

async function remoteHead(url) {
  const heads = await git('ls-remote', '--heads', url)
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
async function integrate(head, removals) {
  catalog()
  publishInventory()
  const { changed } = await ready()
  // Something will be published anyway, so also say that this device is active.
  if (changed) publishInventory([], true)
  await commit(changed)
  if (head) await merge(head)
  // Removals other devices asked for, then this device's updated list.
  const applied = processRequests()
  if (applied.length) await commit(true)
  removals.push(...applied)
  return git('rev-parse', 'HEAD')
}

async function merge(head) {
  if ((await git('rev-parse', 'HEAD')) === head) return
  validateTree(await git('ls-tree', '-r', '-z', head))
  write(merging, head)
  try {
    await git('merge', '--allow-unrelated-histories', '--no-ff', '--no-commit', head)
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
    const conflicts = await git('diff', '--name-only', '--diff-filter=U')
    if (stat(mergeHead)) await git('merge', '--abort')
    initialize()
    if (conflicts)
      throw Error(
        'Conflito em ' +
          conflicts.split('\n').join(', ') +
          '. Versão local preservada. Resolva com git merge --allow-unrelated-histories FETCH_HEAD em ' +
          library,
      )
    throw e
  } finally {
    rmSync(merging, { force: true })
  }
}

// Check the complete tree every time, even without changes to save.
async function commit(changed) {
  if (changed) await git('add', '-f', '-A', '--', ...synced)
  validateTree(await git('ls-tree', '-r', '-z', changed ? await git('write-tree') : 'HEAD'))
  if (changed && (await git('diff', '--cached', '--name-only')))
    await git('commit', '-m', 'SharingMD · ' + new Date().toISOString())
}
