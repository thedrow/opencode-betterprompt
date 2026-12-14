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
