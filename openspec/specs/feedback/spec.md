# Feedback Specification

## Purpose

Record what the user did with each suggestion so the optimizer can learn from it, without ever breaking a completion.

## Requirements
### Requirement: Suggestion outcomes are recorded for the optimizer
The system SHALL append one JSON line per accept, combine, skip and regenerate to the feedback log (`$XDG_STATE_HOME/betterprompt/feedback.jsonl` by default), containing the action, mode, effort, index, batch size, recommended flag, base text, suggestion and weight (a skip of the recommended suggestion weighs 3, every other event 1). Writing SHALL be best effort and SHALL never affect a completion.

#### Scenario: An accepted suggestion is recorded
- **WHEN** the user accepts a suggestion with feedback enabled
- **THEN** one `accept` event with the suggestion's mode, effort, index and text is appended.

#### Scenario: Feedback can be turned off
- **WHEN** the feedback switch is off
- **THEN** no event is written.

#### Scenario: A write failure is silent
- **WHEN** the feedback path is missing or read-only
- **THEN** the completion still succeeds and no error is shown.
