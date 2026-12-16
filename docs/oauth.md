# OAuth local para MCPs HTTP

Use o login quando o servidor exigir OAuth e aceitar um cliente público. Em **Gateway → Configurar**, ative o gateway, revise o MCP HTTP sem `tokenEnv` e aplique a configuração. Pelo menos um agente local precisa estar autorizado a usar esse servidor.

No app para Mac, revise e aplique **Gateway local** em **Agentes** para cada agente que deve ter acesso. Em **Logins MCP**, use **Entrar** uma vez por servidor. O app usa a CLI aprovada para abrir o navegador e consultar o estado local. As credenciais de conexões diretas continuam com cada agente. Uma configuração própria do agente pode permanecer fora do gateway mesmo quando o nome do servidor coincide.

Ao voltar do navegador, confira o resultado no SharingMD. O recebimento do código ainda exige a troca pela credencial e a gravação local. Se o provedor recusou o código, inicie outro login. Se a gravação falhou, confira o acesso ao servidor e as permissões da pasta OAuth. A partir da CLI 0.6.1, tokens com dois-pontos são aceitos. Se a versão anterior não salvou a credencial, entre uma vez após atualizar. Logins salvos e válidos continuam disponíveis.

## Pelo terminal

Se o provedor de autorização usa a mesma origem do MCP, execute o primeiro comando. Se usa outra origem, confirme o endereço com o administrador do provedor e use o segundo comando em seu lugar. Substitua `tarefas` pelo ID do MCP e o endereço de exemplo pela origem exata, incluindo a porta quando necessária.

```sh
sharingmd oauth login tarefas
sharingmd oauth login tarefas https://login.example.org
```

Abra o link exibido no terminal no navegador **da mesma máquina**. Confira o domínio e as permissões antes de aceitar. O link contém o estado temporário do pedido. Mantenha-o privado. O retorno usa uma porta aleatória de `127.0.0.1` por até três minutos. Reinicie os agentes que já estavam conectados para que reabram o transporte do gateway.

```sh
sharingmd oauth status tarefas
sharingmd oauth logout tarefas
```

O estado é local, sem consulta ao provedor. `connected` indica uma credencial salva e sem vencimento conhecido já atingido. `expired` indica que o gateway tentará renovar no próximo uso se houver credencial de renovação. `inactive` indica aprovação ausente ou configuração diferente. `disconnected` indica ausência de credenciais. O logout remove a cópia local mesmo após excluir o MCP. Para encerrar sessões abertas, feche os agentes e revogue o acesso também no provedor.

## Privacidade e compatibilidade

- Os agentes autorizados no mesmo diretório de dados compartilham um login por ID e configuração exata. Alterações na definição impedem o uso da credencial antiga. Restaurar a definição e a aprovação originais pode reativá-la. Faça logout para removê-la.
- Os tokens ficam em texto simples em `~/.sharingmd/oauth/ID.json`, fora de `library/`. A pasta usa permissões POSIX `0700` e o arquivo `0600`. Use uma conta e um diretório privados, fora de repositórios Git e pastas sincronizadas. `--home` e `SHARINGMD_HOME` também mudam esse local. Processos do mesmo usuário podem ler os arquivos.
- O cliente exige HTTPS, exceto em `127.0.0.1` e `[::1]`. A descoberta exige metadados de recurso protegido (RFC 9728) com a URL do MCP e o emissor indicado. O emissor deve publicar metadados com PKCE S256 e registro dinâmico de cliente público. O app reconhece os emissores de `https://api.wisprflow.ai/connect/mcp` (`https://mcp-auth.wisprflow.com`) e `https://mcp.vercel.com` (raiz ou `/mcp`, emissor `https://vercel.com`). Para outros emissores externos, use o terminal com a origem conferida. Registro, autorização e troca de código devem usar a origem confiável. A única exceção é o MCP da Vercel com esse emissor, que pode registrar em `https://api.vercel.com/login/oauth/register` e trocar ou renovar em `https://api.vercel.com/login/oauth/token`. O cliente rejeita redirecionamentos HTTP nas chamadas diretas e URLs de endpoints com parâmetros, fragmentos ou credenciais.
- Cada login registra um cliente e solicita os escopos padrão do provedor. O gateway só renova tokens com vencimento conhecido no endereço salvo. Uma resposta 401 ou 403 não abre o navegador, não amplia permissões e não repete a chamada. Se o provedor invalidar a credencial, refaça o login. Em uma renovação simultânea entre processos, uma das chamadas pode falhar. Confira o resultado antes de tentar novamente.
