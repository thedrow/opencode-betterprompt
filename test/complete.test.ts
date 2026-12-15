import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  buildCompletionPrompt,
  completedWord,
  completionDelta,
  DEFAULT_COMPLETION_SKILL,
  detectTone,
  hintSuggestions,
  lastMessageContext,
  normalizeWordSuggestion,
  parseSuggestions,
  trailingWord,
} from "../src/complete.ts";

test("parses a bare JSON array", () => {
  assert.deepEqual(parseSuggestions('["one", "two", "three"]', 3), [
    "one",
    "two",
    "three",
  ]);
});

test("parses a fenced JSON array", () => {
  assert.deepEqual(parseSuggestions('```json\n["one", "two"]\n```', 3), [
    "one",
    "two",
  ]);
});

test("parses an object with a suggestions array", () => {
  assert.deepEqual(parseSuggestions('{"suggestions": ["one", "two"]}', 3), [
    "one",
    "two",
  ]);
});

test("falls back to one suggestion per line", () => {
  assert.deepEqual(parseSuggestions("1. first\n2. second\n\n- third", 3), [
    "first",
    "second",
    "third",
  ]);
});

test("dedupes, drops the current text and respects the limit", () => {
  assert.deepEqual(parseSuggestions('["a", "a", "b", "c"]', 2, "a"), [
    "b",
    "c",
  ]);
});

test("unwraps whole-string quotes but keeps inner ones", () => {
  assert.deepEqual(parseSuggestions('["\\"quoted\\" inner"]', 1), [
    '"quoted" inner',
  ]);
});

test("builds a prompt with the text, mode and count", () => {
  const prompt = buildCompletionPrompt({
    mode: "paragraph",
    text: "Explain the bug",
    count: 2,
  });
  assert.match(prompt, /Continue the text with one useful paragraph/);
  assert.match(prompt, /exactly 2 suggestions/);
  assert.match(prompt, /Explain the bug/);
});

test("mentions the earlier suggestion when refining", () => {
  const prompt = buildCompletionPrompt({
    mode: "prompt",
    text: "Fix it",
    hint: "Fix the parser",
    count: 2,
  });
  assert.match(prompt, /EARLIER SUGGESTION/);
  assert.match(prompt, /Fix the parser/);
});

test("focuses suggestions on the selected span while keeping the full context", () => {
  const prompt = buildCompletionPrompt({
    mode: "paragraph",
    text: "Fix the parser bug in the lexer, then rerun the tests.",
    selection: "parser bug",
    count: 2,
  });
  assert.match(prompt, /SELECTED SPAN/);
  assert.match(prompt, /parser bug/);
  assert.match(prompt, /replaces exactly that span/);
  // The full text is still there: the selection is not sent alone.
  assert.match(
    prompt,
    /Fix the parser bug in the lexer, then rerun the tests\./,
  );
  // The whole-prompt rule gives way to the span replacement rule.
  assert.doesNotMatch(prompt, /ENTIRE resulting prompt text/);
});

test("computes the new part of a word completion", () => {
  assert.equal(completionDelta("I rec", "I receive"), "eive");
  assert.equal(completionDelta("same", "same"), "");
});

test("shows the whole completed word, not only the missing part", () => {
  // The card label carries the entire word being completed.
  assert.equal(completedWord("I rec", "I receive"), "receive");
  // A single-word suggestion is already the whole word.
  assert.equal(completedWord("I rec", "receive"), "receive");
  // A word that starts after a separator does not absorb the previous word.
  assert.equal(completedWord("Hello ", "Hello world"), "world");
  // A longer answer still names the word being completed.
  assert.equal(completedWord("I rec", "I received the message"), "received");
  // Suggestions that do not extend the typed text stay untouched.
  assert.equal(
    completedWord("I rec", "done: something else"),
    "done: something else",
  );
});

test("keeps word completions to a single word", () => {
  // A paragraph answer is cut back to the completed word.
  assert.equal(
    normalizeWordSuggestion("I rec", "I receive the whole message"),
    "I receive",
  );
  // A tail-only answer is anchored at the text.
  assert.equal(
    normalizeWordSuggestion("I rec", "eive the message"),
    "I receive",
  );
  // The model repeats the partial word instead of completing it.
  assert.equal(normalizeWordSuggestion("I rec", "received"), "I received");
  // Nothing word-like follows: the suggestion is the text itself.
  assert.equal(normalizeWordSuggestion("same", "same"), "same");
  // A completed word at the end of a sentence stays intact.
  assert.equal(normalizeWordSuggestion("Hello ", "Hello world"), "Hello world");
});

test("finds the word being typed at the end of the text", () => {
  assert.equal(trailingWord("I received the mes"), "mes");
  assert.equal(trailingWord("Hello "), "");
  assert.equal(trailingWord("don't"), "don't");
  assert.equal(trailingWord(""), "");
});

test("turns dictionary words into hints anchored at the typed text", () => {
  assert.deepEqual(hintSuggestions("I rec", ["receive", "record"]), [
    "I receive",
    "I record",
  ]);
  // The hint is the whole prompt, not only the completed word.
  assert.deepEqual(hintSuggestions("Fix the par", ["parser"]), [
    "Fix the parser",
  ]);
});

test("drops dictionary suggestions that do not extend the typed word", () => {
  // aspell also offers edit-distance neighbours; rewriting the word under
  // the caret is not a completion.
  assert.deepEqual(hintSuggestions("I rec", ["race", "receive"]), [
    "I receive",
  ]);
});

test("matches the typed word's case in hints", () => {
  assert.deepEqual(hintSuggestions("I Rec", ["receive"]), ["I Receive"]);
  assert.deepEqual(hintSuggestions("I REC", ["receive"]), ["I RECEIVE"]);
});

test("dedupes, caps and skips empty hints", () => {
  assert.deepEqual(
    hintSuggestions("I rec", [
      "receive",
      "receive",
      "record",
      "recover",
      "recall",
    ]),
    ["I receive", "I record", "I recover"],
  );
  // No word to complete, or nothing new to add.
  assert.deepEqual(hintSuggestions("Hello ", ["world"]), []);
  assert.deepEqual(hintSuggestions("", ["word"]), []);
  assert.deepEqual(hintSuggestions("I rec", ["rec"]), []);
  assert.deepEqual(hintSuggestions("I rec", []), []);
});

test("ships the tuned skill as the default", () => {
  const file = readFileSync(
    new URL("../evals/skill.md", import.meta.url),
    "utf8",
  );
  assert.equal(DEFAULT_COMPLETION_SKILL, file.trimEnd());
});

test("includes the default skill in the prompt", () => {
  const prompt = buildCompletionPrompt({
    mode: "word",
    text: "hello wor",
    count: 1,
    skill: DEFAULT_COMPLETION_SKILL,
  });
  assert.match(prompt, /STYLE GUIDE/);
  assert.match(prompt, /Never explain the suggestion/);
});

test("detects the author's tone", () => {
  assert.equal(detectTone(""), "neutral");
  assert.equal(detectTone("fix this bug"), "terse");
  assert.equal(detectTone("Hey, can you fix this?"), "casual");
  assert.equal(detectTone("Therefore we shall proceed."), "formal");
  assert.equal(detectTone("The parser reads the config file."), "neutral");
});

test("matches the author's tone and terse mode in the prompt", () => {
  const casual = buildCompletionPrompt({
    mode: "paragraph",
    text: "hey can you add a test?",
  });
  assert.match(casual, /casual tone/);
  const terse = buildCompletionPrompt({
    mode: "prompt",
    text: "refactor auth",
    terse: true,
  });
  assert.match(terse, /Terse mode is on/);
});

test("clamps the requested count to 1..6 and defaults to 2", () => {
  const requested = (count?: number) =>
    /exactly (\d+) suggestion/.exec(
      buildCompletionPrompt({ mode: "word", text: "x", count }),
    )?.[1];
  assert.equal(requested(0), "1");
  assert.equal(requested(-5), "1");
  assert.equal(requested(1), "1");
  assert.equal(requested(2), "2");
  assert.equal(requested(6), "6");
  assert.equal(requested(99), "6");
  assert.equal(requested(2.9), "2");
  assert.equal(requested(Number.NaN), "2");
  assert.equal(requested(Number.POSITIVE_INFINITY), "2");
  assert.equal(requested(undefined), "2");
});

test("truncates the current text at the 12k boundary", () => {
  const exact = "a".repeat(12_000);
  assert.ok(
    buildCompletionPrompt({ mode: "word", text: exact }).includes(exact),
  );
  const over = "b".repeat(12_001);
  const prompt = buildCompletionPrompt({ mode: "word", text: over });
  assert.ok(prompt.includes("b".repeat(12_000)));
  assert.ok(!prompt.includes("b".repeat(12_001)));
});

test("never splits a surrogate pair when truncating", () => {
  // One ASCII character shifts the emoji so the 12k cut falls inside one.
  const text = `a${"🌍".repeat(6_000)}`;
  const prompt = buildCompletionPrompt({ mode: "word", text });
  assert.doesNotMatch(prompt, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
  assert.doesNotMatch(prompt, /(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u);
});

test("keeps a hint under 12k and drops a longer or redundant one", () => {
  const text = "Fix it";
  const longHint = "h".repeat(12_001);
  assert.ok(
    !buildCompletionPrompt({ mode: "prompt", text, hint: longHint }).includes(
      longHint,
    ),
  );
  const maxHint = "h".repeat(12_000);
  assert.ok(
    buildCompletionPrompt({ mode: "prompt", text, hint: maxHint }).includes(
      maxHint,
    ),
  );
  assert.ok(
    !buildCompletionPrompt({ mode: "prompt", text, hint: text }).includes(
      "EARLIER SUGGESTION",
    ),
  );
});

test("embeds unicode text unchanged in the prompt", () => {
  const text = "Fix the café ☕ parser in don’t.js";
  assert.ok(buildCompletionPrompt({ mode: "prompt", text }).includes(text));
});

test("includes the last message as conversation context", () => {
  const prompt = buildCompletionPrompt({
    mode: "paragraph",
    text: "Now add a test for it",
    count: 2,
    context: { role: "assistant", text: "I fixed the lexer." },
  });
  assert.match(
    prompt,
    /CONVERSATION CONTEXT \(the last message in this session\)/,
  );
  assert.match(prompt, /assistant: I fixed the lexer\./);
  assert.match(prompt, /Stay consistent with the CONVERSATION CONTEXT/);
});

test("omits the context section without a message", () => {
  assert.doesNotMatch(
    buildCompletionPrompt({ mode: "word", text: "hello wor" }),
    /CONVERSATION CONTEXT/,
  );
  // Whitespace is not a message.
  assert.doesNotMatch(
    buildCompletionPrompt({
      mode: "word",
      text: "hello wor",
      context: { text: "   " },
    }),
    /CONVERSATION CONTEXT/,
  );
  // A context that repeats the text being completed adds nothing.
  assert.doesNotMatch(
    buildCompletionPrompt({
      mode: "word",
      text: "hello wor",
      context: { role: "user", text: " hello wor " },
    }),
    /CONVERSATION CONTEXT/,
  );
});

test("caps conversation context, keeping its start and its end", () => {
  const message = `start ${"m".repeat(5_000)} end`;
  const prompt = buildCompletionPrompt({
    mode: "paragraph",
    text: "go on",
    context: { role: "user", text: message },
  });
  assert.ok(prompt.includes("start"), "the head survives");
  assert.ok(prompt.includes("end"), "the tail survives");
  assert.ok(!prompt.includes("m".repeat(2_000)), "the middle is cut");
  assert.match(prompt, /\[…\]/);
});

test("never splits a surrogate pair when capping context", () => {
  const message = `a${"🌍".repeat(3_000)}`;
  const prompt = buildCompletionPrompt({
    mode: "paragraph",
    text: "go on",
    context: { role: "user", text: message },
  });
  assert.doesNotMatch(prompt, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
  assert.doesNotMatch(prompt, /(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u);
});

test("takes the last written message as context", () => {
  const messages = [
    { type: "user", text: "Fix the parser" },
    {
      type: "assistant",
      content: [
        { type: "reasoning", text: "thinking" },
        { type: "tool", state: {} },
        { type: "text", text: "Done: the lexer was wrong." },
      ],
    },
    { type: "system", text: "a notice" },
  ];
  assert.deepEqual(lastMessageContext(messages), {
    role: "assistant",
    text: "Done: the lexer was wrong.",
  });
  // The draft being edited is not context: the message before it is.
  assert.deepEqual(lastMessageContext(messages, "Done: the lexer was wrong."), {
    role: "user",
    text: "Fix the parser",
  });
  // No text at all, or no message list, means no context.
  assert.equal(lastMessageContext(messages.slice(2)), undefined);
  assert.equal(lastMessageContext(undefined), undefined);
  assert.equal(lastMessageContext([]), undefined);
});

test("parses a JSON array embedded in prose", () => {
  assert.deepEqual(
    parseSuggestions('Here you go: ["one", "two"] hope it helps', 2),
    ["one", "two"],
  );
});

test("parses a fenced array without a language", () => {
  assert.deepEqual(parseSuggestions('```\n["one", "two"]\n```', 2), [
    "one",
    "two",
  ]);
});

test("skips non-string JSON entries", () => {
  assert.deepEqual(parseSuggestions('[1, null, true, {"a": 1}, "ok"]', 6), [
    "ok",
  ]);
});

test("drops suggestions equal to the current text", () => {
  assert.deepEqual(parseSuggestions('["same", "different"]', 2, "  same  "), [
    "different",
  ]);
  assert.deepEqual(parseSuggestions('["same"]', 2, "same"), []);
});

test("dedupes after trimming and quote unwrapping", () => {
  assert.deepEqual(parseSuggestions('["one", " one ", "\\"one\\""]', 6), [
    "one",
  ]);
});

test("keeps at most six suggestions and at least one", () => {
  const many = JSON.stringify(
    Array.from({ length: 10 }, (_, index) => `s${index}`),
  );
  assert.equal(parseSuggestions(many, 99).length, 6);
  assert.equal(parseSuggestions(many, 0).length, 1);
});

test("returns nothing for an empty reply", () => {
  assert.deepEqual(parseSuggestions("", 2), []);
  assert.deepEqual(parseSuggestions("   \n\t ", 2), []);
  assert.deepEqual(parseSuggestions("```\n```", 2), []);
});

test("parses a plain string reply as one suggestion", () => {
  assert.deepEqual(parseSuggestions('"just text"', 2), ["just text"]);
});

test("unwraps a quote pair only when it covers the whole suggestion", () => {
  assert.deepEqual(parseSuggestions(`["'single'"]`, 1), ["single"]);
  assert.deepEqual(parseSuggestions(`["\\"a\\"b\\""]`, 1), ['"a"b"']);
});

test("strips list markers from plain lines", () => {
  assert.deepEqual(
    parseSuggestions("- first\n* second\n• third\n4) fourth\n5. fifth", 6),
    ["first", "second", "third", "fourth", "fifth"],
  );
});

test("anchors a word suggestion at the typed text", () => {
  // Only the tail of the word was returned.
  assert.equal(normalizeWordSuggestion("I rec", "eive"), "I receive");
  // The model repeated the whole partial word.
  assert.equal(normalizeWordSuggestion("I rec", "received"), "I received");
  // A leading space before the tail still anchors.
  assert.equal(normalizeWordSuggestion("I rec", " eive the rest"), "I receive");
});

test("keeps only the first word after the anchor", () => {
  assert.equal(
    normalizeWordSuggestion("Hello wor", "Hello world, and more"),
    "Hello world",
  );
});

test("returns the text when a suggestion adds no word", () => {
  assert.equal(normalizeWordSuggestion("I rec", "I rec."), "I rec");
  assert.equal(normalizeWordSuggestion("I rec", "I rec "), "I rec");
  assert.equal(normalizeWordSuggestion("same", "same"), "same");
});

test("keeps unicode words and combining marks when normalizing", () => {
  assert.equal(
    normalizeWordSuggestion("café au la", "café au lait"),
    "café au lait",
  );
  const decomposed = "cafe\u0301";
  assert.equal(
    normalizeWordSuggestion("cafe", `${decomposed}s`),
    `${decomposed}s`,
  );
});

test("starts a new word after a separator", () => {
  assert.equal(normalizeWordSuggestion("Hello ", "Hello world"), "Hello world");
  assert.equal(normalizeWordSuggestion("", "hello"), "hello");
  assert.equal(normalizeWordSuggestion("...", "...done"), "...done");
});

test("keeps hyphens and apostrophes inside the completed word", () => {
  assert.equal(normalizeWordSuggestion("well-kn", "well-known"), "well-known");
  assert.equal(normalizeWordSuggestion("don'", "don't"), "don't");
});

test("extracts the trailing word across unicode and punctuation", () => {
  assert.equal(trailingWord("héllo"), "héllo");
  assert.equal(trailingWord("cafe\u0301"), "cafe\u0301");
  assert.equal(trailingWord("don’t"), "don’t");
  assert.equal(trailingWord("well-known"), "well-known");
  assert.equal(trailingWord("hello."), "");
  assert.equal(trailingWord("hello, "), "");
  assert.equal(trailingWord("abc123"), "");
  assert.equal(trailingWord("hello 🎉"), "");
  assert.equal(trailingWord("  hello  "), "");
});

test("shows the whole unicode word being completed", () => {
  assert.equal(completedWord("café au la", "café au lait"), "lait");
  assert.equal(completedWord("cafe", "cafe\u0301"), "cafe\u0301");
});
