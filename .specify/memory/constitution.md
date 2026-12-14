# BetterPrompt Constitution

## Core Principles

### I. The specification is the agreement
User-visible behavior is written down before it is defended by tests. The
OpenSpec capability specs and the Spec Kit feature spec describe the same
behavior and use the same scenario names; a scenario that is not mapped to a
test or a reasoned skip is an open gap.

### II. Test against the real product
The strongest evidence is a real OpenCode desktop app running this
repository's plugin. End-to-end tests use Playwright over CDP through the
existing harness and do not mock the app, the plugin, aspell, sqlite or the RPC
layer. Unit, property and happy-dom tests stay for logic that the desktop app
cannot observe.

### III. No silent skips
A scenario that cannot run end to end must say why, and must point at the test
that covers it instead. Skips are documented in `test/electron/spec-map.md`.

### IV. Small, composable modules
The GUI, server, RPC contract, autocorrect core, cache, feedback, optimizer and
hotkey table stay separate. One capability spec per module keeps changes local.

### V. Leave the tree clean
Format with treefmt, keep the linters enabled, use Conventional Commits, and do
work in a lane worktree instead of the main checkout.

## Governance

Changes to this constitution come with the change that needs them and are
reviewed together with it. The repository's `AGENTS.md` ground rules apply in
addition to these principles.
