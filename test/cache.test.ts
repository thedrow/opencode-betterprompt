import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {
  LruCache,
  cacheKey,
  cacheSettingsKey,
  normalizePrompt,
  type CacheModel,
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

test("keys context compaction only when it is on", () => {
  const base = {
    mode: "prompt",
    count: 2,
    terse: false,
    effort: "low",
  } as const;
  const off = cacheSettingsKey(base);
  // Off (absent or undefined) keeps the exact pre-compaction key.
  assert.equal(
    off,
    cacheSettingsKey({ ...base, contextCompaction: undefined }),
  );

  const enabled = cacheSettingsKey({
    ...base,
    contextCompaction: { enabled: true, threshold: 6_000 },
  });
  assert.notEqual(off, enabled);
  // The threshold decides what context is selected, so it is part of the key.
  assert.notEqual(
    enabled,
    cacheSettingsKey({
      ...base,
      contextCompaction: { enabled: true, threshold: 8_000 },
    }),
  );
});

test("keys the conversation context", () => {
  const base = {
    mode: "paragraph",
    count: 2,
    terse: false,
    effort: "low",
  } as const;
  const none = cacheSettingsKey(base);
  const user = cacheSettingsKey({ ...base, context: "user: Fix the parser" });
  const assistant = cacheSettingsKey({
    ...base,
    context: "assistant: Fixed the lexer.",
  });
  assert.notEqual(none, user, "context changes the answer");
  assert.notEqual(user, assistant, "the role and text are both keyed");
  assert.equal(
    user,
    cacheSettingsKey({ ...base, context: "user: Fix the parser" }),
    "the same context keys the same",
  );
});

test("keys the effective model chain and paid order", () => {
  const smart: CacheModel = { providerID: "subq", modelID: "smart" };
  const quick: CacheModel = { providerID: "subq", modelID: "quick" };
  const local: CacheModel = { providerID: "ollama", modelID: "tiny" };
  const key = (chain: CacheModel[], paid: boolean) =>
    cacheSettingsKey({
      mode: "prompt",
      count: 2,
      terse: false,
      effort: "high",
      chain,
      paid,
    });

  const paidFirst = key([smart, quick, local], true);
  // Same chain and flag, even as fresh objects: the same key.
  assert.equal(
    paidFirst,
    key([{ ...smart }, { ...quick }, { ...local }], true),
  );
  // A different order is a different answer.
  assert.notEqual(paidFirst, key([local, smart, quick], true));
  // Membership changes too.
  assert.notEqual(paidFirst, key([smart, quick], true));
  assert.notEqual(
    paidFirst,
    key(
      [smart, quick, local, { providerID: "subq", modelID: "fallback" }],
      true,
    ),
  );
  // The paid-first flag alone changes the key.
  assert.notEqual(paidFirst, key([smart, quick, local], false));
  // A variant is a different model.
  assert.notEqual(
    paidFirst,
    key([{ ...smart, variant: "max" }, quick, local], true),
  );
});

const anyModel: fc.Arbitrary<CacheModel> = fc.record({
  providerID: fc.constantFrom("subq", "ollama", "openai"),
  modelID: fc.constantFrom("smart", "quick", "tiny", "savant"),
  variant: fc.option(fc.constantFrom("max", "min"), { nil: undefined }),
});

const modelKey = (model: CacheModel) =>
  `${model.providerID}/${model.modelID}#${model.variant ?? ""}`;

const anyChain = fc.uniqueArray(anyModel, {
  maxLength: 6,
  selector: modelKey,
});

const chainKey = (chain: CacheModel[], paid: boolean) =>
  cacheSettingsKey({
    mode: "prompt",
    count: 2,
    terse: false,
    effort: "high",
    chain,
    paid,
  });

test("property: the same chain and paid flag always key the same", () => {
  fc.assert(
    fc.property(anyChain, fc.boolean(), (chain, paid) => {
      assert.equal(
        chainKey(chain, paid),
        chainKey(
          chain.map((model) => ({ ...model })),
          paid,
        ),
      );
    }),
  );
});

test("property: reordering the chain changes the key", () => {
  fc.assert(
    fc.property(anyChain, fc.boolean(), (chain, paid) => {
      fc.pre(chain.length >= 2);
      assert.notEqual(
        chainKey(chain, paid),
        chainKey([...chain].reverse(), paid),
      );
    }),
  );
});

test("property: flipping the paid flag changes the key", () => {
  fc.assert(
    fc.property(anyChain, fc.boolean(), (chain, paid) => {
      assert.notEqual(chainKey(chain, paid), chainKey(chain, !paid));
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
