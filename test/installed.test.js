import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'sharingmd-installed-'))
after(() => rmSync(root, { force: true, recursive: true }))
process.env.HOME = root
process.env.SHARINGMD_HOME = join(root, 'home')
process.env.CLAUDE_CONFIG_DIR = join(root, '.claude')
process.env.CODEX_HOME = join(root, '.codex')
const bin = join(root, 'bin')
process.env.PATH = bin + ':' + process.env.PATH
const { read, write, json } = await import('../src/store.js')
const { installedServers, installedStatus, removeInstalled, withoutTable, redactArgs } = await import(
  '../src/installed.js'
)

const claudeFile = join(process.env.CLAUDE_CONFIG_DIR, '.claude.json')
const codexFile = join(process.env.CODEX_HOME, 'config.toml')
const project = join(root, 'app')
mkdirSync(project)

const codexToml = `model = "o3"

# SharingMD begin
[mcp_servers.sharingmd]
command = "node"
args = ["cli.js", "mcp", "codex"]
# SharingMD end

[mcp_servers.expo]
url = "https://mcp.expo.dev/mcp?token=private"

[mcp_servers.expo.tools.search]
enabled = false

# Trusted folders
[projects."/work"]
trust_level = "trusted"

[mcp_servers.playwright]
command = "npx"
args = ["-y", "@playwright/mcp", "--api-key", "private-value"]
`

function setup() {
  write(
    claudeFile,
    json({
      numStartups: 3,
      mcpServers: {
        sharingmd: { type: 'stdio', command: 'node', args: ['cli.js', 'mcp', 'claude'] },
        docs: { type: 'stdio', command: 'docs-mcp', args: ['--token=abc'], env: { KEY: 'literal' } },
      },
      projects: {
        [project]: { allowedTools: [], mcpServers: { expo: { type: 'http', url: 'https://mcp.expo.dev/mcp' } } },
      },
    }),
  )
  write(codexFile, codexToml)
  write(
    join(process.env.SHARINGMD_HOME, 'claude.json'),
    json({ servers: { sharingmd: { type: 'stdio', command: 'node', args: ['cli.js', 'mcp', 'claude'] } } }),
  )
  write(
    join(process.env.SHARINGMD_HOME, 'codex.json'),
    json({
      toml: '# SharingMD begin\n[mcp_servers.sharingmd]\ncommand = "node"\nargs = ["cli.js", "mcp", "codex"]\n# SharingMD end',
    }),
  )
}

test('lists local and remote servers from every scope without secrets', () => {
  setup()
  const { servers, errors } = installedServers()
  assert.deepEqual(errors, [])
  const summary = servers.map(({ agent, name, project: p, remote, managed, summary: s }) => [
    agent,
    name,
    p,
    remote,
    managed,
    s,
  ])
  assert.deepEqual(summary, [
    ['claude', 'docs', null, false, false, 'docs-mcp --token=•••'],
    ['claude', 'sharingmd', null, false, true, 'node cli.js mcp claude'],
    ['claude', 'expo', project, true, false, 'https://mcp.expo.dev/mcp'],
    ['codex', 'expo', null, true, false, 'https://mcp.expo.dev/mcp'],
    ['codex', 'playwright', null, false, false, 'npx -y @playwright/mcp --api-key •••'],
    ['codex', 'sharingmd', null, false, true, 'node cli.js mcp codex'],
  ])
  assert.doesNotMatch(JSON.stringify(servers), /private|literal|=abc/)
  // Fixed in InstalledTests.swift too: the Mac app on another device checks the same digest.
  assert.equal(servers[2].fingerprint, '24157863e7c94f738ceeb33fa539500e1f22626813f3e003ab94049ee6e43d5f')
})

test('removes a project-scoped Claude server and keeps the rest of the file', () => {
  setup()
  const expo = installedServers().servers.find((s) => s.agent === 'claude' && s.name === 'expo')
  assert.throws(() => removeInstalled({ ...expo, fingerprint: 'stale' }), /mudou/)
  const result = removeInstalled(expo)
  const document = JSON.parse(read(claudeFile))
  assert.deepEqual(document.projects[project], { allowedTools: [], mcpServers: {} })
  assert.equal(document.numStartups, 3)
  assert.equal(document.mcpServers.docs.env.KEY, 'literal')
  assert.ok(read(result.backup).includes('mcp.expo.dev'))
  assert.throws(() => removeInstalled({ agent: 'claude', name: 'sharingmd' }), /gerenciado/)
  assert.throws(() => removeInstalled({ agent: 'claude', name: 'expo', project }), /não encontrado/)
})

test('removes a Codex table with its subtables and keeps comments and the SharingMD block', () => {
  setup()
  const dry = removeInstalled({ agent: 'codex', name: 'expo' }, true)
  assert.equal(dry.file, codexFile)
  assert.equal(read(codexFile), codexToml)
  removeInstalled({ agent: 'codex', name: 'expo' })
  assert.equal(
    read(codexFile),
    codexToml.replace(
      '[mcp_servers.expo]\nurl = "https://mcp.expo.dev/mcp?token=private"\n\n[mcp_servers.expo.tools.search]\nenabled = false\n\n',
      '',
    ),
  )
  removeInstalled({ agent: 'codex', name: 'playwright' })
  assert.ok(read(codexFile).endsWith('trust_level = "trusted"\n'))
  assert.throws(() => removeInstalled({ agent: 'codex', name: 'sharingmd' }), /gerenciado/)
  assert.ok(readdirSync(join(process.env.SHARINGMD_HOME, 'backups')).length >= 2)
})

test('leaves unusual TOML layouts to the Codex CLI', () => {
  assert.equal(withoutTable('mcp_servers.expo = { url = "u" }\n', 'expo'), undefined)
  assert.equal(withoutTable('[mcp_servers]\nexpo = { url = "u" }\n', 'expo'), undefined)
  assert.equal(
    withoutTable('[mcp_servers."expo"]\nurl = "u"\n\n[mcp_servers.other]\nurl = "v"\n', 'expo'),
    '[mcp_servers.other]\nurl = "v"\n',
  )
  write(codexFile, '[mcp_servers]\nexpo = { url = "u" }\n')
  assert.throws(() => removeInstalled({ agent: 'codex', name: 'expo' }), /codex mcp remove expo/)
})

test('redacts secret-looking arguments', () => {
  assert.deepEqual(redactArgs(['--api-key', 'x', '--port', '3000', '--auth=y', 'https://a.dev/m?k=1']), [
    '--api-key',
    '•••',
    '--port',
    '3000',
    '--auth=•••',
    'https://a.dev/m',
  ])
})

test('reads login status from each agent CLI without returning its output', async () => {
  setup()
  mkdirSync(bin, { recursive: true })
  writeFileSync(
    join(bin, 'claude'),
    '#!/bin/sh\n[ "$(pwd -P)" = "$(cd \'' + project + '\' && pwd -P)" ] || exit 3\nprintf "expo:\\n  Status: ⚠ Needs authentication\\n  URL: https://mcp.expo.dev/mcp\\n"\n',
    { mode: 0o755 },
  )
  writeFileSync(
    join(bin, 'codex'),
    '#!/bin/sh\necho \'[{"name":"expo","auth_status":"o_auth","transport":{"url":"x"}}]\'\n',
    { mode: 0o755 },
  )
  assert.deepEqual(await installedStatus(), {
    ['claude/' + project + '/expo']: 'signed-out',
    'codex//expo': 'connected',
  })
})
