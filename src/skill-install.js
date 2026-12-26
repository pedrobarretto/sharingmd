import { buffer } from 'node:stream/consumers'
import { createHash } from 'node:crypto'
import { lookup } from 'node:dns'
import { get } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parse as yaml } from 'yaml'
import { skillHeader, validateId } from './items.js'
import { commitSkills, directory, hash, skillInfo } from './store.js'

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

async function readTree(repository, ref, load) {
  const api = 'https://api.github.com/repos/' + repository
  const commit = /^[a-f0-9]{40}$/.test(ref) ? ref : (await load(api + '/commits/' + ref, 100, 'application/vnd.github.sha')).toString().trim()
  if (!/^[a-f0-9]{40}$/.test(commit)) throw unavailable()
  const { tree, truncated } = JSON.parse(await load(api + '/git/trees/' + commit + '?recursive=1', 8 * 1024 * 1024))
  if (truncated || !Array.isArray(tree)) throw unavailable()
  return { tree, commit, repository, files: [] }
}

function github({ repository, folder }, { tree, commit }) {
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
  const files = entries.map(({ path, type, size, mode, sha }) => {
    const relative = path.slice(prefix.length)
    const key = relative.normalize().toLowerCase()
    if (type !== 'blob' || !['100644', '100755'].includes(mode) || !validPath(relative) ||
        /(^|\/)(\.|node_modules(?:\/|$))|\.(pem|key)$/i.test(relative) || names.has(key)) throw unsafe()
    names.add(key)
    total += size
    if (!Number.isSafeInteger(size) || size < 0 || entries.length > 512 || total > maxFolder ||
        (relative === 'SKILL.md' && size > maxDocument)) throw Error('A skill excede 512 arquivos, 4 MiB no total ou 512 KiB em SKILL.md.')
    return { path: relative, size, executable: mode === '100755', remote: path, sha }
  })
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

const changed = () => Error('A skill mudou durante a importação.')
const tooLarge = () => Error('Selecione até 500 skills de 3 repositórios, com até 2.048 arquivos e 64 MiB por vez.')

// For large selections read the pinned archive once instead of opening a socket for
// every file. Never extract an archive path. Only approved Git blobs are read into memory.
async function readArchive({ files, repository, commit }, load) {
  const { fromBufferPromise } = await import('yauzl')
  const raw = await load('https://codeload.github.com/' + repository + '/zip/' + commit, 32 * 1024 * 1024)
  const wanted = Map.groupBy(files, (file) => file.remote)
  try {
    const zip = await fromBufferPromise(raw, { strictFileNames: true, validateEntrySizes: true })
    for await (const entry of zip.eachEntry()) {
      const path = entry.fileName.slice(entry.fileName.indexOf('/') + 1)
      const selected = wanted.get(path)
      if (!selected) continue
      const [{ size, sha }] = selected
      if (entry.uncompressedSize !== size || !sha) throw changed()
      const bytes = await buffer(await zip.openReadStreamPromise(entry))
      const blob = createHash('sha1').update('blob ' + size + '\0').update(bytes).digest('hex')
      if (bytes.length !== size || blob !== sha) throw changed()
      for (const file of selected) file.data = bytes
      wanted.delete(path)
      if (!wanted.size) return
    }
  } catch {
    throw changed()
  }
  throw changed()
}

// Each selection reads a given tree once. Limit total bytes and parallel downloads across
// all folders, including when a repository contains hundreds of small skills.
async function folders(sources, load) {
  const trees = new Map()
  const parsed = sources.map(({ source }) => parseSource(source))
  if (parsed.some(({ url }) => url)) {
    if (parsed.length !== 1) throw invalid()
    const data = await load(parsed[0].url, maxDocument)
    return [{ files: [{ path: 'SKILL.md', data, executable: false }] }]
  }
  for (const { repository, ref } of parsed) trees.set(repository + '/' + ref, { repository, ref })
  if (trees.size > 3) throw tooLarge()
  await Promise.all([...trees].map(async ([key, { repository, ref }]) => {
    trees.set(key, await readTree(repository, ref, load))
  }))
  const results = []
  let count = 0
  let bytes = 0
  for (const input of parsed) {
    const tree = trees.get(input.repository + '/' + input.ref)
    const result = github(input, tree)
    if (result.choices && sources.length > 1) throw changed()
    for (const file of result.files ?? []) {
      bytes += file.size
      if (++count > 2048 || bytes > 64 * 1024 * 1024) throw tooLarge()
      tree.files.push(file)
    }
    results.push(result)
  }
  const small = []
  const archives = []
  for (const tree of trees.values()) {
    if (tree.files.length > 12 && tree.tree.reduce((sum, file) => sum + (file.size ?? 0), 0) <= 32 * 1024 * 1024)
      archives.push(readArchive(tree, load))
    else {
      const raw = 'https://raw.githubusercontent.com/' + tree.repository + '/' + tree.commit + '/'
      for (const file of tree.files) small.push({ file, url: raw + encode(file.remote) })
    }
  }
  const pending = small.values()
  async function downloadNext() {
    for (const { file, url } of pending) {
      file.data = await load(url, file.size)
      if (file.data.length !== file.size) throw unavailable()
    }
  }
  await Promise.all([...archives, ...Array.from({ length: Math.min(6, small.length) }, downloadNext)])
  return results
}

function writeFolder({ files }, path) {
  for (const file of files) {
    const target = join(path, file.path)
    directory(dirname(target))
    writeFileSync(target, file.data, { mode: file.executable ? 0o700 : 0o600, flag: 'wx' })
  }
}

// Re-fetch and compare every file before committing. No untrusted checkout or token
// needs to outlive a request. Single-source clients keep their existing response shape.
export async function installSkill(input, request = download) {
  const batch = input.sources !== undefined
  const sources = batch ? input.sources : [input]
  if (!Array.isArray(sources) || !sources.length || sources.length > 500) throw tooLarge()
  if (sources.some((item) => !item || typeof item.source !== 'string')) throw invalid()
  const confirmed = sources[0].confirm !== undefined
  if (sources.some(({ confirm }) => (confirm !== undefined) !== confirmed)) throw changed()
  const controller = new AbortController()
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(sources.length > 1 ? 120000 : 30000)])
  try {
    const results = await folders(sources, (url, size, accept) => request(url, size, signal, accept))
    if (results[0].choices) {
      if (confirmed || batch) throw changed()
      return results[0]
    }
    const items = results.map(({ files }, i) => {
      const item = describe(files.find(({ path }) => path === 'SKILL.md').data)
      const version = hash(JSON.stringify(files.map(({ path, executable, data }) => [path, executable, hash(data)])))
      if (confirmed && version !== sources[i].confirm) throw changed()
      return { ...item, version, files }
    })
    const result = confirmed ? await commitSkills(items, writeFolder) : items.map(({ files, ...item }) => ({
      ...item, files: files.map(({ path, executable, data }) => ({ path, executable, size: data.length })),
    }))
    return batch ? { items: result } : result[0]
  } finally {
    controller.abort()
  }
}
