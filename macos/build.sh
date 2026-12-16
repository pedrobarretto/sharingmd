#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
[[ $(uname -s) == Darwin ]] || { echo "A compilação do app requer macOS e Xcode." >&2; exit 1; }
version=$(cat VERSION)
build=${BUILD_NUMBER:-1}
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$build" =~ ^[0-9]+$ ]] || exit 1
export MACOSX_DEPLOYMENT_TARGET=14.0
app="$PWD/out/SharingMD.app"
icons="$PWD/out/SharingMD.iconset"
mkdir -p out
rm -rf "$app" "$icons"
mkdir -p "$app/Contents/"{MacOS,Helpers,Resources} "$icons"
sed -e "s/APP_VERSION/$version/g" -e "s/BUILD_NUMBER/$build/g" Info.plist > "$app/Contents/Info.plist"
plutil -lint "$app/Contents/Info.plist"
for size in 16 32 128 256 512; do
    sips -z "$size" "$size" ../assets/sharingmd-avatar.png --out "$icons/icon_${size}x${size}.png" >/dev/null
    double=$((size*2))
    sips -z "$double" "$double" ../assets/sharingmd-avatar.png --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$app/Contents/Resources/SharingMD.icns"
cp ../assets/sharingmd-avatar.png "$app/Contents/Resources/SharingMD-Light.png"
cp ../assets/sharingmd-dark.png "$app/Contents/Resources/SharingMD-Dark.png"
for arch in arm64 x86_64; do
    swift build -c release --arch "$arch" \
        -Xswiftc -file-prefix-map -Xswiftc "$PWD=SharingMD" \
        -Xswiftc -debug-prefix-map -Xswiftc "$PWD=SharingMD" \
        -Xcc "-ffile-prefix-map=$PWD=SharingMD"
    dir=$(swift build -c release --arch "$arch" --show-bin-path)
    cp "$dir/SharingMD" "out/SharingMD-$arch"
    cp "$dir/SharingMCP" "out/SharingMCP-$arch"
done
# Embed Sparkle without following its versioned symlinks. The service helpers
# retain their upstream signatures and entitlements.
sparkle=.build/artifacts/sparkle/Sparkle
framework="$app/Contents/Frameworks/Sparkle.framework"
mkdir -p "$app/Contents/Frameworks"
ditto "$sparkle/Sparkle.xcframework/macos-arm64_x86_64/Sparkle.framework" "$framework"
./check-universal.sh "$framework/Sparkle"
cp "$sparkle/LICENSE" "$app/Contents/Resources/Sparkle-LICENSE.txt"
main="$app/Contents/MacOS/SharingMD"
helper="$app/Contents/Helpers/SharingMCP"
xcrun lipo -create out/SharingMD-arm64 out/SharingMD-x86_64 -output "$main"
xcrun lipo -create out/SharingMCP-arm64 out/SharingMCP-x86_64 -output "$helper"
for file in "$main" "$helper"; do
    chmod 755 "$file"
    ./check-universal.sh "$file"
    # Remove linker paths to local object files before signing either binary.
    xcrun strip -S "$file"
    if LC_ALL=C grep -aE '/(Users|home)/[^/[:space:]]+/' "$file" >/dev/null; then
        echo "O binário contém um caminho pessoal. Revise as opções de compilação." >&2
        exit 1
    fi
done
cp ../LICENSE "$app/Contents/Resources/LICENSE.txt"
cat .build/checkouts/Yams/LICENSE .build/checkouts/TOMLDecoder/LICENSE.md > "$app/Contents/Resources/ThirdParty.txt"
# Development signing is exclusively for local builds. release.sh requires a real identity.
identity=${SIGNING_IDENTITY:--}
flags=(--force --sign "$identity")
if [[ "$identity" != "-" ]]; then
    flags+=(--options runtime --timestamp)
    plutil -insert SharingMDDistribution -bool YES "$app/Contents/Info.plist"
fi
codesign "${flags[@]}" "$framework"
codesign "${flags[@]}" --identifier com.sharingmd.mac.mcp "$helper"
codesign "${flags[@]}" "$app"
codesign --verify --deep --strict --verbose=2 "$app"
echo "$app"
