import { errorMessage, tr } from './language.js'

// What Git says when it stops, in words that lead somewhere. Anything else is shown as it came.
const causes = [
  [
    /REMOTE HOST IDENTIFICATION HAS CHANGED/,
    tr('A identidade do servidor mudou', 'The server’s identity changed'),
    tr('Confirme a nova impressão digital com quem administra o servidor. Só depois atualize o arquivo known_hosts deste dispositivo.', 'Confirm the new fingerprint with whoever runs the server. Only then update this device’s known_hosts file.'),
  ],
  [
    /Host key verification failed/,
    tr('Este dispositivo ainda não conhece o servidor', 'This device doesn’t know the server yet'),
    tr('Conecte uma vez com ssh no terminal. Só aceite a impressão digital se for a do servidor. Depois sincronize.', 'Connect once with ssh in your terminal. Accept the fingerprint only if it’s the server’s. Then sync.'),
  ],
  [
    /Permission denied|publickey/,
    tr('O servidor recusou a chave SSH deste dispositivo', 'The server refused this device’s SSH key'),
    tr('Cadastre a chave pública deste dispositivo no servidor ou no serviço Git e sincronize de novo.', 'Add this device’s public key to the server or Git host, then sync again.'),
  ],
  [
    /could not read Username|terminal prompts disabled|Authentication failed|Invalid username/i,
    tr('O repositório pede usuário e senha', 'The repository asks for a username and password'),
    tr('Use o endereço SSH do repositório ou configure um gerenciador de credenciais do Git neste dispositivo.', 'Use the repository’s SSH address, or set up a Git credential helper on this device.'),
  ],
  [
    /Could not resolve host|Name or service not known|nodename nor servname|Temporary failure in name/i,
    tr('O servidor não foi encontrado', 'The server wasn’t found'),
    tr('Confira a conexão com a internet e o endereço do repositório.', 'Check your internet connection and the repository address.'),
  ],
  [
    /timed out|Connection refused|No route to host|Network is unreachable|ETIMEDOUT|SIGTERM/i,
    tr('O servidor não respondeu', 'The server didn’t answer'),
    tr('Confira se ele está ligado e se esta rede consegue acessá-lo. Depois tente de novo.', 'Check that it’s on and that this network can reach it. Then try again.'),
  ],
  [
    /does not appear to be a git repository|repository .*(not found|does not exist)|not found/i,
    tr('O repositório não foi encontrado', 'The repository wasn’t found'),
    tr('Confira o endereço e se este dispositivo tem acesso ao repositório.', 'Check the address and that this device can access the repository.'),
  ],
  [
    /protected branch|hook declined|remote rejected/i,
    tr('O repositório recusou o envio', 'The repository refused the changes'),
    tr('Permita envios para a branch main deste repositório e sincronize de novo.', 'Allow pushes to this repository’s main branch, then sync again.'),
  ],
]
// SharingMD's own messages already say what to do.
function explain(message = '') {
  const [, title, text] = causes.find(([pattern]) => pattern.test(message)) ?? []
  if (title) return { title, text, raw: message }
  const own = /[.!?]$|\/\S*$/.test(message) && !/^(fatal|error|warning|ssh|remote|Command failed)\b/i.test(message)
  return own
    ? { title: tr('A sincronização parou', 'Sync stopped'), text: errorMessage(message) }
    : { title: tr('O Git interrompeu a sincronização', 'Git stopped the sync'), text: tr('Veja abaixo a mensagem do Git.', 'See Git’s message below.'), raw: message }
}

// Two versions of one line, with the words that differ in bold. Lines with little in common have none.
export function difference(one, two, esc) {
  const words = [one, two].map((line) => line.split(/(?<=\s)/))
  const marks = compare(...words.map((line) => line.map((word) => word.trimEnd()).join('\n')))
  if (marks[0].filter((changed) => !changed).length * 2 < Math.max(words[0].length, words[1].length)) return null
  return words.map((line, side) =>
    line
      .map((word, i) => {
        const [before, changed, after] = [marks[side][i - 1], marks[side][i], marks[side][i + 1]]
        const end = changed && !after ? word.trimEnd() : word
        return (changed && !before ? '<b>' : '') + esc(end) + (changed && !after ? '</b>' : '') + word.slice(end.length)
      })
      .join(''),
  )
}
// Marks the lines that exist in only one of the versions.
export function compare(one, two) {
  const [a, b] = [one.split('\n'), two.split('\n')]
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end)) end++
  const marks = [a, b].map((lines) => lines.map((_, i) => i >= start && i < lines.length - end))
  const [m, n] = [a.length - start - end, b.length - start - end]
  if (m * n > 1000000) return marks
  // The longest run of lines both versions share, in order.
  const shared = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1))
  for (let i = m - 1; i >= 0; i--)
    for (let j = n - 1; j >= 0; j--)
      shared[i][j] = a[start + i] === b[start + j] ? shared[i + 1][j + 1] + 1 : Math.max(shared[i + 1][j], shared[i][j + 1])
  for (let i = 0, j = 0; i < m && j < n; )
    if (a[start + i] === b[start + j]) marks[0][start + i++] = marks[1][start + j++] = false
    else if (shared[i + 1][j] >= shared[i][j + 1]) i++
    else j++
  return marks
}

export function createSync(ui) {
  const { $, api, ask, toast, failure, esc, icon, button, arrow, plural, ago, icons, singular } = ui
  let running = false
  let step = null
  let last = null
  let verified = null
  let checking = false
  let versions = null
  let choices = {}

  const stages = [
    ['logins', 'Logins', tr('Renovando os logins compartilhados…', 'Renewing shared logins…')],
    ['check', tr('Repositório', 'Repository'), tr('Consultando o repositório…', 'Checking the repository…')],
    ['receive', tr('Receber', 'Receive'), tr('Recebendo mudanças…', 'Receiving changes…')],
    ['send', tr('Enviar', 'Send'), tr('Enviando mudanças…', 'Sending changes…')],
    ['agents', tr('Agentes', 'Agents'), tr('Conferindo as conexões dos agentes…', 'Checking your agents’ connections…')],
  ]
  const quantities = (counts) => {
    const parts = [
      counts.memories && plural(counts.memories, tr('memória', 'memory'), tr('memórias', 'memories')),
      counts.skills && plural(counts.skills, 'skill', 'skills'),
      counts.mcps && plural(counts.mcps, tr('servidor MCP', 'MCP server'), tr('servidores MCP', 'MCP servers')),
    ].filter(Boolean)
    return parts.length > 1 ? parts.slice(0, -1).join(', ') + tr(' e ', ' and ') + parts.at(-1) : (parts[0] ?? '')
  }
  function outcome({ received, sent }) {
    const [got, gave] = [quantities(received), quantities(sent)]
    if (!got && !gave) return tr('Nada novo. Este dispositivo já estava em dia.', 'Nothing new. This device was already up to date.')
    return [got && tr('Recebeu ', 'Received ') + got + '.', gave && tr('Enviou ', 'Sent ') + gave + '.'].filter(Boolean).join(' ')
  }

  // Syncing never blocks the rest of the dashboard. The page follows the real step of the server.
  async function run(options = {}) {
    if (running) return
    if (!options.remote && !ui.data.sync.remote) return void (location.hash = 'sync')
    verified = null
    running = true
    step = null
    ui.render()
    const timer = setInterval(async () => {
      const next = (await api('syncStep').catch(() => ({}))).step
      if (!running || !next || next === step) return
      step = next
      ui.render()
    }, 200)
    let error
    try {
      last = await api('sync', options)
      choices = {}
    } catch (e) {
      error = e
      last = null
    } finally {
      clearInterval(timer)
      running = false
    }
    versions = null
    ui.data = await api('state')
    ui.render()
    if (!error) return toast(outcome(last), { about: 'sync' })
    if (ui.page() === 'sync' && !ui.modal.open) return $('#syncStatus')?.scrollIntoView({ block: 'nearest' })
    const { title } = problem() ?? { title: error.message }
    toast(title + '.', { error: true, about: 'sync', label: tr('Ver', 'View'), action: async () => (location.hash = 'sync') })
  }

  async function check() {
    if (checking || running) return
    checking = true
    const { remote, lastSync } = ui.data.sync
    const start = performance.now()
    ui.render()
    try {
      const result = await api('checkRemote')
      if (result.remote === remote) verified = { remote, lastSync, status: result.status, ms: Math.round(performance.now() - start), at: Date.now() }
    } catch (error) {
      verified = { remote, lastSync, status: 'failed', message: explain(error.message).text, at: Date.now() }
    } finally {
      checking = false
      if (ui.data) ui.render()
    }
  }
  function verification() {
    const { remote, lastSync } = ui.data.sync
    if (running || !remote) return ''
    const seen = verified?.remote === remote && verified?.lastSync === lastSync ? verified : null
    const failed = seen?.status === 'failed'
    const caption = {
      empty: tr('Repositório acessível e vazio', 'Remote reachable and empty'),
      same: tr('Remoto na última revisão sincronizada', 'Remote matches the last sync'),
      different: tr('A revisão remota mudou', 'Remote revision changed'),
      failed: tr('Sem resposta do remoto', 'Couldn’t reach remote'),
    }
    const label = checking ? tr('Consultando o repositório…', 'Contacting repository…')
      : seen ? caption[seen.status] : tr('Acesso ao repositório', 'Repository access')
    const hint = !seen || checking ? tr('Consulta o Git sem enviar nem baixar mudanças.', 'Checks Git without sending or downloading changes.')
      : (failed ? esc(seen.message) : seen.ms + ' ms') + ' · ' + ago(seen.at)
    return `<div class="line remote-check">${icon(!seen || checking ? 'git-branch' : failed ? 'cloud-off' : 'cloud-check', 18)}
      <div class="details" role="status"><strong>${label}</strong><small>${hint}</small></div>
      <button type="button" class="secondary" data-action="checkRemote" ${checking ? 'disabled aria-busy="true"' : ''}>${icon('radio', 16)}<span>${tr('Testar remoto', 'Test remote')}</span></button></div>`
  }

  function problem() {
    const failed = ui.data.sync.failure
    if (!failed) return null
    if (failed.conflicts)
      return {
        glyph: 'git-compare-arrows',
        title: plural(failed.conflicts.length, tr('item mudou em dois dispositivos', 'item changed on two devices'), tr('itens mudaram em dois dispositivos', 'items changed on two devices')),
        text: tr('Escolha qual versão manter. Nada é substituído antes disso, e a outra versão continua no histórico do Git.', 'Choose which version to keep. Nothing is overwritten until you do, and the other version stays in the Git history.'),
        action: tr('Comparar versões', 'Compare versions'),
      }
    return { glyph: 'cloud-off', ...explain(failed.message), action: tr('Ver o que fazer', 'See what to do') }
  }
  // One sentence for the sidebar and the map.
  function status() {
    const { remote, lastSync, pending } = ui.data.sync
    if (running) return { glyph: 'refresh-cw', title: tr('Sincronizando…', 'Syncing…'), text: stages.find(([name]) => name === step)?.[2] ?? tr('Preparando…', 'Getting ready…') }
    const issue = problem()
    if (issue) return { tone: 'warn', ...issue }
    if (!remote) return { glyph: 'git-branch', title: tr('Somente neste dispositivo', 'On this device only'), text: tr('Conecte um repositório Git privado para levar a biblioteca a outros dispositivos.', 'Connect a private Git repository to take your library to other devices.') }
    if (pending) return { glyph: 'cloud-upload', title: tr('Mudanças locais para enviar', 'Local changes to send'), text: `${tr('Última sincronização', 'Last sync')} ${ago(lastSync)}` }
    return { tone: 'good', glyph: 'cloud-check', title: tr('Sem mudanças locais', 'No local changes'), text: `${tr('Última sincronização', 'Last sync')} ${ago(lastSync)}` }
  }
  const trigger = (label = tr('Sincronizar', 'Sync now'), cls = 'secondary') =>
    `<button type="button" class="${cls} sync-button" data-action="sync" ${running ? 'data-running aria-disabled="true"' : ''}>${icon('refresh-cw', 16)}<span>${running ? tr('Sincronizando…', 'Syncing…') : label}</span></button>`

  function statusPanel() {
    const { tone = '', glyph, title, text, raw } = status()
    const at = stages.findIndex(([name]) => name === step)
    const notes = !running && last ? results(last) : ''
    return `<section class="panel sync-status ${tone}" id="syncStatus" data-key="status"><div class="sync-line"><span class="sync-icon ${tone}">${icon(glyph, 22)}</span><div role="status"><h2>${title}</h2><p>${text}</p></div>${ui.data.sync.failure?.conflicts && !running ? '' : trigger(problem() ? tr('Tentar de novo', 'Try again') : undefined, 'primary')}</div>
      ${running ? `<ol class="stages">${stages.map(([, label], i) => `<li class="${i < at ? 'done' : i === at ? 'now' : ''}" ${i === at ? 'aria-current="step"' : ''}><i></i>${label}</li>`).join('')}</ol>` : ''}
      ${raw && !running ? `<details class="raw"><summary>${tr('Mensagem do Git', 'Message from Git')}</summary><pre>${esc(raw)}</pre></details>` : ''}
      ${verification()}${notes}</section>`
  }
  function results(result) {
    const rows = [`<li>${icon('circle-check', 16)}<span>${outcome(result)}</span></li>`]
    const agent = { claude: 'Claude Code', codex: 'Codex' }
    for (const { name, agent: key, status, reason } of result.removals ?? [])
      rows.push(
        status === 'removed'
          ? `<li>${icon('trash-2', 16)}<span>${tr(`${esc(name)} removido do ${agent[key]}, a pedido de outro dispositivo. Reinicie o ${agent[key]}.`, `${esc(name)} removed from ${agent[key]}, as another device asked. Restart ${agent[key]}.`)}</span></li>`
          : `<li class="warn">${icon('triangle-alert', 16)}<span>${tr(`Outro dispositivo pediu para remover ${esc(name)}, mas nada mudou aqui.`, `Another device asked to remove ${esc(name)}, but nothing changed here.`)} ${esc(errorMessage(reason ?? ''))}</span></li>`,
      )
    for (const id of result.renewalFailures)
      rows.push(`<li class="warn">${icon('triangle-alert', 16)}<span>${tr(`O login compartilhado de ${esc(id)} não foi renovado. Os outros dispositivos usam o acesso atual até ele expirar. Verifique a conexão e sincronize de novo.`, `The shared login for ${esc(id)} wasn’t renewed. Your other devices keep the current access until it expires. Check the connection, then sync again.`)}</span>${button('server:' + id, tr('Ver servidor', 'View server'))}</li>`)
    for (const { id, status, agents } of result.logins)
      if (status === 'merged')
        rows.push(`<li>${icon('waypoints', 16)}<span>${((who) => tr(`${who} passa a usar ${esc(id)} pelo gateway. A configuração anterior está no backup.`, `${who} now reaches ${esc(id)} through the gateway. The previous settings are backed up.`))(esc(agents.replace('claude', agent.claude).replace('codex', agent.codex)))}</span></li>`)
    return `<ul class="results">${rows.join('')}</ul>`
  }

  // Two versions side by side. Nothing changes until every item has a choice.
  const titleOf = (item) => {
    const [kind, name] = item.split('/')
    const id = name.replace(/\.(md|json)$/, '')
    return { kind, id, title: ui.data[kind]?.find((entry) => entry.id === id)?.title ?? id }
  }
  // Lines that changed on both sides, in pairs, by their number in each version.
  function wording(one, two, marks) {
    const [a, b] = [one.split('\n'), two.split('\n')]
    const found = [new Map(), new Map()]
    for (let i = 0, j = 0; i < a.length || j < b.length; i++, j++) {
      for (; i < a.length && marks[0][i] && j < b.length && marks[1][j]; i++, j++) {
        const pair = difference(a[i], b[j], esc)
        if (!pair) continue
        found[0].set(i, pair[0])
        found[1].set(j, pair[1])
      }
      while (marks[0][i]) i++
      while (marks[1][j]) j++
    }
    return found
  }
  function fold(text, marks, words) {
    let html = ''
    let hidden = 0
    const flush = () => {
      if (hidden) html += `<span class="fold">${plural(hidden, tr('linha igual', 'line in common'), tr('linhas iguais', 'lines in common'))}</span>`
      hidden = 0
    }
    text.split('\n').forEach((line, i) => {
      if (!marks.slice(Math.max(0, i - 2), i + 3).some(Boolean)) return hidden++
      flush()
      html += marks[i] ? `<mark>${words.get(i) ?? (esc(line) || ' ')}</mark>` : `<span>${esc(line) || ' '}</span>`
    })
    flush()
    return html
  }
  function version(entry, side, marks, words) {
    const { text, at, device } = entry[side]
    const name = side === 'local' ? tr('Este dispositivo', 'This device') : esc(ui.data.devices.find((other) => other.id === device)?.name ?? tr('Outro dispositivo', 'Another device'))
    return `<label class="version"><span class="version-head"><input type="radio" name="${esc(entry.item)}" value="${side}" ${choices[entry.item] === side ? 'checked' : ''}><strong>${name}</strong><small>${at ? ago(at) : ''}</small></span>
      ${text === null ? `<span class="deleted">${icon('trash-2', 18)}${side === 'local' ? tr('Excluído neste dispositivo. Manter esta versão exclui o item em todos.', 'Deleted on this device. Keeping this version deletes the item everywhere.') : tr('Excluído em outro dispositivo. Manter esta versão exclui o item aqui também.', 'Deleted on another device. Keeping this version deletes the item here too.')}</span>` : `<span class="text">${fold(text, marks, words)}</span>`}</label>`
  }
  function conflictPanel() {
    const failed = ui.data.sync.failure
    if (!failed?.conflicts) return ''
    if (!versions) return `<section class="panel conflicts" data-key="conflicts"><div class="panel-head"><h2>${tr('Comparar versões', 'Compare versions')}</h2></div><p class="loading" role="status">${tr('Abrindo as duas versões…', 'Opening both versions…')}</p></section>`
    const chosen = versions.filter(({ item }) => choices[item]).length
    const all = (side, label) => `<button type="button" class="secondary" data-action="keepAll:${side}">${label}</button>`
    return `<section class="panel conflicts" data-key="conflicts"><div class="panel-head"><h2>${tr('Escolha qual versão manter', 'Choose which version to keep')}</h2>${versions.length > 1 ? `<div class="buttons">${all('local', tr('Todas daqui', 'All from here'))}${all('remote', tr('Todas do repositório', 'All from the repository'))}</div>` : ''}</div>
      <form id="conflictForm">${versions
        .map((entry) => {
          const { kind, title } = titleOf(entry.item)
          const texts = [entry.local.text ?? '', entry.remote.text ?? '']
          const marks = compare(...texts)
          const words = wording(...texts, marks)
          const others = entry.files.filter((file) => file !== 'SKILL.md')
          return `<fieldset data-key="${esc(entry.item)}"><legend><span class="tile ${kind}">${icon(icons[kind], 17)}</span>${esc(title)}<small>${singular[kind]}</small></legend>
            <div class="versions">${version(entry, 'local', marks[0], words[0])}${version(entry, 'remote', marks[1], words[1])}</div>
            ${others.length ? `<small>${tr('Também mudam com a escolha:', 'Your choice also covers:')} ${others.map(esc).join(', ')}</small>` : ''}</fieldset>`
        })
        .join('')}
        <div class="form-actions"><span>${tr('A outra versão continua no histórico do Git.', 'The other version stays in the Git history.')}</span><button class="primary" ${chosen < versions.length || running ? 'disabled' : ''}>${icon('check', 16)}<span>${chosen < versions.length ? `${chosen} ${tr('de', 'of')} ${versions.length} ${tr('com escolha', 'chosen')}` : tr('Manter e sincronizar', 'Keep and sync')}</span></button></div></form></section>`
  }
  async function loadConflicts() {
    const failed = ui.data.sync.failure
    if (!failed?.conflicts || versions) return
    const found = await api('conflicts')
    if (ui.data.sync.failure?.at !== failed.at) return
    versions = found
    if (ui.page() === 'sync') ui.render()
  }

  function devicePanel() {
    const { device, devices, machine, os, installed } = ui.data
    const own = { id: device?.id, name: device?.name ?? machine, os, servers: installed?.servers ?? [], here: true }
    const row = ({ id, name, os, updated, servers, here }) => {
      const count = servers.filter((server) => !server.managed).length
      const idle = !here && Date.now() - Date.parse(updated) > 7 * 86400000
      return `<div class="row device-row" data-key="device:${esc(id)}"><span class="tile">${icon(os === 'darwin' ? 'laptop' : 'server', 18)}</span><div class="details"><strong>${esc(name)}</strong><small>${here ? tr('Este dispositivo', 'This device') : seen(updated)}</small></div>${idle ? `<span class="badge warn">${tr('Sem sincronizar', 'Not syncing')}</span>` : ''}<button type="button" class="open-link" data-action="deviceServers:${esc(id)}">${plural(count, tr('servidor fora do SharingMD', 'server outside SharingMD'), tr('servidores fora do SharingMD', 'servers outside SharingMD'))}${arrow}</button></div>`
    }
    return `<section class="panel" data-key="devices"><div class="panel-head"><h2>${tr('Dispositivos', 'Devices')}</h2><small>${tr('Cada um atualiza a lista quando sincroniza.', 'Each one updates this list when it syncs.')}</small></div>${[own, ...devices].map(row).join('')}</section>`
  }
  // Devices renew this date about once a day, so a precise time would promise too much.
  const seen = (updated) =>
    !updated ? tr('Ainda não sincronizou', 'Hasn’t synced yet') : Date.now() - Date.parse(updated) < 25 * 3600000 ? tr('Ativo no último dia', 'Active in the last day') : `${tr('Última atualização', 'Last update')} ${ago(updated)}`

  const field = (value = '') =>
    `<form id="syncForm"><label>${tr('Endereço do repositório', 'Repository address')}<input name="remote" value="${esc(value)}" required spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="${tr('usuario@servidor:sharingmd.git', 'user@host:sharingmd.git')}"></label><button class="primary" ${running ? 'disabled' : ''}>${icon('refresh-cw', 16)}<span>${value ? tr('Salvar e sincronizar', 'Save and sync') : tr('Conectar e sincronizar', 'Connect and sync')}</span></button></form>`
  function repositoryPanel() {
    const { remote } = ui.data.sync
    if (remote)
      return `<details class="panel content repository" data-key="repository"><summary>${icon('chevron-right', 15)}<span><strong>${tr('Repositório', 'Repository')}</strong><small>${esc(remote)}</small></span></summary>
        <p>${tr('Use um repositório privado só para o SharingMD. Ele recebe memórias, skills, configurações de MCP e a lista de dispositivos na branch main.', 'Use a private repository just for SharingMD. It receives memories, skills, MCP settings and the list of devices on the main branch.')}</p>${field(remote)}
        <small>${tr('Biblioteca neste dispositivo', 'Library on this device')}: <code>${esc(ui.data.library)}</code></small></details>`
    return `<section class="panel content setup" data-key="setup"><h2>${tr('Leve a biblioteca para outros dispositivos', 'Take your library to other devices')}</h2>
      <p>${tr('Seus dispositivos trocam dados só por um repositório Git privado seu. Logins ficam em cada dispositivo. Se você compartilhar um, só um acesso temporário e criptografado é enviado.', 'Your devices exchange data only through a private Git repository of yours. Logins stay on each device. If you share one, only temporary, encrypted access is sent.')}</p>
      <ol class="steps-list"><li><strong>${tr('Crie um repositório privado e vazio', 'Create an empty, private repository')}</strong><small>${tr('No GitHub, no GitLab ou no seu servidor. Use-o só para o SharingMD.', 'On GitHub, GitLab or your own server. Use it only for SharingMD.')}</small>
        <details class="raw"><summary>${tr('No seu servidor', 'On your own server')}</summary><span class="copyable"><code id="bare">git init --bare -b main ~/sharingmd.git</code>${button('copy:bare', tr('Copiar', 'Copy'), 'copy')}</span></details></li>
      <li><strong>${tr('Cole o endereço aqui', 'Paste its address here')}</strong>${field()}</li>
      <li><strong>${tr('Use o mesmo endereço nos outros dispositivos', 'Use the same address on your other devices')}</strong><small>${tr('Instale o SharingMD em cada um e sincronize.', 'Install SharingMD on each one and sync.')}</small></li></ol></section>`
  }
  const page = () => (ui.data.sync.remote || running ? statusPanel() + conflictPanel() + devicePanel() : (problem() ? statusPanel() : '')) + repositoryPanel()

  function mounted() {
    const form = $('#syncForm')
    if (form)
      form.onsubmit = async (event) => {
        event.preventDefault()
        const remote = form.elements.remote.value.trim()
        const current = ui.data.sync.remote
        if (
          current &&
          remote !== current &&
          !(await ask({
            title: tr('Trocar de repositório?', 'Change repositories?'),
            text: tr(`Este dispositivo deixa de sincronizar com ${current}. A biblioteca daqui se une à do novo repositório.`, `This device stops syncing with ${current}. Its library merges with the one in the new repository.`),
            confirm: tr('Trocar e sincronizar', 'Change and sync'),
            danger: false,
          }))
        )
          return
        run({ remote }).catch(failure)
      }
    const conflict = $('#conflictForm')
    if (conflict) {
      conflict.onchange = ({ target }) => {
        choices[target.name] = target.value
        ui.render()
      }
      conflict.onsubmit = (event) => {
        event.preventDefault()
        const keep = Object.fromEntries(versions.map(({ item, local, remote }) => [item, { keep: choices[item], local: local.version, remote: remote.version }]))
        run({ keep }).catch(failure)
      }
    }
    loadConflicts().catch(failure)
  }
  function keepAll(side) {
    for (const { item } of versions ?? []) choices[item] = side
    ui.render()
    for (const input of document.querySelectorAll('#conflictForm input')) input.checked = input.value === side
  }
  return { page, mounted, run, check, keepAll, problem, status, trigger, seen, get running() { return running }, get step() { return running ? step : null } }
}
