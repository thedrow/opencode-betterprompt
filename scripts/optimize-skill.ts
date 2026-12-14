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
import {
  defaultFeedbackPath,
  feedbackCasesFromFile,
  mergeOptimizerCases,
} from "../src/feedback.ts";
import { optimizeSkill, type OptimizeCase } from "../src/optimize.ts";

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
const skill = existsSync(skillPath) ? readFileSync(skillPath, "utf8") : "";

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

console.log(
  `model ${providerID}/${modelID}#${values.variant}; ${cases.length} cases`,
);
console.log("optimizing the guide:");
const result = await optimizeSkill({
  cases,
  skill,
  generate,
  count,
  epochs: values["dry-run"] ? 0 : epochs,
  validationEvery,
  onScore: (id, score) => console.log(`  ${id}: ${score.toFixed(2)}`),
});

writeFileSync(values.out, result.skill);
writeFileSync(
  `${values.out}.history.json`,
  `${JSON.stringify(result.history, null, 2)}\n`,
);
console.log(
  `\nbest validation ${result.best.toFixed(3)}; guide written to ${values.out}`,
);
