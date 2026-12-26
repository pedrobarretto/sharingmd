// Only known local marks can become image URLs. No library names go to an icon service.
const registry = await fetch(new URL('./providers/registry.json', import.meta.url))
  .then((response) => response.ok ? response.json() : Promise.reject())
  .catch(() => ({ names: [], skills: {}, hosts: {}, packages: {} }))
const brands = new Set(registry.names)

function skill(name) {
  const key = name.toLowerCase()
  if (Object.hasOwn(registry.skills, key)) return registry.skills[key]
  for (const word of key.split(/[^a-z0-9]+/)) {
    if (Object.hasOwn(registry.skills, word)) return registry.skills[word]
    if (brands.has(word)) return word
  }
}

function provider({ url, command, args = [] } = {}) {
  if (url) {
    try {
      const endpoint = new URL(url)
      if (endpoint.protocol === 'https:' && !endpoint.username && !endpoint.password && !endpoint.port)
        return registry.hosts[endpoint.hostname]
    } catch {
      return
    }
  }
  if (!['npx', 'bunx'].includes(command)) return
  const first = args.find((arg) => arg !== '-y' && arg !== '--yes')
  if (!first) return
  const name = first.replace(/(.+)@[a-zA-Z0-9._~-]+$/, '$1')
  if (Object.hasOwn(registry.packages, name)) return registry.packages[name]
}

function mark(id, name) {
  if (brands.has(id)) return `<span class="tile provider"><img src="/providers/${id}.png" alt=""></span>`
  const initials = (name.match(/[\p{L}\p{N}]+/gu) || []).slice(0, 2).map((word) => [...word][0]).join('').toUpperCase() || '?'
  const tone = [...initials].reduce((n, letter) => n + letter.codePointAt(0), 0) % 6
  return `<span aria-hidden="true" class="tile initials tone-${tone}">${initials}</span>`
}

export const skillMark = (id) => mark(skill(id), id)
export const serverMark = ({ config, id }) => mark(provider(config), id)
export const logo = (key) => key === 'claude' || key === 'codex'
  ? `<img class="logo ${key}" alt="" src="/providers/${key}.png">`
  : mark(undefined, key)
