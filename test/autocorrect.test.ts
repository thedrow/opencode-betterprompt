import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  autocorrectText,
  changedWords,
  inCode,
  keptCode,
  wordChanges,
  wordKey,
  type SpellSuggestions,
} from "../src/autocorrect.ts";

/** A tiny stand-in for aspell: only knows how to fix "speling". */
const suggest: SpellSuggestions = (line) => {
  const result = new Map<number, string[]>();
  const index = line.toLowerCase().indexOf("speling");
  if (index >= 0) result.set(index, ["spelling"]);
  return result;
};

test("fixes curated typos", () => {
  assert.equal(autocorrectText("teh adn wierd"), "the and weird");
});

test("uses the dictionary suggester", () => {
  assert.equal(
    autocorrectText("I speling mail", { suggest }),
    "I spelling mail",
  );
  assert.equal(
    autocorrectText("I speling mail", { mapOnly: true, suggest }),
    "I speling mail",
  );
});

test("leaves code, URLs, paths and identifiers alone", () => {
  const input =
    "use `recieve` at https://x.dev/recieve and ~/recieve/index.ts and foo_recieve";
  assert.equal(autocorrectText(input, { suggest }), input);
  assert.equal(
    autocorrectText("```\nrecieve\n```", { suggest }),
    "```\nrecieve\n```",
  );
});

test("leaves email addresses and links alone", () => {
  assert.equal(
    autocorrectText("write to speling@example.com", { suggest }),
    "write to speling@example.com",
  );
  assert.equal(
    autocorrectText("see www.speling.com", { suggest }),
    "see www.speling.com",
  );
  assert.equal(autocorrectText("speling this", { suggest }), "spelling this");
});

test("corrects curated name typos anywhere", () => {
  assert.equal(
    autocorrectText("Ask Micheal later", { suggest }),
    "Ask Michael later",
  );
  assert.equal(
    autocorrectText("Micheal is here", { suggest }),
    "Michael is here",
  );
});

test("does not correct a capitalized word mid-sentence from the dictionary", () => {
  assert.equal(
    autocorrectText("Ask Speling later", { suggest }),
    "Ask Speling later",
  );
  assert.equal(
    autocorrectText("Speling is first", { suggest }),
    "Spelling is first",
  );
});

test("never turns a lowercase word into a capitalized proper noun", () => {
  const capitalizedOnly: SpellSuggestions = (line) => {
    const result = new Map<number, string[]>();
    const index = line.toLowerCase().indexOf("mise");
    if (index >= 0) result.set(index, ["Muse"]);
    return result;
  };
  // aspell offered the proper noun "Muse" for "mise": leaving the word
  // unchanged is better than silently capitalizing it.
  assert.equal(
    autocorrectText("mise en place", { suggest: capitalizedOnly }),
    "mise en place",
  );
  // A same-case candidate is still applied.
  const withLowercase: SpellSuggestions = (line) => {
    const result = new Map<number, string[]>();
    const index = line.toLowerCase().indexOf("mise");
    if (index >= 0) result.set(index, ["Muse", "mice"]);
    return result;
  };
  assert.equal(
    autocorrectText("mise en place", { suggest: withLowercase }),
    "mice en place",
  );
  // The legitimate directions still work: a capitalized source takes a
  // capitalized fix at the start of a sentence...
  assert.equal(
    autocorrectText("Mise en place", { suggest: capitalizedOnly }),
    "Muse en place",
  );
  // ...and the curated map still fixes the classic typo.
  assert.equal(autocorrectText("Teh start"), "The start");
});

test("respects the allow list", () => {
  assert.equal(
    autocorrectText("speling", { suggest, allow: ["speling"] }),
    "speling",
  );
});

test("leaves acronyms and vowel-less jargon alone", () => {
  const acronym: SpellSuggestions = (line) => {
    const result = new Map<number, string[]>();
    const index = line.toLowerCase().indexOf("rtk");
    if (index >= 0) result.set(index, ["rt"]);
    return result;
  };
  assert.equal(
    autocorrectText("use rtk here", { suggest: acronym }),
    "use rtk here",
  );
  assert.equal(
    autocorrectText("RTK is first", { suggest: acronym }),
    "RTK is first",
  );
});

test("rejects suggestions that only truncate the word", () => {
  const truncating: SpellSuggestions = (line) => {
    const result = new Map<number, string[]>();
    const index = line.toLowerCase().indexOf("helo");
    if (index >= 0) result.set(index, ["hel"]);
    return result;
  };
  assert.equal(
    autocorrectText("say helo now", { suggest: truncating }),
    "say helo now",
  );
});

/** A suggester that flags the given words wherever they appear, like aspell. */
function dictionary(
  entries: Array<[word: string, suggestions: string[]]>,
): SpellSuggestions {
  return (line) => {
    const result = new Map<number, string[]>();
    for (const [word, suggestions] of entries) {
      const pattern = new RegExp(
        word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        "gi",
      );
      for (const match of line.matchAll(pattern)) {
        result.set(match.index ?? 0, suggestions);
      }
    }
    return result;
  };
}

test("never rewrites a possessive whose stem the dictionary knows", () => {
  // What aspell suggests for "readily's" and "debased's": the stem itself is
  // in the list, so these are inflections of valid words, not misspellings.
  const possessives = dictionary([
    ["readily's", ["radial's", "readily", "reality's"]],
    ["debased's", ["debased", "debases", "deceased's"]],
  ]);
  for (const input of [
    "readily's",
    "debased's",
    "readily's debased's",
    "Readily's",
    "Debased's",
    "It was readily's turn, debased's end.",
    "readily's, debased's.",
    "the readily's and debased's",
  ]) {
    assert.equal(autocorrectText(input, { suggest: possessives }), input);
  }
});

test("does not extend a complete word into its possessive", () => {
  const extending = dictionary([
    ["readily", ["readily's", "readily"]],
    ["debased", ["debased's", "debased"]],
  ]);
  assert.equal(
    autocorrectText("readily debased", { suggest: extending }),
    "readily debased",
  );
});

test("still fixes a misspelled possessive", () => {
  const misspelled = dictionary([
    ["speling's", ["spelling's", "spelling", "spieling's"]],
  ]);
  assert.equal(
    autocorrectText("speling's", { suggest: misspelled }),
    "spelling's",
  );
});

/** Words from the shipped allow list, loaded the same way the plugin does. */
function shippedAllow(): string[] {
  return readFileSync(new URL("../src/allow.txt", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter(Boolean);
}

test("leaves allow-listed product, project and CLI names alone", () => {
  const words = [
    "Muse",
    "excalidraw",
    "hoppscotch",
    "worldmonitor",
    "MiroFish",
  ];
  // Pretend the dictionary knows nothing and suggests a plural for each name.
  const pluralizing: SpellSuggestions = (line) => {
    const result = new Map<number, string[]>();
    for (const word of words) {
      const index = line.toLowerCase().indexOf(word.toLowerCase());
      if (index >= 0) result.set(index, [`${word.toLowerCase()}s`]);
    }
    return result;
  };
  // The suggester would rewrite the names if they were not allow-listed.
  assert.equal(
    autocorrectText("excalidraw", { suggest: pluralizing }),
    "excalidraws",
  );
  const input = words.join(" ");
  assert.equal(
    autocorrectText(input, { suggest: pluralizing, allow: shippedAllow() }),
    input,
  );
  // A real typo is still corrected with the shipped allow list in place.
  assert.equal(
    autocorrectText("teh", { suggest: pluralizing, allow: shippedAllow() }),
    "the",
  );
});

test("leaves Tuist alone while twist stays a real word", () => {
  const twisting: SpellSuggestions = (line) => {
    const result = new Map<number, string[]>();
    const index = line.toLowerCase().indexOf("tuist");
    if (index >= 0) result.set(index, ["twist"]);
    return result;
  };
  // Without the allow list the dictionary rewrites the developer tool...
  assert.equal(autocorrectText("tuist", { suggest: twisting }), "twist");
  // ...and the shipped allow list keeps it, alone and dotted.
  assert.equal(
    autocorrectText("tuist tuist.dev", {
      suggest: twisting,
      allow: shippedAllow(),
    }),
    "tuist tuist.dev",
  );
  // "twist" is an ordinary word and stays one.
  assert.equal(
    autocorrectText("twist", { suggest: twisting, allow: shippedAllow() }),
    "twist",
  );
});

test("leaves technical vocabulary from the compiled dictionary alone", () => {
  const guessing: SpellSuggestions = (line) => {
    const result = new Map<number, string[]>();
    const index = line.toLowerCase().indexOf("kubectl");
    if (index >= 0) result.set(index, ["cubectl"]);
    return result;
  };
  assert.equal(
    autocorrectText("run kubectl now", { suggest: guessing }),
    "run kubectl now",
  );
});

test("skips words the user already rejected, even curated typos", () => {
  assert.equal(
    autocorrectText("teh speling", { suggest, skip: ["teh"] }),
    "teh spelling",
  );
  assert.equal(autocorrectText("teh", { skip: ["TEH"] }), "teh");
});

test("wordKey normalizes case and curly apostrophes", () => {
  assert.equal(wordKey("Teh"), "teh");
  assert.equal(wordKey("Don’t"), "don't");
});

test("changedWords names the words a correction replaced", () => {
  assert.deepEqual(changedWords("I saw teh", "I saw the"), ["teh"]);
  assert.deepEqual(changedWords("alot", "a lot"), ["alot"]);
  assert.deepEqual(changedWords("same words", "same words"), []);
});

test("wordChanges keeps the original and fixed spelling", () => {
  assert.deepEqual(wordChanges("I saw Teh", "I saw The"), [
    { from: "Teh", to: "The" },
  ]);
  assert.deepEqual(wordChanges("alot", "a lot"), [
    { from: "alot", to: "a lot" },
  ]);
  assert.deepEqual(wordChanges("no change", "no change"), []);
});

test("skips very long text", () => {
  const input = "speling ".repeat(3000);
  assert.equal(autocorrectText(input, { suggest }), input);
});

test("protects an inline code span that is still open", () => {
  assert.equal(
    autocorrectText("run `teh recieve", { suggest }),
    "run `teh recieve",
  );
  assert.equal(
    autocorrectText("run `teh recieve` and teh", { suggest }),
    "run `teh recieve` and the",
  );
});

test("protects inline code across lines", () => {
  const input = "start `teh\nrecieve` end teh";
  assert.equal(
    autocorrectText(input, { suggest }),
    "start `teh\nrecieve` end the",
  );
});

test("protects triple backticks in the middle of a line", () => {
  const input = "before ```teh recieve``` after teh";
  assert.equal(
    autocorrectText(input, { suggest }),
    "before ```teh recieve``` after the",
  );
});

test("protects longer backtick delimiters with shorter runs inside", () => {
  const input = "``teh ` recieve`` and teh";
  assert.equal(
    autocorrectText(input, { suggest }),
    "``teh ` recieve`` and the",
  );
});

test("protects a four-backtick fence containing a three-backtick line", () => {
  const input = "````\nteh ``` recieve\n````\nteh";
  assert.equal(
    autocorrectText(input, { suggest }),
    "````\nteh ``` recieve\n````\nthe",
  );
});

test("keptCode returns code segments exactly as written", () => {
  assert.deepEqual(keptCode("a `teh` b"), ["`teh`"]);
  assert.deepEqual(keptCode("```\nteh\n```"), ["```\nteh\n```"]);
  assert.deepEqual(keptCode("no code here"), []);
});

test("inCode sees spans that cross lines", () => {
  const text = "a `teh\nrecieve` b";
  const start = text.indexOf("teh");
  assert.equal(inCode(text, start, start + 3), true);
  const prose = text.indexOf(" b") + 1;
  assert.equal(inCode(text, prose, prose + 1), false);
});
