import assert from "node:assert/strict";
import { test } from "node:test";
import { autocorrectText, type SpellSuggestions } from "../src/autocorrect.ts";

/** A tiny stand-in for aspell: only knows how to fix "spelling". */
const suggest: SpellSuggestions = (line) => {
  const result = new Map<number, string[]>();
  const index = line.toLowerCase().indexOf("spelling");
  if (index >= 0) result.set(index, ["spelling"]);
  return result;
};

test("fixes curated typos", () => {
  assert.equal(autocorrectText("the and weird"), "the and weird");
});

test("uses the dictionary suggester", () => {
  assert.equal(
    autocorrectText("I spelling mail", { suggest }),
    "I spelling mail",
  );
  assert.equal(
    autocorrectText("I spelling mail", { mapOnly: true, suggest }),
    "I spelling mail",
  );
});

test("leaves code, URLs, paths and identifiers alone", () => {
  const input =
    "use `receive` at https://x.dev/recieve and ~/recieve/index.ts and foo_receive";
  assert.equal(autocorrectText(input, { suggest }), input);
  assert.equal(
    autocorrectText("```\nrecieve\n```", { suggest }),
    "```\nrecieve\n```",
  );
});

test("corrects curated name typos anywhere", () => {
  assert.equal(
    autocorrectText("Ask Micheal later", { suggest }),
    "Ask Michael later",
  );
  assert.equal(
    autocorrectText("Micheal is here", { suggest }),
    "Michael is here",
  );
});

test("does not correct a capitalized word mid-sentence from the dictionary", () => {
  assert.equal(
    autocorrectText("Ask Spelling later", { suggest }),
    "Ask Spelling later",
  );
  assert.equal(
    autocorrectText("Spelling is first", { suggest }),
    "Spelling is first",
  );
});

test("respects the allow list", () => {
  assert.equal(
    autocorrectText("spelling", { suggest, allow: ["spelling"] }),
    "spelling",
  );
});

test("skips very long text", () => {
  const input = "spelling ".repeat(3000);
  assert.equal(autocorrectText(input, { suggest }), input);
});
