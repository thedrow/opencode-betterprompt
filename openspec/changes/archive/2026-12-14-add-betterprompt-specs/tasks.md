# Tasks: add-betterprompt-specs

## 1. Specifications

- [x] 1.1 Write the proposal, design and capability deltas for the nine
      BetterPrompt capabilities.
- [x] 1.2 Write the Spec Kit feature spec, plan, research, data model,
      quickstart and tasks under `specs/001-betterprompt-typing-assist/`.
- [x] 1.3 Keep the OpenSpec and Spec Kit scenarios named the same, so the
      traceability table can key on the scenario name.

## 2. End-to-end tests

- [x] 2.1 Add `test/electron/specs.e2e.test.ts`: completion modes, effort per
      chat, prompt confirmation repeats, long preview overflow, click-outside
      dismiss, autocorrect protection, contextual legend and `?` toggle.
- [x] 2.2 Add `test/electron/settings.e2e.test.ts`: settings page sections,
      hotkey list, suggestions count applied to a request, cache row and clear,
      Ollama download row.
- [x] 2.3 Map every scenario in `test/electron/spec-map.md`, with a reason for
      every skip.

## 3. Verification

- [x] 3.1 `npm run typecheck`, `npm run test:ui`, `npm test`, `npm run build`.
- [x] 3.2 `treefmt` through the devenv shell.
- [x] 3.3 Three consecutive green
      `nix shell nixpkgs#xvfb -c npm run test:electron` runs.

## 4. Archiving

- [x] 4.1 Move the change to `openspec/changes/archive/` and write the main
      capability specs under `openspec/specs/`.
