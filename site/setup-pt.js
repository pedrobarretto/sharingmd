import { version, sha } from './version.js'

const url = location.origin + '/downloads/sharingmd-' + version + '.tgz'
export const setup = {
  local:
    'Instale o SharingMD neste computador e configure o Claude Code e o Codex para compartilhar memórias, skills e MCPs.',
  server:
    'Instale o SharingMD no servidor Linux e prepare um repositório Git privado para sincronizar a biblioteca por SSH.',
  both: 'Configure o SharingMD neste computador e no meu servidor Linux. Conecte as duas bibliotecas com Git via SSH.',
}

export function instructions(mode) {
  const local = mode === 'local'
  const both = mode === 'both'
  return [
    setup[mode],
    local
      ? 'Trabalhe só nesta máquina. Não configure um remoto.'
      : both
        ? 'Identifique qual é a máquina local. Pergunte o destino SSH se ainda não o conhecer. Use apenas um acesso já autorizado. Se não puder acessar a outra máquina, entregue os comandos que faltam para executar nela.'
        : 'Confirme que a sessão é a do servidor pretendido. Se não for, peça o destino SSH e use somente acesso já autorizado.',
    'Em cada máquina, verifique Node.js >= 22.16, npm e Git >= 2.30. Use a conta do usuário, sem sudo. Se já existir uma instalação funcional do SharingMD, preserve-a e confira a versão antes de atualizar.',
    'Para instalar, baixe ' +
      url +
      ' para um arquivo temporário. Confira o SHA-256 esperado ' +
      sha +
      ' com shasum -a 256 ou sha256sum. Pare se o hash divergir. Instale o arquivo verificado com npm install --global --prefix "$HOME/.local" --ignore-scripts <arquivo.tgz>. Use export PATH="$HOME/.local/bin:$PATH". Mantenha entradas existentes no perfil do shell.',
    'Rode sharingmd status, sharingmd discover e sharingmd servers. Identifique os agentes instalados. Mostre só os nomes dos itens para eu escolher quais importar. Use sharingmd import <claude|codex> <id> para skills e sharingmd import-mcp <claude|codex> <id> --dry-run antes de importar um MCP sem a flag. Preserve configurações e dados existentes. Revise scripts e argumentos localmente e não copie credenciais, tokens ou históricos.',
    !local &&
      'No servidor, use um remoto Git privado exclusivo. Confira o remoto já configurado. Se necessário, crie apenas em uma pasta nova com umask 077 e git init --bare -b main "$HOME/sharingmd.git". Não publique nem sobrescreva dados. Confirme comigo o destino e os itens antes do primeiro envio. Execute sharingmd sync "$HOME/sharingmd.git" se esse for o remoto criado.',
    both &&
      'No computador local, use sharingmd sync usuario@servidor:sharingmd.git com o usuário e o host confirmados. Repita sharingmd sync no servidor. Preserve as duas versões em caso de conflito, sem push forçado.',
    'Em cada dispositivo, execute sharingmd apply <claude|codex> --dry-run para cada agente instalado. Mostre as mudanças e solicite minha confirmação antes de aplicar sem --dry-run. Verifique com sharingmd status. Não desative proteções nem encerre sessões em andamento.',
    local
      ? 'Mostre como iniciar o painel local com sharingmd app. A biblioteca online em sharingmd.com/portal é independente. Explique como importar arquivos revisados sem enviar dados automaticamente.'
      : 'Mantenha o painel em loopback. Explique como executar sharingmd web e encaminhar a porta com ssh -N -L 4317:127.0.0.1:4317 usuario@servidor. Explique o uso manual de sharingmd sync na origem e depois no destino.',
    'Não publique o link privado do terminal no chat. Informe o que ficou pendente e como reiniciar os agentes e testar uma nota de exemplo entre eles.',
  ]
    .filter(Boolean)
    .join('\n\n')
}

const install = 'npm install --global --prefix "$HOME/.local" --ignore-scripts ' + url
export const installCommand = install + ' && export PATH="$HOME/.local/bin:$PATH" && sharingmd status'
export const installAndOpen = install + ' && "$HOME/.local/bin/sharingmd" app'
