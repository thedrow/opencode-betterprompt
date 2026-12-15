# Prompt Confirmation Specification

## Purpose

Ask before a prompt completion spends, and let the user choose the batch size without changing the session effort.

## Requirements
### Requirement: A prompt completion asks before it spends
Every manual prompt completion SHALL ask first, with a suggestion-count control
(1..6, starting at the effort level's count) and an Enter/Esc choice. At a paid
effort level the question SHALL be "Complete the entire prompt? Enter to
confirm · Esc to cancel". At a free level it SHALL be "Use paid models for this
prompt? Enter to confirm · Esc to keep current".

#### Scenario: A paid level confirms the spend
- **WHEN** the user starts a prompt completion at a paid effort level
- **THEN** the panel asks to complete the entire prompt
- **AND** Enter sends the request with the paid-first order and the chosen count.

#### Scenario: A free level offers paid models for one request
- **WHEN** the user starts a prompt completion at a free effort level
- **THEN** the panel asks whether to use paid models
- **AND** Enter sends the request paid-first while Esc keeps the current order
- **AND** both carry the chosen count.

#### Scenario: The confirmation comes before the cache
- **WHEN** the same prompt completion is started twice
- **THEN** the question is shown again instead of replaying the cached batch
- **AND** a cached batch is only served after the choice.

### Requirement: The suggestion count is adjustable
While confirming, the system SHALL let the user raise or lower the requested
count with `+` / `-` or the buttons, clamped to 1..6. The keys SHALL work while
the prompt box has focus, where the confirmation puts it, without typing into
the box. The buttons SHALL be named `Fewer` / `More suggestions for this
prompt`, apart from the per-request stepper in the control strip (`Fewer` /
`More suggestions per request`), which is on screen at the same time.

#### Scenario: The count is clamped and sent
- **WHEN** the user presses `+` past six or `-` past one
- **THEN** the count stays within 1..6
- **AND** the request that follows uses the displayed count.

### Requirement: Confirming never changes the session effort
The paid/free choice and the count SHALL apply to the one prompt request only;
the active effort level SHALL stay as it was.

#### Scenario: Escape keeps the effort level
- **WHEN** the user declines paid models with Esc
- **THEN** the pill still shows the same effort level
- **AND** the request runs with the current model order.
