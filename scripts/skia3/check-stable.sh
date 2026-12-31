#!/usr/bin/env bash
# Compare committed trees. stdout is a reviewable patch, diagnostics go to stderr.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
stable=$(git rev-parse --verify "${1:-origin/main}^{tree}")
candidate=$(git rev-parse --verify "${2:-HEAD}^{tree}")
lib=packages/react-native-livechart
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/current" "$tmp/expected"
git archive "$candidate" "$lib/src" "$lib/tests" | tar -xf - -C "$tmp/current"
git archive "$stable" "$lib/src" "$lib/tests" | tar -xf - -C "$tmp/expected"

# Translate the upstream namespace, then apply only the reviewed Skia 3 hunks.
# A conflict stops the check before it can emit a partial backfill.
find "$tmp/expected" -type f \( -name '*.ts' -o -name '*.tsx' \) \
  -exec perl -pi -e 's{\@shopify/react-native-skia}{react-native-skia}g' {} +
patch="$PWD/scripts/skia3/renderer.patch"
(cd "$tmp/expected" && git apply --no-index "$patch")

# These files have no counterpart in 4.x. Fail if stable ever adopts their paths.
for file in src/draw/imageFromPicture.ts \
  tests/draw/imageFromPicture.test.ts \
  tests/components/CustomReferenceLineOverlayDependencies.test.tsx; do
  if [[ ! -f "$tmp/current/$lib/$file" || -e "$tmp/expected/$lib/$file" ]]; then
    echo "Review the Skia 3-only path: $file" >&2
    exit 2
  fi
  cp "$tmp/current/$lib/$file" "$tmp/expected/$lib/$file"
done

cd "$tmp"
if git diff --no-index --binary --no-ext-diff current expected; then
  echo "5.x matches stable source and tests after the reviewed renderer changes." >&2
else
  echo "Stable changes need review. See scripts/skia3/README.md on the 5.x branch." >&2
  exit 1
fi
