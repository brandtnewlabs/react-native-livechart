# Keeping the Skia 3 preview aligned with stable

The stable branch is `main`. Open forward-port PRs against
`codex/skia-3-release-preparation`. The two lines ship independently.
A sync does not change the npm version or publish either package.

## Check for missing changes

Run these commands from a clean checkout of the 5.x branch. Fetch both
branches first. The script compares Git trees, so squash merges are fine.

```sh
git fetch origin
git switch -c codex/sync-skia-3 origin/codex/skia-3-release-preparation
scripts/skia3/check-stable.sh origin/main HEAD > /tmp/livechart-sync.patch
```

A successful check produces an empty patch. On a mismatch, inspect the diff.
If the renderer patch fails to apply, reconcile the conflicting code and update
only the affected renderer hunks before continuing. Never apply partial output.

```sh
git apply --stat -p2 /tmp/livechart-sync.patch
git apply --check -p2 /tmp/livechart-sync.patch
git apply --index -p2 /tmp/livechart-sync.patch
scripts/skia3/check-stable.sh origin/main "$(git write-tree)"
```

The check compares every tracked library source and test file, including new
files and deletions. It translates Shopify Skia imports and applies the
reviewed differences in `renderer.patch` to a temporary copy of stable.
The three explicitly listed 5.x-only files must remain present. Their behavior
is covered by the 5.x test suite. Keep new renderer differences small and
review them alongside their tests. Never regenerate the patch from an
unreviewed branch diff, which could bless a missing stable change.

## Review and validate

- Review stable commits since the last sync for changes outside the library
  source and tests. The initial sync covers stable through `1c3f347` (#464).
  Record the next stable SHA in the sync PR. Check docs, examples, dependencies,
  CI, public exports, peers and release notes. Keep the 5.x renderer, Android
  canvas settings, GPU snapshots and `next` publish guard.
- Run `npm ci`, `npm run verify` and `npm run verify:bundle-mode-consumer`.
  Exercise renderer-sensitive behavior on native Skia 3 builds before release.
- Open a PR into the 5.x branch. The parity workflow checks the merge result
  against current stable. Re-run it before cutting a new release candidate.
  The scheduled workflow on `main` also reports drift between PRs.
