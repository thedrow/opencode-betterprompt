# Settings Specification

## Purpose

Offer one settings page for models, effort, hotkeys, prose checks, feedback, cache and personalization.

## Requirements
### Requirement: The settings page is reachable and organized
The system SHALL register a BetterPrompt settings page (also reachable as the `BetterPrompt settings` command) with the sections Models, Effort, Hotkeys, Prose, Feedback and cache, and Personalization.

#### Scenario: The command opens the page
- **WHEN** the user runs the `BetterPrompt settings` command from the command palette
- **THEN** the BetterPrompt settings tab opens with every section present.

### Requirement: Effort and panel controls apply to the next request
The settings page SHALL show the configured models, the effort level order, the hotkey list, and inputs for suggestions per request, panel height, continuous mode, continuous delay, autocorrect, Vale, Harper, feedback and the feedback path.

#### Scenario: The suggestions input changes the next request
- **WHEN** the user sets Suggestions to 4 and starts a word completion
- **THEN** the request asks for 4 suggestions.

#### Scenario: The prose switches reach the request
- **WHEN** the user turns Harper off and starts a completion
- **THEN** the request carries `harper.enabled` false.

### Requirement: The cache row reports and clears both stores
The cache row SHALL show the local and server sizes (via `cacheStats`) and SHALL clear both copies with `Clear cache`.

#### Scenario: Clearing drops both counts
- **WHEN** the server store has rows and the user clicks `Clear cache`
- **THEN** the row shows `Local: 0 · Server: 0`.

### Requirement: The download row reports Ollama availability
The download row SHALL ask the server for Ollama's state and offer the tiny model download only when it is running; otherwise it SHALL explain how to pull the model.

#### Scenario: Ollama is not running
- **WHEN** the `ollama` RPC reports no daemon
- **THEN** the row says Ollama is not running and shows `ollama pull qwen2.5:0.5b`
- **AND** the download button is disabled.

### Requirement: Personalization only runs on demand
The personalization row SHALL spend no model call until its button is clicked, SHALL show the preview's case count and before/after scores, and SHALL offer Apply and Reset.

#### Scenario: Nothing runs before the click
- **WHEN** the settings page opens
- **THEN** no `personalize` RPC is sent
- **AND** Apply is disabled until a preview exists.
