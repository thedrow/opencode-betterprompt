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

/** The panel state the contextual legend is filtered for. */
export type LegendState = {
  /** A prompt completion is waiting for Enter (confirm) or Esc (cancel). */
  confirm?: boolean;
  /** The Accept/Discard box is open for a suggestion. */
  accept?: boolean;
  /** How many suggestions are marked for multi-select. */
  selected?: number;
  /** How many suggestions are on screen. */
  suggestions?: number;
  /** A suggestion is active, so the preview shows it and can be edited. */
  active?: boolean;
  /** The preview editor is open. */
  editor?: boolean;
  /** A combined or added prompt is ready to send, restore or undo. */
  ready?: boolean;
  /** A request is running. */
  loading?: boolean;
  /** The last request failed. */
  error?: boolean;
  /**
   * The "?" toggle: pin the whole list as relevant instead of ordering it
   * contextually.
   */
  showAll?: boolean;
};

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
    settings:
      "accept the selected suggestion, combine the multi-selection, add the edited preview to the prompt box, or move a ready prompt to the composer",
    group: "navigate",
  },
  {
    keys: ["Shift+Enter"],
    legend: "newline",
    settings: "insert a newline in the prompt box or the preview editor",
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
    keys: ["Click preview"],
    legend: "edit",
    settings:
      "open the previewed suggestion in an editor before adding it to the prompt box",
    group: "navigate",
  },
  {
    keys: ["Esc"],
    binds: ["escape"],
    legend: "close",
    settings:
      "dismiss, clear the multi-selection, discard the preview edit, or restore the prompt box",
    group: "navigate",
  },
  {
    keys: ["Ctrl+Z"],
    legend: "undo",
    settings:
      "undo the last prompt box change: an edit, a combined prompt or text added from the preview editor",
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
    settings:
      "more / fewer suggestions while confirming a prompt, or more / fewer marked suggestions in a multi-selection",
    group: "toggle",
  },
];

/**
 * Pick the HOTKEYS with these legend labels, in display order.
 *
 * The legend label is the identity: the panel already shows it, so the
 * helper never repeats a key list that HOTKEYS owns.
 */
function hotkeysWithLabels(...labels: string[]): readonly HotkeyDoc[] {
  return HOTKEYS.filter((hotkey) => labels.includes(hotkey.legend));
}

/**
 * The hotkeys that do something in one panel state, most important first.
 *
 * Each state prioritizes its own keys: the preview editor its add, newline
 * and discard keys, a confirm its Enter/Esc and + / - count, a multi-selection
 * its combine and mark chords (plus clear and + / - once two are marked), a
 * ready prompt its send, restore and undo keys, open suggestions their
 * navigation keys, a bare spinner retry and close, and an idle panel the
 * completion chords. `showAll` is the "?" toggle and always wins.
 */
export function legendHotkeys(state: LegendState = {}): readonly HotkeyDoc[] {
  if (state.showAll) return HOTKEYS;
  if (state.editor) return hotkeysWithLabels("accept", "newline", "close");
  if (state.accept) return hotkeysWithLabels("accept", "close");
  if (state.confirm) return hotkeysWithLabels("accept", "close", "count");
  if ((state.selected ?? 0) > 1)
    return hotkeysWithLabels("accept", "multi-select", "close", "count");
  if ((state.selected ?? 0) > 0)
    return hotkeysWithLabels("accept", "multi-select");
  if (state.ready) return hotkeysWithLabels("accept", "close", "undo");
  if ((state.suggestions ?? 0) > 0)
    return hotkeysWithLabels(
      "next",
      "select",
      "page",
      "accept",
      "multi-select",
      ...(state.active ? ["edit"] : []),
      "close",
      "retry",
    );
  if (state.loading || state.error) return hotkeysWithLabels("retry", "close");
  return HOTKEYS.filter((hotkey) => hotkey.group === "complete");
}

/** One hotkey in the legend, and whether it does something in this state. */
export type LegendItem = {
  hotkey: HotkeyDoc;
  /** True when the hotkey applies to the current panel state. */
  relevant: boolean;
};

/**
 * The whole legend, ordered for display.
 *
 * Every hotkey is always in the legend, so the panel never loses a key from
 * one state to the next: the ones that apply to the current state come first
 * (most important at the top-left of the grid) and the rest follow in HOTKEYS
 * order, marked `relevant: false` so the panel can mute them. The "?" toggle
 * makes everything relevant, which pins the full list in its own order.
 */
export function legendItems(state: LegendState = {}): readonly LegendItem[] {
  const relevant = legendHotkeys(state);
  return [
    ...relevant.map((hotkey) => ({ hotkey, relevant: true })),
    ...HOTKEYS.filter((hotkey) => !relevant.includes(hotkey)).map((hotkey) => ({
      hotkey,
      relevant: false,
    })),
  ];
}
