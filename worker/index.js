import { gateway } from './cloud.js'
import { createRemoteJWKSet, jwtVerify } from 'jose'
export { Library } from './library.js'

const sources = new Map()
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }

export function clerk(origin, env) {
  if (origin !== 'https://sharingmd.com') return null
  const key = env.CLERK_PUBLISHABLE_KEY
  if (!key?.startsWith('pk_live_') || atob(key.slice(8)) !== 'clerk.sharingmd.com$') return null
  return { key, issuer: 'https://clerk.sharingmd.com' }
}

export async function verifySession(token, issuer, origin, keys) {
  const { payload } = await jwtVerify(token, keys, {
    algorithms: ['RS256'],
    issuer,
    requiredClaims: ['exp', 'iat', 'nbf', 'azp', 'sub', 'sid'],
    clockTolerance: 5,
  })
  if (
    payload.azp !== origin ||
    payload.sts === 'pending' ||
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    !payload.sid
  )
    throw Error('Sessão inválida.')
  return payload.sub
}

async function readBody(request) {
  if (!request.body) return new Response(null, { status: 400, headers })
  const reader = request.body.getReader()
  const chunks = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 1024 * 1024) {
      await reader.cancel()
      return Response.json({ error: 'O item excede o limite de 1 MB.' }, { status: 413, headers })
    }
    chunks.push(value)
  }
  return new Blob(chunks, { type: 'application/json' })
}

const handler = {
  async fetch(request, env) {
    const { origin, pathname } = new URL(request.url)
    if (pathname === '/api/mcp') return gateway(request, env, readBody)
    if (
      env.PRODUCTION_DOMAIN_ACTIVE === 'true' &&
      origin !== 'https://sharingmd.com' &&
      pathname.startsWith('/portal')
    ) {
      return Response.redirect('https://sharingmd.com/portal/', 302)
    }
    if (!['/api/auth', '/api/portal'].includes(pathname)) return env.ASSETS.fetch(request)
    const config = clerk(origin, env)
    if (!config) return new Response(null, { status: 503, headers })
    if (pathname === '/api/auth' && request.method === 'GET') return Response.json(config, { headers })
    const match = /^Bearer ([\w.-]+)$/.exec(request.headers.get('Authorization') || '')
    if (request.method !== 'POST' || request.headers.get('Origin') !== origin || !match)
      return new Response(null, { status: 401, headers })
    const { issuer } = config
    if (!sources.has(issuer))
      sources.set(issuer, createRemoteJWKSet(new URL(issuer + '/.well-known/jwks.json')))
    let user
    try {
      user = await verifySession(match[1], issuer, origin, sources.get(issuer))
    } catch {
      return new Response(null, { status: 401, headers })
    }
    if (request.headers.get('Content-Type') !== 'application/json' || !request.body)
      return new Response(null, { status: 400, headers })
    const body = await readBody(request)
    if (body instanceof Response) return body
    const id = env.LIBRARIES.idFromName('clerk:' + user)
    return env.LIBRARIES.get(id).fetch('https://library.internal/', {
      method: 'POST',
      body,
    })
  },
}

// Keep request data, session identifiers and exception details out of application logs.
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    if (path !== '/api/auth' && path !== '/api/portal' && path !== '/api/mcp')
      return handler.fetch(request, env)
    let response
    try {
      response = await handler.fetch(request, env)
    } catch {
      response = new Response(null, { status: 500, headers })
    }
    if (response.status >= 400) console.warn({ event: 'api_error', path, status: response.status })
    return response
  },
}
