import { checkUpdate } from './appcast.js'
import { manifest, macVersion as approvedMacVersion, restoreLegacy } from './downloads.js'
import { build } from 'esbuild'
import sharp from 'sharp'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  utimesSync,
  existsSync,
  mkdirSync,
  cpSync,
  rmSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  chmodSync,
} from 'node:fs'
import { dirname, resolve } from 'node:path'

const { version, name, engines, bin, type, description } = JSON.parse(readFileSync('package.json'))
const stage = '.build/package'
const downloads = resolve('dist/downloads')
const copy = (from, to) => cpSync(from, to, { recursive: true })
const write = (file, content) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}
// Preserve archive hashes across repeated builds of the same version on the same host.
function archive(file, args, dir) {
  const epoch = Date.UTC(2026, 0, 1) / 1000
  for (const entry of [...readdirSync('.build/' + dir, { recursive: true }), '']) {
    utimesSync('.build/' + dir + '/' + entry, epoch, epoch)
  }
  execFileSync(file, [...args, dir], {
    cwd: '.build',
    env: { ...process.env, TZ: 'UTC', COPYFILE_DISABLE: '1' },
  })
}
for (const path of ['dist', '.build']) rmSync(path, { recursive: true, force: true })
copy('site', 'dist')
mkdirSync(downloads, { recursive: true })
await build({
  stdin: { contents: "export {ptBR} from '@clerk/localizations'", resolveDir: process.cwd() },
  outfile: 'dist/pt-BR.js',
  bundle: true,
  minify: true,
  format: 'esm',
})
const bundle = await build({
  entryPoints: ['src/cli.js'],
  outfile: stage + '/src/cli.js',
  bundle: true,
  metafile: true,
  platform: 'node',
  format: 'esm',
  target: 'node22.16',
  banner: {
    js: "import {createRequire as makeRequire} from 'node:module'; const require = makeRequire(import.meta.url);",
  },
})
chmodSync(stage + '/src/cli.js', 0o755)
write(
  stage + '/package.json',
  JSON.stringify({ name, version, type, bin, engines, description, private: true, license: 'MIT' }, null, 2),
)
copy('LICENSE', stage + '/LICENSE')
copy('LICENSE', 'dist/LICENSE.txt')
copy('public', stage + '/public')
copy('assets', stage + '/assets')
copy('assets/icon.svg', 'dist/icon.svg')
copy('public/memory-graph.js', 'dist/memory-graph.js')
copy('public/memory-graph.css', 'dist/memory-graph.css')
write(
  'dist/style.css',
  readFileSync('public/style.css', 'utf8') + '\n' + readFileSync('public/memory-graph.css', 'utf8'),
)
copy('public/theme.js', 'dist/theme.js')
copy('public/artwork.js', 'dist/artwork.js')
copy(
  'node_modules/@fontsource-variable/newsreader/files/newsreader-latin-standard-italic.woff2',
  'dist/newsreader.woff2',
)
for (const [source, theme] of [
  ['avatar', 'light'],
  ['dark', 'dark'],
]) {
  await sharp('assets/sharingmd-' + source + '.png')
    .resize(320)
    .png()
    .toFile('dist/app-' + theme + '.png')
}
for (const size of [180, 192, 512]) {
  const name = size === 180 ? 'apple-touch-icon' : 'icon-' + size
  await sharp('assets/sharingmd-avatar.png')
    .resize(size)
    .png()
    .toFile('dist/' + name + '.png')
}
const resources = {
  'lucide/dist/umd/lucide.min.js': 'icons.js',
  '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2': 'inter.woff2',
  '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2': 'mono.woff2',
}
for (const [file, dest] of Object.entries(resources)) {
  copy('node_modules/' + file, stage + '/node_modules/' + file)
  copy('node_modules/' + file, 'dist/' + dest)
}
const packages = new Set(
  [...Object.keys(bundle.metafile.inputs), ...Object.keys(resources).map((f) => 'node_modules/' + f)]
    .map((f) => f.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1])
    .filter(Boolean),
)
let notices = ''
for (const pkg of packages) {
  for (const file of readdirSync(pkg).filter((n) => /^(licen[sc]e|notice|ofl)(\.|$)/i.test(n))) {
    notices += '\n' + pkg + '\n' + readFileSync(pkg + '/' + file, 'utf8') + '\n'
  }
}
write(stage + '/THIRD-PARTY.txt', notices)
write(
  'dist/THIRD-PARTY.txt',
  notices +
    '\n@fontsource-variable/newsreader\n' +
    readFileSync('node_modules/@fontsource-variable/newsreader/LICENSE', 'utf8') +
    '\n@clerk/localizations\n' +
    readFileSync('node_modules/@clerk/localizations/LICENSE', 'utf8'),
)
const cli = 'sharingmd-' + version + '.tgz'
const linux = 'SharingMD-Linux-' + version + '.tar.gz'
const published = manifest()
const macVersion = approvedMacVersion(published, process.env.RELEASE_BUILD === 'true')
const dmg = 'SharingMD-' + macVersion + '.dmg'
const checksums = {}
// Keep versioned links from existing installs and previously shared download pages working.
const previous = [...published.keys()].filter(
  (file) =>
    ![dmg, linux, cli].includes(file) && /^(SharingMD-|sharingmd-)[\w.-]+\.(dmg|tgz|tar\.gz)$/.test(file),
)
for (const file of [dmg, linux, cli, ...previous]) {
  const target = downloads + '/' + file
  if (published.has(file)) {
    if (existsSync('releases/' + file)) copy('releases/' + file, target)
    else write(target, await restoreLegacy(file, published.get(file)))
  } else if (file === dmg) {
    throw Error('Falta o SHA-256 do DMG aprovado em releases/SHA256SUMS')
  } else if (file === cli) {
    archive('tar', ['-czf', target], 'package')
  } else {
    copy(stage, '.build/SharingMD')
    copy('desktop/launch', '.build/SharingMD/SharingMD')
    chmodSync('.build/SharingMD/SharingMD', 0o755)
    archive('tar', ['-czf', target], 'SharingMD')
  }
  checksums[file] = createHash('sha256').update(readFileSync(target)).digest('hex')
  if (published.has(file) && published.get(file) !== checksums[file])
    throw Error('SHA-256 inválido em ' + file)
  if (file.endsWith('.dmg')) {
    const macChecksum = checksums[file] + '  ' + file + '\n'
    if (readFileSync('releases/' + file + '.sha256', 'utf8') !== macChecksum)
      throw Error('SHA-256 do DMG divergente em ' + file)
    write(target + '.sha256', macChecksum)
  }
}
if (process.env.RELEASE_BUILD === 'true' || existsSync('releases/appcast.xml')) {
  copy('releases/appcast.xml', 'dist/appcast.xml')
  checkUpdate(macVersion)
}
write(
  downloads + '/SHA256SUMS',
  Object.entries(checksums)
    .map(([file, sum]) => sum + '  ' + file + '\n')
    .join(''),
)
write(
  'dist/version.js',
  'export const version=' +
    JSON.stringify(version) +
    '; export const sha=' +
    JSON.stringify(checksums[cli]) +
    ';\n',
)
for (const page of ['dist/index.html', 'dist/portal/index.html']) {
  if (existsSync(page))
    write(
      page,
      readFileSync(page, 'utf8').replaceAll('MAC_VERSION', macVersion).replaceAll('VERSION', version),
    )
}
write('dist/app.js', readFileSync('public/app.js', 'utf8').replaceAll('MAC_VERSION', macVersion))

// Bundle the landing page after version.js exists and only include its own Lucide icons.
await build({
  entryPoints: ['dist/site.js'],
  outfile: 'dist/site.js',
  allowOverwrite: true,
  format: 'esm',
  bundle: true,
  minify: true,
})
