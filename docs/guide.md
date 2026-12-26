# Guia do SharingMD

## Começar no navegador

Entre no [portal web](https://sharingmd.com/portal/) e escolha **Nova memória**, **Skills** ou **Servidores MCP**. A biblioteca online fica na Cloudflare, separada por conta do Clerk. Para conectar agentes à biblioteca online, abra **Cloud → Criar acesso**. Escolha os itens e a permissão de cada chave. Acompanhe chamadas e revogue o acesso pelo mesmo painel. Os arquivos locais permanecem independentes. Não salve segredos na biblioteca.

No macOS 14 ou superior, [baixe o app nativo para Mac](https://sharingmd.com/downloads/SharingMD-0.6.0.dmg). Abra o DMG, arraste o SharingMD para Aplicativos e abra o app por essa pasta. Em **Agentes**, revise as alterações antes de conectar o Claude Code e o Codex. O app inclui o servidor MCP e dispensa a instalação de Node.js e da CLI. Os arquivos locais e a conta online são independentes.

Em **Conectar agentes**, escolha o computador, o servidor ou ambos e copie o prompt de instalação. Para transferir um item, abra-o, clique em **Baixar** e importe o arquivo ao criar um item da mesma categoria no painel de destino. Revise e salve. São aceitos Markdown, SKILL.md e JSON de MCP do SharingMD. Scripts e anexos das skills permanecem locais. A transferência cria uma cópia independente. Os agentes só usam a biblioteca local depois da configuração.

## Começar no computador ou servidor

Requisitos locais são Node.js 22.16 ou superior, npm e Git 2.30 ou superior. No checkout do projeto, rode

```sh
npm ci
npm start
```

Abra o link completo impresso no terminal. Ele contém uma chave temporária, muda a cada inicialização e deve ficar privado. O painel escuta em `127.0.0.1:4317`. Para outra porta, use `npm start -- --port 4318`. Para abrir o painel do servidor no Mac, estabeleça o túnel abaixo no Mac e use o link que apareceu no servidor. Deixe a porta 4317 livre no Mac durante o túnel.

```sh
ssh -N -L 4317:127.0.0.1:4317 usuario@servidor
```

1. Em **Memórias → Nova memória**, escreva uma preferência ou importe um arquivo Markdown. Por exemplo, registre o comando de testes de um projeto.
2. Em **Skills → Importar**, selecione as pastas pessoais dos agentes. Se uma skill aparecer em duas fontes, escolha qual quer copiar. Confira todos os scripts e recursos antes de compartilhá-los.
3. Em **Servidores MCP**, revise as definições pessoais compatíveis ou crie uma nova.
4. Em **Agentes**, abra cada agente, revise os caminhos e clique em **Conectar**. Feche os agentes antes de aplicar para evitar alterações simultâneas nas configurações.
5. Reinicie os agentes. Peça ao Claude Code para “salvar no SharingMD que o projeto X usa npm test”. Peça ao Codex para “buscar no SharingMD o comando de testes do projeto X”.

O painel pode ser fechado. Os agentes iniciam o MCP sob demanda. Só as memórias gravadas na biblioteca são compartilhadas. Conversas, memórias automáticas privadas e arquivos internos dos agentes permanecem fora dela.

## Importar memórias existentes

No Mac, abra **Memórias → … → Importar de Claude Code e Codex** e clique em **Buscar memórias**. No primeiro uso, o app pode baixar a versão verificada do Node.js que acompanha a CLI. No painel local, abra **Memórias → Importar memórias**. Cada busca consulta o computador onde o app ou painel está rodando. Para trazer notas do Mac e da VPS, repita a busca em cada um e sincronize a biblioteca entre eles.

A seleção começa vazia. Marque projetos inteiros ou notas individuais, revise os textos e confirme a quantidade em **Importar**. A cópia preserva os originais. A prévia identifica corpos iguais, mesmo com títulos diferentes, e bloqueia a substituição de uma nota existente. Se uma fonte mudar, atualize a prévia. O portal online continua aceitando arquivos individuais.

- Claude Code usa `~/.claude/projects/*/memory/*.md`. Índices compostos só de links e títulos ficam de fora.
- Codex usa `~/.codex/memories/`. Quando há grupos em `MEMORY.md`, cada grupo vira uma nota. Sem esse arquivo, a busca considera `raw_memories.md` ou, na ausência de ambos, as memórias geradas em `memories_1.sqlite` em modo de leitura.
- A busca respeita `CLAUDE_CONFIG_DIR` e `CODEX_HOME` do processo. Ela deixa de fora sessões, instruções globais e links simbólicos. A prévia tem limite de 5 mil notas e 32 MiB de leitura, com até 4 MiB por arquivo Markdown e 200 mil caracteres por nota.

Revise dados privados mesmo quando a prévia não indicar problemas. O filtro reconhece apenas alguns formatos de credencial. Agentes com acesso à biblioteca podem ler as cópias e a sincronização Git pode enviá-las ao remoto configurado.

## Instalar skills e conectores

No painel local, abra **Skills → Catálogo e GitHub**. No Mac, abra **Skills → Adicionar**. Selecione várias skills no catálogo ou abra **GitHub ou URL**. Cole `autor/repositório`, a URL de uma pasta ou de um `SKILL.md` no GitHub, ou um link HTTPS direto. Selecione tudo ou filtre os resultados e selecione apenas os que aparecerem. As escolhas anteriores ficam marcadas quando você muda a busca. Itens já presentes na biblioteca ficam identificados. Se houver várias versões com o mesmo nome, escolha uma. Confira o texto, a origem e os arquivos de apoio antes de instalar.

O instalador por URL usa HTTPS público via IPv4, sem credenciais, parâmetros ou redirecionamentos. Um link direto traz apenas o Markdown. Uma pasta pública do GitHub inclui arquivos de apoio da mesma revisão. No instalador da CLI e do painel local, cada pasta pode conter até 512 arquivos e 4 MiB, com até 512 KiB em `SKILL.md`. Cada lote aceita até 500 skills de três repositórios, 2.048 arquivos e 64 MiB. Se qualquer arquivo mudar entre prévia e confirmação, a instalação é interrompida. O instalador não executa scripts nem substitui uma skill existente.

No painel local, em **Servidores MCP → Conectores oficiais**, escolha um ou mais serviços. Confira os domínios e adicione as definições à biblioteca. No Mac, abra **Servidores MCP → Adicionar**. A entrada do GitHub usa a variável local `GITHUB_PERSONAL_ACCESS_TOKEN`. Para provedores com OAuth compatível, aprove a conexão e use **Entrar**. Cada provedor controla a autorização, os escopos e os planos disponíveis.

Em um servidor sem interface gráfica, use a mesma CLI. Se a resposta trouxer `choices`, repita o primeiro comando com a URL escolhida. Substitua `VERSAO` pelo campo `version` da prévia que você conferiu.

```sh
sharingmd install https://github.com/anthropics/skills/tree/main/skills/frontend-design
sharingmd install https://github.com/anthropics/skills/tree/main/skills/frontend-design --confirm VERSAO
sharingmd connectors
sharingmd connector openai-docs --dry-run
sharingmd connector openai-docs
sharingmd apply codex --dry-run
```

Revise as permissões em cada máquina antes de executar `sharingmd apply codex`. O painel via SSH usa o histórico e a biblioteca do servidor. Para compartilhar a biblioteca, [configure a sincronização Git](#sincronizar-servidor-e-mac). Os relatórios de uso continuam separados por dispositivo.

## Gateway e permissões

No painel local, em **Gateway → Configurar**, ou no Mac, em **Agentes → Acesso**, escolha as skills e os MCPs de cada agente. Novas conexões usam **Gateway local**. Em conexões antigas, escolha esse modo para centralizar as chamadas, bloquear ferramentas e acompanhar erros, latência e acertos de cache. Clique em **Salvar e revisar**, confira os comandos, aplique e reinicie o agente. Consulte o [guia de configuração](gateway.md) e o [login OAuth](oauth.md).

Para compartilhar com uma equipe, crie uma chave do [Cloud](cloud.md) por pessoa ou agente. A chave permite leitura ou edição dos itens selecionados. Os [conectores HTTPS](connectors.md) dependem de aprovação explícita e configuração do administrador.

## Memórias conectadas

Use `[[plano-do-projeto]]` no corpo de uma nota para citar a memória com esse identificador. No painel local, no portal e no app do Mac, abra **Grafo de memórias** para explorar as referências, ver quem citou a nota e encontrar links pendentes. Os números nos nós somam as referências recebidas e enviadas. Na web, arraste uma nota para separar caminhos e clique em **Reorganizar** para restaurar a posição inicial. Em **Memórias**, use o alfinete para priorizar uma nota nas listas e buscas. A fixação vale para a instalação ou conta atual e preserva o Markdown.

## Busca de contexto pelos agentes

Com a consulta `publicacao canario`, o agente encontra “Publicação canário” mesmo sem digitar os acentos. A busca exige todos os termos no item. Ela dá mais peso ao identificador, ao título ou à descrição e favorece trechos que reúnem os termos. Em caso de empate, mantém a ordem da lista. Uma consulta vazia lista os itens. As ferramentas MCP aceitam até 256 caracteres de consulta e devolvem até 30 resultados por página. Use `offset` para avançar.

- `search_memories` traz um trecho de até 240 caracteres e até três IDs em cada direção. `links` indica as notas citadas e `backlinks` mostra quem citou a nota. Use `read_memory` para conferir o original antes de editar.
- `search_skills` pesquisa o texto de `SKILL.md` e devolve uma prévia compacta, sem o cabeçalho YAML. No gateway, `read_skill` recebe `id` e um `path` relativo opcional. O padrão é `SKILL.md`. Para continuar, passe `nextOffset` como `offset`. O agente recebe somente texto da versão aprovada. No modo direto, abra a cópia instalada. A prévia pode omitir etapas e condições.

No modo direto, revise e reaplique a conexão existente e reinicie o agente para habilitar a busca de skills. O comando antigo `sharingmd mcp` continua servindo apenas memórias. A conexão configurada para cada agente pesquisa somente as versões aplicadas e ainda habilitadas. Depois de alterar uma skill na biblioteca, revise e aplique novamente. O gateway também respeita bloqueios por ferramenta.

O índice fica na memória do processo. A cada busca, o SharingMD confere os itens disponíveis, reaproveita trechos das versões inalteradas e refaz as conexões visíveis. O Cloud restringe resultados e conexões à seleção da chave. Referências escritas literalmente no Markdown continuam no texto compartilhado, inclusive quando a nota citada está fora da seleção.

## Uso de skills e MCPs

**Uso** abre automaticamente no painel local e no app do Mac. Escolha 7 ou 30 dias e Claude Code, Codex ou ambos. O total do período fica visível enquanto você aponta para um dia e confere entrada, cache, saída e requisições. Clique para fixar a data, use as setas para navegar e pressione Esc para soltar. No navegador, também é possível abrir a tabela.

No Mac, clique nas métricas de chamadas MCP, usos de skills ou taxa de erro para mudar o gráfico. Ordene as listas pelo último uso, número de falhas ou total de usos. Selecione um servidor para ver as ferramentas dele ou escolha `sharingmd` para acompanhar buscas, leituras e gravações de memórias. A lista **Sem uso** compara nomes da biblioteca com os eventos do período.

No checkout, a CLI retorna JSON. Os exemplos mostram os últimos sete dias, os últimos 30 dias do Codex e o uso do MCP de memórias no Claude Code.

```sh
node src/cli.js usage
node src/cli.js usage 30 codex
node src/cli.js usage 7 claude sharingmd
```

- **Tokens** — O total soma entrada nova, leituras de cache e saída. A criação de cache do Claude conta como entrada nova. O Codex já inclui o cache na entrada, por isso ele é descontado antes da soma. O percentual de cache mostra a fração do total lida do cache. Os agentes registram tokens por requisição. Ao filtrar por servidor MCP, o gráfico de tokens fica oculto. O contexto inicial, quando exibido, é uma estimativa separada.
- **Origem** — O app e o painel local reaproveitam as leituras recentes ao trocar filtros. **Atualizar** força uma nova leitura dos arquivos JSONL em `~/.claude/projects` e `~/.codex/sessions`, respeitando `CLAUDE_CONFIG_DIR` e `CODEX_HOME`. A análise inclui outros projetos e itens de fora da biblioteca. `--home` muda apenas a biblioteca. Em um túnel SSH, o histórico e os dias do gráfico são os do servidor.
- **Privacidade** — Esses arquivos podem conter conversas e dados sensíveis. O SharingMD processa os registros em memória. O relatório inclui nomes de ferramentas, servidores e skills, horários, agente, contagens e resultados de sucesso ou erro. Não inclui comandos, argumentos, conteúdo de mensagens, respostas ou IDs de sessão. O app não salva o relatório, não o sincroniza por Git e não o envia ao portal. Quem tiver o link privado do painel local também pode solicitar essa análise.
- **Skills** — O total inclui chamadas da ferramenta `Skill` no Claude Code, blocos de skill selecionada no Codex e pedidos simples de leitura de `skills/<nome>/SKILL.md` no Codex. A primeira página de uma leitura bem-sucedida de `SKILL.md` via `read_skill` conta como leitura de skill e chamada MCP. As leituras são identificadas separadamente. Podem ser repetidas e não comprovam que o agente seguiu as instruções.
- **MCP** — Cada ID de chamada conta uma vez por agente. A taxa de erro divide as falhas pelas chamadas com resultado conhecido. Em sessões com o gateway local, nomes no formato `servidor__ferramenta` são atribuídos ao servidor de origem. Nomes transformados por limite de tamanho ou caracteres incompatíveis permanecem em `sharingmd`. A atividade recente mostra até 30 registros no painel local. No Mac, a busca cobre o período inteiro e exibe até 300 ocorrências que atendem aos filtros. Configuração, instalação e sincronização não contam como uso.
- **Cobertura** — A leitura prioriza arquivos modificados mais recentemente, até 512 MiB por agente. A interface avisa quando atinge o limite ou encontra registros relevantes inválidos ou grandes demais. Logs apagados, sessões arquivadas, formatos desconhecidos e chamadas sem registro podem ficar de fora. Abra **Dados parciais** para conferir as contagens. Use **Atualizar** após novas sessões.

## Download e instalação

A [página pública do SharingMD](https://sharingmd.com) oferece o app nativo para Mac, o portal web, o lançador para Linux e a CLI para macOS e Linux. Em [Setup](https://sharingmd.com/#setup), escolha **Local**, **Servidor** ou **Ambos** para gerar um prompt de instalação com a URL e o SHA-256 da CLI. A opção local mantém a biblioteca no dispositivo.

No desktop Linux, extraia o pacote e execute o lançador SharingMD dentro da pasta. Ele usa o Node.js instalado e abre o painel privado no navegador. Para parar o servidor iniciado pelo app, use **Encerrar app** no painel.

Para testar a CLI 0.4.0 deste checkout no Mac ou no Linux antes da publicação, instale o pacote gerado no seu usuário. O DMG 0.6.0 distribuído anteriormente não contém as novas telas. Para testá-las, [compile o app](../macos/README.md).

```sh
npm ci
npm run build
npm install --global --prefix "$HOME/.local" --ignore-scripts ./dist/downloads/sharingmd-0.4.0.tgz
export PATH="$HOME/.local/bin:$PATH"
sharingmd status
```

Execute `sharingmd app` para iniciar o painel e abrir o navegador ou `sharingmd web` em servidores sem interface gráfica. Inclua o ajuste de PATH no perfil do shell se necessário. Os comandos abaixo usam `sharingmd`. No checkout você também pode usar `node src/cli.js` no lugar de `sharingmd`, sem instalação global. Se mudar o caminho da instalação ou a versão local do Node, reaplique em **Agentes**.

## Sincronizar servidor e Mac

Use um **remoto privado e exclusivo da biblioteca**. O código do app e os dados pessoais ficam separados. Escolha um servidor e um usuário SSH de confiança. Primeiro, no servidor, a partir do checkout do projeto, crie o remoto uma vez.

```sh
umask 077
git init --bare -b main "$HOME/sharingmd.git"
node src/cli.js sync "$HOME/sharingmd.git"
```

Depois, no Mac, use SSH com chave já autorizada e host conhecido. O caminho após os dois pontos é relativo à pasta pessoal do usuário SSH.

```sh
sharingmd sync usuario@servidor:sharingmd.git
sharingmd apply all --dry-run
sharingmd apply all
```

Também é possível informar esses endereços em **Sincronização**. No Mac, **Testar acesso** permite conferir um endereço antes de sincronizar. No painel local, **Testar remoto** consulta o repositório configurado. A verificação consulta as branches sem baixar nem enviar a biblioteca. A primeira sincronização bem-sucedida salva o endereço nesta máquina. Um Git HTTPS privado com autenticação local do Git também funciona. Nunca inclua credenciais na URL.

- A sincronização pela CLI e pelo painel local é **manual e bidirecional**. No app para Mac, você também pode ativar a sincronização automática. Execute `sharingmd sync` na origem e depois no destino. É possível trabalhar offline e sincronizar mais tarde.
- Em um servidor, `sharingmd sync --watch` repete a sincronização a cada minuto.
- O comando registra mudanças locais, busca a branch `main`, combina edições compatíveis e envia o resultado sem forçar o push. Se outro dispositivo publicar ao mesmo tempo, o comando busca a atualização e tenta de novo.
- Os agentes continuam consultando e salvando memórias durante a sincronização. Se ela falhar em segundo plano, o painel mostra o motivo até a próxima que funcionar.
- As notas ficam disponíveis imediatamente nas consultas MCP. Para propagar mudanças em skills ou MCPs, revise e aplique em cada dispositivo. Sincronizar não executa scripts nem instala ferramentas.
- Exclusões também são sincronizadas. O Git mantém versões antigas, inclusive de segredos adicionados por engano. Revogue segredos expostos.

### Se houver conflito

Há conflito quando dois dispositivos mudam o mesmo item antes de sincronizar. O SharingMD preserva a versão local, não envia nada e mostra as duas versões na página **Sincronização** do painel local, com a data e o dispositivo de cada uma quando conhecidos. Escolha qual manter em cada item e conclua. Se um dos textos mudar enquanto você compara, o painel pede uma nova escolha. Uma skill conta como um único item, com todos os arquivos da versão escolhida.

No terminal, escolha um lado para todos os itens em conflito.

```sh
sharingmd sync --keep local   # mantém as versões deste dispositivo
sharingmd sync --keep remote  # mantém as versões do repositório
```

A versão que não foi escolhida continua no histórico do Git. Para combinar trechos das duas, copie o que falta, mantenha uma delas e edite o item depois.

Você também pode mesclar manualmente com sua identidade Git, na biblioteca da máquina que reportou o conflito.

```sh
cd ~/.sharingmd/library
git merge --allow-unrelated-histories FETCH_HEAD
# Edite os arquivos em conflito, remova os marcadores e marque cada um como resolvido.
git add -- memories/exemplo.md
git commit
sharingmd sync
```

Para cancelar uma resolução manual em andamento, use `git merge --abort`. Se o conflito ocorreu no primeiro uso, repita `sync` com o endereço do remoto.

## O que é instalado

| Agente | Instruções pessoais | Cópias de skills no modo direto | MCPs |
| --- | --- | --- | --- |
| Claude Code | `~/.claude/CLAUDE.md` | `~/.claude/skills/` | `~/.claude.json` |
| Codex | `~/.codex/AGENTS.md` | `~/.agents/skills/` | `~/.codex/config.toml` |

O SharingMD respeita `CODEX_HOME`, `CLAUDE_CONFIG_DIR` e um `AGENTS.override.md` global não vazio na conexão inicial. Um bloco delimitado orienta os agentes a consultar as ferramentas `search_memories`, `read_memory` e `save_memory`. A edição de uma nota existente requer a versão lida para evitar perda de alterações.

No gateway, cada agente recebe uma entrada `sharingmd`. As skills ficam em `~/.sharingmd/library/skills`. Ao migrar, o SharingMD faz backup e retira apenas as cópias que ele gerenciava. No modo direto, a biblioteca é a fonte das cópias de skills. Edite nela após importar. Mudanças locais divergentes bloqueiam a aplicação. Compare as pastas antes de resolver. Uma skill pessoal já idêntica é preservada ao desconectar. Um MCP nativo equivalente continua sob controle do agente original. Para manter duas configurações diferentes, use identificadores distintos.

```sh
sharingmd status
sharingmd discover
sharingmd import claude minha-skill
sharingmd add memories meu-projeto ./notas.md
sharingmd servers
sharingmd import-mcp codex docs --dry-run
sharingmd import-mcp codex docs
sharingmd apply all --dry-run
sharingmd apply all
sharingmd search "meu projeto"
sharingmd disconnect claude --dry-run
sharingmd disconnect claude
```

### Conferir conexões

No Mac, abra **Conexões** para distinguir a configuração local do resultado dos testes. **Verificar conexões** atualiza a lista, consulta as CLIs dos agentes, testa logins salvos do gateway e verifica a leitura do Git configurado. O app mostra o horário de cada resposta. **Configurado** indica que o vínculo está presente nos arquivos do agente. **Ferramentas verificadas** indica que o servidor respondeu à consulta de ferramentas. As permissões podem ser diferentes entre agentes.

Servidores com comando local ou token exigem um teste manual no detalhe do MCP. Revise a configuração antes de confirmar. O teste pode baixar e iniciar código da origem escolhida. O SharingMD solicita a lista de ferramentas sem chamar nenhuma delas. Em **Dispositivos**, a data da última publicação indica quando o inventário foi produzido. A máquina pode estar offline agora.

### MCPs instalados nos agentes

Veja todos os servidores que Claude Code e Codex carregam neste dispositivo e nos outros que sincronizam a mesma biblioteca, como o Mac e uma VPS. A lista inclui servidores adicionados fora do SharingMD com `claude mcp add` ou `codex mcp add`, os de todos os projetos e os do escopo local de cada projeto do Claude Code. **Local** indica um comando executado no dispositivo. **HTTP** no Mac ou **Remoto** no painel indica uma conexão HTTP ou SSE. A lista mostra o comando ou a URL sem consultas, cabeçalhos, valores de variáveis ou argumentos com aparência de segredo.

No Mac, abra **MCPs instalados** e escolha **Este Mac** ou outro dispositivo. Use **Atualizar** para consultar novamente as configurações e os logins locais. No painel local, as seções ficam em **Servidores MCP**. **Verificar logins** consulta a CLI de cada agente deste dispositivo e indica, por exemplo, **Login necessário** para um servidor remoto ainda não autorizado. **Remover** apaga apenas aquela entrada do arquivo do agente e salva um backup em `~/.sharingmd/backups`. Reinicie o agente depois. Um login já feito continua guardado pelo agente. Revogue-o no serviço se não for mais usá-lo. As entradas criadas pelo SharingMD aparecem como gerenciadas. Para retirá-las, desative o servidor em **Agentes → Acesso** do dispositivo ou desconecte o agente.

```sh
sharingmd installed
sharingmd installed status
sharingmd remove-mcp claude expo --project ~/projetos/app --dry-run
sharingmd remove-mcp codex expo
sharingmd remove-mcp claude expo --project /home/ana/app --device minha-vps
```

Use `--project` somente para um servidor do escopo local de um projeto do Claude Code. Com `--device`, informe o caminho do projeto como aparece na lista daquele dispositivo. Se o Codex guardar o servidor em uma tabela inline, a remoção é recusada sem alterar o arquivo. Nesse caso, use `codex mcp remove`.

#### Outros dispositivos

Cada sincronização publica a lista do dispositivo em `devices/ID/inventory.json` no repositório da biblioteca. O identificador e o nome ficam em `~/.sharingmd/device.json`, fora do Git. O nome inicial é o do computador. Para trocá-lo, edite o campo `name` e sincronize. A lista só muda no Git quando um servidor muda. Os caminhos dos projetos aparecem para quem tem acesso ao repositório.

Remover um servidor de outro dispositivo cria um pedido em `devices/ID/requests/`. O pedido viaja na próxima sincronização. O dispositivo de destino aplica a remoção sozinho na sincronização seguinte, com backup, e publica o resultado. Ele recusa o pedido se a entrada tiver mudado desde a publicação da lista ou se o SharingMD gerenciar o servidor. Quem pode escrever no repositório pode pedir remoções. Não pode adicionar servidores nem executar comandos por esse caminho.

O app do Mac sincroniza sozinho com **Sincronizar automaticamente** ativado. Em uma VPS, mantenha a CLI sincronizando a cada minuto:

```sh
sharingmd sync --watch
```

Com systemd, use um serviço de usuário com `ExecStart=/caminho/para/sharingmd sync --watch` e `Restart=on-failure`. Atualize todos os dispositivos antes de usar este recurso. Versões anteriores do app e da CLI recusam a pasta `devices/` no repositório.

## Formatos e privacidade

Os dados da CLI e do painel local ficam em `~/.sharingmd`. Use `--home PASTA` ou `SHARINGMD_HOME` para alterar o armazenamento. Essa opção **não** muda o destino das configurações pessoais. Para testar com agentes fictícios, isole também `HOME`, `CODEX_HOME` e `CLAUDE_CONFIG_DIR`, como na suíte de testes.

| Diretório | Conteúdo |
| --- | --- |
| `library/memories/` | Arquivos `.md` com título em H1 e corpo Markdown |
| `library/skills/` | Uma pasta por skill com `SKILL.md`, cabeçalho YAML `name` e `description`, scripts e recursos |
| `library/mcps/` | Um JSON por servidor adicional |
| `library/devices/` | Lista de MCPs publicada por dispositivo e pedidos de remoção pendentes |
| `device.json` | Identificador e nome deste dispositivo, fora do Git |
| `backups/` | Cópias locais de arquivos substituídos, potencialmente sensíveis |
| `trash/` | Itens removidos pelo painel, apenas neste dispositivo |

Somente as pastas de `library/` são sincronizadas. Isso inclui os logins criptografados em `library/logins/`. Para restaurar um item da lixeira, copie-o para o diretório de origem e sincronize. Se um processo for interrompido abruptamente e deixar `~/.sharingmd/.lock`, confira o PID no arquivo e só remova o bloqueio se o processo tiver encerrado.

Exemplo de `library/mcps/docs.json` para um servidor HTTP com token opcional.

```json
{
  "type": "http",
  "url": "https://example.com/mcp",
  "tokenEnv": "DOCS_TOKEN"
}
```

Exemplo de `library/mcps/local.json` para um comando instalado nas duas máquinas.

```json
{
  "type": "stdio",
  "command": "meu-servidor-mcp",
  "args": ["--stdio"],
  "env": ["PROJECT_ID"]
}
```

Instale os executáveis e configure as variáveis no ambiente de cada agente. O importador aproveita os nomes das variáveis e descarta seus valores. Ele recusa cabeçalhos literais e opções não portáveis. Logins OAuth ficam locais por padrão e aceitam [pareamento criptografado opcional](oauth.md#compartilhar-um-login-entre-dispositivos). Argumentos, URLs, notas e recursos de skills são texto ou arquivos versionados, sem criptografia adicional do app. Revise-os antes de enviar. A validação bloqueia links simbólicos e alguns arquivos sensíveis em skills, mas não detecta todo segredo.

Referências de integração com [memória do Claude Code](https://code.claude.com/docs/en/memory), [skills do Claude Code](https://code.claude.com/docs/en/skills), [MCP do Claude Code](https://code.claude.com/docs/en/mcp), [AGENTS.md](https://developers.openai.com/codex/guides/agents-md/), [skills do Codex](https://developers.openai.com/codex/skills/) e [MCP do Codex](https://developers.openai.com/codex/mcp/).

## Publicação na Cloudflare

O site e os pacotes ficam nos assets estáticos do Worker. O Worker valida o token do Clerk em cada requisição do portal. O identificador verificado do usuário seleciona um Durable Object SQLite exclusivo em `LIBRARIES`. O limite por conta é de 500 itens e 5 MB no total, com requisições de até 1 MB. Os dados online são legíveis pelo serviço e ficam sujeitos à retenção de backups da Cloudflare. A exclusão online não usa a lixeira local. O login no site não libera acesso direto ao computador. Para um servidor remoto use SSH. Não publique o diretório pessoal, os arquivos do agente ou a porta 4317.

Para publicar a instalação oficial, siga o [processo de release](release.md). O workflow usa GitHub Releases como arquivo de versões e distribui os pacotes em Workers Static Assets. A assinatura manual em um Mac de confiança continua disponível no [guia nativo](../macos/README.md).

### Configuração inicial do domínio

As instruções abaixo são para o operador de uma instalação. Em um fork, ajuste antes as origens e os hosts do Worker, a identidade do app, os domínios permitidos, o Clerk, os exemplos de integração e o nome do Worker. Não aponte uma instalação independente para contas ou credenciais de produção do projeto.

No servidor, use `npx wrangler login --device --browser=false --scopes account:read workers_scripts:write` para autorizar o Wrangler sem trocar tokens pelo chat. Se já houver um token de outro projeto no ambiente, use `env -u CLOUDFLARE_API_TOKEN npm run deploy` para selecionar o login OAuth. Como alternativa, use as variáveis `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`. Para produção, defina `CLERK_PUBLISHABLE_KEY` em `.env.clerk.local` ou no ambiente. Apenas a chave publicável da instância de produção é aceita. Não é necessária uma Secret Key. A verificação usa a assinatura RS256 e as chaves públicas do emissor em `clerk.sharingmd.com`, conferindo também validade, origem e sessão.

1. Adicione a zona `sharingmd.com` na Cloudflare, preserve os registros em uso e confirme os nameservers no registrador.
2. Em Clerk Production → Domains, copie os CNAMEs fornecidos pelo próprio app. Na Cloudflare, mantenha os registros do Clerk em **DNS only**. Verifique os registros e a emissão dos certificados no Clerk.
3. Com a zona ativa, vincule o domínio personalizado ao Worker e a rota de www e verifique o redirecionamento do portal antes de usar o workflow.
4. Confira o acesso em `https://sharingmd.com/portal/`. Os downloads são públicos. O endereço workers.dev mantém o site público e os downloads. Apenas o domínio canônico aceita sessões. A rota de www requer o respectivo CNAME com proxy da Cloudflare.

### Proteções de produção

O Wrangler desativa as URLs de prévia e os logs automáticos de invocação. O Worker registra erros da API com o nome do evento, a rota fixa e o status HTTP. Mantenha tokens, parâmetros de consulta, conteúdo da biblioteca e detalhes de exceções fora dos logs.

As configurações da zona ficam na Cloudflare, fora do deploy do Worker. Ao migrar a zona, confira o redirecionamento para HTTPS, TLS mínimo 1.2 e HSTS (inicialmente 86.400 segundos, sem incluir subdomínios ou usar preload). Confira também a regra de limite de requisições para `sharingmd.com/api/*`. O limite inicial é de 60 requisições por IP por centro de dados em 10 segundos, com bloqueio de 10 segundos. Monitore respostas 429 em redes com IP compartilhado.

Após publicar, confira a página inicial, o portal, a configuração pública do Clerk e os hashes dos downloads. No painel do Clerk, revise a autenticação em dois fatores dos administradores, os controles de cadastro, a duração das sessões e os eventos de login da instância de produção.

## Desenvolvimento

`npm test` executa os testes com perfis temporários, dois clientes MCP e um repositório Git local e um Worker isolado no Miniflare com chaves JWT efêmeras. O workflow de CI cobre Linux e macOS com Node 22 e 24.

### Identidade e temas no build de desenvolvimento

A landing, o portal e o painel local começam no modo **Claro**. O seletor fica no cabeçalho do site, no menu em telas pequenas e na barra lateral da biblioteca. **Sistema** acompanha as mudanças do dispositivo. A preferência fica no navegador por origem. O app para Mac tem seu próprio seletor e guarda a escolha no Mac.

O símbolo é uma fita dobrada em S. Após editar [o vetor](../assets/icon.svg), execute `node scripts/build-icons.js` para gerar os PNGs claro e escuro usados pelo Mac e pela web. O build nativo usa esses arquivos diretamente. O site combina Inter, Newsreader em itálico e JetBrains Mono, servidas localmente. O SwiftUI usa as famílias do sistema.

| Uso | Claro | Escuro |
| --- | --- | --- |
| Fundo | `#FAF9F6` | `#191A18` |
| Superfície | `#FFFFFF` | `#232421` |
| Texto principal | `#23231F` | Marfim |
| Links e foco | `#C54018` | `#FF9068` |

O laranja vivo `#E65327` destaca ilustrações e títulos grandes. A confirmação de uma operação usa texto e ícone junto com a cor. A demonstração da landing roda uma vez e pode ser repetida. Com movimento reduzido, os exemplos aparecem já concluídos.
