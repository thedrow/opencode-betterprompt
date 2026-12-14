import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import fc from "fast-check";
import {
  addRejectedWord,
  capRejectedWords,
  defaultRejectedPath,
  parseRejectedWords,
  readRejectedWords,
  REJECTED_WORDS_LIMIT,
} from "../src/rejected.ts";

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "betterprompt-rejected-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A word the file format can hold: no whitespace or comment marker. */
const wordArb = fc.stringMatching(/^[A-Za-z][A-Za-z'’-]{0,10}$/);

test("parseRejectedWords normalizes, dedupes and skips blanks and comments", () => {
  assert.deepEqual(
    parseRejectedWords("The\r\n# a comment\n\nrecieve\nTEH\n Don’t \n"),
    ["the", "receive", "don't"],
  );
  // The last occurrence does not move a word: the first position is kept.
  assert.deepEqual(parseRejectedWords("b\na\nb\n"), ["b", "a"]);
});

test("parseRejectedWords is total and returns normalized unique words", () => {
  fc.assert(
    fc.property(fc.string(), (raw) => {
      const words = parseRejectedWords(raw);
      for (const word of words) {
        assert.equal(word, word.toLowerCase());
        assert.ok(word.length > 0);
      }
      assert.equal(new Set(words).size, words.length);
      // Parsing its own serialization is a fixed point.
      assert.deepEqual(parseRejectedWords(words.join("\n")), words);
    }),
    { numRuns: 100 },
  );
});

test("capRejectedWords keeps the newest words within the limit", () => {
  fc.assert(
    fc.property(
      fc.array(fc.string(), { maxLength: 20 }),
      fc.nat({ max: 10 }),
      (words, limit) => {
        const capped = capRejectedWords(words, limit);
        assert.equal(capped.length, Math.min(words.length, limit));
        assert.deepEqual(
          capped,
          words.slice(Math.max(0, words.length - limit)),
        );
        // Capping an already capped list changes nothing.
        assert.deepEqual(capRejectedWords(capped, limit), capped);
      },
    ),
    { numRuns: 100 },
  );
  assert.deepEqual(capRejectedWords(["a", "b"], 0), []);
});

test("addRejectedWord appends lowercased words and is idempotent", (t) => {
  const file = join(tempDir(t), "nested", "rejected.txt");
  assert.equal(addRejectedWord(file, "The"), true);
  assert.equal(addRejectedWord(file, "receive"), true);
  const once = readFileSync(file, "utf8");
  assert.equal(once, "the\nrecieve\n");

  assert.equal(addRejectedWord(file, "THE"), true);
  assert.equal(readFileSync(file, "utf8"), once);
  assert.deepEqual(readRejectedWords(file), ["the", "receive"]);

  // Duplicates a user wrote by hand are normalized away on the next add.
  writeFileSync(file, "the\nteh\nrecieve\n");
  addRejectedWord(file, "weird");
  assert.deepEqual(readRejectedWords(file), ["the", "receive", "weird"]);
});

test("addRejectedWord honors the cap and never throws", (t) => {
  const file = join(tempDir(t), "rejected.txt");
  for (const word of ["one", "two", "three"]) {
    assert.equal(addRejectedWord(file, word, { limit: 2 }), true);
  }
  assert.deepEqual(readRejectedWords(file), ["two", "three"]);

  // A path that cannot be a directory is a silent false, not a throw.
  assert.equal(addRejectedWord("/dev/null/x.txt", "the"), false);
  assert.equal(addRejectedWord(file, "   "), false);
  assert.deepEqual(readRejectedWords(join(tempDir(t), "missing.txt")), []);
});

test("readRejectedWords tolerates a missing file and junk lines", (t) => {
  const file = join(tempDir(t), "rejected.txt");
  assert.deepEqual(readRejectedWords(file), []);

  writeFileSync(file, "the\r\nnot a word line\n# comment\n");
  assert.deepEqual(readRejectedWords(file), ["the", "not a word line"]);
  assert.deepEqual(readRejectedWords("/dev/null/x.txt"), []);
});

test("defaultRejectedPath follows XDG_STATE_HOME and falls back to HOME", () => {
  assert.equal(
    defaultRejectedPath({ XDG_STATE_HOME: "/state/" }),
    "/state/betterprompt/rejected.txt",
  );
  assert.equal(
    defaultRejectedPath({ HOME: "/home/omer" }),
    "/home/omer/.local/state/betterprompt/rejected.txt",
  );
  assert.equal(REJECTED_WORDS_LIMIT, 2000);
});
