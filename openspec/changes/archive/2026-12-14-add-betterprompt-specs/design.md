# Design: add-betterprompt-specs

## Context

BetterPrompt is an OpenCode desktop plugin: a SolidJS GUI (`src/gui.tsx`), a
server part (`src/index.ts`), an RPC contract (`src/rpc-def.ts`), autocorrect
(`src/autocorrect.ts`), a two-level suggestion cache (`src/cache.ts` +
`src/cache-store.ts`), feedback (`src/feedback.ts`), an optimizer
(`src/optimize.ts`) and the shared hotkey table (`src/hotkeys.ts`).

Existing tests: `node:test` + `fast-check` in `test/`, `vitest`/`happy-dom` in
`test/ui/`, and real Playwright-CDP Electron E2E in `test/electron/`. The E2E
harness launches the installed desktop app, starts the bundled OpenCode server,
installs this repository's plugin into an isolated HOME, and drives the
renderer over CDP. It has no model credentials, so deterministic suggestion
batches are seeded through the production `cachePut` RPC and opened through the
ordinary cache path.

## Goals / Non-Goals

- Goals: one agreed statement of user-visible behavior; every scenario traced to
  a real-app E2E test or a reasoned skip; two specification systems that agree.
- Non-Goals: changing product behavior, adding mocks, or replacing the unit,
  property and happy-dom suites.

## Decisions

### D1. Nine capability specs, not one monolith

Each capability is a behavior a user can observe independently: completion
modes, effort levels, prompt confirmation, the suggestions panel, the cache,
feedback, autocorrect, hotkeys and settings. This matches the module layout and
lets a change touch one capability without rewriting the rest.

### D2. Delta change first, main specs on archive

The change carries `## ADDED Requirements` deltas. When it is archived the
deltas become `openspec/specs/<capability>/spec.md`. The repository had no
prior specs, so every requirement is an addition.

### D3. Scenario names are the traceability ids

OpenSpec scenarios and Spec Kit acceptance scenarios share their names. The
mapping table in `test/electron/spec-map.md` keys on the scenario name, so a
renamed scenario is visibly unmapped.

### D4. Real-app E2E only, skips are documented

No mocks: the app, plugin, aspell, sqlite and RPC layer are real. Where the
desktop app cannot observe a behavior deterministically (renderer has no
`node:fs`, host keymap consumes `Ctrl+Z`, model calls need credentials), the
scenario maps to a skip with a reason and to the unit/UI test that covers it.

## Risks / Trade-offs

- E2E tests are slow and depend on the installed desktop app; the harness skips
  cleanly when it is unavailable.
- Seeding the cache through the production RPC depends on the GUI's settings
  key format; `session.ts` reads that key from a real request instead of
  duplicating it.
- Specs can drift from behavior; the mapping table and the existing
  README/HOTKEYS consistency tests are the guard.

## Migration Plan

No migration: documentation and tests only.
