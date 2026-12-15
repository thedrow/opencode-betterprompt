# Suggestions Panel Specification

## Purpose

Show the state of a completion, make a batch readable, pageable, markable and combinable, and dismiss it cleanly.

## Requirements
### Requirement: The panel reports loading, results, empty and error states
The suggestions panel SHALL stay open for a manual request and SHALL show, in
order of possibility: skeleton rows and a spinner with elapsed time and an ETA
while a batch runs, one full-width row per suggestion, a `No suggestions found`
state with Change mode and Retry actions for an empty batch, and a
`Generation failed` state with the error text and Change model and Retry
actions when a request fails. The error text SHALL be readable whatever the
request was rejected with: the message of an error or of a rejection object,
its JSON when it has no message, and `Unknown error` when there is nothing to
show. A bar under the panel SHALL name what Enter and
Esc do in the current state and offer the same two actions as buttons.

#### Scenario: Loading shows a spinner, elapsed time and an ETA
- **WHEN** a completion request is running
- **THEN** the panel shows skeleton rows, a spinner and an elapsed / estimated time readout
- **AND** the legend offers retry and close
- **AND** the bar offers Cancel, which closes the panel, and Stop, which keeps it open.

#### Scenario: An empty batch keeps the panel open
- **WHEN** the batch contains no suggestions
- **THEN** the panel shows the `No suggestions found` state and no rows
- **AND** Retry asks the model again and Change mode asks with the next completion mode.

#### Scenario: A failed request shows its error
- **WHEN** the completion request fails
- **THEN** the panel shows the error and points at `quickModel` / `smartModel` or `Ctrl+.` to retry
- **AND** Change model opens the plugin's settings page.

#### Scenario: A rejection that is not an error is still readable
- **WHEN** the host rejects the request with a plain object such as `{ message: "RPC call failed" }`
- **THEN** the panel and the notice show `RPC call failed`, never `[object Object]`.

### Requirement: Suggestions are readable rows with a recommendation
The system SHALL lay suggestions out as full-width rows in one column, one
page at a time, SHALL show the suggestion count and a `Page <n> / <total>`
indicator with previous and next page controls and, when the batch came from
the cache, an `Instant` chip and a `Cached` status. At medium and high effort it SHALL mark the first card as recommended
with a reason; at low effort it SHALL not.

#### Scenario: Cards stack as full-width rows
- **WHEN** a batch of suggestions is shown
- **THEN** every card spans the list width and sits below the previous one
- **AND** the indicator reads `Page 1 / <total>` and the recommended card is marked once.

#### Scenario: No recommendation at low effort
- **WHEN** the batch is opened at the low effort level
- **THEN** no card is marked recommended and no reason is shown.

### Requirement: Long suggestions stay inside the fixed-height panel
The panel SHALL keep a fixed height: the configured one, and never less than a
page of three rows needs (440px, capped at 80% of the window height). Rows
SHALL keep a fixed height and clamp what they draw to two lines, the list SHALL
page instead of growing, and the whole text of the selected suggestion SHALL
stay readable: in the preview, which scrolls overflowing content, in the row's
tooltip, and in the preview editor.

#### Scenario: A long suggestion scrolls in the preview
- **WHEN** the active suggestion is much longer than the preview can show
- **THEN** the preview holds the whole suggestion and has a scrollable overflow
- **AND** clicking the preview opens the whole suggestion in the editor
- **AND** the row keeps its height and the panel itself keeps its configured height.

#### Scenario: A short window still shows a page of three
- **WHEN** a batch of three suggestions opens in a window whose half is too short for three rows
- **THEN** the panel is as tall as three rows need and all three are on the first page.

### Requirement: The keyboard pages and marks suggestions
The system SHALL page the list with `←` / `→` (clamped at both ends), move with
`↑` / `↓` within and across pages, and multi-select with `Ctrl/Cmd+Click` or
`Ctrl+Shift+Enter` in the order marked. The page size SHALL be the number of
rows that fit in the list, and three where the list cannot be measured.

A manual request focuses the prompt box, so these keys SHALL keep working from
it: the arrows select and page until the user types, clicks or selects in the
box, after which they move its caret; `+` / `-` change the count of a pending
prompt confirmation and grow or shrink a multi-selection of two or more.

#### Scenario: The arrows page from the focused prompt box
- **WHEN** a batch opens from a hotkey and the user presses `→` then `←` without touching the prompt box
- **THEN** the indicator moves to the next page and back, and the prompt box text is unchanged.

#### Scenario: The arrows belong to the prompt box once it is in use
- **WHEN** the user has typed, clicked or selected in the prompt box
- **THEN** the arrows move its caret and the page and the active suggestion stay as they were.

#### Scenario: Paging clamps at both ends
- **WHEN** the user pages forward past the last suggestion and back past the first
- **THEN** the indicator stops at the last and first page.

#### Scenario: Marks are kept in order and combined
- **WHEN** two suggestions are marked and Enter is pressed
- **THEN** one combine request carries the marked suggestions in the marked order
- **AND** the combined answer lands in the prompt box with a `combined from <n> suggestions` note, falling back to the local distinct-delta merge when the model cannot answer
- **AND** the marks clear, paid combining turns off, and the bar reads `Combined prompt ready` with Restore and Send actions.

#### Scenario: A combined prompt is restored or sent explicitly
- **WHEN** a combined prompt is ready
- **THEN** Restore, Esc or Ctrl+Z puts back the prompt box text from before the combine
- **AND** Send, or Enter, replaces the composer text with the prompt box text and closes the panel
- **AND** the plugin never submits the composer: the user's own Enter there sends the prompt.

### Requirement: The preview opens an editor
Clicking the preview SHALL open the previewed suggestion in a focused, editable
text box over the dimmed suggestion list. Enter SHALL add the edited text to
the prompt box, Shift+Enter SHALL insert a newline, and Esc SHALL discard the
edit with an `Edit discarded · prompt unchanged` notice that offers Undo.

#### Scenario: Enter adds the edit and Undo takes it back
- **WHEN** the user edits the previewed suggestion and presses Enter
- **THEN** the prompt box holds the edited text and the bar reads `Added to prompt`
- **AND** Undo or Ctrl+Z restores the previous prompt box text.

#### Scenario: Esc discards the edit
- **WHEN** the user presses Esc in the editor
- **THEN** the prompt box is unchanged and the notice offers Undo
- **AND** Undo reopens the editor with the discarded text.

### Requirement: Automatic updates never take focus
A panel update the user did not ask for (an automatic hint, a refresh after an
edit, a combine answering) SHALL NOT move keyboard focus.

#### Scenario: A refresh leaves the editor focused
- **WHEN** the batch refreshes by itself while the preview editor has focus
- **THEN** the editor keeps its text and its focus.

### Requirement: Dismissing the panel
The system SHALL close the panel with Esc, the close button, or a click outside
it, and SHALL record the active suggestion as skipped when the user dismisses it.
When the panel closes while the prompt box or the preview editor has the
keyboard, the system SHALL give the keyboard back to the composer, so the next
completion chord is served.

#### Scenario: Closing gives the keyboard back
- **WHEN** the panel is closed with Esc while the prompt box has focus
- **THEN** the composer has focus and a completion chord opens the panel again.

#### Scenario: A click outside dismisses
- **WHEN** the user clicks outside an open panel with suggestions
- **THEN** the panel closes.
