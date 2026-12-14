import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyEdit,
  buildReflectionPrompt,
  diffLines,
  limitCases,
  optimizeSkill,
  parseEdit,
  personalizedSkillPath,
  scoreSuggestion,
  scoreSuggestions,
  splitCases,
  type OptimizeCase,
} from "../src/optimize.ts";

test("parseEdit accepts valid edits and tolerates surrounding prose", () => {
  assert.deepEqual(parseEdit('{"op":"add","text":"Be brief."}'), {
    op: "add",
    text: "Be brief.",
  });
  assert.deepEqual(
    parseEdit(
      'Sure!\n```json\n{"op":"replace","target":"vague","text":"precise"}\n```',
    ),
    { op: "replace", target: "vague", text: "precise" },
  );
  assert.deepEqual(parseEdit('{"op":"remove","target":"old rule"}'), {
    op: "remove",
    target: "old rule",
  });
});

test("parseEdit rejects malformed or incomplete edits", () => {
  assert.equal(parseEdit("no json here"), undefined);
  assert.equal(parseEdit('{"op":"add"}'), undefined);
  assert.equal(parseEdit('{"op":"replace","target":"x"}'), undefined);
  assert.equal(parseEdit('{"op":"remove"}'), undefined);
  assert.equal(parseEdit('{"op":"unknown","text":"x"}'), undefined);
});

test("applyEdit adds, replaces and removes rules", () => {
  const skill = "- one\n- two\n- three";
  assert.equal(
    applyEdit(skill, { op: "add", text: "four" }),
    `${skill}\n- four`,
  );
  assert.equal(
    applyEdit(skill, { op: "replace", target: "two", text: "TWO" }),
    "- one\n- TWO\n- three",
  );
  assert.equal(
    applyEdit(skill, { op: "remove", target: "two" }),
    "- one\n- three",
  );
  assert.equal(
    applyEdit(skill, { op: "replace", target: "missing", text: "x" }),
    skill,
  );
});

test("scoreSuggestion checks includes, excludes and word bounds", () => {
  assert.equal(scoreSuggestion("The message was received.", {}).score, 1);
  assert.equal(scoreSuggestion("", {}).score, 0);
  assert.equal(
    scoreSuggestion("ok", { mustInclude: ["path/to/file.ts"] }).score,
    0,
  );
  assert.equal(
    scoreSuggestion("```js\nx\n```", { mustNotInclude: ["```"] }).score,
    0,
  );
  assert.equal(scoreSuggestion("one two", { minWords: 3 }).score, 0);
  assert.equal(scoreSuggestion("one two three", { minWords: 3 }).score, 1);
  assert.equal(scoreSuggestion("one two three", { maxWords: 2 }).score, 0);
  // Half the checks pass: missing include, allowed length.
  const partial = scoreSuggestion("hello", {
    mustInclude: ["missing"],
    minWords: 1,
  });
  assert.equal(partial.score, 0.5);
  assert.deepEqual(partial.failures, ['missing "missing"']);
});

test("scoreSuggestions averages and reports empty rounds", () => {
  assert.deepEqual(scoreSuggestions([], {}), {
    score: 0,
    failures: ["no suggestions returned"],
  });
  const scored = scoreSuggestions(["a b", "a"], { minWords: 2 });
  assert.equal(scored.score, 0.5);
  assert.equal(scored.failures.length, 1);
});

test("splitCases is deterministic and keeps both sides non-empty", () => {
  const cases: OptimizeCase[] = Array.from({ length: 6 }, (_, index) => ({
    id: `case-${index}`,
    mode: "paragraph",
    text: "text",
    expect: {},
  }));
  const { train, validation } = splitCases(cases, 3);
  assert.deepEqual(
    validation.map((item) => item.id),
    ["case-2", "case-5"],
  );
  assert.equal(train.length, 4);

  const tiny = splitCases(cases.slice(0, 1), 3);
  assert.equal(tiny.train.length, 1);
  assert.equal(tiny.validation.length, 1);
});

test("buildReflectionPrompt includes the guide and failures", () => {
  const prompt = buildReflectionPrompt("- be brief", ["case-1: too long"]);
  assert.ok(prompt.includes("- be brief"));
  assert.ok(prompt.includes("case-1: too long"));
  assert.ok(prompt.includes('"op":"add"'));
});

test("diffLines keeps unchanged lines and marks edits", () => {
  assert.deepEqual(diffLines("", ""), []);
  assert.deepEqual(diffLines("", "- new"), [{ kind: "added", text: "- new" }]);
  assert.deepEqual(diffLines("- old", ""), [
    { kind: "removed", text: "- old" },
  ]);
  assert.deepEqual(diffLines("- keep\n- old", "- keep\n- new"), [
    { kind: "same", text: "- keep" },
    { kind: "removed", text: "- old" },
    { kind: "added", text: "- new" },
  ]);
  // A trailing newline is a file detail, not a changed line.
  assert.deepEqual(diffLines("- keep\n", "- keep"), [
    { kind: "same", text: "- keep" },
  ]);
});

test("personalizedSkillPath follows XDG_STATE_HOME and HOME", () => {
  assert.equal(
    personalizedSkillPath({ XDG_STATE_HOME: "/state/" }),
    "/state/betterprompt/skill.md",
  );
  assert.equal(
    personalizedSkillPath({ HOME: "/home/me" }),
    "/home/me/.local/state/betterprompt/skill.md",
  );
});

test("limitCases keeps the newest cases", () => {
  const cases: OptimizeCase[] = Array.from({ length: 4 }, (_, index) => ({
    id: `case-${index}`,
    mode: "word",
    text: "text",
    expect: {},
  }));
  assert.deepEqual(
    limitCases(cases, 2).map((item) => item.id),
    ["case-2", "case-3"],
  );
  assert.equal(limitCases(cases, 10).length, 4);
  assert.deepEqual(limitCases(cases, 0), []);
});

test("optimizeSkill keeps only edits that improve validation", async () => {
  const cases: OptimizeCase[] = [
    {
      id: "a",
      mode: "paragraph",
      text: "one",
      expect: { mustInclude: ["hello"] },
    },
    {
      id: "b",
      mode: "paragraph",
      text: "two",
      expect: { mustInclude: ["hello"] },
    },
    {
      id: "c",
      mode: "paragraph",
      text: "three",
      expect: { mustInclude: ["hello"] },
    },
  ];
  const prompts: string[] = [];
  const generate = async (prompt: string): Promise<string> => {
    prompts.push(prompt);
    if (prompt.includes("CURRENT GUIDE"))
      return '{"op":"add","text":"Say hello."}';
    // Only a guide carrying the new rule produces a passing suggestion.
    return prompt.includes("Say hello.")
      ? JSON.stringify(["hello world"])
      : JSON.stringify(["goodbye"]);
  };

  const result = await optimizeSkill({
    cases,
    skill: "",
    generate,
    count: 1,
    epochs: 1,
    validationEvery: 3,
  });

  assert.equal(result.baseline, 0);
  assert.equal(result.best, 1);
  assert.equal(result.skill, "- Say hello.");
  assert.deepEqual(
    result.history.map((record) => record.kept),
    [true, true],
  );
  assert.ok(prompts.some((prompt) => prompt.includes("CURRENT GUIDE")));
});

test("optimizeSkill rejects an edit that does not improve validation", async () => {
  const cases: OptimizeCase[] = [
    { id: "a", mode: "word", text: "one", expect: { mustInclude: ["hello"] } },
    { id: "b", mode: "word", text: "two", expect: { mustInclude: ["hello"] } },
    {
      id: "c",
      mode: "word",
      text: "three",
      expect: { mustInclude: ["hello"] },
    },
  ];
  const result = await optimizeSkill({
    cases,
    skill: "",
    generate: async (prompt) =>
      prompt.includes("CURRENT GUIDE")
        ? '{"op":"add","text":"Noise."}'
        : JSON.stringify(["hello"]),
    count: 1,
    epochs: 1,
    validationEvery: 3,
  });

  assert.equal(result.skill, "");
  assert.equal(result.best, 1);
  assert.equal(result.history.at(-1)?.kept, false);
});

test("optimizeSkill spends no model call without cases", async () => {
  let calls = 0;
  const result = await optimizeSkill({
    cases: [],
    skill: "- old",
    generate: () => {
      calls++;
      return "[]";
    },
  });
  assert.equal(calls, 0);
  assert.equal(result.skill, "- old");
  assert.deepEqual(result.history, []);
});
