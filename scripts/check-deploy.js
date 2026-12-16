import { digest, manifest } from './downloads.js'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const base = 'https://sharingmd.com'
const expected = manifest('dist/downloads')
expected.set('SHA256SUMS', digest(readFileSync('dist/downloads/SHA256SUMS')))
async function check(path, sha) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const response = await fetch(base + path + '?verify=' + process.env.GITHUB_SHA, {
        signal: AbortSignal.timeout(20000),
        redirect: 'error',
      })
      if (response.ok && (!sha || digest(new Uint8Array(await response.arrayBuffer())) === sha)) return
    } catch {
      /* The new Worker may still be propagating. */
    }
    if (attempt < 4) await delay(4000)
  }
  throw Error('Falha ao verificar ' + path)
}
for (const path of ['/', '/portal/', '/api/auth']) await check(path)
await check('/appcast.xml', digest(readFileSync('dist/appcast.xml')))
for (const [file, sha] of expected) await check('/downloads/' + file, sha)
console.log('Portal e downloads conferidos em produção.')
