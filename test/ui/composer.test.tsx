import { Command, Slot } from "@opencode/plugin/gui";
import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import plugin from "../../src/gui.tsx";

type Added = { component: unknown; props: unknown };

type Behavior = {
  container: HTMLElement;
  added: Added[];
  composerText: () => string;
  setText: ReturnType<typeof vi.fn<(value: string) => void>>;
  complete: ReturnType<typeof vi.fn>;
  run: (id: string) => void;
  dispose: () => void;
};

function createBehavior(options: Record<string, unknown> = {}): Behavior {
  const [text, setTextSignal] = createSignal("");
  const setText = vi.fn<(value: string) => void>((value) =>
    setTextSignal(value),
  );
  const complete = vi.fn(async () => ({
    suggestions: ["I received the message clearly."],
    model: { providerID: "subq", modelID: "savant" },
  }));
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
      }),
    },
    layout: { settings: vi.fn() },
    system: { openExternal: vi.fn() },
    ui,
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
    added,
    composerText: text,
    setText,
    complete,
    run,
    dispose,
  };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function text(container: HTMLElement, selector: string): string {
  return container.querySelector(selector)?.textContent ?? "";
}

describe("BetterPrompt composer", () => {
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

  it("previews the autocompleted text and puts it in the prompt box on accept", async () => {
    behavior = createBehavior();
    behavior.setText("I received the message");

    behavior.run("complete-paragraph");
    await flush();
    behavior.run("next-suggestion");

    // The window.bottom preview renders the added part as ghost text.
    expect(text(behavior.container, ".betterprompt-ghost")).toBe(" clearly.");

    behavior.container
      .querySelector<HTMLButtonElement>(".betterprompt-card")
      ?.click();
    // Applying now goes through the Accept/Discard box.
    behavior.container
      .querySelector<HTMLButtonElement>(".betterprompt-accept-yes")
      ?.click();

    // Accepting writes the full completed text into the composer.
    expect(behavior.setText).toHaveBeenCalledWith(
      "I received the message clearly.",
    );
    expect(behavior.composerText()).toBe("I received the message clearly.");
    expect(behavior.container.querySelector(".betterprompt-panel")).toBeNull();

    // Dismissing leaves the composer untouched.
    const calls = behavior.setText.mock.calls.length;
    behavior.run("complete-paragraph");
    await flush();
    behavior.run("dismiss-suggestion");
    expect(behavior.setText).toHaveBeenCalledTimes(calls);
    expect(behavior.composerText()).toBe("I received the message clearly.");
  });
});
