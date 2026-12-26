import { checkUpdate } from './appcast.js'
// Production registry. A release only adds files. Reusing a version must reuse its bytes.
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compare, digest, manifest, version } from './downloads.js'

const files = (kind, v) =>
  kind === 'mac'
    ? ['SharingMD-' + v + '.dmg']
    : ['sharingmd-' + v + '.tgz', 'SharingMD-Linux-' + v + '.tar.gz']
const read = (file) => readFileSync(file, 'utf8').trim()
const gh = (...args) => execFileSync('gh', args, { maxBuffer: 32 * 1024 * 1024 })
const api = 'repos/{owner}/{repo}'
const sources = {
  mac: [
    'macos',
    'scripts/build-mac-gateway.js',
    'scripts/bundle-cli.js',
    'src',
    'package.json',
    'package-lock.json',
    'assets/providers',
    'assets/sharingmd-avatar.png',
    'assets/sharingmd-dark.png',
    'LICENSE',
    ':(exclude)macos/README.md',
    ':(exclude)macos/Tests',
  ],
  cli: ['scripts/bundle-cli.js', 'src', 'public', 'desktop', 'assets', 'package.json', 'package-lock.json', 'LICENSE'],
}

export function inventory(releases, legacy, targets) {
  const known = new Map(legacy)
  const downloads = []
  let feed
  const latest = { mac: '0.0.0', cli: '0.0.0' }
  for (const name of legacy.keys()) {
    const kind = name.endsWith('.dmg') ? 'mac' : 'cli'
    const v = version(name.match(/\d+\.\d+\.\d+/)[0])
    if (compare(v, latest[kind]) > 0) latest[kind] = v
  }
  for (const { tag_name: tag, assets, draft, prerelease } of releases) {
    if (!/^(mac|cli)-v/.test(tag)) continue
    const [kind, suffix] = tag.split('-v')
    const v = version(suffix)
    if (draft || prerelease || tag !== kind + '-v' + v) throw Error('Confira a release incompleta ' + tag)
    if (compare(v, latest[kind]) > 0) latest[kind] = v
    if (kind === 'mac' && v === targets.mac) {
      const asset = assets.find((a) => a.name === 'appcast.xml')
      if (asset?.state !== 'uploaded' || !Number.isSafeInteger(asset.id) || !/^sha256:[a-f0-9]{64}$/.test(asset.digest))
        throw Error('Feed de atualização ausente ou incompleto em ' + tag)
      feed = { id: asset.id, hash: asset.digest.slice(7) }
    }
    for (const file of files(kind, v)) {
      const asset = assets.find((a) => a.name === file)
      if (
        !asset ||
        asset.state !== 'uploaded' ||
        !Number.isSafeInteger(asset.id) ||
        !/^sha256:[a-f0-9]{64}$/.test(asset.digest) ||
        known.has(file)
      )
        throw Error('Arquivo publicado ausente, duplicado ou sem SHA-256: ' + file)
      const hash = asset.digest.slice(7)
      known.set(file, hash)
      downloads.push({ file, hash, id: asset.id })
    }
  }
  const fresh = {}
  for (const kind of ['mac', 'cli']) {
    const v = version(targets[kind])
    if (compare(v, latest[kind]) < 0) throw Error('Não é permitido voltar a versão de ' + kind)
    fresh[kind] = compare(v, latest[kind]) > 0
    if (!fresh[kind] && !files(kind, v).every((f) => known.has(f))) throw Error('Manifesto incompleto')
  }
  return { known, downloads, fresh, feed }
}

export function stage(plan, target, fetchAsset, folder = 'releases', signed = 'macos/out') {
  function add(file, bytes, hash) {
    if (!bytes.length || digest(bytes) !== hash) throw Error('SHA-256 inválido em ' + file)
    writeFileSync(join(folder, file), bytes, { flag: 'wx' })
    const line = hash + '  ' + file + '\n'
    if (file.endsWith('.dmg')) writeFileSync(join(folder, file + '.sha256'), line, { flag: 'wx' })
    appendFileSync(join(folder, 'SHA256SUMS'), line)
  }
  if (plan.fresh.mac) {
    const [name] = files('mac', version(target.mac))
    const bytes = readFileSync(join(signed, name))
    const hash = digest(bytes)
    if (read(join(signed, name + '.sha256')) !== hash + '  ' + name) throw Error('DMG diferente do assinado')
    add(name, bytes, hash)
  }
  for (const { file, hash, id } of plan.downloads) add(file, fetchAsset(id), hash)
  const xml = plan.fresh.mac ? readFileSync(join(signed, 'appcast.xml')) : fetchAsset(plan.feed.id)
  if (plan.feed && digest(xml) !== plan.feed.hash) throw Error('SHA-256 inválido em appcast.xml')
  writeFileSync(join(folder, 'appcast.xml'), xml, { flag: 'wx' })
}

function main(action) {
  const { GITHUB_REF, GITHUB_SHA, GITHUB_EVENT_NAME, GITHUB_OUTPUT } = process.env
  if (
    GITHUB_REF !== 'refs/heads/main' ||
    GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    !/^[a-f0-9]{40}$/.test(GITHUB_SHA) ||
    gh('api', api + '/commits/main', '--jq', '.sha')
      .toString()
      .trim() !== GITHUB_SHA
  )
    throw Error('Execute o workflow na versão atual de main.')
  const targets = {
    mac: version(read('macos/VERSION')),
    cli: version(JSON.parse(read('package.json')).version),
  }
  const releases = JSON.parse(gh('api', api + '/releases?per_page=100', '--paginate', '--slurp')).flat()
  const plan = inventory(releases, manifest(), targets)
  if (action === 'plan') {
    for (const kind of ['mac', 'cli']) {
      if (plan.fresh[kind]) continue
      // Only a tagged version with identical sources may skip packaging.
      const tag = 'refs/tags/' + kind + '-v' + targets[kind]
      execFileSync('git', ['diff', '--exit-code', '--stat', tag, 'HEAD', '--', ...sources[kind]], {
        stdio: 'inherit',
      })
    }
    appendFileSync(GITHUB_OUTPUT, 'sign=' + plan.fresh.mac + '\n')
    console.log(
      'Mac',
      targets.mac,
      plan.fresh.mac ? 'novo' : 'já publicado',
      '· CLI',
      targets.cli,
      plan.fresh.cli ? 'nova' : 'já publicada',
    )
  } else if (action === 'stage') {
    stage(plan, targets, (id) =>
      gh('api', api + '/releases/assets/' + id, '-H', 'Accept: application/octet-stream'),
    )
  } else if (action === 'archive') {
    checkUpdate(targets.mac)
    const dir = 'dist/downloads'
    const built = manifest(dir)
    for (const [name, hash] of plan.known)
      if (built.get(name) !== hash) throw Error('Download alterado: ' + name)
    for (const [file, hash] of built) {
      const bytes = readFileSync(join(dir, file))
      if (digest(bytes) !== hash || bytes.length > 25 * 1024 * 1024)
        throw Error('Download incompatível: ' + file)
    }
    for (const kind of ['mac', 'cli']) {
      const v = targets[kind]
      const paths = files(kind, v)
      if (paths.some((f) => !built.has(f))) throw Error('Pacote ausente')
      if (!plan.fresh[kind]) continue
      const tag = kind + '-v' + v
      const notes = paths.map((f) => built.get(f) + '  ' + f).join('\n')
      gh(
        'release',
        'create',
        tag,
        '--target',
        GITHUB_SHA,
        '--title',
        'SharingMD ' + (kind === 'mac' ? 'macOS' : 'CLI e Linux') + ' ' + v,
        '--notes',
        'SHA-256\n\n' + notes,
        '--latest=false',
        ...paths.map((f) => join(dir, f)),
        ...(kind === 'mac' ? ['dist/appcast.xml'] : []),
      )
    }
  } else throw Error('Use plan, stage ou archive.')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv[2])
