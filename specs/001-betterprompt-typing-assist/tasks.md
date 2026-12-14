# Tasks: BetterPrompt typing assist

**Input**: Design documents in `specs/001-betterprompt-typing-assist/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: The feature request explicitly asks for E2E tests, so test tasks are included.

## Phase 1: Setup

- [x] T001 Create the OpenSpec change skeleton in `openspec/changes/add-betterprompt-specs/` (proposal.md, design.md, tasks.md)
- [x] T002 Create the Spec Kit feature directory `specs/001-betterprompt-typing-assist/` and `.specify/feature.json`

## Phase 2: Foundational

- [x] T003 Write the project constitution in `.specify/memory/constitution.md`
- [x] T004 Agree the shared scenario names in `openspec/changes/add-betterprompt-specs/specs/*/spec.md`

## Phase 3: User Story 1 - completion modes (P1)

**Goal**: word, paragraph and prompt completion insert their answer.
**Independent test**: seed a batch, open each mode, accept.

- [x] T005 [P] [US1] Write the completion-modes delta in `openspec/changes/add-betterprompt-specs/specs/completion-modes/spec.md`
- [x] T006 [US1] Add the word and prompt accept E2E tests in `test/electron/specs.e2e.test.ts`
- [x] T007 [US1] Document the late-answer, continuous-mode and subagent scenarios in `test/electron/spec-map.md`

## Phase 4: User Story 2 - effort and spending (P1)

**Goal**: effort levels, per-chat memory and the prompt confirmation.
**Independent test**: raise effort, switch chats, open the pill, confirm a prompt.

- [x] T008 [P] [US2] Write the effort-levels delta in `openspec/changes/add-betterprompt-specs/specs/effort-levels/spec.md`
- [x] T009 [P] [US2] Write the prompt-confirmation delta in `openspec/changes/add-betterprompt-specs/specs/prompt-confirmation/spec.md`
- [x] T010 [US2] Add the effort clamp and per-chat effort E2E tests in `test/electron/specs.e2e.test.ts`
- [x] T011 [US2] Add the repeated-confirmation and Escape-keeps-effort E2E tests in `test/electron/specs.e2e.test.ts`

## Phase 5: User Story 3 - suggestions panel (P2)

**Goal**: readable, pageable, markable and combinable suggestions.

- [x] T012 [P] [US3] Write the suggestions-panel delta in `openspec/changes/add-betterprompt-specs/specs/suggestions-panel/spec.md`
- [x] T013 [US3] Add the long-preview overflow and click-outside E2E tests in `test/electron/specs.e2e.test.ts`
- [x] T014 [US3] Reuse the existing loading, empty, paging, multi-select and combine tests in `test/electron/panel.e2e.test.ts` and map them

## Phase 6: User Story 4 - autocorrect (P2)

**Goal**: safe corrections with undo and protection.
**Independent test**: type typos in prose, code, a URL and an email.

- [x] T015 [P] [US4] Write the autocorrect delta in `openspec/changes/add-betterprompt-specs/specs/autocorrect/spec.md`
- [x] T016 [US4] Add the code/URL/email protection E2E test in `test/electron/specs.e2e.test.ts`
- [x] T017 [US4] Map the undo, Ctrl+Z, rejected-file, caret and attachment scenarios with reasons

## Phase 7: User Story 5 - suggestion cache (P2)

**Goal**: reuse batches safely and clear them.

- [x] T018 [P] [US5] Write the suggestion-cache delta in `openspec/changes/add-betterprompt-specs/specs/suggestion-cache/spec.md`
- [x] T019 [US5] Add the settings cache row / Clear cache E2E test in `test/electron/settings.e2e.test.ts`
- [x] T020 [US5] Reuse the existing in-memory and sqlite hit tests and map the key/TTL scenarios to the unit cache tests

## Phase 8: User Story 6 - hotkeys and settings (P3)

**Goal**: contextual legend, full list and a working settings page.

- [x] T021 [P] [US6] Write the hotkeys delta in `openspec/changes/add-betterprompt-specs/specs/hotkeys/spec.md`
- [x] T022 [P] [US6] Write the settings delta in `openspec/changes/add-betterprompt-specs/specs/settings/spec.md`
- [x] T023 [US6] Add the contextual legend and `?` toggle E2E test in `test/electron/specs.e2e.test.ts`
- [x] T024 [US6] Add the settings page sections/hotkey list, suggestions count, prose switch and Ollama row E2E tests in `test/electron/settings.e2e.test.ts`

## Phase 9: User Story 7 - feedback (P3)

**Goal**: recorded outcomes that never break a completion.

- [x] T025 [P] [US7] Write the feedback delta in `openspec/changes/add-betterprompt-specs/specs/feedback/spec.md`
- [x] T026 [US7] Keep the documented E2E skip (renderer has no `node:fs`) and point it at `test/ui/features.test.tsx` and `test/opencode.test.ts`

## Phase 10: Polish

- [x] T027 Write `test/electron/spec-map.md` covering every scenario
- [x] T028 Run typecheck, test:ui, test, build and treefmt
- [x] T029 Run the Electron suite three consecutive times
- [x] T030 Archive the OpenSpec change into `openspec/changes/archive/` and write the landed specs under `openspec/specs/`

## Dependencies

- Setup and Foundational tasks block everything.
- US1 and US2 are the MVP (P1).
- US3, US4 and US5 can run in parallel once US1 is done.
- US6 and US7 follow.

## Parallel execution example

```sh
# After T001-T004:
task T005 & task T008 & task T009 & task T012 & task T015 & task T018 & task T021 & task T022 & task T025
```
