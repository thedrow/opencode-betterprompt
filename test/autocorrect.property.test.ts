/**
 * Property-based tests for the autocorrect engine.
 *
 * The engine is a pure text transformation, so its promises are algebraic:
 * applying it twice changes nothing more (idempotence), protected spans
 * survive byte for byte, allow-listed words are fixed points, and a single
 * injected edit round-trips through the dictionary suggester.
 */
import assert from "node:assert/strict";
import {
  accessSync,
  constants,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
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
].filter((word) => /^[a-z][a-z-]*$/.test(word) && word !== "dont");
const KNOWN_WORD_SET = new Set(KNOWN_WORDS);

/** Allow-listed tokens the engine's word pattern can match as a whole. */
const CLI_ALLOW = new Set(
  SHIPPED_ALLOW.map((word) => word.toLowerCase()).filter((word) =>
    /^[a-z][a-z'’-]*$/.test(word),
  ),
);

/** The engine's word pattern, used to align input and output tokens. */
function wordTokens(text: string): string[] {
  return [...text.matchAll(/[A-Za-z][A-Za-z'’-]*/g)].map((match) => match[0]);
}

/**
 * Every allow-listed token in `input` must survive at the same position in
 * `output`. Positions align because the suggesters used here replace a word
 * with a single word. Curated typos win over the allow list by design, so
 * tokens the map intentionally rewrites are skipped (see the PATH collision
 * list below for the documented ones).
 */
function assertAllowListedTokensSurvive(input: string, output: string): void {
  const before = wordTokens(input);
  const after = wordTokens(output);
  assert.equal(
    after.length,
    before.length,
    `word count changed: ${JSON.stringify(input)} -> ${JSON.stringify(output)}`,
  );
  for (let index = 0; index < before.length; index++) {
    const token = before[index];
    const lower = token.toLowerCase();
    if (!CLI_ALLOW.has(lower)) continue;
    if (autocorrectText(lower, { mapOnly: true }) !== lower) continue;
    assert.equal(
      after[index],
      token,
      `allow-listed token ${token} was rewritten in ${JSON.stringify(input)} -> ${JSON.stringify(output)}`,
    );
  }
}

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

/** Hostile dictionary: offers a capitalized near-miss for every word. */
const capitalizeEverything: SpellSuggestions = (line) => {
  const result = new Map<number, string[]>();
  for (const match of line.matchAll(/[A-Za-z][A-Za-z'’-]*/g)) {
    const word = match[0];
    result.set(match.index ?? 0, [word[0].toUpperCase() + word.slice(1) + "s"]);
  }
  return result;
};

/** Lowercase prose words long enough and vowel-bearing enough to be fixed. */
const lowercaseWordArb = fc
  .stringMatching(/^[a-z]{3,12}$/)
  .filter((word) => /[aeiou]/.test(word));

test("a lowercase word never gains a capital letter", () => {
  fc.assert(
    fc.property(
      fc.array(lowercaseWordArb, { minLength: 1, maxLength: 5 }),
      (words) => {
        const output = autocorrectText(words.join(" "), {
          suggest: capitalizeEverything,
        });
        for (const token of wordTokens(output))
          assert.ok(
            !/^[A-Z]/.test(token),
            `lowercase input produced capitalized ${token} in ${JSON.stringify(output)}`,
          );
      },
    ),
    { numRuns: 100 },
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

/** Non-ASCII text that is not adjacent to the word under test. */
const foreignTextArb = fc.constantFrom(
  "café",
  "naïve",
  "über",
  "日本語",
  "👋",
  "e\u0301",
  "résumé",
  "🎉🎉",
);

test("a non-ASCII character elsewhere does not disable dictionary corrections", () => {
  fc.assert(
    fc.property(foreignTextArb, foreignTextArb, (before, after) => {
      const text = `${before} speling ${after}`;
      const output = autocorrectText(text, { suggest: stubDictionary });
      assert.ok(
        output.includes("spelling"),
        `speling was not corrected in ${JSON.stringify(text)} -> ${JSON.stringify(output)}`,
      );
    }),
    { numRuns: 100 },
  );
});

test("a non-ASCII word is never partially rewritten", () => {
  fc.assert(
    fc.property(foreignTextArb, (word) => {
      // A hostile dictionary offers a plural for every ASCII fragment it
      // sees ("caf" in "café"), which must not rewrite the word.
      assert.equal(
        autocorrectText(word, { suggest: pluralizeEverything }),
        word,
      );
      // Unrelated ASCII typos next to it are still corrected.
      assert.equal(
        autocorrectText(`teh ${word}`, { suggest: pluralizeEverything }),
        `the ${word}`,
      );
    }),
    { numRuns: 100 },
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

// ---------------------------------------------------------------------------
// CLI vocabulary
// ---------------------------------------------------------------------------

/** Real command lines made of the vocabulary the allow list now ships. */
const CLI_COMMAND_LINES = [
  "git gc",
  "git stash pop",
  "git rebase -i main",
  "git cherry-pick abc123",
  "git worktree add ../hotfix",
  "git submodule update --init",
  "git rev-parse HEAD",
  "git show-ref --heads",
  "rm -rf build",
  "cp -r src dest",
  "mv old new",
  "mkdir -p out",
  "chmod +x run.sh",
  "grep -rn pattern src",
  "sed -n 1,10p file",
  "awk '{print $1}'",
  "tar -xzf archive.tgz",
  "rsync -av src/ host:/dest",
  "ssh host",
  "find . -name '*.ts'",
  "xargs rm",
  "sort -u",
  "uniq -c",
  "head -n 5",
  "tail -f log",
  "wc -l",
  "diff -u a b",
  "npm install",
  "npm run build",
  "npm test",
  "pnpm add -D fast-check",
  "yarn upgrade",
  "bun remove lodash",
  "pip install requests",
  "uv sync",
  "cargo build --release",
  "cargo clippy --all-targets",
  "go test ./...",
  "gem update",
  "brew upgrade",
  "apt install curl",
  "dnf update",
  "pacman -Syu",
  "docker compose up",
  "docker ps -a",
  "docker exec -it box sh",
  "kubectl get pods",
  "kubectl describe pod",
  "kubectl apply -f manifest.yaml",
  "kubectl delete pod",
  "kubectl exec -it pod -- sh",
  "kubectl logs -f pod",
  "helm upgrade --install",
  "terraform init",
  "terraform plan",
  "terraform apply",
  "terraform destroy",
  "ansible-playbook site.yml",
  "aws s3 ls",
  "aws s3 sync",
  "gcloud compute ssh",
  "az group list",
  "systemctl restart nginx",
  "journalctl -u nginx",
  "tmux new -s work",
  "vim README.md",
  "jq '.name' package.json",
];

/** Random sequences drawn from every allow-listed CLI token. */
const cliTokenArb = fc.constantFrom(...[...CLI_ALLOW]);

test("CLI command lines keep every allow-listed token", () => {
  for (const line of CLI_COMMAND_LINES) {
    const output = autocorrectText(line, {
      suggest: pluralizeEverything,
      allow: SHIPPED_ALLOW,
    });
    assertAllowListedTokensSurvive(line, output);
  }
});

test("random CLI token sequences are fixed points of a hostile dictionary", () => {
  fc.assert(
    fc.property(
      fc.array(cliTokenArb, { minLength: 1, maxLength: 10 }),
      (tokens) => {
        const line = tokens.join(" ");
        const output = autocorrectText(line, {
          suggest: pluralizeEverything,
          allow: SHIPPED_ALLOW,
        });
        // Every token is allow-listed, so a dictionary that flags everything
        // must not change any of them.
        assert.equal(output, line);
      },
    ),
    { numRuns: 100 },
  );
});

test("a deliberate misspelling between CLI tokens is still corrected", () => {
  fc.assert(
    fc.property(
      fc.array(cliTokenArb, { maxLength: 4 }),
      fc.constantFrom(...DICTIONARY),
      fc.array(cliTokenArb, { maxLength: 4 }),
      (before, [misspelling, suggestions], after) => {
        // The built-in technical dictionary already knows some of these
        // ("helo" is an SMTP command), so the engine leaves them alone.
        fc.pre(!KNOWN_WORD_SET.has(misspelling));
        const text = [...before, misspelling, ...after].join(" ");
        const output = autocorrectText(text, {
          suggest: stubDictionary,
          allow: SHIPPED_ALLOW,
        });
        const tokens = wordTokens(output);
        assert.ok(
          tokens.includes(suggestions[0]),
          `expected ${suggestions[0]} in ${JSON.stringify(output)}`,
        );
        assert.ok(
          !tokens.includes(misspelling),
          `expected ${misspelling} to be gone from ${JSON.stringify(output)}`,
        );
        assertAllowListedTokensSurvive(text, output);
      },
    ),
    { numRuns: 100 },
  );
});

test("two-character CLI tokens survive every correction path", () => {
  const hostileShortTokens: SpellSuggestions = (line) => {
    const result = new Map<number, string[]>();
    for (const match of line.matchAll(/[A-Za-z][A-Za-z'’-]*/g))
      result.set(match.index ?? 0, ["is", "am", "go", "cd"]);
    return result;
  };
  for (const token of ["rm", "gc", "ls", "cd", "cp", "mv", "ps", "nc"]) {
    assert.equal(
      autocorrectText(token, { mapOnly: true }),
      token,
      `${token} changed by the map`,
    );
    assert.equal(
      autocorrectText(token, { mapOnly: true, allow: SHIPPED_ALLOW }),
      token,
      `${token} changed by the map with the allow list`,
    );
    assert.equal(
      autocorrectText(token, { suggest: pluralizeEverything }),
      token,
      `${token} changed by a hostile dictionary`,
    );
    assert.equal(
      autocorrectText(token, {
        suggest: hostileShortTokens,
        allow: SHIPPED_ALLOW,
      }),
      token,
      `${token} changed by a hostile short-token dictionary`,
    );
  }
});

// ---------------------------------------------------------------------------
// Every executable on PATH
// ---------------------------------------------------------------------------

/** Every executable name reachable through PATH, deduped and sorted. */
function pathExecutables(): string[] {
  const names = new Set<string>();
  for (const dir of (process.env.PATH ?? "").split(":")) {
    if (!dir) continue;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      continue; // not a directory, or not readable
    }
    for (const entry of entries) {
      const full = join(dir, entry);
      try {
        if (!statSync(full).isFile()) continue;
        accessSync(full, constants.X_OK);
      } catch {
        continue;
      }
      names.add(entry);
    }
  }
  return [...names].sort();
}

const PATH_EXECUTABLES = pathExecutables();

/**
 * Executables whose names are also curated typos the map fixes on purpose:
 * the typo map wins over the allow list, so they are documented here instead
 * of silently filtered. There are none on this machine today; a machine that
 * ships e.g. "wich" must record it here with its intended fix.
 */
const PATH_TYPO_COLLISIONS: ReadonlyArray<
  readonly [name: string, fixed: string]
> = [];

function documentedFix(name: string): string {
  return (
    PATH_TYPO_COLLISIONS.find(([executable]) => executable === name)?.[1] ??
    name
  );
}

test("no executable on PATH is rewritten by the curated map", () => {
  assert.ok(PATH_EXECUTABLES.length > 10, "PATH should expose executables");
  for (const name of PATH_EXECUTABLES) {
    const expected = documentedFix(name);
    assert.equal(
      autocorrectText(name, { mapOnly: true }),
      expected,
      `the curated typo map rewrote PATH executable ${name}`,
    );
    assert.equal(
      autocorrectText(`run ${name} now`, { mapOnly: true }),
      `run ${expected} now`,
      `the curated typo map rewrote PATH executable ${name} in a sentence`,
    );
  }
});

test("PATH executables survive once allow-listed", () => {
  // Allow entries match whole word tokens, so a name like "c++filt" is only
  // protected once its tokens ("filt") are allow-listed too.
  const allow = [
    ...SHIPPED_ALLOW,
    ...PATH_EXECUTABLES,
    ...PATH_EXECUTABLES.flatMap((name) => wordTokens(name)),
  ];
  for (const name of PATH_EXECUTABLES) {
    const expected = documentedFix(name);
    assert.equal(
      autocorrectText(name, { suggest: pluralizeEverything, allow }),
      expected,
      `a hostile dictionary rewrote allow-listed PATH executable ${name}`,
    );
  }
});

// Generated protected values: emails, web addresses, code spans
// ---------------------------------------------------------------------------

/** Apply a per-character casing mask, wrapping over the text. */
function mixedCase(text: string, mask: boolean[]): string {
  return [...text]
    .map((char, index) =>
      mask[index % mask.length] ? char.toUpperCase() : char,
    )
    .join("");
}

const casingArb = fc.array(fc.boolean(), { minLength: 1, maxLength: 24 });
const localPartArb = fc
  .array(
    fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz0123456789._+-".split("")),
    { minLength: 1, maxLength: 12 },
  )
  .map((chars) => chars.join(""));
const domainLabelArb = fc.stringMatching(/^[a-z][a-z0-9-]{0,10}$/);
const hostArb = fc
  .array(domainLabelArb, { minLength: 2, maxLength: 4 })
  .map((labels) => labels.join("."));

/** Local parts with dots, plus and underscores; multi-label mixed-case domains. */
const emailArb = fc
  .tuple(localPartArb, hostArb, casingArb)
  .map(([local, host, mask]) => mixedCase(`${local}@${host}`, mask));

/** A path, query and fragment full of words the suggester would rewrite. */
const pathArb = fc
  .array(
    fc.constantFrom("teh", "recieve", "seperate", "docs", "src", "index.ts"),
    { maxLength: 3 },
  )
  .map((parts) => parts.map((part) => `/${part}`).join(""));
const queryArb = fc.option(
  fc.constantFrom("?q=teh", "?a=1&b=recieve", "?x=wierd"),
  { nil: "" },
);
const fragmentArb = fc.option(fc.constantFrom("#teh", "#recieve"), { nil: "" });
const portArb = fc.option(
  fc.integer({ min: 1, max: 65535 }).map((port) => `:${port}`),
  { nil: "" },
);
const userinfoArb = fc.option(fc.constantFrom("user@", "user:pass@"), {
  nil: "",
});

/** http(s) URLs with userinfo, ports, paths, query strings and fragments. */
const webAddressArb = fc
  .tuple(
    fc.constantFrom("http", "https"),
    userinfoArb,
    hostArb,
    portArb,
    pathArb,
    queryArb,
    fragmentArb,
  )
  .map(
    ([scheme, userinfo, host, port, path, query, fragment]) =>
      `${scheme}://${userinfo}${host}${port}${path}${query}${fragment}`,
  );

/** The scheme-less www. form. */
const wwwAddressArb = fc
  .tuple(hostArb, pathArb, queryArb)
  .map(([host, path, query]) => `www.${host}${path}${query}`);

/** The mailto: form of a generated email address. */
const mailtoAddressArb = emailArb.map((email) => `mailto:${email}`);

const linkArb = fc.oneof(webAddressArb, wwwAddressArb, mailtoAddressArb);

/** Assert a protected value survives alone, and next to typos that must be fixed. */
function assertKept(value: string): void {
  const alone = autocorrectText(value, { suggest: pluralizeEverything });
  assert.equal(alone, value, `rewritten alone: ${JSON.stringify(value)}`);
  const text = `teh ${value} recieve`;
  const expected = `the ${value} receive`;
  const output = autocorrectText(text, { suggest: pluralizeEverything });
  assert.equal(
    output,
    expected,
    `rewritten in prose: ${JSON.stringify(value)}`,
  );
}

test("generated email addresses survive autocorrect", () => {
  fc.assert(fc.property(emailArb, assertKept), { numRuns: 100 });
});

test("generated web addresses survive autocorrect", () => {
  fc.assert(fc.property(linkArb, assertKept), { numRuns: 100 });
});

test("protected classes survive next to a corrected typo", () => {
  fc.assert(
    fc.property(protectedSegmentArb, (segment) => {
      const text = `teh ${segment.text} recieve`;
      assert.equal(
        autocorrectText(text, { suggest: pluralizeEverything }),
        `the ${segment.text} receive`,
        `${segment.kind} was rewritten`,
      );
    }),
    { numRuns: 100 },
  );
});

/** Misspellings used inside generated code. */
const CODE_TYPO_WORDS = [
  "teh",
  "recieve",
  "seperate",
  "wierd",
  "speling",
  "helo",
] as const;

/** Whether a token contains a backtick run of exactly `ticks`. */
function hasBacktickRun(token: string, ticks: number): boolean {
  for (const match of token.matchAll(/`+/g)) {
    if (match[0].length === ticks) return true;
  }
  return false;
}

const codeTokenArb = fc.oneof(
  fc.constantFrom(...CODE_TYPO_WORDS),
  fc.constantFrom("hello", "world", "`", "``", "```"),
);

/** A valid inline span: N backticks, content without a run of exactly N, N. */
const inlineCodeArb = fc.integer({ min: 1, max: 4 }).chain((ticks) =>
  fc
    .tuple(fc.array(codeTokenArb, { minLength: 2, maxLength: 6 }), fc.boolean())
    .map(([tokens, multiline]) => {
      const usable = tokens.filter((token) => !hasBacktickRun(token, ticks));
      // Word ends keep the delimiter runs from merging with the content.
      const content = [CODE_TYPO_WORDS[0], ...usable, "end"].join(
        multiline ? "\n" : " ",
      );
      return "`".repeat(ticks) + content + "`".repeat(ticks);
    }),
);

/** A fenced block whose body holds misspellings and stray backticks. */
const fenceArb = fc
  .tuple(fc.constantFrom("`", "~"), fc.integer({ min: 3, max: 4 }))
  .chain(([char, length]) =>
    fc
      .array(
        fc.oneof(
          fc.constantFrom(...CODE_TYPO_WORDS),
          fc.constantFrom("hello", "`", "```", "~~~"),
        ),
        { minLength: 1, maxLength: 4 },
      )
      .map((words) => {
        const marker = char.repeat(length);
        const body = words.map((word) => `say ${word}`);
        return [marker, ...body, marker].join("\n");
      }),
  );

test("generated code spans keep their misspellings byte-for-byte", () => {
  fc.assert(
    fc.property(inlineCodeArb, (code) => {
      const text = `teh ${code} recieve`;
      assert.equal(
        autocorrectText(text, { suggest: pluralizeEverything }),
        `the ${code} receive`,
        `inline code was rewritten: ${JSON.stringify(code)}`,
      );
    }),
    { numRuns: 100 },
  );
});

test("generated fences keep their misspellings byte-for-byte", () => {
  fc.assert(
    fc.property(fenceArb, (code) => {
      const text = `teh\n${code}\nrecieve`;
      assert.equal(
        autocorrectText(text, { suggest: pluralizeEverything }),
        `the\n${code}\nreceive`,
        `fence was rewritten: ${JSON.stringify(code)}`,
      );
    }),
    { numRuns: 100 },
  );
});
