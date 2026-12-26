import fs from 'node:fs'
import { ContextIndex } from './context.js'
import { exclusive } from './lock.js'
import { join, resolve, dirname } from 'node:path'
import { homedir } from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { folders, idSchema, memoryInput, serverInput, skillInfo, parseItem, validateId } from './items.js'
export { folders, idSchema, memoryInput, serverInput, skillInfo }

export const home = resolve(process.env.SHARINGMD_HOME || join(homedir(), '.sharingmd'))
export const library = join(home, 'library')
export const hash = (data) => createHash('sha256').update(data).digest('hex')
export const json = (value) => JSON.stringify(value, null, 2) + '\n'
export const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false })
export function directory(path) {
  fs.mkdirSync(path, { recursive: true, mode: 0o700 })
  if (!stat(path).isDirectory()) throw Error('Esperava uma pasta sem link simbólico em ' + path)
}
export function read(file) {
  const info = stat(file)
  if (!info) return null
  if (!info.isFile()) throw Error('Arquivo inválido ou link simbólico em ' + file)
  return fs.readFileSync(file, 'utf8')
}
export function write(file, value, mode = 0o600) {
  directory(dirname(file))
  const temp = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(temp, value, { flag: 'wx', mode })
    fs.renameSync(temp, file)
  } finally {
    fs.rmSync(temp, { force: true })
  }
}

export function initialize() {
  directory(home)
  directory(library)
  directory(join(library, 'logins'))
  for (const kind of folders) directory(join(library, kind))
}

// Every read and write of the library goes through this lock. Holders keep it for moments,
// never while waiting for the network, so others wait their turn instead of failing.
export async function locked(action, { wait = 5000 } = {}) {
  directory(home)
  const lock = join(home, '.lock')
  return exclusive(
    lock,
    () => {
      initialize()
      return action()
    },
    { wait, busy: 'Biblioteca ocupada. Tente novamente. Se o processo terminou, verifique ' + lock },
  )
}

export function location(kind, id) {
  validateId(kind, id)
  const extension = { memories: '.md', mcps: '.json', skills: '' }[kind]
  return join(library, kind, id + extension)
}

// Fingerprint the complete skill, including scripts, executable bits and assets.
export function treeDigest(dir, onFile) {
  if (!stat(dir)?.isDirectory()) throw Error('Pasta inválida em ' + dir)
  const digest = createHash('sha256')
  function visit(base) {
    for (const name of fs.readdirSync(join(dir, base)).sort()) {
      // Finder leaves this file in folders that someone opened. Sync never sends it.
      if (name === '.DS_Store') continue
      if (/^(\.git|\.gitattributes|\.gitmodules|\.env.*|node_modules|\.ssh|.*\.(pem|key))$/i.test(name))
        throw Error('Remova o arquivo ou pasta da skill antes de compartilhar: ' + name)
      const relative = join(base, name)
      const file = join(dir, relative)
      const info = stat(file)
      if (info.isDirectory()) visit(relative)
      else if (info.isFile()) {
        const bytes = fs.readFileSync(file)
        digest.update(JSON.stringify([relative, !!(info.mode & 0o100), hash(bytes)]))
        onFile?.(relative, bytes)
      } else throw Error('Link ou arquivo especial em ' + file)
    }
  }
  visit('')
  return digest.digest('hex')
}

// Stage both local copies and GitHub downloads outside the lock. Validate every
// destination before the first rename, then roll back only our own moves on failure.
export async function commitSkills(items, prepare) {
  if (!Array.isArray(items) || !items.length || items.length > 500) throw Error('Selecione de 1 a 500 skills.')
  if (new Set(items.map(({ id }) => id)).size !== items.length)
    throw Error('Há skills com o mesmo nome. Selecione apenas uma de cada.')
  directory(home)
  const stage = fs.mkdtempSync(join(home, '.install-'))
  try {
    const prepared = items.map((item) => {
      const dest = location('skills', item.id)
      const path = join(stage, item.id)
      const expected = prepare(item, path)
      const version = treeDigest(path)
      if (expected && version !== expected) throw Error('A skill mudou durante a importação.')
      return { path, dest, id: item.id, version }
    })
    return await locked(() => {
      if (prepared.some(({ dest }) => stat(dest))) throw Error('Esta skill já está na biblioteca.')
      const moved = []
      try {
        for (const item of prepared) {
          fs.renameSync(item.path, item.dest)
          moved.push(item)
        }
      } catch (error) {
        for (const item of moved.reverse()) fs.renameSync(item.dest, item.path)
        throw error
      }
      return prepared.map(({ id, version }) => ({ id, version }))
    })
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}

export function getItem(kind, id) {
  const path = location(kind, id)
  const skill = kind === 'skills'
  const file = skill ? join(path, 'SKILL.md') : path
  if (skill && stat(path) && !stat(path).isDirectory()) throw Error('Pasta inválida em ' + path)
  const raw = read(file)
  if (raw === null) {
    if (stat(path)) throw Error('SKILL.md ausente em ' + path)
    return null
  }
  const base = { id, version: skill ? treeDigest(path) : hash(raw), modified: stat(file).mtimeMs }
  if (skill) return { ...base, description: skillInfo(raw, id), source: raw }
  if (kind === 'mcps') return { ...base, config: serverInput.parse(JSON.parse(raw)) }
  const match = /^# ([^\r\n]+)\r?\n/.exec(raw)
  return {
    ...base,
    ...memoryInput.parse({ title: match?.[1] || id, body: raw.slice(match?.[0].length || 0) }),
  }
}

// Pins are UI preferences. They do not change the Markdown or authorize edits by an agent.
const pinsFile = join(home, 'pins.json')
function pinnedIds() {
  return new Set(z.array(idSchema).parse(JSON.parse(read(pinsFile) ?? '[]')))
}

export function pinMemory({ id, version, pinned }) {
  z.boolean().parse(pinned)
  checkVersion('memories', id, z.string().min(1).parse(version))
  const pins = pinnedIds()
  if (pinned) pins.add(id)
  else pins.delete(id)
  write(pinsFile, json([...pins]))
}

export function list(kind) {
  const pins = kind === 'memories' ? pinnedIds() : null
  const ext = { memories: '.md', skills: '', mcps: '.json' }[kind]
  return fs
    .readdirSync(join(library, kind))
    .filter((name) => name !== '.DS_Store')
    .map((name) => {
      if (!name.endsWith(ext)) throw Error('Arquivo inesperado em ' + kind + '/' + name)
      const id = ext ? name.slice(0, -ext.length) : name
      const item = getItem(kind, id)
      if (pins?.has(id)) item.pinned = true
      return item
    })
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.modified - a.modified)
}

export function catalog() {
  return Object.fromEntries(folders.map((kind) => [kind, list(kind)]))
}

function checkVersion(kind, id, expected) {
  if ((getItem(kind, id)?.version ?? null) !== (expected ?? null))
    throw Error('O item já existe ou mudou em outra sessão. Reabra antes de editar.')
}

export function save({ kind, id, data, version }) {
  const path = location(kind, id)
  checkVersion(kind, id, version)
  const item = parseItem(kind, id, data)
  if (kind === 'memories') write(path, '# ' + item.title + '\n\n' + item.body + '\n')
  else if (kind === 'mcps') write(path, json(item.config))
  else write(join(path, 'SKILL.md'), item.source)
  return getItem(kind, id)
}

export function remove({ kind, id, version }) {
  checkVersion(kind, id, z.string().min(1).parse(version))
  const pinned = kind === 'memories' && pinnedIds().has(id)
  if (pinned) pinMemory({ id, version, pinned: false })
  const trash = randomUUID()
  directory(join(home, 'trash', trash))
  fs.renameSync(location(kind, id), trashed(kind, id, trash))
  return { trash, pinned }
}
const trashed = (kind, id, trash) => join(home, 'trash', trash, location(kind, id).split('/').pop())
// Undo a removal, unless something else took its name in the meantime.
export function restore({ kind, id, trash, pinned }) {
  checkVersion(kind, id, null)
  const source = trashed(kind, id, z.string().uuid().parse(trash))
  if (!stat(source)) throw Error('Este item não está mais na lixeira.')
  directory(join(library, kind))
  fs.renameSync(source, location(kind, id))
  const item = getItem(kind, id)
  if (pinned && kind === 'memories') pinMemory({ id, version: item.version, pinned: true })
  return item
}

const memories = new ContextIndex()

export function searchPage(query, offset, limit) {
  return memories.search(list('memories'), query, offset, limit)
}

export function search(query = '') {
  return searchPage(query).items
}
