import { tr } from './language.js'
// Configuration lives in the library. Approval and credentials are separate, per-account records.
export function connectorCard(connection, run, refresh) {
  const { id, version, url, connected, requiresToken, vault } = connection
  const card = document.createElement('article')
  const details = document.createElement('details')
  const summary = document.createElement('summary')
  summary.textContent =
    id + (!connection.available ? tr(' · Suspenso', ' · Suspended') : connected ? tr(' · Autorizado', ' · Authorized') : tr(' · Disponível', ' · Available'))
  const endpoint = document.createElement('p')
  endpoint.textContent = url
  const hint = document.createElement('small')
  hint.textContent = connected
    ? tr('Desconectar remove a credencial e o acesso de todas as chaves a este servidor.', 'Disconnecting removes the credential and revokes all keys’ access to this server.')
    : tr('Confira o endereço. O token fica criptografado nesta conta. Autorize só os servidores que você conhece.', 'Check the address. This account stores the token encrypted. Only authorize servers you trust.')
  const input = document.createElement('input')
  input.type = 'password'
  input.autocomplete = 'off'
  input.maxLength = 4096
  input.placeholder = requiresToken ? tr('Token Bearer', 'Bearer token') : tr('Token Bearer opcional', 'Optional bearer token')
  input.setAttribute('aria-label', input.placeholder + tr(' de ', ' of ') + id)
  const button = document.createElement('button')
  button.type = 'button'
  button.className = connected ? 'cloud-danger' : 'cloud-primary'
  button.textContent = connected ? tr('Desconectar', 'Disconnect') : tr('Autorizar', 'Authorize')
  if (!connected && requiresToken && !vault) {
    hint.textContent = tr('Este servidor exige um token. O administrador ainda precisa configurar o cofre.', 'This server requires a token. The administrator still needs to set up the vault.')
    button.disabled = true
  }
  button.onclick = () => {
    if (connected) {
      if (confirm(tr('Desconectar ', 'Disconnect ') + id + tr(' de todos os acessos?', ' from all access grants?'))) run('disconnect', { id, version }, refresh)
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
