import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { appPublicKey, verifyAppcast } from '../scripts/appcast.js'

test('only the signed feed and corresponding signed SharingMD DMG are accepted', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const signature = (bytes) => sign(null, bytes, privateKey).toString('base64')
  const dmg = Buffer.from('mock')
  const xml = `<rss><channel><sparkle:bundleIdentifier>com.sharingmd.mac</sparkle:bundleIdentifier>
<item><sparkle:version>7</sparkle:version><sparkle:shortVersionString>0.7.0</sparkle:shortVersionString>
<enclosure url="https://sharingmd.com/downloads/SharingMD-0.7.0.dmg" length="4" sparkle:edSignature="${signature(dmg)}"/>
</item></channel></rss>\n`
  function seal(content) {
    return Buffer.from(content + `<!-- sparkle-signatures:\nedSignature: ${signature(content)}\nlength: ${Buffer.byteLength(content)}\n-->\n`)
  }
  const check = (feed, bytes = dmg) => verifyAppcast(feed, bytes, '0.7.0', publicKey)
  const feed = seal(xml)
  check(feed)
  assert.throws(() => verifyAppcast(feed, dmg, '0.7.0', appPublicKey()))
  assert.throws(() => check(Buffer.from(xml)))
  assert.throws(() => check(Buffer.from(feed.toString().replace('>7<', '>8<'))))
  assert.throws(() => check(feed, Buffer.from('evil')))
  for (const changed of [
    xml.replace('sharingmd.com', 'other.example'),
    xml.replace('com.sharingmd.mac', 'com.other.app'),
    xml.replace('0.7.0', '0.8.0'),
    xml.replace('length="4"', 'length="3"'),
  ]) assert.throws(() => check(seal(changed)))
})
