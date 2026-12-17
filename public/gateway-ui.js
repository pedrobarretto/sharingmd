// Loaded only in the local app. Keep view preferences across agent reviews and reapplies.
const filters = { days: 7, agent: 'all', server: '' }
let paused = false
const number = (value) => value.toLocaleString('pt-BR')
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
      const mode = policy.gateway ? 'Gateway local' : 'Modo direto'
      const switching = pending && agent.review && agent.review.activeGateway !== policy.gateway
      const skills = count(data.skills, policy.disabledSkills)
      const servers = agent.review?.servers.length ?? count(data.mcps, policy.disabledServers)
      const blocked = Object.values(policy.denied).flat().length
      return `<section class="panel gw-profile">
      <div>${logo(id)}<div><h2>${esc(name)}</h2><small>${switching ? 'Aplicar ' + mode.toLowerCase() : mode}</small></div>${badge(agent)}</div>
      <div class="gw-route" aria-hidden="true">${icon('bot', 20)}<span></span>${policy.gateway ? icon('waypoints', 22) : icon('arrow-right', 18)}<span></span>${icon('server', 19)}</div>
      <small>${quantity(skills, 'skill')} · ${quantity(servers, 'MCP adicional', 'MCPs adicionais')}${policy.gateway ? ' · ' + quantity(blocked, 'bloqueio') : ''}</small>
      <div><button class="${policy.gateway ? 'secondary' : 'primary'}" data-config="${id}" aria-label="Configurar ${esc(name)}">${icon('sliders-horizontal', 16)}Configurar</button>
      ${button('agent:' + id, error ? 'Revisar' : !connected ? 'Conectar' : pending ? 'Revisar mudanças' : 'Ver conexão', 'chevron-right', 'open-link')}</div>
    </section>`
    })
    .join('')
  const option = (value, label, active) =>
    `<option value="${esc(value)}" ${value === active ? 'selected' : ''}>${esc(label)}</option>`
  const serverOptions = (servers) =>
    option('', 'Todos os servidores', filters.server) +
    [...new Set([...servers, filters.server])]
      .filter(Boolean)
      .map((s) => option(s, s, filters.server))
      .join('')
  root.className = 'gateway'
  root.setAttribute('aria-live', 'off')
  root.innerHTML = `<div class="pair">${profiles}</div>
    <div class="gw-help">${icon('info', 16)}<p>Em Configurar, escolha <strong>Gateway local</strong> e salve. Revise e aplique as mudanças antes de reiniciar o agente. MCPs nativos continuam fora do Gateway.</p></div>
    <section class="panel">
      <div class="panel-head"><h2>${icon('activity')} Atividade MCP</h2>
      <button id="gw-live" class="open-link"></button></div>
      <div class="gw-filters">
        <select aria-label="Período" id="gw-days">${[7, 30].map((d) => option(d, 'Últimos ' + d + ' dias', filters.days)).join('')}</select>
        <select aria-label="Agente" id="gw-agent">${option('all', 'Todos os agentes', filters.agent)}${data.agents.map((a) => option(a.id, a.name, filters.agent)).join('')}</select>
        <select aria-label="Servidor MCP" id="gw-server">${serverOptions([])}</select>
      </div>
      <p role="status" id="gw-status">Carregando atividade…</p>
      <div id="gw-chart"></div>
    </section>
    <section class="panel" id="gw-log" hidden>
      <div class="panel-head"><h2>Últimas chamadas</h2><small>Até 50 registros</small></div>
      <div class="gw-filters">
        <input type="search" aria-label="Buscar ferramenta" placeholder="Buscar ferramenta…" id="gw-search">
        <select aria-label="Resultado" id="gw-result"><option value="">Todos os resultados</option><option value="errors">Erros</option><option value="cache">Cache</option><option value="ok">Sucesso</option></select>
        <select aria-label="Ordenar chamadas" id="gw-order"><option value="time">Mais recentes</option><option value="latency">Maior latência</option></select>
      </div><div id="gw-recent"></div>
    </section>
    <div class="gw-foot"><small>O histórico local guarda metadados das chamadas, sem argumentos nem respostas. Para analisar sessões e skills, abra <a href="#usage" class="inline">Uso</a>.</small>
      <button class="open-link" id="gw-clear">${icon('trash-2', 15)}Limpar histórico</button></div>`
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
        ${native.includes(server) ? '<small>A conexão direta tem permissões próprias. A sincronização mescla conexões HTTP sem login após verificar o gateway e criar um backup.</small>' : ''}
        ${discovered[server] === null ? '<small>Falha na última descoberta. Confira as credenciais e reinicie o agente.</small>' : ''}
        ${hasLogin ? '<small>Se o servidor usa OAuth, aplique a conexão e execute <code>sharingmd oauth login ' + esc(server) + '</code> no terminal.</small>' : ''}
        ${[...new Set([...known, ...deniedTools])].map((tool) => check('tool', tool, deniedTools)).join('')}
        ${server === 'sharingmd' ? '' : `<label>Bloquear por nome<input type="text" autocomplete="off" spellcheck="false" placeholder="Ex. delete_file, update_item"></label>`}
      </details>`
      })
      .join('')
    dialog(
      'Configurar ' + agentName(key),
      `<form id="editForm" class="gw-form">
      <div class="gw-modes" role="radiogroup" aria-label="Modo de conexão">
        ${mode('direct', 'Direto', 'O agente chama os MCPs sem registro no Gateway.')}
        ${mode('gateway', 'Gateway local', 'Registre chamadas, bloqueie ferramentas e use cache.')}
      </div>
      <div><h3>Biblioteca compartilhada</h3><small>Marque o que instalar neste agente. O agente mantém as skills e os MCPs que já eram dele.</small>
        ${group('Skills', data.skills, 'skill', disabledSkills, 'Nenhuma skill na biblioteca.')}
        ${group('Servidores MCP', data.mcps, 'server', disabledServers, 'Apenas o SharingMD integrado.')}
      </div>
      <div id="gw-rules"><h3>Permissões de ferramentas</h3>
        <small>Desmarque para bloquear. A lista inclui a última descoberta do agente, o uso filtrado e os bloqueios salvos. Para outras, digite os nomes originais separados por vírgula. As demais ficam permitidas.</small>
        ${permissions}
        <label class="gw-cache">Cache de leituras<select name="ttl">${[
          [0, 'Desativado'],
          [60, '1 minuto'],
          [300, '5 minutos'],
        ]
          .map(([value, label]) => option(value, label, cacheSeconds))
          .join('')}</select></label>
        <small>Reutiliza em memória respostas de MCPs adicionais que indicam somente leitura. Os dados podem ficar desatualizados até o fim do prazo.</small>
      </div>
      <small id="gw-revoke" hidden>Ao salvar o modo direto, o Gateway deixa de atender este agente até que você aplique a nova conexão.</small>
      <small>Bloqueios valem ao salvar no Gateway. Para trocar de modo ou instalar itens, revise a conexão, aplique e reinicie o agente.</small>
      <div class="form-actions">${button('close', 'Cancelar')}<button class="primary">Salvar e revisar</button></div>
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
          ? 'Bloqueios · ' + new Set([...unchecked(group), ...extra]).size
          : enabled + ' de ' + total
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
              'Use até 128 letras sem acentos, números, pontos, hífens ou sublinhados por nome.',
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
        await change('access', { key, settings, previous }, 'Preferências salvas.')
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
      'Limpar histórico do Gateway?',
      `<p>Isso apaga todas as chamadas registradas neste dispositivo, inclusive as que estão fora dos filtros. As sessões dos agentes serão preservadas.</p>
      <div class="form-actions">${button('close', 'Cancelar')}<button class="danger" id="gw-confirm">Apagar tudo</button></div>`,
    )
    modal.querySelector('#gw-confirm').onclick = () =>
      change('clearActivity', {}, 'Histórico do Gateway apagado.').catch(failure)
  }

  function chart({ totals, daily, tools, timeZone, agents }) {
    const { calls, errors, averageMs, p95Ms, cached } = totals
    if (!calls)
      return `<div class="gw-empty">${icon('activity', 26)}<h3>Nenhuma chamada no período</h3>
      <small>${
        filters.agent !== 'all' || filters.server
          ? 'Experimente outro agente, servidor ou período.'
          : 'Com o Gateway conectado, peça ao agente para buscar uma memória no SharingMD.'
      }</small></div>`
    const peak = Math.max(1, ...daily.map((d) => d.calls))
    const date = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone })
    const bars = daily
      .map(({ at, calls, errors }, i) => {
        const day = date.format(at)
        const description = `${day} · ${quantity(calls, 'chamada')} · ${quantity(errors, 'erro')}`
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
      ${stat('Chamadas', number(calls), agents.length === 1 ? agentName(agents[0].agent) : agents.length + ' agentes')}
      ${stat('Erros', number(errors), (errors / calls).toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 1 }) + ' do total')}
      ${stat('Latência média', ms(averageMs), 'P95 · ' + ms(p95Ms))}
      ${stat('Via cache', number(cached), (cached / calls).toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 1 }) + ' do total')}
    </div>
    <div class="gw-breakdown">
      <div><div class="gw-scale"><h3>Chamadas por dia</h3><small>Sucesso</small><small>Erro</small></div>
      <div class="gw-bars" role="group" aria-label="Use as setas para navegar pelos dias">${bars}</div><small>Pico diário de ${quantity(peak, 'chamada')} · ${esc(timeZone)}</small></div>
      <div><h3>Mais chamadas</h3>
      ${tools
        .slice(0, 3)
        .map(
          (t) =>
            `<div class="gw-tool"><div><strong>${esc(t.tool)}</strong><small>${esc(t.server)} · ${ms(t.averageMs)} · ${quantity(t.errors, 'erro')}</small></div><b>${number(t.calls)}</b></div>`,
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
    const time = new Intl.DateTimeFormat('pt-BR', {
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
      <span class="badge ${e.ok ? 'good' : 'gw-error'}">${!e.ok ? 'Erro' : e.cached ? 'Cache' : 'Sucesso'}</span>
    </div>`,
        )
        .join('') || '<p class="gw-empty">Nenhuma chamada recente com esses filtros.</p>'
  }
  for (const field of root.querySelectorAll('#gw-log :is(input, select)')) field.oninput = showRecent

  const live = get('#gw-live')
  const status = get('#gw-status')
  function showLive() {
    live.innerHTML = paused ? icon('play', 15) + ' Retomar' : icon('pause', 15) + ' Ao vivo'
    live.setAttribute('aria-label', paused ? 'Retomar atualização ao vivo' : 'Pausar atualização ao vivo')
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
      status.textContent = next.partial ? 'Relatório parcial. Alguns registros não puderam ser lidos.' : ''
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
      status.textContent = 'Falha ao atualizar. ' + error.message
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
      status.textContent = 'Carregando atividade…'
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
