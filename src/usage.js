import { createReadStream, constants } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { agents } from './agents.js'

const identifier = /^[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,127}$/
const qualified = /^mcp__([\w.-]+?)__([\w.:-]+)$/
const maxLine = 2 * 1024 * 1024
const budget = 512 * 1024 * 1024

function parse(value) {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

// Only project tool metadata. Do not retain prompts, inputs, paths, results or session IDs.
function collect(events, agent, row, start, now) {
  if (typeof row.timestamp !== 'string') return
  const at = Date.parse(row.timestamp)
  if (!Number.isFinite(at) || at < start || at > now) return
  const key = (id) => typeof id === 'string' && id.length > 0 && id.length <= 256 && agent + ':' + id
  function add(id, kind, name, tool, status = null) {
    const k = key(id)
    if (!k || typeof name !== 'string' || !identifier.test(name)) return
    if (kind === 'mcp' && (typeof tool !== 'string' || !identifier.test(tool))) return
    // Direct and gateway calls to the same server belong to one ranking.
    if (kind === 'mcp' && name === 'sharingmd') {
      const viaGateway = /^([a-z0-9]+(?:[-_][a-z0-9]+)*)__([\w-]+)$/.exec(tool)
      if (viaGateway) [, name, tool] = viaGateway
    }
    const old = events.get(k)
    if (old && status === null) return
    events.set(k, { at: old?.at ?? at, agent, kind, name, tool, status })
  }
  function call(id, name, input) {
    if (typeof name !== 'string' || name.length > 263) return
    const match = qualified.exec(name)
    if (match) add(id, 'mcp', match[1], match[2])
    if (name === 'Skill') add(id, 'skill', input?.skill)
  }

  if (agent === 'claude') {
    const blocks = row.message?.content
    if (!Array.isArray(blocks)) return
    for (const block of blocks) {
      if (row.type === 'assistant' && block?.type === 'tool_use') call(block.id, block.name, block.input)
      if (row.type === 'user' && block?.type === 'tool_result') {
        const event = events.get(key(block.tool_use_id))
        if (event) event.status = block.is_error === true ? 'error' : 'ok'
      }
    }
    return
  }

  const p = row.payload
  if (row.type === 'event_msg' && p?.type === 'mcp_tool_call_end') {
    const result = p.result
    const status =
      result?.Err != null || result?.Ok?.isError || result?.Ok?.is_error ? 'error' : result?.Ok ? 'ok' : null
    add(p.call_id, 'mcp', p.invocation?.server, p.invocation?.tool, status)
  }
  if (row.type === 'event_msg' && p?.type === 'item_completed' && p.item?.type === 'McpToolCall') {
    const item = p.item
    const status =
      item.status === 'failed' || item.result?.isError || item.result?.is_error
        ? 'error'
        : item.status === 'completed'
          ? 'ok'
          : null
    add(item.id, 'mcp', item.server, item.tool, status)
  }
  if (row.type !== 'response_item') return
  if (p?.type === 'function_call') {
    if (typeof p.name !== 'string') return
    const name =
      typeof p.namespace === 'string' && p.namespace.startsWith('mcp__')
        ? p.namespace + '__' + p.name
        : p.name
    call(p.call_id, name)
    // Plain reads are a weaker signal than a skill invocation. Exclude mentions, writes and pipelines.
    if (['exec_command', 'shell_command', 'read_file'].includes(name)) {
      if (typeof p.arguments !== 'string' || !p.arguments.includes('SKILL.md')) return
      const args = parse(p.arguments)
      const path =
        name === 'read_file'
          ? args?.file_path
          : /^(?:cat|head(?: -n \d+)?|sed -n ['"]\d+,\d+p['"])\s+['"]?([^;&|<>\s'"]+)['"]?$/.exec(
              args?.cmd ?? args?.command,
            )?.[1]
      if (typeof path !== 'string') return
      const skill = /(?:^|\/)skills\/([\w.:-]+)\/SKILL\.md$/.exec(path)?.[1]
      if (skill) add(p.call_id, 'read', skill)
    }
  }
  if (p?.type === 'message' && p.role === 'user' && Array.isArray(p.content)) {
    for (const block of p.content) {
      if (block?.type !== 'input_text' || typeof block.text !== 'string') continue
      const skill = /^<skill>\s*<name>([\w.:-]+)<\/name>\s*<path>[^\n]+\/SKILL\.md<\/path>/.exec(
        block.text,
      )?.[1]
      if (skill) add('skill:' + at + ':' + skill, 'skill', skill)
    }
  }
}

async function files(dir, start, report, depth = 0) {
  const list = []
  try {
    const info = await lstat(dir)
    if (!info.isDirectory() || depth > 8) {
      report.partial = true
      return list
    }
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) list.push(...(await files(path, start, report, depth + 1)))
      else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        const stat = await lstat(path)
        if (stat.isFile() && stat.mtimeMs >= start && stat.size)
          list.push({ path, size: stat.size, mtime: stat.mtimeMs })
      }
    }
  } catch (e) {
    if (depth || e.code !== 'ENOENT') report.partial = true
  }
  return list
}

async function scan(agent, root, events, start, now, report) {
  const list = await files(root, start, report)
  let remaining = budget
  for (const { path, size } of list.sort((a, b) => b.mtime - a.mtime)) {
    // Prefer the end of the newest sessions. Never parse a truncated first line.
    const offset = Math.max(0, size - remaining)
    if (offset) report.partial = true
    if (!remaining) break
    remaining -= size - offset
    let skip = offset > 0
    let pending = ''
    try {
      const stream = createReadStream(path, {
        start: offset,
        end: size - 1,
        encoding: 'utf8',
        flags: constants.O_RDONLY | constants.O_NOFOLLOW,
      })
      for await (const chunk of stream) {
        const parts = chunk.split('\n')
        for (const [i, part] of parts.entries()) {
          if (!skip) pending += part
          if (pending.length > maxLine) {
            report.partial = skip = true
            pending = ''
          }
          if (i === parts.length - 1) break
          if (pending && /tool_use|tool_result|mcp__|mcp_tool_call_end|McpToolCall|SKILL\.md/.test(pending)) {
            const row = parse(pending)
            if (row) collect(events, agent, row, start, now)
            else report.partial = true
          }
          skip = false
          pending = ''
        }
      }
      if (pending) {
        const row = parse(pending)
        if (row) collect(events, agent, row, start, now)
        else report.partial = true
      }
      report.files++
    } catch {
      report.partial = true
    }
  }
}

function day(time) {
  const date = new Date(time)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-')
}

export async function usage({ days = 7, agent = 'all', server = '' } = {}) {
  if (
    ![7, 30].includes(days) ||
    !['all', 'codex', 'claude'].includes(agent) ||
    typeof server !== 'string' ||
    (server && !identifier.test(server))
  )
    throw Error('Filtro de uso inválido.')
  const now = Date.now()
  const date = new Date(now)
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - days + 1)
  const start = date.getTime()
  const daily = new Map()
  for (let i = 0; i < days; i++, date.setDate(date.getDate() + 1))
    daily.set(day(date), { at: date.getTime(), skills: 0, mcps: 0 })

  const events = new Map()
  const report = { files: 0, partial: false }
  for (const [key, config] of Object.entries(agents)) {
    if (agent !== 'all' && agent !== key) continue
    const root = join(dirname(config.instructions), key === 'codex' ? 'sessions' : 'projects')
    await scan(key, root, events, start, now, report)
  }

  const skills = new Map(),
    mcps = new Map(),
    tools = new Map(),
    byAgent = new Map()
  const totals = { skills: 0, reads: 0, mcps: 0, known: 0, errors: 0 }
  function count(group, name, event) {
    const row = group.get(name) ?? { name, count: 0, reads: 0, errors: 0, last: 0 }
    row.count++
    if (event.kind === 'read') row.reads++
    if (event.status === 'error') row.errors++
    row.last = Math.max(row.last, event.at)
    group.set(name, row)
  }
  const recent = []
  const servers = new Set()
  for (const e of events.values()) {
    if (e.kind === 'mcp') servers.add(e.name)
    if (server && (e.kind !== 'mcp' || server !== e.name)) continue
    const bucket = daily.get(day(e.at))
    if (e.kind === 'mcp') {
      totals.mcps++
      if (e.status) totals.known++
      if (e.status === 'error') totals.errors++
      bucket.mcps++
      count(mcps, e.name, e)
      count(tools, e.name + ' / ' + e.tool, e)
    } else {
      totals.skills++
      if (e.kind === 'read') totals.reads++
      bucket.skills++
      count(skills, e.name, e)
    }
    count(byAgent, e.agent, e)
    recent.push(e)
  }
  const rank = (map) => [...map.values()].sort((a, b) => b.count - a.count || b.last - a.last)
  return {
    ...report,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    totals,
    servers: [...servers].sort(),
    daily: [...daily.values()],
    skills: rank(skills),
    mcps: rank(mcps),
    tools: rank(tools),
    agents: rank(byAgent),
    recent: recent.sort((a, b) => b.at - a.at).slice(0, 30),
  }
}
