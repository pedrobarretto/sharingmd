# Gateway MCP local

Claude Code e Codex podem usar uma entrada chamada `sharingmd` para acessar memórias, skills e vários servidores MCP. Novas conexões usam esse modo por padrão. As skills aprovadas ficam na biblioteca. O agente usa `search_skills` e `read_skill` para consultar instruções e referências sob demanda. Cada agente abre um processo local por stdio. As conexões e o cache existem enquanto o processo está aberto. O painel pode ser fechado. A conta online é opcional.

## Primeira conexão

1. No painel local, confira os comandos, argumentos e URLs em **Servidores MCP**. Um servidor stdio roda como seu usuário. Use apenas programas e serviços de confiança.
2. Em **Gateway → Configurar**, escolha **Gateway local** para um agente. Selecione os servidores e as skills. As ferramentas ficam liberadas por padrão nos servidores selecionados. Para bloquear uma ferramenta antes de conectar, indique o nome original na seção do servidor.
3. Clique em **Salvar e revisar**. Confira a lista e os arquivos que serão alterados. Feche o agente, aplique e abra-o de novo. O modo direto continua disponível.
4. Peça ao agente para listar as ferramentas e consultar uma memória. Acompanhe a chamada em **Gateway**. Em **Configurar**, revise as ferramentas descobertas. Bloqueie uma, salve e tente a mesma operação. O gateway confere as regras novamente em cada chamada.
5. Se o servidor HTTP exigir login, use uma variável de ambiente com `tokenEnv` ou o [fluxo OAuth local](oauth.md) para servidores compatíveis. O login via OAuth é compartilhado pelos agentes autorizados na mesma instalação.

Na CLI, execute os comandos abaixo para conectar o Codex com as preferências salvas. Para Claude Code, substitua `codex` por `claude`.

```sh
sharingmd access codex gateway
sharingmd apply codex --dry-run
sharingmd apply codex
sharingmd activity 7 codex
```

Para voltar à conexão direta, execute `sharingmd access codex direct`, revise com `sharingmd apply codex --dry-run` e aplique com `sharingmd apply codex`. Reinicie o agente. Use `sharingmd disconnect codex` para remover as integrações instaladas pelo SharingMD.

No [app nativo para Mac](../macos/README.md#gateway-local) compilado deste código, o gateway vem selecionado para novas conexões. O app inclui a CLI e prepara seu próprio Node.js. Se já usa uma CLI externa, escolha **Usar CLI do app** em **Agentes → Acesso** para migrar cada agente. Revise, aplique e autorize os serviços em **Servidores MCP**. O modo direto do app usa o MCP nativo e dispensa a CLI.

## O que muda ao aplicar

- Em modo direto, o agente chama cada servidor. No gateway, os MCPs aprovados pela instalação passam pela mesma conexão do agente. O nome público de uma ferramenta segue o formato `servidor__ferramenta`. Nomes incompatíveis ou longos recebem um sufixo calculado. Use o nome original para bloqueios. As ferramentas de memórias mantêm seus nomes.
- Bloqueios de ferramentas e desativações de servidor afetam as próximas chamadas no gateway. Uma operação já enviada pode concluir. Mudanças na instalação de skills, nos comandos, no modo e na lista de servidores requerem revisão e aplicação. Revise também as alterações recebidas do Git. O gateway só aceita definições iguais às aprovadas no dispositivo.
- A sincronização pode [mesclar entradas HTTP duplicadas sem login](oauth.md#conexões-duplicadas) após validar o gateway e criar um backup. As demais configurações próprias do agente permanecem locais. As regras cobrem apenas o tráfego que passa pelo gateway. Elas não restringem o terminal ou outras integrações do agente. Em modo direto, os bloqueios por ferramenta ficam inativos.
- O gateway encaminha ferramentas de servidores stdio ou Streamable HTTP. Recursos, prompts, tarefas assíncronas e solicitações de interação do servidor não são encaminhados. A descoberta tem prazo de oito segundos e pode retornar uma lista parcial. Há até oito chamadas simultâneas e prazo de 30 segundos para cada chamada externa. Confira o efeito de uma escrita antes de tentar novamente.
- O cache começa desativado. Por um ou cinco minutos, pode reutilizar respostas de até 64 KiB de ferramentas externas que declarem `readOnlyHint`. São no máximo 64 entradas por processo. O cache ignora as memórias internas e as conexões OAuth. Escritas e alterações de regras invalidam o cache. Mudanças feitas por outros clientes podem demorar a aparecer.

## Métricas e privacidade

**Gateway** mostra as chamadas observadas, com filtros por agente, servidor e período. A atualização ocorre a cada cinco segundos enquanto a página está visível. O painel mostra até 50 chamadas recentes e a latência média e p95. A latência inclui o processamento do gateway. A lista inclui falhas de ferramentas reconhecidas. A descoberta e os pedidos de nomes desconhecidos ficam de fora.

Os arquivos diários em `~/.sharingmd/activity/` guardam horário, agente, servidor, nome da ferramenta, duração, sucesso e uso do cache. Argumentos, respostas e detalhes de erros ficam fora do registro. Cada arquivo tem um limite de aproximadamente 8 MiB. A leitura prioriza os dias recentes e processa até 32 MiB. A primeira gravação de um novo dia UTC remove arquivos de mais de 30 dias. Use **Limpar histórico** para apagar os registros de todos os agentes.

Os arquivos `tools-AGENTE.json` guardam a última lista de nomes e o resumo criptográfico de cada configuração para a tela de permissões. Os perfis, as aprovações, a atividade e as chaves ficam fora de `library/`. Apenas logins com [pareamento explícito](oauth.md#compartilhar-um-login-entre-dispositivos) enviam uma cópia criptografada do acesso ao Git. Quem tem o link privado do painel local pode acessar esses controles.

**Uso** analisa o histórico local de sessões quando você solicita. Os dois relatórios podem incluir a mesma chamada. Leia os [critérios de contagem](guide.md#uso-de-skills-e-mcps) antes de comparar os totais.
