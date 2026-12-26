import { setTimeout as delay } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListToolsResultSchema,
} from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { registerContext } from './mcp.js'
import { gatewayAccess, toolId } from './access.js'
import { recordCall } from './activity.js'
import { saveToolList } from './tool-list.js'
import { hash } from './store.js'
import { oauthOptions } from './oauth.js'

const identity = { name: 'sharingmd', version: '0.4.0' }
const unavailable = () => ({
  isError: true,
  content: [{ type: 'text', text: 'Ferramenta indisponível. Atualize a lista e confira as permissões.' }],
})

function publicName(id, name) {
  const full = id + '__' + name
  if (/^[A-Za-z0-9_-]{1,64}$/.test(full)) return full
  return '_' + full.slice(0, 46).replace(/[^A-Za-z0-9_-]/g, '_') + '_' + hash(full).slice(0, 16)
}

async function open(id, config) {
  const secrets = new Set()
  const protect = (value) => secrets.add(JSON.stringify(value).slice(1, -1))
  function resolve(name) {
    const value = process.env[name]
    if (!value) throw Error('Variável de ambiente ausente.')
    protect(value)
    return value
  }
  const auth = await oauthOptions(id, config, protect)
  const transport =
    config.type === 'stdio'
      ? new StdioClientTransport({
          command: config.command,
          args: config.args,
          env: Object.fromEntries(config.env.map((name) => [name, resolve(name)])),
          stderr: 'ignore',
        })
      : new StreamableHTTPClientTransport(new URL(config.url), {
          requestInit: {
            headers: config.tokenEnv ? { Authorization: 'Bearer ' + resolve(config.tokenEnv) } : {},
          },
          fetch: (url, init) =>
            (auth.fetch ?? fetch)(url, {
              ...init,
              redirect: 'error',
              signal:
                init.method === 'GET'
                  ? init.signal
                  : AbortSignal.any([init.signal, AbortSignal.timeout(31000)]),
            }),
        })
  const client = new Client(identity)
  return {
    client,
    transport,
    oauth: !!auth.fetch,
    safe(json) {
      return ![...secrets].some((value) => json.includes(value))
    },
    async close() {
      if (transport.sessionId) {
        await Promise.race([transport.terminateSession().catch(() => {}), delay(500, null, { ref: false })])
      }
      await client.close()
    },
  }
}

async function discover(peer) {
  const { client, transport } = peer
  if (!client.transport) await client.connect(transport)
  const tools = []
  let cursor
  for (let page = 0; page < 16; page++) {
    // Relay JSON schemas as data. Avoid compiling upstream-provided schemas in the gateway.
    const result = await client.request({ method: 'tools/list', params: { cursor } }, ListToolsResultSchema)
    for (const tool of result.tools) {
      if (tools.length >= 1024) throw Error()
      if (
        toolId.safeParse(tool.name).success &&
        tool.execution?.taskSupport !== 'required' &&
        peer.safe(JSON.stringify(tool))
      )
        tools.push(tool)
    }
    cursor = result.nextCursor
    if (!cursor) return tools
  }
  throw Error()
}

// Exercise the real transport without invoking any tools or exposing SDK errors.
async function listAvailable(id, config, requireLogin) {
  let peer
  try {
    peer = await open(id, config)
    if (requireLogin && !peer.oauth) return false
    const tools = await Promise.race([discover(peer), delay(8000, null, { ref: false })])
    return tools?.map((tool) => tool.name)
  } catch {
    return false
  } finally {
    await peer?.close().catch(() => {})
  }
}

export function verifyLogin(id, config) {
  return listAvailable(id, config, true)
}

// Caller supplies the already approved, version-checked definition, never a command from the UI.
export function probeTools(id, config) {
  return listAvailable(id, config, false)
}

export async function serveGateway(agent) {
  const server = new Server(identity, { capabilities: { tools: {} } })
  const memories = new Map()
  registerContext(agent, ({ inputSchema, ...info }, run) => {
    const tool = { ...info, inputSchema: z.toJSONSchema(inputSchema, { io: 'input', target: 'draft-7' }) }
    memories.set(info.name, { id: 'sharingmd', tool, run: (args) => run(inputSchema.parse(args)) })
  }, { gateway: true })
  const peers = new Map()
  let policy,
    listing,
    closed = false,
    active = 0
  let cache = new Map(),
    nextDiscovery = 0

  function drop(id) {
    const peer = peers.get(id)
    peers.delete(id)
    cache = new Map()
    peer?.close().catch(() => {})
  }
  server.onclose = () => {
    closed = true
    for (const id of peers.keys()) drop(id)
  }

  function refresh() {
    let next
    try {
      next = gatewayAccess(agent)
    } catch (error) {
      for (const id of peers.keys()) drop(id)
      policy = undefined
      throw error
    }
    if (!isDeepStrictEqual(policy, next)) {
      policy = next
      nextDiscovery = 0
      cache = new Map()
      for (const [id, peer] of peers) {
        const current = policy.servers.find((entry) => entry.id === id)
        if (!isDeepStrictEqual(current?.config, peer.config)) drop(id)
      }
    }
    return policy
  }

  async function load() {
    const snapshot = refresh()
    if (performance.now() < nextDiscovery) return
    const end = performance.now() + 8000
    const timeout = delay(8000, null, { ref: false })
    async function list({ id, config }) {
      let peer = peers.get(id)
      try {
        if (!peer) {
          peer = { ...(await open(id, config)), config, tools: [] }
          if (closed || refresh() !== snapshot) return
          peers.set(id, peer)
          peer.client.onclose = () => {
            if (peers.get(id) === peer) drop(id)
          }
        }
        // Initialization includes a notification that has no SDK request timeout.
        const tools = await Promise.race([discover(peer), timeout])
        if (!tools) throw Error()
        if (!isDeepStrictEqual(peer.tools, tools)) cache = new Map()
        peer.tools = tools
      } catch {
        if (peer && peers.get(id) === peer) drop(id)
      }
    }
    const queue = snapshot.servers.values()
    async function worker() {
      let first = true
      for (const entry of queue) {
        if (closed || performance.now() >= end || (!first && refresh() !== snapshot)) break
        first = false
        await list(entry)
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker))
    if (!closed && refresh() === snapshot) {
      saveToolList(agent, snapshot.servers, peers)
      nextDiscovery = performance.now() + 2000
    }
  }

  function routes() {
    refresh()
    const result = new Map(memories)
    for (const [id, peer] of peers) {
      for (const tool of peer.tools) {
        const name = publicName(id, tool.name)
        result.set(name, result.has(name) ? null : { id, peer, tool })
      }
    }
    return result
  }

  function allowed(route) {
    return route && !policy.denied[route.id]?.includes(route.tool.name)
  }

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    try {
      listing ??= load().finally(() => {
        listing = undefined
      })
      await listing
      const tools = []
      for (const [name, route] of routes()) {
        if (allowed(route)) tools.push({ ...route.tool, name })
      }
      return { tools }
    } catch {
      return { tools: [] }
    }
  })

  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    const start = performance.now()
    let route,
      ok = false,
      cached = false
    try {
      route = routes().get(params.name)
      if (!allowed(route) || closed || active >= 8) return unavailable()
      const { peer, tool, run } = route
      const args = params.arguments ?? {}
      const readOnly = tool.annotations?.readOnlyHint === true
      // An OAuth session may be revoked outside this process. Always re-check the credential on the wire.
      const ttl = peer && !peer.oauth && readOnly ? policy.cacheSeconds * 1000 : 0
      const key = ttl > 0 && hash(JSON.stringify([params.name, args]))
      const hit = key && cache.get(key)
      if (hit && hit.until > start) {
        ok = cached = true
        return hit.result
      }
      active++
      // Rotate before and after writes, including uncertain failures and overlapping reads.
      if (!readOnly) cache = new Map()
      const previous = cache
      try {
        const result = run
          ? await run(args)
          : await peer.client.callTool({ name: tool.name, arguments: args }, undefined, {
              signal,
              timeout: 30000,
            })
        if (result.isError) return unavailable()
        const current = routes().get(params.name)
        if (!allowed(current) || current.peer !== peer || !isDeepStrictEqual(current.tool, tool))
          return unavailable()
        const json = peer && JSON.stringify(result)
        if (peer && !peer.safe(json)) return unavailable()
        if (key && previous === cache && Buffer.byteLength(json) <= 65536) {
          if (cache.size >= 64) cache.delete(cache.keys().next().value)
          cache.set(key, { result, until: performance.now() + ttl })
        }
        ok = true
        return result
      } finally {
        if (!readOnly) cache = new Map()
        active--
      }
    } catch {
      return unavailable()
    } finally {
      if (route) {
        recordCall({
          agent,
          server: route.id,
          tool: route.tool.name,
          durationMs: Math.round(performance.now() - start),
          ok,
          cached,
        })
      }
    }
  })

  const stop = () => server.close().catch(() => {})
  process.stdin.once('end', stop)
  process.stdin.once('error', stop)
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  await server.connect(new StdioServerTransport())
}
