import { connectorCard } from './connector-access.js'
export function mountCloud(request) {
  const dialog = document.querySelector('#cloud')
  const $ = (id) => dialog.querySelector('#' + id)
  const form = $('cloudForm')
  const secret = $('cloudKey')
  const status = (text) => {
    $('cloudStatus').textContent = text
  }
  let items = []
  let busy = false
  let generation = 0

  function screen(id) {
    for (const section of ['cloudList', 'cloudForm', 'cloudIssued']) $(section).hidden = id !== section
    secret.value = ''
    $('cloudConfig').open = id === 'cloudIssued'
    status('')
    dialog.scrollTop = 0
  }

  async function run(action, input, done) {
    if (busy) return
    const current = generation
    busy = true
    dialog.setAttribute('aria-busy', 'true')
    status('Aguarde…')
    try {
      const result = await request(action, input)
      if (current === generation && dialog.open) {
        status('')
        done(result)
      }
    } catch (error) {
      if (current === generation && dialog.open)
        status(error.message || 'Não foi possível concluir. Atualize a lista antes de tentar novamente.')
    } finally {
      if (current === generation) {
        busy = false
        dialog.removeAttribute('aria-busy')
      }
    }
  }

  function element(tag, text, className) {
    const el = document.createElement(tag)
    el.textContent = text
    if (className) el.className = className
    return el
  }

  const summary = ({ calls, failures, elapsed }) =>
    [
      calls + (calls === 1 ? ' chamada' : ' chamadas'),
      failures + (failures === 1 ? ' falha' : ' falhas'),
      Math.round(elapsed / calls) + ' ms em média',
    ].join(' · ')
  const category = (item) => ({ skills: 'Skill', mcps: 'Servidor MCP', memories: 'Memória' })[item.kind]
  function access(grant) {
    const card = element('article', '')
    const row = element('div', '', 'cloud-row')
    const name = element('strong', grant.name)
    const revoke = element('button', 'Revogar', 'cloud-danger')
    revoke.setAttribute('aria-label', 'Revogar acesso de ' + grant.name)
    revoke.onclick = () => {
      if (
        busy ||
        !confirm('Revogar o acesso de ' + grant.name + '? A chave deixará de funcionar imediatamente.')
      )
        return
      run('revoke', { id: grant.id }, () => {
        card.remove()
        if (!$('cloudGrants').childElementCount) empty()
        status('Acesso revogado.')
        $('refreshCloud').focus()
      })
    }
    const scope = element('details', '')
    const role = grant.role === 'editor' ? 'Leitura e edição' : 'Somente leitura'
    const count = grant.items.length
    scope.append(element('summary', role + ' · ' + count + (count === 1 ? ' item' : ' itens')))
    const usage = new Map((grant.usage || []).map((s) => [s.kind + '/' + s.id, s]))
    for (const item of grant.items) {
      const row = element('div', '', 'cloud-resource')
      const metrics = usage.get(item.kind + '/' + item.id)
      row.append(element('strong', category(item) + ' · ' + item.id))
      if (metrics) {
        const bar = element('meter', '')
        bar.max = grant.calls
        bar.value = metrics.calls
        bar.setAttribute('aria-label', 'Chamadas de ' + item.id)
        row.append(bar, element('small', summary(metrics)))
      } else row.append(element('small', 'Sem chamadas diretas'))
      scope.append(row)
    }
    row.append(name, revoke)
    card.append(row)
    if (!grant.calls) card.append(element('small', 'Nenhuma chamada de ferramenta'))
    else
      card.append(
        element('strong', summary(grant), 'cloud-total'),
        element('small', 'Última chamada em ' + new Date(grant.lastUsed).toLocaleString('pt-BR')),
      )
    card.append(scope)
    return card
  }

  function empty() {
    $('cloudGrants').append(element('p', 'Nenhum acesso ativo. Sua biblioteca continua privada.'))
  }
  function load() {
    if (busy) return
    screen('cloudList')
    $('newGrant').disabled = true
    $('cloudGrants').replaceChildren()
    run('grants', {}, (result) => {
      const connections = result.connections ?? []
      items = [...result.items, ...connections.filter((item) => item.connected && item.available)]
      $('cloudConnections').hidden = !connections.length
      $('cloudConnectors').replaceChildren(
        ...connections.map((c) => connectorCard(c, run, () => queueMicrotask(load))),
      )
      $('cloudGrants').replaceChildren(...result.grants.map(access))
      if (!result.grants.length) empty()
      $('newGrant').disabled = !items.length
      if (!items.length && !connections.length)
        status('Crie uma memória ou skill na biblioteca online para compartilhar.')
    })
  }
  function selected() {
    return [...$('cloudItems').querySelectorAll('input:checked')].map((input) => {
      const { id, kind, version } = items[Number(input.value)]
      return { id, kind, version }
    })
  }
  $('newGrant').onclick = () => {
    if (busy) return
    screen('cloudForm')
    $('cloudConnectors').replaceChildren()
    form.reset()
    $('cloudItems').replaceChildren(
      ...items.map((item, index) => {
        const label = element('label', '')
        const input = document.createElement('input')
        input.type = 'checkbox'
        input.value = index
        const title = element('span', item.title)
        title.append(element('small', category(item) + ' · ' + item.id))
        label.append(input, title)
        return label
      }),
    )
    form.oninput()
    form.elements.label.focus()
  }
  form.oninput = () => {
    const canEdit = form.elements.namedItem('role').value === 'editor'
    for (const input of $('cloudItems').querySelectorAll('input')) {
      if (items[Number(input.value)].kind !== 'mcps') continue
      input.disabled = !canEdit
      if (!canEdit) input.checked = false
    }
    const count = selected().length
    $('cloudWarning').hidden = form.elements.namedItem('role').value !== 'editor'
    $('issueGrant').disabled = !count || !form.elements.label.value.trim()
    $('issueGrant').textContent =
      'Gerar chave' + (count ? ' · ' + count + (count === 1 ? ' item' : ' itens') : '')
  }
  form.onsubmit = (event) => {
    event.preventDefault()
    const name = form.elements.label.value.trim()
    const role = form.elements.namedItem('role').value
    run('grant', { name, role, items: selected() }, ({ key }) => {
      screen('cloudIssued')
      secret.value = key
      $('copyKey').focus()
    })
  }
  $('copyKey').onclick = async () => {
    const key = secret.value
    if (!key) return
    try {
      await navigator.clipboard.writeText(key)
      if (key !== secret.value) return
      status('Chave copiada.')
      $('copyKey').textContent = 'Copiada'
    } catch {
      if (key !== secret.value) return
      secret.type = 'text'
      secret.select()
      status('Copie a chave selecionada manualmente.')
    }
  }
  function clear() {
    secret.value = ''
    secret.type = 'password'
    $('copyKey').textContent = 'Copiar chave'
  }
  $('finishGrant').onclick = () => {
    clear()
    load()
    $('refreshCloud').focus()
  }
  $('cancelGrant').onclick = $('refreshCloud').onclick = load
  $('closeCloud').onclick = () => {
    clear()
    dialog.close()
  }
  dialog.oncancel = clear
  dialog.onkeydown = (event) => event.stopPropagation()
  dialog.onclose = () => {
    generation++
    busy = false
    clear()
    items = []
    $('cloudConnectors').replaceChildren()
    form.reset()
    $('cloudItems').replaceChildren()
    $('cloudGrants').replaceChildren()
    dialog.removeAttribute('aria-busy')
  }
  window.addEventListener('pagehide', () => {
    clear()
    dialog.close()
  })
  document.querySelector('#openCloud').onclick = () => {
    dialog.showModal()
    load()
  }
  window.lucide.createIcons()
}
