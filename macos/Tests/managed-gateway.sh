#!/bin/bash
set -euo pipefail
# Exercise the packaged CLI with neither npm nor a working Node on the PATH.
gateway="$1"
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export HOME="$sandbox/home with spaces"
mkdir -p "$HOME/broken"
printf '#!/bin/sh\nexit 99\n' > "$HOME/broken/node"
chmod 755 "$HOME/broken/node"
export PATH="$HOME/broken:/usr/bin:/bin"
if "$gateway" oauth status demo; then exit 1; else test "$?" -eq 71; fi
"$gateway" --prepare-runtime
"$gateway" oauth status demo | grep -q disconnected
# Subsequent runs reuse the verified install and work offline.
export HTTPS_PROXY=http://127.0.0.1:1
"$gateway" --prepare-runtime
node_path=$(find "$HOME/Library" -type f -name node)
test -n "$node_path"
printf 'damaged' > "$node_path"
if "$gateway" oauth status demo; then exit 1; else test "$?" -eq 71; fi
unset HTTPS_PROXY
"$gateway" --prepare-runtime
"$gateway" oauth status demo | grep -q disconnected
