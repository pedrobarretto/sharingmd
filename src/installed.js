import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { isDeepStrictEqual, promisify } from 'node:util'
import { parse } from 'smol-toml'
import { agents } from './agents.js'
import { hash, home, json, read, stat, write } from './store.js'

const run = promisify(execFile)
const secretName = /key|token|secret|passw|auth|credential|bearer|cookie/i

// Show enough to recognize a server. Never return headers, environment values or URL queries.
export function redactUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol + '//' + url.host + (url.pathname === '/' ? '' : url.pathname)
  } catch {
    return 'URL inválida'
  }
}

export function redactArgs(args) {
  const result = []
  let hide = false
  for (const raw of Array.isArray(args) ? args : []) {
    const arg = String(raw)
    const flag = /^(--?[^=\s]+)=(.*)$/s.exec(arg)
    if (hide && !arg.startsWith('-')) result.push('•••')
    else if (flag && secretName.test(flag[1])) result.push(flag[1] + '=•••')
    else if (/^https?:\/\//i.test(arg)) result.push(redactUrl(arg))
    else if (/^[A-Za-z0-9+/_\-.]{32,}={0,2}$/.test(arg) && !arg.includes('/')) result.push('•••')
    else result.push(arg)
    hide = !flag && /^--?\S/.test(arg) && secretName.test(arg)
  }
  return result
}

function describe(def) {
  const url = typeof def?.url === 'string' ? def.url : typeof def?.serverUrl === 'string' ? def.serverUrl : null
  const type = typeof def?.type === 'string' ? def.type : url ? 'http' : 'stdio'
  if (url || ['http', 'sse', 'streamable-http'].includes(type))
    return { remote: true, transport: type, summary: url ? redactUrl(url) : 'Remoto', endpoint: url && redactUrl(url) }
  const command = typeof def?.command === 'string' ? def.command : '?'
  return { remote: false, transport: type, summary: [command, ...redactArgs(def?.args)].join(' ') }
}

// Portable across the Node and Swift implementations, which publish and check the same inventory.
export function fingerprint(def) {
  const url = typeof def?.url === 'string' ? def.url : typeof def?.serverUrl === 'string' ? def.serverUrl : ''
  const type = typeof def?.type === 'string' ? def.type : url ? 'http' : 'stdio'
  const command = typeof def?.command === 'string' ? def.command : ''
  const args = Array.isArray(def?.args) ? def.args.map(String) : []
  return hash([type, url, command, ...args].join('\0'))
}

function manifest(key) {
  try {
    return JSON.parse(read(home + '/' + key + '.json') ?? 'null')
  } catch {
    return null
  }
}

// Entries written by SharingMD stay under the agent manifest. Change them in Agentes.
function managedNames(key) {
  const state = manifest(key)
  if (!state) return new Set()
  if (key === 'claude') return new Set(Object.keys(state.servers ?? {}))
  try {
    return new Set(Object.keys(parse(state.toml || '').mcp_servers ?? {}))
  } catch {
    return new Set(state.managed ?? [])
  }
}

function claudeDocument(raw) {
  const document = JSON.parse(raw ?? '{}')
  if (!document || typeof document !== 'object' || Array.isArray(document))
    throw Error('Configuração Claude inválida.')
  return document
}

function entries(key) {
  const agent = agents[key]
  const raw = read(agent.config)
  if (raw === null) return []
  const managed = managedNames(key)
  const list = []
  const add = (name, def, project) => {
    if (!def || typeof def !== 'object' || Array.isArray(def)) return
    list.push({
      agent: key,
      name,
      project: project ?? null,
      ...describe(def),
      enabled: def.enabled !== false && def.disabled !== true,
      managed: !project && (name === 'sharingmd' || managed.has(name)),
      fingerprint: fingerprint(def),
    })
  }
  if (key === 'claude') {
    const document = claudeDocument(raw)
    for (const [name, def] of Object.entries(document.mcpServers ?? {})) add(name, def)
    for (const [project, settings] of Object.entries(document.projects ?? {})) {
      for (const [name, def] of Object.entries(settings?.mcpServers ?? {})) add(name, def, project)
    }
  } else {
    for (const [name, def] of Object.entries(parse(raw).mcp_servers ?? {})) add(name, def)
  }
  return list
}

export function installedServers() {
  const results = []
  const errors = []
  for (const key of Object.keys(agents)) {
    try {
      results.push(...entries(key))
    } catch {
      errors.push({ agent: key, error: 'Não foi possível ler ' + agents[key].config })
    }
  }
  results.sort(
    (a, b) =>
      a.agent.localeCompare(b.agent) ||
      (a.project ?? '').localeCompare(b.project ?? '') ||
      a.name.localeCompare(b.name),
  )
  return { servers: results, errors }
}

const quoted = (id) => [id, '"' + id + '"', "'" + id + "'"]

// Remove a whole [mcp_servers.ID] table and its subtables, then prove by reparsing
// that nothing else changed. Inline tables and unusual layouts are left to the agent CLI.
export function withoutTable(raw, id) {
  const header = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?\r?\n?$/
  const keys = quoted(id).map((name) => 'mcp_servers.' + name)
  const owned = (path) => {
    const normalized = path.replace(/\s*\.\s*/g, '.')
    return keys.some((key) => normalized === key || normalized.startsWith(key + '.'))
  }
  const kept = []
  let removing = []
  let skipping = false
  let removed = false
  for (const line of raw.split(/(?<=\n)/)) {
    const match = header.exec(line)
    if (match) {
      const mine = owned(match[1])
      if (skipping && !mine) {
        // Comments directly above the next table belong to it.
        let start = removing.length
        while (start > 0 && /^\s*#/.test(removing[start - 1])) start--
        kept.push(...removing.slice(start))
        removing = []
      }
      skipping = mine
      removed ||= mine
    }
    if (skipping) removing.push(line)
    else kept.push(line)
  }
  if (!removed) return
  if (skipping) while (kept.length && /^\s*\r?\n$/.test(kept.at(-1))) kept.pop()
  const next = kept.join('')
  try {
    const expected = parse(raw)
    delete expected.mcp_servers?.[id]
    const actual = parse(next)
    for (const doc of [expected, actual]) {
      if (doc.mcp_servers && !Object.keys(doc.mcp_servers).length) delete doc.mcp_servers
    }
    if (isDeepStrictEqual(JSON.parse(JSON.stringify(expected)), JSON.parse(JSON.stringify(actual)))) return next
  } catch {
    /* Fall through to the agent CLI. */
  }
}

function backup(file, raw) {
  const copy = home + '/backups/' + new Date().toISOString().replaceAll(':', '-') + '-remove-mcp' + file
  write(copy, raw)
  return copy
}

export function removeInstalled({ agent: key, name, project = null, fingerprint: expected }, dryRun = false) {
  if (!Object.hasOwn(agents, key)) throw Error('Agente desconhecido.')
  if (typeof name !== 'string' || !name) throw Error('Informe o MCP.')
  const entry = entries(key).find((s) => s.name === name && s.project === (project || null))
  if (!entry) throw Error('MCP não encontrado em ' + agents[key].name + '. Atualize a lista.')
  if (entry.managed)
    throw Error('Este MCP é gerenciado pelo SharingMD. Desative-o em Agentes → Acesso ou desconecte o agente.')
  if (expected !== undefined && expected !== entry.fingerprint)
    throw Error('A configuração mudou. Atualize a lista antes de remover.')
  const file = agents[key].config
  const raw = read(file)
  let next
  if (key === 'claude') {
    const document = claudeDocument(raw)
    const servers = project ? document.projects?.[project]?.mcpServers : document.mcpServers
    delete servers[name]
    next = json(document)
  } else {
    next = withoutTable(raw, name)
    if (next === undefined)
      throw Error('Não foi possível remover com segurança. Execute codex mcp remove ' + name + ' no Terminal.')
  }
  if (dryRun) return { agent: key, name, project: entry.project, file }
  if (read(file) !== raw) throw Error('Arquivo mudou durante a remoção: ' + file)
  const copy = backup(file, raw)
  write(file, next)
  return { agent: key, name, project: entry.project, file, backup: copy }
}

// Each agent CLI owns its OAuth state. Never return the CLI output, which may contain secrets.
export function parseClaudeStatus(stdout) {
  const line = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith('Status:'))
    ?.toLowerCase()
  if (!line) return 'unknown'
  if (line.includes('needs auth')) return 'signed-out'
  if (line.includes('failed')) return 'failed'
  if (/connected$/.test(line)) return 'connected'
  return 'unknown'
}

export function parseCodexStatus(stdout, name) {
  const match = JSON.parse(stdout).find?.((s) => s.name === name)
  if (!match) return 'unknown'
  if (match.auth_status === 'not_logged_in') return 'signed-out'
  if (['oauth', 'o_auth', 'bearer_token'].includes(match.auth_status)) return 'connected'
  return 'unknown'
}

async function cli(agent, args, cwd) {
  const { stdout } = await run(agent, ['mcp', ...args], {
    cwd,
    timeout: 10000,
    env: { ...process.env, NO_COLOR: '1' },
  })
  return stdout
}

export async function installedStatus() {
  const { servers } = installedServers()
  const statuses = {}
  const remote = servers.filter((s) => s.remote && !s.managed)
  // Codex returns its whole inventory in one call. Bound simultaneous Claude
  // processes so one slow login cannot hold up every other server.
  const pending = remote.filter((s) => s.agent === 'claude').values()
  const id = (server) => server.agent + '/' + (server.project ?? '') + '/' + server.name
  const failure = (error) => error.code === 'ENOENT' ? 'unavailable' : 'failed'
  async function claude() {
    for (const server of pending) {
      try {
        const cwd = server.project && stat(server.project)?.isDirectory() ? server.project : homedir()
        statuses[id(server)] = parseClaudeStatus(await cli('claude', ['get', server.name], cwd))
      } catch (error) {
        statuses[id(server)] = failure(error)
      }
    }
  }
  async function codex() {
    const servers = remote.filter((s) => s.agent === 'codex')
    if (!servers.length) return
    try {
      const output = await cli('codex', ['list', '--json'], homedir())
      for (const server of servers) statuses[id(server)] = parseCodexStatus(output, server.name)
    } catch (error) {
      for (const server of servers) statuses[id(server)] = failure(error)
    }
  }
  await Promise.all([codex(), claude(), claude(), claude()])
  return statuses
}
