import { createHash } from 'node:crypto'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bundleCLI, licenseNotices } from './bundle-cli.js'

// The app replaces the web UI, so the bundle leaves it out. src/bundled.js relies on the cli.mjs name.
const dir = process.argv[2]
cpSync('macos/Gateway', dir, { recursive: true })
cpSync('src/official-connectors.json', join(dir, 'official-connectors.json'))
const file = join(dir, 'cli.mjs')
const bundle = await bundleCLI(file)
const packages = new Set(
  Object.keys(bundle.metafile.inputs)
    .map((f) => f.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1])
    .filter(Boolean),
)
writeFileSync(join(dir, 'THIRD-PARTY.txt'), licenseNotices(packages))
writeFileSync(join(dir, 'cli.sha256'), createHash('sha256').update(readFileSync(file)).digest('hex') + '\n')
writeFileSync(join(dir, 'version.txt'), JSON.parse(readFileSync('package.json')).version + '\n')
