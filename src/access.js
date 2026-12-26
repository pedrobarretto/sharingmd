import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { getItem, home, idSchema, json, read, serverInput, stat, write } from './store.js'

const path = join(home, 'access.json')
export const agentId = z.enum(['claude', 'codex'])
export const toolId = z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/)
const settings = z.strictObject({
  gateway: z.boolean(),
  disabledSkills: z.array(idSchema),
  disabledServers: z.array(idSchema.refine((id) => id !== 'sharingmd')),
  denied: z.record(idSchema, z.array(toolId)),
  cacheSeconds: z.union([z.literal(0), z.literal(60), z.literal(300)]),
})
const profiles = z.strictObject({ claude: settings.optional(), codex: settings.optional() })
const defaults = (key) => ({
  // A missing policy on an existing installation must never activate a gateway.
  gateway: !stat(join(home, key + '.json')),
  disabledSkills: [],
  disabledServers: [],
  denied: {},
  cacheSeconds: 0,
})

function parseProfiles(raw) {
  if (raw === null) return {}
  try {
    return profiles.parse(JSON.parse(raw))
  } catch {
    throw Error('Preferências de acesso inválidas. Revise access.json antes de conectar os agentes.')
  }
}

export function access() {
  const saved = parseProfiles(read(path))
  return { claude: saved.claude ?? defaults('claude'), codex: saved.codex ?? defaults('codex') }
}

// Include the first gateway preference in the same backup/rollback as the agent files.
export function accessChange(key, settings) {
  const before = read(path)
  const saved = parseProfiles(before)
  if (isDeepStrictEqual(saved[key], settings)) return
  return { file: path, before, after: json({ ...saved, [key]: settings }) }
}

// Called under the same cross-process lock as apply. A stale browser must not undo a revocation.
export function saveAccess({ key, settings: next, previous }) {
  agentId.parse(key)
  const current = access()
  if (!isDeepStrictEqual(current[key], previous))
    throw Error('As permissões mudaram em outra janela. Atualize o painel antes de salvar.')
  const validated = settings.safeParse(next)
  if (!validated.success) throw Error('Confira os nomes das ferramentas e as opções de acesso.')
  const change = accessChange(key, validated.data)
  if (change) write(path, change.after)
  return validated.data
}

// Only the device-local manifest grants execution. A Git pull, edit or server replacement
// can remove access but cannot authorize a different command, URL or environment.
export function gatewayAccess(agent) {
  agentId.parse(agent)
  const policy = access()[agent]
  const approved = JSON.parse(read(join(home, agent + '.json')) ?? 'null')?.gatewayServers
  if (!policy.gateway || !approved || typeof approved !== 'object' || Array.isArray(approved))
    throw Error('Gateway não autorizado. Revise e aplique as configurações em Agentes.')
  const servers = []
  for (const [id, snapshot] of Object.entries(approved)) {
    if (policy.disabledServers.includes(id)) continue
    try {
      const current = getItem('mcps', id)
      if (current && isDeepStrictEqual(serverInput.parse(snapshot), current.config))
        servers.push({ id, config: current.config })
    } catch {
      // Invalid or temporarily unavailable definitions fail closed independently.
    }
  }
  return { servers, disabledSkills: policy.disabledSkills, denied: policy.denied, cacheSeconds: policy.cacheSeconds }
}
