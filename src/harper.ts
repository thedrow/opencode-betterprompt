/**
 * Grammar checking with Harper (https://writewithharper.com), a local English
 * grammar checker whose Rust core is compiled to WebAssembly and published as
 * `harper.js`.
 *
 * The WebAssembly module is ~20 MB, so it is imported, compiled and set up
 * lazily: nothing loads until a full-prompt completion is actually checked,
 * and the running linter is reused for the rest of the process. Every failure
 * mode (missing package, unloadable wasm, a lint crash, unparsable spans)
 * degrades to "no findings", never to an error: a completion never fails
 * because of Harper. Harper runs entirely on-device, so no network is needed
 * once the package is installed; an environment without local file access
 * simply reports no findings.
 */

export type HarperFinding = {
  /** Harper's lint category, e.g. `Grammar` or `Agreement`. */
  check: string;
  message: string;
  /** 1-based line of the flagged text. */
  line: number;
  /** 1-based column of the flagged text. */
  column: number;
};

/** Findings listed in a repair prompt; the rest are summarized. */
const MAX_LISTED = 20;

/** The subset of Harper's `Lint` the finding conversion needs. */
export type HarperLint = {
  lint_kind(): string;
  message(): string;
  span(): { start: number; end: number };
};

/** The subset of Harper's `LocalLinter` the plugin uses. */
export type HarperLinter = {
  lint(
    text: string,
    options?: { language?: "plaintext" | "markdown" | "typst" },
  ): Promise<HarperLint[]>;
};

let pending: Promise<HarperLinter | undefined> | undefined;

/**
 * The process-wide Harper linter, created on first use. A failed setup is
 * cached too, so an unavailable wasm module is not retried on every request.
 */
export function harperLinter(): Promise<HarperLinter | undefined> {
  pending ??= initHarper();
  return pending;
}

async function initHarper(): Promise<HarperLinter | undefined> {
  try {
    // Loaded in parallel: the JS API and the wasm binary module beside it.
    // `harper.js/binary` points at the shipped .wasm file, so nothing is
    // downloaded; the inlined variants would only bloat memory.
    const [{ LocalLinter, Dialect }, { binary }] = await Promise.all([
      import("harper.js"),
      import("harper.js/binary"),
    ]);
    const linter = new LocalLinter({ binary, dialect: Dialect.American });
    await linter.setup();
    return linter;
  } catch {
    return undefined;
  }
}

/** The line and column (both 1-based) of a character offset in `text`. */
export function positionOf(
  text: string,
  offset: number,
): { line: number; column: number } {
  const end = Math.max(0, Math.min(offset, text.length));
  const before = text.slice(0, end);
  const lines = before.split("\n");
  return {
    line: lines.length,
    column: (lines[lines.length - 1]?.length ?? 0) + 1,
  };
}

/** Convert one Harper lint into a finding, or undefined when it is malformed. */
export function toFinding(
  text: string,
  lint: HarperLint,
): HarperFinding | undefined {
  try {
    const span = lint.span();
    const message = lint.message();
    if (!message) return undefined;
    const { line, column } = positionOf(text, span.start);
    return { check: lint.lint_kind(), message, line, column };
  } catch {
    return undefined;
  }
}

/**
 * Lint prose and return the findings, or an empty list when Harper is not
 * installed, cannot load its wasm module, fails or times out.
 */
export async function lintHarper(text: string): Promise<HarperFinding[]> {
  if (!text.trim()) return [];
  const linter = await harperLinter();
  if (!linter) return [];
  try {
    // Markdown keeps fenced code blocks out of the check, which is what a
    // prompt full of code snippets needs.
    const lints = await linter.lint(text, { language: "markdown" });
    return lints.flatMap((lint) => {
      const finding = toFinding(text, lint);
      return finding ? [finding] : [];
    });
  } catch {
    return [];
  }
}

export type HarperRepairer = (
  text: string,
  findings: readonly HarperFinding[],
) => Promise<string | undefined>;

export type HarperPassResult = {
  suggestions: string[];
  /** A user-visible message, only when a repair was attempted and rejected. */
  notice?: string;
};

/** One finding as a prompt line, with its position when it is known. */
function findingLine(finding: HarperFinding): string {
  const at =
    finding.line > 0 ? ` (line ${finding.line}, column ${finding.column})` : "";
  return `- [${finding.check}] ${finding.message}${at}`;
}

/** The bounded repair prompt sent to the model for one flagged suggestion. */
export function buildHarperRepairPrompt(
  text: string,
  findings: readonly HarperFinding[],
): string {
  const listed = findings.slice(0, MAX_LISTED).map(findingLine);
  if (findings.length > MAX_LISTED) {
    listed.push(`- ...and ${findings.length - MAX_LISTED} more`);
  }
  return [
    "You are BetterPrompt, a careful copy editor for prompts written to an AI coding agent.",
    "",
    "The previous answer was WRONG: a grammar check (Harper) flagged it. Fix exactly these grammar issues.",
    "",
    "FINDINGS:",
    ...listed,
    "",
    "RULES:",
    "- Return the complete corrected prompt, ready to replace the original.",
    "- Fix only the flagged grammar issues; do not add, remove or reorder requirements.",
    "- Never edit code blocks, inline code, file paths, commands, names or identifiers.",
    "- Keep the author's language and tone.",
    "- Do not explain and do not wrap the result in a code fence.",
    "",
    "PROMPT:",
    "<<<",
    text,
    ">>>",
  ].join("\n");
}

export type HarperPassDeps = {
  lint: (text: string) => Promise<HarperFinding[]>;
  /** One bounded repair call for findings; resolves to the rewritten text. */
  repair: HarperRepairer;
};

/**
 * Lint each suggestion and retry at most once per suggestion:
 *
 * - findings: one repair call, accepted only when it has strictly fewer
 *   findings (or none); otherwise the original stays and a notice says so.
 * - no findings, no Harper or a failed lint: the suggestion is unchanged.
 *
 * A lint or repair that throws is ignored: a completion never fails because
 * of Harper.
 */
export async function harperPass(
  suggestions: readonly string[],
  deps: HarperPassDeps,
): Promise<HarperPassResult> {
  const result = [...suggestions];
  let notice: string | undefined;
  for (let index = 0; index < result.length; index++) {
    const text = result[index];
    let first: HarperFinding[];
    try {
      first = await deps.lint(text);
    } catch {
      continue;
    }
    if (first.length === 0) continue;

    let repaired: string | undefined;
    try {
      repaired = await deps.repair(text, first);
    } catch {
      repaired = undefined;
    }
    const candidate = repaired?.trim();
    if (!candidate) {
      notice ??= `Harper flagged ${first.length} issue${first.length === 1 ? "" : "s"} it could not repair. Kept the original suggestion.`;
      continue;
    }

    let after: HarperFinding[];
    try {
      after = await deps.lint(candidate);
    } catch {
      after = first;
    }
    if (after.length < first.length) {
      result[index] = candidate;
      continue;
    }
    notice ??= `Harper flagged ${first.length} issue${first.length === 1 ? "" : "s"} and the repair did not fix them. Kept the original suggestion.`;
  }
  return notice ? { suggestions: result, notice } : { suggestions: result };
}
