import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Server-side prose linting with `vale`.
 *
 * Kept apart from `index.ts` so the invocation, the JSON parsing and the
 * repair/regenerate policy stay testable without the real binary.
 */

/** The built-in profiles offered when no config file is configured. */
export type ValeStyle =
  "default" | "Microsoft" | "Google" | "proselint" | "write-good";

export type ValeSettings = {
  enabled: boolean;
  /** Full path to a Vale config file; wins over `style`. */
  config?: string;
  /** Built-in profile used when no config path is set. */
  style?: ValeStyle;
};

export type ValeFinding = {
  check: string;
  message: string;
  severity: string;
  line: number;
};

export type ValeOutcome =
  | { status: "ok"; findings: ValeFinding[] }
  /** Vale could not run or refused the input; the message reaches the user. */
  | { status: "failed"; error: string }
  /** No configuration exists at all, so there is nothing to check against. */
  | { status: "skipped" };

export type ValeSpawnResult = {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: unknown;
};

export type ValeSpawn = (
  command: string,
  args: string[],
  input: string,
  timeout: number,
) => ValeSpawnResult;

export type ValeLinter = (text: string) => ValeOutcome;

const LINT_TIMEOUT = 5_000;
const PROBE_TIMEOUT = 2_000;
const SYNC_TIMEOUT = 15_000;

function defaultSpawn(
  command: string,
  args: string[],
  input: string,
  timeout: number,
): ValeSpawnResult {
  const run = spawnSync(command, args, { input, encoding: "utf8", timeout });
  return {
    status: run.status,
    stdout: run.stdout ?? "",
    stderr: run.stderr ?? "",
    error: run.error,
  };
}

function message(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

/** One line, short enough for a notice. */
export function shortError(error: string): string {
  const line = error.split(/\r?\n/).find((item) => item.trim()) ?? error;
  const trimmed = line.trim();
  return trimmed.length > 140 ? `${trimmed.slice(0, 137)}...` : trimmed;
}

/**
 * The arguments for one lint run. The text arrives on stdin (`--ext` tells
 * Vale how to parse it), and a configured file is passed with `--config`.
 */
export function valeArgs(
  settings: ValeSettings,
  styleConfig?: string,
): string[] {
  const config = settings.config ?? styleConfig;
  const args = ["--output=JSON", "--ext=.md", "--no-exit"];
  if (config) args.unshift("--config", config);
  return args;
}

function toFinding(value: unknown): ValeFinding | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.Message !== "string" && typeof record.Check !== "string")
    return undefined;
  return {
    check: typeof record.Check === "string" ? record.Check : "Vale",
    message:
      typeof record.Message === "string" ? record.Message : "Vale finding",
    severity: typeof record.Severity === "string" ? record.Severity : "warning",
    line: typeof record.Line === "number" ? record.Line : 0,
  };
}

function collect(value: unknown, into: ValeFinding[]): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      const finding = toFinding(item);
      if (finding) into.push(finding);
    }
    return;
  }
  if (value && typeof value === "object") {
    // Vale v2 nests alerts per line: { "1": [alert, ...] }.
    for (const nested of Object.values(value as Record<string, unknown>))
      collect(nested, into);
  }
}

export type ValeParseResult = ValeFinding[] | { error: string };

/**
 * Parse Vale's JSON output. Alerts are grouped by file, and a run that could
 * not read its configuration prints one error object instead.
 */
export function parseValeOutput(raw: string): ValeParseResult {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { error: "Vale returned unparsable output." };
  }
  if (Array.isArray(parsed)) {
    const findings: ValeFinding[] = [];
    collect(parsed, findings);
    return findings;
  }
  if (!parsed || typeof parsed !== "object")
    return { error: "Vale returned unparsable output." };
  const record = parsed as Record<string, unknown>;
  if (typeof record.Code === "string" && typeof record.Text === "string")
    return { error: record.Text };
  const findings: ValeFinding[] = [];
  for (const value of Object.values(record)) collect(value, findings);
  return findings;
}

/** The generated config for a built-in profile. */
export function styleConfigText(style: ValeStyle): string {
  return [
    "StylesPath = styles",
    "MinAlertLevel = suggestion",
    `Packages = ${style}`,
    "[*.md]",
    `BasedOnStyles = ${style}`,
    "",
  ].join("\n");
}

export type ValeDeps = {
  spawn?: ValeSpawn;
  /** Overrides the cached `vale --version` probe. */
  available?: () => boolean;
  /** Returns the config path for a built-in profile, or an error. */
  styleConfig?: (style: ValeStyle) => { path: string } | { error: string };
};

let available: boolean | undefined;

function probe(spawn: ValeSpawn): boolean {
  if (available === undefined) {
    const run = spawn("vale", ["--version"], "", PROBE_TIMEOUT);
    available = run.error === undefined && run.status === 0;
  }
  return available;
}

function styleDir(style: ValeStyle): string {
  return join(tmpdir(), "betterprompt-vale", style);
}

/**
 * Write the config for a built-in profile and, once per machine, download the
 * profile's styles with `vale sync`. Returns the config path or an error.
 */
function ensureStyleConfig(
  style: ValeStyle,
  spawn: ValeSpawn,
): { path: string } | { error: string } {
  const dir = styleDir(style);
  const config = join(dir, ".vale.ini");
  try {
    mkdirSync(join(dir, "styles"), { recursive: true });
    writeFileSync(config, styleConfigText(style));
  } catch (error) {
    return { error: `Could not write the Vale config: ${message(error)}` };
  }
  if (existsSync(join(dir, "styles", style))) return { path: config };
  const sync = spawn("vale", ["sync", "--config", config], "", SYNC_TIMEOUT);
  if (sync.error || sync.status !== 0) {
    const detail =
      sync.stderr.trim() || sync.stdout.trim() || message(sync.error);
    return {
      error: `Could not download the Vale ${style} styles: ${shortError(detail)}`,
    };
  }
  return { path: config };
}

/**
 * A linter backed by the real `vale` binary (or injected fakes). Availability
 * is probed once, every run has a hard timeout, and any failure is reported
 * as a failed outcome instead of throwing.
 */
export function valeLinter(
  settings: ValeSettings,
  deps: ValeDeps = {},
): ValeLinter {
  const spawn = deps.spawn ?? defaultSpawn;
  const isAvailable = deps.available ?? (() => probe(spawn));
  const resolveStyle =
    deps.styleConfig ?? ((style) => ensureStyleConfig(style, spawn));
  return (text) => {
    if (!isAvailable())
      return { status: "failed", error: "Vale is not installed." };
    let styleConfig: string | undefined;
    if (!settings.config && settings.style && settings.style !== "default") {
      const resolved = resolveStyle(settings.style);
      if ("error" in resolved)
        return { status: "failed", error: resolved.error };
      styleConfig = resolved.path;
    }
    const run = spawn(
      "vale",
      valeArgs(settings, styleConfig),
      text,
      LINT_TIMEOUT,
    );
    if (run.error)
      return {
        status: "failed",
        error: `Vale could not run: ${message(run.error)}`,
      };
    const parsed = parseValeOutput(run.stdout);
    if (run.status !== 0) {
      // Vale prints configuration errors as one JSON object; depending on
      // the failure it lands on stdout or stderr.
      const fromStderr = parseValeOutput(run.stderr);
      const detail = !Array.isArray(parsed)
        ? parsed.error
        : !Array.isArray(fromStderr)
          ? fromStderr.error
          : run.stderr.trim() || `Vale exited with ${run.status}.`;
      // `vale: true` with no profile anywhere is a no-op, not an error.
      if (
        !settings.config &&
        (!settings.style || settings.style === "default") &&
        /no config file/i.test(detail)
      )
        return { status: "skipped" };
      return { status: "failed", error: shortError(detail) };
    }
    if (!Array.isArray(parsed))
      return { status: "failed", error: parsed.error };
    return { status: "ok", findings: parsed };
  };
}

/** A finding list as prompt lines, for repair and regeneration. */
export function findingsText(findings: readonly ValeFinding[]): string {
  return findings
    .map(
      (finding) =>
        `- [${finding.check}] line ${finding.line}: ${finding.message} (${finding.severity})`,
    )
    .join("\n");
}

export function buildValeRepairPrompt(
  text: string,
  findings: readonly ValeFinding[],
): string {
  return [
    "You are BetterPrompt, repairing a prompt after a prose style check.",
    "",
    "Rewrite the prompt below so the listed findings go away. Keep every constraint, name, path, code block and requirement the author gave, and keep the author's language.",
    "Return only the rewritten prompt, with no explanation and no code fence.",
    "",
    "FINDINGS:",
    findingsText(findings),
    "",
    "PROMPT:",
    "<<<",
    text,
    ">>>",
  ].join("\n");
}

/**
 * The request sent back to the model when Vale itself failed. It says plainly
 * that the previous answer was wrong and that the skill must correct it.
 */
export function buildValeRegenerationPrompt(
  text: string,
  error: string,
): string {
  return [
    "You are BetterPrompt, rewriting a prompt after a prose style check failed.",
    "",
    "The previous answer was WRONG: it was rejected because it does not match the required style. Tell the skill this is the wrong answer and rewrite the prompt so it passes the check.",
    "",
    "VALE ERROR:",
    "<<<",
    error,
    ">>>",
    "",
    "Rewrite the prompt below so it passes. Keep every constraint, name, path, code block and requirement the author gave.",
    "Return only the rewritten prompt, with no explanation and no code fence.",
    "",
    "PROMPT:",
    "<<<",
    text,
    ">>>",
  ].join("\n");
}

export type ValePassDeps = {
  lint: ValeLinter;
  /** One bounded repair call for findings; resolves to the rewritten text. */
  repair: (
    text: string,
    findings: ValeFinding[],
  ) => Promise<string | undefined>;
  /** One bounded regeneration call after a Vale failure; takes the prompt. */
  regenerate: (prompt: string) => Promise<string | undefined>;
};

export type ValePassResult = {
  suggestions: string[];
  /** A user-visible message, only when Vale could not do its job. */
  notice?: string;
};

/**
 * Lint suggestions and retry at most once per batch:
 *
 * - findings: one repair call, accepted only when it has strictly fewer.
 * - failure: one regeneration call with the error; accepted when the retry
 *   lints cleanly, otherwise the original stays and the error is reported.
 *
 * A retry that throws is ignored: a completion never fails because of Vale.
 */
export async function valePass(
  suggestions: readonly string[],
  deps: ValePassDeps,
): Promise<ValePassResult> {
  const result = [...suggestions];
  let retried = false;
  let notice: string | undefined;
  for (let index = 0; index < result.length; index++) {
    const text = result[index];
    const first = deps.lint(text);
    if (first.status === "skipped") continue;
    if (first.status === "failed") {
      if (retried) {
        notice ??= `Vale failed: ${shortError(first.error)}. Kept the original suggestion.`;
        continue;
      }
      retried = true;
      const error = shortError(first.error);
      let regenerated: string | undefined;
      try {
        regenerated = await deps.regenerate(
          buildValeRegenerationPrompt(text, first.error),
        );
      } catch {
        regenerated = undefined;
      }
      if (regenerated === undefined || !regenerated.trim()) {
        notice = `Vale failed: ${error} - regenerating did not answer. Kept the original suggestion.`;
        continue;
      }
      const second = deps.lint(regenerated);
      if (second.status === "ok") {
        result[index] = regenerated;
        notice = `Vale failed: ${error} - regenerating fixed the prompt.`;
      } else {
        const finalError =
          second.status === "failed" ? shortError(second.error) : error;
        notice = `Vale failed: ${finalError} - regenerating did not pass. Kept the original suggestion.`;
      }
      continue;
    }
    if (first.findings.length === 0 || retried) continue;
    retried = true;
    let repaired: string | undefined;
    try {
      repaired = await deps.repair(text, first.findings);
    } catch {
      repaired = undefined;
    }
    if (repaired === undefined || !repaired.trim()) continue;
    const after = deps.lint(repaired);
    if (after.status === "ok" && after.findings.length < first.findings.length)
      result[index] = repaired;
  }
  return notice ? { suggestions: result, notice } : { suggestions: result };
}
