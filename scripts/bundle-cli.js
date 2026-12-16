import { build } from 'esbuild'
import { readFileSync, readdirSync } from 'node:fs'

export function bundleCLI(outfile) {
  return build({
    entryPoints: ['src/cli.js'],
    outfile,
    bundle: true,
    metafile: true,
    platform: 'node',
    format: 'esm',
    target: 'node22.16',
    banner: {
      js: "import {createRequire as makeRequire} from 'node:module'; const require = makeRequire(import.meta.url);",
    },
  })
}

export function licenseNotices(packages) {
  let notices = ''
  for (const pkg of packages) {
    for (const file of readdirSync(pkg).filter((n) => /^(licen[sc]e|notice|ofl)(\.|$)/i.test(n))) {
      notices += '\n' + pkg + '\n' + readFileSync(pkg + '/' + file, 'utf8') + '\n'
    }
  }
  return notices
}
