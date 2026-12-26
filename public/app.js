import { logo, skillMark, serverMark } from './providers.js'
import { errorMessage, tr, locale, languagePicker, localizePage } from './language.js'
import { artwork } from './artwork.js'

const $ = (selector, within = document) => within.querySelector(selector)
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
  usage: tr('Sessões de todos os projetos neste dispositivo. As conversas ficam aqui.', 'Sessions from all projects on this device. Conversations stay here.'),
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
  `<button type="button" class="${cls}" data-action="${esc(action)}">${glyph ? icon(glyph, 16) : ''}<span>${label}</span></button>`
const arrow = icon('chevron-right', 16)
const page = () => (Object.hasOwn(names, location.hash.slice(1)) ? location.hash.slice(1) : online ? 'home' : 'usage')
const format = (time) =>
  new Date(time).toLocaleString(locale, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
function distance(time) {
  const seconds = (new Date(time) - Date.now()) / 1000
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]])
    if (Math.abs(seconds) >= size) return relative.format(Math.trunc(seconds / size), unit)
  return seconds > 0 ? tr('em menos de um minuto', 'in less than a minute') : tr('agora mesmo', 'just now')
}
// Distances within a week, then dates. The exact time is always one hover away.
const ago = (time) => {
  const text = Math.abs(new Date(time) - Date.now()) < 7 * 86400000 ? distance(time) : format(time)
  return `<time datetime="${new Date(time).toISOString()}" title="${format(time)}">${text}</time>`
}
setInterval(() => {
  for (const el of document.querySelectorAll('time[datetime]')) {
    const text = document.createRange().createContextualFragment(ago(el.dateTime)).textContent
    if (el.textContent !== text) el.textContent = text
  }
}, 30000)
const number = (value) => value.toLocaleString(locale)
const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
// Models split text differently. About four characters each is close enough to compare sizes.
const tokens = (characters) => '≈\u00a0' + compact.format(Math.max(1, Math.round(characters / 4)))
const plural = (count, one, many) => number(count) + ' ' + (count === 1 ? one : many)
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
const ease = 'cubic-bezier(0.23, 1, 0.32, 1)'
const still = matchMedia('(prefers-reduced-motion: reduce)')
// Motion follows the pointer. People on the keyboard repeat the same actions all day and should not wait.
document.documentElement.dataset.input = 'pointer'
addEventListener('pointerdown', () => (document.documentElement.dataset.input = 'pointer'), true)
addEventListener('keydown', () => (document.documentElement.dataset.input = 'keyboard'), true)
const moves = () => !still.matches && document.documentElement.dataset.input === 'pointer'

// Bring an element to new markup but keep what is already there, so focus, scroll, typed text and
// open sections survive a refresh. data-key names an item. data-keep leaves its content alone.
function patch(target, html) {
  const next = document.createElement('template')
  next.innerHTML = html
  const changes = { added: [], removed: [] }
  morph(target, next.content, changes)
  const { added, removed } = changes
  const animated = moves() && added.length + removed.length <= 6
  for (const el of added) if (animated) resize(el, true)
  for (const el of removed) animated ? resize(el, false).then(() => el.remove()) : el.remove()
}
function morph(from, to, changes) {
  const keyed = new Map()
  for (const el of from.children) if (el.dataset.key && !el.inert) keyed.set(el.dataset.key, el)
  let at = from.firstChild
  for (const node of [...to.childNodes]) {
    while (at?.dataset?.key && at.inert) at = at.nextSibling
    const key = node.dataset?.key
    const same = key ? keyed.get(key) : at && !at.dataset?.key && at.nodeName === node.nodeName ? at : null
    if (!same) {
      from.insertBefore(node, at)
      if (key) changes.added.push(node)
      continue
    }
    if (same === at) at = at.nextSibling
    else from.insertBefore(same, at)
    if (same.nodeType !== 1) {
      if (same.data !== node.data) same.data = node.data
      continue
    }
    for (const { name } of [...same.attributes])
      if (!node.hasAttribute(name) && !['style', 'open', 'aria-busy'].includes(name)) same.removeAttribute(name)
    for (const { name, value } of node.attributes) {
      if (same.getAttribute(name) === value) continue
      same.setAttribute(name, value)
      if (name === 'value' && same !== document.activeElement) same.value = value
    }
    if (!('keep' in same.dataset)) morph(same, node, changes)
  }
  while (at) {
    const next = at.nextSibling
    if (at.dataset?.key && at.isConnected) {
      if (!at.inert) changes.removed.push(at)
      at.inert = true
    } else at.remove()
    at = next
  }
}
// Rows and panels open and close their own space, so the ones around them do not jump.
async function resize(el, opening) {
  const { height } = el.getBoundingClientRect()
  if (!height) return
  const closed = { height: 0, minHeight: 0, paddingBlock: 0, marginBottom: 0, opacity: 0, overflow: 'clip' }
  const open = { height: height + 'px', opacity: 1, overflow: 'clip' }
  await el
    .animate(opening ? [closed, open] : [open, closed], { duration: opening ? 220 : 160, easing: ease })
    .finished.catch(() => {})
}
// Sizes and positions that come from data. The security policy refuses inline styles in markup.
function measure(within) {
  for (const el of within.querySelectorAll('[data-size]')) el.style.setProperty('--size', el.dataset.size)
}

let data,
  local,
  busy = false,
  pressed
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
    lock()
    throw Error(session ? tr('Link inválido ou expirado.', 'Invalid or expired link.') : tr('Use o link do terminal.', 'Use the link from your terminal.'))
  }
  const result = await response.json()
  if (!response.ok) throw Object.assign(Error(errorMessage(result.error)), { conflict: result.conflict })
  return result
}
// Without the private link, ask for it instead of showing the library.
function lock() {
  disposePage?.()
  data = null
  modal.close()
  document.body.classList.remove('menu')
  $('#workspace').inert = false
  document.body.classList.add('locked')
  $('main').removeAttribute('data-page')
  $('main').innerHTML =
    tr('<div class="panel empty"><img width="54" src="/icon.svg" alt=""><h1>SharingMD</h1><p>Cole o link privado exibido por <code>sharingmd web</code> no seu terminal.</p><form id="unlock"><input aria-label="Link privado" type="password" autocomplete="off" placeholder="http://127.0.0.1:4317/#key=…" required><button class="primary">Abrir biblioteca</button></form></div>', '<div class="panel empty"><img width="54" src="/icon.svg" alt=""><h1>SharingMD</h1><p>Paste the private link shown by <code>sharingmd web</code> in your terminal.</p><form id="unlock"><input aria-label="Private link" type="password" autocomplete="off" placeholder="http://127.0.0.1:4317/#key=…" required><button class="primary">Open library</button></form></div>')
  $('#unlock').after(languagePicker())
  $('#unlock').onsubmit = (event) => {
    event.preventDefault()
    const key = $('#unlock input')
      .value.trim()
      .match(/(?:^|#key=)([a-f0-9]{64})$/)?.[1]
    if (!key) return toast(tr('Confira o link copiado.', 'Check the link you copied.'), { error: true })
    sessionStorage.session = key
    location.reload()
  }
}

// Up to three messages at once, the newest at the bottom. Pointing at them stops the clock.
// A message takes the place of an earlier one about the same subject.
const toasts = $('#toast')
function toast(message, { error = false, label, action, about = message } = {}) {
  for (const other of toasts.children) if (other.about === about) other.lastElementChild.click()
  const el = document.createElement('div')
  el.about = about
  el.className = error ? 'toast error' : 'toast'
  if (error) el.role = 'alert'
  el.innerHTML = `${icon(error ? 'circle-alert' : 'circle-check', 18)}<p>${esc(message)}</p>${label ? `<button class="toast-action">${esc(label)}</button>` : ''}<button class="icon-button" aria-label="${tr('Dispensar', 'Dismiss')}">${icon('x', 15)}</button>`
  const time = error ? 9000 : action ? 8000 : 4000
  const close = () => {
    clearTimeout(el.timer)
    if (el.inert) return
    el.inert = true
    el.classList.add('leaving')
    setTimeout(() => {
      el.remove()
      if (!toasts.children.length && toasts.popover) toasts.hidePopover()
    }, 180)
  }
  el.wait = () => (el.timer = setTimeout(close, time))
  el.lastElementChild.onclick = close
  if (action)
    $('.toast-action', el).onclick = () => {
      close()
      action().catch(failure)
    }
  toasts.append(el)
  place()
  el.wait()
  const shown = [...toasts.children].filter((other) => !other.inert)
  if (shown.length > 3) shown[0].lastElementChild.click()
}
// An open dialog covers the page and makes it inert. The messages move into the dialog and above it.
function place() {
  const host = question.open ? question : modal.open ? modal : document.body
  if (!toasts.children.length || (toasts.parentElement === host && (!toasts.popover || toasts.matches(':popover-open')))) return
  for (const el of toasts.children) if (toasts.parentElement !== host) el.classList.add('settled')
  if (toasts.parentElement !== host) host.append(toasts)
  if (toasts.popover) toasts.showPopover()
}
if ('popover' in toasts) toasts.popover = 'manual'
const pause = () => [...toasts.children].forEach((el) => clearTimeout(el.timer))
const resume = () => [...toasts.children].forEach((el) => !el.inert && (clearTimeout(el.timer), el.wait()))
toasts.addEventListener('pointerenter', pause)
toasts.addEventListener('pointerleave', resume)
toasts.addEventListener('focusin', pause)
toasts.addEventListener('focusout', resume)
document.addEventListener('visibilitychange', () => (document.hidden ? pause() : resume()))
function failure(e) {
  if (modal.open) {
    $('.error-text', modal).textContent = e.message
    $('.error-text', modal).scrollIntoView({ block: 'center' })
  } else toast(e.message, { error: true })
}

// A question that names its answers. Esc and the default focus never confirm something destructive.
const question = document.createElement('dialog')
question.id = 'ask'
question.setAttribute('aria-labelledby', 'askTitle')
document.body.append(question)
function ask({ title, text = '', confirm, danger = true }) {
  document.body.append(toasts)
  question.innerHTML = `<h2 id="askTitle">${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}<div class="form-actions"><button type="button" class="secondary">${tr('Cancelar', 'Cancel')}</button><button type="button" class="${danger ? 'primary destructive' : 'primary'}">${esc(confirm)}</button></div>`
  const [cancel, accept] = question.querySelectorAll('button')
  question.returnValue = ''
  question.showModal()
  place()
  ;(danger ? cancel : accept).focus()
  cancel.onclick = () => question.close('')
  accept.onclick = () => question.close('yes')
  return new Promise((resolve) => (question.onclose = () => resolve(question.returnValue === 'yes')))
}
for (const box of [modal, question]) {
  box.addEventListener('close', place)
  box.addEventListener('pointerdown', (event) => {
    if (event.target !== box) return
    const { left, right, top, bottom } = box.getBoundingClientRect()
    const outside = event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom
    if (outside) box === modal ? leave() : box.close('')
  })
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
    local ??= (await import('/local.js')).createLocal(ui)
    await refresh()
  } catch (error) {
    if (data || document.body.classList.contains('locked')) return failure(error)
    $('main').innerHTML = `<section class="panel empty" role="alert">${emptyMark('cloud-off')}<div><h1>${tr('A biblioteca não abriu', 'The library didn’t open')}</h1><p role="alert">${esc(error.message)}</p></div>${button('start', tr('Tentar agora', 'Try now'), 'refresh-cw', 'primary')}<small>${tr('Uma nova tentativa acontece a cada 5 segundos.', 'Trying again every 5 seconds.')}</small></section>`
    reopen = setTimeout(start, 5000)
  }
}
// The control that was used shows the progress. Everything else stays readable.
async function working(action, trigger = pressed) {
  const el = trigger?.isConnected && trigger.closest('button') ? trigger.closest('button') : null
  el?.setAttribute('aria-busy', 'true')
  try {
    return await action()
  } finally {
    el?.removeAttribute('aria-busy')
  }
}
async function change(action, payload, message, options) {
  if (busy) return
  busy = true
  // Undoing from a message leaves the open dialog alone, with whatever is written in it.
  const aside = !!pressed?.closest('#toast')
  try {
    return await working(async () => {
      const result = await api(action, payload)
      const snapshot = online ? result : await api('state')
      revision++
      data = snapshot
      if (!aside) modal.close()
      render()
      if (message) toast(typeof message === 'function' ? message(result) : message, options?.(result))
      return result
    })
  } finally {
    busy = false
  }
}

function itemMark(item) {
  if (item.kind === 'mcps') return serverMark(item)
  if (item.kind === 'skills') return skillMark(item.id)
  return `<span class="tile ${item.kind}">${icon(icons[item.kind], 19)}</span>`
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
  const marks = local?.marks() ?? {}
  const link = (key) => {
    const active = key === current || (key === 'skills' && current === 'import')
    return `<a href="#${key}" class="nav ${active ? 'active' : ''}" ${active ? 'aria-current="page"' : ''}>${icon(icons[key], 18)}<span>${names[key]}</span>${marks[key] ? `<i class="mark" title="${esc(marks[key])}"><span class="hidden">${esc(marks[key])}</span></i>` : ''}${kinds.includes(key) ? '<span class="count">' + data[key].length + '</span>' : ''}</a>`
  }
  const device = online
    ? `<div class="device"><span class="device-icon">${icon('cloud-check', 19)}</span><div><strong>${tr("Biblioteca online", "Online library")}</strong><small>sharingmd.com</small></div></div>`
    : local.device()
  const expanded = mobile.matches === document.body.classList.contains('menu')
  $('#sidebar').inert = !expanded
  patch(
    $('#sidebar'),
    `<div class="brand-row"><a class="brand" href="#${online ? 'home' : 'usage'}"><img src="/icon.svg" width="31" height="31" alt="">SharingMD</a>
    <button data-action="menu" class="icon-button" aria-label="${tr("Fechar menu", "Close menu")}">${icon('x')}</button></div>
    <nav aria-label="${tr("Principal", "Main")}"><i class="nav-mark" data-keep></i>${online ? link('home') : link('usage') + link('home') + link('gateway')}<h2>${tr("Biblioteca", "Library")}</h2>${link('memories')}${link('graph')}${link('skills')}${link('mcps')}<h2>${tr("Configuração", "Settings")}</h2>${link('agents')}${link('sync')}</nav>
    <div class="foot">${data.desktop ? button('quit', tr('Encerrar app', 'Quit app'), 'power', 'nav') : ''}<button class="nav" data-action="help">${icon('circle-help', 18)}<span>${tr("Ajuda e atalhos", "Help and shortcuts")}</span></button>
    <div class="preferences"><div class="language" data-keep></div><div class="themes" role="group" aria-label="${tr("Aparência", "Appearance")}">${themes
      .map(
        ([value, name, glyph]) =>
          `<button data-action="theme:${value}" data-appearance-choice="${value}" aria-pressed="${window.sharingTheme.preference === value}" title="${name}" aria-label="${tr('Tema', 'Theme')} ${name.toLowerCase()}">${icon(glyph, 15)}</button>`,
      )
      .join('')}</div></div>
    ${device}</div>`,
  )
  if (!$('.language').children.length) $('.language').append(languagePicker())
  // One highlight slides between pages, so the eye follows where it went.
  const active = $('#sidebar .active')
  const mark = $('.nav-mark')
  mark.classList.toggle('settled', !!mark.style.height && moves())
  mark.style.height = active.offsetHeight + 'px'
  mark.style.transform = `translateY(${active.offsetTop}px)`
  patch(
    $('#workspace header'),
    `<button class="icon-button" data-action="menu" aria-label="${tr("Alternar menu", "Toggle menu")}" aria-controls="sidebar" aria-expanded="${expanded}">${icon('panel-left', 18)}</button><strong class="where" aria-hidden="true">${names[current]}</strong>
    <button data-action="search" class="search" aria-label="${tr("Buscar na biblioteca", "Search library")}">${icon('search', 16)}<span>${tr("Buscar ou executar…", "Search or run…")}</span><kbd>${shortcut} K</kbd></button>`,
  )
}
const allItems = () =>
  kinds
    .flatMap((kind) => data[kind].map((item, index) => ({ ...item, kind, index })))
    .sort((a, b) => b.modified - a.modified)
function emptyMark(glyph) {
  return `<div class="empty-mark" aria-hidden="true"><span>${icon(glyph, 26)}</span></div>`
}
const statCards = (notes = {}) =>
  `<div class="stats" data-key="stats">${kinds.map((kind) => `<a href="#${kind}" class="panel stat ${kind}"><div><span class="stat-label">${names[kind]}</span><b>${number(data[kind].length)}</b>${notes[kind] ? `<small>${notes[kind]}</small>` : ''}</div>${artwork(kind)}</a>`).join('')}</div>`
function recentItems(count = 6) {
  const items = allItems()
  if (!items.length) return ''
  return `<section class="panel" data-key="recent"><div class="panel-head"><h2>${tr("Itens recentes", "Recent items")}</h2><button class="open-link" data-action="search">${tr('Buscar todos', 'Search all')} ${arrow}</button></div>${items
    .slice(0, count)
    .map((item) => itemRow(item, true))
    .join('')}</section>`
}
const firstMemory = () =>
  `<section class="panel empty" data-key="first">${emptyMark('notebook-pen')}<div><h2>${tr("Crie sua primeira memória", "Create your first memory")}</h2><p>${online ? tr('Escreva uma nota ou importe um arquivo Markdown do seu computador.', 'Write a note or import a Markdown file from your computer.') : tr('Salve uma preferência ou decisão de projeto para consultar em qualquer agente.', 'Save a preference or project decision for any agent to look up.')}</p></div>${button('new:memories', tr('Nova memória', 'New memory'), 'plus', 'primary')}</section>`
function portalHome() {
  return `${statCards()}${recentItems() || firstMemory()}
    <section class="panel intro connect"><div class="agent-icons">${logo('claude')}${logo('codex')}</div>
      <div><h2>${tr("Usar com Claude Code e Codex", "Use with Claude Code and Codex")}</h2><p>${tr("Configure os agentes no Mac ou no servidor e escolha os arquivos que quer compartilhar.", "Set up agents on your Mac or server and choose which files to share.")}</p></div>
      <a href="#agents" class="secondary">${tr("Conectar agentes", "Connect agents")} ${arrow}</a></section>
      <p class="note">${icon('download')}<a class="inline" download href="/downloads/SharingMD-MAC_VERSION.dmg">${tr("Baixar o app nativo para Mac · vMAC_VERSION", "Download the native Mac app · vMAC_VERSION")}</a></p>`
}
// Markdown signs only add noise to a one-line summary.
const plain = (text) =>
  text
    .slice(0, 600)
    .replace(/\[\[([^\]\n]+)\]\]/g, '$1')
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
    .replace(/^[ \t]*(?:#{1,6}|[-*>]|\d+\.)[ \t]+/gm, '')
    .replace(/[*`]+/g, '')
const summary = (item) =>
  plain(
    item.body || item.description || item.config?.url || [item.config?.command, ...(item.config?.args || [])].join(' '),
  )
// What an agent receives when it opens the item.
const itemSize = (item) => (item.body ? item.title.length + item.body.length : item.source?.length)
function itemRow(item, showKind = false) {
  const { kind, id } = item
  const size = !showKind && itemSize(item)
  const row = `<button class="row item" data-key="${kind}:${esc(id)}" data-action="${kind === 'mcps' && !online ? 'server:' + esc(id) : `edit:${kind}:${esc(id)}`}">${itemMark(item)}<div class="details"><strong>${esc(item.title || id)}</strong><small>${esc(summary(item))}</small></div>${showKind ? `<span class="category">${singular[kind]}</span>` : ''}${size ? `<span class="tokens" title="${tr('Estimativa: cerca de 4 caracteres por token', 'Estimate: about 4 characters per token')}">${tokens(size)} ${tr('tokens', 'tokens')}</span>` : ''}<span class="date">${ago(item.modified)}</span>${arrow}</button>`
  if (kind !== 'memories' || showKind) return row
  const label = item.pinned ? tr('Desafixar', 'Unpin') : tr('Fixar', 'Pin')
  return `<div class="memory-row" data-key="memory:${esc(id)}">${row.replace(/ data-key="[^"]*"/, '')}<button class="icon-button" data-action="pin:${esc(id)}" aria-label="${label} ${esc(item.title)}" aria-pressed="${!!item.pinned}" title="${label}">${icon('pin', 16)}</button></div>`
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
      disposePage = mountGateway(container, ui)
    }
  } catch (error) {
    if (!current()) return
    container.innerHTML = tr('<div class="panel empty"><p>Não foi possível abrir esta página.</p>', '<div class="panel empty"><p>Couldn’t open this page.</p>') +
      button('retry', tr('Tentar novamente', 'Try again'), 'refresh-cw') + '</div>'
    failure(error)
  }
}
const emptyLists = {
  import: [tr('Nenhuma skill disponível', 'No skills available'), tr('As skills locais ainda não importadas aparecem aqui.', 'Local skills you haven’t imported yet appear here.')],
  memories: [tr('Crie sua primeira memória', 'Create your first memory'), tr('Escreva uma nota ou importe um arquivo Markdown para guardar decisões e preferências.', 'Write a note or import a Markdown file to save decisions and preferences.')],
  skills: [tr('Adicione sua primeira skill', 'Add your first skill'), tr('Escreva instruções reutilizáveis ou importe um arquivo SKILL.md.', 'Write reusable instructions or import a SKILL.md file.')],
  mcps: [tr('Adicione seu primeiro servidor MCP', 'Add your first MCP server'), tr('Configure um comando local ou uma URL para conectar ferramentas aos seus agentes.', 'Set up a local command or URL to connect tools to your agents.')],
}
function listPage(key) {
  const items = key === 'import' ? data.available : data[key].map((item) => ({ ...item, kind: key }))
  if (!items.length)
    return `<section class="panel empty" data-key="list">${emptyMark(icons[key])}<h2>${emptyLists[key][0]}</h2><p>${emptyLists[key][1]}</p>${key === 'import' ? tr('<a href="#skills" class="secondary">Voltar às skills</a>', '<a href="#skills" class="secondary">Back to skills</a>') : button('new:' + key, actions[key], 'plus', 'primary')}</section>`
  const row = key === 'import' ? local.importRow : key === 'mcps' && !online ? local.serverRow : (item) => itemRow(item)
  return `<section class="panel" data-key="list"><div class="panel-head"><h2 id="listCount">${plural(items.length, 'item', tr('itens', 'items'))}</h2><label class="filter">${icon('search', 15)}<input type="search" aria-label="${tr("Filtrar itens", "Filter items")}" placeholder="${key === 'import' ? tr('Skill ou agente', 'Skill or agent') : tr('Buscar em ', 'Search ') + esc(names[key].toLowerCase())}" id="filter"></label></div>
      ${key === 'import' ? local.importControls : ''}
      <div id="list">${items.map(row).join('')}</div><div id="noMatches" class="empty" hidden><h2>${tr("Nenhum resultado", "No results")}</h2>${button('clear', tr('Limpar filtro', 'Clear filter'), 'x')}</div></section>`
}
// The item snapshot is replaced on edits, so cached text cannot survive a library change.
const searches = new WeakMap()
function searchable(item) {
  if (!searches.has(item))
    searches.set(item, normalize([item.id, item.title, item.body, item.description, item.source, JSON.stringify(item.config)].join(' ')))
  return searches.get(item)
}
let filteredRows
function filterList() {
  const field = $('#filter')
  if (!field) return
  const terms = normalize(field.value).split(/\s+/).filter(Boolean)
  const key = page()
  if (filteredRows?.field !== field || filteredRows.data !== data) {
    const items = key === 'import' ? data.available : data[key]
    const byId = new Map(items.map((item) => [item.key ? item.key + ':' + item.id : item.id, item]))
    const rows = [...document.querySelectorAll('#list > .row, #list > .memory-row')].map((row) => {
      const id = key === 'import' ? row.dataset.key : row.dataset.key.split(':').at(-1)
      return { row, item: byId.get(id), label: normalize(row.textContent) }
    })
    filteredRows = { data, field, rows }
  }
  let count = 0
  for (const { row, item, label } of filteredRows.rows) {
    const match = terms.every((term) => label.includes(term) || (item && searchable(item).includes(term)))
    if (row.hidden === match) row.hidden = !match
    if (match) count++
  }
  $('#noMatches').hidden = !!count
  if (key === 'import') local.filterImports()
  $('#listCount').textContent = plural(count, 'item', tr('itens', 'items'))
}
let shown
// The page title moves to the header once it scrolls away.
const titles = new IntersectionObserver(([entry]) => {
  document.body.classList.toggle('scrolled', !entry.isIntersecting)
}, { rootMargin: '-60px 0px 0px' })
function render() {
  const key = page()
  const main = $('#workspace main')
  const arriving = shown !== key || !main.dataset.page
  if (arriving) filteredRows = undefined
  const lazy = key === 'gateway' || key === 'graph'
  if (arriving || lazy) {
    // The gateway keeps itself up to date and only needs the new state.
    if (!arriving && disposePage?.update) disposePage.update()
    else {
      disposePage?.()
      disposePage = null
    }
  }
  document.title = names[key] + ' · SharingMD'
  navigation(key)
  const add =
    key === 'home'
      ? `<div class="new"><button class="primary" data-action="newMenu" aria-expanded="false" aria-controls="create">${icon('plus', 16)}<span>${tr("Novo", "New")}</span>${icon('chevron-down', 15)}</button><div id="create" class="dropdown" hidden>${kinds.map((k) => button('new:' + k, singular[k], icons[k], '')).join('')}</div></div>`
      : key === 'graph'
        ? button('new:memories', actions.memories, 'plus', 'primary')
        : kinds.includes(key)
          ? button('new:' + key, actions[key], 'plus', 'primary')
          : ''
  const importNotes = key === 'memories' && !online ? button('memoryImport', tr('Importar memórias', 'Import memories'), 'download') : ''
  const importSkills = key === 'skills' && !online ? `<a href="#import" class="secondary">${icon('download', 16)}${tr('Importar', 'Import')}</a>` : ''
  const head = `<div class="title" data-key="title"><div><h1>${names[key]}</h1><p>${local?.subtitle(key) ?? subtitles[key]}</p></div><div class="buttons">${importNotes}${importSkills}${local?.buttons(key) ?? ''}${add}</div></div>`
  let content
  if (lazy) content = `<div id="extension" data-key="extension" data-keep><p role="status" class="loading">${tr('Carregando…', 'Loading…')}</p></div>`
  else if (local?.pages[key]) content = local.pages[key]()
  else if (key === 'home') content = portalHome()
  else if (key === 'agents' || key === 'sync') content = portalSettings(key)
  else content = listPage(key) + (key === 'mcps' && !online ? local.installed() : '')
  if (arriving) {
    main.dataset.page = shown = key
    main.innerHTML = head + content
    if (moves())
      [...main.children].slice(0, 6).forEach((el, i) =>
        el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: i * 35, easing: ease, fill: 'backwards' }),
      )
    titles.disconnect()
    titles.observe($('h1', main))
  } else {
    patch(main, head + content)
    filterList()
  }
  if (lazy && !disposePage) mountPage(key, $('#extension'))
  local?.mounted(key, arriving)
  measure(main)
  if (online && key === 'agents')
    $('#environment').onchange = (event) => {
      $('#prompt').textContent = portal.instructions(event.target.value)
    }
}
// Details open at the side and leave the list in view. Forms and questions open in the center.
function dialog(title, content, { sheet = false, label } = {}) {
  modal.setAttribute('aria-labelledby', 'dialogTitle')
  modal.className = sheet ? 'sheet' : ''
  document.body.append(toasts)
  modal.innerHTML = `<div class="modal-head"><h2 id="dialogTitle">${label ?? esc(title)}</h2><button data-action="close" aria-label="${tr("Fechar", "Close")}">${icon('x', 20)}</button></div><div class="modal-body">${content}<div class="error-text" role="alert"></div></div>`
  measure(modal)
  const first =
    modal.querySelector('.modal-body :is(input:not([readonly],[type=file],[type=checkbox],[type=radio]),textarea,select):not(:disabled)') || modal.querySelector('.modal-body .primary') || modal.querySelector('button')
  first.autofocus = true
  if (!modal.open) modal.showModal()
  place()
  first.focus()
  $('.modal-body', modal).scrollTop = 0
}
// Closing by accident must not lose what someone typed.
const written = () => {
  const form = $('#editForm', modal)
  if (!form) return false
  return [...form.elements].some((field) => {
    if (field.type === 'checkbox' || field.type === 'radio') return field.checked !== field.defaultChecked
    if (field.type === 'select-one')
      return field.selectedIndex !== Math.max(0, [...field.options].findIndex((option) => option.defaultSelected))
    return /^(text|textarea|search|url)/.test(field.type) && !field.readOnly && field.value !== field.defaultValue
  })
}
async function leave() {
  if (
    written() &&
    !(await ask({ title: tr('Descartar o que você escreveu?', 'Discard your changes?'), text: tr('As mudanças deste formulário ainda não foram salvas.', 'What you changed in this form isn’t saved yet.'), confirm: tr('Descartar', 'Discard') }))
  )
    return
  modal.close()
}
modal.addEventListener('cancel', (event) => {
  if (!written()) return
  event.preventDefault()
  leave()
})
addEventListener('beforeunload', (event) => {
  if (modal.open && written()) event.preventDefault()
})
function editor(kind, id, preview) {
  const item = data[kind].find((entry) => entry.id === id)
  const cfg = item?.config || preview
  const http = cfg?.type === 'http'
  let fields
  if (kind === 'memories')
    fields = `<label>${tr("Título", "Title")}<input name="title" value="${esc(item?.title)}" maxlength="160" placeholder="${tr("Preferências de código", "Coding preferences")}" required></label>
    <label>${tr("Conteúdo Markdown", "Markdown content")}<textarea name="body" placeholder="${tr("Escreva sua memória. Use [[identificador]] para criar um link.", "Write your memory. Use [[identifier]] to add a link.")}" required>${esc(item?.body)}</textarea></label>
    <small class="size"></small>`
  if (kind === 'skills')
    fields = `<label>SKILL.md<textarea name="source" required spellcheck="false">${esc(item?.source || '---\nname: \ndescription: \n---\n\n')}</textarea></label>
    <small class="size"></small>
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
  // Long notes cost more each time an agent reads them. Show it while writing.
  const measured = () => {
    const text = kind === 'memories' ? form.elements.title.value + form.elements.body.value : form.elements.source?.value
    if (text) $('.size', form).textContent = `${tokens(text.length)} ${tr('tokens cada vez que um agente abre', 'tokens each time an agent opens it')} · ${tr('estimativa', 'estimate')}`
    else if ($('.size', form)) $('.size', form).textContent = ''
  }
  measured()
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
    measured()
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
          : tr('Salvo. Os agentes recebem quando você aprovar.', 'Saved. Your agents get it once you approve.'),
      () => (online || kind === 'memories' ? {} : { about: 'agents', label: tr('Revisar', 'Review'), action: async () => (location.hash = 'agents') }),
    ).catch(failure)
  }
}
const fold = (value) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
const normalize = (value) => fold(value).trim()
// Folding keeps the length of ordinary text, so positions found there also fit the original.
function highlight(text, terms) {
  const folded = fold(text)
  if (folded.length !== text.length) return esc(text)
  const marked = new Set()
  for (const term of terms)
    for (let at = folded.indexOf(term); at >= 0; at = folded.indexOf(term, at + term.length))
      for (let i = at; i < at + term.length; i++) marked.add(i)
  let html = ''
  for (let i = 0, start = 0; i <= text.length; i++) {
    if (i < text.length && marked.has(i) === marked.has(start)) continue
    const part = esc(text.slice(start, i))
    html += marked.has(start) ? `<mark>${part}</mark>` : part
    start = i
  }
  return html
}
function excerpt(text, terms) {
  const folded = fold(text)
  const found = terms.map((term) => folded.indexOf(term)).filter((at) => at >= 0)
  const start = found.length ? Math.max(0, Math.min(...found) - 36) : 0
  return highlight((start ? '…' : '') + text.slice(start, start + 150), terms)
}
const commands = () => [
  ...(local?.commands() ?? []),
  ...kinds.map((kind) => ({ label: actions[kind], glyph: 'plus', run: () => editor(kind) })),
  ...Object.keys(names).map((key) => ({ label: tr('Abrir ', 'Open ') + names[key], glyph: icons[key], run: () => (location.hash = key) })),
  ...themes.map(([value, name, glyph]) => ({ label: tr('Tema: ', 'Theme: ') + name.toLowerCase(), glyph, run: () => handle('theme:' + value) })),
  { label: tr('Ajuda e atalhos', 'Help and shortcuts'), glyph: 'circle-help', run: () => handle('help') },
]
// The focus stays in the field. Arrows choose and Enter runs. No motion: this opens many times a day.
function searchDialog() {
  dialog(
    tr('Buscar ou executar', 'Search or run'),
    `<div class="query">${icon('search', 19)}<input id="query" type="search" role="combobox" aria-expanded="true" aria-controls="results" aria-autocomplete="list" aria-label="${tr("Buscar na biblioteca ou executar uma ação", "Search your library or run an action")}" placeholder="${tr("Buscar na biblioteca ou executar uma ação…", "Search your library or run an action…")}" autocomplete="off" spellcheck="false"></div>
    <div id="results" role="listbox" aria-label="${tr('Resultados', 'Results')}"></div><div id="resultCount" class="hidden" role="status"></div>
    <div class="hints"><kbd>↑</kbd><kbd>↓</kbd> ${tr("Navegar", "Navigate")} <kbd>↵</kbd> ${tr("Abrir", "Open")} <kbd>Esc</kbd> ${tr("Fechar", "Close")}</div>`,
  )
  modal.classList.add('palette')
  const query = $('#query')
  const results = $('#results')
  const library = allItems().map((item) => ({
    item,
    title: normalize((item.title ?? '') + ' ' + item.id),
    // A skill opens with settings that say nothing to a reader. Its description does.
    text: plain((item.body ?? [summary(item), item.source?.replace(/^---[\s\S]*?\n---/, '')].join(' ')).slice(0, 20000)),
    all: searchable(data[item.kind][item.index]),
  }))
  const every = commands().map((command) => ({ ...command, words: normalize(command.label).split(/\s+/) }))
  let options = []
  let active = 0
  const choose = (index, scroll = true) => {
    active = (index + options.length) % options.length || 0
    results.querySelectorAll('[role=option]').forEach((el, i) => {
      el.setAttribute('aria-selected', i === active)
      if (i !== active) return
      query.setAttribute('aria-activedescendant', el.id)
      if (scroll) el.scrollIntoView({ block: 'nearest' })
    })
  }
  const update = () => {
    const terms = [...new Set(normalize(query.value).split(/\s+/).filter(Boolean))]
    const found = terms.length
      ? library
          .filter(({ all }) => terms.every((term) => all.includes(term)))
          .map((entry) => ({ ...entry, score: terms.filter((term) => entry.title.includes(term)).length + Number(entry.title.startsWith(terms[0])) }))
          .sort((a, b) => b.score - a.score || b.item.modified - a.item.modified)
          .slice(0, 40)
      : library.slice(0, 5)
    const runs = terms.length
      ? every.filter(({ words }) => terms.every((term) => words.some((word) => word.startsWith(term)))).slice(0, 5)
      : every.slice(0, 4)
    options = [
      ...found.map(({ item, text }) => ({
        html: `${itemMark(item)}<div class="details"><strong>${highlight(item.title || item.id, terms)}</strong><small>${excerpt(text, terms)}</small></div><span class="category">${singular[item.kind]}</span>`,
        run: () => handle(item.kind === 'mcps' && !online ? 'server:' + item.id : `edit:${item.kind}:${item.id}`),
      })),
      ...runs.map(({ label, glyph, run }) => ({
        html: `<span class="tile">${icon(glyph, 17)}</span><div class="details"><strong>${highlight(label, terms)}</strong></div>`,
        run,
      })),
    ]
    const option = ({ html }, i) => `<div class="row" role="option" id="option-${i}" data-index="${i}">${html}</div>`
    const group = (title, from, to) =>
      to > from ? `<div role="group" aria-label="${title}"><h3 aria-hidden="true">${title}</h3>${options.slice(from, to).map((entry, i) => option(entry, from + i)).join('')}</div>` : ''
    results.innerHTML =
      group(terms.length ? tr('Biblioteca', 'Library') : tr('Itens recentes', 'Recent items'), 0, found.length) + group(tr('Ações', 'Actions'), found.length, options.length) ||
      `<div class="empty">${emptyMark('search')}<div><h2>${tr('Nenhum resultado', 'No results')}</h2><p>${tr('Tente outra palavra ou confira a grafia.', 'Try another word or check the spelling.')}</p></div></div>`
    $('#resultCount').textContent = plural(options.length, tr('resultado', 'result'), tr('resultados', 'results'))
    results.scrollTop = 0
    if (options.length) choose(0)
    else query.removeAttribute('aria-activedescendant')
  }
  const run = async () => {
    const chosen = options[active]
    if (!chosen) return
    modal.close()
    await chosen.run()
  }
  query.oninput = update
  query.onkeydown = (event) => {
    if (event.isComposing) return
    if (event.key === 'Enter') run().catch(failure)
    else if (event.key === 'ArrowDown' && options.length) choose(active + 1)
    else if (event.key === 'ArrowUp' && options.length) choose(active - 1)
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  results.onpointermove = (event) => {
    const el = event.target.closest('[role=option]')
    if (el && Number(el.dataset.index) !== active) choose(Number(el.dataset.index), false)
  }
  results.onclick = (event) => {
    const el = event.target.closest('[role=option]')
    if (!el) return
    active = Number(el.dataset.index)
    run().catch(failure)
  }
  update()
}
function toggleNew(open) {
  if (!$('#create')) return
  $('#create').hidden = !open
  $('[data-action="newMenu"]').setAttribute('aria-expanded', open)
}
async function copy(source, done) {
  try {
    await navigator.clipboard.writeText(source.textContent)
    toast(done)
  } catch {
    if (source.closest('details')) source.closest('details').open = true
    getSelection().selectAllChildren(source)
    toast(tr('Texto selecionado. Pressione Ctrl+C ou ⌘C.', 'Text selected. Press Ctrl+C or ⌘C.'))
  }
}
async function handle(command) {
  const [action, key, id] = command.split(':')
  switch (action) {
    case 'start':
      return start()
    case 'retry':
      return refresh(true)
    case 'copyPrompt':
    case 'copyInstall':
    case 'copyStart':
      return copy(
        $({ copyPrompt: '#prompt', copyInstall: '#install', copyStart: '#start' }[action]),
        action === 'copyPrompt' ? tr('Prompt copiado. Cole no seu agente.', 'Prompt copied. Paste it into your agent.') : tr('Comando copiado.', 'Command copied.'),
      )
    case 'copy':
      return copy(document.getElementById(key), tr('Copiado.', 'Copied.'))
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
    case 'menu':
      setMenu($('#sidebar').inert)
      break
    case 'clear':
      $('#filter').value = ''
      filterList()
      $('#filter').focus()
      break
    case 'theme':
      // One crossfade for the whole page, instead of every element changing at its own pace.
      if (document.startViewTransition && !document.hidden) document.startViewTransition(() => window.sharingTheme.set(key))
      else window.sharingTheme.set(key)
      break
    case 'newMenu':
      toggleNew($('#create').hidden)
      break
    case 'new':
    case 'edit':
      editor(key, id)
      break
    case 'close':
      return leave()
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
        `<p>Use <kbd>${shortcut} K</kbd> ${tr("para buscar ou executar uma ação,", "to search or run an action,")} <kbd>${shortcut} ↵</kbd> ${tr("para salvar e", "to save, and")} <kbd>Esc</kbd> ${tr("para fechar a janela.", "to close the window.")}</p>
      <h3>${tr("Como começar", "Getting started")}</h3><ol><li>${tr("Adicione uma memória ou importe uma skill.", "Add a memory or import a skill.")}</li><li>${tr("Conecte Claude Code e Codex em Agentes.", "Connect Claude Code and Codex under Agents.")}</li><li>${tr("Reinicie os agentes e peça para consultar as memórias do SharingMD.", "Restart the agents and ask them to look up SharingMD memories.")}</li><li>${tr("Configure o mesmo remoto Git nos dois computadores para sincronizar.", "Set up the same Git remote on both computers to sync.")}</li></ol><small>${tr("Biblioteca", "Library")}</small><pre>${esc(data.library)}</pre>`,
      )
      break
    case 'search':
      searchDialog()
      break
    case 'cloud':
      if (online) $('#openCloud')?.click()
      break
    case 'pin': {
      const memory = data.memories.find((item) => item.id === key)
      await change('pin', { id: key, version: memory.version, pinned: !memory.pinned }, memory.pinned ? tr('Memória desafixada.', 'Memory unpinned.') : tr('Memória fixada no início da lista.', 'Memory pinned to the top.'))
      break
    }
    case 'remove': {
      const item = data[key].find((entry) => entry.id === id)
      const name = item.title || id
      if (
        online &&
        !(await ask({
          title: tr('Excluir ', 'Delete ') + name + '?',
          text: tr('O item será excluído para sempre da sua biblioteca online.', 'This permanently deletes it from your online library.'),
          confirm: tr('Excluir', 'Delete'),
        }))
      )
        break
      await change(
        'remove',
        { kind: key, id, version: item.version },
        name + tr(' excluído.', ' deleted.'),
        // On this device the item waits in a trash folder, so undoing beats asking first.
        online ? undefined : (removed) => ({
          label: tr('Desfazer', 'Undo'),
          action: () => change('restore', { kind: key, id, ...removed }, name + tr(' de volta à biblioteca.', ' is back in your library.')),
        }),
      )
      break
    }
    default:
      return local?.handle(action, key, id)
  }
}
document.addEventListener('click', (event) => (pressed = event.target.closest('button')), true)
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
document.addEventListener('submit', (event) => (pressed = event.submitter), true)
document.addEventListener('focusin', (event) => {
  if (!event.target.closest('.new')) toggleNew(false)
})
document.addEventListener('input', ({ target }) => {
  if (target.id === 'filter') filterList()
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
  if (event.target.closest?.('.new') && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
    event.preventDefault()
    toggleNew(true)
    const options = [...document.querySelectorAll('#create button')]
    const step = event.key === 'ArrowDown' ? 1 : -1
    const index = options.indexOf(event.target)
    options[
      index === -1 ? (step === 1 ? 0 : options.length - 1) : (index + step + options.length) % options.length
    ].focus()
  }
  if (data && !question.open && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
    const search = modal.open ? modal.querySelector('input[type=search]:not([disabled])') : $('#filter')
    if (search && search.getClientRects().length) {
      event.preventDefault()
      search.focus()
      search.select()
    }
  }
  if (data && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    if (modal.classList.contains('palette') && modal.open) return modal.close()
    if (modal.open || question.open) return
    if (mobile.matches && document.body.classList.contains('menu')) setMenu(false)
    searchDialog()
  }
})
window.addEventListener('hashchange', () => {
  if (!written()) modal.close()
  if (data) {
    if (mobile.matches && document.body.classList.contains('menu')) setMenu(false)
    render()
    $('main').tabIndex = -1
    $('main').focus()
  }
  window.scrollTo(0, 0)
})
// Another device, an agent or the terminal can change the library while this page is open.
function catchUp() {
  if (online || !data || document.hidden || busy || modal.open || $('#create:not([hidden])')) return
  refresh().catch(() => {})
}
window.addEventListener('focus', () => (online ? data && !busy && !modal.open && !$('#environment') && refresh().catch(failure) : catchUp()))
if (!online) setInterval(catchUp, 30000)

const ui = {
  $, api, change, refresh, render, patch, measure, dialog, leave, modal, ask, toast, failure, working, handle, page, editor,
  esc, icon, logo, button, arrow, emptyMark, names, singular, icons, actions, subtitles, plain,
  ago, distance, format, number, tokens, plural, moves, ease, statCards, recentItems, firstMemory, allItems, normalize,
  get data() {
    return data
  },
  set data(next) {
    revision++
    data = next
  },
}
export function mountPortal(connection, initial) {
  portal = connection
  data = initial
  render()
  return ui
}
if (!online) start()
