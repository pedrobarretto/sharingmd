import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const home = mkdtempSync(join(tmpdir(), 'sharingmd-renewal-'))
process.env.SHARINGMD_HOME = home
const { hash, initialize, json, location, read, write } = await import('../src/store.js')
const { oauthCommand, oauthOptions } = await import('../src/oauth.js')
const { pairingFile, pairingKey, publish, receive } = await import('../src/login-sync.js')
const { device } = await import('../src/devices.js')
initialize()

// A strict provider: each refresh token works once, and using one again ends the login.
const accounts = new Map()
const server = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  const [, id, route] = req.url.split('/')
  const account = accounts.get(id)
  res.setHeader('content-type', 'application/json')
  if (route === 'token') {
    account.renewals++
    if (account.down) return res.writeHead(503).end('{}')
    if (account.ended || new URLSearchParams(body).get('refresh_token') !== account.refresh) {
      account.ended = true
      return res.writeHead(400).end(json({ error: 'invalid_grant' }))
    }
    account.access = 'access-' + account.renewals
    account.refresh = 'refresh-' + account.renewals
    await account.onRenew?.()
    const { access: access_token, refresh: refresh_token, lifetime } = account
    return res.end(json({ token_type: 'Bearer', access_token, refresh_token, expires_in: lifetime ?? undefined }))
  }
  account.calls++
  const valid = !account.refuses && !account.ended && req.headers.authorization === 'Bearer ' + account.access
  res.writeHead(valid ? 200 : 401).end('{}')
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const origin = 'http://127.0.0.1:' + server.address().port
after(() => {
  server.close()
  rmSync(home, { recursive: true, force: true })
})

const ids = ['busy', 'parallel', 'killed', 'signal', 'unknown', 'refusing', 'early', 'outage', 'ended', 'shared']
const health = ['none', 'ready', 'renews', 'expired', 'changed', 'paired', 'waiting', 'missing']
const url = (id) => origin + '/' + id + '/mcp'
const config = (id) => ({ type: 'http', url: url(id) })
const servers = [...ids, ...health]
for (const id of servers) write(location('mcps', id), json(config(id)))
write(join(home, 'codex.json'), json({ gatewayServers: Object.fromEntries(servers.map((id) => [id, config(id)])) }))
write(
  join(home, 'access.json'),
  json({ codex: { gateway: true, disabledServers: [], disabledSkills: [], denied: {}, cacheSeconds: 0 } }),
)
const file = (id) => join(home, 'oauth', id + '.json')
const saved = (id) => JSON.parse(read(file(id)))
const binding = (id) => hash(JSON.stringify([id, config(id)]))
const minutes = (count) => Date.now() + count * 60000
function login(id, { expires = Date.now() - 1000, renewed, ...account } = {}) {
  accounts.set(id, { access: 'access-0', refresh: 'refresh-0', renewals: 0, calls: 0, lifetime: 600, ...account })
  write(
    file(id),
    json({
      issuer: origin,
      tokenEndpoint: origin + '/' + id + '/token',
      resource: url(id),
      clientInformation: { client_id: 'public', token_endpoint_auth_method: 'none' },
      binding: binding(id),
      access: 'access-0',
      refresh: 'refresh-0',
      expires,
      renewed,
    }),
  )
  return accounts.get(id)
}
// Each call uses its own connection state, as a separate agent session does.
const call = async (id) => (await oauthOptions(id, config(id))).fetch(url(id), { method: 'POST' })
const session = (id) =>
  spawn(process.execPath, ['test/fixtures/oauth-call.js', id, url(id)], { stdio: 'ignore', env: process.env })

test('a busy library cannot lose a login that the provider already renewed', async () => {
  const lock = join(home, '.lock')
  const account = login('busy', {
    async onRenew() {
      write(lock, String(process.pid))
      setTimeout(() => rmSync(lock), 600)
    },
  })
  assert.ok((await call('busy')).ok)
  assert.equal(saved('busy').refresh, account.refresh)
  assert.equal(account.ended, undefined)
})

test('sessions that need the same renewal share one request to the provider', async () => {
  const account = login('parallel', { onRenew: () => delay(300) })
  const responses = await Promise.all([call('parallel'), call('parallel'), call('parallel')])
  assert.ok(responses.every((response) => response.ok))
  assert.equal(account.renewals, 1)
})

test('a session killed during a renewal does not block the next ones', async () => {
  const reached = Promise.withResolvers()
  const account = login('killed', {
    onRenew() {
      reached.resolve()
      return delay(500)
    },
  })
  const child = session('killed')
  await reached.promise
  child.kill('SIGKILL')
  await once(child, 'exit')
  assert.ok(readdirSync(join(home, 'oauth')).some((name) => name.endsWith('.refresh')))
  // This provider answered nobody, so the saved token still works.
  Object.assign(account, { access: 'access-0', refresh: 'refresh-0', onRenew: undefined })
  assert.ok((await call('killed')).ok)
})

test('a session asked to stop saves the renewed login first', async () => {
  const account = login('signal', { onRenew: () => delay(300) })
  const child = session('signal')
  while (!account.renewals) await delay(10)
  child.kill('SIGTERM')
  const [code, signal] = await once(child, 'exit')
  assert.deepEqual([code, signal], [null, 'SIGTERM'])
  assert.equal(saved('signal').refresh, 'refresh-1')
})

test('a refused token without a known expiry is renewed by the next call, never by repeating the first', async () => {
  const account = login('unknown', { expires: null, access: 'replaced', lifetime: null })
  await assert.rejects(call('unknown'))
  assert.deepEqual([account.calls, account.renewals], [1, 0])
  assert.equal((await oauthCommand('status', 'unknown')).status, 'expired')
  assert.ok((await call('unknown')).ok)
  assert.deepEqual([account.calls, account.renewals], [2, 1])
  assert.equal((await oauthCommand('status', 'unknown')).status, 'connected')
})

test('a server that refuses every token does not cause one renewal per call', async () => {
  const account = login('refusing', { expires: Date.now() + 3600000, refuses: true })
  for (let i = 0; i < 4; i++) await assert.rejects(call('refusing'))
  assert.deepEqual([account.calls, account.renewals], [4, 1])
  account.refuses = false
  assert.ok((await call('refusing')).ok)
  assert.equal((await oauthCommand('status', 'refusing')).status, 'connected')
})

test('a token is renewed shortly before it expires', async () => {
  const account = login('early', { expires: Date.now() + 5000, access: 'replaced' })
  assert.ok((await call('early')).ok)
  assert.equal(account.renewals, 1)
})

test('a provider outage does not waste the time a token still has', async () => {
  const account = login('outage', { expires: Date.now() + 5000, down: true })
  assert.ok((await call('outage')).ok)
  assert.equal(saved('outage').refresh, 'refresh-0')
  account.down = false
  assert.ok((await call('outage')).ok)
  assert.equal(account.renewals, 2)
})

test('a login that the provider ended asks for a new sign-in and stops contacting the provider', async () => {
  const account = login('ended', { ended: true })
  await assert.rejects(call('ended'))
  await assert.rejects(call('ended'))
  assert.equal(account.renewals, 1)
  assert.equal(account.calls, 0)
  const { state, renews } = (await oauthCommand('list')).find(({ id }) => id === 'ended')
  assert.deepEqual({ state, renews }, { state: 'signin', renews: false })
})

test('a shared login is renewed halfway, so other devices keep access while this one is offline', async () => {
  const account = login('shared', { expires: minutes(31), renewed: minutes(-29) })
  await oauthCommand('share', 'shared')
  const renew = () => oauthCommand('renew-shared', 'shared', url('shared'))
  await renew()
  assert.equal(account.renewals, 0)
  write(file('shared'), json({ ...saved('shared'), expires: minutes(29), renewed: minutes(-31) }))
  await renew()
  assert.equal(account.renewals, 1)
  // The other device learns which device renews it, never the secret that does.
  const received = receive(pairingKey(pairingFile('shared')), binding('shared'))
  assert.equal(received.access, account.access)
  assert.equal(received.renews, true)
  assert.equal(received.from, device().name)
  assert.ok(received.renewed <= Date.now() && received.expires > minutes(9))
  assert.doesNotMatch(JSON.stringify(received), /refresh/)
})

test('the login list says what each login needs without contacting any server', async () => {
  const pair = (id, grant) => {
    const key = randomBytes(32)
    if (grant) publish(key, { binding: binding(id), access: 'token', from: 'studio', renews: true, renewed: 1, ...grant })
    write(file(id), json({ binding: binding(id), paired: key.toString('base64url') }))
  }
  const own = (id, grant) => write(file(id), json({ binding: binding(id), access: 'token', ...grant }))
  own('ready', { expires: null })
  own('renews', { expires: minutes(-1), refresh: 'secret' })
  own('expired', { expires: minutes(-1) })
  own('changed', { expires: null, binding: 'another definition' })
  pair('paired', { expires: minutes(30) })
  pair('waiting', { expires: minutes(-1) })
  pair('missing')
  const list = await oauthCommand('list')
  const state = Object.fromEntries(list.map((entry) => [entry.id, entry.state]))
  assert.deepEqual(
    health.map((id) => [id, state[id]]),
    [
      ['none', 'none'],
      ['ready', 'ready'],
      ['renews', 'renews'],
      ['expired', 'signin'],
      ['changed', 'inactive'],
      ['paired', 'ready'],
      ['waiting', 'waiting'],
      ['missing', 'unavailable'],
    ],
  )
  const waiting = list.find(({ id }) => id === 'waiting')
  assert.deepEqual([waiting.paired, waiting.from, waiting.renews], [true, 'studio', true])
  assert.doesNotMatch(JSON.stringify(list), /secret|token/)
})
