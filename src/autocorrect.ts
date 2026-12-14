/**
 * Prompt autocorrect core.
 *
 * Corrects misspelled English words and common typos in prose while leaving
 * code, inline code, URLs, paths, identifiers and @mentions untouched.
 *
 * This module is pure: it has no Node dependencies, so the desktop GUI can use
 * it too. Callers that want dictionary spellchecking pass a `suggest` function;
 * the server part wires one up from `aspell`.
 */

import { TECHNICAL_WORDS } from "./technical-words.ts";

const TYPOS: Record<string, string> = {
  teh: "the",
  hte: "the",
  thier: "their",
  recieve: "receive",
  recieved: "received",
  recieving: "receiving",
  reicive: "receive",
  reicived: "received",
  reiciving: "receiving",
  reiceve: "receive",
  recive: "receive",
  receve: "receive",
  recevie: "receive",
  beleive: "believe",
  beleived: "believed",
  acheive: "achieve",
  acheived: "achieved",
  percieve: "perceive",
  concieve: "conceive",
  decieve: "deceive",
  feild: "field",
  yeild: "yield",
  sheild: "shield",
  wieght: "weight",
  seperate: "separate",
  definately: "definitely",
  occured: "occurred",
  wierd: "weird",
  adn: "and",
  waht: "what",
  jsut: "just",
  alot: "a lot",
  untill: "until",
  becuase: "because",
  beacuse: "because",
  freind: "friend",
  tommorow: "tomorrow",
  togehter: "together",
  neccessary: "necessary",
  accross: "across",
  agressive: "aggressive",
  apparant: "apparent",
  begining: "beginning",
  calender: "calendar",
  comitted: "committed",
  concensus: "consensus",
  dependancy: "dependency",
  existense: "existence",
  foriegn: "foreign",
  gaurd: "guard",
  happend: "happened",
  immediatly: "immediately",
  independant: "independent",
  knowlege: "knowledge",
  liesure: "leisure",
  maintenence: "maintenance",
  occassion: "occasion",
  persistant: "persistent",
  priviledge: "privilege",
  questionaire: "questionnaire",
  recomend: "recommend",
  refered: "referred",
  relevent: "relevant",
  responsability: "responsibility",
  succesful: "successful",
  sucess: "success",
  threshhold: "threshold",
  wich: "which",
  micheal: "michael",
  autocorect: "autocorrect",
  dont: "don't",
  doesnt: "doesn't",
  isnt: "isn't",
  wasnt: "wasn't",
  wouldnt: "wouldn't",
  couldnt: "couldn't",
  shouldnt: "shouldn't",
  youre: "you're",
  theyre: "they're",
  thats: "that's",
};

/** Extra words aspell should not flag. Lowercase. */
const ALLOW = new Set([
  ...TECHNICAL_WORDS,
  ...`opencode subq savant omer npm npx bun deno nodejs typescript javascript tsx jsx json jsonc yaml toml
  markdown repo repos config configs async await subagent subagents serde tokio rustc cargo clippy nix nixos
  flake flakes systemd api apis url urls uri http https ssh tls cli tui gui sdk mcp llm llms tokenizer
  embeddings prompt prompts webhook webhooks backend frontend kebab camelcase snakecase runtime filesystem
  workflow workflows namespace namespaces parameterized serialize deserialize idempotent boolean struct enum
  impl const var fn stdin stdout stderr regex glob diff commit rebase cherrypick worktree worktrees mergebase
  upstream gitignore dotfiles linux macos windows bash zsh fish powershell vim neovim emacs vscode jetbrains
  github gitlab bitbucket kubernetes docker podman terraform ansible grafana prometheus postgres postgresql
  mysql sqlite redis mongodb kafka rabbitmq elasticsearch nginx apache oauth jwt csrf xss cors dns tcp udp
  ipv4 ipv6 localhost sudo chmod chown grep sed awk curl wget jq tmux sshd cron systemctl journalctl pacman
  apt brew pip venv pyenv conda pytest vitest jest mocha eslint prettier webpack vite esbuild rollup babel
  tsconfig packagejson readme changelog lockfile monorepo polyrepo upstreams downstreams dedupe dedup
  prefill prefilled rerank reranker quantize quantized tokenize tokenized chunking embeddings llm
  anthropic openai gemini claude gpt llama mistral subquadratic`
    .split(/\s+/)
    .filter(Boolean),
]);

const WORD = /[A-Za-z][A-Za-z'’-]*/g;

/** Whether a code point is a non-ASCII letter or combining mark. */
function nonAsciiLetter(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.codePointAt(0) ?? 0;
  return code > 0x7f && /[\p{L}\p{M}]/u.test(ch);
}

/**
 * Whether an ASCII word match is really part of a non-ASCII word.
 *
 * WORD only recognizes ASCII letters, so "café" matches as "caf" and
 * "éclair" as "clair". Correcting such a fragment would rewrite a word the
 * dictionary cannot judge, so a match touching a non-ASCII letter or mark at
 * either boundary is left alone. A non-ASCII character elsewhere on the line
 * is unrelated and must not disable corrections.
 */
function touchesNonAsciiLetter(
  line: string,
  start: number,
  end: number,
): boolean {
  if ([...line.slice(start, end)].some(nonAsciiLetter)) return true;
  // At most two code units make one code point, so the neighbours are cheap.
  const before = [...line.slice(Math.max(0, start - 2), start)].pop();
  const after = [...line.slice(end, end + 2)][0];
  return nonAsciiLetter(before) || nonAsciiLetter(after);
}

export type SpellSuggestions = (line: string) => Map<number, string[]>;

export type AutocorrectOptions = {
  lang?: string;
  /** Extra lowercase words to leave alone. */
  allow?: Iterable<string>;
  /**
   * Words the user already rejected, lowercased. They are left exactly as
   * typed, even when the curated typo map knows them.
   */
  skip?: Iterable<string>;
  /** Disable dictionary suggestions and only apply the curated typo map. */
  mapOnly?: boolean;
  /** Dictionary suggestions for a line, keyed by word offset. */
  suggest?: SpellSuggestions;
};

/** Normalize a word for comparisons: lowercase and straight apostrophes. */
export function wordKey(word: string): string {
  return word.toLowerCase().replace(/’/g, "'");
}

/** One word a correction replaced: the original text and its fix. */
export type WordChange = { from: string; to: string };

/**
 * The word pairs a correction changed. Words are paired by position when the
 * line keeps its word count; otherwise the leftover words are paired in order
 * ("alot" -> "a lot").
 */
export function wordChanges(original: string, corrected: string): WordChange[] {
  const changes: WordChange[] = [];
  const before = original.split("\n");
  const after = corrected.split("\n");
  const lines = Math.max(before.length, after.length);
  for (let line = 0; line < lines; line++) {
    const from = before[line] ?? "";
    const to = after[line] ?? "";
    if (from === to) continue;
    const fromWords = from.match(WORD) ?? [];
    const toWords = to.match(WORD) ?? [];
    if (fromWords.length === toWords.length) {
      for (let i = 0; i < fromWords.length; i++) {
        if (wordKey(fromWords[i]) !== wordKey(toWords[i]))
          changes.push({ from: fromWords[i], to: toWords[i] });
      }
      continue;
    }
    const known = new Set(toWords.map(wordKey));
    const leftoverFrom = fromWords.filter((word) => !known.has(wordKey(word)));
    const fromKeys = new Set(fromWords.map(wordKey));
    const leftoverTo = toWords.filter((word) => !fromKeys.has(wordKey(word)));
    for (let i = 0; i < leftoverFrom.length; i++) {
      // "alot" -> "a lot": one original word became several.
      const to =
        leftoverFrom.length === 1
          ? leftoverTo.join(" ")
          : (leftoverTo[i] ?? "");
      if (to) changes.push({ from: leftoverFrom[i], to });
    }
  }
  return changes;
}

/** The words a correction changed, keyed for session suppression. */
export function changedWords(original: string, corrected: string): string[] {
  return [
    ...new Set(wordChanges(original, corrected).map((c) => wordKey(c.from))),
  ];
}

/**
 * Absolute ranges of inline code spans and fenced code blocks.
 *
 * A code span is opened by a run of N backticks and closed by the next run of
 * exactly N backticks, so spans may contain shorter or longer runs, backticks
 * inside fenced blocks are plain content, and a span (or fence) that is still
 * open at the end of the text protects everything after its opener. This is
 * deliberately more conservative than CommonMark: while typing, an unmatched
 * backtick means the rest is probably code, and correcting it would be worse
 * than leaving a typo alone.
 */
export function codeRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  /** First backtick run at or after `from`, optionally of an exact length. */
  const findRun = (
    line: string,
    from: number,
    ticks?: number,
  ): { start: number; end: number } | undefined => {
    let index = from;
    while (index < line.length) {
      if (line[index] === "`") {
        let end = index + 1;
        while (line[end] === "`") end++;
        if (ticks === undefined || end - index === ticks)
          return { start: index, end };
        index = end;
      } else {
        index++;
      }
    }
    return undefined;
  };

  let offset = 0;
  let fence: { char: string; length: number; start: number } | undefined;
  let span: { ticks: number; start: number } | undefined;
  for (const line of text.split("\n")) {
    const lineStart = offset;
    const lineEnd = offset + line.length;
    offset = lineEnd + 1;
    if (fence) {
      // A fence closes on a line of the same marker, at least as long, with
      // nothing but whitespace after it. Anything else is still code.
      const close = new RegExp(`^ {0,3}${fence.char}{${fence.length},}\\s*$`);
      if (close.test(line)) {
        ranges.push([fence.start, lineEnd]);
        fence = undefined;
      }
      continue;
    }
    let index = 0;
    if (span) {
      const close = findRun(line, 0, span.ticks);
      if (!close) continue;
      ranges.push([span.start, lineStart + close.end]);
      index = close.end;
      span = undefined;
    } else {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (open) {
        fence = {
          char: open[1][0],
          length: open[1].length,
          start: lineStart,
        };
        continue;
      }
    }
    while (index < line.length) {
      const open = findRun(line, index);
      if (!open) break;
      const ticks = open.end - open.start;
      const close = findRun(line, open.end, ticks);
      if (!close) {
        span = { ticks, start: lineStart + open.start };
        break;
      }
      ranges.push([lineStart + open.start, lineStart + close.end]);
      index = close.end;
    }
  }
  if (fence) ranges.push([fence.start, text.length]);
  if (span) ranges.push([span.start, text.length]);
  return ranges;
}

/** The code spans and fenced blocks of a text, exactly as written. */
export function keptCode(text: string): string[] {
  return codeRanges(text).map(([start, end]) => text.slice(start, end));
}

/** Whether [start, end) overlaps a code span or fenced block. */
export function inCode(text: string, start: number, end: number): boolean {
  return codeRanges(text).some(([from, to]) => start < to && end > from);
}

/** Ranges of a line that must not be touched (code, URLs, paths, identifiers...). */
function protectedRanges(line: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const add = (pattern: RegExp) => {
    for (const match of line.matchAll(pattern)) {
      const start = match.index ?? 0;
      ranges.push([start, start + match[0].length]);
    }
  };
  add(/`[^`]*`/g); // inline code
  add(/(?:https?|ftp):\/\/\S+/g); // URLs
  add(/[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/g); // email addresses
  add(/\b(?:www\.|mailto:)\S+/gi); // links without a scheme
  add(/(?:^|\s)[~./][^\s]*/g); // paths starting with ~ . /
  add(/\S*[/\\]\S*/g); // anything containing a slash
  add(/\S*[0-9_]\S*/g); // identifiers with digits or underscores
  add(/@\S+/g); // @mentions
  add(/\b\w+\.\w+\b/g); // dotted names (index.ts, v1.2)
  return ranges;
}

function isProtected(
  start: number,
  end: number,
  ranges: Array<[number, number]>,
): boolean {
  return ranges.some(([from, to]) => start < to && end > from);
}

function matchCase(source: string, replacement: string): string {
  if (source.length > 1 && source === source.toUpperCase())
    return replacement.toUpperCase();
  if (source[0] === source[0]?.toUpperCase())
    return replacement[0]?.toUpperCase() + replacement.slice(1);
  return replacement;
}

/** Damerau-Levenshtein distance (optimal string alignment). */
function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) => {
    const row = new Array<number>(cols).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 0; j < cols; j++) d[0][j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[rows - 1][cols - 1];
}

/**
 * How strongly a word is capitalized: 0 lowercase, 1 Capitalized, 2 ALL-CAPS.
 * A correction may never raise this: "mise" must not become the proper noun
 * "Muse". Lower ranks are fine because matchCase restores the source's case
 * ("teh" -> "The" for "Teh", "the" -> "THE" for "THE").
 */
function caseRank(word: string): number {
  if (word.length > 1 && word === word.toUpperCase()) return 2;
  if (word[0] === word[0]?.toUpperCase()) return 1;
  return 0;
}

/**
 * Pick the closest suggestion instead of blindly trusting aspell's first one,
 * and reject fixes that are too far away to be confident.
 */
function bestSuggestion(
  word: string,
  suggestions: readonly string[],
): string | undefined {
  const lower = word.toLowerCase();
  // aspell flags a possessive of a word it knows ("readily's") and offers the
  // stem itself ("readily"). That is an inflection of valid English, not a
  // misspelling, so never rewrite it into a different word ("reality's").
  const apostrophe = lower.indexOf("'");
  if (
    apostrophe > 0 &&
    suggestions.some(
      (candidate) => candidate.toLowerCase() === lower.slice(0, apostrophe),
    )
  ) {
    return undefined;
  }
  let best: string | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of suggestions) {
    if (!/^[A-Za-z']+$/.test(candidate)) continue;
    // Never promote a word to a more capitalized form: a lowercase word may
    // only take a lowercase fix, so "mise" is left alone rather than turned
    // into "Muse" when no same-case candidate exists.
    if (caseRank(candidate) > caseRank(word)) continue;
    const candidateLower = candidate.toLowerCase();
    // Dropping trailing letters is truncation, not a fix (rtk -> rt).
    if (
      candidateLower.length < lower.length &&
      lower.startsWith(candidateLower)
    ) {
      continue;
    }
    // Adding a possessive is not a fix for the word either (readily ->
    // readily's): the word is already complete.
    if (candidateLower === `${lower}'s`) continue;
    const distance = editDistance(lower, candidateLower);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  if (!best) return undefined;
  const limit =
    lower.length >= 7 && best.toLowerCase().slice(0, 3) === lower.slice(0, 3)
      ? 2
      : 1;
  return bestDistance <= limit ? best : undefined;
}

function correctLine(
  line: string,
  options: AutocorrectOptions,
  extra: Array<[number, number]> = [],
): string {
  const ranges = [...protectedRanges(line), ...extra];
  const allow = options.allow
    ? new Set([...ALLOW, ...[...options.allow].map((w) => w.toLowerCase())])
    : ALLOW;
  const skip = options.skip
    ? new Set([...options.skip].map((w) => w.toLowerCase()))
    : undefined;
  // Dictionary suggestions are decided per word, not per line: a non-ASCII
  // character elsewhere on the line must not disable corrections.
  const suggestions =
    !options.mapOnly && options.suggest
      ? options.suggest(line)
      : new Map<number, string[]>();

  const edits: Array<{ start: number; end: number; text: string }> = [];
  for (const match of line.matchAll(WORD)) {
    const word = match[0];
    const start = match.index ?? 0;
    const end = start + word.length;
    if (isProtected(start, end, ranges)) continue;
    // "café" matches only "caf": never rewrite a fragment of another word.
    if (touchesNonAsciiLetter(line, start, end)) continue;

    const lower = word.toLowerCase().replace(/’/g, "'");
    // A word the user undid a correction for stays exactly as typed.
    if (skip?.has(lower)) continue;
    const mapped = Object.hasOwn(TYPOS, lower) ? TYPOS[lower] : undefined;
    if (mapped) {
      edits.push({ start, end, text: matchCase(word, mapped) });
      continue;
    }
    if (allow.has(lower)) continue;
    // Capitalized words are usually names, so only correct them at the start
    // of a sentence, and only when the fix keeps the first letter.
    const capitalized = /[A-Z]/.test(word);
    if (
      capitalized &&
      !(start === 0 || /[.!?:;]\s*$/.test(line.slice(0, start)))
    )
      continue;
    if (word.length < 3) continue;
    // A vowel-less word is an acronym or jargon (RTK, mcp), not a misspelling.
    if (!/[aeiou]/i.test(word)) continue;

    const suggestion = bestSuggestion(word, suggestions.get(start) ?? []);
    if (!suggestion) continue;
    if (suggestion.toLowerCase() === lower) continue;
    if (capitalized && suggestion[0].toLowerCase() !== word[0].toLowerCase())
      continue;
    edits.push({ start, end, text: matchCase(word, suggestion) });
  }

  let corrected = line;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    corrected =
      corrected.slice(0, edit.start) + edit.text + corrected.slice(edit.end);
  }
  return corrected;
}

export function autocorrectText(
  text: string,
  options: AutocorrectOptions = {},
): string {
  if (!text || text.length > 20_000) return text;
  const code = codeRanges(text);
  let offset = 0;
  return text
    .split("\n")
    .map((line) => {
      const lineStart = offset;
      const lineEnd = lineStart + line.length;
      offset = lineEnd + 1;
      // Code is decided over the whole text, so multi-line spans and fences
      // stay protected; the ranges are clipped to this line.
      const extra: Array<[number, number]> = [];
      for (const [from, to] of code) {
        if (from >= lineEnd || to <= lineStart) continue;
        if (from <= lineStart && to >= lineEnd) return line; // fully code
        extra.push([
          Math.max(0, from - lineStart),
          Math.min(line.length, to - lineStart),
        ]);
      }
      return correctLine(line, options, extra);
    })
    .join("\n");
}
