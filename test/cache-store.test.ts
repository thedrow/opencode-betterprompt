import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openCacheStore, type CacheStore } from "../src/cache-store.ts";

const SETTINGS = '["word",2,null,false,"low"]';

function batch(prompt: string, settings = SETTINGS) {
  return {
    prompt,
    settings,
    suggestions: [`finished: ${prompt}`],
    model: { providerID: "subq", modelID: "savant" },
  };
}

async function withStore(
  run: (store: CacheStore, file: string) => void,
  options: { limit?: number } = {},
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "betterprompt-cache-"));
  const file = join(dir, "cache.sqlite");
  const store = await openCacheStore({ path: file, limit: options.limit });
  assert.ok(store, "node:sqlite is expected in the test runtime");
  try {
    run(store, file);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
}

test("a stored batch is a hit for the exact prompt and settings", async () => {
  await withStore((store) => {
    store.put(batch("We fixed the login bug"));
    const hit = store.get("We fixed the login bug", SETTINGS);
    assert.ok(hit);
    assert.deepEqual(hit.suggestions, ["finished: We fixed the login bug"]);
    assert.deepEqual(hit.model, { providerID: "subq", modelID: "savant" });
    assert.equal(store.size(), 1);
  });
});

test("a different prompt or settings is a miss", async () => {
  await withStore((store) => {
    store.put(batch("We fixed the login bug"));
    assert.equal(store.get("We fixed the login bug!", SETTINGS), undefined);
    assert.equal(store.get("We fixed the login bug ", SETTINGS), undefined);
    assert.equal(store.get("we fixed the login bug", SETTINGS), undefined);
    assert.equal(
      store.get("We fixed the login bug", `${SETTINGS} `),
      undefined,
    );
  });
});

test("trigram filtering never serves a near match", async () => {
  await withStore((store) => {
    store.put(batch("We fixed the login bug"));
    // Fuzzy filtering may narrow candidates, but only an exact match may answer.
    assert.equal(
      store.get("We fixed the login bug again", SETTINGS, true),
      undefined,
    );
    assert.equal(
      store.get("We fixed the signup bug", SETTINGS, true),
      undefined,
    );
    const hit = store.get("We fixed the login bug", SETTINGS, true);
    assert.ok(hit);
    assert.deepEqual(hit.suggestions, ["finished: We fixed the login bug"]);
  });
});

test("line endings normalize before keying", async () => {
  await withStore((store) => {
    store.put(batch("first line\r\nsecond line"));
    const hit = store.get("first line\nsecond line", SETTINGS);
    assert.ok(hit);
  });
});

test("a row written under an older key is found by the fuzzy filter", async () => {
  await withStore((store, file) => {
    store.put(batch("We fixed the login bug"));
    // Simulate a row from an older build whose key was computed differently:
    // the exact key lookup misses, the prompt filter finds it, and the exact
    // prompt/settings comparison still decides.
    const raw = new DatabaseSync(file);
    raw.prepare("UPDATE entries SET key = 'legacy-key'").run();
    raw.close();
    assert.equal(store.get("We fixed the login bug", SETTINGS), undefined);
    const hit = store.get("We fixed the login bug", SETTINGS, true);
    assert.ok(hit);
    assert.equal(hit.prompt, "We fixed the login bug");
  });
});

test("a ttl ignores rows older than it and keeps fresh ones", async () => {
  await withStore((store, file) => {
    store.put(batch("We fixed the login bug"));
    // Fresh rows answer a generous ttl.
    assert.ok(store.get("We fixed the login bug", SETTINGS, false, 60_000));
    // Backdate the row instead of waiting on the clock.
    const raw = new DatabaseSync(file);
    raw.prepare("UPDATE entries SET used_at = ?").run(Date.now() - 60_000);
    raw.close();
    assert.equal(
      store.get("We fixed the login bug", SETTINGS, false, 1_000),
      undefined,
    );
    // The fuzzy path honors the ttl too.
    assert.equal(
      store.get("We fixed the login bug", SETTINGS, true, 1_000),
      undefined,
    );
    // 0 and unset mean no expiry.
    assert.ok(store.get("We fixed the login bug", SETTINGS, false, 0));
    assert.ok(store.get("We fixed the login bug", SETTINGS));
  });
});

test("evicts the least recently used rows past the cap", async () => {
  await withStore(
    (store) => {
      store.put(batch("first prompt"));
      store.put(batch("second prompt"));
      // Touch the first so the second is the least recently used.
      assert.ok(store.get("first prompt", SETTINGS));
      store.put(batch("third prompt"));
      assert.equal(store.size(), 2);
      assert.ok(store.get("first prompt", SETTINGS));
      assert.equal(store.get("second prompt", SETTINGS), undefined);
      assert.ok(store.get("third prompt", SETTINGS));
    },
    { limit: 2 },
  );
});

test("clear drops every row and the database reopens", async () => {
  const dir = await mkdtemp(join(tmpdir(), "betterprompt-cache-"));
  const file = join(dir, "cache.sqlite");
  try {
    const first = await openCacheStore({ path: file });
    assert.ok(first);
    first.put(batch("We fixed the login bug"));
    first.put(batch("Another prompt", "other-settings"));
    assert.equal(first.size(), 2);
    first.clear();
    assert.equal(first.size(), 0);
    assert.equal(first.get("We fixed the login bug", SETTINGS), undefined);
    first.close();

    const second = await openCacheStore({ path: file });
    assert.ok(second);
    assert.equal(second.size(), 0);
    second.put(batch("We fixed the login bug"));
    assert.ok(second.get("We fixed the login bug", SETTINGS));
    second.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
