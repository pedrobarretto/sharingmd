#!/bin/bash
# This test runs on Linux. No certificate, real keychain or network is needed.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp ci-sign.sh release.sh check-universal.sh sign-app.sh VERSION "$tmp/"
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
        esac ;;
    xcrun)
        case "$1 $2" in
            'lipo -archs') echo 'arm64 x86_64' ;;
            'vtool -arch')
                [[ "$4" == -show-build && "$5" == */MacOS/SharingMD ]]
                echo "    minos 14.0"
                if [[ "$3" == arm64 ]]; then echo "      sdk ${ARM_SDK-26.5}"
                elif [[ "$3" == x86_64 ]]; then echo "      sdk ${INTEL_SDK-26.5}"
                else exit 1; fi ;;
            notarytool*) exit 133 ;;
        esac ;;
    node)
        [[ "$1" == notary.mjs && $(cat "$NOTARY_API_KEY") == fake && $(stat -c %a "$NOTARY_API_KEY") == 600 ]]
        [[ $NOTARY_KEY_ID == example && $NOTARY_ISSUER == example ]]
        echo "$2" >> submitted
        [[ "${FAIL_FILE:-}" != "${2##*/}" ]] ;;
    codesign)
        target=${!#}
        case "$1" in
            --force)
                if [[ "$target" == *.dmg ]]; then exit 0; fi
                [[ "$*" == "--force --sign $SIGNING_IDENTITY --options runtime --timestamp "* ]]
                [[ "$*" != *"--deep"* ]]
                if [[ "$target" == */Downloader.xpc ]]; then
                    [[ "$7" == --preserve-metadata=entitlements ]]
                else
                    [[ "$*" != *"--preserve-metadata"* ]]
                fi
                echo "${target##*/}" >> signed ;;
            -dv)
                if [[ "${target##*/}" == "${ADHOC_FILE:-}" ]]; then echo 'Signature=adhoc'
                else echo 'Authority=Developer ID Application: Example'; fi ;;
        esac ;;
    create-dmg.sh) echo 'synthetic disk image' > "$1" ;;
esac
STUB
chmod +x bin/mock
for name in uname security base64 plutil xcrun codesign ditto spctl node aws; do ln -s mock "bin/$name"; done
ln -s bin/mock create-dmg.sh
if GITHUB_REF=refs/heads/feature ./ci-sign.sh; then exit 1; fi
test ! -e cleaned
(
    unset APPLE_CERTIFICATE_PASSWORD APPLE_CERTIFICATE_BASE64 APPLE_API_KEY_BASE64
    if ARM_SDK=14.0 ./sign-app.sh; then exit 1; fi
    if INTEL_SDK=14.0 ./sign-app.sh; then exit 1; fi
    if ARM_SDK= ./sign-app.sh; then exit 1; fi
)
test ! -e signed
if ADHOC_FILE=Updater.app ./ci-sign.sh; then exit 1; fi
test ! -e submitted
test -e cleaned
rm cleaned signed
if FAIL_FILE=Submission.zip ./ci-sign.sh; then exit 1; fi
test -e cleaned
[[ $(wc -l < submitted) -eq 1 ]]
[[ -z "$(find . -name 'sign.*')" ]]
rm cleaned submitted signed
if FAIL_FILE=SharingMD.dmg ./ci-sign.sh; then exit 1; fi
test -e cleaned
[[ $(wc -l < submitted) -eq 2 ]]
test ! -e "out/SharingMD-$(cat VERSION).dmg"
rm cleaned submitted signed
./ci-sign.sh
test -e cleaned
diff -u - signed <<'EXPECTED'
Installer.xpc
Downloader.xpc
Autoupdate
Updater.app
Sparkle.framework
SharingMCP
SharingMD.app
EXPECTED
[[ $(wc -l < submitted) -eq 2 ]]
[[ -z "$(find . -name 'sign.*')" ]]
(cd out && sha256sum -c ./*.sha256)
