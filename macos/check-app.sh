#!/bin/bash
set -euo pipefail
# Match the resolved launcher path that Node writes to agent configuration, even under /tmp.
cd -P "$(dirname "$0")"
app="$PWD/out/SharingMD.app"
helper="$app/Contents/Helpers/SharingMCP"
codesign --verify --deep --strict "$app"
test -s "$app/Contents/Resources/Sparkle-LICENSE.txt"
test -s "$app/Contents/Resources/Gateway/official-connectors.json"
test -L "$app/Contents/Frameworks/Sparkle.framework/Versions/Current"
# Also test linking with only the embedded framework, outside SwiftPM's build tree.
otool -L "$app/Contents/MacOS/SharingMD" | grep '@rpath/Sparkle.framework/' >/dev/null
test -s "$app/Contents/Resources/ProviderIcons/registry.json"
test -s "$app/Contents/Resources/ProviderIcons/skills.json"
for icon in claude codex cloudflare wisprflow vercel figma linear notion mcp openai github sentry supabase stripe playwright react nextjs anthropic microsoft adobe; do
    test -s "$app/Contents/Resources/ProviderIcons/$icon.png"
done
for theme in Light Dark; do
    test -s "$app/Contents/Resources/SharingMD-$theme.png"
done
for file in "$app/Contents/MacOS/SharingMD" "$helper"; do
    ./check-universal.sh "$file"
    file "$file" | grep -q 'Mach-O'
    if otool -L "$file" | grep -Eq 'WebKit|Electron|libnode'; then exit 1; fi
done
# A developer's shell may point at real agent directories.
unset SHARINGMD_HOME CODEX_HOME CLAUDE_CONFIG_DIR
bash Tests/managed-gateway.sh "$app/Contents/Resources/Gateway/sharingmd"
scratch=$(mktemp -d)
pid=""
cleanup() {
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; fi
    rm -rf "$scratch"
}
trap cleanup EXIT
export SHARINGMD_HOME="$scratch/library-home"
export HOME="$scratch/user" CFFIXED_USER_HOME="$scratch/user"
mkdir -p "$HOME/.codex" "$HOME/.claude"
"$helper" < Tests/requests.jsonl > "$scratch/response.jsonl"
grep -q 'Português' "$scratch/response.jsonl"
test -f "$SHARINGMD_HOME/library/memories/idioma.md"
# A launch from the app bundle must keep running without a browser or Node.
"$app/Contents/MacOS/SharingMD" >"$scratch/app.log" 2>&1 &
pid=$!
sleep 4
if ! kill -0 "$pid" 2>/dev/null; then cat "$scratch/app.log"; exit 1; fi
echo 'SharingMD e SharingMCP executados com sucesso.'
./create-dmg.sh "$scratch/check.dmg"
