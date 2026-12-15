import { Command, Slot } from "@opencode/plugin/gui";
import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import plugin from "../../src/gui.tsx";

type Added = { component: unknown; props: unknown };

type RemoteEntry = {
  prompt: string;
  settings: string;
  suggestions: string[];
  model?: { providerID: string; modelID: string };
};

type Behavior = {
  container: HTMLElement;
  setText: (value: string) => void;
  text: () => string;
  complete: ReturnType<typeof vi.fn>;
  cacheGet: ReturnType<typeof vi.fn>;
  cachePut: ReturnType<typeof vi.fn>;
  cacheClear: ReturnType<typeof vi.fn>;
  remote: Map<string, RemoteEntry>;
  run: (id: string) => void;
  dispose: () => void;
};

const normalize = (text: string) => text.replace(/\r\n?/g, "\n");
const keyOf = (prompt: string, settings: string) =>
  `${settings}\u0000${normalize(prompt)}`;

function createBehavior(options: Record<string, unknown> = {}): Behavior {
  const [text, setTextSignal] = createSignal("");
  const setText = (value: string) => setTextSignal(value);
  const complete = vi.fn(async (input: { text: string }) => ({
    suggestions: [`done: ${input.text}`],
    model: { providerID: "subq", modelID: "savant" },
  }));
  const remote = new Map<string, RemoteEntry>();
  const cacheGet = vi.fn(
    async (input: { prompt: string; settings: string; fuzzy?: boolean }) => {
      const entry = remote.get(keyOf(input.prompt, input.settings));
      return entry ? { hit: true, ...entry } : { hit: false };
    },
  );
  const cachePut = vi.fn(async (entry: RemoteEntry) => {
    remote.set(keyOf(entry.prompt, entry.settings), entry);
    return { stored: true };
  });
  const cacheClear = vi.fn(async () => {
    remote.clear();
    return { cleared: true };
  });

  const added: Added[] = [];
  const composer = {
    text,
    focused: () => true,
    setText,
    focus: vi.fn(),
    model: () => ({
      providerID: "subq",
      modelID: "subq-savant-1.4",
      variant: "max",
    }),
  };
  // The host UI kit stand-ins the panel's control strip renders.
  const ui = {
    Select: (props: Record<string, unknown>) => (
      <select
        value={props.value as string}
        onChange={(event) =>
          (props.onChange as (value: string) => void)(event.currentTarget.value)
        }
      >
        {(props.options as Array<{ value: string; label: string }>).map(
          (option) => (
            <option value={option.value}>{option.label}</option>
          ),
        )}
      </select>
    ),
    Switch: (props: Record<string, unknown>) => (
      <input
        type="checkbox"
        checked={props.checked as boolean}
        onChange={(event) =>
          (props.onChange as (checked: boolean) => void)(
            event.currentTarget.checked,
          )
        }
      />
    ),
  };
  const base: Record<string, unknown> = {
    id: "betterprompt",
    options,
    add: (component: unknown, props: unknown) =>
      added.push({ component, props }),
    screen: { current: () => ({ composer }) },
    sessions: { current: () => undefined },
    client: {
      rpc: () => ({
        complete,
        correct: vi.fn(async () => undefined),
        ollama: vi.fn(async () => ({ available: false, models: [] })),
        pull: vi.fn(async () => ({ state: "idle" })),
        pullStatus: vi.fn(async () => ({ state: "idle" })),
        cacheGet,
        cachePut,
        cacheClear,
      }),
    },
    layout: { settings: vi.fn() },
    system: { openExternal: vi.fn() },
    ui,
  };
  const ctx = new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      return () => undefined;
    },
  }) as unknown as Parameters<NonNullable<typeof plugin.setup>>[0];
  plugin.setup?.(ctx);

  const slot = added.find((entry) => entry.component === Slot);
  if (!slot) throw new Error("the plugin did not register a slot");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const dispose = render(
    () => (slot.props as { render: () => unknown }).render() as never,
    container,
  );

  const run = (id: string) => {
    const entry = added.find(
      (item) =>
        item.component === Command &&
        (item.props as () => { id: string })().id === id,
    );
    if (!entry) throw new Error(`command ${id} is not registered`);
    (entry.props as () => { run: () => void })().run();
  };

  return {
    container,
    setText,
    text,
    complete,
    cacheGet,
    cachePut,
    cacheClear,
    remote,
    run,
    dispose,
  };
}

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await flush();
}

function textOf(container: HTMLElement, selector: string): string {
  return container.querySelector(selector)?.textContent ?? "";
}

describe("BetterPrompt suggestion cache", () => {
  let behavior: Behavior | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = "";
  });

  afterEach(() => {
    behavior?.dispose();
    behavior = undefined;
    vi.useRealTimers();
  });

  it("reuses the cached batch when the text is retyped, with no spinner", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");
    behavior.run("complete-word");
    await flush();
    expect(behavior.complete).toHaveBeenCalledTimes(1);
    const first = textOf(behavior.container, ".betterprompt-text");

    // A different prompt is a miss...
    behavior.setText("We fixed the login bug!");
    await flush();
    expect(behavior.complete).toHaveBeenCalledTimes(1);
    // ...and retyping the earlier text restores its batch.
    behavior.setText("We fixed the login bug");
    await flush();

    expect(behavior.complete).toHaveBeenCalledTimes(1);
    expect(textOf(behavior.container, ".betterprompt-text")).toBe(first);
    expect(
      behavior.container.querySelector(".betterprompt-spinner"),
    ).toBeNull();
    expect(behavior.container.textContent).toContain("cached");
  });

  it("reuses the batch after a deletion and retype", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");
    behavior.run("complete-word");
    await flush();
    expect(behavior.complete).toHaveBeenCalledTimes(1);

    // Backspace one character (a deletion is a prompt change too) then retype.
    behavior.setText("We fixed the login bu");
    await flush();
    behavior.setText("We fixed the login bug");
    await flush();

    expect(behavior.complete).toHaveBeenCalledTimes(1);
    expect(textOf(behavior.container, ".betterprompt-text")).toBe(
      "done: We fixed the login bug",
    );
  });

  it("undo to an earlier prompt restores its suggestions", async () => {
    behavior = createBehavior();
    behavior.setText("first prompt");
    behavior.run("complete-word");
    await flush();
    behavior.setText("second prompt");
    behavior.run("complete-word");
    await flush();
    expect(behavior.complete).toHaveBeenCalledTimes(2);
    expect(textOf(behavior.container, ".betterprompt-text")).toBe(
      "done: second prompt",
    );

    behavior.setText("first prompt");
    await flush();

    expect(behavior.complete).toHaveBeenCalledTimes(2);
    expect(textOf(behavior.container, ".betterprompt-text")).toBe(
      "done: first prompt",
    );
  });

  it("generates for a prompt that was never cached", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");
    behavior.run("complete-word");
    await flush();
    expect(behavior.complete).toHaveBeenCalledTimes(1);

    behavior.setText("We fixed the login bug again");
    await advance(1_200);

    expect(behavior.complete).toHaveBeenCalledTimes(2);
    expect(behavior.complete.mock.calls[1][0]).toMatchObject({
      text: "We fixed the login bug again",
    });
  });

  it("aborts the in-flight request when a cached batch answers", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");
    behavior.run("complete-word");
    await flush();

    const signals: AbortSignal[] = [];
    behavior.complete.mockImplementationOnce(
      (_input: unknown, options: { signal: AbortSignal }) => {
        signals.push(options.signal);
        return new Promise(() => {});
      },
    );
    behavior.setText("We fixed the login bug again");
    behavior.run("complete-word");
    await flush();
    expect(signals[0]?.aborted).toBe(false);

    // Going back to the cached prompt answers from the cache and discards
    // the request that was started for the other text.
    behavior.setText("We fixed the login bug");
    await flush();

    expect(signals[0]?.aborted).toBe(true);
    expect(textOf(behavior.container, ".betterprompt-text")).toBe(
      "done: We fixed the login bug",
    );
  });

  it("keeps memory bounded by evicting the least recently used batch", async () => {
    behavior = createBehavior({ cacheLimit: 2 });
    for (const prompt of ["one prompt", "two prompt", "three prompt"]) {
      behavior.setText(prompt);
      behavior.run("complete-word");
      await flush();
    }
    expect(behavior.complete).toHaveBeenCalledTimes(3);

    // The first prompt fell out of the two-entry LRU, so it is regenerated.
    behavior.setText("one prompt");
    await advance(1_200);
    expect(behavior.complete).toHaveBeenCalledTimes(4);

    // The most recent one is still there.
    behavior.setText("three prompt");
    await flush();
    expect(behavior.complete).toHaveBeenCalledTimes(4);
  });

  it("treats an LRU entry older than the ttl as a miss", async () => {
    behavior = createBehavior({ cacheTTL: 1_000 });
    behavior.setText("We fixed the login bug");
    behavior.run("complete-word");
    await flush();
    expect(behavior.complete).toHaveBeenCalledTimes(1);

    // Close the panel (the panel is sticky, so an empty prompt no longer does
    // it), let the entry age past the ttl, then retype: the stale entry is
    // regenerated. The text goes through a space first because setting the
    // same value again would not notify the plugin.
    behavior.run("dismiss-suggestion");
    await advance(1_200);
    behavior.setText("We fixed the login bug ");
    behavior.setText("We fixed the login bug");
    await advance(1_200);

    expect(behavior.complete).toHaveBeenCalledTimes(2);
  });

  it("clears the cache when a generation setting changes", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");
    behavior.run("complete-word");
    await flush();
    expect(behavior.complete).toHaveBeenCalledTimes(1);

    // Toggle a setting and toggle it back: the key is identical again, so
    // only the clear can make the next request a miss.
    behavior.run("toggle-terse");
    behavior.run("toggle-terse");
    expect(behavior.cacheClear).toHaveBeenCalledTimes(2);

    behavior.run("complete-word");
    await flush();

    expect(behavior.complete).toHaveBeenCalledTimes(2);
  });

  it("does not touch the sqlite store below medium effort", async () => {
    behavior = createBehavior({ cacheLimit: 1 });
    behavior.setText("first prompt");
    behavior.run("complete-word");
    await flush();
    behavior.setText("second prompt");
    behavior.run("complete-word");
    await flush();
    // The first batch is out of the one-entry LRU now.
    behavior.setText("first prompt");
    behavior.run("complete-word");
    await flush();

    expect(behavior.complete).toHaveBeenCalledTimes(3);
    expect(behavior.cacheGet).not.toHaveBeenCalled();
  });

  it("serves a sqlite hit at medium effort without a model call", async () => {
    behavior = createBehavior({ cacheLimit: 1, effort: 1 });
    behavior.setText("first prompt");
    behavior.run("complete-word");
    await flush();
    behavior.setText("second prompt");
    behavior.run("complete-word");
    await flush();
    expect(behavior.complete).toHaveBeenCalledTimes(2);
    expect(behavior.remote.size).toBe(2);

    // Out of the one-entry LRU, but the sqlite store still has it.
    behavior.setText("first prompt");
    behavior.run("complete-word");
    await flush();

    expect(behavior.complete).toHaveBeenCalledTimes(2);
    expect(behavior.cacheGet).toHaveBeenCalled();
    expect(textOf(behavior.container, ".betterprompt-text")).toBe(
      "done: first prompt",
    );
  });

  it("never serves a stored batch generated for a different prompt", async () => {
    behavior = createBehavior({ effort: 1 });
    behavior.cacheGet.mockImplementation(
      async (input: { prompt: string; settings: string }) => ({
        hit: true,
        prompt: "some other prompt",
        settings: input.settings,
        suggestions: ["stale suggestion"],
      }),
    );
    behavior.setText("We fixed the login bug");
    behavior.run("complete-word");
    await flush();

    expect(behavior.complete).toHaveBeenCalledTimes(1);
    expect(behavior.container.textContent).not.toContain("stale suggestion");
  });

  /** The ordered provider/model chain a completion call sent. */
  function chainOf(index: number): string[] {
    const input = behavior!.complete.mock.calls[index][0] as unknown as {
      models?: { providerID: string; modelID: string }[];
    };
    return (input.models ?? []).map(
      (model) => `${model.providerID}/${model.modelID}`,
    );
  }

  // A composer model that differs from the local one, so the order of the
  // outgoing chain tells paid-first from local-first.
  const twoModels = () => ({
    quickModel: "subq/quick",
    localModels: ["ollama/tiny"],
  });

  it("does not serve a locally-first batch to a confirmed paid prompt", async () => {
    behavior = createBehavior(twoModels());
    behavior.setText("We fixed the login bug");

    // Decline paid models: the request runs local-first and is cached.
    behavior.run("complete-prompt");
    await flush();
    behavior.run("dismiss-suggestion");
    await flush();
    expect(behavior.complete).toHaveBeenCalledTimes(1);
    const local = chainOf(0);
    expect(local.indexOf("ollama/tiny")).toBeLessThan(
      local.indexOf("subq/quick"),
    );

    // Confirm paid models for the same prompt: the effective chain changed,
    // so the local-first batch must not answer it.
    behavior.run("complete-prompt");
    await flush();
    behavior.run("accept-suggestion");
    await flush();

    expect(behavior.complete).toHaveBeenCalledTimes(2);
    const paid = chainOf(1);
    expect(paid.indexOf("subq/quick")).toBeLessThan(
      paid.indexOf("ollama/tiny"),
    );
  });

  it("does not serve a paid-first batch to a declined prompt", async () => {
    behavior = createBehavior(twoModels());
    behavior.setText("We fixed the login bug");

    behavior.run("complete-prompt");
    await flush();
    behavior.run("accept-suggestion");
    await flush();
    expect(behavior.complete).toHaveBeenCalledTimes(1);
    const paid = chainOf(0);
    expect(paid.indexOf("subq/quick")).toBeLessThan(
      paid.indexOf("ollama/tiny"),
    );

    behavior.run("complete-prompt");
    await flush();
    behavior.run("dismiss-suggestion");
    await flush();

    expect(behavior.complete).toHaveBeenCalledTimes(2);
    const local = chainOf(1);
    expect(local.indexOf("ollama/tiny")).toBeLessThan(
      local.indexOf("subq/quick"),
    );
  });

  it("still serves two identical prompt requests from the cache", async () => {
    behavior = createBehavior(twoModels());
    behavior.setText("We fixed the login bug");

    for (let attempt = 0; attempt < 2; attempt++) {
      behavior.run("complete-prompt");
      await flush();
      behavior.run("dismiss-suggestion");
      await flush();
    }

    // The second request hits the cache even though the model that answered
    // the first one is now the recently-preferred model: that volatile model
    // is deliberately not part of the cache key.
    expect(behavior.complete).toHaveBeenCalledTimes(1);
    expect(behavior.container.textContent).toContain("cached");
  });
});
