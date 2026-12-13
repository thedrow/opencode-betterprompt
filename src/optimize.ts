/**
 * Skill optimization core.
 *
 * A small, local SkillOpt-style loop: score completion suggestions against a
 * rubric, reflect on the failures with a model, and gate each proposed skill
 * edit on a validation split. Everything here is pure so the loop can be
 * tested without a model; the CLI lives in `scripts/optimize-skill.ts`.
 */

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
