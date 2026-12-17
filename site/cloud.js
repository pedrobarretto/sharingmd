import { tr, locale } from './language.js'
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
    status(tr('Aguarde…', 'Please wait…'))
    try {
      const result = await request(action, input)
      if (current === generation && dialog.open) {
        status('')
        done(result)
      }
    } catch (error) {
      if (current === generation && dialog.open)
        status(error.message || tr('Não foi possível concluir. Atualize a lista antes de tentar novamente.', 'Couldn’t complete the request. Refresh the list before trying again.'))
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
      calls + (calls === 1 ? tr(' chamada', ' call') : tr(' chamadas', ' calls')),
      failures + (failures === 1 ? tr(' falha', ' failure') : tr(' falhas', ' failures')),
      Math.round(elapsed / calls) + tr(' ms em média', ' ms on average'),
    ].join(' · ')
  const category = (item) => ({ skills: 'Skill', mcps: tr('Servidor MCP', 'MCP server'), memories: tr('Memória', 'Memory') })[item.kind]
  function access(grant) {
    const card = element('article', '')
    const row = element('div', '', 'cloud-row')
    const name = element('strong', grant.name)
    const revoke = element('button', tr('Revogar', 'Revoke'), 'cloud-danger')
    revoke.setAttribute('aria-label', tr('Revogar acesso de ', 'Revoke access for ') + grant.name)
    revoke.onclick = () => {
      if (
        busy ||
        !confirm(tr('Revogar o acesso de ', 'Revoke access for ') + grant.name + tr('? A chave deixará de funcionar imediatamente.', '? The key will stop working immediately.'))
      )
        return
      run('revoke', { id: grant.id }, () => {
        card.remove()
        if (!$('cloudGrants').childElementCount) empty()
        status(tr('Acesso revogado.', 'Access revoked.'))
        $('refreshCloud').focus()
      })
    }
    const scope = element('details', '')
    const role = grant.role === 'editor' ? tr('Leitura e edição', 'Read and write') : tr('Somente leitura', 'Read only')
    const count = grant.items.length
    scope.append(element('summary', role + ' · ' + count + (count === 1 ? ' item' : tr(' itens', ' items'))))
    const usage = new Map((grant.usage || []).map((s) => [s.kind + '/' + s.id, s]))
    for (const item of grant.items) {
      const row = element('div', '', 'cloud-resource')
      const metrics = usage.get(item.kind + '/' + item.id)
      row.append(element('strong', category(item) + ' · ' + item.id))
      if (metrics) {
        const bar = element('meter', '')
        bar.max = grant.calls
        bar.value = metrics.calls
        bar.setAttribute('aria-label', tr('Chamadas de ', 'Calls by ') + item.id)
        row.append(bar, element('small', summary(metrics)))
      } else row.append(element('small', tr('Sem chamadas diretas', 'No direct calls')))
      scope.append(row)
    }
    row.append(name, revoke)
    card.append(row)
    if (!grant.calls) card.append(element('small', tr('Nenhuma chamada de ferramenta', 'No tool calls')))
    else
      card.append(
        element('strong', summary(grant), 'cloud-total'),
        element('small', tr('Última chamada em ', 'Last call on ') + new Date(grant.lastUsed).toLocaleString(locale)),
      )
    card.append(scope)
    return card
  }

  function empty() {
    $('cloudGrants').append(element('p', tr('Nenhum acesso ativo. Sua biblioteca continua privada.', 'No active access. Your library is private.')))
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
        status(tr('Crie uma memória ou skill na biblioteca online para compartilhar.', 'Create a memory or skill in your online library to share.'))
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
      tr('Gerar chave', 'Generate key') + (count ? ' · ' + count + (count === 1 ? ' item' : tr(' itens', ' items')) : '')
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
      status(tr('Chave copiada.', 'Key copied.'))
      $('copyKey').textContent = tr('Copiada', 'Copied')
    } catch {
      if (key !== secret.value) return
      secret.type = 'text'
      secret.select()
      status(tr('Copie a chave selecionada manualmente.', 'Copy the selected key manually.'))
    }
  }
  function clear() {
    secret.value = ''
    secret.type = 'password'
    $('copyKey').textContent = tr('Copiar chave', 'Copy key')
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
