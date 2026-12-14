import { spawnSync } from "node:child_process";
import type { SpellSuggestions } from "./autocorrect";

/**
 * Server-side dictionary suggestions from `aspell`.
 *
 * Kept apart from `autocorrect.ts` so the desktop GUI, which has no Node
 * built-ins, can share the pure correction logic.
 */

let available: boolean | undefined;

function hasAspell(): boolean {
  if (available === undefined) {
    const probe = spawnSync("aspell", ["--version"], { timeout: 2000 });
    available = !probe.error && probe.status === 0;
  }
  return available;
}

/**
 * aspell reports offsets in characters (code points), while JavaScript
 * indexes UTF-16 code units: an emoji or other astral character before the
 * word would shift every later offset. Convert to a string index.
 */
function codeUnitOffset(line: string, offset: number): number {
  if (offset <= 0) return 0;
  let index = 0;
  let chars = 0;
  for (const ch of line) {
    if (chars === offset) return index;
    index += ch.length;
    chars++;
  }
  return index;
}

/** offset -> suggestions, from a single `aspell -a` run on the line. */
function aspellSuggestions(line: string, lang: string): Map<number, string[]> {
  const result = new Map<number, string[]>();
  // A leading space keeps aspell from treating the line as a command; the
  // offset it reports includes that space, so subtract one.
  const run = spawnSync("aspell", ["-a", `--lang=${lang}`], {
    input: ` ${line}\n`,
    encoding: "utf8",
    timeout: 5000,
  });
  if (run.error || run.status !== 0 || !run.stdout) return result;
  for (const out of run.stdout.split("\n")) {
    if (!out.startsWith("& ")) continue;
    const match = /^& (\S+) \d+ (\d+): (.*)$/.exec(out);
    if (!match) continue;
    const offset = Number(match[2]) - 1;
    if (offset < 0) continue;
    result.set(
      codeUnitOffset(line, offset),
      match[3]
        .split(", ")
        .map((item) => item.trim())
        .filter(Boolean),
    );
  }
  return result;
}

/** A dictionary suggester for `autocorrectText`, or undefined without aspell. */
export function aspellSuggester(lang = "en_US"): SpellSuggestions | undefined {
  if (!hasAspell()) return undefined;
  return (line) => aspellSuggestions(line, lang);
}

/**
 * Whether aspell knows the word, so an already complete word is not completed
 * again. Undefined when aspell is unavailable or the check fails.
 */
export function aspellKnows(word: string, lang = "en_US"): boolean | undefined {
  if (!hasAspell()) return undefined;
  try {
    const result = spawnSync("aspell", ["list", `--lang=${lang}`], {
      input: `${word}\n`,
      encoding: "utf8",
    });
    if (result.error || result.status !== 0) return undefined;
    return result.stdout.trim() === "";
  } catch {
    return undefined;
  }
}
