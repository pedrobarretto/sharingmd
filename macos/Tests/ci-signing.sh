#!/bin/bash
# This test runs on Linux. No certificate, real keychain or network is needed.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp ci-sign.sh release.sh check-universal.sh VERSION "$tmp/"
cd "$tmp"
mkdir -p out/SharingMD.app/Contents/{MacOS,Helpers} bin
export PATH="$tmp/bin:$PATH" RUNNER_TEMP="$tmp" GITHUB_ACTIONS=true GITHUB_REF=refs/heads/main
export APPLE_CERTIFICATE_BASE64=ZmFrZQ== APPLE_API_KEY_BASE64=ZmFrZQ== APPLE_CERTIFICATE_PASSWORD=example
export APPLE_API_KEY_ID=example APPLE_API_ISSUER_ID=example SIGNING_IDENTITY=1111111111111111111111111111111111111111
cat >bin/mock <<'STUB'
#!/bin/bash
set -eu
[[ -z "${APPLE_CERTIFICATE_PASSWORD:-}${APPLE_CERTIFICATE_BASE64:-}${APPLE_API_KEY_BASE64:-}" ]]
case "${0##*/}" in
    uname) echo Darwin ;;
    security)
        case "$1" in
            list-keychains) echo '    "/test/login.keychain-db"' ;;
            create-keychain) touch "$4" ;;
            find-identity) echo "  1) $SIGNING_IDENTITY \"Developer ID Application: Example (ABC1234567)\"" ;;
            delete-keychain) touch cleaned ;;
        esac ;;
    base64) /usr/bin/base64 -d ;;
    plutil)
        case "$2" in
            CFBundleShortVersionString) cat VERSION ;;
            CFBundleIdentifier) echo com.sharingmd.mac ;;
            id) echo test-id ;;
            status) echo "${NOTARY_RESULT:-Accepted}" ;;
        esac ;;
    xcrun)
        case "$1 $2" in
            'lipo -archs') echo 'arm64 x86_64' ;;
            'notarytool store-credentials') exit 133 ;;
            'notarytool history'|'notarytool submit'|'notarytool log')
                action=$2
                shift 2
                if [[ $action == submit ]]; then echo "$1" >> submitted; fi
                if [[ $action != history ]]; then shift; fi
                [[ $1 == --key && $(cat "$2") == fake && $(stat -c %a "$2") == 600 ]]
                [[ $3 == --key-id && $4 == example && $5 == --issuer && $6 == example ]]
                [[ -z "${NOTARY_API_KEY:-}${NOTARY_KEY_ID:-}${NOTARY_ISSUER:-}" ]]
                if [[ $action == history && "${FAIL_HISTORY:-}" == true ]]; then exit 1; fi
                ;;
        esac ;;
    codesign) if [[ "$1" == -dv ]]; then echo 'Authority=Developer ID Application: Example'; fi ;;
    create-dmg.sh) echo 'synthetic disk image' > "$1" ;;
esac
STUB
chmod +x bin/mock
for name in uname security base64 plutil xcrun codesign ditto spctl; do ln -s mock "bin/$name"; done
ln -s bin/mock create-dmg.sh
if GITHUB_REF=refs/heads/feature ./ci-sign.sh; then exit 1; fi
test ! -e cleaned
if FAIL_HISTORY=true ./ci-sign.sh; then exit 1; fi
test -e cleaned
test ! -e submitted
[[ -z "$(find . -name 'sign.*')" ]]
rm cleaned
if NOTARY_RESULT=Rejected ./ci-sign.sh; then exit 1; fi
test -e cleaned
test ! -e "out/SharingMD-$(cat VERSION).dmg"
rm cleaned submitted
./ci-sign.sh
test -e cleaned
[[ $(wc -l < submitted) -eq 2 ]]
[[ -z "$(find . -name 'sign.*')" ]]
(cd out && sha256sum -c ./*.sha256)
