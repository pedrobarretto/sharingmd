import { instructions } from './setup.js'

const $ = (selector, root = document) => root.querySelector(selector)
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const easeInOut = 'cubic-bezier(0.77, 0, 0.175, 1)'

function press(buttons, active) {
  for (const button of buttons) button.setAttribute('aria-pressed', String(button === active))
}

/* Small-screen menu */
const menu = $('#menu')
const nav = $('#nav')
function toggleMenu(open) {
  menu.setAttribute('aria-expanded', String(open))
  menu.textContent = open ? 'Close' : 'Menu'
  nav.classList.toggle('open', open)
}
menu.addEventListener('click', () => toggleMenu(menu.getAttribute('aria-expanded') !== 'true'))
nav.addEventListener('click', (event) => event.target.closest('a') && toggleMenu(false))
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !nav.classList.contains('open')) return
  toggleMenu(false)
  menu.focus()
})
document.addEventListener('click', (event) => {
  if (!event.target.closest('.top')) toggleMenu(false)
})

/* Ribbon examples. The strip runs left on the outer legs and right on the spine, as one belt would. */
const faces = $$('.ribbon .face')
const run = (label, print, icon) =>
  `<p class="run"><span class="label">${
    icon ? `<svg class="i" aria-hidden="true"><use href="#i-${icon}"/></svg>` : ''
  }${label}</span> <span class="print">${print}</span></p>`
const feeds = {
  memory: faces.map((face) => face.innerHTML),
  skill: [
    run('You import a skill from Claude Code', 'pr-review/<br>SKILL.md and 2 files', 'claude'),
    run('SharingMD keeps a copy', 'pr-review/'),
    run('Codex gets the same skill', '~/.agents/skills/<br>pr-review/', 'codex'),
  ],
  server: [
    run('You add an MCP server for Claude Code', 'https://mcp.example.com', 'claude'),
    run('SharingMD saves it once', 'docs.json'),
    run('Codex gets its own config', '[mcp_servers.docs] in<br>~/.codex/config.toml', 'codex'),
  ],
}
const feedButtons = $$('[data-feed]')
for (const button of feedButtons) {
  button.addEventListener('click', (event) => {
    if (button.getAttribute('aria-pressed') === 'true') return
    press(feedButtons, button)
    const still = reduced.matches
    faces.forEach((face, index) => {
      const shown = $$('.run', face)
      face.insertAdjacentHTML('beforeend', feeds[button.dataset.feed][index])
      // Keyboard users get the result at once.
      if (!event.detail) return shown.forEach((text) => text.remove())
      const old = shown.at(-1)
      const next = face.lastElementChild
      const away = index === 1 ? 110 : -110
      const timing = still
        ? { duration: 160, easing: 'ease', fill: 'both' }
        : { duration: 620, delay: index * 90, easing: easeInOut, fill: 'both' }
      next.animate(still ? { opacity: [0, 1] } : { transform: [`translateX(${-away}%)`, 'none'] }, timing)
      // There is no first keyframe, so after quick clicks the old text leaves from wherever it is.
      old.setAttribute('aria-hidden', 'true')
      old.animate(still ? { opacity: 0 } : { transform: `translateX(${away}%)` }, timing).onfinish = () =>
        old.remove()
    })
  })
}

/* The note slides out of Claude Code's card when the relay comes into view. */
const relay = $('#relay')
if (!reduced.matches && relay.getBoundingClientRect().top > innerHeight) {
  relay.classList.add('waiting')
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      relay.classList.remove('waiting')
    },
    { rootMargin: '0px 0px -35% 0px' },
  )
  observer.observe(relay)
}

/* Gateway rules you can try */
const verdict = $('#verdict')
const agents = ['Claude Code', 'Codex']
for (const row of $$('.rules tbody tr')) {
  const tool = $('th', row).lastChild.textContent.trim()
  $$('[data-rule]', row).forEach((cell, index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('role', 'switch')
    button.setAttribute('aria-label', `${agents[index]} can use ${tool}`)
    const state = document.createElement('span')
    state.setAttribute('aria-hidden', 'true')
    button.append(state)
    const show = (on) => {
      button.setAttribute('aria-checked', String(on))
      state.textContent = on ? 'Allowed' : 'Blocked'
    }
    show(cell.dataset.rule === 'on')
    button.addEventListener('click', () => {
      const on = button.getAttribute('aria-checked') !== 'true'
      show(on)
      verdict.textContent = `${agents[index]} calls ${tool}. The gateway ${on ? 'lets it through' : 'blocks it'}.`
    })
    cell.replaceChildren(button)
  })
}

/* Point at a note to see what it links to. */
const graph = $('#graph svg')
const links = $$('line', graph)
const notes = $$('g', graph)
const touches = (line, note) =>
  ['1', '2'].some(
    (end) =>
      line.getAttribute('x' + end) === note.dataset.x && line.getAttribute('y' + end) === note.dataset.y,
  )
function trace(note) {
  const active = links.filter((line) => touches(line, note))
  for (const line of links) line.classList.toggle('on', active.includes(line))
  for (const other of notes) {
    other.classList.toggle(
      'on',
      active.some((line) => touches(line, other)),
    )
    other.classList.toggle('picked', other === note)
  }
}
for (const note of notes) {
  const name = $('text', note)
  note.dataset.x = name.getAttribute('x')
  note.dataset.y = name.getAttribute('y')
  note.addEventListener('pointerenter', () => trace(note))
}

/* Setup prompt */
const full = $('#full')
const targets = $$('[data-target]')
for (const button of targets) {
  button.addEventListener('click', () => {
    press(targets, button)
    full.textContent = instructions(button.dataset.target)
    full.scrollTop = 0
  })
}

/* Copy buttons */
const toast = $('#toast')
let timer
function notify(message) {
  toast.textContent = message
  toast.classList.add('visible')
  clearTimeout(timer)
  timer = setTimeout(() => toast.classList.remove('visible'), 3000)
}
for (const button of $$('[data-copy]')) {
  button.addEventListener('click', async () => {
    const source = $('#' + button.dataset.copy)
    try {
      await navigator.clipboard.writeText(source.textContent.trim())
      notify(source === full ? 'Prompt copied. Paste it into Claude Code or Codex.' : 'Command copied.')
    } catch {
      getSelection().selectAllChildren(source)
      notify('Text selected. Press Ctrl+C or ⌘C to copy it.')
    }
  })
}
