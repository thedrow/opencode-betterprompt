import { Rpc } from "@opencode/plugin/rpc";

/**
 * The completion contract shared by the server part and the desktop GUI.
 *
 * The GUI sends the composer text and the model it wants; the server part owns
 * the model call and returns ready-to-use replacement texts.
 */

export type CompletionMode = "word" | "paragraph" | "prompt";

export type CompletionModel = {
  providerID: string;
  modelID: string;
  variant?: string;
};

export type CompletionInput = {
  mode: CompletionMode;
  text: string;
  /**
   * The span of `text` the user selected in the prompt box. `text` stays the
   * full text so the server has context; suggestions replace the span.
   */
  selection?: string;
  count?: number;
  hint?: string;
  /**
   * The most recent message of the session. Completions stay consistent with
   * it; the server caps its length before it reaches the prompt.
   */
  context?: {
    /** Who wrote it: "user", "assistant", or a host-specific role. */
    role?: string;
    text: string;
  };
  /** Terse ("caveman") output: only words that carry meaning. */
  terse?: boolean;
  /** Candidate models, tried in order until one answers. */
  models?: CompletionModel[];
  /** First candidate, kept for older clients of this contract. */
  model?: CompletionModel;
  /** Per-request Vale choices from the settings page; overrides the options. */
  vale?: {
    enabled?: boolean;
    /** Full path to a Vale config file. */
    config?: string;
    /** Built-in Vale profile. */
    style?: string;
  };
  /** Per-request Harper choice from the settings page; overrides the options. */
  harper?: {
    enabled?: boolean;
  };
  /** Per-request proselint choice from the settings page; overrides the options. */
  proselint?: {
    enabled?: boolean;
  };
  /** Per-request context compaction choice; overrides the plugin options. */
  contextCompaction?: {
    enabled?: boolean;
    /** Compact only above this many characters. */
    threshold?: number;
  };
};

export type CompletionOutput = {
  suggestions: string[];
  /** The model that produced the suggestions, when the server knows it. */
  model?: CompletionModel;
  /** A user-facing message, e.g. when the Vale style check failed. */
  notice?: string;
};

export type CorrectInput = {
  text: string;
  lang?: string;
  /** Per-request map-only choice from the settings page; overrides the option. */
  mapOnly?: boolean;
  /**
   * Per-request autocorrect state from the desktop window; overrides the
   * option, because Alt+A can turn it on (or off) without editing the config.
   */
  enabled?: boolean;
};

export type CorrectOutput = {
  text: string;
};

/** Look up a cached suggestion batch for an exact prompt and settings. */
export type CacheGetInput = {
  prompt: string;
  /** Serialized generation settings; opaque to the server. */
  settings: string;
  /** Allow trigram/LIKE candidate filtering (medium effort and above). */
  fuzzy?: boolean;
  /** Ignore rows older than this many milliseconds; 0 or unset never expires. */
  ttl?: number;
};

export type CacheGetOutput = {
  hit: boolean;
  /** The normalized prompt the batch was generated for. */
  prompt?: string;
  /** The settings the batch was generated with. */
  settings?: string;
  suggestions?: string[];
  model?: CompletionModel;
  notice?: string;
};

export type CachePutInput = {
  prompt: string;
  settings: string;
  suggestions: string[];
  model?: CompletionModel;
  notice?: string;
};

export type CachePutOutput = {
  stored: boolean;
};

export type CacheClearOutput = {
  cleared: boolean;
};

export type CacheStatsOutput = {
  /** Rows currently held by the server's sqlite store. */
  size: number;
};

/** What the settings page asks the personalizer to do. */
export type PersonalizeAction = "preview" | "apply" | "reset";

export type PersonalizeInput = {
  action: PersonalizeAction;
  /** Candidate models, tried in order until one answers. */
  models?: CompletionModel[];
  /** First candidate, kept for older clients of this contract. */
  model?: CompletionModel;
  /** Feedback log to learn from; the server's configured default when unset. */
  feedbackPath?: string;
  /** Suggestions requested per case. */
  count?: number;
  /** Reflection rounds. */
  epochs?: number;
};

export type PersonalizeOutput = {
  action: PersonalizeAction;
  /** Feedback cases the preview optimized over. */
  cases?: number;
  /** Validation score with the guide currently in effect. */
  before?: number;
  /** Validation score with the proposed guide. */
  after?: number;
  /** The personalized guide currently appended to the completion skill. */
  current?: string;
  /** The guide the preview proposes, or the one apply wrote. */
  proposed?: string;
  /** Line-level diff between current and proposed. */
  diff?: Array<{ kind: "same" | "added" | "removed"; text: string }>;
  /** Whether apply wrote the pending proposal. */
  applied?: boolean;
  /** Whether reset removed the personalized guide. */
  reset?: boolean;
  /** A user-facing message, e.g. when there is no feedback yet. */
  notice?: string;
};

export const Complete = Rpc.define({
  id: "betterprompt.complete",
  methods: {
    complete: {
      input: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["word", "paragraph", "prompt"] },
          text: { type: "string" },
          selection: { type: "string" },
          count: { type: "integer", minimum: 1, maximum: 6 },
          hint: { type: "string" },
          context: {
            type: "object",
            properties: {
              role: { type: "string" },
              text: { type: "string" },
            },
            required: ["text"],
          },
          terse: { type: "boolean" },
          models: {
            type: "array",
            items: {
              type: "object",
              properties: {
                providerID: { type: "string" },
                modelID: { type: "string" },
                variant: { type: "string" },
              },
              required: ["providerID", "modelID"],
            },
          },
          model: {
            type: "object",
            properties: {
              providerID: { type: "string" },
              modelID: { type: "string" },
              variant: { type: "string" },
            },
            required: ["providerID", "modelID"],
          },
          vale: {
            type: "object",
            properties: {
              enabled: { type: "boolean" },
              config: { type: "string" },
              style: { type: "string" },
            },
          },
          harper: {
            type: "object",
            properties: {
              enabled: { type: "boolean" },
            },
          },
          proselint: {
            type: "object",
            properties: {
              enabled: { type: "boolean" },
            },
          },
          contextCompaction: {
            type: "object",
            properties: {
              enabled: { type: "boolean" },
              threshold: { type: "integer", minimum: 1 },
            },
          },
        },
        required: ["mode", "text"],
      },
      output: {
        type: "object",
        properties: {
          suggestions: { type: "array", items: { type: "string" } },
          notice: { type: "string" },
          model: {
            type: "object",
            properties: {
              providerID: { type: "string" },
              modelID: { type: "string" },
              variant: { type: "string" },
            },
            required: ["providerID", "modelID"],
          },
        },
        required: ["suggestions"],
      },
    },
    correct: {
      input: {
        type: "object",
        properties: {
          text: { type: "string" },
          lang: { type: "string" },
          mapOnly: { type: "boolean" },
          enabled: { type: "boolean" },
        },
        required: ["text"],
      },
      output: {
        type: "object",
        properties: {
          text: { type: "string" },
        },
        required: ["text"],
      },
    },
    hint: {
      input: {
        type: "object",
        properties: {
          text: { type: "string" },
          lang: { type: "string" },
        },
        required: ["text"],
      },
      output: {
        type: "object",
        properties: {
          suggestions: { type: "array", items: { type: "string" } },
        },
        required: ["suggestions"],
      },
    },
    ollama: {
      input: { type: "object", properties: {} },
      output: {
        type: "object",
        properties: {
          available: { type: "boolean" },
          models: { type: "array", items: { type: "string" } },
        },
        required: ["available"],
      },
    },
    pull: {
      input: {
        type: "object",
        properties: { model: { type: "string" } },
        required: ["model"],
      },
      output: {
        type: "object",
        properties: {
          started: { type: "boolean" },
          error: { type: "string" },
        },
        required: ["started"],
      },
    },
    pullStatus: {
      input: { type: "object", properties: {} },
      output: {
        type: "object",
        properties: {
          state: {
            type: "string",
            enum: ["idle", "pulling", "done", "error"],
          },
          status: { type: "string" },
          completed: { type: "number" },
          total: { type: "number" },
          error: { type: "string" },
        },
        required: ["state"],
      },
    },
    cacheGet: {
      input: {
        type: "object",
        properties: {
          prompt: { type: "string" },
          settings: { type: "string" },
          fuzzy: { type: "boolean" },
          ttl: { type: "integer", minimum: 0 },
        },
        required: ["prompt", "settings"],
      },
      output: {
        type: "object",
        properties: {
          hit: { type: "boolean" },
          prompt: { type: "string" },
          settings: { type: "string" },
          suggestions: { type: "array", items: { type: "string" } },
          notice: { type: "string" },
          model: {
            type: "object",
            properties: {
              providerID: { type: "string" },
              modelID: { type: "string" },
              variant: { type: "string" },
            },
            required: ["providerID", "modelID"],
          },
        },
        required: ["hit"],
      },
    },
    cachePut: {
      input: {
        type: "object",
        properties: {
          prompt: { type: "string" },
          settings: { type: "string" },
          suggestions: { type: "array", items: { type: "string" } },
          notice: { type: "string" },
          model: {
            type: "object",
            properties: {
              providerID: { type: "string" },
              modelID: { type: "string" },
              variant: { type: "string" },
            },
            required: ["providerID", "modelID"],
          },
        },
        required: ["prompt", "settings", "suggestions"],
      },
      output: {
        type: "object",
        properties: { stored: { type: "boolean" } },
        required: ["stored"],
      },
    },
    cacheClear: {
      input: { type: "object", properties: {} },
      output: {
        type: "object",
        properties: { cleared: { type: "boolean" } },
        required: ["cleared"],
      },
    },
    cacheStats: {
      input: { type: "object", properties: {} },
      output: {
        type: "object",
        properties: { size: { type: "integer", minimum: 0 } },
        required: ["size"],
      },
    },
    personalize: {
      input: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["preview", "apply", "reset"] },
          models: {
            type: "array",
            items: {
              type: "object",
              properties: {
                providerID: { type: "string" },
                modelID: { type: "string" },
                variant: { type: "string" },
              },
              required: ["providerID", "modelID"],
            },
          },
          model: {
            type: "object",
            properties: {
              providerID: { type: "string" },
              modelID: { type: "string" },
              variant: { type: "string" },
            },
            required: ["providerID", "modelID"],
          },
          feedbackPath: { type: "string" },
          count: { type: "integer", minimum: 1, maximum: 6 },
          epochs: { type: "integer", minimum: 1, maximum: 3 },
        },
        required: ["action"],
      },
      output: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["preview", "apply", "reset"] },
          cases: { type: "integer", minimum: 0 },
          before: { type: "number" },
          after: { type: "number" },
          current: { type: "string" },
          proposed: { type: "string" },
          diff: {
            type: "array",
            items: {
              type: "object",
              properties: {
                kind: { type: "string", enum: ["same", "added", "removed"] },
                text: { type: "string" },
              },
              required: ["kind", "text"],
            },
          },
          applied: { type: "boolean" },
          reset: { type: "boolean" },
          notice: { type: "string" },
        },
        required: ["action"],
      },
    },
  },
  events: {},
});
