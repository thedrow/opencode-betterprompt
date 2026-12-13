import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildRepairPrompt,
  parseProselintOutput,
  polishSuggestion,
  type Finding,
} from "../src/proselint.ts";

function finding(check: string): Finding {
  return { check, message: `${check} issue`, line: 1, column: 2 };
}

test("parses the current proselint JSON shape", () => {
  const raw = JSON.stringify({
    result: {
      "file:///tmp/prose.txt": {
        diagnostics: [
          {
            check_path: "misc.greylist",
            message: "Use of 'utilize'.",
            pos: [1, 33],
            span: [33, 40],
          },
          {
            check_path: "weasel_words.very",
            message: "Substitute 'damn'.",
            pos: [2, 5],
          },
        ],
      },
    },
  });
  assert.deepEqual(parseProselintOutput(raw), [
    {
      check: "misc.greylist",
      message: "Use of 'utilize'.",
      line: 1,
      column: 33,
    },
    {
      check: "weasel_words.very",
      message: "Substitute 'damn'.",
      line: 2,
      column: 5,
    },
  ]);
});

test("parses the legacy per-file array shape", () => {
  const raw = JSON.stringify({
    "/tmp/prose.txt": [
      {
        check: "typography.symbols",
        message: "Use a real ellipsis.",
        line: 3,
        column: 7,
      },
    ],
  });
  assert.deepEqual(parseProselintOutput(raw), [
    {
      check: "typography.symbols",
      message: "Use a real ellipsis.",
      line: 3,
      column: 7,
    },
  ]);
});

test("ignores garbage, error entries and messages that are not text", () => {
  assert.deepEqual(parseProselintOutput(""), []);
  assert.deepEqual(parseProselintOutput("not json"), []);
  assert.deepEqual(parseProselintOutput("[]"), []);
  assert.deepEqual(parseProselintOutput("null"), []);
  assert.deepEqual(
    parseProselintOutput(
      JSON.stringify({
        result: {
          "file:///tmp/prose.txt": {
            error: { code: -31998, message: "No such file" },
          },
        },
      }),
    ),
    [],
  );
  assert.deepEqual(
    parseProselintOutput(
      JSON.stringify({ result: { "file:///x": { diagnostics: [{}] } } }),
    ),
    [],
  );
});

test("skips the repair call when there are no findings", async () => {
  let repairs = 0;
  const result = await polishSuggestion(
    "Clean text",
    () => [],
    async () => {
      repairs++;
      return "Repaired text";
    },
  );
  assert.equal(result, "Clean text");
  assert.equal(repairs, 0);
});

test("accepts a repair with strictly fewer findings", async () => {
  const before = [finding("a"), finding("b")];
  const after = [finding("a")];
  const result = await polishSuggestion(
    "Original",
    (text) => (text === "Original" ? before : after),
    async () => "Repaired",
  );
  assert.equal(result, "Repaired");
});

test("keeps the original when the repair has as many findings", async () => {
  const result = await polishSuggestion(
    "Original",
    () => [finding("a")],
    async () => "Repaired",
  );
  assert.equal(result, "Original");
});

test("keeps the original when the repair has more findings", async () => {
  const result = await polishSuggestion(
    "Original",
    (text) =>
      text === "Original" ? [finding("a")] : [finding("a"), finding("b")],
    async () => "Repaired",
  );
  assert.equal(result, "Original");
});

test("keeps the original when the repair fails or is empty", async () => {
  const failed = await polishSuggestion(
    "Original",
    () => [finding("a")],
    async () => {
      throw new Error("model is out of quota");
    },
  );
  assert.equal(failed, "Original");

  const empty = await polishSuggestion(
    "Original",
    () => [finding("a")],
    async () => "   ",
  );
  assert.equal(empty, "Original");
});

test("keeps the original when the lint itself fails", async () => {
  const result = await polishSuggestion(
    "Original",
    () => {
      throw new Error("proselint crashed");
    },
    async () => "Repaired",
  );
  assert.equal(result, "Original");
});

test("builds a bounded repair prompt with the findings and the text", () => {
  const findings = Array.from({ length: 25 }, (_, index) =>
    finding(`check.${index}`),
  );
  const prompt = buildRepairPrompt(
    "Keep the path src/index.ts intact",
    findings,
  );
  assert.match(prompt, /\[check\.0\]/);
  assert.match(prompt, /\[check\.19\]/);
  assert.doesNotMatch(prompt, /\[check\.20\]/);
  assert.match(prompt, /and 5 more/);
  assert.match(prompt, /Keep the path src\/index\.ts intact/);
  assert.match(prompt, /Never edit code blocks/);
});
