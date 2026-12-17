import { errorMessage, tr, locale, languagePicker, localizePage } from './language.js'
import { mountCloud } from './cloud.js'
import { ptBR } from './pt-BR.js'
const { installAndOpen, instructions } = await import(locale === 'pt-BR' ? './setup-pt.js' : './setup.js')

const $ = (selector) => document.querySelector(selector)
const message = (text) => ($('#status').textContent = text)
function script(src, key) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script')
    if (key) el.dataset.clerkPublishableKey = key
    el.crossOrigin = 'anonymous'
    el.src = src
    el.onload = resolve
    el.onerror = reject
    document.head.append(el)
  })
}

async function initialize() {
  localizePage()
  $('#landingHeader .appearance').before(languagePicker())
  window.lucide.createIcons()
  const config = await fetch('/api/auth')
  if (!config.ok) throw Error(tr('Login indisponível', 'Sign-in unavailable'))
  const { issuer, key } = await config.json()
  await script(issuer + '/npm/@clerk/ui@1/dist/ui.browser.js')
  await script(issuer + '/npm/@clerk/clerk-js@6/dist/clerk.browser.js', key)
  const clerk = window.Clerk
  await clerk.load({
    localization: locale === 'pt-BR' ? ptBR : undefined,
    appearance: {
      elements: {
        socialButtonsBlockButton: { color: 'var(--ink)', minHeight: '40px' },
        formButtonPrimary: { minHeight: '40px' },
        card: { padding: '1.6rem' },
        cardBox: { width: 'min(400px, 90vw)', maxWidth: '100%' },
      },
      variables: {
        colorPrimary: 'var(--sharing-accent)',
        colorPrimaryForeground: 'var(--paper)',
        colorForeground: 'var(--ink)',
        colorNeutral: 'var(--ink)',
        colorBackground: 'var(--surface)',
        colorInput: 'var(--paper)',
        colorInputForeground: 'var(--ink)',
        colorMuted: 'var(--paper)',
        colorMutedForeground: 'var(--muted)',
        colorBorder: 'var(--ink)',
        colorRing: 'var(--sharing-accent)',
        fontFamily: 'Inter, system-ui, sans-serif',
        borderRadius: '0.65rem',
      },
    },
    ui: { ClerkUI: window.__internal_ClerkUICtor },
  })
  const url = location.origin + '/portal/'
  if (!clerk.session) {
    message(tr('Acesse suas memórias, skills e MCPs online.', 'Access your memories, skills, and MCP servers online.'))
    clerk.mountSignIn($('#signin'), { routing: 'hash', forceRedirectUrl: url, signUpForceRedirectUrl: url })
    clerk.addListener(({ session }) => {
      if (session) {
        history.replaceState(null, '', url)
        location.reload()
      }
    })
    return
  }
  const active = clerk.session
  clerk.addListener(({ session }) => {
    if (session?.id !== active.id) {
      document.body.hidden = true
      history.replaceState(null, '', url)
      location.reload()
    }
  })
  async function request(action, body, refresh = false) {
    const token = await active.getToken({ skipCache: refresh })
    if (!token || clerk.session?.id !== active.id) throw Error(tr('Sessão encerrada. Entre novamente.', 'Session ended. Sign in again.'))
    const response = await fetch('/api/portal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ ...body, action }),
    })
    if (response.status === 401 && !refresh) return request(action, body, true)
    if (response.status === 401) throw Error(tr('Sessão expirada. Recarregue a página para entrar novamente.', 'Session expired. Reload the page to sign in again.'))
    const result = await response.json().catch(() => null)
    if (!response.ok || !result)
      throw Error(errorMessage(result?.error) || tr('Não foi possível acessar a biblioteca. Tente novamente.', 'Couldn’t access your library. Try again.'))
    return result
  }

  const initial = await request('state')
  const style = document.createElement('link')
  style.rel = 'stylesheet'
  style.href = '/style.css'
  style.media = 'print'
  await new Promise((resolve, reject) => {
    style.onload = resolve
    style.onerror = reject
    document.head.append(style)
  })
  $('#landingHeader').remove()
  $('#login').replaceWith($('#dashboard').content)
  $('#landingStyle').remove()
  style.media = 'all'
  const { mountPortal } = await import('./app.js')
  mountPortal({ request, installAndOpen, instructions }, initial)
  mountCloud(request)
  clerk.mountUserButton($('#user'), { afterSignOutUrl: url })
}
initialize().catch(() => {
  if ($('#status')) {
    message(tr('Não foi possível abrir sua biblioteca. Confira a conexão e tente novamente.', 'Couldn’t open your library. Check your connection and try again.'))
    $('#signin').replaceChildren()
    const reload = document.createElement('button')
    reload.className = 'button primary'
    reload.textContent = tr('Tentar novamente', 'Try again')
    reload.onclick = () => location.reload()
    $('#signin').append(reload)
  } else {
    $('#workspace main').innerHTML =
      tr('<p>Não foi possível abrir o painel. <a href="/portal/">Tentar novamente</a></p>', '<p>Couldn’t open the dashboard. <a href="/portal/">Try again</a></p>')
  }
})
