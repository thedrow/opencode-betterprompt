# Implementation Plan: BetterPrompt typing assist

**Feature Directory**: `specs/001-betterprompt-typing-assist`
**Spec**: [spec.md](./spec.md)
**Created**: 2026-12-14

## Summary

Turn the BetterPrompt product surfaces into an agreed specification set and
translate every scenario into real-app Playwright E2E coverage, without
changing product code.

## Technical Context

**Language/Version**: TypeScript 5.9 on Node 22 (tests), SolidJS 1.9 GUI
**Primary Dependencies**: `@opencode/plugin`, `harper.js`, `playwright-core`,
`vite`, `vitest`, `fast-check`
**Storage**: In-memory LRU in the renderer; disposable sqlite store on the server
**Testing**: `node:test` + `fast-check`, `vitest` + `happy-dom`, real
Playwright-CDP Electron E2E
**Target Platform**: OpenCode desktop (Electron) on Linux
**Project Type**: Desktop plugin (GUI + server parts)
**Performance Goals**: No new performance requirement; the panel keeps a fixed
height and the cache avoids repeat model calls
**Constraints**: E2E is slow and serial (`--test-concurrency=1`); the isolated
HOME has no model credentials; the renderer has no `node:fs`
**Scale/Scope**: Nine specification capabilities, two specification systems,
two new E2E files

## Constitution Check

*GATE: must pass before Phase 0 research.*

| Principle | Check | Result |
| --- | --- | --- |
| I. Specification is the agreement | OpenSpec deltas + Spec Kit spec share scenario names | PASS |
| II. Test against the real product | E2E reuses the real harness; no mocks | PASS |
| III. No silent skips | Every skip is listed with a reason in `test/electron/spec-map.md` | PASS |
| IV. Small, composable modules | One capability spec per module | PASS |
| V. Leave the tree clean | treefmt, Conventional Commits, lane worktree | PASS |

No violations.

## Project Structure

```text
openspec/
  specs/<capability>/spec.md            # landed capability specs
  changes/archive/<date>-add-betterprompt-specs/
    proposal.md design.md tasks.md
    specs/<capability>/spec.md          # deltas
.specify/
  feature.json
  memory/constitution.md
specs/001-betterprompt-typing-assist/
  spec.md plan.md research.md data-model.md quickstart.md tasks.md
  checklists/requirements.md
  contracts/completion-rpc.md
test/electron/
  harness.ts session.ts                # existing, reused
  specs.e2e.test.ts                    # new
  settings.e2e.test.ts                 # new
  spec-map.md                          # scenario -> test / skip
```

**Structure Decision**: Documentation lives in the two specification systems'
own directories; the tests stay next to the existing Electron suite and reuse
its harness.

## Phase 0: Research

See [research.md](./research.md). Decisions: seed the cache through the
production RPC instead of mocking; reach settings through the command palette;
key the traceability table on scenario names; document skips next to the tests.

## Phase 1: Design

- [data-model.md](./data-model.md): panel, effort, cache, feedback, hotkey and
  rejected-word entities.
- [contracts/completion-rpc.md](./contracts/completion-rpc.md): the
  `betterprompt.complete` RPC surface the E2E tests observe.
- [quickstart.md](./quickstart.md): how to validate the feature.

## Phase 2: Tasks

See [tasks.md](./tasks.md).

## Post-Design Constitution Check

All principles still pass: the plan adds no product code, no mocks, and no
undocumented skips.
