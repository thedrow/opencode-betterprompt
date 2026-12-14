---
name: hotkey-ui
description: Keeps every BetterPrompt hotkey visible. Use whenever a hotkey or key binding is added, changed or removed in this plugin, or when a key action has no UI element.
---

# Hotkey UI

A hotkey does not exist until the user can see it. Whenever you add, change or
remove a hotkey in this plugin, update the UI for it in the same change.

## Where hotkeys live

- `src/hotkeys.ts` - the single `HOTKEYS` list that drives the in-panel legend
  and Settings -> Hotkeys.
- `src/gui.tsx` - the `onKeyDown` document listener, the `ctx.add(Command)`
  binds, the panel buttons and the card interactions.
- `README.md` - the Keys table.

## Checklist

1. Add or update the `bind` in the `command(() => ({ ... }))` registration. If
   the key is served by the DOM listener, update the `onKeyDown` branch too.
2. Add or update the matching `HOTKEYS` entry (`keys`, `binds`, `legend`,
   `settings`, `group`).
3. Keep the legend compact: one-word `legend` labels, grouped rows.
4. Update the README Keys table so every key appears there as well.
5. Run the UI tests. `test/ui/panel.test.tsx` checks the legend against
   `HOTKEYS`, and `test/ui/features.test.tsx` checks that every registered bind
   is documented in the legend, Settings and README. A new hotkey fails these
   tests until it is documented.
6. Assert both effects in the tests: the visible one (badge, pill, chip, active
   card, page) and the behavioral one (the next request, inserted text or panel
   content changes) - not just that a mock was called.

## Rules

- Never document a hotkey that is not implemented.
- Never register a hotkey without documenting it.
- Remove the `HOTKEYS` entry and the README row when you remove a hotkey.
