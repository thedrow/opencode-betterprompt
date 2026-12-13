import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Server-side prose linting with `proselint`.
 *
 * Kept apart from the completion logic so the desktop GUI, which has no Node
 * built-ins, never imports it. Every failure mode (missing binary, timeout,
 * crash, unparsable output) degrades to "no findings", never to an error.
 */

export type Finding = {
  /** The proselint check id, e.g. `misc.greylist`. */
  check: string;
  message: string;
  line: number;
  column: number;
};

/** One lint run is bounded; a hung proselint must not hold a completion. */
const TIMEOUT_MS = 5000;

/** Findings listed in a repair prompt; the rest are summarized. */
const MAX_LISTED = 20;

let probed: boolean | undefined;

/** Whether `proselint` is installed, probed once per process. */
export function available(): boolean {
  if (probed === undefined) {
    const probe = spawnSync("proselint", ["--help"], { timeout: 2000 });
    probed = !probe.error && probe.status === 0;
  }
  return probed;
}

function finding(value: unknown): Finding | undefined {
  if (!value || typeof value !== "object") return undefined;
  const item = value as Record<string, unknown>;
  if (typeof item.message !== "string" || item.message.length === 0)
    return undefined;
  const check =
    typeof item.check_path === "string"
      ? item.check_path
      : typeof item.check === "string"
        ? item.check
        : "proselint";
  const pos = Array.isArray(item.pos) ? item.pos : [];
  const line =
    typeof item.line === "number"
      ? item.line
      : typeof pos[0] === "number"
        ? pos[0]
        : 0;
  const column =
    typeof item.column === "number"
      ? item.column
      : typeof pos[1] === "number"
        ? pos[1]
        : 0;
  return { check, message: item.message, line, column };
}

/**
 * Parse proselint JSON output. Handles both the current shape
 * (`{ result: { "<file url>": { diagnostics: [...] } } }`) and the older
 * per-file arrays (`{ "<file>": [ { check, message, line, column } ] }`).
 * Anything else, including error objects, yields no findings.
 */
export function parseProselintOutput(raw: string): Finding[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
  const root = parsed as Record<string, unknown>;
  const files =
    root.result &&
    typeof root.result === "object" &&
    !Array.isArray(root.result)
      ? (root.result as Record<string, unknown>)
      : root;
  const findings: Finding[] = [];
  for (const value of Object.values(files)) {
    const entries = Array.isArray(value)
      ? value
      : value &&
          typeof value === "object" &&
          Array.isArray((value as Record<string, unknown>).diagnostics)
        ? ((value as Record<string, unknown>).diagnostics as unknown[])
        : [];
    for (const entry of entries) {
      const parsedFinding = finding(entry);
      if (parsedFinding) findings.push(parsedFinding);
    }
  }
  return findings;
}

function run(args: string[]): string | undefined {
  const result = spawnSync("proselint", args, {
    encoding: "utf8",
    timeout: TIMEOUT_MS,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (result.error || typeof result.stdout !== "string") return undefined;
  if (result.stdout.trim() === "") return undefined;
  return result.stdout;
}

/**
 * Lint prose and return the findings, or an empty list when proselint is
 * missing, fails, times out or prints something unparsable.
 */
export function lintProse(text: string): Finding[] {
  if (!text.trim() || !available()) return [];
  let dir: string | undefined;
  try {
    // proselint 0.16 has no stdin mode, so the text goes through a temp file.
    dir = mkdtempSync(join(tmpdir(), "betterprompt-proselint-"));
    const file = join(dir, "prose.txt");
    writeFileSync(file, text, "utf8");
    // 0.16 uses the `check` subcommand and exits 1 when it finds issues, so
    // the parsed output, not the exit code, decides. Older releases take the
    // path directly and a `--json` flag; try that only when the first run
    // produced nothing.
    const output = run(["check", "-o", "json", file]) ?? run(["--json", file]);
    return output === undefined ? [] : parseProselintOutput(output);
  } catch {
    return [];
  } finally {
    if (dir !== undefined) {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // A leftover temp file is harmless.
      }
    }
  }
}

export type Linter = (text: string) => Finding[];
export type Repairer = (
  text: string,
  findings: Finding[],
) => Promise<string | undefined>;

/**
 * Repair a suggestion only when the repair strictly reduces the number of
 * proselint findings. A lint or repair failure keeps the original text.
 */
export async function polishSuggestion(
  text: string,
  lint: Linter,
  repair: Repairer,
): Promise<string> {
  let findings: Finding[];
  try {
    findings = lint(text);
  } catch {
    return text;
  }
  if (findings.length === 0) return text;

  let repaired: string | undefined;
  try {
    repaired = await repair(text, findings);
  } catch {
    return text;
  }
  const candidate = repaired?.trim();
  if (!candidate) return text;

  let after: Finding[];
  try {
    after = lint(candidate);
  } catch {
    return text;
  }
  return after.length < findings.length ? candidate : text;
}

/** The bounded repair prompt sent to the model for one flagged suggestion. */
export function buildRepairPrompt(text: string, findings: Finding[]): string {
  const listed = findings.slice(0, MAX_LISTED).map((item) => {
    const at =
      item.line > 0 ? ` (line ${item.line}, column ${item.column})` : "";
    return `- [${item.check}] ${item.message}${at}`;
  });
  if (findings.length > MAX_LISTED) {
    listed.push(`- ...and ${findings.length - MAX_LISTED} more`);
  }
  return [
    "You are BetterPrompt, a careful copy editor for prompts written to an AI coding agent.",
    "",
    "The prompt below was flagged by proselint. Fix exactly these prose issues.",
    "",
    "FINDINGS:",
    ...listed,
    "",
    "RULES:",
    "- Return the complete corrected prompt, ready to replace the original.",
    "- Fix only the flagged prose issues; do not add, remove or reorder requirements.",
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
