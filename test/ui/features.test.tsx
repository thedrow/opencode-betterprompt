import {
  Command,
  ComposerPill,
  SettingsPage,
  Slot,
  Style,
} from "@opencode/plugin/gui";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import plugin, { errorText } from "../../src/gui.tsx";
import { HOTKEYS } from "../../src/hotkeys.ts";
import { polishSuggestion, type Finding } from "../../src/proselint.ts";

type Added = { component: unknown; props: unknown };

type CommandItem = {
  id: string;
  title?: string;
  bind?: string;
  enabled?: boolean;
  hidden?: boolean;
  run: () => void;
};

type Pill = {
  label: string;
  title: string;
  icon: string;
  tone?: string;
  rows?: Array<{
    id: string;
    label: string;
    detail?: string;
    tone?: string;
    run?(): void;
  }>;
};

type Mock = ReturnType<typeof vi.fn>;

type Behavior = {
  container: HTMLElement;
  added: Added[];
  setText: Mock & ((value: string) => void);
  text: () => string;
  /** The composer's focus call: the prompt box gives focus back through it. */
  focus: Mock;
  /** The composer's send call: the prompt box must never use it. */
  send: Mock;
  press: (
    key: string,
    init?: KeyboardEventInit,
    target?: EventTarget,
  ) => KeyboardEvent;
  setFocused: (focused: boolean) => void;
  setActiveElement: (element: Element | undefined) => void;
  complete: Mock;
  correct: Mock;
  hint: Mock;
  ollama: Mock;
  pull: Mock;
  pullStatus: Mock;
  cacheGet: Mock;
  cachePut: Mock;
  cacheClear: Mock;
  cacheStats: Mock;
  personalize: Mock;
  settings: Mock;
  openExternal: Mock;
  command: (id: string) => CommandItem;
  run: (id: string) => void;
  pill: () => Pill;
  renderSettings: () => HTMLElement;
  dispose: () => void;
};

// Built at runtime so the repository's spell checker leaves the fixtures alone.
const TYPO_THE = "t" + "eh";
const TYPO_RECEIVE = "rec" + "ieve";

type SettingsProps = Record<string, unknown>;

/** Host state a test can mount: the routed session, its parent, its messages. */
type HostOptions = {
  /** Mount a routed session; `parentID` makes it a subagent's child session. */
  session?: { parentID?: string };
  /** Synced session messages, oldest first, as the host exposes them. */
  messages?: Array<Record<string, unknown>>;
};

/** Minimal stand-ins for the host's settings components. */
function settingsUi() {
  return {
    SettingsLayout: (props: SettingsProps) => (
      <div class="ui-layout">
        <h1>{props.title as string}</h1>
        <p>{props.description as string}</p>
        <div class="ui-actions">{props.actions as never}</div>
        {props.children as never}
      </div>
    ),
    SettingsSection: (props: SettingsProps) => (
      <section class="ui-section">
        <h2>{props.title as string}</h2>
        {props.children as never}
      </section>
    ),
    SettingsRow: (props: SettingsProps) => (
      <div class="ui-row" data-id={props.id as string}>
        <div class="ui-row-title">{props.title as string}</div>
        <div class="ui-row-description">{props.description as string}</div>
        <div class="ui-row-control">{props.children as never}</div>
      </div>
    ),
    Button: (props: SettingsProps) => (
      <button
        type="button"
        class={props.class as string}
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
        placeholder={props.placeholder as string}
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

function createBehavior(
  options: Record<string, unknown> = {},
  composerModel: () => {
    providerID: string;
    modelID: string;
    variant?: string;
  } = () => ({
    providerID: "subq",
    modelID: "subq-savant-1.4",
    variant: "max",
  }),
  host: HostOptions = {},
): Behavior {
  const [text, setTextSignal] = createSignal("");
  const setText = vi.fn((value: string) => setTextSignal(value));
  const settings = vi.fn();
  const openExternal = vi.fn();
  const complete = vi.fn(async () => ({
    suggestions: ["We fixed the login bug by retrying the request."],
    model: { providerID: "subq", modelID: "savant" },
  }));
  const correct = vi.fn(async () => undefined);
  const hint = vi.fn(async () => ({ suggestions: [] }));
  const ollama = vi.fn(async () => ({ available: false, models: [] }));
  const pull = vi.fn(async () => ({ started: true }));
  const pullStatus = vi.fn(async () => ({ state: "idle" }));
  const cacheGet = vi.fn(async () => ({ hit: false }));
  const cachePut = vi.fn(async () => ({ stored: true }));
  const cacheClear = vi.fn(async () => ({ cleared: true }));
  const cacheStats = vi.fn(async () => ({ size: 0 }));
  const personalize = vi.fn(async () => ({
    action: "preview",
    cases: 0,
    notice: "No feedback yet",
  }));

  const added: Added[] = [];
  const [focused, setFocused] = createSignal(true);
  const composer = {
    text,
    focused,
    setText,
    focus: vi.fn(),
    send: vi.fn(),
    model: composerModel,
  };
  // The routed session the host mounts, when a test asks for one. Its synced
  // session data reports the parent, as the real host does for subagents.
  const sessionID = "ses_root";
  const routed = host.session
    ? {
        key: `server\n${sessionID}`,
        id: sessionID,
        tab: "tab",
        server: { id: "server" },
        pending: false,
        location: undefined,
      }
    : undefined;
  const sessionData = {
    session: {
      root: (id: string) =>
        host.session?.parentID !== undefined && id === sessionID
          ? host.session.parentID
          : id,
      message: { list: () => host.messages ?? [] },
    },
  };
  const base: Record<string, unknown> = {
    id: "betterprompt",
    options,
    add: (component: unknown, props: unknown) =>
      added.push({ component, props }),
    screen: { current: () => ({ composer }) },
    sessions: { current: () => routed },
    servers: {
      get: (id: string) =>
        id === "server" ? { id, data: sessionData } : undefined,
    },
    client: {
      rpc: () => ({
        complete,
        correct,
        hint,
        ollama,
        pull,
        pullStatus,
        cacheGet,
        cachePut,
        cacheClear,
        cacheStats,
        personalize,
      }),
    },
    layout: { settings },
    system: { openExternal },
    ui: settingsUi(),
  };
  // Any other host API the setup touches becomes a harmless stub.
  const ctx = new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      return () => undefined;
    },
  }) as unknown as Parameters<NonNullable<typeof plugin.setup>>[0];
  const cleanup = plugin.setup?.(ctx) as unknown as (() => void) | undefined;

  const slot = added.find((entry) => entry.component === Slot);
  if (!slot) throw new Error("the plugin did not register a slot");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const disposeRender = render(
    () => (slot.props as { render: () => unknown }).render() as never,
    container,
  );

  const extraDisposers: Array<() => void> = [];

  const entryFor = (component: unknown) => {
    const entry = added.find((item) => item.component === component);
    if (!entry) throw new Error(`nothing registered for ${String(component)}`);
    return entry;
  };

  const command = (id: string): CommandItem => {
    const entry = added.find(
      (item) =>
        item.component === Command &&
        (item.props as () => CommandItem)().id === id,
    );
    if (!entry) throw new Error(`command ${id} is not registered`);
    return (entry.props as () => CommandItem)();
  };

  const press = (
    key: string,
    init: KeyboardEventInit = {},
    target: EventTarget = document,
  ) => {
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    target.dispatchEvent(event);
    return event;
  };

  // happy-dom does not move focus on element.focus(), so tests that model the
  // prompt editor owning focus install it as document.activeElement by hand.
  const setActiveElement = (element: Element | undefined) => {
    Object.defineProperty(document, "activeElement", {
      configurable: true,
      get: () => element ?? null,
    });
  };

  const pill = (): Pill =>
    (
      entryFor(ComposerPill).props as {
        show: () => Pill;
      }
    ).show();

  const renderSettings = (): HTMLElement => {
    const page = entryFor(SettingsPage).props as {
      render: (input: { target?: string }) => unknown;
    };
    const target = document.createElement("div");
    document.body.appendChild(target);
    extraDisposers.push(
      render(() => page.render({}) as never, target) as () => void,
    );
    return target;
  };

  return {
    container,
    added,
    setText,
    text,
    focus: composer.focus,
    send: composer.send,
    press,
    setFocused,
    setActiveElement,
    complete,
    correct,
    hint,
    ollama,
    pull,
    pullStatus,
    cacheGet,
    cachePut,
    cacheClear,
    cacheStats,
    personalize,
    settings,
    openExternal,
    command,
    run: (id: string) => command(id).run(),
    pill,
    renderSettings,
    dispose: () => {
      disposeRender();
      for (const dispose of extraDisposers) dispose();
      cleanup?.();
    },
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

function keys(
  models: Array<{ providerID: string; modelID: string }>,
): string[] {
  return models.map((model) => `${model.providerID}/${model.modelID}`);
}

function button(container: HTMLElement, label: string | RegExp) {
  return [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (element) =>
      typeof label === "string"
        ? element.textContent?.trim() === label
        : label.test(element.textContent ?? ""),
  );
}

/**
 * Accept the active suggestion through the Accept/Discard box: pick the first
 * card (a fresh batch starts with none active), Enter opens the box, Enter
 * again applies it.
 */
function accept(current: Behavior) {
  current.run("next-suggestion");
  current.run("accept-suggestion");
  current.run("accept-suggestion");
}

describe("BetterPrompt features", () => {
  let behavior: Behavior | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = "";
  });

  afterEach(() => {
    behavior?.dispose();
    behavior = undefined;
    delete (document as unknown as Record<string, unknown>).activeElement;
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  describe("autocorrect through the document keydown listener", () => {
    let stateDir: string;
    const previousState = process.env.XDG_STATE_HOME;

    beforeEach(() => {
      stateDir = mkdtempSync(join(tmpdir(), "betterprompt-ui-rejected-"));
      process.env.XDG_STATE_HOME = stateDir;
    });

    afterEach(() => {
      if (previousState === undefined) delete process.env.XDG_STATE_HOME;
      else process.env.XDG_STATE_HOME = previousState;
      rmSync(stateDir, { recursive: true, force: true });
    });

    const rejectedFile = () => join(stateDir, "betterprompt", "rejected.txt");

    it("corrects a mapped typo when space is typed", () => {
      behavior = createBehavior();
      behavior.setText(TYPO_THE);

      const event = behavior.press(" ");

      expect(behavior.setText).toHaveBeenCalledWith("the ");
      expect(event.defaultPrevented).toBe(true);
    });

    it("corrects on punctuation", () => {
      behavior = createBehavior();
      behavior.setText(TYPO_RECEIVE);

      behavior.press(".");

      expect(behavior.setText).toHaveBeenCalledWith("receive.");
    });

    it("does not correct from a text field that does not hold the composer text", () => {
      behavior = createBehavior();
      behavior.setFocused(false);
      behavior.setText("We fixed the login bug");
      const input = document.createElement("input");
      input.value = "unrelated search";
      document.body.appendChild(input);
      behavior.setActiveElement(input);
      behavior.setText.mockClear();

      behavior.press(" ");

      expect(behavior.setText).not.toHaveBeenCalled();
    });

    it("does not correct when the caret is not at the end", () => {
      behavior = createBehavior();
      const editor = document.createElement("textarea");
      editor.value = "the foo";
      document.body.appendChild(editor);
      editor.selectionStart = 3;
      editor.selectionEnd = 3;
      // happy-dom does not move focus on `focus()`, so the caret position is
      // only visible to the plugin through `document.activeElement`.
      Object.defineProperty(document, "activeElement", {
        configurable: true,
        get: () => editor,
      });
      behavior.setText("the foo");
      behavior.setText.mockClear();

      behavior.press(" ");
      delete (document as unknown as Record<string, unknown>).activeElement;

      expect(behavior.setText).not.toHaveBeenCalled();
    });

    it("corrects when the caret is at the end of a contenteditable editor", () => {
      behavior = createBehavior();
      const editor = document.createElement("div");
      editor.contentEditable = "true";
      editor.textContent = TYPO_THE;
      document.body.appendChild(editor);
      behavior.setActiveElement(editor);
      // The caret of a contenteditable sits inside its text node, not on the
      // element boundary the way a naive end-of-editor comparison expects.
      const node = editor.firstChild as Text;
      const range = document.createRange();
      range.setStart(node, TYPO_THE.length);
      range.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      behavior.setText(TYPO_THE);
      behavior.setText.mockClear();

      behavior.press(" ");

      expect(behavior.setText).toHaveBeenCalledWith("the ");
    });

    it("leaves a protected URL alone", async () => {
      behavior = createBehavior();
      behavior.setText("see https://example.com/teh");
      behavior.setText.mockClear();

      behavior.press(" ");
      await flush();

      expect(behavior.setText).not.toHaveBeenCalled();
    });

    it("leaves text that already ends in whitespace alone", () => {
      behavior = createBehavior();
      behavior.setText("the ");
      behavior.setText.mockClear();

      behavior.press(" ");

      expect(behavior.setText).not.toHaveBeenCalled();
    });

    it("applies a server correction when the typo map has no answer", async () => {
      behavior = createBehavior();
      behavior.correct.mockResolvedValue({ text: "zebra repaired" });
      behavior.setText("zebra blorpt");

      behavior.press(" ");
      await flush();

      expect(behavior.correct).toHaveBeenCalledWith({
        text: "zebra blorpt",
        lang: undefined,
        mapOnly: false,
        enabled: true,
      });
      expect(behavior.setText).toHaveBeenCalledWith("zebra repaired");
    });

    it("asks the server about a word only once", async () => {
      behavior = createBehavior();
      behavior.correct.mockResolvedValue({ text: "zebra repaired" });
      behavior.setText("zebra blorpt");
      behavior.press(" ");
      await flush();

      behavior.setText.mockClear();
      behavior.setText("zebra blorpt");
      behavior.setText.mockClear();
      behavior.press(" ");
      await flush();

      expect(behavior.correct).toHaveBeenCalledTimes(1);
      expect(behavior.setText).toHaveBeenCalledWith("zebra repaired");
    });

    it("drops a server correction when the text changed meanwhile", async () => {
      behavior = createBehavior();
      let resolveCorrect!: (value: { text: string } | undefined) => void;
      behavior.correct.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveCorrect = resolve;
          }),
      );
      behavior.setText("zebra blorpt");
      behavior.press(" ");

      behavior.setText("zebra other");
      resolveCorrect({ text: "zebra repaired" });
      await flush();

      expect(behavior.setText).not.toHaveBeenCalledWith("zebra repaired");
    });

    it("shows the autocorrect state in the pill and the panel chip", async () => {
      behavior = createBehavior();
      expect(behavior.pill().label).toBe("low");
      expect(behavior.pill().title).toContain("Autocorrect on");

      behavior.run("toggle-autocorrect");
      expect(behavior.pill().label).toBe("low · autocorrect off");
      expect(behavior.pill().title).toContain("Autocorrect off");
      expect(textOf(behavior.container, ".betterprompt-notice")).toContain(
        "Autocorrect off",
      );

      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();

      const chip = behavior.container.querySelector(
        ".betterprompt-autocorrect",
      );
      expect(chip?.textContent).toContain("Autocorrect off");
      expect(chip?.classList.contains("betterprompt-autocorrect-off")).toBe(
        true,
      );
    });

    it("reads autocorrect: false from the plugin options", () => {
      behavior = createBehavior({ autocorrect: false });
      expect(behavior.pill().label).toContain("autocorrect off");

      behavior.setText(TYPO_THE);
      behavior.setText.mockClear();
      behavior.press(" ");

      expect(behavior.setText).not.toHaveBeenCalled();
    });

    it("turns autocorrect off and on with the Alt+A command", () => {
      behavior = createBehavior();
      expect(behavior.command("toggle-autocorrect").bind).toBe("alt+a");

      behavior.run("toggle-autocorrect");
      behavior.setText(TYPO_THE);
      behavior.setText.mockClear();
      behavior.press(" ");
      expect(behavior.setText).not.toHaveBeenCalled();

      behavior.run("toggle-autocorrect");
      behavior.press(" ");
      expect(behavior.setText).toHaveBeenCalledWith("the ");
    });

    it("stays off through the settings switch until it is turned back on", async () => {
      behavior = createBehavior();
      const settings = behavior.renderSettings();
      await flush();

      const toggle = settings.querySelector<HTMLInputElement>(
        '[data-id="autocorrect"] input[type="checkbox"]',
      );
      expect(toggle?.checked).toBe(true);
      if (!toggle) throw new Error("the autocorrect switch did not render");
      toggle.checked = false;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
      expect(behavior.pill().label).toContain("autocorrect off");

      behavior.setText(TYPO_THE);
      behavior.setText.mockClear();
      behavior.correct.mockClear();
      behavior.press(" ");
      expect(behavior.setText).not.toHaveBeenCalled();
      expect(behavior.correct).not.toHaveBeenCalled();
      expect(behavior.container.querySelector(".betterprompt-fix")).toBeNull();

      toggle.checked = true;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
      behavior.setText(TYPO_THE);
      behavior.press(" ");
      expect(behavior.setText).toHaveBeenLastCalledWith("the ");
    });

    it("keeps autocorrect: false off when the switch turns it on and off", async () => {
      behavior = createBehavior({ autocorrect: false });
      const settings = behavior.renderSettings();
      await flush();

      const toggle = settings.querySelector<HTMLInputElement>(
        '[data-id="autocorrect"] input[type="checkbox"]',
      );
      expect(toggle?.checked).toBe(false);
      if (!toggle) throw new Error("the autocorrect switch did not render");

      toggle.checked = true;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
      behavior.setText(TYPO_THE);
      behavior.press(" ");
      expect(behavior.setText).toHaveBeenLastCalledWith("the ");

      toggle.checked = false;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
      behavior.setText(TYPO_THE);
      behavior.setText.mockClear();
      behavior.correct.mockClear();
      behavior.press(" ");
      expect(behavior.setText).not.toHaveBeenCalled();
      expect(behavior.correct).not.toHaveBeenCalled();
      expect(behavior.container.querySelector(".betterprompt-fix")).toBeNull();
    });

    it("drops a server correction that arrives after autocorrect is turned off", async () => {
      behavior = createBehavior();
      let resolveCorrect!: (value: { text: string } | undefined) => void;
      behavior.correct.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveCorrect = resolve;
          }),
      );
      behavior.setText("zebra blorpt");
      behavior.press(" ");
      expect(behavior.correct).toHaveBeenCalledTimes(1);

      behavior.run("toggle-autocorrect");
      resolveCorrect({ text: "zebra repaired" });
      await flush();

      expect(behavior.setText).not.toHaveBeenCalledWith("zebra repaired");
      expect(behavior.container.querySelector(".betterprompt-fix")).toBeNull();
    });

    it("hides the correction notice when autocorrect is turned off", () => {
      behavior = createBehavior();
      behavior.setText(TYPO_THE);
      behavior.press(" ");
      expect(
        behavior.container.querySelector(".betterprompt-fix"),
      ).not.toBeNull();

      behavior.run("toggle-autocorrect");

      expect(behavior.container.querySelector(".betterprompt-fix")).toBeNull();
    });

    it("restores what was typed on Backspace right after a correction", () => {
      behavior = createBehavior();
      behavior.setText(TYPO_THE);
      behavior.press(" ");
      expect(behavior.setText).toHaveBeenLastCalledWith("the ");

      const event = behavior.press("Backspace");

      expect(event.defaultPrevented).toBe(true);
      expect(behavior.setText).toHaveBeenLastCalledWith(TYPO_THE);
    });

    it("restores what was typed on Ctrl+Z right after a correction", () => {
      behavior = createBehavior();
      behavior.setText(TYPO_RECEIVE);
      behavior.press(".");
      expect(behavior.setText).toHaveBeenLastCalledWith("receive.");

      const event = behavior.press("z", { ctrlKey: true });

      expect(event.defaultPrevented).toBe(true);
      expect(behavior.setText).toHaveBeenLastCalledWith(TYPO_RECEIVE);
    });

    it("leaves an undone word alone but still corrects other words", () => {
      behavior = createBehavior();
      behavior.setText(TYPO_THE);
      behavior.press(" ");
      behavior.press("Backspace");
      behavior.setText.mockClear();

      // The same word is suppressed for the session.
      behavior.press(" ");
      expect(behavior.setText).not.toHaveBeenCalled();

      // Other words are still corrected.
      behavior.setText("I saw " + TYPO_RECEIVE);
      behavior.press(".");
      expect(behavior.setText).toHaveBeenLastCalledWith("I saw receive.");
    });

    it("persists a word undone with Backspace to the rejected file", () => {
      behavior = createBehavior();
      behavior.setText(TYPO_THE);
      behavior.press(" ");
      behavior.press("Backspace");

      expect(readFileSync(rejectedFile(), "utf8")).toBe(`${TYPO_THE}\n`);
    });

    it("does not correct a persisted word after a fresh mount", () => {
      behavior = createBehavior();
      behavior.setText(TYPO_RECEIVE);
      behavior.press(".");
      behavior.press("Backspace");
      expect(readFileSync(rejectedFile(), "utf8")).toBe(`${TYPO_RECEIVE}\n`);

      // A new window (or chat) starts from the durable file, not memory.
      behavior.dispose();
      behavior = undefined;
      behavior = createBehavior();
      behavior.setText(TYPO_RECEIVE);
      behavior.setText.mockClear();

      behavior.press(".");

      expect(behavior.setText).not.toHaveBeenCalled();
    });

    it("shows the original and corrected word in red after a fix", () => {
      behavior = createBehavior();
      behavior.setText(TYPO_THE);
      behavior.press(" ");

      expect(textOf(behavior.container, ".betterprompt-fix-label")).toBe(
        "Autocorrected",
      );
      expect(
        behavior.container.querySelector(".betterprompt-fix-from")?.textContent,
      ).toBe(TYPO_THE);
      expect(
        behavior.container.querySelector(".betterprompt-fix-arrow")
          ?.textContent,
      ).toBe("→");
      expect(
        behavior.container.querySelector(".betterprompt-fix-to")?.textContent,
      ).toBe("the");

      // The next edit hides the notice.
      behavior.setText("the next word");
      expect(behavior.container.querySelector(".betterprompt-fix")).toBeNull();
    });

    it("shows kept code next to the corrected word in the fix notice", () => {
      behavior = createBehavior();
      behavior.setText(`${TYPO_THE} \`${TYPO_RECEIVE}\` ${TYPO_THE}`);
      behavior.press(" ");

      const kept = behavior.container.querySelector(".betterprompt-fix-kept");
      expect(kept).not.toBeNull();
      expect(
        kept?.querySelector(".betterprompt-fix-kept-label")?.textContent,
      ).toBe("kept");
      const code = kept?.querySelector(".betterprompt-fix-kept-code");
      expect(code?.tagName.toLowerCase()).toBe("code");
      // The code is shown exactly as written, and in the neutral kept style
      // rather than the red corrected-word style.
      expect(code?.textContent).toBe(`\`${TYPO_RECEIVE}\``);
      expect(kept?.classList.contains("betterprompt-fix-from")).toBe(false);
      expect(
        behavior.container.querySelector(".betterprompt-fix-from")?.textContent,
      ).toBe(TYPO_THE);
      expect(
        behavior.container.querySelector(".betterprompt-fix-to")?.textContent,
      ).toBe("the");
    });

    it("does not correct the last word inside an open code span", () => {
      behavior = createBehavior();
      behavior.setText(`see \`${TYPO_THE}`);
      behavior.setText.mockClear();
      behavior.correct.mockClear();

      behavior.press(" ");

      expect(behavior.setText).not.toHaveBeenCalled();
      expect(behavior.correct).not.toHaveBeenCalled();
    });

    it("marks the state chip red right after a correction", async () => {
      behavior = createBehavior();
      behavior.setText(TYPO_THE);
      behavior.press(" ");

      behavior.run("complete-word");
      await flush();

      const chip = behavior.container.querySelector(
        ".betterprompt-autocorrect",
      );
      expect(chip?.classList.contains("betterprompt-autocorrect-fixed")).toBe(
        true,
      );
    });
  });

  describe("completions", () => {
    it("shows the whole next word on the card and the full text in the preview", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      behavior.run("complete-word");
      await flush();

      const input = behavior.complete.mock.calls[0][0];
      expect(input).toMatchObject({ mode: "word", count: 2, terse: false });
      expect(keys(input.models)).toEqual(["subq/subq-savant-1.4"]);
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Word · low",
      );
      // The card names the whole word being added, not just the missing part.
      expect(textOf(behavior.container, ".betterprompt-text")).toBe("by");
      // Nothing is active until the user picks a card: no preview yet.
      expect(textOf(behavior.container, ".betterprompt-preview")).toBe("");
      behavior.run("next-suggestion");
      expect(textOf(behavior.container, ".betterprompt-preview")).toBe(
        "We fixed the login bug by retrying the request.",
      );
    });

    it("sends the last session message as conversation context", async () => {
      behavior = createBehavior({}, undefined, {
        session: {},
        messages: [
          { type: "user", text: "Fix the parser" },
          {
            type: "assistant",
            content: [{ type: "text", text: "I fixed the lexer." }],
          },
          { type: "system", text: "a notice" },
        ],
      });
      behavior.setText("Now add a test");

      behavior.run("complete-word");
      await flush();

      expect(behavior.complete.mock.calls[0][0]).toMatchObject({
        context: { role: "assistant", text: "I fixed the lexer." },
      });
    });

    it("omits context when the session has no last message", async () => {
      behavior = createBehavior({}, undefined, { session: {} });
      behavior.setText("We fixed the login bug");

      behavior.run("complete-word");
      await flush();

      expect(behavior.complete.mock.calls[0][0].context).toBeUndefined();
    });

    it("shows paragraph completions as ghost text", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug by");

      behavior.run("complete-paragraph");
      await flush();

      expect(behavior.complete.mock.calls[0][0]).toMatchObject({
        mode: "paragraph",
      });
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Paragraph · low",
      );
      behavior.run("next-suggestion");
      expect(textOf(behavior.container, ".betterprompt-ghost")).toBe(
        " retrying the request.",
      );
    });

    it("requests prompt completions and previews the whole suggestion", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      behavior.run("complete-prompt");
      await flush();
      // A prompt completion asks before it spends: confirm paid models.
      behavior.run("accept-suggestion");
      await flush();

      expect(behavior.complete.mock.calls[0][0]).toMatchObject({
        mode: "prompt",
      });
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Prompt · low",
      );
      behavior.run("next-suggestion");
      expect(textOf(behavior.container, ".betterprompt-ghost")).toBe(
        " by retrying the request.",
      );
      expect(textOf(behavior.container, ".betterprompt-preview")).toBe(
        "We fixed the login bug by retrying the request.",
      );
    });

    it("asks for as many suggestions as the effort level allows", async () => {
      behavior = createBehavior();
      behavior.run("increase-effort");
      behavior.run("increase-effort");
      behavior.setText("We fixed the login bug");

      behavior.run("complete-word");
      await flush();

      expect(behavior.complete.mock.calls[0][0].count).toBe(5);
    });

    it("opens an automatic word suggestion after the delay", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      await advance(899);
      expect(behavior.complete).not.toHaveBeenCalled();
      await advance(1);

      expect(behavior.complete).toHaveBeenCalledTimes(1);
      expect(behavior.complete.mock.calls[0][0]).toMatchObject({
        mode: "word",
        count: 1,
      });
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Word · low · auto",
      );
    });

    it("honours autoWord: false", async () => {
      behavior = createBehavior({ autoWord: false });
      behavior.setText("We fixed the login bug");

      await advance(2_000);

      expect(behavior.complete).not.toHaveBeenCalled();
    });

    it("clamps autoWordDelay to 250ms", async () => {
      behavior = createBehavior({ autoWordDelay: 100 });
      behavior.setText("We fixed the login bug");

      await advance(249);
      expect(behavior.complete).not.toHaveBeenCalled();
      await advance(1);

      expect(behavior.complete).toHaveBeenCalledTimes(1);
    });

    it("keeps an automatic panel open when a space ends the word", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");
      await advance(900);
      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();

      behavior.setText("We fixed the login bug ");
      await flush();

      // The panel is sticky: a finished word neither closes it nor clears it.
      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();
      expect(
        behavior.container.querySelector(".betterprompt-card"),
      ).not.toBeNull();
    });

    it("keeps the panel open in continuous mode across spaces", async () => {
      behavior = createBehavior({ continuous: true });
      behavior.setText("We fixed the login bug");
      await advance(1_200);
      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();

      behavior.setText("We fixed the login bug ");
      await flush();

      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();
    });

    it("keeps the panel open when the composer is emptied", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();

      behavior.setText("");
      await flush();

      // Nothing is auto-closed: only the close button, Esc or an accept does.
      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();
    });

    it("keeps the panel open when an automatic request fails", async () => {
      behavior = createBehavior({ continuous: true });
      behavior.complete.mockRejectedValue(new Error("model exploded"));
      behavior.setText("We fixed the login bug");
      await advance(1_200);
      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();

      behavior.setText("We fixed the login bug again");
      await advance(2_400);

      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();
      expect(textOf(behavior.container, ".betterprompt-error")).toBe(
        "model exploded",
      );
    });

    it("refreshes an open panel when the text is edited", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");
      await advance(900);
      expect(behavior.complete).toHaveBeenCalledTimes(1);

      behavior.setText("We fixed the login bug by retrying");
      await advance(1_199);
      expect(behavior.complete).toHaveBeenCalledTimes(1);
      await advance(1);

      expect(behavior.complete).toHaveBeenCalledTimes(2);
    });

    it("does nothing for an empty prompt", async () => {
      behavior = createBehavior();

      behavior.run("complete-word");
      await flush();

      expect(behavior.complete).not.toHaveBeenCalled();
      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).toBeNull();
    });

    it("shows a failed request in the panel", async () => {
      behavior = createBehavior();
      behavior.complete.mockRejectedValue(new Error("model exploded"));
      behavior.setText("We fixed the login bug");

      behavior.run("complete-word");
      await flush();

      expect(textOf(behavior.container, ".betterprompt-error")).toBe(
        "model exploded",
      );
      expect(textOf(behavior.container, ".betterprompt-panel")).toContain(
        "Check `quickModel` / `smartModel`",
      );
    });
    it("shows the instant dictionary hint while the model batch loads", async () => {
      behavior = createBehavior();
      behavior.hint.mockResolvedValue({
        suggestions: ["We fixed the login bug by retrying."],
      });
      let resolveBatch!: (value: unknown) => void;
      behavior.complete.mockImplementationOnce(
        () => new Promise((resolve) => (resolveBatch = resolve)),
      );
      behavior.setText("We fixed the login bug");

      behavior.run("complete-word");
      await flush();

      // The hint fills the empty panel while the spinner keeps running. It is
      // a fresh batch too, so no card is active and the preview stays empty.
      expect(
        behavior.container
          .querySelector(".betterprompt-card")
          ?.getAttribute("title"),
      ).toBe("We fixed the login bug by retrying.");
      expect(textOf(behavior.container, ".betterprompt-preview")).toBe("");
      expect(
        behavior.container.querySelector(".betterprompt-spinner"),
      ).not.toBeNull();

      resolveBatch({
        suggestions: ["We fixed the login bug by retrying the request."],
        model: { providerID: "subq", modelID: "savant" },
      });
      await flush();

      // The resolved batch replaces the hint and stops the spinner.
      expect(
        behavior.container
          .querySelector(".betterprompt-card")
          ?.getAttribute("title"),
      ).toBe("We fixed the login bug by retrying the request.");
      behavior.run("next-suggestion");
      expect(textOf(behavior.container, ".betterprompt-preview")).toBe(
        "We fixed the login bug by retrying the request.",
      );
      expect(
        behavior.container.querySelector(".betterprompt-spinner"),
      ).toBeNull();
    });

    it("keeps the batch when the hint fails", async () => {
      behavior = createBehavior();
      behavior.hint.mockRejectedValue(new Error("no aspell"));
      behavior.setText("We fixed the login bug");

      behavior.run("complete-word");
      await flush();

      behavior.run("next-suggestion");
      expect(textOf(behavior.container, ".betterprompt-preview")).toBe(
        "We fixed the login bug by retrying the request.",
      );
      expect(
        behavior.container.querySelector(".betterprompt-error"),
      ).toBeNull();
    });

    it("never lets a late hint overwrite the finished batch", async () => {
      behavior = createBehavior();
      let resolveHint!: (value: unknown) => void;
      behavior.hint.mockImplementationOnce(
        () => new Promise((resolve) => (resolveHint = resolve)),
      );
      behavior.setText("We fixed the login bug");

      behavior.run("complete-word");
      await flush();
      behavior.run("next-suggestion");
      expect(textOf(behavior.container, ".betterprompt-preview")).toBe(
        "We fixed the login bug by retrying the request.",
      );

      resolveHint({ suggestions: ["We fixed the login bug by retrying."] });
      await flush();

      expect(textOf(behavior.container, ".betterprompt-preview")).toBe(
        "We fixed the login bug by retrying the request.",
      );
    });

    it("asks for a hint only for a word request that misses the cache", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      expect(behavior.hint).toHaveBeenCalledTimes(1);

      // The cached batch answers the repeat without another hint.
      behavior.run("complete-word");
      await flush();
      expect(behavior.hint).toHaveBeenCalledTimes(1);

      behavior.setText("We fixed the login bug by");
      behavior.run("complete-paragraph");
      await flush();
      expect(behavior.hint).toHaveBeenCalledTimes(1);
    });

    it("keeps a hotkey request from being replaced by a pending automatic word hint", async () => {
      behavior = createBehavior();
      // The paragraph request finds nothing, so the panel shows No results...
      behavior.complete.mockResolvedValueOnce({
        suggestions: [],
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.setText("We fixed the login bug");
      await advance(500); // the automatic word hint is now pending
      behavior.run("complete-paragraph");
      await flush();
      await advance(500); // ...and the old hint timer must not fire

      expect(behavior.complete).toHaveBeenCalledTimes(1);
      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();
      expect(
        behavior.container.querySelector(".betterprompt-empty"),
      ).not.toBeNull();
    });
  });

  describe("request lifecycle", () => {
    it("aborts the previous request when a new completion starts", async () => {
      behavior = createBehavior();
      let resolveWord!: (value: unknown) => void;
      let wordSignal: AbortSignal | undefined;
      behavior.complete.mockImplementationOnce(
        (_input: unknown, options?: { signal?: AbortSignal }) =>
          new Promise((resolve) => {
            wordSignal = options?.signal;
            resolveWord = resolve;
          }),
      );
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      expect(wordSignal?.aborted).toBe(false);

      behavior.complete.mockResolvedValueOnce({
        suggestions: ["paragraph result"],
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.run("complete-paragraph");
      await flush();

      expect(wordSignal?.aborted).toBe(true);
      resolveWord({
        suggestions: ["stale word result"],
        model: { providerID: "old", modelID: "old" },
      });
      await flush();

      expect(textOf(behavior.container, ".betterprompt-text")).toContain(
        "paragraph result",
      );
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Paragraph · low",
      );
    });

    it("ignores a stale result when the transport cannot be aborted", async () => {
      behavior = createBehavior();
      let resolveWord!: (value: unknown) => void;
      behavior.complete.mockImplementationOnce(
        () => new Promise((resolve) => (resolveWord = resolve)),
      );
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      behavior.complete.mockResolvedValueOnce({
        suggestions: ["paragraph result"],
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.run("complete-paragraph");
      await flush();

      resolveWord({
        suggestions: ["stale word result"],
        model: { providerID: "old", modelID: "old" },
      });
      await flush();

      expect(textOf(behavior.container, ".betterprompt-text")).toContain(
        "paragraph result",
      );
      expect(behavior.container.textContent).not.toContain("stale word");
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Paragraph · low",
      );
    });

    it("asks before a paid prompt completion and cancels on escape", async () => {
      behavior = createBehavior();
      behavior.run("increase-effort");
      behavior.run("increase-effort");
      behavior.setText("We fixed the login bug");

      behavior.run("complete-prompt");
      await flush();

      expect(behavior.complete).not.toHaveBeenCalled();
      expect(textOf(behavior.container, ".betterprompt-confirm")).toContain(
        "Complete the entire prompt?",
      );
      expect(textOf(behavior.container, ".betterprompt-confirm")).toContain(
        "Enter to confirm",
      );
      expect(textOf(behavior.container, ".betterprompt-confirm")).toContain(
        "Esc to cancel",
      );
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Prompt · high",
      );

      behavior.run("dismiss-suggestion");

      expect(behavior.complete).not.toHaveBeenCalled();
      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).toBeNull();
    });

    it("sends a paid prompt completion after enter confirms", async () => {
      behavior = createBehavior();
      behavior.run("increase-effort");
      behavior.run("increase-effort");
      behavior.setText("We fixed the login bug");
      behavior.run("complete-prompt");
      await flush();
      expect(behavior.complete).not.toHaveBeenCalled();

      behavior.run("accept-suggestion");
      await flush();

      expect(behavior.complete).toHaveBeenCalledTimes(1);
      expect(behavior.complete.mock.calls[0][0]).toMatchObject({
        mode: "prompt",
      });
      expect(
        behavior.container.querySelector(".betterprompt-confirm"),
      ).toBeNull();
      // The paid level's chain leads with its own smart model, and the
      // answered batch is what the panel shows.
      const order = keys(behavior.complete.mock.calls[0][0].models);
      expect(order[0]).toBe("subq/subq-savant-1.4");
      expect(textOf(behavior.container, ".betterprompt-text")).toContain(
        "We fixed the login bug by retrying the request.",
      );
      expect(textOf(behavior.container, ".betterprompt-model")).toContain(
        "subq/savant",
      );
    });

    it("does not ask before word or paragraph completions in paid mode", async () => {
      behavior = createBehavior();
      behavior.run("increase-effort");
      behavior.run("increase-effort");
      behavior.setText("We fixed the login bug");

      behavior.run("complete-word");
      await flush();

      expect(behavior.complete).toHaveBeenCalledTimes(1);
      expect(
        behavior.container.querySelector(".betterprompt-confirm"),
      ).toBeNull();
    });

    it("offers paid models for an unpaid prompt completion with a count control", async () => {
      behavior = createBehavior({
        quickModel: "subq/quick",
        localModels: ["ollama/tiny"],
      });
      behavior.setText("We fixed the login bug");

      behavior.run("complete-prompt");
      await flush();

      expect(behavior.complete).not.toHaveBeenCalled();
      const row = () => textOf(behavior!.container, ".betterprompt-confirm");
      expect(row()).toContain("Use paid models for this prompt?");
      expect(row()).toContain("Enter");
      expect(row()).toContain("Esc");
      // The low effort asks for two suggestions by default.
      expect(row()).toContain("2 suggestions");

      behavior.press("+");
      expect(row()).toContain("3 suggestions");
      behavior.press("-");
      expect(row()).toContain("2 suggestions");
      // The buttons do the same as the keys; scope to the confirm bar, the
      // panel's own stepper has a + too.
      const confirmBar = behavior.container.querySelector(
        ".betterprompt-confirm",
      ) as HTMLElement;
      button(confirmBar, "+")?.click();
      expect(row()).toContain("3 suggestions");

      // Word and paragraph completions never ask.
      behavior.press("-");
      behavior.run("complete-word");
      await flush();
      expect(behavior.complete).toHaveBeenCalledTimes(1);
    });

    it("runs a prompt completion with paid models and the chosen count on enter", async () => {
      behavior = createBehavior({
        quickModel: "subq/quick",
        localModels: ["ollama/tiny"],
      });
      behavior.setText("We fixed the login bug");
      behavior.run("complete-prompt");
      await flush();

      behavior.press("+");
      behavior.press("+");
      behavior.run("accept-suggestion");
      await flush();

      expect(behavior.complete).toHaveBeenCalledTimes(1);
      const input = behavior.complete.mock.calls[0][0];
      expect(input.count).toBe(4);
      const order = keys(input.models);
      expect(order.indexOf("subq/quick")).toBeLessThan(
        order.indexOf("ollama/tiny"),
      );
      // Confirm or keep current: the session effort never moves.
      expect(behavior.pill().label).toBe("low · local");
      // The panel shows the answered batch, not the question.
      expect(
        behavior.container.querySelector(".betterprompt-confirm"),
      ).toBeNull();
      expect(
        behavior.container.querySelectorAll(".betterprompt-card").length,
      ).toBeGreaterThan(0);
      expect(textOf(behavior.container, ".betterprompt-text")).toContain(
        "We fixed the login bug by retrying the request.",
      );
      expect(textOf(behavior.container, ".betterprompt-model")).toContain(
        "subq/savant",
      );
    });

    it("keeps the current chain on escape but passes the chosen count", async () => {
      behavior = createBehavior({
        quickModel: "subq/quick",
        localModels: ["ollama/tiny"],
      });
      behavior.setText("We fixed the login bug");
      behavior.run("complete-prompt");
      await flush();

      behavior.press("+");
      behavior.run("dismiss-suggestion");
      await flush();

      expect(behavior.complete).toHaveBeenCalledTimes(1);
      const input = behavior.complete.mock.calls[0][0];
      expect(input.count).toBe(3);
      const order = keys(input.models);
      expect(order.indexOf("ollama/tiny")).toBeLessThan(
        order.indexOf("subq/quick"),
      );
      expect(behavior.pill().label).toBe("low · local");
      // Declining still runs the request and shows its answer.
      expect(
        behavior.container.querySelector(".betterprompt-confirm"),
      ).toBeNull();
      behavior.run("next-suggestion");
      expect(textOf(behavior.container, ".betterprompt-preview")).toContain(
        "We fixed the login bug by retrying the request.",
      );
    });

    it("resets the prompt count to the configured default after the request", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");
      behavior.run("complete-prompt");
      await flush();
      behavior.press("+");
      expect(textOf(behavior.container, ".betterprompt-confirm")).toContain(
        "3 suggestions",
      );

      behavior.run("accept-suggestion");
      await flush();

      behavior.run("complete-prompt");
      await flush();
      expect(textOf(behavior.container, ".betterprompt-confirm")).toContain(
        "2 suggestions",
      );
    });
  });

  describe("paid question end to end", () => {
    // The prompt chord is Ctrl+Alt+Space; the host command is complete-prompt.
    const chord = async () => {
      const event = behavior!.press(" ", { ctrlKey: true, altKey: true });
      await flush();
      return event;
    };
    const row = () => textOf(behavior!.container, ".betterprompt-confirm");
    const badge = () => textOf(behavior!.container, ".betterprompt-badge");
    // A composer whose configured model differs from the local one, so the
    // order of the outgoing chain tells paid-first from local-first.
    const options = () => ({
      quickModel: "subq/quick",
      localModels: ["ollama/tiny"],
    });

    it("asks the paid question for a chord prompt completion", async () => {
      behavior = createBehavior(options());
      behavior.setText("We fixed the login bug");

      const event = await chord();

      // The chord is served, and the question shows instead of spending.
      expect(event.defaultPrevented).toBe(true);
      expect(behavior.complete).not.toHaveBeenCalled();
      const panel = behavior.container.querySelector(".betterprompt-panel");
      expect(panel).not.toBeNull();
      expect(badge()).toContain("Prompt · low");
      expect(row()).toContain("Use paid models for this prompt?");
      expect(row()).toContain("Enter");
      expect(row()).toContain("Esc");
      // The count control is in the row, with the effort's default count.
      const count = behavior.container.querySelector(
        ".betterprompt-confirm-count",
      );
      expect(count?.textContent).toContain("2 suggestions");
      expect(
        count?.querySelector(
          '[aria-label="Fewer suggestions for this prompt"]',
        ),
      ).not.toBeNull();
      expect(
        count?.querySelector('[aria-label="More suggestions for this prompt"]'),
      ).not.toBeNull();
    });

    it("asks the paid question for a host command prompt completion", async () => {
      behavior = createBehavior(options());
      behavior.setText("We fixed the login bug");

      behavior.run("complete-prompt");
      await flush();

      expect(behavior.complete).not.toHaveBeenCalled();
      expect(row()).toContain("Use paid models for this prompt?");
      expect(
        behavior.container.querySelector(".betterprompt-confirm-count")
          ?.textContent,
      ).toContain("2 suggestions");
    });

    it("asks again for a repeated completion instead of replaying the cache", async () => {
      behavior = createBehavior(options());
      behavior.setText("We fixed the login bug");

      await chord();
      behavior.run("accept-suggestion");
      await flush();
      expect(behavior.complete).toHaveBeenCalledTimes(1);
      expect(
        behavior.container.querySelector(".betterprompt-confirm"),
      ).toBeNull();

      // Same text and settings: the cache has this batch. The user still
      // asked for a new full-prompt completion, so the question must show
      // again (the cached batch is only served once the request is confirmed).
      await chord();

      expect(row()).toContain("Use paid models for this prompt?");
      expect(behavior.complete).toHaveBeenCalledTimes(1);
    });

    it("confirms a chord prompt with paid order and the chosen count", async () => {
      behavior = createBehavior(options());
      behavior.setText("We fixed the login bug");
      await chord();

      // Two steps up from the low level's two suggestions.
      behavior.press("+");
      behavior.press("+");
      expect(row()).toContain("4 suggestions");

      behavior.run("accept-suggestion");
      await flush();

      expect(behavior.complete).toHaveBeenCalledTimes(1);
      const input = behavior.complete.mock.calls[0][0];
      expect(input.mode).toBe("prompt");
      expect(input.count).toBe(4);
      const order = keys(input.models);
      expect(order.indexOf("subq/quick")).toBeLessThan(
        order.indexOf("ollama/tiny"),
      );
      // The panel now shows the answer, not the question.
      expect(
        behavior.container.querySelector(".betterprompt-confirm"),
      ).toBeNull();
      expect(
        behavior.container.querySelectorAll(".betterprompt-card").length,
      ).toBeGreaterThan(0);
      expect(textOf(behavior.container, ".betterprompt-text")).toContain(
        "We fixed the login bug by retrying the request.",
      );
      expect(textOf(behavior.container, ".betterprompt-model")).toContain(
        "subq/savant",
      );
    });

    it("declines a chord prompt with the current order and the chosen count", async () => {
      behavior = createBehavior(options());
      behavior.setText("We fixed the login bug");
      await chord();

      behavior.press("+");
      expect(row()).toContain("3 suggestions");

      behavior.run("dismiss-suggestion");
      await flush();

      expect(behavior.complete).toHaveBeenCalledTimes(1);
      const input = behavior.complete.mock.calls[0][0];
      expect(input.count).toBe(3);
      const order = keys(input.models);
      expect(order.indexOf("ollama/tiny")).toBeLessThan(
        order.indexOf("subq/quick"),
      );
      // The effort pill never moved: declining is per request.
      expect(behavior.pill().label).toBe("low · local");
      // The answer renders in the panel after declining too.
      expect(
        behavior.container.querySelector(".betterprompt-confirm"),
      ).toBeNull();
      behavior.run("next-suggestion");
      expect(textOf(behavior.container, ".betterprompt-preview")).toContain(
        "We fixed the login bug by retrying the request.",
      );
    });

    it("clamps the count control from the chord flow to 1..6", async () => {
      behavior = createBehavior(options());
      behavior.setText("We fixed the login bug");
      await chord();

      for (let i = 0; i < 8; i++) behavior.press("+");
      expect(row()).toContain("6 suggestions");
      for (let i = 0; i < 8; i++) behavior.press("-");
      expect(row()).toContain("1 suggestion");
    });

    it("offers the count control on a paid effort confirmation", async () => {
      behavior = createBehavior(options());
      behavior.setText("We fixed the login bug");
      behavior.run("increase-effort");
      behavior.run("increase-effort");
      behavior.run("complete-prompt");
      await flush();

      expect(row()).toContain("Complete the entire prompt?");
      // The high level asks for five suggestions by default.
      const count = () =>
        textOf(behavior!.container, ".betterprompt-confirm-count");
      expect(count()).toContain("5 suggestions");

      // Keys and buttons both adjust it; scope the buttons to the confirm
      // bar, the panel's own stepper has a − too.
      behavior.press("+");
      behavior.press("+");
      expect(count()).toContain("6 suggestions");
      const confirmBar = behavior.container.querySelector(
        ".betterprompt-confirm",
      ) as HTMLElement;
      button(confirmBar, "−")?.click();
      button(confirmBar, "−")?.click();
      expect(count()).toContain("4 suggestions");

      behavior.run("accept-suggestion");
      await flush();

      expect(behavior.complete).toHaveBeenCalledTimes(1);
      expect(behavior.complete.mock.calls[0][0].count).toBe(4);
      expect(
        behavior.container.querySelector(".betterprompt-confirm"),
      ).toBeNull();
    });

    it("clamps the paid confirmation count to 1..6", async () => {
      behavior = createBehavior(options());
      behavior.setText("We fixed the login bug");
      behavior.run("increase-effort");
      behavior.run("increase-effort");
      behavior.run("complete-prompt");
      await flush();

      for (let i = 0; i < 8; i++) behavior.press("+");
      expect(row()).toContain("6 suggestions");
      for (let i = 0; i < 8; i++) behavior.press("-");
      expect(row()).toContain("1 suggestion");
      // At the floor another press changes nothing.
      behavior.press("-");
      expect(row()).toContain("1 suggestion");
    });
  });

  describe("suggestion navigation", () => {
    async function open(
      suggestions = ["first suggestion", "second suggestion"],
    ) {
      behavior = createBehavior();
      behavior.complete.mockResolvedValue({
        suggestions,
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      return behavior;
    }

    it("cycles forward with the bar's Next button and Tab, and wraps around", async () => {
      const current = await open();
      const primary = () =>
        current.container.querySelector<HTMLButtonElement>(
          '.betterprompt-bar [data-action="primary"]',
        );
      const active = () =>
        current.container.querySelector(".betterprompt-card-active")
          ?.textContent;
      // A fresh batch has no active card, and the bar offers Next.
      expect(active()).toBeUndefined();
      expect(primary()?.textContent).toBe("Next");

      primary()?.click();
      expect(active()).toContain("first suggestion");
      expect(textOf(current.container, ".betterprompt-bar-title")).toBe(
        "Suggestion 1 of 2 selected",
      );

      current.run("next-suggestion");
      expect(active()).toContain("second suggestion");
      expect(textOf(current.container, ".betterprompt-bar-title")).toBe(
        "Suggestion 2 of 2 selected",
      );

      current.run("next-suggestion");
      expect(active()).toContain("first suggestion");
    });

    it("cycles backward from a fresh batch to the last card and wraps", async () => {
      const current = await open();
      const active = () =>
        current.container.querySelector(".betterprompt-card-active")
          ?.textContent;

      current.run("previous-suggestion");
      expect(active()).toContain("second suggestion");

      current.run("previous-suggestion");
      expect(active()).toContain("first suggestion");

      current.run("previous-suggestion");
      expect(active()).toContain("second suggestion");
    });

    it("accepts the active suggestion into the composer from its card", async () => {
      const current = await open();
      const cards =
        current.container.querySelectorAll<HTMLButtonElement>(
          ".betterprompt-card",
        );
      cards[1].click();

      // The card opens the Accept/Discard box; Accept applies it.
      expect(current.setText).not.toHaveBeenCalledWith("second suggestion");
      const acceptBox = current.container.querySelector(
        ".betterprompt-accept",
      ) as HTMLElement;
      button(acceptBox, "Accept")?.click();

      expect(current.setText).toHaveBeenCalledWith("second suggestion");
      expect(current.container.querySelector(".betterprompt-panel")).toBeNull();
    });

    it("asks before applying and applies on the next Enter", async () => {
      const current = await open();

      // Enter does nothing until a card is selected.
      current.run("accept-suggestion");
      expect(
        current.container.querySelector(".betterprompt-accept"),
      ).toBeNull();
      expect(current.setText).not.toHaveBeenCalledWith("first suggestion");

      current.run("next-suggestion");
      current.run("accept-suggestion");

      expect(
        current.container.querySelector(".betterprompt-accept"),
      ).not.toBeNull();
      expect(current.setText).not.toHaveBeenCalledWith("first suggestion");

      current.run("accept-suggestion");

      expect(current.setText).toHaveBeenCalledWith("first suggestion");
      expect(current.container.querySelector(".betterprompt-panel")).toBeNull();
    });

    it("starts a fresh batch with no active card and accepts only after a pick", async () => {
      const current = await open();

      expect(
        current.container.querySelector(".betterprompt-card-active"),
      ).toBeNull();
      expect(textOf(current.container, ".betterprompt-preview")).toBe("");

      // Enter does nothing until the user picks a card.
      current.run("accept-suggestion");
      expect(
        current.container.querySelector(".betterprompt-accept"),
      ).toBeNull();
      expect(current.setText).not.toHaveBeenCalledWith("first suggestion");

      // The first next selects the recommended (first) card.
      current.run("next-suggestion");
      expect(
        current.container.querySelector(".betterprompt-card-active")
          ?.textContent,
      ).toContain("first suggestion");

      current.run("accept-suggestion");
      current.run("accept-suggestion");
      expect(current.setText).toHaveBeenCalledWith("first suggestion");
    });

    it("discards on Esc without inserting and hides the card", async () => {
      const current = await open();

      current.run("next-suggestion");
      current.run("accept-suggestion");
      current.run("dismiss-suggestion");

      expect(current.setText).not.toHaveBeenCalledWith("first suggestion");
      expect(
        current.container.querySelector(".betterprompt-accept"),
      ).toBeNull();
      const cards = [
        ...current.container.querySelectorAll(".betterprompt-card"),
      ];
      expect(cards).toHaveLength(1);
      expect(cards[0].textContent).toContain("second suggestion");
      // The panel stays open with the rest of the batch.
      expect(
        current.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();
    });

    it("discards from the Discard button", async () => {
      const current = await open();

      current.container
        .querySelector<HTMLButtonElement>(".betterprompt-card")
        ?.click();
      const acceptBox = current.container.querySelector(
        ".betterprompt-accept",
      ) as HTMLElement;
      button(acceptBox, "Discard")?.click();

      expect(current.setText).not.toHaveBeenCalledWith("first suggestion");
      expect(
        current.container.querySelectorAll(".betterprompt-card"),
      ).toHaveLength(1);
    });

    it("shows the no-results state once every suggestion is discarded", async () => {
      const current = await open();

      current.run("next-suggestion");
      for (let i = 0; i < 2; i++) {
        current.run("accept-suggestion");
        current.run("dismiss-suggestion");
      }

      expect(
        current.container.querySelectorAll(".betterprompt-card"),
      ).toHaveLength(0);
      expect(textOf(current.container, ".betterprompt-empty")).toContain(
        "No suggestions found",
      );
      expect(textOf(current.container, ".betterprompt-bar-title")).toBe(
        "No suggestion to accept",
      );
    });

    it("never lets the Accept/Discard buttons take focus", async () => {
      const current = await open();
      current.run("next-suggestion");
      current.run("accept-suggestion");

      const buttons = [
        ...current.container.querySelectorAll<HTMLButtonElement>(
          ".betterprompt-accept button",
        ),
      ];
      expect(buttons).toHaveLength(2);
      for (const item of buttons) {
        expect(item.tabIndex).toBe(-1);
        const event = new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
        });
        item.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
      }
    });

    it("regenerates the suggestions", async () => {
      const current = await open();
      current.complete.mockResolvedValue({
        suggestions: ["a fresh suggestion"],
        model: { providerID: "subq", modelID: "savant" },
      });

      current.container
        .querySelector<HTMLButtonElement>('button[title="Regenerate (Ctrl+.)"]')
        ?.click();
      await flush();

      expect(current.complete).toHaveBeenCalledTimes(2);
      // The regenerated batch is unselected like any other fresh batch.
      expect(
        current.container.querySelector(".betterprompt-card-active"),
      ).toBeNull();
      current.run("next-suggestion");
      expect(
        current.container.querySelector(".betterprompt-card-active")
          ?.textContent,
      ).toContain("a fresh suggestion");
    });

    it("enables navigation only while suggestions are open", async () => {
      behavior = createBehavior();
      expect(behavior.command("next-suggestion").enabled).toBe(false);
      expect(behavior.command("accept-suggestion").enabled).toBe(false);
      expect(behavior.command("dismiss-suggestion").enabled).toBe(false);

      behavior.complete.mockResolvedValue({
        suggestions: ["first suggestion"],
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();

      expect(behavior.command("next-suggestion").enabled).toBe(true);
      expect(behavior.command("accept-suggestion").enabled).toBe(true);
      expect(behavior.command("dismiss-suggestion").enabled).toBe(true);
    });
  });

  describe("arrow key navigation", () => {
    async function open(suggestions: string[]) {
      behavior = createBehavior();
      behavior.complete.mockResolvedValue({
        suggestions,
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      return behavior;
    }

    /** The active card's position in the batch, from its index badge. */
    function activeIndex(): number {
      const badge = behavior!.container.querySelector(
        ".betterprompt-card-active .betterprompt-index",
      );
      return badge ? Number(badge.textContent) - 1 : -1;
    }

    const pageLabel = () =>
      textOf(behavior!.container, ".betterprompt-page-indicator");

    const shown = () =>
      [...behavior!.container.querySelectorAll(".betterprompt-text")].map(
        (item) => item.textContent,
      );

    // Word mode shows the completed word, so each row reads as its number.
    const many = (count: number) =>
      Array.from({ length: count }, (_, index) => `${index + 1}`);

    it("moves down and up with the arrows and clamps at the ends", async () => {
      const current = await open(["one", "two", "three"]);
      // The first press from the unselected state picks the first card.
      expect(activeIndex()).toBe(-1);

      current.press("ArrowDown");
      expect(activeIndex()).toBe(0);
      current.press("ArrowDown");
      expect(activeIndex()).toBe(1);
      current.press("ArrowDown");
      expect(activeIndex()).toBe(2);

      const end = current.press("ArrowDown");
      expect(activeIndex()).toBe(2);
      expect(end.defaultPrevented).toBe(true);

      current.press("ArrowUp");
      expect(activeIndex()).toBe(1);
      current.press("ArrowUp");
      current.press("ArrowUp");
      expect(activeIndex()).toBe(0);
    });

    it("pages forward and backward with left and right and clamps", async () => {
      const current = await open(many(12));
      // Three rows a page where the list cannot be measured: four pages.
      expect(activeIndex()).toBe(-1);
      expect(pageLabel()).toBe("Page 1 / 4");
      expect(shown()).toEqual(["1", "2", "3"]);

      // With nothing active the arrows only flip the page.
      const flip = current.press("ArrowRight");
      expect(flip.defaultPrevented).toBe(true);
      expect(activeIndex()).toBe(-1);
      expect(pageLabel()).toBe("Page 2 / 4");
      expect(shown()).toEqual(["4", "5", "6"]);

      // Down picks the first row of the page on screen.
      current.press("ArrowDown");
      expect(activeIndex()).toBe(3);
      current.press("ArrowDown");
      expect(activeIndex()).toBe(4);

      // An active row moves with the page and keeps its place on it.
      current.press("ArrowRight");
      expect(activeIndex()).toBe(7);
      expect(pageLabel()).toBe("Page 3 / 4");
      current.press("ArrowRight");
      expect(activeIndex()).toBe(10);
      expect(pageLabel()).toBe("Page 4 / 4");
      current.press("ArrowRight");
      expect(activeIndex()).toBe(11);
      current.press("ArrowRight");
      expect(activeIndex()).toBe(11);
      expect(pageLabel()).toBe("Page 4 / 4");

      current.press("ArrowLeft");
      expect(activeIndex()).toBe(8);
      expect(pageLabel()).toBe("Page 3 / 4");
      current.press("ArrowLeft");
      current.press("ArrowLeft");
      expect(activeIndex()).toBe(2);
      expect(pageLabel()).toBe("Page 1 / 4");
      current.press("ArrowLeft");
      expect(activeIndex()).toBe(0);
      current.press("ArrowLeft");
      expect(activeIndex()).toBe(0);
      expect(pageLabel()).toBe("Page 1 / 4");
    });

    it("moves across pages with up and down", async () => {
      const current = await open(many(5));
      expect(pageLabel()).toBe("Page 1 / 2");

      current.press("ArrowDown");
      current.press("ArrowDown");
      current.press("ArrowDown");
      expect(activeIndex()).toBe(2);
      expect(pageLabel()).toBe("Page 1 / 2");

      // The next row is on the next page: the page follows the active row.
      current.press("ArrowDown");
      expect(activeIndex()).toBe(3);
      expect(pageLabel()).toBe("Page 2 / 2");
      expect(shown()).toEqual(["4", "5"]);

      current.press("ArrowUp");
      expect(activeIndex()).toBe(2);
      expect(pageLabel()).toBe("Page 1 / 2");
      expect(shown()).toEqual(["1", "2", "3"]);
    });

    it("pages with the previous and next page buttons", async () => {
      const current = await open(many(7));
      const previous = () =>
        current.container.querySelector<HTMLButtonElement>(
          'button[aria-label="Previous page"]',
        );
      const next = () =>
        current.container.querySelector<HTMLButtonElement>(
          'button[aria-label="Next page"]',
        );
      expect(pageLabel()).toBe("Page 1 / 3");
      expect(
        textOf(current.container, ".betterprompt-suggestions-head"),
      ).toContain("Suggestions · 7");
      // The first page has no previous page: the control says so itself.
      expect(previous()?.disabled).toBe(true);
      expect(next()?.disabled).toBe(false);

      next()?.click();
      expect(pageLabel()).toBe("Page 2 / 3");
      expect(shown()).toEqual(["4", "5", "6"]);
      expect(previous()?.disabled).toBe(false);

      next()?.click();
      expect(pageLabel()).toBe("Page 3 / 3");
      expect(shown()).toEqual(["7"]);
      expect(next()?.disabled).toBe(true);

      previous()?.click();
      expect(pageLabel()).toBe("Page 2 / 3");
      // The buttons never take focus from the editor.
      const down = new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
      });
      next()?.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(true);

      // Tab from a flipped page picks that page's first row.
      current.run("next-suggestion");
      expect(activeIndex()).toBe(3);
    });

    it("counts the rows that fit when the list has a height", async () => {
      const current = await open(many(12));
      const list = current.container.querySelector(".betterprompt-cards");
      if (!list) throw new Error("the panel has no suggestion list");
      // 40px rows with a 6px gap: five rows fit in 230px.
      Object.defineProperty(list, "clientHeight", {
        configurable: true,
        get: () => 230,
      });
      window.dispatchEvent(new Event("resize"));
      await flush();

      expect(shown()).toHaveLength(5);
      expect(pageLabel()).toBe("Page 1 / 3");
      current.press("ArrowRight");
      expect(shown()).toEqual(["6", "7", "8", "9", "10"]);
    });

    it("ignores the arrows when the panel is closed", () => {
      behavior = createBehavior();

      const event = behavior.press("ArrowDown");

      expect(event.defaultPrevented).toBe(false);
    });

    it("ignores the arrows when the composer is not focused", async () => {
      const current = await open(["one", "two"]);
      current.setFocused(false);
      // The prompt box took the DOM focus when the panel opened; a test that
      // models the composer losing focus blurs it too.
      current.container
        .querySelector<HTMLElement>(".betterprompt-prompt-input")
        ?.blur();

      current.press("ArrowDown");

      expect(activeIndex()).toBe(-1);
    });

    it("marks the selected card as active and previews it", async () => {
      const current = await open(["first suggestion", "second suggestion"]);

      current.press("ArrowDown");

      let cards = [...current.container.querySelectorAll(".betterprompt-card")];
      expect(cards[0].classList.contains("betterprompt-card-active")).toBe(
        true,
      );
      expect(textOf(current.container, ".betterprompt-preview")).toBe(
        "first suggestion",
      );

      current.press("ArrowDown");

      cards = [...current.container.querySelectorAll(".betterprompt-card")];
      expect(cards[1].classList.contains("betterprompt-card-active")).toBe(
        true,
      );
      expect(cards[0].classList.contains("betterprompt-card-active")).toBe(
        false,
      );
      expect(textOf(current.container, ".betterprompt-preview")).toBe(
        "second suggestion",
      );
    });
  });

  describe("multi-select", () => {
    async function openMulti(
      suggestions = ["first suggestion", "second suggestion"],
      options: Record<string, unknown> = {},
    ) {
      behavior = createBehavior(options);
      // The combine request answers with this unless a test overrides it.
      behavior.complete.mockResolvedValue({
        suggestions: ["combined by the model"],
        model: { providerID: "subq", modelID: "savant" },
      });
      // The opening request answers without a model, so no preferred model
      // shadows the combine effort level.
      behavior.complete.mockResolvedValueOnce({ suggestions });
      behavior.setText("We fixed the login bug");
      behavior.setText.mockClear();
      behavior.run("complete-word");
      await flush();
      return behavior;
    }

    const cards = (current: Behavior) => [
      ...current.container.querySelectorAll<HTMLButtonElement>(
        ".betterprompt-card",
      ),
    ];

    const click = (
      current: Behavior,
      index: number,
      init: MouseEventInit = {},
    ) => {
      cards(current)[index].dispatchEvent(
        new MouseEvent("click", { bubbles: true, ...init }),
      );
    };

    const marked = (current: Behavior) =>
      current.container.querySelectorAll(".betterprompt-card-selected").length;

    const box = (current: Behavior) =>
      current.container.querySelector<HTMLTextAreaElement>(
        ".betterprompt-prompt-input",
      );

    const barTitle = (current: Behavior) =>
      textOf(current.container, ".betterprompt-bar-title");

    const barButton = (current: Behavior, action: "primary" | "secondary") =>
      current.container.querySelector<HTMLButtonElement>(
        `.betterprompt-bar [data-action="${action}"]`,
      );

    const efforts = [
      { name: "low", model: "subq/low" },
      { name: "medium", model: "subq/medium", variant: "reasoning" },
      { name: "high", model: "subq/high", paid: true },
    ];

    it("toggles a suggestion with ctrl+click without accepting it", async () => {
      const current = await openMulti();

      click(current, 1, { ctrlKey: true });

      expect(marked(current)).toBe(1);
      expect(
        cards(current)[1].classList.contains("betterprompt-card-selected"),
      ).toBe(true);
      expect(current.setText).not.toHaveBeenCalled();
      expect(
        current.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();

      click(current, 1, { ctrlKey: true });

      expect(marked(current)).toBe(0);
    });

    it("toggles the active card with ctrl+shift+enter", async () => {
      const current = await openMulti();

      // Nothing is active yet, so the toggle does nothing.
      current.press("Enter", { ctrlKey: true, shiftKey: true });
      expect(marked(current)).toBe(0);

      current.press("ArrowDown");
      const event = current.press("Enter", {
        ctrlKey: true,
        shiftKey: true,
      });
      expect(event.defaultPrevented).toBe(true);
      expect(
        cards(current)[0].classList.contains("betterprompt-card-selected"),
      ).toBe(true);
      expect(current.setText).not.toHaveBeenCalled();

      current.press("Enter", { ctrlKey: true, shiftKey: true });

      expect(marked(current)).toBe(0);
      expect(
        current.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();
    });

    it("combines a multi-selection into the prompt box with one model request", async () => {
      const current = await openMulti([
        "We fixed the login bug by retrying the request.",
        "We fixed the login bug with a timeout.",
      ]);
      click(current, 0, { ctrlKey: true });
      click(current, 1, { ctrlKey: true });
      current.complete.mockResolvedValueOnce({
        suggestions: ["We fixed the login bug by retrying with a timeout."],
        model: { providerID: "subq", modelID: "savant" },
      });

      // Enter combines: the bar already asked.
      current.run("accept-suggestion");
      await flush();

      // The combined text waits in the prompt box; the composer is untouched.
      expect(box(current)?.value).toBe(
        "We fixed the login bug by retrying with a timeout.",
      );
      expect(current.setText).not.toHaveBeenCalled();
      expect(textOf(current.container, ".betterprompt-prompt-note")).toBe(
        "combined from 2 suggestions",
      );
      const input = current.complete.mock.calls[1][0];
      expect(input).toMatchObject({ count: 1, text: "We fixed the login bug" });
      expect(input.hint).toContain("by retrying the request.");
      expect(input.hint).toContain("with a timeout.");
      expect(
        current.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();

      // The next Enter hands it to the composer and closes the panel. The
      // composer is never told to send.
      current.run("accept-suggestion");
      expect(current.setText).toHaveBeenCalledWith(
        "We fixed the login bug by retrying with a timeout.",
      );
      expect(current.send).not.toHaveBeenCalled();
      expect(current.container.querySelector(".betterprompt-panel")).toBeNull();
    });

    it("asks in the bar and spends no model call until Enter", async () => {
      const current = await openMulti([
        "We fixed the login bug by retrying the request.",
        "We fixed the login bug with a timeout.",
      ]);
      click(current, 0, { ctrlKey: true });
      click(current, 1, { ctrlKey: true });

      expect(barTitle(current)).toBe(
        "2 suggestions selected · combining with medium reasoning",
      );
      expect(textOf(current.container, ".betterprompt-bar-hint")).toContain(
        "Enter to combine",
      );
      expect(barButton(current, "primary")?.textContent).toBe("Combine");
      expect(barButton(current, "secondary")?.textContent).toBe("Clear");
      // No combine request yet: clearing must not spend a model call.
      expect(current.complete).toHaveBeenCalledTimes(1);
      expect(current.setText).not.toHaveBeenCalled();

      barButton(current, "primary")?.click();
      // A second Enter while the combine runs is not a send.
      current.run("accept-suggestion");
      expect(barTitle(current)).toBe("Combining 2 suggestions…");
      await flush();

      expect(current.complete).toHaveBeenCalledTimes(2);
      expect(box(current)?.value).toBe("combined by the model");
      expect(current.setText).not.toHaveBeenCalled();
      expect(
        current.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();
    });

    it("clears the marks on Esc without combining, then closes on the next Esc", async () => {
      const current = await openMulti([
        "We fixed the login bug by retrying the request.",
        "We fixed the login bug with a timeout.",
      ]);
      click(current, 0, { ctrlKey: true });
      click(current, 1, { ctrlKey: true });
      expect(textOf(current.container, ".betterprompt-bar-hint")).toContain(
        "Esc to clear",
      );

      current.run("dismiss-suggestion");

      expect(marked(current)).toBe(0);
      expect(cards(current)).toHaveLength(2);
      expect(current.setText).not.toHaveBeenCalled();
      expect(current.complete).toHaveBeenCalledTimes(1);
      expect(
        current.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();

      // The Clear button does the same as Esc.
      click(current, 0, { ctrlKey: true });
      click(current, 1, { ctrlKey: true });
      barButton(current, "secondary")?.click();
      expect(marked(current)).toBe(0);

      current.run("dismiss-suggestion");
      expect(current.container.querySelector(".betterprompt-panel")).toBeNull();
    });

    it("falls back to the distinct-delta merge when combining fails", async () => {
      const current = await openMulti([
        "We fixed the login bug by retrying the request.",
        "We fixed the login bug with a timeout.",
        "We fixed the login bug by retrying the request.",
      ]);
      // Mark in a deliberate order; the last one repeats an added part.
      click(current, 1, { ctrlKey: true });
      click(current, 0, { ctrlKey: true });
      click(current, 2, { ctrlKey: true });
      current.complete.mockRejectedValueOnce(new Error("combine failed"));

      current.run("accept-suggestion");
      await flush();

      expect(box(current)?.value).toBe(
        "We fixed the login bug with a timeout. by retrying the request.",
      );
      expect(textOf(current.container, ".betterprompt-prompt-note")).toBe(
        "combined from 3 suggestions",
      );
      // The fallback is not an error state: the batch is still there.
      expect(current.container.querySelector(".betterprompt-error")).toBeNull();

      current.run("accept-suggestion");
      expect(current.setText).toHaveBeenCalledWith(
        "We fixed the login bug with a timeout. by retrying the request.",
      );
      expect(current.container.querySelector(".betterprompt-panel")).toBeNull();
    });

    /** Open a fresh batch after a combine, to inspect the state it left behind. */
    async function reopen(
      current: Behavior,
      suggestions = ["fresh first", "fresh second"],
    ) {
      current.complete.mockResolvedValueOnce({ suggestions });
      current.run("complete-word");
      await flush();
    }

    const activeCard = (current: Behavior) =>
      cards(current).findIndex((card) =>
        card.classList.contains("betterprompt-card-active"),
      );

    it("returns to the single state after combining", async () => {
      const current = await openMulti([
        "We fixed the login bug by retrying the request.",
        "We fixed the login bug with a timeout.",
      ]);
      click(current, 0, { ctrlKey: true });
      click(current, 1, { ctrlKey: true });
      expect(marked(current)).toBe(2);

      current.run("accept-suggestion");
      await flush();

      // The batch stays on screen with no marks and no active row.
      expect(cards(current)).toHaveLength(2);
      expect(marked(current)).toBe(0);
      expect(activeCard(current)).toBe(-1);
      expect(current.container.querySelector(".betterprompt-check")).toBeNull();
      expect(textOf(current.container, ".betterprompt-suggestions-hint")).toBe(
        "single selection",
      );
      expect(
        current.container.querySelector(".betterprompt-badge-paid"),
      ).toBeNull();

      await reopen(current);
      expect(marked(current)).toBe(0);
      expect(activeCard(current)).toBe(-1);
      expect(
        current.container.querySelector(".betterprompt-badge-paid"),
      ).toBeNull();
    });

    it("turns paid combining off after a paid combine", async () => {
      const current = await openMulti(undefined, { combinePaid: true });
      click(current, 0, { ctrlKey: true });
      click(current, 1, { ctrlKey: true });
      expect(textOf(current.container, ".betterprompt-badge-paid")).toBe(
        "Paid",
      );

      current.run("accept-suggestion");
      await flush();

      // The PAID chip goes with the one-shot toggle, as soon as it answers.
      expect(
        current.container.querySelector(".betterprompt-badge-paid"),
      ).toBeNull();
      expect(current.command("toggle-combine-paid").title).toBe(
        "Turn on paid models for combining",
      );
      await reopen(current);
      expect(
        current.container.querySelector(".betterprompt-badge-paid"),
      ).toBeNull();
    });

    it("keeps paid combining off after a combine that did not use it", async () => {
      const current = await openMulti();
      click(current, 0, { ctrlKey: true });
      click(current, 1, { ctrlKey: true });

      current.run("accept-suggestion");
      await flush();

      expect(current.command("toggle-combine-paid").title).toBe(
        "Turn on paid models for combining",
      );
      await reopen(current);
      expect(
        current.container.querySelector(".betterprompt-badge-paid"),
      ).toBeNull();
      expect(marked(current)).toBe(0);
    });

    it("resets the same way when the combine falls back to the local merge", async () => {
      const current = await openMulti(
        [
          "We fixed the login bug by retrying the request.",
          "We fixed the login bug with a timeout.",
        ],
        { combinePaid: true },
      );
      click(current, 0, { ctrlKey: true });
      click(current, 1, { ctrlKey: true });
      current.complete.mockRejectedValueOnce(new Error("combine failed"));

      current.run("accept-suggestion");
      await flush();

      expect(box(current)?.value).toBe(
        "We fixed the login bug by retrying the request. with a timeout.",
      );
      expect(current.setText).not.toHaveBeenCalled();
      expect(current.command("toggle-combine-paid").title).toBe(
        "Turn on paid models for combining",
      );
      expect(
        current.container.querySelector(".betterprompt-badge-paid"),
      ).toBeNull();
      expect(marked(current)).toBe(0);
      expect(activeCard(current)).toBe(-1);
      await reopen(current);
      expect(marked(current)).toBe(0);
      expect(activeCard(current)).toBe(-1);
    });

    it("clears the selection when a new request starts", async () => {
      const current = await openMulti();
      click(current, 0, { ctrlKey: true });
      expect(marked(current)).toBe(1);

      current.complete.mockResolvedValueOnce({
        suggestions: ["fresh first", "fresh second"],
      });
      current.run("regenerate-suggestion");
      await flush();

      expect(marked(current)).toBe(0);
      expect(cards(current)).toHaveLength(2);
    });

    it("clears the selection when the panel is dismissed", async () => {
      const current = await openMulti();
      click(current, 0, { ctrlKey: true });

      current.run("dismiss-suggestion");
      expect(current.container.querySelector(".betterprompt-panel")).toBeNull();

      current.complete.mockResolvedValueOnce({
        suggestions: ["first suggestion", "second suggestion"],
      });
      current.run("complete-word");
      await flush();

      expect(marked(current)).toBe(0);
    });

    it("keeps single-select behavior with at most one mark", async () => {
      const current = await openMulti();
      click(current, 0, { ctrlKey: true });

      expect(textOf(current.container, ".betterprompt-preview")).toBe(
        "first suggestion",
      );
      current.run("accept-suggestion");
      current.run("accept-suggestion");

      expect(current.setText).toHaveBeenCalledWith("first suggestion");
      expect(current.complete).toHaveBeenCalledTimes(1);
    });

    it("combines at the medium effort level by default", async () => {
      const current = await openMulti(
        ["first suggestion", "second suggestion"],
        { quickModel: "subq/quick", effortLevels: efforts },
      );
      click(current, 0, { ctrlKey: true });
      click(current, 1, { ctrlKey: true });

      current.run("accept-suggestion");
      current.run("accept-suggestion");
      await flush();

      expect(current.complete.mock.calls[1][0].models[0]).toEqual({
        providerID: "subq",
        modelID: "medium",
        variant: "reasoning",
      });
      expect(current.pill().label).toBe("low");
    });

    it("uses combineEffort when it is configured", async () => {
      const current = await openMulti(
        ["first suggestion", "second suggestion"],
        {
          quickModel: "subq/quick",
          combineEffort: "high",
          effortLevels: efforts,
        },
      );
      click(current, 0, { ctrlKey: true });
      click(current, 1, { ctrlKey: true });

      current.run("accept-suggestion");
      current.run("accept-suggestion");
      await flush();

      expect(current.complete.mock.calls[1][0].models[0]).toEqual({
        providerID: "subq",
        modelID: "high",
      });
      expect(current.pill().label).toBe("low");
      expect(
        current.container.querySelector(".betterprompt-confirm"),
      ).toBeNull();
    });

    it("keeps paid models last unless Alt+P turns paid combining on", async () => {
      const options = {
        quickModel: "subq/quick",
        localModels: ["ollama/local"],
        effortLevels: efforts,
      };
      const off = await openMulti(
        ["first suggestion", "second suggestion"],
        options,
      );
      click(off, 0, { ctrlKey: true });
      click(off, 1, { ctrlKey: true });
      off.run("accept-suggestion");
      off.run("accept-suggestion");
      await flush();

      const normal = keys(off.complete.mock.calls[1][0].models);
      expect(normal.indexOf("ollama/local")).toBeLessThan(
        normal.indexOf("subq/medium"),
      );
      expect(off.pill().label).toBe("low · local");
      off.dispose();
      behavior = undefined;

      const paid = await openMulti(
        ["first suggestion", "second suggestion"],
        options,
      );
      click(paid, 0, { ctrlKey: true });
      click(paid, 1, { ctrlKey: true });
      paid.run("toggle-combine-paid");
      expect(textOf(paid.container, ".betterprompt-badge-paid")).toBe("Paid");
      paid.run("accept-suggestion");
      paid.run("accept-suggestion");
      await flush();

      const paidFirst = keys(paid.complete.mock.calls[1][0].models);
      expect(paidFirst.indexOf("subq/medium")).toBeLessThan(
        paidFirst.indexOf("ollama/local"),
      );
      expect(paid.pill().label).toBe("low · local");
    });

    it("toggles paid combining with alt+p and starts from the option", async () => {
      const current = await openMulti();
      expect(current.command("toggle-combine-paid").bind).toBe("alt+p");
      expect(
        current.container.querySelector(".betterprompt-badge-paid"),
      ).toBeNull();

      current.run("toggle-combine-paid");
      expect(textOf(current.container, ".betterprompt-badge-paid")).toBe(
        "Paid",
      );
      expect(textOf(current.container, ".betterprompt-notice")).toContain(
        "Combine paid mode on",
      );

      current.run("toggle-combine-paid");
      expect(
        current.container.querySelector(".betterprompt-badge-paid"),
      ).toBeNull();
      expect(textOf(current.container, ".betterprompt-notice")).toContain(
        "Combine paid mode off",
      );
      current.dispose();
      behavior = undefined;

      const fromOption = await openMulti(undefined, { combinePaid: true });
      expect(textOf(fromOption.container, ".betterprompt-badge-paid")).toBe(
        "Paid",
      );
    });

    it("documents the multi-select bindings in the legend and settings", async () => {
      const current = await openMulti();
      expect(textOf(current.container, ".betterprompt-hint")).toContain(
        "Ctrl+Shift+Enter",
      );
      // Paid combine is a toggle, so it lives in the full list behind "?".
      current.container
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Show all hotkeys"]',
        )
        ?.click();
      expect(textOf(current.container, ".betterprompt-hint")).toContain(
        "Alt+P",
      );

      const settings = current.renderSettings();
      await flush();

      expect(textOf(settings, '[data-id="hotkeys"]')).toContain(
        "Ctrl+Shift+Enter",
      );
      expect(textOf(settings, '[data-id="hotkeys"]')).toContain("Alt+P");
    });
  });
  describe("mode chords", () => {
    const chord = async (init: KeyboardEventInit) => {
      const event = behavior!.press(" ", init);
      await flush();
      return event;
    };
    const mode = () => behavior!.complete.mock.calls[0]?.[0]?.mode;

    // The desktop composer's focus API is unreliable, and happy-dom does not
    // move focus on focus(), so tests install the prompt editor by hand.
    const promptEditor = (value: string) => {
      const editor = document.createElement("div");
      editor.contentEditable = "true";
      editor.textContent = value;
      document.body.appendChild(editor);
      behavior!.setActiveElement(editor);
      return editor;
    };

    it("completes a word on ctrl+space", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      const event = await chord({ ctrlKey: true });

      expect(mode()).toBe("word");
      // The mode is visible on the panel badge, not only in the request.
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Word ·",
      );
      expect(event.defaultPrevented).toBe(true);
    });

    it("completes a paragraph on ctrl+shift+space", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      const event = await chord({ ctrlKey: true, shiftKey: true });

      expect(mode()).toBe("paragraph");
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Paragraph ·",
      );
      expect(event.defaultPrevented).toBe(true);
    });

    it("completes the prompt on ctrl+alt+space", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      const event = await chord({ ctrlKey: true, altKey: true });
      behavior.run("accept-suggestion");
      await flush();

      expect(mode()).toBe("prompt");
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Prompt ·",
      );
      expect(event.defaultPrevented).toBe(true);
    });

    it("reads the physical key when the layout composes a no-break space", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      // Ctrl+Alt acts as AltGr on X11 and Wayland, so some layouts deliver
      // U+00A0 instead of a plain space.
      const event = behavior.press(String.fromCodePoint(0xa0), {
        ctrlKey: true,
        altKey: true,
        code: "Space",
      });
      await flush();
      behavior.run("accept-suggestion");
      await flush();

      expect(mode()).toBe("prompt");
      expect(event.defaultPrevented).toBe(true);
    });

    it("serves the chord while the prompt editor has focus even if the composer API says otherwise", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");
      // The composer API reports no focus while the user is typing.
      behavior.setFocused(false);
      promptEditor("We fixed the login bug");

      const event = await chord({ ctrlKey: true, shiftKey: true });

      expect(mode()).toBe("paragraph");
      expect(event.defaultPrevented).toBe(true);
    });

    it("serves the chord when the prompt editor renders decorations the composer text omits", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");
      behavior.setFocused(false);
      // An attachment chip is part of the editor's text but not of
      // composer.text(), which leaves attachments out.
      promptEditor("We fixed the login bug\nscreenshot.png");

      const event = await chord({ ctrlKey: true });

      expect(mode()).toBe("word");
      expect(event.defaultPrevented).toBe(true);
    });

    it("serves the chord when the prompt editor sits inside a shadow root", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");
      behavior.setFocused(false);
      // document.activeElement is the shadow host, not the editor itself.
      const host = document.createElement("div");
      document.body.appendChild(host);
      const shadow = host.attachShadow({ mode: "open" });
      const editor = document.createElement("textarea");
      editor.value = "We fixed the login bug";
      shadow.appendChild(editor);
      editor.focus();
      behavior.setActiveElement(host);

      const event = await chord({ ctrlKey: true, altKey: true });
      behavior.run("accept-suggestion");
      await flush();

      expect(mode()).toBe("prompt");
      expect(event.defaultPrevented).toBe(true);
    });

    it("serves a chord once, not again through the host command", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      await chord({ ctrlKey: true, shiftKey: true });
      behavior.run("complete-word");
      await flush();

      expect(behavior.complete).toHaveBeenCalledTimes(1);
      expect(mode()).toBe("paragraph");
    });

    it("keeps the chord's mode when the host routes it to another command", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");
      // The composer is not active, so the listener records the chord and
      // leaves the key to the host, whose matcher has routed every Ctrl+Space
      // chord to the word command.
      behavior.setFocused(false);

      await chord({ ctrlKey: true, altKey: true });
      expect(behavior.complete).not.toHaveBeenCalled();

      behavior.run("complete-word");
      await flush();
      // The chord asked for a prompt completion: confirm it before it runs.
      behavior.run("accept-suggestion");
      await flush();

      expect(mode()).toBe("prompt");
    });

    it("falls back to the command's own mode without a recent chord", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");
      behavior.setFocused(false);

      await chord({ ctrlKey: true, shiftKey: true });
      await advance(250);
      behavior.run("complete-word");
      await flush();

      expect(mode()).toBe("word");
    });

    it("ignores a repeated chord", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      await chord({ ctrlKey: true, shiftKey: true, repeat: true });

      expect(behavior.complete).not.toHaveBeenCalled();
    });
  });

  describe("hotkey flow", () => {
    const chord = async (init: KeyboardEventInit) => {
      const event = behavior!.press(" ", init);
      await flush();
      return event;
    };
    const modes = () =>
      behavior!.complete.mock.calls.map(
        (call) => (call[0] as { mode: string }).mode,
      );

    it("routes the three chords in sequence to word, paragraph and prompt", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      await chord({ ctrlKey: true });
      await chord({ ctrlKey: true, shiftKey: true });
      await chord({ ctrlKey: true, altKey: true });
      // The prompt chord asks first; confirm to let the batch run.
      behavior.run("accept-suggestion");
      await flush();

      expect(modes()).toEqual(["word", "paragraph", "prompt"]);
      expect(behavior.complete).toHaveBeenCalledTimes(3);
    });

    it("ignores repeated keydowns so holding a chord fires only once", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      await chord({ ctrlKey: true, shiftKey: true });
      await chord({ ctrlKey: true, shiftKey: true, repeat: true });
      await chord({ ctrlKey: true, shiftKey: true, repeat: true });

      expect(modes()).toEqual(["paragraph"]);
      expect(behavior.complete).toHaveBeenCalledTimes(1);
    });

    it("survives a host capture listener on documentElement that stops propagation", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");
      const editor = document.createElement("textarea");
      document.body.appendChild(editor);
      const host = vi.fn((event: Event) => {
        event.stopPropagation();
        event.preventDefault();
      });
      document.documentElement.addEventListener("keydown", host, true);

      try {
        const event = behavior.press(
          " ",
          { ctrlKey: true, shiftKey: true },
          editor,
        );
        await flush();

        // The plugin listens on `window` capture, the first node of the
        // capture phase, so it runs before the host's keymap on
        // `documentElement` and the host never sees the chord.
        expect(host).not.toHaveBeenCalled();
        expect(modes()).toEqual(["paragraph"]);
        expect(event.defaultPrevented).toBe(true);
      } finally {
        document.documentElement.removeEventListener("keydown", host, true);
      }
    });

    it("treats a no-break space as the space bar on every chord", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      // AltGr on Linux can deliver U+00A0 instead of a plain space; `code`
      // may or may not be present, the character alone must identify it too.
      behavior.press("\u00a0", { ctrlKey: true, code: "Space" });
      behavior.press("\u00a0", { ctrlKey: true, shiftKey: true });
      behavior.press("\u00a0", { ctrlKey: true, altKey: true, code: "Space" });
      await flush();
      behavior.run("accept-suggestion");
      await flush();

      expect(modes()).toEqual(["word", "paragraph", "prompt"]);
    });

    it("serves a chord once and does not let the host command replay it", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      await chord({ ctrlKey: true, shiftKey: true });
      expect(modes()).toEqual(["paragraph"]);

      // The host routes the same key to complete-word right after the
      // listener served it; the 250ms window must suppress the duplicate.
      behavior.run("complete-word");
      await flush();
      expect(behavior.complete).toHaveBeenCalledTimes(1);

      await advance(250);
      behavior.run("complete-word");
      await flush();
      expect(modes()).toEqual(["paragraph", "word"]);
    });

    it("gives a host-won chord to the next command once, then falls back", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");
      // With the composer inactive the listener only records the chord and
      // leaves the key to the host.
      behavior.setFocused(false);

      await chord({ ctrlKey: true, altKey: true });
      expect(behavior.complete).not.toHaveBeenCalled();

      behavior.run("complete-word");
      await flush();
      behavior.run("accept-suggestion");
      await flush();
      expect(modes()).toEqual(["prompt"]);

      behavior.run("complete-word");
      await flush();
      expect(modes()).toEqual(["prompt", "word"]);
    });

    it("keeps exactly one listener across panel open/close cycles", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      for (let round = 0; round < 3; round++) {
        // A distinct text per round keeps the suggestion cache from answering
        // the repeat: this test counts model calls to detect duplicate listeners.
        behavior.setText(`We fixed the login bug ${round}`);
        behavior.run("complete-word");
        await flush();
        expect(
          behavior.container.querySelector(".betterprompt-panel"),
        ).not.toBeNull();
        behavior.run("dismiss-suggestion");
        expect(
          behavior.container.querySelector(".betterprompt-panel"),
        ).toBeNull();
      }
      expect(behavior.complete).toHaveBeenCalledTimes(3);

      await chord({ ctrlKey: true, shiftKey: true });

      // One request for the chord: duplicated listeners would send more.
      expect(behavior.complete).toHaveBeenCalledTimes(4);
      expect(modes().at(-1)).toBe("paragraph");
    });

    it("removes the listener on dispose", async () => {
      const current = createBehavior();
      current.setText("We fixed the login bug");

      current.dispose();
      current.press(" ", { ctrlKey: true });

      expect(current.complete).not.toHaveBeenCalled();
    });

    it("regression: never registers a bind with an empty comma-separated segment", () => {
      behavior = createBehavior();
      const binds = behavior.added
        .filter((item) => item.component === Command)
        .map((item) => (item.props as () => CommandItem)().bind)
        .filter(
          (bind): bind is string => typeof bind === "string" && bind.length > 0,
        );

      expect(binds.length).toBeGreaterThan(0);
      for (const bind of binds) {
        for (const segment of bind.split(",")) {
          // The host reads a bind as a comma-separated list, so a trailing
          // comma (e.g. "alt+shift+,") would register a broken entry.
          expect(segment.trim(), `${bind} has an empty segment`).not.toBe("");
        }
      }
      expect(binds).not.toContain("alt+shift+,");
      expect(behavior.command("decrease-effort").bind).toBeUndefined();
    });
  });

  describe("effort and terse", () => {
    it("alt+. raises the effort from the document listener", async () => {
      behavior = createBehavior();
      expect(behavior.pill().label).toBe("low");

      behavior.press(".", { altKey: true });

      expect(behavior.pill().label).toBe("medium");
      // The raised effort is what the next completion actually asks for.
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      expect(behavior.complete.mock.calls[0][0]).toMatchObject({
        mode: "word",
        count: 3,
      });
    });

    it("alt+, lowers the effort from the document listener", async () => {
      behavior = createBehavior();
      behavior.press(".", { altKey: true });
      expect(behavior.pill().label).toBe("medium");

      behavior.press(",", { altKey: true });

      expect(behavior.pill().label).toBe("low");
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      expect(behavior.complete.mock.calls[0][0]).toMatchObject({
        mode: "word",
        count: 2,
      });
    });

    it("ignores a repeated effort key", () => {
      behavior = createBehavior();

      behavior.press(".", { altKey: true, repeat: true });

      expect(behavior.pill().label).toBe("low");
    });

    it("raises the effort from the prompt editor when the focus API is unreliable", () => {
      behavior = createBehavior();
      behavior.setFocused(false);
      const editor = document.createElement("div");
      editor.contentEditable = "true";
      editor.textContent = "We fixed the login bug\nscreenshot.png";
      document.body.appendChild(editor);
      behavior.setActiveElement(editor);
      expect(behavior.pill().label).toBe("low");

      behavior.press(".", { altKey: true });

      expect(behavior.pill().label).toBe("medium");
    });

    it("does not double-apply a keydown and its command within 250ms", async () => {
      behavior = createBehavior();
      behavior.press(".", { altKey: true });
      expect(behavior.pill().label).toBe("medium");

      behavior.run("increase-effort");
      expect(behavior.pill().label).toBe("medium");

      await advance(250);
      behavior.run("increase-effort");
      expect(behavior.pill().label).toBe("high · paid");
    });

    it("reports the maximum effort", () => {
      behavior = createBehavior();
      behavior.run("increase-effort");
      behavior.run("increase-effort");

      behavior.run("increase-effort");

      expect(textOf(behavior.container, ".betterprompt-notice")).toContain(
        "Effort: high (maximum)",
      );
    });

    it("reports the minimum effort", () => {
      behavior = createBehavior();

      behavior.press(",", { altKey: true });

      expect(textOf(behavior.container, ".betterprompt-notice")).toContain(
        "Effort: low (minimum)",
      );
    });

    it("labels the pill for local, paid and terse states", () => {
      behavior = createBehavior();
      expect(behavior.pill()).toMatchObject({ label: "low", icon: "cube" });
      expect(behavior.pill().title).toContain("no local model configured");
      behavior.dispose();

      behavior = createBehavior({ localModels: ["ollama/qwen2.5:0.5b"] });
      expect(behavior.pill()).toMatchObject({
        label: "low · local",
        icon: "cube",
      });
      expect(behavior.pill().title).toContain("local models first");
      behavior.dispose();

      behavior = createBehavior({ localModels: ["ollama/qwen2.5:0.5b"] });
      behavior.run("increase-effort");
      behavior.run("increase-effort");
      expect(behavior.pill()).toMatchObject({
        label: "high · paid",
        icon: "bolt",
      });
      expect(behavior.pill().title).toContain("paid models first");
      behavior.dispose();

      behavior = createBehavior();
      behavior.run("toggle-terse");
      expect(behavior.pill().label).toBe("low · terse");
      expect(behavior.pill().title).toContain("terse output");
    });

    it("marks the pill and paid effort rows when a paid level is active", () => {
      behavior = createBehavior();
      behavior.run("increase-effort");
      behavior.run("increase-effort");

      const view = behavior.pill();
      // The host draws the capsule, so paid mode is shown by the icon tone,
      // the label and the row details instead of a border.
      expect(view.label).toContain("paid");
      expect(view.tone).toBe("warning");
      const high = view.rows?.find((row) => row.label === "high");
      expect(high?.tone).toBe("warning");
      expect(high?.detail).toContain("paid");

      behavior.run("decrease-effort");
      behavior.run("decrease-effort");
      expect(behavior.pill().tone).toBeUndefined();
      expect(
        behavior.pill().rows?.find((row) => row.label === "low")?.tone,
      ).toBe("success");
    });

    it("sends terse mode to the completion request", async () => {
      behavior = createBehavior();
      behavior.run("toggle-terse");
      behavior.setText("We fixed the login bug");

      behavior.run("complete-word");
      await flush();

      expect(behavior.complete.mock.calls[0][0].terse).toBe(true);
    });

    it("alt+t is a host command, not a document listener", () => {
      behavior = createBehavior();

      behavior.press("t", { altKey: true });
      expect(behavior.pill().label).toBe("low");

      behavior.run("toggle-terse");
      expect(behavior.pill().label).toBe("low · terse");
    });
  });

  describe("hotkeys", () => {
    async function openPanel(
      suggestions = ["first suggestion", "second suggestion"],
    ) {
      behavior = createBehavior();
      behavior.complete.mockResolvedValue({
        suggestions,
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      return behavior;
    }

    it("enumerates the real key bindings", () => {
      behavior = createBehavior();
      const binds: Record<string, string | undefined> = {
        "complete-word": "ctrl+space",
        "complete-paragraph": "ctrl+shift+space",
        "complete-prompt": "ctrl+alt+space",
        "next-suggestion": "tab",
        "previous-suggestion": "shift+tab",
        "accept-suggestion": "enter",
        "dismiss-suggestion": "escape",
        "toggle-suggestion-selection": "ctrl+shift+enter",
        "toggle-combine-paid": "alt+p",
        "regenerate-suggestion": "ctrl+.",
        "increase-effort": "alt+shift+.",
        // A comma cannot be expressed: the host reads a bind as a
        // comma-separated list, so the DOM listener serves Alt+Shift+, alone.
        "decrease-effort": undefined,
        settings: undefined,
        "toggle-terse": "alt+t",
        "toggle-continuous": "alt+c",
        "toggle-autocorrect": "alt+a",
      };
      for (const [id, bind] of Object.entries(binds)) {
        expect(behavior.command(id).bind, id).toBe(bind);
      }
    });

    it("documents every registered bind in the legend, settings and README", async () => {
      const current = await openPanel();
      // Every hotkey is always in the legend, so no "?" click is needed here.
      const legend = textOf(current.container, ".betterprompt-hint");
      const settings = current.renderSettings();
      await flush();
      const settingsText = textOf(settings, '[data-id="hotkeys"]');
      // Settings lists the same hotkeys as items of the same kind of grid.
      const settingsItems = [
        ...settings.querySelectorAll(
          '[data-id="hotkeys"] .betterprompt-hotkey-list > .betterprompt-hotkey-item',
        ),
      ];
      expect(settingsItems).toHaveLength(HOTKEYS.length);
      const readme = readFileSync(join(process.cwd(), "README.md"), "utf8");

      // Every bind the plugin registers is in the shared list, so a new
      // hotkey cannot ship undocumented.
      const documented = new Set(
        HOTKEYS.flatMap((hotkey) => hotkey.binds ?? []),
      );
      for (const entry of current.added) {
        if (entry.component !== Command) continue;
        const item = (entry.props as () => CommandItem)();
        if (!item.bind) continue;
        expect(
          documented.has(item.bind),
          `${item.id} (${item.bind}) is missing from src/hotkeys.ts`,
        ).toBe(true);
      }

      for (const hotkey of HOTKEYS) {
        for (const key of hotkey.keys) {
          expect(legend, `legend: ${key}`).toContain(key);
          expect(settingsText, `settings: ${key}`).toContain(key);
          expect(readme, `README: ${key}`).toContain(key);
        }
      }
    });

    it("keeps every hotkey in the legend and mutes the ones that do not apply", async () => {
      const current = await openPanel();
      const items = () => [
        ...current.container.querySelectorAll<HTMLElement>(
          ".betterprompt-hint > .betterprompt-key",
        ),
      ];
      const labels = (list: HTMLElement[]) =>
        list.map((item) => item.dataset.hotkey);
      const relevant = () =>
        labels(
          items().filter(
            (item) => !item.classList.contains("betterprompt-key-muted"),
          ),
        );
      const muted = () =>
        labels(
          items().filter((item) =>
            item.classList.contains("betterprompt-key-muted"),
          ),
        );

      // Suggestions are open: navigation keys are relevant, the completion
      // chords are muted but still on screen and scrollable to.
      expect(relevant()).toEqual([
        "next",
        "select",
        "page",
        "accept",
        "multi-select",
        "close",
        "retry",
      ]);
      expect(muted()).toContain("word");
      expect(muted()).toContain("paid combine");
      expect(items()).toHaveLength(HOTKEYS.length);
      const firstMuted = items().findIndex((item) =>
        item.classList.contains("betterprompt-key-muted"),
      );
      expect(
        items()
          .slice(firstMuted)
          .every((item) => item.classList.contains("betterprompt-key-muted")),
      ).toBe(true);

      // One marked suggestion: combine and mark become relevant, the rest
      // mutes.
      current.run("next-suggestion");
      current.run("toggle-suggestion-selection");
      expect(relevant()).toEqual(["accept", "multi-select"]);
      expect(muted()).toContain("next");
      expect(muted()).toContain("retry");
      expect(items()).toHaveLength(HOTKEYS.length);
    });

    it("shows the confirm keys while a prompt confirmation is pending", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");
      behavior.run("complete-prompt");
      await flush();

      const hint = () =>
        behavior!.container.querySelector(".betterprompt-hint");
      // The legend always holds every hotkey; only the applicable ones are
      // not muted.
      const relevant = () =>
        hint()?.querySelectorAll(
          ".betterprompt-key:not(.betterprompt-key-muted)",
        ).length;
      const muted = () => hint()?.querySelectorAll(".betterprompt-key-muted");

      // Every prompt confirmation offers the count: Enter, Esc, and + / -.
      expect(relevant()).toBe(3);
      expect(muted()?.length).toBeGreaterThan(0);
      expect(textOf(behavior.container, ".betterprompt-hint")).toContain(
        "count",
      );
      expect(
        hint()
          ?.querySelector('[data-hotkey="word"]')
          ?.classList.contains("betterprompt-key-muted"),
      ).toBe(true);

      // A paid effort level confirms the spend, and the count still applies.
      behavior.run("increase-effort");
      behavior.run("increase-effort");
      behavior.run("complete-prompt");
      await flush();

      expect(relevant()).toBe(3);
      expect(textOf(behavior.container, ".betterprompt-hint")).toContain(
        "count",
      );
    });

    it("shows retry and close while loading or after an error", async () => {
      behavior = createBehavior();
      let release!: () => void;
      behavior.complete.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () =>
              resolve({
                suggestions: [],
                model: { providerID: "subq", modelID: "savant" },
              });
          }),
      );
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();

      expect(textOf(behavior.container, ".betterprompt-hint")).toContain(
        "Ctrl+.",
      );
      expect(textOf(behavior.container, ".betterprompt-hint")).toContain("Esc");
      // The completion chords stay in the legend, muted.
      expect(
        behavior.container
          .querySelector('[data-hotkey="word"]')
          ?.classList.contains("betterprompt-key-muted"),
      ).toBe(true);

      release();
      await flush();

      // New text, so the empty batch cached above cannot answer instead of
      // the failing request.
      behavior.setText("We fixed another bug");
      behavior.complete.mockRejectedValueOnce(new Error("boom"));
      behavior.run("complete-word");
      await flush();
      expect(textOf(behavior.container, ".betterprompt-hint")).toContain(
        "Ctrl+.",
      );
      expect(textOf(behavior.container, ".betterprompt-hint")).toContain("Esc");
    });

    it("pins every hotkey behind ? and toggles back", async () => {
      const current = await openPanel();
      const hint = () => current.container.querySelector(".betterprompt-hint");
      const muted = () => hint()?.querySelectorAll(".betterprompt-key-muted");
      const toggle = (label: string) =>
        current.container.querySelector<HTMLButtonElement>(
          `button[aria-label="${label}"]`,
        );

      expect(toggle("Show all hotkeys")?.getAttribute("aria-pressed")).toBe(
        "false",
      );
      expect(muted()?.length).toBeGreaterThan(0);

      toggle("Show all hotkeys")?.click();
      for (const hotkey of HOTKEYS) {
        for (const key of hotkey.keys)
          expect(
            textOf(current.container, ".betterprompt-hint"),
            `full legend: ${key}`,
          ).toContain(key);
      }
      expect(muted()).toHaveLength(0);
      expect(toggle("Hide all hotkeys")?.getAttribute("aria-pressed")).toBe(
        "true",
      );

      toggle("Hide all hotkeys")?.click();
      expect(muted()?.length).toBeGreaterThan(0);
      expect(toggle("Show all hotkeys")).not.toBeNull();
    });

    it("ctrl+space (complete-word command) requests a word completion", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      behavior.run("complete-word");
      await flush();

      expect(behavior.complete.mock.calls[0][0]).toMatchObject({
        mode: "word",
      });
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Word ·",
      );
    });

    it("ctrl+shift+space (complete-paragraph command) requests a paragraph", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      behavior.run("complete-paragraph");
      await flush();

      expect(behavior.complete.mock.calls[0][0]).toMatchObject({
        mode: "paragraph",
      });
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Paragraph ·",
      );
    });

    it("ctrl+alt+space (complete-prompt command) requests a prompt completion", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      behavior.run("complete-prompt");
      await flush();
      behavior.run("accept-suggestion");
      await flush();

      expect(behavior.complete.mock.calls[0][0]).toMatchObject({
        mode: "prompt",
      });
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Prompt ·",
      );
    });

    it("routes a real ctrl+shift+space keydown to paragraph mode", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      behavior.press(" ", { ctrlKey: true, shiftKey: true });
      await flush();

      expect(behavior.complete.mock.calls[0][0]).toMatchObject({
        mode: "paragraph",
      });
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Paragraph ·",
      );
    });

    it("routes a real ctrl+alt+space keydown to prompt mode", async () => {
      behavior = createBehavior();
      behavior.setText("We fixed the login bug");

      behavior.press(" ", { ctrlKey: true, altKey: true });
      await flush();
      behavior.run("accept-suggestion");
      await flush();

      expect(behavior.complete.mock.calls[0][0]).toMatchObject({
        mode: "prompt",
      });
      expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
        "Prompt ·",
      );
    });

    it("labels the badge with the mode of each hotkey request", async () => {
      for (const [command, badge] of [
        ["complete-word", "Word · low"],
        ["complete-paragraph", "Paragraph · low"],
        ["complete-prompt", "Prompt · low"],
      ] as const) {
        behavior = createBehavior();
        behavior.setText("We fixed the login bug");

        behavior.run(command);
        await flush();
        // The prompt command asks first; the badge is there either way.
        if (command === "complete-prompt") {
          behavior.run("accept-suggestion");
          await flush();
        }

        expect(textOf(behavior.container, ".betterprompt-badge")).toContain(
          badge,
        );
        behavior.dispose();
        behavior = undefined;
      }
    });

    it("tab (next-suggestion command) cycles forward", async () => {
      const current = await openPanel();

      current.run("next-suggestion");

      expect(
        current.container.querySelector(".betterprompt-card-active")
          ?.textContent,
      ).toContain("first suggestion");
    });

    it("shift+tab (previous-suggestion command) cycles backward", async () => {
      const current = await openPanel();

      current.run("previous-suggestion");

      expect(
        current.container.querySelector(".betterprompt-card-active")
          ?.textContent,
      ).toContain("second suggestion");
    });

    it("enter (accept-suggestion command) accepts into the composer", async () => {
      const current = await openPanel();

      accept(current);

      expect(current.setText).toHaveBeenCalledWith("first suggestion");
      expect(current.container.querySelector(".betterprompt-panel")).toBeNull();
    });

    it("escape (dismiss-suggestion command) closes the panel", async () => {
      const current = await openPanel();

      current.run("dismiss-suggestion");

      expect(current.container.querySelector(".betterprompt-panel")).toBeNull();
    });

    it("ctrl+. (regenerate-suggestion command) retries the request", async () => {
      const current = await openPanel();

      current.run("regenerate-suggestion");
      await flush();

      expect(current.complete).toHaveBeenCalledTimes(2);
      expect(current.complete.mock.calls[1][0]).toMatchObject({ mode: "word" });
    });

    it("ctrl+. (regenerate-suggestion command) retries after an error", async () => {
      behavior = createBehavior();
      behavior.complete.mockRejectedValueOnce(new Error("boom"));
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      expect(textOf(behavior.container, ".betterprompt-error")).toBe("boom");

      behavior.run("regenerate-suggestion");
      await flush();

      expect(behavior.complete).toHaveBeenCalledTimes(2);
      expect(
        behavior.container.querySelector(".betterprompt-error"),
      ).toBeNull();
      // The retried batch arrives unselected.
      expect(
        behavior.container.querySelector(".betterprompt-card-active"),
      ).toBeNull();
      behavior.run("next-suggestion");
      expect(
        behavior.container.querySelector(".betterprompt-card-active"),
      ).not.toBeNull();
    });

    it("alt+. (document listener) raises the effort", () => {
      behavior = createBehavior();

      behavior.press(".", { altKey: true });

      expect(behavior.pill().label).toBe("medium");
    });

    it("alt+, (document listener) lowers the effort", () => {
      behavior = createBehavior();
      behavior.press(".", { altKey: true });

      behavior.press(",", { altKey: true });

      expect(behavior.pill().label).toBe("low");
    });

    it("alt+t (toggle-terse command) toggles terse mode", () => {
      behavior = createBehavior();

      behavior.run("toggle-terse");
      expect(behavior.pill().label).toBe("low · terse");
      expect(textOf(behavior.container, ".betterprompt-notice")).toContain(
        "Terse mode on",
      );

      behavior.run("toggle-terse");
      expect(behavior.pill().label).toBe("low");
      expect(textOf(behavior.container, ".betterprompt-notice")).toContain(
        "Terse mode off",
      );
    });
  });

  describe("continuous mode", () => {
    it("toggles with Alt+C and defaults to medium effort", () => {
      behavior = createBehavior();
      expect(behavior.pill().label).toBe("low");

      behavior.run("toggle-continuous");
      expect(behavior.pill().label).toBe("medium");
      expect(textOf(behavior.container, ".betterprompt-notice")).toContain(
        "Continuous mode on",
      );

      behavior.run("toggle-continuous");
      expect(textOf(behavior.container, ".betterprompt-notice")).toContain(
        "Continuous mode off",
      );
    });

    it("honours a continuousEffort override", () => {
      behavior = createBehavior({
        continuous: true,
        continuousEffort: "high",
      });

      expect(behavior.pill().label).toBe("high · paid");
    });

    it("requests on a debounce with the medium effort while typing", async () => {
      behavior = createBehavior({
        continuous: true,
        quickModel: "subq/quick",
        effortLevels: [
          { name: "low", model: "subq/low" },
          { name: "medium", model: "subq/medium" },
        ],
      });
      behavior.setText("We fixed the login bug");

      await advance(1_199);
      expect(behavior.complete).not.toHaveBeenCalled();
      await advance(1);

      expect(behavior.complete).toHaveBeenCalledTimes(1);
      expect(behavior.complete.mock.calls[0][0]).toMatchObject({
        mode: "word",
        count: 1,
      });
      expect(keys(behavior.complete.mock.calls[0][0].models)[0]).toBe(
        "subq/medium",
      );
    });

    it("applies only the latest continuous result when typing quickly", async () => {
      behavior = createBehavior({ continuous: true });
      const resolvers: Array<(value: unknown) => void> = [];
      behavior.complete.mockImplementation(
        () => new Promise((resolve) => resolvers.push(resolve)),
      );
      behavior.setText("We fixed");
      await advance(1_200);
      expect(behavior.complete).toHaveBeenCalledTimes(1);

      behavior.setText("We fixed the login bug");
      await advance(1_200);
      expect(behavior.complete).toHaveBeenCalledTimes(2);

      resolvers[0]({
        suggestions: ["stale result"],
        model: { providerID: "old", modelID: "old" },
      });
      await flush();
      resolvers[1]({
        suggestions: ["fresh result"],
        model: { providerID: "new", modelID: "new" },
      });
      await flush();

      expect(textOf(behavior.container, ".betterprompt-text")).toContain(
        "fresh result",
      );
      expect(behavior.container.textContent).not.toContain("stale result");
    });

    it("stops refreshing when continuous mode is turned off", async () => {
      behavior = createBehavior({ continuous: true, autoWord: false });
      behavior.complete.mockResolvedValueOnce({
        suggestions: [],
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.setText("We fixed");
      await advance(1_200);
      expect(behavior.complete).toHaveBeenCalledTimes(1);

      behavior.run("toggle-continuous");
      behavior.setText("We fixed the login bug");
      await advance(2_400);

      expect(behavior.complete).toHaveBeenCalledTimes(1);
    });

    it("stays quiet after the panel is dismissed", async () => {
      behavior = createBehavior({ continuous: true, autoWord: false });
      behavior.setText("We fixed");
      await advance(1_200);
      expect(behavior.complete).toHaveBeenCalledTimes(1);

      behavior.run("dismiss-suggestion");
      behavior.setText("We fixed the login bug");
      await advance(2_400);

      expect(behavior.complete).toHaveBeenCalledTimes(1);
    });
  });

  describe("subagent sessions", () => {
    // A subagent's child session: its prompt is written by the agent that
    // spawned it, so BetterPrompt must leave it alone.
    const subagent = { session: { parentID: "ses_parent" } };

    it("does not open an automatic word hint", async () => {
      behavior = createBehavior({}, undefined, subagent);
      behavior.setText("We fixed the login bug");

      await advance(2_000);

      expect(behavior.complete).not.toHaveBeenCalled();
      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).toBeNull();
    });

    it("does not refresh in continuous mode", async () => {
      behavior = createBehavior({ continuous: true }, undefined, subagent);
      behavior.setText("We fixed the login bug");

      await advance(2_400);

      expect(behavior.complete).not.toHaveBeenCalled();
      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).toBeNull();
    });

    it("does not open the panel from a command", async () => {
      behavior = createBehavior({}, undefined, subagent);
      behavior.setText("We fixed the login bug");

      behavior.run("complete-word");
      await flush();

      expect(behavior.complete).not.toHaveBeenCalled();
      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).toBeNull();
    });

    it("does not autocorrect", () => {
      behavior = createBehavior({}, undefined, subagent);
      behavior.setText(TYPO_THE);

      const event = behavior.press(" ");

      expect(behavior.setText).not.toHaveBeenCalledWith("the ");
      expect(event.defaultPrevented).toBe(false);
    });

    it("still hints in a root session", async () => {
      behavior = createBehavior({}, undefined, { session: {} });
      behavior.setText("We fixed the login bug");

      await advance(900);

      expect(behavior.complete).toHaveBeenCalledTimes(1);
    });
  });

  describe("model fallback", () => {
    /** A composer model that must never leak into completion defaults. */
    const fable = () => ({
      providerID: "other",
      modelID: "fable",
      variant: "medium",
    });

    it("never defaults to the composer model in any mode or effort level", async () => {
      for (const mode of [
        "complete-word",
        "complete-paragraph",
        "complete-prompt",
      ] as const) {
        for (let level = 0; level < 3; level++) {
          const current = createBehavior({}, fable);
          current.setText("We fixed the login bug");
          for (let i = 0; i < level; i++) current.run("increase-effort");
          current.run(mode);
          await flush();
          if (mode === "complete-prompt") {
            // Free effort levels ask whether to use paid models (decline);
            // the paid level asks to confirm the whole-prompt rewrite (accept).
            current.run(level < 2 ? "dismiss-suggestion" : "accept-suggestion");
            await flush();
          }
          expect(
            current.complete.mock.calls.length,
            `${mode} level ${level}`,
          ).toBeGreaterThan(0);
          const models = keys(current.complete.mock.calls[0][0].models);
          expect(models[0]).toBe("subq/subq-savant-1.4");
          expect(models).not.toContain("other/fable");
          current.dispose();
        }
      }
    });

    it("resolves a composer-role level in the pill and the request chain", async () => {
      behavior = createBehavior(
        {
          quickModel: "subq/quick",
          smartModel: "subq/smart",
          effortLevels: [
            { name: "low", model: "quick", count: 2 },
            { name: "composer", model: "composer", count: 2 },
          ],
        },
        fable,
      );
      behavior.run("increase-effort");

      const view = behavior.pill();
      expect(view.label).toContain("composer");
      const row = view.rows?.find((item) => item.label === "composer");
      // The row names the real model instead of the raw role token, and the
      // marker says where it came from.
      expect(row?.detail).toContain("other/fable#medium");
      expect(row?.detail).toContain("composer");
      // The active level's resolved model is visible in the title too.
      expect(view.title).toContain("other/fable#medium");

      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();

      const models = behavior.complete.mock.calls[0][0].models as Array<{
        providerID: string;
        modelID: string;
        variant?: string;
      }>;
      expect(models).toContainEqual({
        providerID: "other",
        modelID: "fable",
        variant: "medium",
      });
      expect(keys(models)[0]).toBe("other/fable");
    });

    it("keeps the composer model out of default-level chains", async () => {
      behavior = createBehavior(
        { quickModel: "subq/quick", smartModel: "subq/smart" },
        fable,
      );
      for (let level = 0; level < 3; level++) {
        if (level > 0) behavior.run("increase-effort");
        behavior.setText(`We fixed the login bug ${level}`);
        behavior.run("complete-word");
        await flush();
        const models = keys(behavior.complete.mock.calls[level][0].models);
        expect(models).not.toContain("other/fable");
        expect(models).toContain(level === 2 ? "subq/smart" : "subq/quick");
        behavior.run("dismiss-suggestion");
      }
    });

    it("defaults to the first local model before the free model", async () => {
      behavior = createBehavior(
        { localModels: ["ollama/tiny", "ollama/big"] },
        fable,
      );
      behavior.setText("We fixed the login bug");
      for (let level = 0; level < 3; level++) {
        if (level > 0) behavior.run("increase-effort");
        behavior.run("complete-word");
        await flush();
        const models = keys(behavior.complete.mock.calls[level][0].models);
        expect(models[0]).toBe("ollama/tiny");
        expect(models).not.toContain("other/fable");
        behavior.run("dismiss-suggestion");
      }
    });

    it("keeps the model chain independent of the composer model when auto-fallback switches it", async () => {
      let composerModel = {
        providerID: "other",
        modelID: "fable",
        variant: "medium",
      };
      behavior = createBehavior({}, () => composerModel);
      behavior.complete.mockResolvedValue({
        suggestions: ["We fixed the login bug by retrying."],
        model: { providerID: "subq", modelID: "subq-savant-1.4" },
      });
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      const first = keys(behavior.complete.mock.calls[0][0].models);

      behavior.run("dismiss-suggestion");
      // opencode-auto-fallback switches the session model in place.
      composerModel = {
        providerID: "other",
        modelID: "fable-max",
        variant: "max",
      };
      behavior.setText("We fixed the login bug again");
      behavior.run("complete-word");
      await flush();
      const second = keys(behavior.complete.mock.calls[1][0].models);

      expect(second).toEqual(first);
      expect(first.join(" ")).not.toContain("fable");
      expect(second.join(" ")).not.toContain("fable");
      // The panel names the model that answered, never the composer's.
      expect(textOf(behavior.container, ".betterprompt-model")).toContain(
        "via subq/subq-savant-1.4",
      );
    });

    it("tries local models first at low effort and paid models first at high effort", async () => {
      behavior = createBehavior({
        quickModel: "subq/quick",
        smartModel: "subq/smart",
        localModels: ["ollama/qwen2.5:0.5b"],
        fallbackModels: ["other/fallback"],
      });
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      expect(keys(behavior.complete.mock.calls[0][0].models)).toEqual([
        "ollama/qwen2.5:0.5b",
        "subq/quick",
        "subq/smart",
        "other/fallback",
      ]);

      behavior.run("dismiss-suggestion");
      behavior.run("increase-effort");
      behavior.run("increase-effort");
      behavior.run("complete-word");
      await flush();
      expect(keys(behavior.complete.mock.calls[1][0].models)).toEqual([
        "subq/smart",
        "subq/quick",
        "other/fallback",
        "ollama/qwen2.5:0.5b",
      ]);
    });

    it("puts external models before local ones for prompt completion", async () => {
      behavior = createBehavior({
        quickModel: "subq/quick",
        localModels: ["ollama/tiny"],
      });
      behavior.setText("We fixed the login bug");

      behavior.run("complete-prompt");
      await flush();
      behavior.run("accept-suggestion");
      await flush();

      expect(keys(behavior.complete.mock.calls[0][0].models)).toEqual([
        "subq/quick",
        "ollama/tiny",
      ]);
    });

    it("tries the recently successful model first next time", async () => {
      behavior = createBehavior();
      behavior.complete.mockResolvedValue({
        suggestions: ["first suggestion"],
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();

      behavior.run("regenerate-suggestion");
      await flush();

      expect(keys(behavior.complete.mock.calls[1][0].models)[0]).toBe(
        "subq/savant",
      );
    });

    it("notifies once per failure episode and reports recovery", async () => {
      const current = createBehavior();
      behavior = current;
      current.complete.mockRejectedValue(new Error("boom"));
      current.setText("We fixed the login bug");
      await advance(900);
      expect(current.complete).toHaveBeenCalledTimes(1);
      const notices = () =>
        current.container.querySelectorAll(".betterprompt-notice");
      expect(notices()).toHaveLength(1);
      expect(notices()[0].textContent).toContain(
        "Completions unavailable: boom",
      );
      expect(notices()[0].textContent).toContain("Retrying in 2s");

      // Automatic requests stay quiet while backing off.
      behavior.setText("We fixed the login bug again");
      await advance(900);
      expect(behavior.complete).toHaveBeenCalledTimes(1);

      // A manual retry reports the error in the panel, not a second notice.
      behavior.run("complete-word");
      await flush();
      expect(behavior.complete).toHaveBeenCalledTimes(2);
      expect(notices()).toHaveLength(1);
      expect(textOf(behavior.container, ".betterprompt-error")).toBe("boom");

      behavior.complete.mockResolvedValue({
        suggestions: ["We fixed the login bug by retrying the request."],
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.run("regenerate-suggestion");
      await flush();

      expect(notices()[0]?.textContent).toContain(
        "Completion model recovered.",
      );
      expect(
        behavior.container.querySelector(".betterprompt-error"),
      ).toBeNull();
    });
  });

  describe("settings page", () => {
    it("registers the slot and searchable settings entries", () => {
      behavior = createBehavior();
      const slot = behavior.added.find((item) => item.component === Slot);
      if (!slot) throw new Error("the plugin did not register a slot");
      expect((slot.props as { at: string }).at).toBe("window.bottom");

      const pageEntry = behavior.added.find(
        (item) => item.component === SettingsPage,
      );
      if (!pageEntry) throw new Error("the plugin did not register settings");
      const page = pageEntry.props as {
        id: string;
        title: string;
        entries: Array<{ id: string }>;
      };
      expect(page.id).toBe("betterprompt");
      expect(page.title).toBe("BetterPrompt");
      expect(page.entries.map((entry) => entry.id)).toEqual([
        "models",
        "download",
        "effort",
        "count",
        "panel-height",
        "continuous",
        "continuous-delay",
        "terse",
        "auto-word",
        "combine-paid",
        "context-compaction",
        "hotkeys",
        "autocorrect",
        "autocorrect-touch",
        "map-only",
        "vale",
        "vale-config",
        "vale-style",
        "harper",
        "proselint",
        "feedback",
        "cache",
        "personalize",
      ]);
    });

    it("renders the model, download and effort rows", async () => {
      behavior = createBehavior();

      const settings = behavior.renderSettings();
      await flush();

      expect(textOf(settings, "h1")).toBe("BetterPrompt");
      // The mark in the page header, the same drawing as the panel's.
      const logo = settings.querySelector(".ui-actions .betterprompt-logo");
      expect(logo?.querySelector("svg title")?.textContent).toBe(
        "BetterPrompt",
      );
      expect(logo?.querySelector("svg")?.getAttribute("aria-label")).toBe(
        "BetterPrompt",
      );
      expect(textOf(settings, '[data-id="models"]')).toContain(
        "Quick: subq/subq-savant-1.4 (free)",
      );
      expect(textOf(settings, '[data-id="models"]')).toContain(
        "Smart: subq/subq-savant-1.4 (free)",
      );
      expect(textOf(settings, '[data-id="models"]')).toContain("Local: none");
      expect(textOf(settings, '[data-id="models"]')).toContain(
        "Fallbacks: none",
      );
      expect(textOf(settings, '[data-id="effort"]')).toContain(
        "low → medium → high (paid)",
      );
      expect(textOf(settings, '[data-id="download"]')).toContain(
        "Ollama is not running",
      );
      expect(textOf(settings, '[data-id="download"]')).toContain(
        "ollama pull qwen2.5:0.5b",
      );
      expect(
        button(settings, "Download qwen2.5:0.5b (Ollama not running)")
          ?.disabled,
      ).toBe(true);
    });

    it("toggles continuous mode from the settings switch", async () => {
      behavior = createBehavior();
      const settings = behavior.renderSettings();
      await flush();

      const toggle = settings.querySelector<HTMLInputElement>(
        '[data-id="continuous"] input[type="checkbox"]',
      );
      expect(toggle?.checked).toBe(false);
      if (!toggle) throw new Error("the continuous switch did not render");
      toggle.checked = true;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));

      expect(textOf(behavior.container, ".betterprompt-notice")).toContain(
        "Continuous mode on",
      );
    });

    it("toggles autocorrect from the settings switch", async () => {
      behavior = createBehavior();
      const settings = behavior.renderSettings();
      await flush();

      const toggle = settings.querySelector<HTMLInputElement>(
        '[data-id="autocorrect"] input[type="checkbox"]',
      );
      expect(toggle?.checked).toBe(true);
      if (!toggle) throw new Error("the autocorrect switch did not render");
      toggle.checked = false;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));

      expect(behavior.pill().label).toContain("autocorrect off");
    });

    it("toggles terse mode from the settings switch and keeps Alt+T in sync", async () => {
      behavior = createBehavior();
      const settings = behavior.renderSettings();
      await flush();

      const toggle = settings.querySelector<HTMLInputElement>(
        '[data-id="terse"] input[type="checkbox"]',
      );
      expect(toggle?.checked).toBe(false);
      if (!toggle) throw new Error("the terse switch did not render");
      toggle.checked = true;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));

      expect(behavior.pill().label).toBe("low · terse");
      expect(behavior.command("toggle-terse").title).toBe(
        "Turn off terse mode",
      );

      // The hotkey flips the same signal, and the switch follows it back.
      behavior.run("toggle-terse");
      expect(behavior.pill().label).toBe("low");
      expect(toggle.checked).toBe(false);
      expect(behavior.command("toggle-terse").title).toBe("Turn on terse mode");
    });

    it("toggles paid combining from the settings switch and keeps Alt+P in sync", async () => {
      behavior = createBehavior();
      const settings = behavior.renderSettings();
      await flush();

      const toggle = settings.querySelector<HTMLInputElement>(
        '[data-id="combine-paid"] input[type="checkbox"]',
      );
      expect(toggle?.checked).toBe(false);
      if (!toggle) throw new Error("the paid combine switch did not render");
      toggle.checked = true;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));

      expect(behavior.command("toggle-combine-paid").title).toBe(
        "Turn off paid models for combining",
      );

      behavior.run("toggle-combine-paid");
      expect(toggle.checked).toBe(false);
      expect(behavior.command("toggle-combine-paid").title).toBe(
        "Turn on paid models for combining",
      );
    });

    it("toggles automatic word completion from the settings switch", async () => {
      behavior = createBehavior();
      const settings = behavior.renderSettings();
      await flush();

      const toggle = settings.querySelector<HTMLInputElement>(
        '[data-id="auto-word"] input[type="checkbox"]',
      );
      expect(toggle?.checked).toBe(true);
      if (!toggle) throw new Error("the auto word switch did not render");
      toggle.checked = false;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));

      behavior.setText("We fixed the login bug");
      await advance(2_000);
      expect(behavior.complete).not.toHaveBeenCalled();

      toggle.checked = true;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
      behavior.setText("We fixed the login bug again");
      await advance(900);
      expect(behavior.complete).toHaveBeenCalledTimes(1);
    });

    it("toggles touch autocorrect from the settings switch", () => {
      // The plugin reads the bare `matchMedia`, which vitest copies from the
      // happy-dom window: patch the global, not the window property.
      const original = globalThis.matchMedia;
      globalThis.matchMedia = ((query: string) => ({
        matches: query.includes("coarse"),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      })) as typeof globalThis.matchMedia;
      try {
        behavior = createBehavior({ autocorrectTouch: true });
        behavior.setText(TYPO_THE);
        behavior.press(" ");
        expect(behavior.setText).toHaveBeenCalledWith("the ");

        const settings = behavior.renderSettings();
        const toggle = settings.querySelector<HTMLInputElement>(
          '[data-id="autocorrect-touch"] input[type="checkbox"]',
        );
        expect(toggle?.checked).toBe(true);
        if (!toggle)
          throw new Error("the touch autocorrect switch did not render");
        toggle.checked = false;
        toggle.dispatchEvent(new Event("change", { bubbles: true }));

        behavior.setText(TYPO_THE);
        behavior.setText.mockClear();
        behavior.press(" ");
        expect(behavior.setText).not.toHaveBeenCalled();
      } finally {
        globalThis.matchMedia = original;
      }
    });

    it("toggles map-only and sends it to the server correction", async () => {
      behavior = createBehavior();
      const settings = behavior.renderSettings();
      await flush();

      const toggle = settings.querySelector<HTMLInputElement>(
        '[data-id="map-only"] input[type="checkbox"]',
      );
      expect(toggle?.checked).toBe(false);
      if (!toggle) throw new Error("the map only switch did not render");
      toggle.checked = true;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));

      behavior.setText("zebra blorpt");
      behavior.press(" ");
      await flush();

      expect(behavior.correct).toHaveBeenCalledWith({
        text: "zebra blorpt",
        lang: undefined,
        mapOnly: true,
        enabled: true,
      });
    });

    it("renders the proselint switch and feeds it into the request", async () => {
      behavior = createBehavior();
      const settings = behavior.renderSettings();
      await flush();

      const toggle = settings.querySelector<HTMLInputElement>(
        '[data-id="proselint"] input[type="checkbox"]',
      );
      expect(toggle?.checked).toBe(true);
      if (!toggle) throw new Error("the proselint switch did not render");
      toggle.checked = false;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));

      behavior.setText("We fixed the login bug");
      behavior.run("complete-prompt");
      await flush();
      behavior.run("accept-suggestion");
      await flush();

      expect(behavior.complete.mock.calls[0][0].proselint).toEqual({
        enabled: false,
      });
    });

    it("lists the configured models", async () => {
      behavior = createBehavior({
        quickModel: "subq/quick",
        smartModel: "subq/smart",
        localModels: ["ollama/tiny"],
        fallbackModels: ["other/fb"],
      });

      const settings = behavior.renderSettings();
      await flush();

      expect(textOf(settings, '[data-id="models"]')).toContain(
        "Quick: subq/quick",
      );
      expect(textOf(settings, '[data-id="models"]')).toContain(
        "Smart: subq/smart",
      );
      expect(textOf(settings, '[data-id="models"]')).toContain(
        "Local: ollama/tiny",
      );
      expect(textOf(settings, '[data-id="models"]')).toContain(
        "Fallbacks: other/fb",
      );
    });

    it("renders the Vale controls and feeds them into the request", async () => {
      behavior = createBehavior();
      const settings = behavior.renderSettings();
      await flush();

      const toggle = settings.querySelector<HTMLInputElement>(
        '[data-id="vale"] input[type="checkbox"]',
      );
      expect(toggle?.checked).toBe(true);
      if (!toggle) throw new Error("the Vale switch did not render");
      toggle.checked = false;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));

      const input = settings.querySelector<HTMLInputElement>(
        '[data-id="vale-config"] input',
      );
      if (!input) throw new Error("the Vale config input did not render");
      input.value = "/tmp/.vale.ini";
      input.dispatchEvent(new Event("input", { bubbles: true }));

      const select = settings.querySelector<HTMLSelectElement>(
        '[data-id="vale-style"] select',
      );
      if (!select) throw new Error("the Vale profile select did not render");
      select.value = "Google";
      select.dispatchEvent(new Event("change", { bubbles: true }));

      behavior.setText("We fixed the login bug");
      behavior.run("complete-prompt");
      await flush();
      behavior.run("accept-suggestion");
      await flush();

      expect(behavior.complete.mock.calls[0][0].vale).toEqual({
        enabled: false,
        config: "/tmp/.vale.ini",
        style: "Google",
      });
    });

    it("renders the Harper switch and feeds it into the request", async () => {
      behavior = createBehavior();
      const settings = behavior.renderSettings();
      await flush();

      const toggle = settings.querySelector<HTMLInputElement>(
        '[data-id="harper"] input[type="checkbox"]',
      );
      expect(toggle?.checked).toBe(true);
      if (!toggle) throw new Error("the Harper switch did not render");
      toggle.checked = false;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));

      behavior.setText("We fixed the login bug");
      behavior.run("complete-prompt");
      await flush();
      behavior.run("accept-suggestion");
      await flush();

      expect(behavior.complete.mock.calls[0][0].harper).toEqual({
        enabled: false,
      });
    });

    it("renders the context compaction controls and feeds them into the request", async () => {
      behavior = createBehavior({ contextCompaction: true });
      const settings = behavior.renderSettings();
      await flush();

      const toggle = settings.querySelector<HTMLInputElement>(
        '[data-id="context-compaction"] input[type="checkbox"]',
      );
      expect(toggle?.checked).toBe(true);
      if (!toggle)
        throw new Error("the context compaction switch did not render");
      toggle.checked = false;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));

      const threshold = settings.querySelector<HTMLInputElement>(
        '[data-id="context-compaction"] input:not([type="checkbox"])',
      );
      if (!threshold)
        throw new Error("the context compaction threshold did not render");
      expect(threshold.value).toBe("6000");
      threshold.value = "8000";
      threshold.dispatchEvent(new Event("input", { bubbles: true }));

      behavior.setText("We fixed the login bug");
      behavior.run("complete-prompt");
      await flush();
      behavior.run("accept-suggestion");
      await flush();

      expect(behavior.complete.mock.calls[0][0].contextCompaction).toEqual({
        enabled: false,
        threshold: 8000,
      });
    });

    it("bypasses the cache while compaction may rewrite the context", async () => {
      behavior = createBehavior({
        contextCompaction: true,
        contextCompactionThreshold: 100,
        effort: 1,
      });
      behavior.setText("x".repeat(200));
      behavior.run("complete-prompt");
      await flush();
      behavior.run("accept-suggestion");
      await flush();

      expect(behavior.complete).toHaveBeenCalled();
      expect(behavior.cacheGet).not.toHaveBeenCalled();
      expect(behavior.cachePut).not.toHaveBeenCalled();

      // Below the threshold the context is deterministic, so the cache is
      // used again.
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      expect(behavior.cacheGet).toHaveBeenCalled();
      expect(behavior.cachePut).toHaveBeenCalled();
    });

    it("shows the cache sizes, clears both copies and passes the ttl along", async () => {
      behavior = createBehavior({ effort: 1 });
      behavior.cacheStats.mockResolvedValueOnce({ size: 3 });
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();

      const settings = behavior.renderSettings();
      await flush();
      // One batch is in the local LRU, three rows in the server store.
      expect(textOf(settings, '[data-id="cache"]')).toContain("Local: 1");
      expect(textOf(settings, '[data-id="cache"]')).toContain("Server: 3");

      const ttl = settings.querySelector<HTMLInputElement>(
        '[data-id="cache"] input',
      );
      if (!ttl) throw new Error("the cache TTL input did not render");
      ttl.value = "5000";
      ttl.dispatchEvent(new Event("input", { bubbles: true }));

      behavior.setText("We fixed the login bug again");
      behavior.run("complete-word");
      await flush();
      expect(behavior.cacheGet).toHaveBeenLastCalledWith(
        expect.objectContaining({ ttl: 5000 }),
      );

      button(settings, "Clear cache")?.click();
      await flush();
      expect(behavior.cacheClear).toHaveBeenCalled();
      expect(textOf(settings, '[data-id="cache"]')).toContain("Local: 0");
      expect(textOf(settings, '[data-id="cache"]')).toContain("Server: 0");
    });

    it("personalizes from feedback only after an explicit click", async () => {
      behavior = createBehavior();
      behavior.personalize.mockResolvedValueOnce({
        action: "preview",
        cases: 4,
        before: 0.25,
        after: 0.75,
        current: "",
        proposed: "- Prefer short sentences.",
        diff: [{ kind: "added", text: "- Prefer short sentences." }],
      });
      const settings = behavior.renderSettings();
      await flush();

      // Nothing runs until the user asks: no preview on mount.
      expect(behavior.personalize).not.toHaveBeenCalled();
      expect(button(settings, "Apply")?.disabled).toBe(true);

      button(settings, "Preview")?.click();
      await flush();

      expect(behavior.personalize).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "preview",
          feedbackPath: expect.any(String),
        }),
      );
      const row = textOf(settings, '[data-id="personalize"]');
      expect(row).toContain("4 feedback cases");
      expect(row).toContain("0.25");
      expect(row).toContain("0.75");
      expect(row).toContain("- Prefer short sentences.");
      // The preview RPC is served: no host-level "unknown method" reaches the row.
      expect(row).not.toContain("Unknown RPC method");

      button(settings, "Apply")?.click();
      await flush();
      expect(behavior.personalize).toHaveBeenLastCalledWith({
        action: "apply",
      });
      expect(textOf(settings, '[data-id="personalize"]')).not.toContain(
        "Unknown RPC method",
      );

      button(settings, "Reset")?.click();
      await flush();
      expect(behavior.personalize).toHaveBeenLastCalledWith({
        action: "reset",
      });
      expect(textOf(settings, '[data-id="personalize"]')).not.toContain(
        "Unknown RPC method",
      );
    });

    it("renders the personalization row as text and real controls", async () => {
      behavior = createBehavior();
      const settings = behavior.renderSettings();
      await flush();

      const row = settings.querySelector<HTMLElement>(
        '[data-id="personalize"]',
      );
      expect(row).toBeTruthy();
      if (!row) return;
      expect(row.textContent).not.toContain("[object Object]");
      expect(row.querySelector(".ui-row-title")?.textContent).toBe(
        "Personalize from my feedback",
      );
      expect(row.querySelector(".ui-row-description")?.textContent).toContain(
        "Runs the optimizer over your feedback log",
      );
      // The long description belongs to the row's text block only: repeating
      // it in the control slot is what squeezed the text into one word a line.
      expect(row.querySelector(".ui-row-control")?.textContent).not.toContain(
        "Runs the optimizer over your feedback log",
      );
      expect(button(settings, "Apply")).toBeTruthy();
      expect(button(settings, "Reset")).toBeTruthy();
    });

    it("shows an object RPC rejection as its message, not [object Object]", async () => {
      behavior = createBehavior();
      behavior.personalize.mockRejectedValueOnce({
        code: 500,
        message: "personalization model unavailable",
      });
      const settings = behavior.renderSettings();
      await flush();

      // Click the row's first action (the preview trigger) whichever label it
      // carries, so the test exercises the rejection path itself.
      settings
        .querySelector<HTMLElement>('[data-id="personalize"]')
        ?.querySelector<HTMLButtonElement>("button")
        ?.click();
      await flush();

      const row = textOf(settings, '[data-id="personalize"]');
      expect(row).not.toContain("[object Object]");
      expect(row).toContain("personalization model unavailable");
    });

    it("opens the model galleries", async () => {
      behavior = createBehavior();
      const settings = behavior.renderSettings();
      await flush();

      button(settings, "Browse models")?.click();
      button(settings, "OpenCode models")?.click();
      button(settings, "DwarfStar")?.click();

      expect(behavior.openExternal).toHaveBeenCalledWith(
        "https://ollama.com/library/qwen2.5",
      );
      expect(behavior.openExternal).toHaveBeenCalledWith(
        "https://opencode.ai/docs/models",
      );
      expect(behavior.openExternal).toHaveBeenCalledWith(
        "https://github.com/antirez/ds4",
      );
    });

    it("downloads a small local model and follows its progress", async () => {
      behavior = createBehavior();
      behavior.ollama.mockResolvedValue({
        available: true,
        models: ["qwen2.5:0.5b", "llama3"],
      });
      behavior.pullStatus.mockResolvedValue({
        state: "done",
        status: "success",
      });
      const settings = behavior.renderSettings();
      await flush();
      expect(textOf(settings, '[data-id="download"]')).toContain(
        "Ollama is running (2 models installed)",
      );

      button(settings, "Download qwen2.5:0.5b")?.click();
      await flush();
      expect(behavior.pull).toHaveBeenCalledWith({ model: "qwen2.5:0.5b" });
      expect(textOf(settings, '[data-id="download"]')).toContain(
        "Downloading qwen2.5:0.5b: starting",
      );
      expect(
        settings
          .querySelector(".betterprompt-progress span")
          ?.getAttribute("style"),
      ).toContain("5%");

      await advance(1_000);

      expect(textOf(settings, '[data-id="download"]')).toContain(
        "Downloaded qwen2.5:0.5b",
      );
      expect(behavior.pullStatus).toHaveBeenCalled();
    });

    it("refreshes the Ollama status", async () => {
      behavior = createBehavior();
      behavior.ollama.mockResolvedValue({ available: true, models: [] });
      const settings = behavior.renderSettings();
      await flush();
      expect(behavior.ollama).toHaveBeenCalledTimes(1);

      button(settings, "Refresh")?.click();
      await flush();

      expect(behavior.ollama).toHaveBeenCalledTimes(2);
      expect(textOf(settings, '[data-id="download"]')).toContain(
        "Ollama is running",
      );
    });
  });

  describe("proselint polish", () => {
    const finding = (check: string): Finding => ({
      check,
      message: `${check} issue`,
      line: 1,
      column: 1,
    });

    it("keeps the text when the linter finds nothing", async () => {
      const lint = vi.fn(() => []);
      const repair = vi.fn(async () => "changed");

      expect(await polishSuggestion("text", lint, repair)).toBe("text");
      expect(repair).not.toHaveBeenCalled();
    });

    it("accepts a repair that has fewer findings", async () => {
      const lint = vi.fn((value: string) =>
        value === "bad text" ? [finding("a"), finding("b")] : [],
      );
      const repair = vi.fn(async () => "good text");

      expect(await polishSuggestion("bad text", lint, repair)).toBe(
        "good text",
      );
    });

    it("rejects a repair that does not reduce the findings", async () => {
      const lint = vi.fn(() => [finding("a"), finding("b")]);
      const repair = vi.fn(async () => "still bad");

      expect(await polishSuggestion("bad text", lint, repair)).toBe("bad text");
    });

    it("rejects an empty repair", async () => {
      const lint = vi.fn(() => [finding("a")]);
      const repair = vi.fn(async () => "   ");

      expect(await polishSuggestion("bad text", lint, repair)).toBe("bad text");
    });

    it("keeps the text when the linter throws", async () => {
      const lint = vi.fn(() => {
        throw new Error("lint failed");
      });
      const repair = vi.fn(async () => "good text");

      expect(await polishSuggestion("bad text", lint, repair)).toBe("bad text");
      expect(repair).not.toHaveBeenCalled();
    });

    it("keeps the text when the repair throws", async () => {
      const lint = vi.fn(() => [finding("a")]);
      const repair = vi.fn(async () => {
        throw new Error("repair failed");
      });

      expect(await polishSuggestion("bad text", lint, repair)).toBe("bad text");
    });
  });

  describe("feedback", () => {
    let stateDir: string;
    const previousState = process.env.XDG_STATE_HOME;

    beforeEach(() => {
      stateDir = mkdtempSync(join(tmpdir(), "betterprompt-ui-feedback-"));
      process.env.XDG_STATE_HOME = stateDir;
    });

    afterEach(() => {
      if (previousState === undefined) delete process.env.XDG_STATE_HOME;
      else process.env.XDG_STATE_HOME = previousState;
      rmSync(stateDir, { recursive: true, force: true });
    });

    const events = (): Array<Record<string, unknown>> => {
      try {
        return readFileSync(
          join(stateDir, "betterprompt", "feedback.jsonl"),
          "utf8",
        )
          .split("\n")
          .filter((line) => line.trim().length > 0)
          .map((line) => JSON.parse(line) as Record<string, unknown>);
      } catch {
        return [];
      }
    };

    async function open(
      suggestions = ["first suggestion", "second suggestion"],
      options: Record<string, unknown> = {},
    ) {
      behavior = createBehavior(options);
      behavior.complete.mockResolvedValue({
        suggestions,
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      return behavior;
    }

    const cards = (current: Behavior) => [
      ...current.container.querySelectorAll<HTMLButtonElement>(
        ".betterprompt-card",
      ),
    ];

    it("records an accepted suggestion as a positive event", async () => {
      const current = await open();

      accept(current);

      expect(events()).toHaveLength(1);
      expect(events()[0]).toMatchObject({
        action: "accept",
        mode: "word",
        effort: "low",
        index: 0,
        count: 2,
        recommended: true,
        text: "We fixed the login bug",
        suggestion: "first suggestion",
        weight: 1,
      });
    });

    it("records a combined suggestion as a positive event", async () => {
      const current = await open();
      cards(current)[0].dispatchEvent(
        new MouseEvent("click", { bubbles: true, ctrlKey: true }),
      );
      cards(current)[1].dispatchEvent(
        new MouseEvent("click", { bubbles: true, ctrlKey: true }),
      );
      current.complete.mockResolvedValueOnce({
        suggestions: ["combined result"],
        model: { providerID: "subq", modelID: "savant" },
      });

      current.run("accept-suggestion");
      current.run("accept-suggestion");
      await flush();

      expect(events()).toHaveLength(1);
      expect(events()[0]).toMatchObject({
        action: "combine",
        suggestion: "combined result",
        weight: 1,
      });
    });

    it("records Esc on the recommended suggestion as a heavier skip", async () => {
      const current = await open();

      current.run("dismiss-suggestion");

      expect(events()).toHaveLength(1);
      expect(events()[0]).toMatchObject({
        action: "skip",
        index: 0,
        recommended: true,
        suggestion: "first suggestion",
        weight: 3,
      });
    });

    it("records a skip of another suggestion with the ordinary weight", async () => {
      const current = await open();
      current.run("next-suggestion");
      current.run("next-suggestion");

      current.run("dismiss-suggestion");

      expect(events()).toHaveLength(1);
      expect(events()[0]).toMatchObject({
        action: "skip",
        index: 1,
        recommended: false,
        suggestion: "second suggestion",
        weight: 1,
      });
    });

    it("records a discarded suggestion as a skip and hides it", async () => {
      const current = await open();

      current.run("next-suggestion");
      current.run("accept-suggestion");
      current.run("dismiss-suggestion");

      expect(events()).toHaveLength(1);
      expect(events()[0]).toMatchObject({
        action: "skip",
        index: 0,
        recommended: true,
        suggestion: "first suggestion",
        weight: 3,
      });
      expect(cards(current)).toHaveLength(1);
      expect(current.setText).not.toHaveBeenCalledWith("first suggestion");
    });

    it("records a discarded second suggestion with the ordinary weight", async () => {
      const current = await open();
      current.run("next-suggestion");
      current.run("next-suggestion");

      current.run("accept-suggestion");
      current.run("dismiss-suggestion");

      expect(events()).toHaveLength(1);
      expect(events()[0]).toMatchObject({
        action: "skip",
        index: 1,
        recommended: false,
        suggestion: "second suggestion",
        weight: 1,
      });
    });

    it("records regenerate for the previous suggestion", async () => {
      const current = await open();

      current.run("next-suggestion");
      current.run("regenerate-suggestion");
      await flush();

      expect(events()).toHaveLength(1);
      expect(events()[0]).toMatchObject({
        action: "regenerate",
        suggestion: "first suggestion",
      });
    });

    it("records a click away as a skip and keeps clicks inside the panel", async () => {
      const current = await open();

      cards(current)[0].dispatchEvent(
        new MouseEvent("pointerdown", { bubbles: true }),
      );
      expect(events()).toHaveLength(0);
      expect(
        current.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();

      document.body.dispatchEvent(
        new MouseEvent("pointerdown", { bubbles: true }),
      );

      expect(events()).toHaveLength(1);
      expect(events()[0]).toMatchObject({ action: "skip", weight: 3 });
      expect(current.container.querySelector(".betterprompt-panel")).toBeNull();
    });

    it("records nothing when feedback is disabled", async () => {
      const current = await open(undefined, { feedback: false });

      accept(current);

      expect(events()).toEqual([]);
    });

    it("stops recording when the settings switch turns feedback off", async () => {
      const current = await open();
      const settings = current.renderSettings();
      await flush();

      const toggle = settings.querySelector<HTMLInputElement>(
        '[data-id="feedback"] input[type="checkbox"]',
      );
      expect(toggle?.checked).toBe(true);
      if (!toggle) throw new Error("the feedback switch did not render");
      toggle.checked = false;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));

      accept(current);

      expect(events()).toEqual([]);
    });

    it("records at the configured path and follows the settings input", async () => {
      const configured = join(stateDir, "configured", "feedback.jsonl");
      const current = await open(undefined, { feedbackPath: configured });
      const settings = current.renderSettings();
      await flush();

      const input = settings.querySelector<HTMLInputElement>(
        '[data-id="feedback"] input:not([type="checkbox"])',
      );
      expect(input?.value).toBe(configured);
      if (!input) throw new Error("the feedback path input did not render");

      const changed = join(stateDir, "changed", "feedback.jsonl");
      input.value = changed;
      input.dispatchEvent(new Event("input", { bubbles: true }));

      accept(current);

      expect(readFileSync(changed, "utf8")).toContain('"action":"accept"');
      expect(existsSync(configured)).toBe(false);
    });
  });

  describe("panel controls and prompt box", () => {
    async function open(
      suggestions = ["first suggestion", "second suggestion"],
    ) {
      behavior = createBehavior();
      behavior.complete.mockResolvedValue({
        suggestions,
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();
      return behavior;
    }

    const promptInput = (current: Behavior) =>
      current.container.querySelector<HTMLTextAreaElement>(
        ".betterprompt-prompt-input",
      );

    const controls = (current: Behavior) =>
      current.container.querySelector<HTMLElement>(".betterprompt-controls");

    it("renders a widget for every value hotkey", async () => {
      const current = await open();
      const strip = controls(current);
      expect(strip).not.toBeNull();

      // effort -> slider, over the three default levels
      const slider = strip?.querySelector<HTMLInputElement>(
        'input[type="range"]',
      );
      expect(slider).not.toBeNull();
      expect(slider?.max).toBe("2");
      expect(slider?.value).toBe("0");

      // completion mode -> select box
      const select = strip?.querySelector<HTMLSelectElement>("select");
      expect(select).not.toBeNull();
      expect([...(select?.options ?? [])].map((item) => item.value)).toEqual([
        "word",
        "paragraph",
        "prompt",
      ]);

      // suggestion count -> stepper
      expect(
        strip?.querySelector(".betterprompt-stepper output")?.textContent,
      ).toBe("2");

      // terse, continuous, autocorrect, paid combine, context compaction
      expect(strip?.querySelectorAll('input[type="checkbox"]')).toHaveLength(5);
    });

    it("changes the effort from the slider and asks again", async () => {
      const current = await open();
      const slider = current.container.querySelector<HTMLInputElement>(
        'input[type="range"]',
      );
      if (!slider) throw new Error("the effort slider did not render");
      slider.value = "2";
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      slider.dispatchEvent(new Event("change", { bubbles: true }));
      await flush();

      expect(textOf(current.container, ".betterprompt-head")).toContain("high");
      expect(current.complete.mock.calls.length).toBeGreaterThan(1);
    });

    it("changes the completion mode from the select", async () => {
      const current = await open();
      const select =
        current.container.querySelector<HTMLSelectElement>("select");
      if (!select) throw new Error("the mode select did not render");
      select.value = "paragraph";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await flush();

      const calls = current.complete.mock.calls as unknown[][];
      const last = calls[calls.length - 1]?.[0] as { mode?: string };
      expect(last.mode).toBe("paragraph");
    });

    it("flips the switches and the count stepper", async () => {
      const current = await open();
      const boxes = [
        ...current.container.querySelectorAll<HTMLInputElement>(
          '.betterprompt-controls input[type="checkbox"]',
        ),
      ];
      // terse, continuous, autocorrect, paid combine, compaction
      const flip = (box: HTMLInputElement) => {
        box.checked = !box.checked;
        box.dispatchEvent(new Event("change", { bubbles: true }));
      };
      flip(boxes[0]);
      expect(current.pill().label).toContain("terse");
      flip(boxes[2]);
      expect(textOf(current.container, ".betterprompt-autocorrect")).toContain(
        "off",
      );
      const plus = current.container.querySelector<HTMLButtonElement>(
        '.betterprompt-stepper-button[aria-label="More suggestions per request"]',
      );
      plus?.click();
      expect(
        current.container.querySelector(".betterprompt-stepper output")
          ?.textContent,
      ).toBe("3");
    });

    it("opens a focused prompt box with the composer text", async () => {
      const current = await open();
      const input = promptInput(current);
      expect(input).not.toBeNull();
      expect(input?.value).toBe("We fixed the login bug");
      expect(document.activeElement).toBe(input);
    });

    it("keeps the box available while a confirm bar is showing", async () => {
      behavior = createBehavior();
      behavior.run("increase-effort");
      behavior.run("increase-effort");
      behavior.setText("We fixed the login bug");
      behavior.run("complete-prompt");
      await flush();

      expect(
        behavior.container.querySelector(".betterprompt-confirm"),
      ).not.toBeNull();
      const input = promptInput(behavior);
      expect(input).not.toBeNull();
      expect(input?.value).toBe("We fixed the login bug");

      // Enter in the box serves the confirmation instead of editing.
      input?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
      await flush();
      expect(behavior.complete).toHaveBeenCalledTimes(1);
      expect(
        behavior.container.querySelector(".betterprompt-confirm"),
      ).toBeNull();
    });

    it("keeps the box visible but unfocused for an automatic hint", async () => {
      behavior = createBehavior({ continuous: true });
      behavior.complete.mockResolvedValue({
        suggestions: ["first suggestion"],
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.setText("We fixed the login bug");
      await advance(1_200);

      expect(
        behavior.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();
      const input = promptInput(behavior);
      expect(input).not.toBeNull();
      expect(input?.value).toBe("We fixed the login bug");
      expect(document.activeElement).not.toBe(input);
    });

    it("re-asserts the box focus when the host moves it to the composer", async () => {
      const current = await open();
      const input = promptInput(current);
      if (!input) throw new Error("the prompt box did not render");
      expect(document.activeElement).toBe(input);

      // The host focuses the composer right after the slot mounts.
      const composerInput = document.createElement("textarea");
      document.body.appendChild(composerInput);
      composerInput.focus();
      expect(document.activeElement).toBe(composerInput);

      // A retry frame puts the focus back in the box.
      await advance(50);

      expect(document.activeElement).toBe(input);
    });

    it("stops re-focusing once the user clicks elsewhere", async () => {
      const current = await open();
      const input = promptInput(current);
      if (!input) throw new Error("the prompt box did not render");

      const composerInput = document.createElement("textarea");
      document.body.appendChild(composerInput);
      composerInput.dispatchEvent(
        new MouseEvent("pointerdown", { bubbles: true }),
      );
      composerInput.focus();

      await advance(100);

      // The click cancelled the retries: focus stays where the user put it.
      expect(document.activeElement).toBe(composerInput);
    });

    it("re-syncs the box until the user edits it", async () => {
      const current = await open();
      const input = promptInput(current);
      if (!input) throw new Error("the prompt box did not render");

      // Untouched: a composer change refreshes the draft.
      current.setText("composer changed");
      await flush();
      expect(input.value).toBe("composer changed");

      // A box edit wins over later composer changes.
      input.value = "typed in the box";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      current.setText("composer changed again");
      await flush();
      expect(input.value).toBe("typed in the box");

      // Discarding re-syncs it with the composer.
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await flush();
      expect(promptInput(current)?.value).toBe("composer changed again");
    });

    it("replaces the composer text on accept and never sends", async () => {
      const current = await open();
      const input = promptInput(current);
      if (!input) throw new Error("the prompt box did not render");
      input.value = "edited prompt";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      current.setText.mockClear();

      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
      await flush();

      expect(current.setText).toHaveBeenCalledWith("edited prompt");
      expect(current.send).not.toHaveBeenCalled();
      // The panel stays open, so the box stays available with the new text.
      expect(promptInput(current)?.value).toBe("edited prompt");
      expect(current.focus).toHaveBeenCalled();
    });

    it("undoes the replacement until the composer is edited", async () => {
      const current = await open();
      const input = promptInput(current);
      if (!input) throw new Error("the prompt box did not render");
      input.value = "edited prompt";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
      await flush();
      expect(current.text()).toBe("edited prompt");

      const undo = current.container.querySelector<HTMLButtonElement>(
        ".betterprompt-replaced-undo",
      );
      expect(undo).not.toBeNull();
      undo?.click();

      expect(current.setText).toHaveBeenLastCalledWith(
        "We fixed the login bug",
      );
      expect(
        current.container.querySelector(".betterprompt-replaced"),
      ).toBeNull();

      // A later edit drops the undo for good.
      current.setText("typed after");
      await flush();
      expect(
        current.container.querySelector(".betterprompt-replaced"),
      ).toBeNull();
    });

    it("steps back through edits with Ctrl+Z in the box", async () => {
      const current = await open();
      const input = promptInput(current);
      if (!input) throw new Error("the prompt box did not render");
      current.setText.mockClear();
      for (const value of ["first edit", "second edit"]) {
        input.value = value;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      const undo = () =>
        input.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "z",
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      undo();
      expect(input.value).toBe("first edit");
      undo();
      expect(input.value).toBe("We fixed the login bug");
      // Undoing the box never touches the composer.
      expect(current.setText).not.toHaveBeenCalled();
    });

    it("discards on Esc without touching the composer", async () => {
      const current = await open();
      const input = promptInput(current);
      if (!input) throw new Error("the prompt box did not render");
      current.setText.mockClear();
      input.value = "edited prompt";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await flush();

      expect(current.setText).not.toHaveBeenCalled();
      // The box stays visible and goes back to the composer text.
      expect(promptInput(current)?.value).toBe("We fixed the login bug");
      expect(current.focus).toHaveBeenCalled();
      expect(
        current.container.querySelector(".betterprompt-panel"),
      ).not.toBeNull();
    });

    it("lets the arrows edit the prompt instead of navigating suggestions once the box is clicked", async () => {
      const current = await open();
      current.run("next-suggestion");
      const input = promptInput(current);
      if (!input) throw new Error("the prompt box did not render");
      // A click is the user taking the box up: its arrows are caret keys now.
      input.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      const event = new KeyboardEvent("keydown", {
        key: "ArrowDown",
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
      const active = current.container.querySelectorAll(
        ".betterprompt-card-active",
      );
      expect(active).toHaveLength(1);
      expect(active[0].textContent).toContain("first suggestion");
    });

    describe("selection-aware completions", () => {
      const FULL = "We fixed the login bug";

      /** Select a span in the box the way a mouse or keyboard selection does. */
      const select = async (
        current: Behavior,
        start: number,
        end: number,
      ): Promise<HTMLTextAreaElement> => {
        const input = promptInput(current);
        if (!input) throw new Error("the prompt box did not render");
        input.setSelectionRange(start, end);
        input.dispatchEvent(new Event("select", { bubbles: true }));
        await flush();
        return input;
      };

      it("sends the full box text and the selected word, sentence or paragraph", async () => {
        const current = await open();
        current.complete.mockClear();

        for (const [start, end] of [
          [3, 8], // word: "fixed"
          [3, 22], // sentence: "fixed the login bug"
          [0, 22], // paragraph: the whole text
        ]) {
          await select(current, start, end);
          current.run("complete-word");
          await flush();
        }

        const sent = current.complete.mock.calls.map(
          (call) => call[0] as { text: string; selection?: string },
        );
        expect(sent.map((input) => input.text)).toEqual([FULL, FULL, FULL]);
        expect(sent.map((input) => input.selection)).toEqual([
          "fixed",
          "fixed the login bug",
          FULL,
        ]);
      });

      it("renders the active suggestion as a gray ghost after the selection", async () => {
        const current = await open();
        current.complete.mockResolvedValue({
          suggestions: ["repaired"],
          model: { providerID: "subq", modelID: "savant" },
        });
        const input = await select(current, 3, 8);
        current.run("complete-word");
        await flush();
        current.run("next-suggestion");

        const ghost = current.container.querySelector(
          ".betterprompt-prompt-ghost",
        );
        expect(ghost?.textContent).toBe("repaired");
        // The ghost is a read-only mirror, never part of the editable text.
        expect(input.value).toBe(FULL);
        expect(input.value).not.toContain("repaired");
        const mirror = current.container.querySelector(
          ".betterprompt-prompt-mirror",
        );
        expect(mirror?.getAttribute("aria-hidden")).toBe("true");
        expect(mirror?.textContent).toBe("We fixedrepaired the login bug");
        expect(ghost?.closest(".betterprompt-prompt-mirror")).not.toBeNull();
      });

      it("appends the ghost at the end when nothing is selected", async () => {
        const current = await open([
          "We fixed the login bug by retrying the request.",
        ]);

        current.run("next-suggestion");
        expect(
          current.container.querySelector(".betterprompt-prompt-ghost")
            ?.textContent,
        ).toBe(" by retrying the request.");
      });

      it("replaces only the selection on accept and undo restores the box", async () => {
        const current = await open(["repaired", "rewritten"]);
        const input = await select(current, 3, 8);
        current.run("complete-word");
        await flush();
        current.setText.mockClear();

        accept(current);
        await flush();

        expect(input.value).toBe("We repaired the login bug");
        // The composer is untouched: the span was replaced in the box.
        expect(current.setText).not.toHaveBeenCalled();

        input.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "z",
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        await flush();

        expect(input.value).toBe(FULL);
      });

      it("leaves the box untouched when the suggestion is discarded", async () => {
        const current = await open(["repaired"]);
        const input = await select(current, 3, 8);
        current.run("complete-word");
        await flush();
        current.setText.mockClear();

        current.run("next-suggestion");
        current.run("accept-suggestion"); // open the Accept/Discard box
        current.run("dismiss-suggestion"); // discard it
        await flush();

        expect(input.value).toBe(FULL);
        expect(current.setText).not.toHaveBeenCalled();
      });

      it("keeps replacing the composer text when nothing is selected", async () => {
        const current = await open(["repaired"]);
        const input = promptInput(current);
        if (!input) throw new Error("the prompt box did not render");
        input.setSelectionRange(5, 5);
        input.dispatchEvent(new Event("select", { bubbles: true }));
        await flush();
        current.setText.mockClear();

        accept(current);
        await flush();

        expect(current.setText).toHaveBeenCalledWith("repaired");
        expect(
          current.container.querySelector(".betterprompt-panel"),
        ).toBeNull();
      });
    });
  });

  describe("panel design", () => {
    const MODEL = { providerID: "subq", modelID: "savant" };
    const BASE = "We fixed the login bug";
    const FIRST = "We fixed the login bug by retrying the request.";
    const SECOND = "We fixed the login bug with a timeout.";
    const THIRD = "We fixed the login bug after adding a guard.";

    /** Open a paragraph batch: its rows show each suggestion whole. */
    async function open(
      suggestions = [FIRST, SECOND, THIRD],
      options: Record<string, unknown> = {},
    ) {
      behavior = createBehavior(options);
      behavior.complete.mockResolvedValue({ suggestions, model: MODEL });
      behavior.setText(BASE);
      behavior.setText.mockClear();
      behavior.run("complete-paragraph");
      await flush();
      return behavior;
    }

    const stylesheet = (current: Behavior) =>
      current.added.find((item) => item.component === Style)?.props as string;

    const rule = (current: Behavior, selector: string) => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return (
        new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(
          stylesheet(current),
        )?.[1] ?? ""
      );
    };

    const cards = (current: Behavior) => [
      ...current.container.querySelectorAll<HTMLButtonElement>(
        ".betterprompt-card",
      ),
    ];

    const mark = (current: Behavior, index: number) =>
      cards(current)[index].dispatchEvent(
        new MouseEvent("click", { bubbles: true, ctrlKey: true }),
      );

    const box = (current: Behavior) => {
      const input = current.container.querySelector<HTMLTextAreaElement>(
        ".betterprompt-prompt-input",
      );
      if (!input) throw new Error("the prompt box did not render");
      return input;
    };

    const note = (current: Behavior) =>
      textOf(current.container, ".betterprompt-prompt-note");

    const statusLine = (current: Behavior) =>
      current.container.querySelector<HTMLElement>(".betterprompt-status-line");

    const listHint = (current: Behavior) =>
      textOf(current.container, ".betterprompt-suggestions-hint");

    const bar = (current: Behavior) => {
      const element =
        current.container.querySelector<HTMLElement>(".betterprompt-bar");
      if (!element) throw new Error("the panel has no confirm bar");
      return {
        element,
        state: element.dataset.state,
        title: textOf(element, ".betterprompt-bar-title"),
        hint: textOf(element, ".betterprompt-bar-hint"),
        primary: element.querySelector<HTMLButtonElement>(
          '[data-action="primary"]',
        ) as HTMLButtonElement,
        secondary: element.querySelector<HTMLButtonElement>(
          '[data-action="secondary"]',
        ) as HTMLButtonElement,
      };
    };

    const relevantKeys = (current: Behavior) =>
      [
        ...current.container.querySelectorAll<HTMLElement>(
          ".betterprompt-hint > .betterprompt-key:not(.betterprompt-key-muted)",
        ),
      ].map((item) => item.dataset.hotkey);

    const preview = (current: Behavior) =>
      current.container.querySelector<HTMLButtonElement>(
        ".betterprompt-preview",
      );

    const editorInput = (current: Behavior) =>
      current.container.querySelector<HTMLTextAreaElement>(
        ".betterprompt-editor-input",
      );

    /** Pick the first card and open its preview in the editor. */
    async function openEditor(current: Behavior) {
      current.run("next-suggestion");
      preview(current)?.click();
      await flush();
      const input = editorInput(current);
      if (!input) throw new Error("the preview editor did not open");
      return input;
    }

    const type = (input: HTMLTextAreaElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };

    describe("theme and layout", () => {
      it("defines the design tokens as custom properties on the panel root", () => {
        behavior = createBehavior();
        const css = stylesheet(behavior);
        const tokens =
          /\.betterprompt-panel,\s*\.betterprompt-notice\s*\{([^}]*)\}/.exec(
            css,
          )?.[1] ?? "";
        const expected: Record<string, string> = {
          "--bp-surface-canvas": "#171717",
          "--bp-surface-panel": "#1e1e1e",
          "--bp-surface-elevated": "#242424",
          "--bp-surface-inset": "#141414",
          "--bp-border-subtle": "#2e2e2e",
          "--bp-border-strong": "#3d3d3d",
          "--bp-text-primary": "#ededed",
          "--bp-text-secondary": "#a1a1a1",
          "--bp-text-tertiary": "#6f6f6f",
          "--bp-text-ghost": "#5a5a5a",
          "--bp-accent": "#6c7cff",
          "--bp-accent-text": "#b9c0ff",
          "--bp-positive": "#3fb950",
          "--bp-negative": "#f85149",
          "--bp-warning": "#d29922",
          "--bp-selected": "#2a2c40",
        };
        for (const [name, value] of Object.entries(expected))
          expect(tokens, name).toContain(`${name}: ${value};`);
        // The host's fonts first choice, no bundled font files.
        expect(tokens).toMatch(/--bp-font-sans: Inter, /);
        expect(tokens).toMatch(/--bp-font-mono: "JetBrains Mono", /);
        expect(css).not.toContain("@font-face");
        // Dark by design, whatever the host theme is.
        expect(tokens).toContain("color-scheme: dark");
      });

      it("spans the full width at half the window height and paints from the tokens", async () => {
        const current = await open();
        const panel = rule(current, ".betterprompt-panel");
        expect(panel).toContain("width: 100%");
        expect(panel).toContain(
          "height: var(--betterprompt-panel-height, 50vh)",
        );
        expect(panel).toContain("background: var(--bp-surface-panel)");
        expect(panel).toContain("color: var(--bp-text-primary)");
        expect(panel).toContain("border-radius: var(--bp-radius-12)");
        // The suggestion list is the one region that takes the leftover room.
        expect(rule(current, ".betterprompt-suggestions")).toContain(
          "flex: 1 1 0",
        );
        for (const fixed of [
          ".betterprompt-head",
          ".betterprompt-composer",
          ".betterprompt-utility",
          ".betterprompt-bar",
        ])
          expect(rule(current, fixed), fixed).toContain("flex: none");
        expect(
          current.container
            .querySelector(".betterprompt-panel")
            ?.getAttribute("style"),
        ).toContain("--betterprompt-panel-height: 50vh");
      });

      it("puts a label above every control in the strip", async () => {
        const current = await open();
        const fields = [
          ...current.container.querySelectorAll(
            ".betterprompt-fields > .betterprompt-control",
          ),
        ];
        expect(
          fields.map(
            (field) => field.firstElementChild?.textContent?.trim() ?? "",
          ),
        ).toEqual(["Effort", "Mode", "Suggestions"]);
        for (const field of fields)
          expect(
            field.firstElementChild?.classList.contains("betterprompt-label"),
          ).toBe(true);
        expect(rule(current, ".betterprompt-control")).toContain(
          "flex-direction: column",
        );
        // Pill switches that say on or off without color: role and state.
        const switches = [
          ...current.container.querySelectorAll<HTMLInputElement>(
            ".betterprompt-toggles .betterprompt-switch",
          ),
        ];
        expect(switches.map((item) => item.getAttribute("aria-label"))).toEqual(
          [
            "Terse mode",
            "Continuous mode",
            "Autocorrect",
            "Paid models for combining",
            "Context compaction",
          ],
        );
        for (const item of switches)
          expect(item.getAttribute("role")).toBe("switch");
        expect(rule(current, ".betterprompt-switch")).toContain(
          "border-radius: 999px",
        );
      });

      it("respects reduced motion for every animation and transition", () => {
        behavior = createBehavior();
        const css = stylesheet(behavior);
        const reduced =
          /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(
            css,
          )?.[1] ?? "";
        expect(reduced).toMatch(/\.betterprompt-panel\s*\{\s*animation: none/);
        expect(reduced).toMatch(
          /\.betterprompt-spinner,\s*\.betterprompt-skeleton-line\s*\{\s*animation: none/,
        );
        expect(reduced).toContain("transition: none !important");
      });

      it("gives every button a type and a name, and every drawing a label, in every state", async () => {
        const check = (current: Behavior, state: string) => {
          const panel = current.container.querySelector(".betterprompt-panel");
          if (!panel) throw new Error(`${state}: the panel is not open`);
          const buttons = [...panel.querySelectorAll("button")];
          expect(buttons.length, state).toBeGreaterThan(0);
          for (const item of buttons) {
            expect(
              item.getAttribute("type"),
              `${state}: ${item.outerHTML}`,
            ).toBe("button");
            const name =
              item.getAttribute("aria-label") ?? item.textContent?.trim() ?? "";
            expect(name, `${state}: ${item.outerHTML}`).not.toBe("");
          }
          for (const drawing of panel.querySelectorAll("svg")) {
            const label =
              drawing.getAttribute("aria-label") ??
              drawing.querySelector("title")?.textContent ??
              "";
            expect(label, `${state}: ${drawing.outerHTML}`).not.toBe("");
          }
          for (const input of panel.querySelectorAll("input, select, textarea"))
            expect(
              input.getAttribute("aria-label"),
              `${state}: ${input.outerHTML}`,
            ).toBeTruthy();
        };

        // Suggestions, a multi-selection and the preview editor.
        const current = await open();
        check(current, "suggestions");
        mark(current, 0);
        mark(current, 1);
        check(current, "multi-select");
        preview(current)?.click();
        await flush();
        expect(editorInput(current)).not.toBeNull();
        check(current, "editor");
        current.press("Escape", {}, editorInput(current) as HTMLElement);
        check(current, "discarded");
        current.dispose();

        // No results, an error and the paid question.
        const empty = await open([]);
        check(empty, "no results");
        empty.dispose();

        behavior = createBehavior();
        behavior.complete.mockRejectedValueOnce(new Error("boom"));
        behavior.setText(BASE);
        behavior.run("complete-paragraph");
        await flush();
        check(behavior, "error");
        behavior.run("complete-prompt");
        await flush();
        check(behavior, "paid confirm");
      });
    });

    describe("state frames", () => {
      it("shows the loading frame, and Stop keeps the panel without the late answer", async () => {
        behavior = createBehavior();
        let release!: (value: unknown) => void;
        behavior.complete.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              release = resolve;
            }),
        );
        behavior.setText(BASE);
        behavior.run("complete-paragraph");
        await flush();
        const current = behavior;

        expect(
          current.container.querySelectorAll(".betterprompt-skeleton"),
        ).toHaveLength(3);
        expect(
          current.container
            .querySelector(".betterprompt-cards")
            ?.getAttribute("aria-busy"),
        ).toBe("true");
        expect(statusLine(current)?.textContent).toMatch(
          /^Generating… \d\.\ds \/ ~\d\.\ds$/,
        );
        expect(
          statusLine(current)?.querySelector(".betterprompt-spinner"),
        ).not.toBeNull();
        expect(listHint(current)).toBe("Generating");
        expect(
          textOf(current.container, ".betterprompt-suggestions-head"),
        ).toContain("Suggestions · 0");
        expect(textOf(current.container, ".betterprompt-prompt-hint")).toBe(
          "Esc to cancel",
        );
        // Nothing to page yet.
        expect(
          current.container.querySelector(".betterprompt-page-indicator"),
        ).toBeNull();
        expect(bar(current).title).toBe("Generating suggestions…");
        expect(bar(current).hint).toBe("Esc to cancel · Ctrl+. retry");
        expect(bar(current).secondary.textContent).toBe("Cancel");
        expect(bar(current).primary.textContent).toBe("Stop");

        bar(current).primary.click();

        expect(
          current.container.querySelectorAll(".betterprompt-skeleton"),
        ).toHaveLength(0);
        expect(
          current.container.querySelector(".betterprompt-panel"),
        ).not.toBeNull();
        expect(statusLine(current)?.textContent).toBe("Stopped");
        expect(listHint(current)).toBe("Stopped");
        expect(bar(current).title).toBe("Generation stopped");

        // The stopped request's answer never reaches the list.
        release({ suggestions: ["a late answer"], model: MODEL });
        await flush();
        expect(cards(current)).toHaveLength(0);

        // Retry asks again.
        current.complete.mockResolvedValueOnce({
          suggestions: [FIRST],
          model: MODEL,
        });
        expect(bar(current).primary.textContent).toBe("Retry");
        bar(current).primary.click();
        await flush();
        expect(current.complete).toHaveBeenCalledTimes(2);
        expect(cards(current)).toHaveLength(1);
      });

      it("cancels a running request and closes the panel from the loading bar", async () => {
        behavior = createBehavior();
        let signal: AbortSignal | undefined;
        behavior.complete.mockImplementationOnce(
          (_input: unknown, options: { signal?: AbortSignal }) => {
            signal = options?.signal;
            return new Promise(() => {});
          },
        );
        behavior.setText(BASE);
        behavior.run("complete-paragraph");
        await flush();

        bar(behavior).secondary.click();

        expect(signal?.aborted).toBe(true);
        expect(
          behavior.container.querySelector(".betterprompt-panel"),
        ).toBeNull();
      });

      it("shows the no-results frame with working Change mode and Retry actions", async () => {
        behavior = createBehavior();
        behavior.complete.mockImplementationOnce(
          () =>
            new Promise((resolve) =>
              setTimeout(
                () => resolve({ suggestions: [], model: MODEL }),
                9_300,
              ),
            ),
        );
        behavior.setText(BASE);
        behavior.run("complete-word");
        await advance(9_300);
        const current = behavior;

        const state = current.container.querySelector(".betterprompt-empty");
        expect(state?.getAttribute("role")).toBe("status");
        expect(textOf(current.container, ".betterprompt-state-title")).toBe(
          "No suggestions found",
        );
        expect(textOf(current.container, ".betterprompt-state-detail")).toBe(
          "Try a different completion mode, or retry with Ctrl+.",
        );
        expect(cards(current)).toHaveLength(0);
        // The status says it in words; the warning color only repeats it.
        expect(statusLine(current)?.textContent).toBe(
          "No suggestion · 9.3s · slower than usual",
        );
        expect(statusLine(current)?.dataset.tone).toBe("warning");
        expect(listHint(current)).toBe("Nothing found");
        expect(bar(current).title).toBe("No suggestion to accept");
        expect(bar(current).hint).toBe(
          "Ctrl+. retry · Alt+Shift+. change effort",
        );
        expect(bar(current).secondary.textContent).toBe("Change mode");
        expect(bar(current).primary.textContent).toBe("Retry");

        // Retry asks the model again instead of replaying the empty batch.
        current.complete.mockResolvedValueOnce({
          suggestions: [],
          model: MODEL,
        });
        button(state as HTMLElement, "Retry")?.click();
        await flush();
        expect(current.complete).toHaveBeenCalledTimes(2);
        expect(current.complete.mock.calls[1][0].mode).toBe("word");

        // Change mode moves to the next completion mode and asks with it.
        current.complete.mockResolvedValueOnce({
          suggestions: [FIRST],
          model: MODEL,
        });
        button(
          current.container.querySelector(".betterprompt-empty") as HTMLElement,
          "Change mode",
        )?.click();
        await flush();
        expect(current.complete).toHaveBeenCalledTimes(3);
        expect(current.complete.mock.calls[2][0].mode).toBe("paragraph");
        expect(textOf(current.container, ".betterprompt-badge")).toContain(
          "Paragraph",
        );
        expect(cards(current)).toHaveLength(1);
      });

      it("shows the error frame with working Change model and Retry actions", async () => {
        behavior = createBehavior();
        behavior.complete.mockRejectedValueOnce(new Error("529 overloaded"));
        behavior.setText(BASE);
        behavior.run("complete-paragraph");
        await flush();
        const current = behavior;

        const state = current.container.querySelector(
          ".betterprompt-state-error",
        ) as HTMLElement;
        expect(state.getAttribute("role")).toBe("alert");
        expect(textOf(state, ".betterprompt-state-title")).toBe(
          "Generation failed",
        );
        expect(textOf(state, ".betterprompt-state-detail")).toContain(
          "529 overloaded",
        );
        expect(rule(current, ".betterprompt-state-error")).toContain(
          "border-color: var(--bp-negative)",
        );
        expect(statusLine(current)?.textContent).toBe(
          "Generation failed · 529 overloaded",
        );
        expect(statusLine(current)?.dataset.tone).toBe("negative");
        expect(listHint(current)).toBe("Failed");
        expect(bar(current).title).toBe("Generation failed");
        expect(bar(current).secondary.textContent).toBe("Change model");
        expect(bar(current).primary.textContent).toBe("Retry");

        // Change model opens the plugin's settings, where the models are.
        button(state, "Change model")?.click();
        expect(current.settings).toHaveBeenCalledWith("betterprompt");
        bar(current).secondary.click();
        expect(current.settings).toHaveBeenCalledTimes(2);

        current.complete.mockResolvedValueOnce({
          suggestions: [FIRST],
          model: MODEL,
        });
        button(state, "Retry")?.click();
        await flush();
        expect(current.complete).toHaveBeenCalledTimes(2);
        expect(
          current.container.querySelector(".betterprompt-state-error"),
        ).toBeNull();
        expect(cards(current)).toHaveLength(1);
      });

      it("asks the paid question in the accent bar, and Confirm runs it paid-first", async () => {
        behavior = createBehavior({
          quickModel: "subq/quick",
          localModels: ["ollama/tiny"],
        });
        behavior.setText(BASE);
        behavior.run("complete-prompt");
        await flush();
        const current = behavior;

        expect(bar(current).state).toBe("confirm-paid");
        expect(
          bar(current).element.classList.contains("betterprompt-bar-paid"),
        ).toBe(true);
        expect(rule(current, ".betterprompt-bar-paid")).toContain(
          "background: var(--bp-accent)",
        );
        expect(bar(current).title).toBe("Use paid models for this prompt?");
        expect(bar(current).hint).toBe(
          "Enter to confirm · Esc to keep current · −/+ suggestions",
        );
        expect(bar(current).secondary.textContent).toBe("Keep current");
        expect(bar(current).primary.textContent).toBe("Confirm");
        expect(listHint(current)).toBe("Waiting for confirmation");
        expect(current.complete).not.toHaveBeenCalled();

        bar(current).primary.click();
        await flush();

        expect(current.complete).toHaveBeenCalledTimes(1);
        const models = keys(current.complete.mock.calls[0][0].models);
        expect(models.indexOf("subq/quick")).toBeLessThan(
          models.indexOf("ollama/tiny"),
        );
        expect(bar(current).state).not.toBe("confirm-paid");
      });

      it("keeps the current models when the paid question is declined from its button", async () => {
        behavior = createBehavior({
          quickModel: "subq/quick",
          localModels: ["ollama/tiny"],
        });
        behavior.setText(BASE);
        behavior.run("complete-prompt");
        await flush();

        bar(behavior).secondary.click();
        await flush();

        expect(behavior.complete).toHaveBeenCalledTimes(1);
        const models = keys(behavior.complete.mock.calls[0][0].models);
        expect(models.indexOf("ollama/tiny")).toBeLessThan(
          models.indexOf("subq/quick"),
        );
        expect(behavior.pill().label).toBe("low · local");
      });

      it("marks a batch that came from the cache as instant", async () => {
        const current = await open([FIRST, SECOND]);
        expect(
          current.container.querySelector(".betterprompt-badge-instant"),
        ).toBeNull();
        expect(statusLine(current)?.textContent).toBe("2 suggestions in 0.0s");
        expect(listHint(current)).toBe("multi-select on");

        current.run("dismiss-suggestion");
        current.run("complete-paragraph");
        await flush();

        // No model call and no spinner: the marker says where it came from.
        expect(current.complete).toHaveBeenCalledTimes(1);
        expect(cards(current)).toHaveLength(2);
        expect(
          current.container.querySelector(".betterprompt-spinner"),
        ).toBeNull();
        expect(textOf(current.container, ".betterprompt-badge-instant")).toBe(
          "Instant",
        );
        expect(statusLine(current)?.textContent).toBe("Cached · 0.0s");
        expect(statusLine(current)?.dataset.tone).toBe("positive");
        expect(listHint(current)).toBe("cached · instant");

        // A forced retry is a fresh batch again.
        current.run("regenerate-suggestion");
        await flush();
        expect(current.complete).toHaveBeenCalledTimes(2);
        expect(
          current.container.querySelector(".betterprompt-badge-instant"),
        ).toBeNull();
        expect(listHint(current)).toBe("multi-select on");
      });
    });

    describe("multi-select", () => {
      it("draws marked rows as selected without relying on color", async () => {
        const current = await open(undefined, { combineEffort: "high" });
        expect(
          current.container.querySelector(".betterprompt-selection-summary"),
        ).toBeNull();

        mark(current, 0);
        expect(
          textOf(current.container, ".betterprompt-selection-summary"),
        ).toBe("1 selected · mark another to combine");
        mark(current, 2);

        const rows = cards(current);
        for (const index of [0, 2]) {
          expect(
            rows[index].classList.contains("betterprompt-card-selected"),
          ).toBe(true);
          expect(rows[index].getAttribute("aria-pressed")).toBe("true");
          expect(textOf(rows[index], ".betterprompt-check")).toBe("✓");
          expect(textOf(rows[index], ".betterprompt-row-hint")).toBe(
            "selected",
          );
          expect(textOf(rows[index], ".betterprompt-index")).toBe(
            String(index + 1),
          );
        }
        expect(rows[1].classList.contains("betterprompt-card-selected")).toBe(
          false,
        );
        expect(rows[1].getAttribute("aria-pressed")).toBe("false");
        expect(rows[1].querySelector(".betterprompt-check")).toBeNull();

        // The accent border, the selected fill and the accent index badge.
        const selected = rule(
          current,
          ".betterprompt-card-selected,\n.betterprompt-card-selected:hover",
        );
        expect(selected).toContain("border-color: var(--bp-accent)");
        expect(selected).toContain("background: var(--bp-selected)");
        expect(
          rule(
            current,
            ".betterprompt-card-active .betterprompt-index,\n.betterprompt-card-selected .betterprompt-index",
          ),
        ).toContain("background: var(--bp-accent)");

        // The header and the bar name the count and the combine level.
        expect(
          textOf(current.container, ".betterprompt-selection-summary"),
        ).toBe("2 selected · combining with high reasoning");
        expect(bar(current).title).toBe(
          "2 suggestions selected · combining with high reasoning",
        );
        expect(bar(current).hint).toBe(
          "Enter to combine · Esc to clear · −/+ count",
        );
        expect(relevantKeys(current)).toEqual([
          "accept",
          "multi-select",
          "close",
          "count",
        ]);
      });

      it("grows and shrinks the selection with + and -", async () => {
        const current = await open();
        mark(current, 0);
        mark(current, 2);
        const marked = () =>
          cards(current).map((card) =>
            card.classList.contains("betterprompt-card-selected"),
          );

        const plus = current.press("+");
        expect(plus.defaultPrevented).toBe(true);
        expect(marked()).toEqual([true, true, true]);
        expect(bar(current).title).toContain("3 suggestions selected");

        // Minus drops the mark made last.
        current.press("-");
        expect(marked()).toEqual([true, false, true]);
        expect(current.complete).toHaveBeenCalledTimes(1);
        expect(current.setText).not.toHaveBeenCalled();
      });

      it("shows the combined prompt ready, clears the marks and turns paid combine off", async () => {
        const current = await open(undefined, { combinePaid: true });
        mark(current, 0);
        mark(current, 1);
        expect(textOf(current.container, ".betterprompt-badge-paid")).toBe(
          "Paid",
        );
        current.complete.mockResolvedValueOnce({
          suggestions: ["We fixed the login bug by retrying with a timeout."],
          model: MODEL,
        });

        current.run("accept-suggestion");
        await flush();

        expect(box(current).value).toBe(
          "We fixed the login bug by retrying with a timeout.",
        );
        expect(note(current)).toBe("combined from 2 suggestions");
        expect(
          current.container
            .querySelector<HTMLElement>(".betterprompt-prompt-note")
            ?.getAttribute("role"),
        ).toBe("status");
        expect(statusLine(current)?.textContent).toBe(
          "Combined · 2 suggestions in 0.0s",
        );
        // One plain row list again: no marks, no check, no active row.
        expect(cards(current)).toHaveLength(3);
        expect(
          current.container.querySelector(".betterprompt-card-selected"),
        ).toBeNull();
        expect(
          current.container.querySelector(".betterprompt-card-active"),
        ).toBeNull();
        expect(
          current.container.querySelector(".betterprompt-check"),
        ).toBeNull();
        expect(
          current.container.querySelector(".betterprompt-selection-summary"),
        ).toBeNull();
        expect(listHint(current)).toBe("single selection");
        // Paid combine was one-shot: chip gone, switch off, command reset.
        expect(
          current.container.querySelector(".betterprompt-badge-paid"),
        ).toBeNull();
        expect(
          current.container.querySelector<HTMLInputElement>(
            '.betterprompt-switch[aria-label="Paid models for combining"]',
          )?.checked,
        ).toBe(false);
        expect(current.command("toggle-combine-paid").title).toBe(
          "Turn on paid models for combining",
        );

        expect(bar(current).state).toBe("combined");
        expect(bar(current).title).toBe("Combined prompt ready");
        expect(bar(current).hint).toContain("Esc to restore");
        expect(bar(current).hint).toContain("Ctrl+Z undo");
        expect(bar(current).secondary.textContent).toBe("Restore");
        expect(bar(current).primary.textContent).toMatch(/^Send/);
        expect(relevantKeys(current)).toEqual(["accept", "close", "undo"]);
        // Nothing reached the composer, and nothing was sent.
        expect(current.setText).not.toHaveBeenCalled();
        expect(current.send).not.toHaveBeenCalled();
      });

      /** Combine the first two rows into "combined by the model". */
      async function combined() {
        const current = await open();
        mark(current, 0);
        mark(current, 1);
        current.complete.mockResolvedValueOnce({
          suggestions: ["combined by the model"],
          model: MODEL,
        });
        current.run("accept-suggestion");
        await flush();
        expect(box(current).value).toBe("combined by the model");
        return current;
      }

      const restored = (current: Behavior) => {
        expect(box(current).value).toBe(BASE);
        expect(note(current)).toBe("plugin-owned input");
        expect(bar(current).state).toBe("ready");
        expect(bar(current).title).toBe("3 suggestions ready");
        expect(cards(current)).toHaveLength(3);
        expect(current.setText).not.toHaveBeenCalled();
        expect(
          current.container.querySelector(".betterprompt-panel"),
        ).not.toBeNull();
      };

      it("restores the pre-combine prompt from the Restore button", async () => {
        const current = await combined();
        bar(current).secondary.click();
        restored(current);
      });

      it("restores the pre-combine prompt on Esc, and the next Esc closes", async () => {
        const current = await combined();
        current.run("dismiss-suggestion");
        restored(current);

        current.run("dismiss-suggestion");
        expect(
          current.container.querySelector(".betterprompt-panel"),
        ).toBeNull();
      });

      it("restores the pre-combine prompt on Ctrl+Z from outside the box", async () => {
        const current = await combined();
        const event = current.press("z", { ctrlKey: true });
        expect(event.defaultPrevented).toBe(true);
        restored(current);
      });

      it("restores the pre-combine prompt from the box's Undo button", async () => {
        const current = await combined();
        const undo = button(
          current.container.querySelector(
            ".betterprompt-prompt-actions",
          ) as HTMLElement,
          "Undo",
        );
        expect(undo?.disabled).toBe(false);
        undo?.click();
        restored(current);
      });

      it("sends only on the explicit Send action: the composer gets the text and the panel closes", async () => {
        const current = await combined();
        current.focus.mockClear();

        bar(current).primary.click();

        expect(current.setText).toHaveBeenCalledTimes(1);
        expect(current.setText).toHaveBeenCalledWith("combined by the model");
        expect(current.text()).toBe("combined by the model");
        expect(current.focus).toHaveBeenCalled();
        expect(
          current.container.querySelector(".betterprompt-panel"),
        ).toBeNull();
        // The host cannot submit the draft for the plugin: the user's own
        // Enter in the composer does, and the notice says so.
        expect(current.send).not.toHaveBeenCalled();
        expect(textOf(current.container, ".betterprompt-notice")).toContain(
          "Press Enter there to send it",
        );
        // The replacement stays one Undo away.
        button(current.container, "Undo")?.click();
        expect(current.text()).toBe(BASE);
      });

      it("ends the ready state as soon as the combined text is edited", async () => {
        const current = await combined();
        type(box(current), "combined by the model, then edited");

        expect(note(current)).toBe("plugin-owned input");
        expect(bar(current).state).toBe("ready");
        // Enter in the box is the ordinary Accept again: replace, stay open.
        current.press("Enter", {}, box(current));
        expect(current.setText).toHaveBeenCalledWith(
          "combined by the model, then edited",
        );
        expect(
          current.container.querySelector(".betterprompt-panel"),
        ).not.toBeNull();
      });
    });

    describe("preview editor", () => {
      it("opens a focused editor over the dimmed list when the preview is clicked", async () => {
        const current = await open();
        // Nothing to preview until a row is active.
        expect(preview(current)).toBeNull();
        expect(textOf(current.container, ".betterprompt-preview-empty")).toBe(
          "Select a suggestion to preview it here.",
        );

        current.run("next-suggestion");
        expect(preview(current)?.textContent).toBe(FIRST);
        expect(preview(current)?.getAttribute("aria-pressed")).toBe("false");
        expect(relevantKeys(current)).toContain("edit");

        preview(current)?.click();
        await flush();

        const input = editorInput(current);
        expect(input?.value).toBe(FIRST);
        expect(document.activeElement).toBe(input);
        const editor = current.container.querySelector(".betterprompt-editor");
        expect(editor?.getAttribute("role")).toBe("dialog");
        expect(textOf(current.container, ".betterprompt-editor-title")).toBe(
          "Edit suggestion",
        );
        expect(textOf(current.container, ".betterprompt-chip")).toBe(
          "Editable",
        );
        expect(textOf(current.container, ".betterprompt-editor-source")).toBe(
          "from Preview · active suggestion",
        );
        expect(
          textOf(current.container, ".betterprompt-editor-hint"),
        ).toContain("Enter add to prompt · Esc discard");

        // The list is dimmed under the editor and hidden from assistive tech.
        const list = current.container.querySelector(".betterprompt-cards");
        expect(list?.classList.contains("betterprompt-cards-dimmed")).toBe(
          true,
        );
        expect(list?.getAttribute("aria-hidden")).toBe("true");
        expect(rule(current, ".betterprompt-cards-dimmed")).toMatch(
          /opacity: 0\.\d+/,
        );
        // The focus ring on the editor and the pressed ring on the preview.
        expect(rule(current, ".betterprompt-editor")).toContain(
          "border: 2px solid var(--bp-accent)",
        );
        expect(rule(current, ".betterprompt-editor")).toContain("box-shadow:");
        const section = current.container.querySelector(
          ".betterprompt-preview-section",
        );
        expect(
          section?.classList.contains("betterprompt-preview-pressed"),
        ).toBe(true);
        expect(
          rule(current, ".betterprompt-preview-pressed .betterprompt-preview"),
        ).toContain("box-shadow: 0 0 0 2px var(--bp-accent)");
        expect(section?.querySelector(".betterprompt-label")?.textContent).toBe(
          "Preview · clicked",
        );
        expect(preview(current)?.getAttribute("aria-pressed")).toBe("true");
        expect(preview(current)?.textContent).toBe(
          "Editing the active suggestion…",
        );

        expect(bar(current).title).toBe("Editing suggestion");
        expect(bar(current).hint).toBe(
          "Enter adds to prompt · Esc discards · Undo available",
        );
        expect(bar(current).secondary.textContent).toBe("Discard");
        expect(bar(current).primary.textContent).toBe("Add to prompt");
        expect(relevantKeys(current)).toEqual(["accept", "newline", "close"]);
        // Opening the editor changes nothing yet.
        expect(box(current).value).toBe(BASE);
        expect(current.setText).not.toHaveBeenCalled();
      });

      it("adds the edited text to the prompt box on Enter", async () => {
        const current = await open();
        const input = await openEditor(current);
        type(input, "We fixed the login bug by retrying twice.");

        const event = current.press("Enter", {}, input);
        await flush();

        expect(event.defaultPrevented).toBe(true);
        expect(editorInput(current)).toBeNull();
        expect(box(current).value).toBe(
          "We fixed the login bug by retrying twice.",
        );
        expect(document.activeElement).toBe(box(current));
        // The note and the highlight name what was added.
        expect(note(current)).toContain("added to prompt");
        expect(textOf(current.container, ".betterprompt-prompt-added")).toBe(
          " by retrying twice.",
        );
        expect(textOf(current.container, ".betterprompt-prompt-hint")).toBe(
          "Ctrl+Z undo added text · Esc discard",
        );
        for (const card of cards(current))
          expect(textOf(card, ".betterprompt-row-hint")).toBe(
            "Ctrl+Z undo added text · Esc discard",
          );
        expect(bar(current).state).toBe("added");
        expect(bar(current).title).toBe("Added to prompt");
        expect(bar(current).secondary.textContent).toBe("Undo");
        expect(bar(current).primary.textContent).toMatch(/^Send/);
        // The list is back, and the composer is still untouched.
        expect(
          current.container
            .querySelector(".betterprompt-cards")
            ?.classList.contains("betterprompt-cards-dimmed"),
        ).toBe(false);
        expect(current.setText).not.toHaveBeenCalled();
        expect(current.send).not.toHaveBeenCalled();

        // Send hands the box text to the composer; it is never submitted.
        bar(current).primary.click();
        expect(current.setText).toHaveBeenCalledWith(
          "We fixed the login bug by retrying twice.",
        );
        expect(current.send).not.toHaveBeenCalled();
        expect(
          current.container.querySelector(".betterprompt-panel"),
        ).toBeNull();
      });

      it("adds from the Add to prompt button and from the host's Enter command", async () => {
        const current = await open();
        let input = await openEditor(current);
        type(input, "We fixed the login bug, from the button.");
        button(
          current.container.querySelector(
            ".betterprompt-editor",
          ) as HTMLElement,
          "Add to prompt",
        )?.click();
        await flush();
        expect(box(current).value).toBe(
          "We fixed the login bug, from the button.",
        );

        // When the host wins Enter, its command serves the editor too. The
        // box no longer holds the text the batch was asked for, so this
        // edit is added after it.
        preview(current)?.click();
        await flush();
        input = editorInput(current) as HTMLTextAreaElement;
        type(input, "And from the command.");
        current.run("accept-suggestion");
        await flush();
        expect(editorInput(current)).toBeNull();
        expect(box(current).value).toBe(
          "We fixed the login bug, from the button. And from the command.",
        );
        expect(textOf(current.container, ".betterprompt-prompt-added")).toBe(
          "And from the command.",
        );
        expect(current.setText).not.toHaveBeenCalled();
      });

      it("appends the edit to a prompt box the user has changed since the request", async () => {
        const current = await open();
        type(box(current), "Something else entirely");
        const input = await openEditor(current);
        type(input, "Return 401 when the cookie is missing.");

        current.press("Enter", {}, input);
        await flush();

        expect(box(current).value).toBe(
          "Something else entirely Return 401 when the cookie is missing.",
        );
        expect(textOf(current.container, ".betterprompt-prompt-added")).toBe(
          "Return 401 when the cookie is missing.",
        );
      });

      it("inserts a newline on Shift+Enter instead of adding", async () => {
        const current = await open();
        const input = await openEditor(current);

        const event = current.press("Enter", { shiftKey: true }, input);

        // Left to the text box: the newline is typed, nothing is added.
        expect(event.defaultPrevented).toBe(false);
        expect(editorInput(current)).toBe(input);
        expect(box(current).value).toBe(BASE);

        type(input, "We fixed the login bug.\nThen we added a test.");
        current.press("Enter", {}, input);
        await flush();
        expect(box(current).value).toBe(
          "We fixed the login bug.\nThen we added a test.",
        );
      });

      it("restores the previous prompt box text with the Undo buttons", async () => {
        const current = await open();
        const input = await openEditor(current);
        type(input, "We fixed the login bug by retrying twice.");
        current.press("Enter", {}, input);
        await flush();

        bar(current).secondary.click();

        expect(box(current).value).toBe(BASE);
        expect(note(current)).toBe("plugin-owned input");
        expect(
          current.container.querySelector(".betterprompt-prompt-added"),
        ).toBeNull();
        expect(bar(current).state).toBe("active");

        // The same from the link next to the note.
        preview(current)?.click();
        await flush();
        current.press("Enter", {}, editorInput(current) as HTMLElement);
        await flush();
        expect(box(current).value).toBe(FIRST);
        const link = current.container.querySelector<HTMLButtonElement>(
          ".betterprompt-section-head .betterprompt-link",
        );
        expect(link?.textContent).toBe("undo");
        link?.click();
        expect(box(current).value).toBe(BASE);
        expect(current.setText).not.toHaveBeenCalled();
      });

      it("restores the previous prompt box text with Ctrl+Z, in the box and outside it", async () => {
        const current = await open();
        let input = await openEditor(current);
        type(input, "We fixed the login bug by retrying twice.");
        current.press("Enter", {}, input);
        await flush();

        // Focus is in the box after adding: its own Ctrl+Z undoes.
        const inBox = current.press("z", { ctrlKey: true }, box(current));
        expect(inBox.defaultPrevented).toBe(true);
        expect(box(current).value).toBe(BASE);
        expect(note(current)).toBe("plugin-owned input");

        preview(current)?.click();
        await flush();
        input = editorInput(current) as HTMLTextAreaElement;
        current.press("Enter", {}, input);
        await flush();
        expect(box(current).value).toBe(FIRST);

        // With the focus elsewhere the panel serves Ctrl+Z itself.
        const outside = current.press("z", { metaKey: true });
        expect(outside.defaultPrevented).toBe(true);
        expect(box(current).value).toBe(BASE);
        expect(current.setText).not.toHaveBeenCalled();
      });

      it("discards on Esc with a notice, and Undo brings the edit back", async () => {
        const current = await open();
        const input = await openEditor(current);
        type(input, "an edit that is about to be discarded");

        const event = current.press("Escape", {}, input);
        await flush();

        expect(event.defaultPrevented).toBe(true);
        expect(editorInput(current)).toBeNull();
        // The prompt is unchanged and the panel stays open.
        expect(box(current).value).toBe(BASE);
        expect(note(current)).toBe("plugin-owned input");
        expect(current.setText).not.toHaveBeenCalled();
        expect(cards(current)).toHaveLength(3);
        const toast = current.container.querySelector(
          ".betterprompt-toast",
        ) as HTMLElement;
        expect(toast.getAttribute("role")).toBe("status");
        expect(toast.textContent).toContain(
          "Edit discarded · prompt unchanged",
        );

        button(toast, "Undo")?.click();
        await flush();

        expect(editorInput(current)?.value).toBe(
          "an edit that is about to be discarded",
        );
        expect(document.activeElement).toBe(editorInput(current));
        expect(
          current.container.querySelector(".betterprompt-toast"),
        ).toBeNull();
      });

      it("discards from the Discard button and the host's Esc command, and the notice expires", async () => {
        const current = await open();
        await openEditor(current);
        button(
          current.container.querySelector(
            ".betterprompt-editor",
          ) as HTMLElement,
          "Discard",
        )?.click();
        expect(editorInput(current)).toBeNull();
        expect(
          current.container.querySelector(".betterprompt-toast"),
        ).not.toBeNull();

        preview(current)?.click();
        await flush();
        expect(editorInput(current)).not.toBeNull();
        // Opening the editor again retires the old notice.
        expect(
          current.container.querySelector(".betterprompt-toast"),
        ).toBeNull();
        current.run("dismiss-suggestion");
        expect(editorInput(current)).toBeNull();
        // Esc discarded the edit only: the panel and the batch are still up.
        expect(cards(current)).toHaveLength(3);
        expect(
          current.container.querySelector(".betterprompt-toast"),
        ).not.toBeNull();

        await advance(6_000);
        expect(
          current.container.querySelector(".betterprompt-toast"),
        ).toBeNull();
        expect(box(current).value).toBe(BASE);
      });

      it("edits the combined preview of a multi-selection", async () => {
        const current = await open();
        mark(current, 0);
        mark(current, 1);
        const merged = preview(current)?.textContent ?? "";
        expect(merged).toContain("by retrying the request.");
        expect(merged).toContain("with a timeout.");

        preview(current)?.click();
        await flush();

        expect(editorInput(current)?.value).toBe(merged);
        expect(textOf(current.container, ".betterprompt-editor-source")).toBe(
          "from Preview · 2 combined suggestions",
        );
        current.press("Enter", {}, editorInput(current) as HTMLElement);
        await flush();
        expect(box(current).value).toBe(merged);
        // No model call: the local merge was edited, not combined again.
        expect(current.complete).toHaveBeenCalledTimes(1);
      });

      it("keeps the editor open and its text when a click lands outside the panel", async () => {
        const current = await open();
        const input = await openEditor(current);
        type(input, "unsaved edit");

        document.body.dispatchEvent(
          new MouseEvent("pointerdown", { bubbles: true }),
        );

        expect(editorInput(current)?.value).toBe("unsaved edit");
        expect(
          current.container.querySelector(".betterprompt-panel"),
        ).not.toBeNull();
      });
    });

    describe("focus", () => {
      it("never moves focus out of the preview editor when the batch refreshes by itself", async () => {
        const current = await open();
        const input = await openEditor(current);
        type(input, "still editing");
        const promptFocus = vi.spyOn(box(current), "focus");

        // The composer text changes under the open panel: the batch
        // refreshes on its own after the debounce.
        current.complete.mockResolvedValueOnce({
          suggestions: ["a refreshed suggestion"],
          model: MODEL,
        });
        current.setText("We fixed the login bug today");
        await advance(1_200);

        expect(current.complete).toHaveBeenCalledTimes(2);
        expect(editorInput(current)).toBe(input);
        expect(input.value).toBe("still editing");
        expect(document.activeElement).toBe(input);
        expect(promptFocus).not.toHaveBeenCalled();
      });

      it("never moves focus into the prompt box when the batch refreshes by itself", async () => {
        const current = await open();
        // The user is back in the composer and typing there.
        box(current).blur();
        current.press("y");
        await flush();
        const promptFocus = vi.spyOn(box(current), "focus");

        current.complete.mockResolvedValueOnce({
          suggestions: ["a refreshed suggestion"],
          model: MODEL,
        });
        current.setText("We fixed the login bug today");
        await advance(1_200);

        expect(current.complete).toHaveBeenCalledTimes(2);
        expect(cards(current)).toHaveLength(1);
        expect(promptFocus).not.toHaveBeenCalled();
        expect(document.activeElement).not.toBe(box(current));
      });

      it("never moves focus when a combine answers while the editor is open", async () => {
        const current = await open();
        mark(current, 0);
        mark(current, 1);
        let release!: (value: unknown) => void;
        current.complete.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              release = resolve;
            }),
        );
        current.run("accept-suggestion");
        await flush();
        preview(current)?.click();
        await flush();
        const input = editorInput(current);
        expect(document.activeElement).toBe(input);

        release({ suggestions: ["combined by the model"], model: MODEL });
        await flush();

        expect(box(current).value).toBe("combined by the model");
        expect(document.activeElement).toBe(input);
      });
    });

    describe("keys and focus in the real app", () => {
      // In the desktop app a manual request really moves the keyboard into
      // the prompt box, so every key below is pressed there, not on the
      // document as the older tests do.
      const pressIn = (
        current: Behavior,
        key: string,
        init: KeyboardEventInit = {},
      ) => current.press(key, init, box(current));

      const pageLabel = (current: Behavior) =>
        textOf(current.container, ".betterprompt-page-indicator");

      const activeRow = (current: Behavior) =>
        textOf(
          current.container,
          ".betterprompt-card-active .betterprompt-index",
        );

      const many = Array.from(
        { length: 7 },
        (_, index) => `${BASE} option ${index + 1}.`,
      );

      it("pages and selects with the arrows while the focused box is untouched", async () => {
        const current = await open(many);
        expect(document.activeElement).toBe(box(current));
        expect(pageLabel(current)).toBe("Page 1 / 3");

        const right = pressIn(current, "ArrowRight");
        expect(right.defaultPrevented).toBe(true);
        expect(pageLabel(current)).toBe("Page 2 / 3");
        pressIn(current, "ArrowRight");
        pressIn(current, "ArrowRight");
        expect(pageLabel(current)).toBe("Page 3 / 3");
        const left = pressIn(current, "ArrowLeft");
        expect(left.defaultPrevented).toBe(true);
        expect(pageLabel(current)).toBe("Page 2 / 3");

        // Down picks the first row of the page on screen, Up moves back.
        const down = pressIn(current, "ArrowDown");
        expect(down.defaultPrevented).toBe(true);
        expect(activeRow(current)).toBe("4");
        pressIn(current, "ArrowDown");
        expect(activeRow(current)).toBe("5");
        pressIn(current, "ArrowUp");
        expect(activeRow(current)).toBe("4");
        // The box text and the composer are untouched by any of it.
        expect(box(current).value).toBe(BASE);
        expect(current.setText).not.toHaveBeenCalled();
      });

      it("leaves the arrows to the caret once the user types, clicks or selects in the box", async () => {
        for (const take of [
          (input: HTMLTextAreaElement) => type(input, `${BASE} today`),
          (input: HTMLTextAreaElement) =>
            input.dispatchEvent(
              new MouseEvent("pointerdown", { bubbles: true }),
            ),
          (input: HTMLTextAreaElement) => {
            input.setSelectionRange(3, 8);
            input.dispatchEvent(new Event("select", { bubbles: true }));
          },
        ]) {
          const current = await open(many);
          take(box(current));
          for (const key of [
            "ArrowRight",
            "ArrowLeft",
            "ArrowDown",
            "ArrowUp",
          ]) {
            const event = pressIn(current, key);
            expect(event.defaultPrevented, key).toBe(false);
          }
          expect(pageLabel(current)).toBe("Page 1 / 3");
          expect(activeRow(current)).toBe("");
          current.dispose();
          behavior = undefined;
        }
      });

      it("keeps modified arrows and every other key for the box", async () => {
        const current = await open(many);
        for (const [key, init] of [
          ["ArrowRight", { shiftKey: true }],
          ["ArrowLeft", { ctrlKey: true }],
          ["Home", {}],
          ["a", {}],
          ["+", { shiftKey: true }],
          ["-", {}],
        ] as Array<[string, KeyboardEventInit]>) {
          const event = pressIn(current, key, init);
          expect(event.defaultPrevented, key).toBe(false);
        }
        expect(pageLabel(current)).toBe("Page 1 / 3");
      });

      it("changes the confirmation count with + and - typed in the focused box", async () => {
        behavior = createBehavior();
        behavior.setText(BASE);
        behavior.run("complete-prompt");
        await flush();
        const current = behavior;
        expect(document.activeElement).toBe(box(current));
        const count = () =>
          textOf(current.container, ".betterprompt-confirm-count");
        expect(count()).toContain("2 suggestions");

        // "+" is Shift+"=" on most layouts.
        const plus = pressIn(current, "+", { shiftKey: true });
        expect(plus.defaultPrevented).toBe(true);
        expect(count()).toContain("3 suggestions");
        for (let i = 0; i < 8; i++) pressIn(current, "+", { shiftKey: true });
        expect(count()).toContain("6 suggestions");
        const minus = pressIn(current, "-");
        expect(minus.defaultPrevented).toBe(true);
        expect(count()).toContain("5 suggestions");
        // The keys never reach the prompt text.
        expect(box(current).value).toBe(BASE);

        current.run("accept-suggestion");
        await flush();
        expect(current.complete.mock.calls[0][0]).toMatchObject({
          mode: "prompt",
          count: 5,
        });
      });

      it("grows and shrinks a multi-selection with + and - typed in the focused box", async () => {
        const current = await open();
        mark(current, 0);
        mark(current, 2);
        const marked = () =>
          cards(current).map((card) =>
            card.classList.contains("betterprompt-card-selected"),
          );

        const plus = pressIn(current, "+", { shiftKey: true });
        expect(plus.defaultPrevented).toBe(true);
        expect(marked()).toEqual([true, true, true]);
        pressIn(current, "-");
        expect(marked()).toEqual([true, false, true]);
        expect(box(current).value).toBe(BASE);
      });

      it("hands the keyboard back to the composer when the panel closes under the focused box", async () => {
        const current = await open();
        expect(document.activeElement).toBe(box(current));
        current.focus.mockClear();

        current.run("dismiss-suggestion");

        expect(
          current.container.querySelector(".betterprompt-panel"),
        ).toBeNull();
        expect(current.focus).toHaveBeenCalledTimes(1);
      });

      it("hands the keyboard back when the close button closes the panel under the preview editor", async () => {
        const current = await open();
        const input = await openEditor(current);
        expect(document.activeElement).toBe(input);
        current.focus.mockClear();

        current.container
          .querySelector<HTMLButtonElement>('button[aria-label="Close"]')
          ?.click();

        expect(
          current.container.querySelector(".betterprompt-panel"),
        ).toBeNull();
        expect(current.focus).toHaveBeenCalledTimes(1);
      });

      it("leaves the focus alone when the panel closes while the user is elsewhere", async () => {
        const current = await open();
        const elsewhere = document.createElement("textarea");
        document.body.appendChild(elsewhere);
        elsewhere.dispatchEvent(
          new MouseEvent("pointerdown", { bubbles: true }),
        );
        elsewhere.focus();
        // The click outside dismissed the panel; the open one is a new batch.
        current.run("complete-paragraph");
        await flush();
        elsewhere.dispatchEvent(
          new MouseEvent("pointerdown", { bubbles: true }),
        );
        elsewhere.focus();
        expect(document.activeElement).toBe(elsewhere);
        current.focus.mockClear();

        current.run("dismiss-suggestion");

        expect(current.focus).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(elsewhere);
      });
    });

    describe("error text", () => {
      // What the desktop host rejects an RPC with: a plain object.
      const REJECTION = {
        _tag: "RpcInternalError",
        type: "rpc.internal",
        message: "RPC call failed",
      };

      async function fail(error: unknown) {
        behavior = createBehavior();
        behavior.complete.mockRejectedValue(error);
        behavior.setText(BASE);
        behavior.run("complete-paragraph");
        await flush();
        return behavior;
      }

      it("shows the message of a rejection that is a plain object", async () => {
        const current = await fail(REJECTION);

        expect(statusLine(current)?.textContent).toBe(
          "Generation failed · RPC call failed",
        );
        expect(
          current.container
            .querySelector(".betterprompt-error")
            ?.getAttribute("title"),
        ).toBe("RPC call failed");
        expect(
          textOf(
            current.container,
            ".betterprompt-state-error .betterprompt-state-detail",
          ),
        ).toContain("RPC call failed · Check `quickModel` / `smartModel`");
        // The notice above the composer names it too.
        expect(textOf(current.container, ".betterprompt-notice")).toContain(
          "Completions unavailable: RPC call failed",
        );
        expect(current.container.textContent).not.toContain("[object");
      });

      it("never renders a thrown value as [object Object], whatever it is", async () => {
        const cases: Array<[unknown, string]> = [
          [new Error("529 overloaded"), "529 overloaded"],
          ["plain string failure", "plain string failure"],
          [{ code: 503, reason: "busy" }, '{"code":503,"reason":"busy"}'],
          [{ message: "   " }, '{"message":"   "}'],
          [{}, "Unknown error"],
          [[], "Unknown error"],
          [new Error(""), "Unknown error"],
          ["", "Unknown error"],
          [undefined, "Unknown error"],
          [null, "Unknown error"],
          [404, "404"],
        ];
        for (const [thrown, shown] of cases) {
          expect(errorText(thrown), String(shown)).toBe(shown);
          const current = await fail(thrown);
          expect(
            textOf(current.container, ".betterprompt-error"),
            String(shown),
          ).toBe(shown);
          expect(current.container.textContent).not.toContain("[object");
          current.dispose();
          behavior = undefined;
        }
      });

      it("shows an object rejection of the model download as its message", async () => {
        behavior = createBehavior();
        behavior.ollama.mockResolvedValue({ available: true, models: [] });
        behavior.pull.mockRejectedValue(REJECTION);
        const settings = behavior.renderSettings();
        await flush();

        button(settings, /Download/)?.click();
        await flush();

        expect(settings.textContent).toContain("RPC call failed");
        expect(settings.textContent).not.toContain("[object");
      });
    });

    describe("accessible names", () => {
      const labels = (current: Behavior) =>
        [
          ...current.container.querySelectorAll<HTMLElement>(
            ".betterprompt-panel button[aria-label]",
          ),
        ].map((item) => item.getAttribute("aria-label") ?? "");

      it("names the two count steppers apart while a prompt confirmation is up", async () => {
        behavior = createBehavior();
        behavior.setText(BASE);
        behavior.run("complete-prompt");
        await flush();
        const current = behavior;

        // Both steppers are on screen: the per-request count in the control
        // strip and the one-off count in the confirmation bar.
        const strip = current.container.querySelector(".betterprompt-stepper");
        const confirm = current.container.querySelector(
          ".betterprompt-confirm-count",
        );
        const names = (root: Element | null) =>
          [...(root?.querySelectorAll("button") ?? [])].map((item) =>
            item.getAttribute("aria-label"),
          );
        expect(names(strip)).toEqual([
          "Fewer suggestions per request",
          "More suggestions per request",
        ]);
        expect(names(confirm)).toEqual([
          "Fewer suggestions for this prompt",
          "More suggestions for this prompt",
        ]);
        for (const name of [...names(strip), ...names(confirm)])
          expect(
            current.container.querySelectorAll(`button[aria-label="${name}"]`),
            String(name),
          ).toHaveLength(1);

        // Each one drives its own count.
        const count = () =>
          textOf(current.container, ".betterprompt-confirm-count");
        const perRequest = () =>
          textOf(current.container, ".betterprompt-stepper output");
        current.container
          .querySelector<HTMLButtonElement>(
            'button[aria-label="More suggestions for this prompt"]',
          )
          ?.click();
        expect(count()).toContain("3 suggestions");
        expect(perRequest()).toBe("2");
      });

      it("gives no two labelled buttons the same name in any state", async () => {
        const unique = (current: Behavior, state: string) => {
          const all = labels(current);
          expect(all.length, state).toBeGreaterThan(0);
          expect(
            all.filter((name, at) => all.indexOf(name) !== at),
            state,
          ).toEqual([]);
        };

        const current = await open();
        unique(current, "suggestions");
        mark(current, 0);
        mark(current, 1);
        unique(current, "multi-select");
        current.dispose();

        const empty = await open([]);
        unique(empty, "no results");
        empty.dispose();

        behavior = createBehavior();
        behavior.complete.mockRejectedValueOnce(new Error("boom"));
        behavior.setText(BASE);
        behavior.run("complete-paragraph");
        await flush();
        unique(behavior, "error");
        behavior.run("complete-prompt");
        await flush();
        unique(behavior, "paid confirm");
        behavior.run("increase-effort");
        behavior.run("increase-effort");
        behavior.run("complete-prompt");
        await flush();
        expect(bar(behavior).title).toBe("Complete the entire prompt?");
        unique(behavior, "confirm");
      });
    });

    describe("page size in a short window", () => {
      it("keeps the panel tall enough for a page of three rows", async () => {
        const current = await open();
        const panel = rule(current, ".betterprompt-panel");
        // The configured height stays; the floor only catches a short window
        // or a small configured height, and never takes the whole window.
        expect(panel).toContain(
          "height: var(--betterprompt-panel-height, 50vh)",
        );
        expect(panel).toContain("min-height: min(440px, 80vh)");
        expect(panel).toContain("box-sizing: border-box");

        // What the floor has to hold, from the measured desktop layout: the
        // border, the header, the composer row, the utility row and the bar,
        // then the list's padding, heading and gap, then three rows.
        const chrome = 2 + 52 + 106 + 57 + 46;
        const list = 16 + 20 + 6;
        const css = stylesheet(current);
        const row = Number(/--bp-row-height: (\d+)px/.exec(css)?.[1]);
        const gap = Number(/--bp-row-gap: (\d+)px/.exec(css)?.[1]);
        expect(row).toBe(40);
        expect(gap).toBe(6);
        const rows = (height: number) =>
          Math.floor((height - chrome - list + gap) / (row + gap));
        expect(rows(440)).toBe(3);
        // Half of a 763px window, the size the desktop suite runs at, held
        // one row before the floor.
        expect(rows(382)).toBe(1);
      });

      it("shows as many rows as the list measures, down to one", async () => {
        const current = await open([FIRST, SECOND, THIRD]);
        const list = current.container.querySelector(".betterprompt-cards");
        if (!list) throw new Error("the panel has no suggestion list");
        const measure = async (height: number) => {
          Object.defineProperty(list, "clientHeight", {
            configurable: true,
            get: () => height,
          });
          window.dispatchEvent(new Event("resize"));
          await flush();
          return cards(current).length;
        };

        // 77px is what half of a 763px window left the list: one row.
        expect(await measure(77)).toBe(1);
        expect(textOf(current.container, ".betterprompt-page-indicator")).toBe(
          "Page 1 / 3",
        );
        // A list too short for a single row still shows one.
        expect(await measure(12)).toBe(1);
        // No layout at all keeps the page it had instead of dropping to zero.
        expect(await measure(0)).toBe(1);
        // The floor's 135px holds all three.
        expect(await measure(135)).toBe(3);
        expect(textOf(current.container, ".betterprompt-page-indicator")).toBe(
          "Page 1 / 1",
        );
      });
    });

    describe("hotkeys in the design", () => {
      it("registers every key the design shows in the legend, Settings and the README", async () => {
        const current = await open();
        const byLabel = (label: string) =>
          HOTKEYS.find((hotkey) => hotkey.legend === label);
        // The keys the frames show next to the new behavior.
        expect(byLabel("newline")?.keys).toEqual(["Shift+Enter"]);
        expect(byLabel("edit")?.keys).toEqual(["Click preview"]);
        expect(byLabel("undo")?.keys).toEqual(["Ctrl+Z"]);
        expect(byLabel("page")?.keys).toEqual(["←", "→"]);
        expect(byLabel("count")?.keys).toEqual(["+", "-"]);

        const legend = [
          ...current.container.querySelectorAll<HTMLElement>(
            ".betterprompt-hint > .betterprompt-key",
          ),
        ];
        const settings = current.renderSettings();
        await flush();
        const rows = [
          ...settings.querySelectorAll(
            '[data-id="hotkeys"] .betterprompt-hotkey-item',
          ),
        ];
        const readme = readFileSync(join(process.cwd(), "README.md"), "utf8");
        expect(legend).toHaveLength(HOTKEYS.length);
        expect(rows).toHaveLength(HOTKEYS.length);
        for (const hotkey of HOTKEYS) {
          const item = legend.find(
            (entry) => entry.dataset.hotkey === hotkey.legend,
          );
          expect(item, `legend: ${hotkey.legend}`).toBeDefined();
          expect(
            [...(item?.querySelectorAll("kbd") ?? [])].map(
              (key) => key.textContent,
            ),
            `legend: ${hotkey.legend}`,
          ).toEqual([...hotkey.keys]);
          const row = rows.find((entry) =>
            entry.textContent?.includes(hotkey.settings),
          );
          expect(row, `settings: ${hotkey.legend}`).toBeDefined();
          for (const key of hotkey.keys) {
            expect(row?.textContent, `settings: ${key}`).toContain(key);
            expect(readme, `README: ${key}`).toContain(key);
          }
        }
      });
    });
  });
});
