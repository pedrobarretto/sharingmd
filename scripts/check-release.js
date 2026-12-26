import { macVersion as approvedMacVersion } from './downloads.js'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const dir = mkdtempSync(resolve(tmpdir(), 'sharing-release-'))
const { version } = JSON.parse(readFileSync('package.json'))
const env = { HOME: dir, PATH: process.env.PATH }
const run = (bin, args) => execFileSync(bin, args, { env, encoding: 'utf8' })
const base = 'dist/downloads/'
try {
  run('tar', ['-xzf', base + 'SharingMD-Linux-' + version + '.tar.gz', '-C', dir])
  assert.ok(!readdirSync(base).some((file) => file.endsWith('.zip')))
  const homepage = readFileSync('dist/index.html', 'utf8')
  const portalPage = readFileSync('dist/portal/index.html', 'utf8')
  assert.match(homepage, /href="\/portal\/"[^>]*>\s*Web library/)
  assert.doesNotMatch(homepage + portalPage, /href="http:\/\/(127\.0\.0\.1|localhost)|macOS-.*\.zip/)
  assert.match(portalPage, /rel="manifest" href="\/manifest.webmanifest"/)
  assert.match(portalPage, /<script src="\/theme.js"><\/script>[\s\S]*<link rel="stylesheet"/)
  assert.match(homepage, /<script src="\/head.js"><\/script>[\s\S]*<link rel="stylesheet"/)
  // The page has to be complete without JavaScript, and the strict CSP blocks inline styles and scripts.
  const brief = readFileSync('dist/llms.txt', 'utf8')
  assert.doesNotMatch(homepage + brief, /PROMPT_LOCAL|INSTALL_COMMAND|VERSION/)
  assert.ok(homepage.includes('sharingmd-' + version + '.tgz to a temporary file'))
  assert.doesNotMatch(homepage, / style="|<style|<script(?![^>]*( src=|application\/ld\+json))/)
  JSON.parse(homepage.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])
  for (const file of [
    'LICENSE.txt',
    'head.js',
    'landing.css',
    'sans.woff2',
    'mono.woff2',
    'robots.txt',
    'sitemap.xml',
    'share.png',
    'theme.js',
    'language.js',
    'setup-pt.js',
    'artwork.js',
    'providers.js',
    'providers/registry.json',
    'cloud.js',
    'cloud.css',
    'connector-access.js',
    'memory-graph.js',
    'memory-graph.css',
    'newsreader.woff2',
    'mesh.svg',
    'stream.svg',
    'claude.svg',
    'codex.svg',
  ]) {
    assert.ok(readFileSync('dist/' + file).length)
  }
  const brands = JSON.parse(readFileSync('dist/providers/registry.json'))
  for (const id of new Set([...brands.names, ...Object.values(brands.hosts), ...Object.values(brands.skills), ...Object.values(brands.packages)]))
    assert.ok(readFileSync('dist/providers/' + id + '.png').length)
  for (const theme of ['light', 'dark']) {
    const { width, height } = await sharp('dist/app-' + theme + '.png').metadata()
    assert.equal(width, 320)
    assert.equal(height, width)
  }
  const manifest = JSON.parse(readFileSync('dist/manifest.webmanifest'))
  assert.equal(manifest.start_url, '/portal/')
  assert.equal(manifest.display, 'standalone')
  for (const { src, sizes } of [...manifest.icons, { src: '/apple-touch-icon.png', sizes: '180x180' }]) {
    const { width, height } = await sharp('dist' + src).metadata()
    assert.equal(width + 'x' + height, sizes)
  }
  const macVersion = approvedMacVersion()
  const dmg = 'SharingMD-' + macVersion + '.dmg'
  const sum =
    createHash('sha256')
      .update(readFileSync(base + dmg))
      .digest('hex') +
    '  ' +
    dmg +
    '\n'
  assert.equal(readFileSync(base + dmg + '.sha256', 'utf8'), sum)
  assert.ok(readFileSync(base + 'SHA256SUMS', 'utf8').includes(sum))
  for (const page of [homepage, portalPage, readFileSync('dist/app.js', 'utf8')]) {
    assert.ok(page.includes('href="/downloads/' + dmg + '"'))
    assert.doesNotMatch(page, /Adicionar ao Dock|MAC_VERSION/)
  }
  run('npm', [
    'install',
    '--global',
    '--offline',
    '--prefix',
    dir,
    '--ignore-scripts',
    base + 'sharingmd-' + version + '.tgz',
  ])
  const cli = dir + '/bin/sharingmd'
  // Capture the file passed to the OS browser opener, with no GUI or fixed port.
  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open'
  writeFileSync(dir + '/bin/' + opener, '#!/bin/sh\ncp "$1" "$HOME/opened.html"\n', { mode: 0o700 })
  const app = spawn(cli, ['app'], {
    env: { ...env, PATH: dir + '/bin:' + env.PATH },
  })
  try {
    const [log] = await once(app.stdout, 'data', { signal: AbortSignal.timeout(10000) })
    const url = new URL(log.toString().split(' · ')[1].trim())
    assert.equal(url.hostname, '127.0.0.1')
    assert.match(url.hash, /^#key=[a-f0-9]{64}$/)
    assert.equal((await fetch(url.origin)).status, 200)
    const state = await fetch(url.origin + '/api/state', {
      method: 'POST',
      headers: { 'X-SharingMD': url.hash.slice(5), 'Content-Type': 'application/json' },
      body: '{}',
    })
    assert.equal((await state.json()).desktop, true)
    const exited = once(app, 'exit', { signal: AbortSignal.timeout(10000) })
    const quit = await fetch(url.origin + '/api/quit', {
      method: 'POST',
      headers: { 'X-SharingMD': url.hash.slice(5), 'Content-Type': 'application/json' },
      body: '{}',
    })
    assert.equal(quit.status, 200)
    assert.equal((await exited)[0], 0)
    assert.ok(readFileSync(dir + '/opened.html', 'utf8').includes(url.href))
  } finally {
    app.kill()
  }
  for (const root of [dir + '/SharingMD', dir + '/lib/node_modules/sharingmd']) {
    const path = root + '/src/cli.js'
    const server = spawn(process.execPath, [path, 'web', '--port', '0'], { env })
    try {
      const [log] = await once(server.stdout, 'data')
      const url = new URL(log.toString().split(' · ')[1].trim())
      for (const file of [
        '/',
        '/icons.js',
        '/app.js',
        '/language.js',
        '/gateway-ui.js',
        '/catalog.js',
        '/providers.js',
        '/providers/registry.json',
        '/providers/figma.png',
        '/usage-ui.js',
        '/memory-graph.js',
        '/memory-graph.css',
        '/inter.woff2',
        '/style.css',
      ])
        assert.equal((await fetch(url.origin + file)).status, 200)
      const state = await fetch(url.origin + '/api/state', {
        method: 'POST',
        headers: { 'X-SharingMD': url.hash.slice(5), 'Content-Type': 'application/json' },
        body: '{}',
      })
      assert.equal(state.status, 200)
    } finally {
      server.kill()
    }
  }
  const client = new Client({ name: 'sharingmd-release', version })
  await client.connect(new StdioClientTransport({ command: cli, args: ['mcp'], env }))
  try {
    assert.equal((await client.listTools()).tools.length, 3)
  } finally {
    await client.close()
  }
  assert.equal(JSON.parse(run(cli, ['status'])).agents.length, 2)
  assert.equal(JSON.parse(run(cli, ['usage'])).files, 0)
  assert.ok(JSON.parse(run(cli, ['connectors'])).some(({ id }) => id === 'github'))
  run(cli, ['apply', 'codex'])
  const gateway = new Client({ name: 'gateway-release', version })
  await gateway.connect(new StdioClientTransport({ command: cli, args: ['gateway', 'codex'], env }))
  try {
    assert.deepEqual(
      (await gateway.listTools()).tools.map((tool) => tool.name).sort(),
      ['read_memory', 'read_skill', 'save_memory', 'search_memories', 'search_skills'],
    )
    const skills = await gateway.callTool({ name: 'search_skills', arguments: {} })
    assert.deepEqual(JSON.parse(skills.content[0].text), { total: 0, items: [] })
    const result = await gateway.callTool({ name: 'search_memories', arguments: {} })
    assert.equal(JSON.parse(result.content[0].text).total, 0)
    assert.equal(JSON.parse(run(cli, ['activity'])).totals.calls, 2)
  } finally {
    await gateway.close()
  }
  console.log('CLI, assets, MCP, gateway and packaged app backends OK')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
