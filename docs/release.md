# Publicar o SharingMD

O workflow [Release SharingMD](../.github/workflows/release.yml) é manual. Ele roda em `main` no repositório oficial. Abrir um PR executa testes sem credenciais de distribuição. Por padrão, a execução prepara e verifica os pacotes, inclusive a assinatura e a notarização se a versão do Mac for nova. Marque **Publicar** para também criar as releases e atualizar o Worker, o site e os downloads oficiais.

## Antes do primeiro release

1. Coloque o código revisado e o workflow na branch padrão. Proteja `main` contra push direto e force push. Exija as verificações de CI e revisão para mudanças no processo de publicação. Proteja as tags `mac-v*` e `cli-v*` e habilite releases imutáveis no GitHub quando disponíveis.
2. Em **Settings → Environments**, crie `macos-signing` e `cloudflare-production`. Restrinja ambos à branch `main`, sem tags, e configure revisores obrigatórios quando o plano permitir. Se a aprovação não estiver disponível, somente a escolha explícita **Publicar** no disparo manual separa a preparação da publicação. Nesse caso não há pausa para revisão entre os jobs. Se houver outro responsável, separe aprovação e autoria. Confira as [regras do plano do GitHub](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments). Não mova segredos de distribuição para o nível do repositório para contornar essas regras.
3. Confirme o domínio, a origem do Clerk e o Durable Object da instalação. O deploy atualiza o Worker configurado em [wrangler.jsonc](../wrangler.jsonc) e preserva as variáveis existentes. O ambiente oficial usa `sharingmd.com`. A configuração de DNS e zona é separada do deploy. Consulte o [guia de operação](guide.md#publicação-na-cloudflare).
4. Antes de aprovar uma execução, confira o SHA, as versões, as alterações em scripts e dependências e o resultado dos testes. Um workflow modificado em uma branch autorizada pode usar os segredos do ambiente.

### Ambiente macos-signing

| Nome | Tipo | Valor |
| --- | --- | --- |
| `APPLE_CERTIFICATE_BASE64` | Secret | Arquivo PKCS#12 em Base64 contendo **Developer ID Application** e a chave privada, protegido por senha |
| `APPLE_CERTIFICATE_PASSWORD` | Secret | Senha de exportação do PKCS#12 |
| `APPLE_API_KEY_BASE64` | Secret | Chave de equipe do App Store Connect em formato .p8 codificada em Base64 |
| `APPLE_API_KEY_ID` | Secret | Identificador da chave de equipe |
| `APPLE_API_ISSUER_ID` | Secret | Issuer ID da equipe autorizada a notarizar |
| `SIGNING_IDENTITY` | Variable | SHA-1 da identidade de assinatura, 40 caracteres em maiúsculas, conferido com `security find-identity -v -p codesigning` |
| `SPARKLE_PRIVATE_KEY` | Secret | Chave Ed25519 do Sparkle exportada em Base64. A chave pública correspondente fica em `SUPublicEDKey` no Info.plist |

Exporte o certificado em um Mac de confiança. Com o GitHub CLI autenticado no repositório correto, envie os arquivos diretamente para o ambiente. Substitua os caminhos abaixo. Configure os outros campos em Settings. Base64 é uma codificação reversível. Não imprima os valores nem os compartilhe em conversas.

```sh
base64 -i /caminho/privado/DeveloperID.p12 | tr -d '\n' | gh secret set APPLE_CERTIFICATE_BASE64 --env macos-signing
base64 -i /caminho/privado/AuthKey.p8 | tr -d '\n' | gh secret set APPLE_API_KEY_BASE64 --env macos-signing
```

O runner macOS testa o app, os binários Intel e Apple Silicon e uma imagem de desenvolvimento antes de importar a identidade. A etapa de assinatura cria um chaveiro temporário, assina o framework, o auxiliar e o app, submete o app e o DMG à Apple e valida os tickets com stapler e Gatekeeper. O script limpa os arquivos de credenciais ao sair.

No GitHub Actions, [notary.mjs](../macos/notary.mjs) usa a [API de notarização da Apple](https://developer.apple.com/documentation/notaryapi/submitting-software-for-notarization-over-the-web) com Node.js e a AWS CLI do runner. A Apple fornece credenciais temporárias para cada envio ao S3. Não é preciso configurar uma conta AWS. O job registra o identificador de cada submissão para consulta privada em caso de falha. A assinatura manual no Mac continua usando o perfil do chaveiro com `notarytool`.

### Atualizações pelo Sparkle

Depois da notarização, [appcast.sh](../macos/appcast.sh) assina o DMG final e o catálogo de atualizações. O catálogo usa o número crescente da execução do workflow como `CFBundleVersion`. Preserve a sequência ao migrar o workflow. O app exige assinatura do catálogo e do download antes de extrair o instalador. O empacotamento confere ambas com a chave pública do app.

O DMG, seu SHA-256 e `appcast.xml` passam para o empacotamento. Cada release do Mac guarda o catálogo junto ao DMG. Ao publicar apenas o site, o workflow recupera o catálogo daquela versão e verifica o hash. Confira `https://sharingmd.com/appcast.xml` depois do deploy. Não modifique o XML assinado. Se houver rollback, restaure o catálogo e o DMG juntos.

Guarde uma cópia privada da chave fora do repositório, com acesso restrito. A renovação do certificado Apple não exige trocar essa chave. Para distribuir um fork, use um identificador e uma URL próprios, gere suas chaves com `generate_keys` e atualize o verificador e o catálogo para o seu domínio. Consulte a [documentação do Sparkle](https://sparkle-project.org/documentation/).

Referências da [Apple sobre notarização](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow) e do [GitHub sobre certificados em runners](https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications).

### Ambiente cloudflare-production

| Nome | Tipo | Valor |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | Secret | Token limitado à conta de destino, com permissão de edição de Workers Scripts |
| `CLOUDFLARE_ACCOUNT_ID` | Variable | Conta que possui o Worker |
| `CLERK_PUBLISHABLE_KEY` | Variable | Chave publicável da instância de produção de clerk.sharingmd.com |

Mantenha os segredos de execução do Worker na Cloudflare. O workflow dispensa a Secret Key do Clerk. A chave do cofre de [conectores](connectors.md) também permanece fora do GitHub. Veja o [guia de integração da Cloudflare](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/).

## A cada publicação

1. Atualize [macos/VERSION](../macos/VERSION) se o app mudou. Para a CLI e o Linux, atualize a versão do pacote e o lockfile com `npm version X.Y.Z --no-git-tag-version`. Mudanças em `public/` afetam a CLI. Alterações apenas no portal ou Worker podem manter ambas as versões.
2. Execute `npm ci --ignore-scripts`, `npm test` e `npm run deploy:check`. A simulação usa o último DMG verificado do manifesto local enquanto a nova versão aguarda assinatura. O deploy oficial exige a versão exata.
3. Depois da revisão e integração, abra **Actions → Release SharingMD → Run workflow → main**. Se a versão do Mac for nova e existirem revisores obrigatórios, aprove o ambiente de assinatura. Caso contrário, o workflow confere se o código corresponde à tag publicada e pula o runner de assinatura.
4. Confira o resumo de hashes e o artefato `verified-site`. Para um novo Mac, teste o DMG em outra máquina antes de aprovar **cloudflare-production**. Os artefatos temporários expiram em dois dias. Sem revisores obrigatórios, faça uma primeira execução sem **Publicar** e teste o resultado. Para publicar, repita no mesmo commit com **Publicar** marcado. Essa nova execução gera outra assinatura se a versão ainda não estiver arquivada.
5. Com **Publicar** marcado, o job final arquiva novos pacotes em GitHub Releases e publica o Worker e o site verificado. O token efêmero do GitHub só recebe escrita nesse job. O token da Cloudflare só é injetado na etapa do Wrangler. Ao fim, o workflow consulta a página inicial, o portal, a configuração de login, o manifesto e cada download público.

### Se algo falhar

- **Falha na assinatura ou notarização** interrompe a publicação. Confira os acessos da equipe e o histórico de submissões da Apple. Preserve os diagnósticos em ambiente privado.
- **Release criada, deploy interrompido** permite executar novamente em `main` com as mesmas versões e fontes. O workflow recupera os arquivos já publicados, verifica o SHA-256 informado pelo GitHub e preserva as URLs. Uma release incompleta ou um hash diferente interrompe a execução para revisão.
- **Falha de verificação após o Wrangler** pode significar que o site já mudou. Confira a implantação na Cloudflare. Se necessário, restaure a versão anterior do Worker com seus assets no painel e valide o portal. Uma reversão do Worker não desfaz gravações de dados, migrações ou releases do GitHub. Para corrigir binários publicados, incremente a versão.

Não apague releases antigas. O manifesto em `releases/` preserva os downloads anteriores à automação. O build recompõe as versões seguintes pelo GitHub. Para arquivos acima do [limite de 25 MiB dos assets](https://developers.cloudflare.com/workers/platform/limits/), será necessário migrar os downloads maiores para outro armazenamento antes da publicação.

### Assinar apenas o catálogo de um build local

Em um Mac com Developer ID e perfil de notarização, execute `BUILD_NUMBER=N macos/release.sh` na versão de main a publicar. Use o próximo número de execução de Release SharingMD e confirme que supera o build do catálogo em produção. Envie o DMG final para uma release temporária `staging-mac-v<VERSION>` do repositório. Desmarque **Publicar** e informe o SHA-256 local em `local_dmg_sha256`. Esse modo verifica a imagem e usa somente a chave Sparkle. Baixe `signed-feed` em `macos/out` e confira o XML com `verifyAppcast` e os mesmos bytes do DMG antes do empacotamento. Remova a release temporária ao concluir.
