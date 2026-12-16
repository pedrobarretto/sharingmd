#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
disk=${1:?Uso: ./create-dmg.sh out/Instalador.dmg}
[[ "$disk" == *.dmg && ! -e "$disk" && ! -L "$disk" ]] || {
    echo 'Escolha um novo arquivo com a extensão .dmg.' >&2
    exit 1
}
test -d out/SharingMD.app
test -s installer/background.png
test -s installer/background@2x.png
temp=$(mktemp -d)
mount="$temp/volume"
mounted=false
cleanup() {
    if $mounted; then hdiutil detach -quiet "$mount" || return; fi
    rm -rf "$temp"
}
trap cleanup EXIT

# Keep packaging dependencies outside the app and the user's Python installation.
/usr/bin/python3 -I -m pip --isolated --disable-pip-version-check install -q \
    --no-deps --only-binary=:all: --require-hashes --target "$temp/tools" \
    -r installer/requirements.txt
/usr/bin/python3 -I installer/layout.py "$temp/tools" build "$temp/SharingMD.dmg"
hdiutil verify "$temp/SharingMD.dmg"

# Verify the actual compressed image before release.sh signs and notarizes it.
mkdir "$mount"
hdiutil attach -quiet -readonly -nobrowse -noautoopen -mountpoint "$mount" "$temp/SharingMD.dmg"
mounted=true
/usr/bin/python3 -I installer/layout.py "$temp/tools" check "$mount"
xcrun swift installer/check-background.swift "$mount/.background.tiff"
codesign --verify --deep --strict "$mount/SharingMD.app"
hdiutil detach -quiet "$mount"
mounted=false
mv "$temp/SharingMD.dmg" "$disk"
