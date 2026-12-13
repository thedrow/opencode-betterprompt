/**
 * Suggestion feedback: what the user did with each completion.
 *
 * The GUI records one event per accept, combine, skip or regenerate, appends
 * it to a local JSONL log, and the optimizer turns those events into extra
 * cases so accepted completions reinforce the skill and skipped ones
 * (especially the recommended suggestion) penalize it.
 *
 * The pure helpers (event creation, parsing, summary, case conversion) are
 * separated from the small best-effort file layer so both are easy to test.
 */

import type { CompletionMode } from "./complete.ts";
import type { OptimizeCase } from "./optimize.ts";

export type FeedbackAction = "accept" | "combine" | "skip" | "regenerate";

export type FeedbackEvent = {
  /** Epoch milliseconds when the event was recorded. */
  at: number;
  action: FeedbackAction;
  mode: CompletionMode;
  /** Name of the effort level active when the suggestion was shown. */
  effort: string;
  /** Index of the suggestion in the batch. */
  index: number;
  /** How many suggestions the batch held. */
  count: number;
  /** The first suggestion is the recommended one. */
  recommended: boolean;
  /** The composer text the suggestions were requested for. */
  text: string;
  /** The suggestion the user accepted, skipped or asked to regenerate. */
  suggestion: string;
  /** Preference weight: recommended skips count more than ordinary ones. */
  weight: number;
};

export type FeedbackEventInput = {
  action: FeedbackAction;
  mode: CompletionMode;
  effort: string;
  index: number;
  count: number;
  text: string;
  suggestion: string;
  at?: number;
};

/** How many events the log keeps before it is rotated. */
export const FEEDBACK_LOG_LIMIT = 5000;

/** A recommended skip is this many times stronger than an ordinary one. */
export const RECOMMENDED_SKIP_WEIGHT = 3;

/** Preference weight for one action; a skip of the recommended card counts more. */
export function feedbackWeight(
  action: FeedbackAction,
  recommended: boolean,
): number {
  if (action === "skip") return recommended ? RECOMMENDED_SKIP_WEIGHT : 1;
  return 1;
}

/** Build a complete event, deriving `recommended` and `weight`. */
export function createFeedbackEvent(input: FeedbackEventInput): FeedbackEvent {
  const index = Math.max(0, Math.trunc(input.index));
  const recommended = index === 0;
  return {
    at: input.at ?? Date.now(),
    action: input.action,
    mode: input.mode,
    effort: input.effort,
    index,
    count: Math.max(0, Math.trunc(input.count)),
    recommended,
    text: input.text,
    suggestion: input.suggestion,
    weight: feedbackWeight(input.action, recommended),
  };
}

const ACTIONS = new Set<FeedbackAction>([
  "accept",
  "combine",
  "skip",
  "regenerate",
]);
const MODES = new Set<CompletionMode>(["word", "paragraph", "prompt"]);

/** Parse one unknown JSON value into an event, or drop it. */
export function parseFeedbackEvent(value: unknown): FeedbackEvent | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const action =
    typeof record.action === "string" &&
    ACTIONS.has(record.action as FeedbackAction)
      ? (record.action as FeedbackAction)
      : undefined;
  const suggestion =
    typeof record.suggestion === "string" ? record.suggestion : undefined;
  if (!action || suggestion === undefined) return undefined;
  const mode =
    typeof record.mode === "string" && MODES.has(record.mode as CompletionMode)
      ? (record.mode as CompletionMode)
      : "word";
  const effort =
    typeof record.effort === "string" && record.effort
      ? record.effort
      : "unknown";
  const number = (field: unknown, fallback: number) =>
    Number.isFinite(field) ? (field as number) : fallback;
  const index = Math.max(0, Math.trunc(number(record.index, 0)));
  const count = Math.max(0, Math.trunc(number(record.count, 0)));
  const recommended = index === 0;
  const rawWeight = number(record.weight, 0);
  return {
    at: number(record.at, 0),
    action,
    mode,
    effort,
    index,
    count,
    recommended,
    text: typeof record.text === "string" ? record.text : "",
    suggestion,
    weight: rawWeight > 0 ? rawWeight : feedbackWeight(action, recommended),
  };
}

/** One event per line; malformed or foreign lines are skipped. */
export function parseFeedbackEvents(raw: string): FeedbackEvent[] {
  const events: FeedbackEvent[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    let value: unknown;
    try {
      value = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const event = parseFeedbackEvent(value);
    if (event) events.push(event);
  }
  return events;
}

export function serializeFeedbackEvent(event: FeedbackEvent): string {
  return `${JSON.stringify(event)}\n`;
}

/** Keep only the newest `limit` events. */
export function capFeedbackEvents(
  events: FeedbackEvent[],
  limit = FEEDBACK_LOG_LIMIT,
): FeedbackEvent[] {
  if (limit <= 0) return [];
  return events.length <= limit ? events : events.slice(events.length - limit);
}

export type FeedbackSummary = {
  mode: CompletionMode;
  effort: string;
  accepts: number;
  combines: number;
  skips: number;
  regenerates: number;
  /** Skips of the first, recommended suggestion. */
  recommendedSkips: number;
  /** Weight of accepts and combines. */
  positiveWeight: number;
  /** Weight of skips and regenerates. */
  negativeWeight: number;
  /** (positive - negative) / total weight, in [-1, 1]; 0 without events. */
  score: number;
};

/** Per mode and effort: how often each action happened and a weighted score. */
export function summarizeFeedback(events: FeedbackEvent[]): FeedbackSummary[] {
  const groups = new Map<
    string,
    Omit<FeedbackSummary, "score"> & { total: number }
  >();
  for (const event of events) {
    const key = `${event.mode}\u0000${event.effort}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        mode: event.mode,
        effort: event.effort,
        accepts: 0,
        combines: 0,
        skips: 0,
        regenerates: 0,
        recommendedSkips: 0,
        positiveWeight: 0,
        negativeWeight: 0,
        total: 0,
      };
      groups.set(key, group);
    }
    group.total += event.weight;
    if (event.action === "accept") {
      group.accepts++;
      group.positiveWeight += event.weight;
    } else if (event.action === "combine") {
      group.combines++;
      group.positiveWeight += event.weight;
    } else if (event.action === "skip") {
      group.skips++;
      if (event.recommended) group.recommendedSkips++;
      group.negativeWeight += event.weight;
    } else {
      group.regenerates++;
      group.negativeWeight += event.weight;
    }
  }
  return [...groups.values()].map(({ total, ...group }) => ({
    ...group,
    score:
      total > 0 ? (group.positiveWeight - group.negativeWeight) / total : 0,
  }));
}

/**
 * Turn feedback into optimizer cases.
 *
 * An accepted or combined suggestion becomes a positive case expecting that
 * text. A skipped or regenerated one becomes a negative case that no
 * suggestion may reproduce; the event's weight decides how many copies it
 * contributes, so a recommended skip counts more than an ordinary one.
 */
export function feedbackCases(
  events: FeedbackEvent[],
  options: { maxCopies?: number } = {},
): OptimizeCase[] {
  const maxCopies = Math.max(1, options.maxCopies ?? RECOMMENDED_SKIP_WEIGHT);
  const cases: OptimizeCase[] = [];
  const seen = new Set<string>();
  let ordinal = 0;
  for (const event of events) {
    if (!event.suggestion.trim()) continue;
    const positive = event.action === "accept" || event.action === "combine";
    const copies = positive
      ? 1
      : Math.min(maxCopies, Math.max(1, Math.round(event.weight)));
    for (let copy = 0; copy < copies; copy++) {
      const id = `feedback-${event.at}-${event.index}-${event.action}-${ordinal++}`;
      if (seen.has(id)) continue;
      seen.add(id);
      cases.push({
        id,
        mode: event.mode,
        text: event.text,
        expect: positive
          ? { mustInclude: [event.suggestion] }
          : { mustNotInclude: [event.suggestion] },
      });
    }
  }
  return cases;
}

/** Merge feedback cases into the static set, keeping every id once. */
export function mergeOptimizerCases(
  base: OptimizeCase[],
  extra: OptimizeCase[],
): OptimizeCase[] {
  const merged = [...base];
  const ids = new Set(base.map((item) => item.id));
  for (const item of extra) {
    if (ids.has(item.id)) continue;
    ids.add(item.id);
    merged.push(item);
  }
  return merged;
}

type NodeProcess = {
  getBuiltinModule?: (id: string) => unknown;
  env?: Record<string, string | undefined>;
};

function nodeProcess(): NodeProcess | undefined {
  return (globalThis as { process?: NodeProcess }).process;
}

function nodeFs(): typeof import("node:fs") | undefined {
  try {
    return nodeProcess()?.getBuiltinModule?.("node:fs") as
      typeof import("node:fs") | undefined;
  } catch {
    return undefined;
  }
}

function parentDirectory(file: string): string | undefined {
  const slash = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  return slash > 0 ? file.slice(0, slash) : undefined;
}

/** The standard log location: $XDG_STATE_HOME/betterprompt/feedback.jsonl. */
export function defaultFeedbackPath(
  env: Record<string, string | undefined> = nodeProcess()?.env ?? {},
): string {
  const state = env.XDG_STATE_HOME?.trim();
  if (state)
    return `${state.replace(/[\\/]+$/, "")}/betterprompt/feedback.jsonl`;
  const home = env.HOME?.trim();
  return `${home ? home.replace(/[\\/]+$/, "") : "~"}/.local/state/betterprompt/feedback.jsonl`;
}

/**
 * Append one event, rotating the log when it grows past `limit`.
 *
 * Best effort by design: a missing runtime, a read-only directory or any I/O
 * error returns false instead of throwing, so the GUI never breaks over
 * feedback.
 */
export function appendFeedbackEvent(
  file: string,
  event: FeedbackEvent,
  options: { limit?: number } = {},
): boolean {
  try {
    const fs = nodeFs();
    if (!fs) return false;
    const directory = parentDirectory(file);
    if (directory) fs.mkdirSync(directory, { recursive: true });
    const limit = options.limit ?? FEEDBACK_LOG_LIMIT;
    const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    const previous = parseFeedbackEvents(existing);
    const events = capFeedbackEvents([...previous, event], limit);
    if (events.length < previous.length + 1) {
      // Rotation: rewrite the compacted tail atomically.
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, events.map(serializeFeedbackEvent).join(""));
      fs.renameSync(tmp, file);
    } else {
      fs.appendFileSync(file, serializeFeedbackEvent(event));
    }
    return true;
  } catch {
    return false;
  }
}

/** Read the log, tolerating a missing file and malformed lines. */
export function readFeedbackEvents(file: string): FeedbackEvent[] {
  try {
    const fs = nodeFs();
    if (!fs || !fs.existsSync(file)) return [];
    return parseFeedbackEvents(fs.readFileSync(file, "utf8"));
  } catch {
    return [];
  }
}

/** Read a feedback log and convert it to optimizer cases. */
export function feedbackCasesFromFile(file: string): OptimizeCase[] {
  return feedbackCases(readFeedbackEvents(file));
}
