import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { getItem, home, idSchema, json, read, serverInput, write } from './store.js'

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
const defaults = () => ({
  gateway: false,
  disabledSkills: [],
  disabledServers: [],
  denied: {},
  cacheSeconds: 0,
})

export function access() {
  const raw = read(path)
  if (raw === null) return { claude: defaults(), codex: defaults() }
  try {
    const saved = profiles.parse(JSON.parse(raw))
    return { claude: saved.claude ?? defaults(), codex: saved.codex ?? defaults() }
  } catch {
    throw Error('Preferências de acesso inválidas. Revise access.json antes de conectar os agentes.')
  }
}

// Called under the same cross-process lock as apply. A stale browser must not undo a revocation.
export function saveAccess({ key, settings: next, previous }) {
  agentId.parse(key)
  const current = access()
  if (!isDeepStrictEqual(current[key], previous))
    throw Error('As permissões mudaram em outra janela. Atualize o painel antes de salvar.')
  const validated = settings.safeParse(next)
  if (!validated.success) throw Error('Confira os nomes das ferramentas e as opções de acesso.')
  current[key] = validated.data
  write(path, json(current))
  return current[key]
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
  return { servers, denied: policy.denied, cacheSeconds: policy.cacheSeconds }
}
