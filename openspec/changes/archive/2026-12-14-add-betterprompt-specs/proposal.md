# Change: add-betterprompt-specs

## Why

BetterPrompt's behavior is described in the README and exercised by unit, UI
and Electron tests, but the repository has no specification it can be held to:
there is no `openspec/` agreement and no Spec Kit feature spec. Reviewing a
change means reading source, and nobody can say which user-visible behavior is
covered by a real end-to-end test.

## What Changes

- Add capability specs for completion modes, effort levels, prompt
  confirmation, the suggestions panel, the suggestion cache, feedback,
  autocorrect, hotkeys and settings.
- Translate the scenarios into Playwright E2E tests in `test/electron/` that
  drive the real OpenCode desktop app with the real plugin (no mocks), reusing
  `test/electron/harness.ts` and `test/electron/session.ts`.
- Map every scenario to a test, an existing test, or a documented skip with a
  reason (`test/electron/spec-map.md`).
- Add the parallel Spec Kit feature spec under `specs/001-betterprompt-typing-assist/`
  so both specification systems describe the same behavior.

## Impact

- Affected specs: `completion-modes`, `effort-levels`, `prompt-confirmation`,
  `suggestions-panel`, `suggestion-cache`, `feedback`, `autocorrect`,
  `hotkeys`, `settings`.
- Affected code: `test/electron/` (new E2E files), `openspec/`, `specs/`,
  `.specify/`. No product code changes.
