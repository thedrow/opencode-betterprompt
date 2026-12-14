import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {
  buildCompactionPrompt,
  compactContext,
  parseCompactionSelection,
  type ContextPiece,
} from "../src/compaction.ts";

const MENU: ContextPiece[] = [
  {
    id: "paragraph",
    kind: "paragraph",
    text: "the paragraph around the caret",
  },
  { id: "hint", kind: "hint", text: "an earlier suggestion" },
  { id: "code-1", kind: "code", text: "```ts\nconst answer = 42;\n```" },
];
const IDS = new Set(MENU.map((piece) => piece.id));

/** Arbitrary model replies: prose, JSON, and plausible selection objects. */
const anyRaw = fc.oneof(
  fc.string(),
  fc.json(),
  fc
    .record({ keep: fc.array(fc.string()), context: fc.string() })
    .map((value) => JSON.stringify(value)),
  fc
    .record({
      keep: fc.array(fc.constantFrom(...IDS, "not-offered")),
      context: fc.string(),
    })
    .map((value) => JSON.stringify(value)),
);

test("property: a parsed selection always stays within the size budget", () => {
  fc.assert(
    fc.property(anyRaw, fc.integer({ min: 1, max: 200 }), (raw, budget) => {
      const selection = parseCompactionSelection(raw, MENU, budget);
      if (selection) assert.ok(selection.context.length <= budget);
    }),
  );
});

test("property: selected pieces are always a subset of the offered menu", () => {
  fc.assert(
    fc.property(anyRaw, (raw) => {
      const selection = parseCompactionSelection(raw, MENU, 100);
      if (selection)
        for (const id of selection.keep) assert.ok(IDS.has(id), id);
    }),
  );
});

test("property: invalid JSON always falls back", () => {
  // Braces and brackets are removed, so no JSON object can be recovered.
  const invalid = fc
    .string()
    .map((raw) => `definitely not json ${raw.replace(/[{}[\]]/g, "")}`);
  fc.assert(
    fc.property(invalid, (raw) => {
      assert.equal(parseCompactionSelection(raw, MENU, 100), undefined);
    }),
  );
});

test("property: with compaction off the prompt text is never rewritten", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.string(),
      fc.integer({ min: 0, max: 500 }),
      async (text, threshold) => {
        let calls = 0;
        const result = await compactContext({
          enabled: false,
          text,
          mode: "prompt",
          threshold,
          generate: async () => {
            calls++;
            return '{"keep": [], "context": "changed"}';
          },
        });
        assert.equal(result, undefined);
        assert.equal(calls, 0);
      },
    ),
  );
});

test("property: the selection prompt always names every offered piece", () => {
  fc.assert(
    fc.property(
      fc.string({ minLength: 1 }),
      fc.integer({ min: 1, max: 10_000 }),
      (text, budget) => {
        const prompt = buildCompactionPrompt(
          { mode: "prompt", text },
          MENU,
          budget,
        );
        for (const id of IDS) assert.ok(prompt.includes(`- ${id} `), id);
        assert.ok(prompt.includes(`at most ${budget} characters`));
      },
    ),
  );
});
