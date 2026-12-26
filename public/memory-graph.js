import { tr } from './language.js'
import { artwork } from './artwork.js'

// Match the public memory ID format. Titles need not be unique.
const validId = (id) =>
  typeof id === 'string' &&
  id.length <= 64 &&
  /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(id) &&
  !Object.hasOwn(Object.prototype, id)

export function memoryLinks(markdown) {
  const links = new Set()
  let fence
  let paragraph = []

  function scan() {
    // Pair equal-length backtick runs, including spans across soft line breaks.
    // Unmatched delimiters are literal. Index closers once to avoid rescanning.
    const tokens = [...paragraph.join('\n').matchAll(/\\[\\`\[]|`+|\[\[([a-z0-9_-]{1,64})\]\]/g)]
    const next = new Map()
    const ends = new Map()
    for (let i = tokens.length - 1; i >= 0; i--) {
      const [token] = tokens[i]
      if (token.startsWith('`')) {
        if (next.has(token)) ends.set(i, next.get(token))
        next.set(token, i)
      }
    }
    for (let i = 0; i < tokens.length; i++) {
      if (ends.has(i)) i = ends.get(i)
      else {
        const id = tokens[i][1]
        if (validId(id)) links.add(id)
      }
    }
    paragraph = []
  }

  for (const line of markdown.split(/\r\n?|\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim())
        fence = null
    } else if (marker && (marker[1][0] === '~' || !marker[2].includes('`'))) {
      scan()
      fence = marker[1]
    } else if (line.trim()) paragraph.push(line)
    else if (paragraph.length) scan()
  }
  scan()
  return links
}

export function buildMemoryGraph(memories) {
  const nodes = new Map()
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, { id, incoming: new Set(), outgoing: new Set() })
    return nodes.get(id)
  }
  for (const item of memories) {
    if (!validId(item.id)) continue
    const source = node(item.id)
    if (source.item) continue
    source.item = item
    source.outgoing = memoryLinks(item.body)
    for (const id of source.outgoing) node(id).incoming.add(source.id)
  }
  return nodes
}

const title = (node) => node.item?.title || node.id
const degree = (node) => node.incoming.size + node.outgoing.size
const kind = (node) => (!node.item ? 'missing' : degree(node) ? 'linked' : 'alone')
const labels = { linked: tr('Conectada', 'Connected'), alone: tr('Isolada', 'Isolated'), missing: tr('Ausente', 'Missing') }
const groups = { linked: tr('Conectadas', 'Connected'), alone: tr('Isoladas', 'Isolated'), missing: tr('Ausentes', 'Missing') }
const normalize = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const pageSize = 9

// Start with a hub and keep nearby notes together across overview pages.
// Walk iteratively: long chains and cycles should not grow the call stack.
function overview(nodes) {
  const hubs = [...nodes.values()].sort((a, b) => Number(!a.item) - Number(!b.item) || degree(b) - degree(a))
  const ordered = []
  const seen = new Set()
  function enqueue(id) {
    if (seen.has(id)) return
    seen.add(id)
    ordered.push(nodes.get(id))
  }
  for (const hub of hubs) {
    const start = ordered.length
    enqueue(hub.id)
    for (let i = start; i < ordered.length; i++) {
      ordered[i].outgoing.forEach(enqueue)
      ordered[i].incoming.forEach(enqueue)
    }
  }
  return ordered
}

// Match the native layout. Unit coordinates keep the same center when the inspector resizes.
function positions(count) {
  if (count === 2) return [[1, 3], [5, 3]]
  const points = [[3, 3]]
  for (let i = 0; i < count - 1; i++) {
    const angle = (2 * Math.PI * i) / (count - 1)
    points.push([3 + 2.14 * Math.cos(angle), 3 + 2.03 * Math.sin(angle)])
  }
  return points
}

function connections(visible, current, focused, points) {
  const highlighted = []
  const background = []
  visible.forEach((node, i) => {
    const [x, y] = points[i]
    for (const [j, target] of visible.entries()) {
      if (!node.outgoing.has(target.id)) continue
      const [a, b] = points[j]
      const active = node === current || target === current
      const missing = !target.item
      // Bow long edges around intermediate nodes. Draw an arrow halfway
      // along each path, clear of the hit area and the label below each dot.
      const bend = Math.hypot(x - a, y - b) > 3.5 ? 22 : target.outgoing.has(node.id) ? 15 : 7
      const midX = (x + a) * 50 + (y - b) * bend
      const midY = (y + b) * 50 + (a - x) * bend
      const d =
        i === j
          ? `M${x * 100} ${y * 100} c-94 -90 94 -90 0 0`
          : `M${x * 100} ${y * 100} Q${midX} ${midY} ${a * 100} ${b * 100}`
      const arrow =
        i === j
          ? ''
          : `<path transform="translate(${(x + a) * 25 + midX / 2} ${(y + b) * 25 + midY / 2}) rotate(${(Math.atan2(b - y, a - x) * 180) / Math.PI})" d="M-5 -6 3 0 -5 6"/>`
      const edges = active ? highlighted : background
      edges.push(
        `<g class="${active ? 'mg-active' : ''} ${missing ? 'mg-broken' : ''}"><path d="${d}"/>${arrow}</g>`,
      )
    }
  })
  // Keep the selected neighborhood legible on densely connected pages.
  const dense = highlighted.length + background.length > 18
  return (focused || dense ? highlighted : background.concat(highlighted)).join('')
}

function diagram(visible, current, focused, points) {
  const buttons = visible.map((node, i) => {
    const label = escape(title(node))
    return `<button type="button" class="mg-node mg-${kind(node)}" data-index="${i}"
      data-node="${node.id}" aria-pressed="${node === current}" title="${label} · [[${node.id}]]"
      aria-label="${label}, ${node.id}, ${labels[kind(node)]}">
      <span class="mg-dot">${degree(node) || ''}</span><span class="mg-label">${label}</span></button>`
  })
  const edges = connections(visible, current, focused, points)
  return `<svg aria-hidden="true" viewBox="0 0 600 600" preserveAspectRatio="none">${edges}</svg>${buttons.join('')}`
}

function references(heading, ids, nodes, group) {
  if (!ids.size) return ''
  return `<h3>${heading} <span>${ids.size}</span></h3>${[...ids]
    .slice(0, pageSize)
    .map((id) => {
      const node = nodes.get(id)
      return `<button type="button" data-follow="${id}" class="mg-ref mg-${kind(node)}">
      <span class="mg-dot"></span><span>${escape(title(node))}<small>${node.item ? id : tr('Memória ausente', 'Missing memory')}</small></span>
      <span aria-hidden="true">›</span></button>`
    })
    .join(
      '',
    )}${ids.size > pageSize ? `<button type="button" class="secondary" data-more="${group}">${tr("Ver no grafo (", "View in graph (")}${ids.size})</button>` : ''}`
}

function details(node, nodes, focused) {
  return `<div class="mg-inspector">
    <h2 tabindex="-1">${escape(title(node))}</h2>
    <div class="mg-slug">[[${node.id}]]</div>
    ${
      node.item
        ? tr('<button type="button" class="primary" data-open>Abrir memória</button>', '<button type="button" class="primary" data-open>Open memory</button>')
        : tr('<p>Esta memória não existe. Abra uma das memórias abaixo para corrigir o link.</p>', '<p>This memory doesn’t exist. Open one of the memories below to fix the link.</p>')
    }
    ${
      degree(node)
        ? `${focused ? '' : tr('<button type="button" class="secondary" data-focus>Ver conexões</button>', '<button type="button" class="secondary" data-focus>View connections</button>')}
        ${references(tr('Aponta para', 'Links to'), node.outgoing, nodes, 'outgoing')}
        ${references(tr('Citada por', 'Referenced by'), node.incoming, nodes, 'incoming')}`
        : tr('<p>Memória isolada. Adicione um link como <code>[[outra-memoria]]</code> ao texto para conectá-la.</p>', '<p>Isolated memory. Add a link like <code>[[other-memory]]</code> to the text to connect it.</p>')
    }
    </div>`
}

export function mountGraph(container, { memories, open, refresh }) {
  const nodes = buildMemoryGraph(memories)
  const all = overview(nodes)
  const graph = document.createElement('section')
  graph.className = 'panel memory-graph'
  graph.setAttribute('aria-label', tr('Grafo de memórias', 'Memory graph'))
  container.replaceChildren(graph)
  if (!all.length) {
    graph.innerHTML = `<div class="mg-empty">${artwork('memories')}<h2>${tr("Nenhuma memória ainda", "No memories yet")}</h2>
      <p>${tr("Crie sua primeira memória. Para ligar duas memórias, escreva o identificador da outra entre colchetes duplos, como", "Create your first memory. To link two memories, put the other identifier in double brackets, like")} <code>${tr("[[meu-projeto]]", "[[my-project]]")}</code>.</p></div>`
    return
  }

  graph.innerHTML = `<div class="mg-tools">
    <input type="search" aria-label="${tr("Buscar no grafo", "Search graph")}" placeholder="${tr("Buscar no grafo…", "Search graph…")}" title="${tr("Título, identificador ou texto", "Title, identifier, or text")}" autocomplete="off">
    <select aria-label="${tr("Filtrar por conexão", "Filter by connection")}">
      <option value="all">${tr("Todas (", "All (")}${all.length})</option>
      ${Object.entries(groups)
        .map(
          ([key, name]) =>
            `<option value="${key}">${name} (${all.filter((node) => kind(node) === key).length})</option>`,
        )
        .join('')}
    </select>
    ${refresh ? tr('<button type="button" class="secondary" data-refresh>Atualizar</button>', '<button type="button" class="secondary" data-refresh>Refresh</button>') : ''}
    </div>
    <div class="mg-body">
      <div class="mg-view">
        <div class="mg-nav">
          <button type="button" data-back hidden>${tr("← Visão geral", "← Overview")}</button>
          <span role="status"></span>
          <button type="button" data-arrange hidden>${tr('Reorganizar', 'Reset layout')}</button>
          <button type="button" aria-label="${tr("Página anterior", "Previous page")}" data-prev>‹</button>
          <button type="button" aria-label="${tr("Próxima página", "Next page")}" data-next>›</button>
        </div>
        <div class="mg-map"></div>
        <div class="mg-key"><strong>${tr('Número de links', 'Link count')}</strong>${Object.entries(labels)
          .map(([key, name]) => `<span class="mg-${key}"><span class="mg-dot"></span>${name}</span>`)
          .join('')}</div>
      </div>
      <div class="mg-info"></div>
    </div>`

  const get = (selector) => graph.querySelector(selector)
  const search = get('input')
  const filter = get('select')
  const map = get('.mg-map')
  const info = get('.mg-info')
  const back = get('[data-back]')
  const prev = get('[data-prev]')
  const next = get('[data-next]')
  const status = get('[role=status]')
  const searchText = new Map()
  let results = all
  let page = 0
  let overviewPage = 0
  let current = all[0]
  let neighbors
  let direction
  let layout
  let points
  let drag
  const arrange = get('[data-arrange]')
  function place(button, [x, y]) {
    button.style.left = (x / 6) * 100 + '%'
    button.style.top = (y / 6) * 100 + '%'
  }
  arrange.onclick = () => { layout = null; render() }

  function render() {
    const list = neighbors || results
    const size = neighbors ? pageSize - 1 : pageSize
    const start = page * size
    const visible = list.slice(start, start + size)
    if (neighbors) visible.unshift(current)
    if (!visible.includes(current)) current = visible[0]
    back.hidden = !neighbors
    prev.hidden = next.hidden = list.length <= size
    prev.disabled = page === 0
    next.disabled = start + size >= list.length
    const count = list.length > size ? `${start + 1}–${Math.min(start + size, list.length)} ${tr("de", "of")} ` : ''
    const unit = neighbors
      ? list.length === 1
        ? tr('conexão', 'connection')
        : tr('conexões', 'connections')
      : list.length === 1
        ? 'item'
        : tr('itens', 'items')
    const prefix =
      direction === 'outgoing' ? tr('Aponta para · ', 'Links to · ') : direction === 'incoming' ? tr('Citada por · ', 'Referenced by · ') : ''
    status.textContent =
      neighbors && !list.length
        ? tr('Link para si mesma', 'Self-link')
        : `${neighbors ? prefix : ''}${count}${list.length} ${unit}`
    info.hidden = get('.mg-key').hidden = !current
    info.innerHTML = current ? details(current, nodes, neighbors) : ''
    info.scrollTop = 0
    const key = visible.map((node) => node.id).join('/')
    if (key !== layout) {
      layout = key
      points = positions(visible.length)
      arrange.hidden = true
    }
    map.innerHTML = current
      ? diagram(visible, current, neighbors, points)
      : tr('<div class="mg-empty"><h2>Nenhum resultado</h2><button type="button" class="secondary" data-reset>Limpar filtros</button></div>', '<div class="mg-empty"><h2>No results</h2><button type="button" class="secondary" data-reset>Clear filters</button></div>')
    for (const button of map.querySelectorAll('.mg-node')) {
      const index = Number(button.dataset.index)
      place(button, points[index])
      button.onpointerdown = (event) => {
        if (event.button !== 0 || !event.isPrimary) return
        drag = { x: event.clientX, y: event.clientY, point: points[index], moved: false }
        button.setPointerCapture(event.pointerId)
      }
      button.onpointermove = (event) => {
        if (!drag || !button.hasPointerCapture(event.pointerId)) return
        const dx = event.clientX - drag.x, dy = event.clientY - drag.y
        if (!drag.moved && Math.hypot(dx, dy) < 5) return
        drag.moved = true
        arrange.hidden = false
        const x = drag.point[0] + 6 * dx / map.clientWidth
        const y = drag.point[1] + 6 * dy / map.clientHeight
        points[index] = [Math.max(.8, Math.min(5.2, x)), Math.max(.45, Math.min(5, y))]
        place(button, points[index])
        // Keep pointer capture on the original button while moving its edges.
        get('.mg-map > svg').innerHTML = connections(visible, current, neighbors, points)
      }
      button.onpointercancel = () => { drag = null }
      button.onclick = (event) => {
        if (drag?.moved && event.detail) event.stopPropagation()
        drag = null
      }
    }
  }

  function update() {
    const query = normalize(search.value.trim())
    neighbors = null
    page = 0
    results = all.filter((node) => {
      if (filter.value !== 'all' && filter.value !== kind(node)) return false
      if (!query || node.id.includes(query) || normalize(title(node)).includes(query)) return true
      if (!node.item) return false
      if (!searchText.has(node)) searchText.set(node, normalize(node.item.body))
      return searchText.get(node).includes(query)
    })
    current = results[0]
    render()
  }
  search.oninput = filter.onchange = update
  graph.onclick = async (event) => {
    const button = event.target.closest('button')
    if (!button) return
    const data = button.dataset
    if ('open' in data) return open(current.id)
    if ('refresh' in data) {
      button.disabled = true
      try {
        await refresh()
      } catch {
        status.textContent = tr('Não foi possível atualizar. Tente novamente.', 'Couldn’t refresh. Try again.')
      } finally {
        button.disabled = false
      }
      return
    }
    if ('reset' in data) {
      search.value = ''
      filter.value = 'all'
      update()
      return search.focus()
    }
    if (button === next || button === prev) {
      page += button === next ? 1 : -1
      render()
      if (button.disabled) (button === next ? prev : next).focus()
      return
    }
    if (button === back) {
      neighbors = null
      page = overviewPage
    } else if ('more' in data || 'follow' in data || 'focus' in data || (neighbors && data.node)) {
      if (!neighbors) overviewPage = page
      current = nodes.get(data.follow || data.node) || current
      direction = data.more
      const ids = new Set(data.more ? current[data.more] : [...current.outgoing, ...current.incoming])
      ids.delete(current.id)
      neighbors = Array.from(ids, (id) => nodes.get(id))
      page = 0
    } else if (data.node) current = nodes.get(data.node)
    else return
    render()
    if (data.node || button === back || 'more' in data || 'focus' in data)
      get('[aria-pressed=true]').focus({ preventScroll: !!data.node })
    else get('h2').focus()
  }
  render()
}
