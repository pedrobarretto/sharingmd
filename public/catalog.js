import { tr } from './language.js'

const symbols = {
  cloudflare: 'cloud', figma: 'pen-tool', github: 'git-pull-request', linear: 'circle-dot',
  'linear-readonly': 'eye', 'mcp-docs': 'book-open', notion: 'notebook', 'openai-docs': 'library',
  sentry: 'bug', stripe: 'credit-card', supabase: 'database', vercel: 'triangle',
}

export function connectors(ui) {
  const { dialog, data, button, esc, icon, $ } = ui
  dialog(tr('Conectores oficiais', 'Official connectors'), `
    <p>${tr('Adicione à biblioteca e revise o acesso em Agentes. O provedor pode exigir login.', 'Add to your library and review access under Agents. Providers may require sign-in.')}</p>
    <input type="search" id="findConnector" aria-label="${tr('Buscar conector', 'Search connectors')}" placeholder="${tr('Buscar conector', 'Search connectors')}">
    <div class="connector-list">${data.connectors.map(({ id, title, url, tokenEnv, pt, en }) => {
      const exists = data.mcps.some((item) => item.id === id)
      return `<div class="connector"><span class="tile mcps">${icon(symbols[id] ?? 'plug-zap')}</span>
        <div><strong>${esc(title)}</strong><p>${esc(tr(pt, en))}</p><code>${esc(url)}</code>
        ${tokenEnv ? '<code>' + esc(tokenEnv) + '</code>' : ''}</div>
        ${exists ? `<small>${tr('ID em uso', 'ID in use')}</small>` : button('connector:' + id, tr('Adicionar', 'Add'), 'plus')}</div>`
    }).join('')}</div><small id="noMatches" hidden>${tr('Nenhum resultado', 'No results')}</small>`)
  $('#findConnector').oninput = ({ target }) => {
    for (const item of document.querySelectorAll('.connector'))
      item.hidden = !item.textContent.toLowerCase().includes(target.value.trim().toLowerCase())
    $('#noMatches').hidden = !!$('.connector:not([hidden])')
  }
}

export function install(ui) {
  const { dialog, modal, api, change, failure, $, esc, icon } = ui
  dialog(tr('Instalar skill', 'Install skill'), `
    <form id="skillSource">
      <label>${tr('Repositório, pasta do GitHub ou URL pública de SKILL.md', 'Repository, GitHub folder or public SKILL.md URL')}
      <input required name="source" autocomplete="off" spellcheck="false" placeholder="anthropics/skills"></label>
      <div class="actions"><button class="primary">${icon('search')}${tr('Buscar', 'Find skills')}</button></div>
    </form>
    <div id="preview"><p>${tr('Explore um repositório público', 'Explore a public repository')}</p>
      ${['anthropics/skills', 'openai/skills', 'vercel-labs/agent-skills'].map((repo) => `<button class="repo" data-source="${repo}">${icon('folder-git-2')}${repo}</button>`).join('')}
      <p>${tr('Links HTTPS diretos importam só o arquivo. No GitHub, incluímos a pasta e os arquivos de apoio.', 'Direct HTTPS links import one file. GitHub imports include the folder and supporting files.')}</p>
    </div>`)
  const form = $('#skillSource')
  const preview = $('#preview')
  const input = form.elements.namedItem('source')
  async function find(source) {
    if (input.disabled) return
    input.value = source
    input.disabled = true
    $('button', form).disabled = true
    $('.error-text', modal).textContent = ''
    preview.textContent = tr('Buscando arquivos…', 'Looking for files…')
    try {
      const result = await api('install', { source })
      if (!modal.open || !form.isConnected) return
      if (result.choices) {
        preview.innerHTML = `<h3>${result.choices.length} skills</h3>` + result.choices.map(({ path, url }) =>
          `<button class="repo" data-source="${esc(url)}">${icon('folder')}${esc(path)}</button>`).join('')
        return
      }
      const exists = ui.data.skills.some(({ id }) => id === result.id)
      preview.innerHTML = `<h3>${esc(result.id)}</h3><p>${esc(result.description)}</p>
        <details><summary>${tr('Arquivos', 'Files')} (${result.files.length})</summary>
        ${result.files.map(({ path, size, executable }) => `<code>${esc(path)} · ${size} B ${executable ? tr('· executável', '· executable') : ''}</code>`).join('')}</details>
        <pre tabindex="0">${esc(result.source)}</pre>
        <p>${tr('Confira a origem e os scripts. A instalação não executa arquivos nem concede acesso aos agentes.', 'Review the source and scripts. Installation runs no files and grants no agent access.')}</p>
        ${exists ? tr('Já existe uma skill com esse nome.', 'A skill with this name already exists.') :
          `<button class="primary" id="confirmInstall">${icon('download')}${tr('Instalar na biblioteca', 'Install in library')}</button>`}`
      if (!exists) $('#confirmInstall').onclick = () =>
        change('install', { source, confirm: result.version }, tr('Skill instalada. Revise em Agentes.', 'Skill installed. Review under Agents.'), () => ({ about: 'agents' })).catch(failure)
    } catch (error) {
      preview.textContent = ''
      if (modal.open && form.isConnected) failure(error)
    } finally {
      input.disabled = false
      $('button', form).disabled = false
    }
  }
  input.oninput = () => { preview.textContent = '' }
  form.onsubmit = (event) => { event.preventDefault(); find(input.value.trim()) }
  preview.onclick = (event) => {
    const choice = event.target.closest('[data-source]')
    if (choice) find(choice.dataset.source)
  }
}
