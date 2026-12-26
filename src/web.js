import { createServer } from 'node:http'
import { readFileSync, statSync } from 'node:fs'
import { hostname, platform } from 'node:os'
import { createHash, randomBytes } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { catalog, getItem, library, locked, pinMemory, remove, restore, save } from './store.js'
import {
  agents,
  apply,
  status,
  importSkills,
  discoverSkills,
  discoverServers,
  previewServer,
} from './agents.js'
import { access, saveAccess } from './access.js'
import { toolList, toolSizes } from './tool-list.js'
import { activity, clearActivity } from './activity.js'
import { discoverMemories, importMemories } from './memory-import.js'
import { connectors, addConnector, addConnectors } from './official-connectors.js'
import { installSkill } from './skill-install.js'
import { createUsageReader } from './usage.js'
import { installedServers, installedStatus, removeInstalled } from './installed.js'
import { device, devices, requestRemoval } from './devices.js'
import { checkRemote, conflicts, sync, syncInfo } from './sync.js'

import registry from '../assets/providers/registry.json' with { type: 'json' }
import catalogSkills from '../assets/providers/skills.json' with { type: 'json' }

const files = {
  ...Object.fromEntries(registry.names.map((id) => ['/providers/' + id + '.png', ['assets/providers/' + id + '.png', 'image/png']])),
  '/providers.js': ['public/providers.js', 'text/javascript'],
  '/providers/registry.json': ['assets/providers/registry.json', 'application/json'],
  '/': ['public/index.html', 'text/html'],
  '/catalog.js': ['public/catalog.js', 'text/javascript'],
  '/local.js': ['public/local.js', 'text/javascript'],
  '/servers-ui.js': ['public/servers-ui.js', 'text/javascript'],
  '/sync-ui.js': ['public/sync-ui.js', 'text/javascript'],
  '/usage-ui.js': ['public/usage-ui.js', 'text/javascript'],
  '/gateway-ui.js': ['public/gateway-ui.js', 'text/javascript'],
  '/charts.js': ['public/charts.js', 'text/javascript'],
  '/memory-graph.js': ['public/memory-graph.js', 'text/javascript'],
  '/memory-graph.css': ['public/memory-graph.css', 'text/css'],
  '/app.js': ['public/app.js', 'text/javascript'],
  '/artwork.js': ['public/artwork.js', 'text/javascript'],
  '/theme.js': ['public/theme.js', 'text/javascript'],
  '/language.js': ['public/language.js', 'text/javascript'],
  '/style.css': ['public/style.css', 'text/css'],
  '/local.css': ['public/local.css', 'text/css'],
  '/icon.svg': ['assets/icon.svg', 'image/svg+xml'],
  '/icons.js': [icons, 'text/javascript'],
  '/inter.woff2': [
    'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
    'font/woff2',
  ],
  '/mono.woff2': [
    'node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
    'font/woff2',
  ],
}

const read = (file) => readFileSync(new URL('../' + file, import.meta.url))
// These bring the MCP SDK along. Load it after the dashboard is up, not before.
const oauth = () => import('./oauth.js')
const reconcile = () => import('./reconcile.js')
const context = () => import('./context-cost.js')
const compress = promisify(gzip)

// The dashboard uses a few dozen of Lucide's icons. Send only those its files mention, not the whole set.
function icons() {
  const context = {}
  runInNewContext(read('node_modules/lucide/dist/umd/lucide.min.js').toString(), context)
  const all = context.lucide.icons
  const used = {}
  for (const [file] of Object.values(files)) {
    if (!/^public.*\.(js|html)$/.test(file)) continue
    for (const [, name] of read(file).toString().matchAll(/['"`]([a-z][a-z0-9]*(?:-[a-z0-9]+)*)['"`]/g)) {
      const key = name.replace(/(?:^|-)(.)/g, (_, letter) => letter.toUpperCase())
      if (Object.hasOwn(all, key)) used[key] = all[key]
    }
  }
  return Buffer.from('window.lucide=' + JSON.stringify({ icons: used }))
}

const assets = new Map()
async function asset(url) {
  const [source, type] = files[url]
  const stamp = typeof source === 'function' || statSync(new URL('../' + source, import.meta.url)).mtimeMs
  const saved = assets.get(url)
  if (saved?.stamp === stamp) return saved
  const raw = typeof source === 'function' ? source() : read(source)
  const entry = {
    stamp,
    type,
    raw,
    zipped: (type.startsWith('font/') || type === 'image/png') ? null : await compress(raw),
    tag: '"' + createHash('sha256').update(raw).digest('base64url').slice(0, 22) + '"',
  }
  assets.set(url, entry)
  return entry
}

async function state(desktop) {
  const [{ logins }, { contextCost }] = await Promise.all([oauth(), context()])
  // Git has its own locks. Reading it outside ours keeps agents from waiting on the dashboard.
  const [sync, rest] = await Promise.all([
    syncInfo(),
    locked(() => {
      const items = catalog()
      return {
        ...items,
        connectors,
        catalogSkills,
        library,
        desktop,
        access: access(),
        machine: hostname(),
        os: platform(),
        agents: Object.keys(agents).map((key) => status(key, items)),
        context: Object.fromEntries(Object.keys(agents).map((key) => [key, contextCost(key, items.skills)])),
        available: discoverSkills(),
        servers: discoverServers(),
        logins: logins(),
        installed: installedServers(),
        device: device(),
        devices: devices(),
      }
    }),
  ])
  return { ...rest, sync }
}

async function api(url, data) {
  switch (url) {
    case '/api/connector':
      return data.ids === undefined ? addConnector(data.id) : addConnectors(data.ids)
    case '/api/tools':
      return toolList(data.key)
    case '/api/toolSizes':
      return toolSizes(data.key)
    case '/api/access':
      return saveAccess(data)
    case '/api/save':
      return save(data)
    case '/api/pin':
      return pinMemory(data)
    case '/api/remove':
      return remove(data)
    case '/api/restore':
      return restore(data)
    case '/api/preview':
      return previewServer(data.key, data.id)
    case '/api/memoryPreview':
      return discoverMemories()
    case '/api/importMemories':
      return importMemories(data.keys)
    case '/api/removeInstalled':
      return removeInstalled(data)
    case '/api/requestRemoval':
      return requestRemoval(data)
    case '/api/apply':
      return apply(
        data.key,
        data.disconnect === true,
        false,
        data.disconnect ? undefined : (data.revision ?? ''),
      )
    default:
      throw Error('Rota inválida.')
  }
}

// The page first gets the address to open, then waits for the outcome. One sign-in per server.
const signIns = new Map()
async function signIn({ id, url }) {
  const { appLogin } = await oauth()
  signIns.get(id)?.stop.abort()
  const stop = new AbortController()
  const address = Promise.withResolvers()
  const outcome = Promise.withResolvers()
  signIns.set(id, { stop, outcome: outcome.promise })
  appLogin(
    id,
    url,
    (event) => {
      address.resolve(event)
      if (!event.authorize) outcome.resolve(event)
    },
    stop.signal,
  )
  return address.promise
}

// Logins take their own locks and can wait for another computer.
async function loginAction(url, { id, url: address, key, details }) {
  const { oauthCommand } = await oauth()
  switch (url) {
    case '/api/login':
      return signIn({ id, url: address })
    case '/api/loginResult':
      return signIns.get(id)?.outcome
    case '/api/cancelLogin':
      return signIns.get(id)?.stop.abort()
    case '/api/checkLogin':
      return (await reconcile()).reconcile(id, address, 'verify', { details: details === true })
    case '/api/shareLogin':
      return oauthCommand('share', id, address)
    case '/api/unshareLogin':
      return oauthCommand('unshare', id)
    case '/api/pairLogin':
      return oauthCommand('pair', id, key)
    case '/api/logout':
      return oauthCommand('logout', id)
  }
}

export function start(port, desktop = false) {
  const token = randomBytes(32).toString('hex')
  const usage = createUsageReader()
  let step = null
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
    )
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const host = req.headers.host
    if (
      !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)
    ) {
      res.writeHead(403).end()
      return
    }
    try {
      const zip = /\bgzip\b/.test(req.headers['accept-encoding'])
      if (req.method === 'GET' && Object.hasOwn(files, req.url)) {
        const { type, raw, zipped, tag } = await asset(req.url)
        // Browsers keep these files but ask before each use, so an update shows up at once.
        res.setHeader('Cache-Control', 'no-cache')
        res.setHeader('ETag', tag)
        res.setHeader('Vary', 'Accept-Encoding')
        if (req.headers['if-none-match'] === tag) {
          res.writeHead(304).end()
          return
        }
        if (zip && zipped) res.setHeader('Content-Encoding', 'gzip')
        res.writeHead(200, { 'Content-Type': type })
        res.end(zip && zipped ? zipped : raw)
        return
      }
      if (
        req.method !== 'POST' ||
        req.headers['x-sharingmd'] !== token ||
        req.headers['content-type'] !== 'application/json'
      ) {
        res.writeHead(403).end()
        return
      }
      if (desktop && req.url === '/api/quit') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}')
        server.close()
        return
      }
      let raw = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > 1024 * 1024) throw Error('Conteúdo muito grande.')
      }
      const body = JSON.parse(raw)
      let result
      // Session history is independent of the library. Don't block MCP writes during a scan.
      if (req.url === '/api/state') result = await state(desktop)
      else if (req.url === '/api/install') result = await installSkill(body)
      else if (req.url === '/api/import') {
        const single = body.items === undefined
        const items = await importSkills(single ? [body] : body.items)
        result = single ? await locked(() => getItem('skills', body.id)) : { items }
      } else if (req.url === '/api/sync') {
        result = await sync(body.remote, { keep: body.keep, onStep: (name) => (step = name) }).finally(
          () => (step = null),
        )
      } else if (req.url === '/api/syncStep') result = { step }
      else if (req.url === '/api/conflicts') result = await conflicts()
      else if (req.url === '/api/activity') result = await activity(body)
      else if (req.url === '/api/clearActivity') clearActivity()
      else if (req.url === '/api/checkRemote') result = await checkRemote()
      else if (req.url === '/api/probe') result = await (await reconcile()).probe(body.agent, body.id, body.version)
      else if (req.url === '/api/installedStatus') result = await installedStatus()
      else if (/^\/api\/(\w*Login|login\w*|logout)$/.test(req.url)) result = await loginAction(req.url, body)
      else if (req.url === '/api/usage') result = await usage(body)
      else result = await locked(() => api(req.url, body))
      const text = JSON.stringify(result ?? {})
      // Worth it when the dashboard is opened through an SSH tunnel.
      const packed = zip && text.length > 4096 && (await compress(text))
      if (packed) res.setHeader('Content-Encoding', 'gzip')
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(packed || text)
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: e.message, conflict: !!e.conflicts }))
    }
  })
  server.sessionToken = token
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      resolve(server)
      Promise.all([oauth(), context()]).catch(() => {})
    })
  })
}
