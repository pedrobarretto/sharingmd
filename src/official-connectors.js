import connectors from './official-connectors.json' with { type: 'json' }
import { save } from './store.js'

export { connectors }

export function addConnector(id, preview = false) {
  const selected = connectors.find((entry) => entry.id === id)
  if (!selected) throw Error('Conector desconhecido.')
  const { url, tokenEnv } = selected
  const data = { type: 'http', url, ...(tokenEnv && { tokenEnv }) }
  return preview ? data : save({ kind: 'mcps', id, data })
}
