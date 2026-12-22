// Runs before the stylesheet so the first frame has the saved appearance and the right download button.
// Shares the storage key and the window.sharingTheme API with /theme.js, which the portal and the app use.
;(() => {
  const key = 'sharingmd.appearance'
  const root = document.documentElement
  const system = matchMedia('(prefers-color-scheme: dark)')
  const valid = (value) => ['light', 'dark', 'system'].includes(value)
  const read = () => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null // Storage is optional in private windows.
    }
  }
  let preference = valid(read()) ? read() : 'light'

  function apply() {
    const dark = preference === 'system' ? system.matches : preference === 'dark'
    root.dataset.theme = dark ? 'dark' : 'light'
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f1112' : '#f1f2f2')
    for (const button of document.querySelectorAll('[data-appearance-choice]')) {
      button.setAttribute('aria-pressed', String(preference === button.dataset.appearanceChoice))
    }
  }

  window.sharingTheme = {
    get preference() {
      return preference
    },
    set(value) {
      if (!valid(value)) return
      preference = value
      try {
        localStorage.setItem(key, value)
      } catch {
        /* This tab only. */
      }
      apply()
    },
  }

  // Phones, tablets and Windows have no installer, so their button leads to the list of downloads.
  const platform = navigator.userAgentData?.platform || navigator.platform || ''
  const mobile =
    /Android|iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Mac/.test(platform) && navigator.maxTouchPoints > 1)
  root.dataset.js = ''
  root.dataset.os = mobile
    ? 'other'
    : /Mac/.test(platform)
      ? 'mac'
      : /Linux|X11/.test(platform)
        ? 'linux'
        : 'other'

  apply()
  system.addEventListener('change', apply)
  addEventListener('storage', (event) => {
    if (event.key !== key && event.key !== null) return
    preference = valid(event.newValue) ? event.newValue : 'light'
    apply()
  })
  document.addEventListener('DOMContentLoaded', () => {
    apply()
    for (const button of document.querySelectorAll('[data-appearance-choice]')) {
      button.addEventListener('click', () => window.sharingTheme.set(button.dataset.appearanceChoice))
    }
  })
})()
