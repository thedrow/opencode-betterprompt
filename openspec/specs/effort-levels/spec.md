# Effort Levels Specification

## Purpose

Choose the model, variant, suggestion count and paid ordering through a per-chat effort level.

## Requirements
### Requirement: Effort levels select the model, variant, count and paid order
The system SHALL cycle a configured list of effort levels with
`Alt+Shift+.` / `Alt+Shift+,` (also accepted as `Alt+.` / `Alt+,`), where each
level may name a model role or model, a variant, a suggestion count and a paid
flag. The defaults are low (2 suggestions), medium (3) and high (5, paid).

#### Scenario: The effort chords cycle and clamp
- **WHEN** the user presses the increase chord at the highest level
- **THEN** the level stays at the maximum and a notice says it is the maximum
- **AND** the decrease chord behaves the same at the lowest level.

#### Scenario: The pill lists every level and applies the chosen one
- **WHEN** the user opens the composer pill
- **THEN** one row per effort level is listed with its resolved model and its `active` / `paid` markers
- **AND** choosing a row makes it the active level.

### Requirement: Effort is remembered per chat
The system SHALL keep the selected effort level per routed chat, and a chat
that has never been touched SHALL start at the configured default.

#### Scenario: Another chat keeps its own effort
- **WHEN** the user raises the effort in one chat and opens a new chat
- **THEN** the new chat shows the default level
- **AND** returning to the first chat shows its raised level.

### Requirement: Continuous mode starts at continuousEffort unless the user chose otherwise
The system SHALL start continuous mode at the `continuousEffort` level (default
`medium`) only while the user has not changed the effort level themselves.

#### Scenario: Continuous mode raises the default effort
- **WHEN** continuous mode is turned on and the user has not touched the effort
- **THEN** the active level becomes `continuousEffort`.
