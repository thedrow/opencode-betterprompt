# Completion Modes Specification

## Purpose

Offer word, paragraph and prompt completions from the composer, insert the accepted answer, and keep only the newest request active.

## Requirements
### Requirement: The three completion modes share one panel and insert the accepted suggestion
The system SHALL offer word completion (`Ctrl+Space`), paragraph completion
(`Ctrl+Shift+Space`) and prompt completion (`Ctrl+Alt+Space`) from the composer,
SHALL show their suggestions in the same panel, and SHALL insert the accepted
suggestion into the composer.

#### Scenario: Word completion accepts a suggestion
- **WHEN** a word completion batch with suggestions is open for the text the composer holds
- **THEN** the panel is labelled `Word` and each card shows the completed word
- **AND** accepting a card replaces the composer text with that suggestion
- **AND** the panel closes.

#### Scenario: Paragraph completion previews the continuation
- **WHEN** a paragraph completion batch is open
- **THEN** the preview shows the composer text followed by the new part in ghost style
- **AND** accepting it replaces the composer text with the full suggestion.

#### Scenario: Prompt completion inserts a rewritten prompt
- **WHEN** a prompt completion has been confirmed and its batch is open
- **THEN** the panel is labelled `Prompt` and the preview shows the rewritten prompt
- **AND** accepting it replaces the composer text with the rewrite.

### Requirement: A newer completion supersedes an older one
The system SHALL ignore the answer of a request that a newer request replaced,
even when the older answer arrives late.

#### Scenario: A late answer never replaces the newest batch
- **WHEN** a second completion starts while the first is still running
- **THEN** only the second request's answer is shown.

### Requirement: Continuous mode keeps the suggestion in step with the text
When continuous mode is on, the system SHALL refresh the open suggestion after a
debounced edit, SHALL interrupt the previous request with the newest one, and
SHALL never rewrite the whole prompt automatically.

#### Scenario: Editing refreshes the suggestion in continuous mode
- **WHEN** continuous mode is on and the user edits the composer
- **THEN** a debounced completion request is sent for the new text
- **AND** a prompt-mode suggestion is not rewritten automatically.

#### Scenario: Turning continuous mode off stops the refresh
- **WHEN** continuous mode is turned off and the user edits the composer
- **THEN** no automatic completion request is sent.

### Requirement: Subagent sessions are left alone
The system SHALL NOT complete, refresh, panel or autocorrect a prompt in a
session that a subagent spawned.

#### Scenario: A subagent session gets no assistance
- **WHEN** the routed session's root is not the session itself
- **THEN** no completion panel opens and no autocorrection is applied.
