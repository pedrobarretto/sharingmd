import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join, isAbsolute } from 'node:path'
import { catalog, home, initialize, json, library, locked, read, stat, write } from './store.js'
import { devicePaths, processRequests, publishInventory } from './devices.js'

const settings = join(home, 'sync.json')
const synced = ['memories', 'skills', 'mcps', 'logins', 'devices']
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

export async function syncInfo() {
  const info = JSON.parse(read(settings) || '{}')
  const initialized = !!stat(join(library, '.git'))
  const pending = initialized
    ? !!(await git('status', '--porcelain', '--untracked-files=all', '--', ...synced))
    : false
  const unpublished = initialized && info.revision && info.revision !== (await git('rev-parse', 'HEAD'))
  return { ...info, pending: pending || !!unpublished }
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

// Do not hold the Git lock while the gateway talks to providers. OAuth refresh
// takes the same lock only to commit a rotated credential.
export async function sync(remote) {
  const { renewShared, reconcileAll } = await import('./reconcile.js')
  const renewalFailures = await renewShared()
  const result = await locked(() => synchronize(remote))
  return { ...result, renewalFailures, logins: await reconcileAll() }
}

async function synchronize(remote) {
  const previous = JSON.parse(read(settings) || '{}')
  const url = remote ?? previous.remote
  validateRemote(url)
  catalog()
  if (!stat(join(library, '.git'))) {
    await git('init', '-b', 'main')
    await git('commit', '--allow-empty', '-m', 'SharingMD')
  }
  if ((await git('branch', '--show-current')) !== 'main' || stat(join(library, '.git/MERGE_HEAD')))
    throw Error('Conclua a operação Git pendente e volte à branch main em ' + library)

  publishInventory()
  await commit()

  const heads = await git('ls-remote', '--heads', url)
  if (heads && !heads.split('\n').some((line) => line.endsWith('refs/heads/main')))
    throw Error('O remoto precisa estar vazio ou conter uma branch main do SharingMD.')
  if (heads) {
    await git('fetch', '--no-tags', url, 'refs/heads/main')
    validateTree(await git('ls-tree', '-r', '-z', 'FETCH_HEAD'))
    try {
      await git('merge', '--allow-unrelated-histories', '--no-ff', '--no-commit', 'FETCH_HEAD')
      initialize()
      catalog()
      if (stat(join(library, '.git/MERGE_HEAD'))) {
        // Validate even fast-forwards before moving the local branch.
        if ((await git('rev-list', '--count', 'FETCH_HEAD..HEAD')) === '0') {
          await git('merge', '--abort')
          await git('merge', '--ff-only', 'FETCH_HEAD')
          initialize()
        } else await git('commit', '-m', 'SharingMD · sincronização')
      }
    } catch (e) {
      const conflicts = await git('diff', '--name-only', '--diff-filter=U')
      if (stat(join(library, '.git/MERGE_HEAD'))) await git('merge', '--abort')
      initialize()
      if (conflicts)
        throw Error(
          'Conflito em ' +
            conflicts.split('\n').join(', ') +
            '. Versão local preservada. Resolva com git merge --allow-unrelated-histories FETCH_HEAD em ' +
            library,
        )
      throw e
    }
  }
  // Removals other devices asked for, then this device's updated list.
  const removals = processRequests()
  await commit()
  await git('push', url, 'HEAD:refs/heads/main')
  const result = { remote: url, lastSync: new Date().toISOString(), revision: await git('rev-parse', 'HEAD') }
  write(settings, json(result))
  return removals.length ? { ...result, removals } : result
}

async function commit() {
  await git('add', '-f', '-A', '--', ...synced)
  validateTree(await git('ls-tree', '-r', '-z', await git('write-tree')))
  if (await git('diff', '--cached', '--name-only'))
    await git('commit', '-m', 'SharingMD · ' + new Date().toISOString())
}
