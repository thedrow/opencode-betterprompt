# opencode-betterprompt

Typing assistance for [OpenCode](https://opencode.ai) prompts:

- **Autocorrect on space or punctuation** - fixes typos and misspellings as you
  type.
- **Word completion** - completes the word you are typing, automatically while
  you pause or on a hotkey.
- **Paragraph completion** - offers several continuations of the current text.
- **Full-prompt completion** - rewrites and completes the whole prompt with
  several alternatives.
- **Hybrid refinement** - while suggestions are open, keep typing and the model
  refines its suggestions around your edits instead of starting over.
- **Personalization** - the settings page can tune the style guide from your own
  feedback, with a preview, apply and reset.

Suggestions open in a full-width panel above the composer, half the window
high (and never too short for three suggestion rows), and can be navigated
with the mouse or the keyboard. The panel holds a
prompt box, the completion controls, the suggestions one page at a time, the
shortcut legend, a preview you can click to edit, and a bar that says what
`Enter` and `Esc` do right now. It is dark-themed by design and does not follow
a light host theme.

## Install

```sh
opencode plugin add github:thedrow/opencode-betterprompt
```

Once the package is published to npm, `opencode plugin add opencode-betterprompt`
works too. You can also add it to `opencode.json` (or `opencode.jsonc`):

```jsonc
{
  "plugins": ["opencode-betterprompt"]
}
```

The interactive completion UI and autocorrect are GUI plugins for the OpenCode
desktop app. Autocorrect runs in the composer, where you see the fix and can
undo it; prompts are never rewritten on their way to a session, so subagent and
other machine-written prompts arrive exactly as sent.

## Keys

| Key                   | Action                                    |
| --------------------- | ----------------------------------------- |
| `Space`               | Autocorrect the last word                 |
| `,` `.` `;` `:` `!` `?` | Autocorrect the word before punctuation  |
| `Ctrl+Space`          | Word completion                           |
| `Ctrl+Shift+Space`    | Paragraph completion                      |
| `Ctrl+Alt+Space`      | Full prompt completion (paid models first) |
| `Tab` / `Shift+Tab`   | Next / previous suggestion                |
| `↑` / `↓`             | Select previous / next suggestion         |
| `←` / `→`             | Page backward / forward                   |
| `Enter`               | Accept the selected suggestion, combine the multi-selection, add the edited preview to the prompt box, or move a ready prompt to the composer |
| `Shift+Enter`         | Insert a newline in the prompt box or the preview editor |
| `Ctrl+Shift+Enter` / `Ctrl/Cmd+Click` | Add / remove a suggestion from the multi-selection |
| `Click preview`       | Open the previewed suggestion in an editor before adding it to the prompt box |
| `Ctrl+Z`              | Undo the last prompt box change: an edit, a combined prompt or text added from the preview editor |
| `Ctrl+.`              | Regenerate suggestions                    |
| `Alt+P`               | Toggle paid models for combining          |
| `Alt+Shift+.` / `Alt+Shift+,` | Increase / decrease completion effort |
| `Alt+T`               | Toggle terse ("caveman") mode             |
| `Alt+C`               | Toggle continuous mode                   |
| `Alt+A`               | Toggle autocorrect                       |
| `Backspace` / `Ctrl+Z` right after a correction | Undo it and leave that word alone from now on |
| `+` / `-` while confirming a prompt | More / fewer suggestions |
| `+` / `-` with two or more suggestions marked | Mark the next suggestion / unmark the last one |
| `Esc`                 | Dismiss, clear the multi-selection, discard the preview edit, or restore the prompt box |

A completion you ask for puts the keyboard in the panel's prompt box. The
arrow keys still select and page the suggestions from there until you type,
click or select in the box; after that they move its caret, and `Tab` /
`Shift+Tab` keep stepping through the suggestions. `+` / `-` answer a prompt
confirmation or a multi-selection from the box too. Closing the panel gives the
keyboard back to the composer.

A row shows up to two lines of a suggestion. The whole text is in the preview
once the suggestion is selected (`Tab`, `↑` / `↓` or hover): the preview scrolls,
and clicking it opens the full text in a large editable box.

The completion keys are ordinary OpenCode commands, so you can rebind them in
**Settings > Shortcuts** under the `prompt` section. Space and punctuation
correction are built into the plugin and are always active in the composer.

The panel's legend always lists every key, in a fixed-height strip you can
scroll: the keys that apply to what the panel is doing come first (completion
chords when idle, navigation while suggestions are open, `Enter`/`Esc` while
confirming, and so on) and the rest follow, grayed out. The `?` button next to
the legend pins the full list as relevant and toggles back to the contextual
ordering.

Nothing is ever sent for you. Combining a multi-selection, or adding an edited
preview, puts the text in the panel's prompt box, one `Ctrl+Z` away from the
text it replaced. **Send to composer** (or `Enter`) then replaces the composer
text and closes the panel; pressing `Enter` in the composer sends it, as
always.

## Configure

```jsonc
{
  "plugins": [
    {
      "package": "opencode-betterprompt",
      "options": {
        "lang": "en_US",
        "allow": ["kubernetes", "my-project"],
        "mapOnly": false,
        "autocorrect": true,
        "autocorrectTouch": false,
        "terse": false,
        "autoWord": true,
        "autoWordDelay": 900,
        "refreshDelay": 700,
        "count": 2,
        "panelHeight": "50vh",
        "continuous": false,
        "continuousEffort": "medium",
        "quickModel": "provider/cheap-model",
        "smartModel": "provider/strong-model",
        "localModels": ["ollama/qwen2.5:0.5b"],
        "ollamaUrl": "http://127.0.0.1:11434",
        "fallbackModels": ["provider/backup-model"],
        "preferredTTL": 300000,
        "completionSkill": "- Prefer concrete, runnable wording.",
        "contextCompaction": false,
        "contextCompactionThreshold": 6000,
        "proselint": true,
        "vale": true,
        "valeConfig": "/home/you/.vale.ini",
        "valeStyle": "Microsoft",
        "harper": true,
        "feedback": true,
        "feedbackPath": "/home/you/.local/state/betterprompt/feedback.jsonl",
        "cacheTTL": 0,
        "effort": "medium",
        "combineEffort": "medium",
        "combinePaid": false,
        "effortLevels": [
          { "name": "low", "model": "quick", "count": 2 },
          { "name": "medium", "model": "quick", "count": 3 },
          { "name": "high", "model": "smart", "variant": "high", "count": 5, "paid": true }
        ]
      }
    }
  ]
}
```

- `lang` - aspell dictionary language (default `en_US`).
- `allow` - extra words to never change or complete over.
- `mapOnly` - set to `true` to skip aspell and only apply the built-in typo map.
  The settings page has a switch for it, and it also applies to the server's
  word corrections while the desktop window is open.
- `autocorrect` - set to `false` to turn autocorrection off (default `true`).
  `Alt+A` toggles it at runtime, and the panel header and composer pill show
  its state. Right after a correction, `Backspace` or `Ctrl+Z` restores what
  you typed and remembers the word: it is kept in
  `$XDG_STATE_HOME/betterprompt/rejected.txt` and never corrected again. See
  [Rejected words](#rejected-words).
- `autocorrectTouch` - set to `true` to autocorrect on phones and tablets.
  Off by default, because mobile keyboards already autocorrect and the plugin
  UI is not shown there. The settings page has a switch for it.
- `terse` - start in terse ("caveman") mode: completions keep only words that
  carry meaning. `Alt+T` toggles it at runtime, the settings page has a switch
  for it, and the pill above the composer shows when it is on. Completions
  also match the author's tone (formal, casual, terse or neutral), detected
  from the prompt text.
- `autoWord` - show a word completion while typing (default `true`). The
  settings page has a switch for it.
- `autoWordDelay` - milliseconds to wait before the automatic word hint
  (default `900`).
- `refreshDelay` - milliseconds to wait before refining open suggestions after
  you edit (default `700`).
- `count` - how many alternatives to request (default 2). Each effort level can
  set its own `count`.
- `panelHeight` - fixed height of the completion panel (default `50vh`, i.e.
  half the screen); the preview scrolls inside it. A number means percent of
  the viewport height; a string is any CSS length. The panel is never shorter
  than three suggestion rows need (440px, or 80% of a smaller window).
- `continuous` - keep the suggestion in step with the prompt as you type
  (default `false`). Text changes trigger a debounced refresh
  (`continuousDelay`), a new request interrupts the previous one, and
  full-prompt rewrites stay manual. `Alt+C` toggles it at runtime.
- `continuousDelay` - milliseconds to wait after typing in continuous mode
  before refreshing (default `1200`, minimum `200`), so a fast typist does not
  flood the model.
- `continuousEffort` - the effort level continuous mode starts at (default
  `medium`), unless you have changed the effort level yourself.
- `quickModel` - model for word and paragraph completion, as
  `provider/model`. Defaults to the first `localModels` entry, else `freeModel`.
- `smartModel` - model for full-prompt completion. Defaults to the first
  `localModels` entry, else `freeModel`.
- `freeModel` - the free model used when no local model is configured and
  `quickModel` / `smartModel` are unset (default `subq/subq-savant-1.4`). The
  desktop composer's selected model is never used as a completion default: it
  may be paid, and the `opencode-auto-fallback` plugin can change it
  mid-request. The one exception is opt-in: an effort level whose `model` is
  `composer` follows the composer's selection.
- `fallbackModels` - additional `provider/model` candidates tried in order when
  the first model is rate limited, out of quota or unavailable.
- `localModels` - `provider/model` entries for a local inference engine. They are
  tried before external models, so a running local model wins; when it is down
  the request falls through to the external ones.
- `ollamaUrl` - the Ollama daemon used by the "Download a small local model"
  button in the settings page (default `http://127.0.0.1:11434`).
- `preferredTTL` - how long a model that answered stays preferred, in
  milliseconds (default `300000`). After it expires, local and stronger models
  are tried again.
- `completionSkill` - extra style guidance appended to every completion
  prompt. `npm run optimize` tunes this text against a rubric and writes the
  best version to `evals/best_skill.md`. A personalized guide saved from the
  settings page (see [Personalization](#personalization)) is appended to it.
- `contextCompaction` - for long prompts, let the completion model decide
  which context to keep before answering (default `false`). When the text is
  longer than `contextCompactionThreshold`, one bounded selection call gets the
  text and a menu of context pieces (the paragraph around the caret, an earlier
  suggestion, code spans, surrounding prose, mode and count) and returns a
  compact JSON selection with a hard size budget. The normal completion prompt
  then uses that compacted context. A failed, timed-out or malformed selection
  falls back to the usual deterministic truncation, with at most one retry, so
  a completion is never blocked. The settings page has the switch and the
  threshold field. Compacted requests bypass the suggestion cache, because the
  selected context is not known before the call.
- `contextCompactionThreshold` - compact only above this many characters
  (default `6000`). Below it the prompt is built exactly as before.
- `proselint` - run a prose-lint pass over full-prompt completions when
  `proselint` is installed on the server (default `true`). Each suggestion with
  findings gets one bounded repair call, and the repair is kept only when it
  strictly reduces the findings. Set `false` to disable the pass; the settings
  page has a switch for it.
- `vale` - check full-prompt suggestions with Vale (default `true`). See
  [Prose style checks](#prose-style-checks).
- `valeConfig` - full path to a Vale config file, such as
  `/home/you/.vale.ini`. It is passed as `vale --config <path>` and wins over
  `valeStyle`.
- `valeStyle` - built-in Vale profile used when `valeConfig` is unset:
  `default` (Vale's own config discovery), `Microsoft`, `Google`, `proselint`
  or `write-good`. The profile's style package is downloaded with `vale sync`
  on first use.
- `harper` - check full-prompt completions with
  [Harper](https://writewithharper.com), a local grammar checker (default
  `true`). See [Grammar checks](#grammar-checks).
- `feedback` - record what you do with each suggestion (accept, combine, skip,
  regenerate) in `$XDG_STATE_HOME/betterprompt/feedback.jsonl` so
  `npm run optimize` can learn from it (default `true`). See
  [Feedback](#feedback).
- `feedbackPath` - where the feedback log is written (default
  `$XDG_STATE_HOME/betterprompt/feedback.jsonl`). The settings page has a field
  for it, next to the feedback switch.
- `cacheTTL` - how long a cached suggestion batch stays usable, in
  milliseconds (default `0`, never expires). It bounds the desktop window's
  in-memory LRU and the server's sqlite lookups. See
  [Suggestion cache](#suggestion-cache).
- `effort` - initial effort level, by name or index (default `medium`).
- `combineEffort` - effort level used for the one request that merges a
  multi-selection (default `medium`). It selects the model, variant and reasoning
  of the combine step only; the active effort level never changes.
- `combinePaid` - start with paid models allowed for combining (default
  `false`). `Alt+P` toggles it at runtime, and the settings page has a switch
  for it; it applies to the combine request alone and never changes the
  session's effort level.
- `effortLevels` - the levels cycled by `Alt+Shift+.` / `Alt+Shift+,`. Each level has a
  `name`, an optional `model` (`quick`, `smart`, `composer`, or
  `provider/model`), an optional model `variant`, an optional suggestion
  `count`, and an optional `paid` flag that tries external models before local
  ones. The defaults are low (2 suggestions), medium (3) and high (5, on the
  smart model, paid). `composer` is opt-in: that level follows the desktop
  composer's currently selected model (variant included), while every other
  level ignores it, so the composer model is never an implicit default or
  fallback. The active level, whether it is paid or local-first, and the
  resolved model of each level show in the pill above the composer, which
  opens this settings page; the pill title names the model that will actually
  answer.

Use a cheap model for `quickModel` and a strong one for `smartModel`. Some
deployments reject free models for direct generation (for example with
"Rejected unsafe upstream base URL"); in that case keep the composer model or
pick another provider.

## Behavior

- Uses `aspell` when it is installed on the server; otherwise falls back to a
  curated typo map. The desktop window applies the curated map immediately on
  space or punctuation and asks the server's dictionary to correct the text in
  the background.
- Dictionary suggestions are decided per word: a non-ASCII character elsewhere
  on the line no longer disables aspell for the whole line, while a word that is
  part of a non-ASCII word (the `calf` in `café`) is never partially rewritten.
- A word rejected with `Backspace` / `Ctrl+Z` is remembered on disk, and both
  the desktop window and the server leave it alone from then on. See
  [Rejected words](#rejected-words).
- Never touches fenced code blocks, inline code, URLs, file paths, identifiers
  (`foo_bar`, `index.ts`, `v2`) or `@mentions`.
- Leaves capitalized words (names, project names) alone unless they match a
  known typo or start a sentence.
- Autocorrect only replaces text when the caret is at the end of the prompt,
  because the composer API has no cursor-aware replace.
- Skips prompts that carry file, agent or skill attachments, because rewriting
  the text would invalidate the mention offsets.
- The desktop app has no inline ghost-text API for plugins, so completions are
  shown in the bar above the composer rather than inline; the selected one is
  previewed with the text that would be added in grey.
- Word completion shows an instant dictionary hint while the model batch runs:
  when `aspell` has an extension for the word being typed, it appears as the
  first card immediately, with the spinner still running, and the batch
  replaces it when it arrives. A word the dictionary already knows gets no
  hint, a hint that fails is silent, and a late hint never overwrites a cached
  or finished batch.
- Word and paragraph completions are tried in this order: a recently successful
  model (kept for `preferredTTL`), `localModels`, the effort model, the smart
  model, the quick model, and `fallbackModels`. The desktop composer's selected
  model is not part of the chain unless an effort level names the `composer`
  role, so the `opencode-auto-fallback` plugin cannot change BetterPrompt's
  model choice mid-request for any other level.
  Prompt completion is the paid mode for complex prompts, so it tries the
  external models first and keeps local models as the last resort. A model that
  fails (limit reached, rate limited, engine down, network error) hands its turn
  to the next one, and the bar shows which model answered.
- Completions carry the session's last message as conversation context: the
  most recent user or assistant text, skipping tool calls, system notices and
  the draft being edited. It is capped at 2k characters (the start and the end
  are kept) under a `CONVERSATION CONTEXT` section, so it informs the answer
  without crowding out the current text.
- Full-prompt suggestions are linted with `proselint` when it is installed:
  a suggestion with findings gets one bounded repair call, kept only if it has
  strictly fewer findings. Missing proselint, a timeout or a failed repair
  leaves the suggestion untouched. Disable with `proselint: false`.
- Full-prompt suggestions are also grammar-checked with Harper (bundled as
  WebAssembly, no external tool): one bounded repair per flagged suggestion,
  kept only when it has strictly fewer findings. See
  [Grammar checks](#grammar-checks).
- A failed completion notifies once, then enters exponential backoff (2s, 4s,
  8s, up to 60s) so automatic hints stop retrying and stop notifying. A success
  clears the failure state and the plugin recovers on its own; while backing off
  the notice links to the plugin's model settings.
- The BetterPrompt settings page (**Settings > Extensions**) shows the configured
  models and suggests pulling a tiny local model with
  `ollama pull qwen2.5:0.5b` - completions do not need much juice.
- `Alt+Shift+.` / `Alt+Shift+,` change the effort level, which selects the model, optional
  variant, and number of suggestions. The current level is shown in the bar, and
  the bar's fixed-height legend lists every hotkey, most relevant first, above
  the suggestions; the `?` button in its header pins the full list.
- Multi-select: `Ctrl+Click` (or `Cmd+Click`) and `Ctrl+Shift+Enter` mark
  suggestions, in the order marked. With two or more marked, `Enter` sends one
  combine request at the `combineEffort` level (default `medium` reasoning) and
  inserts its answer; when that request fails or no model is available, the
  distinct added parts of the marked suggestions are merged locally instead.
  `Alt+P` lets only that combine request use paid models first, without touching
  the session's effort level. `Esc` or a new request clears the selection.
- Starting a completion while another one is still running interrupts the old
  one: the request is aborted when the transport supports it, and a late result
  is ignored by request id either way, so only the latest answer is shown.
- Full-prompt completion asks first, every time, with a suggestion-count
  control (`+`/`-` or the buttons, 1..6, starting at the effort level's count).
  At an effort level marked `paid` it shows "Complete the entire prompt? Enter
  to confirm · Esc to cancel". At a free level it shows "Use paid models for
  this prompt? Enter to confirm · Esc to keep current": `Enter` puts paid
  models first for this one request, `Esc` keeps the current order, and both
  run with the chosen count. Neither choice changes the session effort. The
  question comes before the suggestion
  cache, so repeating a completion asks again instead of replaying the last
  answer. The cache key includes the effective ordered model chain and whether
  paid models go first, so a batch generated paid-first is never served to a
  local-first request (or the reverse), while repeating the same choice still
  hits the cache. Word and paragraph completions and automatic refreshes never
  ask.
- Continuous mode (`continuous`, toggled with `Alt+C`) keeps the suggestion in
  step with the prompt: text changes schedule a debounced (`refreshDelay`)
  completion, the newest request interrupts the previous one, and the panel
  stays quiet after you dismiss it. It starts at the `continuousEffort` level
  (default `medium`) unless you have changed the effort yourself, and it never
  rewrites the whole prompt automatically.

## Prose style checks

Full-prompt completions can be checked with [Vale](https://vale.sh), the prose
linter. The pass runs when `vale` is on (the default) and a profile is
configured: either `valeConfig`, a full path to a `.vale.ini` passed as
`vale --config <path>`, or `valeStyle`, one of the built-in profiles (`default`
for Vale's own discovery, `Microsoft`, `Google`, `proselint`, `write-good`). With
neither set, a `.vale.ini` found by Vale's default discovery is used, and when
there is none the pass quietly does nothing.

- Findings trigger one bounded repair call to the same model, listing them. The
  repaired prompt is accepted only when it has strictly fewer findings;
  otherwise the original suggestion is kept.
- A Vale failure - a missing binary, an invalid config path, a timeout or
  unparsable output - is shown in the notice bar and fed back to the model
  once: it is told the previous answer was wrong and asked to rewrite the prompt
  so it passes the check. If the retry still fails, the original suggestion is
  kept and the final error stays visible.
- A completion never fails because of Vale; the worst case is the original
  suggestion plus a notice.

The settings page (**Settings > Extensions > BetterPrompt**) has the same
controls - a switch, a config path field and a built-in profile selector - for
the current window. Set `vale`, `valeConfig` and `valeStyle` in `opencode.json`
to persist them.

## Grammar checks

Full-prompt completions are also checked with
[Harper](https://writewithharper.com), a fast local English grammar checker.
Its Rust core is compiled to WebAssembly and shipped as the `harper.js` npm
dependency, so there is no external binary to install and no network access is
needed. The wasm module (about 20 MB) is loaded lazily on the first checked
completion and reused for the rest of the process.

- Findings trigger one bounded repair call to the same model, listing them and
  telling it the previous answer was wrong. The repaired prompt is accepted
  only when it has strictly fewer findings; otherwise the original suggestion
  is kept and a notice says the repair did not help.
- Harper never fails a completion: a missing package, an unloadable wasm
  module, a timeout or a crashed lint simply produces no findings.
- Disable with `harper: false` in `opencode.json`, or with the Harper switch in
  the settings page (**Settings > Extensions > BetterPrompt > Prose**).

## License

MIT

## Timing

While a completion runs, the suggestion bar shows a spinner, the elapsed time,
and an ETA estimated from earlier requests in the same mode. The estimate is
computed locally from measured durations; it does not spend an extra model call.

## Feedback

Every accept, combine, skip and regenerate of a suggestion is appended as one
JSON object per line to
`$XDG_STATE_HOME/betterprompt/feedback.jsonl`
(`~/.local/state/betterprompt/feedback.jsonl` when `XDG_STATE_HOME` is unset).
Set `feedback: false` to disable it. Writing is best effort: a missing or
read-only directory never affects a completion and never shows an error.

Each line is one event:

```json
{"at":1765990000000,"action":"skip","mode":"paragraph","effort":"medium","index":0,"count":3,"recommended":true,"text":"We fixed the login bug by","suggestion":"We fixed the login bug by retrying the request.","weight":3}
```

- `action` - `accept`, `combine` (a multi-selection merged into one text),
  `skip` or `regenerate`.
- `mode` / `effort` - the completion mode and effort level that produced the
  suggestion.
- `index` / `count` - the suggestion's position and the batch size.
- `recommended` - the suggestion was the first, recommended card (`index` 0).
- `text` - the composer text the suggestion was requested for.
- `suggestion` - the text the user accepted, skipped or regenerated.
- `weight` - preference strength: a skip of the recommended suggestion weighs
  3, every other event weighs 1.

The log keeps the newest 5000 events; older ones are dropped when it rotates.
`npm run optimize` reads the log by default and merges the derived cases with
the static rubric: an accepted suggestion becomes a positive case expecting
that text, a skipped one becomes a negative case, and a recommended skip is
duplicated by its weight. Pass `--feedback <path>` to read another file, or
`--feedback ""` to ignore feedback.

The settings page (**Settings > Extensions > BetterPrompt > Feedback and
cache**) has a switch that stops recording at runtime and a field for the log
path. Set `feedback` and `feedbackPath` in `opencode.json` to persist them.

## Personalization

The settings page (**Settings > Extensions > BetterPrompt > Personalization**)
can tune the completion style guide from your own feedback. **Personalize from
my feedback** runs the same SkillOpt-style loop as `npm run optimize` over the
feedback log - score cases, reflect on the failures, keep only edits that
improve a validation split - without the static eval rubric, because `evals/`
is not shipped with the plugin.

- It spends model calls, so nothing runs until you click. A preview uses at
  most the newest 12 feedback cases and one epoch, and calls the models of your
  current completion chain.
- The preview shows the case count, the before/after validation scores and a
  line-level diff of the proposed guide. **Apply** saves the proposal and
  **Reset** removes it again.
- With no feedback yet, the action shows a notice and makes no model call.
- The learned guide is kept in `$XDG_STATE_HOME/betterprompt/skill.md`
  (`~/.local/state/betterprompt/skill.md` when `XDG_STATE_HOME` is unset) and is
  appended to the completion skill for every completion. Delete the file, or
  press Reset, to return to the shipped guide.

The pending proposal lives in the server part's memory: Apply writes the
preview from the same window, and after a restart you preview again.

## Suggestion cache

Completed batches are cached twice: a small in-memory LRU in the desktop
window answers repeat prompts synchronously, and a disposable sqlite store on
the server (under the system temp directory, keyed by project) survives window
reloads. Both are keyed by the prompt and the generation settings, and a batch
is only ever served for the exact prompt and settings that produced it.

- `cacheTTL` (milliseconds, default `0` = never expires) bounds the age of a
  batch: an older entry is a miss in the in-memory LRU and in the server store.
- The settings page shows the local and server entry counts, has the TTL field
  and a **Clear cache** button that drops both copies.
- The conversation context is part of the key: the same prompt completed after
  a different last message is a different request.
- Requests whose context is compacted by the model bypass the cache: the
  selected context is only known after the call, so it cannot be part of the
  key. The compaction setting and threshold are part of the key when the option
  is on; with it off the key is unchanged.
- The store holds prompt text and suggestions only, never anything secret, and
  its file can be deleted at any time. Without `node:sqlite` the server store
  declines to open and the desktop window keeps its in-memory LRU.

## Rejected words

`Backspace` or `Ctrl+Z` right after a correction restores what you typed and
remembers the word in `$XDG_STATE_HOME/betterprompt/rejected.txt`
(`~/.local/state/betterprompt/rejected.txt` when `XDG_STATE_HOME` is unset). The
desktop window loads that file at startup and appends each rejection, and the
server reads it for every prompt and correction, so a word rejected in the
window is also left alone on send and after a restart.

The file is plain text, one lowercased word per line, and you can edit it:

```text
receive
the
```

Blank lines and `#` comments are ignored, duplicates are collapsed, and the
list keeps the newest 2000 words. Writing is best effort: a missing or
read-only state directory never breaks a correction.

## Development

`npm test` runs the unit tests plus a headless end-to-end test that starts a real
OpenCode server (`opencode serve`) with an isolated HOME, loads the local plugin,
and calls its RPC. It skips when `opencode` or `aspell` is not installed.

`npm run test:e2e` runs the optimizer end to end against the running OpenCode
server with a real model (live model calls, so it is opt-in via
`BETTERPROMPT_E2E=1`). `BETTERPROMPT_E2E_MODEL` overrides the model.

`npm run test:ui` renders the plugin's GUI in happy-dom with Vitest: the panel,
ghost text, suggestion cycling, and the effort pill are exercised through the
same host APIs the desktop app provides.

`npm run test:electron` drives the real OpenCode desktop app (Electron) under a
virtual display and checks the BetterPrompt composer pill, completion panel,
effort dropdown, paid confirmation, multi-select, autocorrect and continuous
mode through Playwright's CDP connection. It is opt-in and skips when the app is
not installed or no display is available. On Linux without a screen, run it
under Xvfb (for example `nix shell nixpkgs#xvfb -c npm run test:electron`). The
app is expected at `/opt/OpenCode`; set `OPENCODE_DESKTOP_HOME` to another
install. Because the stable build disables Chromium remote debugging, the test
launches a cached, byte-patched mirror of the install (only the debug gate is
flipped) under `$XDG_CACHE_HOME/betterprompt-electron-e2e` (`~/.cache` by
default, since the mirror is a copy of the whole app); `OPENCODE_ELECTRON_CACHE`
moves it and `XVFB_BIN` selects the Xvfb binary. Each run gets its own HOME
under `$TMPDIR`, or next to the mirror when `TMPDIR` is unset, and removes it
when it ends, also when the launch fails or the run is interrupted. The specs share
`test/electron/session.ts`; when the isolated HOME has no model credentials,
the panel specs seed suggestions through the production sqlite cache RPC, so
the real cache and rendering paths run without mocks.

`npm run optimize` tunes the completion style guide with a local
SkillOpt-style loop: it scores completions against the rubric in
`evals/completion-cases.json`, asks the model for one bounded guide edit, and
keeps the edit only when the validation split improves. Model calls go through
the local OpenCode server and default to the free `subq/subq-savant-1.4` model
at the `max` reasoning variant. Pass `--dry-run` to score without editing, or
`--epochs N --count N` to change the budget. `--feedback <path>` selects the
feedback log (default `$XDG_STATE_HOME/betterprompt/feedback.jsonl`); an empty
string ignores feedback. A failed model call is reported
once; the loop then keeps the best guide so far.

### Allow list

`src/allow.txt` lists words autocorrect must never change. It is read at
runtime and merged with the `allow` option, and it is grouped by source:
people and local projects, product names (such as Muse), single-token GitHub
project names, and common CLIs.

The GitHub group is a curated snapshot, refreshed by hand rather than
generated, because star counts move daily and the query needs an authenticated
`gh`:

```sh
gh api "search/repositories?q=stars:>50000&sort=stars&order=desc&per_page=100" \
  --paginate --jq '.items[] | [.stargazers_count, .name] | @tsv'
```

Fetched on 2026-12-14 from the top 300 results. Only single-token names are
kept (no spaces, punctuation or digits), generic English words are dropped, and
brand casing is preserved. Add new names to the matching group, keep each group
sorted and deduplicated, and do not add a word that is a common misspelling.

## Development environment

Scaffolded with Copier from `devenv-stdlib/devenv-stdlib-template`, so this
repository is a devenv-stdlib project: framework presets, tools, linters and
policies come from the `devenv-stdlib` input pinned in `devenv.yaml`, composed
in `devenv.nix` and `presets/`. `devenv.local.nix` enables JavaScript/TypeScript.

```bash
devenv shell
npm test
```

`aspell`, `proselint` and `vale` are provided by the shell for the
server-side dictionary and the full-prompt prose linting; Harper ships with the
plugin as the `harper.js` npm dependency, so it needs no extra tool. Copier
metadata lives in `.copier-answers.yml`; refresh the scaffold with
`copier update`.
