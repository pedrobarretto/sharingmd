#!/bin/bash
set -euo pipefail
# Read the slices explicitly. Xcode versions differ in how they parse -verify_arch.
archs=$(xcrun lipo -archs "${1:?Informe o executável}")
echo "Arquiteturas de ${1##*/}: $archs"
for required in arm64 x86_64; do
    if [[ " $archs " != *" $required "* ]]; then
        echo "Falta a arquitetura $required em $1." >&2
        exit 1
    fi
done
