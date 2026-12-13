# opencode-autocorrect

An [OpenCode](https://opencode.ai) plugin that autocorrects misspelled words and
common typos in the prompts you send.

```
"teh recieve adn wierd"  ->  "the receive and weird"
```

## Install

```sh
opencode plugin add opencode-autocorrect
```

or add it to `opencode.json(c)`:

```jsonc
{
  "plugins": ["opencode-autocorrect"]
}
```

## Configure

```jsonc
{
  "plugins": [
    {
      "package": "opencode-autocorrect",
      "options": {
        "lang": "en_US",
        "allow": ["kubernetes", "my-project"],
        "mapOnly": false
      }
    }
  ]
}
```

- `lang` - aspell dictionary language (default `en_US`).
- `allow` - extra words to never change.
- `mapOnly` - set to `true` to skip aspell and only apply the built-in typo map.

## Behavior

- Uses `aspell` when it is installed; otherwise falls back to a curated typo map.
- Never touches fenced code blocks, inline code, URLs, file paths, identifiers
  (`foo_bar`, `index.ts`, `v2`) or `@mentions`.
- Leaves capitalized words (names, project names) alone unless they match a
  known typo.
- Skips prompts that carry file, agent or skill attachments, because rewriting
  the text would invalidate the mention offsets.
- Runs on the `prompt` admission hook, so it corrects text before it is sent.

## License

MIT
