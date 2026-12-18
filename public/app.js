import { artwork } from './artwork.js'

const $ = (selector) => document.querySelector(selector)
const online = document.body.hasAttribute('data-portal')
let portal
if (!online && location.hash.startsWith('#key=')) {
  sessionStorage.session = location.hash.slice(5)
  history.replaceState(null, '', '/')
}
const session = !online && sessionStorage.session
const modal = $('#modal')
const kinds = ['memories', 'skills', 'mcps']
const names = {
  home: 'Visão geral',
  gateway: 'Gateway',
  graph: 'Grafo de memórias',
  usage: 'Uso',
  memories: 'Memórias',
  skills: 'Skills',
  mcps: 'Servidores MCP',
  agents: 'Agentes',
  sync: 'Sincronização',
  import: 'Importar skills',
}
const singular = { memories: 'Memória', skills: 'Skill', mcps: 'Servidor MCP' }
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
  gateway: 'Escolha o que cada agente pode usar e acompanhe as chamadas MCP neste dispositivo.',
  graph: 'Explore as conexões entre as memórias da sua biblioteca.',
  usage: 'Veja quais skills e ferramentas MCP os agentes usam neste dispositivo.',
  home: 'Gerencie o contexto compartilhado entre seus agentes.',
  memories: 'Notas em Markdown que seus agentes podem consultar e atualizar.',
  skills: 'Instruções, scripts e recursos reutilizáveis entre agentes.',
  mcps: 'Compartilhe configurações de ferramentas e mantenha as credenciais locais.',
  agents: 'Revise e aplique a biblioteca em cada agente deste dispositivo.',
  sync: 'Use um repositório Git privado para manter seus dispositivos em dia.',
  import:
    'Escolha quais pastas locais copiar para a biblioteca. Revise scripts e arquivos antes de compartilhar.',
}
if (online) {
  delete names.import
  delete names.usage
  delete names.gateway
  names.home = 'Minha biblioteca'
  names.agents = 'Conectar agentes'
  names.sync = 'Transferir arquivos'
  icons.sync = 'files'
  subtitles.home = 'Acesse suas memórias, skills e servidores MCP em qualquer navegador.'
  subtitles.memories = 'Notas em Markdown da sua conta. Importe um arquivo ou comece do zero.'
  subtitles.skills = 'Guarde e edite instruções em SKILL.md. Scripts e anexos ficam na sua máquina.'
  subtitles.mcps =
    'Salve configurações sem credenciais. Autorize conectores HTTPS compatíveis em Cloud.'
  subtitles.agents = 'Use o Cloud para dar acesso à biblioteca online ou configure o app no computador do agente.'
  subtitles.sync = 'Você escolhe o que copiar entre sua conta e o painel local.'
}
const actions = { memories: 'Nova memória', skills: 'Nova skill', mcps: 'Novo servidor MCP' }
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icon = (name, size = 17) =>
  `<i data-lucide="${name}" width="${size}" height="${size}" aria-hidden="true"></i>`
const button = (action, label, glyph, cls = 'secondary') =>
  `<button type="button" class="${cls}" data-action="${esc(action)}">${glyph ? icon(glyph, 16) : ''}${label}</button>`
const arrow = icon('chevron-right', 16)
const page = () => (Object.hasOwn(names, location.hash.slice(1)) ? location.hash.slice(1) : 'home')
const format = (time) =>
  new Date(time).toLocaleString('pt-BR', {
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
const draw = () => lucide.createIcons({ attrs: { 'stroke-width': 1.8 } })
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
const mobile = matchMedia('(max-width: 850px)')
const themes = [
  ['light', 'Claro', 'sun'],
  ['dark', 'Escuro', 'moon'],
  ['system', 'Sistema', 'monitor'],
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
  })
  if (response.status === 403) {
    disposePage?.()
    data = null
    modal.close()
    document.body.classList.remove('menu')
    $('#workspace').inert = false
    document.body.classList.add('locked')
    $('main').innerHTML =
      '<div class="panel empty"><img width="54" src="/icon.svg" alt=""><h1>SharingMD</h1><p>Cole o link privado exibido por <code>sharingmd web</code> no seu terminal.</p><form id="unlock"><input aria-label="Link privado" type="password" autocomplete="off" placeholder="http://127.0.0.1:4317/#key=…" required><button class="primary">Abrir biblioteca</button></form></div>'
    $('#unlock').onsubmit = (event) => {
      event.preventDefault()
      const key = $('#unlock input')
        .value.trim()
        .match(/(?:^|#key=)([a-f0-9]{64})$/)?.[1]
      if (!key) return toast('Confira o link copiado.', true)
      sessionStorage.session = key
      location.reload()
    }
    throw Error(session ? 'Link inválido ou expirado.' : 'Use o link do terminal.')
  }
  const result = await response.json()
  if (!response.ok) throw Error(result.error)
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
async function refresh() {
  const request = ++revision
  const snapshot = await api('state')
  if (revision !== request) return
  data = snapshot
  render()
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
    ? `<span class="device-icon">${icon('cloud-check', 19)}</span><div><strong>Biblioteca online</strong><small>sharingmd.com</small></div>`
    : `<span class="device-icon">${icon(data.os === 'darwin' ? 'laptop' : 'monitor', 19)}</span><div><strong>${esc(data.machine)}</strong><small>${data.os === 'darwin' ? 'macOS' : 'Linux'} · Local</small></div>`
  const expanded = mobile.matches === document.body.classList.contains('menu')
  $('#sidebar').inert = !expanded
  $('#sidebar').innerHTML =
    `<div class="brand-row"><a class="brand" href="#home"><img src="/icon.svg" width="31" height="31" alt="">SharingMD</a>
    <button data-action="menu" class="icon-button" aria-label="Fechar menu">${icon('x')}</button></div>
    <nav aria-label="Principal">${link('home')}${online ? '' : link('gateway') + link('usage')}<h2>Biblioteca</h2>${link('memories')}${link('graph')}${link('skills')}${link('mcps')}<h2>Configuração</h2>${link('agents')}${link('sync')}</nav>
    <div class="foot">${data.desktop ? button('quit', 'Encerrar app', 'power', 'nav') : ''}<button class="nav" data-action="help">${icon('circle-help')}Ajuda e atalhos</button>
    <div class="themes" role="group" aria-label="Aparência">${themes
      .map(
        ([value, name, glyph]) =>
          `<button data-action="theme:${value}" data-appearance-choice="${value}" aria-pressed="${window.sharingTheme.preference === value}" title="${name}" aria-label="Tema ${name.toLowerCase()}">${icon(glyph, 15)}<span>${name}</span></button>`,
      )
      .join('')}</div>
    <div class="device">${device}</div></div>`
  $('#workspace header').innerHTML =
    `<button class="icon-button" data-action="menu" aria-label="Alternar menu" aria-controls="sidebar" aria-expanded="${expanded}">${icon('panel-left', 18)}</button><span class="divider"></span><a class="breadcrumb" href="#home">Espaço pessoal ${arrow}</a><strong>${names[current]}</strong>
    <button data-action="search" class="search" aria-label="Buscar na biblioteca">${icon('search', 16)}<span>Buscar na biblioteca</span><kbd>${shortcut} K</kbd></button>`
}
function badge(agent) {
  const [label, cls] = agent.error
    ? ['Revisar', 'warn']
    : !agent.connected
      ? ['Não conectado', '']
      : agent.changes.length
        ? ['Atualizar', 'warn']
        : ['Conectado', 'good']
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
  return `<section class="panel syncbox"><div class="panel-head"><h2>Sincronização</h2>${remote ? '<a href="#sync" class="open-link">Detalhes ' + arrow + '</a>' : ''}</div>
    <div class="sync-body"><span class="sync-icon ${remote && !pending ? 'good' : ''}">${icon(remote && !pending ? 'cloud-check' : 'git-branch', 21)}</span>
    <div><strong>${!remote ? 'Somente neste dispositivo' : pending ? 'Alterações locais' : 'Última sincronização'}</strong>
    <small>${remote ? format(lastSync) : 'Conecte outros dispositivos via Git.'}</small></div>
    ${remote ? button('sync', 'Sincronizar', 'refresh-cw') : '<a href="#sync" class="secondary">Configurar ' + icon('arrow-right', 15) + '</a>'}</div></section>`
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
    ${online ? '' : `<div class="pair"><section class="panel"><div class="panel-head"><h2>Agentes</h2><a href="#agents" class="open-link">Gerenciar ${arrow}</a></div>${agentRows()}</section>${syncCard()}</div>
    <a class="panel gateway-entry" href="#gateway"><span class="sync-icon">${icon('waypoints', 21)}</span>
    <div><h2>Gateway</h2><small>Controle o acesso por agente e veja as chamadas MCP ao vivo.</small></div>${arrow}</a>`}
    ${
      items.length
        ? `<section class="panel"><div class="panel-head"><h2>${icon('history', 17)} Itens recentes</h2><span class="caption">Última edição</span></div>${items
            .slice(0, 6)
            .map((item) => itemRow(item, true))
            .join('')}</section>`
        : available.length
          ? `<section class="panel"><div class="panel-head"><h2>Skills disponíveis para importar <span class="count">${available.length}</span></h2><a href="#import" class="open-link">Ver todas ${arrow}</a></div>${available.slice(0, 4).map(importRow).join('')}</section>`
          : `<section class="panel empty">${emptyMark('notebook-pen')}<div><h2>Crie sua primeira memória</h2><p>${online ? 'Escreva uma nota ou importe um arquivo Markdown do seu computador.' : 'Salve uma preferência ou decisão de projeto para consultar em qualquer agente.'}</p></div>${button('new:memories', 'Nova memória', 'plus', 'primary')}</section>`
    }
    ${
      online
        ? `<section class="panel intro connect"><div class="agent-icons">${logo('claude')}${logo('codex')}</div>
      <div><h2>Usar com Claude Code e Codex</h2><p>Configure os agentes no Mac ou no servidor e escolha os arquivos que quer compartilhar.</p></div>
      <a href="#agents" class="secondary">Conectar agentes ${arrow}</a></section>
      <p class="note">${icon('download')}<a class="inline" download href="/downloads/SharingMD-MAC_VERSION.dmg">Baixar o app nativo para Mac · vMAC_VERSION</a></p>`
        : ''
    }`
}
let installedStatuses = null
const installedLabels = {
  'signed-out': ['Login necessário', 'warn'],
  connected: ['Conectado', 'good'],
  failed: ['Falha ao conectar', 'warn'],
  unknown: ['Login não informado', ''],
  unavailable: ['CLI não encontrada', ''],
}
const installedKey = (server) => server.agent + '/' + (server.project ?? '') + '/' + server.name
const agentNames = { claude: 'Claude Code', codex: 'Codex' }
function installedRow(server, actions, extra = '') {
  const where = server.project ? 'Projeto ' + server.project : 'Todos os projetos'
  return `<div class="row">${logo(server.agent)}<div class="details"><strong>${esc(server.name)}</strong><small>${agentNames[server.agent]} · ${server.remote ? 'Remoto' : 'Local'} · ${esc(where)}${server.enabled ? '' : ' · Desativado'}</small><small><code>${esc(server.summary)}</code></small></div>${extra}${
    server.managed ? '<span class="badge">Gerenciado pelo SharingMD</span>' : actions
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
        ? button('preview:' + server.agent + ':' + server.name, 'Revisar', 'download')
        : ''
    return installedRow(
      server,
      review + button('uninstall:' + index, 'Remover', 'trash-2'),
      label ? `<span class="badge ${cls}">${label}</span>` : '',
    )
  })
  let content = `<section class="panel native"><div class="panel-head"><h2>Este dispositivo · ${esc(data.device?.name ?? data.machine)} <span class="count">${servers.length}</span></h2>${button('checkInstalled', 'Verificar logins', 'refresh-cw')}</div>
    ${errors.map((e) => `<div class="row"><div class="details"><small>${esc(e.error)}</small></div></div>`).join('')}${local.join('') || '<div class="row"><div class="details"><small>Nenhum MCP configurado no Claude Code ou no Codex.</small></div></div>'}</section>`
  for (const [deviceIndex, other] of (data.devices ?? []).entries()) {
    const rows = other.servers.map((server, index) =>
      installedRow(
        server,
        server.pending
          ? '<span class="badge warn">Remoção pendente</span>'
          : button('requestRemoval:' + deviceIndex + ':' + index, 'Remover', 'trash-2'),
      ),
    )
    const failed = other.results.filter((r) => r.status === 'failed').slice(0, 3)
    content += `<section class="panel native"><div class="panel-head"><h2>${esc(other.name)} <span class="count">${other.servers.length}</span></h2><span class="caption">${other.updated ? 'Atualizado em ' + format(other.updated) : ''}</span></div>
      ${rows.join('') || '<div class="row"><div class="details"><small>Nenhum MCP configurado.</small></div></div>'}
      ${failed.map((r) => `<div class="row"><div class="details"><strong>Remoção recusada · ${esc(r.name)}</strong><small>${esc(r.reason ?? '')}</small></div></div>`).join('')}</section>`
  }
  return `<h2 class="section-title">MCPs instalados nos agentes</h2>` + content
}
function importRow(skill) {
  return `<div class="row"><span class="tile skills">${icon('layers', 18)}</span><div class="details"><strong>${esc(skill.id)}</strong><small>${esc(skill.error || skill.description)}</small></div><span class="origin">${logo(skill.key)}${skill.key === 'claude' ? 'Claude Code' : 'Codex'}</span>
    ${skill.error ? '<span class="badge warn">Indisponível</span>' : button('import:' + skill.key + ':' + skill.id, 'Importar', 'download')}</div>`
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
  const label = item.pinned ? 'Desafixar' : 'Fixar'
  return `<div class="memory-row">${row}<button class="icon-button" data-action="pin:${esc(id)}" aria-label="${label} ${esc(item.title)}" aria-pressed="${!!item.pinned}" title="${label}">${icon('pin', 16)}</button></div>`
}
function portalSettings(key) {
  if (key === 'sync')
    return `
    <section class="panel content"><h2>${icon('download')} Da web para os agentes</h2>
      <p>Abra um item e clique em <strong>Baixar</strong>. No painel local, crie um item da mesma categoria, selecione o arquivo, revise e salve. Para ativar uma skill ou um MCP, revise a configuração em Agentes.</p>
      <a href="#agents" class="secondary">Configurar o painel local ${arrow}</a></section>
    <section class="panel content"><h2>${icon('upload')} Do computador para a web</h2>
      <p>Em Novo, escolha a categoria e selecione o arquivo. Confira o conteúdo antes de salvar na conta. São aceitos Markdown, SKILL.md sem arquivos auxiliares e JSON de MCP do SharingMD.</p>
      <a href="#home" class="secondary">Ir para a biblioteca ${arrow}</a></section>
    <section class="note">${icon('info')}<p>Os arquivos são cópias independentes. A sincronização por Git funciona entre as instalações locais. A biblioteca online aceita até 500 itens e 5 MB no total.</p></section>`
  return `<section class="panel content">
    <h2>${icon('cloud')} Compartilhar por MCP</h2>
    <p>Conecte um agente à biblioteca online mesmo com o computador desligado. Crie uma chave por agente ou pessoa, escolha os itens e acompanhe o uso.</p>
    ${button('cloud', 'Gerenciar acessos', 'key-round', 'primary')}
    </section>
    <section class="panel content">
    <h2>${icon('laptop')} App para Mac</h2>
    <p>No macOS 14 ou superior, abra o DMG e arraste o SharingMD para Aplicativos. Abra o app e escolha Agentes para conectar Claude Code e Codex. A biblioteca local é independente da conta online.</p>
    <a class="secondary" download href="/downloads/SharingMD-MAC_VERSION.dmg">${icon('download')} Baixar para Mac · vMAC_VERSION</a>
    </section>
    <section class="panel content">
    <h2>${icon('sparkles')} Configurar a CLI com um agente</h2>
    <p>Escolha onde seus agentes rodam. Cole o prompt no Claude Code ou no Codex para que ele verifique os requisitos e instale a CLI.</p>
    <div class="setup-actions"><select aria-label="Ambiente" id="environment"><option value="local">Neste computador</option><option value="server">No servidor</option><option value="both">Mac e servidor</option></select>
    ${button('copyPrompt', 'Copiar prompt', 'copy', 'primary')}</div>
    <details><summary>Ver prompt completo</summary><pre id="prompt">${esc(portal.instructions('local'))}</pre></details>
    </section>
    <section class="panel content">
      <h2>${icon('terminal')} Instalar manualmente no Mac ou Linux</h2>
      <p>Instale o <a class="inline" href="https://nodejs.org/pt-br/download" target="_blank" rel="noopener">Node.js 22.16+ com npm</a>. Depois cole o comando no Terminal. Ele instala a CLI no seu usuário, inicia o serviço e abre o painel local no navegador.</p>
      <pre id="install">${esc(portal.installAndOpen)}</pre>${button('copyInstall', 'Copiar instalação e abertura', 'copy')}
      <p>Em Agentes, confira as mudanças antes de conectar. Para reabrir o painel depois, use este comando.</p>
      <pre id="start">~/.local/bin/sharingmd app</pre>${button('copyStart', 'Copiar comando', 'copy')}
      <p>Em um servidor sem interface gráfica, siga as <a class="inline" href="/#faq" target="_blank" rel="noopener">instruções de acesso por SSH</a>.</p>
    </section>
    <section class="note">${icon('info')}<p>Instalar a CLI não sincroniza os dados da conta com os agentes. <a class="inline" href="#sync">Veja como transferir arquivos.</a></p></section>`
}
function settingsContent(key) {
  if (online) return portalSettings(key)
  if (key === 'agents')
    return `<section class="panel">${agentRows()}</section>
    <section class="note">${icon('info')}<p>Ao conectar, o SharingMD instala o servidor de memórias, adiciona instruções globais e copia as skills e os MCPs da biblioteca. Novas memórias ficam disponíveis imediatamente. Aplique outras mudanças pelo agente e reinicie a sessão.</p></section>`
  return `<section class="panel content"><h2>${icon('git-branch', 19)} Repositório da biblioteca</h2>
    <p>Use um remoto privado e exclusivo, vazio na primeira vez. O SharingMD envia memórias, pastas de skills e definições de MCP para a branch main.</p>
    <form id="syncForm"><label>Endereço Git<input name="remote" value="${esc(data.sync.remote)}" required placeholder="usuario@servidor:sharingmd.git"></label>
    <div class="form-actions"><span>${data.sync.lastSync ? 'Última sincronização · ' + format(data.sync.lastSync) : 'Ainda não sincronizado'}</span><button class="primary">${icon('refresh-cw', 16)} Sincronizar agora</button></div></form></section>
    <section class="panel content"><h2>Usar seu servidor via SSH</h2><p>Crie um remoto no servidor e use o caminho absoluto no campo acima.</p>
    <pre>git init --bare -b main ~/sharingmd.git</pre>
    <p>No Mac, use o endereço SSH do mesmo remoto. Sincronize em cada dispositivo quando fizer mudanças. Revise as skills e os MCPs recebidos antes de aplicá-los em Agentes.</p>
    <small>Biblioteca local</small><pre>${esc(data.library)}</pre></section>`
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
    ${picker('days', 'Período', [[7, 'Últimos 7 dias'], [30, 'Últimos 30 dias']])}
    ${picker('agent', 'Agente', [['all', 'Todos os agentes'], ['claude', 'Claude Code'], ['codex', 'Codex']])}
    ${report?.servers.length ? picker('server', 'Servidor MCP', [['', 'Todos os MCPs e skills'], ...report.servers.map(s => [s,s])]) : ''}
    ${button('usage', scanning ? 'Analisando…' : report ? 'Atualizar' : 'Analisar uso', report ? 'refresh-cw' : 'chart-column', 'primary')}</div>
    <small role="status">${scanning ? 'Lendo sessões locais…' : report ? `${report.files} ${report.files === 1 ? 'arquivo' : 'arquivos'} de sessão · ${report.partial ? 'Análise parcial. Alguns arquivos ou registros foram ignorados.' : 'Análise concluída.'}` : 'A análise lê o histórico local dos agentes selecionados, inclusive de outros projetos. O relatório fica em memória e não inclui conversas nem argumentos.'}</small></section>`
  if (!report || scanning) return filters
  const { totals, daily, recent } = report
  if (!recent.length) return filters + `<section class="panel empty">${emptyMark('chart-no-axes-column')}<h2>Nenhuma atividade encontrada</h2><p>Confira os filtros e se o agente salva sessões nesta máquina. Instalar uma skill ou configurar um MCP não conta como uso.</p></section>`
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
    const date = new Date(at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: report.timeZone })
    const label = `${date} · ${skills} em skills · ${mcps} chamadas MCP`
    const h = mcps * 100 / max
    const total = (mcps + skills) * 100 / max
    return `<div title="${label}"><svg role="img" aria-label="${label}" width="100%" height="104" viewBox="0 0 20 104" preserveAspectRatio="none">
      <rect x="1" width="18" y="${102 - h}" height="${h}" fill="var(--brand)"/>
      <rect x="1" width="18" y="${102 - total}" height="${total - h}" fill="var(--green)"/>
      </svg><small>${daily.length === 7 || i % 5 === 2 ? date : ''}</small></div>`
  }).join('')
  const ranking = (title, items, kind) => {
    const row = (item) => `<div class="row"><div class="details"><strong>${esc(kind === 'agent' ? agentName(item.name) : item.name)}</strong>
      <small>${format(item.last)}${item.reads ? ' · ' + item.reads + ' leituras' : ''}${item.errors ? ' · ' + item.errors + ' erros' : ''}</small></div><b>${item.count}</b></div>`
    return `<section class="panel usage-list"><div class="panel-head"><h2>${title}</h2><small>${items.length}</small></div>
      ${items.slice(0, 5).map(row).join('') || '<div class="row">Sem registros no período.</div>'}
      ${items.length > 5 ? `<details><summary>Ver mais ${items.length - 5}</summary>${items.slice(5).map(row).join('')}</details>` : ''}</section>`
  }
  const stat = (title, value) => `<div class="panel stat"><div><span class="stat-label">${title}</span><b>${value}</b></div></div>`
  const rate = totals.known ? (totals.errors / totals.known).toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 1 }) : '—'
  return filters + `<div class="stats">
    ${usageFilters.server ? stat('Ferramentas', report.tools.length) : stat('Usos de skills', totals.skills)}
    ${stat('Chamadas MCP', totals.mcps)}${stat('Taxa de erro MCP', rate)}</div>
    <section class="panel"><div class="panel-head"><h2>Atividade diária</h2><small class="usage-legend">Pico de ${max} <span class="usage-skills">Skills</span> <span>MCP</span></small></div>
    <div class="usage-bars">${bars}</div><div class="usage-notes"><small>${totals.errors} erros em ${totals.known} chamadas MCP com resultado conhecido. ${totals.mcps - totals.known} sem resultado.</small>
    ${usageFilters.server ? '' : `<small>Skills incluem ${totals.skills - totals.reads} invocações e ${totals.reads} leituras de SKILL.md. Ler o arquivo não confirma a execução.</small>`}</div></section>
    ${usageFilters.server ? '' : `<div class="pair">${ranking('Skills', report.skills)}${ranking('Servidores MCP', report.mcps)}</div>`}
    <div class="pair">${ranking('Ferramentas MCP', report.tools)}${ranking('Atividade por agente', report.agents, 'agent')}</div>
    ${unused.length ? `<details class="panel usage-list"><summary>Sem uso detectado na biblioteca (${unused.length})</summary><div class="usage-notes"><small>Comparação por nome, limitada às sessões analisadas. Um item pode ter sido usado fora do histórico.</small></div>${unused.join('')}</details>` : ''}
    <section class="panel usage-list"><div class="panel-head"><h2>Atividade recente</h2><small>Até 30 registros</small></div>
    ${recent.map(e => `<div class="row">${logo(e.agent)}<div class="details"><strong>${esc(e.name)}${e.tool ? ' / ' + esc(e.tool) : ''}</strong>
      <small>${agentName(e.agent)} · ${{ mcp: 'MCP', skill: 'Skill', read: 'Leitura de SKILL.md' }[e.kind]} · ${format(e.at)}</small></div>
      ${e.status ? `<span class="badge ${e.status === 'ok' ? 'good' : 'warn'}">${e.status === 'ok' ? 'Sucesso' : 'Erro'}</span>` : ''}</div>`).join('')}</section>`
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
        refresh: () => current() && refresh(),
      })
      if (typeof dispose === 'function') {
        if (current()) disposePage = dispose
        else dispose()
      }
    } else {
      const { mountGateway } = await import('/gateway-ui.js')
      if (!current()) return
      disposePage = mountGateway(container, {
        data, api, change, dialog, modal, failure, esc, icon, logo, badge, button, draw, agentName,
        review: (id) => data && page() === 'gateway' && confirmAgent(id),
      })
    }
  } catch (error) {
    if (!current()) return
    container.innerHTML = '<div class="panel empty"><p>Não foi possível abrir esta página.</p>' +
      button('retry', 'Tentar novamente', 'refresh-cw') + '</div>'
    draw()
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
      ? `<div class="new"><button class="primary" data-action="newMenu" aria-expanded="false" aria-controls="create">${icon('plus', 16)} Novo ${icon('chevron-down', 15)}</button><div id="create" class="dropdown" hidden>${kinds.map((k) => button('new:' + k, singular[k], icons[k], '')).join('')}</div></div>`
      : key === 'graph'
        ? button('new:memories', actions.memories, 'plus', 'primary')
        : kinds.includes(key)
          ? button('new:' + key, actions[key], 'plus', 'primary')
          : key === 'gateway'
            ? button('retry', 'Atualizar', 'refresh-cw')
            : ''
  const importNotes = key === 'memories' && !online ? button('memoryImport', 'Importar memórias', 'download') : ''
  const head = `<div class="title"><div><h1>${names[key]}</h1><p>${subtitles[key]}</p></div><div class="buttons">${importNotes}${key === 'skills' && !online ? '<a href="#import" class="secondary">' + icon('download', 16) + 'Importar</a>' : ''}${add}</div></div>`
  let content
  if (key === 'home') content = homeContent()
  else if (key === 'gateway' || key === 'graph')
    content = '<div id="extension"><p role="status">Carregando…</p></div>'
  else if (key === 'usage') content = usageContent()
  else if (key === 'agents' || key === 'sync') content = settingsContent(key)
  else {
    const items = key === 'import' ? data.available : data[key].map((item) => ({ ...item, kind: key }))
    content = items.length
      ? `<section class="panel"><div class="panel-head"><h2>${items.length} ${items.length === 1 ? 'item' : 'itens'}</h2><label class="filter">${icon('search', 15)}<input type="search" aria-label="Filtrar itens" placeholder="Filtrar…" id="filter"></label></div>
      <div id="list">${items.map(key === 'import' ? importRow : (item) => itemRow(item)).join('')}</div><div id="noMatches" class="empty" hidden><h2>Nenhum resultado</h2>${button('clear', 'Limpar filtro', 'x')}</div></section>`
      : `<section class="panel empty">${emptyMark(icons[key])}<h2>${
          {
            import: 'Nenhuma skill disponível',
            memories: 'Crie sua primeira memória',
            skills: 'Adicione sua primeira skill',
            mcps: 'Adicione seu primeiro servidor MCP',
          }[key]
        }</h2><p>${
          {
            import: 'As skills locais ainda não importadas aparecem aqui.',
            memories: 'Escreva uma nota ou importe um arquivo Markdown para guardar decisões e preferências.',
            skills: 'Escreva instruções reutilizáveis ou importe um arquivo SKILL.md.',
            mcps: 'Configure um comando local ou uma URL para conectar ferramentas aos seus agentes.',
          }[key]
        }</p>${key === 'import' ? '<a href="#skills" class="secondary">Voltar às skills</a>' : button('new:' + key, actions[key], 'plus', 'primary')}</section>`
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
  draw()
  if (restore) ($(restore) || $('.title .primary'))?.focus({ preventScroll: true })
}
function dialog(title, content) {
  modal.setAttribute('aria-labelledby', 'dialogTitle')
  modal.innerHTML = `<div class="modal-head"><h2 id="dialogTitle">${esc(title)}</h2><button data-action="close" aria-label="Fechar">${icon('x', 20)}</button></div><div class="modal-body">${content}<div class="error-text" role="alert"></div></div>`
  const first =
    modal.querySelector('input:not([readonly],[type=file],:disabled),textarea,select') || modal.querySelector('button')
  first.autofocus = true
  if (!modal.open) modal.showModal()
  draw()
  first.focus()
  $('.modal-body').scrollTop = 0
}
async function memoryImport() {
  dialog(
    'Importar memórias existentes',
    '<p id="scanning" role="status">Procurando notas de Claude Code e Codex…</p>',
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
        <span>${esc(note.source)}${note.duplicate ? ' · Duplicada' : ''}</span></label>
        <details><summary>Prévia</summary><strong>${esc(note.title)}</strong><pre></pre></details>
      </div>`,
        )
        .join('')}
    </section>`,
    )
    .join('')
  dialog(
    'Importar memórias existentes',
    `
    <p>${notes.length ? `Disponíveis: ${available.length} · Duplicadas: ${notes.length - available.length}` : 'Nenhuma memória encontrada neste computador.'}</p>
    ${skipped ? `<p>Itens ignorados por possível segredo, formato ou erro de leitura: ${skipped}.</p>` : ''}
    ${truncated ? '<p>Limite de leitura atingido. A lista está incompleta.</p>' : ''}
    ${notes.length ? '<p>Confira os textos antes de copiar. Os agentes conectados e a sincronização Git podem compartilhar dados privados.</p>' : ''}
    <div id="memoryChoices">
      ${available.length ? '<label class="gw-choice"><input type="checkbox" id="allNotes">Selecionar todas as disponíveis</label>' : ''}
      ${choices}
    </div>
    <div class="form-actions"><button class="secondary" data-action="close">Cancelar</button>
    <button class="primary" id="copyMemories" disabled>Importar (0)</button></div>`,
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
    submit.textContent = 'Importar (' + count + ')'
    submit.disabled = !count
  }
  submit.onclick = () => {
    const keys = selection()
    change('importMemories', { keys }, 'Memórias importadas: ' + keys.length).catch(failure)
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
    fields = `<label>Título<input name="title" value="${esc(item?.title)}" maxlength="160" placeholder="Preferências de código" required></label>
    <label>Conteúdo Markdown<textarea name="body" placeholder="Escreva sua memória. Use [[identificador]] para criar um link." required>${esc(item?.body)}</textarea></label>`
  if (kind === 'skills')
    fields = `<label>SKILL.md<textarea name="source" required spellcheck="false">${esc(item?.source || '---\nname: \ndescription: \n---\n\n')}</textarea></label>
    <small>O campo name deve ser igual ao identificador. ${online ? 'Apenas o SKILL.md será salvo na conta.' : 'Os arquivos auxiliares da skill serão preservados.'}</small>`
  if (kind === 'mcps')
    fields = `<label>Transporte<select name="type"><option value="stdio">stdio · comando local</option><option value="http" ${http ? 'selected' : ''}>HTTP · servidor remoto</option></select></label>
    <div id="stdio" ${http ? 'hidden' : ''}><label>Comando<input name="command" placeholder="npx" value="${esc(cfg?.command)}"></label>
    <label>Argumentos, um por linha<textarea name="args" class="short" placeholder="-y&#10;nome-do-pacote">${esc(cfg?.args?.join('\n'))}</textarea></label>
    <label>Nomes de variáveis de ambiente<input name="env" placeholder="API_KEY, PROJECT_ID" value="${esc(cfg?.env?.join(', '))}"></label></div>
    <div id="http" ${!http ? 'hidden' : ''}><label>URL<input name="url" placeholder="https://exemplo.com/mcp" value="${esc(cfg?.url)}"></label>
    <label>Variável do token Bearer (opcional)<input name="tokenEnv" placeholder="MEU_TOKEN" value="${esc(cfg?.tokenEnv)}"></label></div>
    <small>Use apenas nomes de variáveis. URLs e argumentos serão sincronizados em texto aberto. Nunca inclua segredos.</small>`
  const identifier = `<label>Identificador<input name="id" maxlength="64" required pattern="[a-z0-9]+([_\\-][a-z0-9]+)*" title="Use letras minúsculas, números e hífens" placeholder="meu-item" value="${esc(id || preview?.id)}" ${id ? 'readonly' : ''}></label>`
  const importField =
    !id && !preview
      ? `<label class="file">${icon('upload', 16)}<span>Importar ${kind === 'memories' ? 'Markdown' : kind === 'skills' ? 'SKILL.md' : 'JSON de MCP'}</span>
        <input type="file" id="${kind === 'memories' ? 'mdFile' : 'itemFile'}" accept="${kind === 'memories' ? '.md,text/markdown,text/plain' : kind === 'skills' ? '.md' : '.json'}"></label>`
      : ''
  dialog(
    item ? 'Editar ' + (kind === 'mcps' ? 'servidor MCP' : singular[kind].toLowerCase()) : actions[kind],
    `<form id="editForm">${importField}${kind === 'memories' ? fields + identifier : identifier + fields}
    ${online ? '<small>Ao salvar, o conteúdo ficará na sua conta online. Remova segredos antes de continuar.</small>' : ''}
    <div class="form-actions">${item ? button('remove:' + kind + ':' + id, 'Excluir', 'trash-2', 'danger') + button('download:' + kind + ':' + id, 'Baixar', 'download') : ''}${button('close', 'Cancelar')}<button class="primary" aria-keyshortcuts="Control+Enter Meta+Enter">Salvar <kbd>${shortcut} ↵</kbd></button></div></form>`,
  )
  const form = $('#editForm')
  form.querySelector('.form-actions').before($('.error-text'))
  const imported = (file) => {
    const label = form.querySelector('.file')
    label.querySelector('span').textContent = ' ' + file.name + ' · Trocar arquivo'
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
        failure(Error('Não foi possível importar. Confira o formato do arquivo.'))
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
        ? 'Salvo na sua biblioteca online.'
        : kind === 'memories'
          ? 'Memória salva.'
          : 'Salvo. Aplique as mudanças em Agentes.',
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
    <p>O SharingMD gerencia o MCP de memórias, um bloco de instruções e as cópias locais da biblioteca. Configurações anteriores são salvas em backup.</p>
    <strong>${agent.changes?.length ? 'Arquivos a atualizar' : 'Caminhos locais'}</strong>
    <pre>${paths.map(esc).join('\n')}</pre>
    <p>${access?.gateway ? 'Gateway local' : 'Modo direto'} · ${skills.length} ${skills.length === 1 ? 'skill' : 'skills'} · ${servers.length} ${servers.length === 1 ? 'servidor MCP adicional' : 'servidores MCP adicionais'}</p>
    ${agent.review?.external.length ? '<p>MCPs próprios do agente, fora do Gateway e sem alterações pelo SharingMD: ' + agent.review.external.map(esc).join(', ') + '.</p>' : ''}
    ${agent.error ? '<p class="danger">' + esc(agent.error) + '</p>' : ''}
    ${servers.map((item) => '<pre>' + esc(item.id + ' · ' + JSON.stringify(item.config)) + '</pre>').join('')}
    ${!agent.error && !agent.changes?.length
      ? '<small>A configuração está em dia. Não há arquivos a atualizar.</small>'
      : '<small>Revise os comandos e scripts antes de aplicar. Reinicie o agente após as mudanças.</small>'}
    <div class="form-actions">${agent.connected ? button('disconnect:' + id, 'Desconectar', null, 'danger') : ''}${button('close', 'Fechar')}
    ${agent.changes?.length ? button('apply:' + id, agent.connected ? 'Aplicar mudanças' : 'Conectar', 'check', 'primary') : ''}</div>`,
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
    'Buscar na biblioteca',
    `<label class="query">${icon('search', 20)}<input id="query" type="search" aria-label="Buscar" placeholder="Buscar memórias, skills e MCPs…" autocomplete="off"></label>
    <div id="resultCount" role="status"></div><div id="results"></div>
    <div class="hints"><kbd>↑</kbd><kbd>↓</kbd> Navegar <kbd>↵</kbd> Abrir <kbd>Esc</kbd> Fechar</div>`,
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
      ? matches.length + (matches.length === 1 ? ' resultado' : ' resultados')
      : 'Itens recentes'
    results.innerHTML =
      matches.map(({ item }) => itemRow(item, true)).join('') ||
      `<div class="empty">${emptyMark('search')}<h2>${q ? 'Nenhum resultado' : 'Biblioteca vazia'}</h2><p>${q ? 'Tente outra palavra ou confira a grafia.' : 'Os itens que você adicionar vão aparecer aqui.'}</p></div>`
    results.scrollTop = 0
    draw()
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
    case 'retry':
      return refresh()
    case 'usage':
      return analyzeUsage()
    case 'copyPrompt':
    case 'copyInstall':
    case 'copyStart': {
      const source = $({ copyPrompt: '#prompt', copyInstall: '#install', copyStart: '#start' }[action])
      try {
        await navigator.clipboard.writeText(source.textContent)
        toast(action === 'copyPrompt' ? 'Prompt copiado. Cole no seu agente.' : 'Comando copiado.')
      } catch {
        if (source.closest('details')) source.closest('details').open = true
        getSelection().selectAllChildren(source)
        toast('Texto selecionado. Pressione Ctrl+C ou ⌘C.')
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
      if (confirm('Encerrar o SharingMD neste dispositivo?')) {
        await api('quit')
        disposePage?.()
        sessionStorage.removeItem('session')
        document.body.className = 'locked'
        $('main').innerHTML =
          '<div class="panel empty"><h1>SharingMD encerrado</h1><p>Você já pode fechar esta aba.</p></div>'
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
          'Ajuda e atalhos',
          `<p>Use <kbd>${shortcut} K</kbd> para buscar, <kbd>${shortcut} ↵</kbd> para salvar e <kbd>Esc</kbd> para fechar a janela.</p>
        <p>Os itens online são salvos na sua conta. Para configurar o Claude Code e o Codex, abra <a class="inline" href="#agents">Conectar agentes</a>. Use <a class="inline" href="#sync">Transferir arquivos</a> para levar itens entre as bibliotecas.</p>
        <p>No macOS 14 ou superior, <a class="inline" download href="/downloads/SharingMD-MAC_VERSION.dmg">baixe o app para Mac</a> e arraste-o para Aplicativos.</p><a class="secondary" href="/">Voltar ao site</a>`,
        )
        break
      }
      dialog(
        'Ajuda e atalhos',
        `<p>Use <kbd>${shortcut} K</kbd> para buscar, <kbd>${shortcut} ↵</kbd> para salvar e <kbd>Esc</kbd> para fechar a janela.</p>
      <h3>Como começar</h3><ol><li>Adicione uma memória ou importe uma skill.</li><li>Conecte Claude Code e Codex em Agentes.</li><li>Reinicie os agentes e peça para consultar as memórias do SharingMD.</li><li>Configure o mesmo remoto Git nos dois computadores para sincronizar.</li></ol><small>Biblioteca</small><pre>${esc(data.library)}</pre>`,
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
      toast('Consultando as CLIs dos agentes…')
      installedStatuses = await api('installedStatus')
      render()
      toast('Logins verificados.')
      break
    case 'requestRemoval': {
      const other = data.devices[Number(key)]
      const server = other.servers[Number(id)]
      if (
        confirm(
          'Pedir a ' + other.name + ' para remover ' + server.name + ' do ' + agentNames[server.agent] +
            '? O pedido segue na próxima sincronização e é aplicado quando ' + other.name + ' sincronizar, com backup.',
        )
      )
        await change(
          'requestRemoval',
          { device: other.id, agent: server.agent, name: server.name, project: server.project },
          'Pedido salvo. Sincronize para enviá-lo a ' + other.name + '.',
        )
      break
    }
    case 'uninstall': {
      const server = data.installed.servers[Number(key)]
      const agentName = server.agent === 'claude' ? 'Claude Code' : 'Codex'
      if (
        confirm(
          'Remover ' + server.name + ' do ' + agentName + (server.project ? ' no projeto ' + server.project : '') +
            '? O SharingMD salva um backup da configuração. Logins já feitos continuam guardados pelo agente até você revogá-los no serviço.',
        )
      )
        await change(
          'removeInstalled',
          { agent: server.agent, name: server.name, project: server.project, fingerprint: server.fingerprint },
          'MCP removido. Reinicie ' + agentName + '.',
        )
      break
    }
    case 'apply':
      await change(
        'apply',
        { key, revision: data.agents.find((a) => a.id === key).revision },
        'Aplicado. Reinicie o agente.',
      )
      break
    case 'disconnect':
      if (
        confirm('Remover do agente as integrações instaladas pelo SharingMD? A biblioteca será preservada.')
      )
        await change('apply', { key, disconnect: true }, 'Agente desconectado.')
      break
    case 'pin': {
      const memory = data.memories.find(item=>item.id===key)
      await change('pin',{id:key,version:memory.version,pinned:!memory.pinned},memory.pinned ? 'Memória desafixada.' : 'Memória fixada no início da lista.')
      break
    }
    case 'remove': {
      const item = data[key].find((entry) => entry.id === id)
      if (
        confirm(
          online
            ? 'Excluir ' + id + ' da sua conta online? Esta ação não pode ser desfeita.'
            : 'Remover ' + id + ' da biblioteca e propagar a exclusão na próxima sincronização?',
        )
      )
        await change(
          'remove',
          { kind: key, id, version: item.version },
          online ? 'Item excluído da sua conta.' : 'Item movido para a lixeira local.',
        )
      break
    }
    case 'memoryImport':
      if (!online) await memoryImport()
      break
    case 'import':
      if (
        confirm(
          'Copiar a pasta completa de ' +
            id +
            ' para a biblioteca? Confira se não há dados privados nos arquivos.',
        )
      )
        await change('import', { key, id }, 'Skill importada. Aplique em Agentes.')
      break
    case 'sync':
      await change('sync', {}, 'Biblioteca sincronizada.')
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
  $('.panel-head h2').textContent = count + (count === 1 ? ' item' : ' itens')
})
document.addEventListener('submit', (event) => {
  if (event.target.id !== 'syncForm') return
  event.preventDefault()
  const remote = event.target.elements.remote.value.trim()
  if (
    remote === data.sync.remote ||
    confirm(
      'Enviar e receber toda a biblioteca com ' +
        remote +
        '? Confirme que é um repositório privado e confiável.',
    )
  )
    change('sync', { remote }, 'Biblioteca sincronizada.').catch(failure)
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
if (!online) refresh().catch(failure)
