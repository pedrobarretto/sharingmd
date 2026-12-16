// Run before stylesheets so the first frame uses the saved appearance.
;(() => {
  const key = 'sharingmd.appearance'
  const system = matchMedia('(prefers-color-scheme: dark)')
  const valid = (value) => ['light', 'dark', 'system'].includes(value)
  let preference = 'light'
  try {
    const saved = localStorage.getItem(key)
    if (valid(saved)) preference = saved
  } catch {
    /* Storage is optional in private windows. */
  }

  function apply() {
    const dark = preference === 'system' ? system.matches : preference === 'dark'
    const root = document.documentElement
    const theme = dark ? 'dark' : 'light'
    const changing = root.dataset.theme && root.dataset.theme !== theme
    root.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#191a18' : '#faf9f6')
    for (const button of document.querySelectorAll('[data-appearance-choice]')) {
      button.setAttribute('aria-pressed', String(preference === button.dataset.appearanceChoice))
    }
    if (changing) {
      // Hover colors must switch with the page background to keep text readable throughout.
      for (const animation of document.getAnimations()) {
        if (animation.transitionProperty?.endsWith('color')) animation.finish()
      }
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
  apply()
  system.addEventListener('change', () => {
    if (preference === 'system') apply()
  })
  window.addEventListener('storage', (event) => {
    if (event.key !== key && event.key !== null) return
    preference = valid(event.newValue) ? event.newValue : 'light'
    apply()
  })
  document.addEventListener('DOMContentLoaded', () => {
    const choices = document.querySelectorAll('[data-appearance-choice]:not([data-action])')
    for (const button of choices) {
      const mode = button.dataset.appearanceChoice
      button.setAttribute('aria-pressed', String(preference === mode))
      button.addEventListener('click', () => window.sharingTheme.set(mode))
    }
  })
})()
