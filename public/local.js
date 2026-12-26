import { serverMark, skillMark } from './providers.js'
import { connectors, install } from './catalog.js'
import { errorMessage, tr } from './language.js'
import { artwork } from './artwork.js'
import { agentNames, createServers } from './servers-ui.js'
import { createSync, difference } from './sync-ui.js'
import { createUsage } from './usage-ui.js'

// Everything that only exists on a device: agents, sync, logins and usage. The portal never loads it.
export function createLocal(ui) {
  const { $, api, change, dialog, modal, ask, toast, failure, esc, icon, logo, button, arrow, emptyMark } = ui
  const { ago, number, plural, tokens, moves, statCards, recentItems, firstMemory } = ui
  const agentName = (key) => agentNames[key]
  const servers = createServers(ui)
  const sync = createSync(ui)
  const usage = createUsage(ui)
  const configure = async (key) => (await import('/gateway-ui.js')).configureAgent(key, ui)

  function agentState(agent) {
    if (agent.error) return { tone: 'warn', label: tr('Precisa de atenção', 'Needs attention') }
    if (!agent.connected) return { label: tr('Não conectado', 'Not connected') }
    if (agent.changes.length) return { tone: 'warn', label: tr('Mudanças para revisar', 'Changes to review') }
    return { tone: 'good', label: tr('Conectado', 'Connected') }
  }
  const badge = (agent) => {
    const { tone = '', label } = agentState(agent)
    return `<span class="badge ${tone}">${label}</span>`
  }
  // What approving would change, in one sentence.
  function pending({ review }) {
    const { servers, skills } = review.changes
    const parts = [
      servers.length && plural(servers.length, tr('servidor MCP', 'MCP server'), tr('servidores MCP', 'MCP servers')),
      skills.length && plural(skills.length, 'skill', 'skills'),
    ].filter(Boolean)
    const text = parts.length
      ? parts.join(tr(' e ', ' and ')) + tr(' com mudanças na biblioteca.', ' changed in your library.')
      : review.gateway !== review.activeGateway
        ? tr('O modo de conexão mudou.', 'The connection mode changed.')
        : tr('A configuração do SharingMD precisa ser atualizada.', 'SharingMD’s own settings need an update.')
    const blocked = review.activeGateway && servers.some(({ before, after }) => before && after)
    return text + (blocked ? tr(' Servidores alterados ficam bloqueados até você aprovar.', ' Changed servers stay blocked until you approve them.') : '')
  }

  // Only what needs a person, with the way out beside it.
  function attention() {
    const { data } = ui
    const list = []
    const issue = sync.problem()
    if (issue) list.push({ key: 'sync', glyph: issue.glyph, title: issue.title, text: issue.text, action: `<a class="secondary" href="#sync">${issue.action}</a>` })
    for (const agent of data.agents) {
      if (agent.error) list.push({ key: agent.id, mark: logo(agent.id), title: agent.name, text: esc(errorMessage(agent.error)), action: button('agent:' + agent.id, tr('Detalhes', 'Details')) })
      else if (agent.connected && agent.changes.length) list.push({ key: agent.id, mark: logo(agent.id), title: agent.name, text: pending(agent), action: button('agent:' + agent.id, tr('Revisar', 'Review')) })
    }
    for (const item of data.mcps) {
      const state = servers.health(item)
      if (state.tone !== 'warn') continue
      const action = state.act ? button('signIn:' + item.id, state.act, 'log-in') : button('server:' + item.id, tr('Detalhes', 'Details'))
      list.push({ key: 'mcps:' + item.id, mark: serverMark(item), title: esc(item.id), label: state.label, text: state.text, action })
    }
    return list
  }
  function attentionPanel() {
    const list = attention()
    if (!list.length) return ''
    const row = ({ key, glyph, mark, title, label, text, action }) =>
      `<div class="row alert-row" data-key="alert:${esc(key)}">${mark ?? `<span class="tile warn">${icon(glyph, 18)}</span>`}<div class="details"><strong>${title}${label ? ` <small>${label}</small>` : ''}</strong><small>${text}</small></div>${action}</div>`
    return `<section class="panel attention" data-key="attention"><div class="panel-head"><h2>${tr('Precisa da sua atenção', 'Needs your attention')}</h2><span class="count">${list.length}</span></div>${list.slice(0, 4).map(row).join('')}
      ${list.length > 4 ? `<details class="more" data-key="more"><summary>${tr('Mais', 'More')} (${list.length - 4})</summary>${list.slice(4).map(row).join('')}</details>` : ''}</section>`
  }

  // A live picture of where the library goes. During a sync the lines show which way it is moving.
  function map() {
    const { device, devices, machine, os, agents, memories, skills, mcps } = ui.data
    const { remote } = ui.data.sync
    const { title, text } = sync.status()
    const node = ({ key, cls = '', tag = 'a', to, mark, name, note, state = 'on' }) =>
      `<${tag} class="node ${cls}" data-key="${esc(key)}" data-wire="${state}" ${tag === 'a' ? `href="${to}"` : `type="button" data-action="${to}"`}>${mark}<span class="details"><strong>${name}</strong><small>${note}</small></span></${tag}>`
    const machineMark = (system) => `<span class="tile">${icon(system === 'darwin' ? 'laptop' : 'server', 18)}</span>`
    const others = devices.slice(0, devices.length > 4 ? 3 : 4)
    return `<section class="panel map" data-key="map" data-step="${sync.step ?? ''}">
      <svg class="wires" data-keep aria-hidden="true"></svg>
      <div class="map-side devices"><h2>${tr('Dispositivos', 'Devices')}</h2>
        ${node({ key: 'here', cls: 'here', to: '#sync', mark: machineMark(os), name: esc(device?.name ?? machine), note: tr('Este dispositivo', 'This device') })}
        ${others.map((other) => node({ key: other.id, cls: 'other', to: '#sync', mark: machineMark(other.os), name: esc(other.name), note: sync.seen(other.updated) })).join('')}
        ${devices.length > others.length ? node({ key: 'rest', cls: 'other', to: '#sync', mark: `<span class="tile">${icon('ellipsis', 18)}</span>`, name: plural(devices.length - others.length, tr('dispositivo a mais', 'more device'), tr('dispositivos a mais', 'more devices')), note: tr('Ver todos', 'See all') }) : ''}
        ${remote && devices.length ? '' : node({ key: 'add', cls: 'ghost', to: '#sync', mark: `<span class="tile">${icon('plus', 18)}</span>`, name: tr('Outro dispositivo', 'Another device'), note: remote ? tr('Sincronize com o mesmo repositório', 'Sync with the same repository') : tr('Conecte pelo Git', 'Connect through Git'), state: 'off' })}</div>
      <div class="map-core"><div class="core">${artwork('library')}</div><div role="status"><strong>${title}</strong><small>${sync.problem() || !remote ? plural(memories.length + skills.length + mcps.length, tr('item na biblioteca', 'item in your library'), tr('itens na biblioteca', 'items in your library')) : text}</small></div>
        ${remote && !sync.problem() ? sync.trigger() : `<a class="secondary" href="#sync">${sync.problem()?.action ?? tr('Conectar repositório', 'Connect a repository')}</a>`}</div>
      <div class="map-side agents"><h2>${tr('Agentes daqui', 'Agents here')}</h2>
        ${agents.map((agent) => {
          const { tone, label } = agentState(agent)
          return node({ key: agent.id, tag: 'button', cls: tone ?? '', to: 'agent:' + agent.id, mark: logo(agent.id), name: agent.name, note: label, state: tone === 'good' ? 'on' : tone ? 'warn' : 'off' })
        }).join('')}</div></section>`
  }
  // The lines follow the real position of each node, so any number of devices fits.
  const shape = (name, ...children) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', name)
    el.append(...children)
    return el
  }
  let drawn
  const resized = new ResizeObserver(() => draw())
  function draw(arriving) {
    const root = $('.map')
    if (!root) return
    const box = root.getBoundingClientRect()
    const core = $('.core', root).getBoundingClientRect()
    const svg = $('.wires', root)
    const nodes = [...root.querySelectorAll('[data-wire]')]
    svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`)
    while (svg.children.length > nodes.length) svg.lastChild.remove()
    nodes.forEach((node, i) => {
      const { left, right, top, height } = node.getBoundingClientRect()
      const device = !node.closest('.agents')
      const from = [(device ? right : left) - box.left, top + height / 2 - box.top]
      const to = [(device ? core.left + core.width * 0.1 : core.right - core.width * 0.1) - box.left, core.top + core.height / 2 - box.top]
      const middle = (from[0] + to[0]) / 2
      // Every line runs away from the core, so one animation is enough for each direction.
      const path = `M${to[0]} ${to[1]}C${middle} ${to[1]} ${middle} ${from[1]} ${from[0]} ${from[1]}`
      const group = svg.children[i] ?? svg.appendChild(shape('g', shape('path'), shape('path')))
      group.setAttribute('class', `${node.dataset.wire} ${!device ? 'agent' : node.classList.contains('here') ? 'here' : 'device'}`)
      for (const [j, line] of [...group.children].entries()) {
        line.setAttribute('class', j ? 'flow' : 'line')
        line.setAttribute('d', path)
      }
    })
    // Drawn once per visit. After that the map is simply there.
    if (arriving && !drawn && moves())
      for (const line of svg.querySelectorAll('.on .line')) {
        const length = line.getTotalLength()
        line.animate([{ strokeDasharray: length, strokeDashoffset: length }, { strokeDasharray: length, strokeDashoffset: 0 }], { duration: 420, delay: 160, easing: 'cubic-bezier(0.77, 0, 0.175, 1)', fill: 'backwards' })
      }
    drawn = true
  }

  function home() {
    const { data } = ui
    const week = data.memories.filter((item) => Date.now() - item.modified < 7 * 86400000).length
    const installed = new Set(Object.values(data.context).flatMap((agent) => [...Object.keys(agent?.skills ?? {}), ...(agent?.centralSkills ?? [])]))
    const inUse = new Set(data.agents.flatMap((agent) => (agent.connected ? (agent.review?.servers ?? []) : [])))
    const everything = data.memories.length + data.skills.length + data.mcps.length
    const importable = data.available.filter((skill) => !skill.error)
    const start = data.agents.some((agent) => agent.connected) || everything ? '' : firstSteps()
    return `${attentionPanel()}${start}${map()}
      ${statCards({
        memories: week ? plural(week, tr('editada nesta semana', 'edited this week'), tr('editadas nesta semana', 'edited this week')) : tr('Nenhuma editada nesta semana', 'None edited this week'),
        skills: tr(`${number(installed.size)} nos seus agentes`, `${number(installed.size)} in your agents`),
        mcps: tr(`${number(inUse.size)} nos seus agentes`, `${number(inUse.size)} in your agents`),
      })}
      ${usage.overview()}
      ${recentItems() || (importable.length ? `<section class="panel" data-key="importable"><div class="panel-head"><h2>${tr('Skills que você já tem', 'Skills you already have')}</h2><a href="#import" class="open-link">${tr('Ver todas', 'View all')} ${arrow}</a></div>${importable.slice(0, 4).map(importRow).join('')}</section>` : firstMemory())}`
  }
  const firstSteps = () => `<section class="panel steps" data-key="steps"><ol>
      <li><i>1</i><div><strong>${tr('Conecte um agente', 'Connect an agent')}</strong><small>${tr('Claude Code e Codex passam a ler a mesma biblioteca.', 'Claude Code and Codex start reading the same library.')}</small></div><a class="primary" href="#agents">${tr('Conectar', 'Connect')}</a></li>
      <li><i>2</i><div><strong>${tr('Traga o que você já tem', 'Bring what you already have')}</strong><small>${tr('Importe memórias e skills dos seus agentes.', 'Import memories and skills from your agents.')}</small></div>${button('memoryImport', tr('Importar', 'Import'))}</li>
      <li><i>3</i><div><strong>${tr('Leve para outros dispositivos', 'Take it to other devices')}</strong><small>${tr('Sincronize por um repositório Git privado.', 'Sync through a private Git repository.')}</small></div><a class="secondary" href="#sync">${tr('Configurar', 'Set up')}</a></li></ol></section>`

  function agentsPage() {
    const { data } = ui
    const card = (agent) => {
      const { id, name, connected, error, changes, review: plan } = agent
      const access = data.access[id]
      const off = (kind) => access[kind === 'skills' ? 'disabledSkills' : 'disabledServers']
      const count = (kind) => plan?.[kind === 'skills' ? 'skills' : 'servers'].length ?? data[kind].filter((item) => !off(kind).includes(item.id)).length
      const weight = usage.weigh(id)
      const fact = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`
      const text = error
        ? `<p class="aside warn">${icon('triangle-alert', 15)}<span>${esc(errorMessage(error))}</span></p>`
        : !connected
          ? `<p>${tr('Conecte para ler e salvar memórias, usar suas skills e os servidores MCP da biblioteca.', 'Connect it to read and save memories, and to use your skills and MCP servers.')}</p>`
          : changes.length
            ? `<p class="aside warn">${icon('triangle-alert', 15)}<span>${pending(agent)}</span></p>`
            : `<p>${tr('Em dia com a biblioteca.', 'Up to date with your library.')}</p>`
      return `<section class="panel agent-card" data-key="${id}"><div class="agent-head">${logo(id)}<div><h2>${name}</h2><small>${access.gateway ? tr('Gateway local', 'Local gateway') : tr('Modo direto', 'Direct mode')}</small></div>${badge(agent)}</div>
        <dl class="counts">${fact('Skills', number(count('skills')))}${fact(tr('Servidores MCP', 'MCP servers'), number(count('mcps')))}${fact(tr('Tokens por sessão', 'Tokens per session'), weight ? tokens(weight.total) : '—')}</dl>
        ${text}<div class="actions">${button('agent:' + id, error ? tr('Ver detalhes', 'View details') : !connected ? tr('Conectar', 'Connect') : changes.length ? tr('Revisar mudanças', 'Review changes') : tr('Ver conexão', 'View connection'), null, !connected || changes.length ? 'primary' : 'secondary')}${button('configure:' + id, tr('Configurar', 'Configure'), 'sliders-horizontal')}</div></section>`
    }
    return `<div class="pair" data-key="agents">${data.agents.map(card).join('')}</div>
      <section class="note" data-key="note">${icon('info')}<p>${tr('Memórias novas chegam na hora aos agentes conectados. Skills e servidores MCP esperam sua revisão e valem depois que você reinicia o agente. Os tokens são estimativas, com cerca de 4 caracteres por token.', 'New memories reach connected agents right away. Skills and MCP servers wait for your review and take effect once you restart the agent. Token counts are estimates, at about 4 characters per token.')}</p></section>`
  }

  // Everything an agent would run or load after approving, with what it replaces beside it.
  function review(id) {
    const agent = ui.data.agents.find((entry) => entry.id === id)
    const { name, connected, error, changes = [], review: plan } = agent
    const lines = (config) =>
      !config
        ? {}
        : config.type === 'http'
          ? { URL: config.url, [tr('Token', 'Token')]: config.tokenEnv }
          : { [tr('Comando', 'Command')]: [config.command, ...(config.args ?? [])].join(' '), [tr('Variáveis', 'Variables')]: config.env?.join(', ') }
    const definition = ({ before, after }) => {
      const [was, is] = [lines(before), lines(after)]
      const line = (tag, key, value) => (value ? `<${tag}><span>${key}</span><span>${value}</span></${tag}>` : '')
      return [...new Set([...Object.keys(was), ...Object.keys(is)])]
        .map((key) => {
          const [one, two] = [was[key] ?? '', is[key] ?? '']
          if (!before || !after || one === two) return line('code', key, esc(two || one))
          const [old, now] = difference(one, two, esc) ?? [esc(one), esc(two)]
          return line('del', key, old) + line('ins', key, now)
        })
        .join('')
    }
    const kindOf = ({ before, after }) => (before && after ? ['changed', tr('Muda', 'Changed')] : after ? ['added', tr('Entra', 'New')] : ['removed', tr('Sai', 'Removed')])
    const entry = (glyph, item, body = '') => {
      const [cls, label] = kindOf(item)
      return `<li class="${cls}"><div>${icon(glyph, 17)}<strong>${esc(item.id)}</strong><span class="tag">${label}</span></div>${body}</li>`
    }
    const switching = plan && connected && plan.gateway !== plan.activeGateway
    const mode = (gateway) => (gateway ? tr('Gateway local', 'Local gateway') : tr('Modo direto', 'Direct mode'))
    const items = plan
      ? [
          ...plan.changes.servers.map((item) => entry('server', item, `<div class="definition">${definition(item)}</div>`)),
          ...plan.changes.skills.map((item) => entry('layers', item)),
        ]
      : []
    const files = changes.length ? changes : [agent.config, agent.instructions, ...(!plan?.gateway ? [agent.skills] : [])]
    dialog(
      name,
      `<div class="review">${error ? `<p class="aside warn">${icon('triangle-alert', 16)}<span>${esc(errorMessage(error))}</span></p>` : ''}
      ${!error && !changes.length ? `<p class="aside good">${icon('circle-check', 16)}<span>${tr('Em dia. Não há nada para aprovar.', 'Up to date. There’s nothing to approve.')}</span></p>` : ''}
      ${changes.length && !connected && !plan?.gateway ? `<p>${tr(`Ao conectar, o SharingMD adiciona ao ${name} o servidor de memórias, um bloco de instruções e os itens abaixo. A configuração atual vai para um backup.`, `Connecting adds the memory server, a block of instructions and the items below to ${name}. Your current settings are backed up first.`)}</p>` : ''}
      ${changes.length && connected ? `<p>${tr('Confira comandos e endereços antes de aplicar. A configuração atual vai para um backup.', 'Check commands and addresses before you apply. Your current settings are backed up first.')}</p>` : ''}
      ${plan?.gateway ? `<p>${tr('O agente usa uma única conexão com o SharingMD. As skills ficam na biblioteca e são lidas sob demanda. Ao migrar, cópias gerenciadas saem do agente após o backup.', 'The agent uses one SharingMD connection. Skills stay in the library and load on demand. Migration removes managed copies from the agent after backup.')}</p>` : ''}
      ${switching ? `<div class="switch"><span>${mode(plan.activeGateway)}</span>${icon('arrow-right', 16)}<strong>${mode(plan.gateway)}</strong></div>` : ''}
      ${items.length ? `<ul class="changes">${items.join('')}</ul>` : ''}
      ${plan?.external.length ? `<small>${tr(`Você já configurou ${plan.external.map(esc).join(', ')} direto no ${name}. O SharingMD não altera essas conexões.`, `You already set up ${plan.external.map(esc).join(', ')} directly in ${name}. SharingMD leaves those connections alone.`)}</small>` : ''}
      <details class="raw"><summary>${changes.length ? tr('Arquivos que serão atualizados', 'Files that will be updated') : tr('Arquivos deste agente', 'This agent’s files')} (${files.length})</summary><pre>${files.map(esc).join('\n')}</pre></details>
      <div class="form-actions">${connected ? button('disconnect:' + id, tr('Desconectar', 'Disconnect'), null, 'danger') : ''}${button('close', changes.length ? tr('Agora não', 'Not now') : tr('Fechar', 'Close'))}${changes.length ? button('apply:' + id, connected ? tr('Aplicar mudanças', 'Apply changes') : tr('Conectar', 'Connect'), 'check', 'primary') : ''}</div></div>`,
      { label: `${logo(id)}${name}` },
    )
  }
  Object.assign(ui, { agentName, badge, review, configure })

  const selection = new Map()
  const importControls = `<div class="local-selection" data-key="selection">
    <button type="button" class="secondary" id="localAll"></button>
    <button type="button" class="text" id="localClear">${tr('Limpar', 'Clear')}</button>
    <small id="localDuplicates" role="status"></small>
    ${button('import', tr('Importar', 'Import'), 'download', 'primary')}
  </div>`
  const importRow = ({ id, key, description, error }) =>
    `<label class="row local-folder" data-key="${key}:${esc(id)}">
      ${error ? icon('triangle-alert', 18) : `<input type="checkbox" data-agent="${key}" value="${esc(id)}">`}
      ${skillMark(id)}<span class="details"><strong>${esc(id)}</strong>
        <small>${esc(error ? errorMessage(error) : description)}</small></span>
      <span class="folder-origin">${logo(key)}${agentName(key)}</span>
    </label>`

  function filterImports() {
    const all = $('#localAll')
    if (!all) return
    const inputs = [...document.querySelectorAll('.local-folder input')]
    const seen = new Set()
    const ambiguous = new Set()
    for (const input of inputs) {
      if (seen.has(input.value)) ambiguous.add(input.value)
      seen.add(input.value)
      input.checked = selection.get(input.value) === input.dataset.agent
    }
    const eligible = inputs.filter((input) => !input.closest('[hidden]') && !ambiguous.has(input.value))
    const checked = eligible.length && eligible.every((input) => input.checked)
    const select = $('#filter').value.trim() ? tr('Selecionar resultados', 'Select matches') : tr('Selecionar todas', 'Select all')
    all.textContent = checked ? tr('Desmarcar', 'Deselect') : select + ' (' + eligible.length + ')'
    all.disabled = !eligible.length
    all.onclick = () => {
      for (const input of eligible) {
        if (checked) selection.delete(input.value)
        else selection.set(input.value, input.dataset.agent)
      }
      filterImports()
    }
    $('#localClear').hidden = !selection.size || (checked && selection.size === eligible.length)
    const hint = $('#localDuplicates')
    hint.hidden = !ambiguous.size && selection.size <= 500
    hint.textContent = selection.size > 500 ? tr('Limite de 500 skills por lote.', 'Limit of 500 skills per batch.')
      : tr('Para nomes repetidos, escolha a origem.', 'Choose a source for duplicate names.')
    const submit = $('.local-selection .primary')
    submit.disabled = !selection.size || selection.size > 500
    $('span', submit).textContent = tr('Importar', 'Import') + (selection.size ? ' (' + selection.size + ')' : '')
  }

  function chooseFolders() {
    const list = $('#list')
    if (!list) return selection.clear()
    const available = new Set(ui.data.available.filter((item) => !item.error).map(({ key, id }) => key + ':' + id))
    for (const [id, key] of selection) if (!available.has(key + ':' + id)) selection.delete(id)
    list.onchange = ({ target }) => {
      if (target.checked) selection.set(target.value, target.dataset.agent)
      else selection.delete(target.value)
      filterImports()
    }
    $('#localClear').onclick = () => {
      selection.clear()
      filterImports()
    }
    filterImports()
  }

  async function importSelected() {
    const items = [...selection].map(([id, key]) => ({ id, key }))
    if (!items.length) return
    const names = items.map(({ id, key }) => id + ' · ' + agentName(key)).join('\n')
    const count = plural(items.length, 'skill', 'skills')
    if (!(await ask({
      title: tr('Importar ', 'Import ') + count + '?',
      text: tr('As pastas incluem scripts e arquivos de apoio. Confira se podem ser compartilhados.',
               'Folders include scripts and supporting files. Check that they can be shared.') + '\n\n' + names,
      confirm: tr('Importar', 'Import'), danger: false,
    }))) return
    await change('import', { items }, tr('Adicionadas à biblioteca · ', 'Added to library · ') + count)
  }

  async function memoryImport() {
    const title = tr('Importar memórias dos agentes', 'Import memories from your agents')
    dialog(title, `<p id="scanning" class="loading" role="status">${tr('Procurando notas do Claude Code e do Codex…', 'Looking for Claude Code and Codex notes…')}</p>`)
    const waiting = $('#scanning')
    const { notes, skipped, truncated } = await api('memoryPreview')
    if (!modal.open || !waiting.isConnected) return
    const available = notes.filter((note) => !note.duplicate)
    if (!available.length)
      return dialog(
        title,
        `<div class="empty">${emptyMark('notebook-text')}<div><h2>${notes.length ? tr('Tudo já está na biblioteca', 'Everything is already in your library') : tr('Nenhuma nota encontrada', 'No notes found')}</h2><p>${notes.length ? tr('Todas as notas dos seus agentes neste dispositivo já foram importadas.', 'All the notes from your agents on this device were already imported.') : tr('O Claude Code e o Codex ainda não salvaram notas neste dispositivo.', 'Claude Code and Codex haven’t saved any notes on this device yet.')}</p></div>${button('close', tr('Fechar', 'Close'))}</div>`,
      )
    const groups = new Map()
    for (const note of notes) {
      const group = agentName(note.agent) + ' · ' + note.project
      groups.set(group, [...(groups.get(group) ?? []), note])
    }
    const option = (note) =>
      `<div class="memory-option"><label class="gw-choice"><input type="checkbox" name="note" value="${note.key}" ${note.duplicate ? 'disabled' : ''}><span>${esc(note.title || note.source)}<small>${esc(note.source)}${note.duplicate ? tr(' · Já está na biblioteca', ' · Already in your library') : ''}</small></span></label><details><summary>${tr('Prévia', 'Preview')}</summary><pre></pre></details></div>`
    dialog(
      title,
      `<p>${tr('Confira se há dados privados antes de copiar. Os agentes conectados podem ler na hora tudo o que você importar, e os outros dispositivos recebem na sincronização.', 'Check for private information before you copy. Connected agents can read what you import right away, and your other devices get it when you sync.')}</p>
      ${skipped || truncated ? `<p class="aside warn">${icon('triangle-alert', 15)}<span>${[skipped && plural(skipped, tr('nota ficou de fora por parecer conter um segredo ou não ser legível.', 'note was left out because it may contain a secret or can’t be read.'), tr('notas ficaram de fora por parecerem conter segredos ou não serem legíveis.', 'notes were left out because they may contain secrets or can’t be read.')), truncated && tr('A lista está incompleta: o limite de leitura foi atingido.', 'This list is incomplete: the reading limit was reached.')].filter(Boolean).join(' ')}</span></p>` : ''}
      <div id="memoryChoices"><label class="gw-choice all"><input type="checkbox" id="allNotes">${tr('Selecionar todas', 'Select all')} (${number(available.length)})</label>
      ${[...groups].map(([group, entries]) => `<section class="memory-group"><label class="gw-choice"><input type="checkbox" class="project" ${entries.every((note) => note.duplicate) ? 'disabled' : ''}><strong>${esc(group)}</strong><span class="count">${entries.length}</span></label>${entries.map(option).join('')}</section>`).join('')}</div>
      <div class="form-actions">${button('close', tr('Cancelar', 'Cancel'))}<button type="button" class="primary" id="copyMemories" disabled><span></span></button></div>`,
    )
    const list = $('#memoryChoices')
    const submit = $('#copyMemories')
    const all = $('#allNotes')
    const byKey = new Map(notes.map((note) => [note.key, note]))
    for (const detail of list.querySelectorAll('details'))
      detail.ontoggle = () => {
        const { value } = $('input', detail.parentElement)
        $('pre', detail).textContent = detail.open ? byKey.get(value).body : ''
      }
    const chosen = () => [...list.querySelectorAll('[name=note]:checked')].map((el) => el.value)
    const update = () => {
      const count = chosen().length
      for (const group of list.querySelectorAll('.memory-group')) {
        const boxes = [...group.querySelectorAll('[name=note]:enabled')]
        const project = $('.project', group)
        project.checked = boxes.length > 0 && boxes.every((box) => box.checked)
        project.indeterminate = !project.checked && boxes.some((box) => box.checked)
      }
      all.checked = count === available.length
      all.indeterminate = count > 0 && !all.checked
      submit.disabled = !count
      $('span', submit).textContent = count ? tr('Importar ', 'Import ') + plural(count, tr('memória', 'memory'), tr('memórias', 'memories')) : tr('Importar', 'Import')
    }
    list.onchange = ({ target }) => {
      const scope = target === all ? list : target.classList.contains('project') ? target.closest('section') : null
      for (const box of scope?.querySelectorAll('[name=note]:enabled') ?? []) box.checked = target.checked
      update()
    }
    update()
    submit.onclick = () => {
      const keys = chosen()
      change('importMemories', { keys }, plural(keys.length, tr('memória importada.', 'memory imported.'), tr('memórias importadas.', 'memories imported.'))).catch(failure)
    }
  }

  function subtitle(key) {
    if (key !== 'home') return
    const count = attention().length
    if (count) return plural(count, tr('item precisa da sua atenção.', 'thing needs your attention.'), tr('itens precisam da sua atenção.', 'things need your attention.'))
    const { remote, lastSync, pending } = ui.data.sync
    if (!ui.data.agents.some((agent) => agent.connected)) return tr('Uma biblioteca para todos os seus agentes e dispositivos.', 'One library for all your agents and devices.')
    if (!remote) return tr('Biblioteca local e conexões dos agentes neste dispositivo.', 'Local library and agent connections on this device.')
    return pending ? tr('Há mudanças locais para enviar aos outros dispositivos.', 'You have local changes to send to your other devices.') : `${tr('Última sincronização', 'Last sync')} ${ago(lastSync)}.`
  }
  function marks() {
    const { data } = ui
    const failing = data.mcps.filter((item) => servers.health(item).tone === 'warn').length
    return {
      mcps: failing && plural(failing, tr('servidor precisa de atenção', 'server needs attention'), tr('servidores precisam de atenção', 'servers need attention')),
      agents: data.agents.some((agent) => agent.error || (agent.connected && agent.changes.length)) && tr('Mudanças para revisar', 'Changes to review'),
      sync: sync.problem()?.title,
    }
  }
  function device() {
    const { data } = ui
    const { tone = '', title, text } = sync.status()
    const { remote } = data.sync
    return `<div class="device"><span class="device-icon ${tone}">${icon(data.os === 'darwin' ? 'laptop' : 'server', 18)}</span><div><strong>${esc(data.device?.name ?? data.machine)}</strong><small>${sync.running ? text : remote && !tone ? title : remote && tone === 'good' ? text : title}</small></div>
      ${remote ? `<button type="button" class="icon-button sync-button" data-action="sync" ${sync.running ? 'data-running aria-disabled="true"' : ''} aria-label="${tr('Sincronizar', 'Sync now')}" title="${tr('Sincronizar', 'Sync now')}">${icon('refresh-cw', 16)}</button>` : ''}</div>`
  }
  const commands = () => [
    { label: tr('Sincronizar', 'Sync now'), glyph: 'refresh-cw', run: () => sync.run() },
    ...ui.data.mcps
      .filter((item) => servers.health(item).act)
      .map(({ id }) => ({ label: tr('Entrar em ', 'Sign in to ') + id, glyph: 'log-in', run: () => ui.handle('signIn:' + id) })),
    ...ui.data.agents.flatMap(({ id, name, connected, changes = [] }) => [
      { label: (connected ? (changes.length ? tr('Revisar mudanças no ', 'Review changes in ') : tr('Ver conexão do ', 'View connection of ')) : tr('Conectar o ', 'Connect ')) + name, glyph: 'bot', run: () => review(id) },
      { label: tr('Configurar o ', 'Configure ') + name, glyph: 'sliders-horizontal', run: () => configure(id) },
    ]),
    { label: tr('Importar memórias', 'Import memories'), glyph: 'download', run: memoryImport },
  ]

  function mounted(key, arriving) {
    if (key === 'home') {
      if (arriving) {
        resized.disconnect()
        resized.observe($('.map'))
      }
      draw(arriving)
    }
    if (key === 'import') chooseFolders()
    else if (arriving) selection.clear()
    if (key === 'sync') sync.mounted()
    if (key === 'usage') usage.mounted(arriving)
  }

  async function handle(action, key, id) {
    switch (action) {
      case 'sync':
        return sync.run()
      case 'checkRemote':
        return sync.check()
      case 'keepAll':
        return sync.keepAll(key)
      case 'catalog':
        return connectors(ui)
      case 'connector':
        return change('connector', { id: key }, tr('Conector adicionado. Revise em Agentes.', 'Connector added. Review under Agents.'), () => ({ about: 'agents' }))
      case 'install':
        return install(ui)
      case 'usage':
        return usage.analyze()
      case 'agent':
        return review(key)
      case 'configure':
        return configure(key)
      case 'deviceServers':
        servers.show(key)
        location.hash = 'mcps'
        return
      case 'apply': {
        const { name, connected, revision } = ui.data.agents.find((agent) => agent.id === key)
        return change('apply', { key, revision }, connected ? tr(`Mudanças aplicadas. Reinicie o ${name} para usá-las.`, `Changes applied. Restart ${name} to use them.`) : tr(`${name} conectado. Reinicie-o para começar.`, `${name} connected. Restart it to get started.`), () => ({ about: 'agents' }))
      }
      case 'disconnect': {
        const { name } = ui.data.agents.find((agent) => agent.id === key)
        if (
          !(await ask({
            title: tr(`Desconectar o ${name}?`, `Disconnect ${name}?`),
            text: tr(`O SharingMD remove do ${name} o que instalou: servidor de memórias, instruções, skills e servidores MCP. Sua biblioteca não muda.`, `SharingMD removes what it installed in ${name}: the memory server, instructions, skills and MCP servers. Your library doesn’t change.`),
            confirm: tr('Desconectar', 'Disconnect'),
          }))
        )
          return
        return change('apply', { key, disconnect: true }, tr(`${name} desconectado.`, `${name} disconnected.`))
      }
      case 'memoryImport':
        return memoryImport()
      case 'import':
        return importSelected()
      case 'quit':
        if (!(await ask({ title: tr('Encerrar o SharingMD neste dispositivo?', 'Quit SharingMD on this device?'), text: tr('O painel fecha. Os agentes continuam com acesso às memórias.', 'The dashboard closes. Your agents keep their access to memories.'), confirm: tr('Encerrar', 'Quit') })))
          return
        await api('quit')
        sessionStorage.removeItem('session')
        ui.data = null
        document.body.className = 'locked'
        $('main').innerHTML = `<div class="panel empty"><img width="54" src="/icon.svg" alt=""><h1>${tr('SharingMD encerrado', 'SharingMD has closed')}</h1><p>${tr('Você já pode fechar esta aba.', 'You can close this tab now.')}</p></div>`
        return
      default:
        return servers.handle(action, key, id)
    }
  }
  return {
    pages: { home, agents: agentsPage, sync: sync.page, usage: usage.page },
    subtitle,
    buttons: (key) => {
      if (key === 'mcps') return button('catalog', tr('Conectores oficiais', 'Official connectors'), 'plug-zap')
      if (key === 'skills' || key === 'import') return button('install', tr('Catálogo e GitHub', 'Catalog & GitHub'), 'layout-grid')
      return ''
    },
    marks,
    device,
    commands,
    importRow,
    importControls,
    filterImports,
    serverRow: servers.serverRow,
    installed: servers.installed,
    mounted,
    handle,
  }
}
