import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'sharingmd-pair-'))
after(() => rmSync(root, { force: true, recursive: true }))
const run = promisify(execFile)
const publisher = join(root, 'publisher')
const receiver = join(root, 'receiver')
const remote = join(root, 'repo.git')
process.env.HOME = root
process.env.SHARINGMD_HOME = publisher
process.env.CODEX_HOME = join(root, '.codex')
process.env.CLAUDE_CONFIG_DIR = join(root, '.claude')
process.env.PATH = root + ':' + process.env.PATH
const { read, write, hash, json, initialize, location } = await import('../src/store.js')
const { withoutDirect } = await import('../src/reconcile.js')
const cli = async (home, ...args) => {
  const { stdout } = await run(process.execPath, [resolve('src/cli.js'), '--home', home, ...args], {
    env: {
      ...process.env,
      CODEX_HOME: home === publisher ? join(root, 'mac-codex') : process.env.CODEX_HOME,
    },
  })
  return JSON.parse(stdout)
}

test('direct migration is conservative about custom settings and unrelated TOML', () => {
  const text =
    '[mcp_servers.sharingmd]\ncommand = "node"\n# keep\n[mcp_servers.demo]\nurl = "abc"\n[project]\nname = "ok"\n'
  assert.equal(
    withoutDirect('codex', text, 'demo', 'abc'),
    '[mcp_servers.sharingmd]\ncommand = "node"\n# keep\n\n[project]\nname = "ok"\n',
  )
  assert.equal(withoutDirect('codex', text, 'demo', 'def'), undefined)
  assert.equal(withoutDirect('codex', text.replace('[project]', 'enabled = false'), 'demo', 'abc'), undefined)
  const raw = json({
    mcpServers: { demo: { type: 'http', url: 'abc', headers: { Authorization: 'private' } } },
  })
  assert.equal(withoutDirect('claude', raw, 'demo', 'abc'), undefined)
})

test('two devices sync an opt-in grant and consolidate only a verified signed-out route', async (t) => {
  initialize()
  await run('git', ['init', '--bare', '-b', 'main', remote])
  let allow = false
  let token = 'private-access'
  const server = createServer(async (req, res) => {
    if (req.url === '/token') {
      let body = ''
      for await (const chunk of req) body += chunk
      if (new URLSearchParams(body).get('refresh_token') !== 'private-refresh')
        return res.writeHead(400).end()
      token = 'renewed'
      res.setHeader('content-type', 'application/json')
      return res.end(
        json({ access_token: token, token_type: 'Bearer', expires_in: 600, refresh_token: 'rotated' }),
      )
    }
    if (!allow || req.headers.authorization !== 'Bearer ' + token) return res.writeHead(401).end()
    if (req.method !== 'POST') return res.writeHead(405).end()
    let body = ''
    for await (const chunk of req) body += chunk
    const { method, id } = JSON.parse(body)
    if (method === 'notifications/initialized') return res.writeHead(202).end()
    const result =
      method === 'initialize'
        ? {
            serverInfo: { name: 'test', version: '1' },
            protocolVersion: '2025-11-25',
            capabilities: { tools: {} },
          }
        : { tools: [{ name: 'ping', inputSchema: { type: 'object' } }] }
    res.setHeader('content-type', 'application/json')
    res.end(json({ jsonrpc: '2.0', id, result }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port + '/mcp'
  const config = { type: 'http', url }
  const binding = hash(JSON.stringify(['demo', config]))
  write(location('mcps', 'demo'), json(config))
  await cli(publisher, 'access', 'codex', 'gateway')
  await cli(publisher, 'apply', 'codex')
  write(
    join(publisher, 'oauth/demo.json'),
    json({ access: token, refresh: 'private-refresh', binding, expires: null }),
  )
  const { keyFile } = await cli(publisher, 'oauth', 'share', 'demo')
  assert.equal(statSync(keyFile).mode & 0o777, 0o600)
  await cli(publisher, 'sync', remote)
  await cli(receiver, 'sync', remote)
  const folder = join(receiver, 'library/logins')
  const path = join(folder, readdirSync(folder)[0])
  const encrypted = read(path)
  assert.doesNotMatch(encrypted, /private-access|private-refresh/)
  assert.ok(!encrypted.includes(read(keyFile)))
  const pair = () => cli(receiver, 'oauth', 'pair', 'demo', keyFile)
  await assert.rejects(pair(), /Aprove/)
  const toml = join(process.env.CODEX_HOME, 'config.toml')
  const claude = join(process.env.CLAUDE_CONFIG_DIR, '.claude.json')
  write(toml, '[mcp_servers.demo]\nurl = "' + url + '"\n')
  write(claude, json({ mcpServers: { demo: config } }))
  for (const agent of ['codex', 'claude']) {
    await cli(receiver, 'access', agent, 'gateway')
    await cli(receiver, 'apply', agent)
  }
  write(path, 'tampered')
  await assert.rejects(pair(), /indisponível/)
  write(path, encrypted)
  assert.equal((await pair()).status, 'paired')
  await assert.rejects(pair(), /existente/)
  const original = read(toml)
  const direct = read(claude)
  const codex = (auth_status) =>
    write(
      join(root, 'codex'),
      `#!/bin/sh
echo '${JSON.stringify([{ name: 'demo', enabled: true, auth_status, transport: { url } }])}'
`,
      0o700,
    )
  write(join(root, 'claude'), '#!/bin/sh\necho "URL: ' + url + '"\necho "Status: Connected"\n', 0o700)
  codex('not_logged_in')
  assert.equal((await cli(receiver, 'reconcile')).logins[0].status, 'unverified')
  assert.equal(read(toml), original)
  allow = true
  codex('oauth')
  await cli(receiver, 'reconcile')
  assert.equal(read(toml), original)
  codex('not_logged_in')
  const issuer = new URL(url).origin
  write(
    join(publisher, 'oauth/demo.json'),
    json({
      access: token,
      refresh: 'private-refresh',
      binding,
      expires: Date.now() - 1,
      resource: url,
      issuer,
      tokenEndpoint: issuer + '/token',
      clientInformation: { client_id: 'fixture' },
    }),
  )
  assert.deepEqual((await cli(publisher, 'sync')).renewalFailures, [])
  assert.equal(token, 'renewed')
  const synced = await cli(receiver, 'sync')
  assert.equal(synced.logins[0].status, 'merged')
  assert.doesNotMatch(read(toml), /mcp_servers.demo/)
  assert.match(read(toml), /mcp_servers.sharingmd/)
  assert.equal(read(claude), direct)
  const backups = join(receiver, 'backups')
  assert.ok(readdirSync(backups).some((dir) => read(join(backups, dir, toml)) === original))
  assert.equal((await cli(receiver, 'reconcile')).logins[0].status, 'paired')
  const confirmed = await cli(receiver, 'oauth', 'confirm-claude', 'demo', url)
  assert.equal(confirmed.agents, 'claude')
  assert.equal(JSON.parse(read(claude)).mcpServers.demo, undefined)
  await cli(publisher, 'oauth', 'unshare', 'demo')
  await cli(publisher, 'sync')
  await cli(receiver, 'sync')
  assert.equal(read(path), null)
  assert.equal((await cli(receiver, 'oauth', 'status', 'demo')).status, 'unavailable')
})
