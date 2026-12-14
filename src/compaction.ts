/**
 * Model-decided context compaction for long completion prompts.
 *
 * When a request carries more text than a threshold, the server may ask the
 * completion model itself which context matters before building the real
 * prompt. Everything here is pure except `compactContext`, which takes the
 * model call as a callback: the server owns the model chain, and the tests run
 * without one.
 */
import type { CompletionMode } from "./complete";

/** Long prompts are compacted from this many characters by default. */
export const DEFAULT_CONTEXT_COMPACTION_THRESHOLD = 6_000;
/** The hard limit on the compacted context handed to the completion prompt. */
export const DEFAULT_CONTEXT_COMPACTION_BUDGET = 4_000;

/** The most text shown to the selection call (head and tail around the caret). */
const MAX_SELECTION_TEXT = 12_000;
/** The most text one offered context piece carries. */
const MAX_PIECE_TEXT = 2_000;
/** How many code spans are offered as separate pieces. */
const MAX_CODE_PIECES = 4;
/** How long one selection call may take before it is abandoned. */
export const DEFAULT_CONTEXT_COMPACTION_TIMEOUT = 20_000;
const WINDOW_MARKER = "\n…\n";

export type ContextPieceKind = "paragraph" | "hint" | "code" | "prose";

/** One piece of context the selection model may keep. */
export type ContextPiece = {
  id: string;
  kind: ContextPieceKind;
  text: string;
};

/** The request fields the selection prompt and menu are built from. */
export type CompactionRequest = {
  mode: CompletionMode;
  text: string;
  count?: number;
  hint?: string;
};

/** What the selection model chose: offered piece ids and the compacted text. */
export type CompactionSelection = {
  keep: string[];
  context: string;
};

/** A positive integer setting, or the default when unset or invalid. */
export function compactionThreshold(value: unknown): number {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number > 0
    ? Math.min(Math.trunc(number), 1_000_000)
    : DEFAULT_CONTEXT_COMPACTION_THRESHOLD;
}

function clampCount(count: number | undefined): number {
  if (!Number.isFinite(count)) return 2;
  return Math.max(1, Math.min(6, Math.trunc(count as number)));
}

/** Cut text to a limit, never leaving half a surrogate pair at the end. */
function clipHead(text: string, limit: number): string {
  if (limit <= 0) return "";
  if (text.length <= limit) return text;
  let end = limit;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end--;
  return text.slice(0, end);
}

/** Keep the end of the text (the caret side), never half a surrogate pair. */
function clipTail(text: string, limit: number): string {
  if (limit <= 0) return "";
  if (text.length <= limit) return text;
  let start = text.length - limit;
  const code = text.charCodeAt(start);
  if (code >= 0xdc00 && code <= 0xdfff) start++;
  return text.slice(start);
}

/**
 * The text shown to the selection call. Long prompts keep their head and the
 * tail around the caret, with a marker where the middle was dropped.
 */
export function selectionWindow(
  text: string,
  limit = MAX_SELECTION_TEXT,
): string {
  if (text.length <= limit) return text;
  const room = Math.max(0, limit - WINDOW_MARKER.length);
  const head = Math.floor(room * 0.4);
  const tail = room - head;
  return clipHead(text, head) + WINDOW_MARKER + clipTail(text, tail);
}

/** The paragraph the caret sits in: the composer's caret is at the end. */
function currentParagraph(text: string): string {
  let start = 0;
  for (const match of text.matchAll(/\n[ \t]*\n/g)) {
    start = (match.index ?? 0) + match[0].length;
  }
  return text.slice(start);
}

/** Fenced blocks first, then inline spans outside them. */
function codeSpans(text: string): string[] {
  const spans: string[] = [];
  let masked = text;
  const fenced =
    /(?:^|\n)(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n(?:`{3,}|~{3,})[ \t]*(?=\n|$)|$)/g;
  for (const match of text.matchAll(fenced)) {
    const span = match[0].trim();
    if (span) spans.push(span);
    const start = match.index ?? 0;
    masked =
      masked.slice(0, start) +
      " ".repeat(match[0].length) +
      masked.slice(start + match[0].length);
  }
  for (const match of masked.matchAll(/`[^`\n]+`/g)) {
    if (match[0]) spans.push(match[0]);
  }
  return spans;
}

/**
 * The structured menu of context pieces offered to the selection call: the
 * current paragraph, an earlier suggestion, code spans, and surrounding prose.
 */
export function buildContextMenu(request: CompactionRequest): ContextPiece[] {
  const pieces: ContextPiece[] = [];
  const seen = new Set<string>();
  const offer = (id: string, kind: ContextPieceKind, text: string) => {
    const trimmed = text.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    pieces.push({ id, kind, text: clipHead(trimmed, MAX_PIECE_TEXT) });
  };

  const paragraph = currentParagraph(request.text);
  offer("paragraph", "paragraph", clipTail(paragraph, MAX_PIECE_TEXT));
  if (request.hint)
    offer("hint", "hint", clipTail(request.hint, MAX_PIECE_TEXT));
  codeSpans(request.text)
    .slice(0, MAX_CODE_PIECES)
    .forEach((span, index) => {
      offer(`code-${index + 1}`, "code", span);
    });
  offer("prose-head", "prose", clipHead(request.text, MAX_PIECE_TEXT));
  const before = request.text.slice(0, request.text.length - paragraph.length);
  offer("prose-tail", "prose", clipTail(before, MAX_PIECE_TEXT));
  return pieces;
}

/**
 * The selection prompt: the (trimmed) text, the menu, and a strict output
 * contract with the hard size budget.
 */
export function buildCompactionPrompt(
  request: CompactionRequest,
  menu: readonly ContextPiece[],
  budget = DEFAULT_CONTEXT_COMPACTION_BUDGET,
): string {
  const limit = Math.max(
    1,
    Math.trunc(budget) || DEFAULT_CONTEXT_COMPACTION_BUDGET,
  );
  return [
    "You are the context selector for BetterPrompt, a completion engine inside a prompt composer for an AI coding agent.",
    "",
    `MODE: ${request.mode}`,
    `SUGGESTIONS THE COMPLETION WILL RETURN: ${clampCount(request.count)}`,
    "",
    "The text below is long. Choose which context pieces the completion needs, then write a compacted context for it. The caret is at the END of the text.",
    "",
    "TEXT (long text is trimmed in the middle; the tail is the caret side):",
    "<<<",
    selectionWindow(request.text),
    ">>>",
    "",
    "CONTEXT PIECES (keep only these ids):",
    ...menu.map((piece) => `- ${piece.id} (${piece.kind}): ${piece.text}`),
    "",
    `Return ONLY compact JSON: {"keep": ["id", ...], "context": "..."}`,
    "RULES:",
    "- keep is a subset of the offered ids. Prefer the paragraph around the caret, code being edited, and the earlier suggestion.",
    `- context is at most ${limit} characters, ends where the caret is, and keeps every constraint, path and name the author wrote.`,
    "- Do not invent text, ids or facts. Drop repetition and stale prose.",
  ].join("\n");
}

function stripFence(raw: string): string {
  return raw
    .trim()
    .replace(/^```[a-zA-Z]*\s*/, "")
    .replace(/\s*```$/, "")
    .trim();
}

/**
 * Read a selection reply tolerantly: a bare or fenced JSON object, optionally
 * wrapped in prose. Ids outside the menu are dropped, a missing context is
 * rebuilt from the kept pieces, and the context is always cut to the budget.
 */
export function parseCompactionSelection(
  raw: string,
  menu: readonly ContextPiece[],
  budget = DEFAULT_CONTEXT_COMPACTION_BUDGET,
): CompactionSelection | undefined {
  const limit = Math.max(
    1,
    Math.trunc(budget) || DEFAULT_CONTEXT_COMPACTION_BUDGET,
  );
  const cleaned = stripFence(raw);
  if (!cleaned) return undefined;
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return undefined;
  }
  const record = parsed as { keep?: unknown; context?: unknown };
  const offered = new Set(menu.map((piece) => piece.id));
  const keep = Array.isArray(record.keep)
    ? [
        ...new Set(
          record.keep.filter(
            (id): id is string => typeof id === "string" && offered.has(id),
          ),
        ),
      ]
    : [];
  const context = typeof record.context === "string" ? record.context : "";
  if (context.trim()) return { keep, context: clipTail(context, limit) };
  // A model that picked pieces but forgot the context text still answers:
  // join the kept pieces in menu order and cut them to the budget.
  const rebuilt = menu
    .filter((piece) => keep.includes(piece.id))
    .map((piece) => piece.text)
    .join("\n\n");
  if (rebuilt.trim()) return { keep, context: clipTail(rebuilt, limit) };
  return undefined;
}

/** Resolve after `promise`, or reject when it takes longer than `ms`. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("context selection timed out")),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export type CompactContextOptions = CompactionRequest & {
  enabled: boolean;
  threshold?: number;
  budget?: number;
  timeoutMs?: number;
  /** One bounded selection call, usually walking the completion model chain. */
  generate: (prompt: string) => Promise<string>;
};

/**
 * Ask the model to compact a long request's context.
 *
 * Returns undefined when the option is off, the text is short enough for the
 * deterministic path, the selection call fails or times out, or its reply
 * stays unusable after one retry: a completion is never blocked by compaction.
 */
export async function compactContext(
  options: CompactContextOptions,
): Promise<string | undefined> {
  const threshold = compactionThreshold(options.threshold);
  if (!options.enabled || options.text.length <= threshold) return undefined;
  const budget = Math.max(
    1,
    Math.min(
      Math.trunc(options.budget ?? DEFAULT_CONTEXT_COMPACTION_BUDGET) ||
        DEFAULT_CONTEXT_COMPACTION_BUDGET,
      threshold,
    ),
  );
  const menu = buildContextMenu(options);
  if (menu.length === 0) return undefined;
  const prompt = buildCompactionPrompt(options, menu, budget);
  const timeout = Math.max(
    1,
    Math.trunc(options.timeoutMs ?? DEFAULT_CONTEXT_COMPACTION_TIMEOUT) ||
      DEFAULT_CONTEXT_COMPACTION_TIMEOUT,
  );
  // One retry at most, and only for an unusable reply: a failed or timed-out
  // call already walked the whole model chain, so it falls back immediately to
  // the deterministic truncation in buildCompletionPrompt.
  for (let attempt = 0; attempt < 2; attempt++) {
    let raw: string;
    try {
      raw = await withTimeout(options.generate(prompt), timeout);
    } catch {
      return undefined;
    }
    const selection = parseCompactionSelection(raw, menu, budget);
    if (selection) return selection.context;
  }
  return undefined;
}
