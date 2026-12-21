# OAuth local para MCPs HTTP

Use o login quando o servidor exigir OAuth e aceitar um cliente público. Em **Gateway → Configurar**, ative o gateway, revise o MCP HTTP sem `tokenEnv` e aplique a configuração. Pelo menos um agente local precisa estar autorizado a usar esse servidor.

No app para Mac, revise e aplique **Gateway local** em **Agentes** para cada agente que deve ter acesso. Em **Servidores MCP**, abra o servidor e use **Entrar** uma vez. O app usa a CLI aprovada para abrir o navegador e verifica a conexão assim que o servidor é aberto. As credenciais de conexões diretas continuam com cada agente, como o `/mcp` no Claude Code. Uma configuração própria do agente pode permanecer fora do gateway mesmo quando o nome do servidor coincide.

Ao voltar do navegador, confira o resultado no SharingMD. O recebimento do código ainda exige a troca pela credencial e a gravação local. Se o provedor recusou o código, inicie outro login. Se a gravação falhou, confira o acesso ao servidor e as permissões da pasta OAuth. A partir da CLI 0.6.1, tokens com dois-pontos são aceitos. Se a versão anterior não salvou a credencial, entre uma vez após atualizar. Logins salvos e válidos continuam disponíveis.

## Pelo painel local

Em **Servidores MCP**, abra o servidor e escolha **Entrar**. Confira o domínio e as permissões na página do provedor antes de aceitar. O link vale por três minutos e só um navegador **da mesma máquina** conclui o login. Se você abriu o painel de um servidor por SSH, entre pelo seu computador e compartilhe o login.

A lista mostra o estado de cada login. Ao abrir um servidor, você vê até quando o acesso atual vale, de qual dispositivo ele veio e o próximo passo. **Verificar conexão** renova o acesso, se preciso, e testa a listagem de ferramentas.

## Pelo terminal

Se o provedor de autorização usa a mesma origem do MCP, execute o primeiro comando. Se usa outra origem, confirme o endereço com o administrador do provedor e use o segundo comando em seu lugar. Substitua `tarefas` pelo ID do MCP e o endereço de exemplo pela origem exata, incluindo a porta quando necessária.

```sh
sharingmd oauth login tarefas
sharingmd oauth login tarefas https://login.example.org
```

Abra o link exibido no terminal no navegador **da mesma máquina**. Confira o domínio e as permissões antes de aceitar. O link contém o estado temporário do pedido. Mantenha-o privado. O retorno usa uma porta aleatória de `127.0.0.1` por até três minutos. Reinicie os agentes que já estavam conectados para que reabram o transporte do gateway.

```sh
sharingmd oauth list
sharingmd oauth status tarefas
sharingmd oauth logout tarefas
```

`list` mostra todos os logins, com a validade e a origem de cada um. O estado é local, sem consulta ao provedor. `connected` indica uma credencial salva e sem vencimento conhecido já atingido. `expired` indica um acesso expirado ou recusado pelo servidor. O gateway tentará renovar no próximo uso se houver credencial de renovação. `inactive` indica aprovação ausente ou configuração diferente. `disconnected` indica ausência de credenciais. O logout remove a cópia local mesmo após excluir o MCP. Para encerrar sessões abertas, feche os agentes e revogue o acesso também no provedor.

## Privacidade e compatibilidade

- Os agentes autorizados no mesmo diretório de dados compartilham um login por ID e configuração exata. Alterações na definição impedem o uso da credencial antiga. Restaurar a definição e a aprovação originais pode reativá-la. Faça logout para removê-la.
- Os tokens ficam em texto simples em `~/.sharingmd/oauth/ID.json`, fora de `library/`. A pasta usa permissões POSIX `0700` e o arquivo `0600`. Use uma conta e um diretório privados, fora de repositórios Git e pastas sincronizadas. `--home` e `SHARINGMD_HOME` também mudam esse local. Processos do mesmo usuário podem ler os arquivos.
- O cliente exige HTTPS, exceto em `127.0.0.1` e `[::1]`. A descoberta exige metadados de recurso protegido (RFC 9728) com a URL do MCP e o emissor indicado. O emissor deve publicar metadados com PKCE S256 e registro dinâmico de cliente público. O app reconhece os emissores de `https://api.wisprflow.ai/connect/mcp` (`https://mcp-auth.wisprflow.com`) e `https://mcp.vercel.com` (raiz ou `/mcp`, emissor `https://vercel.com`). Para outros emissores externos, use o terminal com a origem conferida. Registro, autorização e troca de código devem usar a origem confiável. A única exceção é o MCP da Vercel com esse emissor, que pode registrar em `https://api.vercel.com/login/oauth/register` e trocar ou renovar em `https://api.vercel.com/login/oauth/token`. O cliente rejeita redirecionamentos HTTP nas chamadas diretas e URLs de endpoints com parâmetros, fragmentos ou credenciais.
- Cada login registra um cliente e solicita os escopos padrão do provedor. O gateway renova no endereço salvo, um pouco antes do vencimento. Depois de uma resposta 401, a chamada seguinte tenta renovar, mesmo quando o provedor não informa a validade, no máximo uma vez a cada cinco minutos. Uma resposta 401 ou 403 não abre o navegador, não amplia permissões e não repete a chamada. Se o provedor invalidar a credencial, refaça o login.
- Vários agentes podem usar o mesmo login ao mesmo tempo. Só um processo renova, e os outros esperam o resultado, porque muitos provedores aceitam cada segredo de renovação uma única vez.

## Compartilhar um login entre dispositivos

Atualize todos os clientes antes de ativar o pareamento. Versões anteriores rejeitam a pasta `logins/` no repositório. Use uma biblioteca Git privada e apenas dispositivos de confiança. Por padrão cada instalação mantém suas credenciais locais.

1. Nos dois dispositivos, revise os servidores e aplique o gateway em **Agentes**. O identificador e a configuração precisam coincidir. Cada dispositivo mantém suas próprias aprovações e permissões.
2. Na origem, em **Servidores MCP**, abra o servidor. No Mac, clique em **Mais opções de login** e escolha **Compartilhar login…**. No painel local, escolha **Compartilhar login**. Transfira somente o arquivo `.key` indicado por um canal privado, fora do Git. Trate a chave como uma senha.
3. Sincronize a origem e depois o destino. No destino sem login, escolha **Usar chave de outro dispositivo…** no Mac, ou **Usar login de outro dispositivo** no painel local, e informe o arquivo privado. Não substitua uma conta diferente. Para usar as duas contas, cadastre outro ID e aprove-o separadamente.
4. Abra o servidor no destino. O app testa a listagem de ferramentas automaticamente; use **Verificar conexão** para repetir o teste. Reinicie os agentes. A sincronização automática inclui renovações enquanto o app de origem estiver aberto e configurado para sincronizar. Em instalações com CLI, execute a sincronização em cada máquina.

Na origem, o primeiro comando mostra o caminho da chave. O segundo envia o arquivo criptografado.

```sh
sharingmd oauth share tarefas
sharingmd sync
```

No destino, após transferir a chave para uma pasta privada, execute

```sh
sharingmd sync
chmod 600 /caminho/privado/tarefas.key
sharingmd oauth pair tarefas /caminho/privado/tarefas.key
sharingmd reconcile
```

Cada pareamento usa uma chave aleatória de 256 bits. O Git recebe o token de acesso e a validade criptografados com AES-256-GCM em `logins/<hash>.enc`. A autenticação do arquivo inclui o ID e a configuração do servidor. O segredo de renovação e o registro OAuth permanecem na origem. Ao sincronizar, a origem renova o acesso compartilhado quando resta menos da metade da validade, para dar tempo aos outros dispositivos se ela ficar offline. Se a origem ficar offline e o acesso expirar, sincronize a origem e depois o destino. Um novo login interativo na origem encerra o compartilhamento anterior para evitar uma troca de conta silenciosa.

**Parar de compartilhar** ou `sharingmd oauth unshare tarefas` na origem remove a chave de publicação e a cópia atual na próxima sincronização. No destino, `sharingmd oauth logout tarefas` remove o vínculo local. O histórico Git pode conter versões antigas ainda válidas. Para invalidar acessos anteriores, revogue a autorização no provedor.

## Conexões duplicadas

A sincronização e `sharingmd reconcile` procuram entradas HTTP simples no Codex e no Claude Code com o mesmo ID e URL de um servidor aprovado. A remoção automática requer uma conexão direta explicitamente sem login, o gateway aplicado e uma listagem bem-sucedida com pelo menos uma ferramenta permitida. O app salva uma cópia da configuração em `~/.sharingmd/backups/` antes de alterá-la. Reinicie o agente após a mesclagem.

Um endereço igual pode representar contas diferentes. Conexões autenticadas ficam separadas até você confirmar **Confirmar mesma conta** em **Mais opções de login**, no servidor em **Servidores MCP**. A CLI equivalente é `sharingmd oauth confirm-codex tarefas https://exemplo.org/mcp` ou `confirm-claude`. Se a CLI não informar o estado, se o arquivo mudar durante a verificação ou se houver opções específicas, como cabeçalhos, a configuração direta é preservada.
