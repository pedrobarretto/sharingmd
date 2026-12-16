#!/bin/bash
# Build and release jobs both exercise the same inside-out signing order.
set -euo pipefail
cd "$(dirname "$0")"
app="$PWD/out/SharingMD.app"
# AppKit chooses its window and sidebar behavior from the linked SDK. Check
# the actual load command in each slice before signing local or CI builds.
for arch in arm64 x86_64; do
    sdk=$(xcrun vtool -arch "$arch" -show-build "$app/Contents/MacOS/SharingMD" |
        awk '$1 == "sdk" {print $2}')
    if [[ ! "$sdk" =~ ^[0-9]+(\.[0-9]+)*$ || "${sdk%%.*}" -lt 26 ]]; then
        echo "SharingMD ($arch): SDK gravado ${sdk:-ausente}. Recompile com o SDK do macOS 26 ou superior." >&2
        exit 1
    fi
    echo "SharingMD ($arch): SDK do macOS $sdk"
done
framework="$app/Contents/Frameworks/Sparkle.framework"
sparkle="$framework/Versions/B"
helper="$app/Contents/Helpers/SharingMCP"
identity=${SIGNING_IDENTITY:--}
flags=(--force --sign "$identity")
if [[ "$identity" != "-" ]]; then
    flags+=(--options runtime --timestamp)
    plutil -insert SharingMDDistribution -bool YES "$app/Contents/Info.plist"
fi

sign() {
    local target="$1"
    shift
    codesign "${flags[@]}" "$@" "$target"
    if [[ "$identity" != "-" ]]; then
        # A valid ad-hoc signature also passes --verify --deep.
        if ! codesign -dv --verbose=4 "$target" 2>&1 | grep -F 'Authority=Developer ID Application:' >/dev/null; then
            echo "Assinatura Developer ID ausente em ${target##*/}." >&2
            exit 1
        fi
    fi
}

# Sparkle's prebuilt tools have ad-hoc signatures. Only Downloader should
# inherit its entitlements. https://sparkle-project.org/documentation/sandboxing/#code-signing
sign "$sparkle/XPCServices/Installer.xpc"
sign "$sparkle/XPCServices/Downloader.xpc" --preserve-metadata=entitlements
sign "$sparkle/Autoupdate"
sign "$sparkle/Updater.app"
sign "$framework"
sign "$helper" --identifier com.sharingmd.mac.mcp
sign "$app"
codesign --verify --deep --strict --verbose=2 "$app"
