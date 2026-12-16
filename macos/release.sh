#!/bin/bash
# Local releases use Keychain profiles. CI uses a temporary App Store Connect key.
set -euo pipefail
cd "$(dirname "$0")"
mode=${1:-}
case "$mode" in
    ""|--check|--setup|--sign-built) ;;
    *) echo "Uso: ./release.sh [--check | --setup | --sign-built]" >&2; exit 1 ;;
esac
[[ $(uname -s) == Darwin ]] || { echo "Use um Mac com Xcode e o chaveiro da sua equipe." >&2; exit 1; }
tools=(swiftc stapler)
if [[ "$mode" != --sign-built ]]; then tools+=(notarytool); fi
for tool in "${tools[@]}"; do
    xcrun --find "$tool" >/dev/null || { echo "Selecione o Xcode completo em Settings → Locations." >&2; exit 1; }
done
profile=${NOTARY_PROFILE:-SharingMD}
version=$(cat VERSION)
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
if [[ "$mode" == "--sign-built" ]]; then
    export -n NOTARY_API_KEY NOTARY_KEY_ID NOTARY_ISSUER
    [[ -s "${NOTARY_API_KEY:?}" && -n "${NOTARY_KEY_ID:?}" && -n "${NOTARY_ISSUER:?}" ]]
    command -v node >/dev/null && command -v aws >/dev/null || { echo "Instale Node.js e AWS CLI."; exit 1; }
else
    notary=(--keychain-profile "$profile")
    if [[ -n "${NOTARY_KEYCHAIN:-}" ]]; then notary+=(--keychain "$NOTARY_KEYCHAIN"); fi
fi
app="$PWD/out/SharingMD.app"
dmg="$PWD/out/SharingMD-$version.dmg"
# A certificate can appear in several keychains, and distinct certificates
# can have exactly the same common name. Always pass the fingerprint to codesign.
identities=$(security find-identity -v -p codesigning | awk -F '"' '
    $2 ~ /^Developer ID Application: / {
        split($1, fields, " ")
        hash = toupper(fields[2])
        if (length(hash) == 40 && hash ~ /^[0-9A-F]+$/ && !seen[hash]++)
            print hash, $2
    }')
if [[ -z "$identities" ]]; then
    echo "Nenhuma identidade Developer ID Application com chave privada foi encontrada."
    echo "No Xcode, selecione sua equipe em Settings → Accounts → Manage Certificates."
    echo "Use + → Developer ID Application ou importe a identidade já existente no chaveiro."
    exit 1
fi
matches=()
while read -r hash name; do
    if [[ -z "${SIGNING_IDENTITY:-}" || "$SIGNING_IDENTITY" == "$name" || "$SIGNING_IDENTITY" == "$hash" ]]; then
        matches+=("$hash $name")
    fi
done <<< "$identities"
if [[ ${#matches[@]} -eq 0 ]]; then
    echo "SIGNING_IDENTITY não corresponde a um certificado Developer ID Application válido."
    exit 1
fi
selected=${matches[0]}
if [[ ${#matches[@]} -gt 1 ]]; then
    echo "Há vários certificados. Confira a equipe e a impressão digital SHA-1."
    for i in "${!matches[@]}"; do
        printf '%d) %s\n   %s\n' "$((i+1))" "${matches[i]#* }" "${matches[i]%% *}"
    done
    if [[ ! -t 0 ]]; then
        echo "Defina SIGNING_IDENTITY com o SHA-1 completo do certificado desejado."
        exit 1
    fi
    read -r -p "Digite o número do certificado para assinar o SharingMD: " choice
    selected=
    for i in "${!matches[@]}"; do
        if [[ "$choice" == "$((i+1))" ]]; then selected=${matches[i]}; fi
    done
    [[ -n "$selected" ]] || { echo "Seleção inválida. Assinatura cancelada."; exit 1; }
fi
SIGNING_IDENTITY=${selected%% *}
if [[ -z "${CI:-}" || "$mode" == "--check" ]]; then echo "Certificado selecionado: ${selected#* } ($SIGNING_IDENTITY)"; fi
if [[ ( -z "$mode" || "$mode" == "--sign-built" ) && -e "$dmg" ]]; then
    echo "Já existe um DMG desta versão. Mova-o antes de gerar outro ou atualize VERSION." >&2
    exit 1
fi
check_profile() {
    xcrun notarytool history "${notary[@]}" >/dev/null
}
if [[ "$mode" == "--check" ]]; then
    check_profile || { echo "Confira a conexão e o perfil com ./release.sh --setup" >&2; exit 1; }
elif [[ "$mode" != --sign-built ]] && ! check_profile 2>/dev/null; then
    # Developer ID Application names end in the Apple developer team's ID.
    team_id=${selected##*\(}
    team_id=${team_id%\)}
    if [[ ! "$team_id" =~ ^[A-Z0-9]{10}$ ]]; then
        echo "Não foi possível identificar o Team ID do certificado selecionado." >&2
        exit 1
    fi
    echo "Configuração do perfil $profile no chaveiro do Mac para a equipe $team_id."
    echo "Digite primeiro o e-mail. A Apple pedirá a senha específica de app na próxima etapa."
    IFS= read -rs -p "E-mail da Conta Apple (digitação oculta): " apple_id
    echo
    if [[ "$apple_id" != ?*@?* || "$apple_id" == *[[:space:]]* ]]; then
        echo "Informe o e-mail da Conta Apple. Nenhum dado foi enviado." >&2
        exit 1
    fi
    # Explicit Apple ID mode skips the API key path. Only notarytool reads the password.
    xcrun notarytool store-credentials "$profile" --apple-id "$apple_id" --team-id "$team_id"
    check_profile
fi
if [[ "$mode" != "--sign-built" ]]; then echo "Acesso ao serviço de notarização confirmado."; fi
if [[ "$mode" == "--check" || "$mode" == "--setup" ]]; then exit 0; fi
if [[ "$mode" == "--sign-built" ]]; then
    # CI runs the build and smoke tests before the temporary keychain exists.
    codesign --verify --deep --strict "$app"
    plist="$app/Contents/Info.plist"
    [[ $(plutil -extract CFBundleShortVersionString raw -o - "$plist") == "$version" ]]
    [[ $(plutil -extract CFBundleIdentifier raw -o - "$plist") == com.sharingmd.mac ]]
    helper="$app/Contents/Helpers/SharingMCP"
    ./check-universal.sh "$helper"
    ./check-universal.sh "$app/Contents/MacOS/SharingMD"
    flags=(--force --sign "$SIGNING_IDENTITY" --options runtime --timestamp)
    plutil -insert SharingMDDistribution -bool YES "$plist"
    codesign "${flags[@]}" "$app/Contents/Frameworks/Sparkle.framework"
    codesign "${flags[@]}" --identifier com.sharingmd.mac.mcp "$helper"
    codesign "${flags[@]}" "$app"
else
    swift test
    SIGNING_IDENTITY="$SIGNING_IDENTITY" ./build.sh
fi
codesign --verify --deep --strict --verbose=2 "$app"
codesign -dv --verbose=4 "$app" 2>&1 | grep -F 'Authority=Developer ID Application:' >/dev/null
mkdir -p out
temp=$(mktemp -d "$PWD/out/notary.XXXXXX")
trap 'rm -rf "$temp"' EXIT
notarize() {
    local file="$1" report="$PWD/out/notary-$2.json" submission status
    if [[ "$mode" == --sign-built ]]; then
        NOTARY_API_KEY="$NOTARY_API_KEY" NOTARY_KEY_ID="$NOTARY_KEY_ID" NOTARY_ISSUER="$NOTARY_ISSUER" \
            node notary.mjs "$file"
        return
    fi
    rm -f "$report"
    if ! xcrun notarytool submit "$file" "${notary[@]}" --wait --output-format json > "$report"; then
        echo "Falha na submissão. Consulte o histórico do notarytool." >&2
        return 1
    fi
    submission=$(plutil -extract id raw -o - "$report")
    status=$(plutil -extract status raw -o - "$report")
    echo "Notarização de $2 · $submission · $status"
    if [[ "$status" != "Accepted" ]]; then
        xcrun notarytool log "$submission" "${notary[@]}" "$PWD/out/rejection-$2.json"
        return 1
    fi
}
# The ZIP is only a transport for Apple's service. Ship the ticket inside the app as well as on the DMG.
ditto -c -k --keepParent "$app" "$temp/Submission.zip"
notarize "$temp/Submission.zip" app
xcrun stapler staple "$app"
xcrun stapler validate "$app"
codesign --verify --deep --strict "$app"
spctl --assess --type execute --verbose=2 "$app"
disk="$temp/SharingMD.dmg"
./create-dmg.sh "$disk"
codesign --force --timestamp --sign "$SIGNING_IDENTITY" --identifier com.sharingmd.mac.dmg "$disk"
notarize "$disk" dmg
xcrun stapler staple "$disk"
xcrun stapler validate "$disk"
codesign --verify --strict "$disk"
spctl --assess --type open --context context:primary-signature --verbose=2 "$disk"
mv "$disk" "$dmg"
(cd out && shasum -a 256 "SharingMD-$version.dmg" > "SharingMD-$version.dmg.sha256")
echo "DMG verificado e pronto para distribuição: $dmg"
