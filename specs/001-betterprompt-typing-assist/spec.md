# Feature Specification: BetterPrompt typing assist

**Feature Directory**: `specs/001-betterprompt-typing-assist`
**Created**: 2026-12-14
**Status**: Implemented
**Input**: User description: "Create specifications for the BetterPrompt plugin and turn them into Playwright E2E tests."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Get a completion in the mode I ask for (Priority: P1)

A writer in the OpenCode composer asks for a word, paragraph or whole-prompt
completion and accepts the suggestion they like.

**Why this priority**: Completion is the product. Without it there is nothing
to configure or optimize.

**Independent Test**: Seed a deterministic batch through the production cache
RPC, open each mode with its chord, accept a card, and check the composer text.

**Acceptance Scenarios**:

1. **Word completion accepts a suggestion** - Given a word batch is open, When
   the user accepts a card, Then the composer holds that suggestion and the
   panel closes.
2. **Paragraph completion previews the continuation** - Given a paragraph batch
   for "We fixed the login bug by", When it is open, Then the preview shows the
   typed text plus the new part in ghost style, and accepting inserts the full
   text.
3. **Prompt completion inserts a rewritten prompt** - Given a confirmed prompt
   batch, When the user accepts it, Then the composer holds the rewrite.
4. **A late answer never replaces the newest batch** - Given a second request
   started before the first answered, When both finish, Then only the second
   answer is shown.
5. **Editing refreshes the suggestion in continuous mode** - Given continuous
   mode is on, When the user edits, Then a debounced request follows and a
   prompt-mode suggestion is never rewritten automatically.
6. **Turning continuous mode off stops the refresh** - Given continuous mode is
   off, When the user edits, Then no automatic request is sent.
7. **A subagent session gets no assistance** - Given a session spawned by a
   subagent, Then no panel opens and no correction is applied.

### User Story 2 - Control effort and spending (Priority: P1)

A user chooses how hard the plugin thinks and decides, per request, whether to
spend on paid models.

**Why this priority**: Model calls cost money; the user must stay in control.

**Independent Test**: Cycle the effort chords, open the pill, change level,
switch chats, and run a prompt completion through its confirmation.

**Acceptance Scenarios**:

1. **The effort chords cycle and clamp** - Given the highest level is active,
   When the user presses the increase chord, Then the level stays and a notice
   says it is the maximum.
2. **The pill lists every level and applies the chosen one** - Given the pill is
   open, When the user picks a row, Then that level becomes active.
3. **Another chat keeps its own effort** - Given one chat is raised, When a new
   chat opens, Then it shows the default, and the first chat still shows its own
   level when returned to.
4. **Continuous mode raises the default effort** - Given the effort was never
   touched, When continuous mode turns on, Then the `continuousEffort` level
   becomes active.
5. **A paid level confirms the spend** - Given a paid level, When a prompt
   completion starts, Then the panel asks to complete the entire prompt and
   Enter sends the chosen count paid-first.
6. **A free level offers paid models for one request** - Given a free level,
   When a prompt completion starts, Then Enter sends paid-first and Escape keeps
   the current order, both with the chosen count.
7. **The confirmation comes before the cache** - Given the same prompt
   completion is repeated, Then it asks again before any cached batch is served.
8. **The count is clamped and sent** - Given a pending confirmation, When the
   user presses `+` past six, Then the count stays at six and the request uses
   it.
9. **Escape keeps the effort level** - Given a pending confirmation, When the
   user presses Escape, Then the pill still shows the same level.

### User Story 3 - Review, page and combine suggestions (Priority: P2)

A user reads the suggestions, moves through a long batch, marks several and
combines them.

**Why this priority**: The batch is only useful if it can be read and combined.

**Independent Test**: Open a seeded long batch, page to both ends, mark two
cards, and accept the combination.

**Acceptance Scenarios**:

1. **Loading shows a spinner, elapsed time and an ETA** - Given a request is
   running, Then the panel shows the spinner and a time readout.
2. **An empty batch keeps the panel open** - Given no suggestions, Then a
   `No results` row is shown.
3. **A failed request shows its error** - Given the request fails, Then the
   error and the retry hint are shown.
4. **Cards stack as full-width rows** - Given a batch, Then every card spans the
   list and the counter reads `1/<total>`.
5. **No recommendation at low effort** - Given low effort, Then no card is
   marked recommended.
6. **A long suggestion scrolls in the preview** - Given a long active
   suggestion, Then the preview scrolls and the panel keeps its height.
7. **Paging clamps at both ends** - Given a long batch, When paging past either
   end, Then the counter stops at the first or last page.
8. **Marks are kept in order and combined** - Given two marked suggestions,
   When Enter is pressed, Then one combine request carries them in order and
   the answer (or the local merge) is inserted.
9. **A click outside dismisses** - Given an open panel, When the user clicks
   outside, Then the panel closes.

### User Story 4 - Trust autocorrect (Priority: P2)

A user types quickly and expects typos fixed without their code, links or
identifiers being damaged, and wants a fix undone.

**Why this priority**: Autocorrect that mangles code is worse than none.

**Independent Test**: Type typos next to code, URLs and emails; toggle
autocorrect; backspace right after a fix.

**Acceptance Scenarios**:

1. **A typo is fixed on space** - Given a misspelled word, When a space is typed,
   Then the word is corrected and the space kept.
2. **A caret in the middle is left alone** - Given the caret is not at the end,
   Then nothing is corrected.
3. **Alt+A toggles autocorrect** - Given autocorrect is on, When Alt+A is
   pressed, Then the pill says off and the next word is not corrected.
4. **Backspace restores the typed word** - Given a correction just happened,
   When Backspace is pressed, Then the original text is back and the word is not
   corrected again.
5. **Ctrl+Z undoes a correction** - Given a correction just happened, When
   Ctrl+Z is pressed, Then the original text is back.
6. **A rejected word stays rejected** - Given a rejected word on disk, Then it is
   never corrected again.
7. **A typo inside code or a link survives** - Given a typo inside inline code,
   a URL or an email, When the word ends, Then the text is unchanged.
8. **Attachments skip autocorrect** - Given a prompt with an attachment, Then it
   is not rewritten.

### User Story 5 - Reuse cached suggestions (Priority: P2)

A user retypes a prompt and sees the earlier answer instantly, without paying
for it twice.

**Why this priority**: It saves money and latency on the most common repeat.

**Independent Test**: Seed the sqlite cache, open the batch, dismiss, retype and
reopen; then clear the cache from settings.

**Acceptance Scenarios**:

1. **A retyped prompt is served from memory** - Given a batch was served, When
   the same prompt is retyped, Then it appears with no `cacheGet` RPC.
2. **A sqlite hit is served through the ordinary path** - Given the store holds
   the batch, Then it is shown labelled `cached` with no model call.
3. **A changed order is a miss** - Given a different model order or paid flag,
   Then the cache does not answer.
4. **A TTL expiry is a miss** - Given an old batch, Then it is dropped.
5. **Clearing the cache drops the local batches** - Given rows exist, When
   Clear cache is clicked, Then the local count is zero and the clear request
   is sent.
6. **Clearing the cache empties the server store** - Given server rows exist,
   When Clear cache is clicked, Then the server row count is zero.

### User Story 6 - Discover keys and configure the plugin (Priority: P3)

A user learns the shortcuts from the panel and changes settings in the
BetterPrompt settings page.

**Why this priority**: Important for adoption, but not needed to complete.

**Independent Test**: Open the panel, toggle `?`, open settings from the command
palette, change the suggestion count, clear the cache.

**Acceptance Scenarios**:

1. **The open suggestion legend shows navigation** - Given suggestions are open,
   Then the legend lists the navigation, accept, multi-select, close and retry
   keys.
2. **The confirm legend shows the count keys** - Given a confirmation, Then only
   accept, close and count are listed.
3. **The question mark shows every hotkey** - Given any state, When `?` is
   clicked, Then the whole list is shown and clicking again restores the
   contextual view.
4. **The settings page lists every binding** - Given the settings page, Then
   every hotkey has its keys and description.
5. **The command opens the page** - Given the command palette, When
   `BetterPrompt settings` runs, Then the settings tab opens with all sections.
6. **The suggestions input changes the next request** - Given Suggestions is set
   to 4, When a word completion starts, Then the request asks for 4.
7. **The prose switches reach the request** - Given Harper is off, Then the
   request carries `harper.enabled` false.
8. **Clearing drops both counts** - Given rows exist, Then the cache row shows
   `Local: 0 · Server: 0` after clearing.
9. **Ollama is not running** - Given no Ollama daemon, Then the row explains the
   pull command and the download button is disabled.
10. **Nothing runs before the click** - Given the settings page just opened,
    Then no personalize request is sent and Apply is disabled.

### User Story 7 - Learn from my feedback (Priority: P3)

An optimizer improves the style guide from what the user did with suggestions.

**Why this priority**: It is a refinement on top of working completions.

**Independent Test**: Inspect the JSONL event written for an accept, a combine,
a skip and a regenerate in the component test; check the durable file from the
server test.

**Acceptance Scenarios**:

1. **An accepted suggestion is recorded** - Given feedback is on, When a card is
   accepted, Then one `accept` event with its mode, effort, index and text is
   appended.
2. **Feedback can be turned off** - Given the switch is off, Then nothing is
   written.
3. **A write failure is silent** - Given a missing or read-only path, Then the
   completion still succeeds.

### Edge Cases

- A long batch must page and scroll without resizing the panel.
- A cached batch must never answer for a different prompt, count, model order
  or paid flag.
- An aborted request must not show an error.
- Autocorrect must not fire when the caret is not at the end or when the prompt
  has attachments.
- A rejected word must survive a restart.
- The desktop renderer has no filesystem access, so feedback and rejected-word
  files are not observable end to end.
- The host keymap consumes `Ctrl+Z` before the plugin sees it in the real app.
- The isolated E2E HOME has no model credentials, so a real model answer is
  never asserted.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The composer MUST offer word, paragraph and prompt completion.
- **FR-002**: A completion MUST be inserable into the composer from the panel.
- **FR-003**: Only the newest completion's answer MUST be shown.
- **FR-004**: Continuous mode MUST refresh on a debounced edit and MUST NOT auto-rewrite prompts.
- **FR-005**: Subagent sessions MUST get no completion, panel or autocorrect.
- **FR-006**: Effort levels MUST select model, variant, count and paid order.
- **FR-007**: Effort MUST be remembered per chat.
- **FR-008**: Every manual prompt completion MUST confirm first and offer a count from 1 to 6.
- **FR-009**: Confirming MUST NOT change the active effort level.
- **FR-010**: The panel MUST distinguish loading, results, empty and error states.
- **FR-011**: Suggestions MUST be full-width rows with a counter and a cached label.
- **FR-012**: Medium and high effort MUST mark the first card recommended; low MUST NOT.
- **FR-013**: The panel MUST keep its height and scroll long content.
- **FR-014**: Arrow keys MUST page and move; multi-select MUST preserve mark order and combine.
- **FR-015**: Esc, the close button and an outside click MUST dismiss the panel.
- **FR-016**: Both cache copies MUST verify prompt and settings before serving.
- **FR-017**: The cache key MUST cover mode, count, hint, terse, effort, model, chain, paid order, Vale and Harper.
- **FR-018**: TTL expiry, effort changes and Clear cache MUST invalidate entries.
- **FR-019**: Accept, combine, skip and regenerate MUST be recorded as JSONL events when feedback is enabled.
- **FR-020**: Feedback failures MUST be silent.
- **FR-021**: Autocorrect MUST fix the last word on space or punctuation only with the caret at the end.
- **FR-022**: Autocorrect MUST be toggleable and its state visible.
- **FR-023**: Backspace or Ctrl+Z after a fix MUST restore and suppress the word, persistently.
- **FR-024**: Code, inline code, URLs, paths, identifiers, mentions, emails and attached prompts MUST be protected.
- **FR-025**: The legend MUST be contextual and `?` MUST toggle the full list.
- **FR-026**: The settings page MUST expose models, effort, hotkeys, prose, feedback, cache and personalization.
- **FR-027**: Settings inputs MUST reach the next request.
- **FR-028**: The cache row MUST report both sizes and clear both.
- **FR-029**: The download row MUST report Ollama availability.
- **FR-030**: Personalization MUST only run on demand.

### Key Entities

- **Panel state**: open, mode, auto, loading, error, suggestions, index, selected, base, model, timing, cached, confirm, confirmPaid, confirmCount.
- **Effort level**: name, model role or id, variant, count, paid.
- **Session effort**: routed chat key, level index, touched.
- **Cache entry**: prompt, settings key, suggestions, model, notice, timestamp.
- **Feedback event**: action, mode, effort, index, count, recommended, text, suggestion, weight, timestamp.
- **Hotkey doc**: keys, binds, legend, settings description, group.
- **Rejected word**: normalized word key persisted on disk.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every OpenSpec scenario appears in `test/electron/spec-map.md` with either a Playwright test or a skip and a reason.
- **SC-002**: The Electron E2E suite passes three consecutive runs.
- **SC-003**: No E2E test mocks the app, the plugin or the RPC layer.
- **SC-004**: Typecheck, UI tests, unit tests, build and treefmt all pass.
- **SC-005**: The OpenSpec and Spec Kit documents name the same capabilities and scenarios.

## Assumptions

- The desktop app is installed at `/opt/OpenCode` (override: `OPENCODE_DESKTOP_HOME`).
- Xvfb or a display is available for the Electron runs.
- The isolated HOME has no model credentials; deterministic batches are seeded
  through the production cache RPC.
- Aspell may or may not be installed; the server falls back to the typo map.
