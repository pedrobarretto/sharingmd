# Conectores MCP HTTPS do SharingMD Cloud

O recurso vem desligado. Para ativá-lo, defina `MCP_ENDPOINTS` no Worker como uma **string JSON** com as URLs completas aprovadas pelo operador. Por exemplo, `["https://tools.example.com/mcp"]`. A comparação inclui caminho, porta e barra final. Remova a URL para bloquear novas operações. A lista vazia bloqueia todas.

Autorize apenas serviços públicos de confiança e sob controle de DNS conhecido. O módulo rejeita endereços IP literais, nomes locais comuns, credenciais na URL, consultas, fragmentos e redirecionamentos. A verificação do nome não resolve nem fixa o IP. A infraestrutura de saída precisa impedir acesso a endereços privados, locais e de metadados, inclusive após alterações de DNS. Não habilite o recurso em uma rede que permita esses acessos.

## Escopo e credenciais

- O gateway deve verificar a concessão, a conta e a versão atual do item antes de passar `{ id, version, config, sealed }` ao conector. Só a função `editor` permite listar ou executar ferramentas externas. A permissão cobre todas as ferramentas compatíveis do servidor, inclusive as que ele adicionar no futuro. Revise as permissões do serviço externo.
- A configuração pública usa `{ "type": "http", "url": "https://tools.example.com/mcp" }` e `sealed: null`. A presença de `tokenEnv` exige uma credencial. Seu valor nunca é usado para consultar variáveis do Worker.
- Para credenciais privadas, configure o segredo `MCP_VAULT_KEY` com 32 bytes aleatórios em Base64 padrão com preenchimento. Use uma chave exclusiva por ambiente. Não inclua a chave nem o token na configuração do item, nos logs ou no Git.
- `sealCredential(env, owner, id, version, token)` devolve uma string Base64 com IV aleatório de 12 bytes e o texto cifrado autenticado por AES-256-GCM. Passe sempre o mesmo identificador de conta em formato de texto. O vínculo com conta, item e versão impede reutilização entre eles. Gere outra versão a cada edição e solicite a credencial novamente ao trocar a versão ou a chave.
- O destino recebe o token Bearer do conector e os argumentos da chamada. O módulo cria cabeçalhos novos e descarta erros detalhados, metadados e respostas com o token literal. Um serviço malicioso pode transformar ou divulgar o token. Use tokens com privilégios mínimos e trate descrições, esquemas e resultados como dados externos não confiáveis.

## Contrato e limites

`allowedConnector(env, config)` verifica a configuração e a lista do operador. A autorização da concessão fica no gateway. `connectorTools(env, owner, entry, role)` retorna definições ou uma lista vazia. Encaminhe os nomes pelo prefixo exato `id + '__'`. O restante inclui o nome adaptado e uma impressão digital da versão, URL e definição completa da ferramenta. Prefira IDs de até 40 caracteres para clientes limitados a 64 caracteres.

`connectorCall(env, owner, entry, role, publicName, args)` consulta a lista novamente antes de enviar os argumentos. Se a definição mudar, inclusive a ordem das propriedades JSON, atualize a lista no cliente. A comparação não detecta mudanças de comportamento sem mudança de definição. O serviço externo valida os argumentos conforme o esquema. Em caso de falha, a resposta MCP traz `isError: true` e uma mensagem genérica. Um erro após o envio pode significar que a ação já ocorreu. Verifique o efeito antes de repetir.

Cada operação inicia uma conexão lógica independente via Streamable HTTP com respostas JSON, envia a notificação de inicialização e consulta uma única página de até 64 ferramentas. A execução acrescenta um quarto POST. O prazo total é de 10 segundos, com até 64 KiB por pedido e 128 KiB por resposta JSON. Aceitam-se apenas resultados com até 64 blocos de texto. Não há sessões persistentes, SSE, paginação, tarefas assíncronas ou execução local de comandos.

Execute os testes isolados com `node --test test/connectors.test.js`. Todas as chamadas externas são simuladas.
