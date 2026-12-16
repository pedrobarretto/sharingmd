#!/bin/bash
# Exercise the release preflight without accessing a keychain or Apple services.
set -euo pipefail
cd "$(dirname "$0")/.."
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
printf '#!/bin/sh\necho Darwin\n' > "$temp/uname"
printf '#!/bin/sh\necho "$KEYCHAIN_FIXTURE"\n' > "$temp/security"
printf '#!/bin/sh\n[ "$1" = "--find" ] || [ "$1 $2" = "notarytool history" ]\n' > "$temp/xcrun"
chmod +x "$temp/"*
export PATH="$temp:$PATH"
unset SIGNING_IDENTITY
name="Developer ID Application: Example (ABC1234567)"
first=1111111111111111111111111111111111111111
second=2222222222222222222222222222222222222222
export KEYCHAIN_FIXTURE="  1) $first \"$name\"
  2) $first \"$name\"
  3) $second \"Apple Development: Example\""
./release.sh --check </dev/null | grep -F "($first)"
SIGNING_IDENTITY="$name" ./release.sh --check </dev/null | grep -F "($first)"
KEYCHAIN_FIXTURE="$KEYCHAIN_FIXTURE
  4) $second \"$name\""
if SIGNING_IDENTITY="$name" ./release.sh --check </dev/null; then exit 1; fi
if SIGNING_IDENTITY="invalid" ./release.sh --check </dev/null; then exit 1; fi
SIGNING_IDENTITY="$second" ./release.sh --check </dev/null | grep -F "($second)"

# With no saved profile, require the Apple ID mode and leave password input to Apple.
export SIGNING_IDENTITY="$second" NOTARY_PROFILE="SharingMD-test" PROFILE_MARKER="$temp/profile"
cat > "$temp/xcrun" <<'STUB'
#!/bin/sh
case "$*" in
    "--find "*) exit 0 ;;
    "notarytool history --keychain-profile SharingMD-test") test -f "$PROFILE_MARKER" ;;
    "notarytool store-credentials SharingMD-test --apple-id developer@example.com --team-id ABC1234567")
        touch "$PROFILE_MARKER" ;;
    *) exit 1 ;;
esac
STUB
if ./release.sh --check </dev/null; then exit 1; fi
if ./release.sh --setup <<< 'invalid-email'; then exit 1; fi
test ! -f "$PROFILE_MARKER"
./release.sh --setup <<< 'developer@example.com'
test -f "$PROFILE_MARKER"
./release.sh --setup </dev/null
./release.sh --check </dev/null
