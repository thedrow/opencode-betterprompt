/**
 * Property-based tests for the autocorrect engine.
 *
 * The engine is a pure text transformation, so its promises are algebraic:
 * applying it twice changes nothing more (idempotence), protected spans
 * survive byte for byte, allow-listed words are fixed points, and a single
 * injected edit round-trips through the dictionary suggester.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import fc from "fast-check";
import {
  autocorrectText,
  type AutocorrectOptions,
  type SpellSuggestions,
} from "../src/autocorrect.ts";
import { TECHNICAL_WORDS } from "../src/technical-words.ts";

// ---------------------------------------------------------------------------
// Shared vocabulary and suggester stubs
// ---------------------------------------------------------------------------

/** Curated typo pairs exercised here (a subset of the shipped typo map). */
const CURATED_TYPOS: ReadonlyArray<readonly [typo: string, fix: string]> = [
  ["teh", "the"],
  ["recieve", "receive"],
  ["seperate", "separate"],
  ["wierd", "weird"],
  ["alot", "a lot"],
  ["dont", "don't"],
  ["thier", "their"],
  ["occured", "occurred"],
];
const TYPO_WORDS = CURATED_TYPOS.map(([typo]) => typo);

/** Lowercase prose the curated typo map leaves alone. */
const SAFE_WORDS = [
  "hello",
  "world",
  "this",
  "is",
  "some",
  "text",
  "around",
  "it",
  "with",
  "more",
  "words",
];

/** Dictionary stub: flags exactly these misspellings, like aspell would. */
const DICTIONARY: ReadonlyArray<readonly [string, string[]]> = [
  ["speling", ["spelling"]],
  ["helo", ["hello"]],
  ["wrod", ["word"]],
  ["graet", ["great"]],
];
const stubDictionary: SpellSuggestions = (line) => {
  const result = new Map<number, string[]>();
  for (const match of line.matchAll(/[A-Za-z][A-Za-z'’-]*/g)) {
    const entry = DICTIONARY.find(
      ([misspelling]) => misspelling === match[0].toLowerCase(),
    );
    if (entry) result.set(match.index ?? 0, entry[1]);
  }
  return result;
};

/** Hostile dictionary: offers a plural for every word it sees. */
const pluralizeEverything: SpellSuggestions = (line) => {
  const result = new Map<number, string[]>();
  for (const match of line.matchAll(/[A-Za-z][A-Za-z'’-]*/g))
    result.set(match.index ?? 0, [`${match[0].toLowerCase()}s`]);
  return result;
};

/** Words from the shipped allow list, loaded the same way the plugin does. */
function shippedAllow(): string[] {
  return readFileSync(new URL("../src/allow.txt", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter(Boolean);
}
const SHIPPED_ALLOW = shippedAllow();

/**
 * Words the engine must leave alone. "dont" is deliberately excluded: cSpell
 * knows it, but the curated typo map intentionally wins and writes "don't".
 */
const KNOWN_WORDS = [
  ...new Set([
    ...TECHNICAL_WORDS,
    ...SHIPPED_ALLOW.map((word) => word.toLowerCase()),
  ]),
].filter((word) => /^[a-z]+$/.test(word) && word !== "dont");
const KNOWN_WORD_SET = new Set(KNOWN_WORDS);

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

const safeWordArb = fc.constantFrom(...SAFE_WORDS);
const typoWordArb = fc.constantFrom(...TYPO_WORDS);
const knownWordArb = fc
  .nat({ max: KNOWN_WORDS.length - 1 })
  .map((index) => KNOWN_WORDS[index]);

/** Odd text pieces: emoji, CJK, combining marks, controls, markdown noise. */
const noiseArb = fc.oneof(
  fc.string({ unit: "binary", maxLength: 6 }),
  fc.constantFrom(
    "👋",
    "漢字",
    "e\u0301",
    "\u0000",
    "\t",
    "’",
    "```",
    "`",
    "@",
    "/",
    "https://x.dev",
  ),
);

type ProtectedSegment = { kind: string; text: string };

/** A span the engine promises not to touch, with a typo inside it. */
const protectedSegmentArb: fc.Arbitrary<ProtectedSegment> = fc.oneof(
  fc.array(typoWordArb, { minLength: 1, maxLength: 2 }).map((words) => ({
    kind: "inline code",
    text: `\`${words.join(" ")}\``,
  })),
  fc
    .tuple(
      fc.constantFrom("https://", "http://", "ftp://"),
      fc.array(typoWordArb, { minLength: 1, maxLength: 3 }),
    )
    .map(([scheme, words]) => ({
      kind: "URL",
      text: `${scheme}example.dev/${words.join("/")}?q=${words[0]}`,
    })),
  fc.array(typoWordArb, { minLength: 1, maxLength: 2 }).map((words) => ({
    kind: "home path",
    text: `~/src/${words.join("/")}.ts`,
  })),
  fc.array(typoWordArb, { minLength: 1, maxLength: 2 }).map((words) => ({
    kind: "relative path",
    text: `./${words.join("/")}`,
  })),
  typoWordArb.map((word) => ({ kind: "@mention", text: `@${word}` })),
  typoWordArb.map((word) => ({ kind: "identifier", text: `${word}_id` })),
  typoWordArb.map((word) => ({ kind: "dotted name", text: `${word}.ts` })),
);

/** A document with protected spans and plain prose mixed together. */
const documentArb = fc
  .array(
    fc.oneof(
      protectedSegmentArb.map((segment) => ({
        kind: "protected" as const,
        segment,
      })),
      fc
        .oneof(safeWordArb, typoWordArb)
        .map((text) => ({ kind: "prose" as const, text })),
    ),
    { minLength: 1, maxLength: 8 },
  )
  .map((pieces) => ({
    text: pieces
      .map((piece) =>
        piece.kind === "protected" ? piece.segment.text : piece.text,
      )
      .join(" "),
    segments: pieces.flatMap((piece) =>
      piece.kind === "protected" ? [piece.segment] : [],
    ),
  }));

/** A line of prose that may contain typos and dictionary misspellings. */
const messyLineArb = fc
  .array(
    fc.oneof(
      safeWordArb,
      typoWordArb,
      fc.constantFrom("speling", "helo", "wrod", "graet"),
      protectedSegmentArb.map((segment) => segment.text),
      noiseArb,
    ),
    { maxLength: 5 },
  )
  .map((pieces) => pieces.join(" "));

/** Multi-line text with occasional code fences and arbitrary noise. */
const messyTextArb = fc
  .array(fc.oneof(messyLineArb, fc.constant("```")), { maxLength: 6 })
  .map((lines) => lines.join("\n"));

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

test("autocorrect is idempotent", () => {
  const profiles: ReadonlyArray<
    readonly [name: string, options: AutocorrectOptions]
  > = [
    ["curated map only", { mapOnly: true }],
    ["dictionary suggester", { suggest: stubDictionary }],
    [
      "dictionary suggester and allow list",
      { suggest: stubDictionary, allow: SHIPPED_ALLOW },
    ],
    [
      "curated map with rejected words",
      { mapOnly: true, skip: ["teh", "recieve"] },
    ],
  ];
  for (const [name, options] of profiles) {
    fc.assert(
      fc.property(messyTextArb, (text) => {
        const once = autocorrectText(text, options);
        const twice = autocorrectText(once, options);
        assert.equal(twice, once, `${name}: ${JSON.stringify(text)}`);
      }),
      { numRuns: 100 },
    );
  }
});

test("protected segments survive byte-for-byte", () => {
  fc.assert(
    fc.property(documentArb, ({ text, segments }) => {
      const output = autocorrectText(text, { suggest: stubDictionary });
      for (const segment of segments) {
        assert.ok(
          output.includes(segment.text),
          `${segment.kind} ${JSON.stringify(segment.text)} was rewritten in ${JSON.stringify(output)}`,
        );
      }
    }),
    { numRuns: 100 },
  );
});

test("code fences are preserved byte-for-byte", () => {
  const fenceLineArb = fc
    .tuple(
      typoWordArb,
      fc.array(fc.oneof(typoWordArb, safeWordArb), { maxLength: 3 }),
    )
    .map(([typo, rest]) => [typo, ...rest].join(" "));
  fc.assert(
    fc.property(
      fc.array(fc.oneof(typoWordArb, safeWordArb), { maxLength: 2 }),
      fc.constantFrom("```", "```ts", "```python", "~~~"),
      fc.array(fenceLineArb, { minLength: 1, maxLength: 3 }),
      fc.array(fc.oneof(typoWordArb, safeWordArb), { maxLength: 2 }),
      (before, open, lines, after) => {
        const block = [open, ...lines, "```"].join("\n");
        // A typo right before the fence proves prose is still corrected...
        const text = [...before, "teh recieve", block, ...after].join("\n");
        const output = autocorrectText(text, { suggest: stubDictionary });
        // ...and the block, typos included, is preserved byte for byte.
        assert.ok(
          output.includes(`the receive\n${block}`),
          `fenced block was rewritten: ${JSON.stringify(output)}`,
        );
      },
    ),
    { numRuns: 100 },
  );
});

test("allow-listed and technical words are never changed", () => {
  fc.assert(
    fc.property(knownWordArb, (word) => {
      const output = autocorrectText(word, {
        suggest: pluralizeEverything,
        allow: SHIPPED_ALLOW,
      });
      assert.equal(output, word);
    }),
    { numRuns: 150 },
  );
});

test("only the typo token changes", () => {
  const surroundingArb = fc.array(safeWordArb, { maxLength: 5 });
  fc.assert(
    fc.property(
      fc.constantFrom(...CURATED_TYPOS),
      surroundingArb,
      surroundingArb,
      ([typo, fix], before, after) => {
        const prefix = before.join(" ");
        const suffix = after.join(" ");
        const text = [prefix, typo, suffix].filter(Boolean).join(" ");
        const expected = [prefix, fix, suffix].filter(Boolean).join(" ");
        const output = autocorrectText(text, {
          mapOnly: true,
          suggest: pluralizeEverything,
        });
        assert.equal(output, expected);
      },
    ),
    { numRuns: 100 },
  );
});

/** Common words the stub dictionary knows, all lowercase with vowels. */
const DICTIONARY_WORDS = [
  "about",
  "bread",
  "candle",
  "dragon",
  "effort",
  "forest",
  "garden",
  "harbor",
  "island",
  "jungle",
  "kitten",
  "ladder",
  "market",
  "nectar",
  "orange",
  "pencil",
  "quartz",
  "rabbit",
  "silver",
  "tunnel",
  "umbrella",
  "violet",
  "wander",
  "yellow",
  "zephyr",
];

/** Apply one edit to a word, wrapping the raw position into range. */
function applySingleEdit(
  word: string,
  edit: "transposition" | "deletion" | "duplication",
  raw: number,
): string {
  if (edit === "deletion") {
    const index = raw % word.length;
    return word.slice(0, index) + word.slice(index + 1);
  }
  if (edit === "duplication") {
    const index = raw % word.length;
    return word.slice(0, index + 1) + word[index] + word.slice(index + 1);
  }
  const index = raw % (word.length - 1);
  return (
    word.slice(0, index) + word[index + 1] + word[index] + word.slice(index + 2)
  );
}

test("a single injected edit round-trips back to the word", () => {
  fc.assert(
    fc.property(
      fc.constantFrom(...DICTIONARY_WORDS),
      fc.constantFrom("transposition", "deletion", "duplication"),
      fc.nat(),
      (word, edit, raw) => {
        const misspelled = applySingleEdit(word, edit, raw);
        // The engine only promises a fix when the misspelling is a long
        // enough, vowel-bearing, non-allow-listed, non-curated-typo word.
        fc.pre(misspelled !== word);
        fc.pre(misspelled.length >= 3);
        fc.pre(/[aeiou]/.test(misspelled));
        fc.pre(!KNOWN_WORD_SET.has(misspelled));
        fc.pre(autocorrectText(misspelled, { mapOnly: true }) === misspelled);
        // The engine rejects suggestions that only drop trailing letters
        // (the "rtk -> rt" truncation rule), so a duplicated final letter is
        // outside what it promises to fix.
        fc.pre(
          !(misspelled.length > word.length && misspelled.startsWith(word)),
        );
        const suggest: SpellSuggestions = () => new Map([[0, [word]]]);
        assert.equal(autocorrectText(misspelled, { suggest }), word);
      },
    ),
    { numRuns: 150 },
  );
});

/** Arbitrary unicode: raw code units, graphemes and hand-picked oddities. */
const arbitraryTextArb = fc.oneof(
  fc.string({ unit: "binary", maxLength: 100 }),
  fc.string({ unit: "grapheme", maxLength: 100 }),
  fc
    .array(
      fc.oneof(
        fc.string({ unit: "binary", maxLength: 8 }),
        fc.constantFrom(
          "👨‍👩‍👧‍👦",
          "e\u0301",
          "漢字",
          "\u0000",
          "\n```\n",
          "@x",
          "`y`",
          "https://x.dev/",
          "\r\n",
        ),
      ),
      { maxLength: 10 },
    )
    .map((parts) => parts.join("")),
);

test("arbitrary unicode never throws and returns a string", () => {
  fc.assert(
    fc.property(arbitraryTextArb, fc.boolean(), (text, mapOnly) => {
      const output = autocorrectText(text, {
        mapOnly,
        suggest: stubDictionary,
      });
      assert.equal(typeof output, "string");
    }),
    { numRuns: 150 },
  );
});

test("same input gives the same output regardless of call history", () => {
  fc.assert(
    fc.property(messyTextArb, messyTextArb, (text, other) => {
      const first = autocorrectText(text, { suggest: stubDictionary });
      // Interleave unrelated calls: shared mutable state would leak here.
      autocorrectText(other, { suggest: stubDictionary, mapOnly: true });
      autocorrectText(other, { mapOnly: true, skip: ["teh"] });
      const second = autocorrectText(text, { suggest: stubDictionary });
      assert.equal(second, first);
    }),
    { numRuns: 100 },
  );
});
