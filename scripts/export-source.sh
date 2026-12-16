#!/bin/bash
# Export the committed tree only. A tree ID avoids embedding a private commit ID in the tar header.
set -euo pipefail
cd "$(dirname "$0")/.."
git diff --quiet HEAD -- || { echo "Salve as alterações em um commit antes de exportar." >&2; exit 1; }
mkdir -p artifacts
git archive --format=tar.gz --prefix=SharingMD/ --output=artifacts/SharingMD-source.tar.gz 'HEAD^{tree}' -- \
    .github .gitignore LICENSE README.md SECURITY.md CONTRIBUTING.md package.json package-lock.json wrangler.jsonc \
    assets desktop docs macos public scripts site src test worker releases/SHA256SUMS 'releases/*.dmg.sha256'
echo artifacts/SharingMD-source.tar.gz
