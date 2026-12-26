import { signal } from './artwork.js'
import { serverMark, skillMark } from './providers.js'
import { locale, tr } from './language.js'
import { columns, inspectTimeline, legend, table, timeline } from './charts.js'
import { agentNames } from './servers-ui.js'

const total = (values) => values.reduce((sum, value) => sum + value, 0)
const percent = (value) => value.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 })

// What the agents carry into each session, and what their history says they really used.
export function createUsage(ui) {
  const { $, api, esc, icon, logo, button, arrow, emptyMark, number, tokens, plural, format, names, singular } = ui
  const filters = { days: 7, agent: 'all', server: '' }
  let report
  let scanning = false
  let changingFilter = false
  let updated = 0
  let failed = false
  let idle = null

  const parts = [
    { key: 'own', tone: 'own', name: 'SharingMD' },
    { key: 'skills', tone: 'skills', name: 'Skills' },
    { key: 'servers', tone: 'mcps', name: names.mcps },
  ]
  // Characters each session starts with. Servers without a listing count as unknown, never as zero.
  // One that did not start added nothing, and has its own warning elsewhere.
  function weigh(id) {
    const cost = ui.data.context[id]
    if (!cost) return null
    const servers = Object.entries(cost.servers)
    const sizes = {
      own: cost.instructions + cost.sharingmd,
      skills: total(Object.values(cost.skills)),
      servers: total(servers.map(([, entry]) => entry?.size ?? 0)),
    }
    return {
      ...sizes,
      total: total(Object.values(sizes)),
      saved: total(servers.map(([, entry]) => entry?.saved ?? 0)),
      unknown: servers.filter(([, entry]) => entry === null).map(([name]) => name),
      direct: !!cost.direct,
      entries: [
        { name: 'SharingMD', kind: tr('Instruções e ferramentas de memória', 'Instructions and memory tools'), tone: 'own', size: sizes.own },
        ...Object.entries(cost.skills).map(([name, size]) => ({ name, kind: tr('Descrição da skill', 'Skill description'), tone: 'skills', size })),
        ...servers.filter(([, entry]) => entry).map(([name, { size, tools }]) => ({ name, kind: plural(tools, tr('ferramenta', 'tool'), tr('ferramentas', 'tools')), tone: 'mcps', size })),
      ].sort((a, b) => b.size - a.size),
    }
  }
  const bar = (weight, max) =>
    `<div class="mix" role="img" aria-label="${parts.map(({ key, name }) => `${name} ${tokens(weight[key])}`).join(', ')}" data-size="${weight.total / max}">${parts.map(({ key, tone }) => `<i class="${tone}" data-size="${weight[key]}" ${weight[key] ? '' : 'hidden'}></i>`).join('')}</div>`
  const measured = () => ui.data.agents.map((agent) => ({ ...agent, weight: weigh(agent.id) })).filter(({ weight }) => weight)
  const estimate = tr('Estimativa: cerca de 4 caracteres por token. Agentes que carregam ferramentas sob demanda usam menos.', 'Estimate: about 4 characters per token. Agents that load tools on demand use less.')

  const later = tr('A estimativa aparece depois que o agente abre uma nova sessão.', 'The estimate appears after the agent opens a new session.')

  // The short version for the overview.
  function overview() {
    const agents = measured()
    if (!agents.length) return ''
    const max = Math.max(...agents.map(({ weight }) => weight.total))
    const unknown = new Set(agents.flatMap(({ weight }) => weight.unknown)).size
    return `<section class="panel context" data-key="context"><div class="panel-head"><h2>${tr('Contexto no início de cada sessão', 'Context at the start of each session')}</h2><a href="#usage" class="open-link">${tr('Ver detalhes', 'See details')} ${arrow}</a></div>
      <div class="mixes">${agents.map(({ id, name, weight }) => `<div class="mix-row">${logo(id)}<strong>${name}</strong>${bar(weight, max)}<span class="amount">${tokens(weight.total)} <small>tokens</small></span></div>`).join('')}</div>
      <div class="context-foot">${legend(parts)}<small>${unknown ? `${plural(unknown, tr('servidor MCP ainda sem medida', 'MCP server not measured yet'), tr('servidores MCP ainda sem medida', 'MCP servers not measured yet'))}. ${later} ` : ''}${estimate}</small></div></section>`
  }
  function details() {
    const agents = measured()
    if (!agents.length)
      return `<section class="panel empty" data-key="context">${emptyMark('gauge')}<div><h2>${tr('Nenhum agente conectado', 'No agent connected')}</h2><p>${tr('Conecte um agente para ver quanto contexto ele recebe no início de cada sessão.', 'Connect an agent to see how much context it gets at the start of each session.')}</p></div><a class="primary" href="#agents">${tr('Conectar agentes', 'Connect agents')}</a></section>`
    return `<div class="section-head" data-key="context-head"><h2>${tr('Contexto no início de cada sessão', 'Context at the start of each session')}</h2><small>${estimate}</small></div>
      <div class="pair" data-key="context">${agents.map(card).join('')}</div>`
  }
  function card({ id, name, weight }) {
    const largest = weight.entries[0].size
    const row = (entry) =>
      `<li><i class="dot ${entry.tone}"></i><span><strong>${esc(entry.name)}</strong><small>${entry.kind}</small></span><i class="meter ${entry.tone}" data-size="${entry.size / largest}"></i><b>${tokens(entry.size)}</b></li>`
    const unused = idle?.[id]
    const notes = [
      weight.direct && tr('No modo direto, o SharingMD não mede as ferramentas dos servidores.', 'In direct mode, SharingMD doesn’t measure the servers’ tools.'),
      weight.unknown.length && `${tr('Sem medida ainda:', 'Not measured yet:')} ${weight.unknown.map(esc).join(', ')}. ${later}`,
      weight.saved && `${tr('Os bloqueios do gateway já poupam', 'Blocks in the gateway already save')} ${tokens(weight.saved)} tokens.`,
    ].filter(Boolean)
    return `<section class="panel context-card"><div class="agent-head">${logo(id)}<div><h3>${name}</h3></div><p class="figure"><b>${tokens(weight.total)}</b> tokens</p></div>
      ${bar(weight, weight.total)}${legend(parts.filter(({ key }) => weight[key]).map((part) => ({ ...part, value: percent(weight[part.key] / weight.total) })))}
      <ul class="weights">${weight.entries.slice(0, 5).map(row).join('')}</ul>
      ${weight.entries.length > 5 ? `<details class="more" data-key="more"><summary>${tr('Mais', 'More')} (${weight.entries.length - 5})</summary><ul class="weights">${weight.entries.slice(5).map(row).join('')}</ul></details>` : ''}
      ${unused ? `<div class="tip-box" data-key="idle">${icon('lightbulb', 17)}<p><strong>${plural(unused.count, tr('ferramenta sem uso', 'unused tool'), tr('ferramentas sem uso', 'unused tools'))}</strong> ${tr(`em ${unused.days} dias de chamadas pelo gateway. Bloquear todas pode poupar ${tokens(unused.size)} tokens em cada nova sessão.`, `in ${unused.days} days of gateway calls. Blocking them all could save ${tokens(unused.size)} tokens in each new session.`)}</p>${button('configure:' + id, tr('Escolher', 'Choose'))}</div>` : ''}
      ${notes.length ? `<small data-key="notes">${notes.join(' ')}</small>` : ''}</section>`
  }
  // Tools the gateway offers that nobody called. Needs a week of history to mean something.
  async function findIdle() {
    idle = {}
    const agents = ui.data.agents.filter(({ id }) => ui.data.context[id] && !ui.data.context[id].direct)
    await Promise.all(
      agents.map(async ({ id }) => {
        const [sizes, activity] = await Promise.all([api('toolSizes', { key: id }), api('activity', { days: 30, agent: id })])
        const first = activity.daily.find((day) => day.calls)
        const days = first ? Math.floor((Date.now() - first.at) / 86400000) : 0
        if (days < 7 || activity.partial) return
        const called = new Set(activity.tools.map(({ server, tool }) => server + '/' + tool))
        const { denied } = ui.data.access[id]
        const unused = Object.entries(sizes).flatMap(([server, tools]) =>
          Object.entries(tools ?? {}).filter(([tool]) => !denied[server]?.includes(tool) && !called.has(server + '/' + tool)),
        )
        if (unused.length) idle[id] = { days, count: unused.length, size: total(unused.map(([, size]) => size)) }
      }),
    )
    if (ui.page() === 'usage' && Object.keys(idle).length) ui.render()
  }

  const picker = (key, title, options) =>
    `<select ${scanning ? 'disabled' : ''} data-filter="${key}" aria-label="${title}">${options.map(([value, name]) => `<option value="${esc(value)}" ${value === filters[key] ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select>`
  function coverage() {
    const sessions = plural(report.files, tr('sessão local', 'local session'), tr('sessões locais', 'local sessions'))
    if (!report.partial) return sessions
    const { oversized, invalid, unreadable, limited } = report.issues
    const details = [
      oversized && tr(`Linhas acima de 2 MiB · ${oversized}`, `Lines over 2 MiB · ${oversized}`),
      invalid && tr(`Registros incompletos · ${invalid}`, `Incomplete records · ${invalid}`),
      unreadable && tr(`Falhas de leitura · ${unreadable}`, `Read failures · ${unreadable}`),
      limited && tr('Limite de leitura de 512 MiB por agente atingido.', 'Reached the 512 MiB scan limit per agent.'),
    ].filter(Boolean)
    return `${sessions} · <details class="coverage"><summary>${tr('Análise parcial', 'Partial results')} ${icon('info', 13)}</summary>
      <div>${details.join('<br>')}</div></details>`
  }
  function history() {
    const head = `<div class="section-head" data-key="history-head"><div><h2>${tr('Histórico de uso', 'Usage history')}</h2><div class="session-count" role="status">${
      scanning
        ? signal() + tr('Lendo sessões locais…', 'Reading local sessions…')
        : report
          ? coverage()
          : tr('Análise indisponível', 'Analysis unavailable')
    }</div></div>
      <div class="filters">${picker('days', tr('Período', 'Period'), [[7, tr('Últimos 7 dias', 'Last 7 days')], [30, tr('Últimos 30 dias', 'Last 30 days')]])}
      ${picker('agent', tr('Agente', 'Agent'), [['all', tr('Todos os agentes', 'All agents')], ...Object.entries(agentNames)])}
      ${report ? picker('server', tr('Servidor MCP', 'MCP server'), [['', tr('Tudo', 'Everything')], ...[...new Set([...report.servers, filters.server])].filter(Boolean).map((name) => [name, name])]) : ''}
      ${report ? button('usage', failed ? tr('Tentar de novo', 'Retry') : tr('Atualizar', 'Refresh'), 'refresh-cw') : ''}</div></div>`
    const issue = failed ? `<div class="aside warn usage-warning" role="alert" data-key="invite">
      ${icon('circle-alert', 17)}<span>${report
        ? tr('A atualização falhou. Os números são da última leitura concluída.', 'Refresh failed. These figures are from the last successful scan.')
        : tr('Não foi possível ler as sessões. Confira se o SharingMD está em execução e tem acesso às pastas dos agentes.',
             'Couldn’t read sessions. Check that SharingMD is running and can access your agents’ folders.')}</span>
      ${report ? '' : button('usage', tr('Tentar de novo', 'Retry'), 'refresh-cw')}</div>` : ''
    if (!report && failed) return head + issue
    if (!report || (scanning && changingFilter)) return head + `<section class="panel empty" data-key="loading">
      <div class="skeleton usage-skeleton" aria-hidden="true"><i></i><i></i><i></i></div></section>`
    return head + issue + `<div class="report ${scanning ? 'stale' : ''}" data-key="report" aria-busy="${scanning}">${results()}</div>`
  }
  const series = [
    { key: 'input', name: tr('Entrada nova', 'New input') },
    { key: 'cached', name: tr('Entrada em cache', 'Cached input') },
    { key: 'output', name: tr('Saída', 'Output') },
  ]
  const sum = ({ input, cached, output }) => input + cached + output
  function summary(row) {
    const rate = sum(row) ? percent(row.cached / sum(row)) : '—'
    const caption = plural(row.requests, tr('requisição', 'request'), tr('requisições', 'requests'))
    let offset = 0
    const arcs = series.map(({ key }) => {
      const size = row[key] * 100 / (sum(row) || 1)
      const arc = `<circle class="part-${key}" cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="${size} 100" stroke-dashoffset="${-offset}"/>`
      offset += size
      return arc
    })
    return `<div class="token-total"><h2>${tr('Total de tokens', 'Total tokens')} · ${tr(`${filters.days} dias`, `${filters.days} days`)}</h2><b>${number(sum(row))}</b><small>${caption}</small></div>
      <div class="breakdown"><div class="ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52"/>${arcs.join('')}</svg>
      <strong>${rate}</strong><small>${tr('do total em cache', 'of tokens cached')}</small></div>
      ${series.map(({ key, name }) => `<div><i class="part-${key}"></i>${name}<b>${number(row[key])}</b></div>`).join('')}</div>`
  }
  function consumption(spent) {
    const args = { days: report.daily, series, timeZone: report.timeZone, format: number }
    return `<section class="panel consumption"><div class="token-grid">${summary(spent)}${timeline(args)}</div>
      <div class="by-agent">${Object.entries(report.tokens).map(([id, row]) => `<span>${logo(id)} ${agentNames[id]} <b>${number(sum(row))}</b></span>`).join('')}</div>
      ${table({ ...args, series: [...series, { key: 'requests', name: tr('Requisições', 'Requests') }, { key: 'total', name: 'Total' }], days: report.daily.map((day) => ({ ...day, total: sum(day) })) })}</section>`
  }
  function results() {
    const { totals, daily, recent, timeZone } = report
    const spent = report.tokens && { input: 0, cached: 0, output: 0, requests: 0 }
    for (const row of Object.values(report.tokens ?? {})) for (const key of Object.keys(spent)) spent[key] += row[key]
    if (!recent.length && !spent?.requests)
      return `<section class="panel empty">${emptyMark('chart-no-axes-column')}<h2>${tr('Nenhuma atividade encontrada', 'No activity found')}</h2><p>${tr('Confira os filtros e se o agente salva sessões neste dispositivo. Instalar uma skill ou um servidor não conta como uso.', 'Check the filters and whether the agent saves sessions on this device. Installing a skill or a server doesn’t count as usage.')}</p></section>`
    const spending = spent?.requests ? consumption(spent) : ''
    const kinds = [
      { key: 'mcps', name: tr('Chamadas MCP', 'MCP calls'), tone: 'mcps' },
      ...(filters.server ? [] : [{ key: 'skills', name: tr('Usos de skills', 'Skill uses'), tone: 'skills' }]),
    ]
    const stat = (title, value, note) => `<div class="panel stat plain"><div><span class="stat-label">${title}</span><b>${value}</b><small>${note}</small></div></div>`
    const activity = recent.length
      ? `<div class="stats">${stat(tr('Chamadas MCP', 'MCP calls'), number(totals.mcps), plural(report.tools.length, tr('ferramenta', 'tool'), tr('ferramentas', 'tools')))}
          ${filters.server ? stat(tr('Ferramentas usadas', 'Tools used'), number(report.tools.length), tr('neste servidor', 'on this server')) : stat(tr('Usos de skills', 'Skill uses'), number(totals.skills), tr(`${number(totals.reads)} só pela leitura do SKILL.md`, `${number(totals.reads)} from only reading SKILL.md`))}
          ${stat(tr('Chamadas com erro', 'Failed calls'), totals.known ? percent(totals.errors / totals.known) : '—', tr(`${number(totals.errors)} de ${number(totals.known)} com resultado`, `${number(totals.errors)} of ${number(totals.known)} with a result`))}</div>
        <section class="panel chart-panel"><div class="panel-head"><h2>${tr('Atividade por dia', 'Activity by day')}</h2>${kinds.length > 1 ? legend(kinds) : ''}</div>${columns({ days: daily, series: kinds, format: number, timeZone, label: tr('Atividade por dia', 'Activity by day') })}${table({ days: daily, series: kinds, format: number, timeZone })}</section>
        <div class="pair">${ranking(tr('Ferramentas MCP', 'MCP tools'), report.tools, 'mcps')}${filters.server ? ranking(tr('Agentes', 'Agents'), report.agents, 'own', (name) => agentNames[name]) : ranking(tr('Servidores MCP', 'MCP servers'), report.mcps, 'mcps')}</div>
        ${filters.server ? '' : `<div class="pair">${ranking('Skills', report.skills, 'skills')}${ranking(tr('Agentes', 'Agents'), report.agents, 'own', (name) => agentNames[name])}</div>${untouched()}`}
        ${latest()}`
      : ''
    return spending + activity
  }
  function ranking(title, rows, tone, label = (name) => name) {
    const largest = rows[0]?.count ?? 1
    const row = ({ name, count, reads, errors, size, last }) => {
      const notes = [
        size ? `${tokens(size / count)} ${tr('tokens por resposta, em média', 'tokens per result on average')}` : '',
        errors ? plural(errors, tr('erro', 'error'), tr('erros', 'errors')) : '',
        reads ? plural(reads, tr('leitura', 'read'), tr('leituras', 'reads')) : '',
      ].filter(Boolean)
      const server = tone === 'mcps' && ui.data.mcps.find(({ id }) => id === name.split(' / ')[0])
      const mark = tone === 'skills' ? skillMark(name) : tone === 'own' ? logo(name) : server ? serverMark(server) : ''
      return `<li>${mark}<span><strong>${esc(label(name))}</strong><small>${notes.join(' · ') || format(last)}</small></span><i class="meter ${tone}" data-size="${count / largest}"></i><b>${number(count)}</b></li>`
    }
    return `<section class="panel ranking"><div class="panel-head"><h2>${title}</h2><small>${number(rows.length)}</small></div>
      ${rows.length ? `<ul class="weights">${rows.slice(0, 5).map(row).join('')}</ul>` : `<p class="nothing">${tr('Sem registros no período.', 'Nothing in this period.')}</p>`}
      ${rows.length > 5 ? `<details class="more"><summary>${tr('Mais', 'More')} (${rows.length - 5})</summary><ul class="weights">${rows.slice(5).map(row).join('')}</ul></details>` : ''}</section>`
  }
  function untouched() {
    const rows = ['skills', 'mcps'].flatMap((kind) => {
      const seen = new Set(report[kind].map(({ name }) => name))
      return ui.data[kind].filter(({ id }) => !seen.has(id)).map((item) => `<li>${kind === 'skills' ? skillMark(item.id) : serverMark(item)}<span><strong>${esc(item.id)}</strong><small>${singular[kind]}</small></span></li>`)
    })
    return rows.length
      ? `<details class="panel more untouched"><summary>${tr('Itens da biblioteca sem uso no período', 'Library items not used in this period')} (${rows.length})</summary><p>${tr('A comparação é pelo nome e só cobre as sessões lidas.', 'Compared by name, only within the sessions read.')}</p><ul class="weights">${rows.join('')}</ul></details>`
      : ''
  }
  function latest() {
    const kind = { mcp: 'MCP', skill: 'Skill', read: tr('Leitura de SKILL.md', 'SKILL.md read') }
    return `<details class="panel more latest"><summary>${tr('Atividade recente', 'Recent activity')} (${report.recent.length})</summary>${report.recent
      .map((e) => `<div class="row">${logo(e.agent)}<div class="details"><strong>${esc(e.name)}${e.tool ? ' / ' + esc(e.tool) : ''}</strong><small>${agentNames[e.agent]} · ${kind[e.kind]} · ${format(e.at)}</small></div>${e.status === 'error' ? `<span class="badge bad">${tr('Erro', 'Error')}</span>` : ''}</div>`)
      .join('')}</details>`
  }

  async function analyze(refresh = true, newScope = false) {
    if (scanning) return
    scanning = true
    changingFilter = newScope
    failed = false
    ui.render()
    try {
      report = await api('usage', { ...filters, refresh })
      updated = Date.now()
    } catch (error) {
      if (!ui.data) throw error
      // Keep the previous figures only when they belong to the current filters.
      if (newScope) report = null
      failed = true
    } finally {
      scanning = false
      changingFilter = false
      if (ui.data) ui.render()
    }
  }
  const page = () => history() + details()
  function mounted(arriving) {
    for (const select of document.querySelectorAll('[data-filter]'))
      select.onchange = () => {
        const { filter } = select.dataset
        filters[filter] = filter === 'days' ? Number(select.value) : select.value
        if (filter !== 'server') filters.server = ''
        analyze(false, true).catch(ui.failure)
      }
    const plot = $('.timeline .plot')
    if (plot) inspectTimeline(plot)
    if (arriving) {
      findIdle().catch(() => {})
      if (!report || Date.now() - updated > 60000) analyze(false).catch(ui.failure)
    }
  }
  return { page, mounted, analyze, overview, weigh }
}
