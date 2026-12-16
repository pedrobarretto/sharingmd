// Configuration lives in the library. Approval and credentials are separate, per-account records.
export function connectorCard(connection, run, refresh) {
  const { id, version, url, connected, requiresToken, vault } = connection
  const card = document.createElement('article')
  const details = document.createElement('details')
  const summary = document.createElement('summary')
  summary.textContent =
    id + (!connection.available ? ' · Suspenso' : connected ? ' · Autorizado' : ' · Disponível')
  const endpoint = document.createElement('p')
  endpoint.textContent = url
  const hint = document.createElement('small')
  hint.textContent = connected
    ? 'Desconectar remove a credencial e o acesso de todas as chaves a este servidor.'
    : 'Confira o endereço. O token fica criptografado nesta conta. Autorize só os servidores que você conhece.'
  const input = document.createElement('input')
  input.type = 'password'
  input.autocomplete = 'off'
  input.maxLength = 4096
  input.placeholder = requiresToken ? 'Token Bearer' : 'Token Bearer opcional'
  input.setAttribute('aria-label', input.placeholder + ' de ' + id)
  const button = document.createElement('button')
  button.type = 'button'
  button.className = connected ? 'cloud-danger' : 'cloud-primary'
  button.textContent = connected ? 'Desconectar' : 'Autorizar'
  if (!connected && requiresToken && !vault) {
    hint.textContent = 'Este servidor exige um token. O administrador ainda precisa configurar o cofre.'
    button.disabled = true
  }
  button.onclick = () => {
    if (connected) {
      if (confirm('Desconectar ' + id + ' de todos os acessos?')) run('disconnect', { id, version }, refresh)
      return
    }
    const token = input.value.trim()
    if (!token && requiresToken) return input.focus()
    input.value = ''
    run('connect', { id, version, token }, refresh)
  }
  details.append(summary, endpoint, hint)
  if (!connected && vault) details.append(input)
  details.append(button)
  details.ontoggle = () => {
    if (!details.open) input.value = ''
  }
  card.append(details)
  return card
}
