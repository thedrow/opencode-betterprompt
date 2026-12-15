import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Plugin } from "@opencode/plugin";
import { aspellKnows, aspellSuggester } from "./aspell";
import { autocorrectText } from "./autocorrect";
import { openCacheStore } from "./cache-store";
import {
  buildCompletionPrompt,
  DEFAULT_COMPLETION_SKILL,
  hintSuggestions,
  normalizeWordSuggestion,
  parseSuggestions,
  trailingWord,
} from "./complete";
import { compactContext, compactionThreshold } from "./compaction";
import { defaultFeedbackPath, feedbackCasesFromFile } from "./feedback";
import { buildHarperRepairPrompt, harperPass, lintHarper } from "./harper";
import { uniqueModels } from "./models";
import { ollamaModels, pullOllamaModel, type PullState } from "./ollama";
import {
  diffLines,
  limitCases,
  optimizeSkill,
  personalizedSkillPath,
} from "./optimize";
import {
  available as proselintAvailable,
  buildRepairPrompt,
  lintProse,
  polishSuggestion,
} from "./proselint";
import { defaultRejectedPath, readRejectedWords } from "./rejected";
import {
  Complete,
  type CacheGetOutput,
  type CompletionInput,
  type CorrectInput,
  type PersonalizeInput,
  type PersonalizeOutput,
} from "./rpc-def";
import {
  buildValeRepairPrompt,
  valeLinter,
  valePass,
  type ValeSettings,
  type ValeStyle,
} from "./vale";

const here = dirname(fileURLToPath(import.meta.url));

const VALE_STYLES = new Set<string>([
  "default",
  "Microsoft",
  "Google",
  "proselint",
  "write-good",
]);

/**
 * Vale settings from the plugin options, with the GUI's per-request choices
 * layered on top (`vale`, `valeConfig`, `valeStyle` in opencode.json).
 */
function valeSettings(
  options: Record<string, unknown> | undefined,
  overrides: { enabled?: boolean; config?: string; style?: string } | undefined,
): ValeSettings {
  const enabled = overrides?.enabled ?? options?.vale !== false;
  const rawConfig = overrides?.config ?? options?.valeConfig;
  const rawStyle = overrides?.style ?? options?.valeStyle;
  return {
    enabled,
    config:
      typeof rawConfig === "string" && rawConfig.trim()
        ? rawConfig.trim()
        : undefined,
    style:
      typeof rawStyle === "string" && VALE_STYLES.has(rawStyle)
        ? (rawStyle as ValeStyle)
        : undefined,
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function loadAllowList(): string[] {
  const file = join(here, "allow.txt");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter(Boolean);
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/**
 * BetterPrompt server part.
 *
 * - Autocorrects typos in the prose of user prompts before they are admitted.
 * - Serves completion requests from the desktop GUI through RPC.
 *
 * Autocorrection skips prompts that carry attachments or @mentions, because
 * rewriting the text would invalidate the mention offsets. Code blocks, inline
 * code, URLs, paths and identifiers are never touched.
 */
export default Plugin.define({
  id: "betterprompt",
  async setup(ctx) {
    const allow = [...loadAllowList(), ...stringList(ctx.options?.allow)];
    const lang =
      typeof ctx.options?.lang === "string" ? ctx.options.lang : undefined;
    const mapOnly = ctx.options?.mapOnly === true;
    // `autocorrect: false` turns off both the composer corrections and the
    // on-send pass; the GUI's Alt+A toggle only affects the composer.
    const autocorrectEnabled = ctx.options?.autocorrect !== false;
    const suggest = mapOnly ? undefined : aspellSuggester(lang);
    const ollamaUrl =
      typeof ctx.options?.ollamaUrl === "string"
        ? ctx.options.ollamaUrl.replace(/\/+$/, "")
        : "http://127.0.0.1:11434";
    // Style guide tuned by `npm run optimize` (see evals/). The shipped guide
    // is the default so the skill is live on install; override with the option.
    const completionSkill =
      typeof ctx.options?.completionSkill === "string"
        ? ctx.options.completionSkill
        : DEFAULT_COMPLETION_SKILL;
    // Model-decided context compaction for long prompts. Off by default, so
    // short prompts and existing installs keep the deterministic truncation.
    const contextCompactionEnabled = ctx.options?.contextCompaction === true;
    const contextCompactionThreshold = compactionThreshold(
      ctx.options?.contextCompactionThreshold,
    );
    // The guide learned from feedback in the settings page, kept outside the
    // plugin so it survives updates. Read at use time: applying a new preview
    // changes completions without a restart.
    const skillPath = personalizedSkillPath(process.env);
    const personalizedGuide = (): string => {
      try {
        if (!existsSync(skillPath)) return "";
        return readFileSync(skillPath, "utf8").trim();
      } catch {
        return "";
      }
    };
    const effectiveCompletionSkill = (): string => {
      const extra = personalizedGuide();
      return extra ? `${completionSkill}\n\n${extra}` : completionSkill;
    };
    // The proposal from the last preview. In memory only: applying it is a
    // second, explicit click and resetting clears it.
    let pendingPersonalization:
      | {
          current: string;
          proposed: string;
          cases: number;
          before: number;
          after: number;
        }
      | undefined;
    // Prose lint pass over full-prompt suggestions; opt out with proselint: false.
    const proselintEnabled = ctx.options?.proselint !== false;
    // Grammar pass over full-prompt suggestions; opt out with harper: false.
    const harperEnabled = ctx.options?.harper !== false;
    let pullState: PullState = { state: "idle" };
    // A disposable sqlite cache for completed suggestion batches. It holds
    // prompt text and suggestions only, never anything secret, and the file
    // can be deleted at any time; without node:sqlite the GUI keeps its LRU.
    const cacheStore = await openCacheStore({
      path:
        typeof ctx.options?.cachePath === "string"
          ? ctx.options.cachePath
          : undefined,
      project: ctx.location?.directory,
      limit: Number(ctx.options?.cacheDbLimit) || undefined,
    });

    /**
     * Words the user rejected in the desktop window. Read at use time so a
     * rejection made while the server runs applies without a restart.
     */
    const rejectedWords = () => readRejectedWords(defaultRejectedPath());

    /** Whether a session is a subagent's child, cached per session id. */
    const subagentSessions = new Map<string, boolean>();
    async function isSubagentSession(sessionID: string): Promise<boolean> {
      const known = subagentSessions.get(sessionID);
      if (known !== undefined) return known;
      try {
        const info = await ctx.session.get({ sessionID });
        const subagent = info?.parentID !== undefined;
        subagentSessions.set(sessionID, subagent);
        return subagent;
      } catch {
        // Without the session's info, correcting its prompt is still safe.
        return false;
      }
    }

    const promptHook = await ctx.session.hook("prompt", async (event) => {
      if (!autocorrectEnabled) return;
      // A subagent's prompt is written by the agent that spawned it, not the
      // user: never rewrite machine-generated text.
      if (await isSubagentSession(event.sessionID)) return;
      const prompt = event.prompt;
      if (
        prompt.files?.length ||
        prompt.agents?.length ||
        prompt.skills?.length
      )
        return;
      prompt.text = autocorrectText(prompt.text, {
        allow,
        lang,
        mapOnly,
        skip: rejectedWords(),
        suggest,
      });
    });

    const rpc = await ctx.rpc.register(Complete, {
      complete: async (input) => {
        const request = input as CompletionInput;
        if (
          !request ||
          typeof request.text !== "string" ||
          request.text.trim().length === 0
        ) {
          return { suggestions: [] };
        }
        const count = typeof request.count === "number" ? request.count : 2;
        // Completing a word that is already complete only wastes a model call.
        if (request.mode === "word") {
          const word = trailingWord(request.text);
          if (word && aspellKnows(word, lang) === true) {
            return { suggestions: [] };
          }
        }
        const candidates = uniqueModels(
          Array.isArray(request.models) && request.models.length > 0
            ? request.models
            : [request.model],
        );
        const vale = valeSettings(ctx.options, request.vale);

        const generate = async (
          text: string,
          model?: { providerID: string; modelID: string; variant?: string },
        ): Promise<string> => {
          const result = model
            ? await ctx.experimental.generate.text({
                prompt: text,
                model: {
                  id: model.modelID,
                  providerID: model.providerID,
                  variant: model.variant,
                },
              })
            : await ctx.experimental.generate.text({ prompt: text });
          return result.text;
        };

        // Model-decided context compaction: when the request is long and the
        // option is on, one bounded selection call picks what context to keep.
        // A failed, timed-out or malformed selection falls back to the
        // deterministic truncation in buildCompletionPrompt, so a completion
        // is never blocked by it.
        const requestCompaction = request.contextCompaction;
        const compactionEnabled =
          requestCompaction?.enabled ?? contextCompactionEnabled;
        const compactionLimit = compactionThreshold(
          requestCompaction?.threshold ?? contextCompactionThreshold,
        );
        let promptText = request.text;
        if (compactionEnabled && request.text.length > compactionLimit) {
          // The selection uses the same ordered model chain as the completion.
          const selectContext = async (
            selectionPrompt: string,
          ): Promise<string> => {
            const failures: string[] = [];
            for (const candidate of candidates) {
              try {
                return await generate(selectionPrompt, candidate);
              } catch (error) {
                failures.push(
                  `${candidate.providerID}/${candidate.modelID}: ${errorMessage(error)}`,
                );
              }
            }
            throw new Error(
              `No context selection model answered. ${failures.join(" | ")}`,
            );
          };
          const compacted = await compactContext({
            enabled: true,
            text: request.text,
            mode: request.mode,
            count,
            hint: typeof request.hint === "string" ? request.hint : undefined,
            threshold: compactionLimit,
            generate: selectContext,
          });
          if (compacted) promptText = compacted;
        }

        const prompt = buildCompletionPrompt({
          mode: request.mode,
          text: promptText,
          count,
          hint: typeof request.hint === "string" ? request.hint : undefined,
          terse: request.terse === true,
          skill: effectiveCompletionSkill(),
        });

        // Vale checks full-prompt completions only: word and paragraph
        // suggestions are fragments, and the pass may add one model call.
        const finish = async (
          raw: string,
          model?: { providerID: string; modelID: string; variant?: string },
        ) => {
          let suggestions = parseSuggestions(raw, count, request.text);
          suggestions = await polish(suggestions, model);
          let notice: string | undefined;
          if (vale.enabled && request.mode === "prompt" && suggestions.length) {
            try {
              const passed = await valePass(suggestions, {
                lint: valeLinter(vale),
                repair: (text, findings) =>
                  generate(buildValeRepairPrompt(text, findings), model),
                regenerate: (regeneration) => generate(regeneration, model),
              });
              suggestions = passed.suggestions;
              notice = passed.notice;
            } catch {
              // A completion never fails because of the style pass.
            }
          }
          // Harper runs after the style checks: grammar, then one bounded
          // repair per flagged suggestion. It loads its wasm lazily, so a
          // disabled or unavailable checker costs nothing.
          if (
            (request.harper?.enabled ?? harperEnabled) &&
            request.mode === "prompt" &&
            suggestions.length
          ) {
            try {
              const passed = await harperPass(suggestions, {
                lint: lintHarper,
                repair: (text, findings) =>
                  generate(buildHarperRepairPrompt(text, findings), model),
              });
              suggestions = passed.suggestions;
              notice = passed.notice ?? notice;
            } catch {
              // A completion never fails because of the grammar pass.
            }
          }
          // Word completions stay one word: models sometimes answer with a
          // paragraph, or only the tail of the word.
          if (request.mode === "word") {
            const seen = new Set<string>();
            suggestions = suggestions
              .map((suggestion) =>
                normalizeWordSuggestion(request.text, suggestion),
              )
              .filter((suggestion) => {
                if (suggestion === request.text || seen.has(suggestion))
                  return false;
                seen.add(suggestion);
                return true;
              });
          }
          return notice
            ? { suggestions, model, notice }
            : { suggestions, model };
        };

        // Prompt mode gets one prose-lint pass: a suggestion with proselint
        // findings is repaired once, and kept only if the repair has fewer
        // findings. No proselint (or no findings) means no extra model call.
        const polish = async (
          suggestions: string[],
          model?: CompletionInput["model"],
        ): Promise<string[]> => {
          if (
            (request.proselint?.enabled ?? proselintEnabled) === false ||
            request.mode !== "prompt" ||
            !proselintAvailable()
          )
            return suggestions;
          const polished: string[] = [];
          for (const suggestion of suggestions) {
            polished.push(
              await polishSuggestion(
                suggestion,
                lintProse,
                async (text, findings) => {
                  const repaired = await ctx.experimental.generate.text({
                    prompt: buildRepairPrompt(text, findings),
                    ...(model
                      ? {
                          model: {
                            id: model.modelID,
                            providerID: model.providerID,
                            variant: model.variant,
                          },
                        }
                      : {}),
                  });
                  return (
                    parseSuggestions(repaired.text, 1, text)[0] ??
                    repaired.text.trim()
                  );
                },
              ),
            );
          }
          return polished;
        };

        // Try each candidate in order. A model that is out of quota, rate
        // limited or unavailable hands its turn to the next one.
        if (candidates.length > 0) {
          const failures: string[] = [];
          for (const candidate of candidates) {
            try {
              const result = await ctx.experimental.generate.text({
                prompt,
                model: {
                  id: candidate.modelID,
                  providerID: candidate.providerID,
                  variant: candidate.variant,
                },
              });
              return await finish(result.text, candidate);
            } catch (error) {
              failures.push(
                `${candidate.providerID}/${candidate.modelID}: ${errorMessage(error)}`,
              );
            }
          }
          throw new Error(
            `Every completion model failed. ${failures.join(" | ")}`,
          );
        }

        // No model in the request: never fall back to the host's default
        // (the composer's) model here. It can be a paid model, and the
        // auto-fallback plugin may change it mid-request; BetterPrompt's
        // callers send an explicit Local -> Free -> Paid chain instead.
        throw new Error("No completion model configured.");
      },
      correct: async (input) => {
        const request = input as CorrectInput;
        if (!request || typeof request.text !== "string") return { text: "" };
        const corrected = autocorrectText(request.text, {
          allow,
          lang: typeof request.lang === "string" ? request.lang : lang,
          mapOnly: request.mapOnly ?? mapOnly,
          skip: rejectedWords(),
          suggest,
        });
        return { text: corrected };
      },
      /**
       * An instant word hint from the dictionary, shown while the model
       * batch runs. It only completes the word being typed: a word aspell
       * already knows is left alone, and candidates that do not continue it
       * are dropped by `hintSuggestions`.
       */
      hint: async (input) => {
        const request = input as { text?: unknown; lang?: unknown } | undefined;
        const text = typeof request?.text === "string" ? request.text : "";
        const hintLang =
          typeof request?.lang === "string" ? request.lang : lang;
        // aspell reports offsets per line, and only the last line can hold
        // the word being typed.
        const line = text.slice(text.lastIndexOf("\n") + 1);
        const word = trailingWord(line);
        if (!word) return { suggestions: [] };
        const suggester = mapOnly ? undefined : aspellSuggester(hintLang);
        if (!suggester || aspellKnows(word, hintLang) !== false)
          return { suggestions: [] };
        const dictionary = suggester(line).get(line.length - word.length) ?? [];
        return { suggestions: hintSuggestions(text, dictionary) };
      },
      ollama: async () => {
        const models = await ollamaModels(ollamaUrl);
        return { available: models !== undefined, models: models ?? [] };
      },
      pull: async (input) => {
        const request = input as { model?: unknown };
        const model =
          typeof request?.model === "string" ? request.model.trim() : "";
        if (!model) return { started: false, error: "model is required" };
        if (pullState.state === "pulling")
          return { started: false, error: "a download is already running" };
        pullState = { state: "pulling", status: "starting" };
        void pullOllamaModel(ollamaUrl, model, (progress) => {
          pullState = { ...pullState, ...progress };
        })
          .then(() => {
            pullState = { state: "done", status: "success" };
          })
          .catch((error) => {
            pullState = { state: "error", error: errorMessage(error) };
          });
        return { started: true };
      },
      pullStatus: async () => pullState,
      cacheGet: async (input) => {
        const request = input as {
          prompt?: unknown;
          settings?: unknown;
          fuzzy?: unknown;
          ttl?: unknown;
        };
        if (
          typeof request?.prompt !== "string" ||
          typeof request?.settings !== "string"
        )
          return { hit: false };
        const entry = cacheStore?.get(
          request.prompt,
          request.settings,
          request.fuzzy === true,
          typeof request.ttl === "number" ? request.ttl : 0,
        );
        if (!entry) return { hit: false };
        // Optional fields must be absent, not undefined: the contract
        // validator checks their type when the key is present.
        const output: CacheGetOutput = {
          hit: true,
          prompt: entry.prompt,
          settings: entry.settings,
          suggestions: entry.suggestions,
        };
        if (entry.model) output.model = entry.model;
        if (entry.notice !== undefined) output.notice = entry.notice;
        return output;
      },
      cachePut: async (input) => {
        const request = input as {
          prompt?: unknown;
          settings?: unknown;
          suggestions?: unknown;
          model?: CompletionInput["model"];
          notice?: unknown;
        };
        if (
          typeof request?.prompt !== "string" ||
          typeof request?.settings !== "string" ||
          !Array.isArray(request.suggestions)
        )
          return { stored: false };
        if (!cacheStore) return { stored: false };
        cacheStore.put({
          prompt: request.prompt,
          settings: request.settings,
          suggestions: request.suggestions.filter(
            (item): item is string => typeof item === "string",
          ),
          model: request.model,
          notice:
            typeof request.notice === "string" ? request.notice : undefined,
        });
        return { stored: true };
      },
      cacheClear: async () => {
        cacheStore?.clear();
        return { cleared: true };
      },
      cacheStats: async () => ({ size: cacheStore?.size() ?? 0 }),
      personalize: async (input): Promise<PersonalizeOutput> => {
        const request = (input ?? {}) as PersonalizeInput;
        if (request.action === "reset") {
          pendingPersonalization = undefined;
          let removed = false;
          let failed = false;
          try {
            if (existsSync(skillPath)) {
              rmSync(skillPath);
              removed = true;
            }
          } catch {
            // A read-only state directory: report it, never throw.
            failed = true;
          }
          return {
            action: "reset",
            reset: removed,
            current: "",
            proposed: "",
            notice: removed
              ? `Personalized guide removed from ${skillPath}.`
              : failed
                ? `Could not remove ${skillPath}.`
                : "No personalized guide to remove.",
          };
        }
        if (request.action === "apply") {
          if (!pendingPersonalization) {
            return {
              action: "apply",
              applied: false,
              notice: "Run a preview first: there is no pending proposal.",
            };
          }
          const proposal = pendingPersonalization;
          let applied = false;
          try {
            mkdirSync(dirname(skillPath), { recursive: true });
            writeFileSync(skillPath, `${proposal.proposed.trim()}\n`);
            applied = true;
          } catch {
            // The proposal stays pending so the user can retry after fixing
            // the directory; the notice explains the failure.
          }
          if (applied) pendingPersonalization = undefined;
          return {
            action: "apply",
            applied,
            cases: proposal.cases,
            before: proposal.before,
            after: proposal.after,
            current: proposal.current,
            proposed: proposal.proposed,
            notice: applied
              ? `Personalized guide saved to ${skillPath}. New completions use it now.`
              : `Could not write ${skillPath}.`,
          };
        }

        // Preview: learn from the feedback log only. The static eval cases
        // are not shipped with the plugin.
        const feedbackPath =
          request.feedbackPath?.trim() ||
          (typeof ctx.options?.feedbackPath === "string"
            ? ctx.options.feedbackPath.trim()
            : "") ||
          defaultFeedbackPath();
        const cases = limitCases(feedbackCasesFromFile(feedbackPath));
        if (cases.length === 0) {
          return {
            action: "preview",
            cases: 0,
            notice: `No feedback yet at ${feedbackPath}. Use completions first, then personalize.`,
          };
        }
        const candidates = uniqueModels(
          Array.isArray(request.models) && request.models.length > 0
            ? request.models
            : [request.model],
        );
        if (candidates.length === 0)
          throw new Error("No completion model configured.");
        const count = Math.max(1, Math.min(3, Math.trunc(request.count ?? 2)));
        const epochs = Math.max(
          1,
          Math.min(3, Math.trunc(request.epochs ?? 1)),
        );
        // One model call per prompt, trying the caller's chain in order so an
        // exhausted free model hands its turn to the next candidate.
        const generate = async (prompt: string): Promise<string> => {
          const failures: string[] = [];
          for (const candidate of candidates) {
            try {
              const result = await ctx.experimental.generate.text({
                prompt,
                model: {
                  id: candidate.modelID,
                  providerID: candidate.providerID,
                  variant: candidate.variant,
                },
              });
              return result.text;
            } catch (error) {
              failures.push(
                `${candidate.providerID}/${candidate.modelID}: ${errorMessage(error)}`,
              );
            }
          }
          throw new Error(
            `Every personalization model failed. ${failures.join(" | ")}`,
          );
        };
        const current = personalizedGuide();
        // A failed preview must not leave an older proposal applicable.
        pendingPersonalization = undefined;
        try {
          const result = await optimizeSkill({
            cases,
            skill: current,
            generate,
            count,
            epochs,
            // Score the guide as completions will see it: the base skill
            // followed by the personalized extra.
            promptFor: (item, guide) =>
              buildCompletionPrompt({
                mode: item.mode,
                text: item.text,
                count,
                skill: guide
                  ? `${completionSkill}\n\n${guide}`
                  : completionSkill,
              }),
          });
          const proposed = result.skill;
          pendingPersonalization = {
            current,
            proposed,
            cases: cases.length,
            before: result.baseline,
            after: result.best,
          };
          const output: PersonalizeOutput = {
            action: "preview",
            cases: cases.length,
            before: result.baseline,
            after: result.best,
            current,
            proposed,
            diff: diffLines(current, proposed),
          };
          if (proposed === current) {
            output.notice =
              "No improving edit was found; the guide is unchanged.";
          }
          return output;
        } catch (error) {
          return {
            action: "preview",
            cases: cases.length,
            current,
            notice: `Personalization stopped: ${errorMessage(error)}`,
          };
        }
      },
    });

    return async () => {
      await rpc.dispose();
      await promptHook.dispose();
      cacheStore?.close();
    };
  },
});
