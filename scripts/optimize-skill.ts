#!/usr/bin/env node
/**
 * Optimize the completion style guide with a local SkillOpt-style loop.
 *
 * Every model call goes through the local OpenCode server
 * (`opencode api POST /api/experimental/generate/text`), so the optimizer runs
 * on this machine and defaults to the free SubQ Savant model at max effort.
 *
 * Usage:
 *   npm run optimize -- [--epochs 3] [--cases evals/completion-cases.json]
 *     [--skill evals/skill.md] [--out evals/best_skill.md]
 *     [--feedback ~/.local/state/betterprompt/feedback.jsonl]
 *     [--model subq/subq-savant-1.4] [--variant max] [--count 2]
 *     [--validation-every 3] [--dry-run]
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { buildCompletionPrompt, parseSuggestions } from "../src/complete.ts";
import {
  defaultFeedbackPath,
  feedbackCasesFromFile,
  mergeOptimizerCases,
} from "../src/feedback.ts";
import {
  applyEdit,
  buildReflectionPrompt,
  parseEdit,
  scoreSuggestions,
  splitCases,
  type EditRecord,
  type OptimizeCase,
} from "../src/optimize.ts";

const { values } = parseArgs({
  options: {
    epochs: { type: "string", default: "3" },
    cases: { type: "string", default: "evals/completion-cases.json" },
    skill: { type: "string", default: "evals/skill.md" },
    out: { type: "string", default: "evals/best_skill.md" },
    model: { type: "string", default: "subq/subq-savant-1.4" },
    variant: { type: "string", default: "max" },
    count: { type: "string", default: "2" },
    feedback: { type: "string", default: defaultFeedbackPath() },
    "validation-every": { type: "string", default: "3" },
    "dry-run": { type: "boolean", default: false },
  },
});

const epochs = Math.max(1, Number(values.epochs));
const count = Math.max(1, Number(values.count));
const validationEvery = Math.max(2, Number(values["validation-every"]));
const [providerID, modelID] = values.model.split("/");
if (!providerID || !modelID) {
  throw new Error("--model must look like provider/model");
}
const model = { providerID, id: modelID, variant: values.variant };

const staticCases = JSON.parse(
  readFileSync(values.cases, "utf8"),
) as OptimizeCase[];
const feedbackPath = values.feedback.trim();
const feedbackCases = feedbackPath ? feedbackCasesFromFile(feedbackPath) : [];
const cases = mergeOptimizerCases(staticCases, feedbackCases);
if (feedbackCases.length > 0) {
  console.log(`${feedbackCases.length} feedback cases from ${feedbackPath}`);
}
const skillPath = values.skill;
let skill = existsSync(skillPath) ? readFileSync(skillPath, "utf8") : "";

let notified = false;

/** Report a failure at most once per run, then keep going. */
function notifyOnce(message: string): void {
  if (notified) return;
  notified = true;
  console.error(`optimize: ${message}`);
}

function generate(prompt: string): string {
  // After the first reported failure, stop calling the model and keep the
  // current guide: one notification, then a graceful fallback.
  if (notified) return "";
  const body = JSON.stringify({ prompt, model });
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const output = execFileSync(
        "opencode",
        ["api", "POST", "/api/experimental/generate/text", "-d", body],
        { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
      );
      return (JSON.parse(output) as { data: { text: string } }).data.text;
    } catch (error) {
      if (attempt === 3) {
        const message =
          error instanceof Error
            ? (error.message.split("\n")[0] ?? error.message)
            : String(error);
        notifyOnce(
          `model call failed (${message}); falling back to the current guide`,
        );
        return "";
      }
    }
  }
  return "";
}

function suggestionsFor(item: OptimizeCase): string[] {
  const prompt = buildCompletionPrompt({
    mode: item.mode,
    text: item.text,
    count,
    skill,
  });
  return parseSuggestions(generate(prompt), count, item.text);
}

function evaluate(items: OptimizeCase[]): {
  score: number;
  failures: string[];
} {
  let total = 0;
  const failures: string[] = [];
  for (const item of items) {
    const scored = scoreSuggestions(suggestionsFor(item), item.expect);
    total += scored.score;
    failures.push(
      ...scored.failures.map((failure) => `${item.id}: ${failure}`),
    );
    console.log(`  ${item.id}: ${scored.score.toFixed(2)}`);
  }
  return { score: total / Math.max(1, items.length), failures };
}

const { train, validation } = splitCases(cases, validationEvery);
console.log(
  `model ${providerID}/${modelID}#${values.variant}; ${train.length} train, ${validation.length} validation`,
);
console.log(`baseline validation (${validation.length} cases):`);
const baseline = evaluate(validation);
let best = baseline.score;
console.log(`baseline ${best.toFixed(3)}`);

const history: EditRecord[] = [
  { epoch: 0, score: best, kept: true, edit: null },
];

if (!values["dry-run"]) {
  try {
    for (let epoch = 1; epoch <= epochs; epoch++) {
      console.log(`\nepoch ${epoch}: scoring train split`);
      const trainResult = evaluate(train);
      const raw = generate(buildReflectionPrompt(skill, trainResult.failures));
      const edit = parseEdit(raw);
      if (!edit) {
        console.log("no usable edit proposed, skipping epoch");
        history.push({ epoch, score: best, kept: false, edit: null });
        continue;
      }
      console.log(`proposed: ${JSON.stringify(edit)}`);
      const candidate = applyEdit(skill, edit);
      if (candidate === skill) {
        console.log("edit did not change the guide, skipping epoch");
        history.push({ epoch, score: best, kept: false, edit });
        continue;
      }
      console.log("validating the edit:");
      const scored = evaluate(validation);
      // Validation gate: keep only strict improvements.
      const kept = scored.score > best + 0.005;
      console.log(
        `validation ${scored.score.toFixed(3)} vs best ${best.toFixed(3)}: ${kept ? "kept" : "rejected"}`,
      );
      if (kept) {
        skill = candidate;
        best = scored.score;
      }
      history.push({ epoch, score: scored.score, kept, edit });
    }
  } catch (error) {
    // Never lose the best guide so far: report once and keep the progress.
    const message =
      error instanceof Error
        ? (error.message.split("\n")[0] ?? error.message)
        : String(error);
    notifyOnce(`optimization stopped early (${message})`);
  }
}

writeFileSync(values.out, skill);
writeFileSync(
  `${values.out}.history.json`,
  `${JSON.stringify(history, null, 2)}\n`,
);
console.log(
  `\nbest validation ${best.toFixed(3)}; guide written to ${values.out}`,
);
