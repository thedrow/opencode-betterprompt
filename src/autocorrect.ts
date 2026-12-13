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

export type SpellSuggestions = (line: string) => Map<number, string[]>;

export type AutocorrectOptions = {
  lang?: string;
  /** Extra lowercase words to leave alone. */
  allow?: Iterable<string>;
  /** Disable dictionary suggestions and only apply the curated typo map. */
  mapOnly?: boolean;
  /** Dictionary suggestions for a line, keyed by word offset. */
  suggest?: SpellSuggestions;
};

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
 * Pick the closest suggestion instead of blindly trusting aspell's first one,
 * and reject fixes that are too far away to be confident.
 */
function bestSuggestion(
  word: string,
  suggestions: readonly string[],
): string | undefined {
  const lower = word.toLowerCase();
  let best: string | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of suggestions) {
    if (!/^[A-Za-z']+$/.test(candidate)) continue;
    const candidateLower = candidate.toLowerCase();
    // Dropping trailing letters is truncation, not a fix (rtk -> rt).
    if (
      candidateLower.length < lower.length &&
      lower.startsWith(candidateLower)
    ) {
      continue;
    }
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

function correctLine(line: string, options: AutocorrectOptions): string {
  const ranges = protectedRanges(line);
  const allow = options.allow
    ? new Set([...ALLOW, ...[...options.allow].map((w) => w.toLowerCase())])
    : ALLOW;
  const canSpell =
    !options.mapOnly &&
    options.suggest &&
    [...line].every((ch) => ch.charCodeAt(0) <= 0x7f);
  const suggestions =
    canSpell && options.suggest
      ? options.suggest(line)
      : new Map<number, string[]>();

  const edits: Array<{ start: number; end: number; text: string }> = [];
  for (const match of line.matchAll(WORD)) {
    const word = match[0];
    const start = match.index ?? 0;
    const end = start + word.length;
    if (isProtected(start, end, ranges)) continue;

    const lower = word.toLowerCase().replace(/’/g, "'");
    const mapped = TYPOS[lower];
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
  let inFence = false;
  return text
    .split("\n")
    .map((line) => {
      if (/^\s*(?:```|~~~)/.test(line)) {
        inFence = !inFence;
        return line;
      }
      if (inFence) return line;
      return correctLine(line, options);
    })
    .join("\n");
}
