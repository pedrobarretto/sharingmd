import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

export const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
export function version(value) {
  if (!versionPattern.test(value)) throw Error('Versão de release inválida')
  return value
}
export function compare(a, b) {
  const x = a.split('.').map(Number),
    y = b.split('.').map(Number)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
export function manifest(folder = 'releases') {
  const entries = new Map()
  for (const line of readFileSync(join(folder, 'SHA256SUMS'), 'utf8').trim().split('\n')) {
    const match =
      /^([a-f0-9]{64})  (SharingMD-\d+\.\d+\.\d+\.dmg|SharingMD-Linux-\d+\.\d+\.\d+\.tar\.gz|sharingmd-\d+\.\d+\.\d+\.tgz)$/.exec(
        line,
      )
    if (!match || entries.has(match[2])) throw Error('Manifesto de downloads inválido ou duplicado')
    entries.set(match[2], match[1])
  }
  return entries
}

// Development checkouts can build the site before the next native version is signed.
export function macVersion(published = manifest(), strict = false) {
  const target = version(readFileSync('macos/VERSION', 'utf8').trim())
  if (published.has('SharingMD-' + target + '.dmg')) return target
  if (strict) throw Error('DMG aprovado ausente para ' + target)
  const latest = [...published.keys()]
    .filter((name) => name.endsWith('.dmg'))
    .map((name) => version(name.slice(10, -4)))
    .sort(compare)
    .at(-1)
  if (!latest || compare(latest, target) > 0) throw Error('Versão do Mac incompatível com o manifesto')
  return latest
}

// A source-only archive omits old binaries. Trust the checked-in digest, never one fetched beside the download.
export async function restoreLegacy(name, hash, request = fetch) {
  const response = await request('https://sharingmd.com/downloads/' + encodeURIComponent(name), {
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
  })
  if (!response.ok) throw Error('Download histórico indisponível: ' + name)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (digest(bytes) !== hash) throw Error('Download histórico divergente: ' + name)
  return bytes
}
