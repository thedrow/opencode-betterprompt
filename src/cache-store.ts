/**
 * The disposable sqlite store behind the GUI's suggestion cache.
 *
 * `node:sqlite` ships with modern Node, so no dependency is added; when the
 * runtime has no such module the store declines to open and the GUI keeps its
 * in-memory LRU. The database file lives under the system temp directory (or
 * an explicit path), keyed by project, and holds many prompts. Entries are
 * keyed by a hash of settings plus normalized prompt text, and a lookup only
 * ever returns a row whose prompt and settings match the request exactly.
 * Trigram (FTS5) filtering narrows candidates when sqlite supports it, with a
 * LIKE fallback; either way the exact comparison decides.
 */
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type {
  DatabaseSync as DatabaseInstance,
  SQLInputValue,
  StatementSync,
} from "node:sqlite";
import { cacheKey, normalizePrompt, type CacheEntry } from "./cache.ts";
import type { CompletionModel } from "./rpc-def.ts";

export type CacheStore = {
  /**
   * Never returns a batch generated for a different prompt or settings, and
   * with a positive `ttl` never returns a row last used longer ago than that.
   */
  get(
    prompt: string,
    settings: string,
    fuzzy?: boolean,
    ttl?: number,
  ): CacheEntry | undefined;
  put(entry: CacheEntry): void;
  clear(): void;
  size(): number;
  close(): void;
};

export type CacheStoreOptions = {
  /** Explicit database file (tests); defaults to a temp file per project. */
  path?: string;
  /** Project directory the cache belongs to. */
  project?: string;
  /** Maximum rows kept; the least recently used are dropped past the cap. */
  limit?: number;
};

type Row = {
  prompt: string;
  settings: string;
  suggestions: string;
  model: string | null;
  notice: string | null;
  used_at: number;
};

/** The disposable database file for a project. */
export function cacheFilePath(project = "betterprompt"): string {
  const hash = createHash("sha256").update(project).digest("hex").slice(0, 16);
  return join(tmpdir(), "betterprompt", `cache-${hash}.sqlite`);
}

function hashKey(prompt: string, settings: string): string {
  return createHash("sha256").update(cacheKey(prompt, settings)).digest("hex");
}

function encodeModel(model: CompletionModel | undefined): string | null {
  return model ? JSON.stringify(model) : null;
}

function decodeModel(value: string | null): CompletionModel | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(value) as CompletionModel;
    if (
      parsed &&
      typeof parsed.providerID === "string" &&
      typeof parsed.modelID === "string"
    )
      return parsed;
  } catch {
    // A corrupt row is just a miss.
  }
  return undefined;
}

function decodeSuggestions(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

/** Quote a prompt for an FTS5 trigram phrase query (capped to stay cheap). */
function ftsPhrase(prompt: string): string {
  const sample = prompt.length > 200 ? prompt.slice(0, 200) : prompt;
  return `"${sample.replace(/"/g, '""')}"`;
}

function escapeLike(prompt: string): string {
  return prompt.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * Open the store, or return undefined when the runtime has no `node:sqlite`.
 * The file is created lazily on first use and is safe to delete at any time.
 */
export async function openCacheStore(
  options: CacheStoreOptions = {},
): Promise<CacheStore | undefined> {
  let Database: typeof import("node:sqlite").DatabaseSync;
  try {
    ({ DatabaseSync: Database } = await import("node:sqlite"));
  } catch {
    return undefined;
  }

  const limit = Math.max(1, Math.trunc(options.limit ?? 500));
  const file = options.path ?? cacheFilePath(options.project);
  let db: DatabaseInstance;
  try {
    mkdirSync(dirname(file), { recursive: true });
    db = new Database(file);
  } catch {
    return undefined;
  }
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA busy_timeout = 2000");
  db.exec(`
    CREATE TABLE IF NOT EXISTS entries (
      key TEXT PRIMARY KEY,
      prompt TEXT NOT NULL,
      settings TEXT NOT NULL,
      suggestions TEXT NOT NULL,
      model TEXT,
      notice TEXT,
      created_at INTEGER NOT NULL,
      used_at INTEGER NOT NULL
    )
  `);
  db.exec("CREATE INDEX IF NOT EXISTS entries_used ON entries(used_at DESC)");
  db.exec(
    "CREATE INDEX IF NOT EXISTS entries_prompt ON entries(prompt, settings)",
  );

  // Trigram filtering is a candidate filter only: the exact prompt and
  // settings comparison below decides whether a row may answer a request.
  let trigram = false;
  try {
    db.exec(
      "CREATE VIRTUAL TABLE IF NOT EXISTS entries_trigram USING fts5(prompt, tokenize='trigram')",
    );
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS entries_trigram_insert
      AFTER INSERT ON entries BEGIN
        INSERT INTO entries_trigram(rowid, prompt) VALUES (new.rowid, new.prompt);
      END
    `);
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS entries_trigram_delete
      AFTER DELETE ON entries BEGIN
        DELETE FROM entries_trigram WHERE rowid = old.rowid;
      END
    `);
    trigram = true;
  } catch {
    // FTS5 trigram is optional; LIKE still filters candidates.
  }

  const selectByKey = db.prepare(
    "SELECT prompt, settings, suggestions, model, notice, used_at FROM entries WHERE key = ?",
  );
  const selectTrigram = trigram
    ? db.prepare(`
        SELECT e.prompt, e.settings, e.suggestions, e.model, e.notice, e.used_at
        FROM entries e
        JOIN (SELECT rowid FROM entries_trigram WHERE entries_trigram MATCH ?) t
          ON t.rowid = e.rowid
        WHERE e.prompt = ? AND e.settings = ?
        LIMIT 1
      `)
    : undefined;
  const selectLike = db.prepare(
    "SELECT prompt, settings, suggestions, model, notice, used_at FROM entries WHERE prompt LIKE ? ESCAPE '\\' AND settings = ? LIMIT 1",
  );
  const touch = db.prepare(
    "UPDATE entries SET used_at = ? WHERE prompt = ? AND settings = ?",
  );
  const upsert = db.prepare(`
    INSERT INTO entries(key, prompt, settings, suggestions, model, notice, created_at, used_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      suggestions = excluded.suggestions,
      model = excluded.model,
      notice = excluded.notice,
      used_at = excluded.used_at
  `);
  const trim = db.prepare(
    "DELETE FROM entries WHERE key NOT IN (SELECT key FROM entries ORDER BY used_at DESC LIMIT ?)",
  );
  const count = db.prepare("SELECT COUNT(*) AS n FROM entries");

  // A monotonic clock so two writes in the same millisecond still order.
  let clock = 0;
  const stamp = (): number => {
    clock = Math.max(Date.now(), clock + 1);
    return clock;
  };

  const toEntry = (row: Row | undefined): CacheEntry | undefined => {
    if (!row) return undefined;
    return {
      prompt: row.prompt,
      settings: row.settings,
      suggestions: decodeSuggestions(row.suggestions),
      model: decodeModel(row.model),
      notice: row.notice ?? undefined,
    };
  };

  // Rows are typed loosely by node:sqlite; this cast keeps the rest strict.
  const query = (
    statement: StatementSync,
    ...params: SQLInputValue[]
  ): Row | undefined => statement.get(...params) as unknown as Row | undefined;

  return {
    get(prompt, settings, fuzzy = false, ttl = 0) {
      const normalized = normalizePrompt(prompt);
      // Rows last used longer ago than the TTL are stale: a miss even when the
      // prompt and settings match. 0 or unset means no expiry.
      const maxAge = Math.max(0, Math.trunc(ttl) || 0);
      const fresh = (row: Row | undefined): Row | undefined =>
        row && (maxAge === 0 || Date.now() - row.used_at <= maxAge)
          ? row
          : undefined;
      const exactRow = fresh(query(selectByKey, hashKey(normalized, settings)));
      const exact = toEntry(exactRow);
      if (exact) {
        if (exact.prompt !== normalized || exact.settings !== settings)
          return undefined;
        touch.run(stamp(), normalized, settings);
        return exact;
      }
      if (!fuzzy) return undefined;
      // Medium effort and above may narrow many prompts with trigrams
      // (or LIKE when FTS5 is unavailable), then still require an exact
      // match: a row written under an older key can be reused, a row for a
      // different prompt never can.
      let candidate: Row | undefined;
      try {
        candidate =
          normalized.length >= 3 && selectTrigram
            ? query(selectTrigram, ftsPhrase(normalized), normalized, settings)
            : query(selectLike, `%${escapeLike(normalized)}%`, settings);
      } catch {
        candidate = query(selectLike, `%${escapeLike(normalized)}%`, settings);
      }
      const entry = toEntry(fresh(candidate));
      if (!entry) return undefined;
      if (entry.prompt !== normalized || entry.settings !== settings)
        return undefined;
      touch.run(stamp(), normalized, settings);
      return entry;
    },
    put(entry) {
      const normalized = normalizePrompt(entry.prompt);
      const now = stamp();
      upsert.run(
        hashKey(normalized, entry.settings),
        normalized,
        entry.settings,
        JSON.stringify(entry.suggestions),
        encodeModel(entry.model),
        entry.notice ?? null,
        now,
        now,
      );
      trim.run(limit);
    },
    clear() {
      db.exec("DELETE FROM entries");
    },
    size() {
      const row = count.get() as unknown as { n: number } | undefined;
      return Number(row?.n ?? 0);
    },
    close() {
      db.close();
    },
  };
}
