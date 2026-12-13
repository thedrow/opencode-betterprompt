import { Command, Slot } from "@opencode/plugin/gui";
import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import plugin from "../../src/gui.tsx";

type Added = { component: unknown; props: unknown };

type Composer = {
  text: () => string;
  focused: () => boolean;
  setText: (value: string) => void;
  focus: () => void;
  model: () => { providerID: string; modelID: string; variant?: string };
};

type Chat = { key: string; composer: Composer };

type Behavior = {
  container: HTMLElement;
  complete: ReturnType<typeof vi.fn>;
  setText: (value: string) => void;
  switchChat: () => void;
  run: (id: string) => void;
  dispose: () => void;
};

function chat(key: string): Chat {
  const [text, setText] = createSignal("");
  return {
    key,
    composer: {
      text,
      focused: () => true,
      setText: (value: string) => setText(value),
      focus: vi.fn(),
      model: () => ({
        providerID: "subq",
        modelID: "subq-savant-1.4",
        variant: "max",
      }),
    },
  };
}

function createBehavior(options: Record<string, unknown> = {}): Behavior {
  let current = chat("chat-a");
  // The host keeps one screen mounted while the route moves between chats:
  // only the routed session key is reactive, the composer follows the route.
  const [route, setRoute] = createSignal(current.key);
  const complete = vi.fn(async () => ({
    suggestions: ["We fixed the login bug by retrying the request."],
    model: { providerID: "subq", modelID: "savant" },
  }));
  const added: Added[] = [];
  const screen = {
    get composer() {
      return current.composer;
    },
  };
  const base: Record<string, unknown> = {
    id: "betterprompt",
    options,
    add: (component: unknown, props: unknown) =>
      added.push({ component, props }),
    screen: { current: () => screen },
    sessions: { current: () => ({ key: route() }) },
    client: {
      rpc: () => ({
        complete,
        correct: vi.fn(async () => undefined),
        ollama: vi.fn(async () => ({ available: false, models: [] })),
        pull: vi.fn(async () => ({ state: "idle" })),
      }),
    },
    layout: { settings: vi.fn() },
    system: { openExternal: vi.fn() },
  };
  // Any other host API the setup touches becomes a harmless stub.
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
    complete,
    setText: (value: string) => current.composer.setText(value),
    switchChat: () => {
      current = chat("chat-b");
      setRoute(current.key);
    },
    run,
    dispose,
  };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await flush();
}

describe("BetterPrompt chat switching", () => {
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

  it("suggests again in a new chat", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");
    await advance(900);
    expect(behavior.complete).toHaveBeenCalledTimes(1);

    behavior.switchChat();
    await flush();
    expect(behavior.container.querySelector(".betterprompt-panel")).toBeNull();

    behavior.setText("Hello world again");
    await advance(900);

    expect(behavior.complete).toHaveBeenCalledTimes(2);
    expect((behavior.complete.mock.calls[1] as unknown[])[0]).toMatchObject({
      mode: "word",
      text: "Hello world again",
    });
  });

  it("cancels the previous chat's request when switching", async () => {
    const signals: AbortSignal[] = [];
    behavior = createBehavior();
    behavior.complete.mockImplementation(
      (_input: unknown, options: { signal: AbortSignal }) => {
        signals.push(options.signal);
        return new Promise(() => {});
      },
    );

    behavior.setText("We fixed the login bug");
    await advance(900);
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    behavior.switchChat();
    await flush();
    expect(signals[0].aborted).toBe(true);
    expect(behavior.container.querySelector(".betterprompt-panel")).toBeNull();

    behavior.setText("Hello world again");
    await advance(900);
    expect(signals).toHaveLength(2);
  });
});
