import { z } from 'zod'
import { idSchema } from '../src/items.js'
import { allowedConnector, connectorCall, connectorTools, sealCredential } from './connectors.js'

const ref = { id: idSchema, version: z.uuid() }
export const connections = [
  z.strictObject({ action: z.literal('connect'), ...ref, token: z.string().trim().max(8192).optional() }),
  z.strictObject({ action: z.literal('disconnect'), ...ref }),
]

export function setupConnections(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS connectors (
    kind TEXT NOT NULL DEFAULT 'mcps' CHECK(kind='mcps'),
    id TEXT PRIMARY KEY, version TEXT NOT NULL, sealed TEXT,
    FOREIGN KEY(kind,id) REFERENCES items(kind,id) ON DELETE CASCADE
  );
  CREATE TRIGGER IF NOT EXISTS disconnect_changed AFTER UPDATE OF version ON items
    WHEN OLD.kind='mcps' AND OLD.version<>NEW.version
    BEGIN
      DELETE FROM connectors WHERE id=OLD.id;
      DELETE FROM shares WHERE kind='mcps' AND id=OLD.id;
    END`)
}

export function connectionsForOwner({ sql, env }) {
  const result = []
  for (const row of sql.exec(`SELECT i.id, i.version, i.content, c.version AS approved
    FROM items i LEFT JOIN connectors c ON i.id=c.id AND i.version=c.version WHERE i.kind='mcps' ORDER BY i.id`)) {
    const { config } = JSON.parse(row.content)
    const available = !!allowedConnector(env, config)
    if (!available && !row.approved) continue
    result.push({
      kind: 'mcps',
      id: row.id,
      version: row.version,
      title: row.id,
      url: config.url,
      available,
      connected: !!row.approved,
      requiresToken: !!config.tokenEnv,
      vault: !!env.MCP_VAULT_KEY,
    })
  }
  return result
}

export async function connectHosted(library, input) {
  const { sql, env, ctx } = library
  const { id, version, token } = input
  const stale = () =>
    Response.json(
      { error: 'A configuração mudou. Atualize a biblioteca antes de continuar.' },
      { status: 409 },
    )
  const select = () =>
    [...sql.exec("SELECT content FROM items WHERE kind='mcps' AND id=? AND version=?", id, version)][0]
  const row = select()
  if (!row) return stale()
  if (input.action === 'disconnect') {
    ctx.storage.transactionSync(() => {
      sql.exec("DELETE FROM shares WHERE kind='mcps' AND id=?", id)
      sql.exec('DELETE FROM connectors WHERE id=?', id)
    })
    return library.snapshot()
  }
  const { config } = JSON.parse(row.content)
  if (!allowedConnector(env, config) || (config.tokenEnv && !token))
    return Response.json(
      { error: 'Confira o endereço permitido e a credencial do servidor.' },
      { status: 400 },
    )
  let sealed = null
  if (token) {
    try {
      sealed = await sealCredential(env, ctx.id.toString(), id, version, token)
    } catch {
      return Response.json(
        { error: 'Não foi possível proteger o token. Confira a configuração do serviço.' },
        { status: 400 },
      )
    }
  }
  // Approval cannot resurrect a removed server or replace credentials held by another tab.
  if (!select() || [...sql.exec('SELECT id FROM connectors WHERE id=?', id)].length) return stale()
  sql.exec('INSERT INTO connectors(id,version,sealed) VALUES(?,?,?)', id, version, sealed)
  return library.snapshot()
}

export function findConnector({ sql, env }, id, version) {
  const [row] = sql.exec(
    `SELECT c.version, c.sealed, i.content FROM connectors c
    JOIN items i ON i.kind=c.kind AND i.id=c.id AND i.version=c.version WHERE c.id=?`,
    id,
  )
  if (!row || (version && version !== row.version)) return
  const { config } = JSON.parse(row.content)
  if (allowedConnector(env, config)) return { id, version: row.version, sealed: row.sealed, config }
}

// Each grant authorizes explicitly selected service accounts, not every connector in the tenant.
export function hosted(library, grant) {
  if (grant.role !== 'editor') return []
  const { sql } = library
  return [...sql.exec("SELECT id FROM shares WHERE grantId=? AND kind='mcps' ORDER BY id", grant.id)]
    .map((row) => findConnector(library, row.id))
    .filter(Boolean)
}

export async function listHosted(library, grant, entries) {
  const result = await Promise.allSettled(
    entries.map((entry) => connectorTools(library.env, library.ctx.id.toString(), entry, grant.role)),
  )
  return result.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
}

export async function callHosted(library, grant, entry, name, args) {
  try {
    return await connectorCall(library.env, library.ctx.id.toString(), entry, grant.role, name, args)
  } catch {
    return { isError: true, content: [{ type: 'text', text: 'Ferramenta externa indisponível.' }] }
  }
}
