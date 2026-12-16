import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPair, SignJWT } from 'jose'
import worker, { clerk, verifySession } from '../worker/index.js'

const origin = 'https://sharingmd.com'
const issuer = 'https://clerk.sharingmd.com'
const env = {
  CLERK_PUBLISHABLE_KEY: 'pk_live_' + btoa('clerk.sharingmd.com$'),
}

test('API warnings contain only the route and status, even on unexpected failures', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  const request = new Request(origin + '/api/portal?private=query', {
    headers: { Authorization: 'Bearer private-token' },
  })
  assert.equal((await worker.fetch(request, env)).status, 401)
  const brokenEnv = { get CLERK_PUBLISHABLE_KEY() { throw Error('private details') } }
  const failure = await worker.fetch(request, brokenEnv)
  assert.equal(failure.status, 500)
  assert.equal(await failure.text(), '')
  assert.deepEqual(warn.mock.calls.map((call) => call.arguments), [
    [{ event: 'api_error', path: '/api/portal', status: 401 }],
    [{ event: 'api_error', path: '/api/portal', status: 500 }],
  ])
})

test('Clerk keys are scoped to their intended site', async () => {
  assert.equal(clerk(origin, env).issuer, issuer)
  assert.equal(clerk('https://sharingmd.com', env).issuer, 'https://clerk.sharingmd.com')
  assert.equal(clerk('https://other.example.com', env), null)
  assert.equal(clerk('https://sharingmd.pedrobarretto.workers.dev', env), null)
  assert.equal((await worker.fetch(new Request(origin + '/api/portal'), env)).status, 401)
  assert.equal((await worker.fetch(new Request(origin + '/api/auth'), {})).status, 503)
  assert.equal(
    (
      await worker.fetch(
        new Request(origin + '/api/portal', {
          method: 'POST',
          headers: { Origin: 'https://example.org', Authorization: 'Bearer a.b.c' },
        }),
        env,
      )
    ).status,
    401,
  )
})
test('Portal validates issuer, signature, expiration, session status and authorized party', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const now = Math.floor(Date.now() / 1000)
  async function check(overrides, key = publicKey) {
    const jwt = await new SignJWT({
      azp: origin,
      sid: 'sess_123',
      sub: 'user_123',
      iss: issuer,
      nbf: now,
      iat: now,
      exp: now + 60,
      ...overrides,
    })
      .setProtectedHeader({ alg: 'RS256' })
      .sign(privateKey)
    return verifySession(jwt, issuer, origin, key)
  }
  await check({})
  for (const overrides of [
    { iss: 'https://wrong.test' },
    { exp: now - 120 },
    { sid: null },
    { azp: 'https://other.test' },
    { sts: 'pending' },
  ])
    await assert.rejects(check(overrides))
  await assert.rejects(check({}, (await generateKeyPair('RS256')).publicKey))
})

test('Alternate hosts point the portal at the production instance without passing query parameters', async () => {
  for (const host of ['www.sharingmd.com', 'sharingmd.pedrobarretto.workers.dev']) {
    const response = await worker.fetch(new Request('https://' + host + '/portal/?redirect=elsewhere'), {
      ...env,
      PRODUCTION_DOMAIN_ACTIVE: 'true',
    })
    assert.equal(response.status, 302)
    assert.equal(response.headers.get('Location'), 'https://sharingmd.com/portal/')
  }
  const response = await worker.fetch(new Request(origin + '/api/auth'), env)
  assert.equal(response.status, 200)
  assert.equal((await response.json()).issuer, issuer)
})

test('Hosted library isolates Clerk accounts, validates content and rejects stale changes', async (t) => {
  const { testPortal } = await import('./worker-fixture.js')
  const portal = await testPortal()
  t.after(portal.close)
  const alice = (input) => portal.send('user_a', input)
  const bob = (input) => portal.send('user_b', input)
  const state = { action: 'state' }
  const empty = { memories: [], skills: [], mcps: [] }
  const create = {
    action: 'save',
    kind: 'memories',
    id: 'nota',
    data: { title: 'Nota', body: 'Minha memória' },
  }
  const kill = { action: 'remove', kind: 'memories', id: 'nota' }
  const skill = {
    action: 'save',
    kind: 'skills',
    id: 'testes',
    data: '---\nname: testes\ndescription: Testar\n---\n\nExecute os testes.',
  }
  const mcp = {
    action: 'save',
    kind: 'mcps',
    id: 'docs',
    data: { type: 'http', url: 'https://example.org/mcp', tokenEnv: 'DOCS_TOKEN' },
  }

  const first = await alice(state)
  assert.equal(first.status, 200)
  assert.equal(first.headers.get('cache-control'), 'private, no-store')
  assert.deepEqual(await first.json(), empty)
  for (const entry of [create, skill, mcp]) assert.equal((await alice(entry)).status, 200)
  assert.equal((await alice(create)).status, 409)
  const library = await (await alice(state)).json()
  assert.equal(library.memories[0].body, create.data.body)
  assert.equal(library.skills[0].description, 'Testar')
  assert.deepEqual(library.mcps[0].config, mcp.data)
  const { version } = library.memories[0]

  assert.deepEqual(await (await bob(state)).json(), empty)
  assert.equal((await bob({ ...kill, version })).status, 409)
  assert.equal((await bob({ ...state, user: 'user_a' })).status, 400)
  const responses = await Promise.all(
    ['One', 'Two'].map((body) => alice({ ...create, version, data: { title: 'Nota', body } })),
  )
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409])
  assert.equal((await alice({ ...kill, version })).status, 409)
  const latest = (await (await alice(state)).json()).memories[0]
  assert.equal((await alice({ ...kill, version: latest.version })).status, 200)
  assert.deepEqual((await (await alice(state)).json()).memories, [])
  for (const invalid of [
    { ...create, id: '../note' },
    { ...skill, id: 'wrong' },
    { ...mcp, id: 'sharingmd' },
    { ...mcp, data: { ...mcp.data, url: 'https://example.org/?token=test' } },
    { ...mcp, data: { type: 'stdio', command: 'npx', env: { KEY: 'secret' } } },
    { action: 'apply', key: 'codex' },
    { action: 'sync' },
    kill,
  ])
    assert.equal((await alice(invalid)).status, 400)
  assert.equal(
    (await alice({ ...create, data: { title: 'Nota', body: 'x'.repeat(1024 * 1024) } })).status,
    413,
  )
})
