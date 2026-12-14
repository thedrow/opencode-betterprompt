# Research: BetterPrompt typing assist

## R1. How a deterministic suggestion batch reaches the real UI

- **Decision**: Seed the server's sqlite cache through the production
  `cachePut` RPC and open it with the real mode chord, as `session.ts` already
  does with `seedCache` / `openCached`.
- **Rationale**: The E2E HOME has no model credentials, and mocking the model
  would violate the no-mocks rule. The cache path is a real product path.
- **Alternatives considered**: A fake model server (mocks the transport);
  asserting only the loading state (covers nothing after the answer).

## R2. How to reach the settings page

- **Decision**: `Ctrl+K` opens the command palette, type `BetterPrompt settings`,
  press Enter. The settings page renders as a BetterPrompt tab.
- **Rationale**: Observed in a live exploration run; no hidden keybinding or
  filesystem assumption needed.
- **Alternatives considered**: A forced completion failure's Settings notice
  (slow and non-deterministic); clicking a sidebar gear that does not exist on
  the session screen.

## R3. How to identify scenarios across the two specification systems

- **Decision**: Use the same scenario name in the OpenSpec delta and in the
  Spec Kit acceptance list, and key `test/electron/spec-map.md` on it.
- **Rationale**: No IDs to maintain; a renamed scenario is visibly unmapped.
- **Alternatives considered**: Numeric IDs (brittle when specs reorder).

## R4. What to do when the desktop app cannot observe a behavior

- **Decision**: Write a `test.skip` with a one-sentence reason and name the
  unit/UI test that covers the logic instead.
- **Rationale**: Keeps the E2E suite honest and fast.
- **Alternatives considered**: Omitting the scenario (silent gap); mocking the
  missing capability (forbidden).

## R5. Where the specs live

- **Decision**: OpenSpec deltas under the change (archived into
  `openspec/specs/` when landed) and the Spec Kit feature under
  `specs/001-betterprompt-typing-assist/`.
- **Rationale**: Both tools keep their own conventions and file layout; one
  shared set of scenario names keeps them coherent.
- **Alternatives considered**: A single spec copied into both trees.

## R6. Test file split

- **Decision**: Two new E2E files: `specs.e2e.test.ts` (completion, effort,
  panel, autocorrect, legend) and `settings.e2e.test.ts` (settings page and
  cache controls).
- **Rationale**: Each file launches the app once; two files balance runtime
  against failure isolation.
- **Alternatives considered**: One file per surface (six launches, slow); one
  file total (a single failure blocks everything).
