import { signal } from './artwork.js'
import { tr } from './language.js'
import { skillMark, serverMark } from './providers.js'

export const connectors = (ui) => marketplace(ui, 'mcps')
export const install = (ui) => marketplace(ui, 'skills')

function marketplace(ui, kind) {
  const { dialog, modal, api, change, failure, $, esc, icon, normalize, plural, data } = ui
  const skills = kind === 'skills'
  const existing = new Set(data[kind].map(({ id }) => id))
  const catalog = skills ? data.catalogSkills.map((entry) => ({
    ...entry, source: 'https://github.com/' + entry.repository + '/tree/HEAD/' + entry.folder,
  })) : data.connectors
  const title = skills ? tr('Adicionar skills', 'Add skills') : tr('Conectores oficiais', 'Official connectors')
  const placeholder = tr('GitHub ou URL do SKILL.md', 'GitHub or SKILL.md URL')
  const search = skills ? tr('Buscar skills', 'Search skills') : tr('Buscar conectores', 'Search connectors')
  const key = (item) => item.source ?? item.id
  const selected = new Set()
  let options = catalog
  let repo = []
  let review
  let loading = false
  dialog(title, `<div class="market">
    ${skills ? `<div class="market-tabs">
      <button type="button" aria-pressed="true" id="browse">${icon('layout-grid', 16)}${tr('Catálogo', 'Catalog')}</button>
      <button type="button" aria-pressed="false" id="github">${skillMark('github')}GitHub ${tr('ou', 'or')} URL</button>
    </div><form id="skillSource" hidden>
      <input required name="source" aria-label="${placeholder}" autocomplete="off" spellcheck="false" placeholder="${placeholder}">
      <button class="primary">${icon('search', 16)}${tr('Buscar', 'Find skills')}</button>
    </form>` : ''}
    <label class="filter">${icon('search', 18)}<input type="search" aria-label="${search}" autocomplete="off" placeholder="${search}"></label>
    <div class="market-bar"><span role="status"></span><button type="button" class="link" id="selectVisible"></button></div>
    <div class="market-list"></div>
    <div class="market-footer">
      <small></small>
      <button type="button" id="goBack" class="secondary" hidden>${icon('arrow-left', 16)}${tr('Voltar', 'Back')}</button>
      <button type="button" id="submitSelection" class="primary"></button>
    </div></div>`)
  modal.classList.add('marketplace')
  const root = $('.market', modal)
  const find = (selector) => $(selector, root)
  const field = find('[type=search]')
  const source = find('#skillSource')
  const list = find('.market-list')
  const visible = find('#selectVisible')
  const submit = find('#submitSelection')
  const back = find('#goBack')
  const footer = find('.market-footer small')
  const error = $('.error-text', modal)
  const active = () => modal.open && root.isConnected
  const current = () => options.filter((entry) => selected.has(key(entry)) && !existing.has(entry.id))
  const count = (n) => skills ? plural(n, 'skill', 'skills') : plural(n, tr('conector', 'connector'), tr('conectores', 'connectors'))
  const available = () => [...list.querySelectorAll('label:not([hidden]) input:not(:disabled)')]
  const bySource = (entry) => entry.path ?? entry.repository ?? entry.url
  function update() {
    const matches = [...list.querySelectorAll('label:not([hidden])')]
    const choices = available()
    const n = current().length
    const chosen = choices.filter((input) => input.checked).length
    visible.hidden = choices.length === 0
    visible.textContent = chosen === choices.length
      ? tr('Desmarcar', 'Deselect') + ' (' + chosen + ')'
      : (field.value ? tr('Selecionar visíveis', 'Select visible') : tr('Selecionar tudo', 'Select all')) + ' (' + choices.length + ')'
    find('.market-bar span').textContent = count(matches.length) + (n ? tr(` · ${n} na seleção`, ` · ${n} selected`) : '')
    submit.disabled = !n
    submit.hidden = !options.some(({ id }) => !existing.has(id))
    submit.innerHTML = skills ? icon('files') + tr('Revisar', 'Review') : icon('plus') + tr('Adicionar', 'Add')
    if (n) submit.append(' (' + n + ')')
    find('#emptyResults').hidden = !!matches.length
    footer.textContent = submit.hidden
      ? tr('Todos os itens já estão na biblioteca.', 'Everything here is already in your library.')
      : skills ? tr('Revise os arquivos antes de instalar.', 'Review the files before installing.')
        : tr('Escolha os agentes depois de adicionar.', 'Choose which agents get access after adding.')
  }
  function filter() {
    const terms = normalize(field.value).split(/\s+/).filter(Boolean)
    for (const row of list.querySelectorAll('label')) row.hidden = !terms.every((term) => row.dataset.search.includes(term))
    update()
  }
  function browse() {
    const remote = options === repo
    review = null
    error.textContent = ''
    back.hidden = true
    list.className = 'market-list'
    list.scrollTop = 0
    if (skills) {
      find('.market-tabs').hidden = false
      find('#browse').setAttribute('aria-pressed', !remote)
      find('#github').setAttribute('aria-pressed', remote)
      source.hidden = !remote
    }
    for (const selector of ['.filter', '.market-bar', '.market-footer']) find(selector).hidden = !options.length
    if (!options.length) {
      list.innerHTML = `<div class="suggestions"><h3>${tr('Explorar repositórios', 'Explore repositories')}</h3>
        ${[...new Set(catalog.map((item) => item.repository))].map((name) =>
          `<button class="row" type="button" data-source="${esc(name)}">${skillMark(name)}${esc(name)}${ui.arrow}</button>`).join('')}
        <small>${tr('Links HTTPS diretos importam um arquivo. No GitHub, a pasta inclui os arquivos de apoio.', 'Direct HTTPS links import one file. GitHub folders include supporting files.')}</small></div>`
      return
    }
    list.classList.toggle('grid', !remote)
    list.innerHTML = options.map((entry, index) => {
      const { id, title, tokenEnv, url } = entry
      const exists = existing.has(id)
      const note = tr(entry.pt, entry.en)
      const info = bySource(entry)
      const words = normalize([id, title, info, note, tokenEnv].join(' '))
      const publisher = !remote && entry.repository ? skillMark(entry.repository) : ''
      const mark = skills ? skillMark(id) : serverMark({ id, config: { url } })
      const pair = !remote && id === 'vercel-react-best-practices'
      return `<label class="market-row" data-search="${esc(words)}">
        ${pair ? `<span class="framework-pair">${mark}${skillMark('nextjs')}</span>` : mark}
        <span><strong>${esc(title || id)}</strong>${note ? `<small>${esc(note)}</small>` : ''}
        <small class="source" title="${esc(info)}">${publisher}${esc(info)}${tokenEnv ? ' · ' + esc(tokenEnv) : ''}</small></span>
        ${exists ? `<span class="added" title="${tr('Na biblioteca', 'In library')}">${icon('circle-check', 18)}<span class="hidden">${tr('Na biblioteca', 'In library')}</span></span>`
          : `<input type="checkbox" value="${index}" aria-label="${esc(title || id)}" ${selected.has(key(entry)) ? 'checked' : ''}>`}
        </label>`
    }).join('') + `<p id="emptyResults" hidden>${tr('Nenhum resultado. Tente outra busca.', 'No matches. Try a different search.')}</p>`
    filter()
  }
  function choose(input, on) {
    input.checked = on
    const id = key(options[input.value])
    if (on) selected.add(id)
    else selected.delete(id)
  }
  visible.onclick = () => {
    const choices = available()
    const on = choices.some((input) => !input.checked)
    for (const input of choices) choose(input, on)
    update()
  }
  list.onchange = ({ target }) => {
    if (review) {
      for (const item of review) item.included = item.input.checked
      updateReview()
    } else {
      choose(target, target.checked)
      update()
    }
  }
  field.oninput = filter
  async function run(action, label) {
    if (loading) return
    loading = true
    error.textContent = ''
    const status = document.createElement('div')
    status.className = 'market-loading'
    status.setAttribute('role', 'status')
    status.innerHTML = `<span>${signal()}${label}</span><i></i><i></i><i></i>`
    root.hidden = true
    root.after(status)
    try {
      await action()
    } catch (reason) {
      if (active()) failure(reason)
    } finally {
      loading = false
      root.hidden = false
      status.remove()
      if (active()) (review ? back : source && !source.hidden ? source.elements.source : field).focus()
    }
  }
  const finish = (action, payload, n) => change(action, payload,
    tr(`${count(n)} na biblioteca. Revise o acesso em Agentes.`, `Added ${count(n)}. Review access under Agents.`), () => ({ about: 'agents' }))
  function updateReview() {
    const chosen = review.filter((item) => item.included)
    const repeated = new Set(chosen.map((item) => item.id)).size !== chosen.length
    submit.innerHTML = icon('download') + tr('Instalar', 'Install') + ' (' + chosen.length + ')'
    submit.disabled = !chosen.length || repeated
    footer.textContent = repeated
      ? tr('Há nomes repetidos. Selecione uma versão de cada skill.', 'Duplicate names. Choose one version of each skill.')
      : tr('Confira a origem e os scripts. Os agentes só recebem acesso depois da sua revisão.', 'Check the source and scripts. Agents need your approval to use these skills.')
  }
  function showReview(items, sources) {
    review = items.map((item, index) => ({ ...item, url: sources[index].source, included: !existing.has(item.id) }))
    for (const selector of ['.market-tabs', '#skillSource', '.filter', '.market-bar']) find(selector).hidden = true
    find('.market-footer').hidden = back.hidden = submit.hidden = false
    list.className = 'market-list review-skills'
    list.scrollTop = 0
    list.innerHTML = review.map(({ id, url, description, files, included, source }) => `<article>
      <label>${skillMark(id)}<span><strong>${esc(id)}</strong><small>${esc(description)}</small></span>
      ${included ? '' : `<small>${tr('Na biblioteca', 'In library')}</small>`}<input type="checkbox" aria-label="${esc(id)}" ${included ? 'checked' : 'disabled'}></label>
      <details ${review.length === 1 ? 'open' : ''}><summary>${tr('Ver conteúdo', 'View contents')} · ${plural(files.length, tr('arquivo', 'file'), tr('arquivos', 'files'))}</summary>
        <small>${esc(url)}</small>${files.map(({ path, size, executable }) => `<small>${esc(path)} · ${size} B ${executable ? tr('· executável', '· executable') : ''}</small>`).join('')}
        <pre tabindex="0">${esc(source)}</pre>
      </details></article>`).join('')
    list.querySelectorAll('input').forEach((input, i) => { review[i].input = input })
    updateReview()
  }
  if (skills) {
    const switchTo = (items) => {
      options = items
      field.value = ''
      browse()
      ;(items === repo ? source.elements.source : field).focus()
    }
    find('#browse').onclick = () => switchTo(catalog)
    find('#github').onclick = () => switchTo(repo)
    back.onclick = browse
    source.elements.source.oninput = () => {
      if (repo.length) {
        repo = []
        switchTo(repo)
      }
      error.textContent = ''
    }
    list.onclick = (event) => {
      const target = event.target.closest('[data-source]')
      if (target) {
        source.elements.source.value = target.dataset.source
        source.requestSubmit()
      }
    }
    source.onsubmit = (event) => {
      event.preventDefault()
      const url = source.elements.source.value.trim().replace(/^github\.com\//i, 'https://github.com/')
      run(async () => {
        const result = await api('install', { source: url })
        if (!active()) return
        if (!result.choices) return showReview([result], [{ source: url }])
        repo = result.choices.map(({ path, url }) => ({ id: path.split('/').at(-2) || 'SKILL.md', path, source: url }))
        switchTo(repo)
      }, tr('Lendo arquivos do repositório…', 'Reading source files…'))
    }
  }
  submit.onclick = () => {
    if (review) {
      const sources = review.filter(({ included }) => included).map(({ url, version }) => ({ source: url, confirm: version }))
      return run(() => finish('install', { sources }, sources.length), tr('Conferindo arquivos e instalando…', 'Checking files and installing…'))
    }
    const entries = current()
    if (!skills) return run(() => finish('connector', { ids: entries.map(({ id }) => id) }, entries.length), tr('Adicionando conectores…', 'Adding connectors…'))
    const sources = entries.map(({ source }) => ({ source }))
    return run(async () => {
      const result = await api('install', { sources })
      if (active()) showReview(result.items, sources)
    }, tr('Preparando arquivos para revisão…', 'Preparing files for review…'))
  }
  browse()
  field.focus()
}
