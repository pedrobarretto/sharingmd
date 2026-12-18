import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { hostname, platform } from 'node:os'
import { randomBytes } from 'node:crypto'
import { catalog, library, locked, pinMemory, remove, save } from './store.js'
import {
  agents,
  apply,
  status,
  importSkill,
  discoverSkills,
  discoverServers,
  previewServer,
} from './agents.js'
import { access, saveAccess } from './access.js'
import { toolList } from './tool-list.js'
import { activity, clearActivity } from './activity.js'
import { discoverMemories, importMemories } from './memory-import.js'
import { usage } from './usage.js'
import { installedServers, installedStatus, removeInstalled } from './installed.js'
import { device, devices, requestRemoval } from './devices.js'
import { sync, syncInfo } from './sync.js'

const files = {
  '/': ['public/index.html', 'text/html'],
  '/gateway-ui.js': ['public/gateway-ui.js', 'text/javascript'],
  '/memory-graph.js': ['public/memory-graph.js', 'text/javascript'],
  '/memory-graph.css': ['public/memory-graph.css', 'text/css'],
  '/app.js': ['public/app.js', 'text/javascript'],
  '/artwork.js': ['public/artwork.js', 'text/javascript'],
  '/theme.js': ['public/theme.js', 'text/javascript'],
  '/language.js': ['public/language.js', 'text/javascript'],
  '/style.css': ['public/style.css', 'text/css'],
  '/icon.svg': ['assets/icon.svg', 'image/svg+xml'],
  '/icons.js': ['node_modules/lucide/dist/umd/lucide.min.js', 'text/javascript'],
  '/inter.woff2': [
    'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
    'font/woff2',
  ],
  '/mono.woff2': [
    'node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
    'font/woff2',
  ],
}

async function api(url, data, desktop) {
  switch (url) {
    case '/api/state': {
      const items = catalog()
      return {
        ...items,
        library,
        desktop,
        access: access(),
        machine: hostname(),
        os: platform(),
        sync: await syncInfo(),
        agents: Object.keys(agents).map((key) => status(key, items)),
        available: discoverSkills(),
        servers: discoverServers(),
        installed: installedServers(),
        device: device(),
        devices: devices(),
      }
    }
    case '/api/tools':
      return toolList(data.key)
    case '/api/access':
      return saveAccess(data)
    case '/api/save':
      return save(data)
    case '/api/pin':
      return pinMemory(data)
    case '/api/remove':
      return remove(data)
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
    case '/api/import':
      return importSkill(data.key, data.id)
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

export function start(port, desktop = false) {
  const token = randomBytes(32).toString('hex')
  let analyzing = false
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
      if (req.method === 'GET' && Object.hasOwn(files, req.url)) {
        const [file, type] = files[req.url]
        const raw = readFileSync(new URL('../' + file, import.meta.url))
        res.writeHead(200, { 'Content-Type': type })
        res.end(raw)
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
      if (req.url === '/api/sync') result = await sync(body.remote)
      else if (req.url === '/api/activity') result = await activity(body)
      else if (req.url === '/api/clearActivity') clearActivity()
      else if (req.url === '/api/installedStatus') result = await installedStatus()
      else if (req.url === '/api/usage') {
        if (analyzing) throw Error('Uma análise já está em andamento.')
        analyzing = true
        try {
          result = await usage(body)
        } finally {
          analyzing = false
        }
      } else result = await locked(() => api(req.url, body, desktop))
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(result ?? {}))
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: e.message }))
    }
  })
  server.sessionToken = token
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}
