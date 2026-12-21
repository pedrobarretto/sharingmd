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
    // Characters of each definition. Snapshots from earlier versions do not have them.
    sizes: z.record(toolId, z.number().int().nonnegative()).optional(),
  }),
)
const fingerprint = (config) => hash(JSON.stringify(config))
// The part of a definition that agents put in the model's context.
export const definitionSize = ({ name, description = '', inputSchema }, server = '') =>
  [server, name, description, JSON.stringify(inputSchema)].join(' ').trim().length

// Snapshot only the original names, including blocked tools. The panel never starts servers.
export function saveToolList(agent, servers, peers) {
  try {
    const list = {}
    for (const { id, config } of servers) {
      const tools = peers.get(id)?.tools
      list[id] = {
        fingerprint: fingerprint(config),
        names: tools ? [...new Set(tools.map((t) => t.name))].sort() : null,
        ...(tools && { sizes: Object.fromEntries(tools.map((t) => [t.name, definitionSize(t, id)])) }),
      }
    }
    const file = path(agent)
    const raw = JSON.stringify(list)
    if (raw !== read(file)) write(file, raw)
  } catch {
    // A missing hint in the UI must not interrupt MCP discovery.
  }
}

function snapshot(agent, field) {
  const result = {}
  try {
    const list = schema.parse(JSON.parse(read(path(agent)) ?? '{}'))
    for (const { id, config } of gatewayAccess(agent).servers) {
      if (list[id]?.fingerprint === fingerprint(config)) result[id] = list[id][field]
    }
  } catch {
    // No authorized gateway or no usable discovery snapshot.
  }
  return result
}
export const toolList = (agent) => snapshot(agent, 'names')
export const toolSizes = (agent) => snapshot(agent, 'sizes')
