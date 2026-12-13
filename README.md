# opencode-writeassist

Typing assistance for [OpenCode](https://opencode.ai) prompts:

- **Autocorrect on space** - fixes typos and misspellings as you type.
- **Word completion** - completes the word you are typing, automatically while
  you pause or on a hotkey.
- **Paragraph completion** - offers several continuations of the current text.
- **Full-prompt completion** - rewrites and completes the whole prompt with
  several alternatives.
- **Hybrid refinement** - while suggestions are open, keep typing and the model
  refines its suggestions around your edits instead of starting over.

Suggestions open in a bar above the composer and can be navigated with the
mouse or the keyboard.

## Install

```sh
opencode plugin add github:thedrow/opencode-writeassist
```

Once the package is published to npm, `opencode plugin add opencode-writeassist`
works too. You can also add it to `opencode.json(c)`:

```jsonc
{
  "plugins": ["opencode-writeassist"]
}
```

The interactive completion UI is a GUI plugin for the OpenCode desktop app. The
autocorrect-on-send behavior is a server plugin and works everywhere.

## Keys

| Key                   | Action                                    |
| --------------------- | ----------------------------------------- |
| `Space`               | Autocorrect the last word                 |
| `Ctrl+Space`          | Word completion                           |
| `Ctrl+Shift+Space`    | Paragraph completion                      |
| `Ctrl+Alt+Space`      | Full prompt completion                    |
| `Tab` / `Shift+Tab`   | Next / previous suggestion                |
| `Enter`               | Accept the selected suggestion            |
| `Ctrl+.`              | Regenerate suggestions                    |
| `Esc`                 | Dismiss                                   |

The keys are ordinary OpenCode commands, so you can rebind them in
**Settings > Shortcuts** under the `prompt` section.

## Configure

```jsonc
{
  "plugins": [
    {
      "package": "opencode-writeassist",
      "options": {
        "lang": "en_US",
        "allow": ["kubernetes", "my-project"],
        "mapOnly": false,
        "autoWord": true,
        "autoWordDelay": 900,
        "refreshDelay": 700,
        "count": 3,
        "quickModel": "provider/cheap-model",
        "smartModel": "provider/strong-model"
      }
    }
  ]
}
```

- `lang` - aspell dictionary language (default `en_US`).
- `allow` - extra words to never change or complete over.
- `mapOnly` - set to `true` to skip aspell and only apply the built-in typo map.
- `autoWord` - show a word completion while typing (default `true`).
- `autoWordDelay` - milliseconds to wait before the automatic word hint
  (default `900`).
- `refreshDelay` - milliseconds to wait before refining open suggestions after
  you edit (default `700`).
- `count` - how many alternatives to request (default 3, or 2 for paragraphs).
- `quickModel` - model for word and paragraph completion, as
  `provider/model`. Defaults to the model selected in the composer.
- `smartModel` - model for full-prompt completion. Defaults to the model
  selected in the composer.

Use a cheap model for `quickModel` and a strong one for `smartModel`. Some
deployments reject free models for direct generation (for example with
"Rejected unsafe upstream base URL"); in that case keep the composer model or
pick another provider.

## Behavior

- Uses `aspell` when it is installed on the server; otherwise falls back to a
  curated typo map. The desktop window always uses the curated map for the
  space key and the server applies dictionary correction when the prompt is
  sent.
- Never touches fenced code blocks, inline code, URLs, file paths, identifiers
  (`foo_bar`, `index.ts`, `v2`) or `@mentions`.
- Leaves capitalized words (names, project names) alone unless they match a
  known typo or start a sentence.
- Space autocorrect only replaces text when the caret is at the end of the
  prompt, because the composer API has no cursor-aware replace.
- Skips prompts that carry file, agent or skill attachments, because rewriting
  the text would invalidate the mention offsets.
- The desktop app has no inline ghost-text API for plugins, so completions are
  shown in the bar above the composer rather than inline.

## License

MIT
