import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'sharingmd-dashboard-login-'))
Object.assign(process.env, {
  HOME: home,
  SHARINGMD_HOME: join(home, 'data'),
  CLAUDE_CONFIG_DIR: join(home, 'claude'),
  CODEX_HOME: join(home, 'codex'),
})
const { initialize, json, location, write } = await import('../src/store.js')
const { start } = await import('../src/web.js')
const { apply } = await import('../src/agents.js')

// An MCP server that signs people in and then lists one tool.
const requests = []
const provider = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  requests.push(req.url)
  res.setHeader('content-type', 'application/json')
  const answer = (value) => res.end(json(value))
  if (req.url === '/.well-known/oauth-protected-resource/mcp')
    return answer({ resource: config.url, authorization_servers: [origin] })
  if (req.url === '/.well-known/oauth-authorization-server')
    return answer({
      issuer: origin,
      authorization_endpoint: origin + '/authorize',
      registration_endpoint: origin + '/register',
      token_endpoint: origin + '/token',
      response_types_supported: ['code'],
      code_challenge_methods_supported: ['S256'],
    })
  if (req.url === '/register') return answer({ ...JSON.parse(body), client_id: 'public' })
  if (req.url === '/token')
    return answer({ token_type: 'Bearer', access_token: 'private-access', refresh_token: 'private-refresh', expires_in: 3600 })
  if (req.headers.authorization !== 'Bearer private-access') return res.writeHead(401).end('{}')
  const { id, method } = body ? JSON.parse(body) : {}
  if (id === undefined) return res.writeHead(202).end()
  const result = {
    initialize: { protocolVersion: '2025-11-25', serverInfo: { name: 'fixture', version: '1' }, capabilities: { tools: {} } },
    'tools/list': { tools: [{ name: 'echo', inputSchema: { type: 'object', properties: {} } }] },
  }[method]
  answer({ jsonrpc: '2.0', id, result })
})
await new Promise((done) => provider.listen(0, '127.0.0.1', done))
const origin = 'http://127.0.0.1:' + provider.address().port
const config = { type: 'http', url: origin + '/mcp' }
initialize()
write(location('mcps', 'demo'), json(config))
const policy = { gateway: true, disabledServers: [], disabledSkills: [], denied: {}, cacheSeconds: 0 }
write(join(home, 'data/access.json'), json({ codex: policy, claude: { ...policy, denied: { demo: ['echo'] } } }))
apply('codex')
apply('claude')

const server = await start(0)
after(() => {
  server.close()
  provider.close()
  rmSync(home, { recursive: true, force: true })
})
async function post(action, body = {}) {
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sharingmd': server.sessionToken },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  assert.doesNotMatch(text, /private-(access|refresh)|code_verifier/)
  return JSON.parse(text)
}
const login = async () => (await post('state')).logins.find(({ id }) => id === 'demo')
// What the browser does when the person approves.
function approve(address) {
  const link = new URL(address)
  const callback = new URL(link.searchParams.get('redirect_uri'))
  callback.searchParams.set('state', link.searchParams.get('state'))
  callback.searchParams.set('code', 'code')
  return fetch(callback)
}
const demo = { id: 'demo', url: config.url }

test('a person signs in from the dashboard, checks the connection and signs out', async () => {
  assert.equal((await login()).state, 'none')
  const { authorize } = await post('login', demo)
  assert.equal(new URL(authorize).origin, origin)
  const result = post('loginResult', demo)
  assert.equal((await approve(authorize)).status, 200)
  assert.deepEqual(await result, { id: 'demo', status: 'connected' })
  const { state, renews, expires } = await login()
  assert.deepEqual([state, renews], ['ready', true])
  assert.ok(expires > Date.now() + 3500000)
  assert.deepEqual(await post('checkLogin', demo), { id: 'demo', status: 'verified' })

  assert.deepEqual(await post('checkLogin', { ...demo, details: true }),
    { id: 'demo', status: 'verified', tools: '1', saved: 'connected', codex: '1', claude: '0' })

  const { keyFile } = await post('shareLogin', demo)
  assert.equal(readFileSync(keyFile, 'utf8').length, 43)
  assert.equal((await login()).shared, true)
  await post('unshareLogin', demo)
  assert.equal(existsSync(keyFile), false)
  assert.equal((await login()).shared, false)
  await post('logout', demo)
  assert.equal((await login()).state, 'none')
})

test('closing the dialog, or starting again, ends the pending sign-in', async () => {
  const first = await post('login', demo)
  const replaced = post('loginResult', demo)
  const second = await post('login', demo)
  assert.deepEqual(await replaced, { error: 'cancelled' })
  await assert.rejects(approve(first.authorize))
  const cancelled = post('loginResult', demo)
  await post('cancelLogin', demo)
  assert.deepEqual(await cancelled, { error: 'cancelled' })
  await assert.rejects(approve(second.authorize))
  assert.equal((await login()).state, 'none')
})

test('a server whose address changed after approval is not contacted', async () => {
  const before = requests.length
  assert.deepEqual(await post('login', { id: 'demo', url: origin + '/other' }), { error: 'approval' })
  assert.equal(requests.length, before)
})
