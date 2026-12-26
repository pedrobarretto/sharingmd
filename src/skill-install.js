import { lookup } from 'node:dns'
import { get } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parse as yaml } from 'yaml'
import { skillHeader, validateId } from './items.js'
import { directory, hash, home, location, locked, skillInfo, stat, treeDigest } from './store.js'

const maxDocument = 512 * 1024
const maxFolder = 4 * 1024 * 1024
const invalid = () => Error('Informe autor/repositório, uma pasta do GitHub ou um SKILL.md público por HTTPS, sem credenciais ou parâmetros.')
const unsafe = () => Error('A pasta contém um caminho inválido, link simbólico ou arquivo privado.')
const unavailable = () => Error('Não foi possível baixar a skill. Confira o link público e o limite de requisições do GitHub.')

// Resolve only at connection time. Hand the socket exactly the public IPv4 address we checked.
// Fresh agents prevent socket reuse. HTTPS still verifies the certificate against the DNS name.
const blocked = new BlockList()
for (const [ip, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) blocked.addSubnet(ip, bits)

function publicAddress(hostname, options, callback) {
  lookup(hostname, { family: 4 }, (error, address) => {
    if (error || blocked.check(address)) return callback(unavailable())
    callback(null, address, 4)
  })
}

async function download(url, limit, signal, accept = '*/*') {
  try {
    const response = await new Promise((resolve, reject) => {
      get(url, {
        agent: false, family: 4, lookup: publicAddress, signal,
        headers: { Accept: accept, 'User-Agent': 'SharingMD' },
      }, resolve).on('error', reject)
    })
    if (response.statusCode !== 200) {
      response.destroy()
      throw unavailable()
    }
    const chunks = []
    let size = 0
    for await (const chunk of response) {
      size += chunk.length
      if (size > limit) throw unavailable()
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  } catch {
    throw unavailable()
  }
}

const encode = (path) => path.split('/').map(encodeURIComponent).join('/')
const validPath = (path) => path.length <= 512 && path.split('/').every((part) =>
  part && part !== '.' && part !== '..' && !/[\\\p{C}]/u.test(part))

function parseSource(input) {
  if (typeof input !== 'string' || input.length > 2048 || /[\s\\?#]/.test(input)) throw invalid()
  const url = URL.parse(input.startsWith('https://') ? input : 'https://github.com/' + input)
  if (!url || url.username || url.password || url.port || isIP(url.hostname) ||
      !url.hostname.includes('.') || url.hostname.includes(':') || url.hostname.endsWith('.local')) throw invalid()
  if (url.hostname !== 'github.com') return { url: url.href }

  const [owner, repo, mode, ref, ...parts] = url.pathname.slice(1).replace(/\/$/, '').split('/')
  if (!/^[\w-]+$/.test(owner) || !repo || !/^[\w.-]+$/.test(repo) || repo === '.' || repo === '..') throw invalid()
  const repository = owner + '/' + repo.replace(/\.git$/, '')
  if (mode === undefined) return { repository, ref: 'HEAD', folder: '' }
  if (!['tree', 'blob'].includes(mode) || !ref || !/^[\w.-]+$/.test(ref)) throw invalid()
  if (mode === 'blob' && parts.pop() !== 'SKILL.md') throw invalid()
  let folder
  try { folder = decodeURIComponent(parts.join('/')) } catch { throw invalid() }
  if (folder && !validPath(folder)) throw invalid()
  return { repository, ref, folder }
}

async function github({ repository, ref, folder }, load) {
  const api = 'https://api.github.com/repos/' + repository
  const commit = /^[a-f0-9]{40}$/.test(ref) ? ref : (await load(api + '/commits/' + ref, 100, 'application/vnd.github.sha')).toString().trim()
  if (!/^[a-f0-9]{40}$/.test(commit)) throw unavailable()
  const { tree, truncated } = JSON.parse(await load(api + '/git/trees/' + commit + '?recursive=1', 8 * 1024 * 1024))
  if (truncated || !Array.isArray(tree)) throw unavailable()
  let prefix = folder ? folder + '/' : ''
  const docs = tree.filter(({ path }) => path.startsWith(prefix) && /(^|\/)SKILL\.md$/.test(path) && validPath(path))
  if (!docs.length) throw Error('Nenhum SKILL.md encontrado nessa pasta.')
  if (docs.length > 1 && !docs.some(({ path }) => path === prefix + 'SKILL.md')) {
    if (docs.length > 500) throw Error('Há mais de 500 skills. Escolha uma subpasta do GitHub.')
    return { choices: docs.map(({ path }) => ({ path, url: 'https://github.com/' + repository + '/blob/' + commit + '/' + encode(path) })) }
  }
  if (docs.length === 1) prefix = docs[0].path.slice(0, -'SKILL.md'.length)
  const entries = tree.filter((file) => file.path.startsWith(prefix) && file.type !== 'tree')
  let total = 0
  const names = new Set()
  const files = entries.map(({ path, type, size, mode }) => {
    const relative = path.slice(prefix.length)
    const key = relative.normalize().toLowerCase()
    if (type !== 'blob' || !['100644', '100755'].includes(mode) || !validPath(relative) ||
        /(^|\/)(\.|node_modules(?:\/|$))|\.(pem|key)$/i.test(relative) || names.has(key)) throw unsafe()
    names.add(key)
    total += size
    if (!Number.isSafeInteger(size) || size < 0 || entries.length > 64 || total > maxFolder ||
        (relative === 'SKILL.md' && size > maxDocument)) throw Error('A skill excede 64 arquivos, 4 MiB no total ou 512 KiB em SKILL.md.')
    return { path: relative, size, executable: mode === '100755' }
  })
  const raw = 'https://raw.githubusercontent.com/' + repository + '/' + commit + '/'
  for (let i = 0; i < files.length; i += 4) {
    await Promise.all(files.slice(i, i + 4).map(async (file) => {
      file.data = await load(raw + encode(prefix + file.path), file.size)
      if (file.data.length !== file.size) throw unavailable()
    }))
  }
  return { files }
}

function describe(data) {
  try {
    const source = new TextDecoder('utf-8', { fatal: true }).decode(data)
    const header = skillHeader.exec(source)
    if (!header || source.includes('\0')) throw invalid()
    const { name: id } = yaml(header[1], { maxAliasCount: 0 })
    validateId('skills', id)
    return { id, description: skillInfo(source, id), source }
  } catch {
    throw Error('Confira o identificador e o cabeçalho YAML. Use name igual ao identificador e preencha description.')
  }
}

// Both the browser and native app review a preview. Re-fetch and compare every file before
// committing, so no untrusted checkout or token needs to outlive a request.
export async function installSkill({ source, confirm }, request = download) {
  const parsed = parseSource(source)
  const signal = AbortSignal.timeout(30000)
  const load = (url, size, accept) => request(url, size, signal, accept)
  const result = parsed.url
    ? { files: [{ path: 'SKILL.md', data: await load(parsed.url, maxDocument), executable: false }] }
    : await github(parsed, load)
  if (result.choices) {
    if (confirm !== undefined) throw Error('A skill mudou durante a importação.')
    return result
  }
  const { files } = result
  const item = describe(files.find(({ path }) => path === 'SKILL.md').data)
  const version = hash(JSON.stringify(files.map(({ path, executable, data }) => [path, executable, hash(data)])))
  if (confirm === undefined) {
    return { ...item, version, files: files.map(({ path, executable, data }) => ({ path, executable, size: data.length })) }
  }
  if (version !== confirm) throw Error('A skill mudou durante a importação.')
  return locked(() => {
    const dest = location('skills', item.id)
    if (stat(dest)) throw Error('Esta skill já está na biblioteca.')
    const stage = mkdtempSync(join(home, '.install-'))
    try {
      for (const file of files) {
        const target = join(stage, file.path)
        directory(dirname(target))
        writeFileSync(target, file.data, { mode: file.executable ? 0o700 : 0o600, flag: 'wx' })
      }
      const digest = treeDigest(stage)
      renameSync(stage, dest)
      return { id: item.id, version: digest }
    } finally {
      rmSync(stage, { force: true, recursive: true })
    }
  })
}
