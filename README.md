<div align="center">
  <img src="assets/icon.svg" width="72" alt="">
  <h1>SharingMD</h1>
  <p><strong>Uma biblioteca de memórias, skills e ferramentas para Claude Code e Codex.</strong></p>
  <p>
    <a href="https://sharingmd.com">Baixar</a> ·
    <a href="#comece-em-dois-minutos">Rodar localmente</a> ·
    <a href="docs/guide.md">Guia</a> ·
    <a href="CONTRIBUTING.md">Contribuir</a> ·
    <a href="LICENSE">MIT</a>
  </p>
  <img src="docs/images/usage.png" alt="Uso diário de tokens, entrada nova, cache, saída e atividade de Claude Code e Codex">
  <br>
  <sub>Painel local com dados simulados. A versão baixada pode diferir do código desta branch.</sub>
</div>

## Do Claude Code para o Codex

Peça ao Claude Code para guardar que o projeto usa `npm test`. Amanhã, abra o Codex e pergunte qual comando roda os testes. Os dois consultam a mesma nota Markdown e você pode abri-la, corrigi-la ou apagá-la.

O SharingMD é **gratuito e de código aberto**. A biblioteca local funciona sem conta e começa em `~/.sharingmd/library`. Você escolhe quais arquivos e servidores cada agente recebe.

## Comece em dois minutos

Use macOS ou Linux com Node.js 22.16 ou superior, npm e Git 2.30 ou superior. A partir do código deste repositório, rode

```sh
npm ci --ignore-scripts
npm start
```

1. Abra o link privado impresso no terminal. Guarde a chave de sessão só para você.
2. Em **Memórias**, crie uma nota. Use `[[nome-da-nota]]` para ligar uma decisão ao projeto que a motivou.
3. Em **Agentes**, revise os arquivos e comandos, conecte o agente e reinicie-o. O painel já pode ser fechado.

Também dá para [compilar o app nativo para Mac](macos/README.md), [instalar em um servidor via SSH](docs/guide.md#começar-no-computador-ou-servidor) ou [abrir o portal](https://sharingmd.com/portal/). O portal tem sua própria biblioteca e não importa automaticamente os arquivos locais.

## O que você pode fazer

| Quero… | Onde começar |
| --- | --- |
| Trazer memórias existentes | Em **Memórias**, [importe notas de Claude Code e Codex](docs/guide.md#importar-memórias-existentes) por projeto ou individualmente. |
| Compartilhar uma skill entre agentes | Em **Skills → Catálogo e GitHub** no painel local ou **Skills → Adicionar** no Mac, [revise a origem](docs/guide.md#instalar-skills-e-conectores) e escolha os agentes no [Gateway](docs/gateway.md). |
| Conferir se um servidor responde | No Mac, abra [Conexões](docs/guide.md#conferir-conexões) e clique em **Verificar conexões**. Servidores locais com comando exigem confirmação individual. |
| Entender quais ferramentas valem a pena manter | Em [Uso](docs/guide.md#uso-de-skills-e-mcps), analise 7 ou 30 dias. Leituras de arquivos aparecem separadas das invocações. |
| Bloquear uma ferramenta de escrita | Configure o [gateway local](docs/gateway.md) para o agente e desmarque a ferramenta. Servidores próprios do agente continuam independentes. |
| Levar as notas para outra máquina | Configure [sincronização com Git](docs/guide.md#sincronizar-servidor-e-mac) em um repositório privado exclusivo da biblioteca. |
| Dar acesso a uma pessoa ou agente remoto | Gere uma [chave Cloud](docs/cloud.md) com escopo de leitura ou edição. Você pode revogá-la pelo portal. |

<table>
  <tr>
    <td width="50%"><a href="docs/images/gateway.png"><img src="docs/images/gateway.png" alt="Permissões dos agentes e atividade do gateway"></a><br><strong>Gateway</strong> · atividade e erros por ferramenta</td>
    <td width="50%"><a href="docs/images/graph-dark.png"><img src="docs/images/graph-dark.png" alt="Mapa de memórias em tema escuro com notas relacionadas e referências pendentes"></a><br><strong>Grafo</strong> · notas, citações e links pendentes</td>
  </tr>
</table>

## Seus dados

- **Memórias** ficam em Markdown. Skills e configurações de MCP são arquivos que você pode inspecionar. Mantenha credenciais fora da biblioteca.
- **Uso** é a tela inicial do app e do painel local. Ao abrir essa tela, o SharingMD lê as sessões locais dos últimos sete dias. O relatório fica em memória, sem conversas ou argumentos.
- **Gateway** é o padrão nas novas conexões. Ele mantém as skills na biblioteca e entrega os arquivos aprovados sob demanda. O modo direto continua disponível. O histórico local registra metadados das chamadas, como duração e resultado. O servidor escolhido recebe os argumentos necessários à operação.
- **Cloud** guarda os itens que você envia. O serviço consegue ler esses dados. Os [conectores HTTPS](docs/connectors.md) dependem de autorização adicional.

Consulte [segurança e privacidade](SECURITY.md) antes de importar conteúdo externo, habilitar o [OAuth local](docs/oauth.md) ou compartilhar chaves.

## Desenvolvimento

O núcleo em Node.js vive em [src](src), a interface local em [public](public), o site em [site](site), o Worker em [worker](worker) e o app SwiftUI em [macos](macos).

Veja [como contribuir](CONTRIBUTING.md) e [como são publicadas as versões](docs/release.md).

Projeto independente inspirado no [Runelay](https://github.com/runelay/runelay). Distribuído sob a [licença MIT](LICENSE). As dependências mantêm suas licenças de origem.
