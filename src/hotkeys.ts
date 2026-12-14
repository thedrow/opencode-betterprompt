/**
 * The one list of BetterPrompt hotkeys.
 *
 * The in-panel legend, Settings -> Hotkeys and the README key table are all
 * checked against this list by the UI tests, so a hotkey cannot ship without a
 * visible UI element. When a hotkey is added, changed or removed, update its
 * entry here (and the matching `bind` in gui.tsx) in the same change.
 */
export type HotkeyGroup = "complete" | "navigate" | "toggle";

export type HotkeyDoc = {
  /** The keys as the UI writes them, e.g. "Ctrl+Space". */
  keys: readonly string[];
  /** Host command binds this entry documents, as `ctx.add(Command)` writes them. */
  binds?: readonly string[];
  /** One-word label for the in-panel legend. */
  legend: string;
  /** Longer description for Settings -> Hotkeys. */
  settings: string;
  /** Legend row the entry belongs to. */
  group: HotkeyGroup;
};

/** Legend rows, in display order. */
export const HOTKEY_GROUPS: readonly HotkeyGroup[] = [
  "complete",
  "navigate",
  "toggle",
];

export const HOTKEYS: readonly HotkeyDoc[] = [
  {
    keys: ["Ctrl+Space"],
    binds: ["ctrl+space"],
    legend: "word",
    settings: "complete word",
    group: "complete",
  },
  {
    keys: ["Ctrl+Shift+Space"],
    binds: ["ctrl+shift+space"],
    legend: "paragraph",
    settings: "complete paragraph",
    group: "complete",
  },
  {
    keys: ["Ctrl+Alt+Space"],
    binds: ["ctrl+alt+space"],
    legend: "prompt",
    settings: "complete prompt",
    group: "complete",
  },
  {
    keys: ["Tab", "Shift+Tab"],
    binds: ["tab", "shift+tab"],
    legend: "next",
    settings: "next / previous suggestion",
    group: "navigate",
  },
  {
    keys: ["↑", "↓"],
    legend: "select",
    settings: "select suggestion",
    group: "navigate",
  },
  {
    keys: ["←", "→"],
    legend: "page",
    settings: "page suggestions",
    group: "navigate",
  },
  {
    keys: ["Enter"],
    binds: ["enter"],
    legend: "accept",
    settings: "accept the selected suggestion, or combine the multi-selection",
    group: "navigate",
  },
  {
    keys: ["Ctrl+Shift+Enter", "Ctrl/Cmd+Click"],
    binds: ["ctrl+shift+enter"],
    legend: "multi-select",
    settings: "add or remove a suggestion from the multi-selection",
    group: "navigate",
  },
  {
    keys: ["Esc"],
    binds: ["escape"],
    legend: "close",
    settings: "dismiss",
    group: "navigate",
  },
  {
    keys: ["Ctrl+."],
    binds: ["ctrl+."],
    legend: "retry",
    settings: "regenerate",
    group: "toggle",
  },
  {
    keys: ["Alt+Shift+.", "Alt+Shift+,"],
    binds: ["alt+shift+."],
    legend: "effort",
    settings: "effort up / down",
    group: "toggle",
  },
  {
    keys: ["Alt+T"],
    binds: ["alt+t"],
    legend: "terse",
    settings: "terse mode",
    group: "toggle",
  },
  {
    keys: ["Alt+C"],
    binds: ["alt+c"],
    legend: "continuous",
    settings: "continuous mode",
    group: "toggle",
  },
  {
    keys: ["Alt+A"],
    binds: ["alt+a"],
    legend: "autocorrect",
    settings: "autocorrect on / off",
    group: "toggle",
  },
  {
    keys: ["Alt+P"],
    binds: ["alt+p"],
    legend: "paid combine",
    settings: "paid models for combining (never changes the effort level)",
    group: "toggle",
  },
  {
    keys: ["Backspace", "Ctrl+Z"],
    legend: "undo fix",
    settings: "undo the last autocorrection and leave that word alone",
    group: "toggle",
  },
  {
    keys: ["+", "-"],
    legend: "count",
    settings: "more / fewer suggestions while confirming a paid prompt",
    group: "toggle",
  },
];
