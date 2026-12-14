/**
 * Words the user rejected from autocorrect.
 *
 * Backspace or Ctrl+Z right after a correction undoes it and remembers the
 * word. The GUI keeps that set for the session and appends each word to a
 * small user-editable file, and the server reads the same file, so a word
 * rejected in the desktop window is also left alone on send and after a
 * restart.
 *
 * The pure helpers (parsing, normalization, capping) are separated from the
 * small best-effort file layer so both are easy to test, mirroring
 * `feedback.ts`.
 */

import { wordKey } from "./autocorrect.ts";

/** How many rejected words the file keeps before the oldest are dropped. */
export const REJECTED_WORDS_LIMIT = 2000;

/** Parse the file: one lowercased word per line, blanks and # comments skipped. */
export function parseRejectedWords(raw: string): string[] {
  const words: string[] = [];
  const seen = new Set<string>();
  for (const line of raw.split(/\r?\n/)) {
    // Comments are allowed because the file is user-editable.
    const word = wordKey(line.replace(/#.*$/, "").trim());
    if (!word || seen.has(word)) continue;
    seen.add(word);
    words.push(word);
  }
  return words;
}

/**
 * Keep only the newest `limit` words.
 *
 * The file is append-ordered, so the newest rejections are the tail: when the
 * cap is reached the oldest word is dropped, never the one just added.
 */
export function capRejectedWords(
  words: string[],
  limit = REJECTED_WORDS_LIMIT,
): string[] {
  if (limit <= 0) return [];
  return words.length <= limit ? words : words.slice(words.length - limit);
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
      | typeof import("node:fs")
      | undefined;
  } catch {
    return undefined;
  }
}

function parentDirectory(file: string): string | undefined {
  const slash = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  return slash > 0 ? file.slice(0, slash) : undefined;
}

/** The standard file location: $XDG_STATE_HOME/betterprompt/rejected.txt. */
export function defaultRejectedPath(
  env: Record<string, string | undefined> = nodeProcess()?.env ?? {},
): string {
  const state = env.XDG_STATE_HOME?.trim();
  if (state) return `${state.replace(/[\\/]+$/, "")}/betterprompt/rejected.txt`;
  const home = env.HOME?.trim();
  return `${home ? home.replace(/[\\/]+$/, "") : "~"}/.local/state/betterprompt/rejected.txt`;
}

/** Read the file, tolerating a missing file and a runtime without node:fs. */
export function readRejectedWords(file: string): string[] {
  try {
    const fs = nodeFs();
    if (!fs || !fs.existsSync(file)) return [];
    return parseRejectedWords(fs.readFileSync(file, "utf8"));
  } catch {
    return [];
  }
}

/**
 * Add one word, keeping the file capped, deduped and lowercased.
 *
 * Best effort by design: a missing runtime, a read-only directory or any I/O
 * error returns false instead of throwing, so a rejection never breaks a
 * correction. Adding a word that is already there writes nothing, so the
 * call is idempotent.
 */
export function addRejectedWord(
  file: string,
  word: string,
  options: { limit?: number } = {},
): boolean {
  try {
    const fs = nodeFs();
    if (!fs) return false;
    const key = wordKey(word.trim());
    if (!key) return false;
    const existing = fs.existsSync(file)
      ? parseRejectedWords(fs.readFileSync(file, "utf8"))
      : [];
    if (existing.includes(key)) return true;
    const limit = options.limit ?? REJECTED_WORDS_LIMIT;
    const words = capRejectedWords([...existing, key], limit);
    const directory = parentDirectory(file);
    if (directory) fs.mkdirSync(directory, { recursive: true });
    // The file is small and capped, so a rewrite keeps it normalized; the
    // rename makes a half-written list impossible to observe.
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, words.map((item) => `${item}\n`).join(""));
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}
