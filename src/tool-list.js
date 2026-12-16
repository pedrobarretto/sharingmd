import { join } from 'node:path'
import { z } from 'zod'
import { agentId, gatewayAccess, toolId } from './access.js'
import { hash, home, idSchema, read, write } from './store.js'

const path = (agent) => join(home, 'tools-' + agentId.parse(agent) + '.json')
const schema = z.record(
  idSchema,
  z.object({
    fingerprint: z.string(),
    names: z.array(toolId).max(1024).nullable(),
  }),
)
const fingerprint = (config) => hash(JSON.stringify(config))

// Snapshot only the original names, including blocked tools. The panel never starts servers.
export function saveToolList(agent, servers, peers) {
  try {
    const list = {}
    for (const { id, config } of servers) {
      const tools = peers.get(id)?.tools
      list[id] = {
        fingerprint: fingerprint(config),
        names: tools ? [...new Set(tools.map((t) => t.name))].sort() : null,
      }
    }
    const file = path(agent)
    const raw = JSON.stringify(list)
    if (raw !== read(file)) write(file, raw)
  } catch {
    // A missing hint in the UI must not interrupt MCP discovery.
  }
}

export function toolList(agent) {
  const result = {}
  try {
    const list = schema.parse(JSON.parse(read(path(agent)) ?? '{}'))
    for (const { id, config } of gatewayAccess(agent).servers) {
      if (list[id]?.fingerprint === fingerprint(config)) result[id] = list[id].names
    }
  } catch {
    // No authorized gateway or no usable discovery snapshot.
  }
  return result
}
