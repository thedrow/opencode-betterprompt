/**
 * Shared cache primitives for per-prompt suggestion caching.
 *
 * The desktop GUI keeps a synchronous in-memory LRU so a hit can be served
 * without a spinner; the server part keeps a disposable sqlite store behind
 * the RPC contract. Both sides build keys with the helpers here, and both
 * verify the stored prompt and settings before serving anything: a batch is
 * only ever returned for the exact prompt and generation settings that
 * produced it.
 */

export type CacheModel = {
  providerID: string;
  modelID: string;
  variant?: string;
};

/** The generation settings that make two requests interchangeable. */
export type CacheSettings = {
  mode: string;
  count: number;
  hint?: string;
  terse: boolean;
  effort: string;
  /** The composer model: the one setting that survives fallback reordering. */
  model?: CacheModel;
  /**
   * The ordered candidate chain the request would try, without the volatile
   * recently-preferred model. A different order or membership can produce a
   * different answer, so it is part of the key.
   */
  chain?: CacheModel[];
  /** Whether paid/external models are tried before local ones. */
  paid?: boolean;
  vale?: { enabled: boolean; config?: string; style?: string };
  harper?: { enabled: boolean };
  proselint?: { enabled: boolean };
  /**
   * The last message of the session, serialized with its role. It changes the
   * answer, so two requests with different context are never interchangeable.
   */
  context?: string;
  /**
   * Model-decided context compaction. Only present when the option is on, so
   * a key written with it off is byte-identical to an older key. Requests
   * whose context is actually selected bypass the cache: the selected context
   * is not known before the call, so it cannot be part of the key.
   */
  contextCompaction?: { enabled: boolean; threshold: number };
};

/** One cached suggestion batch, always tied to its prompt and settings. */
export type CacheEntry = {
  /** Normalized prompt text the batch was generated for. */
  prompt: string;
  /** Serialized generation settings (see cacheSettingsKey). */
  settings: string;
  suggestions: string[];
  model?: CacheModel;
  notice?: string;
  /** Last use, for the in-memory LRU bookkeeping. */
  at?: number;
};

/**
 * The one normalization both sides apply before keying: line endings only.
 * Trimming or collapsing whitespace would let a batch generated for one prompt
 * answer a different one, which the cache must never do.
 */
export function normalizePrompt(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** A stable serialization of everything that changes the model's answer. */
export function cacheSettingsKey(settings: CacheSettings): string {
  return JSON.stringify([
    settings.mode,
    settings.count,
    settings.hint ?? null,
    settings.terse,
    settings.effort,
    settings.model
      ? [
          settings.model.providerID,
          settings.model.modelID,
          settings.model.variant ?? null,
        ]
      : null,
    // The chain and paid order are newer fields: an older serialized key has
    // fewer entries, so it never collides with a new one, and the cache is
    // disposable anyway.
    settings.chain
      ? settings.chain.map((model) => [
          model.providerID,
          model.modelID,
          model.variant ?? null,
        ])
      : null,
    settings.paid ?? null,
    settings.vale
      ? [
          settings.vale.enabled,
          settings.vale.config ?? null,
          settings.vale.style ?? null,
        ]
      : null,
    settings.harper ? [settings.harper.enabled] : null,
    settings.proselint ? [settings.proselint.enabled] : null,
    // Null without a message: a request without conversation context keeps a
    // stable key, and an older serialized key (fewer entries) never collides
    // with a new one.
    settings.context ?? null,
    // Appended only when compaction is on: with the option off the serialized
    // key stays byte-identical to the pre-compaction one.
    ...(settings.contextCompaction
      ? [
          [
            settings.contextCompaction.enabled,
            settings.contextCompaction.threshold,
          ],
        ]
      : []),
  ]);
}

/** The in-memory key: settings plus normalized prompt, exactly. */
export function cacheKey(prompt: string, settings: string): string {
  return `${settings}\u0000${normalizePrompt(prompt)}`;
}

/**
 * A small least-recently-used map. Insertion order is recency order: reading
 * an entry moves it to the end, and the oldest entry is evicted past the cap.
 */
export class LruCache<K, V> {
  readonly #limit: number;
  readonly #map = new Map<K, V>();

  constructor(limit: number) {
    this.#limit = Math.max(1, Math.trunc(limit) || 1);
  }

  get size(): number {
    return this.#map.size;
  }

  get limit(): number {
    return this.#limit;
  }

  get(key: K): V | undefined {
    const value = this.#map.get(key);
    if (value === undefined) return undefined;
    this.#map.delete(key);
    this.#map.set(key, value);
    return value;
  }

  peek(key: K): V | undefined {
    return this.#map.get(key);
  }

  set(key: K, value: V): void {
    this.#map.delete(key);
    this.#map.set(key, value);
    while (this.#map.size > this.#limit) {
      const oldest = this.#map.keys().next().value;
      if (oldest === undefined) break;
      this.#map.delete(oldest);
    }
  }

  delete(key: K): boolean {
    return this.#map.delete(key);
  }

  clear(): void {
    this.#map.clear();
  }
}
