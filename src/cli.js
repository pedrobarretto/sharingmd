#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { json as readJSON } from 'node:stream/consumers'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

process.umask(0o077)
const {
  values,
  positionals: [command = 'web', arg, id, file],
} = parseArgs({
  allowPositionals: true,
  options: {
    confirm: { type: 'string' },
    home: { type: 'string' },
    port: { type: 'string' },
    'dry-run': { type: 'boolean' },
    project: { type: 'string' },
    device: { type: 'string' },
    watch: { type: 'boolean' },
    keep: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
})
if (values.home) process.env.SHARINGMD_HOME = resolve(values.home)
const { catalog, getItem, library, locked, save, search } = await import('./store.js')
const { agents, apply, discoverSkills, discoverServers, previewServer, importSkills, status } =
  await import('./agents.js')
const { sync, syncInfo } = await import('./sync.js')
const { bundled } = await import('./bundled.js')

async function execute() {
  const dashboard = `  sharingmd app                       Iniciar e abrir no navegador
  sharingmd web [--port 4317]        Abrir o painel local (padrão)
`
  if (values.help || command === 'help')
    return `SharingMD · Claude Code + Codex

${bundled ? '' : dashboard}  sharingmd usage [7|30] [all|claude|codex] [MCP]  Analisar sessões locais
  sharingmd activity [7|30] [all|claude|codex] [MCP]  Ver chamadas do gateway
  sharingmd access claude|codex [direct|gateway]  Ver ou escolher o modo de conexão
  sharingmd gateway claude|codex      Servir MCPs aprovados por stdio
  sharingmd probe AGENTE ID VERSÃO   Listar ferramentas de um MCP aprovado sem chamá-las
  sharingmd oauth list                Ver o estado e a validade de cada login
  sharingmd oauth login|logout|status ID [ORIGEM]  Autorizar um MCP HTTP
  sharingmd oauth share|unshare ID    Iniciar ou parar o compartilhamento criptografado
  sharingmd oauth pair ID ARQUIVO     Parear com uma chave privada após sincronizar
  sharingmd reconcile                 Mesclar conexões sem login no gateway verificado
  sharingmd status                    Ver biblioteca e agentes
  sharingmd connectors                Listar conectores oficiais
  sharingmd connector ID [--dry-run]  Adicionar um MCP à biblioteca
  sharingmd install ORIGEM            Revisar uma skill do GitHub ou de uma URL HTTPS
  sharingmd install ORIGEM --confirm VERSÃO  Instalar a versão revisada
  sharingmd discover                  Listar skills locais disponíveis
  sharingmd import claude|codex ID    Copiar uma skill para a biblioteca
  sharingmd servers                   Listar MCPs pessoais disponíveis
  sharingmd import-mcp claude|codex ID  Importar MCP (prévia com --dry-run)
  sharingmd installed [status]        Listar MCPs dos agentes neste e nos outros dispositivos
  sharingmd remove-mcp claude|codex ID [--project PASTA] [--device NOME]  Remover um MCP do agente
  sharingmd import-memories --dry-run  Revisar memórias de Claude Code e Codex
  sharingmd import-memories           Copiar seleção (lista JSON de chaves via stdin)
  sharingmd add memories ID ARQUIVO   Importar uma memória Markdown
  sharingmd add mcps ID ARQUIVO       Importar uma definição JSON
  sharingmd add skills ID ARQUIVO     Adicionar um SKILL.md
  sharingmd search [TEXTO]            Buscar memórias
  sharingmd read ID                   Ler uma memória
  sharingmd apply claude|codex|all    Instalar ou atualizar integrações
  sharingmd disconnect claude|codex|all
  sharingmd sync [REMOTO] [--watch]   Sincronizar com Git (--watch repete a cada minuto)
  sharingmd sync --keep local|remote  Resolver um conflito com a versão daqui ou a do repositório
  sharingmd mcp [claude|codex]        Servir memórias e skills aplicadas ao agente por stdio

Use --dry-run em apply e disconnect. Use --home PASTA para isolar os dados.
Biblioteca: ${library}`
  if (command === 'web' || command === 'app') {
    if (bundled)
      throw Error('A CLI do app para Mac não inclui o painel no navegador. Abra o SharingMD em Aplicativos ou veja sharingmd --help.')
    const { start } = await import('./web.js')
    const desktop = command === 'app'
    const server = await start(Number(values.port ?? (desktop ? 0 : 4317)), desktop)
    const url = 'http://127.0.0.1:' + server.address().port + '/#key=' + server.sessionToken
    if (desktop) {
      // Keep the private link out of process arguments on shared machines.
      const temp = mkdtempSync(resolve(tmpdir(), 'sharingmd-'))
      const link = resolve(temp, 'open.html')
      writeFileSync(link, `<meta http-equiv="refresh" content="0;url=${url}">`)
      const cleanup = () => rmSync(temp, { force: true, recursive: true })
      server.once('close', cleanup)
      setTimeout(cleanup, 30000).unref()
      execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [link], (error) => {
        if (error) console.error('Abra manualmente o endereço acima no navegador.')
      })
    }
    return 'SharingMD · ' + url
  }
  if (command === 'install') {
    const { installSkill } = await import('./skill-install.js')
    return installSkill({ source: arg, confirm: values['dry-run'] ? undefined : values.confirm })
  }
  if (command === 'connectors' || command === 'connector') {
    const { connectors, addConnector } = await import('./official-connectors.js')
    if (command === 'connectors') return connectors
    return locked(() => addConnector(arg, values['dry-run']))
  }
  if (command === 'import') {
    await importSkills([{ key: arg, id }])
    return id
  }
  if (command === 'import-memories') {
    const { discoverMemories, importMemories } = await import('./memory-import.js')
    if (values['dry-run']) return locked(discoverMemories)
    if (process.stdin.isTTY) throw Error('Use --dry-run para revisar e envie as chaves selecionadas via stdin.')
    const keys = await readJSON(process.stdin)
    return locked(() => importMemories(keys))
  }
  if (command === 'probe') return (await import('./reconcile.js')).probe(arg, id, file)
  if (command === 'gateway') {
    const { gatewayAccess } = await import('./access.js')
    gatewayAccess(arg)
    return (await import('./gateway.js')).serveGateway(arg)
  }
  if (command === 'sync' && values.watch) {
    // Keep a server in step with the other devices, including their removal requests.
    // When a service manager asks it to stop, finish the current sync first.
    const stop = new AbortController()
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop.abort())
    while (!stop.signal.aborted) {
      try {
        const result = await sync(arg)
        for (const r of result.removals ?? [])
          console.log(new Date().toISOString(), r.status === 'removed' ? 'MCP removido' : 'Remoção recusada', r.agent, r.name, r.reason ?? '')
      } catch (error) {
        console.error(new Date().toISOString(), error.message)
      }
      await delay(60000, null, { signal: stop.signal }).catch(() => {})
    }
    return
  }
  if (command === 'sync') {
    if (values.keep !== undefined && !['local', 'remote'].includes(values.keep))
      throw Error('Use --keep local ou --keep remote.')
    return sync(arg, { keep: values.keep })
  }
  if (command === 'reconcile') return { logins: await (await import('./reconcile.js')).reconcileAll() }
  if (command === 'oauth' && ['verify', 'reconcile', 'confirm-codex', 'confirm-claude'].includes(arg))
    return (await import('./reconcile.js')).reconcile(id, file, arg, { details: arg === 'verify' })
  if (command === 'oauth' && arg === 'login-app')
    return (await import('./oauth.js')).appLogin(id, file, (event) => console.log(JSON.stringify(event)))
  if (command === 'oauth') {
    const { logins, oauthCommand } = await import('./oauth.js')
    const result = await oauthCommand(arg, id, file)
    if (arg === 'share' && logins().some((login) => login.id === id && !login.renews))
      console.error('Este login não se renova. Os outros dispositivos perdem o acesso quando ele expirar.')
    return result
  }
  if (command === 'activity')
    return (await import('./activity.js')).activity({ days: Number(arg ?? 7), agent: id, server: file })
  if (command === 'usage') {
    const { usage } = await import('./usage.js')
    return usage({ days: Number(arg ?? 7), agent: id, server: file })
  }
  if (command === 'mcp') return (await import('./mcp.js')).serveMcp(arg)
  if (command === 'installed') {
    const { installedServers, installedStatus } = await import('./installed.js')
    if (arg === 'status') return installedStatus()
    const { device, devices } = await import('./devices.js')
    return locked(() => ({ device: device(), ...installedServers(), devices: devices() }))
  }
  return locked(async () => {
    switch (command) {
      case 'access': {
        const { access, agentId, saveAccess } = await import('./access.js')
        const previous = access()[agentId.parse(arg)]
        if (!id) return previous
        if (!['direct', 'gateway'].includes(id)) throw Error('Escolha direct ou gateway.')
        const settings = { ...previous, gateway: id === 'gateway' }
        if (!values['dry-run']) saveAccess({ key: arg, settings, previous })
        return { settings, next: 'sharingmd apply ' + arg + ' --dry-run' }
      }
      case 'status': {
        const items = catalog()
        return {
          library,
          counts: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v.length])),
          agents: Object.keys(agents).map((key) => status(key, items)),
          sync: await syncInfo(),
        }
      }
      case 'discover':
        return discoverSkills()
      case 'servers':
        return discoverServers()
      case 'import-mcp': {
        const data = previewServer(arg, id)
        return values['dry-run'] ? data : save({ kind: 'mcps', id, data }).id
      }
      case 'remove-mcp':
        if (values.device) {
          const { findDevice, requestRemoval } = await import('./devices.js')
          const request = { device: values.device, agent: arg, name: id, project: values.project ?? null }
          if (values['dry-run']) return { device: findDevice(values.device).name, ...request }
          return { ...requestRemoval(request), next: 'sharingmd sync' }
        }
        return (await import('./installed.js')).removeInstalled(
          { agent: arg, name: id, project: values.project ? resolve(values.project) : null },
          values['dry-run'],
        )
      case 'add': {
        const source = readFileSync(file, 'utf8')
        const title = /^# ([^\r\n]+)\r?\n/.exec(source)
        const data =
          arg === 'memories'
            ? { title: title?.[1] || id, body: source.slice(title?.[0].length || 0) }
            : arg === 'mcps'
              ? JSON.parse(source)
              : source
        return save({ kind: arg, id, data }).id
      }
      case 'search':
        return search(arg)
      case 'read':
        return getItem('memories', arg) ?? 'Memória não encontrada.'
      case 'apply':
      case 'disconnect': {
        const keys = arg === 'all' ? Object.keys(agents) : [arg]
        if (keys.length > 1 && !values['dry-run']) {
          for (const key of keys) apply(key, command === 'disconnect', true)
        }
        return Object.fromEntries(
          keys.map((key) => [key, apply(key, command === 'disconnect', values['dry-run'])]),
        )
      }
      default:
        throw Error('Comando desconhecido. Veja sharingmd --help.')
    }
  })
}
try {
  const result = await execute()
  if (result !== undefined) console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
