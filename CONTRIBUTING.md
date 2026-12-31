# Contributing

Thanks for your interest in improving **react-native-livechart**! This guide covers the
local setup and the conventions we follow. By participating you agree to abide by our
[Code of Conduct](CODE_OF_CONDUCT.md).

## Repository layout

This is an npm-workspaces **monorepo**:

- `packages/react-native-livechart/` — the publishable library
- Root — an **Expo example app** (`app/demo/` screens) that demos the library against its
  `src/` directly

## Keeping 4.x and 5.x aligned

Land shared fixes and features on `main` (4.x). The daily
[Skia 3 parity check](https://github.com/brandtnewlabs/react-native-livechart/actions/workflows/skia-parity.yml)
compares library source and tests against the 5.x preview, accounting for
the renderer differences. Run it manually before preparing another RC.

Follow the [sync guide](https://github.com/brandtnewlabs/react-native-livechart/blob/codex/skia-3-release-preparation/scripts/skia3/README.md)
to generate and review a patch on the preview branch. Include corresponding
changes to docs, demos and dependencies in the review. Target the sync PR at
`codex/skia-3-release-preparation` and validate the Skia 3 build separately.
The preview stays on npm `next` until a separate release decision.

## Prerequisites

- **Node.js 26** (matches CI)
- npm (the repo uses npm workspaces and a committed `package-lock.json`)
- For running on a device/simulator: the standard Expo / React Native iOS or Android
  toolchain

## Setup

```bash
npm install        # installs root + workspace deps
npm start          # expo start (dev server for the example app)
npm run ios        # build & run the example on iOS
```

The example app bundles the library from `src/` via Metro `watchFolders`, so Fast Refresh
picks up library edits without a separate build step.

### Repeatable iOS gesture QA

For a recorded run, build the example with its JavaScript and assets embedded. Set
`SIMULATOR_UDID` to the intended simulator's identifier from `xcrun simctl list devices available`.

```bash
npm run ios:qa -- --device "$SIMULATOR_UDID"
```

This installs and launches a Release build. It can cold-launch and run gestures with
Metro stopped. Rerun the command after source changes to test the new bundle.

To investigate React Native warnings, reinstall the Debug build with
`npm run ios -- --device "$SIMULATOR_UDID"`. If the simulator shows “Open debugger
to view warnings,” open the React Native DevTools console for the underlying
message. “Disconnected from Metro” means Fast Refresh lost its connection.
Restart Metro if needed and reload the app to reconnect.

## Development workflow

```bash
npm run verify      # typecheck + lint + test (run this before opening a PR)

# individual steps
npm run typecheck   # tsc --noEmit
npm run lint        # eslint (expo flat config)
npm test            # all tests (Jest + jest-expo)
npm run test:lib    # library tests only
npm run doctor      # React Doctor version installed from package-lock.json
npx jest path/to/file   # a single test file
```

A **pre-commit hook** (husky) runs `npm test`; all tests must pass before a commit lands.

### Babel: worklets plugin must be last

`react-native-worklets/plugin` must be the **last** entry in the Babel `plugins` array
(see [`babel.config.js`](babel.config.js)). Reordering it breaks worklet compilation at
build or runtime.

### Testing notes

Tests run under `jest-expo` with a Skia mock and a Reanimated/Worklets stub (see
[`jest-setup.js`](jest-setup.js)). `SharedValue`s in tests are plain `{ value }` objects —
full UI-thread round-trips don't execute under Jest, so a few tests that depend on those
flows are skipped; exercise them in the Expo app instead. Coverage thresholds are enforced
(branches 90%, functions/lines/statements 95%).

## Pull requests

1. Branch off `main`.
2. Make your change with tests where it makes sense.
3. Ensure `npm run verify` is green.
4. Use clear, conventional commit messages (e.g. `fix:`, `feat:`, `refactor:`, `chore:`),
   matching the existing history.
5. Open the PR with a short description of the what and why.

Thanks for contributing! 🙌
