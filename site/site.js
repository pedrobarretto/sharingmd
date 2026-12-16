import {
  createIcons,
  ArrowRightLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Copy,
  Download,
  FileText,
  Laptop,
  Layers3,
  Menu,
  Monitor,
  Moon,
  NotebookText,
  Pause,
  Play,
  Server,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
  Unplug,
} from 'lucide'
import { installCommand, setup, instructions } from './setup.js'
import { artwork } from './artwork.js'

for (const node of document.querySelectorAll('[data-artwork]')) {
  node.innerHTML = artwork(node.dataset.artwork)
}

const $ = (selector) => document.querySelector(selector)
createIcons({
  icons: {
    ArrowRightLeft,
    ArrowUpRight,
    ChevronDown,
    ChevronRight,
    CircleCheck,
    Copy,
    Download,
    FileText,
    Laptop,
    Layers3,
    Menu,
    Monitor,
    Moon,
    NotebookText,
    Pause,
    Play,
    Server,
    ShieldCheck,
    Sparkles,
    Sun,
    Terminal,
    Unplug,
  },
  attrs: { 'stroke-width': 1.8 },
})

const reduced = matchMedia('(prefers-reduced-motion: reduce)')

function select(mode) {
  for (const button of document.querySelectorAll('[data-target]'))
    button.setAttribute('aria-pressed', String(button.dataset.target === mode))
  $('#snippet').textContent = setup[mode]
  $('#full').textContent = instructions(mode)
}

function toggle(button, panel) {
  if (!button) return
  const set = (open) => {
    button.setAttribute('aria-expanded', String(open))
    panel.classList.toggle('expanded', open)
  }
  button.addEventListener('click', (event) => {
    const open = button.getAttribute('aria-expanded') !== 'true'
    set(open)
    if (!open) return
    panel.querySelector('a').focus({ preventScroll: true })
    if (event.detail && !reduced.matches) {
      panel.animate(
        { opacity: [0, 1], transform: ['scale(.98) translateY(-4px)', 'none'] },
        { duration: 160, easing: 'cubic-bezier(.23, 1, .32, 1)' },
      )
    }
  })
  document.addEventListener('focusin', (e) => {
    if (!e.target.closest('.bar')) set(false)
  })
  matchMedia('(max-width: 890px)').addEventListener('change', () => set(false))
  document.addEventListener('click', (e) => {
    if (!button.contains(e.target) && !e.target.closest('.appearance')) set(false)
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel.classList.contains('expanded')) {
      set(false)
      button.focus()
    }
  })
}

let timer
async function copy(button) {
  const source = $('#' + button.dataset.copy)
  const value = source.textContent
  try {
    await navigator.clipboard.writeText(value)
    $('#toast').textContent =
      button.dataset.copy === 'full' ? 'Prompt copiado. Cole no seu agente.' : 'Comando copiado.'
  } catch {
    const details = source.closest('details')
    if (details) details.open = true
    const range = document.createRange()
    range.selectNodeContents(source)
    const selection = getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    $('#toast').textContent = 'Texto selecionado. Pressione Ctrl+C ou ⌘C.'
  }
  $('#toast').className = 'visible'
  clearTimeout(timer)
  timer = setTimeout(() => ($('#toast').className = ''), 3000)
}
$('#install').textContent = installCommand
for (const button of document.querySelectorAll('[data-target]'))
  button.onclick = (event) => {
    select(button.dataset.target)
    if (event.detail && !reduced.matches)
      $('#snippet').animate(
        { opacity: [0.4, 1], transform: ['translateY(4px)', 'none'] },
        { duration: 200, easing: 'cubic-bezier(.23, 1, .32, 1)' },
      )
  }
for (const button of document.querySelectorAll('[data-copy]')) button.onclick = () => copy(button)
select('local')
toggle($('#menu'), $('#nav'))

const examples = {
  memory: [
    'projeto.md',
    'Use sempre <code>pnpm</code> neste projeto.',
    'Memória salva',
    'Vou rodar <code>pnpm install</code>.',
    'Memória lida',
  ],
  skill: [
    'SKILL.md',
    'Criei a skill <code>revisar</code>.',
    'Skill compartilhada',
    'Vou usar <code>revisar</code> neste PR.',
    'Skill disponível',
  ],
  server: [
    'docs.json',
    'Uso o MCP <code>docs</code> para a API.',
    'MCP configurado',
    'Vou buscar a rota com <code>docs</code>.',
    'MCP conectado',
  ],
}
const hero = $('.hero')
const flow = $('.flow')
const playback = $('#playback')
const buttons = [...document.querySelectorAll('[data-example]')]
let inView = false
let paused = false

function stop() {
  for (const animation of flow.getAnimations({ subtree: true })) {
    if (!(animation instanceof CSSAnimation)) animation.cancel()
  }
}
function replay() {
  stop()
  if (reduced.matches) return
  const easing = 'cubic-bezier(.23, 1, .32, 1)'
  const vertical = matchMedia('(max-width: 700px)').matches
  const packet = [
    { opacity: 0, transform: vertical ? 'translateY(-100%)' : 'translateX(-100%)' },
    { opacity: 1, offset: 0.16 },
    { opacity: 1, offset: 0.84 },
    { opacity: 0, transform: 'translate(0,0)' },
  ]
  const [send, receive] = flow.querySelectorAll('.bridge span')
  const flight = { duration: 620, easing: 'cubic-bezier(.5, 0, .35, 1)' }
  send.animate(packet, { ...flight, delay: 260 })
  receive.animate(packet, { ...flight, delay: 920 })
  $('.hub').animate({ transform: ['scale(1)', 'scale(1.09)', 'scale(1)'] }, { delay: 740, duration: 500 })
  $('.filename').animate({ opacity: [0.4, 1], scale: [0.92, 1] }, { delay: 800, duration: 300, easing })
  for (const [selector, delay] of [
    ['.from', 0],
    ['.to', 1450],
  ]) {
    $(selector).animate(
      { transform: ['translateY(3px)', 'translateY(-3px)', 'translateY(0)'] },
      { duration: 450, delay, easing },
    )
    $(selector + ' img').animate(
      { rotate: ['0deg', selector === '.from' ? '65deg' : '-12deg', '0deg'] },
      { duration: 550, delay, easing },
    )
    $(selector + ' small').animate(
      { opacity: [0, 1], transform: ['translateY(3px)', 'translateY(0)'] },
      { duration: 240, delay: delay + 90, fill: 'backwards', easing },
    )
  }
}
function showExample(button, manual = false) {
  const [file, input, sent, output, received] = examples[button.dataset.example]
  for (const option of buttons) option.setAttribute('aria-pressed', String(option === button))
  $('.hub code').textContent = file
  $('.from p').innerHTML = input
  $('.from small span').textContent = sent
  $('.to p').innerHTML = output
  $('.to small span').textContent = received
  if (manual) $('#exampleSummary').textContent = flow.innerText
}

function updatePlayback() {
  const running = inView && !document.hidden && !paused && !reduced.matches
  hero.classList.toggle('running', running)
  hero.classList.toggle('paused', paused)
  playback.title = paused ? 'Reproduzir animação' : 'Pausar animação'
  playback.setAttribute('aria-label', playback.title)
  if (running) replay()
  else stop()
}

for (const [index, button] of buttons.entries()) {
  // Use the progress line as the clock so the two cannot drift apart.
  button.addEventListener('animationend', (event) => {
    if (event.animationName !== 'progress' || !hero.classList.contains('running')) return
    showExample(buttons[(index + 1) % buttons.length])
    replay()
  })
  button.onclick = (event) => {
    paused = true
    updatePlayback()
    showExample(button, true)
    if (event.detail) replay()
  }
}
playback.onclick = () => {
  paused = !paused
  updatePlayback()
}
reduced.addEventListener('change', updatePlayback)
document.addEventListener('visibilitychange', updatePlayback)
const observer = new IntersectionObserver(([entry]) => {
  inView = entry.isIntersecting
  updatePlayback()
})
observer.observe(flow)

const reveal = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue
    entry.target.classList.add('entered')
    reveal.unobserve(entry.target)
  }
})
for (const node of document.querySelectorAll(
  '.block h2, .grid article, .setup, .steps article, .faq details',
))
  reveal.observe(node)
