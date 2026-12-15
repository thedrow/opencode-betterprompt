# Hotkeys Specification

## Purpose

Name every BetterPrompt binding once and show the applicable subset in the panel, the full list on demand, and all of them in settings.

## Requirements
### Requirement: The panel legend is contextual
The panel legend SHALL always list every key and SHALL put the keys that apply to its current state first, with the rest muted: the completion chords when idle, navigation/accept/multi-select/page/retry/close while suggestions are open (plus edit once a suggestion is previewed), accept/close/count while confirming, accept/multi-select while one suggestion is marked (plus close and count once two are), accept/newline/close in the preview editor, accept/close/undo while a combined or added prompt is ready, and retry/close while loading or after an error.

#### Scenario: The open suggestion legend shows navigation
- **WHEN** a batch of suggestions is open
- **THEN** the legend includes next, select, page, accept, multi-select, close and retry keys.

#### Scenario: The confirm legend shows the count keys
- **WHEN** a prompt confirmation is pending
- **THEN** the legend shows accept, close and count keys only.

### Requirement: The question mark toggles the full list
The legend SHALL have a `?` button that marks the whole hotkey list as relevant regardless of state and toggles back to the contextual view, with `aria-pressed` reflecting the state.

#### Scenario: The question mark shows every hotkey
- **WHEN** the user clicks `?`
- **THEN** every entry in `src/hotkeys.ts` is listed, including effort, terse, continuous, autocorrect and paid combine.

### Requirement: One hotkey table drives every surface
The in-panel legend, the settings page and the README key table SHALL all be derived from or checked against `src/hotkeys.ts`, so a hotkey cannot ship without a visible UI element.

#### Scenario: The settings page lists every binding
- **WHEN** the settings page is opened
- **THEN** its Keyboard shortcuts row lists every entry with its keys and description.
