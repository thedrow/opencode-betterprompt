import {
  Command,
  ComposerPill,
  SettingsPage,
  Slot,
} from "@opencode/plugin/gui";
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

type CommandItem = { id: string; title?: string; run: () => void };

type Pill = {
  label: string;
  tone?: string;
  rows?: Array<{
    label: string;
    detail?: string;
    tone?: string;
    run?: () => void;
  }>;
};

type Behavior = {
  container: HTMLElement;
  complete: ReturnType<typeof vi.fn>;
  setText: (value: string) => void;
  switchChat: (key?: string) => void;
  run: (id: string) => void;
  command: (id: string) => CommandItem;
  pill: () => Pill;
  renderSettings: () => HTMLElement;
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

type SettingsProps = Record<string, unknown>;

/** Minimal stand-ins for the host's settings components. */
function settingsUi() {
  return {
    SettingsLayout: (props: SettingsProps) => (
      <div class="ui-layout">{props.children as never}</div>
    ),
    SettingsSection: (props: SettingsProps) => (
      <section class="ui-section">{props.children as never}</section>
    ),
    SettingsRow: (props: SettingsProps) => (
      <div class="ui-row" data-id={props.id as string}>
        {props.children as never}
      </div>
    ),
    Button: (props: SettingsProps) => (
      <button
        type="button"
        disabled={props.disabled as boolean}
        onClick={props.onClick as (event: MouseEvent) => void}
      >
        {props.children as never}
      </button>
    ),
    Switch: (props: SettingsProps) => (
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
    TextInput: (props: SettingsProps) => (
      <input
        value={props.value as string}
        onInput={(event) =>
          (props.onInput as (value: string) => void)(event.currentTarget.value)
        }
      />
    ),
    Select: (props: SettingsProps) => (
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
  };
}

function createBehavior(options: Record<string, unknown> = {}): Behavior {
  const chats = new Map<string, Chat>([["chat-a", chat("chat-a")]]);
  let current = chats.get("chat-a") as Chat;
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
    ui: settingsUi(),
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

  const command = (id: string): CommandItem => {
    const entry = added.find(
      (item) =>
        item.component === Command &&
        (item.props as () => CommandItem)().id === id,
    );
    if (!entry) throw new Error(`command ${id} is not registered`);
    return (entry.props as () => CommandItem)();
  };

  const run = (id: string) => command(id).run();

  const extraDisposers: Array<() => void> = [];
  const renderSettings = (): HTMLElement => {
    const entry = added.find((item) => item.component === SettingsPage);
    if (!entry)
      throw new Error("the plugin did not register the settings page");
    const page = entry.props as {
      render: (input: { target?: string }) => unknown;
    };
    const target = document.createElement("div");
    document.body.appendChild(target);
    extraDisposers.push(
      render(() => page.render({}) as never, target) as () => void,
    );
    return target;
  };

  const pill = (): Pill => {
    const entry = added.find((item) => item.component === ComposerPill);
    if (!entry) throw new Error("the plugin did not register the effort pill");
    return (
      entry.props as {
        show: (input: { session: { key: string } }) => Pill;
      }
    ).show({ session: { key: route() } });
  };

  return {
    container,
    complete,
    setText: (value: string) => current.composer.setText(value),
    switchChat: (key = "chat-b") => {
      if (!chats.has(key)) chats.set(key, chat(key));
      current = chats.get(key) as Chat;
      setRoute(current.key);
    },
    run,
    command,
    pill,
    renderSettings,
    dispose: () => {
      dispose();
      for (const disposeExtra of extraDisposers) disposeExtra();
    },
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

  it("keeps a separate effort level per chat", () => {
    behavior = createBehavior();
    expect(behavior.pill().label).toBe("low");

    behavior.run("increase-effort");
    expect(behavior.pill().label).toBe("medium");

    // A chat that has never been seen starts at the default.
    behavior.switchChat();
    expect(behavior.pill().label).toBe("low");
    behavior.run("increase-effort");
    behavior.run("increase-effort");
    expect(behavior.pill().label).toBe("high · paid");

    // Going back shows the first chat's own level.
    behavior.switchChat("chat-a");
    expect(behavior.pill().label).toBe("medium");
  });

  it("starts a new chat at the configured default effort", () => {
    behavior = createBehavior({ effort: "medium" });
    expect(behavior.pill().label).toBe("medium");

    behavior.run("increase-effort");
    expect(behavior.pill().label).toBe("high · paid");

    behavior.switchChat();
    expect(behavior.pill().label).toBe("medium");
  });

  it("keeps every toggle per chat and restores them when switching back", () => {
    behavior = createBehavior();
    // Chat A flips several toggles through the hotkeys.
    behavior.run("toggle-terse");
    behavior.run("toggle-continuous");
    behavior.run("toggle-combine-paid");
    // Continuous mode reasons more, so it also moved effort to medium.
    expect(behavior.pill().label).toBe("medium · terse");
    expect(behavior.command("toggle-continuous").title).toBe(
      "Turn off continuous mode",
    );
    expect(behavior.command("toggle-combine-paid").title).toBe(
      "Turn off paid models for combining",
    );

    // Chat B has never been seen: it starts from the configured defaults.
    behavior.switchChat();
    expect(behavior.pill().label).toBe("low");
    expect(behavior.command("toggle-continuous").title).toBe(
      "Turn on continuous mode",
    );
    expect(behavior.command("toggle-combine-paid").title).toBe(
      "Turn on paid models for combining",
    );

    // Going back to A restores everything it flipped.
    behavior.switchChat("chat-a");
    expect(behavior.pill().label).toBe("medium · terse");
    expect(behavior.command("toggle-continuous").title).toBe(
      "Turn off continuous mode",
    );
    expect(behavior.command("toggle-combine-paid").title).toBe(
      "Turn off paid models for combining",
    );
  });

  it("starts a brand-new chat from the configured defaults", () => {
    behavior = createBehavior({ terse: true, combinePaid: true });
    expect(behavior.pill().label).toBe("low · terse");

    // Chat A turns the defaults off...
    behavior.run("toggle-terse");
    behavior.run("toggle-combine-paid");
    expect(behavior.pill().label).toBe("low");
    expect(behavior.command("toggle-combine-paid").title).toBe(
      "Turn on paid models for combining",
    );

    // ...but a chat that has never been seen still gets the defaults.
    behavior.switchChat();
    expect(behavior.pill().label).toBe("low · terse");
    expect(behavior.command("toggle-combine-paid").title).toBe(
      "Turn off paid models for combining",
    );
  });

  it("routes the settings switch, the hotkey and the pill through one store", () => {
    behavior = createBehavior();
    const settings = behavior.renderSettings();

    // The settings switch turns continuous on for chat A.
    const continuousSwitch = settings.querySelector<HTMLInputElement>(
      '[data-id="continuous"] input[type="checkbox"]',
    );
    if (!continuousSwitch)
      throw new Error("the continuous switch did not render");
    expect(continuousSwitch.checked).toBe(false);
    continuousSwitch.checked = true;
    continuousSwitch.dispatchEvent(new Event("change", { bubbles: true }));
    expect(behavior.command("toggle-continuous").title).toBe(
      "Turn off continuous mode",
    );

    // The hotkey flips the same value back off.
    behavior.run("toggle-continuous");
    expect(continuousSwitch.checked).toBe(false);
    expect(behavior.command("toggle-continuous").title).toBe(
      "Turn on continuous mode",
    );

    // The pill's dropdown rows write effort to the same store.
    behavior
      .pill()
      .rows?.find((row) => row.label === "high")
      ?.run?.();
    expect(behavior.pill().label).toBe("high · paid");

    // Chat B sees none of it.
    behavior.switchChat();
    expect(behavior.pill().label).toBe("low");
    expect(behavior.command("toggle-continuous").title).toBe(
      "Turn on continuous mode",
    );
  });
});
