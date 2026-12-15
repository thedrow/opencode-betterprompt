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
  /** The Accept/Discard box is for a multi-select combine. */
  confirmCombine?: boolean;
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

/** Suggestions per page when the cards list cannot be measured. */
const PAGE_SIZE = 5;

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
function Logo() {
  return (
    <>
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
      <span class="betterprompt-name">BetterPrompt</span>
    </>
  );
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
.betterprompt-panel {
  width: min(960px, calc(100% - 24px));
  margin: 0 auto 10px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  font-size: 13px;
  line-height: 1.45;
  color: CanvasText;
  background: color-mix(in srgb, Canvas 92%, transparent);
  border: 1px solid color-mix(in srgb, CanvasText 18%, transparent);
  border-radius: 12px;
  box-shadow: 0 6px 24px rgb(0 0 0 / 0.18);
  backdrop-filter: blur(12px);
  /* Fixed height: the panel never resizes between completions. */
  height: var(--betterprompt-panel-height, 50vh);
  overflow: hidden;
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
}
.betterprompt-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  flex: none;
  /* The header holds many chips plus the actions. On a narrow window it
     must clip and shrink instead of wrapping and pushing the fixed-height
     panel apart. */
  flex-wrap: nowrap;
  min-width: 0;
  overflow: hidden;
}
.betterprompt-name { flex: none; white-space: nowrap; font-weight: 650; letter-spacing: 0.01em; }
/* Every chip is a shrinkable, ellipsized single line: the name, logo and
   actions keep their size, the chips give way first. */
.betterprompt-head > .betterprompt-badge,
.betterprompt-head > .betterprompt-muted,
.betterprompt-head > .betterprompt-error {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.betterprompt-logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  /* A solid chip with a filled mark, not a tinted outline: the panel is
     13px, and a hairline glyph at that size read as a smudge. Every color
     is a literal so the mark looks the same on every host theme; a system
     color such as AccentColor follows the OS accent instead. */
  width: 30px;
  height: 30px;
  border-radius: 9px;
  opacity: 1;
  color: #ffffff;
  background: #5b5bd6;
  border: 1px solid rgb(255 255 255 / 0.22);
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.35);
}
.betterprompt-logo svg {
  display: block;
  width: 22px;
  height: 22px;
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
  padding: 0 7px;
  border-radius: 999px;
  font-weight: 600;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  background: color-mix(in srgb, CanvasText 10%, transparent);
}
.betterprompt-muted { opacity: 0.62; }
.betterprompt-error { color: #e5484d; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 48ch; }
.betterprompt-confirm {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  padding: 5px 10px;
  border-radius: 7px;
  font-size: 13px;
  font-weight: 600;
  color: color-mix(in srgb, #e5a50d 85%, CanvasText);
  background: color-mix(in srgb, #e5a50d 12%, transparent);
  border: 1px solid color-mix(in srgb, #e5a50d 45%, transparent);
}
.betterprompt-confirm kbd {
  font: inherit;
  font-size: 12px;
  padding: 0 6px;
  border-radius: 5px;
  border: 1px solid color-mix(in srgb, CanvasText 30%, transparent);
  background: color-mix(in srgb, CanvasText 8%, transparent);
}
.betterprompt-confirm-count {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.betterprompt-confirm-count .betterprompt-button {
  font-size: 14px;
  font-weight: 700;
  padding: 0 7px;
  opacity: 1;
}
/* The Accept/Discard box: compact, inside the panel, never focuses itself. */
.betterprompt-accept {
  color: color-mix(in srgb, #4c8dff 85%, CanvasText);
  background: color-mix(in srgb, #4c8dff 10%, transparent);
  border-color: color-mix(in srgb, #4c8dff 45%, transparent);
}
.betterprompt-accept-actions {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: auto;
}
.betterprompt-accept .betterprompt-button {
  padding: 0 9px;
  font-weight: 650;
  opacity: 1;
  border: 1px solid color-mix(in srgb, CanvasText 25%, transparent);
}
.betterprompt-accept-yes {
  color: color-mix(in srgb, #2fbf71 85%, CanvasText);
  border-color: color-mix(in srgb, #2fbf71 55%, transparent) !important;
  background: color-mix(in srgb, #2fbf71 14%, transparent);
}
.betterprompt-accept-no {
  color: color-mix(in srgb, #e5484d 85%, CanvasText);
  border-color: color-mix(in srgb, #e5484d 45%, transparent) !important;
  background: color-mix(in srgb, #e5484d 10%, transparent);
}
.betterprompt-actions {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 0;
  border-radius: 7px;
  background: color-mix(in srgb, CanvasText 5%, transparent);
}
.betterprompt-hint {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 6px 18px;
  align-items: center;
  font-size: 13px;
  line-height: 1.65;
  color: color-mix(in srgb, CanvasText 85%, transparent);
  /* Fixed height in every panel state: the legend never resizes between
     states, it scrolls instead. */
  flex: none;
  box-sizing: border-box;
  height: 7em;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: thin;
  padding: 4px 0 6px;
}
.betterprompt-key {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 3px 6px;
  min-width: 0;
}
/* A hotkey that does nothing in this state stays on screen, muted and after
   the relevant ones, so the legend never changes size or loses an entry. */
.betterprompt-key-muted {
  opacity: 0.42;
}
.betterprompt-key-muted kbd {
  color: color-mix(in srgb, CanvasText 55%, transparent);
  border-color: color-mix(in srgb, CanvasText 22%, transparent);
  background: color-mix(in srgb, CanvasText 5%, transparent);
}
.betterprompt-hint kbd {
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  line-height: 1.55;
  padding: 2px 7px;
  border-radius: 5px;
  color: AccentColor;
  border: 1px solid color-mix(in srgb, AccentColor 55%, transparent);
  background: color-mix(in srgb, AccentColor 15%, transparent);
}
/* The controls strip follows Spectrum's visual language (flat 2px tracks,
   pill handles, 4px radii and quiet gray fills) while taking its colors from
   the host theme, so it reads as part of the panel in light and dark. No
   Spectrum package runs here: @adobe/react-spectrum is React-only, and
   @spectrum-web-components ships lit custom elements with shadow DOM and its
   own theme, which would bypass the host theme; @spectrum-css is only the
   visual language, which is what this borrows. */
.betterprompt-controls {
  display: flex;
  align-items: center;
  gap: 14px;
  flex: none;
  min-width: 0;
  padding: 3px 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
}
.betterprompt-control {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  min-height: 24px;
}
.betterprompt-control-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  opacity: 0.5;
}
.betterprompt-control-value {
  font-size: 11px;
  font-weight: 600;
  min-width: 4ch;
  opacity: 0.8;
}
.betterprompt-slider {
  appearance: none;
  -webkit-appearance: none;
  width: 96px;
  height: 20px;
  margin: 0;
  background: transparent;
  cursor: pointer;
}
.betterprompt-slider:disabled { opacity: 0.4; cursor: default; }
.betterprompt-slider::-webkit-slider-runnable-track {
  height: 2px;
  border-radius: 999px;
  background: linear-gradient(
    to right,
    #4c8dff var(--betterprompt-fill, 0%),
    color-mix(in srgb, CanvasText 22%, transparent) var(--betterprompt-fill, 0%)
  );
}
.betterprompt-slider::-webkit-slider-thumb {
  appearance: none;
  -webkit-appearance: none;
  width: 14px;
  height: 14px;
  margin-top: -6px;
  border-radius: 50%;
  border: 1px solid color-mix(in srgb, CanvasText 45%, transparent);
  background: Canvas;
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.25);
}
.betterprompt-slider:focus-visible::-webkit-slider-thumb {
  border-color: #4c8dff;
  box-shadow: 0 0 0 2px color-mix(in srgb, #4c8dff 35%, transparent);
}
.betterprompt-slider::-moz-range-track {
  height: 2px;
  border-radius: 999px;
  background: color-mix(in srgb, CanvasText 22%, transparent);
}
.betterprompt-slider::-moz-range-progress {
  height: 2px;
  border-radius: 999px;
  background: #4c8dff;
}
.betterprompt-slider::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1px solid color-mix(in srgb, CanvasText 45%, transparent);
  background: Canvas;
}
.betterprompt-stepper {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  border-radius: 5px;
  background: color-mix(in srgb, CanvasText 6%, transparent);
}
.betterprompt-stepper output {
  min-width: 2ch;
  text-align: center;
  font-size: 12px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
.betterprompt-stepper-button {
  all: unset;
  cursor: pointer;
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  border-radius: 5px;
  font-size: 13px;
  line-height: 1;
}
.betterprompt-stepper-button:hover { background: color-mix(in srgb, CanvasText 12%, transparent); }
.betterprompt-stepper-button:disabled { opacity: 0.35; cursor: default; }
.betterprompt-toggles { gap: 10px; }
.betterprompt-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.betterprompt-toggle-label { font-size: 11px; opacity: 0.72; }
.betterprompt-prompt {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  flex: none;
  min-width: 0;
}
.betterprompt-prompt-input {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 26px;
  max-height: 52px;
  resize: none;
  font: inherit;
  font-size: 13px;
  line-height: 1.45;
  padding: 5px 9px;
  color: CanvasText;
  background: color-mix(in srgb, Canvas 65%, transparent);
  border: 1px solid color-mix(in srgb, CanvasText 24%, transparent);
  border-radius: 7px;
  outline: none;
}
.betterprompt-prompt-input:focus {
  border-color: #4c8dff;
  box-shadow: 0 0 0 1px #4c8dff;
}
/* The prompt box and its ghost share one field: the mirror sits exactly over
   the textarea's text so the grey suggestion lands right after the selection
   (or at the end) without ever being editable. */
.betterprompt-prompt-field {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
}
.betterprompt-prompt-field .betterprompt-prompt-input { flex: 1 1 auto; }
.betterprompt-prompt-mirror {
  position: absolute;
  inset: 1px;
  padding: 4px 7px;
  font: inherit;
  font-size: 12px;
  line-height: 1.4;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
  color: transparent;
}
.betterprompt-prompt-ghost {
  color: color-mix(in srgb, CanvasText 45%, transparent);
  font-style: italic;
  border-radius: 3px;
  background: color-mix(in srgb, CanvasText 7%, transparent);
}
.betterprompt-prompt-actions {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: none;
}
.betterprompt-prompt-actions .betterprompt-button {
  font-size: 11px;
  font-weight: 650;
  padding: 3px 8px;
  border: 1px solid color-mix(in srgb, CanvasText 18%, transparent);
  border-radius: 5px;
  opacity: 0.9;
}
.betterprompt-prompt-accept {
  color: #ffffff;
  background: #4c8dff;
  border-color: #4c8dff !important;
}
.betterprompt-prompt-accept:hover { background: #3b7ce5; }
.betterprompt-button:disabled { opacity: 0.35; cursor: default; }
.betterprompt-button:disabled:hover { background: none; }
.betterprompt-replaced { gap: 6px; }
.betterprompt-replaced-undo { font-weight: 650; }
.betterprompt-settings-list kbd {
  font-size: 11px;
  font-weight: 600;
  padding: 0 5px;
  border-radius: 4px;
  color: AccentColor;
  border: 1px solid color-mix(in srgb, AccentColor 55%, transparent);
  background: color-mix(in srgb, AccentColor 15%, transparent);
}
.betterprompt-spinner {
  flex: none;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 2px solid color-mix(in srgb, CanvasText 20%, transparent);
  border-top-color: CanvasText;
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
.betterprompt-cards {
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-y: auto;
  min-height: 0;
  flex: 1 1 auto;
  padding-right: 3px;
}
.betterprompt-card {
  all: unset;
  cursor: pointer;
  display: flex;
  gap: 8px;
  align-items: flex-start;
  flex: none;
  padding: 6px 10px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, CanvasText 12%, transparent);
  background: color-mix(in srgb, CanvasText 3%, transparent);
}
.betterprompt-card:hover { border-color: color-mix(in srgb, CanvasText 30%, transparent); }
.betterprompt-card-active {
  border-color: color-mix(in srgb, #4c8dff 70%, CanvasText 10%);
  background: color-mix(in srgb, #4c8dff 12%, transparent);
}
.betterprompt-card-selected {
  border-color: color-mix(in srgb, #e5a50d 75%, CanvasText 10%);
  background: color-mix(in srgb, #e5a50d 10%, transparent);
}
.betterprompt-card-selected:hover {
  border-color: color-mix(in srgb, #e5a50d 90%, CanvasText 10%);
}
.betterprompt-check {
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  display: grid;
  place-items: center;
  font-size: 10px;
  font-weight: 700;
  color: #1b1b1b;
  background: #e5a50d;
}
.betterprompt-badge-paid {
  color: color-mix(in srgb, #e5a50d 85%, CanvasText);
  background: color-mix(in srgb, #e5a50d 16%, transparent);
}
.betterprompt-autocorrect {
  color: color-mix(in srgb, #2fbf71 80%, CanvasText);
  background: color-mix(in srgb, #2fbf71 16%, transparent);
}
.betterprompt-autocorrect-off {
  color: color-mix(in srgb, #e5484d 85%, CanvasText);
  background: color-mix(in srgb, #e5484d 14%, transparent);
}
.betterprompt-autocorrect-fixed {
  color: color-mix(in srgb, #e5484d 85%, CanvasText);
  background: color-mix(in srgb, #e5484d 18%, transparent);
}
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
  color: #e5484d;
  font-weight: 600;
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, #e5484d 60%, transparent);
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
  color: color-mix(in srgb, CanvasText 65%, transparent);
}
.betterprompt-fix-kept-label {
  flex: none;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  background: color-mix(in srgb, CanvasText 8%, transparent);
}
.betterprompt-fix-kept-code {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: pre;
  font-size: 12px;
  opacity: 0.8;
}
.betterprompt-card-recommended {
  border-color: color-mix(in srgb, #2fbf71 65%, CanvasText 10%);
  background: color-mix(in srgb, #2fbf71 10%, transparent);
}
.betterprompt-card-recommended:hover {
  border-color: color-mix(in srgb, #2fbf71 85%, CanvasText 10%);
}
.betterprompt-recommended {
  flex: none;
  align-self: flex-start;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: color-mix(in srgb, #2fbf71 80%, CanvasText);
  background: color-mix(in srgb, #2fbf71 16%, transparent);
}
.betterprompt-reason {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  flex: none;
  color: color-mix(in srgb, #2fbf71 70%, CanvasText);
}
.betterprompt-index {
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  display: grid;
  place-items: center;
  font-size: 10px;
  font-weight: 700;
  background: color-mix(in srgb, CanvasText 10%, transparent);
}
.betterprompt-text {
  /* The whole suggestion: cards grow and the fixed-height list scrolls. */
  min-width: 0;
  white-space: pre-wrap;
  word-break: break-word;
}
.betterprompt-preview {
  /* The full active suggestion, capped so the list keeps the room. */
  flex: 0 1 auto;
  max-height: 28%;
  min-height: 0;
  overflow: auto;
  padding: 6px 8px;
  border-radius: 7px;
  white-space: pre-wrap;
  word-break: break-word;
  background: color-mix(in srgb, CanvasText 4%, transparent);
  opacity: 0.85;
}
.betterprompt-empty { padding: 8px 6px; font-style: italic; }
.betterprompt-ghost {
  font-style: italic;
  opacity: 0.55;
}
.betterprompt-notice {
  width: fit-content;
  margin: 0 auto 8px;
  padding: 5px 14px;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: CanvasText;
  background: color-mix(in srgb, Canvas 92%, transparent);
  border: 1px solid color-mix(in srgb, CanvasText 18%, transparent);
  border-radius: 999px;
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.16);
  backdrop-filter: blur(12px);
}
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
      if (focus) requestPromptFocus();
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
              selection: selection ?? box.selection,
            },
      );
    }

    /** Track the box's selection without touching its text or undo history. */
    function selectPrompt(selection: { start: number; end: number }) {
      setPromptBox((box) => (box === undefined ? box : { ...box, selection }));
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
        promptInput?.focus();
        promptInput?.setSelectionRange(caret, caret);
      });
      return true;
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
      sequence++;
      combineToken++;
      inFlight?.abort();
      inFlight = undefined;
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
        confirmCombine: false,
        discarded: [],
      }));
    }

    /** Esc: serve a visible confirmation first, then dismiss the panel. */
    function dismissFromKey() {
      const state = untrack(panel);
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
        duration: undefined,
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
      if (!auto) openPromptBox(true);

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
          if (remote && serveCache(remote, mode, auto, text)) {
            cache.set(key, remote);
            return;
          }
        }
      }

      const controller = new AbortController();
      inFlight = controller;
      const id = ++sequence;
      const startedAt = Date.now();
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
        eta: estimate(mode),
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
          eta: undefined,
          cached: false,
        }));
      } catch (error) {
        // An aborted or superseded request is not a failure.
        if (id !== sequence || controller.signal.aborted) return;
        recordFailure(
          error instanceof Error ? error.message : String(error),
          auto,
        );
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
    }

    function isSelected(index: number): boolean {
      return panel().selected.includes(index);
    }

    /**
     * Merge the marked suggestions with one model request, then insert the
     * answer. Falls back to the local distinct-delta merge when no model is
     * available or the request fails.
     */
    async function acceptCombined(
      state: PanelState,
      target: NonNullable<ReturnType<typeof composer>>,
    ) {
      const selected = state.selected
        .map((item) => state.suggestions[item])
        .filter((item): item is string => typeof item === "string");
      const local = combineSuggestions(state.base, selected);
      const apply = (text: string) => {
        recordFeedback(
          "combine",
          state,
          text,
          state.selected[0] ?? state.index,
        );
        // A combined answer for a selected span replaces that span in the
        // box, exactly like a single suggestion, and keeps the box's Undo.
        if (state.selection && applyToPromptBox(text, state.selection)) {
          setCombinePaid(false);
          setPanel((now) => ({
            ...now,
            suggestions: [],
            selected: [],
            index: undefined,
            cached: false,
            confirm: false,
            confirmAccept: undefined,
            confirmCombine: false,
            selection: undefined,
            discarded: [],
          }));
          return;
        }
        suppressText = text;
        target.setText(text);
        target.focus();
        // Combining ends the multi-selection: no marks, no active card, and
        // the one-shot paid combine toggle back off.
        setCombinePaid(false);
        setPanel((now) => ({
          ...now,
          open: false,
          loading: false,
          error: undefined,
          suggestions: [],
          selected: [],
          index: undefined,
          cached: false,
          confirm: false,
          confirmAccept: undefined,
          confirmCombine: false,
          discarded: [],
        }));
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
        error: undefined,
        startedAt: Date.now(),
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
     * prompt. A multi-selection confirms the combined result instead.
     */
    function openConfirm(index: number) {
      const state = untrack(panel);
      if (!state.suggestions[index] || state.discarded.includes(index)) return;
      setPanel((now) => ({
        ...now,
        index,
        confirmAccept: index,
        confirmCombine: now.selected.length > 1,
      }));
    }

    /** Apply what the Accept/Discard box is asking about. */
    function applyPending() {
      const state = untrack(panel);
      const index = state.confirmAccept;
      if (index === undefined) return;
      const target = composer();
      if (!target) return;
      if (state.confirmCombine) {
        setPanel((now) => ({
          ...now,
          confirmAccept: undefined,
          confirmCombine: false,
        }));
        void acceptCombined(state, target);
        return;
      }
      const suggestion = state.suggestions[index];
      if (!suggestion) return;
      recordFeedback("accept", state, suggestion, index);
      // A suggestion made for a selected span goes back into the box, over
      // that span, so the box's own Undo (and Ctrl+Z) can take it back. The
      // panel stays open for exactly that: closing it would drop the undo.
      if (state.selection && applyToPromptBox(suggestion, state.selection)) {
        setPanel((now) => ({
          ...now,
          suggestions: [],
          selected: [],
          index: undefined,
          discarded: [],
          confirmAccept: undefined,
          confirmCombine: false,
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
      // Discarding a combined result keeps the marks and the cards: the box
      // only asked whether to apply the merge, so nothing else is cleared.
      if (state.confirmCombine) {
        setPanel((now) => ({
          ...now,
          confirmAccept: undefined,
          confirmCombine: false,
        }));
        return;
      }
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
          confirmCombine: false,
          discarded: [...now.discarded, index],
          selected: now.selected.filter((item) => item !== index),
          index: next,
        };
      });
    }

    function accept() {
      const state = untrack(panel);
      if (state.confirm) {
        confirmRequest(state.confirmPaid ? true : undefined);
        return;
      }
      // Enter on the open box applies it; the box is the only way through.
      if (state.confirmAccept !== undefined) {
        applyPending();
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
    }

    function cycle(delta: number) {
      setPanel((state) => {
        const visible = visibleIndices(state);
        if (visible.length === 0) return state;
        const at =
          state.index === undefined ? -1 : visible.indexOf(state.index);
        // From the unselected state, forward picks the recommended/first
        // card and backward picks the last; later presses wrap as before.
        if (at < 0) {
          const index = delta > 0 ? visible[0] : visible[visible.length - 1];
          return { ...state, index };
        }
        const index = visible[(at + delta + visible.length) % visible.length];
        return { ...state, index };
      });
    }

    /** Move the selection by `delta`, clamped to the first and last suggestion. */
    function move(delta: number) {
      setPanel((state) => {
        const visible = visibleIndices(state);
        if (visible.length === 0) return state;
        const at =
          state.index === undefined ? -1 : visible.indexOf(state.index);
        // The first move from the unselected state picks the recommended
        // card going forward and the last card going backward.
        if (at < 0) {
          const index = delta > 0 ? visible[0] : visible[visible.length - 1];
          return { ...state, index };
        }
        const position = Math.max(0, Math.min(visible.length - 1, at + delta));
        const index = visible[position];
        return index === state.index ? state : { ...state, index };
      });
      revealSelected();
    }

    /** How many suggestion cards fit in the visible list, at least one. */
    function pageSize(): number {
      const list = cardsElement;
      const card = list?.querySelector<HTMLElement>(".betterprompt-card");
      if (!list || !card) return PAGE_SIZE;
      const height =
        list.clientHeight || list.getBoundingClientRect().height || 0;
      const row = card.getBoundingClientRect().height || card.offsetHeight || 0;
      if (height <= 0 || row <= 0) return PAGE_SIZE;
      return Math.max(1, Math.floor(height / row));
    }

    /** Keep the selected card visible after a keyboard move. */
    function revealSelected() {
      const card = cardsElement?.querySelector<HTMLElement>(
        ".betterprompt-card-active",
      );
      card?.scrollIntoView?.({ block: "nearest" });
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

    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229)
        return;
      // Keys typed in the prompt box belong to it: arrows move its caret,
      // Enter replaces the prompt and Esc discards it (its own handler does
      // that). Never navigate suggestions from inside the box.
      if (
        promptInput !== undefined &&
        event.target instanceof Node &&
        promptInput.contains(event.target)
      )
        return;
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
        else if (key === "ArrowRight") move(pageSize());
        else move(-pageSize());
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
        panel().confirmAccept === undefined &&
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
        panel().confirmAccept === undefined &&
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
          visibleIndices(panel()).length > 0),
      run: () => accept(),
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
      run: () => dismissFromKey(),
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
                void request(now.mode, { auto: now.auto });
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
      const ui = ctx.ui;
      const current = () => {
        const index = panel().index;
        return index === undefined ? undefined : panel().suggestions[index];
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
      // The whole suggestion, with the part that would be added in grey.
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
        if (!suggestion || !box) return undefined;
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
      const status = () => {
        const state = panel();
        if (state.loading) {
          const elapsedMs = elapsed();
          const eta = state.eta ?? 0;
          if (eta > 0 && elapsedMs > eta)
            return `${(elapsedMs / 1000).toFixed(1)}s · slower than usual`;
          return `${(elapsedMs / 1000).toFixed(1)}s / ~${(Math.max(eta, elapsedMs) / 1000).toFixed(1)}s`;
        }
        const count = visibleIndices(state).length;
        if (state.cached)
          return `${count} suggestion${count === 1 ? "" : "s"} · cached`;
        if (state.error !== undefined || state.duration === undefined)
          return "";
        return `${count} suggestion${count === 1 ? "" : "s"} in ${(state.duration / 1000).toFixed(1)}s`;
      };

      return (
        <Show when={panel().open || panel().error !== undefined}>
          <div
            class="betterprompt-panel"
            ref={(element) => (panelElement = element)}
            style={`--betterprompt-panel-height: ${panelHeight()};`}
          >
            <div class="betterprompt-head">
              <Logo />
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
                Autocorrect {autocorrectEnabled() ? "on" : "off"}
              </span>
              <Show when={panel().loading}>
                <span class="betterprompt-spinner" />
              </Show>
              <Show when={status()}>
                <span class="betterprompt-muted">{status()}</span>
              </Show>
              <Show when={panel().error !== undefined}>
                <span class="betterprompt-error" title={panel().error}>
                  {panel().error}
                </span>
              </Show>
              <Show
                when={
                  !panel().loading &&
                  panel().error === undefined &&
                  panel().index !== undefined &&
                  visible().length > 0
                }
              >
                <span class="betterprompt-muted">
                  {Math.max(1, visible().indexOf(panel().index ?? -1) + 1)}/
                  {visible().length}
                </span>
              </Show>
              <Show when={combinePaid()}>
                <span class="betterprompt-badge betterprompt-badge-paid">
                  combine · paid
                </span>
              </Show>
              <Show when={panel().selected.length > 0}>
                <span class="betterprompt-muted">
                  {panel().selected.length} marked
                </span>
              </Show>
              <Show when={panel().model !== undefined}>
                <span
                  class="betterprompt-muted betterprompt-model"
                  title={modelLabel()}
                >
                  via {modelLabel()}
                </span>
              </Show>
              <span class="betterprompt-grow" />
              <span class="betterprompt-actions">
                <button
                  type="button"
                  class="betterprompt-button"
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
                <Show when={panel().suggestions.length > 1}>
                  <button
                    type="button"
                    class="betterprompt-button"
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => cycle(-1)}
                    title="Previous suggestion (Shift+Tab)"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    class="betterprompt-button"
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => cycle(1)}
                    title="Next suggestion (Tab)"
                  >
                    ›
                  </button>
                </Show>
                <button
                  type="button"
                  class="betterprompt-button"
                  tabIndex={-1}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => regenerate()}
                  title="Regenerate (Ctrl+.)"
                >
                  ↻
                </button>
                <button
                  type="button"
                  class="betterprompt-button"
                  tabIndex={-1}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => dismissPanel()}
                  title="Close (Esc)"
                >
                  ×
                </button>
              </span>
            </div>
            {/* The prompt box: edit the composer text here and replace it,
                never send it. It stays available in every panel state; only a
                manual request (or a click) gives it focus. */}
            <Show when={promptBox()}>
              {(box) => (
                <div class="betterprompt-prompt">
                  <div class="betterprompt-prompt-field">
                    <textarea
                      ref={(element) => {
                        promptInput = element;
                        // The ref runs before the field is in the document;
                        // focus it once the current render has landed, and only
                        // when this box was opened by an explicit action. The
                        // retries in requestPromptFocus keep re-asserting it if
                        // the host moves focus back to the composer.
                        if (!promptFocus) return;
                        queueMicrotask(() => {
                          if (promptInput !== element || !promptFocus) return;
                          focusPromptInput();
                        });
                      }}
                      class="betterprompt-prompt-input"
                      aria-label="Edit prompt before replacing the composer text"
                      rows={2}
                      spellcheck={false}
                      value={box().draft}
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
                          // A pending confirm or Accept/Discard box owns Enter.
                          if (
                            panel().confirm ||
                            panel().confirmAccept !== undefined
                          ) {
                            accept();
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
                            panel().confirmAccept !== undefined
                          ) {
                            dismissFromKey();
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
                    {/* The grey ghost: a read-only mirror over the textarea,
                        positioned after the selection (or at the end). The
                        surrounding text is transparent, so only the
                        suggestion shows, and it can never be edited. */}
                    <Show when={ghost()}>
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
                  <span class="betterprompt-prompt-actions">
                    <button
                      type="button"
                      class="betterprompt-button betterprompt-prompt-accept"
                      tabIndex={-1}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => acceptPrompt()}
                      title="Replace the prompt with this text (Enter)"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      class="betterprompt-button"
                      tabIndex={-1}
                      disabled={box().undo.length === 0}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => undoPromptEdit()}
                      title="Undo the last edit (Ctrl+Z)"
                    >
                      Undo
                    </button>
                    <button
                      type="button"
                      class="betterprompt-button"
                      tabIndex={-1}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => discardPrompt()}
                      title="Keep the composer text (Esc)"
                    >
                      Discard
                    </button>
                  </span>
                </div>
              )}
            </Show>
            {/* One compact strip: every hotkey that has a value gets a
                widget. It scrolls sideways instead of wrapping so the fixed
                panel height never changes. */}
            <div
              class="betterprompt-controls"
              role="toolbar"
              aria-label="BetterPrompt controls"
            >
              <span
                class="betterprompt-control"
                title="Completion mode (Ctrl+Space, Ctrl+Shift+Space, Ctrl+Alt+Space)"
              >
                <span class="betterprompt-control-label">mode</span>
                <ui.Select
                  class="betterprompt-select"
                  label="Completion mode"
                  options={[
                    { value: "word", label: "Word" },
                    { value: "paragraph", label: "Paragraph" },
                    { value: "prompt", label: "Prompt" },
                  ]}
                  value={panel().open ? panel().mode : controlMode()}
                  onChange={(value) => changeMode(value as CompletionMode)}
                />
              </span>
              <span
                class="betterprompt-control"
                title="Effort level (Alt+Shift+. / Alt+Shift+,)"
              >
                <span class="betterprompt-control-label">effort</span>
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
                <span class="betterprompt-control-value">{effort().name}</span>
              </span>
              <span
                class="betterprompt-control"
                title="Suggestions per request, 1-6"
              >
                <span class="betterprompt-control-label">count</span>
                <span class="betterprompt-stepper">
                  <button
                    type="button"
                    class="betterprompt-stepper-button"
                    aria-label="Fewer suggestions"
                    title="Fewer suggestions"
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
                    aria-label="More suggestions"
                    title="More suggestions"
                    disabled={countFor() >= 6}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => stepCount(1)}
                  >
                    +
                  </button>
                </span>
              </span>
              <span class="betterprompt-control betterprompt-toggles">
                <span class="betterprompt-toggle" title="Terse mode (Alt+T)">
                  <ui.Switch
                    hideLabel
                    label="Terse mode"
                    checked={terse()}
                    onChange={() => toggleTerse()}
                  />
                  <span class="betterprompt-toggle-label">terse</span>
                </span>
                <span
                  class="betterprompt-toggle"
                  title="Continuous mode (Alt+C)"
                >
                  <ui.Switch
                    hideLabel
                    label="Continuous mode"
                    checked={continuous()}
                    onChange={() => toggleContinuous()}
                  />
                  <span class="betterprompt-toggle-label">continuous</span>
                </span>
                <span class="betterprompt-toggle" title="Autocorrect (Alt+A)">
                  <ui.Switch
                    hideLabel
                    label="Autocorrect"
                    checked={autocorrectEnabled()}
                    onChange={() => toggleAutocorrect()}
                  />
                  <span class="betterprompt-toggle-label">autocorrect</span>
                </span>
                <span
                  class="betterprompt-toggle"
                  title="Paid models for combining (Alt+P)"
                >
                  <ui.Switch
                    hideLabel
                    label="Paid models for combining"
                    checked={combinePaid()}
                    onChange={() => toggleCombinePaid()}
                  />
                  <span class="betterprompt-toggle-label">paid</span>
                </span>
                <span
                  class="betterprompt-toggle"
                  title="Compact long context with the model"
                >
                  <ui.Switch
                    hideLabel
                    label="Context compaction"
                    checked={contextCompactionEnabled()}
                    onChange={() => toggleContextCompaction()}
                  />
                  <span class="betterprompt-toggle-label">compact</span>
                </span>
              </span>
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
                      {(key) => <kbd>{key}</kbd>}
                    </For>{" "}
                    {item.hotkey.legend}
                  </span>
                )}
              </For>
            </span>
            <Show when={panel().confirm}>
              <div class="betterprompt-confirm">
                <Show
                  when={panel().confirmPaid}
                  fallback={
                    <>
                      Complete the entire prompt? <kbd>Enter</kbd> to confirm ·{" "}
                      <kbd>Esc</kbd> to cancel
                    </>
                  }
                >
                  <span>Use paid models for this prompt?</span>
                  <span>
                    <kbd>Enter</kbd> to confirm · <kbd>Esc</kbd> to keep current
                  </span>
                </Show>
                <span class="betterprompt-confirm-count">
                  <button
                    type="button"
                    class="betterprompt-button"
                    tabIndex={-1}
                    aria-label="Fewer suggestions"
                    title="Fewer suggestions (-)"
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
                    class="betterprompt-button"
                    tabIndex={-1}
                    aria-label="More suggestions"
                    title="More suggestions (+)"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => adjustConfirmCount(1)}
                  >
                    +
                  </button>
                </span>
              </div>
            </Show>
            <Show when={panel().confirmAccept !== undefined}>
              <div
                class="betterprompt-confirm betterprompt-accept"
                role="dialog"
                aria-label={
                  panel().confirmCombine
                    ? "Apply the combined suggestion?"
                    : "Apply this suggestion?"
                }
              >
                <span>
                  {panel().confirmCombine
                    ? "Apply combined suggestion?"
                    : "Apply this suggestion?"}
                </span>
                <span class="betterprompt-accept-actions">
                  <button
                    type="button"
                    class="betterprompt-button betterprompt-accept-yes"
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyPending()}
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    class="betterprompt-button betterprompt-accept-no"
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => discardPending()}
                  >
                    Discard
                  </button>
                </span>
                <span class="betterprompt-muted">
                  <kbd>Enter</kbd> accept · <kbd>Esc</kbd> discard
                </span>
              </div>
            </Show>
            <Show
              when={
                panel().error !== undefined && panel().suggestions.length === 0
              }
            >
              <div class="betterprompt-muted">
                Check `quickModel` / `smartModel` in the plugin options, or
                press Ctrl+. to retry.
              </div>
            </Show>
            <div
              class="betterprompt-cards"
              ref={(element) => (cardsElement = element)}
            >
              <For each={panel().suggestions}>
                {(suggestion, index) => (
                  <Show when={!panel().discarded.includes(index())}>
                    <button
                      type="button"
                      class="betterprompt-card"
                      classList={{
                        "betterprompt-card-active": index() === panel().index,
                        "betterprompt-card-selected": isSelected(index()),
                        "betterprompt-card-recommended":
                          index() === 0 && recommendedReason() !== undefined,
                      }}
                      tabIndex={-1}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={(event) => {
                        // Ctrl/Cmd+click marks a card instead of accepting it.
                        if (event.ctrlKey || event.metaKey) {
                          toggleSelected(index());
                          return;
                        }
                        openConfirm(index());
                      }}
                      onMouseEnter={() => select(index())}
                      title={suggestion}
                    >
                      <span class="betterprompt-index">{index() + 1}</span>
                      <Show when={isSelected(index())}>
                        <span class="betterprompt-check" aria-hidden="true">
                          ✓
                        </span>
                      </Show>
                      <span class="betterprompt-text">
                        {display(suggestion)}
                      </span>
                      <Show when={index() === 0 && recommendedReason()}>
                        <span class="betterprompt-recommended">
                          Recommended
                        </span>
                      </Show>
                    </button>
                  </Show>
                )}
              </For>
              <Show
                when={
                  !panel().loading &&
                  !panel().confirm &&
                  panel().error === undefined &&
                  visible().length === 0
                }
              >
                <div class="betterprompt-empty betterprompt-muted">
                  No results
                </div>
              </Show>
            </div>
            <Show when={recommendedReason()}>
              {(reason) => (
                <div class="betterprompt-reason" title={reason()}>
                  {reason()}
                </div>
              )}
            </Show>
            <Show when={current()}>
              <div class="betterprompt-preview">{preview()}</div>
            </Show>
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
            error: error instanceof Error ? error.message : String(error),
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
              description="Fixed height of the completion panel: 50vh is half the screen, and the preview scrolls inside it. Accepts any CSS length. Set panelHeight in opencode.json to persist."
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
