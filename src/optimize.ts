/**
 * Skill optimization core.
 *
 * A small, local SkillOpt-style loop: score completion suggestions against a
 * rubric, reflect on the failures with a model, and gate each proposed skill
 * edit on a validation split. Everything here is pure (the one model call is
 * an injected callback) so the loop can be tested without a model; the CLI
 * lives in `scripts/optimize-skill.ts` and the settings page reuses it.
 */

import { buildCompletionPrompt, parseSuggestions } from "./complete.ts";

export type CaseExpectation = {
  /** Substrings every suggestion must contain. */
  mustInclude?: string[];
  /** Substrings no suggestion may contain. */
  mustNotInclude?: string[];
  minWords?: number;
  maxWords?: number;
};

export type OptimizeCase = {
  id: string;
  mode: "word" | "paragraph" | "prompt";
  text: string;
  expect: CaseExpectation;
};

export type SkillEdit =
  | { op: "add"; text: string }
  | { op: "replace"; target: string; text: string }
  | { op: "remove"; target: string };

export type CaseScore = { score: number; failures: string[] };

export type EditRecord = {
  epoch: number;
  score: number;
  kept: boolean;
  edit: SkillEdit | null;
};

function words(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/** Score one suggestion between 0 and 1 against a case's rubric. */
export function scoreSuggestion(
  suggestion: string,
  expectation: CaseExpectation,
): CaseScore {
  if (!suggestion.trim()) {
    return { score: 0, failures: ["empty suggestion"] };
  }
  const checks: Array<{ ok: boolean; failure: string }> = [];
  for (const needle of expectation.mustInclude ?? []) {
    checks.push({
      ok: suggestion.includes(needle),
      failure: `missing "${needle}"`,
    });
  }
  for (const needle of expectation.mustNotInclude ?? []) {
    checks.push({
      ok: !suggestion.includes(needle),
      failure: `contains "${needle}"`,
    });
  }
  const count = words(suggestion);
  if (expectation.minWords !== undefined) {
    checks.push({
      ok: count >= expectation.minWords,
      failure: `too short (${count} < ${expectation.minWords} words)`,
    });
  }
  if (expectation.maxWords !== undefined) {
    checks.push({
      ok: count <= expectation.maxWords,
      failure: `too long (${count} > ${expectation.maxWords} words)`,
    });
  }
  if (checks.length === 0) return { score: 1, failures: [] };
  const passed = checks.filter((check) => check.ok).length;
  return {
    score: passed / checks.length,
    failures: checks.filter((check) => !check.ok).map((check) => check.failure),
  };
}

/** Mean rubric score across a case's suggestions. */
export function scoreSuggestions(
  suggestions: string[],
  expectation: CaseExpectation,
): CaseScore {
  if (suggestions.length === 0) {
    return { score: 0, failures: ["no suggestions returned"] };
  }
  const scored = suggestions.map((suggestion) =>
    scoreSuggestion(suggestion, expectation),
  );
  const score =
    scored.reduce((total, item) => total + item.score, 0) / scored.length;
  return {
    score,
    failures: scored.flatMap((item) => item.failures),
  };
}

/** Deterministic train/validation split: every nth case is validated. */
export function splitCases(
  cases: OptimizeCase[],
  validationEvery = 3,
): { train: OptimizeCase[]; validation: OptimizeCase[] } {
  const train: OptimizeCase[] = [];
  const validation: OptimizeCase[] = [];
  const step = Math.max(2, Math.trunc(validationEvery));
  cases.forEach((item, index) => {
    if ((index + 1) % step === 0) validation.push(item);
    else train.push(item);
  });
  // Too few cases to validate is worse than reusing train cases.
  if (validation.length === 0) validation.push(...cases.slice(-1));
  if (train.length === 0) train.push(...validation);
  return { train, validation };
}

/** Parse a model-proposed edit, tolerating prose around the JSON object. */
export function parseEdit(raw: string): SkillEdit | undefined {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return undefined;
  }
  if (!value || typeof value !== "object") return undefined;
  const edit = value as Record<string, unknown>;
  const text = typeof edit.text === "string" ? edit.text.trim() : "";
  const target = typeof edit.target === "string" ? edit.target.trim() : "";
  if (edit.op === "add" && text) return { op: "add", text };
  if (edit.op === "replace" && target && text) {
    return { op: "replace", target, text };
  }
  if (edit.op === "remove" && target) return { op: "remove", target };
  return undefined;
}

/** Apply a bounded edit to the skill document. */
export function applyEdit(skill: string, edit: SkillEdit): string {
  if (edit.op === "add") {
    return `${skill.trimEnd()}\n- ${edit.text}`.trimStart();
  }
  if (!skill.includes(edit.target)) return skill;
  if (edit.op === "replace") {
    return skill.replace(edit.target, edit.text);
  }
  const kept = skill.split("\n").filter((line) => !line.includes(edit.target));
  return kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
}

/** The reflection prompt that asks the model for one bounded edit. */
export function buildReflectionPrompt(
  skill: string,
  failures: string[],
  maxWords = 40,
): string {
  return [
    "You are improving a style guide for an autocomplete engine.",
    "The guide is appended to the completion prompt. Edit it so the failures below stop happening.",
    "",
    "CURRENT GUIDE:",
    "<<<",
    skill.trim() || "(empty)",
    ">>>",
    "",
    "FAILURES:",
    ...(failures.length > 0
      ? failures.slice(0, 12).map((failure) => `- ${failure}`)
      : ["- (none: keep the guide stable)"]),
    "",
    `Propose ONE bounded edit as a JSON object, max ${maxWords} words of new text:`,
    '{"op":"add","text":"..."} or {"op":"replace","target":"<existing text>","text":"..."} or {"op":"remove","target":"<existing text>"}',
    "Prefer replacing a vague rule with a precise one over adding a new rule.",
    "Return only the JSON object.",
  ].join("\n");
}

/** How many feedback cases one in-app preview optimizes over. */
export const PERSONALIZE_CASE_LIMIT = 12;

/** A model call: prompt in, raw text out. */
export type GenerateText = (prompt: string) => string | Promise<string>;

export type OptimizeLoopOptions = {
  /** Cases to optimize against, e.g. the cases derived from feedback. */
  cases: OptimizeCase[];
  /** The guide to improve; an empty string starts from nothing. */
  skill: string;
  /** The one side effect: turn a prompt into model text. */
  generate: GenerateText;
  /** Suggestions requested per case. */
  count?: number;
  /** Reflection rounds; 0 only scores the baseline (the CLI's dry run). */
  epochs?: number;
  validationEvery?: number;
  /** Validation must improve by more than this to keep an edit. */
  margin?: number;
  /** Build the completion prompt for one case under a guide. */
  promptFor?: (item: OptimizeCase, skill: string) => string;
  /** Receives every scored case, for progress output. */
  onScore?: (id: string, score: number) => void;
};

export type OptimizeLoopResult = {
  /** The best guide found; the input when nothing improved. */
  skill: string;
  /** Validation score before any edit. */
  baseline: number;
  /** Best validation score reached. */
  best: number;
  history: EditRecord[];
};

/**
 * Run the SkillOpt-style loop: score a validation split, ask for one bounded
 * edit from the reflection prompt, and keep it only when validation improves.
 *
 * The model is injected so the loop is testable without one, and a failed
 * call propagates to the caller instead of being silently scored as zero.
 */
export async function optimizeSkill(
  options: OptimizeLoopOptions,
): Promise<OptimizeLoopResult> {
  const count = Math.max(1, Math.trunc(options.count ?? 2));
  const epochs = Math.max(0, Math.trunc(options.epochs ?? 1));
  const margin = options.margin ?? 0.005;
  const promptFor =
    options.promptFor ??
    ((item: OptimizeCase, skill: string) =>
      buildCompletionPrompt({
        mode: item.mode,
        text: item.text,
        count,
        skill,
      }));
  let skill = options.skill;
  const history: EditRecord[] = [];
  if (options.cases.length === 0) {
    return { skill, baseline: 0, best: 0, history };
  }

  const evaluate = async (
    items: OptimizeCase[],
    guide: string,
  ): Promise<{ score: number; failures: string[] }> => {
    let total = 0;
    const failures: string[] = [];
    for (const item of items) {
      const raw = await options.generate(promptFor(item, guide));
      const scored = scoreSuggestions(
        parseSuggestions(raw, count, item.text),
        item.expect,
      );
      total += scored.score;
      failures.push(
        ...scored.failures.map((failure) => `${item.id}: ${failure}`),
      );
      options.onScore?.(item.id, scored.score);
    }
    return { score: total / Math.max(1, items.length), failures };
  };

  const { train, validation } = splitCases(
    options.cases,
    options.validationEvery ?? 3,
  );
  const baseline = (await evaluate(validation, skill)).score;
  let best = baseline;
  history.push({ epoch: 0, score: best, kept: true, edit: null });

  for (let epoch = 1; epoch <= epochs; epoch++) {
    const trainResult = await evaluate(train, skill);
    const edit = parseEdit(
      await options.generate(
        buildReflectionPrompt(skill, trainResult.failures),
      ),
    );
    if (!edit) {
      history.push({ epoch, score: best, kept: false, edit: null });
      continue;
    }
    const candidate = applyEdit(skill, edit);
    if (candidate === skill) {
      history.push({ epoch, score: best, kept: false, edit });
      continue;
    }
    const scored = await evaluate(validation, candidate);
    // Validation gate: keep only strict improvements.
    const kept = scored.score > best + margin;
    if (kept) {
      skill = candidate;
      best = scored.score;
    }
    history.push({ epoch, score: scored.score, kept, edit });
  }

  return { skill, baseline, best, history };
}

export type DiffLine = {
  kind: "same" | "added" | "removed";
  text: string;
};

function diffLinesOf(text: string): string[] {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\n$/, "");
  return normalized === "" ? [] : normalized.split("\n");
}

/**
 * Line-level diff between two guides, for the personalization preview.
 *
 * A longest-common-subsequence table keeps unchanged lines in place, so a
 * bounded edit shows as the few removed and added lines it really is.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = diffLinesOf(before);
  const b = diffLinesOf(after);
  // dp[i][j] is the LCS length of a[i:] and b[j:].
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] =
        a[i] === b[j]
          ? 1 + dp[i + 1][j + 1]
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({ kind: "same", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ kind: "removed", text: a[i++] });
    } else {
      lines.push({ kind: "added", text: b[j++] });
    }
  }
  while (i < a.length) lines.push({ kind: "removed", text: a[i++] });
  while (j < b.length) lines.push({ kind: "added", text: b[j++] });
  return lines;
}

/**
 * The personalized guide location: `$XDG_STATE_HOME/betterprompt/skill.md`,
 * next to the feedback log, so both survive updates of the plugin.
 */
export function personalizedSkillPath(
  env: Record<string, string | undefined> = {},
): string {
  const state = env.XDG_STATE_HOME?.trim();
  if (state) return `${state.replace(/[\\/]+$/, "")}/betterprompt/skill.md`;
  const home = env.HOME?.trim();
  return `${home ? home.replace(/[\\/]+$/, "") : "~"}/.local/state/betterprompt/skill.md`;
}

/** Keep the newest `limit` cases: a preview must not run the whole log. */
export function limitCases(
  cases: OptimizeCase[],
  limit = PERSONALIZE_CASE_LIMIT,
): OptimizeCase[] {
  if (limit <= 0) return [];
  return cases.length <= limit ? cases : cases.slice(cases.length - limit);
}
