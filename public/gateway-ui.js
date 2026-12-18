import { tr, locale } from './language.js'
// Loaded only in the local app. Keep view preferences across agent reviews and reapplies.
const filters = { days: 7, agent: 'all', server: '' }
let paused = false
const number = (value) => value.toLocaleString(locale)
const ms = (value) => number(value) + ' ms'
const builtins = ['search_memories', 'search_skills', 'read_memory', 'save_memory']
const quantity = (n, singular, plural = singular + 's') => number(n) + ' ' + (n === 1 ? singular : plural)
const names = (text) =>
  text
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)

export function mountGateway(root, ui) {
  const {
    data,
    api,
    change,
    dialog,
    modal,
    failure,
    esc,
    icon,
    logo,
    badge,
    button,
    draw,
    agentName,
    review,
  } = ui
  const get = (selector) => root.querySelector(selector)
  const count = (items, disabled) => items.filter((item) => !disabled.includes(item.id)).length
  const profiles = data.agents
    .map((agent) => {
      const { id, name, changes, connected, error } = agent
      const policy = data.access[id]
      const pending = connected && changes?.length
      const mode = policy.gateway ? tr('Gateway local', 'Local gateway') : tr('Modo direto', 'Direct mode')
      const switching = pending && agent.review && agent.review.activeGateway !== policy.gateway
      const skills = count(data.skills, policy.disabledSkills)
      const servers = agent.review?.servers.length ?? count(data.mcps, policy.disabledServers)
      const blocked = Object.values(policy.denied).flat().length
      return `<section class="panel gw-profile">
      <div>${logo(id)}<div><h2>${esc(name)}</h2><small>${switching ? tr('Aplicar ', 'Apply ') + mode.toLowerCase() : mode}</small></div>${badge(agent)}</div>
      <div class="gw-route" aria-hidden="true">${icon('bot', 20)}<span></span>${policy.gateway ? icon('waypoints', 22) : icon('arrow-right', 18)}<span></span>${icon('server', 19)}</div>
      <small>${quantity(skills, 'skill')} · ${quantity(servers, tr('MCP adicional', 'additional MCP server'), tr('MCPs adicionais', 'additional MCP servers'))}${policy.gateway ? ' · ' + quantity(blocked, tr('bloqueio', 'block')) : ''}</small>
      <div><button class="${policy.gateway ? 'secondary' : 'primary'}" data-config="${id}" aria-label="${tr('Configurar', 'Configure')} ${esc(name)}">${icon('sliders-horizontal', 16)}${tr("Configurar", "Set up")}</button>
      ${button('agent:' + id, error ? tr('Revisar', 'Review') : !connected ? tr('Conectar', 'Connect') : pending ? tr('Revisar mudanças', 'Review changes') : tr('Ver conexão', 'View connection'), 'chevron-right', 'open-link')}</div>
    </section>`
    })
    .join('')
  const option = (value, label, active) =>
    `<option value="${esc(value)}" ${value === active ? 'selected' : ''}>${esc(label)}</option>`
  const serverOptions = (servers) =>
    option('', tr('Todos os servidores', 'All servers'), filters.server) +
    [...new Set([...servers, filters.server])]
      .filter(Boolean)
      .map((s) => option(s, s, filters.server))
      .join('')
  root.className = 'gateway'
  root.setAttribute('aria-live', 'off')
  root.innerHTML = `<div class="pair">${profiles}</div>
    <div class="gw-help">${icon('info', 16)}<p>${tr("Em Configurar, escolha", "Under Set up, choose")} <strong>${tr("Gateway local", "Local gateway")}</strong> ${tr("e salve. Revise e aplique as mudanças antes de reiniciar o agente. MCPs nativos continuam fora do Gateway.", "and save. Review and apply changes before restarting the agent. Native MCP servers stay outside the gateway.")}</p></div>
    <section class="panel">
      <div class="panel-head"><h2>${icon('activity')} ${tr("Atividade MCP", "MCP activity")}</h2>
      <button id="gw-live" class="open-link"></button></div>
      <div class="gw-filters">
        <select aria-label="${tr("Período", "Period")}" id="gw-days">${[7, 30].map((d) => option(d, tr('Últimos ', 'Last ') + d + tr(' dias', ' days'), filters.days)).join('')}</select>
        <select aria-label="${tr("Agente", "Agent")}" id="gw-agent">${option('all', tr('Todos os agentes', 'All agents'), filters.agent)}${data.agents.map((a) => option(a.id, a.name, filters.agent)).join('')}</select>
        <select aria-label="${tr("Servidor MCP", "MCP server")}" id="gw-server">${serverOptions([])}</select>
      </div>
      <p role="status" id="gw-status">${tr("Carregando atividade…", "Loading activity…")}</p>
      <div id="gw-chart"></div>
    </section>
    <section class="panel" id="gw-log" hidden>
      <div class="panel-head"><h2>${tr("Últimas chamadas", "Latest calls")}</h2><small>${tr("Até 50 registros", "Up to 50 records")}</small></div>
      <div class="gw-filters">
        <input type="search" aria-label="${tr("Buscar ferramenta", "Search tools")}" placeholder="${tr("Buscar ferramenta…", "Search tools…")}" id="gw-search">
        <select aria-label="${tr("Resultado", "Outcome")}" id="gw-result"><option value="">${tr("Todos os resultados", "All outcomes")}</option><option value="errors">${tr("Erros", "Errors")}</option><option value="cache">Cache</option><option value="ok">${tr("Sucesso", "Success")}</option></select>
        <select aria-label="${tr("Ordenar chamadas", "Sort calls")}" id="gw-order"><option value="time">${tr("Mais recentes", "Most recent")}</option><option value="latency">${tr("Maior latência", "Highest latency")}</option></select>
      </div><div id="gw-recent"></div>
    </section>
    <div class="gw-foot"><small>${tr("O histórico local guarda metadados das chamadas, sem argumentos nem respostas. Para analisar sessões e skills, abra", "Local history stores call metadata without arguments or responses. To analyze sessions and skills, open")} <a href="#usage" class="inline">${tr("Uso", "Usage")}</a>.</small>
      <button class="open-link" id="gw-clear">${icon('trash-2', 15)}${tr("Limpar histórico", "Clear history")}</button></div>`
  let report,
    timer,
    request = 0

  async function configure(key) {
    const discovered = await api('tools', { key })
    if (!root.isConnected || modal.open) return
    const previous = data.access[key]
    const { gateway, disabledSkills, disabledServers, denied, cacheSeconds } = previous
    const mode = (value, title, caption) =>
      `<label class="gw-choice"><input type="radio" name="mode" value="${value}" ${gateway === (value === 'gateway') ? 'checked' : ''}><span>${title}<small>${caption}</small></span></label>`
    const check = (name, value, disabled) =>
      `<label class="gw-choice"><input type="checkbox" name="${name}" value="${esc(value)}" ${disabled.includes(value) ? '' : 'checked'}>${esc(value)}</label>`
    const group = (title, items, name, disabled, empty) =>
      `<details class="gw-group"><summary>${title} <span></span></summary>
        ${items.map((item) => check(name, item.id, disabled)).join('') || '<small>' + empty + '</small>'}</details>`
    const native = data.agents.find((a) => a.id === key).review?.external || []
    const permissions = ['sharingmd', ...data.mcps.map((item) => item.id)]
      .map((server) => {
        const deniedTools = denied[server] || []
        const config = data.mcps.find((item) => item.id === server)?.config
        const hasLogin = config?.type === 'http' && !config.tokenEnv
        const known =
          server === 'sharingmd'
            ? builtins
            : [
                ...(discovered[server] ?? []),
                ...(report?.tools || []).filter((t) => t.server === server).map((t) => t.tool),
              ]
        return `<details class="gw-group" data-server="${esc(server)}"><summary>${esc(server)} <span></span></summary>
        ${native.includes(server) ? tr('<small>A conexão direta tem permissões próprias. A sincronização mescla conexões HTTP sem login após verificar o gateway e criar um backup.</small>', '<small>Direct connections have separate permissions. Sync merges HTTP connections without sign-in after checking the gateway and creating a backup.</small>') : ''}
        ${discovered[server] === null ? tr('<small>Falha na última descoberta. Confira as credenciais e reinicie o agente.</small>', '<small>Last discovery failed. Check credentials and restart the agent.</small>') : ''}
        ${hasLogin ? tr('<small>Se o servidor usa OAuth, aplique a conexão e execute <code>sharingmd oauth login ', '<small>If this server uses OAuth, apply the connection and run <code>sharingmd oauth login ') + esc(server) + tr('</code> no terminal.</small>', '</code> in your terminal.</small>') : ''}
        ${[...new Set([...known, ...deniedTools])].map((tool) => check('tool', tool, deniedTools)).join('')}
        ${server === 'sharingmd' ? '' : `<label>${tr("Bloquear por nome", "Block by name")}<input type="text" autocomplete="off" spellcheck="false" placeholder="${tr("Ex. delete_file, update_item", "e.g. delete_file, update_item")}"></label>`}
      </details>`
      })
      .join('')
    dialog(
      tr('Configurar ', 'Set up ') + agentName(key),
      `<form id="editForm" class="gw-form">
      <div class="gw-modes" role="radiogroup" aria-label="${tr("Modo de conexão", "Connection mode")}">
        ${mode('direct', tr('Direto', 'Direct'), tr('O agente chama os MCPs sem registro no Gateway.', 'The agent calls MCP servers without gateway logging.'))}
        ${mode('gateway', tr('Gateway local', 'Local gateway'), tr('Registre chamadas, bloqueie ferramentas e use cache.', 'Log calls, block tools, and cache responses.'))}
      </div>
      <div><h3>${tr("Biblioteca compartilhada", "Shared library")}</h3><small>${tr("Marque o que instalar neste agente. O agente mantém as skills e os MCPs que já eram dele.", "Select what to install for this agent. Existing skills and MCP servers are preserved.")}</small>
        ${group('Skills', data.skills, 'skill', disabledSkills, tr('Nenhuma skill na biblioteca.', 'No skills in your library.'))}
        ${group(tr('Servidores MCP', 'MCP servers'), data.mcps, 'server', disabledServers, tr('Apenas o SharingMD integrado.', 'Built-in SharingMD only.'))}
      </div>
      <div id="gw-rules"><h3>${tr("Permissões de ferramentas", "Tool permissions")}</h3>
        <small>${tr("Desmarque para bloquear. A lista inclui a última descoberta do agente, o uso filtrado e os bloqueios salvos. Para outras, digite os nomes originais separados por vírgula. As demais ficam permitidas.", "Uncheck to block. The list includes the latest discovery, filtered usage, and saved blocks. Enter other original names separated by commas. All other tools are allowed.")}</small>
        ${permissions}
        <label class="gw-cache">${tr("Cache de leituras", "Read cache")}<select name="ttl">${[
          [0, tr('Desativado', 'Off')],
          [60, tr('1 minuto', '1 minute')],
          [300, tr('5 minutos', '5 minutes')],
        ]
          .map(([value, label]) => option(value, label, cacheSeconds))
          .join('')}</select></label>
        <small>${tr("Reutiliza em memória respostas de MCPs adicionais que indicam somente leitura. Os dados podem ficar desatualizados até o fim do prazo.", "Temporarily reuse responses from additional MCP servers marked as read-only. Data may be stale until the cache expires.")}</small>
      </div>
      <small id="gw-revoke" hidden>${tr("Ao salvar o modo direto, o Gateway deixa de atender este agente até que você aplique a nova conexão.", "Saving direct mode stops gateway access for this agent until you apply the new connection.")}</small>
      <small>${tr("Bloqueios valem ao salvar no Gateway. Para trocar de modo ou instalar itens, revise a conexão, aplique e reinicie o agente.", "Blocks take effect when saved to the gateway. To change modes or install items, review the connection, apply it, and restart the agent.")}</small>
      <div class="form-actions">${button('close', tr('Cancelar', 'Cancel'))}<button class="primary">${tr("Salvar e revisar", "Save and review")}</button></div>
    </form>`,
    )
    const form = modal.querySelector('form')
    const groups = [...form.querySelectorAll('.gw-group')]
    const update = () => {
      const direct = form.elements.mode.value !== 'gateway'
      form.querySelector('#gw-rules').hidden = direct
      form.querySelector('#gw-revoke').hidden = !gateway || !direct
      for (const input of form.querySelectorAll('[type=text]')) input.disabled = direct
      for (const group of groups) {
        const tools = group.dataset.server
        const total = group.querySelectorAll('[type=checkbox]').length
        const enabled = group.querySelectorAll(':checked').length
        const extra = names(group.querySelector('[type=text]')?.value || '')
        group.querySelector('summary span').textContent = tools
          ? tr('Bloqueios · ', 'Blocked · ') + new Set([...unchecked(group), ...extra]).size
          : enabled + tr(' de ', ' of ') + total
      }
    }
    const unchecked = (section) =>
      [...section.querySelectorAll('[type=checkbox]:not(:checked)')].map((i) => i.value)
    form.oninput = ({ target }) => {
      if (target.type === 'text') target.setCustomValidity('')
      update()
    }
    update()
    form.querySelector(':checked').focus()
    form.onsubmit = async (event) => {
      event.preventDefault()
      const settings = structuredClone(previous)
      settings.gateway = form.elements.mode.value === 'gateway'
      if (settings.gateway) settings.cacheSeconds = Number(form.elements.ttl.value)
      for (const group of groups) {
        const server = group.dataset.server
        if (!server) {
          // Keep exclusions for library items temporarily missing on this device.
          const skills = group.querySelector('[name=skill]')
          if (!group.querySelector('input')) continue
          const field = skills ? 'disabledSkills' : 'disabledServers'
          const items = skills ? data.skills : data.mcps
          settings[field] = [
            ...previous[field].filter((id) => !items.some((item) => item.id === id)),
            ...unchecked(group),
          ]
        } else if (settings.gateway) {
          const field = group.querySelector('[type=text]')
          const extra = names(field?.value || '')
          if (extra.some((name) => !/^[A-Za-z0-9_.-]{1,128}$/.test(name))) {
            group.open = true
            field.setCustomValidity(
              tr('Use até 128 letras sem acentos, números, pontos, hífens ou sublinhados por nome.', 'Use up to 128 unaccented letters, numbers, periods, hyphens, or underscores per name.'),
            )
            field.reportValidity()
            return
          }
          const blocked = [...new Set([...unchecked(group), ...extra])]
          if (blocked.length) settings.denied[server] = blocked
          else delete settings.denied[server]
        }
      }
      if (form.querySelector('.primary').disabled) return
      form.querySelector('.primary').disabled = true
      try {
        await change('access', { key, settings, previous }, tr('Preferências salvas.', 'Preferences saved.'))
        review(key)
      } catch (error) {
        form.querySelector('.primary').disabled = false
        failure(error)
      }
    }
  }
  for (const trigger of root.querySelectorAll('[data-config]'))
    trigger.onclick = () => configure(trigger.dataset.config).catch(failure)
  get('#gw-clear').onclick = () => {
    dialog(
      tr('Limpar histórico do Gateway?', 'Clear gateway history?'),
      `<p>${tr("Isso apaga todas as chamadas registradas neste dispositivo, inclusive as que estão fora dos filtros. As sessões dos agentes serão preservadas.", "This deletes all calls logged on this device, including those outside the filters. Agent sessions will be preserved.")}</p>
      <div class="form-actions">${button('close', tr('Cancelar', 'Cancel'))}<button class="danger" id="gw-confirm">${tr("Apagar tudo", "Delete all")}</button></div>`,
    )
    modal.querySelector('#gw-confirm').onclick = () =>
      change('clearActivity', {}, tr('Histórico do Gateway apagado.', 'Gateway history cleared.')).catch(failure)
  }

  function chart({ totals, daily, tools, timeZone, agents }) {
    const { calls, errors, averageMs, p95Ms, cached } = totals
    if (!calls)
      return `<div class="gw-empty">${icon('activity', 26)}<h3>${tr("Nenhuma chamada no período", "No calls in this period")}</h3>
      <small>${
        filters.agent !== 'all' || filters.server
          ? tr('Experimente outro agente, servidor ou período.', 'Try another agent, server, or period.')
          : tr('Com o Gateway conectado, peça ao agente para buscar uma memória no SharingMD.', 'With the gateway connected, ask your agent to find a memory in SharingMD.')
      }</small></div>`
    const peak = Math.max(1, ...daily.map((d) => d.calls))
    const date = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', timeZone })
    const bars = daily
      .map(({ at, calls, errors }, i) => {
        const day = date.format(at)
        const description = `${day} · ${quantity(calls, tr('chamada', 'call'))} · ${quantity(errors, tr('erro', 'error'))}`
        const height = calls ? Math.max(2, (calls / peak) * 106) : 0
        const failed = errors ? Math.min(height, Math.max(2, (errors / peak) * 106)) : 0
        return `<div class="gw-day" tabindex="${i === daily.length - 1 ? 0 : -1}" role="img" aria-label="${description}">
        <svg aria-hidden="true" width="100%" height="110" viewBox="0 0 24 110" preserveAspectRatio="none">
          <rect y="${110 - height}" width="24" height="${height}" rx="2" fill="var(--green)"/>
          <rect y="${110 - height}" width="24" height="${failed}" rx="2" fill="var(--red)"/>
        </svg><small>${daily.length === 7 || i % 6 === 2 ? day : ''}</small>
        <span aria-hidden="true">${description}</span></div>`
      })
      .join('')
    const stat = (title, value, note) =>
      `<div><small>${title}</small><b>${value}</b><small>${note}</small></div>`
    return `<div class="gw-stats">
      ${stat(tr('Chamadas', 'Calls'), number(calls), agents.length === 1 ? agentName(agents[0].agent) : agents.length + tr(' agentes', ' agents'))}
      ${stat(tr('Erros', 'Errors'), number(errors), (errors / calls).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 }) + tr(' do total', ' of total'))}
      ${stat(tr('Latência média', 'Average latency'), ms(averageMs), 'P95 · ' + ms(p95Ms))}
      ${stat(tr('Via cache', 'Cached'), number(cached), (cached / calls).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 }) + tr(' do total', ' of total'))}
    </div>
    <div class="gw-breakdown">
      <div><div class="gw-scale"><h3>${tr("Chamadas por dia", "Calls per day")}</h3><small>${tr("Sucesso", "Success")}</small><small>${tr("Erro", "Error")}</small></div>
      <div class="gw-bars" role="group" aria-label="${tr("Use as setas para navegar pelos dias", "Use arrow keys to navigate days")}">${bars}</div><small>${tr("Pico diário de", "Daily peak of")} ${quantity(peak, tr('chamada', 'call'))} · ${esc(timeZone)}</small></div>
      <div><h3>${tr("Mais chamadas", "Most calls")}</h3>
      ${tools
        .slice(0, 3)
        .map(
          (t) =>
            `<div class="gw-tool"><div><strong>${esc(t.tool)}</strong><small>${esc(t.server)} · ${ms(t.averageMs)} · ${quantity(t.errors, tr('erro', 'error'))}</small></div><b>${number(t.calls)}</b></div>`,
        )
        .join('')}</div>
    </div>`
  }

  const chartArea = get('#gw-chart')
  chartArea.onkeydown = (event) => {
    const day = event.target.closest('.gw-day')
    if (!day || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const next = event.key === 'ArrowLeft' ? day.previousElementSibling : day.nextElementSibling
    if (next) {
      day.tabIndex = -1
      next.tabIndex = 0
      next.focus()
    }
  }

  function showRecent() {
    if (!report) return
    const search = get('#gw-search').value.trim().toLowerCase()
    const result = get('#gw-result').value
    const recent = report.recent.filter(
      (e) =>
        e.tool.toLowerCase().includes(search) &&
        (!result || (result === 'errors' ? !e.ok : result === 'cache' ? e.cached : e.ok)),
    )
    if (get('#gw-order').value === 'latency') recent.sort((a, b) => b.durationMs - a.durationMs)
    const time = new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: report.timeZone,
    })
    get('#gw-recent').innerHTML =
      recent
        .map(
          (e) => `<div class="row">
      ${logo(e.agent)}<div class="details"><strong>${esc(e.tool)}</strong><small>${agentName(e.agent)} · ${esc(e.server)} · ${time.format(e.at)}</small></div>
      <span class="gw-time">${ms(e.durationMs)}</span>
      <span class="badge ${e.ok ? 'good' : 'gw-error'}">${!e.ok ? tr('Erro', 'Error') : e.cached ? 'Cache' : tr('Sucesso', 'Success')}</span>
    </div>`,
        )
        .join('') || tr('<p class="gw-empty">Nenhuma chamada recente com esses filtros.</p>', '<p class="gw-empty">No recent calls match these filters.</p>')
  }
  for (const field of root.querySelectorAll('#gw-log :is(input, select)')) field.oninput = showRecent

  const live = get('#gw-live')
  const status = get('#gw-status')
  function showLive() {
    live.innerHTML = paused ? icon('play', 15) + tr(' Retomar', ' Resume') : icon('pause', 15) + tr(' Ao vivo', ' Live')
    live.setAttribute('aria-label', paused ? tr('Retomar atualização ao vivo', 'Resume live updates') : tr('Pausar atualização ao vivo', 'Pause live updates'))
    live.classList.toggle('gw-on', !paused)
    draw()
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
      status.textContent = next.partial ? tr('Relatório parcial. Alguns registros não puderam ser lidos.', 'Partial report. Some records couldn’t be read.') : ''
      if (JSON.stringify(next) === JSON.stringify(report)) return
      if (JSON.stringify(next.servers) !== JSON.stringify(report?.servers))
        get('#gw-server').innerHTML = serverOptions(next.servers)
      report = next
      const index = [...chartArea.querySelectorAll('.gw-day')].indexOf(document.activeElement)
      chartArea.innerHTML = chart(next)
      const days = chartArea.querySelectorAll('.gw-day')
      if (days[index]) {
        days[days.length - 1].tabIndex = -1
        days[index].tabIndex = 0
        days[index].focus({ preventScroll: true })
      }
      get('#gw-log').hidden = !next.recent.length
      showRecent()
      if (!next.totals.calls) draw()
    } catch (error) {
      if (id !== request) return
      status.textContent = tr('Falha ao atualizar. ', 'Refresh failed. ') + error.message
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
      report = null
      get('#gw-chart').replaceChildren()
      get('#gw-log').hidden = true
      status.textContent = tr('Carregando atividade…', 'Loading activity…')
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
  return () => {
    stop()
    document.removeEventListener('visibilitychange', visibility)
  }
}
