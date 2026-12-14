import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCompactionPrompt,
  buildContextMenu,
  compactContext,
  compactionThreshold,
  DEFAULT_CONTEXT_COMPACTION_BUDGET,
  DEFAULT_CONTEXT_COMPACTION_THRESHOLD,
  parseCompactionSelection,
  selectionWindow,
  type ContextPiece,
} from "../src/compaction.ts";

const MENU: ContextPiece[] = [
  {
    id: "paragraph",
    kind: "paragraph",
    text: "the paragraph around the caret",
  },
  { id: "hint", kind: "hint", text: "an earlier suggestion" },
  { id: "code-1", kind: "code", text: "```ts\nconst x = 1;\n```" },
];

test("resolves the compaction threshold with a safe default", () => {
  assert.equal(compactionThreshold(undefined), 6_000);
  assert.equal(compactionThreshold(0), 6_000);
  assert.equal(compactionThreshold(-5), 6_000);
  assert.equal(compactionThreshold(Number.NaN), 6_000);
  assert.equal(compactionThreshold("nope"), 6_000);
  assert.equal(compactionThreshold("2500"), 2_500);
  assert.equal(compactionThreshold(12.9), 12);
  assert.equal(compactionThreshold(2_000_000), 1_000_000);
});

test("offers the paragraph, hint, code and prose as context pieces", () => {
  const text = [
    "Opening prose about the bug.",
    "",
    "```ts",
    "const answer = 42;",
    "```",
    "",
    "Now fix `answer` in the last paragraph.",
  ].join("\n");
  const menu = buildContextMenu({ mode: "prompt", text, hint: "try again" });
  const ids = menu.map((piece) => piece.id);

  assert.deepEqual(ids, [
    "paragraph",
    "hint",
    "code-1",
    "code-2",
    "prose-head",
    "prose-tail",
  ]);
  assert.equal(
    menu[0].text,
    "Now fix `answer` in the last paragraph.",
    "the paragraph is the one the caret sits in",
  );
  assert.match(menu[2].text, /const answer = 42;/);
  assert.equal(new Set(ids).size, ids.length, "ids are unique");
});

test("keeps every offered piece bounded", () => {
  const text = "word ".repeat(10_000);
  const menu = buildContextMenu({
    mode: "paragraph",
    text,
    hint: "h".repeat(9_000),
  });
  assert.ok(menu.length > 0);
  for (const piece of menu) {
    assert.ok(piece.text.length <= 2_000, `${piece.id}: ${piece.text.length}`);
  }
});

test("windows long text around the caret", () => {
  const text = `${"a".repeat(20_000)}THE TAIL`;
  const window = selectionWindow(text);
  assert.ok(window.includes("…"));
  assert.ok(window.endsWith("THE TAIL"));
  assert.ok(window.length <= 12_000);
  // Short text is shown whole.
  assert.equal(selectionWindow("short"), "short");
});

test("builds a selection prompt with the text, menu and hard budget", () => {
  const prompt = buildCompactionPrompt(
    { mode: "prompt", text: "x".repeat(100), count: 3 },
    MENU,
    1_234,
  );
  assert.match(prompt, /MODE: prompt/);
  assert.match(prompt, /SUGGESTIONS THE COMPLETION WILL RETURN: 3/);
  assert.match(prompt, /at most 1234 characters/);
  for (const piece of MENU) assert.ok(prompt.includes(`- ${piece.id} `));
  assert.ok(prompt.includes("x".repeat(100)));
});

test("parses a bare, fenced or embedded selection", () => {
  const raw = '{"keep": ["paragraph"], "context": "compacted text"}';
  assert.deepEqual(parseCompactionSelection(raw, MENU, 100), {
    keep: ["paragraph"],
    context: "compacted text",
  });
  assert.deepEqual(
    parseCompactionSelection(`\`\`\`json\n${raw}\n\`\`\``, MENU, 100),
    { keep: ["paragraph"], context: "compacted text" },
  );
  assert.deepEqual(
    parseCompactionSelection(`Here you go: ${raw} hope it helps`, MENU, 100),
    { keep: ["paragraph"], context: "compacted text" },
  );
});

test("drops ids outside the menu and duplicates", () => {
  const selection = parseCompactionSelection(
    '{"keep": ["hint", "paragraph", "hint", "made-up"], "context": "kept"}',
    MENU,
    100,
  );
  assert.deepEqual(selection?.keep, ["hint", "paragraph"]);
});

test("cuts the context to the budget from the caret side", () => {
  const selection = parseCompactionSelection(
    '{"keep": [], "context": "0123456789ABC"}',
    MENU,
    10,
  );
  assert.equal(selection?.context, "3456789ABC");
});

test("never splits a surrogate pair when cutting to the budget", () => {
  const context = "🌍".repeat(10);
  const selection = parseCompactionSelection(
    JSON.stringify({ keep: [], context }),
    MENU,
    5,
  );
  assert.ok(selection);
  assert.ok(selection.context.length <= 5);
  assert.doesNotMatch(selection.context, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
  assert.doesNotMatch(
    selection.context,
    /(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u,
  );
});

test("rebuilds a missing context from the kept pieces", () => {
  const selection = parseCompactionSelection(
    '{"keep": ["hint", "paragraph"]}',
    MENU,
    100,
  );
  assert.deepEqual(selection?.keep, ["hint", "paragraph"]);
  assert.equal(
    selection?.context,
    `${MENU[0].text}\n\n${MENU[1].text}`,
    "kept pieces follow the menu order",
  );
});

test("falls back on invalid or unusable selections", () => {
  for (const raw of [
    "",
    "not json",
    "{}",
    "[]",
    '{"keep": [], "context": "   "}',
    '{"keep": ["made-up"], "context": ""}',
    '{"keep": "paragraph", "context": 5}',
    '{"context": "unterminated',
  ]) {
    assert.equal(
      parseCompactionSelection(raw, MENU, 100),
      undefined,
      JSON.stringify(raw),
    );
  }
});

test("does nothing when compaction is off or the text is short", async () => {
  let calls = 0;
  const generate = async () => {
    calls++;
    return '{"keep": [], "context": "compacted"}';
  };
  assert.equal(
    await compactContext({
      enabled: false,
      text: "x".repeat(1_000),
      mode: "prompt",
      threshold: 10,
      generate,
    }),
    undefined,
  );
  assert.equal(
    await compactContext({
      enabled: true,
      text: "short",
      mode: "prompt",
      threshold: 100,
      generate,
    }),
    undefined,
  );
  assert.equal(calls, 0);
});

test("returns the model's compacted context", async () => {
  let calls = 0;
  const prompts: string[] = [];
  const result = await compactContext({
    enabled: true,
    text: "x".repeat(100),
    mode: "prompt",
    count: 2,
    threshold: 10,
    generate: async (prompt) => {
      calls++;
      prompts.push(prompt);
      return '{"keep": ["paragraph"], "context": "compacted"}';
    },
  });
  assert.equal(result, "compacted");
  assert.equal(calls, 1);
  assert.match(prompts[0], /CONTEXT PIECES/);
});

test("retries once when the selection is invalid", async () => {
  let calls = 0;
  const result = await compactContext({
    enabled: true,
    text: "x".repeat(100),
    mode: "prompt",
    threshold: 10,
    generate: async () => {
      calls++;
      return calls === 1 ? "not json" : '{"keep": [], "context": "second"}';
    },
  });
  assert.equal(result, "second");
  assert.equal(calls, 2);
});

test("gives up after one retry", async () => {
  let calls = 0;
  const result = await compactContext({
    enabled: true,
    text: "x".repeat(100),
    mode: "prompt",
    threshold: 10,
    generate: async () => {
      calls++;
      return "not json";
    },
  });
  assert.equal(result, undefined);
  assert.equal(calls, 2);
});

test("falls back immediately when the selection call fails", async () => {
  let calls = 0;
  const result = await compactContext({
    enabled: true,
    text: "x".repeat(100),
    mode: "prompt",
    threshold: 10,
    generate: async () => {
      calls++;
      throw new Error("no model");
    },
  });
  assert.equal(result, undefined);
  // The chain was already walked once; a retry would only double the wait.
  assert.equal(calls, 1);
});

test("falls back when the selection call times out", async () => {
  const result = await compactContext({
    enabled: true,
    text: "x".repeat(100),
    mode: "prompt",
    threshold: 10,
    timeoutMs: 5,
    generate: () => new Promise<string>(() => {}),
  });
  assert.equal(result, undefined);
});

test("the default budget is below the default threshold", () => {
  assert.ok(
    DEFAULT_CONTEXT_COMPACTION_BUDGET < DEFAULT_CONTEXT_COMPACTION_THRESHOLD,
  );
});
