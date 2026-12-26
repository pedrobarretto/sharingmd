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

// How much text a tool put in the context. Only the length is kept, never the text.
function textSize(content) {
  if (typeof content === 'string') return content.length
  if (!Array.isArray(content)) return 0
  return content.reduce((sum, block) => sum + (typeof block?.text === 'string' ? block.text.length : 0), 0)
}

// Tokens as each agent recorded them. Claude Code repeats a message's usage on every row of that
// message. Codex repeats its last request whenever limits change, and the session total stays put.
function spend(tokens, agent, row, at, session, start) {
  let id, input, cached, output
  if (agent === 'claude') {
    const used = row.type === 'assistant' && row.message?.usage
    if (!used || at < start) return
    const message = row.message.id
    const request = row.requestId ?? ''
    if (!message || typeof message !== 'string' || message.length > 256 || typeof request !== 'string' || request.length > 256) return
    id = message + ':' + request
    input = (used.input_tokens ?? 0) + (used.cache_creation_input_tokens ?? 0)
    cached = used.cache_read_input_tokens ?? 0
    output = used.output_tokens ?? 0
  } else {
    const info = row.type === 'event_msg' && row.payload?.type === 'token_count' && row.payload.info
    const used = info?.last_token_usage
    const total = info?.total_token_usage?.total_tokens
    if (!used || !Number.isSafeInteger(total) || total < 0 || total === session.total) return
    // A limits refresh after midnight can repeat a request from outside the date range.
    session.total = total
    if (at < start) return
    id = at + ':' + total
    cached = used.cached_input_tokens ?? 0
    input = (used.input_tokens ?? 0) - cached
    output = used.output_tokens ?? 0
  }
  if (![input, cached, output].every((count) => Number.isSafeInteger(count) && count >= 0 && count <= 2_000_000_000)) return
  tokens.set(agent + ':' + id, { at, agent, input, cached, output })
}

// Only project tool metadata. Do not retain prompts, inputs, paths, results or session IDs.
function collect({ events, tokens, start, now }, agent, row, session) {
  if (typeof row.timestamp !== 'string') return
  const at = Date.parse(row.timestamp)
  if (!Number.isFinite(at) || at > now) return
  spend(tokens, agent, row, at, session, start)
  if (at < start) return
  const key = (id) => typeof id === 'string' && id.length > 0 && id.length <= 256 && agent + ':' + id
  function add(id, kind, name, tool, status = null, size = 0, args) {
    const k = key(id)
    if (!k || typeof name !== 'string' || !identifier.test(name)) return
    if (kind === 'mcp' && (typeof tool !== 'string' || !identifier.test(tool))) return
    // Direct and gateway calls to the same server belong to one ranking.
    if (kind === 'mcp' && name === 'sharingmd') {
      const viaGateway = /^([a-z0-9]+(?:[-_][a-z0-9]+)*)__([\w-]+)$/.exec(tool)
      if (viaGateway) [, name, tool] = viaGateway
    }
    const old = events.get(k)
    // A read through the gateway is both an MCP call and a SKILL.md read. Keep only the
    // skill name, even if the result and the arguments arrived in different records.
    let skill = old?.skill
    if (name === 'sharingmd' && tool === 'read_skill') {
      const input = typeof args === 'string' ? parse(args) : args
      if (typeof input?.id === 'string' && identifier.test(input.id) && !input.offset && (!input.path || input.path === 'SKILL.md'))
        skill = input.id
    }
    if (old && status === null) {
      old.skill = skill
      return
    }
    events.set(k, { at: old?.at ?? at, agent, kind, name, tool, status, size: size || old?.size || 0, skill })
  }
  function call(id, name, input) {
    if (typeof name !== 'string' || name.length > 263) return
    const match = qualified.exec(name)
    if (match) add(id, 'mcp', match[1], match[2], null, 0, input)
    if (name === 'Skill') add(id, 'skill', input?.skill)
  }

  if (agent === 'claude') {
    const blocks = row.message?.content
    if (!Array.isArray(blocks)) return
    for (const block of blocks) {
      if (row.type === 'assistant' && block?.type === 'tool_use') call(block.id, block.name, block.input)
      if (row.type === 'user' && block?.type === 'tool_result') {
        const event = events.get(key(block.tool_use_id))
        if (event) {
          event.status = block.is_error === true ? 'error' : 'ok'
          event.size = textSize(block.content)
        }
      }
    }
    return
  }

  const p = row.payload
  if (row.type === 'event_msg' && p?.type === 'mcp_tool_call_end') {
    const result = p.result
    const status =
      result?.Err != null || result?.Ok?.isError || result?.Ok?.is_error ? 'error' : result?.Ok ? 'ok' : null
    add(p.call_id, 'mcp', p.invocation?.server, p.invocation?.tool, status, textSize(result?.Ok?.content), p.invocation?.arguments)
  }
  if (row.type === 'event_msg' && p?.type === 'item_completed' && p.item?.type === 'McpToolCall') {
    const item = p.item
    const status =
      item.status === 'failed' || item.result?.isError || item.result?.is_error
        ? 'error'
        : item.status === 'completed'
          ? 'ok'
          : null
    add(item.id, 'mcp', item.server, item.tool, status, textSize(item.result?.content), item.arguments)
  }
  if (row.type !== 'response_item') return
  if (p?.type === 'function_call') {
    if (typeof p.name !== 'string') return
    const name =
      typeof p.namespace === 'string' && p.namespace.startsWith('mcp__')
        ? p.namespace + '__' + p.name
        : p.name
    call(p.call_id, name, p.arguments)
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
      report.unreadable++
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
    if (depth || e.code !== 'ENOENT') report.unreadable++
  }
  return list
}

const relevant = /tool_use|tool_result|mcp__|mcp_tool_call_end|McpToolCall|SKILL\.md|"usage"|"token_count"/

async function scan(agent, root, found, report) {
  const list = await files(root, found.start, report)
  let remaining = budget
  for (const { path, size } of list.sort((a, b) => b.mtime - a.mtime)) {
    // Prefer the end of the newest sessions. Never parse a truncated first line.
    const offset = Math.max(0, size - remaining)
    if (offset) report.limited = true
    if (!remaining) break
    remaining -= size - offset
    let skip = offset > 0
    let pending = ''
    const session = {}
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
            report.oversized++
            skip = true
            pending = ''
          }
          if (i === parts.length - 1) break
          if (pending && relevant.test(pending)) {
            const row = parse(pending)
            if (row) collect(found, agent, row, session)
            else report.invalid++
          }
          skip = false
          pending = ''
        }
      }
      if (pending) {
        const row = parse(pending)
        if (row) collect(found, agent, row, session)
        else report.invalid++
      }
      report.files++
    } catch {
      report.unreadable++
    }
  }
}

function day(time) {
  const date = new Date(time)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-')
}

async function readSessions(key, start, now) {
  const root = join(dirname(agents[key].instructions), key === 'codex' ? 'sessions' : 'projects')
  const found = { events: new Map(), tokens: new Map(), start, now }
  const report = { files: 0, unreadable: 0, oversized: 0, invalid: 0, limited: false }
  await scan(key, root, found, report)
  // Drop deduplication keys. Keep only projected metadata, never session IDs or content.
  return { events: [...found.events.values()], tokens: [...found.tokens.values()], report }
}

// Each dashboard gets its own short-lived scans. Agent and server filters can reuse them,
// including while a scan is running. Refresh always reads again after a scan completes.
export function createUsageReader() {
  const scans = new Map()
  function snapshot(agent, start, now, refresh) {
    const key = agent + ':' + start
    const saved = scans.get(key)
    if (saved && (!saved.done || !refresh)) return saved.result
    const entry = { result: readSessions(agent, start, now) }
    scans.set(key, entry)
    const expire = () => {
      if (scans.get(key) === entry) scans.delete(key)
    }
    entry.result.then(() => {
      entry.done = true
      setTimeout(expire, 60_000).unref()
    }, expire)
    return entry.result
  }
  return (filters) => usage(filters, snapshot)
}

export async function usage({ days = 7, agent = 'all', server = '', refresh = false } = {}, read = readSessions) {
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
    daily.set(day(date), { at: date.getTime(), skills: 0, mcps: 0, requests: 0, input: 0, cached: 0, output: 0 })

  const keys = agent === 'all' ? Object.keys(agents) : [agent]
  const sessions = await Promise.all(keys.map((key) => read(key, start, now, refresh === true)))
  const total = (key) => sessions.reduce((sum, { report }) => sum + report[key], 0)
  const issues = {
    oversized: total('oversized'),
    invalid: total('invalid'),
    unreadable: total('unreadable'),
    limited: sessions.some(({ report }) => report.limited),
  }
  const report = { files: total('files'), partial: Object.values(issues).some(Boolean), issues }
  const skills = new Map(),
    mcps = new Map(),
    tools = new Map(),
    byAgent = new Map()
  const totals = { skills: 0, reads: 0, mcps: 0, known: 0, errors: 0 }
  function count(group, name, event) {
    const row = group.get(name) ?? { name, count: 0, reads: 0, errors: 0, last: 0, size: 0 }
    row.count++
    row.size += event.size
    if (event.kind === 'read') row.reads++
    if (event.status === 'error') row.errors++
    row.last = Math.max(row.last, event.at)
    group.set(name, row)
  }
  const recent = []
  const servers = new Set()
  function record(e) {
    if (e.kind === 'mcp') servers.add(e.name)
    if (server && (e.kind !== 'mcp' || server !== e.name)) return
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
    const { size, skill, ...shown } = e
    recent.push(shown)
  }
  for (const { events } of sessions) for (const event of events) {
    record(event)
    if (event.skill && event.status === 'ok')
      record({ at: event.at, agent: event.agent, kind: 'read', name: event.skill, status: 'ok', size: 0 })
  }
  // Agents record tokens per request, not per server.
  const tokens = server ? null : {}
  for (const session of server ? [] : sessions) for (const { at, agent: name, ...used } of session.tokens) {
    const row = (tokens[name] ??= { requests: 0, input: 0, cached: 0, output: 0 })
    row.requests++
    const bucket = daily.get(day(at))
    bucket.requests++
    for (const [kind, count] of Object.entries(used)) {
      row[kind] += count
      bucket[kind] += count
    }
  }
  const rank = (map) => [...map.values()].sort((a, b) => b.count - a.count || b.last - a.last)
  return {
    ...report,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    totals,
    tokens,
    servers: [...servers].sort(),
    daily: [...daily.values()],
    skills: rank(skills),
    mcps: rank(mcps),
    tools: rank(tools),
    agents: rank(byAgent),
    recent: recent.sort((a, b) => b.at - a.at).slice(0, 30),
  }
}
