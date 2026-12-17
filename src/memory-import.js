import { closeSync, constants, fstatSync, openSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { parse } from 'yaml'
import { z } from 'zod'
import { agents } from './agents.js'
import { hash, list, save, stat } from './store.js'
import { memoryInput, skillHeader } from './items.js'

const limit = 5000
const maxBytes = 32 * 1024 * 1024
const normalize = (text) => text.replace(/\r\n?/g, '\n').trim()
const fingerprint = (body) => hash(normalize(body))
const secret =
  /-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_|sk-)[\w-]{16,}|\bBearer\s+[\w.~-]{16,}|(?:password|secret|token|api[_-]?key)\s*[:=]\s*["']?[\w./+-]{6,}/i

// Read only known memory locations. Neither the UI nor Markdown links supply paths.
export async function discoverMemories() {
  const notes = []
  const keys = new Set()
  const existing = list('memories')
  const bodies = new Set(existing.map(({ body }) => fingerprint(body)))
  const ids = new Set(existing.map(({ id }) => id))
  let skipped = 0
  let bytes = 0
  let truncated = false
  function attempt(fn) {
    try {
      return fn()
    } catch {
      skipped++
    }
  }
  function entries(dir) {
    const info = stat(dir)
    if (!info) return []
    if (!info.isDirectory()) throw Error('Pasta inválida.')
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith('.'))
      .sort((a, b) => a.name.localeCompare(b.name))
  }
  function markdown(file) {
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const info = fstatSync(fd)
      if (!info.isFile() || info.size > 4 * 1024 * 1024) throw Error()
      bytes += info.size
      if (bytes > maxBytes) {
        truncated = true
        return ''
      }
      return normalize(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(fd)))
    } finally {
      closeSync(fd)
    }
  }
  function add(agent, project, source, text) {
    if (notes.length >= limit) {
      truncated = true
      return
    }
    // A Claude index may also contain hand-written notes. Keep those, without importing links alone.
    if (
      agent === 'Claude Code' &&
      source === 'MEMORY.md' &&
      text.split('\n').every((line) => /^\s*(?:$|#|(?:[-*+]\s*)?\[[^\]]+\]\([^)]+\.md\))/.test(line))
    )
      return
    if (!text || text.includes('\0') || secret.test(text)) {
      skipped++
      return
    }
    const header = skillHeader.exec(text)
    const meta = header && parse(header[1], { maxAliasCount: 0 })
    let body = normalize(text.slice(header?.[0].length || 0))
    const heading = /^# ([^\n]+)\n/.exec(body)
    if (heading && !meta?.name) body = normalize(body.slice(heading[0].length))
    const name = typeof meta?.name === 'string' ? meta.name : heading?.[1] || source.replace(/\.md$/i, '')
    const prefix = homedir().replace(/[^a-zA-Z0-9]/g, '-') + '-'
    const label = project.startsWith(prefix) ? project.slice(prefix.length) : project
    const title = (name === 'Task Group: ' + project ? project : [label.slice(-80), name].join(' · '))
      .replace(/\s+/g, ' ')
      .slice(0, 160)
      .trim()
    const result = memoryInput.safeParse({ title, body })
    if (!result.success) {
      skipped++
      return
    }
    const digest = fingerprint(body)
    const key = hash(JSON.stringify([agent, project, source, title, hash(text)]))
    if (keys.has(key)) return
    keys.add(key)
    const slug = title
      .normalize('NFD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 44)
      .replace(/^-|-$/g, '')
    const id = (slug || 'nota') + '-' + key.slice(0, 12)
    const duplicate = ids.has(id) || bodies.has(digest)
    notes.push({ key, id, agent, project, source, title, body, duplicate })
    bodies.add(digest)
    ids.add(id)
  }
  const claude = dirname(agents.claude.instructions)
  const projects = join(claude, 'projects')
  attempt(() => {
    if (!stat(claude)?.isDirectory()) return
    for (const project of entries(projects)) {
      if (truncated) break
      if (!project.isDirectory()) continue
      const dir = join(projects, project.name, 'memory')
      attempt(() => {
        for (const file of entries(dir)) {
          if (truncated) break
          if (file.isFile() && /\.md$/i.test(file.name))
            attempt(() => add('Claude Code', project.name, file.name, markdown(join(dir, file.name))))
        }
      })
    }
  })

  const codex = dirname(agents.codex.instructions)
  const dir = join(codex, 'memories')
  let databaseFallback = false
  if (!truncated)
    attempt(() => {
      if (!stat(codex)?.isDirectory()) return
      const files = entries(dir)
      const consolidated = files.some((f) => f.isFile() && f.name === 'MEMORY.md')
      databaseFallback = !consolidated && !files.some((f) => f.name === 'raw_memories.md')
      for (const file of files) {
        if (truncated) break
        if (
          !file.isFile() ||
          !/\.md$/i.test(file.name) ||
          /^(memory_summary|raw_memories)\.md$/i.test(file.name)
        )
          continue
        attempt(() => {
          const text = markdown(join(dir, file.name))
          for (const part of text.split(/(?=^# Task Group: )/m)) {
            if (truncated) break
            const project = /^# Task Group: (.+)/.exec(part)?.[1] || 'Codex'
            add('Codex', project, file.name, part)
          }
        })
      }
      // Prefer consolidated notes to raw intermediate copies of the same sessions.
      if (!consolidated && !truncated && stat(join(dir, 'raw_memories.md'))?.isFile()) {
        const text = markdown(join(dir, 'raw_memories.md'))
        for (const part of text.split(/(?=^## Thread )/m)) {
          if (truncated) break
          if (part.startsWith('## Thread '))
            add('Codex', /^cwd: (.+)$/m.exec(part)?.[1] || 'Codex', 'raw_memories.md', part)
        }
      }
    })
  const dbFile = join(codex, 'memories_1.sqlite')
  if (databaseFallback && !truncated && attempt(() => stat(dbFile)?.isFile())) {
    try {
      const { DatabaseSync } = await import('node:sqlite')
      const db = new DatabaseSync(dbFile, { readOnly: true })
      try {
        const rows = db.prepare(
          'SELECT thread_id, raw_memory FROM stage1_outputs WHERE length(raw_memory) BETWEEN 1 AND 200000 ORDER BY thread_id',
        )
        for (const row of rows.iterate()) {
          bytes += Buffer.byteLength(row.raw_memory)
          if (bytes > maxBytes || truncated) {
            truncated = true
            break
          }
          add(
            'Codex',
            /^cwd: (.+)$/m.exec(row.raw_memory)?.[1] || 'Codex',
            row.thread_id,
            normalize(row.raw_memory),
          )
        }
      } finally {
        db.close()
      }
    } catch {
      skipped++
    }
  }
  return { notes, skipped, truncated }
}

// Called under the same library lock as save(). Never trust a preview's text or destination.
export async function importMemories(keys) {
  const selected = new Set(
    z
      .array(z.string().regex(/^[a-f0-9]{64}$/))
      .min(1)
      .max(limit)
      .parse(keys),
  )
  const { notes } = await discoverMemories()
  const batch = notes.filter((note) => selected.has(note.key) && !note.duplicate)
  if (batch.length !== selected.size) throw Error('A seleção mudou ou já foi importada. Atualize a prévia.')
  const imported = []
  for (const { id, title, body } of batch) {
    try {
      save({ kind: 'memories', id, data: { title, body } })
      imported.push(id)
    } catch {
      throw Error(
        'Não foi possível concluir. Memórias já copiadas: ' + imported.length + '. Atualize a prévia.',
      )
    }
  }
  return { imported }
}
