import connectors from './official-connectors.json' with { type: 'json' }
import { rmSync } from 'node:fs'
import { location, save, stat } from './store.js'

export { connectors }

export function addConnector(id, preview = false) {
  const selected = connectors.find((entry) => entry.id === id)
  if (!selected) throw Error('Conector desconhecido.')
  const { url, tokenEnv } = selected
  const data = { type: 'http', url, ...(tokenEnv && { tokenEnv }) }
  return preview ? data : save({ kind: 'mcps', id, data })
}

// The dashboard calls this inside its library lock. Never replace a user's own definition.
export function addConnectors(ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > connectors.length || new Set(ids).size !== ids.length)
    throw Error('Conector desconhecido.')
  const entries = ids.map((id) => ({ id, data: addConnector(id, true) }))
  if (entries.some(({ id }) => stat(location('mcps', id)))) throw Error('Já existe um MCP com esse nome.')
  const added = []
  try {
    for (const { id, data } of entries) added.push(save({ kind: 'mcps', id, data }))
    return added
  } catch (error) {
    for (const { id } of added) rmSync(location('mcps', id))
    throw error
  }
}
