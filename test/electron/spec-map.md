# Spec to E2E map

Every scenario in `openspec/specs/` and
`specs/001-betterprompt-typing-assist/spec.md` appears below. `E2E` names the
Playwright test that drives the real desktop app; `SKIP` gives the reason and
the test that covers the logic instead. No E2E test mocks the app, the plugin,
the RPC layer, aspell or sqlite.

Run the suite with:

```sh
nix shell nixpkgs#xvfb -c npm run test:electron
```

The harness launches `/opt/OpenCode` (`OPENCODE_DESKTOP_HOME`), installs this
repository's plugin into an isolated HOME, starts the bundled server, and seeds
deterministic batches through the production `cachePut` RPC because that HOME
has no model credentials. Seeding first sends a probe request to read the
settings key; the probe fails for the same reason, and the panel stays open on
a failure, so `seedCache` waits for the probe to finish and closes its panel
before the seeded batch is opened. `openCached` returns once the panel has
stopped loading.

A manual request really focuses the prompt box in the desktop app, so every
spec presses its keys there. A fresh batch has no active suggestion and Enter
asks before it applies, so the accept specs press `Tab`, `Enter`, `Enter`.

## completion-modes

| Scenario | Coverage |
| --- | --- |
| Word completion accepts a suggestion | E2E `word completion accepts a suggestion` (`specs.e2e.test.ts`) |
| Paragraph completion previews the continuation | E2E `renders a paragraph suggestion as ghost text and accepts it` (`panel.e2e.test.ts`) |
| Prompt completion inserts a rewritten prompt | E2E `prompt completion inserts a rewritten prompt` (`specs.e2e.test.ts`) |
| A late answer never replaces the newest batch | SKIP: the real app has no way to delay a model answer without mocking the transport; `test/complete.test.ts` and the request-id checks in `test/ui/features.test.tsx` cover late results |
| Editing refreshes the suggestion in continuous mode | E2E `Alt+C enables continuous refresh and turning it off stops it` (`composer.e2e.test.ts`) |
| Turning continuous mode off stops the refresh | E2E same as above |
| A subagent session gets no assistance | SKIP: the harness opens user sessions only; `test/ui/features.test.tsx` covers the subagent guard |

## effort-levels

| Scenario | Coverage |
| --- | --- |
| The effort chords cycle and clamp | E2E `the effort chords cycle and clamp` (`specs.e2e.test.ts`) |
| The pill lists every level and applies the chosen one | E2E `the effort pill dropdown offers every level and applies the chosen one` (`composer.e2e.test.ts`) |
| Another chat keeps its own effort | E2E `another chat keeps its own effort` (`specs.e2e.test.ts`) |
| Continuous mode raises the default effort | SKIP: needs continuous mode with an untouched effort; `test/ui/features.test.tsx` covers the default |

## prompt-confirmation

| Scenario | Coverage |
| --- | --- |
| A paid level confirms the spend | E2E `a paid effort level asks to complete the whole prompt and sends its count` (`composer.e2e.test.ts`) |
| A free level offers paid models for one request | E2E `asks before a paid prompt completion and sends the chosen count` (`composer.e2e.test.ts`) |
| The confirmation comes before the cache | E2E `a repeated prompt completion asks again before serving the cache` (`specs.e2e.test.ts`) |
| The count is clamped and sent | E2E `the count is clamped and sent` (`specs.e2e.test.ts`) |
| Escape keeps the effort level | E2E `a repeated prompt completion asks again before serving the cache` asserts the pill; `Escape keeps the current chain but passes the chosen count` (`composer.e2e.test.ts`) covers the order |

## suggestions-panel

| Scenario | Coverage |
| --- | --- |
| Loading shows a spinner, elapsed time and an ETA | E2E `shows the loading state before a batch arrives` (`panel.e2e.test.ts`) |
| An empty batch keeps the panel open | E2E `keeps the panel open with a No results row for an empty batch` (`panel.e2e.test.ts`) |
| A failed request shows its error | SKIP: a deterministic failure needs credentials and backoff timing; `test/ui/features.test.tsx` covers the error panel |
| Cards stack as full-width rows | E2E `lists cached suggestions as full-width rows and marks the recommended one` (`panel.e2e.test.ts`) |
| No recommendation at low effort | SKIP: low effort skips the sqlite cache, so a batch cannot be seeded without a model call; `test/ui/panel.test.tsx` covers the rule |
| A long suggestion scrolls in the preview | E2E `a long suggestion scrolls inside the fixed panel` (`specs.e2e.test.ts`) |
| Paging clamps at both ends | E2E `pages through a long batch with the arrow keys and clamps at both ends` (`panel.e2e.test.ts`) |
| A combined prompt is restored or sent explicitly | E2E `marks suggestions for multi-select and accepts the combined text` covers Send; SKIP for Restore: `test/ui/features.test.tsx` (`panel design > multi-select`) covers Restore, Esc and Ctrl+Z |
| Enter adds the edit and Undo takes it back | SKIP: not driven in the desktop app yet; `test/ui/features.test.tsx` (`panel design > preview editor`) covers it |
| Esc discards the edit | SKIP: as above |
| A refresh leaves the editor focused | SKIP: as above (`panel design > focus`) |
| Marks are kept in order and combined | E2E `marks suggestions for multi-select and accepts the combined text` (`panel.e2e.test.ts`) |
| A click outside dismisses | E2E `a click outside dismisses the panel` (`specs.e2e.test.ts`) |

## suggestion-cache

| Scenario | Coverage |
| --- | --- |
| A retyped prompt is served from memory | E2E `serves a retyped prompt from the cache without another lookup` (`panel.e2e.test.ts`) |
| A sqlite hit is served through the ordinary path | E2E every cached-batch test, e.g. `keeps the panel open with a No results row for an empty batch`: `openCached` seeds through `cachePut` and the panel answers with `cacheGet` (`panel.e2e.test.ts`, `specs.e2e.test.ts`) |
| A changed order is a miss | SKIP: varying the model chain or paid order deterministically is not exposed to the E2E; `test/cache.test.ts` covers the key composition |
| A TTL expiry is a miss | SKIP: the test would have to wait out the TTL; `test/cache-store.test.ts` and `test/ui/cache.test.tsx` cover expiry |
| Clearing the cache drops the local batches | E2E `the cache row reports the local size and requests a clear` (`settings.e2e.test.ts`) |
| Clearing the cache empties the server store | SKIP: the bundled server rejects the empty-input `cacheStats` / `cacheClear` RPC (`Expected object`), so the row shows `Server: unavailable`; `test/cache-store.test.ts` covers clearing the store |

## feedback

| Scenario | Coverage |
| --- | --- |
| An accepted suggestion is recorded | SKIP: the desktop renderer has no `node:fs`, so the JSONL log is not observable; `test/ui/features.test.tsx` covers the recording |
| Feedback can be turned off | SKIP: same reason; `test/ui/features.test.tsx` covers the switch |
| A write failure is silent | SKIP: same reason; `test/ui/features.test.tsx` covers the best-effort write |

## autocorrect

| Scenario | Coverage |
| --- | --- |
| A typo is fixed on space | E2E `the desktop app loads BetterPrompt in the composer` (`electron.e2e.test.ts`) |
| A caret in the middle is left alone | SKIP: caret placement inside the real contenteditable is not stable in E2E; `test/ui/features.test.tsx` covers the end-of-prompt check |
| Alt+A toggles autocorrect | E2E `Alt+A turns autocorrect off and on, and Backspace restores the typed word` (`composer.e2e.test.ts`) |
| Backspace restores the typed word | E2E same as above |
| Ctrl+Z undoes a correction | SKIP: the host keymap consumes Ctrl+Z before the plugin's listener; `test/ui/features.test.tsx` covers the undo |
| A rejected word stays rejected | SKIP: no `node:fs` in the renderer; `test/opencode.test.ts` covers the durable file |
| A typo inside code or a link survives | E2E `autocorrect leaves code, links, emails and identifiers alone` (`specs.e2e.test.ts`) |
| Attachments skip autocorrect | SKIP: the harness has no attachment support; `test/ui/features.test.tsx` covers the attachment guard |

## hotkeys

| Scenario | Coverage |
| --- | --- |
| The open suggestion legend shows navigation | E2E `the legend is contextual and the question mark shows the full list` (`specs.e2e.test.ts`) |
| The confirm legend shows the count keys | E2E same as above |
| The question mark shows every hotkey | E2E same as above |
| The settings page lists every binding | E2E `the settings page lists every section, row and hotkey` (`settings.e2e.test.ts`) |

## settings

| Scenario | Coverage |
| --- | --- |
| The command opens the page | E2E `the settings page lists every section, row and hotkey` opens it from the command palette (`settings.e2e.test.ts`) |
| The suggestions input changes the next request | E2E `the settings inputs reach the next request` (`settings.e2e.test.ts`) |
| The prose switches reach the request | E2E same as above |
| Ollama is not running | E2E `the download row reflects the Ollama RPC` (`settings.e2e.test.ts`) |
| Nothing runs before the click | E2E `the settings page lists every section, row and hotkey` asserts no `personalize` RPC and a disabled Apply (`settings.e2e.test.ts`) |
