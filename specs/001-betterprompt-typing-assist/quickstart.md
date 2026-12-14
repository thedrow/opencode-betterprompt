# Quickstart: BetterPrompt typing assist

## Prerequisites

- Node 22 + npm on `PATH`
- The OpenCode desktop app at `/opt/OpenCode` (or `OPENCODE_DESKTOP_HOME`)
- Xvfb (the Electron tests self-start one when `DISPLAY` is unset)
- `aspell` is optional; the server falls back to the typo map

## Validate

```sh
npm run typecheck
npm run test:ui
npm test
npm run build
nix shell nixpkgs#xvfb -c npm run test:electron
```

Run the Electron suite at least three times in a row; it is serial and each run
must be green.

## What to expect

- `test:electron` launches the real app per file, opens a fresh chat per test,
  and seeds deterministic batches through the production cache RPC.
- A test that cannot run in this environment skips with a reason.
- `test/electron/spec-map.md` maps every scenario in
  `openspec/specs/` and [spec.md](./spec.md) to a test or a skip.

## Manual smoke check

1. Open a chat in the desktop app with the plugin installed.
2. Type `the ` and watch it become `the `.
3. Press `Ctrl+Space` with model credentials configured and accept a card.
4. Press `Alt+Shift+.` and open the pill: the level changed and is remembered
   per chat.
5. Run `Ctrl+K`, `BetterPrompt settings`: the settings page opens; Clear cache
   resets both counts.
