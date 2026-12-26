import { serverMark, skillMark } from './providers.js'
import { tr, locale } from './language.js'
import { columns, legend, table } from './charts.js'
// Loaded only in the local app. Keep view preferences across agent reviews and reapplies.
const filters = { days: 7, agent: 'all', server: '' }
let paused = false
const number = (value) => value.toLocaleString(locale)
const ms = (value) => number(value) + ' ms'
const percent = (value) => value.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 })
const total = (values) => values.reduce((sum, value) => sum + value, 0)
const builtins = ['search_memories', 'search_skills', 'read_skill', 'read_memory', 'save_memory']
const split = (text) =>
  text
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)

// Calls need a week of history before "nobody used this" means something.
export function historyDays({ daily, partial }) {
  const first = daily.find((day) => day.calls)
  const days = first && !partial ? Math.floor((Date.now() - first.at) / 86400000) : 0
  return days >= 7 ? days : 0
}

// What one agent may use: the way it connects, the items it receives and the tools it can call.
export async function configureAgent(key, ui) {
  const { api, change, dialog, modal, failure, esc, icon, button, tokens, plural, agentName, logo } = ui
  const { data } = ui
  const [listed, sizes, activity] = await Promise.all([
    api('tools', { key }),
    api('toolSizes', { key }),
    api('activity', { days: 30, agent: key }),
  ])
  if (modal.open) return
  const days = historyDays(activity)
  const called = new Map(activity.tools.map(({ server, tool, calls }) => [server + '/' + tool, calls]))
  const previous = data.access[key]
  const { gateway, disabledSkills, disabledServers, denied, cacheSeconds } = previous
  const mode = (value, title, caption) =>
    `<label class="gw-choice"><input type="radio" name="mode" value="${value}" ${gateway === (value === 'gateway') ? 'checked' : ''}><span>${title}<small>${caption}</small></span></label>`
  const check = (name, value, disabled, note = '', mark = '') =>
    `<label class="gw-choice"><input type="checkbox" name="${name}" value="${esc(value)}" ${disabled.includes(value) ? '' : 'checked'}>${mark}<span>${esc(value)}</span>${note}</label>`
  const group = (title, items, name, disabled, empty) =>
    `<details class="gw-group"><summary>${icon('chevron-right', 15)}<strong>${title}</strong><span></span></summary>
      ${items.length ? `<div class="gw-bulk"><input type="search" aria-label="${tr('Filtrar', 'Filter')} ${title}" placeholder="${tr('Filtrar', 'Filter')} ${title.toLowerCase()}"><button type="button"></button></div>` : ''}
      ${items.map((item) => check(name, item.id, disabled, '', name === 'skill' ? skillMark(item.id) : serverMark(item))).join('') || '<small>' + empty + '</small>'}</details>`
  const native = data.agents.find((a) => a.id === key).review?.external || []
  const hint = (server, tool) => {
    const size = sizes[server]?.[tool]
    const calls = called.get(server + '/' + tool)
    return `<span class="gw-hint">${days && size && !calls ? `<em>${tr(`Sem uso em ${days} dias`, `Unused in ${days} days`)}</em>` : ''}${size ? tokens(size) : ''}</span>`
  }
  const permissions = ['sharingmd', ...data.mcps.map((item) => item.id)]
    .map((server) => {
      const blocked = denied[server] || []
      const known = server === 'sharingmd' ? builtins : [...(listed[server] ?? []), ...activity.tools.filter((t) => t.server === server).map((t) => t.tool)]
      const names = [...new Set([...known, ...blocked])]
      const notes = [
        native.includes(server) && tr(`O ${agentName(key)} também tem uma conexão direta com este servidor, e ela segue outras permissões.`, `${agentName(key)} also has a direct connection to this server, and it follows its own permissions.`),
        listed[server] === null && tr('Não respondeu na última vez que o agente conectou.', 'It didn’t answer the last time the agent connected.'),
        !names.length && tr('As ferramentas aparecem aqui depois que o agente conectar uma vez.', 'Its tools show up here once the agent has connected.'),
      ].filter(Boolean)
      return `<details class="gw-group" data-server="${esc(server)}"><summary>${icon('chevron-right', 15)}<strong>${server === 'sharingmd' ? 'SharingMD' : esc(server)}</strong><span></span></summary>
        ${notes.map((note) => `<small>${note}</small>`).join('')}
        ${names.map((tool) => check('tool', tool, blocked, hint(server, tool))).join('')}
        ${server === 'sharingmd' ? '' : `<label class="gw-extra">${tr('Bloquear outras pelo nome', 'Block others by name')}<input type="text" autocomplete="off" spellcheck="false" placeholder="${tr('Ex. delete_file, update_item', 'e.g. delete_file, update_item')}"></label>`}
      </details>`
    })
    .join('')
  const idle = [...new Set(Object.entries(sizes).flatMap(([server, list]) => Object.keys(list ?? {}).map((tool) => server + '/' + tool)))].filter(
    (name) => !called.has(name) && !denied[name.split('/')[0]]?.includes(name.split('/')[1]),
  )
  dialog(
    tr('Configurar ', 'Configure ') + agentName(key),
    `<form id="editForm" class="gw-form">
    <div class="gw-modes" role="radiogroup" aria-label="${tr('Modo de conexão', 'Connection mode')}">
      ${mode('gateway', tr('Gateway local', 'Local gateway'), tr('Uma conexão para todos os MCPs. As skills ficam na biblioteca e são lidas sob demanda.', 'One connection for all MCP servers. Skills stay in the library and load on demand.'))}
      ${mode('direct', tr('Direto', 'Direct'), tr('Instale cópias das skills e configure cada servidor no agente.', 'Install skill copies and configure each server in the agent.'))}
    </div>
    <small id="gw-revoke" class="aside warn" hidden>${icon('triangle-alert', 15)}${tr('Ao salvar o modo direto, o gateway para de atender este agente até você aplicar a nova conexão.', 'Saving direct mode stops the gateway for this agent until you apply the new connection.')}</small>
    <section><h3>${tr('Itens da biblioteca', 'Library items')}</h3><small>${tr('Escolha quais itens da biblioteca este agente pode usar. O que foi configurado fora do SharingMD não muda.', 'Choose which library items this agent can use. Items set up outside SharingMD don’t change.')}</small>
      ${group('Skills', data.skills, 'skill', disabledSkills, tr('Nenhuma skill na biblioteca.', 'No skills in your library.'))}
      ${group(tr('Servidores MCP', 'MCP servers'), data.mcps, 'server', disabledServers, tr('Nenhum servidor na biblioteca.', 'No servers in your library.'))}
    </section>
    <section id="gw-rules"><h3>${tr('Ferramentas', 'Tools')}</h3>
      <small>${tr('Desmarque para bloquear. Nas próximas sessões, uma ferramenta bloqueada também sai do contexto do agente. Ferramentas novas ficam permitidas.', 'Uncheck to block. In new sessions, a blocked tool also leaves the agent’s context. New tools are allowed.')}</small>
      ${days && idle.length ? `<div class="tip-box">${icon('lightbulb', 17)}<p><strong>${plural(idle.length, tr('ferramenta', 'tool'), tr('ferramentas', 'tools'))}</strong> ${tr(`sem uso em ${days} dias de chamadas pelo gateway.`, `unused in ${days} days of gateway calls.`)}</p><button type="button" class="secondary" id="gw-idle">${tr('Desmarcar', 'Uncheck them')}</button></div>` : ''}
      ${permissions}
      <label class="gw-cache">${tr('Reaproveitar respostas de leitura', 'Reuse read-only responses')}<select name="ttl">${[
        [0, tr('Não', 'Off')],
        [60, tr('Por 1 minuto', 'For 1 minute')],
        [300, tr('Por 5 minutos', 'For 5 minutes')],
      ]
        .map(([value, label]) => `<option value="${value}" ${value === cacheSeconds ? 'selected' : ''}>${label}</option>`)
        .join('')}</select></label>
      <small>${tr('Vale para ferramentas marcadas como somente leitura, em servidores sem login. Os dados podem estar desatualizados até o fim do prazo.', 'Applies to tools marked as read-only, on servers without a login. Data may be out of date until the time runs out.')}</small>
    </section>
    <small>${tr('Bloquear ferramentas e desativar servidores vale assim que você salva. As outras mudanças pedem sua aprovação e o reinício do agente.', 'Blocking tools and turning off servers apply when you save. Other changes need your approval and an agent restart.')}</small>
    <div class="form-actions"><span id="gw-size" role="status"></span>${button('close', tr('Cancelar', 'Cancel'))}<button class="primary">${tr('Salvar e revisar', 'Save and review')}</button></div>
  </form>`,
    { label: `${logo(key)}${tr('Configurar ', 'Configure ')}${agentName(key)}` },
  )
  const form = modal.querySelector('form')
  const groups = [...form.querySelectorAll('.gw-group')]
  const unchecked = (section) => [...section.querySelectorAll('[type=checkbox]:not(:checked)')].map((input) => input.value)
  const chosen = (name) => [...form.querySelectorAll(`[name=${name}]:checked`)].map((input) => input.value)
  const visible = (section) => [...section.querySelectorAll('.gw-choice:not([hidden]) [type=checkbox]')]
  for (const section of groups.filter((group) => group.querySelector('.gw-bulk'))) {
    const search = section.querySelector('[type=search]')
    search.oninput = () => {
      const terms = ui.normalize(search.value).split(/\s+/)
      for (const row of section.querySelectorAll('.gw-choice')) {
        const id = row.querySelector('input').value
        row.hidden = !terms.every((term) => ui.normalize(id).includes(term))
      }
    }
    section.querySelector('button').onclick = () => {
      const boxes = visible(section)
      const on = boxes.some((box) => !box.checked)
      for (const box of boxes) box.checked = on
      update()
    }
  }
  const update = () => {
    const direct = form.elements.mode.value !== 'gateway'
    form.querySelector('#gw-rules').hidden = direct
    form.querySelector('#gw-revoke').hidden = !gateway || !direct
    const enabled = chosen('server')
    let context = 0
    for (const input of form.querySelectorAll('[type=text]')) input.disabled = direct
    for (const section of groups) {
      const { server } = section.dataset
      const boxes = section.querySelectorAll('[type=checkbox]')
      if (!server) {
        const action = section.querySelector('.gw-bulk button')
        if (action) {
          const shown = visible(section)
          action.disabled = !shown.length
          action.textContent = (shown.some((box) => !box.checked)
            ? tr('Selecionar', 'Select') : tr('Desmarcar', 'Deselect')) + ' (' + shown.length + ')'
        }
        section.querySelector('summary span').textContent = tr(`${boxes.length - unchecked(section).length} de ${boxes.length}`, `${boxes.length - unchecked(section).length} of ${boxes.length}`)
        continue
      }
      section.hidden = server !== 'sharingmd' && !enabled.includes(server)
      const off = new Set([...unchecked(section), ...split(section.querySelector('[type=text]')?.value ?? '')])
      const size = total(Object.entries(sizes[server] ?? {}).filter(([tool]) => !off.has(tool)).map(([, value]) => value))
      if (!section.hidden) context += size
      section.querySelector('summary span').textContent = [off.size && plural(off.size, tr('bloqueada', 'blocked'), tr('bloqueadas', 'blocked')), size && tokens(size) + ' tokens'].filter(Boolean).join(' · ')
    }
    form.querySelector('#gw-size').textContent = !direct && context ? tr(`Ferramentas dos servidores: ${tokens(context)} tokens por sessão`, `Server tools: ${tokens(context)} tokens per session`) : ''
  }
  form.oninput = ({ target }) => {
    if (target.type === 'text') target.setCustomValidity('')
    update()
  }
  const uncheck = form.querySelector('#gw-idle')
  if (uncheck)
    uncheck.onclick = () => {
      for (const section of groups)
        for (const input of section.querySelectorAll('[name=tool]')) if (idle.includes(section.dataset.server + '/' + input.value)) input.checked = false
      uncheck.closest('.tip-box').remove()
      update()
    }
  update()
  form.querySelector(':checked').focus()
  form.onsubmit = async (event) => {
    event.preventDefault()
    const settings = structuredClone(previous)
    settings.gateway = form.elements.mode.value === 'gateway'
    if (settings.gateway) settings.cacheSeconds = Number(form.elements.ttl.value)
    for (const section of groups) {
      const { server } = section.dataset
      if (!server) {
        // Keep exclusions for library items temporarily missing on this device.
        const skills = section.querySelector('[name=skill]')
        if (!section.querySelector('input')) continue
        const field = skills ? 'disabledSkills' : 'disabledServers'
        const items = skills ? data.skills : data.mcps
        settings[field] = [...previous[field].filter((id) => !items.some((item) => item.id === id)), ...unchecked(section)]
      } else if (settings.gateway) {
        const field = section.querySelector('[type=text]')
        const extra = split(field?.value || '')
        if (extra.some((name) => !/^[A-Za-z0-9_.-]{1,128}$/.test(name))) {
          section.open = true
          field.setCustomValidity(tr('Use até 128 letras sem acentos, números, pontos, hífens ou sublinhados por nome.', 'Use up to 128 unaccented letters, numbers, periods, hyphens, or underscores per name.'))
          field.reportValidity()
          return
        }
        const blocked = [...new Set([...unchecked(section), ...extra])]
        if (blocked.length) settings.denied[server] = blocked
        else delete settings.denied[server]
      }
    }
    try {
      if (!(await change('access', { key, settings, previous }))) return
      const agent = ui.data.agents.find((entry) => entry.id === key)
      if (agent.error || agent.changes?.length) ui.review(key)
      else ui.toast(tr('Preferências salvas. Os bloqueios já valem.', 'Preferences saved. Blocks are already active.'))
    } catch (error) {
      failure(error)
    }
  }
}

export function mountGateway(root, ui) {
  const { api, change, ask, patch, measure, failure, esc, icon, logo, badge, button, agentName, plural, emptyMark } = ui
  const get = (selector) => root.querySelector(selector)
  const option = (value, label, active) => `<option value="${esc(value)}" ${value === active ? 'selected' : ''}>${esc(label)}</option>`
  const serverOptions = (servers) =>
    option('', tr('Todos os servidores', 'All servers'), filters.server) +
    [...new Set([...servers, filters.server])]
      .filter(Boolean)
      .map((name) => option(name, name, filters.server))
      .join('')

  function profiles() {
    const { data } = ui
    return data.agents
      .map((agent) => {
        const { id, name, changes, connected, error } = agent
        const policy = data.access[id]
        const count = (items, disabled) => items.filter((item) => !disabled.includes(item.id)).length
        const active = connected ? !!agent.review?.activeGateway : false
        const switching = connected && !error && agent.review.activeGateway !== policy.gateway
        const mode = policy.gateway ? tr('Gateway local', 'Local gateway') : tr('Modo direto', 'Direct mode')
        const servers = agent.review?.servers.length ?? count(data.mcps, policy.disabledServers)
        const blocked = Object.values(policy.denied).flat().length
        const facts = [
          plural(servers, tr('servidor', 'server'), tr('servidores', 'servers')),
          plural(count(data.skills, policy.disabledSkills), 'skill', 'skills'),
          policy.gateway && blocked && plural(blocked, tr('ferramenta bloqueada', 'blocked tool'), tr('ferramentas bloqueadas', 'blocked tools')),
        ].filter(Boolean)
        return `<section class="panel gw-profile" data-key="${id}">
        <div class="agent-head">${logo(id)}<div><h2>${esc(name)}</h2><small>${switching ? tr(`${mode}, ainda não aplicado`, `${mode}, not applied yet`) : mode}</small></div>${badge(agent)}</div>
        <div class="gw-route ${active ? 'live' : ''}" aria-hidden="true"><span class="stop">${icon('bot', 18)}</span><i></i><span class="stop ${policy.gateway ? 'gate' : 'gone'}">${icon(policy.gateway ? 'waypoints' : 'arrow-right', 18)}</span><i></i><span class="stop">${icon('server', 18)}</span></div>
        <small>${facts.join(' · ')}</small>
        <div class="actions">${button('configure:' + id, tr('Configurar', 'Configure'), 'sliders-horizontal')}
        ${error || !connected || changes?.length ? button('agent:' + id, error ? tr('Ver detalhes', 'View details') : !connected ? tr('Conectar', 'Connect') : tr('Revisar mudanças', 'Review changes'), null, 'primary') : ''}</div>
      </section>`
      })
      .join('')
  }
  root.className = 'gateway'
  root.setAttribute('aria-live', 'off')
  root.innerHTML = `<div class="pair" id="gw-profiles">${profiles()}</div>
    <section class="panel">
      <div class="panel-head"><h2>${tr('Atividade MCP', 'MCP activity')}</h2>
      <button type="button" id="gw-live" class="open-link"></button></div>
      <div class="gw-filters">
        <select aria-label="${tr('Período', 'Period')}" id="gw-days">${[7, 30].map((d) => option(d, tr(`Últimos ${d} dias`, `Last ${d} days`), filters.days)).join('')}</select>
        <select aria-label="${tr('Agente', 'Agent')}" id="gw-agent">${option('all', tr('Todos os agentes', 'All agents'), filters.agent)}${ui.data.agents.map((a) => option(a.id, a.name, filters.agent)).join('')}</select>
        <select aria-label="${tr('Servidor MCP', 'MCP server')}" id="gw-server">${serverOptions([])}</select>
      </div>
      <p role="status" id="gw-status" class="loading">${tr('Carregando atividade…', 'Loading activity…')}</p>
      <div id="gw-chart"></div>
    </section>
    <section class="panel" id="gw-log" hidden>
      <div class="panel-head"><h2>${tr('Últimas chamadas', 'Latest calls')}</h2></div>
      <div class="gw-filters">
        <input type="search" aria-label="${tr('Buscar ferramenta', 'Search tools')}" placeholder="${tr('Buscar ferramenta…', 'Search tools…')}" id="gw-search">
        <select aria-label="${tr('Resultado', 'Outcome')}" id="gw-result"><option value="">${tr('Todos os resultados', 'All outcomes')}</option><option value="errors">${tr('Com erro', 'Failed')}</option><option value="cache">${tr('Do cache', 'From cache')}</option></select>
        <select aria-label="${tr('Ordenar chamadas', 'Sort calls')}" id="gw-order"><option value="time">${tr('Mais recentes', 'Most recent')}</option><option value="latency">${tr('Mais lentas', 'Slowest')}</option></select>
      </div><div id="gw-recent"></div><div id="gw-more"></div>
    </section>
    <div class="gw-foot"><small>${tr('O histórico fica neste dispositivo e guarda só os metadados das chamadas, sem argumentos nem respostas.', 'History stays on this device and keeps call metadata only, without arguments or responses.')}</small>
      <button type="button" class="open-link" id="gw-clear">${icon('trash-2', 15)}${tr('Limpar histórico', 'Clear history')}</button></div>`
  let report,
    timer,
    limit = 8,
    request = 0

  get('#gw-clear').onclick = async () => {
    const confirmed = await ask({
      title: tr('Limpar o histórico do gateway?', 'Clear the gateway history?'),
      text: tr('Todas as chamadas registradas neste dispositivo são apagadas, inclusive as que estão fora dos filtros. As sessões dos agentes não mudam.', 'This deletes every call logged on this device, including those outside the filters. Agent sessions don’t change.'),
      confirm: tr('Limpar histórico', 'Clear history'),
    })
    if (!confirmed) return
    await change('clearActivity', {}, tr('Histórico do gateway apagado.', 'Gateway history cleared.')).catch(failure)
    load()
  }

  function chart({ totals, daily, tools, timeZone }) {
    const { calls, errors, averageMs, p95Ms, cached } = totals
    if (!calls)
      return `<div class="empty">${emptyMark('activity')}<div><h2>${tr('Nenhuma chamada no período', 'No calls in this period')}</h2>
      <p>${
        filters.agent !== 'all' || filters.server
          ? tr('Experimente outro agente, servidor ou período.', 'Try another agent, server or period.')
          : tr('Com o gateway conectado, peça a um agente para buscar uma memória no SharingMD.', 'With the gateway connected, ask an agent to find a memory in SharingMD.')
      }</p></div></div>`
    const days = daily.map((day) => ({ ...day, ok: day.calls - day.errors }))
    const series = [
      { key: 'ok', name: tr('Com sucesso', 'Succeeded'), tone: 'ink' },
      { key: 'errors', name: tr('Com erro', 'Failed'), tone: 'bad' },
    ]
    const stat = (title, value, note) => `<div><small>${title}</small><b>${value}</b><small>${note}</small></div>`
    const largest = tools[0]?.calls ?? 1
    return `<div class="gw-stats">
      ${stat(tr('Chamadas', 'Calls'), number(calls), plural(tools.length, tr('ferramenta', 'tool'), tr('ferramentas', 'tools')))}
      ${stat(tr('Com erro', 'Failed'), percent(errors / calls), plural(errors, tr('chamada', 'call'), tr('chamadas', 'calls')))}
      ${stat(tr('Tempo médio', 'Average time'), ms(averageMs), tr(`95% em até ${ms(p95Ms)}`, `95% within ${ms(p95Ms)}`))}
      ${stat(tr('Do cache', 'From cache'), percent(cached / calls), plural(cached, tr('chamada', 'call'), tr('chamadas', 'calls')))}
    </div>
    <div class="gw-breakdown">
      <div><div class="gw-scale"><h3>${tr('Chamadas por dia', 'Calls by day')}</h3>${legend(series)}</div>
      ${columns({ days, series, format: number, timeZone, label: tr('Chamadas por dia', 'Calls by day') })}${table({ days, series, format: number, timeZone })}</div>
      <div><h3>${tr('Mais chamadas', 'Most called')}</h3><ul class="weights">
      ${tools
        .slice(0, 5)
        .map(
          (t) =>
            `<li><span><strong>${esc(t.tool)}</strong><small>${esc(t.server)} · ${ms(t.averageMs)}${t.errors ? ' · ' + plural(t.errors, tr('erro', 'error'), tr('erros', 'errors')) : ''}</small></span><i class="meter ink" data-size="${t.calls / largest}"></i><b>${number(t.calls)}</b></li>`,
        )
        .join('')}</ul></div>
    </div>`
  }

  function showRecent() {
    if (!report) return
    const search = get('#gw-search').value.trim().toLowerCase()
    const result = get('#gw-result').value
    const recent = report.recent.filter(
      (e) => (e.tool + ' ' + e.server).toLowerCase().includes(search) && (!result || (result === 'errors' ? !e.ok : e.cached)),
    )
    if (get('#gw-order').value === 'latency') recent.sort((a, b) => b.durationMs - a.durationMs)
    const time = new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: report.timeZone })
    patch(
      get('#gw-recent'),
      recent
        .slice(0, limit)
        .map(
          (e) => `<div class="row" data-key="${e.at}/${esc(e.server)}/${esc(e.tool)}">
      ${logo(e.agent)}<div class="details"><strong>${esc(e.tool)}</strong><small>${esc(e.server)} · ${agentName(e.agent)} · ${time.format(e.at)}</small></div>
      ${e.ok && !e.cached ? '' : `<span class="badge ${e.ok ? '' : 'bad'}">${e.ok ? tr('Do cache', 'From cache') : tr('Erro', 'Error')}</span>`}<span class="gw-time">${ms(e.durationMs)}</span>
    </div>`,
        )
        .join('') || `<p class="nothing">${tr('Nenhuma chamada recente com esses filtros.', 'No recent calls match these filters.')}</p>`,
    )
    patch(get('#gw-more'), recent.length > limit ? `<button type="button" class="open-link more-button">${tr(`Mostrar mais ${Math.min(recent.length - limit, 20)}`, `Show ${Math.min(recent.length - limit, 20)} more`)}</button>` : '')
  }
  get('#gw-more').onclick = (event) => {
    if (!event.target.closest('button')) return
    limit += 20
    showRecent()
  }
  for (const field of root.querySelectorAll('#gw-log :is(input, select)')) field.oninput = showRecent

  const live = get('#gw-live')
  const status = get('#gw-status')
  function showLive() {
    live.innerHTML = paused ? icon('play', 14) + tr('Retomar', 'Resume') : `<i class="pulse"></i>${tr('Ao vivo', 'Live')}`
    live.setAttribute('aria-label', paused ? tr('Retomar atualização ao vivo', 'Resume live updates') : tr('Pausar atualização ao vivo', 'Pause live updates'))
    live.title = live.getAttribute('aria-label')
    live.classList.toggle('gw-on', !paused)
  }
  const say = (text, loading = false) => {
    status.textContent = text
    status.classList.toggle('loading', loading)
  }
  function stop() {
    request++
    clearTimeout(timer)
  }
  // Serialize polls. Filters, visibility and route changes invalidate late responses.
  async function load() {
    stop()
    if (document.hidden || !root.isConnected) return
    const id = request
    try {
      const next = await api('activity', { ...filters })
      if (id !== request || !root.isConnected) return
      say(next.partial ? tr('Relatório parcial. Alguns registros não puderam ser lidos.', 'Partial report. Some records couldn’t be read.') : '')
      if (JSON.stringify(next) === JSON.stringify(report)) return
      if (JSON.stringify(next.servers) !== JSON.stringify(report?.servers)) get('#gw-server').innerHTML = serverOptions(next.servers)
      report = next
      const area = get('#gw-chart')
      patch(area, chart(next))
      area.classList.remove('stale')
      measure(area)
      get('#gw-log').hidden = !next.recent.length
      showRecent()
    } catch (error) {
      if (id !== request) return
      say(tr('Não foi possível atualizar. ', 'Couldn’t refresh. ') + error.message)
    } finally {
      if (id === request && !paused && root.isConnected) timer = setTimeout(load, 5000)
    }
  }
  live.onclick = () => {
    paused = !paused
    showLive()
    if (paused && report) stop()
    else if (!paused) load()
  }
  for (const field of root.querySelectorAll('#gw-days, #gw-agent, #gw-server')) {
    field.onchange = () => {
      const key = field.id.slice(3)
      filters[key] = key === 'days' ? Number(field.value) : field.value
      if (key !== 'server') get('#gw-server').value = filters.server = ''
      get('#gw-chart').classList.add('stale')
      load()
    }
  }
  function visibility() {
    if (document.hidden) stop()
    else if (!paused || !report) load()
  }
  document.addEventListener('visibilitychange', visibility)
  showLive()
  load()
  const dispose = () => {
    stop()
    document.removeEventListener('visibilitychange', visibility)
  }
  dispose.update = () => patch(get('#gw-profiles'), profiles())
  return dispose
}
