import { errorMessage, tr, locale, languagePicker, localizePage } from './language.js'
import { artwork } from './artwork.js'

const $ = (selector) => document.querySelector(selector)
const online = document.body.hasAttribute('data-portal')
if (!online) localizePage()
let portal
if (!online && location.hash.startsWith('#key=')) {
  sessionStorage.session = location.hash.slice(5)
  history.replaceState(null, '', '/')
}
const session = !online && sessionStorage.session
const modal = $('#modal')
const kinds = ['memories', 'skills', 'mcps']
const names = {
  home: tr('Visão geral', 'Overview'),
  gateway: 'Gateway',
  graph: tr('Grafo de memórias', 'Memory graph'),
  usage: tr('Uso', 'Usage'),
  memories: tr('Memórias', 'Memories'),
  skills: 'Skills',
  mcps: tr('Servidores MCP', 'MCP servers'),
  agents: tr('Agentes', 'Agents'),
  sync: tr('Sincronização', 'Sync'),
  import: tr('Importar skills', 'Import skills'),
}
const singular = { memories: tr('Memória', 'Memory'), skills: 'Skill', mcps: tr('Servidor MCP', 'MCP server') }
const icons = {
  home: 'layout-dashboard',
  gateway: 'waypoints',
  graph: 'network',
  usage: 'chart-column',
  memories: 'notebook-text',
  skills: 'layers',
  mcps: 'server',
  agents: 'bot',
  sync: 'refresh-cw',
  import: 'download',
}
const subtitles = {
  gateway: tr('Escolha o que cada agente pode usar e acompanhe as chamadas MCP neste dispositivo.', 'Choose what each agent can use and monitor MCP calls on this device.'),
  graph: tr('Explore as conexões entre as memórias da sua biblioteca.', 'Explore connections between memories in your library.'),
  usage: tr('Veja quais skills e ferramentas MCP os agentes usam neste dispositivo.', 'See which skills and MCP tools your agents use on this device.'),
  home: tr('Gerencie o contexto compartilhado entre seus agentes.', 'Manage context shared across your agents.'),
  memories: tr('Notas em Markdown que seus agentes podem consultar e atualizar.', 'Markdown notes your agents can read and update.'),
  skills: tr('Instruções, scripts e recursos reutilizáveis entre agentes.', 'Reuse instructions, scripts, and resources across agents.'),
  mcps: tr('Compartilhe configurações de ferramentas e mantenha as credenciais locais.', 'Share tool settings and keep credentials local.'),
  agents: tr('Revise e aplique a biblioteca em cada agente deste dispositivo.', 'Review and apply your library to each agent on this device.'),
  sync: tr('Use um repositório Git privado para manter seus dispositivos em dia.', 'Use a private Git repository to keep your devices in sync.'),
  import:
    tr('Escolha quais pastas locais copiar para a biblioteca. Revise scripts e arquivos antes de compartilhar.', 'Choose local folders to copy into your library. Review scripts and files before sharing.'),
}
if (online) {
  delete names.import
  delete names.usage
  delete names.gateway
  names.home = tr('Minha biblioteca', 'My library')
  names.agents = tr('Conectar agentes', 'Connect agents')
  names.sync = tr('Transferir arquivos', 'Transfer files')
  icons.sync = 'files'
  subtitles.home = tr('Acesse suas memórias, skills e servidores MCP em qualquer navegador.', 'Access memories, skills, and MCP servers from any browser.')
  subtitles.memories = tr('Notas em Markdown da sua conta. Importe um arquivo ou comece do zero.', 'Markdown notes in your account. Import a file or start from scratch.')
  subtitles.skills = tr('Guarde e edite instruções em SKILL.md. Scripts e anexos ficam na sua máquina.', 'Save and edit instructions in SKILL.md. Scripts and attachments stay on your machine.')
  subtitles.mcps =
    tr('Salve configurações sem credenciais. Autorize conectores HTTPS compatíveis em Cloud.', 'Save settings without credentials. Authorize supported HTTPS connectors in Cloud.')
  subtitles.agents = tr('Use o Cloud para dar acesso à biblioteca online ou configure o app no computador do agente.', 'Use Cloud to share your online library or set up the app on the agent’s computer.')
  subtitles.sync = tr('Você escolhe o que copiar entre sua conta e o painel local.', 'Choose what to copy between your account and the local dashboard.')
}
const actions = { memories: tr('Nova memória', 'New memory'), skills: tr('Nova skill', 'New skill'), mcps: tr('Novo servidor MCP', 'New MCP server') }
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
// Lucide's own replacement scans the whole page after every change. Write the drawing directly instead.
const drawings = {}
function icon(name, size = 17) {
  drawings[name] ??= (lucide.icons[name.replace(/(?:^|-)(.)/g, (_, letter) => letter.toUpperCase())] ?? [])
    .map(([tag, shape]) => `<${tag}${Object.entries(shape).map(([key, value]) => ` ${key}="${value}"`).join('')}/>`)
    .join('')
  return `<svg class="lucide lucide-${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${drawings[name]}</svg>`
}
const button = (action, label, glyph, cls = 'secondary') =>
  `<button type="button" class="${cls}" data-action="${esc(action)}">${glyph ? icon(glyph, 16) : ''}${label}</button>`
const arrow = icon('chevron-right', 16)
const page = () => (Object.hasOwn(names, location.hash.slice(1)) ? location.hash.slice(1) : 'home')
const format = (time) =>
  new Date(time).toLocaleString(locale, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
const slug = (title) =>
  title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 64)
    .replace(/^-|-$/g, '')
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
const mobile = matchMedia('(max-width: 850px)')
const themes = [
  ['light', tr('Claro', 'Light'), 'sun'],
  ['dark', tr('Escuro', 'Dark'), 'moon'],
  ['system', tr('Sistema', 'System'), 'monitor'],
]
let data,
  toastTimer,
  busy = false
async function api(action, body = {}) {
  if (online) return portal.request(action, body)
  const response = await fetch('/api/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-SharingMD': session },
    body: JSON.stringify(body),
  }).catch(() => {
    throw Error(tr('O SharingMD não respondeu. Confira se ele continua aberto neste dispositivo.', 'SharingMD didn’t respond. Check that it’s still open on this device.'))
  })
  if (response.status === 403) {
    disposePage?.()
    data = null
    modal.close()
    document.body.classList.remove('menu')
    $('#workspace').inert = false
    document.body.classList.add('locked')
    $('main').innerHTML =
      tr('<div class="panel empty"><img width="54" src="/icon.svg" alt=""><h1>SharingMD</h1><p>Cole o link privado exibido por <code>sharingmd web</code> no seu terminal.</p><form id="unlock"><input aria-label="Link privado" type="password" autocomplete="off" placeholder="http://127.0.0.1:4317/#key=…" required><button class="primary">Abrir biblioteca</button></form></div>', '<div class="panel empty"><img width="54" src="/icon.svg" alt=""><h1>SharingMD</h1><p>Paste the private link shown by <code>sharingmd web</code> in your terminal.</p><form id="unlock"><input aria-label="Private link" type="password" autocomplete="off" placeholder="http://127.0.0.1:4317/#key=…" required><button class="primary">Open library</button></form></div>')
    $('#unlock').after(languagePicker())
    $('#unlock').onsubmit = (event) => {
      event.preventDefault()
      const key = $('#unlock input')
        .value.trim()
        .match(/(?:^|#key=)([a-f0-9]{64})$/)?.[1]
      if (!key) return toast(tr('Confira o link copiado.', 'Check the link you copied.'), true)
      sessionStorage.session = key
      location.reload()
    }
    throw Error(session ? tr('Link inválido ou expirado.', 'Invalid or expired link.') : tr('Use o link do terminal.', 'Use the link from your terminal.'))
  }
  const result = await response.json()
  if (!response.ok) throw Error(errorMessage(result.error))
  return result
}
function toast(message, error = false) {
  const el = $('#toast')
  el.textContent = message
  el.className = error ? 'visible error' : 'visible'
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (el.className = ''), error ? 8500 : 3600)
}
function failure(e) {
  if (modal.open) {
    $('.error-text').textContent = e.message
    $('.error-text').scrollIntoView({ block: 'center' })
  } else toast(e.message, true)
}
let revision = 0
async function refresh(always = false) {
  const request = ++revision
  const snapshot = await api('state')
  if (revision !== request || (!always && JSON.stringify(snapshot) === JSON.stringify(data))) return
  data = snapshot
  render()
}
// Nothing can be shown before the first state arrives, so keep trying while the reason is on screen.
let reopen
async function start() {
  clearTimeout(reopen)
  try {
    await refresh()
  } catch (error) {
    if (data || document.body.classList.contains('locked')) return failure(error)
    $('main').innerHTML = `<section class="panel empty">${emptyMark('cloud-off')}<div><h1>${tr('A biblioteca não abriu', 'The library didn’t open')}</h1><p role="alert">${esc(error.message)}</p></div>${button('start', tr('Tentar agora', 'Try now'), 'refresh-cw', 'primary')}<small>${tr('Uma nova tentativa acontece a cada 5 segundos.', 'Trying again every 5 seconds.')}</small></section>`
    reopen = setTimeout(start, 5000)
  }
}
async function change(action, payload, message) {
  if (busy) return
  busy = true
  document.body.classList.add('busy')
  try {
    const result = await api(action, payload)
    const snapshot = online ? result : await api('state')
    revision++
    data = snapshot
    modal.close()
    render()
    toast(message)
  } finally {
    busy = false
    document.body.classList.remove('busy')
  }
}

function logo(key) {
  if (key === 'claude')
    return `<svg class="logo" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#fff1e9"/>
    <g fill="#d77650" transform="translate(20 20)">${Array.from({ length: 14 }, (_, i) => `<path transform="rotate(${(i * 360) / 14})" d="M-1.6 0 -1.1 -${12 + (i % 3)} 1.4 -${13 + (i % 3)} 1.5 0Z"/>`).join('')}</g></svg>`
  return `<svg class="logo" viewBox="0 0 40 40" aria-hidden="true">
    <rect width="40" height="40" rx="11" fill="#eaf3ff"/>
    <path d="M12 30Q5 29 6 22Q6 17 10 15C13 4 28 5 30 15Q35 16 34 23Q34 30 27 30Z" fill="#2275ee"/>
    <path d="m13 16 5 5-5 5m8-1h6" fill="none" stroke="white" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`
}

function setMenu(open, moveFocus = true) {
  document.body.classList.toggle('menu', open === mobile.matches)
  $('#sidebar').inert = !open
  $('#workspace').inert = mobile.matches && open
  const toggle = $('header [data-action="menu"]')
  toggle.setAttribute('aria-expanded', open)
  if (!moveFocus) return
  if (mobile.matches && open) $('#sidebar .active').focus()
  else toggle.focus()
}
mobile.addEventListener('change', () => {
  if (data) setMenu(!mobile.matches, false)
})

function navigation(current) {
  $('#shade').tabIndex = -1
  const link = (key) => {
    const active = key === current || (key === 'skills' && current === 'import')
    return `<a href="#${key}" class="nav ${active ? 'active' : ''}" ${active ? 'aria-current="page"' : ''}>${icon(icons[key], 18)}${names[key]}${kinds.includes(key) ? '<span class="count">' + data[key].length + '</span>' : ''}</a>`
  }
  const device = online
    ? `<span class="device-icon">${icon('cloud-check', 19)}</span><div><strong>${tr("Biblioteca online", "Online library")}</strong><small>sharingmd.com</small></div>`
    : `<span class="device-icon">${icon(data.os === 'darwin' ? 'laptop' : 'monitor', 19)}</span><div><strong>${esc(data.machine)}</strong><small>${data.os === 'darwin' ? 'macOS' : 'Linux'} · Local</small></div>`
  const expanded = mobile.matches === document.body.classList.contains('menu')
  $('#sidebar').inert = !expanded
  $('#sidebar').innerHTML =
    `<div class="brand-row"><a class="brand" href="#home"><img src="/icon.svg" width="31" height="31" alt="">SharingMD</a>
    <button data-action="menu" class="icon-button" aria-label="${tr("Fechar menu", "Close menu")}">${icon('x')}</button></div>
    <nav aria-label="${tr("Principal", "Main")}">${link('home')}${online ? '' : link('gateway') + link('usage')}<h2>${tr("Biblioteca", "Library")}</h2>${link('memories')}${link('graph')}${link('skills')}${link('mcps')}<h2>${tr("Configuração", "Settings")}</h2>${link('agents')}${link('sync')}</nav>
    <div class="foot">${data.desktop ? button('quit', tr('Encerrar app', 'Quit app'), 'power', 'nav') : ''}<button class="nav" data-action="help">${icon('circle-help')}${tr("Ajuda e atalhos", "Help and shortcuts")}</button>
    <div class="themes" role="group" aria-label="${tr("Aparência", "Appearance")}">${themes
      .map(
        ([value, name, glyph]) =>
          `<button data-action="theme:${value}" data-appearance-choice="${value}" aria-pressed="${window.sharingTheme.preference === value}" title="${name}" aria-label="${tr('Tema', 'Theme')} ${name.toLowerCase()}">${icon(glyph, 15)}<span>${name}</span></button>`,
      )
      .join('')}</div>
    <div class="device">${device}</div></div>`
  $('.themes').before(languagePicker())
  $('#workspace header').innerHTML =
    `<button class="icon-button" data-action="menu" aria-label="${tr("Alternar menu", "Toggle menu")}" aria-controls="sidebar" aria-expanded="${expanded}">${icon('panel-left', 18)}</button><span class="divider"></span><a class="breadcrumb" href="#home">${tr("Espaço pessoal", "Personal workspace")} ${arrow}</a><strong>${names[current]}</strong>
    <button data-action="search" class="search" aria-label="${tr("Buscar na biblioteca", "Search library")}">${icon('search', 16)}<span>${tr("Buscar na biblioteca", "Search library")}</span><kbd>${shortcut} K</kbd></button>`
}
function badge(agent) {
  const [label, cls] = agent.error
    ? [tr('Revisar', 'Review'), 'warn']
    : !agent.connected
      ? [tr('Não conectado', 'Not connected'), '']
      : agent.changes.length
        ? [tr('Atualização pendente', 'Update pending'), 'warn']
        : [tr('Conectado', 'Connected'), 'good']
  return `<span class="badge ${cls}">${label}</span>`
}
function agentRows() {
  return data.agents
    .map(
      (a) =>
        `<button class="agent row" data-action="agent:${a.id}">${logo(a.id)}<strong>${a.name}</strong>${badge(a)}${arrow}</button>`,
    )
    .join('')
}
function syncCard() {
  const { remote, lastSync, pending } = data.sync
  return `<section class="panel syncbox"><div class="panel-head"><h2>${tr("Sincronização", "Sync")}</h2>${remote ? tr('<a href="#sync" class="open-link">Detalhes ', '<a href="#sync" class="open-link">Details ') + arrow + '</a>' : ''}</div>
    <div class="sync-body"><span class="sync-icon ${remote && !pending ? 'good' : ''}">${icon(remote && !pending ? 'cloud-check' : 'git-branch', 21)}</span>
    <div><strong>${!remote ? tr('Somente neste dispositivo', 'This device only') : pending ? tr('Alterações locais', 'Local changes') : tr('Última sincronização', 'Last sync')}</strong>
    <small>${remote ? format(lastSync) : tr('Conecte outros dispositivos via Git.', 'Connect other devices via Git.')}</small></div>
    ${remote ? button('sync', tr('Sincronizar', 'Sync'), 'refresh-cw') : tr('<a href="#sync" class="secondary">Configurar ', '<a href="#sync" class="secondary">Set up ') + icon('arrow-right', 15) + '</a>'}</div></section>`
}
const allItems = () =>
  kinds
    .flatMap((kind) => data[kind].map((item) => ({ ...item, kind })))
    .sort((a, b) => b.modified - a.modified)
function emptyMark(glyph) {
  return `<div class="empty-mark" aria-hidden="true"><span>${icon(glyph, 26)}</span></div>`
}
function homeContent() {
  const items = allItems()
  const available = online ? [] : data.available.filter((s) => !s.error)
  return `<div class="stats">${kinds.map((kind) => `<a href="#${kind}" class="panel stat ${kind}"><div><span class="stat-label">${names[kind]}</span><b>${data[kind].length}</b></div>${artwork(kind)}</a>`).join('')}</div>
    ${online ? '' : `<div class="pair"><section class="panel"><div class="panel-head"><h2>${tr("Agentes", "Agents")}</h2><a href="#agents" class="open-link">${tr("Gerenciar", "Manage")} ${arrow}</a></div>${agentRows()}</section>${syncCard()}</div>
    <a class="panel gateway-entry" href="#gateway"><span class="sync-icon">${icon('waypoints', 21)}</span>
    <div><h2>Gateway</h2><small>${tr("Controle o acesso por agente e veja as chamadas MCP ao vivo.", "Control access for each agent and monitor live MCP calls.")}</small></div>${arrow}</a>`}
    ${
      items.length
        ? `<section class="panel"><div class="panel-head"><h2>${icon('history', 17)} ${tr("Itens recentes", "Recent items")}</h2><span class="caption">${tr("Última edição", "Last edited")}</span></div>${items
            .slice(0, 6)
            .map((item) => itemRow(item, true))
            .join('')}</section>`
        : available.length
          ? `<section class="panel"><div class="panel-head"><h2>${tr("Skills disponíveis para importar", "Skills available to import")} <span class="count">${available.length}</span></h2><a href="#import" class="open-link">${tr("Ver todas", "View all")} ${arrow}</a></div>${available.slice(0, 4).map(importRow).join('')}</section>`
          : `<section class="panel empty">${emptyMark('notebook-pen')}<div><h2>${tr("Crie sua primeira memória", "Create your first memory")}</h2><p>${online ? tr('Escreva uma nota ou importe um arquivo Markdown do seu computador.', 'Write a note or import a Markdown file from your computer.') : tr('Salve uma preferência ou decisão de projeto para consultar em qualquer agente.', 'Save a preference or project decision for any agent to look up.')}</p></div>${button('new:memories', tr('Nova memória', 'New memory'), 'plus', 'primary')}</section>`
    }
    ${
      online
        ? `<section class="panel intro connect"><div class="agent-icons">${logo('claude')}${logo('codex')}</div>
      <div><h2>${tr("Usar com Claude Code e Codex", "Use with Claude Code and Codex")}</h2><p>${tr("Configure os agentes no Mac ou no servidor e escolha os arquivos que quer compartilhar.", "Set up agents on your Mac or server and choose which files to share.")}</p></div>
      <a href="#agents" class="secondary">${tr("Conectar agentes", "Connect agents")} ${arrow}</a></section>
      <p class="note">${icon('download')}<a class="inline" download href="/downloads/SharingMD-MAC_VERSION.dmg">${tr("Baixar o app nativo para Mac · vMAC_VERSION", "Download the native Mac app · vMAC_VERSION")}</a></p>`
        : ''
    }`
}
let installedStatuses = null
const installedLabels = {
  'signed-out': [tr('Login necessário', 'Sign-in needed'), 'warn'],
  connected: [tr('Conectado', 'Connected'), 'good'],
  failed: [tr('Falha ao conectar', 'Connection failed'), 'warn'],
  unknown: [tr('Login não informado', 'Login unknown'), ''],
  unavailable: [tr('CLI não encontrada', 'CLI not found'), ''],
}
const installedKey = (server) => server.agent + '/' + (server.project ?? '') + '/' + server.name
const agentNames = { claude: 'Claude Code', codex: 'Codex' }
function installedRow(server, actions, extra = '') {
  const where = server.project ? tr('Projeto ', 'Project ') + server.project : tr('Todos os projetos', 'All projects')
  return `<div class="row">${logo(server.agent)}<div class="details"><strong>${esc(server.name)}</strong><small>${agentNames[server.agent]} · ${server.remote ? tr('Remoto', 'Remote') : 'Local'} · ${esc(where)}${server.enabled ? '' : tr(' · Desativado', ' · Disabled')}</small><small><code>${esc(server.summary)}</code></small></div>${extra}${
    server.managed ? `<span class="badge">${tr('Gerenciado pelo SharingMD', 'Managed by SharingMD')}</span>` : actions
  }</div>`
}
// Everything the agents load on each device, including servers added outside SharingMD.
// Other devices publish their lists through Git. Their removals wait for that device's next sync.
function installedPanel() {
  const { servers = [], errors = [] } = data.installed ?? {}
  const importable = new Set(data.servers.filter((s) => !s.error).map((s) => s.key + '/' + s.id))
  const local = servers.map((server, index) => {
    const [label, cls] =
      (server.remote && installedLabels[installedStatuses?.[installedKey(server)]]) || []
    const review =
      !server.project && importable.has(server.agent + '/' + server.name)
        ? button('preview:' + server.agent + ':' + server.name, tr('Revisar', 'Review'), 'download')
        : ''
    return installedRow(
      server,
      review + button('uninstall:' + index, tr('Remover', 'Remove'), 'trash-2'),
      label ? `<span class="badge ${cls}">${label}</span>` : '',
    )
  })
  let content = `<section class="panel native"><div class="panel-head"><h2>${tr('Este dispositivo', 'This device')} · ${esc(data.device?.name ?? data.machine)} <span class="count">${servers.length}</span></h2>${button('checkInstalled', tr('Verificar logins', 'Check logins'), 'refresh-cw')}</div>
    ${errors.map((e) => `<div class="row"><div class="details"><small>${esc(errorMessage(e.error))}</small></div></div>`).join('')}${local.join('') || `<div class="row"><div class="details"><small>${tr('Nenhum MCP configurado no Claude Code ou no Codex.', 'No MCP servers set up in Claude Code or Codex.')}</small></div></div>`}</section>`
  for (const [deviceIndex, other] of (data.devices ?? []).entries()) {
    const rows = other.servers.map((server, index) =>
      installedRow(
        server,
        server.pending
          ? `<span class="badge warn">${tr('Remoção pendente', 'Removal pending')}</span>`
          : button('requestRemoval:' + deviceIndex + ':' + index, tr('Remover', 'Remove'), 'trash-2'),
      ),
    )
    const failed = other.results.filter((r) => r.status === 'failed').slice(0, 3)
    content += `<section class="panel native"><div class="panel-head"><h2>${esc(other.name)} <span class="count">${other.servers.length}</span></h2><span class="caption">${other.updated ? tr('Atualizado em ', 'Updated ') + format(other.updated) : ''}</span></div>
      ${rows.join('') || `<div class="row"><div class="details"><small>${tr('Nenhum MCP configurado.', 'No MCP servers set up.')}</small></div></div>`}
      ${failed.map((r) => `<div class="row"><div class="details"><strong>${tr('Remoção recusada', 'Removal refused')} · ${esc(r.name)}</strong><small>${esc(errorMessage(r.reason ?? ''))}</small></div></div>`).join('')}</section>`
  }
  return `<h2 class="section-title">${tr('MCPs instalados nos agentes', 'MCP servers installed in your agents')}</h2>` + content
}
function importRow(skill) {
  return `<div class="row"><span class="tile skills">${icon('layers', 18)}</span><div class="details"><strong>${esc(skill.id)}</strong><small>${esc(skill.error || skill.description)}</small></div><span class="origin">${logo(skill.key)}${skill.key === 'claude' ? 'Claude Code' : 'Codex'}</span>
    ${skill.error ? tr('<span class="badge warn">Indisponível</span>', '<span class="badge warn">Unavailable</span>') : button('import:' + skill.key + ':' + skill.id, tr('Importar', 'Import'), 'download')}</div>`
}
function itemRow(item, showKind = false) {
  const { kind, id } = item
  const summary =
    item.body ||
    item.description ||
    item.config?.url ||
    [item.config?.command, ...(item.config?.args || [])].join(' ')
  const row = `<button class="row item" data-action="edit:${kind}:${esc(id)}"><span class="tile ${kind}">${icon(icons[kind], 19)}</span><div class="details"><strong>${esc(item.title || id)}</strong><small>${esc(summary)}</small></div>${showKind ? `<span class="category">${singular[kind]}</span>` : ''}<span class="date">${format(item.modified)}</span>${arrow}</button>`
  if (kind !== 'memories' || showKind) return row
  const label = item.pinned ? tr('Desafixar', 'Unpin') : tr('Fixar', 'Pin')
  return `<div class="memory-row">${row}<button class="icon-button" data-action="pin:${esc(id)}" aria-label="${label} ${esc(item.title)}" aria-pressed="${!!item.pinned}" title="${label}">${icon('pin', 16)}</button></div>`
}
function portalSettings(key) {
  if (key === 'sync')
    return `
    <section class="panel content"><h2>${icon('download')} ${tr("Da web para os agentes", "From the web to your agents")}</h2>
      <p>${tr("Abra um item e clique em", "Open an item and click")} <strong>${tr("Baixar", "Download")}</strong>${tr(". No painel local, crie um item da mesma categoria, selecione o arquivo, revise e salve. Para ativar uma skill ou um MCP, revise a configuração em Agentes.", ". In the local dashboard, create an item in the same category, select the file, review it, and save. To activate a skill or an MCP server, review its settings under Agents.")}</p>
      <a href="#agents" class="secondary">${tr("Configurar o painel local", "Set up the local dashboard")} ${arrow}</a></section>
    <section class="panel content"><h2>${icon('upload')} ${tr("Do computador para a web", "From your computer to the web")}</h2>
      <p>${tr("Em Novo, escolha a categoria e selecione o arquivo. Confira o conteúdo antes de salvar na conta. São aceitos Markdown, SKILL.md sem arquivos auxiliares e JSON de MCP do SharingMD.", "Under New, choose a category and select a file. Review it before saving. Supported formats include Markdown, standalone SKILL.md files, and SharingMD MCP JSON.")}</p>
      <a href="#home" class="secondary">${tr("Ir para a biblioteca", "Go to library")} ${arrow}</a></section>
    <section class="note">${icon('info')}<p>${tr("Os arquivos são cópias independentes. A sincronização por Git funciona entre as instalações locais. A biblioteca online aceita até 500 itens e 5 MB no total.", "Files are independent copies. Git sync works between local installations. Your online library holds up to 500 items and 5 MB in total.")}</p></section>`
  return `<section class="panel content">
    <h2>${icon('cloud')} ${tr("Compartilhar por MCP", "Share via MCP")}</h2>
    <p>${tr("Conecte um agente à biblioteca online mesmo com o computador desligado. Crie uma chave por agente ou pessoa, escolha os itens e acompanhe o uso.", "Connect an agent to your online library even when your computer is off. Create a key for each agent or person, select items, and track usage.")}</p>
    ${button('cloud', tr('Gerenciar acessos', 'Manage access'), 'key-round', 'primary')}
    </section>
    <section class="panel content">
    <h2>${icon('laptop')} ${tr("App para Mac", "Mac app")}</h2>
    <p>${tr("No macOS 14 ou superior, abra o DMG e arraste o SharingMD para Aplicativos. Abra o app e escolha Agentes para conectar Claude Code e Codex. A biblioteca local é independente da conta online.", "On macOS 14 or later, open the DMG and drag SharingMD to Applications. Open Agents in the app to connect Claude Code and Codex. Your local library is separate from your online account.")}</p>
    <a class="secondary" download href="/downloads/SharingMD-MAC_VERSION.dmg">${icon('download')} ${tr("Baixar para Mac · vMAC_VERSION", "Download for Mac · vMAC_VERSION")}</a>
    </section>
    <section class="panel content">
    <h2>${icon('sparkles')} ${tr("Configurar a CLI com um agente", "Set up the CLI with an agent")}</h2>
    <p>${tr("Escolha onde seus agentes rodam. Cole o prompt no Claude Code ou no Codex para que ele verifique os requisitos e instale a CLI.", "Choose where your agents run. Paste the prompt into Claude Code or Codex to check requirements and install the CLI.")}</p>
    <div class="setup-actions"><select aria-label="${tr("Ambiente", "Environment")}" id="environment"><option value="local">${tr("Neste computador", "This computer")}</option><option value="server">${tr("No servidor", "Server")}</option><option value="both">${tr("Mac e servidor", "Mac and server")}</option></select>
    ${button('copyPrompt', tr('Copiar prompt', 'Copy prompt'), 'copy', 'primary')}</div>
    <details><summary>${tr("Ver prompt completo", "View full prompt")}</summary><pre id="prompt">${esc(portal.instructions('local'))}</pre></details>
    </section>
    <section class="panel content">
      <h2>${icon('terminal')} ${tr("Instalar manualmente no Mac ou Linux", "Install manually on Mac or Linux")}</h2>
      <p>${tr("Instale o", "Install")} <a class="inline" href="https://nodejs.org/pt-br/download" target="_blank" rel="noopener">${tr("Node.js 22.16+ com npm", "Node.js 22.16+ with npm")}</a>${tr(". Depois cole o comando no Terminal. Ele instala a CLI no seu usuário, inicia o serviço e abre o painel local no navegador.", ". Then paste the command into your terminal. It installs the CLI for your user account, starts the service, and opens the local dashboard in your browser.")}</p>
      <pre id="install">${esc(portal.installAndOpen)}</pre>${button('copyInstall', tr('Copiar instalação e abertura', 'Copy install and launch command'), 'copy')}
      <p>${tr("Em Agentes, confira as mudanças antes de conectar. Para reabrir o painel depois, use este comando.", "Under Agents, review changes before connecting. To reopen the dashboard later, run this command.")}</p>
      <pre id="start">~/.local/bin/sharingmd app</pre>${button('copyStart', tr('Copiar comando', 'Copy command'), 'copy')}
      <p>${tr("Em um servidor sem interface gráfica, siga as", "On a headless server, follow the")} <a class="inline" href="/#faq" target="_blank" rel="noopener">${tr("instruções de acesso por SSH", "SSH access instructions")}</a>.</p>
    </section>
    <section class="note">${icon('info')}<p>${tr("Instalar a CLI não sincroniza os dados da conta com os agentes.", "Installing the CLI doesn’t sync your account data with agents.")} <a class="inline" href="#sync">${tr("Veja como transferir arquivos.", "Learn how to transfer files.")}</a></p></section>`
}
function settingsContent(key) {
  if (online) return portalSettings(key)
  if (key === 'agents')
    return `<section class="panel">${agentRows()}</section>
    <section class="note">${icon('info')}<p>${tr("Ao conectar, o SharingMD instala o servidor de memórias, adiciona instruções globais e copia as skills e os MCPs da biblioteca. Novas memórias ficam disponíveis imediatamente. Aplique outras mudanças pelo agente e reinicie a sessão.", "Connecting installs the memory server, adds global instructions, and copies skills and MCP servers from your library. New memories are available immediately. Apply other changes under Agents and restart the session.")}</p></section>`
  return `<section class="panel content"><h2>${icon('git-branch', 19)} ${tr("Repositório da biblioteca", "Library repository")}</h2>
    <p>${tr("Use um remoto privado e exclusivo, vazio na primeira vez. O SharingMD envia memórias, pastas de skills e definições de MCP para a branch main.", "Use a dedicated private remote that’s empty on first sync. SharingMD pushes memories, skill folders, and MCP definitions to the main branch.")}</p>
    <form id="syncForm"><label>${tr("Endereço Git", "Git address")}<input name="remote" value="${esc(data.sync.remote)}" required placeholder="${tr("usuario@servidor:sharingmd.git", "user@host:sharingmd.git")}"></label>
    <div class="form-actions"><span>${data.sync.lastSync ? tr('Última sincronização · ', 'Last sync · ') + format(data.sync.lastSync) : tr('Ainda não sincronizado', 'Not synced yet')}</span><button class="primary">${icon('refresh-cw', 16)} ${tr("Sincronizar agora", "Sync now")}</button></div></form></section>
    <section class="panel content"><h2>${tr("Usar seu servidor via SSH", "Use your server over SSH")}</h2><p>${tr("Crie um remoto no servidor e use o caminho absoluto no campo acima.", "Create a remote on the server and enter its absolute path above.")}</p>
    <pre>git init --bare -b main ~/sharingmd.git</pre>
    <p>${tr("No Mac, use o endereço SSH do mesmo remoto. Sincronize em cada dispositivo quando fizer mudanças. Revise as skills e os MCPs recebidos antes de aplicá-los em Agentes.", "On your Mac, use the SSH address of the same remote. Sync each device after making changes. Review incoming skills and MCP servers before applying them under Agents.")}</p>
    <small>${tr("Biblioteca local", "Local library")}</small><pre>${esc(data.library)}</pre></section>`
}
let usageReport, scanning = false
const usageFilters = { days: 7, agent: 'all', server: '' }
const agentName = (key) => key === 'claude' ? 'Claude Code' : 'Codex'
function usageContent() {
  const report = usageReport
  const picker = (key, title, options) =>
    `<label>${title}<select id="usage-${key}" ${scanning ? 'disabled' : ''}>${options.map(([value, name]) =>
      `<option value="${esc(value)}" ${value === usageFilters[key] ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select></label>`
  const filters = `<section class="panel content usage-filters">
    <div class="setup-actions">
    ${picker('days', tr('Período', 'Period'), [[7, tr('Últimos 7 dias', 'Last 7 days')], [30, tr('Últimos 30 dias', 'Last 30 days')]])}
    ${picker('agent', tr('Agente', 'Agent'), [['all', tr('Todos os agentes', 'All agents')], ['claude', 'Claude Code'], ['codex', 'Codex']])}
    ${report?.servers.length ? picker('server', tr('Servidor MCP', 'MCP server'), [['', tr('Todos os MCPs e skills', 'All MCP servers and skills')], ...report.servers.map(s => [s,s])]) : ''}
    ${button('usage', scanning ? tr('Analisando…', 'Analyzing…') : report ? tr('Atualizar', 'Refresh') : tr('Analisar uso', 'Analyze usage'), report ? 'refresh-cw' : 'chart-column', 'primary')}</div>
    <small role="status">${scanning ? tr('Lendo sessões locais…', 'Reading local sessions…') : report ? `${report.files} ${report.files === 1 ? tr('arquivo', 'session file') : tr('arquivos', 'session files')} ${tr("de sessão ·", "·")} ${report.partial ? tr('Análise parcial. Alguns arquivos ou registros foram ignorados.', 'Partial analysis. Some files or records were skipped.') : tr('Análise concluída.', 'Analysis complete.')}` : tr('A análise lê o histórico local dos agentes selecionados, inclusive de outros projetos. O relatório fica em memória e não inclui conversas nem argumentos.', 'Analysis reads local history for selected agents, including other projects. The report stays in memory and excludes conversations and arguments.')}</small></section>`
  if (!report || scanning) return filters
  const { totals, daily, recent } = report
  if (!recent.length) return filters + `<section class="panel empty">${emptyMark('chart-no-axes-column')}<h2>${tr("Nenhuma atividade encontrada", "No activity found")}</h2><p>${tr("Confira os filtros e se o agente salva sessões nesta máquina. Instalar uma skill ou configurar um MCP não conta como uso.", "Check your filters and whether the agent saves sessions on this machine. Installing a skill or configuring an MCP server doesn’t count as usage.")}</p></section>`
  const unused = []
  if (!usageFilters.server) {
    for (const kind of ['skills', 'mcps']) {
      const observed = new Set(report[kind].map(row => row.name))
      for (const item of data[kind]) {
        if (!observed.has(item.id)) unused.push(`<div class="row"><div class="details"><strong>${esc(item.id)}</strong><small>${singular[kind]}</small></div></div>`)
      }
    }
  }
  const max = Math.max(...daily.map(d => d.skills + d.mcps))
  const bars = daily.map(({ at, skills, mcps }, i) => {
    const date = new Date(at).toLocaleDateString(locale, { day: '2-digit', month: '2-digit', timeZone: report.timeZone })
    const label = `${date} · ${skills} ${tr("em skills ·", "skill uses ·")} ${mcps} ${tr("chamadas MCP", "MCP calls")}`
    const h = mcps * 100 / max
    const total = (mcps + skills) * 100 / max
    return `<div title="${label}"><svg role="img" aria-label="${label}" width="100%" height="104" viewBox="0 0 20 104" preserveAspectRatio="none">
      <rect x="1" width="18" y="${102 - h}" height="${h}" fill="var(--brand)"/>
      <rect x="1" width="18" y="${102 - total}" height="${total - h}" fill="var(--green)"/>
      </svg><small>${daily.length === 7 || i % 5 === 2 ? date : ''}</small></div>`
  }).join('')
  const ranking = (title, items, kind) => {
    const row = (item) => `<div class="row"><div class="details"><strong>${esc(kind === 'agent' ? agentName(item.name) : item.name)}</strong>
      <small>${format(item.last)}${item.reads ? ' · ' + item.reads + (item.reads === 1 ? tr(' leitura', ' read') : tr(' leituras', ' reads')) : ''}${item.errors ? ' · ' + item.errors + (item.errors === 1 ? tr(' erro', ' error') : tr(' erros', ' errors')) : ''}</small></div><b>${item.count}</b></div>`
    return `<section class="panel usage-list"><div class="panel-head"><h2>${title}</h2><small>${items.length}</small></div>
      ${items.slice(0, 5).map(row).join('') || tr('<div class="row">Sem registros no período.</div>', '<div class="row">No records for this period.</div>')}
      ${items.length > 5 ? `<details><summary>${tr("Ver mais", "Show more")} ${items.length - 5}</summary>${items.slice(5).map(row).join('')}</details>` : ''}</section>`
  }
  const stat = (title, value) => `<div class="panel stat"><div><span class="stat-label">${title}</span><b>${value}</b></div></div>`
  const rate = totals.known ? (totals.errors / totals.known).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 }) : '—'
  return filters + `<div class="stats">
    ${usageFilters.server ? stat(tr('Ferramentas', 'Tools'), report.tools.length) : stat(tr('Usos de skills', 'Skill uses'), totals.skills)}
    ${stat(tr('Chamadas MCP', 'MCP calls'), totals.mcps)}${stat(tr('Taxa de erro MCP', 'MCP error rate'), rate)}</div>
    <section class="panel"><div class="panel-head"><h2>${tr("Atividade diária", "Daily activity")}</h2><small class="usage-legend">${tr("Pico de", "Peak of")} ${max} <span class="usage-skills">Skills</span> <span>MCP</span></small></div>
    <div class="usage-bars">${bars}</div><div class="usage-notes"><small>${totals.errors} ${tr("erros em", "errors in")} ${totals.known} ${tr("chamadas MCP com resultado conhecido.", "MCP calls with known outcomes.")} ${totals.mcps - totals.known} ${tr("sem resultado.", "without an outcome.")}</small>
    ${usageFilters.server ? '' : `<small>${tr("Skills incluem", "Skills include")} ${totals.skills - totals.reads} ${tr("invocações e", "invocations and")} ${totals.reads} ${tr("leituras de SKILL.md. Ler o arquivo não confirma a execução.", "SKILL.md reads. Reading a file doesn’t confirm execution.")}</small>`}</div></section>
    ${usageFilters.server ? '' : `<div class="pair">${ranking('Skills', report.skills)}${ranking(tr('Servidores MCP', 'MCP servers'), report.mcps)}</div>`}
    <div class="pair">${ranking(tr('Ferramentas MCP', 'MCP tools'), report.tools)}${ranking(tr('Atividade por agente', 'Activity by agent'), report.agents, 'agent')}</div>
    ${unused.length ? `<details class="panel usage-list"><summary>${tr("Sem uso detectado na biblioteca (", "No detected usage in the library (")}${unused.length})</summary><div class="usage-notes"><small>${tr("Comparação por nome, limitada às sessões analisadas. Um item pode ter sido usado fora do histórico.", "Names are compared only within analyzed sessions. An item may have been used outside this history.")}</small></div>${unused.join('')}</details>` : ''}
    <section class="panel usage-list"><div class="panel-head"><h2>${tr("Atividade recente", "Recent activity")}</h2><small>${tr("Até 30 registros", "Up to 30 records")}</small></div>
    ${recent.map(e => `<div class="row">${logo(e.agent)}<div class="details"><strong>${esc(e.name)}${e.tool ? ' / ' + esc(e.tool) : ''}</strong>
      <small>${agentName(e.agent)} · ${{ mcp: 'MCP', skill: 'Skill', read: tr('Leitura de SKILL.md', 'SKILL.md read') }[e.kind]} · ${format(e.at)}</small></div>
      ${e.status ? `<span class="badge ${e.status === 'ok' ? 'good' : 'warn'}">${e.status === 'ok' ? tr('Sucesso', 'Success') : tr('Erro', 'Error')}</span>` : ''}</div>`).join('')}</section>`
}
async function analyzeUsage() {
  if (online || scanning || page() !== 'usage') return
  scanning = true
  render()
  try {
    const result = await api('usage', usageFilters)
    if (page() === 'usage') {
      usageReport = result
      if (usageFilters.server && !result.servers.includes(usageFilters.server))
        result.servers.push(usageFilters.server)
    }
  } catch (error) {
    usageReport = null
    usageFilters.server = ''
    throw error
  } finally {
    scanning = false
    if (data && page() === 'usage') render()
  }
}

let disposePage
async function mountPage(key, container) {
  const current = () => container.isConnected && page() === key && data
  try {
    if (key === 'graph') {
      const { mountGraph } = await import('/memory-graph.js')
      if (!current()) return
      const dispose = await mountGraph(container, {
        memories: data.memories,
        open: (id) => current() && handle('edit:memories:' + id).catch(failure),
        refresh: () => current() && refresh(true),
      })
      if (typeof dispose === 'function') {
        if (current()) disposePage = dispose
        else dispose()
      }
    } else {
      const { mountGateway } = await import('/gateway-ui.js')
      if (!current()) return
      disposePage = mountGateway(container, {
        data, api, change, dialog, modal, failure, esc, icon, logo, badge, button, agentName,
        review: (id) => data && page() === 'gateway' && confirmAgent(id),
      })
    }
  } catch (error) {
    if (!current()) return
    container.innerHTML = tr('<div class="panel empty"><p>Não foi possível abrir esta página.</p>', '<div class="panel empty"><p>Couldn’t open this page.</p>') +
      button('retry', tr('Tentar novamente', 'Try again'), 'refresh-cw') + '</div>'
    failure(error)
  }
}
function render() {
  disposePage?.()
  disposePage = null
  const focused = document.activeElement
  const restore =
    focused.closest('#workspace, #sidebar') &&
    (focused.id
      ? '#' + focused.id
      : focused.dataset.action
        ? `[data-action="${CSS.escape(focused.dataset.action)}"]`
        : null)
  const key = page()
  document.title = names[key] + ' · SharingMD'
  navigation(key)
  const add =
    key === 'home'
      ? `<div class="new"><button class="primary" data-action="newMenu" aria-expanded="false" aria-controls="create">${icon('plus', 16)} ${tr("Novo", "New")} ${icon('chevron-down', 15)}</button><div id="create" class="dropdown" hidden>${kinds.map((k) => button('new:' + k, singular[k], icons[k], '')).join('')}</div></div>`
      : key === 'graph'
        ? button('new:memories', actions.memories, 'plus', 'primary')
        : kinds.includes(key)
          ? button('new:' + key, actions[key], 'plus', 'primary')
          : key === 'gateway'
            ? button('retry', tr('Atualizar', 'Refresh'), 'refresh-cw')
            : ''
  const importNotes = key === 'memories' && !online ? button('memoryImport', tr('Importar memórias', 'Import memories'), 'download') : ''
  const head = `<div class="title"><div><h1>${names[key]}</h1><p>${subtitles[key]}</p></div><div class="buttons">${importNotes}${key === 'skills' && !online ? '<a href="#import" class="secondary">' + icon('download', 16) + tr('Importar</a>', 'Import</a>') : ''}${add}</div></div>`
  let content
  if (key === 'home') content = homeContent()
  else if (key === 'gateway' || key === 'graph')
    content = tr('<div id="extension"><p role="status">Carregando…</p></div>', '<div id="extension"><p role="status">Loading…</p></div>')
  else if (key === 'usage') content = usageContent()
  else if (key === 'agents' || key === 'sync') content = settingsContent(key)
  else {
    const items = key === 'import' ? data.available : data[key].map((item) => ({ ...item, kind: key }))
    content = items.length
      ? `<section class="panel"><div class="panel-head"><h2>${items.length} ${items.length === 1 ? 'item' : tr('itens', 'items')}</h2><label class="filter">${icon('search', 15)}<input type="search" aria-label="${tr("Filtrar itens", "Filter items")}" placeholder="${tr("Filtrar…", "Filter…")}" id="filter"></label></div>
      <div id="list">${items.map(key === 'import' ? importRow : (item) => itemRow(item)).join('')}</div><div id="noMatches" class="empty" hidden><h2>${tr("Nenhum resultado", "No results")}</h2>${button('clear', tr('Limpar filtro', 'Clear filter'), 'x')}</div></section>`
      : `<section class="panel empty">${emptyMark(icons[key])}<h2>${
          {
            import: tr('Nenhuma skill disponível', 'No skills available'),
            memories: tr('Crie sua primeira memória', 'Create your first memory'),
            skills: tr('Adicione sua primeira skill', 'Add your first skill'),
            mcps: tr('Adicione seu primeiro servidor MCP', 'Add your first MCP server'),
          }[key]
        }</h2><p>${
          {
            import: tr('As skills locais ainda não importadas aparecem aqui.', 'Local skills you haven’t imported yet appear here.'),
            memories: tr('Escreva uma nota ou importe um arquivo Markdown para guardar decisões e preferências.', 'Write a note or import a Markdown file to save decisions and preferences.'),
            skills: tr('Escreva instruções reutilizáveis ou importe um arquivo SKILL.md.', 'Write reusable instructions or import a SKILL.md file.'),
            mcps: tr('Configure um comando local ou uma URL para conectar ferramentas aos seus agentes.', 'Set up a local command or URL to connect tools to your agents.'),
          }[key]
        }</p>${key === 'import' ? tr('<a href="#skills" class="secondary">Voltar às skills</a>', '<a href="#skills" class="secondary">Back to skills</a>') : button('new:' + key, actions[key], 'plus', 'primary')}</section>`
  }
  if (key === 'mcps' && !online) content += installedPanel()
  $('#workspace main').innerHTML = head + content
  if (key === 'gateway' || key === 'graph') mountPage(key, $('#extension'))
  if (key === 'usage') {
    $('.usage-filters button').disabled = scanning
    for (const field of document.querySelectorAll('.usage-filters select')) {
      field.onchange = () => {
        const name = field.id.slice(6)
        usageFilters[name] = name === 'days' ? Number(field.value) : field.value
        if (name === 'server') analyzeUsage().catch(failure)
        else if (usageReport) {
          usageFilters.server = ''
          usageReport = null
          render()
        }
      }
    }
  }
  if (online && key === 'agents')
    $('#environment').onchange = (event) => {
      $('#prompt').textContent = portal.instructions(event.target.value)
    }
  if (restore) ($(restore) || $('.title .primary'))?.focus({ preventScroll: true })
}
function dialog(title, content) {
  modal.setAttribute('aria-labelledby', 'dialogTitle')
  modal.innerHTML = `<div class="modal-head"><h2 id="dialogTitle">${esc(title)}</h2><button data-action="close" aria-label="${tr("Fechar", "Close")}">${icon('x', 20)}</button></div><div class="modal-body">${content}<div class="error-text" role="alert"></div></div>`
  const first =
    modal.querySelector('input:not([readonly],[type=file],:disabled),textarea,select') || modal.querySelector('button')
  first.autofocus = true
  if (!modal.open) modal.showModal()
  first.focus()
  $('.modal-body').scrollTop = 0
}
async function memoryImport() {
  dialog(
    tr('Importar memórias existentes', 'Import existing memories'),
    tr('<p id="scanning" role="status">Procurando notas de Claude Code e Codex…</p>', '<p id="scanning" role="status">Looking for Claude Code and Codex notes…</p>'),
  )
  const pending = $('#scanning')
  const { notes, skipped, truncated } = await api('memoryPreview')
  if (!modal.open || !pending.isConnected) return
  const groups = new Map()
  for (const note of notes) {
    const group = note.agent + ' · ' + note.project
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(note)
  }
  const available = notes.filter((n) => !n.duplicate)
  const choices = [...groups]
    .map(
      ([group, entries]) =>
        `<section class="memory-group">
      <label class="gw-choice"><input type="checkbox" class="project" ${entries.every((n) => n.duplicate) ? 'disabled' : ''}>
      <strong>${esc(group)} (${entries.length})</strong></label>
      ${entries
        .map(
          (note) => `<div class="memory-option">
        <label class="gw-choice"><input type="checkbox" name="note" value="${note.key}" ${note.duplicate ? 'disabled' : ''}>
        <span>${esc(note.source)}${note.duplicate ? tr(' · Duplicada', ' · Duplicate') : ''}</span></label>
        <details><summary>${tr("Prévia", "Preview")}</summary><strong>${esc(note.title)}</strong><pre></pre></details>
      </div>`,
        )
        .join('')}
    </section>`,
    )
    .join('')
  dialog(
    tr('Importar memórias existentes', 'Import existing memories'),
    `
    <p>${notes.length ? `${tr("Disponíveis:", "Available:")} ${available.length} ${tr("· Duplicadas:", "· Duplicates:")} ${notes.length - available.length}` : tr('Nenhuma memória encontrada neste computador.', 'No memories found on this computer.')}</p>
    ${skipped ? `<p>${tr("Itens ignorados por possível segredo, formato ou erro de leitura:", "Skipped due to possible secrets, formatting, or read errors:")} ${skipped}.</p>` : ''}
    ${truncated ? tr('<p>Limite de leitura atingido. A lista está incompleta.</p>', '<p>Read limit reached. This list is incomplete.</p>') : ''}
    ${notes.length ? tr('<p>Confira os textos antes de copiar. Os agentes conectados e a sincronização Git podem compartilhar dados privados.</p>', '<p>Review the text before copying. Connected agents and Git sync may share private data.</p>') : ''}
    <div id="memoryChoices">
      ${available.length ? tr('<label class="gw-choice"><input type="checkbox" id="allNotes">Selecionar todas as disponíveis</label>', '<label class="gw-choice"><input type="checkbox" id="allNotes">Select all available</label>') : ''}
      ${choices}
    </div>
    <div class="form-actions"><button class="secondary" data-action="close">${tr("Cancelar", "Cancel")}</button>
    <button class="primary" id="copyMemories" disabled>${tr("Importar (0)", "Import (0)")}</button></div>`,
  )
  const list = $('#memoryChoices')
  const submit = $('#copyMemories')
  const byKey = new Map(notes.map((n) => [n.key, n]))
  for (const detail of list.querySelectorAll('details')) {
    detail.ontoggle = () => {
      const key = detail.parentElement.querySelector('input').value
      detail.querySelector('pre').textContent = detail.open ? byKey.get(key).body : ''
    }
  }
  const selection = () => [...list.querySelectorAll('input[name=note]:checked')].map((el) => el.value)
  list.onchange = ({ target }) => {
    const all = $('#allNotes')
    if (target === all) {
      for (const item of list.querySelectorAll('input:enabled')) {
        item.checked = all.checked
        item.indeterminate = false
      }
    } else {
      const group = target.closest('section')
      const project = group.querySelector('.project')
      const items = [...group.querySelectorAll('input[name=note]:enabled')]
      if (target === project) items.forEach((item) => (item.checked = project.checked))
      project.checked = items.every((item) => item.checked)
      project.indeterminate = !project.checked && items.some((item) => item.checked)
    }
    const count = selection().length
    all.checked = count === available.length
    all.indeterminate = count > 0 && !all.checked
    submit.textContent = tr('Importar (', 'Import (') + count + ')'
    submit.disabled = !count
  }
  submit.onclick = () => {
    const keys = selection()
    change('importMemories', { keys }, tr('Memórias importadas: ', 'Memories imported: ') + keys.length).catch(failure)
  }
  modal.addEventListener(
    'close',
    () => {
      list.remove()
      submit.onclick = null
    },
    { once: true },
  )
}

function editor(kind, id, preview) {
  const item = data[kind].find((entry) => entry.id === id)
  const cfg = item?.config || preview
  const http = cfg?.type === 'http'
  let fields
  if (kind === 'memories')
    fields = `<label>${tr("Título", "Title")}<input name="title" value="${esc(item?.title)}" maxlength="160" placeholder="${tr("Preferências de código", "Coding preferences")}" required></label>
    <label>${tr("Conteúdo Markdown", "Markdown content")}<textarea name="body" placeholder="${tr("Escreva sua memória. Use [[identificador]] para criar um link.", "Write your memory. Use [[identifier]] to add a link.")}" required>${esc(item?.body)}</textarea></label>`
  if (kind === 'skills')
    fields = `<label>SKILL.md<textarea name="source" required spellcheck="false">${esc(item?.source || '---\nname: \ndescription: \n---\n\n')}</textarea></label>
    <small>${tr("O campo name deve ser igual ao identificador.", "The name field must match the identifier.")} ${online ? tr('Apenas o SKILL.md será salvo na conta.', 'Only SKILL.md will be saved to your account.') : tr('Os arquivos auxiliares da skill serão preservados.', 'Supporting files will be preserved.')}</small>`
  if (kind === 'mcps')
    fields = `<label>${tr("Transporte", "Transport")}<select name="type"><option value="stdio">${tr("stdio · comando local", "stdio · local command")}</option><option value="http" ${http ? 'selected' : ''}>${tr("HTTP · servidor remoto", "HTTP · remote server")}</option></select></label>
    <div id="stdio" ${http ? 'hidden' : ''}><label>${tr("Comando", "Command")}<input name="command" placeholder="npx" value="${esc(cfg?.command)}"></label>
    <label>${tr("Argumentos, um por linha", "Arguments, one per line")}<textarea name="args" class="short" placeholder="${tr("-y&#10;nome-do-pacote", "-y&#10;package-name")}">${esc(cfg?.args?.join('\n'))}</textarea></label>
    <label>${tr("Nomes de variáveis de ambiente", "Environment variable names")}<input name="env" placeholder="API_KEY, PROJECT_ID" value="${esc(cfg?.env?.join(', '))}"></label></div>
    <div id="http" ${!http ? 'hidden' : ''}><label>URL<input name="url" placeholder="${tr("https://exemplo.com/mcp", "https://example.com/mcp")}" value="${esc(cfg?.url)}"></label>
    <label>${tr("Variável do token Bearer (opcional)", "Bearer token variable (optional)")}<input name="tokenEnv" placeholder="${tr("MEU_TOKEN", "MY_TOKEN")}" value="${esc(cfg?.tokenEnv)}"></label></div>
    <small>${tr("Use apenas nomes de variáveis. URLs e argumentos serão sincronizados em texto aberto. Nunca inclua segredos.", "Use variable names only. URLs and arguments sync in plain text. Never include secrets.")}</small>`
  const identifier = `<label>${tr("Identificador", "Identifier")}<input name="id" maxlength="64" required pattern="[a-z0-9]+([_\\-][a-z0-9]+)*" title="${tr("Use letras minúsculas, números e hífens", "Use lowercase letters, numbers, and hyphens")}" placeholder="${tr("meu-item", "my-item")}" value="${esc(id || preview?.id)}" ${id ? 'readonly' : ''}></label>`
  const importField =
    !id && !preview
      ? `<label class="file">${icon('upload', 16)}<span>${tr("Importar", "Import")} ${kind === 'memories' ? 'Markdown' : kind === 'skills' ? 'SKILL.md' : tr('JSON de MCP', 'MCP JSON')}</span>
        <input type="file" id="${kind === 'memories' ? 'mdFile' : 'itemFile'}" accept="${kind === 'memories' ? '.md,text/markdown,text/plain' : kind === 'skills' ? '.md' : '.json'}"></label>`
      : ''
  dialog(
    item ? tr('Editar ', 'Edit ') + (kind === 'mcps' ? tr('servidor MCP', 'MCP server') : singular[kind].toLowerCase()) : actions[kind],
    `<form id="editForm">${importField}${kind === 'memories' ? fields + identifier : identifier + fields}
    ${online ? tr('<small>Ao salvar, o conteúdo ficará na sua conta online. Remova segredos antes de continuar.</small>', '<small>Saving stores this content in your online account. Remove secrets before continuing.</small>') : ''}
    <div class="form-actions">${item ? button('remove:' + kind + ':' + id, tr('Excluir', 'Delete'), 'trash-2', 'danger') + button('download:' + kind + ':' + id, tr('Baixar', 'Download'), 'download') : ''}${button('close', tr('Cancelar', 'Cancel'))}<button class="primary" aria-keyshortcuts="Control+Enter Meta+Enter">${tr("Salvar", "Save")} <kbd>${shortcut} ↵</kbd></button></div></form>`,
  )
  const form = $('#editForm')
  form.querySelector('.form-actions').before($('.error-text'))
  const imported = (file) => {
    const label = form.querySelector('.file')
    label.querySelector('span').textContent = ' ' + file.name + tr(' · Trocar arquivo', ' · Replace file')
    $('.error-text').textContent = ''
  }
  if ($('#itemFile'))
    $('#itemFile').onchange = async (event) => {
      const file = event.target.files[0]
      if (!file) return
      const f = form.elements
      try {
        const text = await file.text()
        if (kind === 'skills') {
          f.source.value = text
          f.id.value = /^name:\s*['"]?([a-z0-9-]+)/m.exec(text)?.[1] || ''
        } else {
          const config = JSON.parse(text)
          if (
            !['stdio', 'http'].includes(config?.type) ||
            (config.type === 'stdio' &&
              (typeof config.command !== 'string' ||
                !Array.isArray(config.args ?? []) ||
                !Array.isArray(config.env ?? []))) ||
            (config.type === 'http' && typeof config.url !== 'string')
          )
            throw Error()
          f.id.value = slug(file.name.replace(/\.json$/i, ''))
          f.type.value = config.type
          f.type.dispatchEvent(new Event('input', { bubbles: true }))
          f.command.value = config.command ?? ''
          f.args.value = (config.args ?? []).join('\n')
          f.env.value = (config.env ?? []).join(', ')
          f.url.value = config.url ?? ''
          f.tokenEnv.value = config.tokenEnv ?? ''
        }
        imported(file)
      } catch {
        failure(Error(tr('Não foi possível importar. Confira o formato do arquivo.', 'Import failed. Check the file format.')))
      }
    }
  if ($('#mdFile'))
    $('#mdFile').onchange = async (event) => {
      const file = event.target.files[0]
      if (!file) return
      const text = await file.text()
      const heading = /^# ([^\r\n]+)\r?\n/.exec(text)
      const f = form.elements
      f.title.value = heading?.[1] || file.name.replace(/\.md$/i, '')
      f.id.value = slug(f.title.value)
      f.body.value = text.slice(heading?.[0].length || 0).trim()
      imported(file)
    }
  let custom = !!id
  form.oninput = ({ target }) => {
    const f = form.elements
    if (target.name === 'id') {
      custom = !!target.value
      if (kind === 'skills' && !id)
        f.source.value = f.source.value.replace(/^name:.*$/m, 'name: ' + target.value)
    }
    if (target.name === 'title' && !custom) f.id.value = slug(target.value)
    if (target.name === 'type') {
      $('#stdio').hidden = target.value !== 'stdio'
      $('#http').hidden = target.value !== 'http'
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault()
    const f = Object.fromEntries(new FormData(form))
    let entry = { title: f.title, body: f.body }
    if (kind === 'skills') entry = f.source
    if (kind === 'mcps')
      entry =
        f.type === 'http'
          ? { type: f.type, url: f.url, tokenEnv: f.tokenEnv || undefined }
          : {
              type: f.type,
              command: f.command,
              args: f.args.split('\n').filter(Boolean),
              env: f.env.split(/[,\s]+/).filter(Boolean),
            }
    change(
      'save',
      { kind, id: f.id, data: entry, version: item?.version },
      online
        ? tr('Salvo na sua biblioteca online.', 'Saved to your online library.')
        : kind === 'memories'
          ? tr('Memória salva.', 'Memory saved.')
          : tr('Salvo. Aplique as mudanças em Agentes.', 'Saved. Apply changes under Agents.'),
    ).catch(failure)
  }
}
function confirmAgent(id) {
  const agent = data.agents.find((a) => a.id === id)
  const access = data.access?.[id]
  const skills = data.skills.filter(item => !access?.disabledSkills.includes(item.id))
  const servers = data.mcps.filter(item =>
    agent.review ? agent.review.servers.includes(item.id) : !access?.disabledServers.includes(item.id),
  )
  const paths = agent.changes?.length ? agent.changes : [agent.config, agent.instructions, agent.skills]
  dialog(
    agent.name,
    `${badge(agent)}
    <p>${tr("O SharingMD gerencia o MCP de memórias, um bloco de instruções e as cópias locais da biblioteca. Configurações anteriores são salvas em backup.", "SharingMD manages the memory server, a block of instructions, and local library copies. Previous settings are backed up.")}</p>
    <strong>${agent.changes?.length ? tr('Arquivos a atualizar', 'Files to update') : tr('Caminhos locais', 'Local paths')}</strong>
    <pre>${paths.map(esc).join('\n')}</pre>
    <p>${access?.gateway ? tr('Gateway local', 'Local gateway') : tr('Modo direto', 'Direct mode')} · ${skills.length} ${skills.length === 1 ? 'skill' : 'skills'} · ${servers.length} ${servers.length === 1 ? tr('servidor MCP adicional', 'additional MCP server') : tr('servidores MCP adicionais', 'additional MCP servers')}</p>
    ${agent.review?.external.length ? tr('<p>MCPs próprios do agente, fora do Gateway e sem alterações pelo SharingMD: ', '<p>Agent’s own MCP servers outside the gateway, unchanged by SharingMD: ') + agent.review.external.map(esc).join(', ') + '.</p>' : ''}
    ${agent.error ? '<p class="danger">' + esc(errorMessage(agent.error)) + '</p>' : ''}
    ${servers.map((item) => '<pre>' + esc(item.id + ' · ' + JSON.stringify(item.config)) + '</pre>').join('')}
    ${!agent.error && !agent.changes?.length
      ? tr('<small>A configuração está em dia. Não há arquivos a atualizar.</small>', '<small>Configuration is up to date. No files need updating.</small>')
      : tr('<small>Revise os comandos e scripts antes de aplicar. Reinicie o agente após as mudanças.</small>', '<small>Review commands and scripts before applying. Restart the agent afterward.</small>')}
    <div class="form-actions">${agent.connected ? button('disconnect:' + id, tr('Desconectar', 'Disconnect'), null, 'danger') : ''}${button('close', tr('Fechar', 'Close'))}
    ${agent.changes?.length ? button('apply:' + id, agent.connected ? tr('Aplicar mudanças', 'Apply changes') : tr('Conectar', 'Connect'), 'check', 'primary') : ''}</div>`,
  )
}
const normalize = (value) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
function searchDialog() {
  dialog(
    tr('Buscar na biblioteca', 'Search library'),
    `<label class="query">${icon('search', 20)}<input id="query" type="search" aria-label="${tr("Buscar", "Search")}" placeholder="${tr("Buscar memórias, skills e MCPs…", "Search memories, skills, and MCP servers…")}" autocomplete="off"></label>
    <div id="resultCount" role="status"></div><div id="results"></div>
    <div class="hints"><kbd>↑</kbd><kbd>↓</kbd> ${tr("Navegar", "Navigate")} <kbd>↵</kbd> ${tr("Abrir", "Open")} <kbd>Esc</kbd> ${tr("Fechar", "Close")}</div>`,
  )
  const query = $('#query')
  const results = $('#results')
  const index = allItems().map((item) => ({
    item,
    text: normalize(
      [item.id, item.title, item.body, item.description, item.source, JSON.stringify(item.config)].join(' '),
    ),
  }))
  const update = () => {
    const q = normalize(query.value)
    const matches = index.filter(({ text }) => text.includes(q))
    $('#resultCount').textContent = q
      ? matches.length + (matches.length === 1 ? tr(' resultado', ' result') : tr(' resultados', ' results'))
      : tr('Itens recentes', 'Recent items')
    results.innerHTML =
      matches.map(({ item }) => itemRow(item, true)).join('') ||
      `<div class="empty">${emptyMark('search')}<h2>${q ? tr('Nenhum resultado', 'No results') : tr('Biblioteca vazia', 'Empty library')}</h2><p>${q ? tr('Tente outra palavra ou confira a grafia.', 'Try another word or check the spelling.') : tr('Os itens que você adicionar vão aparecer aqui.', 'Items you add will appear here.')}</p></div>`
    results.scrollTop = 0
  }
  query.oninput = update
  $('.modal-body').onkeydown = (event) => {
    if (event.isComposing) return
    const target = event.target
    if (target === query && event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      results.querySelector('button')?.click()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const next =
      target === query
        ? results.querySelector('button')
        : event.key === 'ArrowDown'
          ? target.nextElementSibling
          : target.previousElementSibling
    ;(next || query).focus()
  }
  update()
}
function toggleNew(open) {
  if (!$('#create')) return
  $('#create').hidden = !open
  $('[data-action="newMenu"]').setAttribute('aria-expanded', open)
}
async function handle(command) {
  const [action, key, id] = command.split(':')
  switch (action) {
    case 'start':
      return start()
    case 'retry':
      return refresh(true)
    case 'usage':
      return analyzeUsage()
    case 'copyPrompt':
    case 'copyInstall':
    case 'copyStart': {
      const source = $({ copyPrompt: '#prompt', copyInstall: '#install', copyStart: '#start' }[action])
      try {
        await navigator.clipboard.writeText(source.textContent)
        toast(action === 'copyPrompt' ? tr('Prompt copiado. Cole no seu agente.', 'Prompt copied. Paste it into your agent.') : tr('Comando copiado.', 'Command copied.'))
      } catch {
        if (source.closest('details')) source.closest('details').open = true
        getSelection().selectAllChildren(source)
        toast(tr('Texto selecionado. Pressione Ctrl+C ou ⌘C.', 'Text selected. Press Ctrl+C or ⌘C.'))
      }
      break
    }
    case 'download': {
      const item = data[key].find((entry) => entry.id === id)
      const content =
        key === 'memories'
          ? '# ' + item.title + '\n\n' + item.body + '\n'
          : key === 'skills'
            ? item.source
            : JSON.stringify(item.config, null, 2) + '\n'
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' }))
      link.download = id + (key === 'mcps' ? '.json' : key === 'skills' ? '-SKILL.md' : '.md')
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 5000)
      break
    }
    case 'quit':
      if (confirm(tr('Encerrar o SharingMD neste dispositivo?', 'Quit SharingMD on this device?'))) {
        await api('quit')
        disposePage?.()
        sessionStorage.removeItem('session')
        document.body.className = 'locked'
        $('main').innerHTML =
          tr('<div class="panel empty"><h1>SharingMD encerrado</h1><p>Você já pode fechar esta aba.</p></div>', '<div class="panel empty"><h1>SharingMD has closed</h1><p>You can close this tab now.</p></div>')
        data = null
      }
      break
    case 'menu':
      setMenu($('#sidebar').inert)
      break
    case 'clear':
      $('#filter').value = ''
      $('#filter').dispatchEvent(new Event('input', { bubbles: true }))
      $('#filter').focus()
      break
    case 'theme':
      window.sharingTheme.set(key)
      break
    case 'newMenu':
      toggleNew($('#create').hidden)
      break
    case 'new':
    case 'edit':
      editor(key, id)
      break
    case 'close':
      modal.close()
      break
    case 'help':
      if (online) {
        dialog(
          tr('Ajuda e atalhos', 'Help and shortcuts'),
          `<p>Use <kbd>${shortcut} K</kbd> ${tr("para buscar,", "to search,")} <kbd>${shortcut} ↵</kbd> ${tr("para salvar e", "to save, and")} <kbd>Esc</kbd> ${tr("para fechar a janela.", "to close the window.")}</p>
        <p>${tr("Os itens online são salvos na sua conta. Para configurar o Claude Code e o Codex, abra", "Online items are saved to your account. To set up Claude Code and Codex, open")} <a class="inline" href="#agents">${tr("Conectar agentes", "Connect agents")}</a>. Use <a class="inline" href="#sync">${tr("Transferir arquivos", "Transfer files")}</a> ${tr("para levar itens entre as bibliotecas.", "to move items between libraries.")}</p>
        <p>${tr("No macOS 14 ou superior,", "On macOS 14 or later,")} <a class="inline" download href="/downloads/SharingMD-MAC_VERSION.dmg">${tr("baixe o app para Mac", "download the Mac app")}</a> ${tr("e arraste-o para Aplicativos.", "and drag it to Applications.")}</p><a class="secondary" href="/">${tr("Voltar ao site", "Back to site")}</a>`,
        )
        break
      }
      dialog(
        tr('Ajuda e atalhos', 'Help and shortcuts'),
        `<p>Use <kbd>${shortcut} K</kbd> ${tr("para buscar,", "to search,")} <kbd>${shortcut} ↵</kbd> ${tr("para salvar e", "to save, and")} <kbd>Esc</kbd> ${tr("para fechar a janela.", "to close the window.")}</p>
      <h3>${tr("Como começar", "Getting started")}</h3><ol><li>${tr("Adicione uma memória ou importe uma skill.", "Add a memory or import a skill.")}</li><li>${tr("Conecte Claude Code e Codex em Agentes.", "Connect Claude Code and Codex under Agents.")}</li><li>${tr("Reinicie os agentes e peça para consultar as memórias do SharingMD.", "Restart the agents and ask them to look up SharingMD memories.")}</li><li>${tr("Configure o mesmo remoto Git nos dois computadores para sincronizar.", "Set up the same Git remote on both computers to sync.")}</li></ol><small>${tr("Biblioteca", "Library")}</small><pre>${esc(data.library)}</pre>`,
      )
      break
    case 'search':
      searchDialog()
      break
    case 'cloud':
      if (online) $('#openCloud')?.click()
      break
    case 'agent':
      confirmAgent(key)
      break
    case 'preview':
      editor('mcps', null, { id, ...(await api('preview', { key, id })) })
      break
    case 'checkInstalled':
      toast(tr('Consultando as CLIs dos agentes…', 'Asking the agents’ CLIs…'))
      installedStatuses = await api('installedStatus')
      render()
      toast(tr('Logins verificados.', 'Logins checked.'))
      break
    case 'requestRemoval': {
      const other = data.devices[Number(key)]
      const server = other.servers[Number(id)]
      if (
        confirm(
          tr('Pedir a ', 'Ask ') + other.name + tr(' para remover ', ' to remove ') + server.name + tr(' do ', ' from ') + agentNames[server.agent] +
            tr('? O pedido segue na próxima sincronização e é aplicado quando ', '? The request goes out with your next sync and is applied, with a backup, when ') + other.name + tr(' sincronizar, com backup.', ' syncs.'),
        )
      )
        await change(
          'requestRemoval',
          { device: other.id, agent: server.agent, name: server.name, project: server.project },
          tr('Pedido salvo. Sincronize para enviá-lo a ', 'Request saved. Sync to send it to ') + other.name + '.',
        )
      break
    }
    case 'uninstall': {
      const server = data.installed.servers[Number(key)]
      const agentName = server.agent === 'claude' ? 'Claude Code' : 'Codex'
      if (
        confirm(
          tr('Remover ', 'Remove ') + server.name + tr(' do ', ' from ') + agentName + (server.project ? tr(' no projeto ', ' in project ') + server.project : '') +
            tr('? O SharingMD salva um backup da configuração. Logins já feitos continuam guardados pelo agente até você revogá-los no serviço.', '? SharingMD backs up the settings. The agent keeps existing logins until you revoke them in the service.'),
        )
      )
        await change(
          'removeInstalled',
          { agent: server.agent, name: server.name, project: server.project, fingerprint: server.fingerprint },
          tr('MCP removido. Reinicie ', 'MCP server removed. Restart ') + agentName + '.',
        )
      break
    }
    case 'apply':
      await change(
        'apply',
        { key, revision: data.agents.find((a) => a.id === key).revision },
        tr('Aplicado. Reinicie o agente.', 'Applied. Restart the agent.'),
      )
      break
    case 'disconnect':
      if (
        confirm(tr('Remover do agente as integrações instaladas pelo SharingMD? A biblioteca será preservada.', 'Remove the integrations SharingMD installed for this agent? Your library will be preserved.'))
      )
        await change('apply', { key, disconnect: true }, tr('Agente desconectado.', 'Agent disconnected.'))
      break
    case 'pin': {
      const memory = data.memories.find(item=>item.id===key)
      await change('pin',{id:key,version:memory.version,pinned:!memory.pinned},memory.pinned ? tr('Memória desafixada.', 'Memory unpinned.') : tr('Memória fixada no início da lista.', 'Memory pinned to the top.'))
      break
    }
    case 'remove': {
      const item = data[key].find((entry) => entry.id === id)
      if (
        confirm(
          online
            ? tr('Excluir ', 'Delete ') + id + tr(' da sua conta online? Esta ação não pode ser desfeita.', ' from your online account? This cannot be undone.')
            : tr('Remover ', 'Remove ') + id + tr(' da biblioteca e propagar a exclusão na próxima sincronização?', ' from the library and sync the deletion next time?'),
        )
      )
        await change(
          'remove',
          { kind: key, id, version: item.version },
          online ? tr('Item excluído da sua conta.', 'Item deleted from your account.') : tr('Item movido para a lixeira local.', 'Item moved to local trash.'),
        )
      break
    }
    case 'memoryImport':
      if (!online) await memoryImport()
      break
    case 'import':
      if (
        confirm(
          tr('Copiar a pasta completa de ', 'Copy the entire folder for ') +
            id +
            tr(' para a biblioteca? Confira se não há dados privados nos arquivos.', ' to your library? Check the files for private data first.'),
        )
      )
        await change('import', { key, id }, tr('Skill importada. Aplique em Agentes.', 'Skill imported. Apply it under Agents.'))
      break
    case 'sync':
      await change('sync', {}, tr('Biblioteca sincronizada.', 'Library synced.'))
      break
  }
}
document.addEventListener('click', (event) => {
  const command = event.target.closest('[data-action]')?.dataset.action
  if (command !== 'newMenu') {
    if (event.target.closest('#create')) $('[data-action="newMenu"]').focus()
    toggleNew(false)
  }
  if (
    mobile.matches &&
    document.body.classList.contains('menu') &&
    (event.target.closest('a') || command === 'help' || command === 'quit')
  )
    setMenu(false)
  if (event.target.closest('#modal a[href^="#"]')) modal.close()
  if (command) handle(command).catch(failure)
})
document.addEventListener('focusin', (event) => {
  if (!event.target.closest('.new')) toggleNew(false)
})
document.addEventListener('input', ({ target }) => {
  if (target.id !== 'filter') return
  const q = normalize(target.value)
  let count = 0
  for (const row of document.querySelectorAll('#list > .row, #list > .memory-row')) {
    row.hidden = !normalize(row.textContent).includes(q)
    if (!row.hidden) count++
  }
  $('#noMatches').hidden = !!count
  $('.panel-head h2').textContent = count + (count === 1 ? ' item' : tr(' itens', ' items'))
})
document.addEventListener('submit', (event) => {
  if (event.target.id !== 'syncForm') return
  event.preventDefault()
  const remote = event.target.elements.remote.value.trim()
  if (
    remote === data.sync.remote ||
    confirm(
      tr('Enviar e receber toda a biblioteca com ', 'Send and receive your entire library with ') +
        remote +
        tr('? Confirme que é um repositório privado e confiável.', '? Confirm this is a trusted private repository.'),
    )
  )
    change('sync', { remote }, tr('Biblioteca sincronizada.', 'Library synced.')).catch(failure)
})
document.addEventListener('keydown', (event) => {
  if (event.isComposing) return
  if (modal.open && (event.metaKey || event.ctrlKey) && event.key === 'Enter' && $('#editForm')) {
    event.preventDefault()
    $('#editForm').requestSubmit()
  }
  if (!modal.open && event.key === 'Escape') {
    if ($('#create:not([hidden])')) {
      toggleNew(false)
      $('[data-action="newMenu"]').focus()
    } else if (mobile.matches && document.body.classList.contains('menu')) setMenu(false)
  }
  if (event.target.closest('.new') && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
    event.preventDefault()
    toggleNew(true)
    const options = [...document.querySelectorAll('#create button')]
    const step = event.key === 'ArrowDown' ? 1 : -1
    const index = options.indexOf(event.target)
    options[
      index === -1 ? (step === 1 ? 0 : options.length - 1) : (index + step + options.length) % options.length
    ].focus()
  }
  if (data && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !modal.open) {
    event.preventDefault()
    if (mobile.matches && document.body.classList.contains('menu')) setMenu(false)
    searchDialog()
  }
})
window.addEventListener('hashchange', () => {
  usageReport = null
  usageFilters.server = ''
  modal.close()
  if (data) {
    if (mobile.matches && document.body.classList.contains('menu')) setMenu(false)
    render()
    $('main').tabIndex = -1
    $('main').focus()
  }
  window.scrollTo(0, 0)
})
window.addEventListener('focus', () => {
  if (
    data &&
    !busy &&
    !modal.open &&
    !$('#extension') &&
    !$('#syncForm') &&
    !$('#environment') &&
    !$('#filter')?.value &&
    !$('#create:not([hidden])') &&
    !document.body.classList.contains('locked')
  )
    refresh().catch(failure)
})

export function mountPortal(connection, initial) {
  portal = connection
  data = initial
  render()
}
if (!online) start()
