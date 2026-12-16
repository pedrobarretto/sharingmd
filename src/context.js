import { skillHeader } from './items.js'
import { memoryLinks } from '../public/memory-graph.js'

const fold = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
const compact = (text) => text.replace(/\s+/gu, ' ').trim()
const hits = (text, terms) => terms.reduce((n, term) => n + Number(text.includes(term)), 0)

// Keep offsets in the original text. Folding can change its length.
function clip(text, start, end) {
  if (start && /[\uDC00-\uDFFF]/.test(text[start])) start++
  if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--
  return text.slice(start, end)
}

function indexItem({ id, body, title, source, description, version }) {
  const skill = source !== undefined
  const text = skill ? source.replace(skillHeader, '') : body
  const label = fold(title ?? description)
  const chunks = []
  // Overlap windows inside a section so a short phrase near a cut stays together.
  // Coalesce tiny adjacent sections to bound the number of cached windows.
  let startOfSection = 0
  function flush(end) {
    const line = compact(text.slice(startOfSection, end))
    startOfSection = end
    if (!line) return
    for (let start = 0; ; start += 160) {
      const excerpt = clip(line, start, start + 240)
      chunks.push({ excerpt, key: fold(excerpt) })
      if (start + 240 >= line.length) break
    }
  }
  for (const heading of text.matchAll(/^ {0,3}#{1,6}[ \t]/gm)) {
    if (heading.index - startOfSection >= 80) flush(heading.index)
  }
  flush(text.length)
  return {
    version,
    label,
    chunks,
    // Preserve all-term substring matching even across windows and in skill metadata.
    full: fold([id, title ?? description, source ?? body].join(' ')),
    links: !skill && body.includes('[[') ? memoryLinks(body) : [],
  }
}

function match(doc, id, terms) {
  if (!terms.every((term) => doc.full.includes(term))) return
  let best = 0
  let excerpt = doc.chunks[0]?.excerpt ?? ''
  for (const chunk of doc.chunks) {
    if (best === terms.length) break
    const count = hits(chunk.key, terms)
    if (count > best) {
      best = count
      excerpt = chunk.excerpt
    }
  }
  const exact = terms.join(' ')
  const bonus = exact && (id === exact || doc.label === exact) ? terms.length * 10 : 0
  return { score: bonus + hits(id, terms) * 4 + hits(doc.label, terms) * 3 + best, excerpt }
}

// One instance per library and kind. Callers supply a fresh, authorized snapshot
// in pin/date order. Never reuse result sets or edges across grants.
export class ContextIndex {
  #docs = new Map()

  search(items, query = '', offset = 0, limit = Infinity) {
    const terms = [...new Set(fold(query).split(/\s+/).filter(Boolean))]
    const docs = new Map()
    const matches = []
    const incoming = new Map()
    const visible = new Set(items.map(({ id }) => id))
    for (const item of items) {
      const { id, version } = item
      const cached = this.#docs.get(id)
      const doc = cached && cached.version === version ? cached : indexItem(item)
      docs.set(id, doc)
      for (const target of doc.links) {
        if (target === id || !visible.has(target)) continue
        if (!incoming.has(target)) incoming.set(target, [])
        const refs = incoming.get(target)
        if (refs.length < 3) refs.push(id)
      }
      const hit = match(doc, id, terms)
      if (hit) matches.push({ item, ...hit })
    }
    this.#docs = docs
    matches.sort((a, b) => b.score - a.score)
    const page = matches.slice(offset, offset + limit).map(({ item, excerpt }) => {
      const { body, source, description, ...meta } = item
      if (source !== undefined) return { ...meta, description: clip(description, 0, 320), excerpt }
      const links = []
      for (const id of docs.get(item.id).links) {
        if (id !== item.id && docs.has(id)) links.push(id)
        if (links.length === 3) break
      }
      const backlinks = incoming.get(item.id)
      return { ...meta, excerpt, ...(links.length && { links }), ...(backlinks && { backlinks }) }
    })
    return { total: matches.length, items: page }
  }
}
