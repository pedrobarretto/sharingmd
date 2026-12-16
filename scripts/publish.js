import { checkUpdate } from './appcast.js'
import { existsSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { macVersion, manifest, digest } from './downloads.js'

// Do not publish a development build with a stale Mac download.
const downloads = manifest('dist/downloads')
checkUpdate(macVersion(downloads, true))
for (const [file, hash] of downloads) {
  if (digest(readFileSync('dist/downloads/' + file)) !== hash) throw Error('Download inválido: ' + file)
}
if (
  process.env.GITHUB_ACTIONS &&
  (!process.env.CLOUDFLARE_API_TOKEN ||
    !process.env.CLOUDFLARE_ACCOUNT_ID ||
    !process.env.CLERK_PUBLISHABLE_KEY)
)
  throw Error('Configure o ambiente de produção do Worker.')
if (!process.env.GITHUB_ACTIONS && existsSync('.env.clerk.local')) process.loadEnvFile('.env.clerk.local')
const args = ['deploy', '--keep-vars']
const key = process.env.CLERK_PUBLISHABLE_KEY
if (key) {
  if (!key.startsWith('pk_live_') || atob(key.slice(8)) !== 'clerk.sharingmd.com$')
    throw Error('Use a Publishable Key de produção de sharingmd.com.')
  args.push('--var', 'CLERK_PUBLISHABLE_KEY:' + key)
}
if (process.argv.includes('--domain'))
  args.push(
    '--domain',
    'sharingmd.com',
    '--route',
    'www.sharingmd.com/*',
    '--var',
    'PRODUCTION_DOMAIN_ACTIVE:true',
  )
execFileSync('node_modules/.bin/wrangler', args, { stdio: 'inherit' })
