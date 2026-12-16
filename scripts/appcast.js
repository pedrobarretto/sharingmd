import { createPublicKey, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { version } from './downloads.js'

export function appPublicKey() {
  const plist = readFileSync('macos/Info.plist', 'utf8')
  const raw = plist.match(/<key>SUPublicEDKey<\/key>\s*<string>([^<]+)<\/string>/)?.[1]
  if (!raw || Buffer.from(raw, 'base64').length !== 32) throw Error('Chave pública do Sparkle inválida')
  return createPublicKey({
    format: 'jwk',
    key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(raw, 'base64').toString('base64url') },
  })
}

// Sparkle signs the exact bytes before its final comment. Verify them before
// reading any field, and bind the single update to the DMG being published.
export function verifyAppcast(feed, dmg, target, key = appPublicKey()) {
  const block = /<!-- sparkle-signatures:\nedSignature: ([A-Za-z0-9+/]{86}==)\nlength: (\d+)\n-->\n$/.exec(
    feed.toString('latin1'),
  )
  if (!block || block.index !== Number(block[2])) throw Error('Bloco de assinatura ausente ou inválido')
  const content = feed.subarray(0, block.index)
  if (!verify(null, content, key, Buffer.from(block[1], 'base64'))) throw Error('Assinatura do feed inválida')
  const xml = content.toString('utf8')
  const url = 'https://sharingmd.com/downloads/SharingMD-' + version(target) + '.dmg'
  const enclosure = xml.match(/<enclosure\s+[^>]*\/>/g) ?? []
  const signature = enclosure[0]?.match(/sparkle:edSignature="([^"]+)"/)?.[1]
  if (
    !xml.includes('<sparkle:bundleIdentifier>com.sharingmd.mac</sparkle:bundleIdentifier>') ||
    !xml.includes('<sparkle:shortVersionString>' + target + '</sparkle:shortVersionString>') ||
    !/<sparkle:version>[1-9]\d*<\/sparkle:version>/.test(xml) ||
    enclosure.length !== 1 ||
    !enclosure[0].includes(' url="' + url + '"') ||
    !enclosure[0].includes(' length="' + dmg.length + '"') ||
    !signature ||
    !verify(null, dmg, key, Buffer.from(signature, 'base64'))
  ) throw Error('Atualização incompatível com o DMG assinado')
}

export function checkUpdate(target, site = 'dist') {
  const feed = readFileSync(join(site, 'appcast.xml'))
  const dmg = readFileSync(join(site, 'downloads', 'SharingMD-' + version(target) + '.dmg'))
  verifyAppcast(feed, dmg, target)
}
