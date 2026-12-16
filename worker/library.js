import { ContextIndex } from '../src/context.js'
import { connections, setupConnections, connectHosted } from './hosted.js'
import { cloudOperations, manage, serveCloud, setupCloud } from './cloud.js'
import { z } from 'zod'
import { folders, parseItem, validateId } from '../src/items.js'

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
const error = (status, message) => Response.json({ error: message }, { status, headers })
const key = { kind: z.enum(folders), id: z.string() }
const operation = z.discriminatedUnion('action', [
  ...cloudOperations,
  ...connections,
  z.strictObject({ action: z.literal('pin'), id: z.string(), version: z.uuid(), pinned: z.boolean() }),
  z.strictObject({ action: z.literal('state') }),
  z.strictObject({ action: z.literal('save'), ...key, data: z.unknown(), version: z.uuid().optional() }),
  z.strictObject({ action: z.literal('remove'), ...key, version: z.uuid() }),
])

// Only the Worker can reach a library. The object name comes from the verified Clerk subject.
export class Library {
  constructor(ctx, env) {
    this.indexes = { memories: new ContextIndex(), skills: new ContextIndex() }
    this.env = env
    this.ctx = ctx
    this.sql = ctx.storage.sql
    this.sql.exec(`CREATE TABLE IF NOT EXISTS items(
      kind TEXT NOT NULL, id TEXT NOT NULL, version TEXT NOT NULL,
      modified INTEGER NOT NULL, content TEXT NOT NULL, PRIMARY KEY(kind, id)
    )`)
    setupCloud(this.sql)
    setupConnections(this.sql)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS pins(
      kind TEXT NOT NULL DEFAULT 'memories' CHECK(kind='memories'), id TEXT PRIMARY KEY,
      FOREIGN KEY(kind,id) REFERENCES items(kind,id) ON DELETE CASCADE
    )`)
  }

  async fetch(request) {
    if (new URL(request.url).pathname === '/mcp') return serveCloud(this, request)
    let input
    try {
      input = operation.parse(await request.json())
    } catch {
      return error(400, 'Operação inválida. Recarregue o portal.')
    }
    if (input.action === 'pin') {
      const [row] = this.sql.exec("SELECT version FROM items WHERE kind='memories' AND id=?", input.id)
      if (row?.version !== input.version) return error(409, 'A memória mudou. Atualize a biblioteca.')
      if (input.pinned) this.sql.exec('INSERT OR IGNORE INTO pins(id) VALUES (?)', input.id)
      else this.sql.exec('DELETE FROM pins WHERE id=?', input.id)
      return this.snapshot()
    }
    if (['connect', 'disconnect'].includes(input.action)) return connectHosted(this, input)
    if (input.action === 'state') return this.snapshot()
    if (!['save', 'remove'].includes(input.action)) return manage(this, input)
    const result = this.mutate(input)
    return result instanceof Response ? result : this.snapshot()
  }

  mutate({ action, kind, id, data, version }) {
    // Synchronous SQL keeps the version check and mutation in one event without interleaving.
    let content
    try {
      if (action === 'remove') validateId(kind, id)
      else content = JSON.stringify(parseItem(kind, id, data))
    } catch {
      if (kind === 'skills')
        return error(
          400,
          'Confira o identificador e o cabeçalho YAML. Use name igual ao identificador e preencha description.',
        )
      if (kind === 'mcps')
        return error(
          400,
          'Confira o identificador, o comando e os nomes das variáveis. A URL deve usar HTTP(S) sem parâmetros ou credenciais.',
        )
      return error(400, 'Confira o identificador, o título e o texto da memória (até 200 mil caracteres).')
    }
    const [existing] = this.sql.exec('SELECT version FROM items WHERE kind=? AND id=?', kind, id)
    if (existing?.version !== version)
      return error(409, 'O item já existe ou mudou em outra sessão. Reabra antes de editar.')
    if (action === 'remove') {
      this.sql.exec('DELETE FROM items WHERE kind=? AND id=?', kind, id)
    } else {
      const [usage] = this.sql.exec(
        'SELECT count(*) AS total, coalesce(sum(length(CAST(content AS BLOB))), 0) AS bytes FROM items WHERE NOT (kind=? AND id=?)',
        kind,
        id,
      )
      if (usage.total >= 500 || usage.bytes + new TextEncoder().encode(content).length > 5 * 1024 * 1024)
        return error(
          413,
          'A biblioteca online comporta até 500 itens e 5 MB. Exporte e remova itens para liberar espaço.',
        )
      const next = crypto.randomUUID()
      this.sql.exec(
        `INSERT INTO items (kind,id,version,modified,content) VALUES (?,?,?,?,?)
         ON CONFLICT(kind,id) DO UPDATE SET version=excluded.version,modified=excluded.modified,content=excluded.content`,
        kind,
        id,
        next,
        Date.now(),
        content,
      )
      return next
    }
  }

  snapshot() {
    const library = Object.fromEntries(folders.map((name) => [name, []]))
    for (const row of this.sql.exec(
      'SELECT i.*, p.id AS pinned FROM items i LEFT JOIN pins p ON i.kind=p.kind AND i.id=p.id ORDER BY p.id IS NOT NULL DESC,i.modified DESC',
    )) {
      library[row.kind].push({
        id: row.id,
        ...(row.pinned && { pinned: true }),
        modified: row.modified,
        version: row.version,
        ...JSON.parse(row.content),
      })
    }
    return Response.json(library, { headers })
  }
}
