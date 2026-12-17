import fs from 'node:fs'
import { dirname, join } from 'node:path'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import {
  discoverAuthorizationServerMetadata,
  discoverOAuthProtectedResourceMetadata,
  exchangeAuthorization,
  refreshAuthorization,
  registerClient,
  startAuthorization,
} from '@modelcontextprotocol/sdk/client/auth.js'
import { pairingFile, pairingKey, publish, receive, stopPublishing } from './login-sync.js'
import { gatewayAccess } from './access.js'
import { validateId } from './items.js'
import { directory, hash, home, json, locked, read, stat, write } from './store.js'

const folder = join(home, 'oauth')
const file = (id) => join(folder, id + '.json')
const binding = (id, config) => hash(JSON.stringify([id, config]))

function check(condition) {
  if (!condition) throw Error('OAuth indisponível.')
}

function endpoint(value, origin) {
  const url = new URL(value)
  check(
    url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(url.hostname)),
  )
  check(!url.username && !url.password && !/[?#]/.test(url.href))
  check(!origin || url.origin === origin)
  return url
}

function approved(id, expected) {
  for (const agent of ['claude', 'codex']) {
    let servers
    try {
      servers = gatewayAccess(agent).servers
    } catch {
      continue
    }
    const config = servers.find((server) => server.id === id)?.config
    if (config?.type === 'http' && !config.tokenEnv && (!expected || isDeepStrictEqual(config, expected)))
      return config
  }
  throw Error('Aprove um MCP HTTP sem tokenEnv no gateway antes do login.')
}

function privatePath(info) {
  check((info.mode & 0o077) === 0 && info.uid === process.getuid())
}

function load(id, resolvePair = true) {
  const dir = stat(folder)
  if (!dir) return null
  check(dir.isDirectory())
  privatePath(dir)
  const info = stat(file(id))
  if (!info) return null
  privatePath(info)
  try {
    const grant = JSON.parse(read(file(id)))
    if (grant?.paired) return resolvePair ? receive(Buffer.from(grant.paired, 'base64url'), grant.binding) : grant
    check(grant?.binding && grant?.access)
    return grant
  } catch {
    throw Error('Credenciais OAuth inválidas. Faça logout e entre novamente.')
  }
}

function prepareStorage() {
  directory(home)
  directory(folder)
  privatePath(stat(folder))
  for (let dir = fs.realpathSync(folder); ; dir = dirname(dir)) {
    check(!stat(join(dir, '.git')))
    if (dirname(dir) === dir) break
  }
}

function persist(id, config, grant, tokens) {
  approved(id, config)
  // Treat bearer values as opaque. Cloudflare separates the user, grant and secret
  // with colons. Reject whitespace, controls and non-ASCII before storage.
  if (tokens.token_type.toLowerCase() !== 'bearer' || !/^[\x21-\x7e]+$/.test(tokens.access_token))
    throw new LoginFailure('token', 'O servidor retornou uma credencial OAuth inválida.')
  prepareStorage()
  const next = {
    ...grant,
    binding: binding(id, config),
    access: tokens.access_token,
    refresh: tokens.refresh_token,
    expires: tokens.expires_in == null ? null : Date.now() + tokens.expires_in * 1000,
  }
  // An interactive login could select a different account. Never inherit a pairing.
  if (!grant.binding) stopPublishing(id)
  write(file(id), json(next))
  if (stat(pairingFile(id))) publish(pairingKey(pairingFile(id)), next)
}

function oauthFetch(id, config, origin) {
  return (url, init) => {
    approved(id, config)
    return fetch(endpoint(url, origin), { ...init, redirect: 'error', signal: AbortSignal.timeout(15000) })
  }
}

// Only Vercel's MCP may use these two API endpoints with its web issuer.
// Keep discovery and browser authorization on the issuer origin.
export function providerOrigin(resource, issuer, kind, value) {
  const origin = endpoint(issuer).origin
  const vercel = ['https://mcp.vercel.com/', 'https://mcp.vercel.com/mcp'].includes(endpoint(resource).href)
  if (vercel && endpoint(issuer).href === 'https://vercel.com/' &&
      ['register', 'token'].includes(kind) && value === 'https://api.vercel.com/login/oauth/' + kind)
    return 'https://api.vercel.com'
  return origin
}

class LoginFailure extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

// Only this interactive command can discover endpoints, register a client or request consent.
async function login(id, config, trusted, onAuthorize) {
  try {
    prepareStorage()
  } catch {
    throw new LoginFailure('storage', 'Confira as permissões da pasta OAuth local.')
  }
  const server = endpoint(config.url)
  const origin = trusted === undefined ? server.origin : endpoint(trusted).origin
  if (trusted !== undefined) check(trusted === origin || trusted === origin + '/')
  const resourceInfo = await discoverOAuthProtectedResourceMetadata(
    server,
    {},
    oauthFetch(id, config, server.origin),
  )
  const resource = resourceInfo.resource
  check(endpoint(resource).href === server.href)
  const issuer = resourceInfo.authorization_servers?.find((value) => new URL(value).origin === origin)
  if (!issuer) throw new LoginFailure('issuer', 'Emissor OAuth diferente. Confira a origem e use sharingmd oauth login ID ORIGEM.')
  endpoint(issuer, origin)
  const fetchFn = oauthFetch(id, config, origin)
  const metadata = await discoverAuthorizationServerMetadata(issuer, { fetchFn })
  check(metadata?.issuer === issuer && metadata.code_challenge_methods_supported?.includes('S256'))
  endpoint(metadata.authorization_endpoint, origin)
  const registerOrigin = providerOrigin(resource, issuer, 'register', metadata.registration_endpoint)
  const tokenOrigin = providerOrigin(resource, issuer, 'token', metadata.token_endpoint)
  endpoint(metadata.registration_endpoint, registerOrigin)
  const tokenEndpoint = endpoint(metadata.token_endpoint, tokenOrigin).href
  const state = randomBytes(32).toString('base64url')
  const listener = createServer()
  await new Promise((resolve, reject) => {
    listener.once('error', reject)
    listener.listen(0, '127.0.0.1', resolve)
  })
  let timer
  try {
    const redirectUrl = new URL('http://127.0.0.1:' + listener.address().port + '/callback')
    const registration = await registerClient(issuer, {
      metadata,
      fetchFn: oauthFetch(id, config, registerOrigin),
      clientMetadata: {
        client_name: 'SharingMD',
        redirect_uris: [redirectUrl.href],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      },
    })
    check(
      registration.client_id &&
        !registration.client_secret &&
        (!registration.token_endpoint_auth_method || registration.token_endpoint_auth_method === 'none'),
    )
    const clientInformation = { client_id: registration.client_id, token_endpoint_auth_method: 'none' }
    const { authorizationUrl, codeVerifier } = await startAuthorization(issuer, {
      metadata,
      clientInformation,
      redirectUrl,
      state,
      resource,
    })
    const authorizationCode = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new LoginFailure('timeout', 'Tempo esgotado. Tente novamente e autorize em até três minutos.')), 180000)
      listener.on('request', (req, res) => {
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('Referrer-Policy', 'no-referrer')
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        const params = new URLSearchParams(req.url.slice('/callback?'.length))
        if (
          req.method !== 'GET' ||
          req.headers.host !== redirectUrl.host ||
          !req.url.startsWith('/callback?') ||
          params.getAll('state').length !== 1 ||
          params.get('state') !== state
        ) {
          res.writeHead(400).end('Pedido inválido.')
          return
        }
        res.end(onAuthorize
          ? 'Retorno recebido. Volte ao SharingMD para conferir o login. Você pode fechar esta aba.'
          : 'Volte ao terminal para conferir o resultado.')
        if (
          params.has('error') ||
          params.getAll('code').length !== 1 ||
          !params.get('code') ||
          (params.has('iss') && (params.getAll('iss').length !== 1 || params.get('iss') !== issuer))
        )
          reject(new LoginFailure('denied', 'Autorização recusada ou retorno inválido. Confira o consentimento.'))
        else resolve(params.get('code'))
      })
      if (onAuthorize) onAuthorize(authorizationUrl.href)
      else process.stderr.write(
        'Abra no navegador deste computador para autorizar o MCP ' +
          id +
          ':\n' +
          authorizationUrl.href +
          '\n',
      )
    })
    listener.close()
    const tokens = await exchangeAuthorization(issuer, {
      metadata,
      clientInformation,
      authorizationCode,
      codeVerifier,
      redirectUri: redirectUrl,
      resource,
      fetchFn: oauthFetch(id, config, tokenOrigin),
    }).catch(() => {
      throw new LoginFailure('exchange', 'Falha ao trocar o código OAuth. Inicie outro login.')
    })
    try {
      // Returning to the app can briefly lock the library during a refresh.
      // Retry only acquisition, never replay the authorization code exchange.
      await locked(() => persist(id, config, { issuer, tokenEndpoint, clientInformation, resource }, tokens), {
        retries: 10,
      })
    } catch (error) {
      if (error instanceof LoginFailure) throw error
      throw new LoginFailure('storage', 'Não foi possível salvar o login. Confira o acesso e a pasta local.')
    }
  } finally {
    clearTimeout(timer)
    if (listener.listening) listener.close()
    listener.closeAllConnections()
  }
}

// Only the desktop app uses this line-delimited channel. Never echo SDK errors,
// provider bodies or tokens. Bind the request to the URL the user reviewed.
export async function appLogin(id, url, send) {
  try {
    validateId('mcps', id)
    let config
    try {
      config = approved(id)
    } catch {
      return send({ error: 'approval' })
    }
    if (config.url !== url) return send({ error: 'approval' })
    const origin = new Map([
      ['https://mcp.vercel.com/', 'https://vercel.com'],
      ['https://mcp.vercel.com/mcp', 'https://vercel.com'],
      ['https://api.wisprflow.ai/connect/mcp', 'https://mcp-auth.wisprflow.com'],
    ]).get(endpoint(url).href)
    await login(id, config, origin, (authorize) => send({ authorize }))
    send(await oauthCommand('status', id))
  } catch (error) {
    send({ error: error instanceof LoginFailure ? error.code : 'oauth' })
  }
}

export async function oauthCommand(action, id, origin) {
  validateId('mcps', id)
  if (action === 'renew-shared') {
    const config = approved(id)
    check(config.url === origin && stat(pairingFile(id)))
    const grant = current(id, config)
    if (grant.refresh && grant.expires !== null && grant.expires <= Date.now() + 60000) {
      try { await refresh(id, config, grant) }
      catch { throw Error('Não foi possível renovar o login compartilhado.') }
    }
    return oauthCommand('status', id)
  }
  if (action === 'share' || action === 'pair' || action === 'unshare') {
    return locked(() => {
      prepareStorage()
      if (action === 'unshare') {
        stopPublishing(id)
        return { id, status: 'private' }
      }
      const config = approved(id)
      const path = pairingFile(id)
      if (action === 'share') {
        if (origin && config.url !== origin) throw Error('Revise o endereço do servidor.')
        const grant = current(id, config)
        check(!grant.paired && (grant.expires === null || grant.expires > Date.now()))
        if (!stat(path)) write(path, randomBytes(32).toString('base64url'))
        publish(pairingKey(path), grant)
        return { id, status: 'sharing', keyFile: path }
      }
      if (!origin || stat(file(id)) || stat(path))
        throw Error('Informe o arquivo da chave. Um login existente deve ser mantido separado ou desconectado primeiro.')
      const key = pairingKey(origin)
      const digest = binding(id, config)
      receive(key, digest)
      write(file(id), json({ binding: digest, paired: key.toString('base64url') }))
      return { id, status: 'paired' }
    })
  }
  if (action === 'login') {
    const config = approved(id)
    try {
      await login(id, config, origin)
    } catch (error) {
      if (error instanceof LoginFailure) throw error
      // SDK errors can include the entire provider response.
      throw Error('Falha no login OAuth. Confira a origem confiável, os metadados e o consentimento.')
    }
  } else if (action === 'logout' && origin === undefined) {
    await locked(() => {
      if (stat(folder)) {
        prepareStorage()
        stopPublishing(id)
        fs.rmSync(file(id), { force: true })
      }
    })
  } else if (action !== 'status' || origin !== undefined) {
    throw Error('Use oauth login ID [ORIGEM], oauth status ID ou oauth logout ID.')
  }
  let grant = load(id, false)
  if (grant?.paired) {
    try { grant = load(id) }
    catch { return { id, status: 'unavailable' } }
  }
  if (!grant) return { id, status: 'disconnected' }
  let matches = false
  try {
    matches = grant.binding === binding(id, approved(id))
  } catch {
    // A disconnected or deleted server can still be logged out locally.
  }
  const expired = grant.expires !== null && grant.expires <= Date.now()
  if (!matches) return { id, status: 'inactive' }
  if (grant.paired) return { id, status: expired ? 'waiting' : 'paired' }
  return { id, status: expired ? 'expired' : stat(pairingFile(id)) ? 'sharing' : 'connected' }
}

function current(id, config) {
  const grant = load(id)
  check(grant?.binding === binding(id, approved(id, config)))
  return grant
}

async function refresh(id, config, grant) {
  check(grant.refresh)
  const origin = providerOrigin(config.url, grant.issuer, 'token', grant.tokenEndpoint)
  endpoint(grant.tokenEndpoint, origin)
  check(endpoint(grant.resource).href === endpoint(config.url).href)
  // Two agent processes may share a rotating refresh token. Fail closed if
  // another process already owns this refresh. A fresh login has a new key.
  const lock = join(folder, hash(json(grant)) + '.refresh')
  fs.writeFileSync(lock, '', { flag: 'wx', mode: 0o600 })
  try {
    if (!isDeepStrictEqual(grant, current(id, config))) return
    const tokens = await refreshAuthorization(grant.issuer, {
      metadata: { token_endpoint: grant.tokenEndpoint },
      clientInformation: grant.clientInformation,
      refreshToken: grant.refresh,
      resource: grant.resource,
      fetchFn: oauthFetch(id, config, origin),
    })
    await locked(() => {
      // Do not undo a concurrent logout or overwrite a newer login.
      check(isDeepStrictEqual(grant, current(id, config)))
      persist(id, config, grant, tokens)
    })
  } finally {
    fs.rmSync(lock, { force: true })
  }
}

// No SDK authProvider on the transport: a challenge cannot trigger discovery,
// registration, a browser flow, scope escalation or replay of a tool call.
export async function oauthOptions(id, config, onBearer = () => {}) {
  validateId('mcps', id)
  if (config.type !== 'http' || config.tokenEnv || !load(id)) return {}
  current(id, config)
  let refreshing
  return {
    async fetch(url, init = {}) {
      try {
        const target = endpoint(config.url)
        check(endpoint(url).href === target.href)
        let grant = current(id, config)
        if (grant.expires !== null && grant.expires <= Date.now()) {
          refreshing ??= refresh(id, config, grant).finally(() => {
            refreshing = undefined
          })
          await refreshing
          grant = current(id, config)
          check(grant.expires === null || grant.expires > Date.now())
        }
        const headers = new Headers(init.headers)
        headers.set('Authorization', 'Bearer ' + grant.access)
        onBearer(grant.access)
        const response = await fetch(target, { ...init, headers, redirect: 'error' })
        if (response.ok) return response
        await response.body?.cancel()
        // The SDK expects 405 when the server does not provide an SSE stream.
        if (response.status === 405) return new Response(null, { status: 405 })
        throw Error()
      } catch {
        throw Error('Falha no MCP com OAuth. Confira a conexão e o login.')
      }
    },
  }
}
