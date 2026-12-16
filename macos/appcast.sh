#!/bin/bash
# Called after stapling. Nothing may change the DMG or the feed after signing.
set -euo pipefail
: "${SPARKLE_PRIVATE_KEY:?}"
export -n SPARKLE_PRIVATE_KEY
cd "$(dirname "$0")"
tool=.build/artifacts/sparkle/Sparkle/bin/sign_update
plist=out/SharingMD.app/Contents/Info.plist
version=$(plutil -extract CFBundleShortVersionString raw -o - "$plist")
build=$(plutil -extract CFBundleVersion raw -o - "$plist")
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$version" == "$(cat VERSION)" && "$build" =~ ^[1-9][0-9]*$ ]]
dmg="SharingMD-$version.dmg"
feed=out/appcast.xml
sparkle() {
    printf '%s\n' "$SPARKLE_PRIVATE_KEY" | "$tool" --ed-key-file - "$@"
}
signature=$(sparkle -p "out/$dmg")
sparkle --verify "out/$dmg" "$signature"
cat > "$feed" <<XML
<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>SharingMD</title>
    <sparkle:bundleIdentifier>com.sharingmd.mac</sparkle:bundleIdentifier>
    <item>
      <title>SharingMD $version</title>
      <sparkle:version>$build</sparkle:version>
      <sparkle:shortVersionString>$version</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>14.0</sparkle:minimumSystemVersion>
      <enclosure url="https://sharingmd.com/downloads/$dmg" length="$(stat -f %z "out/$dmg")" type="application/octet-stream" sparkle:edSignature="$signature"/>
    </item>
  </channel>
</rss>
XML
sparkle --disable-signing-warning "$feed"
sparkle --verify "$feed"
