import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LruCache,
  cacheKey,
  cacheSettingsKey,
  normalizePrompt,
} from "../src/cache.ts";

test("normalizes line endings only", () => {
  assert.equal(normalizePrompt("a\r\nb\rc"), "a\nb\nc");
  // Whitespace is part of the prompt: trimming could answer another one.
  assert.equal(normalizePrompt("  keep  spaces  "), "  keep  spaces  ");
  assert.equal(normalizePrompt(""), "");
});

test("keys differ when the prompt or any generation setting differs", () => {
  const settings = cacheSettingsKey({
    mode: "word",
    count: 2,
    terse: false,
    effort: "low",
  });
  assert.equal(cacheKey("hello", settings), cacheKey("hello", settings));
  assert.equal(
    cacheKey("hello\r\n", settings),
    cacheKey("hello\n", settings),
    "line endings normalize",
  );
  assert.notEqual(cacheKey("hello", settings), cacheKey("hello!", settings));
  assert.notEqual(cacheKey("hello", settings), cacheKey("Hello", settings));

  const more = cacheSettingsKey({
    mode: "word",
    count: 3,
    terse: false,
    effort: "low",
  });
  assert.notEqual(settings, more, "count is part of the key");

  assert.notEqual(
    settings,
    cacheSettingsKey({ mode: "word", count: 2, terse: true, effort: "low" }),
  );
  assert.notEqual(
    settings,
    cacheSettingsKey({ mode: "word", count: 2, terse: false, effort: "high" }),
  );
  assert.notEqual(
    settings,
    cacheSettingsKey({
      mode: "word",
      count: 2,
      terse: false,
      effort: "low",
      hint: "earlier suggestion",
    }),
  );
  assert.notEqual(
    settings,
    cacheSettingsKey({
      mode: "word",
      count: 2,
      terse: false,
      effort: "low",
      model: { providerID: "subq", modelID: "savant" },
    }),
  );
});

test("LRU evicts the least recently used entry", () => {
  const lru = new LruCache<string, number>(2);
  lru.set("a", 1);
  lru.set("b", 2);
  assert.equal(lru.get("a"), 1, "reading a makes it the most recent");
  lru.set("c", 3);
  assert.equal(lru.get("b"), undefined, "b was the oldest and is evicted");
  assert.equal(lru.get("a"), 1);
  assert.equal(lru.get("c"), 3);
  assert.equal(lru.size, 2);
  assert.equal(lru.limit, 2);
});

test("LRU stays bounded during rapid inserts", () => {
  const lru = new LruCache<number, number>(50);
  for (let index = 0; index < 1000; index++) lru.set(index, index);
  assert.equal(lru.size, 50);
  assert.equal(lru.peek(949), undefined);
  assert.equal(lru.peek(950), 950);
  lru.clear();
  assert.equal(lru.size, 0);
});
