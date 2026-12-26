# SharingMD para macOS

App nativo em SwiftUI para macOS 14 ou superior, com binários universais para Apple Silicon e Intel. O app e o servidor MCP são executáveis Swift. O modo direto funciona sem Node, npm ou a CLI do SharingMD. O gateway inclui a CLI e instala uma cópia privada do Node.js. Também aceita uma CLI externa. A sincronização opcional usa o Git do macOS e requer as ferramentas de linha de comando do Xcode e acesso ao remoto.

## Atualizar o app

Se você usa a versão 0.6.0 ou anterior, baixe a primeira versão com o atualizador pelo [site](https://sharingmd.com) quando ela estiver disponível. Feche o app e substitua a cópia em Aplicativos. Sua biblioteca fica fora do app.

Nas versões oficiais com Sparkle, o SharingMD consulta o site uma vez por dia enquanto está aberto. Quando aparecer **Atualizar para…** na barra lateral, salve suas edições, clique no botão e confirme a instalação e a reabertura. Você também pode usar **SharingMD → Buscar atualizações…** ou desativar a verificação automática nesse menu. O atalho ⌘R atualiza a tela aberta.

A consulta usa HTTPS e não envia suas notas, skills, servidores ou sessões. O serviço de distribuição recebe os dados normais da conexão, como IP e versão do cliente. As compilações locais de desenvolvimento não consultam o canal oficial.

## Primeiro teste no seu Mac

Instale o Xcode 26 ou posterior (Swift 6.2 ou mais recente). O SDK do macOS 26 habilita a aparência nativa da janela e da barra lateral no Tahoe. O app continua rodando a partir do macOS 14. Abra o Xcode uma vez para instalar os componentes.

O build usa o SDK do Xcode selecionado. Antes de assinar, o script confere o SDK gravado no executável para Intel e Apple Silicon. Se alguma arquitetura indicar uma versão inferior a 26, confira `xcode-select -p` e `xcrun --sdk macosx --show-sdk-version` e recompile.

Para compilar a CLI incluída, use Node.js 22.16 ou superior e npm. Na raiz do projeto, execute os comandos abaixo no Terminal.

```sh
npm ci --ignore-scripts
cd macos
swift test
./build.sh
open out/SharingMD.app
```

O build local tem assinatura ad hoc e serve somente para desenvolvimento no Mac que o compilou. Não publique esse arquivo. Para simular a primeira execução sem usar seus dados, rode `./check-app.sh` após `./build.sh`. Ele usa uma biblioteca temporária.

No app, comece em **Memórias → Criar**. O app lê os arquivos de `~/.sharingmd/library`, com os mesmos formatos e bloqueio de escrita da CLI. Para separar bibliotecas, defina `SHARINGMD_HOME` antes de iniciar o executável. Isso não muda os perfis pessoais dos agentes.

- Em **Skills → Adicionar**, escolha uma ou mais opções no catálogo. Em **GitHub ou URL**, cole `autor/repositório`, um link público, uma pasta do GitHub ou um comando como `npx skills add anthropics/skills --skill pdf`. **Selecionar tudo** inclui as opções disponíveis. Com uma busca, **Selecionar resultados** mantém as escolhas fora do filtro. Quando houver várias versões com o mesmo nome, escolha uma delas. Abra o ícone de olho para ler a skill e confira a origem e os scripts antes de ativá-la. Pastas do GitHub incluem arquivos de apoio da revisão consultada. Links HTTPS diretos importam apenas `SKILL.md` e podem exigir o preparo do Node.js privado.
- Em **Servidores MCP → Adicionar**, escolha um servidor do catálogo ou cole uma URL HTTP ou um comando como `npx -y @playwright/mcp@latest`. Depois de adicionar, alterne entre **Resumo** e **JSON** para conferir os detalhes da conexão e o arquivo original. A aba **GitHub** reconhece definições compatíveis em `.mcp.json`, `mcp.json` e `server.json`. Quando um servidor exigir opções adicionais, confira o README do projeto. Informe apenas nomes de variáveis de ambiente. O app não executa comandos colados. Servidores locais precisam do executável correspondente no agente.
- **⌘K** busca títulos, identificadores e conteúdo nas três coleções e também abre telas pelo nome. Use as setas e Enter para navegar. **⌘F** foca a busca na lista. **⌘O** importa arquivos locais ou várias pastas de skills. O menu **…** da lista inclui a criação manual e a atualização. Use **Selecionar** para marcar itens, confira os nomes antes de excluir e lembre que a exclusão também se propaga na próxima sincronização.
- **Uso** é a tela inicial. Clique em uma métrica para mudar o gráfico. Passe o cursor sobre um dia para ver os detalhes, clique para fixar e use as setas para navegar. O total continua sendo o do período. Em **Dados parciais**, confira o que ficou fora da leitura. Consulte [como as métricas são calculadas](../docs/guide.md#uso-de-skills-e-mcps).
- Em **Conexões**, confira os agentes configurados, os MCPs da biblioteca e os dispositivos. **Verificar conexões** consulta os agentes, os logins do gateway e o acesso de leitura ao Git. Os resultados têm hora e duração. A lista de outra máquina mostra a última publicação dela. Abra o MCP para confirmar um teste que precise iniciar um comando local ou usar um token.
- Em **Memórias**, escreva `[[identificador]]` no texto para vincular outra memória. Em **Leitura**, confira os links e as menções recebidas abaixo do texto. Abra **Grafo de memórias** na barra lateral para navegar pelas conexões de toda a biblioteca, nove notas por vez. Clique em **Ver conexões** para centralizar uma nota e seguir os links. Use **⌘[** e **⌘]** para trocar de página.
- Em **Agentes**, use **Atividade** para ver chamadas do gateway. O menu **…** permite revisar a desconexão antes de confirmar. Em **Acesso**, escolha as skills e os servidores de cada agente. No modo direto, o app registra o caminho absoluto do MCP nativo. Instale o app em Aplicativos antes de conectar os agentes e repita a revisão se mudar o caminho. A CLI e o app usam o mesmo manifesto por agente. Reaplicar pela CLI escolhe de novo o servidor MCP da CLI. O app mantém backups em `~/.sharingmd/backups`.
- Em **Servidores MCP**, abra um servidor HTTP sem token para ver o login e os acessos do gateway. Clique em **Entrar**, confira o domínio e as permissões no navegador e reinicie os agentes abertos. O app consulta as ferramentas do provedor e mostra quantas são permitidas em cada agente quando a CLI fornece essa informação. **Verificar** repete o teste. Abra **…** na seção **Conexão** para [parear outro dispositivo ou revisar duplicatas](../docs/oauth.md#compartilhar-um-login-entre-dispositivos). Conexões diretas mantêm o login no próprio agente, como o `/mcp` no Claude Code. Alguns servidores são públicos e dispensam login.
- Em **MCPs instalados**, confira os servidores que Claude Code e Codex carregam neste Mac e nos outros dispositivos que sincronizam a biblioteca, como uma VPS. Os servidores adicionados pelo Terminal também aparecem. Cada um aparece como **Local** (comando no dispositivo) ou **HTTP** (conexão de rede), com o projeto e, neste Mac, o estado do login. Clique em **Remover…** para apagar a entrada do agente com backup. Em outro dispositivo, a remoção vira um pedido aplicado na próxima sincronização dele. Os servidores gerenciados pelo SharingMD são ajustados em **Agentes → Acesso**. Consulte [os detalhes](../docs/guide.md#mcps-instalados-nos-agentes).
- Em **Sincronização**, use o endereço do repositório Git **privado da biblioteca**, por exemplo `usuario@servidor:sharingmd.git`. **Testar acesso** consulta o Git sem sincronizar. Em **Revisar sincronização**, confirme a primeira sincronização em cada máquina. Com **Sincronizar automaticamente** ativado, enquanto o app estiver aberto, ele verifica a biblioteca e o remoto a cada minuto e sincroniza poucos segundos após salvar, importar ou excluir. Isso inclui exclusões e também vale para remotos já configurados. Desative **Sincronizar automaticamente** para voltar ao modo manual. Se houver erro, abra **Sincronização** para ver o motivo e tentar novamente. A ativação das mudanças nos agentes continua exigindo revisão. O portal com Clerk usa uma biblioteca independente.

## Gateway local

Em **Agentes**, abra **Acesso**. Novas conexões usam o gateway e a CLI do app por padrão. Para migrar uma conexão existente, ative **Gateway local**, clique em **Usar CLI do app** e depois em **Revisar alterações…**. Confira o que cada agente pode acessar e clique em **Aplicar alterações**. Repita para o segundo agente. As instalações externas, inclusive launchers personalizados, permanecem intactas.

Na primeira revisão o app baixa do site oficial do Node.js o pacote da arquitetura em uso e instala o executável e a licença em `~/Library/Application Support/SharingMD/Runtime`. A CLI acompanha o app. Ao abrir uma versão nova com o gateway gerenciado configurado, o app prepara a versão de Node.js indicada por ela. O launcher confere os hashes SHA-256 da CLI e do Node.js antes de executar. A instalação verifica também o arquivo baixado. Uma instalação íntegra funciona offline. Se faltar o runtime ou o download falhar, volte a **Acesso** e revise novamente com internet. O app não modifica o shell, Homebrew, mise ou o Node.js global.

Para gerenciar as dependências por conta própria, use **Escolher CLI externa…** e selecione o executável `sharingmd` fora da biblioteca. Nesse modo, mantenha o Node.js 22.16 ou superior acessível ao app e aos agentes. Revise e reaplique o acesso após trocar o executável.

Logins diretos permanecem no agente. Depois de aplicar, autorize cada serviço uma vez em **Servidores MCP**. Repita a configuração de acesso no segundo agente para usar a mesma conta. Confira os [limites do OAuth local](../docs/oauth.md).

Escolha os servidores e as skills, indique os nomes originais das ferramentas que deseja bloquear e defina o cache de leituras elegíveis. O cache começa desativado. Revise as configurações, aplique e reinicie o agente. As regras do gateway valem apenas para as chamadas que passam por ele. Servidores equivalentes já configurados pelo agente seguem sob controle dele. Alterações sincronizadas precisam de nova revisão antes que o gateway possa usar a nova configuração.

A aba **Atividade do gateway** mostra até 100 chamadas desse agente nos últimos sete dias UTC. A média, as falhas e os acertos de cache se referem à lista exibida. Os registros locais em `~/.sharingmd/activity` e as preferências em `~/.sharingmd/access.json` ficam fora da sincronização Git.

## Janela do instalador

A imagem abre no Finder com o SharingMD à esquerda e o atalho para Aplicativos à direita. O fundo claro usa a mesma malha e as fontes Inter e Newsreader do site. O Finder desenha os ícones, a seleção e os nomes. Para conferir sem assinar novamente, execute `./create-dmg.sh out/Previa.dmg && open out/Previa.dmg` após um build local. Escolha um nome novo se o arquivo já existir. Ejete a imagem quando terminar. A prévia não é para distribuição.

A criação usa o Python 3 do Xcode e baixa as ferramentas de empacotamento do PyPI para um diretório temporário. As versões e os hashes estão em `installer/requirements.txt`. O script confere o DMG montado em modo de leitura antes da assinatura. Não é preciso instalar pacotes globalmente ou autorizar o Terminal a controlar o Finder.

Para editar a arte, altere `installer/artwork.html`. Os PNGs 1x e 2x já estão no projeto. Para exportá-los novamente, na raiz do checkout nativo com Node instalado, rode `npm install --no-save --package-lock=false playwright@1.66.0 @fontsource-variable/inter@5.3.2 @fontsource-variable/newsreader@5.3.1`, `npx playwright install chromium` e `node macos/installer/render.cjs`. Mantenha os centros dos ícones e o tamanho da janela alinhados em `installer/layout.py`.

## Assinar e notarizar para distribuição pelo site

O certificado e a chave privada ficam no Mac da equipe. Nunca envie a senha da Apple, o certificado exportado, uma chave .p8 ou o arquivo de chaveiro para o repositório.

1. Em **Xcode → Settings → Accounts**, selecione a Apple Account com a inscrição ativa no Apple Developer Program e a equipe correta. Em **Manage Certificates**, procure **Developer ID Application**. Para emitir um novo certificado local, o titular pode escolher **+ → Developer ID Application**. Se a identidade já existe em outro Mac, transfira-a de forma segura com a chave privada pelo Acesso às Chaves. Não revogue certificados usados em outros aplicativos. [Certificados Developer ID](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/).
2. Confira as identidades com `security find-identity -v -p codesigning`. A lista deve incluir uma entrada **Developer ID Application** da equipe. Se um certificado aparecer mais de uma vez com o mesmo SHA-1, o script o considera uma única vez. Se houver certificados diferentes, escolha pelo número no Terminal. Compare o SHA-1 com a impressão digital do certificado no Acesso às Chaves, especialmente quando os nomes forem iguais. Para automatizar, defina `SIGNING_IDENTITY` com os 40 caracteres do SHA-1 exibido. [Como a Apple distingue identidades de assinatura](https://developer.apple.com/documentation/technotes/tn3161-inside-code-signing-certificates/).
3. Na pasta `macos`, rode `./release.sh`. Para configurar apenas a autenticação, use `./release.sh --setup`. Se o perfil **SharingMD** ainda não funcionar, o script identifica a equipe pelo certificado e pede o e-mail da Conta Apple com a digitação oculta. Depois, o próprio `notarytool` solicita a [senha específica de app](https://account.apple.com/) no Terminal. Digite-a somente quando aparecer **App-specific password**. Se aparecer **Path to App Store Connect API private key**, cancele com Control+C e atualize o script. Se uma senha ficou visível nesse campo, [revogue essa senha de app e gere outra](https://support.apple.com/pt-br/102654). Para usar um perfil já configurado com outro nome, defina `NOTARY_PROFILE`.
4. O script executa os testes, compila as duas arquiteturas, assina o auxiliar e depois o app com Hardened Runtime e carimbo de tempo. O ZIP temporário vai para a Apple. Após o aceite, o script anexa o ticket ao app, monta a imagem com o atalho para Aplicativos e assina e notariza o DMG. O DMG com o número da versão só aparece em `out/` após validação com codesign, stapler e Gatekeeper. O SHA-256 fica ao lado. [Fluxo de notarização da Apple](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow).
5. Antes de publicar no site, teste o DMG em outro Mac. Abra o disco, arraste SharingMD para Aplicativos, ejete o disco e abra o app pela pasta Aplicativos. Teste uma memória e uma conexão de agente. Distribua somente o DMG aprovado e o SHA-256 correspondente.

Para conferir credenciais já configuradas sem enviar um binário para a Apple, use `./release.sh --check`. Em caso de rejeição, veja `out/rejection-app.json` ou `out/rejection-dmg.json`. Não publique arquivos de diagnóstico. Se houver dúvida sobre o resultado de uma submissão, consulte `xcrun notarytool history --keychain-profile SharingMD` antes de reenviar.

A CI de pull requests usa assinatura ad hoc e valida o app, as duas arquiteturas e o instalador sem credenciais Apple. A [publicação oficial](../docs/release.md) é um workflow separado, iniciado manualmente na branch principal. Ele importa a identidade em um chaveiro temporário apenas depois dos testes.

## Aparência no build de desenvolvimento

A engrenagem no rodapé da barra lateral oferece **Claro**, **Escuro** e **Sistema**. A primeira abertura usa **Sistema** e preserva as preferências de quem já escolheu outro modo. A escolha fica nas preferências locais do Mac. Com o app aberto, a imagem do Dock acompanha o tema da janela. O Finder e o app fechado usam o ícone claro do pacote.

Para conferir o visual, alterne os três modos com uma memória aberta. Teste **Leitura** e **Markdown**, copie o conteúdo e abra o editor com ⌘E. Com **Reduzir Movimento** ativo no macOS, confira a confirmação de cópia e a revisão de alterações em **Agentes**.

O CI dos pull requests disponibiliza capturas com dados fictícios no artefato **macos-previews** por sete dias. Para exportar as capturas das telas SwiftUI com dados de exemplo, execute na pasta `macos` em uma sessão gráfica do Mac. Os logins usam uma CLI simulada. A variável `SHARINGMD_LIVE` habilita as consultas ao GitHub e a importação de skills públicas em uma pasta temporária. Omita essa variável para gerar as demais imagens sem consultar o GitHub. Use `SHARINGMD_TEST_LANGUAGE=pt-BR` ou `en` para definir o idioma. Para revisar um fluxo, passe os nomes separados por vírgula em `SHARINGMD_CAPTURE_ONLY`, por exemplo `uso-dia,conexoes,skills`. Se a captura de janelas estiver indisponível, use `SHARINGMD_BITMAP_ONLY=1` para registrar o conteúdo pelo AppKit. Nesse modo, os controles da janela e os efeitos de transparência podem ficar de fora.

```sh
mkdir -p out/previews
SHARINGMD_LIVE=1 SHARINGMD_SCREENSHOTS="$PWD/out/previews" swift test --build-system native --filter ReadingTests
```
