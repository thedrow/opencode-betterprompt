# Suggestions Panel Specification

## Purpose

Show the state of a completion, make a batch readable, pageable, markable and combinable, and dismiss it cleanly.

## Requirements
### Requirement: The panel reports loading, results, empty and error states
The suggestions panel SHALL stay open for a manual request and SHALL show, in
order of possibility: a spinner with elapsed time and an ETA while a batch runs,
one full-width card per suggestion, a `No results` row for an empty batch, and
the error text with a retry/close legend when a request fails.

#### Scenario: Loading shows a spinner, elapsed time and an ETA
- **WHEN** a completion request is running
- **THEN** the panel shows a spinner and an elapsed / estimated time readout
- **AND** the legend offers retry and close.

#### Scenario: An empty batch keeps the panel open
- **WHEN** the batch contains no suggestions
- **THEN** the panel shows a `No results` row and no cards.

#### Scenario: A failed request shows its error
- **WHEN** the completion request fails
- **THEN** the panel shows the error and points at `quickModel` / `smartModel` or `Ctrl+.` to retry.

### Requirement: Suggestions are readable rows with a recommendation
The system SHALL lay suggestions out as full-width rows in one column, SHALL
show a position counter and, when the batch came from the cache, a `cached`
label. At medium and high effort it SHALL mark the first card as recommended
with a reason; at low effort it SHALL not.

#### Scenario: Cards stack as full-width rows
- **WHEN** a batch of suggestions is shown
- **THEN** every card spans the list width and sits below the previous one
- **AND** the counter reads `1/<total>` and the recommended card is marked once.

#### Scenario: No recommendation at low effort
- **WHEN** the batch is opened at the low effort level
- **THEN** no card is marked recommended and no reason is shown.

### Requirement: Long suggestions stay inside the fixed-height panel
The panel SHALL keep a fixed height and SHALL scroll overflowing content inside
the card list and the preview instead of growing past it.

#### Scenario: A long suggestion scrolls in the preview
- **WHEN** the active suggestion is much longer than the preview can show
- **THEN** the preview has a scrollable overflow
- **AND** the panel itself keeps its configured height.

### Requirement: The keyboard pages and marks suggestions
The system SHALL page the list with `←` / `→` (clamped at both ends), move with
`↑` / `↓`, and multi-select with `Ctrl/Cmd+Click` or `Ctrl+Shift+Enter` in the
order marked.

#### Scenario: Paging clamps at both ends
- **WHEN** the user pages forward past the last suggestion and back past the first
- **THEN** the counter stops at the last and first page.

#### Scenario: Marks are kept in order and combined
- **WHEN** two suggestions are marked and Enter is pressed
- **THEN** one combine request carries the marked suggestions in the marked order
- **AND** the combined answer is inserted, falling back to the local distinct-delta merge when the model cannot answer.

### Requirement: Dismissing the panel
The system SHALL close the panel with Esc, the close button, or a click outside
it, and SHALL record the active suggestion as skipped when the user dismisses it.

#### Scenario: A click outside dismisses
- **WHEN** the user clicks outside an open panel with suggestions
- **THEN** the panel closes.
