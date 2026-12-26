import { z } from 'zod'
import { gatewayAccess } from './access.js'
import { gatewayGuide, guide, state } from './agents.js'
import { registerContext } from './mcp.js'
import { definitionSize, toolList, toolSizes } from './tool-list.js'

const own = new Map()
function ownTools(key, gateway, denied = []) {
  if (!own.has(gateway)) {
    const sizes = new Map()
    registerContext(key, ({ name, description, inputSchema }) => {
      const schema = z.toJSONSchema(inputSchema, { io: 'input', target: 'draft-7' })
      sizes.set(name, definitionSize({ name, description, inputSchema: schema }))
    }, { gateway })
    own.set(gateway, sizes)
  }
  let total = 0
  for (const [name, size] of own.get(gateway)) if (!denied.includes(name)) total += size
  return total
}

// Characters that SharingMD adds to each session of an agent before any work starts. The
// dashboard estimates tokens from them. Server tools come from the gateway's last listing,
// so this starts nothing. A server without a listing, or used directly, has no size. One that
// did not answer the last time an agent connected is false.
export function contextCost(key, skills) {
  const applied = state(key)
  if (!applied) return null
  const instructions = applied.gatewaySkills ? gatewayGuide.length : guide.length
  const cost = { instructions, sharingmd: 0, skills: {}, servers: {} }
  for (const id of Object.keys(applied.skills ?? {})) {
    const skill = skills.find((item) => item.id === id)
    if (skill) cost.skills[id] = id.length + 1 + skill.description.length
  }
  if (!applied.gatewayServers) return { ...cost, direct: true, sharingmd: ownTools(key, false) }
  let access
  try {
    access = gatewayAccess(key)
  } catch {
    return cost
  }
  cost.sharingmd = ownTools(key, true, access.denied.sharingmd)
  cost.centralSkills = skills
    .filter(({ id, version }) => applied.gatewaySkills?.[id] === version && !access.disabledSkills.includes(id))
    .map(({ id }) => id)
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
