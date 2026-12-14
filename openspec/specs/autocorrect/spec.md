# Autocorrect Specification

## Purpose

Fix typos as the user types without ever damaging code, links, identifiers or attached prompts, and let a fix be undone and suppressed.

## Requirements
### Requirement: Autocorrect fixes the last word when it ends
The system SHALL autocorrect the last word when the user types a space or punctuation, using the local typo map synchronously and the server's aspell dictionary in the background, and SHALL only replace text when the caret is at the end of the prompt.

#### Scenario: A typo is fixed on space
- **WHEN** the user types a misspelled word followed by a space
- **THEN** the word is replaced with the correction and the space is kept.

#### Scenario: A caret in the middle is left alone
- **WHEN** the caret is not at the end of the prompt
- **THEN** no correction is applied.

### Requirement: Autocorrect can be turned off
The system SHALL correct by default, SHALL turn off with `Alt+A` or `autocorrect: false`, and SHALL show the state in the pill and the panel header.

#### Scenario: Alt+A toggles autocorrect
- **WHEN** the user presses `Alt+A`
- **THEN** the pill says `autocorrect off` and the next word is not corrected
- **AND** pressing it again turns correction back on.

### Requirement: A correction can be undone and suppressed
Right after a correction, `Backspace` or `Ctrl+Z` SHALL restore exactly what was typed, SHALL remember the changed words for the session, and SHALL persist them to the rejected-words file so later sessions leave them alone.

#### Scenario: Backspace restores the typed word
- **WHEN** the user presses Backspace right after a correction
- **THEN** the composer shows the original text
- **AND** finishing the word again does not correct it.

#### Scenario: Ctrl+Z undoes a correction
- **WHEN** the user presses `Ctrl+Z` right after a correction
- **THEN** the original text is restored and the word is suppressed.

#### Scenario: A rejected word stays rejected
- **WHEN** the plugin restarts with a rejected word on disk
- **THEN** that word is not corrected again.

### Requirement: Code, links, paths, identifiers and emails are protected
The system SHALL NOT change fenced code, inline code, URLs, file paths, identifiers, `@mentions` or email addresses, and SHALL leave capitalized names alone unless they match a known typo or start a sentence.

#### Scenario: A typo inside code or a link survives
- **WHEN** the user types a misspelled word inside inline code, a URL or an email address and ends the word
- **THEN** the text is left exactly as typed.

#### Scenario: Attachments skip autocorrect
- **WHEN** the prompt carries a file, agent or skill attachment
- **THEN** the prompt is not rewritten.
