import { serverMark } from './providers.js'
import { errorMessage, tr } from './language.js'

export const agentNames = { claude: 'Claude Code', codex: 'Codex' }

// MCP servers of the library, their logins, and everything the agents load on each device.
export function createServers(ui) {
  const { $, api, change, dialog, modal, ask, toast, patch, measure, working, esc, icon, logo, button, arrow } = ui
  const { ago, distance, format, tokens, plural } = ui
  const serverOf = (id) => ui.data.mcps.find((item) => item.id === id)
  const loginOf = (id) => ui.data.logins.find((login) => login.id === id)
  const listings = (id) => Object.values(ui.data.context).map((agent) => agent?.servers[id])
  const until = (time) =>
    Math.abs(time - Date.now()) < 20 * 3600000
      ? `${new Date(time).toLocaleTimeString(document.documentElement.lang, { hour: '2-digit', minute: '2-digit' })} (${distance(time)})`
      : `${format(time)} (${distance(time)})`

  // One short state for each server, and a sentence with what it means and what to do about it.
  function health(item) {
    const { id, config } = item
    const failed = listings(id).includes(false)
    if (config.type === 'stdio')
      return failed
        ? { tone: 'warn', label: tr('Não iniciou', 'Didn’t start'), text: tr('O comando não respondeu na última vez que um agente conectou. Confira se ele está instalado neste dispositivo.', 'The command didn’t answer the last time an agent connected. Check that it’s installed on this device.') }
        : { label: tr('Comando local', 'Local command'), text: tr('Cada agente executa este comando neste dispositivo.', 'Each agent runs this command on this device.') }
    if (config.tokenEnv)
      return { label: tr('Token em variável', 'Token in a variable'), text: tr(`O agente lê o token da variável ${esc(config.tokenEnv)} neste dispositivo.`, `The agent reads the token from ${esc(config.tokenEnv)} on this device.`) }
    const login = loginOf(id)
    if (!login)
      return { label: tr('Login em cada agente', 'Login in each agent'), text: tr('O SharingMD faz login para agentes que usam o gateway. No modo direto, cada agente guarda o próprio login.', 'SharingMD signs in for agents that use the gateway. In direct mode, each agent keeps its own login.'), outside: true }
    const from = esc(login.from ?? tr('outro dispositivo', 'another device'))
    const again = tr('Entrar de novo', 'Sign in again')
    switch (login.state) {
      case 'none':
        if (listings(id).some(Boolean))
          return { label: tr('Não pede login', 'No login needed'), text: tr('Este servidor responde sem login.', 'This server answers without a login.') }
        return failed
          ? { tone: 'warn', label: tr('Sem resposta', 'No answer'), text: tr('Não respondeu na última vez que um agente conectou. Se o servidor pede login, entre agora.', 'It didn’t answer the last time an agent connected. If the server asks for a login, sign in now.'), act: tr('Entrar', 'Sign in') }
          : { label: tr('Sem login salvo', 'No saved login'), text: tr('Se o servidor pedir login, entre uma vez para todos os agentes do gateway.', 'If the server asks for a login, sign in once for every agent on the gateway.'), act: tr('Entrar', 'Sign in') }
      case 'ready':
        if (login.paired)
          return { tone: 'good', label: tr('Login ativo', 'Signed in'), text: `${tr(`Compartilhado por ${from}. Só esse dispositivo pode enviar um novo acesso.`, `Shared by ${from}. Only that device can send new access.`)} ${login.expires ? tr(`O acesso atual vale até ${until(login.expires)}.`, `The current access lasts until ${until(login.expires)}.`) : ''} ${tr('Mantenha os dois sincronizando.', 'Keep both devices syncing.')}` }
        if (!login.expires)
          return { tone: 'good', label: tr('Login ativo', 'Signed in'), text: tr('O servidor não informou até quando este acesso vale.', 'The server didn’t say how long this access lasts.') }
        return login.renews
          ? { tone: 'good', label: tr('Login ativo', 'Signed in'), text: tr(`Renova sozinho. O acesso atual vale até ${until(login.expires)}.`, `Renews itself. The current access lasts until ${until(login.expires)}.`) }
          : { tone: ending(login) ? 'warn' : 'good', label: ending(login) ? tr('Termina em breve', 'Ending soon') : tr('Login ativo', 'Signed in'), text: tr(`Este login não se renova. Entre de novo até ${until(login.expires)}.`, `This login can’t renew itself. Sign in again by ${until(login.expires)}.`), act: ending(login) && again }
      case 'renews':
        return { tone: 'good', label: tr('Login ativo', 'Signed in'), text: login.refused ? tr('O servidor recusou o último acesso. A próxima chamada de um agente tenta renovar o login.', 'The server refused the last access. The next agent call tries to renew the login.') : tr(`O último acesso expirou ${ago(login.expires)}. A próxima chamada de um agente tenta renovar o login.`, `The last access expired ${ago(login.expires)}. The next agent call tries to renew the login.`) }
      case 'signin':
        return { tone: 'warn', label: tr('Entre de novo', 'Sign in again'), text: login.refused ? tr('O servidor deixou de aceitar este login.', 'The server stopped accepting this login.') : tr(`O acesso terminou ${ago(login.expires)} e este login não se renova.`, `Access ended ${ago(login.expires)} and this login can’t renew itself.`), act: again }
      case 'waiting':
        return { tone: 'warn', label: tr('Falta sincronizar', 'Sync needed'), text: `${login.expires && login.expires <= Date.now() ? tr(`O acesso compartilhado por ${from} expirou ${ago(login.expires)}.`, `The access shared by ${from} expired ${ago(login.expires)}.`) : tr(`O servidor deixou de aceitar o acesso compartilhado por ${from}.`, `The server stopped accepting the access shared by ${from}.`)} ${tr(`Sincronize ${from} e depois este dispositivo.`, `Sync ${from} first, then this device.`)}`, wait: true }
      case 'unavailable':
        return { tone: 'warn', label: tr('Login indisponível', 'Login unavailable'), text: tr('Não foi possível ler o login salvo. Se ele foi compartilhado com este dispositivo, sincronize e confira o arquivo da chave. Se não, saia e entre de novo.', 'Couldn’t read the saved login. If it was shared with this device, sync and check the key file. Otherwise, sign out and sign in again.') }
      default:
        return { tone: 'warn', label: tr('Entre de novo', 'Sign in again'), text: tr('A configuração mudou depois do login. O acesso salvo só vale para a anterior.', 'The settings changed after you signed in. The saved login only works with the previous ones.'), act: again }
    }
  }
  const ending = (login) => login.state === 'ready' && !login.renews && login.expires && login.expires - Date.now() < 86400000
  const chip = ({ tone = '', label }) => `<span class="badge ${tone}">${label}</span>`
  const address = ({ url, command, args = [] }) => url ?? [command, ...args].join(' ')
  const users = (id) => ui.data.agents.filter((agent) => agent.connected && agent.review?.servers.includes(id))

  const checks = new Map()
  const checking = new Set()
  const fingerprint = ({ id, version }) => JSON.stringify([
    version, loginOf(id), ui.data.agents.map((agent) => [agent.revision, agent.connected, ui.data.access[agent.id]]),
  ])
  function previous(item) {
    const result = checks.get(item.id)
    return result && result.key === fingerprint(item) && Date.now() - result.at < 300000 ? result : null
  }
  function route(id) {
    return users(id).find(({ review }) => review.activeGateway && review.gateway &&
      !review.changes.servers.some((entry) => entry.id === id))
  }
  function status(item) {
    const result = previous(item)
    if (checking.has(item.id)) return { label: tr('Verificando…', 'Checking…') }
    if (result) return result
    return health(item)
  }
  function serverRow(item) {
    const { id, config } = item
    const size = Math.max(0, ...listings(id).map((entry) => entry?.size ?? 0))
    return `<button class="row item server" data-key="mcps:${esc(id)}" data-action="server:${esc(id)}">${serverMark(item)}<div class="details"><strong>${esc(id)}</strong><small>${esc(address(config))}</small></div><span class="health">${chip(status(item))}</span><span class="users">${users(id).map((agent) => `<span title="${agent.name}">${logo(agent.id)}<span class="hidden">${agent.name}</span></span>`).join('')}</span><span class="tokens" title="${tr('Estimativa do espaço que as ferramentas ocupam no início de cada sessão', 'Estimated space its tools take at the start of each session')}">${size ? `${tokens(size)} tokens` : ''}</span>${arrow}</button>`
  }

  // Details of one server. It stays in step with the library while it is open.
  let current, listed
  function details(id) {
    const item = serverOf(id)
    if (!item) return `<p>${tr('Este servidor não está mais na biblioteca.', 'This server is no longer in the library.')}</p>`
    const { config } = item
    const state = health(item)
    const checked = previous(item)
    const active = checking.has(id)
    const login = loginOf(id)
    const saved = login && login.state !== 'none'
    const approved = route(id)
    const canTest = saved ? ['ready', 'renews'].includes(login.state) : approved
    const test = canTest
      ? `<button type="button" class="secondary" data-action="checkLogin:${esc(id)}" ${active ? 'disabled aria-busy="true"' : ''}>${icon('radio', 16)}<span>${active ? tr('Verificando…', 'Checking…') : tr('Testar conexão', 'Test connection')}</span></button>`
      : ''
    const agents = ui.data.agents.map((agent) => {
      const used = users(id).includes(agent)
      const entry = ui.data.context[agent.id]?.servers[id]
      const pending = agent.review?.changes.servers.some((entry) => entry.id === id)
      const text = agent.error ? tr('Revise a configuração do agente', 'Review the agent configuration')
        : !used ? tr('Não usa este servidor', 'Doesn’t use this server')
        : pending ? tr('Aguardando aprovação das mudanças', 'Waiting for change approval')
        : ui.data.context[agent.id]?.direct
          ? tr('Conexão direta', 'Direct connection')
          : entry
            ? `${plural(entry.tools, tr('ferramenta', 'tool'), tr('ferramentas', 'tools'))} · ${tokens(entry.size)} ${tr('tokens por sessão', 'tokens per session')}${entry.blocked ? ` · ${plural(entry.blocked, tr('bloqueada', 'blocked'), tr('bloqueadas', 'blocked'))}` : ''}`
            : entry === false
              ? tr('Sem resposta na última conexão', 'No answer in the last connection')
              : tr('Estimativa na próxima sessão', 'Estimated in its next session')
      return `<div class="line">${logo(agent.id)}<div class="details"><strong>${agent.name}</strong><small>${text}</small></div></div>`
    })
    const tools = Object.entries(listed ?? {}).sort((a, b) => b[1] - a[1])
    const largest = tools[0]?.[1] ?? 1
    const lines = config.type === 'http' ? [['URL', config.url], config.tokenEnv && [tr('Variável do token', 'Token variable'), config.tokenEnv]] : [[tr('Comando', 'Command'), address(config)], config.env?.length && [tr('Variáveis', 'Variables'), config.env.join(', ')]]
    return `<section class="state ${state.tone ?? ''}" data-key="login"><div class="state-line">${icon(state.tone === 'good' ? 'circle-check' : state.tone ? 'triangle-alert' : 'info', 18)}<div><strong>${state.label}</strong><p>${state.text}</p></div></div>
      ${login?.shared ? `<p class="aside">${icon('share-2', 15)}${tr('Compartilhamento ativado. O acesso criptografado é enviado quando você sincroniza.', 'Sharing is on. Encrypted access goes out when you sync.')}</p>` : ''}
      ${checked ? `<p class="aside ${checked.tone}" role="status">${icon(checked.tone === 'good' ? 'circle-check' : 'triangle-alert', 15)}${checked.text} · ${checked.ms} ms · ${ago(checked.at)}</p>` : ''}
      <div class="actions">${state.act ? button('signIn:' + id, state.act, 'log-in', 'primary') : ''}${state.wait ? button('sync', tr('Sincronizar', 'Sync'), 'refresh-cw', 'primary') : ''}${state.outside ? `<a class="secondary" href="#gateway">${tr('Abrir o Gateway', 'Open Gateway')}${arrow}</a>` : ''}${test}
      ${['ready', 'renews'].includes(login?.state) && !login.paired && !login.shared ? button('shareLogin:' + id, tr('Compartilhar login', 'Share login'), 'share-2') : ''}${login?.shared ? button('shareLogin:' + id, tr('Conectar outro dispositivo', 'Connect another device'), 'share-2') + button('unshareLogin:' + id, tr('Parar de compartilhar', 'Stop sharing')) : ''}${login?.state === 'none' ? button('pairLogin:' + id, tr('Usar login de outro dispositivo', 'Use a login from another device'), 'key-round') : ''}${saved ? button('logout:' + id, tr('Sair', 'Sign out'), 'log-out') : ''}</div></section>
    <section data-key="agents"><h3>${tr('Agentes', 'Agents')}</h3>${agents.join('')}</section>
    ${tools.length ? `<details class="tools" data-key="tools"><summary>${icon('chevron-right', 15)}${tr('Ferramentas', 'Tools')} <span class="count">${tools.length}</span></summary><small>${tr('Tamanho estimado de cada definição, em tokens. Bloqueie no Gateway as que você não usa.', 'Estimated size of each definition, in tokens. Block the ones you don’t use in Gateway.')}</small><ul>${tools.map(([name, size]) => `<li><code>${esc(name)}</code><i class="meter" data-size="${size / largest}"></i><span>${tokens(size)}</span></li>`).join('')}</ul></details>` : ''}
    <section data-key="settings"><h3>${tr('Configuração', 'Settings')}</h3><dl>${lines.filter(Boolean).map(([name, value]) => `<dt>${name}</dt><dd><code>${esc(value)}</code></dd>`).join('')}</dl></section>
    <div class="form-actions" data-key="foot">${button('remove:mcps:' + id, tr('Excluir', 'Delete'), 'trash-2', 'danger')}${button('edit:mcps:' + id, tr('Editar', 'Edit'), 'pencil')}</div>`
  }
  async function sheet(id) {
    current = id
    listed = null
    dialog(id, `<div id="server">${details(id)}</div>`, {
      sheet: true,
      label: `${serverMark(serverOf(id))}${esc(id)}`,
    })
    const known = await Promise.all(Object.keys(agentNames).map((key) => api('toolSizes', { key })))
    if (current !== id) return
    listed = Object.assign({}, ...known.map((sizes) => sizes[id]))
    update()
  }
  function update() {
    const root = $('#server', modal)
    if (!modal.open || !root) return
    patch(root, details(current))
    measure(root)
  }
  async function reload() {
    ui.data = await api('state')
    ui.render()
    update()
  }

  async function check(id) {
    const item = serverOf(id)
    if (!item || checking.has(id)) return
    const saved = ['ready', 'renews'].includes(loginOf(id)?.state)
    const agent = route(id)
    if (!saved) {
      if (!agent) return
      const destination = address(item.config)
      const scope = item.config.type === 'stdio'
        ? tr(`O teste inicia este comando local. Continue apenas se confiar nele.\n\n${destination}`, `This starts a local command. Continue only if you trust it.\n\n${destination}`)
        : tr(`O teste conecta ao servidor com as credenciais configuradas.\n\n${destination}`, `This connects to the server using the configured credentials.\n\n${destination}`)
      if (!(await ask({ title: tr(`Testar ${id} no ${agent.name}?`, `Test ${id} in ${agent.name}?`),
        text: scope + tr('\n\nO SharingMD lista as ferramentas sem chamar nenhuma.', '\n\nSharingMD lists tools without calling any.'),
        confirm: tr('Testar conexão', 'Test connection') }))) return
    }
    const start = performance.now()
    const key = fingerprint(item)
    checking.add(id)
    checks.delete(id)
    update()
    try {
      const result = saved ? await api('checkLogin', { id, url: item.config.url, details: true })
        : await api('probe', { agent: agent.id, id, version: item.version })
      const ok = result.status === 'verified'
      const message = {
        approval: tr('Revise e aplique a conexão em Agentes.', 'Review and apply this connection under Agents.'),
        environment: tr('Falta uma variável de ambiente neste dispositivo.', 'An environment variable is missing on this device.'),
        empty: tr('O servidor respondeu sem ferramentas disponíveis.', 'The server replied with no available tools.'),
      }
      const allowed = saved
        ? Object.entries(agentNames).filter(([key]) => result[key] != null).map(([key, name]) => `${name} · ${Number(result[key])}`)
        : [agent.name]
      const total = plural(Number(result.tools), tr('ferramenta', 'tool'), tr('ferramentas', 'tools'))
      const text = ok ? [total, ...allowed].join('  /  ')
        : message[result.error ?? result.status] ?? tr('O servidor não listou ferramentas. Confira a configuração e o acesso.', 'No tools returned. Check the settings and access.')
      checks.set(id, { key, at: Date.now(), ms: Math.round(performance.now() - start), text,
        tone: ok ? 'good' : 'warn', label: ok ? tr('Verificado', 'Verified') : tr('Revisar', 'Needs review') })
    } finally {
      checking.delete(id)
      if (ui.data) {
        ui.render()
        update()
      }
    }
  }

  const problems = (id, host) => ({
    approval: tr('Este servidor mudou depois que você o aprovou. Aprove a mudança em Agentes e entre de novo.', 'This server changed after you approved it. Approve the change under Agents, then sign in again.'),
    storage: tr('Não foi possível salvar o login. Confira se você é o dono da pasta ~/.sharingmd/oauth e tente de novo.', 'Couldn’t save the login. Check that you own the ~/.sharingmd/oauth folder, then try again.'),
    issuer: `${tr('Este servidor faz login em outro endereço. Confirme esse endereço com o provedor e execute no terminal:', 'This server signs people in at another address. Confirm that address with the provider, then run this in your terminal:')} <code>sharingmd oauth login ${esc(id)} https://…</code>`,
    timeout: tr('O prazo de três minutos acabou. Tente de novo.', 'The three minutes ran out. Try again.'),
    denied: tr('A autorização foi recusada ou voltou incompleta. Nada foi salvo.', 'The request was declined or came back incomplete. Nothing was saved.'),
    exchange: tr(`${esc(host)} não concluiu o login. Tente de novo.`, `${esc(host)} didn’t finish the sign-in. Try again.`),
    token: tr('O SharingMD não conseguiu usar o login enviado pelo servidor. Nada foi salvo. Se continuar, fale com o provedor.', 'SharingMD couldn’t use the login the server sent. Nothing was saved. If it keeps happening, contact the provider.'),
    oauth: tr('Não foi possível iniciar o login. Confira se o servidor está no ar. Se estiver, pergunte ao provedor se ele aceita o registro automático de aplicativos.', 'Couldn’t start the sign-in. Check that the server is online. If it is, ask the provider whether it accepts automatic app registration.'),
  })
  // The return address only works on the computer that runs SharingMD. Say so before it fails.
  const elsewhere = () => (ui.data.os === 'darwin') !== /Mac/.test(navigator.platform)
  async function signIn(id) {
    const { url } = serverOf(id).config
    const { host } = new URL(url)
    if (
      loginOf(id)?.shared &&
      !(await ask({
        title: tr('Entrar de novo encerra o compartilhamento', 'Signing in again stops sharing'),
        text: tr('Isso encerra o compartilhamento atual. Para os outros dispositivos voltarem a ter acesso, compartilhe o novo login e sincronize.', 'This stops the current sharing. To give your other devices access again, share the new login and sync.'),
        confirm: tr('Entrar de novo', 'Sign in again'),
      }))
    )
      return
    dialog(tr(`Entrar em ${id}`, `Sign in to ${id}`), '<div id="signin"></div>')
    const root = $('#signin', modal)
    const alive = () => modal.open && root.isConnected
    const show = (state, title, text, actions = '') =>
      patch(
        root,
        `<div class="handshake" data-state="${state}" aria-hidden="true"><img src="/icon.svg" width="34" height="34" alt=""><i></i><span class="seal">${icon(state === 'failed' ? 'x' : 'check', 15)}</span><i></i>${serverMark(serverOf(id))}</div>
        <div role="status"><h3>${title}</h3><p>${text}</p></div><div class="actions">${actions}</div>`,
      )
    const failed = (code) => show('failed', tr('O login não foi concluído', 'The sign-in didn’t finish'), problems(id, host)[code] ?? problems(id, host).oauth, button('signIn:' + id, tr('Tentar de novo', 'Try again'), 'refresh-cw', 'primary'))
    let pending = true
    modal.addEventListener('close', () => pending && api('cancelLogin', { id }).catch(() => {}), { once: true })
    show('starting', tr('Preparando o login…', 'Preparing the sign-in…'), tr(`Pedindo a página de login a ${esc(host)}.`, `Asking ${esc(host)} for its sign-in page.`))
    try {
      const { authorize, error } = await api('login', { id, url })
      if (!alive()) return
      if (error) return failed(error)
      const provider = new URL(authorize).host
      show(
        'ready',
        tr('Continue no navegador', 'Continue in your browser'),
        `${tr(`Confira se o endereço é <strong>${esc(provider)}</strong> e leia as permissões antes de aceitar. O link vale por três minutos.`, `Check that the address is <strong>${esc(provider)}</strong> and read the permissions before you accept. The link works for three minutes.`)}${elsewhere() ? `</p><p class="aside warn">${icon('triangle-alert', 15)}<span>${tr(`Para concluir, abra um navegador em ${esc(ui.data.machine)}. Se você abriu o painel por SSH, entre pelo SharingMD do seu computador e compartilhe o login com ${esc(ui.data.machine)}.`, `To finish, open a browser on ${esc(ui.data.machine)}. If you opened the dashboard over SSH, sign in through SharingMD on your own computer and share the login with ${esc(ui.data.machine)}.`)}</span>` : ''}`,
        `<a class="primary" id="authorize" href="${esc(authorize)}" target="_blank" rel="noopener noreferrer"><span>${tr(`Continuar em ${esc(provider)}`, `Continue to ${esc(provider)}`)}</span>${icon('arrow-up-right', 16)}</a>`,
      )
      $('#authorize', root).focus()
      $('#authorize', root).onclick = () =>
        setTimeout(() => alive() && show('waiting', tr('Esperando sua autorização…', 'Waiting for your approval…'), tr('Conclua na outra aba. Esta janela se atualiza sozinha.', 'Finish in the other tab. This window updates by itself.'), button('signIn:' + id, tr('Abrir de novo', 'Open again'), 'refresh-cw')))
      const result = await api('loginResult', { id })
      pending = false
      if (!alive()) return
      if (result.error) return result.error === 'cancelled' ? undefined : failed(result.error)
      show('waiting', tr('Login salvo. Verificando a conexão…', 'Signed in. Checking the connection…'), tr('Pedindo a lista de ferramentas ao servidor.', 'Asking the server for its tools.'))
      const { status } = await api('checkLogin', { id, url }).catch(() => ({}))
      await reload()
      if (!alive()) return
      show(
        'done',
        status === 'verified' ? tr('Tudo pronto', 'You’re signed in') : tr('Login salvo, mas sem ferramentas', 'Signed in, but no tools yet'),
        status === 'verified'
          ? tr('A conexão funciona. Reinicie os agentes que já estavam abertos para usá-la.', 'The connection works. Restart any agents that were already open to use it.')
          : tr('O servidor não listou ferramentas. Confira se ele está no ar e verifique a conexão de novo.', 'The server didn’t list any tools. Check that it’s online, then check the connection again.'),
        button('server:' + id, tr('Ver servidor', 'View server')) + button('close', tr('Concluir', 'Done'), null, 'primary'),
      )
      $('.primary', root)?.focus()
    } catch (error) {
      pending = false
      if (alive()) throw error
    }
  }

  function share(id) {
    const login = loginOf(id)
    const steps = (file) => `<ol class="steps-list"><li><strong>${tr('Sincronize este dispositivo.', 'Sync this device.')}</strong> ${button('sync', tr('Sincronizar', 'Sync'), 'refresh-cw')}</li>
      <li><strong>${tr('Copie o arquivo da chave para cada dispositivo por um canal privado.', 'Copy the key file to each device through a private channel.')}</strong><small>${tr('Por exemplo, com scp, uma vez por dispositivo. Nunca envie pelo Git nem por mensagem: a chave vale como uma senha.', 'For example, with scp, once per device. Never send it through Git or chat: the key works like a password.')}</small><span class="copyable"><code id="keyFile">${esc(file)}</code>${button('copy:keyFile', tr('Copiar', 'Copy'), 'copy')}</span></li>
      <li><strong>${tr('No outro dispositivo, sincronize e use a chave.', 'On the other device, sync and use the key.')}</strong><small>${tr(`Abra ${esc(id)} em Servidores MCP e escolha “Usar login de outro dispositivo”.`, `Open ${esc(id)} under MCP servers and choose “Use a login from another device”.`)}</small></li></ol>`
    const title = tr(`Compartilhar o login de ${id}`, `Share the login for ${id}`)
    const start = async () => {
      // An access that ended is no use to the other devices. Checking the connection renews it.
      if (login.state === 'renews') await api('checkLogin', { id, url: serverOf(id).config.url })
      const { keyFile } = await api('shareLogin', { id, url: serverOf(id).config.url })
      ui.data = await api('state')
      ui.render()
      dialog(title, steps(keyFile) + `<div class="form-actions">${button('server:' + id, tr('Concluir', 'Done'), null, 'primary')}</div>`)
    }
    if (login.shared) return start()
    dialog(
      title,
      `<p>${tr('Seus outros dispositivos usam este login sem entrar de novo. Ao sincronizar, o repositório Git recebe um acesso temporário e criptografado. O segredo que renova o login nunca sai deste dispositivo.', 'Your other devices use this login without signing in again. When you sync, your Git repository gets temporary, encrypted access. The secret that renews the login never leaves this device.')}</p>
      <ul class="facts"><li>${icon('refresh-cw', 16)}<span>${login.renews ? tr('Só este dispositivo pode renovar o login. Se ele ficar desligado ou sem sincronizar, os outros perdem o acesso quando o atual expirar.', 'Only this device can renew the login. If it stays off or doesn’t sync, the others lose access when the current one expires.') : `${tr('Este login não se renova.', 'This login can’t renew itself.')} ${login.expires ? tr(`Os outros dispositivos perdem o acesso ${distance(login.expires)}.`, `Your other devices lose access ${distance(login.expires)}.`) : tr('Os outros dispositivos perdem o acesso quando ele expirar.', 'Your other devices lose access when it expires.')}`}</span></li>
      <li>${icon('key-round', 16)}<span>${tr('Quem tiver a biblioteca e a chave usa esta conta. O Git guarda versões antigas: para cortar o acesso, revogue também no provedor.', 'Anyone with the library and the key can use this account. Git keeps older versions, so revoke access with the provider too when you need to cut it off.')}</span></li></ul>
      <div class="form-actions">${button('close', tr('Cancelar', 'Cancel'))}<button class="primary" id="startSharing">${icon('share-2', 16)}<span>${tr('Compartilhar', 'Share')}</span></button></div>`,
    )
    $('#startSharing', modal).onclick = () => working(start).catch(ui.failure)
  }
  function pair(id) {
    dialog(
      tr('Usar login de outro dispositivo', 'Use a login from another device'),
      `<form id="editForm"><p>${tr(`No dispositivo que já tem o login, abra ${esc(id)}, escolha “Compartilhar login” e sincronize. Copie o arquivo da chave para ${esc(ui.data.machine)} por um canal privado. Depois, sincronize aqui e informe o caminho dele.`, `On the device that already has the login, open ${esc(id)}, choose “Share login” and sync. Copy the key file to ${esc(ui.data.machine)} through a private channel. Then sync here and enter its path.`)}</p>
      <label>${tr('Caminho do arquivo da chave', 'Path to the key file')}<input name="key" required autocomplete="off" spellcheck="false" placeholder="/home/ana/${esc(id)}.key"></label>
      <small>${tr('Só o seu usuário pode ter acesso ao arquivo. Se for preciso, use <code>chmod 600</code>.', 'Only your user may have access to the file. If needed, use <code>chmod 600</code>.')}</small>
      <div class="form-actions">${button('server:' + id, tr('Voltar', 'Back'))}<button class="primary">${tr('Usar login', 'Use login')}</button></div></form>`,
    )
    $('#editForm', modal).onsubmit = (event) => {
      event.preventDefault()
      const key = event.target.elements.key.value.trim()
      working(async () => {
        await api('pairLogin', { id, key })
        await reload()
        toast(tr('Login compartilhado pronto. Reinicie os agentes que já estavam abertos.', 'Shared login ready. Restart any agents that were already open.'))
        await sheet(id)
      }, event.submitter).catch(ui.failure)
    }
  }

  // Everything the agents load on each device, including servers added outside SharingMD.
  // Other devices publish their lists through Git. Their removals wait for that device's next sync.
  let statuses = null
  let tab
  const statusLabels = {
    'signed-out': [tr('Login necessário', 'Sign-in needed'), 'warn'],
    connected: [tr('Login informado', 'Login detected'), 'good'],
    failed: [tr('Falha ao conectar', 'Connection failed'), 'warn'],
    unknown: [tr('Login não informado', 'Login unknown'), ''],
    unavailable: [tr('CLI não encontrada', 'CLI not found'), ''],
  }
  function installedRow(server, actions, extra = '') {
    const where = server.project ? tr(`Projeto ${server.project}`, `Project ${server.project}`) : tr('Todos os projetos', 'All projects')
    return `<div class="row installed" data-key="${esc([server.agent, server.project, server.name].join('/'))}">${serverMark({ id: server.name, config: { url: server.summary } })}<div class="details"><strong>${esc(server.name)}</strong><small>${agentNames[server.agent]} · ${esc(where)}${server.enabled ? '' : tr(' · Desativado', ' · Disabled')}</small><small class="address" title="${esc(server.summary)}">${esc(server.summary)}</small></div>${extra}${actions}</div>`
  }
  function installed() {
    const { data } = ui
    const { servers = [], errors = [] } = data.installed ?? {}
    const importable = new Set(data.servers.filter((s) => !s.error).map((s) => s.key + '/' + s.id))
    const devices = [{ ...data.device, name: data.device?.name ?? data.machine, here: true, servers }, ...data.devices]
    const chosen = devices.find((device) => device.id === tab) ?? devices[0]
    const position = data.devices.indexOf(chosen)
    const rows = chosen.servers.map((server, index) => {
      if (server.managed) return { managed: true, html: installedRow(server, `<span class="badge">${tr('Gerenciado pelo SharingMD', 'Managed by SharingMD')}</span>`) }
      if (!chosen.here)
        return { html: installedRow(server, server.pending ? `<span class="badge warn">${tr('Remoção pendente', 'Removal pending')}</span>` : button(`requestRemoval:${position}:${index}`, tr('Remover', 'Remove'), 'trash-2', 'danger')) }
      const [label, tone] = (server.remote && statusLabels[statuses?.[[server.agent, server.project ?? '', server.name].join('/')]]) || []
      const review = !server.project && importable.has(server.agent + '/' + server.name) ? button(`preview:${server.agent}:${server.name}`, tr('Adicionar à biblioteca', 'Add to library'), 'plus') : ''
      return { html: installedRow(server, review + button('uninstall:' + index, tr('Remover', 'Remove'), 'trash-2', 'danger'), label ? `<span class="badge ${tone}">${label}</span>` : '') }
    })
    const own = rows.filter((row) => !row.managed)
    const managed = rows.filter((row) => row.managed)
    const refused = (chosen.results ?? []).filter((result) => result.status === 'failed').slice(0, 3)
    const count = ({ servers }) => servers.filter((server) => !server.managed).length
    return `<section class="panel installed-panel" data-key="installed"><div class="panel-head"><div><h2>${tr('Instalados nos agentes', 'Installed in your agents')}</h2><small>${tr('Tudo o que o Claude Code e o Codex carregam, inclusive o que você adicionou fora do SharingMD.', 'Everything Claude Code and Codex load, including what you added outside SharingMD.')}</small></div>${chosen.here && servers.some((server) => server.remote && !server.managed) ? button('checkInstalled', tr('Verificar logins', 'Check logins'), 'refresh-cw') : ''}</div>
      ${devices.length > 1 ? `<div class="tabs" role="tablist" aria-label="${tr('Dispositivos', 'Devices')}">${devices.map((device) => `<button role="tab" aria-selected="${device === chosen}" tabindex="${device === chosen ? 0 : -1}" data-action="deviceTab:${esc(device.id)}">${icon(device.os === 'darwin' ? 'laptop' : 'monitor', 15)}<span>${esc(device.name)}</span><span class="count">${count(device)}</span></button>`).join('')}</div>` : ''}
      <div data-key="${esc('device:' + chosen.id)}" class="installed-list">${errors.length && chosen.here ? errors.map((e) => `<div class="row"><small>${esc(errorMessage(e.error))}</small></div>`).join('') : ''}
      ${refused.map((result) => `<div class="row alert">${icon('triangle-alert', 17)}<div class="details"><strong>${tr(`${esc(result.name)} não foi removido`, `${esc(result.name)} wasn’t removed`)}</strong><small>${esc(errorMessage(result.reason ?? ''))}</small></div></div>`).join('')}
      ${own.map((row) => row.html).join('') || `<div class="row"><small>${tr('Nenhum MCP além do SharingMD.', 'No MCP servers besides SharingMD.')}</small></div>`}
      ${managed.length ? `<details class="managed"><summary>${icon('chevron-right', 15)}${plural(managed.length, tr('conexão gerenciada pelo SharingMD', 'connection managed by SharingMD'), tr('conexões gerenciadas pelo SharingMD', 'connections managed by SharingMD'))}</summary>${managed.map((row) => row.html).join('')}</details>` : ''}
      ${chosen.here ? '' : `<p class="foot-note">${tr(`Último inventário de ${esc(chosen.name)} · ${ago(chosen.updated)}. As remoções dependem da próxima sincronização.`, `Last inventory from ${esc(chosen.name)} · ${ago(chosen.updated)}. Removals take effect on its next sync.`)}</p>`}</div></section>`
  }

  async function handle(action, key, id) {
    switch (action) {
      case 'server':
        return sheet(key)
      case 'signIn':
        return signIn(key)
      case 'checkLogin':
        return working(() => check(key))
      case 'shareLogin':
        return share(key)
      case 'pairLogin':
        return pair(key)
      case 'unshareLogin':
        if (
          !(await ask({
            title: tr('Parar de compartilhar este login?', 'Stop sharing this login?'),
            text: tr('Os outros dispositivos perdem o acesso depois que você sincronizar este e, em seguida, cada um deles. O histórico do Git pode guardar um acesso ainda válido: para cortá-lo já, revogue no provedor.', 'Your other devices lose access once you sync this device and then each of them. The Git history may keep an access that still works, so revoke it with the provider to cut it off now.'),
            confirm: tr('Parar de compartilhar', 'Stop sharing'),
          }))
        )
          return
        await api('unshareLogin', { id: key })
        await reload()
        return toast(tr('Compartilhamento encerrado. Sincronize para remover a cópia atual.', 'Sharing stopped. Sync to remove the current copy.'))
      case 'logout':
        if (
          !(await ask({
            title: tr(`Sair de ${key}?`, `Sign out of ${key}?`),
            text: (loginOf(key)?.shared ? tr('O compartilhamento também termina quando você sincronizar. ', 'Sharing also stops once you sync. ') : '') + tr('Os agentes deste dispositivo ficam sem este servidor. Sair não revoga o acesso no provedor.', 'Agents on this device lose this server. Signing out doesn’t revoke the access with the provider.'),
            confirm: tr('Sair', 'Sign out'),
          }))
        )
          return
        await api('logout', { id: key })
        await reload()
        return toast(tr('Login removido deste dispositivo.', 'Login removed from this device.'))
      case 'deviceTab':
        tab = key
        return ui.render()
      case 'preview':
        return ui.editor('mcps', null, { id, ...(await api('preview', { key, id })) })
      case 'checkInstalled':
        await working(async () => (statuses = await api('installedStatus')))
        ui.render()
        return toast(tr('Logins verificados.', 'Logins checked.'))
      case 'requestRemoval': {
        const device = ui.data.devices[Number(key)]
        const server = device.servers[Number(id)]
        if (
          !(await ask({
            title: tr(`Remover ${server.name} de ${device.name}?`, `Remove ${server.name} from ${device.name}?`),
            text: tr(`O pedido sai na sua próxima sincronização. Quando ${device.name} sincronizar, salva um backup e remove o servidor do ${agentNames[server.agent]}.`, `The request goes out with your next sync. When ${device.name} syncs, it saves a backup and removes the server from ${agentNames[server.agent]}.`),
            confirm: tr('Pedir remoção', 'Request removal'),
          }))
        )
          return
        return change(
          'requestRemoval',
          { device: device.id, agent: server.agent, name: server.name, project: server.project },
          tr(`Pedido salvo. Sincronize para enviá-lo a ${device.name}.`, `Request saved. Sync to send it to ${device.name}.`),
          () => ({ label: tr('Sincronizar', 'Sync'), action: () => ui.handle('sync') }),
        )
      }
      case 'uninstall': {
        const server = ui.data.installed.servers[Number(key)]
        const agent = agentNames[server.agent]
        if (
          !(await ask({
            title: tr(`Remover ${server.name} do ${agent}?`, `Remove ${server.name} from ${agent}?`),
            text: `${server.project ? tr(`Vale para o projeto ${server.project}. `, `Applies to the project ${server.project}. `) : ''}${tr('O SharingMD salva um backup da configuração. O agente guarda logins já feitos até você revogá-los no serviço.', 'SharingMD backs up the settings. The agent keeps existing logins until you revoke them in the service.')}`,
            confirm: tr('Remover', 'Remove'),
          }))
        )
          return
        return change(
          'removeInstalled',
          { agent: server.agent, name: server.name, project: server.project, fingerprint: server.fingerprint },
          tr(`${server.name} removido. Reinicie o ${agent}.`, `${server.name} removed. Restart ${agent}.`),
        )
      }
      default:
        return false
    }
  }
  return { health, serverRow, installed, handle, show: (id) => (tab = id) }
}
