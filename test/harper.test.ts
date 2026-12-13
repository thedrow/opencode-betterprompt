import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildHarperRepairPrompt,
  harperPass,
  lintHarper,
  positionOf,
  toFinding,
  type HarperFinding,
  type HarperLint,
} from "../src/harper.ts";

function finding(check: string): HarperFinding {
  return { check, message: `${check} issue`, line: 1, column: 1 };
}

function fakeLint(kind: string, message: string, start: number, end: number) {
  return {
    lint_kind: () => kind,
    message: () => message,
    span: () => ({ start, end }),
  } satisfies HarperLint;
}

test("maps character offsets to 1-based line and column", () => {
  const text = "first line\nsecond line\nthird";
  assert.deepEqual(positionOf(text, 0), { line: 1, column: 1 });
  assert.deepEqual(positionOf(text, 5), { line: 1, column: 6 });
  assert.deepEqual(positionOf(text, 11), { line: 2, column: 1 });
  assert.deepEqual(positionOf(text, 23), { line: 3, column: 1 });
  // Out-of-range offsets are clamped instead of throwing.
  assert.deepEqual(positionOf(text, -5), { line: 1, column: 1 });
  assert.deepEqual(positionOf(text, 999), { line: 3, column: 6 });
});

test("converts a Harper lint into a finding", () => {
  const text = "One line.\nI has a apple.";
  assert.deepEqual(
    toFinding(text, fakeLint("Agreement", "The verb must agree.", 14, 17)),
    {
      check: "Agreement",
      message: "The verb must agree.",
      line: 2,
      column: 5,
    },
  );
});

test("ignores malformed lints instead of throwing", () => {
  const text = "A prompt.";
  assert.equal(
    toFinding(text, {
      lint_kind: () => "Grammar",
      message: () => "",
      span: () => ({ start: 0, end: 1 }),
    }),
    undefined,
  );
  assert.equal(
    toFinding(text, {
      lint_kind: () => "Grammar",
      message: () => "boom",
      span: () => {
        throw new Error("no span");
      },
    }),
    undefined,
  );
});

test("the repair prompt lists the findings and says the answer was wrong", () => {
  const prompt = buildHarperRepairPrompt("Their going.", [
    {
      check: "Grammar",
      message: "Did you mean `they're`?",
      line: 1,
      column: 1,
    },
  ]);
  assert.match(prompt, /previous answer was WRONG/i);
  assert.match(
    prompt,
    /\[Grammar\] Did you mean `they're`\? \(line 1, column 1\)/,
  );
  assert.match(prompt, /<<<\nTheir going\.\n>>>/);
});

test("the repair prompt summarizes findings beyond the listing cap", () => {
  const many = Array.from({ length: 25 }, (_, index) =>
    finding(`Rule${index}`),
  );
  const prompt = buildHarperRepairPrompt("Text.", many);
  assert.match(prompt, /\.\.\.and 5 more/);
});

test("a clean suggestion is left alone and never repaired", async () => {
  let repairs = 0;
  const result = await harperPass(["A clean prompt."], {
    lint: async () => [],
    repair: async () => {
      repairs++;
      return "should not be used";
    },
  });
  assert.deepEqual(result, { suggestions: ["A clean prompt."] });
  assert.equal(repairs, 0);
});

test("a repair with fewer findings replaces the suggestion", async () => {
  const before = [finding("Grammar"), finding("Agreement")];
  const after = [finding("Grammar")];
  const lints = [before, after];
  const result = await harperPass(["Their going."], {
    lint: async () => lints.shift() ?? [],
    repair: async () => "They're going.",
  });
  assert.deepEqual(result, { suggestions: ["They're going."] });
});

test("a repair that does not reduce the findings keeps the original and notifies", async () => {
  const result = await harperPass(["Their going."], {
    lint: async () => [finding("Grammar")],
    repair: async () => "Their going.",
  });
  assert.deepEqual(result.suggestions, ["Their going."]);
  assert.match(result.notice ?? "", /did not fix/);
});

test("a failed or empty repair keeps the original and notifies", async () => {
  const empty = await harperPass(["Their going."], {
    lint: async () => [finding("Grammar")],
    repair: async () => "   ",
  });
  assert.deepEqual(empty.suggestions, ["Their going."]);
  assert.match(empty.notice ?? "", /could not repair/);

  const thrown = await harperPass(["Their going."], {
    lint: async () => [finding("Grammar")],
    repair: async () => {
      throw new Error("model down");
    },
  });
  assert.deepEqual(thrown.suggestions, ["Their going."]);
  assert.match(thrown.notice ?? "", /could not repair/);
});

test("a lint failure never throws and leaves the suggestion untouched", async () => {
  const result = await harperPass(["Their going."], {
    lint: async () => {
      throw new Error("wasm exploded");
    },
    repair: async () => "never used",
  });
  assert.deepEqual(result, { suggestions: ["Their going."] });
});

test("a failed re-lint keeps the original and notifies", async () => {
  let calls = 0;
  const result = await harperPass(["Their going."], {
    lint: async () => {
      calls++;
      if (calls === 1) return [finding("Grammar")];
      throw new Error("wasm exploded");
    },
    repair: async () => "They're going.",
  });
  assert.deepEqual(result.suggestions, ["Their going."]);
  assert.match(result.notice ?? "", /did not fix/);
});

test("each flagged suggestion gets its own bounded repair", async () => {
  let repairs = 0;
  const result = await harperPass(["First one.", "Second one."], {
    lint: async () => [finding("Grammar")],
    repair: async () => {
      repairs++;
      return `Repaired ${repairs}.`;
    },
  });
  // Both repairs keep the same finding count, so both are rejected.
  assert.equal(repairs, 2);
  assert.deepEqual(result.suggestions, ["First one.", "Second one."]);
});

test("blank text is not linted", async () => {
  assert.deepEqual(await lintHarper("   \n"), []);
});
