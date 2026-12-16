# Contribuir com o SharingMD

Descreva o problema, o comportamento esperado e como reproduzir com dados de teste. Para uma questão de segurança, siga [SECURITY.md](SECURITY.md).

## Ambiente

Use Node.js 24 para reproduzir o build da distribuição. O projeto também testa a CLI no Node.js 22.16 ou superior. Instale Git e tar. Na raiz do projeto, rode

```sh
npm ci --ignore-scripts
npm test
npm run deploy:check
```

O último comando empacota e verifica os downloads e pede ao Wrangler uma simulação local. Em um checkout sem os instaladores históricos, o build baixa os arquivos públicos e confere os SHA-256 do manifesto. A simulação dispensa credenciais da Apple e da Cloudflare.

Para testar a interface sem usar seus perfis pessoais, abra um terminal separado e execute

```sh
sandbox="$(mktemp -d)"
HOME="$sandbox" SHARINGMD_HOME="$sandbox/home" CLAUDE_CONFIG_DIR="$sandbox/claude" CODEX_HOME="$sandbox/codex" node src/cli.js web
```

No Mac, siga o [guia nativo](macos/README.md). O build de desenvolvimento usa assinatura ad hoc. Os testes de integração com serviços externos são opcionais.

## Pull requests

- Explique a mudança para quem usa o produto. Inclua testes para regressões e indique o que conseguiu validar.
- Em alterações de interface, confira teclado, telas estreitas, temas e movimento reduzido. Use dados sintéticos nas capturas.
- Não envie pacotes, tokens, dados de sessão ou perfis pessoais. Mudanças que afetam o Mac e a CLI precisam preservar a leitura dos arquivos compartilhados entre os dois.
- Para contribuições de terceiros, identifique a origem e a licença. As contribuições próprias seguem a [licença MIT](LICENSE) do projeto.

## Exportar apenas o código

`npm run export:source` gera `artifacts/SharingMD-source.tar.gz` a partir do commit atual. O pacote exclui o histórico Git, os instaladores, os pacotes da CLI e as configurações locais ignoradas. Mantém o manifesto com os hashes dos downloads antigos. Revise os arquivos e execute a varredura de segredos no conteúdo extraído antes de publicá-lo. Para começar um histórico público, use um repositório novo e configure o endereço de commit privado do GitHub antes do primeiro commit.
