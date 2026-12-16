# SharingMD Cloud

A biblioteca do portal pode atender agentes por MCP mesmo com o computador desligado. O acesso é opcional. Nenhuma instalação local envia seus arquivos ao portal automaticamente.

## Configuração

1. Entre no portal com sua conta Clerk. Salve as memórias e skills que quer disponibilizar na biblioteca online.
2. Abra **Cloud → Criar acesso**. Dê um nome único, como “Ana · Codex”. Use uma chave por pessoa e por agente. O nome identifica o uso da chave, sem verificar a identidade de quem a utiliza.
3. Escolha **Somente leitura** ou **Leitura e edição**. Marque apenas os itens necessários. Quem pode editar uma skill pode alterar instruções que outros agentes lerão. Revise o conteúdo antes de usá-lo.
4. Gere a chave e copie-a para um gerenciador de segredos. A tela de criação é a única que permite copiá-la. Para compartilhar com alguém da equipe, use o recurso de compartilhamento seguro do gerenciador. Nunca coloque a chave na URL, em um prompt, no Git ou em arquivos de projeto.
5. Disponibilize a chave na variável de ambiente `SHARINGMD_CLOUD_KEY` do processo do agente. Use o valor puro, sem o prefixo `Bearer`. O portal também mostra os exemplos abaixo em **Como conectar o agente**.

### Codex

Adicione a seção a `~/.codex/config.toml` e reinicie o agente. Veja a [configuração MCP do Codex](https://developers.openai.com/codex/mcp/).

```toml
[mcp_servers.sharingmd_cloud]
url = "https://sharingmd.com/api/mcp"
bearer_token_env_var = "SHARINGMD_CLOUD_KEY"
```

### Claude Code

No arquivo `.mcp.json` de um projeto confiável, inclua a entrada em `mcpServers`. Preserve a referência literal à variável. Confira o destino antes de aprovar a conexão e verifique o servidor em `/mcp`. Veja a [configuração MCP do Claude Code](https://code.claude.com/docs/en/mcp).

```json
{
  "mcpServers": {
    "sharingmd_cloud": {
      "type": "http",
      "url": "https://sharingmd.com/api/mcp",
      "headers": { "Authorization": "Bearer ${SHARINGMD_CLOUD_KEY}" }
    }
  }
}
```

## Conectar um servidor HTTPS

O administrador precisa configurar os [destinos permitidos e o cofre](connectors.md). Depois disso, salve o servidor HTTPS na biblioteca online. Abra **Cloud → Conectores HTTPS**, confira o destino e clique em **Autorizar**. Se precisar de um token, forneça-o ali, fora da definição do MCP. Crie uma chave com **Leitura e edição** e selecione até seis conectores. Cada servidor concede acesso a todas as ferramentas compatíveis da conta conectada, inclusive futuras ferramentas de escrita.

Para retirar o acesso de todas as chaves a um servidor e excluir a credencial salva, use **Desconectar**. Editar ou excluir a definição do MCP também remove o vínculo. Revogue o token no provedor quando necessário.

## Escopo e atividade

- Uma chave só pode pesquisar e ler os itens selecionados, incluindo edições futuras. Para cada categoria compartilhada, o agente verá `search_memories` e `read_memory`, ou `search_skills` e `read_skill`. A pesquisa retorna até 30 resultados por página com `offset`.
- Editores também podem usar `save_memory` e `save_skill` nas respectivas categorias. A substituição exige a versão atual retornada pela leitura. O agente não pode criar, excluir ou conceder acesso a itens. Uma exclusão remove o item de todas as chaves, mesmo que o identificador seja reutilizado depois.
- O Worker nunca executa comandos cadastrados na biblioteca. Conectores externos dependem de configuração administrativa e autorização explícita. O modo padrão não encaminha chamadas externas.
- Use **Cloud → Atualizar** para consultar chamadas de ferramentas, falhas, latência média aproximada e horário da última chamada por chave. Expanda a lista de itens da chave para ver chamadas diretas por memória, skill ou servidor. As buscas contam apenas no total da chave. A medição começa na entrada do Worker e termina no processamento da chamada. Exclui o trajeto de volta ao cliente. Inicialização, listagem e falhas anteriores à autenticação ficam fora da contagem. Os contadores não armazenam parâmetros, conteúdo, respostas ou tokens.
- Para trocar permissões, revogue a chave e emita outra. **Revogar** exclui a chave e seus contadores e impede novas chamadas imediatamente. Chamadas já iniciadas podem terminar. A revogação não apaga cópias já recebidas por um agente. Em caso de perda, exposição ou interrupção ao gerar uma chave, atualize a lista e revogue o acesso afetado.

## Operação do serviço

O [transporte Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) recebe um objeto JSON-RPC 2.0 por `POST /api/mcp`, com `Content-Type: application/json` e `Authorization: Bearer <chave>`. Use `Accept: application/json, text/event-stream`. Respostas são JSON e notificações recebem HTTP 202 sem corpo. O servidor não cria sessões, não oferece SSE e responde 405 a GET. Aceita versões 2025-03-26, 2025-06-18 e 2025-11-25. Clientes que enviam Origin precisam usar a origem do portal. Não há fluxo OAuth para as chaves de agente.

O portal usa `POST /api/portal` com sessão Clerk para listar, emitir e revogar chaves. A biblioteca SQLite de cada conta cria suas tabelas de acesso no primeiro uso. A chave combina um identificador opaco de roteamento com 32 bytes aleatórios. O servidor armazena somente o SHA-256 da chave completa e verifica o vínculo em cada requisição. Há um limite de 100 chaves ativas por conta e 1 MiB por requisição. Mantenha cabeçalhos, corpos e parâmetros de URL fora de registros de proxy e observabilidade.

Para testar sem serviço externo, execute `node --test test/cloud.test.js test/portal.test.js`. Os testes usam Miniflare, chaves efêmeras e um cliente do SDK MCP.
