import {
  Command,
  ComposerPill,
  Plugin,
  SettingsPage,
  Slot,
  Style,
  type Command as CommandItem,
} from "@opencode/plugin/gui";
import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  untrack,
} from "solid-js";
import {
  autocorrectText,
  changedWords,
  inCode,
  keptCode,
  wordChanges,
  wordKey,
  type WordChange,
} from "./autocorrect";
import {
  combineSuggestions,
  completedWord,
  lastMessageContext,
} from "./complete";
import {
  DEFAULT_CONTEXT_COMPACTION_THRESHOLD,
  compactionThreshold,
} from "./compaction";
import {
  appendFeedbackEvent,
  createFeedbackEvent,
  defaultFeedbackPath,
  type FeedbackAction,
} from "./feedback";
import {
  LruCache,
  cacheKey,
  cacheSettingsKey,
  normalizePrompt,
  type CacheEntry,
} from "./cache";
import {
  addRejectedWord,
  defaultRejectedPath,
  readRejectedWords,
} from "./rejected";
import { HOTKEYS, legendItems } from "./hotkeys";
import { modelKey, parseModel, resolveModelRole, uniqueModels } from "./models";
import type { PullState } from "./ollama";
import {
  Complete,
  type CacheGetOutput,
  type CachePutInput,
  type CompletionInput,
  type CompletionMode,
  type CompletionModel,
  type CompletionOutput,
  type CorrectOutput,
  type PersonalizeInput,
  type PersonalizeOutput,
} from "./rpc-def";

type PanelState = {
  open: boolean;
  mode: CompletionMode;
  /** True when the panel opened by itself while typing rather than by hotkey. */
  auto: boolean;
  loading: boolean;
  error?: string;
  suggestions: string[];
  /** The active card, or undefined until the user picks one. */
  index?: number;
  /** Suggestion indices marked for multi-select, in the order they were marked. */
  selected: number[];
  /** The composer text the suggestions were requested for. */
  base: string;
  /**
   * The selected span of `base` the request was made for, when the request
   * came from a selection in the prompt box. Accepting replaces this range
   * instead of the composer text.
   */
  selection?: { start: number; end: number };
  /** The model that answered, after any fallback. */
  model?: CompletionModel;
  /** When the request started, for the elapsed-time display. */
  startedAt?: number;
  /** Estimated duration in ms, from earlier requests in this mode. */
  eta?: number;
  /** How long the last finished request took, in ms. */
  duration?: number;
  /** Answered from the suggestion cache: no model call, no spinner. */
  cached?: boolean;
  /** A prompt completion is waiting for Enter (confirm) or Esc (cancel). */
  confirm?: boolean;
  /** The confirm asks whether to use paid models for this prompt. */
  confirmPaid?: boolean;
  /** A suggestion is waiting for the Accept/Discard box, by batch index. */
  confirmAccept?: number;
  /** The last finished request took longer than usual for its mode. */
  slow?: boolean;
  /** The user stopped the request before it answered. */
  stopped?: boolean;
  /** The one request that merges the multi-selection is in flight. */
  combining?: boolean;
  /** Batch indices discarded in this panel: hidden and not offered again. */
  discarded: number[];
};

type EffortLevel = {
  name: string;
  /** "quick", "smart", "composer", or an explicit `provider/model`. */
  model?: string;
  variant?: string;
  count?: number;
  /** Spend on external models before trying local ones. */
  paid?: boolean;
};

/** The built-in Vale profiles offered in the settings page. */
const VALE_STYLE_OPTIONS: { value: string; label: string }[] = [
  { value: "default", label: "Default discovery" },
  { value: "Microsoft", label: "Microsoft" },
  { value: "Google", label: "Google" },
  { value: "proselint", label: "proselint" },
  { value: "write-good", label: "write-good" },
];

const DEFAULT_EFFORT: EffortLevel[] = [
  { name: "low", model: "quick", count: 2 },
  { name: "medium", model: "quick", count: 3 },
  { name: "high", model: "smart", count: 5, paid: true },
];

/**
 * The free model completions fall back to when no local model is configured
 * and `quickModel` / `smartModel` are unset. The desktop composer's selection
 * is used only when an effort level explicitly names the `composer` role: it
 * may be a paid model, and the auto-fallback plugin can change it mid-request.
 */
const DEFAULT_FREE_MODEL = "subq/subq-savant-1.4";

/**
 * Suggestions per page when the list cannot be measured (no layout). Three
 * rows is what the design's 50%-height panel holds.
 */
const PAGE_SIZE = 3;

/** A suggestion row's height and the gap between rows, in px. */
const ROW_HEIGHT = 40;
const ROW_GAP = 6;

/**
 * The shortest the panel gets, in px. The header, the composer row, the
 * utility row and the bar take 261px and the list's own padding and heading
 * 42px, so half of a 760px window (380px) leaves room for one row only. This
 * floor is what PAGE_SIZE rows need (132px) on top of those, plus the border.
 */
const PANEL_MIN_HEIGHT = 440;

/** How long the "Edit discarded" notice offers its Undo, in ms. */
const DISCARD_NOTICE_MS = 6000;

/** The suggestion indices still on screen: everything not discarded. */
function visibleIndices(state: PanelState): number[] {
  if (state.discarded.length === 0)
    return state.suggestions.map((_, index) => index);
  const discarded = new Set(state.discarded);
  return state.suggestions
    .map((_, index) => index)
    .filter((index) => !discarded.has(index));
}

/**
 * A string for a value that came from the host or an RPC, so a rejected
 * request or a malformed field never renders as "[object Object]".
 */
function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  if (value instanceof Error) return value.message;
  if (value && typeof value === "object") {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

/**
 * What a failed request says in the panel. The host rejects an RPC with a
 * plain object (`{ _tag, type, message }`), not an Error, so the text is read
 * from whatever was thrown and never left empty.
 */
export function errorText(error: unknown): string {
  if (error === undefined || error === null) return "Unknown error";
  const text = textOf(error).trim();
  return text && text !== "{}" && text !== "[]" ? text : "Unknown error";
}

/** The diff classes the stylesheet knows; anything else renders as unchanged. */
function diffKind(kind: unknown): "same" | "added" | "removed" {
  return kind === "added" || kind === "removed" ? kind : "same";
}

/** Accept a number (percent of the viewport) or a CSS length for the panel cap. */
function parsePanelHeight(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value) && value > 0)
    return `${Math.min(100, value)}vh`;
  if (typeof value === "string" && value.trim()) return value.trim();
  return "50vh";
}

function parseEffortLevels(value: unknown): EffortLevel[] {
  if (!Array.isArray(value) || value.length === 0) return DEFAULT_EFFORT;
  const levels: EffortLevel[] = [];
  for (const item of value) {
    if (typeof item === "string" && item.trim()) {
      levels.push({ name: item.trim() });
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const name =
      typeof record.name === "string" && record.name.trim()
        ? record.name.trim()
        : `level ${levels.length + 1}`;
    const model =
      typeof record.model === "string" && record.model
        ? record.model
        : undefined;
    const variant =
      typeof record.variant === "string" && record.variant
        ? record.variant
        : undefined;
    const count = Number(record.count);
    levels.push({
      name,
      model,
      variant,
      paid: record.paid === true,
      count:
        Number.isFinite(count) && count > 0
          ? Math.min(6, Math.trunc(count))
          : undefined,
    });
  }
  return levels.length > 0 ? levels : DEFAULT_EFFORT;
}

/**
 * Why the first suggestion is the recommended one, if the effort level earns
 * a recommendation. A local heuristic only: no model call.
 */
export function recommendationReason(
  effortName: string,
  suggestionCount: number,
  text: string,
): string | undefined {
  const name = effortName.trim().toLowerCase();
  if (name === "medium") {
    const base = "Recommended: balanced speed and quality";
    return suggestionCount > 1
      ? `${base} across ${suggestionCount} suggestions`
      : base;
  }
  if (name === "high") {
    return text.trim().length > 140
      ? "Recommended: strongest suggestions for this long, complex prompt"
      : "Recommended: strongest suggestions for complex prompts";
  }
  return undefined;
}

/**
 * The BetterPrompt mark: a filled pencil with a spark, on the accent chip that
 * `.betterprompt-logo` draws. Shared by the panel header and the settings page
 * so both show the same drawing.
 */
function LogoMark() {
  return (
    <span class="betterprompt-logo">
      <svg viewBox="0 0 24 24" role="img" aria-label="BetterPrompt">
        <title>BetterPrompt</title>
        <path d="M3.70 20.30 L8.40 18.50 L14.62 12.27 L11.73 9.38 L5.50 15.60 Z" />
        <path
          class="betterprompt-logo-ferrule"
          d="M10.81 16.09 L11.62 15.28 L8.72 12.38 L7.91 13.19 Z"
        />
        <path
          class="betterprompt-logo-spark"
          d="M18.60 0.80 L19.52 4.28 L23.00 5.20 L19.52 6.12 L18.60 9.60 L17.68 6.12 L14.20 5.20 L17.68 4.28 Z"
        />
      </svg>
    </span>
  );
}

/** The mark with the product name next to it, for the settings page. */
function Logo() {
  return (
    <>
      <LogoMark />
      <span class="betterprompt-name">BetterPrompt</span>
    </>
  );
}

/** A key as its keycaps: "Ctrl+Space" is two caps joined by a plus. */
function keyParts(key: string): string[] {
  return key === "+" ? [key] : key.split("+");
}

/** How many leading characters two texts share. */
function commonPrefixLength(left: string, right: string): number {
  const limit = Math.min(left.length, right.length);
  let at = 0;
  while (at < limit && left[at] === right[at]) at++;
  return at;
}

const INITIAL: PanelState = {
  open: false,
  mode: "word",
  auto: false,
  loading: false,
  suggestions: [],
  index: undefined,
  selected: [],
  base: "",
  discarded: [],
};

const CSS = `
/* Theme tokens from the BetterPrompt UI design (Figma "Theme / Tokens").
   The panel is dark by design: it does not follow the host theme, so it reads
   the same on a light host as on a dark one, and color-scheme keeps native
   controls and scrollbars dark with it. The notices share the tokens. */
.betterprompt-panel,
.betterprompt-notice {
  color-scheme: dark;
  --bp-surface-canvas: #171717;
  --bp-surface-panel: #1e1e1e;
  --bp-surface-elevated: #242424;
  --bp-surface-inset: #141414;
  --bp-border-subtle: #2e2e2e;
  --bp-border-strong: #3d3d3d;
  --bp-text-primary: #ededed;
  --bp-text-secondary: #a1a1a1;
  --bp-text-tertiary: #6f6f6f;
  --bp-text-ghost: #5a5a5a;
  --bp-accent: #6c7cff;
  --bp-accent-text: #b9c0ff;
  --bp-positive: #3fb950;
  --bp-negative: #f85149;
  --bp-warning: #d29922;
  --bp-selected: #2a2c40;
  /* Inter and JetBrains Mono when the host has them, else its system stack:
     no font is bundled. */
  --bp-font-sans: Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --bp-font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --bp-type-18: 18px;
  --bp-type-14: 14px;
  --bp-type-13: 13px;
  --bp-type-12: 12px;
  --bp-type-11: 11px;
  --bp-type-10: 10px;
  --bp-type-9: 9px;
  --bp-space-4: 4px;
  --bp-space-8: 8px;
  --bp-space-12: 12px;
  --bp-space-16: 16px;
  --bp-space-24: 24px;
  --bp-space-32: 32px;
  --bp-radius-4: 4px;
  --bp-radius-6: 6px;
  --bp-radius-8: 8px;
  --bp-radius-12: 12px;
  --bp-row-height: ${ROW_HEIGHT}px;
  --bp-row-gap: ${ROW_GAP}px;
}
.betterprompt-panel {
  box-sizing: border-box;
  width: 100%;
  margin: 0;
  display: flex;
  flex-direction: column;
  font-family: var(--bp-font-sans);
  font-size: var(--bp-type-12);
  line-height: 1.35;
  color: var(--bp-text-primary);
  background: var(--bp-surface-panel);
  border: 1px solid var(--bp-border-subtle);
  border-radius: var(--bp-radius-12);
  box-shadow: 0 6px 24px rgb(0 0 0 / 0.28);
  /* Fixed height: the panel never resizes between completions. */
  height: var(--betterprompt-panel-height, 50vh);
  /* Never too short for a page of three rows, in a small window or with a
     small configured height; capped so it cannot take the whole window. */
  min-height: min(${PANEL_MIN_HEIGHT}px, 80vh);
  overflow: hidden;
  /* Both sizes are explicit, so the panel can be a size container: a taller
     panel gives the prompt box a second line (see the container query). */
  container: betterprompt / size;
  /* Entrance: a short fade and lift. Only opacity and transform animate, so
     the fixed height never changes while the panel comes in. */
  animation: betterprompt-panel-in 150ms ease-out;
}
@keyframes betterprompt-panel-in {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) {
  .betterprompt-panel { animation: none; }
  .betterprompt-spinner,
  .betterprompt-skeleton-line { animation: none; }
  .betterprompt-panel *,
  .betterprompt-panel *::before,
  .betterprompt-panel *::after { transition: none !important; }
}
.betterprompt-panel button { font-family: inherit; }
.betterprompt-panel button:focus-visible,
.betterprompt-panel textarea:focus-visible,
.betterprompt-panel input:focus-visible {
  outline: 2px solid var(--bp-accent);
  outline-offset: 1px;
}
/* Section labels sit above their controls: small caps, tracked out. */
.betterprompt-label {
  flex: none;
  font-size: var(--bp-type-9);
  font-weight: 500;
  line-height: 11px;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  white-space: nowrap;
  color: var(--bp-text-tertiary);
}
.betterprompt-section-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
  min-width: 0;
}
.betterprompt-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: var(--bp-space-8) var(--bp-space-16);
  flex: none;
  border-bottom: 1px solid var(--bp-border-subtle);
  /* The header holds chips, the status and the actions. On a narrow window
     it must clip and shrink instead of wrapping and pushing the fixed-height
     panel apart. */
  flex-wrap: nowrap;
  min-width: 0;
  overflow: hidden;
}
.betterprompt-title {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
}
.betterprompt-name {
  flex: none;
  white-space: nowrap;
  font-size: var(--bp-type-13);
  font-weight: 600;
  line-height: 16px;
}
.betterprompt-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
  min-width: 0;
  overflow: hidden;
}
/* Every chip is a shrinkable, ellipsized single line: the name, logo and
   actions keep their size, the chips give way first. */
.betterprompt-meta > .betterprompt-badge,
.betterprompt-status > .betterprompt-muted,
.betterprompt-status > .betterprompt-status-line {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.betterprompt-logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  /* A solid chip with a filled mark, not a tinted outline: a hairline glyph
     at this size read as a smudge. Every color is a literal so the mark
     looks the same in the panel and on the settings page, which has no
     panel tokens. */
  width: 28px;
  height: 28px;
  border-radius: 8px;
  opacity: 1;
  color: #ffffff;
  background: #6c7cff;
  border: 1px solid rgb(255 255 255 / 0.22);
  box-sizing: border-box;
}
.betterprompt-logo svg {
  display: block;
  width: 20px;
  height: 20px;
  /* Paint from CSS rather than presentation attributes: any host rule on the
     svg element outranks an attribute and would flood or erase the drawing.
     The paths draw with fills, so a host rule setting svg fill cannot erase
     them and a host stroke rule has nothing to paint. */
  fill: currentColor;
  stroke: none;
}
.betterprompt-logo .betterprompt-logo-ferrule { fill: #c7d2fe; }
.betterprompt-logo .betterprompt-logo-spark { fill: #fcd34d; }
.betterprompt-badge {
  padding: 2px 6px;
  border-radius: var(--bp-radius-4);
  font-weight: 500;
  font-size: var(--bp-type-9);
  line-height: normal;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: var(--bp-text-secondary);
  background: var(--bp-surface-elevated);
  border: 1px solid var(--bp-border-subtle);
}
/* State chips are pills: a tinted fill, a border and a label in the state
   color, so the state reads from the text and not from the color alone. */
.betterprompt-autocorrect,
.betterprompt-badge-paid,
.betterprompt-badge-instant,
.betterprompt-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border-radius: 999px;
  padding: 2px 7px;
}
.betterprompt-autocorrect {
  color: var(--bp-positive);
  background: color-mix(in srgb, var(--bp-positive) 14%, transparent);
  border-color: color-mix(in srgb, var(--bp-positive) 45%, transparent);
}
.betterprompt-dot {
  flex: none;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}
.betterprompt-autocorrect-off,
.betterprompt-autocorrect-fixed {
  color: var(--bp-negative);
  background: color-mix(in srgb, var(--bp-negative) 14%, transparent);
  border-color: color-mix(in srgb, var(--bp-negative) 45%, transparent);
}
.betterprompt-badge-paid {
  font-weight: 600;
  color: var(--bp-warning);
  background: color-mix(in srgb, var(--bp-warning) 14%, transparent);
  border-color: color-mix(in srgb, var(--bp-warning) 45%, transparent);
}
.betterprompt-badge-instant {
  font-weight: 600;
  color: var(--bp-positive);
  background: color-mix(in srgb, var(--bp-positive) 14%, transparent);
  border-color: color-mix(in srgb, var(--bp-positive) 45%, transparent);
}
.betterprompt-chip {
  flex: none;
  font-size: 8px;
  font-weight: 600;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: var(--bp-accent-text);
  background: color-mix(in srgb, var(--bp-accent) 22%, transparent);
  border: 1px solid color-mix(in srgb, var(--bp-accent) 55%, transparent);
}
.betterprompt-muted { opacity: 0.62; }
.betterprompt-panel .betterprompt-muted {
  opacity: 1;
  color: var(--bp-text-secondary);
}
.betterprompt-status {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-align: right;
  font-size: var(--bp-type-11);
}
.betterprompt-status-line {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.betterprompt-status-line[data-tone="positive"],
.betterprompt-status-line[data-tone="positive"] .betterprompt-muted { color: var(--bp-positive); }
.betterprompt-status-line[data-tone="warning"],
.betterprompt-status-line[data-tone="warning"] .betterprompt-muted { color: var(--bp-warning); }
.betterprompt-status-line[data-tone="negative"] { color: var(--bp-negative); }
.betterprompt-error {
  color: var(--bp-negative);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 48ch;
}
.betterprompt-panel .betterprompt-model {
  font-size: var(--bp-type-9);
  color: var(--bp-text-tertiary);
}
.betterprompt-actions {
  display: inline-flex;
  align-items: flex-start;
  flex: none;
  gap: 4px;
}
.betterprompt-icon-button {
  all: unset;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 24px;
  border-radius: 5px;
  color: var(--bp-text-secondary);
}
.betterprompt-icon-button:hover {
  color: var(--bp-text-primary);
  background: var(--bp-surface-elevated);
}
.betterprompt-icon-button svg {
  display: block;
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.3;
  stroke-linecap: round;
  stroke-linejoin: round;
}
/* Buttons: one restrained accent for the primary action. */
.betterprompt-btn {
  all: unset;
  box-sizing: border-box;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  padding: 7px 12px;
  border-radius: var(--bp-radius-6);
  border: 1px solid transparent;
  font-size: var(--bp-type-11);
  font-weight: 500;
  line-height: 13px;
  white-space: nowrap;
  color: var(--bp-text-primary);
}
.betterprompt-btn-primary { background: var(--bp-accent); }
.betterprompt-btn-primary:hover { background: color-mix(in srgb, var(--bp-accent) 86%, #ffffff); }
.betterprompt-btn-secondary {
  background: var(--bp-surface-elevated);
  border-color: var(--bp-border-strong);
}
.betterprompt-btn-secondary:hover { border-color: var(--bp-text-tertiary); }
.betterprompt-btn-ghost {
  padding: 7px 8px;
  color: var(--bp-text-secondary);
}
.betterprompt-btn-ghost:hover { color: var(--bp-text-primary); }
.betterprompt-btn-ghost.betterprompt-btn-emphasis { color: var(--bp-accent-text); }
.betterprompt-btn:disabled,
.betterprompt-btn[aria-disabled="true"] { opacity: 0.4; cursor: default; }
.betterprompt-composer {
  display: flex;
  align-items: stretch;
  flex: none;
  min-width: 0;
}
.betterprompt-prompt {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1 1 0;
  min-width: 0;
  padding: 10px var(--bp-space-16);
}
.betterprompt-prompt-note {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--bp-type-9);
  color: var(--bp-text-tertiary);
}
.betterprompt-prompt-note[data-state="ready"] { color: var(--bp-accent-text); }
.betterprompt-prompt-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: var(--bp-space-8);
  background: var(--bp-surface-inset);
  border: 1px solid var(--bp-border-strong);
  border-radius: var(--bp-radius-8);
}
.betterprompt-prompt-box:focus-within { border-color: var(--bp-accent); }
/* The prompt box and its ghost share one field: the mirror sits exactly over
   the textarea's text so the grey suggestion lands right after the selection
   (or at the end) without ever being editable. */
.betterprompt-prompt-field {
  position: relative;
  display: flex;
  min-width: 0;
}
.betterprompt-prompt-input {
  flex: 1 1 auto;
  min-width: 0;
  box-sizing: border-box;
  /* One line at the design's panel height, so the list keeps three rows;
     longer text scrolls inside the box. */
  height: 17px;
  resize: none;
  margin: 0;
  padding: 0;
  font: inherit;
  font-size: var(--bp-type-12);
  line-height: 17px;
  color: var(--bp-text-primary);
  background: transparent;
  border: 0;
  outline: none;
  scrollbar-width: thin;
}
@container betterprompt (min-height: 520px) {
  .betterprompt-prompt-input { height: 34px; }
}
.betterprompt-panel .betterprompt-prompt-input:focus-visible { outline: none; }
.betterprompt-prompt-mirror {
  position: absolute;
  inset: 0;
  padding: 0;
  font: inherit;
  font-size: var(--bp-type-12);
  line-height: 17px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
  color: transparent;
}
/* Ghost text is grey and italic: the slant marks it as not yet typed. */
.betterprompt-prompt-ghost {
  color: var(--bp-text-ghost);
  font-style: italic;
}
/* Text the preview editor just added: an accent wash behind the real text
   (a textarea cannot color a span), named by the note above the box. */
.betterprompt-prompt-added {
  border-radius: 3px;
  background: color-mix(in srgb, var(--bp-accent) 30%, transparent);
  box-shadow: 0 1px 0 var(--bp-accent);
}
.betterprompt-prompt-actions {
  display: flex;
  align-items: center;
  gap: var(--bp-space-8);
  min-width: 0;
}
.betterprompt-prompt-hint,
.betterprompt-editor-hint {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--bp-type-9);
  color: var(--bp-text-tertiary);
}
.betterprompt-editor-hint { font-size: var(--bp-type-10); }
/* The controls strip follows Spectrum's visual language (labels above the
   controls, flat tracks, pill switches, 4px small-control radii, one accent).
   No Spectrum package runs here: @adobe/react-spectrum is React-only and
   @spectrum-web-components ships lit custom elements with their own theme;
   this borrows only the visual language. */
.betterprompt-controls {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 46%;
  padding: var(--bp-space-8) 14px;
  border-left: 1px solid var(--bp-border-subtle);
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
}
.betterprompt-fields {
  display: flex;
  align-items: flex-end;
  gap: 14px;
  flex: none;
}
.betterprompt-control {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  flex: none;
}
.betterprompt-slider-head {
  display: flex;
  align-items: center;
  width: 150px;
}
.betterprompt-control-value {
  font-size: var(--bp-type-10);
  font-weight: 500;
  text-transform: capitalize;
  color: var(--bp-text-primary);
}
.betterprompt-effort-auto {
  font-family: var(--bp-font-mono);
  font-size: 8px;
  color: var(--bp-text-tertiary);
}
.betterprompt-slider {
  appearance: none;
  -webkit-appearance: none;
  width: 150px;
  height: 12px;
  margin: 0;
  background: transparent;
  cursor: pointer;
}
.betterprompt-slider:disabled { opacity: 0.4; cursor: default; }
.betterprompt-slider::-webkit-slider-runnable-track {
  height: 3px;
  border-radius: 1.5px;
  background: linear-gradient(
    to right,
    var(--bp-accent) var(--betterprompt-fill, 0%),
    var(--bp-border-strong) var(--betterprompt-fill, 0%)
  );
}
.betterprompt-slider::-webkit-slider-thumb {
  appearance: none;
  -webkit-appearance: none;
  box-sizing: border-box;
  width: 10px;
  height: 10px;
  margin-top: -3.5px;
  border-radius: 50%;
  border: 2px solid var(--bp-accent);
  background: #ffffff;
}
.betterprompt-slider::-moz-range-track {
  height: 3px;
  border-radius: 1.5px;
  background: var(--bp-border-strong);
}
.betterprompt-slider::-moz-range-progress {
  height: 3px;
  border-radius: 1.5px;
  background: var(--bp-accent);
}
.betterprompt-slider::-moz-range-thumb {
  box-sizing: border-box;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 2px solid var(--bp-accent);
  background: #ffffff;
}
.betterprompt-select {
  appearance: none;
  -webkit-appearance: none;
  box-sizing: border-box;
  width: 118px;
  height: 28px;
  margin: 0;
  padding: 0 22px 0 8px;
  font: inherit;
  font-size: var(--bp-type-10);
  color: var(--bp-text-primary);
  border: 1px solid var(--bp-border-subtle);
  border-radius: 5px;
  /* The chevron is two gradients, so no image is bundled. */
  background:
    linear-gradient(45deg, transparent 50%, var(--bp-text-secondary) 50%) right 11px center / 4px 4px no-repeat,
    linear-gradient(-45deg, transparent 50%, var(--bp-text-secondary) 50%) right 7px center / 4px 4px no-repeat,
    var(--bp-surface-inset);
  cursor: pointer;
}
.betterprompt-select option {
  color: var(--bp-text-primary);
  background: var(--bp-surface-elevated);
}
/* A pill switch: the knob's side says on or off, the fill only repeats it. */
.betterprompt-switch {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  flex: none;
  width: 30px;
  height: 18px;
  margin: 0;
  border-radius: 999px;
  background: var(--bp-border-strong);
  cursor: pointer;
  transition: background 120ms ease-out;
}
.betterprompt-switch::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #ffffff;
  transition: transform 120ms ease-out;
}
.betterprompt-switch:checked { background: var(--bp-positive); }
.betterprompt-switch:checked::after { transform: translateX(12px); }
.betterprompt-stepper {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  width: 96px;
  height: 28px;
  padding: 0 4px;
  border-radius: 5px;
  background: var(--bp-surface-inset);
  border: 1px solid var(--bp-border-subtle);
}
.betterprompt-stepper output {
  min-width: 2ch;
  text-align: center;
  font-size: var(--bp-type-10);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.betterprompt-stepper-button {
  all: unset;
  cursor: pointer;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  border-radius: var(--bp-radius-4);
  font-size: var(--bp-type-12);
  line-height: 1;
  color: var(--bp-text-secondary);
}
.betterprompt-stepper-button:hover { background: var(--bp-surface-elevated); color: var(--bp-text-primary); }
.betterprompt-stepper-button:disabled { opacity: 0.35; cursor: default; }
.betterprompt-toggles {
  display: flex;
  align-items: center;
  gap: var(--bp-space-12);
  flex: none;
}
.betterprompt-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.betterprompt-toggle-label {
  font-size: var(--bp-type-9);
  white-space: nowrap;
  color: var(--bp-text-secondary);
}
/* The suggestion list is the dominant region: it takes every pixel the
   fixed-height panel has left and pages instead of scrolling. */
.betterprompt-suggestions {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1 1 0;
  min-height: 0;
  padding: var(--bp-space-8) var(--bp-space-16);
}
.betterprompt-suggestions-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
  min-width: 0;
  min-height: 20px;
}
.betterprompt-reason {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--bp-type-9);
  color: var(--bp-text-tertiary);
}
.betterprompt-selection-summary {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--bp-type-9);
  font-weight: 600;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: var(--bp-accent-text);
}
.betterprompt-suggestions-hint {
  flex: none;
  font-size: var(--bp-type-9);
  white-space: nowrap;
  color: var(--bp-text-tertiary);
}
.betterprompt-suggestions-hint[data-state] {
  font-weight: 500;
  letter-spacing: 0.8px;
  text-transform: uppercase;
}
.betterprompt-page-button {
  all: unset;
  box-sizing: border-box;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 20px;
  height: 20px;
  border-radius: var(--bp-radius-4);
  font-size: var(--bp-type-11);
  color: var(--bp-text-secondary);
  background: var(--bp-surface-elevated);
  border: 1px solid var(--bp-border-subtle);
}
.betterprompt-page-button:hover { border-color: var(--bp-border-strong); color: var(--bp-text-primary); }
.betterprompt-page-button:disabled {
  cursor: default;
  color: var(--bp-text-tertiary);
  background: transparent;
  border-color: transparent;
}
.betterprompt-page-indicator {
  flex: none;
  font-family: var(--bp-font-mono);
  font-size: var(--bp-type-9);
  white-space: nowrap;
  color: var(--bp-text-secondary);
}
.betterprompt-cards {
  display: flex;
  flex-direction: column;
  gap: var(--bp-row-gap);
  flex: 1 1 0;
  min-height: 0;
  /* Pages, not a scroller: the rows that do not fit are on the next page. */
  overflow: hidden;
}
.betterprompt-cards-dimmed {
  opacity: 0.3;
  pointer-events: none;
}
.betterprompt-card {
  all: unset;
  box-sizing: border-box;
  cursor: pointer;
  display: flex;
  gap: var(--bp-space-8);
  align-items: center;
  flex: none;
  height: var(--bp-row-height);
  padding: 7px 10px;
  border-radius: var(--bp-radius-6);
  border: 1px solid var(--bp-border-subtle);
  background: var(--bp-surface-panel);
}
.betterprompt-card:hover { border-color: var(--bp-border-strong); }
.betterprompt-card-active {
  border-color: var(--bp-accent);
  background: var(--bp-surface-elevated);
}
.betterprompt-card-active:hover { border-color: var(--bp-accent); }
.betterprompt-card-selected,
.betterprompt-card-selected:hover {
  border-color: var(--bp-accent);
  background: var(--bp-selected);
}
.betterprompt-index {
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  font-size: var(--bp-type-9);
  font-weight: 600;
  color: var(--bp-text-secondary);
  background: var(--bp-surface-inset);
}
.betterprompt-card-active .betterprompt-index,
.betterprompt-card-selected .betterprompt-index {
  color: var(--bp-text-primary);
  background: var(--bp-accent);
}
.betterprompt-recommended {
  flex: none;
  padding: 2px 6px;
  border-radius: 999px;
  font-size: var(--bp-type-9);
  font-weight: 600;
  line-height: normal;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  color: var(--bp-accent-text);
  background: color-mix(in srgb, var(--bp-accent) 22%, transparent);
  border: 1px solid color-mix(in srgb, var(--bp-accent) 55%, transparent);
}
.betterprompt-text {
  /* Up to two lines inside the fixed row height, so the rows keep the height
     the page size is counted from. The whole suggestion is in the row's
     tooltip, the preview and the preview editor. */
  flex: 1 1 0;
  min-width: 0;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  word-break: break-word;
  font-size: var(--bp-type-11);
  line-height: 13px;
}
.betterprompt-check {
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  font-size: var(--bp-type-9);
  font-weight: 600;
  color: var(--bp-text-primary);
  background: var(--bp-accent);
}
.betterprompt-row-hint {
  flex: none;
  font-size: var(--bp-type-9);
  white-space: nowrap;
  color: var(--bp-text-tertiary);
}
.betterprompt-card-selected .betterprompt-row-hint { color: var(--bp-accent-text); }
.betterprompt-skeleton {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex: none;
  height: var(--bp-row-height);
  padding: 8px 10px;
  border-radius: var(--bp-radius-6);
  border: 1px solid var(--bp-border-subtle);
  background: var(--bp-surface-panel);
}
.betterprompt-skeleton-line {
  height: 7px;
  width: 44%;
  border-radius: 3px;
  background: var(--bp-border-strong);
  animation: betterprompt-pulse 1.4s ease-in-out infinite;
}
.betterprompt-skeleton-line + .betterprompt-skeleton-line {
  height: 6px;
  width: 26%;
  background: var(--bp-border-subtle);
}
@keyframes betterprompt-pulse {
  50% { opacity: 0.45; }
}
.betterprompt-state {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex: 1 1 0;
  min-height: 0;
  padding: 14px;
  overflow: hidden;
  text-align: center;
  border-radius: var(--bp-radius-8);
  border: 1px solid var(--bp-border-subtle);
  background: var(--bp-surface-inset);
}
.betterprompt-state-error { border-color: var(--bp-negative); }
.betterprompt-state-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 999px;
  color: var(--bp-text-tertiary);
  background: var(--bp-surface-elevated);
}
.betterprompt-state-error .betterprompt-state-icon {
  color: var(--bp-negative);
  background: color-mix(in srgb, var(--bp-negative) 16%, transparent);
}
.betterprompt-state-icon svg {
  display: block;
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.betterprompt-state-icon svg .betterprompt-icon-fill { fill: currentColor; stroke: none; }
.betterprompt-state-title {
  font-size: var(--bp-type-12);
  font-weight: 600;
  color: var(--bp-text-primary);
}
.betterprompt-state-detail {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--bp-type-10);
  color: var(--bp-text-tertiary);
}
.betterprompt-state-actions {
  display: flex;
  gap: var(--bp-space-8);
  flex: none;
}
/* The preview editor: a large editable box over the dimmed list. */
.betterprompt-editor {
  position: absolute;
  inset: 4px 12px;
  z-index: 1;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: var(--bp-space-8);
  padding: 14px;
  border-radius: var(--bp-radius-8);
  border: 2px solid var(--bp-accent);
  background: var(--bp-surface-inset);
  box-shadow: 0 0 14px 2px rgb(107 125 255 / 0.28);
}
.betterprompt-editor-head {
  display: flex;
  align-items: center;
  gap: var(--bp-space-8);
  flex: none;
  min-width: 0;
}
.betterprompt-editor-title {
  flex: none;
  font-size: var(--bp-type-11);
  font-weight: 600;
}
.betterprompt-editor-source {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--bp-type-9);
  color: var(--bp-text-tertiary);
}
.betterprompt-editor-input {
  flex: 1 1 0;
  min-height: 0;
  box-sizing: border-box;
  resize: none;
  margin: 0;
  padding: 10px;
  font: inherit;
  font-size: var(--bp-type-13);
  line-height: 18px;
  color: var(--bp-text-primary);
  caret-color: var(--bp-accent-text);
  background: var(--bp-surface-panel);
  border: 1px solid var(--bp-border-subtle);
  border-radius: var(--bp-radius-6);
  outline: none;
  scrollbar-width: thin;
}
.betterprompt-editor-input:focus { border-color: var(--bp-accent); }
.betterprompt-editor-actions {
  display: flex;
  align-items: center;
  gap: var(--bp-space-8);
  flex: none;
  min-width: 0;
}
.betterprompt-toast {
  position: absolute;
  left: var(--bp-space-16);
  bottom: 6px;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: var(--bp-space-8);
  padding: 6px 10px;
  border-radius: 999px;
  font-size: var(--bp-type-10);
  color: var(--bp-text-secondary);
  background: var(--bp-surface-elevated);
  border: 1px solid var(--bp-border-subtle);
  box-shadow: 0 4px 12px rgb(0 0 0 / 0.3);
}
.betterprompt-link {
  all: unset;
  cursor: pointer;
  font-weight: 500;
  color: var(--bp-accent-text);
}
.betterprompt-link:hover { text-decoration: underline; }
.betterprompt-utility {
  display: flex;
  align-items: stretch;
  flex: none;
  min-width: 0;
}
.betterprompt-legend {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 0;
  min-width: 0;
  padding: var(--bp-space-8) var(--bp-space-16);
}
.betterprompt-hint {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  font-size: var(--bp-type-9);
  color: var(--bp-text-secondary);
  /* Fixed height in every panel state: one row of keys, the ones that apply
     now first. The legend never resizes between states; the rest of the
     list is a scroll away. */
  flex: none;
  box-sizing: border-box;
  height: 2.3em;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: thin;
}
.betterprompt-key {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 4px;
  white-space: nowrap;
  text-transform: capitalize;
}
/* A hotkey that does nothing in this state stays on screen, muted and after
   the relevant ones, so the legend never changes size or loses an entry. */
.betterprompt-key-muted { opacity: 0.45; }
.betterprompt-hint kbd {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font: inherit;
  text-transform: none;
}
.betterprompt-keycap,
.betterprompt-settings-list kbd {
  font-family: var(--bp-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10px;
  font-weight: 500;
  line-height: normal;
  padding: 2px 6px;
  border-radius: 4px;
  color: var(--bp-accent-text, AccentColor);
  border: 1px solid color-mix(in srgb, var(--bp-accent, AccentColor) 55%, transparent);
  background: color-mix(in srgb, var(--bp-accent, AccentColor) 22%, transparent);
}
.betterprompt-keyplus {
  font-size: 8px;
  color: var(--bp-text-tertiary);
}
.betterprompt-key-muted .betterprompt-keycap {
  color: var(--bp-text-secondary);
  border-color: var(--bp-border-strong);
  background: var(--bp-surface-elevated);
}
.betterprompt-legend-toggle {
  all: unset;
  cursor: pointer;
  display: inline-grid;
  place-items: center;
  width: 14px;
  height: 14px;
  border-radius: 999px;
  font-size: var(--bp-type-9);
  font-weight: 600;
  color: var(--bp-text-secondary);
  border: 1px solid var(--bp-border-strong);
}
.betterprompt-legend-toggle[aria-pressed="true"] {
  color: var(--bp-accent-text);
  border-color: var(--bp-accent);
}
.betterprompt-preview-section {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 0 1 36%;
  min-width: 0;
  padding: var(--bp-space-8) var(--bp-space-16);
  border-left: 1px solid var(--bp-border-subtle);
}
.betterprompt-preview {
  all: unset;
  box-sizing: border-box;
  cursor: text;
  display: block;
  /* The whole previewed suggestion, capped at two lines so the list keeps
     the room; the rest scrolls. */
  height: 24px;
  min-width: 0;
  overflow: auto;
  scrollbar-width: thin;
  border-radius: var(--bp-radius-4);
  white-space: pre-wrap;
  word-break: break-word;
  font-size: var(--bp-type-9);
  line-height: 12px;
  color: var(--bp-text-primary);
}
.betterprompt-preview:hover { box-shadow: 0 0 0 1px var(--bp-border-strong); }
/* Pressed: the preview was clicked and its text is open in the editor. */
.betterprompt-preview-pressed .betterprompt-preview {
  color: var(--bp-accent-text);
  box-shadow: 0 0 0 2px var(--bp-accent);
}
.betterprompt-preview-empty {
  font-size: var(--bp-type-9);
  line-height: 12px;
  color: var(--bp-text-tertiary);
}
/* The part a suggestion adds: accent and italic, so it does not rely on the
   color alone. */
.betterprompt-ghost {
  font-style: italic;
  color: var(--bp-accent-text);
}
/* The bar under everything: what Enter and Esc do right now, and the two
   buttons that do the same. It never takes focus. */
.betterprompt-bar {
  display: flex;
  align-items: center;
  gap: var(--bp-space-12);
  flex: none;
  min-width: 0;
  margin: 0;
  padding: var(--bp-space-8) var(--bp-space-16);
  background: var(--bp-surface-elevated);
  border-top: 1px solid var(--bp-border-subtle);
}
.betterprompt-bar-copy {
  display: flex;
  flex-direction: column;
  flex: 0 1 auto;
  min-width: 0;
}
.betterprompt-bar-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--bp-type-11);
  color: var(--bp-text-primary);
}
.betterprompt-bar-hint {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--bp-type-9);
  color: var(--bp-text-tertiary);
}
/* The paid question is the one bar in the accent color. */
.betterprompt-bar-paid {
  background: var(--bp-accent);
  border-top-color: var(--bp-accent);
}
.betterprompt-bar-paid .betterprompt-bar-hint { color: rgb(255 255 255 / 0.82); }
.betterprompt-bar-paid .betterprompt-btn-primary {
  background: var(--bp-surface-inset);
  border-color: var(--bp-surface-inset);
}
.betterprompt-bar-paid .betterprompt-stepper-button { color: var(--bp-text-primary); }
.betterprompt-confirm-count {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  font-size: var(--bp-type-11);
  color: var(--bp-text-primary);
}
.betterprompt-button:disabled { opacity: 0.35; cursor: default; }
.betterprompt-button:disabled:hover { background: none; }
.betterprompt-replaced { gap: 6px; }
.betterprompt-replaced-undo { font-weight: 650; }
.betterprompt-spinner {
  flex: none;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 2px solid color-mix(in srgb, currentColor 25%, transparent);
  border-top-color: currentColor;
  animation: betterprompt-spin 0.8s linear infinite;
}
@keyframes betterprompt-spin {
  to { transform: rotate(360deg); }
}
.betterprompt-grow { flex: 1 1 0; min-width: 0; }
.betterprompt-button {
  all: unset;
  cursor: pointer;
  padding: 2px 7px;
  border-radius: 5px;
  opacity: 0.75;
  font-size: 13px;
}
.betterprompt-button:hover { background: color-mix(in srgb, CanvasText 10%, transparent); opacity: 1; }
.betterprompt-fix {
  gap: 8px;
  flex-wrap: wrap;
  justify-content: center;
  max-width: 72ch;
}
.betterprompt-fix-label { opacity: 0.75; }
.betterprompt-fix-pair {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
/* The original word is the one that was wrong: red and struck through. */
.betterprompt-fix-from {
  color: #f85149;
  font-weight: 600;
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, #f85149 60%, transparent);
}
.betterprompt-fix-arrow { opacity: 0.7; }
.betterprompt-fix-to { font-weight: 600; }
/* Code next to a fix is kept as written: neutral, labeled, never red. */
.betterprompt-fix-kept {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  max-width: 40ch;
  color: var(--bp-text-secondary);
}
.betterprompt-fix-kept-label {
  flex: none;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  background: var(--bp-surface-inset);
}
.betterprompt-fix-kept-code {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: pre;
  font-size: 12px;
  opacity: 0.8;
}
.betterprompt-notice {
  width: fit-content;
  margin: 0 auto 8px;
  padding: 6px 12px;
  display: flex;
  align-items: center;
  gap: 10px;
  font-family: var(--bp-font-sans);
  font-size: var(--bp-type-12);
  color: var(--bp-text-primary);
  background: var(--bp-surface-elevated);
  border: 1px solid var(--bp-border-subtle);
  border-radius: 999px;
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.3);
}
.betterprompt-notice .betterprompt-button {
  font-size: var(--bp-type-12);
  font-weight: 500;
  opacity: 1;
  color: var(--bp-accent-text);
}
.betterprompt-notice .betterprompt-button:hover { background: var(--bp-surface-inset); }
.betterprompt-model {
  max-width: 30ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.betterprompt-settings-list { display: flex; flex-direction: column; gap: 5px; font-size: 13px; min-width: 0; }
.betterprompt-hotkey-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 5px 20px;
}
.betterprompt-settings-list code {
  font-size: 12px;
  padding: 2px 5px;
  border-radius: 5px;
  background: color-mix(in srgb, CanvasText 8%, transparent);
}
.betterprompt-settings-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.betterprompt-settings-actions > button { flex: none; white-space: nowrap; }
.betterprompt-settings-actions-end { justify-content: flex-end; flex: none; }
.betterprompt-settings-note { min-width: 0; overflow-wrap: anywhere; }
.betterprompt-progress { height: 7px; border-radius: 4px; overflow: hidden; background: color-mix(in srgb, CanvasText 12%, transparent); }
.betterprompt-progress > span { display: block; height: 100%; background: color-mix(in srgb, CanvasText 55%, transparent); transition: width 0.3s; }
.betterprompt-diff {
  display: flex;
  flex-direction: column;
  min-width: 0;
  max-width: 100%;
  max-height: 240px;
  overflow: auto;
  padding: 6px 8px;
  border-radius: 7px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
  background: color-mix(in srgb, CanvasText 4%, transparent);
}
.betterprompt-diff-line { padding: 0 4px; border-radius: 4px; }
.betterprompt-diff-same { opacity: 0.65; }
.betterprompt-diff-added { color: color-mix(in srgb, #2fbf71 85%, CanvasText); background: color-mix(in srgb, #2fbf71 10%, transparent); }
.betterprompt-diff-removed { color: color-mix(in srgb, #e5484d 85%, CanvasText); background: color-mix(in srgb, #e5484d 10%, transparent); }
`;

export default Plugin.define({
  setup(ctx) {
    const option = (name: string) => ctx.options?.[name];
    const [autoWordEnabled, setAutoWordEnabled] = createSignal(
      option("autoWord") !== false,
    );
    const autoWordDelay = Math.max(250, Number(option("autoWordDelay")) || 900);
    const refreshDelay = Math.max(200, Number(option("refreshDelay")) || 700);
    // Extra breathing room between continuous-mode requests so a fast typist
    // does not flood the model.
    const [continuousDelay, setContinuousDelay] = createSignal(
      Math.max(200, Number(option("continuousDelay")) || 1200),
    );
    const rawAllow = option("allow");
    const allow: string[] = Array.isArray(rawAllow)
      ? (rawAllow as readonly unknown[]).filter(
          (word): word is string => typeof word === "string",
        )
      : [];
    const rawLang = option("lang");
    const lang = typeof rawLang === "string" ? rawLang : undefined;
    const [mapOnly, setMapOnly] = createSignal(option("mapOnly") === true);
    const terseOption = option("terse") === true;
    // Suggestion feedback feeds the optimizer; on by default. The switch and
    // the log path in the settings page change both at runtime.
    const [feedbackEnabled, setFeedbackEnabled] = createSignal(
      option("feedback") !== false,
    );
    const rawFeedbackPath = option("feedbackPath");
    const [feedbackPath, setFeedbackPath] = createSignal(
      typeof rawFeedbackPath === "string" && rawFeedbackPath.trim()
        ? rawFeedbackPath.trim()
        : defaultFeedbackPath(),
    );
    // Phones and tablets already have keyboard autocorrect, and the plugin's
    // UI is not shown there, so only correct on touch devices when asked.
    const coarsePointer =
      typeof matchMedia === "function" &&
      matchMedia("(pointer: coarse)").matches;
    const [autocorrectTouch, setAutocorrectTouch] = createSignal(
      option("autocorrectTouch") === true,
    );
    const rawQuick = option("quickModel");
    const rawSmart = option("smartModel");
    const quickModel = typeof rawQuick === "string" ? rawQuick : undefined;
    const smartModel = typeof rawSmart === "string" ? rawSmart : undefined;
    const rawFree = option("freeModel");
    const freeModel =
      typeof rawFree === "string" && rawFree.trim()
        ? rawFree.trim()
        : DEFAULT_FREE_MODEL;
    const rawFallbacks = option("fallbackModels");
    const fallbackModels: string[] = Array.isArray(rawFallbacks)
      ? (rawFallbacks as readonly unknown[]).filter(
          (item): item is string => typeof item === "string",
        )
      : [];
    const rawLocal = option("localModels");
    const localModels: string[] = Array.isArray(rawLocal)
      ? (rawLocal as readonly unknown[]).filter(
          (item): item is string => typeof item === "string",
        )
      : [];
    const preferredTTL = Math.max(
      10_000,
      Number(option("preferredTTL")) || 300_000,
    );
    const effortLevels = parseEffortLevels(option("effortLevels"));
    // The effort level used for the one model request that merges a
    // multi-selection. Medium reasoning is the default.
    const rawCombineEffort = option("combineEffort");
    const combineEffortName =
      typeof rawCombineEffort === "string" && rawCombineEffort.trim()
        ? rawCombineEffort.trim()
        : "medium";
    const rawEffort = option("effort");
    const continuousOption = option("continuous") === true;
    const rawContinuousEffort = option("continuousEffort");
    const continuousEffortName =
      typeof rawContinuousEffort === "string" && rawContinuousEffort.trim()
        ? rawContinuousEffort.trim()
        : "medium";
    const rawValeConfig = option("valeConfig");
    const rawValeStyle = option("valeStyle");
    const initialCount = Number(option("count"));
    const [countOverride, setCountOverride] = createSignal<number | undefined>(
      Number.isFinite(initialCount) && initialCount > 0
        ? Math.min(6, Math.trunc(initialCount))
        : undefined,
    );
    const [panelHeight, setPanelHeight] = createSignal(
      parsePanelHeight(option("panelHeight")),
    );
    const [valeEnabled, setValeEnabled] = createSignal(
      option("vale") !== false,
    );
    const [valeConfig, setValeConfig] = createSignal(
      typeof rawValeConfig === "string" ? rawValeConfig : "",
    );
    const [valeStyle, setValeStyle] = createSignal(
      typeof rawValeStyle === "string" ? rawValeStyle : "default",
    );
    const [harperEnabled, setHarperEnabled] = createSignal(
      option("harper") !== false,
    );
    const [proselintEnabled, setProselintEnabled] = createSignal(
      option("proselint") !== false,
    );
    const initialEffort = (() => {
      if (rawEffort !== undefined) {
        if (typeof rawEffort === "string") {
          const byName = effortLevels.findIndex(
            (level) => level.name === rawEffort,
          );
          if (byName >= 0) return byName;
        }
        const byIndex = Number(rawEffort);
        if (
          Number.isInteger(byIndex) &&
          byIndex >= 0 &&
          byIndex < effortLevels.length
        )
          return byIndex;
      }
      // Continuous mode reasons more by default; the user can still change it.
      if (continuousOption) {
        const byName = effortLevels.findIndex(
          (level) => level.name === continuousEffortName,
        );
        if (byName >= 0) return byName;
      }
      // Start at the lowest effort: responsiveness first, escalate on demand.
      return 0;
    })();

    type Notice = { text: string; settings?: boolean };
    const [panel, setPanel] = createSignal<PanelState>(INITIAL);

    // Everything a chat can toggle is per chat: the host keeps one screen
    // mounted while the route moves between sessions, so the values are keyed
    // by the routed session key instead of being global signals. A session
    // that has never been seen starts at the configured defaults.
    //
    // Autocorrect, Vale, Harper, proselint and feedback stay global settings:
    // they configure the prose checkers for the whole plugin, not one chat's
    // completion style, and the settings page edits them outside any session.
    type SessionState = {
      effortIndex: number;
      effortTouched: boolean;
      terse: boolean;
      continuous: boolean;
      combinePaid: boolean;
      /** The batch size the last paid confirmation asked for, if any. */
      confirmCount?: number;
      contextCompaction: boolean;
      contextCompactionThreshold: number;
    };
    const defaultEffortIndex = (isContinuous = continuousOption): number => {
      // Continuous mode reasons more by default, unless effort was set.
      if (rawEffort === undefined && isContinuous) {
        const byName = effortLevels.findIndex(
          (level) => level.name === continuousEffortName,
        );
        if (byName >= 0) return byName;
      }
      return initialEffort;
    };
    function defaultSessionState(): SessionState {
      return {
        effortIndex: defaultEffortIndex(),
        effortTouched: false,
        terse: terseOption,
        continuous: continuousOption,
        combinePaid: option("combinePaid") === true,
        contextCompaction: option("contextCompaction") === true,
        contextCompactionThreshold: compactionThreshold(
          option("contextCompactionThreshold"),
        ),
      };
    }
    const [sessionStates, setSessionStates] = createSignal<
      ReadonlyMap<string, SessionState>
    >(new Map());
    const sessionKey = (): string => ctx.sessions.current()?.key ?? "";
    function sessionStateFor(key = sessionKey()): SessionState {
      return sessionStates().get(key) ?? defaultSessionState();
    }
    function updateSession(key: string, patch: Partial<SessionState>) {
      const next = new Map(sessionStates());
      next.set(key, { ...sessionStateFor(key), ...patch });
      setSessionStates(next);
    }
    /** Apply a value or an updater to the current one, like a Solid setter. */
    function nextValue<T>(value: T | ((current: T) => T), current: T): T {
      return typeof value === "function"
        ? (value as (current: T) => T)(current)
        : value;
    }
    const effortIndex = (key = sessionKey()): number =>
      sessionStateFor(key).effortIndex;
    const setEffortIndex = (index: number, key = sessionKey()): void =>
      updateSession(key, { effortIndex: index });
    const effortTouched = (key = sessionKey()): boolean =>
      sessionStateFor(key).effortTouched;
    const setEffortTouched = (touched: boolean, key = sessionKey()): void =>
      updateSession(key, { effortTouched: touched });

    // Every reader and writer of these toggles goes through the store: the
    // hotkey commands, the settings switches and the pill all share it.
    const terse = (key = sessionKey()): boolean => sessionStateFor(key).terse;
    const setTerse = (
      value: boolean | ((current: boolean) => boolean),
      key = sessionKey(),
    ): void =>
      updateSession(key, {
        terse: nextValue(value, sessionStateFor(key).terse),
      });
    const continuous = (key = sessionKey()): boolean =>
      sessionStateFor(key).continuous;
    const setContinuous = (
      value: boolean | ((current: boolean) => boolean),
      key = sessionKey(),
    ): void =>
      updateSession(key, {
        continuous: nextValue(value, sessionStateFor(key).continuous),
      });
    const combinePaid = (key = sessionKey()): boolean =>
      sessionStateFor(key).combinePaid;
    const setCombinePaid = (
      value: boolean | ((current: boolean) => boolean),
      key = sessionKey(),
    ): void =>
      updateSession(key, {
        combinePaid: nextValue(value, sessionStateFor(key).combinePaid),
      });
    const contextCompactionEnabled = (key = sessionKey()): boolean =>
      sessionStateFor(key).contextCompaction;
    const setContextCompactionEnabled = (
      enabled: boolean,
      key = sessionKey(),
    ): void => updateSession(key, { contextCompaction: enabled });
    const contextCompactionThreshold = (key = sessionKey()): number =>
      sessionStateFor(key).contextCompactionThreshold;
    const setContextCompactionThreshold = (
      threshold: number,
      key = sessionKey(),
    ): void => updateSession(key, { contextCompactionThreshold: threshold });
    const confirmCount = (key = sessionKey()): number | undefined =>
      sessionStateFor(key).confirmCount;
    const setConfirmCount = (
      count: number | undefined,
      key = sessionKey(),
    ): void => updateSession(key, { confirmCount: count });

    // Autocorrect is global: it configures the prose checkers, not one chat.
    // On by default; `autocorrect: false` in opencode.json or Alt+A turns it
    // off for this session.
    const [autocorrectEnabled, setAutocorrectEnabled] = createSignal(
      option("autocorrect") !== false,
    );

    // The last automatic correction, shown briefly in red so the user sees
    // what changed even though the host composer cannot be decorated. Code
    // segments in the same text are shown too, as kept and unchanged.
    const [lastFix, setLastFix] = createSignal<
      { changes: WordChange[]; kept: string[] } | undefined
    >();
    const [notice, setNotice] = createSignal<Notice | undefined>();

    /** The last model that answered, per mode, so an exhausted model is skipped next time. */
    const preferred: Partial<
      Record<CompletionMode, { model: CompletionModel; at: number }>
    > = {};
    /** Recent request durations per mode, used for the ETA. */
    const durations: Partial<Record<CompletionMode, number[]>> = {};
    /**
     * Completed batches, most recent last. The LRU answers synchronously so a
     * retyped prompt shows its suggestions again without a spinner or a model
     * call; the cap keeps memory bounded during rapid editing.
     */
    const cacheLimit = Math.max(
      1,
      Math.trunc(Number(option("cacheLimit")) || 50),
    );
    // How long a cached batch stays usable, in milliseconds: 0 never expires.
    // It bounds both the in-memory LRU and the server's sqlite lookups.
    const [cacheTTL, setCacheTTL] = createSignal(
      Math.max(0, Math.trunc(Number(option("cacheTTL")) || 0)),
    );
    const cache = new LruCache<string, CacheEntry>(cacheLimit);
    /** The sqlite store is worth a round trip from medium effort upward. */
    const remoteCacheEnabled = () => {
      const medium = effortLevels.findIndex(
        (level) => level.name.trim().toLowerCase() === "medium",
      );
      return effortIndex() >= (medium >= 0 ? medium : 1);
    };
    /** Backoff state shared by automatic requests. */
    let failure:
      { message: string; attempt: number; until: number } | undefined;
    /** Timestamp of the last effort key handled by the DOM listener. */
    let effortHandledAt = 0;
    /** Timestamp of the last multi-select chord handled by the DOM listener. */
    let toggleHandledAt = 0;
    /** Timestamps of the last Enter and Esc the preview editor served. */
    let enterHandledAt = 0;
    let escapeHandledAt = 0;
    /** Invalidates a combine request when the panel closes or moves on. */
    let combineToken = 0;
    /** Timestamp of the last Ctrl+Space chord handled by the DOM listener. */
    let modeHandledAt = 0;
    /**
     * The mode the modifiers of the last Ctrl+Space chord asked for. The host
     * routes a chord to whichever command its matcher picks, which has not
     * always been the one the modifiers name, so a command that runs right
     * after a chord uses the chord's mode instead of its own.
     */
    let chordMode: { mode: CompletionMode; at: number } | undefined;

    let sequence = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let noticeTimer: ReturnType<typeof setTimeout> | undefined;
    let suppressText: string | undefined;
    /** Where words the user undid a correction for persist across sessions. */
    const rejectedPath = defaultRejectedPath();
    /**
     * Words the user undid a correction for; never corrected again. Seeded
     * from the durable file so a rejection survives a restart or a new chat.
     */
    const suppressedWords = new Set<string>(readRejectedWords(rejectedPath));
    /** The last automatic correction, kept so Backspace or Ctrl+Z can undo it. */
    let pendingCorrection:
      { before: string; after: string; words: string[] } | undefined;
    /**
     * Bumped whenever autocorrect is toggled or the chat changes. A server
     * correction is asynchronous, and its answer must not land after the user
     * turned autocorrect off (or moved to another chat) in the meantime.
     */
    let correctionGeneration = 0;
    /** The text the red fix notice was shown for; the next edit hides it. */
    let fixShownFor: string | undefined;
    let fixTimer: ReturnType<typeof setTimeout> | undefined;
    /** The in-flight completion, aborted when a newer request starts. */
    let inFlight: AbortController | undefined;
    /** The user dismissed the panel; continuous mode stays quiet until reopened. */
    let dismissed = false;
    /** The suggestion list, measured to count how many cards fit on a page. */
    let cardsElement: HTMLDivElement | undefined;
    /** How many suggestion rows fit in the list: measured, else PAGE_SIZE. */
    const [pageSize, setPageSize] = createSignal(PAGE_SIZE);
    /** The page the user flipped to; an active card's page overrides it. */
    const [browsePage, setBrowsePage] = createSignal(0);
    /** The panel root, used to tell a click inside from a click away. */
    let panelElement: HTMLDivElement | undefined;

    const composer = () => ctx.screen.current()?.composer;
    const effort = () => effortLevels[effortIndex()] ?? effortLevels[0];

    // The prompt box: a local editor for the composer text. It shows whenever
    // the panel is open, but takes focus only when the panel was opened by an
    // explicit action (or the user clicks it): an automatic hint must never
    // steal focus from typing.
    type PromptBoxState = {
      /** The text being edited. */
      draft: string;
      /** Earlier drafts, most recent last, for the box's own undo. */
      undo: string[];
      /** The user typed in the box; composer edits no longer overwrite it. */
      edited: boolean;
      /** The box's current selection, tracked from input/select events. */
      selection: { start: number; end: number };
      /**
       * The user typed in the box, clicked into it or selected text in it.
       * A request gives the box focus by itself, and until the user takes it
       * up the arrow keys still drive the suggestion list (see boxPanelKey).
       */
      touched?: boolean;
    };
    const [promptBox, setPromptBox] = createSignal<
      PromptBoxState | undefined
    >();
    /** The last accepted replacement, undoable until the composer text changes. */
    const [replaced, setReplaced] = createSignal<
      { before: string; after: string } | undefined
    >();
    /** The mode the controls strip asks for while the panel is closed. */
    const [controlMode, setControlMode] = createSignal<CompletionMode>("word");
    /**
     * A prompt-box change that is ready to hand to the composer: a combined
     * multi-selection, or text added from the preview editor. It lasts only
     * while the box still holds that draft, so any edit, Undo or Discard
     * ends it without bookkeeping.
     */
    type ReadyState = {
      kind: "combined" | "added";
      /** How many suggestions were merged, for the note above the box. */
      count?: number;
      /** The draft this state was made for. */
      draft: string;
      /** The span the change added, highlighted in the box. */
      added?: { start: number; end: number };
    };
    const [ready, setReady] = createSignal<ReadyState | undefined>();
    const readyState = (): ReadyState | undefined => {
      const state = ready();
      const box = promptBox();
      return state && box && box.draft === state.draft ? state : undefined;
    };
    /** The preview editor: the previewed suggestion, open for editing. */
    type EditorState = {
      text: string;
      /** Where the text came from, shown in the editor's header. */
      source: string;
    };
    const [editor, setEditor] = createSignal<EditorState | undefined>();
    /** The edit Esc just discarded, kept while its notice offers Undo. */
    const [discardedEdit, setDiscardedEdit] = createSignal<
      EditorState | undefined
    >();
    let discardTimer: ReturnType<typeof setTimeout> | undefined;
    /** The preview editor's text box, used to tell its key events apart. */
    let editorInput: HTMLTextAreaElement | undefined;
    /** The prompt editor, used to tell its key events from the composer's. */
    let promptInput: HTMLTextAreaElement | undefined;
    /**
     * The user asked for the box to take focus and the retries have not
     * settled yet. The host re-focuses the composer when the slot mounts, so
     * one focus call is not enough.
     */
    let promptFocus = false;
    /** Bumped to cancel the focus retries when the panel closes or the user moves on. */
    let focusToken = 0;
    let focusFrame: number | undefined;

    /** Put the caret at the end of the box and take focus. */
    function focusPromptInput() {
      if (!promptInput) return;
      promptInput.focus();
      // A hotkey pressed with text selected must keep that selection: it is
      // the span the completion is about.
      const start = promptInput.selectionStart ?? 0;
      const end = promptInput.selectionEnd ?? 0;
      if (end > start) return;
      const caret = promptInput.value.length;
      promptInput.setSelectionRange(caret, caret);
    }

    /** Stop the pending focus retries; the box keeps whatever focus it has. */
    function stopPromptFocus() {
      focusToken++;
      promptFocus = false;
      if (focusFrame !== undefined) {
        if (typeof cancelAnimationFrame === "function")
          cancelAnimationFrame(focusFrame);
        focusFrame = undefined;
      }
    }

    /**
     * Focus the box now and over the next frames. The box can mount a render
     * after the request that opened it, and the host moves focus back to the
     * composer when the slot mounts, so the focus is re-asserted until it
     * sticks, the retries run out, or the user interacts. Only an explicit
     * user action calls this: an automatic hint never steals focus.
     */
    function requestPromptFocus(attempts = 6) {
      promptFocus = true;
      const token = ++focusToken;
      let left = attempts;
      const attempt = () => {
        if (token !== focusToken || !promptFocus) return;
        if (promptInput && focusedElement() !== promptInput) focusPromptInput();
        if (left-- <= 0) {
          promptFocus = false;
          return;
        }
        if (typeof requestAnimationFrame === "function")
          focusFrame = requestAnimationFrame(attempt);
        else queueMicrotask(attempt);
      };
      attempt();
    }

    function openPromptBox(focus = false) {
      // A box already open keeps the user's edits: a new request (from a
      // chord or a control) must not reset the draft under them.
      if (untrack(promptBox) === undefined) {
        const draft = composer()?.text() ?? "";
        setPromptBox({
          draft,
          undo: [],
          edited: false,
          selection: { start: draft.length, end: draft.length },
        });
      }
      // The preview editor keeps its focus: a new request does not take it.
      if (focus && untrack(editor) === undefined) requestPromptFocus();
    }

    /**
     * Drop the draft and go back to the composer text. The box stays open
     * with the panel; focus goes back to the composer.
     */
    function resetPromptBox(focusComposer = true) {
      const draft = untrack(panel).open ? (composer()?.text() ?? "") : "";
      setPromptBox(
        untrack(panel).open
          ? {
              draft,
              undo: [],
              edited: false,
              selection: { start: draft.length, end: draft.length },
            }
          : undefined,
      );
      if (focusComposer) composer()?.focus();
    }

    /** Edit the draft, keeping one undo step per change. */
    function editPrompt(
      value: string,
      selection?: { start: number; end: number },
    ) {
      setPromptBox((box) =>
        box === undefined
          ? box
          : {
              ...box,
              undo: [...box.undo.slice(-49), box.draft],
              draft: value,
              edited: true,
              touched: true,
              selection: selection ?? box.selection,
            },
      );
    }

    /** Track the box's selection without touching its text or undo history. */
    function selectPrompt(selection: { start: number; end: number }) {
      setPromptBox((box) =>
        box === undefined
          ? box
          : {
              ...box,
              selection,
              // Selecting a span is the user working in the box.
              touched: box.touched || selection.end > selection.start,
            },
      );
    }

    /** A click in the box: from here on its arrow keys move its caret. */
    function touchPrompt() {
      setPromptBox((box) =>
        box === undefined || box.touched ? box : { ...box, touched: true },
      );
    }

    /** The box's selection when it covers text, else undefined. */
    function selectedSpan(): { start: number; end: number } | undefined {
      const box = untrack(promptBox);
      if (!box || box.selection.end <= box.selection.start) return undefined;
      return box.selection;
    }

    /** Step back through the draft's own history (Ctrl+Z in the box). */
    function undoPromptEdit() {
      const box = untrack(promptBox);
      if (!box || box.undo.length === 0) return;
      const previous = box.undo[box.undo.length - 1];
      setPromptBox({
        ...box,
        draft: previous,
        undo: box.undo.slice(0, -1),
        selection: { start: previous.length, end: previous.length },
      });
      // The DOM value updates after this handler; move the caret once it has.
      queueMicrotask(() => {
        const end = previous.length;
        promptInput?.setSelectionRange(end, end);
      });
    }

    /**
     * Put a suggestion where it belongs in the box: over the selected span
     * when the request was made for one, undoable with the box's own history.
     * Returns false when there is no box to edit.
     */
    function applyToPromptBox(
      suggestion: string,
      selection: { start: number; end: number },
    ): boolean {
      const box = untrack(promptBox);
      if (!box) return false;
      const start = Math.max(0, Math.min(selection.start, box.draft.length));
      const end = Math.max(start, Math.min(selection.end, box.draft.length));
      const next =
        box.draft.slice(0, start) + suggestion + box.draft.slice(end);
      const caret = start + suggestion.length;
      setPromptBox({
        ...box,
        undo: [...box.undo.slice(-49), box.draft],
        draft: next,
        edited: true,
        selection: { start: caret, end: caret },
      });
      queueMicrotask(() => {
        // A combine can answer while the preview editor is open: the text
        // lands in the box, but the focus stays with the editor.
        if (untrack(editor) !== undefined) return;
        promptInput?.focus();
        promptInput?.setSelectionRange(caret, caret);
      });
      return true;
    }

    /**
     * Replace the whole draft, undoable with the box's own history. Focus
     * stays where it is: this also runs when a combine answers, which is not
     * the moment to move the caret. Returns false when there is no box.
     */
    function replacePromptDraft(next: string): boolean {
      const box = untrack(promptBox);
      if (!box) return false;
      setPromptBox({
        ...box,
        undo: [...box.undo.slice(-49), box.draft],
        draft: next,
        edited: true,
        selection: { start: next.length, end: next.length },
      });
      return true;
    }

    /**
     * Hand the prompt box text to the composer and close the panel, so the
     * user's next Enter in the composer sends it. The host API cannot submit
     * the draft itself: `composer.send` only sends an attached note, quote or
     * file comment as a prompt of its own. Nothing is ever sent from here.
     */
    function sendPrompt() {
      const box = untrack(promptBox);
      const target = composer();
      if (!box || !target) return;
      const before = target.text();
      const after = box.draft;
      if (after !== before) {
        suppressText = after;
        target.setText(after);
        setReplaced({ before, after });
      }
      closePanel();
      target.focus();
      flash("Prompt moved to the composer. Press Enter there to send it.");
    }

    /** Put back the prompt box text from before a combine or an added edit. */
    function restorePrompt() {
      if (!untrack(readyState)) return;
      undoPromptEdit();
    }

    /** What the preview shows: the merge of the marks, else the active card. */
    function previewText(state = untrack(panel)): string | undefined {
      if (state.selected.length > 1) {
        const selected = state.selected
          .map((item) => state.suggestions[item])
          .filter((item): item is string => typeof item === "string");
        return combineSuggestions(state.base, selected);
      }
      return state.index === undefined || state.discarded.includes(state.index)
        ? undefined
        : state.suggestions[state.index];
    }

    function focusEditor() {
      queueMicrotask(() => {
        if (!editorInput) return;
        editorInput.focus();
        const caret = editorInput.value.length;
        editorInput.setSelectionRange(caret, caret);
      });
    }

    function clearDiscardedEdit() {
      setDiscardedEdit(undefined);
      if (discardTimer) {
        clearTimeout(discardTimer);
        discardTimer = undefined;
      }
    }

    /**
     * Open the previewed suggestion in the editor, focused. Only a click on
     * the preview (or the notice's Undo) calls this, so taking focus is the
     * user's choice.
     */
    function openEditor(restore?: EditorState) {
      const state = untrack(panel);
      const text = restore?.text ?? previewText(state);
      if (text === undefined) return;
      stopPromptFocus();
      clearDiscardedEdit();
      // The Accept/Discard question was about the unedited suggestion.
      if (state.confirmAccept !== undefined)
        setPanel((now) => ({ ...now, confirmAccept: undefined }));
      setEditor(
        restore ?? {
          text,
          source:
            state.selected.length > 1
              ? `${state.selected.length} combined suggestions`
              : "active suggestion",
        },
      );
      focusEditor();
    }

    function closeEditor() {
      setEditor(undefined);
      editorInput = undefined;
    }

    /**
     * Enter in the editor: put the edited text into the prompt box. A
     * suggestion is the whole text it was asked for, so it replaces the
     * draft it continues (or the selected span it was made for); a draft the
     * user has since changed keeps its text and gets the edit appended.
     */
    function addFromEditor() {
      const current = untrack(editor);
      const box = untrack(promptBox);
      if (!current || !box) return;
      const text = current.text;
      if (!text.trim()) return;
      const state = untrack(panel);
      const draft = box.draft;
      let next: string;
      let start: number;
      let end: number;
      if (state.selection) {
        start = Math.max(0, Math.min(state.selection.start, draft.length));
        const stop = Math.max(
          start,
          Math.min(state.selection.end, draft.length),
        );
        next = draft.slice(0, start) + text + draft.slice(stop);
        end = start + text.length;
      } else if (
        text.startsWith(draft) ||
        draft === state.base ||
        !draft.trim()
      ) {
        next = text;
        start = commonPrefixLength(draft, text);
        end = text.length;
      } else {
        const separator = /\s$/.test(draft) ? "" : " ";
        next = draft + separator + text;
        start = draft.length + separator.length;
        end = next.length;
      }
      closeEditor();
      if (next === draft) return;
      const caret = end;
      setPromptBox({
        ...box,
        undo: [...box.undo.slice(-49), draft],
        draft: next,
        edited: true,
        selection: { start: caret, end: caret },
      });
      setReady({ kind: "added", draft: next, added: { start, end } });
      if (state.selection)
        setPanel((now) => ({ ...now, selection: undefined }));
      queueMicrotask(() => {
        promptInput?.focus();
        promptInput?.setSelectionRange(caret, caret);
      });
    }

    /** Esc in the editor: drop the edit and say so, with an Undo. */
    function discardEditor() {
      const current = untrack(editor);
      if (!current) return;
      closeEditor();
      setDiscardedEdit(current);
      if (discardTimer) clearTimeout(discardTimer);
      discardTimer = setTimeout(() => {
        discardTimer = undefined;
        setDiscardedEdit(undefined);
      }, DISCARD_NOTICE_MS);
      queueMicrotask(() => promptInput?.focus());
    }

    /** The notice's Undo: reopen the editor with the discarded text. */
    function undoDiscardedEdit() {
      const entry = untrack(discardedEdit);
      if (entry) openEditor(entry);
    }

    /**
     * Replace the composer text with the draft. This never sends: the
     * composer only gets the new text, and the previous text stays one Undo
     * away until the composer is edited again.
     */
    function acceptPrompt() {
      const box = untrack(promptBox);
      const target = composer();
      if (!box || !target) return;
      const before = target.text();
      const after = box.draft;
      if (after !== before) {
        suppressText = after;
        target.setText(after);
        setReplaced({ before, after });
      }
      resetPromptBox();
    }

    /** Leave the composer untouched and give focus back. */
    function discardPrompt() {
      resetPromptBox();
    }

    /** Put back the composer text from before the last replacement. */
    function undoReplacement() {
      const entry = untrack(replaced);
      const target = composer();
      if (!entry || !target) return;
      setReplaced(undefined);
      suppressText = entry.before;
      target.setText(entry.before);
      target.focus();
    }

    // The box belongs to the open panel: it appears with every hint, refresh
    // and confirmation, and goes away when the panel closes. Only an explicit
    // request focuses it (see openPromptBox).
    createEffect(
      on(
        () => panel().open,
        (open) => {
          if (!open) {
            // Closing the panel under the box gives focus back to the prompt.
            const hadFocus =
              promptInput !== undefined &&
              typeof document !== "undefined" &&
              document.activeElement === promptInput;
            setPromptBox(undefined);
            promptInput = undefined;
            stopPromptFocus();
            if (hadFocus) composer()?.focus();
            return;
          }
          if (untrack(promptBox) === undefined) openPromptBox();
        },
      ),
    );

    // Keep the box in step with the composer while the user has not touched
    // it; an edit in the box wins until it is accepted, discarded or reopened.
    createEffect(
      on(
        () => composer()?.text() ?? "",
        (text) => {
          const box = untrack(promptBox);
          if (!box || box.edited || box.draft === text) return;
          setPromptBox({ ...box, draft: text });
        },
      ),
    );

    /**
     * The effort slider: dragging previews the level, releasing asks again
     * with the new one (the same follow-up the effort hotkey does).
     */
    function previewEffort(index: number) {
      const clamped = Math.max(0, Math.min(effortLevels.length - 1, index));
      if (clamped === effortIndex()) return;
      setEffortTouched(true);
      setEffortIndex(clamped);
    }

    function commitEffort(index: number) {
      const clamped = Math.max(0, Math.min(effortLevels.length - 1, index));
      if (clamped !== effortIndex()) previewEffort(clamped);
      clearCache();
      // The desired model changed, so forget which fallback answered last.
      for (const mode of Object.keys(preferred) as CompletionMode[])
        delete preferred[mode];
      flash(`Effort: ${effortLevels[clamped].name}`);
      const state = untrack(panel);
      if (state.open && !state.confirm && state.confirmAccept === undefined)
        void request(state.mode, { auto: state.auto });
    }

    /** The count stepper: the same 1..6 batch size the settings field edits. */
    function stepCount(delta: number) {
      const next = Math.max(1, Math.min(6, countFor() + delta));
      if (next === countFor()) return;
      setCountOverride(next);
      clearCache();
      const state = untrack(panel);
      if (state.open && !state.confirm && state.confirmAccept === undefined)
        void request(state.mode, { auto: state.auto });
    }

    /** The completion-mode select: pick the mode for the next request. */
    function changeMode(mode: CompletionMode) {
      setControlMode(mode);
      const state = untrack(panel);
      if (
        !state.open ||
        state.confirm ||
        state.confirmAccept !== undefined ||
        mode === state.mode
      )
        return;
      void request(mode, { auto: state.auto });
    }

    /** The context-compaction switch, shared with the settings row. */
    function toggleContextCompaction() {
      setContextCompactionEnabled(!contextCompactionEnabled());
      clearCache();
    }

    /**
     * The desktop composer's current model. Only an effort level that names
     * the `composer` role reads it: the coupling is opt-in, so a level that
     * does not ask for it never sees this model, not even as a fallback.
     */
    function composerModel(): CompletionModel | undefined {
      const model = composer()?.model();
      if (!model?.providerID || !model.modelID) return undefined;
      return {
        providerID: model.providerID,
        modelID: model.modelID,
        variant: model.variant,
      };
    }

    /**
     * Whether the routed session belongs to a subagent. The host syncs each
     * session's parent, so a session whose root is not itself was spawned by
     * an agent: its prompt is machine-written, and BetterPrompt must not
     * complete, refresh, panel or autocorrect there.
     */
    function subagentSession(): boolean {
      const session = ctx.sessions.current();
      if (!session?.server) return false;
      const data = ctx.servers?.get?.(session.server.id)?.data;
      if (!data) return false;
      return data.session.root(session.id) !== session.id;
    }

    /**
     * The last message of the routed session, for conversation continuity.
     *
     * Reads the host's synced store, so it is synchronous and safe on every
     * keystroke; a host without session history, a session whose messages are
     * not loaded yet, or a message API that throws simply yields no context.
     */
    function conversationContext(
      draft: string,
    ): { role?: string; text: string } | undefined {
      const session = ctx.sessions.current();
      if (!session) return undefined;
      try {
        const data =
          ctx.servers?.get?.(session.server.id)?.data ?? session.server?.data;
        return lastMessageContext(
          data?.session?.message?.list?.(session.id),
          draft,
        );
      } catch {
        return undefined;
      }
    }

    function flash(message: string, settings = false, duration = 1800) {
      setNotice({ text: message, settings });
      if (noticeTimer) clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => setNotice(undefined), duration);
    }

    /** Show the words a correction changed, in red, for a few seconds. */
    function showFix(changes: WordChange[], text: string, kept: string[] = []) {
      if (changes.length === 0) return;
      setLastFix({ changes, kept });
      fixShownFor = text;
      if (fixTimer) clearTimeout(fixTimer);
      fixTimer = setTimeout(() => setLastFix(undefined), 4000);
    }

    function clearFix() {
      setLastFix(undefined);
      fixShownFor = undefined;
      if (fixTimer) {
        clearTimeout(fixTimer);
        fixTimer = undefined;
      }
    }

    /** The switch and Alt+A share this, so both always show the same state. */
    function setAutocorrect(enabled: boolean) {
      if (enabled !== autocorrectEnabled()) correctionGeneration++;
      setAutocorrectEnabled(enabled);
      pendingCorrection = undefined;
      // The red "Autocorrected" notice belongs to autocorrect; it must not
      // outlive the switch that just turned autocorrect off.
      if (!enabled) clearFix();
      flash(`Autocorrect ${enabled ? "on" : "off"}`);
    }

    function toggleAutocorrect() {
      setAutocorrect(!autocorrectEnabled());
    }

    /** The switch and Alt+T share this. */
    function toggleTerse() {
      setTerse((value) => !value);
      clearCache();
      flash(`Terse mode ${terse() ? "on" : "off"}`);
    }

    /** The switch and Alt+P share this. */
    function toggleCombinePaid() {
      setCombinePaid((value) => !value);
      flash(`Combine paid mode ${combinePaid() ? "on" : "off"}`);
    }

    function schedule(task: () => void, delay: number) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        task();
      }, delay);
    }

    /**
     * Record what the user did with one suggestion. Best effort: feedback is
     * optional and a missing or read-only state directory is silently ignored.
     */
    function recordFeedback(
      action: FeedbackAction,
      state: PanelState,
      suggestion: string | undefined,
      index = state.index ?? 0,
    ) {
      if (!feedbackEnabled() || !suggestion || !suggestion.trim()) return;
      try {
        appendFeedbackEvent(
          feedbackPath().trim() || defaultFeedbackPath(),
          createFeedbackEvent({
            at: Date.now(),
            action,
            mode: state.mode,
            effort: effort().name,
            index,
            count: state.suggestions.length,
            text: state.base,
            suggestion,
          }),
        );
      } catch {
        // Never let feedback break a completion.
      }
    }

    function closePanel() {
      // The panel takes its focused field (the prompt box or the preview
      // editor) away with it, which would leave the keyboard on the page
      // body, where no BetterPrompt chord is served. Read the focus before
      // the panel goes and hand it back to the composer after.
      const active = focusedElement();
      const hadFocus =
        panelElement !== undefined &&
        active !== undefined &&
        panelElement.contains(active);
      sequence++;
      combineToken++;
      inFlight?.abort();
      inFlight = undefined;
      closeEditor();
      clearDiscardedEdit();
      setReady(undefined);
      setBrowsePage(0);
      setPanel((state) => ({
        ...state,
        open: false,
        loading: false,
        error: undefined,
        suggestions: [],
        selected: [],
        cached: false,
        confirm: false,
        confirmAccept: undefined,
        combining: false,
        stopped: false,
        discarded: [],
      }));
      if (hadFocus) composer()?.focus();
    }

    /**
     * Stop the request in flight and keep the panel: the prompt box and the
     * controls stay, and a combine keeps its marks.
     */
    function stopRequest() {
      const state = untrack(panel);
      if (!state.loading) return;
      sequence++;
      combineToken++;
      inFlight?.abort();
      inFlight = undefined;
      setPanel((now) => ({
        ...now,
        loading: false,
        combining: false,
        eta: undefined,
        stopped: !now.combining,
      }));
    }

    /** Esc: serve a visible confirmation first, then dismiss the panel. */
    function dismissFromKey() {
      const state = untrack(panel);
      // Esc in the preview editor discards the edit, nothing else.
      if (untrack(editor)) {
        discardEditor();
        return;
      }
      // Esc on the Accept/Discard box discards this suggestion; the panel
      // stays open with the rest of the batch.
      if (state.confirmAccept !== undefined) {
        discardPending();
        return;
      }
      // Esc keeps the current chain for the pending prompt completion but
      // still runs it with the chosen count; other confirmations cancel.
      if (state.confirm && state.confirmPaid) {
        confirmRequest(false);
        return;
      }
      if (!state.confirm && !state.loading) {
        // Esc clears a multi-selection before anything else goes away.
        if (state.selected.length > 1) {
          clearSelection();
          return;
        }
        const pending = untrack(readyState);
        // Esc restores the prompt from before the combine...
        if (pending?.kind === "combined") {
          restorePrompt();
          return;
        }
        // ...and discards the draft the preview editor added to.
        if (pending?.kind === "added") {
          discardPrompt();
          return;
        }
      }
      dismissPanel();
    }

    /** The user closed the panel on purpose: continuous mode stays quiet. */
    function dismissPanel() {
      const state = untrack(panel);
      const visible = visibleIndices(state);
      const index =
        state.index !== undefined && visible.includes(state.index)
          ? state.index
          : visible[0];
      recordFeedback(
        "skip",
        state,
        index !== undefined ? state.suggestions[index] : undefined,
        index,
      );
      dismissed = true;
      closePanel();
    }

    /** A newly routed chat starts clean: drop the previous chat's panel, hint and request. */
    function resetChat() {
      dismissed = false;
      suppressText = undefined;
      pendingCorrection = undefined;
      // The prompt box and its undo belong to the chat they were opened in.
      setPromptBox(undefined);
      setReplaced(undefined);
      promptInput = undefined;
      stopPromptFocus();
      // An in-flight correction belongs to the chat it was asked in.
      correctionGeneration++;
      clearFix();
      clearCache();
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      closePanel();
    }

    /**
     * The default completion model, used when an effort level names no model
     * and `quickModel` / `smartModel` are unset: the first configured local
     * model (free and private), else the free model. The composer's selection
     * is deliberately not part of this: it can be paid, and the auto-fallback
     * plugin can switch it while a request is in flight. Only a level that
     * names the `composer` role opts into it.
     */
    function defaultCompletionModel(): CompletionModel | undefined {
      return parseModel(localModels[0]) ?? parseModel(freeModel);
    }

    function countFor(): number {
      const configured = countOverride();
      if (configured !== undefined) return configured;
      const effortCount = effort().count;
      if (typeof effortCount === "number") return effortCount;
      return 2;
    }

    /** The model an effort level asks for, before fallbacks. */
    function effortModelFor(
      level: EffortLevel,
      mode: CompletionMode,
    ): CompletionModel | undefined {
      const role = level.model ?? (mode === "prompt" ? "smart" : "quick");
      const base = resolveModelRole(role, {
        quickModel,
        smartModel,
        composerModel: composerModel(),
        defaultModel: defaultCompletionModel(),
      });
      if (!base) return undefined;
      return level.variant ? { ...base, variant: level.variant } : base;
    }

    /**
     * The resolved model(s) a level will answer with, for the pill. Word and
     * prompt completion can differ when the level names no role (quick for
     * words, smart for prompts), so both are shown then.
     */
    function levelModelLabel(level: EffortLevel): string {
      const word = effortModelFor(level, "word");
      const prompt = effortModelFor(level, "prompt");
      const wordName = word ? modelKey(word) : "none";
      const promptName = prompt ? modelKey(prompt) : "none";
      return wordName === promptName
        ? wordName
        : `word ${wordName} · prompt ${promptName}`;
    }

    /** A level's resolved model for one pill row, marking the composer role. */
    function levelModelDetail(level: EffortLevel): string {
      const model = effortModelFor(level, "word");
      const name = model ? modelKey(model) : "none";
      return level.model === "composer" ? `composer · ${name}` : name;
    }

    /** Everything that changes the model's answer, serialized for the key. */
    function cacheSettings(
      mode: CompletionMode,
      count: number,
      hint?: string,
      paid?: boolean,
      context?: { role?: string; text: string },
    ): string {
      const paidFirst = paidFirstFor(mode, paid);
      return cacheSettingsKey({
        mode,
        count,
        hint,
        terse: terse(),
        effort: effort().name,
        // The effort level's own model. The composer's model appears only when
        // the level names the `composer` role; otherwise it is never part of
        // the key, since the composer can change mid-request.
        model: effortModelFor(effort(), mode),
        // The effective order this request will try, minus the recently
        // preferred model: that changes after every success, so keying on it
        // would turn every repeat request into a cache miss.
        chain: cacheModelChain(mode, paidFirst).map((model) => ({
          providerID: model.providerID,
          modelID: model.modelID,
          variant: model.variant,
        })),
        paid: paidFirst,
        vale: {
          enabled: valeEnabled(),
          config: valeConfig().trim() || undefined,
          style: valeStyle(),
        },
        harper: { enabled: harperEnabled() },
        proselint: { enabled: proselintEnabled() },
        // The conversation context changes the answer, so a batch generated
        // with another last message is never served.
        context: context
          ? `${context.role ? `${context.role}: ` : ""}${context.text}`
          : undefined,
        // Only on the key when on: with compaction off the serialized
        // settings stay byte-identical to the pre-compaction ones.
        contextCompaction: contextCompactionEnabled()
          ? { enabled: true, threshold: contextCompactionThreshold() }
          : undefined,
      });
    }

    /** The count and hint a request with this mode and origin would use. */
    function cacheContext(
      mode: CompletionMode,
      auto: boolean,
    ): { count: number; hint?: string } {
      const count = auto ? 1 : countFor();
      const previous = untrack(panel).suggestions.slice(0, 3);
      return {
        count,
        hint:
          auto && continuous() && previous.length > 0
            ? previous.join("\n---\n")
            : undefined,
      };
    }

    /**
     * Whether a cached batch is older than the configured TTL. The LRU keeps
     * `at` as the last write time; 0 (the default) never expires an entry.
     */
    function cacheExpired(entry: CacheEntry): boolean {
      const ttl = cacheTTL();
      return ttl > 0 && entry.at !== undefined && Date.now() - entry.at > ttl;
    }

    /** An LRU entry for a key, dropping it when it is past the TTL. */
    function freshCacheEntry(key: string): CacheEntry | undefined {
      const entry = cache.get(key);
      if (entry && cacheExpired(entry)) {
        // An expired batch is a miss, and dropping it keeps the LRU honest.
        cache.delete(key);
        return undefined;
      }
      return entry;
    }

    function cacheLookup(
      text: string,
      mode: CompletionMode,
      auto: boolean,
      paid?: boolean,
    ): CacheEntry | undefined {
      const { count, hint } = cacheContext(mode, auto);
      const key = cacheKey(
        text,
        cacheSettings(mode, count, hint, paid, conversationContext(text)),
      );
      return freshCacheEntry(key);
    }

    /**
     * Answer from a cached batch: no spinner, and any in-flight request for
     * the discarded text is cancelled. Refuses a batch whose prompt does not
     * match the composer exactly, so a stale key can never answer.
     */
    function serveCache(
      entry: CacheEntry,
      mode: CompletionMode,
      auto: boolean,
      text = composer()?.text() ?? "",
      /** How long the lookup took, for the "Cached" status. */
      duration = 0,
    ): boolean {
      const current = text;
      if (normalizePrompt(current) !== entry.prompt) return false;
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      inFlight?.abort();
      inFlight = undefined;
      sequence++;
      setBrowsePage(0);
      setPanel((state) => ({
        open: entry.suggestions.length > 0 || !auto || state.open,
        mode,
        auto,
        loading: false,
        suggestions: entry.suggestions,
        index: undefined,
        selected: [],
        base: current,
        model: entry.model,
        startedAt: undefined,
        eta: undefined,
        duration,
        cached: true,
        confirm: false,
        discarded: [],
      }));
      if (entry.notice) flash(entry.notice, true, 6000);
      return true;
    }

    /** A synchronous LRU hit for the current text, if there is one. */
    function serveCached(
      text: string,
      mode: CompletionMode,
      auto: boolean,
      paid?: boolean,
    ): boolean {
      const entry = cacheLookup(text, mode, auto, paid);
      return entry ? serveCache(entry, mode, auto, text) : false;
    }

    /** The cache RPC methods; older server parts may not implement them. */
    type CacheClient = {
      cacheGet?: (input: {
        prompt: string;
        settings: string;
        fuzzy?: boolean;
        ttl?: number;
      }) => Promise<CacheGetOutput>;
      cachePut?: (input: CachePutInput) => Promise<{ stored: boolean }>;
      cacheClear?: () => Promise<{ cleared: boolean }>;
      cacheStats?: () => Promise<{ size: number }>;
    };

    function cacheClient(): CacheClient {
      try {
        return ctx.client.rpc(Complete) as unknown as CacheClient;
      } catch {
        return {};
      }
    }

    /** The instant dictionary hint; older server parts have no `hint`. */
    type HintClient = {
      hint?: (input: {
        text: string;
        lang?: string;
      }) => Promise<{ suggestions: string[] }>;
    };

    function hintClient(): HintClient["hint"] {
      try {
        return (ctx.client.rpc(Complete) as unknown as HintClient).hint;
      } catch {
        return undefined;
      }
    }

    /**
     * Fill the empty loading panel with a dictionary hint while the model
     * batch runs. The hint never overwrites a cached or finished batch: the
     * request id and the panel state are checked when it answers, so a hint
     * that loses the race is dropped. A failed hint is silent.
     */
    function requestHint(text: string, id: number) {
      // The built-in typo map has no extension suggestions: no hint to ask for.
      if (mapOnly()) return;
      const hint = hintClient();
      if (typeof hint !== "function") return;
      void hint({ text, lang })
        .then((result) => {
          if (id !== sequence) return;
          const suggestions = Array.isArray(result?.suggestions)
            ? result.suggestions.filter(
                (suggestion): suggestion is string =>
                  typeof suggestion === "string" &&
                  suggestion.trim().length > 0,
              )
            : [];
          if (suggestions.length === 0) return;
          setPanel((state) =>
            state.loading && state.suggestions.length === 0
              ? { ...state, suggestions, index: undefined }
              : state,
          );
        })
        .catch(() => {});
    }

    /** The sqlite-backed lookup, used from medium effort upward. */
    async function remoteCacheLookup(
      text: string,
      settings: string,
    ): Promise<CacheEntry | undefined> {
      const client = cacheClient();
      if (!client.cacheGet) return undefined;
      try {
        const result = await client.cacheGet({
          prompt: text,
          settings,
          fuzzy: true,
          // 0 means no expiry, so leave it off the wire.
          ttl: cacheTTL() > 0 ? cacheTTL() : undefined,
        });
        if (!result?.hit) return undefined;
        const prompt =
          typeof result.prompt === "string"
            ? normalizePrompt(result.prompt)
            : "";
        // The server verifies this too; never trust a batch for another prompt.
        if (prompt !== normalizePrompt(text) || result.settings !== settings)
          return undefined;
        return {
          prompt,
          settings,
          suggestions: Array.isArray(result.suggestions)
            ? result.suggestions.filter(
                (suggestion): suggestion is string =>
                  typeof suggestion === "string" &&
                  suggestion.trim().length > 0,
              )
            : [],
          model: result.model,
          notice: result.notice,
          at: Date.now(),
        };
      } catch {
        return undefined;
      }
    }

    function remoteCachePut(entry: CacheEntry): void {
      const client = cacheClient();
      if (!client.cachePut) return;
      void client
        .cachePut({
          prompt: entry.prompt,
          settings: entry.settings,
          suggestions: entry.suggestions,
          model: entry.model,
          notice: entry.notice,
        })
        .catch(() => {});
    }

    /**
     * Settings changed or the chat was reset: the old batches no longer
     * apply. Resolves after the server store cleared too, so the settings
     * page can re-read the row count.
     */
    function clearCache(): Promise<void> {
      cache.clear();
      const client = cacheClient();
      if (!client.cacheClear) return Promise.resolve();
      return client.cacheClear().then(
        () => {},
        () => {},
      );
    }

    /** The effort level used for combining: `combineEffort`, medium by default. */
    function combineLevel(): EffortLevel {
      return (
        effortLevels.find((level) => level.name === combineEffortName) ??
        effortLevels.find((level) => level.name === "medium") ??
        effortLevels[Math.min(1, effortLevels.length - 1)]
      );
    }

    function freshPreferred(mode: CompletionMode): CompletionModel | undefined {
      const entry = preferred[mode];
      if (!entry) return undefined;
      if (Date.now() - entry.at > preferredTTL) {
        delete preferred[mode];
        return undefined;
      }
      return entry.model;
    }

    /**
     * Whether a request tries external (paid) models before local ones.
     * Prompt completion is paid-first by default; `paid` overrides that for
     * one request, when the prompt confirmation asks for paid models (or
     * declines them) without touching the session effort.
     */
    function paidFirstFor(mode: CompletionMode, paid?: boolean): boolean {
      return paid !== undefined
        ? paid
        : mode === "prompt" || effort().paid === true;
    }

    /** The configured candidates for a level, split into paid and free groups. */
    function chainGroups(
      level: EffortLevel,
      mode: CompletionMode,
    ): {
      external: (CompletionModel | undefined)[];
      local: (CompletionModel | undefined)[];
    } {
      const levelModel = effortModelFor(level, mode);
      const quick = parseModel(quickModel);
      const smart = parseModel(smartModel);
      return {
        external: [
          levelModel,
          smart,
          quick,
          ...fallbackModels.map((value) => parseModel(value)),
        ],
        local: localModels.map((value) => parseModel(value)),
      };
    }

    /**
     * The completion fallback order. Word and paragraph completions are cheap
     * and frequent, so a recently successful model and local models (free and
     * private) come first unless the effort level is marked paid. Prompt
     * completion is always the paid mode for complex prompts: the stronger
     * external models go first, and local models become the last resort.
     */
    function modelChain(
      mode: CompletionMode,
      paid?: boolean,
    ): CompletionModel[] {
      const { external, local } = chainGroups(effort(), mode);
      const paidFirst = paidFirstFor(mode, paid);
      return uniqueModels(
        paidFirst
          ? [...external, freshPreferred(mode), ...local]
          : [freshPreferred(mode), ...local, ...external],
      );
    }

    /**
     * The deterministic part of the chain, for the cache key: the same
     * candidates in the same order without the recently-preferred model.
     * That model changes after each success, so including it would make
     * every repeat request a cache miss.
     */
    function cacheModelChain(
      mode: CompletionMode,
      paidFirst: boolean,
    ): CompletionModel[] {
      const { external, local } = chainGroups(effort(), mode);
      return uniqueModels(
        paidFirst ? [...external, ...local] : [...local, ...external],
      );
    }

    /**
     * The model chain for the one combine request. It always starts from the
     * combine effort level, and only puts paid external models before the free
     * local ones when the user turned paid combining on (Alt+P).
     */
    function combineModelChain(mode: CompletionMode): CompletionModel[] {
      const { external, local } = chainGroups(combineLevel(), mode);
      // Only the explicit Alt+P toggle turns paid ordering on: the active
      // effort level's own paid flag must not leak into the combine request.
      const paidFirst = combinePaid();
      return uniqueModels(
        paidFirst
          ? [...external, freshPreferred(mode), ...local]
          : [freshPreferred(mode), ...local, ...external],
      );
    }

    function backoffDelay(attempt: number): number {
      return Math.min(60_000, 2_000 * 2 ** Math.max(0, attempt - 1));
    }

    /** Drop a failure once its backoff window has passed, so the next one is a new episode. */
    function expireFailure() {
      if (failure !== undefined && Date.now() >= failure.until)
        failure = undefined;
    }

    function inBackoff(): boolean {
      expireFailure();
      return failure !== undefined;
    }

    function recordFailure(message: string, auto: boolean) {
      expireFailure();
      const attempt = (failure?.attempt ?? 0) + 1;
      const until = Date.now() + backoffDelay(attempt);
      const first = failure === undefined;
      failure = { message, attempt, until };
      if (first) {
        const seconds = Math.round(backoffDelay(attempt) / 1000);
        flash(
          `Completions unavailable: ${shortError(message)} Retrying in ${seconds}s.`,
          true,
          5000,
        );
      }
      if (auto) {
        // A background failure never closes the panel: it shows the error in
        // place when the panel is open, and stays quiet when it is not.
        setPanel((state) =>
          state.open
            ? { ...state, loading: false, error: message }
            : { ...state, loading: false },
        );
      } else {
        setPanel((state) => ({ ...state, loading: false, error: message }));
      }
    }

    function recordSuccess() {
      if (!failure) return;
      failure = undefined;
      flash("Completion model recovered.");
    }

    function shortError(message: string): string {
      const clean = message.replace(/\s+/g, " ").trim();
      return clean.length > 140 ? `${clean.slice(0, 137)}…` : clean;
    }

    /** Rough ETA from the median of the last few requests in this mode. */
    function estimate(mode: CompletionMode): number {
      const samples = durations[mode];
      if (!samples || samples.length === 0) return 1500;
      const sorted = [...samples].sort((a, b) => a - b);
      const middle = sorted.length >> 1;
      return Math.round(
        sorted.length % 2 === 1
          ? sorted[middle]
          : (sorted[middle - 1] + sorted[middle]) / 2,
      );
    }

    function recordDuration(mode: CompletionMode, ms: number) {
      const samples = durations[mode] ?? [];
      samples.push(ms);
      if (samples.length > 5) samples.shift();
      durations[mode] = samples;
    }

    async function request(
      mode: CompletionMode,
      options: {
        auto?: boolean;
        confirmed?: boolean;
        force?: boolean;
        /** Override the model order for this request only. */
        paid?: boolean;
        /** Override how many suggestions this request asks for. */
        count?: number;
        /**
         * The request refreshes an open panel after an edit. Nobody asked for
         * it, so it must not move focus into the prompt box.
         */
        refresh?: boolean;
      } = {},
    ) {
      const target = composer();
      if (!target) return;
      // A subagent's prompt is written by the agent that spawned it: leave it
      // exactly as generated.
      if (subagentSession()) return;
      // The prompt box is the editor in front of the user: when it owns focus,
      // its draft is the text to complete, and a selection in it is the span
      // the suggestions are about. Otherwise the composer text is used.
      const box = untrack(promptBox);
      const boxFocused =
        promptInput !== undefined && focusedElement() === promptInput;
      const text = boxFocused && box ? box.draft : target.text();
      if (!text.trim()) return;
      const span = boxFocused ? selectedSpan() : undefined;
      const selectedText =
        span && span.end <= text.length
          ? text.slice(span.start, span.end)
          : undefined;
      const selection =
        selectedText && selectedText.trim() ? selectedText : undefined;
      const range = selection ? span : undefined;

      const auto = options.auto === true;
      setControlMode(mode);
      if (auto && inBackoff()) return;
      // A new batch supersedes a combine request still in flight.
      combineToken++;
      const models = modelChain(mode, options.paid);
      if (models.length === 0) {
        flash(
          "No completion model configured. Set quickModel or smartModel.",
          true,
        );
        return;
      }

      // A manual request supersedes any pending automatic refresh.
      if (!auto) {
        dismissed = false;
        if (timer) {
          clearTimeout(timer);
          timer = undefined;
        }
      }

      // A manual request brings the prompt box up, focused, with the text
      // the request is running on. It comes before the confirmation so the
      // box is focused there too: Enter and Esc in it serve the confirm.
      // An automatic refresh of a panel that was opened by hand keeps the
      // box but leaves focus where the user is typing.
      if (!auto) openPromptBox(options.refresh !== true);

      // A manual prompt completion rewrites the whole prompt, so ask first:
      // a paid level confirms the spend, a free level offers paid models for
      // this one request. Both let the user pick the batch size.
      // This comes before the cache: a cached batch is only served once the
      // request is confirmed, so a repeated completion still asks instead of
      // silently replaying the last answer.
      // Automatic refreshes never prompt: they are not new user actions.
      if (mode === "prompt" && !auto && options.confirmed !== true) {
        inFlight?.abort();
        inFlight = undefined;
        // A result from the interrupted request must not replace the prompt.
        sequence++;
        const paid = effort().paid === true;
        // The batch size is per chat: a pending choice from an earlier
        // confirmation in this chat is reused, another chat keeps its own.
        setConfirmCount(confirmCount() ?? countFor());
        setBrowsePage(0);
        setReady(undefined);
        setPanel({
          open: true,
          mode,
          auto,
          loading: false,
          suggestions: [],
          index: undefined,
          selected: [],
          base: text,
          selection: range,
          confirm: true,
          confirmPaid: !paid,
          discarded: [],
        });
        return;
      }

      const count = auto ? 1 : (options.count ?? countFor());
      // Continuous mode evolves an existing suggestion: give the model the
      // suggestions the user is already looking at as extra context.
      const previous = untrack(panel).suggestions.slice(0, 3);
      const hint =
        auto && continuous() && previous.length > 0
          ? previous.join("\n---\n")
          : undefined;
      const context = conversationContext(text);
      const settings = cacheSettings(mode, count, hint, options.paid, context);
      const key = cacheKey(text, settings);
      // The selected context is decided server-side, so a compacted request
      // cannot be keyed by it: bypass the cache rather than risk serving a
      // batch generated from a different context.
      const compactionActive =
        contextCompactionEnabled() &&
        text.length > contextCompactionThreshold();
      // A selection is not part of the cache key: the same text with another
      // span is a different request, so bypass the cache rather than risk
      // serving a batch generated for a different span.
      const selectionActive = range !== undefined;

      // This request supersedes everything older: an in-flight completion
      // was for the discarded text and must not answer for the new one.
      const ticket = ++sequence;
      inFlight?.abort();
      inFlight = undefined;
      const askedAt = Date.now();

      // A cached batch answers before any spinner or model call. The remote
      // store is consulted from medium effort upward, behind the same exact
      // prompt and settings check.
      if (options.force !== true && !compactionActive && !selectionActive) {
        const local = freshCacheEntry(key);
        if (local && serveCache(local, mode, auto, text)) return;
        if (remoteCacheEnabled()) {
          const remote = await remoteCacheLookup(text, settings);
          // The source may have changed while the remote store answered: the
          // box draft when it owns focus, the composer text otherwise.
          const latestBox = untrack(promptBox);
          const stillFocused =
            promptInput !== undefined && focusedElement() === promptInput;
          const current =
            stillFocused && latestBox
              ? latestBox.draft
              : (composer()?.text() ?? "");
          if (ticket !== sequence || current !== text) return;
          if (
            remote &&
            serveCache(remote, mode, auto, text, Date.now() - askedAt)
          ) {
            cache.set(key, remote);
            return;
          }
        }
      }

      const controller = new AbortController();
      inFlight = controller;
      const id = ++sequence;
      const startedAt = Date.now();
      const eta = estimate(mode);
      // A new batch starts on its first page and ends any pending send.
      setBrowsePage(0);
      setReady(undefined);
      setPanel({
        open: true,
        mode,
        auto,
        loading: true,
        suggestions: [],
        index: undefined,
        selected: [],
        base: text,
        selection: range,
        startedAt,
        eta,
        duration: undefined,
        cached: false,
        discarded: [],
      });

      // Word mode gets an instant dictionary hint: aspell answers in
      // milliseconds while the model batch takes seconds, and the batch
      // replaces the hint when it arrives.
      if (mode === "word") requestHint(text, id);

      try {
        // `model` mirrors the primary candidate for older server parts.
        const input: CompletionInput = {
          mode,
          text,
          selection,
          count,
          hint,
          context,
          terse: terse(),
          models,
          model: models[0],
          vale: {
            enabled: valeEnabled(),
            config: valeConfig().trim() || undefined,
            style: valeStyle(),
          },
          harper: { enabled: harperEnabled() },
          proselint: { enabled: proselintEnabled() },
          contextCompaction: {
            enabled: contextCompactionEnabled(),
            threshold: contextCompactionThreshold(),
          },
        };
        const result = (await ctx.client.rpc(Complete).complete(input, {
          signal: controller.signal,
        })) as CompletionOutput;
        if (id !== sequence) return;
        const duration = Date.now() - startedAt;
        recordDuration(mode, duration);
        if (result?.model)
          preferred[mode] = { model: result.model, at: Date.now() };
        recordSuccess();
        // The style pass could not run or could not be repaired; say so
        // instead of silently returning unchecked suggestions.
        const notice =
          typeof result?.notice === "string" && result.notice
            ? result.notice
            : undefined;
        if (notice) flash(notice, true, 6000);
        const suggestions = Array.isArray(result?.suggestions)
          ? result.suggestions.filter(
              (suggestion) =>
                typeof suggestion === "string" && suggestion.trim().length > 0,
            )
          : [];
        // Every successful batch is cached for the prompt that was asked.
        const entry: CacheEntry = {
          prompt: normalizePrompt(text),
          settings,
          suggestions,
          model: result?.model,
          notice,
          at: Date.now(),
        };
        if (!compactionActive && !selectionActive) {
          cache.set(key, entry);
          remoteCachePut(entry);
        }
        setPanel((state) => ({
          ...state,
          loading: false,
          suggestions,
          index: undefined,
          // A manual request always answers: an empty result shows
          // "No results" instead of silently closing the panel.
          // Keep the panel visible once it is open: empty results render a
          // "No results" row instead of closing it.
          open: suggestions.length > 0 || !auto || state.open,
          model: result?.model ?? state.model,
          duration,
          slow: duration > eta,
          eta: undefined,
          cached: false,
        }));
      } catch (error) {
        // An aborted or superseded request is not a failure.
        if (id !== sequence || controller.signal.aborted) return;
        recordFailure(errorText(error), auto);
      } finally {
        if (inFlight === controller) inFlight = undefined;
      }
    }

    /** Mark or unmark a suggestion for multi-select. */
    function toggleSelected(index = untrack(panel).index) {
      if (index === undefined) return;
      setPanel((state) => {
        if (!state.suggestions[index]) return state;
        const selected = state.selected.includes(index)
          ? state.selected.filter((item) => item !== index)
          : [...state.selected, index];
        // Marking a card also makes it the active one, so Enter can act on it.
        return { ...state, selected, index };
      });
      syncPage();
    }

    /** Esc on a multi-selection: drop every mark, keep the batch. */
    function clearSelection() {
      setPanel((state) =>
        state.selected.length === 0 ? state : { ...state, selected: [] },
      );
    }

    /**
     * + and - on a multi-selection: mark the next unmarked suggestion, or
     * unmark the one marked last.
     */
    function adjustSelection(delta: number) {
      const state = untrack(panel);
      if (delta > 0) {
        const next = visibleIndices(state).find(
          (index) => !state.selected.includes(index),
        );
        if (next !== undefined) toggleSelected(next);
        return;
      }
      const last = state.selected[state.selected.length - 1];
      if (last !== undefined) toggleSelected(last);
    }

    function isSelected(index: number): boolean {
      return panel().selected.includes(index);
    }

    /**
     * Merge the marked suggestions with one model request and put the answer
     * in the prompt box, where it waits for an explicit send. Falls back to
     * the local distinct-delta merge when no model is available or the
     * request fails.
     */
    async function acceptCombined(
      state: PanelState,
      target: NonNullable<ReturnType<typeof composer>>,
    ) {
      const selected = state.selected
        .map((item) => state.suggestions[item])
        .filter((item): item is string => typeof item === "string");
      const local = combineSuggestions(state.base, selected);
      const startedAt = Date.now();
      const apply = (text: string) => {
        recordFeedback(
          "combine",
          state,
          text,
          state.selected[0] ?? state.index,
        );
        // Combining ends the multi-selection: no marks, no active card, and
        // the one-shot paid combine toggle back off.
        setCombinePaid(false);
        const duration = Date.now() - startedAt;
        // A combined answer for a selected span replaces that span in the
        // box, exactly like a single suggestion, and keeps the box's Undo.
        // The batch was made for that span, so it goes with it.
        if (state.selection && applyToPromptBox(text, state.selection)) {
          const draft = untrack(promptBox)?.draft ?? text;
          const start = Math.min(state.selection.start, draft.length);
          setReady({
            kind: "combined",
            count: selected.length,
            draft,
            added: { start, end: start + text.length },
          });
          setPanel((now) => ({
            ...now,
            loading: false,
            combining: false,
            duration,
            suggestions: [],
            selected: [],
            index: undefined,
            cached: false,
            confirm: false,
            confirmAccept: undefined,
            selection: undefined,
            discarded: [],
          }));
          return;
        }
        // The combined text lands in the prompt box, one Undo away from the
        // text it replaced, and waits there: nothing reaches the composer
        // until the user sends it.
        if (replacePromptDraft(text)) {
          setReady({ kind: "combined", count: selected.length, draft: text });
          setPanel((now) => ({
            ...now,
            loading: false,
            combining: false,
            error: undefined,
            duration,
            selected: [],
            index: undefined,
            cached: false,
            confirm: false,
            confirmAccept: undefined,
          }));
          return;
        }
        // No prompt box to hold it: write the composer directly, as before.
        suppressText = text;
        target.setText(text);
        target.focus();
        closePanel();
      };
      const models = combineModelChain(state.mode);
      if (models.length === 0) {
        apply(local);
        return;
      }
      const token = ++combineToken;
      setPanel((now) => ({
        ...now,
        loading: true,
        combining: true,
        stopped: false,
        error: undefined,
        startedAt,
        eta: undefined,
        duration: undefined,
      }));
      try {
        const result = (await ctx.client.rpc(Complete).complete({
          mode: state.mode,
          text: state.base,
          count: 1,
          hint: selected.join("\n---\n"),
          context: conversationContext(state.base),
          terse: terse(),
          models,
          model: models[0],
          vale: {
            enabled: valeEnabled(),
            config: valeConfig().trim() || undefined,
            style: valeStyle(),
          },
          harper: { enabled: harperEnabled() },
          proselint: { enabled: proselintEnabled() },
          contextCompaction: {
            enabled: contextCompactionEnabled(),
            threshold: contextCompactionThreshold(),
          },
        })) as CompletionOutput;
        if (token !== combineToken) return;
        const combined = Array.isArray(result?.suggestions)
          ? result.suggestions.find(
              (suggestion) =>
                typeof suggestion === "string" && suggestion.trim().length > 0,
            )
          : undefined;
        apply(combined ?? local);
      } catch {
        if (token !== combineToken) return;
        apply(local);
      }
    }

    /**
     * Change how many suggestions the pending prompt confirmation asks for.
     * Clamped to the contract's 1..6, and a no-op when no confirm is pending.
     * The choice is remembered per chat: the next confirmation there starts
     * from it, and another chat keeps its own.
     */
    function adjustConfirmCount(delta: number) {
      const state = untrack(panel);
      if (!state.confirm) return;
      const current = confirmCount() ?? countFor();
      const next = Math.max(1, Math.min(6, current + delta));
      if (next !== current) setConfirmCount(next);
    }

    /** Run the prompt completion the confirmation is waiting on. */
    function confirmRequest(paid?: boolean) {
      const state = untrack(panel);
      if (!state.confirm) return;
      const count = confirmCount() ?? countFor();
      // The chosen batch size is one-shot, as before: the next confirmation
      // in this chat starts from the configured default again.
      setConfirmCount(undefined);
      if (state.confirmPaid) {
        // Enter takes paid models, Esc keeps the current chain; neither
        // changes the session effort, and both honour the chosen count.
        void request(state.mode, {
          auto: state.auto,
          confirmed: true,
          paid,
          count,
        });
        return;
      }
      // Enter on a paid level keeps the paid-first order but still honours
      // the chosen count.
      void request(state.mode, {
        auto: state.auto,
        confirmed: true,
        count,
      });
    }

    /**
     * Open the Accept/Discard box for a suggestion. Nothing is applied until
     * the box is accepted, so a stray Enter or click cannot rewrite the
     * prompt.
     */
    function openConfirm(index: number) {
      const state = untrack(panel);
      if (!state.suggestions[index] || state.discarded.includes(index)) return;
      setPanel((now) => ({ ...now, index, confirmAccept: index }));
      syncPage();
    }

    /** Apply what the Accept/Discard box is asking about. */
    function applyPending() {
      const state = untrack(panel);
      const index = state.confirmAccept;
      if (index === undefined) return;
      const target = composer();
      if (!target) return;
      const suggestion = state.suggestions[index];
      if (!suggestion) return;
      recordFeedback("accept", state, suggestion, index);
      // A suggestion made for a selected span goes back into the box, over
      // that span, so the box's own Undo (and Ctrl+Z) can take it back. The
      // panel stays open for exactly that: closing it would drop the undo.
      if (state.selection && applyToPromptBox(suggestion, state.selection)) {
        const draft = untrack(promptBox)?.draft ?? suggestion;
        const start = Math.min(state.selection.start, draft.length);
        // The box now holds the accepted text: offer Undo and the send.
        setReady({
          kind: "added",
          draft,
          added: { start, end: start + suggestion.length },
        });
        setPanel((now) => ({
          ...now,
          suggestions: [],
          selected: [],
          index: undefined,
          discarded: [],
          confirmAccept: undefined,
          selection: undefined,
          cached: false,
        }));
        return;
      }
      suppressText = suggestion;
      target.setText(suggestion);
      target.focus();
      closePanel();
    }

    /**
     * Drop the pending suggestion: record the skip, hide the card for the rest
     * of the batch and move the active card to the next one on screen. The
     * panel stays open; an emptied batch shows the No results state.
     */
    function discardPending() {
      const state = untrack(panel);
      const index = state.confirmAccept;
      if (index === undefined) return;
      recordFeedback("skip", state, state.suggestions[index], index);
      setPanel((now) => {
        const remaining = visibleIndices(now).filter((item) => item !== index);
        const next =
          remaining.find((item) => item > index) ??
          remaining[remaining.length - 1] ??
          0;
        return {
          ...now,
          confirmAccept: undefined,
          discarded: [...now.discarded, index],
          selected: now.selected.filter((item) => item !== index),
          index: next,
        };
      });
      syncPage();
    }

    function accept() {
      const state = untrack(panel);
      // Enter in the preview editor adds its text to the prompt box.
      if (untrack(editor)) {
        addFromEditor();
        return;
      }
      if (state.confirm) {
        confirmRequest(state.confirmPaid ? true : undefined);
        return;
      }
      // Enter on the open box applies it; the box is the only way through.
      if (state.confirmAccept !== undefined) {
        applyPending();
        return;
      }
      // A combine is in flight: Enter waits for its answer.
      if (state.combining) return;
      // Two or more marks: the bar already asks, so Enter combines them.
      if (state.selected.length > 1) {
        const target = composer();
        if (target) void acceptCombined(state, target);
        return;
      }
      // A combined or added prompt is waiting: Enter hands it over.
      if (untrack(readyState)) {
        sendPrompt();
        return;
      }
      // Nothing is selected yet: let the user pick a card first.
      const index = state.index;
      if (index === undefined) return;
      const suggestion = state.suggestions[index];
      if (!suggestion) return;
      if (!composer()) return;
      openConfirm(index);
    }

    function select(index: number) {
      setPanel((state) => ({ ...state, index }));
      syncPage();
    }

    /** How many pages the suggestions on screen take. */
    function pageCount(state: PanelState = panel()): number {
      return Math.max(1, Math.ceil(visibleIndices(state).length / pageSize()));
    }

    /**
     * The page on screen: the active card's page, else the one the user
     * flipped to. A fresh batch has no active card, so it can be browsed
     * without picking anything.
     */
    function currentPage(state: PanelState = panel()): number {
      const visible = visibleIndices(state);
      const at = state.index === undefined ? -1 : visible.indexOf(state.index);
      if (at >= 0) return Math.floor(at / pageSize());
      return Math.max(0, Math.min(browsePage(), pageCount(state) - 1));
    }

    /** The suggestion indices on the current page. */
    function pageIndices(state: PanelState = panel()): number[] {
      const size = pageSize();
      const from = currentPage(state) * size;
      return visibleIndices(state).slice(from, from + size);
    }

    /** Remember the page on screen, so it stays put if the card is unpicked. */
    function syncPage() {
      setBrowsePage(untrack(() => currentPage()));
    }

    /**
     * Go to the previous or next page. An active card moves with the page
     * and keeps its row; with nothing active only the page flips.
     */
    function flipPage(delta: number) {
      const state = untrack(panel);
      const visible = visibleIndices(state);
      if (visible.length === 0) return;
      if (state.index !== undefined && visible.includes(state.index)) {
        move(delta * untrack(pageSize));
        return;
      }
      const last = untrack(() => pageCount(state)) - 1;
      const page = untrack(() => currentPage(state));
      setBrowsePage(Math.max(0, Math.min(last, page + delta)));
    }

    /** Count the rows that fit in the list; without layout keep the default. */
    function measurePage() {
      const height = cardsElement?.clientHeight ?? 0;
      if (height <= 0) return;
      const size = Math.max(
        1,
        Math.floor((height + ROW_GAP) / (ROW_HEIGHT + ROW_GAP)),
      );
      if (size === untrack(pageSize)) return;
      // Keep the first row of the page on screen when the page size changes.
      const first = untrack(() => currentPage()) * untrack(pageSize);
      setPageSize(size);
      setBrowsePage(Math.floor(first / size));
    }

    function cycle(delta: number) {
      setPanel((state) => {
        const visible = visibleIndices(state);
        if (visible.length === 0) return state;
        const at =
          state.index === undefined ? -1 : visible.indexOf(state.index);
        // From the unselected state, forward picks the first card of the
        // page on screen (the recommended one on page 1) and backward picks
        // its last; later presses wrap through the whole batch as before.
        // Moving on also closes an open Accept/Discard box: it asked about
        // the card that is no longer active.
        if (at < 0) {
          const shown = pageIndices(state);
          const index = delta > 0 ? shown[0] : shown[shown.length - 1];
          return { ...state, index, confirmAccept: undefined };
        }
        const index = visible[(at + delta + visible.length) % visible.length];
        return { ...state, index, confirmAccept: undefined };
      });
      syncPage();
    }

    /** Move the selection by `delta`, clamped to the first and last suggestion. */
    function move(delta: number) {
      setPanel((state) => {
        const visible = visibleIndices(state);
        if (visible.length === 0) return state;
        const at =
          state.index === undefined ? -1 : visible.indexOf(state.index);
        // The first move from the unselected state picks the first card of
        // the page on screen going forward and its last going backward.
        if (at < 0) {
          const shown = pageIndices(state);
          const index = delta > 0 ? shown[0] : shown[shown.length - 1];
          return { ...state, index };
        }
        const position = Math.max(0, Math.min(visible.length - 1, at + delta));
        const index = visible[position];
        return index === state.index ? state : { ...state, index };
      });
      // The page follows the active card, so it is always on screen.
      syncPage();
    }

    /** The no-results actions: try the next completion mode. */
    function cycleMode() {
      const modes: CompletionMode[] = ["word", "paragraph", "prompt"];
      const state = untrack(panel);
      const at = modes.indexOf(state.open ? state.mode : untrack(controlMode));
      changeMode(modes[(at + 1) % modes.length]);
    }

    function regenerate() {
      const state = untrack(panel);
      if (!state.open && !state.error) return;
      recordFeedback(
        "regenerate",
        state,
        state.index === undefined ? undefined : state.suggestions[state.index],
      );
      // An explicit retry asks the model again instead of replaying the cache.
      void request(state.mode, { auto: state.auto, force: true });
    }

    function changeEffort(delta: number) {
      setEffortTouched(true);
      const next = Math.max(
        0,
        Math.min(effortLevels.length - 1, effortIndex() + delta),
      );
      if (next === effortIndex()) {
        flash(
          `Effort: ${effort().name} (${delta > 0 ? "maximum" : "minimum"})`,
        );
        return;
      }
      setEffortIndex(next);
      clearCache();
      // The desired model changed, so forget which fallback answered last.
      for (const mode of Object.keys(preferred) as CompletionMode[])
        delete preferred[mode];
      const level = effortLevels[next];
      flash(
        `Effort: ${level.name}${level.count ? ` · ${level.count} suggestions` : ""}`,
      );
      const state = untrack(panel);
      if (state.open) void request(state.mode, { auto: state.auto });
    }

    /** Pick an effort level directly (pill or settings) and drop stale batches. */
    function selectEffort(index: number) {
      if (index === effortIndex()) return;
      setEffortIndex(index);
      clearCache();
    }

    function toggleContinuous() {
      setContinuous((value) => !value);
      dismissed = false;
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      if (continuous() && !effortTouched()) {
        const index = effortLevels.findIndex(
          (level) => level.name === continuousEffortName,
        );
        if (index >= 0 && index !== effortIndex()) {
          setEffortIndex(index);
          clearCache();
          for (const mode of Object.keys(preferred) as CompletionMode[])
            delete preferred[mode];
        }
      }
      flash(`Continuous mode ${continuous() ? "on" : "off"}`);
    }

    /** Only replace text when the caret is at the end, so a space never jumps the cursor. */
    function cursorAtEnd(): boolean {
      if (typeof document === "undefined") return true;
      const active = document.activeElement;
      if (!active) return true;
      if (
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLInputElement
      ) {
        return (
          active.selectionStart === active.value.length &&
          active.selectionEnd === active.value.length
        );
      }
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return true;
      if (!selection.isCollapsed) return false;
      const range = selection.getRangeAt(0);
      if (!active.contains(range.endContainer)) return true;
      // Compare against the remaining contents, not the editor's end
      // boundary: in a contenteditable the caret sits inside a text node,
      // which never compares equal to the element's own end boundary.
      const rest = document.createRange();
      rest.selectNodeContents(active);
      rest.setStart(range.endContainer, range.endOffset);
      return rest.toString().trim() === "";
    }

    const PUNCTUATION = new Set([",", ".", ";", ":", "!", "?"]);

    /** The end of a word: letters and combining marks in any script, plus inner apostrophes. */
    const WORD_END = /[\p{L}\p{M}'’-]+$/u;

    /** The focused element, piercing shadow roots as the host's own focus code does. */
    function focusedElement(): HTMLElement | undefined {
      if (typeof document === "undefined") return undefined;
      let active: Element | null = document.activeElement;
      while (active instanceof HTMLElement && active.shadowRoot?.activeElement)
        active = active.shadowRoot.activeElement;
      return active instanceof HTMLElement ? active : undefined;
    }

    function activeEditor(): HTMLElement | undefined {
      const active = focusedElement();
      if (!active) return undefined;
      if (
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLInputElement
      )
        return active;
      if (active.isContentEditable) return active;
      return undefined;
    }

    function editorValue(element: HTMLElement): string | undefined {
      if (
        element instanceof HTMLTextAreaElement ||
        element instanceof HTMLInputElement
      )
        return element.value;
      return element.innerText ?? element.textContent ?? undefined;
    }

    /**
     * The composer API reports focus unreliably in the desktop app, so also
     * accept the case where the focused DOM editor holds the composer text.
     */
    function composerIsActive(
      target: NonNullable<ReturnType<typeof composer>>,
    ): boolean {
      if (target.focused()) return true;
      const active = activeEditor();
      if (!active) return false;
      const value = editorValue(active);
      return value !== undefined && value.trimEnd() === target.text().trimEnd();
    }

    /**
     * Whether the prompt context owns a key event. The host hands modified
     * keys to a focused text field instead of running its keymap, so while an
     * editor has focus the plugin has to serve its own chords or they do
     * nothing. `composerIsActive` alone is not enough: the composer API
     * misreports focus, and the editor's DOM text carries decorations
     * (mentions, attachments) that the composer text leaves out.
     */
    function promptOwnsKey(
      target: NonNullable<ReturnType<typeof composer>>,
    ): boolean {
      return composerIsActive(target) || activeEditor() !== undefined;
    }

    function correctionTarget():
      | { target: NonNullable<ReturnType<typeof composer>>; text: string }
      | undefined {
      const target = composer();
      if (!target || !composerIsActive(target)) return undefined;
      const text = target.text();
      if (!text || /\s$/.test(text)) return undefined;
      if (!WORD_END.test(text)) return undefined;
      if (!cursorAtEnd()) return undefined;
      return { target, text };
    }

    async function correctOnServer(text: string): Promise<string | undefined> {
      try {
        const result = (await ctx.client.rpc(Complete).correct({
          text,
          lang,
          mapOnly: mapOnly(),
          enabled: autocorrectEnabled(),
        })) as CorrectOutput;
        return typeof result?.text === "string" ? result.text : undefined;
      } catch {
        return undefined;
      }
    }

    /** Server word fixes, including misses, so each word is asked about once. */
    const corrections = new Map<string, string | undefined>();

    function cacheCorrection(word: string, fixed: string | undefined) {
      if (!corrections.has(word) && corrections.size >= 200) {
        const oldest = corrections.keys().next().value;
        if (oldest !== undefined) corrections.delete(oldest);
      }
      corrections.set(word, fixed);
    }

    /**
     * Correct the last word when the user finishes it with a space or
     * punctuation. The local typo map applies synchronously; when it has no
     * answer the server's dictionary is asked, and the result is applied only
     * if the text has not changed in the meantime.
     */
    function applyCorrection(key: string, event?: KeyboardEvent) {
      if (!autocorrectEnabled()) return;
      if (subagentSession()) return;
      const generation = correctionGeneration;
      const found = correctionTarget();
      if (!found) return;
      const { target, text } = found;
      const wordStart = text.search(WORD_END);
      const word = wordStart >= 0 ? text.slice(wordStart) : "";
      // A word the user undid stays as typed for the rest of the session.
      if (word && suppressedWords.has(wordKey(word))) return;
      const corrected = autocorrectText(text, {
        allow,
        lang,
        mapOnly: mapOnly(),
        skip: suppressedWords,
      });
      if (corrected !== text) {
        event?.preventDefault();
        event?.stopPropagation();
        const after = corrected + key;
        suppressText = after;
        pendingCorrection = {
          before: text,
          after,
          words: changedWords(text, corrected),
        };
        showFix(wordChanges(text, corrected), after, keptCode(text));
        target.setText(after);
        // The panel is sticky: a correction does not close it. The next edit
        // refreshes the batch if it is still open.
        return;
      }
      if (!word) return;
      // The word is code (an inline span or fence): the server may not know
      // that, so never apply its answer here either.
      if (inCode(text, wordStart, wordStart + word.length)) return;
      const applyWord = (fixedWord: string | undefined) => {
        // The answer may arrive after the switch was turned off or the chat
        // changed: never apply it then.
        if (!autocorrectEnabled() || generation !== correctionGeneration)
          return;
        if (!fixedWord || fixedWord === word) return;
        const current = composer();
        if (!current) return;
        const now = current.text();
        if (!now.startsWith(text.slice(0, wordStart) + word)) return;
        const next =
          now.slice(0, wordStart) +
          fixedWord +
          now.slice(wordStart + word.length);
        suppressText = next;
        pendingCorrection = {
          before: text,
          after: next,
          words: [wordKey(word)],
        };
        showFix([{ from: word, to: fixedWord }], next, keptCode(text));
        current.setText(next);
      };
      if (corrections.has(word)) {
        applyWord(corrections.get(word));
        return;
      }
      void correctOnServer(text).then((fixed) => {
        if (fixed === undefined) return;
        if (!autocorrectEnabled() || generation !== correctionGeneration)
          return;
        const fixedWord = WORD_END.exec(fixed)?.[0];
        cacheCorrection(word, fixedWord);
        applyWord(fixedWord);
      });
    }

    /**
     * Backspace or Ctrl+Z right after an automatic correction puts back exactly
     * what was typed, and remembers the changed words for the session.
     */
    function undoCorrection(event: KeyboardEvent): boolean {
      const pending = pendingCorrection;
      if (!pending) return false;
      const target = composer();
      if (!target || !composerIsActive(target)) return false;
      if (target.text() !== pending.after || !cursorAtEnd()) {
        pendingCorrection = undefined;
        return false;
      }
      event.preventDefault();
      event.stopPropagation();
      for (const word of pending.words) {
        suppressedWords.add(word);
        // Persist the rejection: the server reads the same file, so the word
        // is also left alone on send and in later sessions.
        addRejectedWord(rejectedPath, word);
      }
      pendingCorrection = undefined;
      suppressText = pending.before;
      target.setText(pending.before);
      return true;
    }

    /**
     * The space bar, whatever the active layout reports. `code` is the
     * physical key and survives a non-Latin layout; `key` is the character,
     * which an AltGr-style chord (Ctrl+Alt on X11 and Wayland) can turn into a
     * no-break space. Either one identifies the chord.
     */
    function isSpaceKey(event: KeyboardEvent): boolean {
      if (event.code === "Space") return true;
      const key = event.key;
      if (key === " " || key === "Spacebar") return true;
      // U+00A0, the no-break space an AltGr-style chord can produce.
      return key.length === 1 && key.codePointAt(0) === 0xa0;
    }

    /** The mode a Ctrl+Space chord's modifiers ask for. */
    function modeOf(event: KeyboardEvent): CompletionMode {
      if (event.altKey) return "prompt";
      if (event.shiftKey) return "paragraph";
      return "word";
    }

    /**
     * Run a mode command from the host. The DOM listener serves the chord
     * first and marks it handled, so this only runs from the palette or when
     * the host wins the key, and then the chord's modifiers choose the mode.
     */
    function requestFromCommand(fallback: CompletionMode) {
      const chord = chordMode;
      chordMode = undefined;
      if (Date.now() - modeHandledAt < 250) return;
      const mode = chord && Date.now() - chord.at < 250 ? chord.mode : fallback;
      void request(mode);
    }

    /**
     * The keys the panel serves while the prompt box has focus. A manual
     * request focuses the box by itself, so the keys the bar and the legend
     * name must keep working from there:
     *
     * - `+` / `-` change the count a confirmation asks for, and grow or
     *   shrink a multi-selection. Both are questions the bar is asking; the
     *   box's Enter and Esc already answer them.
     * - The arrows select and page the suggestions until the user takes the
     *   box up (types, clicks or selects in it). After that they move its
     *   caret, like any other key typed there.
     *
     * Returns true when the key was served.
     */
    function boxPanelKey(event: KeyboardEvent): boolean {
      if (event.ctrlKey || event.metaKey || event.altKey) return false;
      const key = event.key;
      const state = untrack(panel);
      const delta =
        key === "+" || key === "=" ? 1 : key === "-" || key === "_" ? -1 : 0;
      if (delta !== 0) {
        if (state.confirm) {
          adjustConfirmCount(delta);
          return true;
        }
        if (
          !state.loading &&
          state.confirmAccept === undefined &&
          state.selected.length > 1
        ) {
          adjustSelection(delta);
          return true;
        }
        return false;
      }
      if (
        event.shiftKey ||
        (key !== "ArrowDown" &&
          key !== "ArrowUp" &&
          key !== "ArrowLeft" &&
          key !== "ArrowRight")
      )
        return false;
      if (
        !state.open ||
        state.confirm ||
        state.confirmAccept !== undefined ||
        visibleIndices(state).length === 0
      )
        return false;
      const box = untrack(promptBox);
      if (!box || box.touched) return false;
      if (key === "ArrowDown") move(1);
      else if (key === "ArrowUp") move(-1);
      else if (key === "ArrowRight") flipPage(1);
      else flipPage(-1);
      return true;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229)
        return;
      // Keys typed in the prompt box belong to it: Enter replaces the prompt
      // and Esc discards it (its own handler does that), and everything else
      // is typing. The exceptions are the panel keys in boxPanelKey.
      if (
        promptInput !== undefined &&
        event.target instanceof Node &&
        promptInput.contains(event.target)
      ) {
        if (boxPanelKey(event)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      // The preview editor owns its keys too. Enter and Esc are served here,
      // on `window`, before the host keymap can run the commands bound to
      // them; Shift+Enter and everything else is plain typing.
      if (
        editorInput !== undefined &&
        event.target instanceof Node &&
        editorInput.contains(event.target)
      ) {
        const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
        if (event.key === "Enter" && plain && !event.shiftKey) {
          event.preventDefault();
          event.stopPropagation();
          if (event.repeat) return;
          enterHandledAt = Date.now();
          addFromEditor();
        } else if (event.key === "Escape" && plain) {
          event.preventDefault();
          event.stopPropagation();
          escapeHandledAt = Date.now();
          discardEditor();
        }
        return;
      }
      // A key outside the box means the user moved on: stop trying to give it
      // focus. The key that launches the box starts fresh retries below.
      if (promptFocus) stopPromptFocus();
      const key = event.key;
      // While a prompt confirmation asks for a batch size, + and - change
      // it without touching the composer text.
      {
        const state = untrack(panel);
        if (
          state.confirm &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey
        ) {
          if (key === "+" || key === "=") {
            event.preventDefault();
            event.stopPropagation();
            adjustConfirmCount(1);
            return;
          }
          if (key === "-" || key === "_") {
            event.preventDefault();
            event.stopPropagation();
            adjustConfirmCount(-1);
            return;
          }
        }
        // While two or more suggestions are marked, + and - grow and shrink
        // the multi-selection the same way. Only while the composer has the
        // keyboard: a + typed into some other field is not ours.
        const owner = composer();
        if (
          owner !== undefined &&
          composerIsActive(owner) &&
          !state.confirm &&
          !state.loading &&
          state.confirmAccept === undefined &&
          state.selected.length > 1 &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey
        ) {
          if (key === "+" || key === "=") {
            event.preventDefault();
            event.stopPropagation();
            adjustSelection(1);
            return;
          }
          if (key === "-" || key === "_") {
            event.preventDefault();
            event.stopPropagation();
            adjustSelection(-1);
            return;
          }
        }
      }
      // Undo an automatic correction right after it happened. Backspace is the
      // habit on phones; Ctrl+Z (Cmd+Z) is the habit on a keyboard.
      const undo =
        key === "Backspace" ||
        ((event.ctrlKey || event.metaKey) &&
          !event.shiftKey &&
          !event.altKey &&
          key.toLowerCase() === "z");
      if (undo && undoCorrection(event)) return;
      // Ctrl+Z on a combined or added prompt restores the box's previous
      // text, wherever the focus is.
      if (undo && key !== "Backspace" && untrack(readyState)) {
        event.preventDefault();
        event.stopPropagation();
        undoPromptEdit();
        return;
      }
      // The host owns Alt+., so the effort chord also accepts the shifted
      // variants (Alt+Shift+. / Alt+Shift+,) which arrive as > and <.
      if (
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        (key === "." || key === "," || key === ">" || key === "<")
      ) {
        const target = composer();
        if (!target || !promptOwnsKey(target)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        effortHandledAt = Date.now();
        changeEffort(key === "." || key === ">" ? 1 : -1);
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) {
        // Multi-select: Ctrl/Cmd+Shift+Enter marks the active card without
        // breaking typing. Plain Enter still accepts.
        if (
          (event.ctrlKey || event.metaKey) &&
          event.shiftKey &&
          key === "Enter"
        ) {
          const state = untrack(panel);
          if (!state.open || state.suggestions.length === 0) return;
          const target = composer();
          if (!target || !composerIsActive(target)) return;
          event.preventDefault();
          event.stopPropagation();
          if (event.repeat) return;
          toggleHandledAt = Date.now();
          toggleSelected();
          return;
        }
        // Serve the mode chords here: this listener is on `window`, so it runs
        // before the host's keymap, whose root is `document.documentElement`.
        // The chord is recorded either way, so a host command that still fires
        // can tell Ctrl+Shift+Space from Ctrl+Space.
        if (event.ctrlKey && !event.metaKey && isSpaceKey(event)) {
          const mode = modeOf(event);
          chordMode = { mode, at: Date.now() };
          const target = composer();
          if (!target || !promptOwnsKey(target)) return;
          event.preventDefault();
          event.stopPropagation();
          if (event.repeat) return;
          modeHandledAt = Date.now();
          void request(mode);
        }
        return;
      }
      if (
        !event.shiftKey &&
        (key === "ArrowDown" ||
          key === "ArrowUp" ||
          key === "ArrowLeft" ||
          key === "ArrowRight")
      ) {
        const state = untrack(panel);
        if (
          !state.open ||
          state.confirm ||
          state.confirmAccept !== undefined ||
          state.suggestions.length === 0
        )
          return;
        const target = composer();
        if (!target || !composerIsActive(target)) return;
        // Keep the host from moving the caret or acting on the arrows too.
        event.preventDefault();
        event.stopPropagation();
        // Repeats are welcome here: holding the key walks the list, and the
        // clamped move stops at the ends.
        if (key === "ArrowDown") move(1);
        else if (key === "ArrowUp") move(-1);
        else if (key === "ArrowRight") flipPage(1);
        else flipPage(-1);
        return;
      }
      if (key !== " " && !PUNCTUATION.has(key)) return;
      if (coarsePointer && !autocorrectTouch()) return;
      applyCorrection(key, event);
    }

    // `window` is the first node of the capture phase, so this runs before the
    // host's keymap listener on `document.documentElement` and before the
    // composer's own handlers.
    const keyTarget: EventTarget | undefined =
      typeof window !== "undefined"
        ? window
        : typeof document !== "undefined"
          ? document
          : undefined;
    keyTarget?.addEventListener("keydown", onKeyDown as EventListener, true);

    /**
     * A click outside the panel dismisses it, recording the active suggestion
     * as skipped. Clicks inside the panel keep it open.
     */
    function onPointerDown(event: PointerEvent) {
      // A click is the user choosing where focus belongs: stop the retries.
      stopPromptFocus();
      const state = untrack(panel);
      if (!state.open || state.suggestions.length === 0) return;
      // An open preview editor holds unsaved text: a click away keeps it.
      if (untrack(editor) !== undefined) return;
      const target = event.target;
      if (
        panelElement &&
        target instanceof Node &&
        panelElement.contains(target)
      )
        return;
      dismissPanel();
    }

    if (typeof document !== "undefined") {
      document.addEventListener("pointerdown", onPointerDown, true);
    }

    const command = (item: () => CommandItem) => ctx.add(Command, item);

    command(() => ({
      id: "complete-word",
      title: "Complete word",
      section: "prompt",
      bind: "ctrl+space",
      editable: true,
      run: () => requestFromCommand("word"),
    }));

    command(() => ({
      id: "complete-paragraph",
      title: "Complete paragraph",
      section: "prompt",
      bind: "ctrl+shift+space",
      editable: true,
      run: () => requestFromCommand("paragraph"),
    }));

    command(() => ({
      id: "complete-prompt",
      title: "Complete prompt (paid models first)",
      keywords: "complex help full paid",
      section: "prompt",
      bind: "ctrl+alt+space",
      editable: true,
      run: () => requestFromCommand("prompt"),
    }));

    command(() => ({
      id: "next-suggestion",
      title: "Next completion",
      section: "prompt",
      bind: "tab",
      editable: true,
      hidden: true,
      enabled:
        panel().open &&
        editor() === undefined &&
        panel().suggestions.length > 0,
      run: () => cycle(1),
    }));

    command(() => ({
      id: "previous-suggestion",
      title: "Previous completion",
      section: "prompt",
      bind: "shift+tab",
      editable: true,
      hidden: true,
      enabled:
        panel().open &&
        editor() === undefined &&
        panel().suggestions.length > 0,
      run: () => cycle(-1),
    }));

    command(() => ({
      id: "accept-suggestion",
      title: "Accept completion",
      section: "prompt",
      bind: "enter",
      editable: true,
      hidden: true,
      enabled:
        panel().open &&
        (panel().confirmAccept !== undefined ||
          panel().confirm === true ||
          editor() !== undefined ||
          readyState() !== undefined ||
          visibleIndices(panel()).length > 0),
      run: () => {
        // The preview editor served this Enter from the DOM listener.
        if (Date.now() - enterHandledAt < 250) return;
        accept();
      },
    }));

    command(() => ({
      id: "toggle-suggestion-selection",
      title: "Add or remove completion from multi-selection",
      section: "prompt",
      bind: "ctrl+shift+enter",
      editable: true,
      hidden: true,
      enabled:
        panel().open &&
        panel().confirmAccept === undefined &&
        editor() === undefined &&
        panel().suggestions.length > 0,
      run: () => {
        if (Date.now() - toggleHandledAt < 250) return;
        toggleSelected();
      },
    }));

    command(() => ({
      id: "dismiss-suggestion",
      title: "Dismiss completion",
      section: "prompt",
      bind: "escape",
      editable: true,
      hidden: true,
      enabled: panel().open,
      run: () => {
        // The preview editor served this Esc from the DOM listener.
        if (Date.now() - escapeHandledAt < 250) return;
        dismissFromKey();
      },
    }));

    command(() => ({
      id: "regenerate-suggestion",
      title: "Regenerate completion",
      section: "prompt",
      bind: "ctrl+.",
      editable: true,
      hidden: true,
      enabled: panel().open || panel().error !== undefined,
      run: () => regenerate(),
    }));

    command(() => ({
      id: "increase-effort",
      title: "Increase completion effort",
      section: "prompt",
      bind: "alt+shift+.",
      editable: true,
      run: () => {
        if (Date.now() - effortHandledAt < 250) return;
        changeEffort(1);
      },
    }));

    command(() => ({
      id: "decrease-effort",
      title: "Decrease completion effort",
      section: "prompt",
      // No `bind`: the host splits a bind on "," to read a list, so a comma
      // key parses to an empty key name and the host logs a binding error for
      // every re-registration. The DOM listener serves Alt+Shift+, instead.
      editable: true,
      run: () => {
        if (Date.now() - effortHandledAt < 250) return;
        changeEffort(-1);
      },
    }));

    // Reachable without the settings sidebar, which is hidden in narrow windows.
    command(() => ({
      id: "settings",
      title: "BetterPrompt settings",
      keywords: "models ollama effort configure",
      run: () => ctx.layout.settings(ctx.id),
    }));

    command(() => ({
      id: "toggle-terse",
      title: terse() ? "Turn off terse mode" : "Turn on terse mode",
      keywords: "caveman brevity tokens short",
      bind: "alt+t",
      editable: true,
      run: () => toggleTerse(),
    }));

    command(() => ({
      id: "toggle-combine-paid",
      title: combinePaid()
        ? "Turn off paid models for combining"
        : "Turn on paid models for combining",
      keywords: "combine merge multi-select paid",
      bind: "alt+p",
      editable: true,
      run: () => toggleCombinePaid(),
    }));

    command(() => ({
      id: "toggle-continuous",
      title: continuous()
        ? "Turn off continuous mode"
        : "Turn on continuous mode",
      keywords: "continuous live follow typing refresh automatic",
      bind: "alt+c",
      editable: true,
      run: () => toggleContinuous(),
    }));

    command(() => ({
      id: "toggle-autocorrect",
      title: autocorrectEnabled()
        ? "Turn off autocorrect"
        : "Turn on autocorrect",
      keywords: "autocorrect typo spelling correction override undo",
      bind: "alt+a",
      editable: true,
      run: () => toggleAutocorrect(),
    }));

    function Driver() {
      // The screen stays mounted while the route moves between chats, so the
      // routed session key is what tells the driver it has another composer.
      let routed = ctx.sessions.current()?.key;
      createEffect(
        on(
          () =>
            [
              ctx.sessions.current()?.key,
              ctx.screen.current()?.composer.text() ?? "",
            ] as const,
          ([route, text]) => {
            if (route !== routed) {
              routed = route;
              resetChat();
            }
            // The replaced-prompt Undo lasts until the composer is edited.
            const replacement = untrack(replaced);
            if (replacement && text !== replacement.after)
              setReplaced(undefined);
            // A subagent's session has no user composer: never hint, refresh
            // or open a panel there.
            if (subagentSession()) return;
            // Any edit after a fix hides its notice; the correction itself
            // arrives here as the text it produced.
            if (fixShownFor !== undefined && text !== fixShownFor) clearFix();
            if (suppressText !== undefined && text === suppressText) {
              suppressText = undefined;
              return;
            }

            const state = untrack(panel);
            if (!text) {
              dismissed = false;
              // The panel is sticky: emptying the composer never closes it.
              // Stop the in-flight request for the text that is gone, but keep
              // the batch and the box on screen until the user closes them.
              if (state.open) {
                sequence++;
                inFlight?.abort();
                inFlight = undefined;
                setPanel((now) =>
                  now.loading ? { ...now, loading: false } : now,
                );
              }
              return;
            }

            const target = composer();
            if (!target) return;

            // A space or a fence means the current word is done; drop an
            // automatic word hint instead of refreshing it. Continuous mode
            // keeps the suggestion evolving through spaces and fences. The
            // panel itself stays open either way: only the user closes it.
            if (/[\s`]$/.test(text) && !continuous()) return;

            if (state.open) {
              // A cached batch for the new text answers immediately, even
              // after a deletion: no spinner, no request, no model call.
              if (serveCached(text, state.mode, state.auto)) return;
              // Hybrid mode: the user is editing a suggestion, so refine it
              // with their changes instead of starting over. Do not retry a
              // failed request on every keystroke; Ctrl+. retries on demand.
              if (state.error !== undefined) return;
              // Nothing to refine: an empty panel only keeps refreshing in
              // continuous mode.
              if (state.suggestions.length === 0 && !continuous()) return;
              schedule(() => {
                const now = untrack(panel);
                if (!now.open || now.base === text) return;
                // Continuous refreshes stay cheap: never rewrite the whole
                // prompt automatically, and never re-ask for paid work.
                if (continuous() && now.mode === "prompt") return;
                void request(now.mode, { auto: now.auto, refresh: true });
              }, continuousDelay());
              return;
            }

            if (continuous()) {
              // Keep a suggestion in step with the text: debounce, then ask
              // only when the panel is still closed and not dismissed.
              if (dismissed) return;
              const mode =
                untrack(panel).mode === "prompt" ? "word" : untrack(panel).mode;
              if (serveCached(text, mode, true)) return;
              schedule(() => {
                const now = untrack(panel);
                if (now.open || now.loading || dismissed) return;
                if (!(composer()?.text() ?? "").trim()) return;
                // Full-prompt rewrites stay manual: they are paid work.
                const mode = now.mode === "prompt" ? "word" : now.mode;
                void request(mode, { auto: true });
              }, continuousDelay());
              return;
            }

            if (!autoWordEnabled()) return;
            if (!target.focused()) return;
            if (text.length < 2 || !WORD_END.test(text)) return;
            if (serveCached(text, "word", true)) return;

            schedule(() => {
              if (!untrack(panel).open) void request("word", { auto: true });
            }, autoWordDelay);
          },
          { defer: true },
        ),
      );

      onCleanup(() => {
        if (timer) clearTimeout(timer);
        if (noticeTimer) clearTimeout(noticeTimer);
        if (fixTimer) clearTimeout(fixTimer);
        if (discardTimer) clearTimeout(discardTimer);
        stopPromptFocus();
      });

      return (
        <>
          <Show when={notice()}>
            <div class="betterprompt-notice">
              <span>{notice()?.text}</span>
              <Show when={notice()?.settings}>
                <button
                  type="button"
                  class="betterprompt-button"
                  onClick={() => ctx.layout.settings("betterprompt")}
                >
                  Settings
                </button>
              </Show>
            </div>
          </Show>
          <Show when={lastFix()}>
            {(fix) => (
              <div
                class="betterprompt-notice betterprompt-fix"
                role="status"
                aria-live="polite"
              >
                <span class="betterprompt-fix-label">Autocorrected</span>
                <For each={fix().changes}>
                  {(change) => (
                    <span class="betterprompt-fix-pair">
                      <span class="betterprompt-fix-from">{change.from}</span>
                      <span class="betterprompt-fix-arrow" aria-hidden="true">
                        →
                      </span>
                      <span class="betterprompt-fix-to">{change.to}</span>
                    </span>
                  )}
                </For>
                <For each={fix().kept}>
                  {(segment) => (
                    <span
                      class="betterprompt-fix-kept"
                      title="Code is kept exactly as written"
                    >
                      <span class="betterprompt-fix-kept-label">kept</span>
                      <code class="betterprompt-fix-kept-code">{segment}</code>
                    </span>
                  )}
                </For>
              </div>
            )}
          </Show>
          <Show when={replaced()}>
            <div
              class="betterprompt-notice betterprompt-replaced"
              role="status"
            >
              <span>Prompt replaced</span>
              <button
                type="button"
                class="betterprompt-button betterprompt-replaced-undo"
                onClick={() => undoReplacement()}
                title="Restore the previous prompt"
              >
                Undo
              </button>
            </div>
          </Show>
          <Panel />
        </>
      );
    }

    function Panel() {
      const current = () => {
        const index = panel().index;
        // A discarded card is off screen, so it is not the active one.
        return index === undefined || panel().discarded.includes(index)
          ? undefined
          : panel().suggestions[index];
      };
      const label = () =>
        panel().mode === "word"
          ? "Word"
          : panel().mode === "paragraph"
            ? "Paragraph"
            : "Prompt";
      const modelLabel = () => {
        const model = panel().model;
        return model ? `${model.providerID}/${model.modelID}` : "";
      };
      const display = (suggestion: string) => {
        if (panel().mode !== "word") return suggestion;
        return completedWord(panel().base, suggestion);
      };
      // The local merge of the marked suggestions, shown before accepting.
      const combined = () => {
        const state = panel();
        if (state.selected.length < 2) return undefined;
        const selected = state.selected
          .map((item) => state.suggestions[item])
          .filter((item): item is string => typeof item === "string");
        return combineSuggestions(state.base, selected);
      };
      // The whole suggestion, with the part that would be added set apart.
      const preview = () => {
        const combination = combined();
        if (combination !== undefined) return combination;
        const suggestion = current() ?? "";
        const base = panel().base;
        if (panel().mode === "word" || !base || !suggestion.startsWith(base))
          return suggestion;
        return (
          <>
            {base}
            <span class="betterprompt-ghost">
              {suggestion.slice(base.length)}
            </span>
          </>
        );
      };
      const hasPreview = () =>
        combined() !== undefined || current() !== undefined;
      const recommendedReason = () => {
        const indices = visible();
        return indices.length > 0 && indices[0] === 0
          ? recommendationReason(effort().name, indices.length, panel().base)
          : undefined;
      };
      // The active suggestion as grey ghost text in the prompt box: right
      // after the selected span when the request had one, else at the end.
      // It is only drawn in the mirror, never written into the textarea.
      const ghost = () => {
        const suggestion = current();
        const box = promptBox();
        // A combined or added prompt is already in the box as real text.
        if (!suggestion || !box || readyState()) return undefined;
        if (panel().selection) return suggestion;
        if (suggestion.startsWith(box.draft))
          return suggestion.slice(box.draft.length) || undefined;
        return suggestion;
      };
      const ghostAt = () => {
        const box = promptBox();
        if (!box) return 0;
        const selection = panel().selection;
        return selection
          ? Math.max(0, Math.min(selection.end, box.draft.length))
          : box.draft.length;
      };

      const [tick, setTick] = createSignal(0);
      // The cards still on screen: discarded ones are hidden for this batch.
      const visible = () => visibleIndices(panel());
      // "?" pins the full legend as relevant for one look.
      const [showAllHotkeys, setShowAllHotkeys] = createSignal(false);
      const legend = () =>
        legendItems({
          confirm: panel().confirm === true,
          accept: panel().confirmAccept !== undefined,
          selected: panel().selected.length,
          suggestions: visible().length,
          active: current() !== undefined,
          editor: editor() !== undefined,
          ready: readyState() !== undefined,
          loading: panel().loading,
          error: panel().error !== undefined,
          showAll: showAllHotkeys(),
        });
      createEffect(
        on(
          () => panel().loading,
          (loading) => {
            if (!loading) return;
            const interval = setInterval(
              () => setTick((value) => value + 1),
              250,
            );
            onCleanup(() => clearInterval(interval));
          },
        ),
      );
      const elapsed = () => {
        tick();
        const started = panel().startedAt;
        return started ? Math.max(0, Date.now() - started) : 0;
      };
      const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
      const plural = (count: number) =>
        `${count} suggestion${count === 1 ? "" : "s"}`;
      const status = () => {
        const state = panel();
        if (state.loading) {
          const elapsedMs = elapsed();
          if (state.combining) return `Combining… ${seconds(elapsedMs)}`;
          const eta = state.eta ?? 0;
          if (eta > 0 && elapsedMs > eta)
            return `Generating… ${seconds(elapsedMs)} · slower than usual`;
          return `Generating… ${seconds(elapsedMs)} / ~${seconds(Math.max(eta, elapsedMs))}`;
        }
        if (state.error !== undefined) return "";
        const pending = readyState();
        if (pending?.kind === "combined")
          return `Combined · ${plural(pending.count ?? 0)}${
            state.duration === undefined ? "" : ` in ${seconds(state.duration)}`
          }`;
        if (state.stopped) return "Stopped";
        if (state.confirm) return "";
        const count = visibleIndices(state).length;
        if (state.cached) return `Cached · ${seconds(state.duration ?? 0)}`;
        if (state.duration === undefined) return "";
        if (count === 0)
          return `No suggestion · ${seconds(state.duration)}${
            state.slow ? " · slower than usual" : ""
          }`;
        return `${plural(count)} in ${seconds(state.duration)}`;
      };
      // The status color only repeats what its words already say.
      const statusTone = () => {
        const state = panel();
        if (state.loading) return undefined;
        if (state.error !== undefined) return "negative";
        if (readyState() || state.stopped || state.confirm) return undefined;
        if (state.cached) return "positive";
        if (state.duration !== undefined && visibleIndices(state).length === 0)
          return "warning";
        return undefined;
      };

      // What the list is showing instead of rows, if anything.
      const listState = () => {
        const state = panel();
        if (visible().length > 0) return "rows" as const;
        if (state.loading) return "loading" as const;
        if (state.error !== undefined) return "error" as const;
        if (state.confirm) return "confirm" as const;
        if (state.stopped) return "stopped" as const;
        return "empty" as const;
      };
      const listHint = () => {
        const kind = listState();
        if (kind === "loading") return "Generating";
        if (kind === "error") return "Failed";
        if (kind === "confirm") return "Waiting for confirmation";
        if (kind === "stopped") return "Stopped";
        if (kind === "empty") return "Nothing found";
        if (panel().cached) return "cached · instant";
        // Combining returns the list to the single state; marking is on
        // whenever there is more than one suggestion to mark.
        if (readyState()?.kind === "combined" || visible().length < 2)
          return "single selection";
        return "multi-select on";
      };
      const rowHint = (index: number) => {
        if (isSelected(index)) return "selected";
        if (readyState()?.kind === "added")
          return "Ctrl+Z undo added text · Esc discard";
        return index === panel().index ? "Enter to accept" : "Tab to select";
      };
      const skeletonRows = () =>
        Array.from({ length: Math.min(3, pageSize()) }, (_, row) => row);

      const promptNote = () => {
        const pending = readyState();
        if (pending?.kind === "combined")
          return `combined from ${plural(pending.count ?? 0)}`;
        if (pending?.kind === "added") return "added to prompt";
        return "plugin-owned input";
      };
      const promptHint = () => {
        const state = panel();
        if (state.loading) return "Esc to cancel";
        const pending = readyState();
        if (pending?.kind === "added")
          return "Ctrl+Z undo added text · Esc discard";
        if (pending?.kind === "combined")
          return "Enter to send to composer · Esc to restore";
        return "Enter to accept · Esc to discard";
      };

      // The bar under the panel: what Enter and Esc do in this state, and
      // the two buttons that do the same.
      type Bar = {
        kind: string;
        title: string;
        hint: string;
        secondary: { label: string; title: string; run: () => void };
        primary: { label: string; title: string; run: () => void };
      };
      const bar = createMemo((): Bar => {
        const state = panel();
        const retry = {
          label: "Retry",
          title: "Ask again (Ctrl+.)",
          run: () => regenerate(),
        };
        const changeModeAction = {
          label: "Change mode",
          title: "Try the next completion mode",
          run: () => cycleMode(),
        };
        const close = {
          label: "Close",
          title: "Close the panel (Esc)",
          run: () => dismissPanel(),
        };
        if (editor())
          return {
            kind: "editor",
            title: "Editing suggestion",
            hint: "Enter adds to prompt · Esc discards · Undo available",
            secondary: {
              label: "Discard",
              title: "Discard the edit (Esc)",
              run: () => discardEditor(),
            },
            primary: {
              label: "Add to prompt",
              title: "Add the edited text to the prompt box (Enter)",
              run: () => addFromEditor(),
            },
          };
        if (state.confirm)
          return {
            kind: state.confirmPaid ? "confirm-paid" : "confirm",
            title: state.confirmPaid
              ? "Use paid models for this prompt?"
              : "Complete the entire prompt?",
            hint: state.confirmPaid
              ? "Enter to confirm · Esc to keep current · −/+ suggestions"
              : "Enter to confirm · Esc to cancel · −/+ suggestions",
            secondary: {
              label: state.confirmPaid ? "Keep current" : "Cancel",
              title: state.confirmPaid
                ? "Run with the current models (Esc)"
                : "Cancel the prompt completion (Esc)",
              run: () => dismissFromKey(),
            },
            primary: {
              label: "Confirm",
              title: state.confirmPaid
                ? "Run with paid models (Enter)"
                : "Complete the prompt (Enter)",
              run: () => accept(),
            },
          };
        if (state.confirmAccept !== undefined)
          return {
            kind: "accept",
            title: "Ready to accept?",
            hint: "Enter to accept · Esc to discard · Tab next suggestion",
            secondary: {
              label: "Discard",
              title: "Discard this suggestion (Esc)",
              run: () => discardPending(),
            },
            primary: {
              label: "Accept",
              title: "Apply this suggestion (Enter)",
              run: () => applyPending(),
            },
          };
        if (state.loading)
          return {
            kind: state.combining ? "combining" : "loading",
            title: state.combining
              ? `Combining ${plural(state.selected.length)}…`
              : "Generating suggestions…",
            hint: "Esc to cancel · Ctrl+. retry",
            secondary: {
              label: "Cancel",
              title: "Cancel and close the panel (Esc)",
              run: () => dismissPanel(),
            },
            primary: {
              label: "Stop",
              title: "Stop this request and keep the panel open",
              run: () => stopRequest(),
            },
          };
        if (state.error !== undefined && visible().length === 0)
          return {
            kind: "error",
            title: "Generation failed",
            hint: "Ctrl+. retry · Change model opens the model settings",
            secondary: {
              label: "Change model",
              title: "Open the BetterPrompt model settings",
              run: () => ctx.layout.settings(ctx.id),
            },
            primary: retry,
          };
        if (state.selected.length > 1)
          return {
            kind: "multi",
            title: `${plural(state.selected.length)} selected · combining with ${combineLevel().name} reasoning`,
            hint: "Enter to combine · Esc to clear · −/+ count",
            secondary: {
              label: "Clear",
              title: "Clear the multi-selection (Esc)",
              run: () => clearSelection(),
            },
            primary: {
              label: "Combine",
              title: "Combine the selected suggestions (Enter)",
              run: () => accept(),
            },
          };
        const pending = readyState();
        const send = {
          label: "Send to composer",
          title:
            "Replace the composer text with this prompt (Enter). Press Enter in the composer to send it.",
          run: () => sendPrompt(),
        };
        if (pending?.kind === "combined")
          return {
            kind: "combined",
            title: "Combined prompt ready",
            hint: "Enter to send to composer · Esc to restore · Ctrl+Z undo",
            secondary: {
              label: "Restore",
              title: "Restore the prompt from before the combine (Esc)",
              run: () => restorePrompt(),
            },
            primary: send,
          };
        if (pending?.kind === "added")
          return {
            kind: "added",
            title: "Added to prompt",
            hint: "Enter to send to composer · Ctrl+Z undo · Esc discard",
            secondary: {
              label: "Undo",
              title: "Restore the previous prompt box text (Ctrl+Z)",
              run: () => restorePrompt(),
            },
            primary: send,
          };
        if (current() !== undefined)
          return {
            kind: "active",
            title: `Suggestion ${Math.max(1, visible().indexOf(state.index ?? -1) + 1)} of ${visible().length} selected`,
            hint: "Enter to accept · Tab next suggestion · Esc to close",
            secondary: close,
            primary: {
              label: "Accept",
              title: "Accept the selected suggestion (Enter)",
              run: () => accept(),
            },
          };
        if (visible().length > 0)
          return {
            kind: "ready",
            title: `${plural(visible().length)} ready`,
            hint: "Tab next suggestion · ↑ ↓ select · ← → page · Esc to close",
            secondary: close,
            primary: {
              label: "Next",
              title: "Select the next suggestion (Tab)",
              run: () => cycle(1),
            },
          };
        return {
          kind: state.stopped ? "stopped" : "empty",
          title: state.stopped
            ? "Generation stopped"
            : "No suggestion to accept",
          hint: "Ctrl+. retry · Alt+Shift+. change effort",
          secondary: changeModeAction,
          primary: retry,
        };
      });

      // Count the rows that fit whenever the list is laid out or resized.
      const observeCards = (element: HTMLDivElement) => {
        cardsElement = element;
        queueMicrotask(() => measurePage());
        // The panel height is a share of the window, so a window resize
        // changes the page size even where ResizeObserver is missing.
        const measure = () => measurePage();
        window.addEventListener("resize", measure);
        onCleanup(() => window.removeEventListener("resize", measure));
        if (typeof ResizeObserver !== "function") return;
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        onCleanup(() => observer.disconnect());
      };

      return (
        <Show when={panel().open || panel().error !== undefined}>
          <div
            class="betterprompt-panel"
            ref={(element) => (panelElement = element)}
            style={`--betterprompt-panel-height: ${panelHeight()};`}
          >
            <div class="betterprompt-head">
              <LogoMark />
              <div class="betterprompt-title">
                <span class="betterprompt-name">BetterPrompt</span>
                <div class="betterprompt-meta">
                  <span class="betterprompt-badge">
                    {label()} · {effort().name}
                    {panel().auto ? " · auto" : ""}
                  </span>
                  <span
                    class="betterprompt-badge betterprompt-autocorrect"
                    classList={{
                      "betterprompt-autocorrect-off": !autocorrectEnabled(),
                      "betterprompt-autocorrect-fixed": lastFix() !== undefined,
                    }}
                    title={
                      autocorrectEnabled()
                        ? "Autocorrect is on. Alt+A turns it off."
                        : "Autocorrect is off. Alt+A turns it on."
                    }
                  >
                    <span class="betterprompt-dot" aria-hidden="true" />
                    Autocorrect {autocorrectEnabled() ? "on" : "off"}
                  </span>
                  <Show when={combinePaid()}>
                    <span
                      class="betterprompt-badge betterprompt-badge-paid"
                      title="Paid models are on for combining. Alt+P turns them off."
                    >
                      Paid
                    </span>
                  </Show>
                  <Show when={panel().cached && !panel().loading}>
                    <span
                      class="betterprompt-badge betterprompt-badge-instant"
                      title="These suggestions came from the cache: no model call."
                    >
                      Instant
                    </span>
                  </Show>
                </div>
              </div>
              <span class="betterprompt-grow" />
              <div class="betterprompt-status">
                <span
                  class="betterprompt-status-line"
                  data-tone={statusTone()}
                  role="status"
                >
                  <Show when={panel().loading}>
                    <span class="betterprompt-spinner" aria-hidden="true" />
                  </Show>
                  <Show when={status()}>
                    <span class="betterprompt-muted">{status()}</span>
                  </Show>
                  <Show when={panel().error !== undefined}>
                    <span>Generation failed · </span>
                    <span class="betterprompt-error" title={panel().error}>
                      {panel().error}
                    </span>
                  </Show>
                </span>
                <Show when={panel().model !== undefined}>
                  <span
                    class="betterprompt-muted betterprompt-model"
                    title={modelLabel()}
                  >
                    via {modelLabel()}
                  </span>
                </Show>
              </div>
              <span class="betterprompt-actions">
                <button
                  type="button"
                  class="betterprompt-icon-button"
                  tabIndex={-1}
                  aria-label="Regenerate"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => regenerate()}
                  title="Regenerate (Ctrl+.)"
                >
                  <svg viewBox="0 0 13 13" role="img" aria-label="Regenerate">
                    <title>Regenerate</title>
                    <path d="M10.68 6.5a4.18 4.18 0 1 1-1.21-2.97" />
                    <path d="M10.86 1.67v2.97H7.89" />
                  </svg>
                </button>
                <button
                  type="button"
                  class="betterprompt-icon-button"
                  tabIndex={-1}
                  aria-label="Close"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => dismissPanel()}
                  title="Close (Esc)"
                >
                  <svg viewBox="0 0 13 13" role="img" aria-label="Close">
                    <title>Close</title>
                    <path d="M2.79 2.79l7.42 7.42M10.21 2.79l-7.42 7.42" />
                  </svg>
                </button>
              </span>
            </div>
            <div class="betterprompt-composer">
              {/* The prompt box: edit the composer text here and replace it,
                  never send it. It stays available in every panel state; only
                  a manual request (or a click) gives it focus. */}
              <Show when={promptBox()}>
                {(box) => (
                  <div class="betterprompt-prompt">
                    <div class="betterprompt-section-head">
                      <span class="betterprompt-label">Prompt</span>
                      <span class="betterprompt-grow" />
                      <span
                        class="betterprompt-prompt-note"
                        data-state={readyState() ? "ready" : undefined}
                        role="status"
                      >
                        {promptNote()}
                      </span>
                      <Show when={readyState()?.kind === "added"}>
                        <button
                          type="button"
                          class="betterprompt-link betterprompt-prompt-note"
                          tabIndex={-1}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => restorePrompt()}
                          title="Restore the previous prompt box text (Ctrl+Z)"
                        >
                          undo
                        </button>
                      </Show>
                    </div>
                    <div class="betterprompt-prompt-box">
                      <div class="betterprompt-prompt-field">
                        <textarea
                          ref={(element) => {
                            promptInput = element;
                            // The ref runs before the field is in the
                            // document; focus it once the current render has
                            // landed, and only when this box was opened by an
                            // explicit action. The retries in
                            // requestPromptFocus keep re-asserting it if the
                            // host moves focus back to the composer.
                            if (!promptFocus) return;
                            queueMicrotask(() => {
                              if (promptInput !== element || !promptFocus)
                                return;
                              focusPromptInput();
                            });
                          }}
                          class="betterprompt-prompt-input"
                          aria-label="Edit prompt before replacing the composer text"
                          rows={2}
                          spellcheck={false}
                          value={box().draft}
                          onPointerDown={() => touchPrompt()}
                          onInput={(event) =>
                            editPrompt(event.currentTarget.value, {
                              start: event.currentTarget.selectionStart,
                              end: event.currentTarget.selectionEnd,
                            })
                          }
                          onSelect={(event) =>
                            selectPrompt({
                              start: event.currentTarget.selectionStart,
                              end: event.currentTarget.selectionEnd,
                            })
                          }
                          onKeyDown={(event) => {
                            if (event.isComposing) return;
                            if (event.key === "Enter" && !event.shiftKey) {
                              event.preventDefault();
                              event.stopPropagation();
                              // A pending confirm, Accept/Discard box or
                              // multi-selection owns Enter.
                              if (
                                panel().confirm ||
                                panel().confirmAccept !== undefined ||
                                panel().combining ||
                                panel().selected.length > 1
                              ) {
                                accept();
                                return;
                              }
                              // A combined or added prompt goes to the
                              // composer and the panel closes.
                              if (readyState()) {
                                sendPrompt();
                                return;
                              }
                              acceptPrompt();
                              return;
                            }
                            if (event.key === "Escape") {
                              event.preventDefault();
                              event.stopPropagation();
                              if (
                                panel().confirm ||
                                panel().confirmAccept !== undefined ||
                                panel().selected.length > 1
                              ) {
                                dismissFromKey();
                                return;
                              }
                              // Esc restores the prompt a combine replaced.
                              if (readyState()?.kind === "combined") {
                                restorePrompt();
                                return;
                              }
                              discardPrompt();
                              return;
                            }
                            if (
                              (event.ctrlKey || event.metaKey) &&
                              !event.shiftKey &&
                              !event.altKey &&
                              event.key.toLowerCase() === "z"
                            ) {
                              event.preventDefault();
                              event.stopPropagation();
                              undoPromptEdit();
                            }
                          }}
                        />
                        {/* The grey ghost: a read-only mirror over the
                            textarea, positioned after the selection (or at
                            the end). The surrounding text is transparent, so
                            only the suggestion shows, and it can never be
                            edited. The same mirror marks the span a combine
                            or the preview editor just added. */}
                        <Show
                          when={ghost()}
                          fallback={
                            <Show when={readyState()?.added}>
                              {(span) => (
                                <div
                                  class="betterprompt-prompt-mirror"
                                  aria-hidden="true"
                                >
                                  <span>
                                    {box().draft.slice(0, span().start)}
                                  </span>
                                  <span class="betterprompt-prompt-added">
                                    {box().draft.slice(
                                      span().start,
                                      span().end,
                                    )}
                                  </span>
                                </div>
                              )}
                            </Show>
                          }
                        >
                          {(suggestion) => (
                            <div
                              class="betterprompt-prompt-mirror"
                              aria-hidden="true"
                            >
                              <span>{box().draft.slice(0, ghostAt())}</span>
                              <span class="betterprompt-prompt-ghost">
                                {suggestion()}
                              </span>
                              <span>{box().draft.slice(ghostAt())}</span>
                            </div>
                          )}
                        </Show>
                      </div>
                      <div class="betterprompt-prompt-actions">
                        <span class="betterprompt-prompt-hint">
                          {promptHint()}
                        </span>
                        <span class="betterprompt-grow" />
                        <button
                          type="button"
                          class="betterprompt-btn betterprompt-btn-ghost"
                          classList={{
                            "betterprompt-btn-emphasis":
                              readyState() !== undefined,
                          }}
                          tabIndex={-1}
                          disabled={box().undo.length === 0}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => undoPromptEdit()}
                          title="Undo the last prompt box change (Ctrl+Z)"
                        >
                          Undo
                        </button>
                        <button
                          type="button"
                          class="betterprompt-btn betterprompt-btn-secondary"
                          tabIndex={-1}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => discardPrompt()}
                          title="Keep the composer text (Esc)"
                        >
                          Discard
                        </button>
                        <button
                          type="button"
                          class="betterprompt-btn betterprompt-btn-primary betterprompt-prompt-accept"
                          tabIndex={-1}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => acceptPrompt()}
                          title="Replace the prompt with this text (Enter)"
                        >
                          Accept
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </Show>
              {/* The control strip: every hotkey that has a value gets a
                  widget, with its label above it. It scrolls sideways instead
                  of wrapping so the fixed panel height never changes. */}
              <div
                class="betterprompt-controls"
                role="toolbar"
                aria-label="BetterPrompt controls"
              >
                <div class="betterprompt-fields">
                  <div
                    class="betterprompt-control"
                    title="Effort level (Alt+Shift+. / Alt+Shift+,)"
                  >
                    <span class="betterprompt-label">Effort</span>
                    <span class="betterprompt-slider-head">
                      <span class="betterprompt-control-value">
                        {effort().name}
                      </span>
                      <span class="betterprompt-grow" />
                      <Show when={!effortTouched()}>
                        <span
                          class="betterprompt-effort-auto"
                          title="Not set by you in this chat: continuous mode may raise it"
                        >
                          AUTO
                        </span>
                      </Show>
                    </span>
                    <input
                      type="range"
                      class="betterprompt-slider"
                      aria-label="Effort"
                      min={0}
                      max={Math.max(0, effortLevels.length - 1)}
                      step={1}
                      value={effortIndex()}
                      disabled={effortLevels.length < 2}
                      style={`--betterprompt-fill: ${
                        effortLevels.length > 1
                          ? (effortIndex() / (effortLevels.length - 1)) * 100
                          : 100
                      }%;`}
                      onInput={(event) =>
                        previewEffort(Number(event.currentTarget.value))
                      }
                      onChange={(event) =>
                        commitEffort(Number(event.currentTarget.value))
                      }
                    />
                  </div>
                  <div
                    class="betterprompt-control"
                    title="Completion mode (Ctrl+Space, Ctrl+Shift+Space, Ctrl+Alt+Space)"
                  >
                    <span class="betterprompt-label">Mode</span>
                    <select
                      class="betterprompt-select"
                      aria-label="Completion mode"
                      value={panel().open ? panel().mode : controlMode()}
                      onChange={(event) =>
                        changeMode(event.currentTarget.value as CompletionMode)
                      }
                    >
                      <option value="word">Word</option>
                      <option value="paragraph">Paragraph</option>
                      <option value="prompt">Prompt</option>
                    </select>
                  </div>
                  <div
                    class="betterprompt-control"
                    title="Suggestions per request, 1-6"
                  >
                    <span class="betterprompt-label">Suggestions</span>
                    <span class="betterprompt-stepper">
                      <button
                        type="button"
                        class="betterprompt-stepper-button"
                        aria-label="Fewer suggestions per request"
                        title="Fewer suggestions per request"
                        disabled={countFor() <= 1}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => stepCount(-1)}
                      >
                        −
                      </button>
                      <output aria-live="polite">{countFor()}</output>
                      <button
                        type="button"
                        class="betterprompt-stepper-button"
                        aria-label="More suggestions per request"
                        title="More suggestions per request"
                        disabled={countFor() >= 6}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => stepCount(1)}
                      >
                        +
                      </button>
                    </span>
                  </div>
                </div>
                <div class="betterprompt-toggles">
                  <span class="betterprompt-toggle" title="Terse mode (Alt+T)">
                    <input
                      type="checkbox"
                      role="switch"
                      class="betterprompt-switch"
                      aria-label="Terse mode"
                      checked={terse()}
                      aria-checked={terse()}
                      onChange={() => toggleTerse()}
                    />
                    <span class="betterprompt-toggle-label">Terse</span>
                  </span>
                  <span
                    class="betterprompt-toggle"
                    title="Continuous mode (Alt+C)"
                  >
                    <input
                      type="checkbox"
                      role="switch"
                      class="betterprompt-switch"
                      aria-label="Continuous mode"
                      checked={continuous()}
                      aria-checked={continuous()}
                      onChange={() => toggleContinuous()}
                    />
                    <span class="betterprompt-toggle-label">Continuous</span>
                  </span>
                  <span class="betterprompt-toggle" title="Autocorrect (Alt+A)">
                    <input
                      type="checkbox"
                      role="switch"
                      class="betterprompt-switch"
                      aria-label="Autocorrect"
                      checked={autocorrectEnabled()}
                      aria-checked={autocorrectEnabled()}
                      onChange={() => toggleAutocorrect()}
                    />
                    <span class="betterprompt-toggle-label">Autocorrect</span>
                  </span>
                  <span
                    class="betterprompt-toggle"
                    title="Paid models for combining (Alt+P)"
                  >
                    <input
                      type="checkbox"
                      role="switch"
                      class="betterprompt-switch"
                      aria-label="Paid models for combining"
                      checked={combinePaid()}
                      aria-checked={combinePaid()}
                      onChange={() => toggleCombinePaid()}
                    />
                    <span class="betterprompt-toggle-label">Paid combine</span>
                  </span>
                  <span
                    class="betterprompt-toggle"
                    title="Compact long context with the model"
                  >
                    <input
                      type="checkbox"
                      role="switch"
                      class="betterprompt-switch"
                      aria-label="Context compaction"
                      checked={contextCompactionEnabled()}
                      aria-checked={contextCompactionEnabled()}
                      onChange={() => toggleContextCompaction()}
                    />
                    <span class="betterprompt-toggle-label">
                      Context compaction
                    </span>
                  </span>
                </div>
              </div>
            </div>
            <div class="betterprompt-suggestions">
              <div class="betterprompt-suggestions-head">
                <span class="betterprompt-label">
                  Suggestions · {visible().length}
                </span>
                <Show when={recommendedReason()}>
                  {(reason) => (
                    <span class="betterprompt-reason" title={reason()}>
                      {reason()}
                    </span>
                  )}
                </Show>
                <span class="betterprompt-grow" />
                <Show when={panel().selected.length > 0}>
                  <span class="betterprompt-selection-summary" role="status">
                    {panel().selected.length} selected ·{" "}
                    {panel().selected.length > 1
                      ? `combining with ${combineLevel().name} reasoning`
                      : "mark another to combine"}
                  </span>
                </Show>
                <span
                  class="betterprompt-suggestions-hint"
                  data-state={listState() === "rows" ? undefined : listState()}
                >
                  {listHint()}
                </span>
                <Show when={listState() === "rows"}>
                  <button
                    type="button"
                    class="betterprompt-page-button"
                    tabIndex={-1}
                    aria-label="Previous page"
                    title="Previous page (←)"
                    disabled={currentPage() <= 0}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => flipPage(-1)}
                  >
                    ‹
                  </button>
                  <span class="betterprompt-page-indicator" aria-live="polite">
                    Page {currentPage() + 1} / {pageCount()}
                  </span>
                  <button
                    type="button"
                    class="betterprompt-page-button"
                    tabIndex={-1}
                    aria-label="Next page"
                    title="Next page (→)"
                    disabled={currentPage() >= pageCount() - 1}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => flipPage(1)}
                  >
                    ›
                  </button>
                </Show>
              </div>
              <div
                class="betterprompt-cards"
                classList={{
                  "betterprompt-cards-dimmed": editor() !== undefined,
                }}
                aria-busy={panel().loading}
                aria-hidden={editor() !== undefined ? "true" : undefined}
                ref={observeCards}
              >
                <For each={pageIndices()}>
                  {(index) => (
                    <button
                      type="button"
                      class="betterprompt-card"
                      classList={{
                        "betterprompt-card-active": index === panel().index,
                        "betterprompt-card-selected": isSelected(index),
                        "betterprompt-card-recommended":
                          index === 0 && recommendedReason() !== undefined,
                      }}
                      tabIndex={-1}
                      aria-current={
                        index === panel().index ? "true" : undefined
                      }
                      aria-pressed={isSelected(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={(event) => {
                        // Ctrl/Cmd+click marks a card instead of accepting it.
                        if (event.ctrlKey || event.metaKey) {
                          toggleSelected(index);
                          return;
                        }
                        openConfirm(index);
                      }}
                      onMouseEnter={() => select(index)}
                      title={panel().suggestions[index]}
                    >
                      <span class="betterprompt-index">{index + 1}</span>
                      <Show when={index === 0 && recommendedReason()}>
                        <span class="betterprompt-recommended">
                          Recommended
                        </span>
                      </Show>
                      <span class="betterprompt-text">
                        {display(panel().suggestions[index] ?? "")}
                      </span>
                      <Show when={isSelected(index)}>
                        <span class="betterprompt-check" aria-hidden="true">
                          ✓
                        </span>
                      </Show>
                      <span class="betterprompt-row-hint">
                        {rowHint(index)}
                      </span>
                    </button>
                  )}
                </For>
                <Show when={listState() === "loading"}>
                  <For each={skeletonRows()}>
                    {() => (
                      <div class="betterprompt-skeleton" aria-hidden="true">
                        <span class="betterprompt-skeleton-line" />
                        <span class="betterprompt-skeleton-line" />
                      </div>
                    )}
                  </For>
                </Show>
                <Show when={listState() === "error"}>
                  <div
                    class="betterprompt-state betterprompt-state-error"
                    role="alert"
                  >
                    <span class="betterprompt-state-icon">
                      <svg
                        viewBox="0 0 18 18"
                        role="img"
                        aria-label="Generation failed"
                      >
                        <title>Generation failed</title>
                        <path d="M9 2.7 15.3 14.4H2.7L9 2.7Z" />
                        <path d="M9 7.2v3.15" />
                        <circle
                          class="betterprompt-icon-fill"
                          cx="9"
                          cy="12.24"
                          r="0.72"
                        />
                      </svg>
                    </span>
                    <span class="betterprompt-state-title">
                      Generation failed
                    </span>
                    <span class="betterprompt-state-detail">
                      {shortError(panel().error ?? "")} · Check `quickModel` /
                      `smartModel` in the plugin options, or press Ctrl+. to
                      retry.
                    </span>
                    <span class="betterprompt-state-actions">
                      <button
                        type="button"
                        class="betterprompt-btn betterprompt-btn-secondary"
                        tabIndex={-1}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => ctx.layout.settings(ctx.id)}
                        title="Open the BetterPrompt model settings"
                      >
                        Change model
                      </button>
                      <button
                        type="button"
                        class="betterprompt-btn betterprompt-btn-primary"
                        tabIndex={-1}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => regenerate()}
                        title="Ask again (Ctrl+.)"
                      >
                        Retry
                      </button>
                    </span>
                  </div>
                </Show>
                <Show when={listState() === "confirm"}>
                  <div class="betterprompt-state" role="status">
                    <span class="betterprompt-state-title">
                      Waiting for your confirmation
                    </span>
                    <span class="betterprompt-state-detail">
                      The prompt completion starts once you answer below.
                    </span>
                  </div>
                </Show>
                <Show
                  when={listState() === "empty" || listState() === "stopped"}
                >
                  <div
                    class="betterprompt-state betterprompt-empty"
                    role="status"
                  >
                    <span class="betterprompt-state-icon">
                      <svg
                        viewBox="0 0 18 18"
                        role="img"
                        aria-label="No suggestions"
                      >
                        <title>No suggestions</title>
                        <path d="M9 1.8l1.26 3.69 3.69 1.26-3.69 1.26L9 11.7 7.74 8.01 4.05 6.75l3.69-1.26L9 1.8Z" />
                        <path
                          class="betterprompt-icon-fill"
                          d="M13.95 11.7l.63 1.89 1.89.63-1.89.63-.63 1.89-.63-1.89-1.89-.63 1.89-.63.63-1.89Z"
                        />
                      </svg>
                    </span>
                    <span class="betterprompt-state-title">
                      {listState() === "stopped"
                        ? "Generation stopped"
                        : "No suggestions found"}
                    </span>
                    <span class="betterprompt-state-detail">
                      Try a different completion mode, or retry with Ctrl+.
                    </span>
                    <span class="betterprompt-state-actions">
                      <button
                        type="button"
                        class="betterprompt-btn betterprompt-btn-secondary"
                        tabIndex={-1}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => cycleMode()}
                        title="Try the next completion mode"
                      >
                        Change mode
                      </button>
                      <button
                        type="button"
                        class="betterprompt-btn betterprompt-btn-primary"
                        tabIndex={-1}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => regenerate()}
                        title="Ask again (Ctrl+.)"
                      >
                        Retry
                      </button>
                    </span>
                  </div>
                </Show>
              </div>
              {/* The preview editor: the previewed suggestion as a large
                  editable box over the dimmed list. Opening it is always a
                  click, so it may take focus; nothing automatic moves focus
                  out of it again. */}
              <Show when={editor()}>
                {(state) => (
                  <div
                    class="betterprompt-editor"
                    role="dialog"
                    aria-label="Edit suggestion"
                  >
                    <div class="betterprompt-editor-head">
                      <span class="betterprompt-editor-title">
                        Edit suggestion
                      </span>
                      <span class="betterprompt-chip">Editable</span>
                      <span class="betterprompt-grow" />
                      <span class="betterprompt-editor-source">
                        from Preview · {state().source}
                      </span>
                    </div>
                    <textarea
                      ref={(element) => (editorInput = element)}
                      class="betterprompt-editor-input"
                      aria-label="Edit the suggestion before adding it to the prompt"
                      spellcheck={false}
                      value={state().text}
                      onInput={(event) =>
                        setEditor({
                          ...state(),
                          text: event.currentTarget.value,
                        })
                      }
                    />
                    <div class="betterprompt-editor-actions">
                      <span class="betterprompt-editor-hint">
                        Enter add to prompt · Esc discard · Shift+Enter newline
                      </span>
                      <span class="betterprompt-grow" />
                      <button
                        type="button"
                        class="betterprompt-btn betterprompt-btn-secondary"
                        tabIndex={-1}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => discardEditor()}
                        title="Discard the edit (Esc)"
                      >
                        Discard
                      </button>
                      <button
                        type="button"
                        class="betterprompt-btn betterprompt-btn-primary"
                        tabIndex={-1}
                        disabled={!state().text.trim()}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => addFromEditor()}
                        title="Add the edited text to the prompt box (Enter)"
                      >
                        Add to prompt
                      </button>
                    </div>
                  </div>
                )}
              </Show>
              <Show when={discardedEdit()}>
                <div class="betterprompt-toast" role="status">
                  <span>Edit discarded · prompt unchanged</span>
                  <button
                    type="button"
                    class="betterprompt-link"
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => undoDiscardedEdit()}
                    title="Reopen the editor with the discarded text"
                  >
                    Undo
                  </button>
                </div>
              </Show>
            </div>
            <div class="betterprompt-utility">
              <div class="betterprompt-legend">
                <div class="betterprompt-section-head">
                  <span class="betterprompt-label">Shortcuts</span>
                  <button
                    type="button"
                    class="betterprompt-legend-toggle"
                    tabIndex={-1}
                    aria-label={
                      showAllHotkeys() ? "Hide all hotkeys" : "Show all hotkeys"
                    }
                    aria-pressed={showAllHotkeys()}
                    title={
                      showAllHotkeys() ? "Hide all hotkeys" : "Show all hotkeys"
                    }
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setShowAllHotkeys((value) => !value)}
                  >
                    ?
                  </button>
                </div>
                <span class="betterprompt-hint">
                  <For each={legend()}>
                    {(item) => (
                      <span
                        class="betterprompt-key"
                        classList={{
                          "betterprompt-key-muted": !item.relevant,
                        }}
                        data-hotkey={item.hotkey.legend}
                        data-relevant={item.relevant ? "true" : "false"}
                      >
                        <For each={item.hotkey.keys}>
                          {(key) => (
                            <kbd>
                              <For each={keyParts(key)}>
                                {(part, at) => (
                                  <>
                                    <Show when={at() > 0}>
                                      <span class="betterprompt-keyplus">
                                        +
                                      </span>
                                    </Show>
                                    <span class="betterprompt-keycap">
                                      {part}
                                    </span>
                                  </>
                                )}
                              </For>
                            </kbd>
                          )}
                        </For>{" "}
                        {item.hotkey.legend}
                      </span>
                    )}
                  </For>
                </span>
              </div>
              <div
                class="betterprompt-preview-section"
                classList={{
                  "betterprompt-preview-pressed": editor() !== undefined,
                }}
              >
                <span class="betterprompt-label">
                  {editor() !== undefined ? "Preview · clicked" : "Preview"}
                </span>
                <Show
                  when={hasPreview() || editor() !== undefined}
                  fallback={
                    <span class="betterprompt-preview-empty">
                      Select a suggestion to preview it here.
                    </span>
                  }
                >
                  <button
                    type="button"
                    class="betterprompt-preview"
                    tabIndex={-1}
                    aria-label="Edit the previewed suggestion before adding it to the prompt"
                    aria-pressed={editor() !== undefined}
                    title="Click to edit this suggestion before adding it to the prompt"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      if (editor() === undefined) openEditor();
                      else focusEditor();
                    }}
                  >
                    {editor() !== undefined
                      ? "Editing the active suggestion…"
                      : preview()}
                  </button>
                </Show>
              </div>
            </div>
            <section
              class="betterprompt-bar"
              classList={{
                "betterprompt-confirm":
                  panel().confirm === true || bar().kind === "accept",
                "betterprompt-accept": bar().kind === "accept",
                "betterprompt-bar-paid": bar().kind === "confirm-paid",
              }}
              data-state={bar().kind}
              aria-label={bar().title}
            >
              <div class="betterprompt-bar-copy">
                <span class="betterprompt-bar-title">{bar().title}</span>
                <span class="betterprompt-bar-hint">{bar().hint}</span>
              </div>
              <span class="betterprompt-grow" />
              <Show when={panel().confirm}>
                <span class="betterprompt-confirm-count">
                  <button
                    type="button"
                    class="betterprompt-stepper-button"
                    tabIndex={-1}
                    aria-label="Fewer suggestions for this prompt"
                    title="Fewer suggestions for this prompt (-)"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => adjustConfirmCount(-1)}
                  >
                    −
                  </button>
                  <span aria-live="polite">
                    {confirmCount() ?? countFor()} suggestion
                    {(confirmCount() ?? countFor()) === 1 ? "" : "s"}
                  </span>
                  <button
                    type="button"
                    class="betterprompt-stepper-button"
                    tabIndex={-1}
                    aria-label="More suggestions for this prompt"
                    title="More suggestions for this prompt (+)"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => adjustConfirmCount(1)}
                  >
                    +
                  </button>
                </span>
              </Show>
              <button
                type="button"
                class="betterprompt-btn betterprompt-btn-secondary"
                classList={{
                  "betterprompt-accept-no": bar().kind === "accept",
                }}
                tabIndex={-1}
                data-action="secondary"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => bar().secondary.run()}
                title={bar().secondary.title}
              >
                {bar().secondary.label}
              </button>
              <button
                type="button"
                class="betterprompt-btn betterprompt-btn-primary"
                classList={{
                  "betterprompt-accept-yes": bar().kind === "accept",
                }}
                tabIndex={-1}
                data-action="primary"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => bar().primary.run()}
                title={bar().primary.title}
              >
                {bar().primary.label}
              </button>
            </section>
          </div>
        </Show>
      );
    }

    function DownloadRow() {
      const tiny = "qwen2.5:0.5b";
      const [info, setInfo] = createSignal<{
        available: boolean;
        models: string[];
      }>();
      const [pull, setPull] = createSignal<PullState>({ state: "idle" });

      const check = async () => {
        try {
          setInfo(
            (await ctx.client.rpc(Complete).ollama({})) as {
              available: boolean;
              models: string[];
            },
          );
        } catch {
          setInfo({ available: false, models: [] });
        }
      };
      void check();

      // The pull runs on the server; poll it for progress while it lasts.
      createEffect(() => {
        if (pull().state !== "pulling") return;
        const timer = setInterval(() => {
          void ctx.client
            .rpc(Complete)
            .pullStatus({})
            .then((status) => setPull(status as PullState))
            .catch(() => {});
        }, 1_000);
        onCleanup(() => clearInterval(timer));
      });

      const start = async () => {
        try {
          const result = (await ctx.client.rpc(Complete).pull({
            model: tiny,
          })) as { started: boolean; error?: string };
          setPull(
            result.started
              ? { state: "pulling", status: "starting" }
              : {
                  state: "error",
                  error: result.error ?? "could not start the download",
                },
          );
        } catch (error) {
          setPull({
            state: "error",
            error: errorText(error),
          });
        }
      };

      const percent = () => {
        const progress = pull();
        if (!progress.total || !progress.completed) return undefined;
        return Math.min(
          100,
          Math.round((progress.completed / progress.total) * 100),
        );
      };

      return (
        <div class="betterprompt-settings-list">
          <Show when={info()}>
            {(current) => (
              <>
                <Show
                  when={current().available}
                  fallback={
                    <>
                      <div>
                        Ollama is not running. Install it, then pull a tiny
                        model:
                      </div>
                      <code>ollama pull {tiny}</code>
                    </>
                  }
                >
                  <div>
                    Ollama is running
                    {current().models.length > 0
                      ? ` (${current().models.length} models installed)`
                      : ""}
                    .
                  </div>
                  <Show when={pull().state === "pulling"}>
                    <div>
                      Downloading {tiny}: {pull().status ?? "starting"}
                      {percent() !== undefined ? ` · ${percent()}%` : ""}
                    </div>
                    <div class="betterprompt-progress">
                      <span style={{ width: `${percent() ?? 5}%` }} />
                    </div>
                  </Show>
                  <Show when={pull().state === "done"}>
                    <div>
                      Downloaded {tiny}. Set <code>localModels</code> to{" "}
                      <code>["ollama/{tiny}"]</code>.
                    </div>
                  </Show>
                  <Show when={pull().state === "error"}>
                    <div>Download failed: {pull().error}</div>
                  </Show>
                </Show>
                <div class="betterprompt-settings-actions">
                  <button
                    type="button"
                    class="betterprompt-button"
                    disabled={
                      !current().available || pull().state === "pulling"
                    }
                    onClick={() => void start()}
                  >
                    {pull().state === "pulling"
                      ? "Downloading…"
                      : current().available
                        ? `Download ${tiny}`
                        : `Download ${tiny} (Ollama not running)`}
                  </button>
                  <button
                    type="button"
                    class="betterprompt-button"
                    onClick={() => void check()}
                  >
                    Refresh
                  </button>
                </div>
              </>
            )}
          </Show>
          <div class="betterprompt-settings-actions">
            <button
              type="button"
              class="betterprompt-button"
              onClick={() =>
                ctx.system.openExternal("https://ollama.com/library/qwen2.5")
              }
            >
              Browse models
            </button>
            <button
              type="button"
              class="betterprompt-button"
              onClick={() =>
                ctx.system.openExternal("https://opencode.ai/docs/models")
              }
            >
              OpenCode models
            </button>
            <button
              type="button"
              class="betterprompt-button"
              title="DwarfStar: a local inference engine for Metal, CUDA and ROCm"
              onClick={() =>
                ctx.system.openExternal("https://github.com/antirez/ds4")
              }
            >
              DwarfStar
            </button>
          </div>
        </div>
      );
    }

    function CacheRow() {
      const ui = ctx.ui;
      // The sqlite store lives on the server, so its size arrives over RPC;
      // older server parts have no cacheStats and show as unavailable.
      const [serverSize, setServerSize] = createSignal<number | undefined>();
      const [localSize, setLocalSize] = createSignal(cache.size);
      const refresh = async () => {
        const client = cacheClient();
        if (!client.cacheStats) return;
        try {
          setServerSize((await client.cacheStats()).size);
        } catch {
          setServerSize(undefined);
        }
      };
      void refresh();
      const clear = async () => {
        await clearCache();
        setLocalSize(0);
        await refresh();
      };
      return (
        <div class="betterprompt-settings-list">
          <div>
            Local: {localSize()} · Server:{" "}
            {serverSize() === undefined ? "unavailable" : serverSize()}
          </div>
          <ui.TextInput
            label="TTL (ms)"
            placeholder="0"
            value={String(cacheTTL())}
            onInput={(value) => {
              const ms = Number(value);
              setCacheTTL(Number.isFinite(ms) && ms > 0 ? Math.trunc(ms) : 0);
            }}
          />
          <div class="betterprompt-settings-actions">
            <button
              type="button"
              class="betterprompt-button"
              onClick={() => void clear()}
            >
              Clear cache
            </button>
          </div>
        </div>
      );
    }

    /**
     * Settings action for the in-app optimizer.
     *
     * A preview spends model calls, so nothing runs until the button is
     * clicked; the proposal is then applied or reset explicitly. The server
     * keeps the pending proposal, this row only shows it.
     */
    function PersonalizationRow() {
      const ui = ctx.ui;
      const [running, setRunning] = createSignal(false);
      const [preview, setPreview] = createSignal<
        PersonalizeOutput | undefined
      >();
      const [message, setMessage] = createSignal<string | undefined>();

      const call = async (
        input: PersonalizeInput,
      ): Promise<PersonalizeOutput | undefined> => {
        try {
          return (await ctx.client
            .rpc(Complete)
            .personalize(input)) as PersonalizeOutput;
        } catch (error) {
          setMessage(textOf(error));
          return undefined;
        }
      };

      const run = async () => {
        setRunning(true);
        setMessage(undefined);
        try {
          const result = await call({
            action: "preview",
            models: modelChain("prompt"),
            count: 2,
            feedbackPath: feedbackPath(),
          });
          if (!result) return;
          setPreview(result.cases ? result : undefined);
          if (result.notice) setMessage(textOf(result.notice));
        } finally {
          setRunning(false);
        }
      };

      const apply = async () => {
        setRunning(true);
        try {
          const result = await call({ action: "apply" });
          if (result?.notice) setMessage(textOf(result.notice));
        } finally {
          setRunning(false);
        }
      };

      const reset = async () => {
        setRunning(true);
        try {
          const result = await call({ action: "reset" });
          setPreview(undefined);
          if (result?.notice) setMessage(textOf(result.notice));
        } finally {
          setRunning(false);
        }
      };

      const score = (value: unknown) =>
        typeof value === "number" && Number.isFinite(value)
          ? value.toFixed(2)
          : "?";

      return (
        <div class="betterprompt-settings-list">
          <div class="betterprompt-settings-actions betterprompt-settings-actions-end">
            <ui.Button
              size="small"
              disabled={running()}
              onClick={() => void run()}
            >
              {running() ? "Working…" : "Preview"}
            </ui.Button>
            <ui.Button
              size="small"
              disabled={running() || !preview()}
              onClick={() => void apply()}
            >
              Apply
            </ui.Button>
            <ui.Button
              size="small"
              disabled={running()}
              onClick={() => void reset()}
            >
              Reset
            </ui.Button>
          </div>
          <Show when={message()}>
            {(text) => <div class="betterprompt-settings-note">{text()}</div>}
          </Show>
          <Show when={preview()}>
            {(result) => (
              <>
                <div class="betterprompt-settings-note">
                  {textOf(result().cases ?? "?")} feedback cases · before{" "}
                  {score(result().before)} → after {score(result().after)}
                </div>
                <div class="betterprompt-diff">
                  <For each={Array.isArray(result().diff) ? result().diff : []}>
                    {(line) => (
                      <div
                        class={`betterprompt-diff-line betterprompt-diff-${diffKind(line?.kind)}`}
                      >
                        {diffKind(line?.kind) === "added"
                          ? "+ "
                          : diffKind(line?.kind) === "removed"
                            ? "- "
                            : "  "}
                        {textOf(line?.text)}
                      </div>
                    )}
                  </For>
                </div>
              </>
            )}
          </Show>
        </div>
      );
    }

    function Settings() {
      const ui = ctx.ui;
      return (
        <ui.SettingsLayout
          title="BetterPrompt"
          description="Autocorrect and model-backed completions for prompts."
          actions={<Logo />}
        >
          <ui.SettingsSection title="Models">
            <ui.SettingsRow
              id="models"
              title="Completion models"
              description="Set quickModel, smartModel, localModels and fallbackModels in opencode.json."
            >
              <div class="betterprompt-settings-list">
                <div>
                  Quick: {quickModel ?? localModels[0] ?? `${freeModel} (free)`}
                </div>
                <div>
                  Smart: {smartModel ?? localModels[0] ?? `${freeModel} (free)`}
                </div>
                <div>
                  Local:{" "}
                  {localModels.length > 0 ? localModels.join(", ") : "none"}
                </div>
                <div>
                  Fallbacks:{" "}
                  {fallbackModels.length > 0
                    ? fallbackModels.join(", ")
                    : "none"}
                </div>
              </div>
            </ui.SettingsRow>
            <ui.SettingsRow
              id="download"
              title="Download a small local model"
              description="Completions do not need much juice, so a tiny model is enough."
            >
              <DownloadRow />
            </ui.SettingsRow>
          </ui.SettingsSection>
          <ui.SettingsSection title="Effort">
            <ui.SettingsRow
              id="effort"
              title="Effort levels"
              description="Alt+Shift+. and Alt+Shift+, cycle these levels; each level can pick a model, variant and suggestion count."
            >
              <div class="betterprompt-settings-list">
                <div>
                  {effortLevels
                    .map((level) =>
                      level.paid ? `${level.name} (paid)` : level.name,
                    )
                    .join(" → ")}
                </div>
              </div>
            </ui.SettingsRow>
            <ui.SettingsRow
              id="count"
              title="Suggestions per request"
              description="How many completion versions to request (1-6). The default is two. Set count in opencode.json to persist; each effort level can override it."
            >
              <ui.TextInput
                label="Suggestions"
                placeholder="2"
                value={countOverride()?.toString() ?? ""}
                onInput={(value) => {
                  const count = Number(value);
                  setCountOverride(
                    Number.isFinite(count) && count > 0
                      ? Math.min(6, Math.trunc(count))
                      : undefined,
                  );
                  clearCache();
                }}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              id="panel-height"
              title="Completion panel height"
              description="Fixed height of the completion panel: 50vh is half the screen, and the preview scrolls inside it. Accepts any CSS length; the panel is never shorter than three suggestion rows need. Set panelHeight in opencode.json to persist."
            >
              <ui.TextInput
                label="Panel height"
                placeholder="50vh"
                value={panelHeight()}
                onInput={(value) => setPanelHeight(parsePanelHeight(value))}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              id="continuous"
              title="Continuous mode"
              description="Refreshes the suggestion as you type (debounced), at the continuous effort level. Alt+C toggles it. Set continuous and continuousEffort in opencode.json to persist."
            >
              <div class="betterprompt-settings-list">
                <ui.Switch
                  label="Continuous mode"
                  checked={continuous()}
                  onChange={() => toggleContinuous()}
                />
                <ui.Select
                  label="Continuous effort"
                  options={effortLevels.map((level) => ({
                    value: level.name,
                    label: level.name,
                  }))}
                  value={
                    effortLevels[effortIndex()]?.name ?? continuousEffortName
                  }
                  onChange={(value) => {
                    const index = effortLevels.findIndex(
                      (level) => level.name === value,
                    );
                    if (index >= 0) {
                      setEffortTouched(true);
                      setEffortIndex(index);
                      clearCache();
                    }
                  }}
                />
              </div>
            </ui.SettingsRow>
            <ui.SettingsRow
              id="continuous-delay"
              title="Continuous mode delay"
              description="How long to wait after typing before refreshing in continuous mode, so the model is not overwhelmed. Set continuousDelay in opencode.json to persist."
            >
              <ui.TextInput
                label="Delay (ms)"
                placeholder="1200"
                value={String(continuousDelay())}
                onInput={(value) => {
                  const ms = Number(value);
                  setContinuousDelay(
                    Number.isFinite(ms) && ms >= 200
                      ? Math.min(ms, 10_000)
                      : 1200,
                  );
                }}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              id="terse"
              title="Terse mode"
              description="Keep only the words that carry meaning in completions. Alt+T toggles it, and the pill above the composer shows when it is on. Set terse in opencode.json to persist."
            >
              <ui.Switch
                label="Terse output"
                checked={terse()}
                onChange={() => toggleTerse()}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              id="auto-word"
              title="Automatic word completion"
              description="Show a word completion while typing, after a short delay. Set autoWord and autoWordDelay in opencode.json to persist."
            >
              <ui.Switch
                label="Complete words while typing"
                checked={autoWordEnabled()}
                onChange={(checked) => setAutoWordEnabled(checked)}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              id="combine-paid"
              title="Paid models for combining"
              description="Try paid models first when merging a multi-selection. Alt+P toggles it, and it never changes the effort level. Set combinePaid in opencode.json to persist."
            >
              <ui.Switch
                label="Use paid models when combining"
                checked={combinePaid()}
                onChange={() => toggleCombinePaid()}
              />
            </ui.SettingsRow>
          </ui.SettingsSection>
          <ui.SettingsSection title="Context">
            <ui.SettingsRow
              id="context-compaction"
              title="Context compaction"
              description="For long prompts, ask the completion model which context to keep before answering. Off by default; below the threshold the text is truncated deterministically. Set contextCompaction and contextCompactionThreshold in opencode.json to persist."
            >
              <div class="betterprompt-settings-list">
                <ui.Switch
                  label="Compact long context with the model"
                  checked={contextCompactionEnabled()}
                  onChange={(checked) => {
                    setContextCompactionEnabled(checked);
                    clearCache();
                  }}
                />
                <ui.TextInput
                  label="Threshold (characters)"
                  placeholder={String(DEFAULT_CONTEXT_COMPACTION_THRESHOLD)}
                  value={String(contextCompactionThreshold())}
                  onInput={(value) => {
                    const threshold = Number(value);
                    if (Number.isFinite(threshold) && threshold > 0) {
                      setContextCompactionThreshold(
                        Math.min(Math.trunc(threshold), 1_000_000),
                      );
                      clearCache();
                    }
                  }}
                />
              </div>
            </ui.SettingsRow>
          </ui.SettingsSection>
          <ui.SettingsSection title="Hotkeys">
            <ui.SettingsRow
              id="hotkeys"
              title="Keyboard shortcuts"
              description="Every BetterPrompt binding."
            >
              <div class="betterprompt-settings-list betterprompt-hotkey-list">
                <For each={HOTKEYS}>
                  {(hotkey) => (
                    <div class="betterprompt-hotkey-item">
                      <For each={hotkey.keys}>
                        {(key, index) => (
                          <>
                            {index() > 0 ? " / " : ""}
                            <kbd>{key}</kbd>
                          </>
                        )}
                      </For>{" "}
                      {hotkey.settings}
                    </div>
                  )}
                </For>
              </div>
            </ui.SettingsRow>
          </ui.SettingsSection>
          <ui.SettingsSection title="Prose">
            <ui.SettingsRow
              id="autocorrect"
              title="Autocorrect"
              description="Fixes typos as you type. Alt+A toggles it, and Backspace or Ctrl+Z right after a fix restores what you typed and leaves that word alone. Set autocorrect in opencode.json to persist."
            >
              <ui.Switch
                label="Enable autocorrect"
                checked={autocorrectEnabled()}
                onChange={(checked) => setAutocorrect(checked)}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              id="autocorrect-touch"
              title="Autocorrect on touch devices"
              description="Phones and tablets already have keyboard autocorrect, so the plugin only corrects there when this is on. Set autocorrectTouch in opencode.json to persist."
            >
              <ui.Switch
                label="Autocorrect on touch devices"
                checked={autocorrectTouch()}
                onChange={(checked) => setAutocorrectTouch(checked)}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              id="map-only"
              title="Built-in typo map only"
              description="Skip aspell and apply only the built-in typo map, in this window and to the server's word corrections. Set mapOnly in opencode.json to persist."
            >
              <ui.Switch
                label="Use only the built-in typo map"
                checked={mapOnly()}
                onChange={(checked) => setMapOnly(checked)}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              id="vale"
              title="Vale style check"
              description="Checks full-prompt completions with Vale. Set vale, valeConfig and valeStyle in opencode.json to persist these choices."
            >
              <ui.Switch
                label="Enable Vale"
                checked={valeEnabled()}
                onChange={(checked) => {
                  setValeEnabled(checked);
                  clearCache();
                }}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              id="vale-config"
              title="Vale config file"
              description="Full path to a .vale.ini. Takes precedence over the built-in profile."
            >
              <ui.TextInput
                label="Vale config path"
                placeholder="/home/you/.vale.ini"
                value={valeConfig()}
                onInput={(value) => {
                  setValeConfig(value);
                  clearCache();
                }}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              id="vale-style"
              title="Built-in Vale profile"
              description="Used when no config file is set. Its style package is downloaded on first use."
            >
              <ui.Select
                label="Vale profile"
                options={VALE_STYLE_OPTIONS}
                value={valeStyle()}
                onChange={(value) => {
                  setValeStyle(value);
                  clearCache();
                }}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              id="harper"
              title="Harper grammar check"
              description="Checks full-prompt completions for grammar and wording with Harper, which runs locally. Set harper in opencode.json to persist this choice."
            >
              <ui.Switch
                label="Enable Harper"
                checked={harperEnabled()}
                onChange={(checked) => {
                  setHarperEnabled(checked);
                  clearCache();
                }}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              id="proselint"
              title="Proselint style check"
              description="Repairs full-prompt completions with proselint when it is installed on the server. Set proselint in opencode.json to persist."
            >
              <ui.Switch
                label="Enable proselint"
                checked={proselintEnabled()}
                onChange={(checked) => {
                  setProselintEnabled(checked);
                  clearCache();
                }}
              />
            </ui.SettingsRow>
          </ui.SettingsSection>
          <ui.SettingsSection title="Feedback and cache">
            <ui.SettingsRow
              id="feedback"
              title="Suggestion feedback"
              description="Records what you do with each suggestion so the optimizer can learn from it. Set feedback and feedbackPath in opencode.json to persist these choices."
            >
              <div class="betterprompt-settings-list">
                <ui.Switch
                  label="Record feedback"
                  checked={feedbackEnabled()}
                  onChange={(checked) => setFeedbackEnabled(checked)}
                />
                <ui.TextInput
                  label="Feedback log path"
                  placeholder={defaultFeedbackPath()}
                  value={feedbackPath()}
                  onInput={(value) => setFeedbackPath(value)}
                />
              </div>
            </ui.SettingsRow>
            <ui.SettingsRow
              id="cache"
              title="Suggestion cache"
              description="Completed batches are kept in memory and in a disposable server store. TTL is the maximum age in milliseconds (0 never expires); clearing drops both copies. Set cacheTTL in opencode.json to persist it."
            >
              <CacheRow />
            </ui.SettingsRow>
          </ui.SettingsSection>
          <ui.SettingsSection title="Personalization">
            <ui.SettingsRow
              id="personalize"
              title="Personalize from my feedback"
              description="Runs the optimizer over your feedback log and appends what it learns to the completion style guide. It spends model calls, so it only runs when you click; Apply saves the preview and Reset removes it."
            >
              <PersonalizationRow />
            </ui.SettingsRow>
          </ui.SettingsSection>
        </ui.SettingsLayout>
      );
    }

    ctx.add(SettingsPage, {
      id: "betterprompt",
      icon: "settings-gear",
      get title() {
        return "BetterPrompt";
      },
      entries: [
        {
          id: "models",
          title: "Completion models",
          keywords: "quick smart local fallback",
        },
        {
          id: "download",
          title: "Download a small local model",
          keywords: "ollama free tiny",
        },
        { id: "effort", title: "Effort levels", keywords: "effort hotkey" },
        {
          id: "count",
          title: "Suggestions per request",
          keywords: "count versions variants suggestions",
        },
        {
          id: "panel-height",
          title: "Completion panel height",
          keywords: "height size panel screen 50vh",
        },
        {
          id: "continuous",
          title: "Continuous mode",
          keywords: "continuous live follow typing debounce refresh",
        },
        {
          id: "continuous-delay",
          title: "Continuous mode delay",
          keywords: "continuous live delay debounce latency throttle",
        },
        {
          id: "terse",
          title: "Terse mode",
          keywords: "terse caveman brevity short tokens",
        },
        {
          id: "auto-word",
          title: "Automatic word completion",
          keywords: "auto word automatic hint typing while",
        },
        {
          id: "combine-paid",
          title: "Paid models for combining",
          keywords: "combine merge multi-select paid models",
        },
        {
          id: "context-compaction",
          title: "Context compaction",
          keywords:
            "context compaction long prompt truncate threshold model select budget",
        },
        {
          id: "hotkeys",
          title: "Keyboard shortcuts",
          keywords: "hotkeys keys bindings shortcuts",
        },
        {
          id: "autocorrect",
          title: "Autocorrect",
          keywords: "autocorrect typo spelling correction override undo",
        },
        {
          id: "autocorrect-touch",
          title: "Autocorrect on touch devices",
          keywords: "autocorrect touch mobile phone tablet coarse pointer",
        },
        {
          id: "map-only",
          title: "Built-in typo map only",
          keywords: "map only aspell dictionary typo offline",
        },
        {
          id: "vale",
          title: "Vale style check",
          keywords: "vale prose lint style",
        },
        {
          id: "vale-config",
          title: "Vale config file",
          keywords: "vale config ini path",
        },
        {
          id: "vale-style",
          title: "Built-in Vale profile",
          keywords: "vale microsoft google proselint write-good",
        },
        {
          id: "harper",
          title: "Harper grammar check",
          keywords: "harper grammar spelling wasm prose",
        },
        {
          id: "proselint",
          title: "Proselint style check",
          keywords: "proselint prose lint style repair",
        },
        {
          id: "feedback",
          title: "Suggestion feedback",
          keywords: "feedback log path jsonl optimizer",
        },
        {
          id: "cache",
          title: "Suggestion cache",
          keywords: "cache ttl clear sqlite lru",
        },
        {
          id: "personalize",
          title: "Personalize from my feedback",
          keywords:
            "personalize optimize skill feedback model calls preview apply reset",
        },
      ],
      render: () => <Settings />,
    });

    ctx.add(Style, CSS);
    ctx.add(Slot, { at: "window.bottom", render: () => <Driver /> });

    // Keep the active effort and paid/local ordering visible above the composer.
    ctx.add(ComposerPill, {
      id: "mode",
      show: (input) => {
        // The pill sits above one session's composer: show and set that
        // session's effort, not the routed one's.
        const key = input?.session?.key ?? sessionKey();
        const index = effortIndex(key);
        const level = effortLevels[index] ?? effortLevels[0];
        const hasLocal = localModels.length > 0;
        const icon: "bolt" | "cube" = level.paid ? "bolt" : "cube";
        // Only claim "local" when a local model is actually configured.
        const mode = level.paid ? "paid" : hasLocal ? "local" : undefined;
        const order = level.paid
          ? "paid models first"
          : hasLocal
            ? "local models first"
            : "your preferred models first (no local model configured)";
        const text = composer()?.text() ?? "";
        const reason = recommendationReason(
          level.name,
          panel().suggestions.length,
          text,
        );
        const label = `${level.name}${mode ? ` · ${mode}` : ""}${terse(key) ? " · terse" : ""}${autocorrectEnabled() ? "" : " · autocorrect off"}`;
        const title = `BetterPrompt ${level.name}: ${order}${terse(key) ? ", terse output" : ""}. Autocorrect ${autocorrectEnabled() ? "on" : "off"}. Prompt completion always uses paid models first. Models: ${levelModelLabel(level)}`;
        return {
          icon,
          // The host owns the capsule and draws no border we can style, so a
          // paid level is marked by the icon tone, the label and the rows.
          tone: level.paid ? ("warning" as const) : undefined,
          // The host truncates the capsule, so the full reason stays in title.
          label: reason && text ? `${label} · ${reason}` : label,
          title: reason ? `${title}. ${reason}` : `${title}.`,
          // The pill doubles as the effort picker: one row per level.
          rows: effortLevels.map((option, row) => {
            const active = row === index;
            // The resolved model comes first so the user sees what will
            // answer; the state markers stay readable after it.
            const markers = [
              active ? "active" : undefined,
              option.paid ? "paid" : undefined,
            ].filter((marker): marker is string => marker !== undefined);
            const detail = levelModelDetail(option);
            return {
              id: `effort-${row}`,
              label: option.name,
              icon: option.paid ? ("bolt" as const) : ("cube" as const),
              // Paid rows warn even when active: the capsule cannot show a
              // border, so the icon color is the only paid indicator left.
              tone: option.paid
                ? ("warning" as const)
                : active
                  ? ("success" as const)
                  : undefined,
              detail:
                markers.length > 0
                  ? `${detail} · ${markers.join(" · ")}`
                  : detail,
              run: () => {
                if (row === index) return;
                setEffortIndex(row, key);
                clearCache();
              },
            };
          }),
        };
      },
    });

    return () => {
      keyTarget?.removeEventListener(
        "keydown",
        onKeyDown as EventListener,
        true,
      );
      if (typeof document !== "undefined") {
        document.removeEventListener("pointerdown", onPointerDown, true);
      }
    };
  },
});
