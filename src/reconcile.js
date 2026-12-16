import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual, promisify } from 'node:util'
import { parse } from 'smol-toml'
import { gatewayAccess } from './access.js'
import { agents } from './agents.js'
import { verifyLogin } from './gateway.js'
import { oauthCommand } from './oauth.js'
import { pairingFile } from './login-sync.js'
import { getItem, home, json, locked, read, stat, write } from './store.js'

const run = promisify(execFile)
const active = ['paired', 'sharing', 'connected']

// Match only a plain HTTP entry. In particular, keep headers, token variables,
// tool filters and aliases. Reparse the whole document to protect unrelated TOML.
export function withoutDirect(agent, raw, id, url) {
  const claude = agent === 'claude'
  const document = claude ? JSON.parse(raw) : parse(raw)
  const servers = claude ? document.mcpServers : document.mcp_servers
  const entry = servers?.[id]
  if (!entry || entry.url !== url) return
  const expected = { url }
  if (claude && entry.type) expected.type = 'http'
  if (claude && entry.headers) expected.headers = {}
  if (!isDeepStrictEqual({ ...entry }, expected)) return
  delete servers[id]
  if (claude) return json(document)
  const header = new RegExp('^\\[mcp_servers\\.' + id + '\\][ \\t]*(?:#.*)?\\r?$', 'm')
  const match = header.exec(raw)
  if (!match) return
  const tail = raw.slice(match.index + match[0].length)
  const field = /^\s*url\s*=\s*(?:"[^"\r\n]*"|'[^'\r\n]*')[ \t]*(?:#.*)?\r?$/m.exec(tail)
  if (!field) return
  const next =
    raw.slice(0, match.index) + tail.slice(0, field.index) + tail.slice(field.index + field[0].length)
  if (isDeepStrictEqual(document, parse(next))) return next
}

function candidate(agent, id, config) {
  if (!gatewayAccess(agent).servers.some((s) => s.id === id && isDeepStrictEqual(s.config, config))) return
  const state = JSON.parse(read(join(home, agent + '.json')))
  const path = agents[agent].config
  const raw = read(path)
  if (!raw) return
  const native = agent === 'claude' ? JSON.parse(raw).mcpServers : parse(raw).mcp_servers
  const route = native?.sharingmd
  const args = route?.args
  if (!Array.isArray(args) || !isDeepStrictEqual(args.slice(-4), ['gateway', agent, '--home', home])) return
  if (agent === 'claude') {
    if (!isDeepStrictEqual(state.servers?.sharingmd, route)) return
  } else if (
    !state.toml ||
    !raw.includes(state.toml) ||
    !isDeepStrictEqual(parse(state.toml).mcp_servers?.sharingmd, route)
  )
    return
  const next = withoutDirect(agent, raw, id, config.url)
  if (next) return { path, raw, next }
}

async function eligible(agent, id, url, confirmed) {
  const args = agent === 'codex' ? ['list', '--json'] : ['get', id]
  const { stdout } = await run(agent, ['mcp', ...args], {
    cwd: homedir(),
    timeout: 10000,
    env: { ...process.env, NO_COLOR: '1' },
  })
  if (agent === 'codex') {
    const matches = JSON.parse(stdout).filter((s) => s.name === id)
    return (
      matches.length === 1 &&
      matches[0].enabled === true &&
      matches[0].transport?.url === url &&
      (matches[0].auth_status === 'not_logged_in' ||
        (confirmed && ['oauth', 'o_auth'].includes(matches[0].auth_status)))
    )
  }
  const lines = stdout.split(/\r?\n/).map((line) => line.trim())
  return (
    lines.includes('URL: ' + url) &&
    lines.filter((line) => line.startsWith('Status:')).length === 1 &&
    lines.some(
      (line) =>
        /^Status: (?:✗ )?Needs authentication$/i.test(line) ||
        (confirmed && /^Status: (?:✓ )?Connected$/i.test(line)),
    )
  )
}

export async function reconcile(id, endpoint, action = 'reconcile') {
  const verifyOnly = action === 'verify'
  const confirmed = action.startsWith('confirm-')
  const config = getItem('mcps', id)?.config
  if (!config || config.type !== 'http' || config.tokenEnv || config.url !== endpoint)
    throw Error('Revise o servidor no gateway.')
  const saved = await oauthCommand('status', id)
  if (!active.includes(saved.status) && saved.status !== 'expired') return saved
  const pending = []
  if (!verifyOnly) {
    for (const agent of Object.keys(agents)) {
      if (confirmed && action !== 'confirm-' + agent) continue
      try {
        const change = candidate(agent, id, config)
        if (change && (await eligible(agent, id, endpoint, confirmed))) pending.push({ agent, change })
      } catch {
        /* Missing CLI, unapproved or ambiguous account. Keep the direct route. */
      }
    }
    if (!pending.length) return saved
  }
  const tools = await verifyLogin(id, config)
  if (!tools?.length) return { id, status: 'unverified' }
  if (verifyOnly) return { id, status: 'verified' }
  return locked(async () => {
    if (!active.includes((await oauthCommand('status', id)).status)) return saved
    const merged = []
    for (const { agent, change } of pending) {
      if (!isDeepStrictEqual(change, candidate(agent, id, config))) continue
      const denied = gatewayAccess(agent).denied[id] ?? []
      if (tools.every((name) => denied.includes(name))) continue
      write(join(home, 'backups', randomUUID(), change.path.slice(1)), change.raw)
      if (read(change.path) !== change.raw) continue
      write(change.path, change.next)
      merged.push(agent)
    }
    return { id, status: merged.length ? 'merged' : 'verified', agents: merged.join(', ') }
  })
}

function approvedServers() {
  const servers = new Map()
  for (const agent of Object.keys(agents)) {
    try {
      for (const { id, config } of gatewayAccess(agent).servers)
        if (config.type === 'http' && !config.tokenEnv) servers.set(id, config.url)
    } catch {
      /* No gateway for this agent. */
    }
  }
  return servers
}

export async function renewShared() {
  const failed = []
  for (const [id, url] of approvedServers()) {
    if (!stat(pairingFile(id))) continue
    try {
      await oauthCommand('renew-shared', id, url)
    } catch {
      failed.push(id)
    }
  }
  return failed
}

export async function reconcileAll() {
  const results = []
  for (const [id, url] of approvedServers()) {
    try {
      results.push(await reconcile(id, url))
    } catch {
      results.push({ id, status: 'review' })
    }
  }
  return results
}
