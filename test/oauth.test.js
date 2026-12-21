import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, statSync, readFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const home = mkdtempSync(join(tmpdir(), 'sharingmd-oauth-'))
process.env.SHARINGMD_HOME = home
after(() => rmSync(home, { recursive: true, force: true }))
const { initialize, location, write, json } = await import('../src/store.js')
const { oauthCommand, oauthOptions, providerOrigin } = await import('../src/oauth.js')
initialize()

async function mock(t, handle) {
  const calls = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    calls.push({ path: req.url, body, bearer: req.headers.authorization })
    res.setHeader('content-type', 'application/json')
    const result = handle(req.url, body, res)
    res.end(JSON.stringify(result))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { origin: 'http://127.0.0.1:' + server.address().port, calls }
}

function approve(config) {
  write(location('mcps', 'demo'), json(config))
  write(join(home, 'codex.json'), json({ gatewayServers: { demo: config } }))
  write(
    join(home, 'access.json'),
    json({
      codex: { gateway: true, disabledServers: [], disabledSkills: [], denied: {}, cacheSeconds: 0 },
    }),
  )
}

test('OAuth restricts discovery, login, refresh and authenticated requests to approved endpoints', async (t) => {
  let redirect = false,
    challenge = false
  const resource = await mock(t, (path, body, res) => {
    if (path === '/.well-known/oauth-protected-resource/mcp')
      return { resource: config.url, authorization_servers: [provider.origin] }
    if (redirect) res.writeHead(307, { location: provider.origin + '/leak' })
    if (challenge)
      res.writeHead(401, { 'WWW-Authenticate': 'Bearer resource_metadata="' + provider.origin + '/leak"' })
    if (path === '/mcp' && body) {
      const { id, method, params } = JSON.parse(body)
      if (method === 'notifications/initialized') {
        res.writeHead(202)
        return
      }
      const result = {
        initialize: {
          protocolVersion: '2025-11-25',
          serverInfo: { name: 'fixture', version: '1' },
          capabilities: { tools: {} },
        },
        'tools/list': {
          tools: ['check', 'echo'].map((name) => ({
            name,
            inputSchema: { type: 'object', properties: {} },
            annotations: { readOnlyHint: true },
          })),
        },
        'tools/call': {
          content: [{ type: 'text', text: params?.name === 'echo' ? 'user:grant:fixture-second' : 'OK' }],
        },
      }[method]
      return { jsonrpc: '2.0', id, result }
    }
    return { ok: true }
  })
  const config = { type: 'http', url: resource.origin + '/mcp' }
  let unsafe = true
  const provider = await mock(t, (path, body) => {
    if (path === '/.well-known/oauth-authorization-server')
      return {
        issuer: provider.origin,
        authorization_endpoint: provider.origin + '/authorize',
        registration_endpoint: provider.origin + '/register',
        token_endpoint: (unsafe ? resource : provider).origin + '/token',
        response_types_supported: ['code'],
        code_challenge_methods_supported: ['S256'],
      }
    if (path === '/register') return { ...JSON.parse(body), client_id: 'public' }
    if (path === '/token') {
      if (new URLSearchParams(body).has('code'))
        return {
          token_type: 'Bearer',
          access_token: 'user:grant:fixture-first',
          refresh_token: 'fixture-refresh',
          expires_in: 0,
        }
      return { token_type: 'bearer', access_token: 'user:grant:fixture-second', expires_in: 600 }
    }
    return {}
  })

  const login = (origin) => oauthCommand('login', 'demo', origin)
  await assert.rejects(login(provider.origin), /Aprove/)
  approve({ ...config, tokenEnv: 'FIXTURE' })
  await assert.rejects(login(provider.origin), /Aprove/)
  assert.equal(resource.calls.length, 0)
  approve(config)
  assert.deepEqual(await oauthOptions('demo', config), {})
  await assert.rejects(login(), /OAuth/)
  await assert.rejects(login(provider.origin + '/path'), /OAuth/)
  assert.equal(provider.calls.length, 0)
  await assert.rejects(login(provider.origin), /OAuth/)
  assert.equal(provider.calls.length, 1)
  unsafe = false

  const link = Promise.withResolvers()
  let stderr = ''
  t.mock.method(process.stderr, 'write', (text) => {
    stderr += text
    link.resolve(new URL(text.trim().split('\n').at(-1)))
    return true
  })
  const pending = login(provider.origin)
  const url = await Promise.race([link.promise, pending])
  assert.equal(url.origin, provider.origin)
  const params = url.searchParams
  assert.equal(params.get('code_challenge_method'), 'S256')
  assert.equal(params.get('resource'), config.url)
  assert.ok(params.get('state').length >= 32)
  const callback = new URL(params.get('redirect_uri'))
  assert.equal(callback.hostname, '127.0.0.1')
  callback.searchParams.set('state', 'wrong')
  callback.searchParams.set('code', 'fixture-code')
  assert.equal((await fetch(callback)).status, 400)
  assert.equal(provider.calls.at(-1).path, '/register')
  callback.searchParams.set('state', params.get('state'))
  assert.equal((await fetch(callback)).status, 200)
  assert.deepEqual(await pending, { id: 'demo', status: 'expired' })
  await assert.rejects(fetch(callback))
  const exchange = new URLSearchParams(provider.calls.at(-1).body)
  assert.equal(exchange.get('code'), 'fixture-code')
  assert.equal(
    createHash('sha256').update(exchange.get('code_verifier')).digest('base64url'),
    params.get('code_challenge'),
  )
  const file = join(home, 'oauth', 'demo.json')
  assert.equal(statSync(join(home, 'oauth')).mode & 0o777, 0o700)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.doesNotMatch(readFileSync(file, 'utf8'), /fixture-code|code_verifier/)
  assert.doesNotMatch(readFileSync(location('mcps', 'demo'), 'utf8'), /fixture/)

  const seen = new Set()
  const options = await oauthOptions('demo', config, (value) => seen.add(value))
  const call = (url = config.url) => options.fetch(url, { method: 'POST' })
  await assert.rejects(call(resource.origin + '/different'))
  const responses = await Promise.all([call(), call()])
  assert.ok(responses.every((response) => response.ok))
  assert.ok(seen.has('user:grant:fixture-second'))
  assert.equal(resource.calls.at(-1).bearer, 'Bearer user:grant:fixture-second')
  assert.equal(provider.calls.filter(({ path }) => path === '/token').length, 2)
  assert.equal(new URLSearchParams(provider.calls.at(-1).body).get('refresh_token'), 'fixture-refresh')
  assert.deepEqual(await oauthCommand('status', 'demo'), { id: 'demo', status: 'connected' })
  // A second agent gets the same grant only after its own gateway approval.
  const beforeAgents = provider.calls.length
  write(join(home, 'claude.json'), json({ gatewayServers: { demo: config } }))
  const profile = JSON.parse(readFileSync(join(home, 'access.json'))).codex
  write(join(home, 'access.json'), json({ codex: profile, claude: profile }))
  async function connect(agent) {
    const client = new Client({ name: 'oauth-test', version: '1' })
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [resolve('src/cli.js'), 'gateway', agent, '--home', home],
        env: { HOME: home },
        stderr: 'ignore',
      }),
    )
    t.after(() => client.close())
    assert.ok((await client.listTools()).tools.some((tool) => tool.name === 'demo__check'))
    const invoke = (name) => client.callTool({ name, arguments: {} })
    assert.equal((await invoke('demo__check')).content[0].text, 'OK')
    assert.equal(resource.calls.at(-1).bearer, 'Bearer user:grant:fixture-second')
    const echoed = await invoke('demo__echo')
    assert.equal(echoed.isError, true)
    assert.doesNotMatch(JSON.stringify(echoed), /fixture-second/)
    return invoke
  }
  await connect('claude')
  const invoke = await connect('codex')
  assert.equal(provider.calls.length, beforeAgents)
  const count = provider.calls.length
  redirect = true
  await assert.rejects(call())
  redirect = false
  challenge = true
  await assert.rejects(call())
  assert.equal(provider.calls.length, count)
  assert.doesNotMatch(stderr, /fixture/)

  chmodSync(file, 0o644)
  await assert.rejects(call())
  chmodSync(file, 0o600)
  const changed = { ...config, url: resource.origin + '/replacement' }
  approve(changed)
  await assert.rejects(call())
  await assert.rejects(oauthOptions('demo', changed))
  assert.equal((await oauthCommand('status', 'demo')).status, 'inactive')
  approve(config)
  assert.equal((await oauthCommand('logout', 'demo')).status, 'disconnected')
  // The transport reopens its event stream in the background. Count only tool calls, which have a body.
  const sent = () => resource.calls.filter(({ body }) => body).length
  const before = sent()
  assert.equal((await invoke('demo__check')).isError, true)
  assert.equal(sent(), before)
  await assert.rejects(call())
  assert.deepEqual(await oauthOptions('demo', config), {})
})

test('cancellation and provider errors never print response bodies, exchange rejected codes or save credentials', async (t) => {
  let fail = true
  const provider = await mock(t, (path, body, res) => {
    if (path === '/.well-known/oauth-protected-resource/mcp')
      return { resource: config.url, authorization_servers: [provider.origin] }
    if (path === '/.well-known/oauth-authorization-server')
      return {
        issuer: provider.origin,
        authorization_endpoint: provider.origin + '/authorize',
        registration_endpoint: provider.origin + '/register',
        token_endpoint: provider.origin + '/token',
        response_types_supported: ['code'],
        code_challenge_methods_supported: ['S256'],
      }
    if (fail) {
      res.writeHead(400)
      return { error: 'invalid_client', error_description: 'fixture-secret' }
    }
    return { ...JSON.parse(body), client_id: 'public' }
  })
  const config = { type: 'http', url: provider.origin + '/mcp' }
  approve(config)
  const link = Promise.withResolvers()
  t.mock.method(process.stderr, 'write', (text) => {
    link.resolve(text)
    return true
  })
  const login = () => oauthCommand('login', 'demo')
  await assert.rejects(login(), (error) => !error.message.includes('fixture-secret'))
  fail = false
  const pending = login()
  const text = await Promise.race([link.promise, pending])
  assert.doesNotMatch(text, /fixture-secret/)
  const params = new URL(text.trim().split('\n').at(-1)).searchParams
  const callback = new URL(params.get('redirect_uri'))
  callback.searchParams.set('state', params.get('state'))
  callback.searchParams.set('error', 'access_denied')
  callback.searchParams.set('error_description', 'fixture-secret')
  await Promise.all([
    assert.rejects(pending, (error) => !error.message.includes('fixture-secret')),
    fetch(callback),
  ])
  assert.equal(provider.calls.at(-1).path, '/register')
  assert.deepEqual(await oauthOptions('demo', config), {})
})

test('only the exact Vercel MCP and issuer can use the separate registration and token URLs', () => {
  const issuer = 'https://vercel.com'
  const mcp = 'https://mcp.vercel.com'
  for (const kind of ['register', 'token']) {
    const url = 'https://api.vercel.com/login/oauth/' + kind
    assert.equal(providerOrigin(mcp, issuer, kind, url), 'https://api.vercel.com')
    assert.equal(providerOrigin(mcp + '/mcp', issuer, kind, url), 'https://api.vercel.com')
    assert.equal(providerOrigin(mcp + '.example', issuer, kind, url), issuer)
    assert.equal(providerOrigin(mcp, issuer, kind, url + '/other'), issuer)
    assert.equal(providerOrigin(mcp, issuer + '.example', kind, url), issuer + '.example')
    assert.equal(providerOrigin(mcp, issuer, 'authorize', url), issuer)
  }
})

test('desktop login binds the reviewed URL and only emits a browser link and local status', async (t) => {
  const lock = join(home, '.lock')
  let access = 'user:grant:fixture-private'
  const provider = await mock(t, (path, body, res) => {
    if (path === '/.well-known/oauth-protected-resource/mcp')
      return { resource: config.url, authorization_servers: [provider.origin] }
    if (path === '/.well-known/oauth-authorization-server')
      return {
        issuer: provider.origin,
        authorization_endpoint: provider.origin + '/authorize',
        registration_endpoint: provider.origin + '/register',
        token_endpoint: provider.origin + '/token',
        response_types_supported: ['code'],
        code_challenge_methods_supported: ['S256'],
      }
    if (path === '/register') return { ...JSON.parse(body), client_id: 'public' }
    if (path === '/token' && access === 'user:grant:fixture-private') {
      write(lock, 'fixture')
      setTimeout(() => rmSync(lock, { force: true }), 200)
    }
    if (path === '/token' && access === null) {
      res.writeHead(400)
      return { error: 'invalid_grant', error_description: 'fixture-private' }
    }
    if (path === '/token') return { token_type: 'Bearer', access_token: access }
  })
  const config = { type: 'http', url: provider.origin + '/mcp' }
  approve(config)
  const { spawn } = await import('node:child_process')
  const { createInterface } = await import('node:readline')
  async function run(url) {
    const child = spawn(process.execPath, ['src/cli.js', 'oauth', 'login-app', 'demo', url, '--home', home])
    t.after(() => child.kill())
    const events = []
    for await (const line of createInterface({ input: child.stdout })) {
      assert.doesNotMatch(line, /fixture-private|fixture-code/)
      const event = JSON.parse(line)
      events.push(event)
      if (event.authorize) {
        const link = new URL(event.authorize)
        assert.equal(link.origin, provider.origin)
        const callback = new URL(link.searchParams.get('redirect_uri'))
        callback.searchParams.set('state', link.searchParams.get('state'))
        callback.searchParams.set('code', 'fixture-code')
        const response = await fetch(callback)
        assert.equal(response.status, 200)
        assert.match(await response.text(), /Volte ao SharingMD/)
      }
    }
    return events
  }
  assert.deepEqual(await run(config.url + '/changed'), [{ error: 'approval' }])
  assert.equal(provider.calls.length, 0)
  const events = await run(config.url)
  assert.equal(provider.calls.filter(({ path }) => path === '/token').length, 1)
  assert.equal(events.length, 2)
  assert.deepEqual(events[1], { id: 'demo', status: 'connected' })
  assert.equal(JSON.parse(readFileSync(join(home, 'oauth/demo.json'))).access, access)
  for (access of ['bad\r\nHeader: injection', 'bad value', '', 'bad\u007f']) {
    assert.deepEqual((await run(config.url))[1], { error: 'token' })
    assert.equal(JSON.parse(readFileSync(join(home, 'oauth/demo.json'))).access, 'user:grant:fixture-private')
  }
  access = null
  assert.deepEqual((await run(config.url))[1], { error: 'exchange' })
  access = 'valid'
  write(lock, 'fixture')
  assert.deepEqual((await run(config.url))[1], { error: 'storage' })
  rmSync(lock)
  assert.equal(JSON.parse(readFileSync(join(home, 'oauth/demo.json'))).access, 'user:grant:fixture-private')
  await oauthCommand('logout', 'demo')
})
