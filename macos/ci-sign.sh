#!/bin/bash
# Called only by the protected signing job, after the universal build and tests.
set -euo pipefail
umask 077
: "${APPLE_CERTIFICATE_BASE64:?}" "${APPLE_CERTIFICATE_PASSWORD:?}" "${APPLE_API_KEY_BASE64:?}"
: "${APPLE_API_KEY_ID:?}" "${APPLE_API_ISSUER_ID:?}" "${SIGNING_IDENTITY:?}"
[[ "$SIGNING_IDENTITY" =~ ^[A-F0-9]{40}$ ]]
# Do not pass the encoded secrets to any subprocess.
export -n APPLE_CERTIFICATE_BASE64 APPLE_CERTIFICATE_PASSWORD APPLE_API_KEY_BASE64 APPLE_API_KEY_ID APPLE_API_ISSUER_ID
cd "$(dirname "$0")"
[[ $(uname -s) == Darwin && "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REF:-}" == refs/heads/main ]]
work=$(mktemp -d "$RUNNER_TEMP/sign.XXXXXXXX")
keychain="$work/signing.keychain-db"
old=()
while IFS= read -r line; do
    [[ -z "$line" ]] || old+=("$line")
done < <(security list-keychains -d user | sed -E 's/^[[:space:]]*"//;s/"$//')
[[ ${#old[@]} -gt 0 ]]
cleanup() {
    security list-keychains -d user -s "${old[@]}" || true
    security delete-keychain "$keychain" 2>/dev/null || true
    rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
password=$(openssl rand -hex 32)
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security list-keychains -d user -s "$keychain" "${old[@]}"
printf '%s' "$APPLE_CERTIFICATE_BASE64" | base64 -D > "$work/identity.p12"
security import "$work/identity.p12" -k "$keychain" -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
rm "$work/identity.p12"
unset APPLE_CERTIFICATE_BASE64 APPLE_CERTIFICATE_PASSWORD password
# notarytool store-credentials can crash on hosted Macs. Pass the private file
# directly to notarytool, and let the existing EXIT trap remove it on every path.
printf '%s' "$APPLE_API_KEY_BASE64" | base64 -D > "$work/auth.p8"
unset APPLE_API_KEY_BASE64
[[ -s "$work/auth.p8" ]]
umask 022
NOTARY_API_KEY="$work/auth.p8" NOTARY_KEY_ID="$APPLE_API_KEY_ID" NOTARY_ISSUER="$APPLE_API_ISSUER_ID" \
    ./release.sh --sign-built </dev/null
