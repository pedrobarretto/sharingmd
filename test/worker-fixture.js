import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { build } from 'esbuild'
import { generateKeyPair, SignJWT, exportJWK } from 'jose'

const origin = 'https://sharingmd.com'
const issuer = 'https://clerk.sharingmd.com'

export async function testPortal({ bindings = {}, outbound } = {}) {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const keys = [{ ...(await exportJWK(publicKey)), kid: 'fixture', alg: 'RS256' }]
  const bundle = await build({
    entryPoints: ['worker/index.js'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    write: false,
  })
  const worker = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: bundle.outputFiles[0].text,
      compatibilityDate: '2026-03-01',
      durableObjects: { LIBRARIES: { className: 'Library', useSQLite: true } },
      bindings: { ...bindings, CLERK_PUBLISHABLE_KEY: 'pk_live_' + btoa('clerk.sharingmd.com$') },
      outboundService: (request) => {
        if (outbound && request.url !== issuer + '/.well-known/jwks.json') return outbound(request)
        if (request.url !== issuer + '/.well-known/jwks.json') throw Error('Unexpected request')
        return Response.json({ keys })
      },
    }),
  )
  async function send(user, input) {
    const token = await new SignJWT({ azp: origin, sid: 'sess_test', sub: user })
      .setIssuer(issuer)
      .setIssuedAt()
      .setNotBefore('0s')
      .setExpirationTime('60s')
      .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
      .sign(privateKey)
    return worker.dispatchFetch(origin + '/api/portal', {
      method: 'POST',
      headers: { Origin: origin, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
  }
  function mcp(key, message, headers = {}, method = 'POST') {
    return worker.dispatchFetch(origin + '/api/mcp', {
      method,
      headers: {
        authorization: 'Bearer ' + key,
        'content-type': 'application/json',
        ...Object.fromEntries(new Headers(headers)),
      },
      body: method === 'POST' ? JSON.stringify(message) : undefined,
    })
  }
  return { send, mcp, close: () => worker.dispose() }
}
