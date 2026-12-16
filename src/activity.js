import fs from 'node:fs'
import { join } from 'node:path'
import { agentId, toolId } from './access.js'
import { directory, home, idSchema, stat } from './store.js'

const folder = join(home, 'activity')
const filename = /^\d{4}-\d{2}-\d{2}\.jsonl$/
const dateFile = (ms) => new Date(ms).toISOString().slice(0, 10) + '.jsonl'
const maxFile = 8 * 1024 * 1024
let prunedOn

function prune(before) {
  if (!stat(folder)) return
  directory(folder)
  for (const file of fs.readdirSync(folder)) {
    if (filename.test(file) && file < before) fs.unlinkSync(join(folder, file))
  }
}

export function clearActivity() {
  prune('9999-99-99.jsonl')
}

// Project both writes and reads through the same whitelist. Never write request payloads,
// error text, memory ids, URLs or account identifiers, even on a failed tool call.
function metadata({ at, agent, server, tool, durationMs, ok, cached = false }) {
  if (
    !Number.isSafeInteger(at) ||
    !agentId.safeParse(agent).success ||
    !idSchema.safeParse(server).success ||
    !toolId.safeParse(tool).success ||
    !Number.isFinite(durationMs) ||
    durationMs < 0 ||
    typeof ok !== 'boolean' ||
    typeof cached !== 'boolean'
  )
    return null
  return { at, agent, server, tool, durationMs: Math.round(durationMs), ok, cached }
}

export function recordCall(event) {
  try {
    const row = metadata({ ...event, at: Date.now() })
    if (!row) return
    const name = dateFile(row.at)
    directory(folder)
    if (prunedOn !== name) {
      prune(dateFile(row.at - 30 * 86400000))
      prunedOn = name
    }
    const path = join(folder, name)
    const info = stat(path)
    if (info && (!info.isFile() || info.size >= maxFile)) return
    const { O_WRONLY, O_CREAT, O_APPEND, O_NOFOLLOW } = fs.constants
    fs.appendFileSync(path, JSON.stringify(row) + '\n', {
      mode: 0o600,
      flag: O_WRONLY | O_CREAT | O_APPEND | O_NOFOLLOW,
    })
  } catch {
    // Statistics must never cause a successful operation to be retried.
  }
}

function counter(extra = {}) {
  return { ...extra, calls: 0, errors: 0, cached: 0, averageMs: 0 }
}

function add(row, event) {
  row.calls++
  if (!event.ok) row.errors++
  if (event.cached) row.cached++
  row.averageMs += event.durationMs
}

function finalize(row) {
  row.averageMs = row.calls ? Math.round(row.averageMs / row.calls) : 0
  return row
}

export async function activity({ days = 7, agent = 'all', server = '' } = {}) {
  if (
    ![7, 30].includes(days) ||
    (agent !== 'all' && !agentId.safeParse(agent).success) ||
    (server !== '' && !idSchema.safeParse(server).success)
  )
    throw Error('Filtro de atividade inválido.')
  const now = Date.now()
  const date = new Date(now)
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - days + 1)
  const start = date.getTime()
  const daily = new Map()
  for (let i = 0; i < days; i++, date.setDate(date.getDate() + 1))
    daily.set(date.getTime(), { at: date.getTime(), calls: 0, errors: 0 })
  const totals = counter(),
    tools = new Map(),
    agents = new Map(),
    servers = new Set()
  const events = []
  let partial = false
  let remaining = 32 * 1024 * 1024
  if (stat(folder)) {
    directory(folder)
    const names = (await fs.promises.readdir(folder))
      .filter((name) => filename.test(name) && name >= dateFile(start) && name <= dateFile(now))
      .sort()
      .reverse()
    for (const name of names) {
      const file = join(folder, name)
      const info = stat(file)
      if (!info?.isFile() || info.size > remaining || info.size > maxFile + 1024) {
        partial = true
        continue
      }
      remaining -= info.size
      if (info.size >= maxFile) partial = true
      let raw
      try {
        raw = await fs.promises.readFile(file, {
          encoding: 'utf8',
          flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW,
        })
      } catch {
        partial = true
        continue
      }
      for (const line of raw.split('\n')) {
        if (!line) continue
        let e
        try {
          e = metadata(JSON.parse(line))
        } catch {}
        if (!e) {
          partial = true
          continue
        }
        if (e.at < start || e.at > now || (agent !== 'all' && agent !== e.agent)) continue
        servers.add(e.server)
        if (server && e.server !== server) continue
        const day = daily.get(new Date(e.at).setHours(0, 0, 0, 0))
        day.calls++
        if (!e.ok) day.errors++
        const key = e.server + '/' + e.tool
        if (!tools.has(key)) tools.set(key, counter({ server: e.server, tool: e.tool }))
        if (!agents.has(e.agent)) agents.set(e.agent, counter({ agent: e.agent }))
        add(totals, e)
        add(tools.get(key), e)
        add(agents.get(e.agent), e)
        events.push(e)
      }
    }
  }
  const rank = (map) => [...map.values()].map(finalize).sort((a, b) => b.calls - a.calls)
  const times = events.map((e) => e.durationMs).sort((a, b) => a - b)
  totals.p95Ms = times[Math.ceil(times.length * 0.95) - 1] ?? 0
  return {
    totals: finalize(totals),
    agents: rank(agents),
    servers: [...servers].sort(),
    tools: rank(tools),
    daily: [...daily.values()],
    recent: events.sort((a, b) => b.at - a.at).slice(0, 50),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    partial,
  }
}
