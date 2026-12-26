const pageText = {
  ", um espaço e a chave. Nunca cole a chave em conversas ou na URL.": ", a space, and the key. Never paste the key in chats or URLs.",
  "com": "with",
  "Em outros clientes, use o cabeçalho": "For other clients, use the",
  "e aprove a conexão.": "and approve the connection.",
  "Em um projeto privado, inclua em": "In a private project, add this to",
  "e reinicie o agente.": "and restart the agent.",
  "Adicione ao arquivo": "Add this to",
  "do agente.": "environment variable for your agent.",
  "Use MCP via Streamable HTTP com a URL abaixo. Guarde a chave na variável de ambiente": "Use MCP over Streamable HTTP with the URL below. Store the key in the",
  "Como conectar o agente": "Connect your agent",
  "Já guardei a chave": "I’ve saved the key",
  "Copiar chave": "Copy key",
  "Chave gerada": "Generated key",
  "Ela só aparece nesta tela. Use um gerenciador de segredos. Se perder a chave, revogue o acesso e crie outro.": "You’ll only see it here. Use a secret manager. If you lose the key, revoke access and create another one.",
  "Guarde a chave agora": "Save your key now",
  "Gerar chave": "Generate key",
  "Voltar": "Back",
  "Inclui futuras edições destes itens. Novos itens ficam privados.": "Includes future edits to these items. New items stay private.",
  "Itens compartilhados": "Shared items",
  "Quem tiver a chave poderá substituir o conteúdo dos itens selecionados, inclusive instruções de skills. Selecionar um MCP libera ações na conta conectada, inclusive alterações e exclusões. Escolha até seis servidores.": "Anyone with this key can overwrite selected items, including skill instructions. Selecting an MCP server allows actions on the connected account, including changes and deletions. Choose up to six servers.",
  "Leitura e edição": "Read and write",
  "Somente leitura": "Read only",
  "Permissão": "Permission",
  "Ex. Ana · Codex": "e.g. Ana · Codex",
  "Agente ou pessoa": "Agent or person",
  "Criar acesso": "Create access",
  "Autorize um servidor e selecione-o ao criar uma chave de edição. Alterar a configuração do servidor revoga esse acesso.": "Authorize a server and select it when creating a write key. Changing server settings revokes access.",
  "Conectores HTTPS": "HTTPS connectors",
  "Atualizar": "Refresh",
  "Acessos ativos": "Active access",
  "Conecte um agente à biblioteca online, mesmo com o computador desligado. Crie uma chave por agente ou pessoa da equipe.": "Connect an agent to your online library even when your computer is off. Create one key per agent or team member.",
  "Fechar": "Close",
  "Fechar menu": "Close menu",
  "Linux e CLI ↗": "Linux and CLI ↗",
  "Baixar para Mac · vMAC_VERSION": "Download for Mac · vMAC_VERSION",
  "Abrindo sua biblioteca…": "Opening your library…",
  "biblioteca.": "library.",
  "Sua": "Your",
  "Sistema": "System",
  "Escuro": "Dark",
  "Claro": "Light",
  "Tema": "Theme",
  "Portal web · SharingMD": "Web portal · SharingMD",
  "Carregando biblioteca…": "Loading library…"
}

const key = 'sharingmd.language'
export function chooseLanguage(saved, preferred) {
  if (saved === 'en' || saved === 'pt-BR') return saved
  return /^pt(?:-|$)/i.test(preferred) ? 'pt-BR' : 'en'
}

function initialLanguage() {
  let saved
  try {
    saved = localStorage.getItem(key)
  } catch {
    // When storage is blocked, retain the choice in the current URL.
  }
  const override = new URLSearchParams(globalThis.location?.search).get('lang')
  return chooseLanguage(override ?? saved, globalThis.navigator?.language)
}
export const locale = initialLanguage()
export const tr = (pt, en) => locale === 'pt-BR' ? pt : en

export function languagePicker() {
  const select = document.createElement('select')
  select.className = 'language-picker'
  select.setAttribute('aria-label', tr('Idioma', 'Language'))
  select.add(new Option('English', 'en'))
  select.add(new Option('Português', 'pt-BR'))
  select.value = locale
  select.addEventListener('change', () => {
    const url = new URL(location.href)
    url.searchParams.delete('lang')
    try {
      localStorage.setItem(key, select.value)
    } catch {
      url.searchParams.set('lang', select.value)
    }

    if (url.href === location.href) location.reload()
    else location.replace(url.href)
  })
  return select
}

// Run only on the static shell before mounting Clerk or inserting any library data.
export function localizePage() {
  document.documentElement.lang = locale
  if (locale === 'pt-BR') return
  for (const root of [document, document.querySelector('#dashboard')?.content]) {
    if (!root) continue
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode
      const key = node.data.trim()
      if (Object.hasOwn(pageText, key)) node.data = node.data.replace(key, pageText[key])
    }
    for (const el of root.querySelectorAll('[title], [aria-label], [placeholder]')) {
      for (const attr of ['title', 'aria-label', 'placeholder']) {
        const value = el.getAttribute(attr)
        if (Object.hasOwn(pageText, value)) el.setAttribute(attr, pageText[value])
      }
    }
  }
}

// Preserve identifiers and paths returned by the local and hosted APIs.
const errors = {
  "Operação inválida. Recarregue o portal.": "Invalid operation. Reload the portal.",
  "A memória mudou. Atualize a biblioteca.": "The memory changed. Refresh your library.",
  "Confira o identificador e o cabeçalho YAML. Use name igual ao identificador e preencha description.": "Check the identifier and YAML header. Set name to the identifier and fill in description.",
  "Confira o identificador, o comando e os nomes das variáveis. A URL deve usar HTTP(S) sem parâmetros ou credenciais.": "Check the identifier, command, and variable names. Use an HTTP(S) URL without parameters or credentials.",
  "Confira o identificador, o título e o texto da memória (até 200 mil caracteres).": "Check the identifier, title, and memory text (up to 200,000 characters).",
  "O item já existe ou mudou em outra sessão. Reabra antes de editar.": "This item already exists or changed in another session. Reopen it before editing.",
  "A biblioteca online comporta até 500 itens e 5 MB. Exporte e remova itens para liberar espaço.": "Your online library holds up to 500 items and 5 MB. Export and remove items to free up space.",
  "Já existe uma chave com esse nome.": "A key with that name already exists.",
  "Este item não está mais na lixeira.": "This item is no longer in the trash.",
  "Revogue uma chave antes de criar outra. O limite é de 100 chaves.": "Revoke a key before creating another one. The limit is 100 keys.",
  "Selecione até seis conectores autorizados com permissão de edição.": "Select up to six authorized connectors with write access.",
  "A seleção mudou. Atualize a lista e confira os itens.": "The selection changed. Refresh the list and review your items.",
  "A configuração mudou. Atualize a biblioteca antes de continuar.": "Settings changed. Refresh your library before continuing.",
  "Confira o endereço permitido e a credencial do servidor.": "Check the allowed address and server credential.",
  "Não foi possível proteger o token. Confira a configuração do serviço.": "Couldn’t secure the token. Check service settings.",
  "Sessão inválida.": "Invalid session.",
  "O item excede o limite de 1 MB.": "This item exceeds the 1 MB limit.",
  "Categoria inválida ou nome reservado. Para skills use letras minúsculas, números e hífens.": "Invalid category or reserved name. Use lowercase letters, numbers, and hyphens for skills.",
  "SKILL.md precisa de um cabeçalho YAML entre linhas com ---.": "SKILL.md needs a YAML header between lines containing ---.",
  "SKILL.md precisa de name igual a ": "SKILL.md requires a description and a name matching ",
  "Esperava uma pasta sem link simbólico em ": "Expected a folder without symbolic links at ",
  "Arquivo inválido ou link simbólico em ": "Invalid file or symbolic link at ",
  "Biblioteca ocupada. Tente novamente. Se o processo terminou, verifique ": "Library busy. Try again. If the process has ended, check ",
  "Pasta inválida em ": "Invalid folder at ",
  "Remova o arquivo ou pasta da skill antes de compartilhar: ": "Remove this file or folder from the skill before sharing: ",
  "Link ou arquivo especial em ": "Link or special file at ",
  "SKILL.md ausente em ": "Missing SKILL.md at ",
  "Arquivo inesperado em ": "Unexpected file at ",
  "Rota inválida.": "Invalid route.",
  "Conteúdo muito grande.": "Content too large.",
  "Conector desconhecido.": "Unknown connector.",
  "Informe autor/repositório, uma pasta do GitHub ou um SKILL.md público por HTTPS, sem credenciais ou parâmetros.": "Enter owner/repository, a GitHub folder, or a public HTTPS SKILL.md without credentials or parameters.",
  "A pasta contém um caminho inválido, link simbólico ou arquivo privado.": "The folder contains an invalid path, symlink, or private file.",
  "Não foi possível baixar a skill. Confira o link público e o limite de requisições do GitHub.": "Could not download this skill. Check the public link and GitHub rate limit.",
  "Nenhum SKILL.md encontrado nessa pasta.": "No SKILL.md found in this folder.",
  "Há mais de 500 skills. Escolha uma subpasta do GitHub.": "Over 500 skills found. Choose a GitHub subfolder.",
  "A skill excede 512 arquivos, 4 MiB no total ou 512 KiB em SKILL.md.": "Skill exceeds 512 files, 4 MiB total, or 512 KiB for SKILL.md.",
  "Uma análise já está em andamento.": "Analysis already in progress.",
  "Agente desconhecido.": "Unknown agent.",
  "Configuração específica do agente. Cadastre manualmente com outro identificador.": "Agent-specific settings. Add manually with another identifier.",
  "MCP local ausente.": "Missing local MCP server.",
  "Importação indisponível. Cadastre manualmente com outro nome.": "Import unavailable. Add manually under a different name.",
  "Bloco SharingMD removido fora do painel.": "SharingMD block removed outside the dashboard.",
  "Bloco SharingMD alterado ou preexistente. Revise o arquivo antes de aplicar.": "SharingMD block modified or already present. Review the file before applying.",
  "Configuração Claude inválida.": "Invalid Claude configuration.",
  "mcpServers inválido.": "Invalid mcpServers.",
  "MCP alterado fora do SharingMD: ": "MCP server changed outside SharingMD: ",
  "Já existe um MCP local chamado ": "A local MCP server already uses the name ",
  "Já existe um MCP local diferente chamado ": "A different local MCP server already uses the name ",
  "Conflito no MCP ": "MCP conflict for ",
  "Skill local diferente. Preserve suas edições em ": "Different local skill. Preserve your changes in ",
  "A biblioteca mudou. Atualize o painel antes de aplicar.": "Library changed. Refresh the dashboard before applying.",
  "Arquivo mudou durante a aplicação: ": "File changed while applying: ",
  "A skill mudou durante a cópia.": "The skill changed while copying.",
  'Selecione de 1 a 500 skills.': 'Select 1 to 500 skills.',
  'Há skills com o mesmo nome. Selecione apenas uma de cada.': 'Some skills share a name. Select just one of each.',
  'Selecione até 500 skills de 3 repositórios, com até 2.048 arquivos e 64 MiB por vez.': 'Choose up to 500 skills from 3 repositories, with up to 2,048 files and 64 MiB per import.',
  'Já existe um MCP com esse nome.': 'An MCP server with this name is already in the library.',
  "Não é uma pasta local.": "This isn’t a local folder.",
  "Esta skill já está na biblioteca.": "This skill is already in your library.",
  "A skill mudou durante a importação.": "The skill changed during import.",
  "Informe um remoto Git SSH, HTTPS sem credenciais ou um caminho absoluto.": "Enter a Git SSH remote, HTTPS without credentials, or an absolute path.",
  "Conteúdo inesperado no Git. Use um repositório exclusivo para a biblioteca.": "Unexpected Git content. Use a dedicated repository for your library.",
  "Conclua a operação Git pendente e volte à branch main em ": "Finish the pending Git operation and switch back to the main branch in ",
  "O remoto precisa estar vazio ou conter uma branch main do SharingMD.": "The remote must be empty or contain a SharingMD main branch.",
  "Conflito em ": "Conflict in ",
  "Preferências de acesso inválidas. Revise access.json antes de conectar os agentes.": "Invalid access preferences. Review access.json before connecting your agents.",
  "As permissões mudaram em outra janela. Atualize o painel antes de salvar.": "Permissions changed in another window. Refresh the dashboard before saving.",
  "Confira os nomes das ferramentas e as opções de acesso.": "Check tool names and access options.",
  "Gateway não autorizado. Revise e aplique as configurações em Agentes.": "Gateway unauthorized. Review and apply settings under Agents.",
  "Filtro de uso inválido.": "Invalid usage filter.",
  "Filtro de atividade inválido.": "Invalid activity filter.",
  "Pasta inválida.": "Invalid folder.",
  "A seleção mudou ou já foi importada. Atualize a prévia.": "The selection changed or was already imported. Refresh the preview.",
  "Não foi possível concluir. Memórias já copiadas: ": "Couldn’t finish. Memories already copied: ",
  "Memória não encontrada.": "Memory not found.",
  "Informe o MCP.": "Choose an MCP server.",
  "MCP não encontrado em ": "MCP server not found in ",
  "Não foi possível ler ": "Couldn’t read ",
  "Este MCP é gerenciado pelo SharingMD. Desative-o em Agentes → Acesso ou desconecte o agente.": "SharingMD manages this MCP server. Turn it off in the agent’s settings or disconnect the agent.",
  "Este MCP é gerenciado pelo SharingMD em ": "SharingMD manages this MCP server on ",
  "A configuração mudou. Atualize a lista antes de remover.": "Settings changed. Refresh the list before removing.",
  "Não foi possível remover com segurança. Execute codex mcp remove ": "Couldn’t remove it safely. Run codex mcp remove ",
  "Arquivo mudou durante a remoção: ": "File changed during removal: ",
  "Pedido inválido.": "Invalid request.",
  "Já existe um pedido de remoção pendente para ": "A removal request is already pending for ",
  "Mais de um dispositivo com este nome. Use o ID.": "More than one device has this name. Use its ID.",
  "Dispositivo não encontrado. Sincronize os dois dispositivos.": "Device not found. Sync both devices.",
  "Outra sincronização está em andamento. Aguarde e tente de novo.": "Another sync is running. Wait for it to finish, then try again.",
  "OAuth indisponível.": "Sign-in unavailable for this server.",
  "Aprove um MCP HTTP sem tokenEnv no gateway antes do login.": "Before signing in, approve this server in the gateway. It needs to use HTTP and have no token variable.",
  "Credenciais OAuth inválidas. Faça logout e entre novamente.": "The saved login is invalid. Sign out, then sign in again.",
  "Login compartilhado indisponível. Sincronize e confira a chave e o servidor.": "Shared login unavailable. Sync, then check the key and the server.",
  "Escolha uma chave de pareamento privada (permissão 600).": "Choose a private pairing key (permission 600).",
  "Arquivo da chave inválido. Copie a chave de novo do dispositivo em que você entrou.": "Invalid key file. Copy the key again from the device where you signed in.",
  "Não foi possível renovar o login compartilhado.": "Couldn’t renew the shared login.",
  "Informe o caminho do arquivo da chave. Para trocar um login existente, saia dele primeiro.": "Enter the path to the key file. To replace an existing login, sign out first.",
  "Revise o endereço do servidor.": "Review the server address.",
  "Renovação em andamento.": "Renewal in progress."
}
// What can follow the name or path in the middle of a message.
const endings = {
  " e description preenchida.": ".",
  ". Atualize a prévia.": ". Refresh the preview.",
  ". Versão local preservada. Escolha qual manter na página Sincronização do painel ou use sharingmd sync --keep local (ou --keep remote).": ". Your version is safe. Choose which one to keep on the dashboard’s Sync page, or use sharingmd sync --keep local (or --keep remote).",
  ". Atualize a lista.": ". Refresh the list.",
  ". Sincronize e tente de novo.": ". Sync and try again.",
  ". Ajuste o acesso naquele dispositivo.": ". Adjust access on that device.",
  " no Terminal.": " in your terminal."
}

export function errorMessage(message, language = locale) {
  if (language === 'pt-BR' || typeof message !== 'string') return message
  if (Object.hasOwn(errors, message)) return errors[message]
  for (const [prefix, text] of Object.entries(errors)) {
    if (!prefix.endsWith(' ') || !message.startsWith(prefix)) continue
    let rest = message.slice(prefix.length)
    for (const [ending, translation] of Object.entries(endings))
      if (rest.endsWith(ending)) rest = rest.slice(0, -ending.length) + translation
    return text + rest
  }
  return message
}
