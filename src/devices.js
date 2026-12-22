import fs from 'node:fs'
import { randomBytes } from 'node:crypto'
import { hostname, platform } from 'node:os'
import { join } from 'node:path'
import { home, json, library, read, stat, write } from './store.js'
import { installedServers, removeInstalled } from './installed.js'

// Devices share their agent MCP lists through the private library repository.
// Another device may only ask for a removal. The owner applies it on its next sync.
const deviceId = /^[a-f0-9]{32}$/
const fingerprintPattern = /^[a-f0-9]{64}$/
const folder = () => join(library, 'devices')
const inventoryFile = (id) => join(folder(), id, 'inventory.json')
const requestsFolder = (id) => join(folder(), id, 'requests')
export const devicePaths = String.raw`devices/[a-f0-9]{32}/(?:inventory|requests/[a-f0-9]{32})\.json`

function readJSON(file, limit) {
  const info = stat(file)
  if (!info?.isFile() || info.size > limit) return null
  try {
    return JSON.parse(read(file))
  } catch {
    return null
  }
}

export function device() {
  const file = join(home, 'device.json')
  const info = readJSON(file, 4096)
  if (deviceId.test(info?.id ?? '') && typeof info.name === 'string') return info
  const created = { id: randomBytes(16).toString('hex'), name: (hostname() || 'Dispositivo').slice(0, 80) }
  write(file, json(created))
  return created
}

const text = (value, max) => typeof value === 'string' && value.length <= max
function server(entry) {
  if (
    !entry ||
    !['claude', 'codex'].includes(entry.agent) ||
    !text(entry.name, 200) ||
    !(entry.project === null || text(entry.project, 4096)) ||
    !text(entry.summary, 8192) ||
    !fingerprintPattern.test(entry.fingerprint ?? '')
  )
    return null
  const { agent, name, project, summary, fingerprint } = entry
  return {
    agent,
    name,
    project,
    remote: entry.remote === true,
    summary,
    enabled: entry.enabled !== false,
    managed: entry.managed === true,
    fingerprint,
  }
}

function result(entry) {
  if (!entry || !deviceId.test(entry.request ?? '') || !['removed', 'failed'].includes(entry.status)) return null
  return {
    request: entry.request,
    agent: text(entry.agent, 20) ? entry.agent : '',
    name: text(entry.name, 200) ? entry.name : '',
    project: text(entry.project, 4096) ? entry.project : null,
    status: entry.status,
    reason: text(entry.reason, 1000) ? entry.reason : undefined,
    at: text(entry.at, 40) ? entry.at : undefined,
  }
}

// Rewrite only on a real change, so periodic syncs do not create empty commits. The date is
// the only sign of life that other devices see, so renew it once a day even without changes.
export function publishInventory(results = [], active = false) {
  const self = device()
  const path = inventoryFile(self.id)
  const previous = readJSON(path, 1024 * 1024)
  const next = {
    version: 1,
    name: self.name,
    os: platform(),
    servers: installedServers().servers.map(server).filter(Boolean),
    results: [...results, ...(previous?.results ?? [])].map(result).filter(Boolean).slice(0, 20),
  }
  const { updated, ...unchanged } = previous ?? {}
  const recent = Date.now() - Date.parse(updated) < 86400000
  if (previous && recent && !active && JSON.stringify(unchanged) === JSON.stringify(next)) return false
  write(path, json({ ...next, updated: new Date().toISOString() }))
  return true
}

function requests(id) {
  const path = requestsFolder(id)
  if (!stat(path)?.isDirectory()) return []
  return fs
    .readdirSync(path)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => ({ id: file.slice(0, -5), path: join(path, file), data: readJSON(join(path, file), 8192) }))
}

// Apply removals other devices asked for. Each request is consumed exactly once.
export function processRequests() {
  const self = device()
  const results = []
  for (const request of requests(self.id)) {
    const { data } = request
    const entry = {
      request: request.id,
      agent: data?.agent,
      name: data?.name,
      project: data?.project ?? null,
      at: new Date().toISOString(),
    }
    try {
      if (
        !deviceId.test(request.id) ||
        !data ||
        !['claude', 'codex'].includes(data.agent) ||
        !text(data.name, 200) ||
        !(data.project == null || text(data.project, 4096)) ||
        !fingerprintPattern.test(data.fingerprint ?? '')
      )
        throw Error('Pedido inválido.')
      removeInstalled({ agent: data.agent, name: data.name, project: data.project ?? null, fingerprint: data.fingerprint })
      results.push({ ...entry, status: 'removed' })
    } catch (error) {
      results.push({ ...entry, status: 'failed', reason: error.message })
    }
    fs.rmSync(request.path, { force: true })
  }
  if (results.length) publishInventory(results)
  return results
}

export function devices() {
  const self = device()
  if (!stat(folder())?.isDirectory()) return []
  const list = []
  for (const id of fs.readdirSync(folder()).sort()) {
    if (id === self.id || !deviceId.test(id)) continue
    const data = readJSON(inventoryFile(id), 1024 * 1024)
    if (!data || !Array.isArray(data.servers)) continue
    const pending = requests(id)
      .map(({ data: request }) => request)
      .filter(Boolean)
      .map((r) => r.agent + '/' + (r.project ?? '') + '/' + r.name)
    list.push({
      id,
      name: text(data.name, 80) ? data.name : 'Dispositivo',
      os: text(data.os, 40) ? data.os : '',
      updated: text(data.updated, 40) ? data.updated : null,
      servers: data.servers
        .slice(0, 1000)
        .map(server)
        .filter(Boolean)
        .map((s) => ({ ...s, pending: pending.includes(s.agent + '/' + (s.project ?? '') + '/' + s.name) })),
      results: (Array.isArray(data.results) ? data.results : []).map(result).filter(Boolean),
    })
  }
  return list.sort((a, b) => a.name.localeCompare(b.name))
}

export function findDevice(query) {
  const list = devices()
  const matches = list.filter((d) => d.id === query || d.name === query)
  if (matches.length !== 1)
    throw Error(matches.length ? 'Mais de um dispositivo com este nome. Use o ID.' : 'Dispositivo não encontrado. Sincronize os dois dispositivos.')
  return matches[0]
}

export function requestRemoval({ device: target, agent, name, project = null }) {
  const found = findDevice(target)
  const entry = found.servers.find((s) => s.agent === agent && s.name === name && s.project === (project || null))
  if (!entry) throw Error('MCP não encontrado em ' + found.name + '. Sincronize e tente de novo.')
  if (entry.managed)
    throw Error('Este MCP é gerenciado pelo SharingMD em ' + found.name + '. Ajuste o acesso naquele dispositivo.')
  if (entry.pending) throw Error('Já existe um pedido de remoção pendente para ' + name + '.')
  const request = randomBytes(16).toString('hex')
  write(
    join(requestsFolder(found.id), request + '.json'),
    json({
      agent,
      name,
      project: entry.project,
      fingerprint: entry.fingerprint,
      from: device().name,
      created: new Date().toISOString(),
    }),
  )
  return { device: found.name, request }
}
