/**
 * Prompt construction and response parsing for model-backed completions.
 *
 * Pure on purpose: the server turns these prompts into text with a model, and
 * the tests exercise them without a model.
 */

export type CompletionMode = "word" | "paragraph" | "prompt";

/** The last message of the conversation, for continuity across completions. */
export type ConversationContext = {
  /** Who wrote it: "user", "assistant", or a host-specific role. */
  role?: string;
  text: string;
};

export type CompletionRequest = {
  mode: CompletionMode;
  /** The composer text at the moment of the request. */
  text: string;
  /** How many alternatives to ask for. */
  count?: number;
  /** An earlier suggestion the user is refining, when known. */
  hint?: string;
  /**
   * The span of `text` the user selected. When set, each suggestion is the
   * replacement for exactly that span, not the whole text.
   */
  selection?: string;
  /** Terse ("caveman") output: only words that carry meaning. */
  terse?: boolean;
  /** Extra style guidance, e.g. a skill document tuned by the optimizer. */
  skill?: string;
  /** The most recent message of the session, so completions continue it. */
  context?: ConversationContext;
};

export type Tone = "formal" | "casual" | "terse" | "neutral";

const TONE_GUIDE: Record<Tone, string> = {
  formal:
    "Match the author's formal tone: complete sentences, precise wording, no slang.",
  casual:
    "Match the author's casual tone: conversational wording, contractions are fine.",
  terse: "Match the author's terse tone: short imperative phrases, no filler.",
  neutral: "Match the author's tone and level of detail.",
};

/** Guess the tone of the text so completions can match it. */
export function detectTone(text: string): Tone {
  const trimmed = text.trim();
  if (!trimmed) return "neutral";
  const formal =
    /\b(therefore|regarding|pursuant|hereby|shall|kindly|sincerely|respectfully|furthermore|moreover|consequently)\b/i.test(
      trimmed,
    ) || trimmed.length > 400;
  const casual =
    /\b(hey|hi|yo|thanks|thx|please|pls|gonna|wanna|kinda|lol|btw|ok|okay|stuff|things)\b/i.test(
      trimmed,
    ) ||
    trimmed.includes("!") ||
    /\b\w+'(?:s|t|re|ll|ve|d|m)\b/i.test(trimmed);
  if (formal) return "formal";
  if (casual) return "casual";
  if (trimmed.split(/\s+/).length <= 6 && !/[.!?]$/.test(trimmed))
    return "terse";
  return "neutral";
}

const MODE_TASK: Record<CompletionMode, string> = {
  word: "Complete the word or short phrase the user is currently typing. Each suggestion changes only the end of the text; everything before it stays byte-for-byte identical.",
  paragraph:
    "Continue the text with one useful paragraph of two to five sentences. Each suggestion takes a different angle and moves the prompt forward.",
  prompt:
    "Rewrite and complete the text into a clear, specific, actionable prompt for a coding agent. Preserve every constraint, name, path and code block the user gave. Each suggestion is a distinct alternative.",
};

function clampCount(count: number | undefined): number {
  if (!Number.isFinite(count)) return 2;
  return Math.max(1, Math.min(6, Math.trunc(count as number)));
}

const MAX_PROMPT_TEXT = 12_000;
const MAX_CONTEXT_TEXT = 2_000;

/** Cut text to the prompt limit without leaving half a surrogate pair. */
function truncateText(text: string, limit = MAX_PROMPT_TEXT): string {
  if (text.length <= limit) return text;
  let end = limit;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end--;
  return text.slice(0, end);
}

/**
 * Cap conversation context so it never crowds out the current text.
 *
 * Keep the start (what the message asks) and the end (what it just said):
 * the latest words are the ones a continuation must follow. Cuts never
 * split a surrogate pair.
 */
function truncateContext(text: string, limit = MAX_CONTEXT_TEXT): string {
  if (text.length <= limit) return text;
  const tailLength = Math.floor(limit * 0.75);
  let head = limit - tailLength;
  if (isHighSurrogate(text.charCodeAt(head - 1))) head--;
  let tail = text.length - tailLength;
  if (isLowSurrogate(text.charCodeAt(tail))) tail++;
  return `${text.slice(0, head)}\n[…]\n${text.slice(tail)}`;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** A message as the host's synced session store exposes it. */
export type SessionMessageLike = {
  type?: unknown;
  text?: unknown;
  content?: unknown;
};

/** The text a message carries: a user's text, or an assistant's text parts. */
function messageText(message: SessionMessageLike): string {
  if (typeof message.text === "string") return message.text.trim();
  if (!Array.isArray(message.content)) return "";
  return message.content
    .map((part) => {
      if (!part || typeof part !== "object") return "";
      const { type, text } = part as { type?: unknown; text?: unknown };
      return type === "text" && typeof text === "string" ? text : "";
    })
    .filter((part) => part.length > 0)
    .join("\n")
    .trim();
}

/**
 * The most recent conversation message, for completion context.
 *
 * Walks back from the newest message, skipping anything without text (tool
 * calls, system notices, an assistant turn that only called tools) and the
 * draft being completed: only what the user or the assistant wrote can inform
 * the next suggestion.
 */
export function lastMessageContext(
  messages: readonly SessionMessageLike[] | undefined,
  draft = "",
): ConversationContext | undefined {
  if (!Array.isArray(messages)) return undefined;
  const current = draft.trim();
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (!message || (message.type !== "user" && message.type !== "assistant"))
      continue;
    const text = messageText(message);
    if (!text || text === current) continue;
    return { role: message.type, text };
  }
  return undefined;
}

/**
 * The style guide shipped with the plugin. It is used when no
 * `completionSkill` option is configured, so the tuned skill is live on
 * install. Keep it in sync with evals/skill.md (guarded by a test).
 */
export const DEFAULT_COMPLETION_SKILL = `# Completion style guide

- Prefer concrete, runnable wording over vague advice.
- Keep every path, name and constraint the author already wrote.
- Never explain the suggestion; return only the resulting text.`;

export function buildCompletionPrompt(request: CompletionRequest): string {
  const count = clampCount(request.count);
  const text = truncateText(request.text);
  const hint =
    request.hint &&
    request.hint !== text &&
    request.hint.length <= MAX_PROMPT_TEXT
      ? request.hint
      : undefined;
  // The selected span is quoted only when it carries text: an empty or
  // oversized selection would only dilute the prompt.
  const selection =
    request.selection &&
    request.selection.trim().length > 0 &&
    request.selection.length <= MAX_PROMPT_TEXT
      ? request.selection
      : undefined;
  // The last message is context, never the text to complete: drop it when it
  // is empty or repeats the current text.
  const contextText = request.context?.text.trim() ?? "";
  const contextRole = request.context?.role?.trim().slice(0, 24);
  const context =
    contextText && contextText !== text.trim()
      ? `${contextRole ? `${contextRole}: ` : ""}${truncateContext(contextText)}`
      : undefined;

  return [
    "You are BetterPrompt, a completion engine inside a prompt composer for an AI coding agent.",
    "",
    `TASK: ${MODE_TASK[request.mode]}`,
    "",
    `Return exactly ${count} suggestion${count === 1 ? "" : "s"} as a JSON array of strings, for example ["...", "..."].`,
    "",
    "RULES:",
    selection
      ? "- The user selected a span of the current text. Each suggestion replaces exactly that span: return only the replacement text for it, never the whole prompt, a label or an explanation."
      : "- Every suggestion is the ENTIRE resulting prompt text, ready to replace the composer. Never return a fragment, a label or an explanation.",
    selection
      ? "- Focus on the selected span: improve it as a word, a sentence or a paragraph, matching the surrounding context. Keep the rest of the text as it is."
      : "",
    "- Keep the user's language, wording, formatting, code blocks, paths and names unless the task is to rewrite the prompt.",
    "- The current text may blend an earlier suggestion with the user's own edits. Treat the current text as authoritative: keep those edits and refine around them instead of reverting to the earlier suggestion.",
    "- Make the suggestions meaningfully different from each other.",
    "- Do not wrap the JSON in a code fence.",
    context
      ? "- Stay consistent with the CONVERSATION CONTEXT below: it is the last message in this session, so continue the conversation from it instead of contradicting it. The current text is what you complete."
      : "",
    `- ${TONE_GUIDE[detectTone(text)]}`,
    request.terse
      ? "- Terse mode is on: be telegraphic. Drop greetings, filler and restated context; keep only words that carry meaning."
      : "",
    request.skill
      ? "STYLE GUIDE (follow unless it conflicts with the rules above):"
      : "",
    request.skill ?? "",
    "",
    hint ? "EARLIER SUGGESTION THE USER IS REFINING:" : "",
    hint ? "<<<" : "",
    hint ?? "",
    hint ? ">>>" : "",
    hint ? "" : "",
    selection
      ? "SELECTED SPAN (focus suggestions on this; the full text below is context):"
      : "",
    selection ? "<<<" : "",
    selection ?? "",
    selection ? ">>>" : "",
    selection ? "" : "",
    context ? "CONVERSATION CONTEXT (the last message in this session):" : "",
    context ? "<<<" : "",
    context ?? "",
    context ? ">>>" : "",
    context ? "" : "",
    "CURRENT TEXT:",
    "<<<",
    text,
    ">>>",
  ]
    .filter(
      (line, index, lines) =>
        line !== "" || (index > 0 && lines[index - 1] !== ""),
    )
    .join("\n");
}

function stripFence(raw: string): string {
  return raw
    .trim()
    .replace(/^```[a-zA-Z]*\s*/, "")
    .replace(/\s*```$/, "")
    .trim();
}

function cleanSuggestion(value: string): string {
  let text = value.trim();
  // Only unwrap a quote pair that covers the whole string; prompts often
  // contain quotes of their own.
  const first = text[0];
  const last = text[text.length - 1];
  if (
    text.length > 1 &&
    (first === '"' || first === "'") &&
    last === first &&
    !text.slice(1, -1).includes(first)
  ) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

/**
 * Turn a model reply into suggestions. Accepts a JSON array (bare or fenced),
 * a JSON object with a `suggestions` array, or one suggestion per line.
 */
export function parseSuggestions(
  raw: string,
  count = 2,
  current?: string,
): string[] {
  const cleaned = stripFence(raw);
  if (!cleaned) return [];

  let values: unknown;
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start >= 0 && end > start) {
    try {
      values = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      values = undefined;
    }
  }
  if (values === undefined) {
    const objectStart = cleaned.indexOf("{");
    const objectEnd = cleaned.lastIndexOf("}");
    if (objectStart >= 0 && objectEnd > objectStart) {
      try {
        const parsed = JSON.parse(
          cleaned.slice(objectStart, objectEnd + 1),
        ) as { suggestions?: unknown };
        if (Array.isArray(parsed.suggestions)) values = parsed.suggestions;
      } catch {
        values = undefined;
      }
    }
  }
  if (values === undefined) {
    values = cleaned
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ""))
      .filter((line) => line.trim().length > 0);
  }

  const limit = Math.max(1, Math.min(6, count));
  const seen = new Set<string>();
  const suggestions: string[] = [];
  for (const value of Array.isArray(values) ? values : [values]) {
    if (typeof value !== "string") continue;
    const suggestion = cleanSuggestion(value);
    if (!suggestion) continue;
    if (current !== undefined && suggestion === current.trim()) continue;
    if (seen.has(suggestion)) continue;
    seen.add(suggestion);
    suggestions.push(suggestion);
    if (suggestions.length >= limit) break;
  }
  return suggestions;
}

/** The word being typed at the end of the text, or an empty string. */
export function trailingWord(text: string): string {
  return text.match(/[\p{L}\p{M}'’-]+$/u)?.[0] ?? "";
}

/** The part of a suggestion that is new, for a compact word-mode display. */
export function completionDelta(base: string, suggestion: string): string {
  let index = 0;
  const limit = Math.min(base.length, suggestion.length);
  while (index < limit && base[index] === suggestion[index]) index++;
  return suggestion.slice(index).trimStart();
}

/**
 * The whole word a word-mode suggestion completes, for the card label.
 *
 * Word completions are the typed text plus one word, so showing only the
 * delta ("eive" for "I rec" -> "I receive") hides the word being completed.
 * Show the entire word instead. Suggestions that do not extend the typed
 * text are returned unchanged.
 */
export function completedWord(base: string, suggestion: string): string {
  if (!base || !suggestion.startsWith(base)) return suggestion;
  const raw = suggestion.slice(base.length);
  const delta = raw.trimStart();
  const added = delta.match(/^[\p{L}\p{M}'’-]+/u)?.[0];
  if (!added) return suggestion;
  // A separator means a new word starts; otherwise the delta completes the
  // word that is already being typed.
  return raw === delta ? trailingWord(base) + added : added;
}

/**
 * Merge several suggestions into one text: the base, then the distinct new
 * parts of each suggestion in the given order. This is the local fallback for
 * the multi-select accept when the model combine request cannot answer.
 */
export function combineSuggestions(
  base: string,
  suggestions: string[],
): string {
  const parts: string[] = [];
  for (const suggestion of suggestions) {
    const delta = completionDelta(base, suggestion);
    if (!delta || parts.includes(delta)) continue;
    parts.push(delta);
  }
  let text = base;
  for (const part of parts) {
    if (!text || /\s$/u.test(text) || /^[,.;:!?)]/u.test(part)) text += part;
    else text += ` ${part}`;
  }
  return text;
}

const WORD_CHAR = /[\p{L}\p{M}'’-]/u;

/**
 * Keep a word-mode suggestion to the word it completes.
 *
 * Models sometimes answer a word completion with a whole paragraph, or with
 * only the tail of the word. Anchor the answer at the typed text and keep at
 * most the first word of the new part, so the suggestion always extends what
 * the user typed.
 */
export function normalizeWordSuggestion(
  text: string,
  suggestion: string,
): string {
  const lastWord = text.match(/[\p{L}\p{M}'’-]*$/u)?.[0] ?? "";
  const stem = text.slice(0, text.length - lastWord.length);
  let anchored = suggestion.trim();
  if (!anchored.startsWith(text)) {
    // The model repeated the partial word, or returned only its tail.
    anchored =
      lastWord && anchored.startsWith(lastWord)
        ? stem + anchored
        : text + anchored;
  }
  let start = text.length;
  while (start < anchored.length && /\s/u.test(anchored[start] ?? "")) start++;
  let end = start;
  while (end < anchored.length && WORD_CHAR.test(anchored[end] ?? "")) end++;
  // Nothing but separators or no word at all: the suggestion adds nothing.
  if (end === start) return text;
  return anchored.slice(0, end);
}

/** Apply the typed word's capitalization to a dictionary suggestion. */
function matchWordCase(word: string, suggestion: string): string {
  if (!suggestion) return "";
  if (word.length > 1 && word === word.toUpperCase())
    return suggestion.toUpperCase();
  if (word[0] === word[0]?.toUpperCase())
    return (suggestion[0]?.toUpperCase() ?? "") + suggestion.slice(1);
  return suggestion;
}

/**
 * Whole-prompt dictionary hints for the word being typed.
 *
 * aspell suggests complete words, not extensions: for "reci" it may answer
 * "rec", "Rice" or "recipe". Only a candidate that continues the typed word
 * (case-insensitively) is a useful hint; anything else would rewrite text
 * under the caret instead of completing it. The kept candidates are anchored
 * at the typed text with `normalizeWordSuggestion`, matched to the typed
 * word's case, deduplicated and capped so the panel stays compact.
 */
export function hintSuggestions(
  text: string,
  dictionarySuggestions: string[],
): string[] {
  const word = trailingWord(text);
  if (!word) return [];
  const lower = word.toLowerCase();
  const hints: string[] = [];
  const seen = new Set<string>();
  for (const raw of dictionarySuggestions) {
    const suggestion = matchWordCase(word, raw.trim());
    if (!suggestion.toLowerCase().startsWith(lower)) continue;
    const anchored = normalizeWordSuggestion(text, suggestion);
    if (anchored === text || seen.has(anchored)) continue;
    seen.add(anchored);
    hints.push(anchored);
    if (hints.length >= 3) break;
  }
  return hints;
}
