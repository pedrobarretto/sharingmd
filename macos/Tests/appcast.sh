#!/bin/bash
# Exercise the packaged Sparkle tools against a disposable key and test archive.
set -euo pipefail
cd "$(dirname "$0")/.."
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
mkdir -p "$temp/out/SharingMD.app/Contents"
cp out/SharingMD.app/Contents/Info.plist "$temp/out/SharingMD.app/Contents/"
cp VERSION appcast.sh "$temp/"
ln -s "$PWD/.build" "$temp/.build"
cd "$temp"
dmg="SharingMD-$(cat VERSION).dmg"
printf 'test' >"out/$dmg"
export SPARKLE_PRIVATE_KEY
SPARKLE_PRIVATE_KEY=$(openssl rand -base64 32)
./appcast.sh
/usr/bin/xmllint --noout out/appcast.xml
grep -Fq "url=\"https://sharingmd.com/downloads/$dmg\" length=\"4\"" out/appcast.xml
sed -i '' 's|<title>SharingMD</title>|<title>ChangedMD</title>|' out/appcast.xml
if printf '%s\n' "$SPARKLE_PRIVATE_KEY" | .build/artifacts/sparkle/Sparkle/bin/sign_update --ed-key-file - --verify out/appcast.xml; then
    echo "Unexpected verification of a changed feed." >&2
    exit 1
fi
