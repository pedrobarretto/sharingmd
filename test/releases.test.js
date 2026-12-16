import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { digest, manifest, restoreLegacy, macVersion } from '../scripts/downloads.js'
import { inventory, stage } from '../scripts/release-assets.js'

const legacy = new Map([['SharingMD-0.6.0.dmg', digest('legacy')]])
const targets = { mac: '0.7.0', cli: '0.4.0' }
const signed = 'SharingMD-0.7.0.dmg'
const asset = (name, id) => ({ name, id, digest: 'sha256:' + digest(name), state: 'uploaded' })
const cli = {
  tag_name: 'cli-v0.4.0',
  assets: [asset('sharingmd-0.4.0.tgz', 1), asset('SharingMD-Linux-0.4.0.tar.gz', 2)],
}
const mac = { tag_name: 'mac-v0.7.0', assets: [asset(signed, 3), asset('appcast.xml', 4)] }

test('published versions are immutable and partial, duplicate or older releases fail closed', () => {
  assert.deepEqual(inventory([], legacy, targets).fresh, { mac: true, cli: true })
  assert.deepEqual(inventory([mac, cli], legacy, targets).fresh, { mac: false, cli: false })
  for (const releases of [
    [mac, mac],
    [{ ...mac, assets: mac.assets.slice(0, 1) }],
    [{ ...cli, assets: cli.assets.slice(0, 1) }],
    [{ ...mac, draft: true }],
    [{ ...mac, assets: [{ ...mac.assets[0], digest: null }] }],
    [{ ...cli, tag_name: 'cli-v0.4.0/../x' }],
  ])
    assert.throws(() => inventory(releases, legacy, targets))
  assert.throws(() => inventory([mac], legacy, { ...targets, mac: '0.6.2' }))
  assert.equal(macVersion(legacy), '0.6.0')
  assert.throws(() => macVersion(legacy, true))
})

test('staging checks signed and archived bytes and keeps the original download manifest', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sharing-release-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const manifestPath = join(dir, 'SHA256SUMS')
  writeFileSync(manifestPath, digest('legacy') + '  SharingMD-0.6.0.dmg\n')
  const signedDir = mkdtempSync(join(dir, 'sign-'))
  const path = join(signedDir, signed)
  writeFileSync(path, 'tampered')
  writeFileSync(path + '.sha256', digest(signed) + '  ' + signed + '\n')
  const plan = inventory([cli], legacy, targets)
  const restore = () => stage(plan, targets, (id) => Buffer.from(cli.assets[id - 1].name), dir, signedDir)
  assert.throws(restore, /assinado/)
  assert.throws(
    () => stage(inventory([cli, mac], legacy, targets), targets, () => Buffer.from('bad'), dir),
    /SHA-256/,
  )
  writeFileSync(join(signedDir, 'appcast.xml'), 'feed')
  writeFileSync(path, signed)
  restore()
  assert.equal(manifest(dir).size, 4)
  assert.equal(readFileSync(join(dir, 'appcast.xml'), 'utf8'), 'feed')
  assert.equal(readFileSync(join(dir, signed), 'utf8'), signed)
  assert.throws(restore, /EEXIST/)
  writeFileSync(manifestPath, digest('key') + '  ../test.dmg\n')
  assert.throws(() => manifest(dir))
})

test('source-only builds validate a historical download before packaging it', async () => {
  const mock = async (url, options) => {
    assert.equal(url, 'https://sharingmd.com/downloads/' + signed)
    assert.equal(options.redirect, 'error')
    return new Response('download')
  }
  assert.equal(digest(await restoreLegacy(signed, digest('download'), mock)), digest('download'))
  await assert.rejects(restoreLegacy(signed, digest('modified'), mock))
  await assert.rejects(restoreLegacy(signed, digest(''), async () => new Response(null, { status: 404 })))
})

test('an untrusted event cannot start an official release', () => {
  assert.throws(
    () =>
      execFileSync(process.execPath, ['scripts/release-assets.js', 'archive'], {
        env: { GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'pull_request' },
        stdio: 'pipe',
      }),
    /workflow/,
  )
})

test('site-only releases restore the exact feed together with the previously signed Mac build', (t) => {
  const plan = inventory([mac], legacy, targets)
  for (const tampered of [true, false]) {
    const dir = mkdtempSync(join(tmpdir(), 'sharing-site-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const restore = () => stage(plan, targets, (id) => Buffer.from(id === 3 ? signed : tampered ? 'bad' : 'appcast.xml'), dir)
    if (tampered) assert.throws(restore, /appcast.xml/)
    else {
      restore()
      assert.equal(readFileSync(join(dir, 'appcast.xml'), 'utf8'), 'appcast.xml')
    }
  }
})
