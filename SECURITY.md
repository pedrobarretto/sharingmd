# Segurança

## Comunicar uma falha

Use **Security → Report a vulnerability** no GitHub quando disponível. Se o botão não aparecer, peça um canal privado em uma issue sem detalhes técnicos ou dados pessoais. Não poste exemplos sensíveis na issue, em um PR ou em anexos públicos.

Informe a versão, o sistema e o impacto observado. Use dados fictícios para reproduzir o problema. Remova nomes pessoais, caminhos, credenciais e conversas. Se houver suspeita de exposição de uma credencial, revogue-a no provedor e gere uma substituta.

## Limites de confiança

- O link completo do painel local autoriza leituras e alterações, inclusive de integrações e análise de sessões. Mantenha a porta em loopback. Em um servidor remoto use um túnel SSH privado.
- Uma skill pode conter scripts e instruções. Um servidor stdio executa código com as permissões do usuário. Revise as origens, comandos e variáveis antes de aplicar. O gateway controla as chamadas que passam por ele e não isola processos.
- A biblioteca Git é um repositório de dados separado. Escolha um remoto privado e confiável. Exclusões podem continuar no histórico. Não inclua segredos em argumentos, notas, URLs ou arquivos auxiliares.
- O [login OAuth local](docs/oauth.md) grava tokens em arquivos com permissões restritas no diretório de dados, sem criptografia adicional. Outros processos do mesmo usuário podem lê-los. O pareamento opcional sincroniza um token de acesso criptografado. Guarde a chave separadamente do repositório e de seus backups. O histórico pode conter tokens válidos. Use logout e revogue o acesso no provedor quando necessário.
- Uma [chave Cloud](docs/cloud.md) representa quem a possui. Conceda somente os itens necessários. O papel de edição em um conector pode permitir ações destrutivas no serviço externo. A revogação bloqueia novas chamadas e não recolhe cópias já recebidas.
- Não anexe a pasta de dados, históricos JSONL reais, arquivos de configuração dos agentes ou relatórios completos de notarização. Os testes usam perfis temporários e dados simulados.

Consulte [o processo de release](docs/release.md) para separar as credenciais de assinatura do acesso à Cloudflare.
