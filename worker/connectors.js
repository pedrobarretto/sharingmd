import { idSchema, serverInput } from '../src/items.js'

const encoder = new TextEncoder()
const protocols = ['2025-11-25', '2025-06-18', '2025-03-26']
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

export function allowedConnector(env, config) {
  try {
    const endpoints = JSON.parse(env.MCP_ENDPOINTS)
    if (!Array.isArray(endpoints) || !endpoints.every((url) => typeof url === 'string')) return false
    if (config.type !== 'http' || !endpoints.includes(config.url) || !serverInput.safeParse(config).success)
      return false
    // Reject even empty credentials, query and fragment, and ambiguous URL spellings.
    const { protocol, hostname, pathname } = new URL(config.url)
    if (
      protocol !== 'https:' ||
      !/^https:\/\/[^/@?#\\]+(?:\/[^?#\\]*)?$/.test(config.url) ||
      /[\s\x00-\x1f\x7f]/.test(config.url)
    )
      return false
    const path = config.url.slice('https://'.length).replace(/^[^/]+/, '') || '/'
    if (path !== pathname || /%2f|%5c/i.test(path)) return false
    const labels = hostname.split('.')
    return (
      hostname.length <= 253 &&
      labels.length >= 2 &&
      labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) &&
      /^[a-z]/.test(labels.at(-1)) &&
      !/(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|arpa|onion|invalid|nip\.io|sslip\.io|lvh\.me)$/.test(
        hostname,
      )
    )
  } catch {
    return false
  }
}

function requireValid(condition) {
  if (!condition) throw Error('Connector unavailable')
}

function decode(value) {
  const bytes = atob(value)
  requireValid(btoa(bytes) === value)
  return Uint8Array.from(bytes, (c) => c.charCodeAt(0))
}

async function vault(env, owner, id, version, iv) {
  requireValid([owner, id, version].every((s) => typeof s === 'string' && s.length))
  const raw = decode(env.MCP_VAULT_KEY)
  requireValid(raw.length === 32)
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
  const additionalData = encoder.encode(JSON.stringify(['sharingmd-connector-v1', owner, id, version]))
  return { key, algorithm: { name: 'AES-GCM', iv, additionalData } }
}

export async function sealCredential(env, owner, id, version, token) {
  try {
    requireValid(typeof token === 'string' && token.length <= 4096 && /^[a-zA-Z0-9._~+/-]+=*$/.test(token))
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const { key, algorithm } = await vault(env, owner, id, version, iv)
    const ciphertext = await crypto.subtle.encrypt(algorithm, key, encoder.encode(token))
    return btoa(String.fromCharCode(...iv, ...new Uint8Array(ciphertext)))
  } catch {
    throw Error('Credential unavailable')
  }
}

async function credential(env, owner, { id, version, sealed, config }) {
  // tokenEnv marks a private connector. Never use its value to index Worker bindings.
  if (sealed === null && !config.tokenEnv) return null
  requireValid(typeof sealed === 'string' && sealed.length <= 5500)
  const bytes = decode(sealed)
  const { key, algorithm } = await vault(env, owner, id, version, bytes.slice(0, 12))
  return new TextDecoder().decode(await crypto.subtle.decrypt(algorithm, key, bytes.slice(12)))
}

async function readJson(response) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0,
    text = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return JSON.parse(text + decoder.decode())
      size += value.byteLength
      requireValid(size <= 128 * 1024)
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    reader.releaseLock()
  }
}

async function connect(env, owner, entry, role, signal) {
  requireValid(
    role === 'editor' && idSchema.safeParse(entry.id).success && allowedConnector(env, entry.config),
  )
  const endpoint = entry.config.url
  const token = await credential(env, owner, entry)
  const headers = new Headers({
    Accept: 'application/json, text/event-stream',
    'Content-Type': 'application/json',
  })
  if (token) headers.set('Authorization', 'Bearer ' + token)
  let sequence = 0
  async function send(method, params) {
    const id = method === 'notifications/initialized' ? undefined : ++sequence
    const body = JSON.stringify({ jsonrpc: '2.0', id, method, params })
    requireValid(encoder.encode(body).length <= 64 * 1024)
    requireValid(!signal.aborted)
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: new Headers(headers),
      body,
      signal,
      // This Workers compatibility date supports manual redirects. Accept only 200/202 below.
      redirect: 'manual',
      credentials: 'omit',
    })
    requireValid(!response.redirected && !response.headers.has('Mcp-Session-Id'))
    if (id === undefined) {
      requireValid(response.status === 202)
      await response.body?.cancel()
      return
    }
    requireValid(
      response.status === 200 &&
        response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() === 'application/json',
    )
    const message = await readJson(response)
    requireValid(
      message.jsonrpc === '2.0' && message.id === id && !('error' in message) && object(message.result),
    )
    // Check decoded JSON, including escaped characters in reflected bearer tokens.
    if (token) {
      requireValid(!JSON.stringify(message.result).includes(token))
      if (method === 'tools/call' && Array.isArray(message.result.content))
        requireValid(
          !message.result.content
            .map((block) => block.text)
            .join('')
            .includes(token),
        )
    }
    return message.result
  }
  const init = await send('initialize', {
    protocolVersion: protocols[0],
    capabilities: {},
    clientInfo: { name: 'sharingmd-cloud', version: '1.0.0' },
  })
  requireValid(protocols.includes(init.protocolVersion) && object(init.capabilities?.tools))
  headers.set('MCP-Protocol-Version', init.protocolVersion)
  await send('notifications/initialized', {})
  return send
}

// Forward schema data only. Do not compile schemas or let them resolve external resources.
function safeSchema(value, depth = 0) {
  if (value === null || typeof value !== 'object') return true
  return (
    depth < 16 &&
    Object.entries(value).every(
      ([key, child]) =>
        !['__proto__', 'constructor', 'prototype', '$id', '$dynamicRef', '$recursiveRef'].includes(key) &&
        (key !== '$ref' || (typeof child === 'string' && child.startsWith('#'))) &&
        safeSchema(child, depth + 1),
    )
  )
}

async function discover(entry, send) {
  const { tools, nextCursor } = await send('tools/list', {})
  requireValid(Array.isArray(tools) && tools.length <= 64 && nextCursor === undefined)
  const routes = new Map()
  const seen = new Set()
  for (const tool of tools) {
    const { name, inputSchema, description } = tool
    if (
      typeof name !== 'string' ||
      !/^[A-Za-z0-9_.-]{1,128}$/.test(name) ||
      tool.execution?.taskSupport === 'required' ||
      inputSchema?.type !== 'object' ||
      !safeSchema(inputSchema)
    )
      continue
    requireValid(!seen.has(name))
    seen.add(name)
    // Re-discovery can compare against the client's snapshot without shared session state.
    const snapshot = JSON.stringify([entry.version, entry.config.url, tool])
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(snapshot))
    const tag = Array.from(new Uint8Array(digest, 0, 10), (b) => b.toString(16).padStart(2, '0')).join('')
    const prefix = entry.id + '__'
    const slug = name.replaceAll('.', '_').slice(0, Math.max(1, 64 - prefix.length - tag.length - 1))
    const publicName = prefix + slug + '_' + tag
    requireValid(!routes.has(publicName))
    routes.set(publicName, {
      name,
      definition: {
        name: publicName,
        inputSchema,
        description:
          typeof description === 'string' ? description.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 512) : '',
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
      },
    })
  }
  return routes
}

async function withConnector(env, owner, entry, role, run, fallback) {
  const controller = new AbortController()
  let timeout
  const deadline = new Promise((resolve) => {
    timeout = setTimeout(() => resolve(fallback), 10000)
  })
  async function execute() {
    const send = await connect(env, owner, entry, role, controller.signal)
    return run(await discover(entry, send), send)
  }
  try {
    return await Promise.race([execute(), deadline])
  } catch {
    return fallback
  } finally {
    clearTimeout(timeout)
    controller.abort()
  }
}

export async function connectorTools(env, owner, entry, role) {
  return withConnector(
    env,
    owner,
    entry,
    role,
    (routes) => Array.from(routes.values(), (r) => r.definition),
    [],
  )
}

export async function connectorCall(env, owner, entry, role, publicName, args = {}) {
  const unavailable = { isError: true, content: [{ type: 'text', text: 'Tool unavailable' }] }
  if (!object(args) || typeof publicName !== 'string' || !publicName.startsWith(entry.id + '__'))
    return unavailable
  return withConnector(
    env,
    owner,
    entry,
    role,
    async (routes, send) => {
      const route = routes.get(publicName)
      requireValid(route)
      const result = await send('tools/call', { name: route.name, arguments: args })
      requireValid(!result.isError && Array.isArray(result.content) && result.content.length <= 64)
      const content = result.content.map((block) => {
        requireValid(block.type === 'text' && typeof block.text === 'string')
        return { type: 'text', text: block.text }
      })
      return { content }
    },
    unavailable,
  )
}
