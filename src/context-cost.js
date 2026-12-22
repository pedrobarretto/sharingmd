import { z } from 'zod'
import { gatewayAccess } from './access.js'
import { guide, state } from './agents.js'
import { registerContext } from './mcp.js'
import { definitionSize, toolList, toolSizes } from './tool-list.js'

const own = new Map()
function ownTools(key) {
  if (!own.has(key)) {
    let total = 0
    registerContext(key, ({ name, description, inputSchema }) => {
      const schema = z.toJSONSchema(inputSchema, { io: 'input', target: 'draft-7' })
      total += definitionSize({ name, description, inputSchema: schema })
    })
    own.set(key, total)
  }
  return own.get(key)
}

// Characters that SharingMD adds to each session of an agent before any work starts. The
// dashboard estimates tokens from them. Server tools come from the gateway's last listing,
// so this starts nothing. A server without a listing, or used directly, has no size. One that
// did not answer the last time an agent connected is false.
export function contextCost(key, skills) {
  const applied = state(key)
  if (!applied) return null
  const cost = { instructions: guide.length, sharingmd: ownTools(key), skills: {}, servers: {} }
  for (const id of Object.keys(applied.skills ?? {})) {
    const skill = skills.find((item) => item.id === id)
    if (skill) cost.skills[id] = id.length + 1 + skill.description.length
  }
  if (!applied.gatewayServers) return { ...cost, direct: true }
  let access
  try {
    access = gatewayAccess(key)
  } catch {
    return cost
  }
  const [names, sizes] = [toolList(key), toolSizes(key)]
  for (const { id } of access.servers) {
    if (!sizes[id]) {
      cost.servers[id] = names[id] === null ? false : null
      continue
    }
    const entry = { tools: 0, size: 0, blocked: 0, saved: 0 }
    for (const [name, size] of Object.entries(sizes[id])) {
      const denied = access.denied[id]?.includes(name)
      entry[denied ? 'blocked' : 'tools']++
      entry[denied ? 'saved' : 'size'] += size
    }
    cost.servers[id] = entry
  }
  return cost
}
