import { Command, ComposerPill, Slot, Style } from "@opencode/plugin/gui";
import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import plugin from "../../src/gui.tsx";
import { HOTKEYS } from "../../src/hotkeys.ts";

type Added = { component: unknown; props: unknown };

type Behavior = {
  container: HTMLElement;
  added: Added[];
  setText: (text: string) => void;
  complete: ReturnType<typeof vi.fn>;
  settings: ReturnType<typeof vi.fn>;
  run: (id: string) => void;
  dispose: () => void;
};

function createBehavior(options: Record<string, unknown> = {}): Behavior {
  const [text, setText] = createSignal("");
  const setTextMock = vi.fn((value: string) => setText(value));
  const settings = vi.fn();
  const complete = vi.fn(async () => ({
    suggestions: ["We fixed the login bug by retrying the request."],
    model: { providerID: "subq", modelID: "savant" },
  }));
  const added: Added[] = [];
  const composer = {
    text,
    focused: () => true,
    setText: setTextMock,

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
    layout: { settings },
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
    setText: setTextMock,
    complete,
    settings,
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

function text(container: HTMLElement, selector: string): string {
  return container.querySelector(selector)?.textContent ?? "";
}

/** The stylesheet the plugin hands the host, applied so layout can be read. */
function applyStyles(behavior: Behavior): HTMLStyleElement {
  const entry = behavior.added.find((item) => item.component === Style);
  if (!entry) throw new Error("the plugin did not register its stylesheet");
  const style = document.createElement("style");
  style.textContent = entry.props as string;
  document.head.appendChild(style);
  return style;
}

/** A CSS pixel length as a number, so sizes can be compared. */
function px(value: string): number {
  return Number.parseFloat(value);
}

function pill(behavior: Behavior) {
  const entry = behavior.added.find((item) => item.component === ComposerPill);
  if (!entry) throw new Error("the plugin did not register the effort pill");
  return (
    entry.props as {
      show: () => {
        label: string;
        title: string;
        icon: string;
        rows?: { id: string; label: string; detail?: string; run?(): void }[];
      };
    }
  ).show();
}

describe("BetterPrompt UI", () => {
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

  it("shows an automatic word suggestion in the panel after the delay", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");

    expect(behavior.container.querySelector(".betterprompt-panel")).toBeNull();
    await advance(900);

    expect(behavior.complete).toHaveBeenCalledTimes(1);
    expect((behavior.complete.mock.calls[0] as unknown[])[0]).toMatchObject({
      mode: "word",
      count: 1,
    });
    expect(text(behavior.container, ".betterprompt-badge")).toContain(
      "Word · low · auto",
    );
    // An automatic batch arrives unselected: no preview until the user picks.
    expect(text(behavior.container, ".betterprompt-preview")).toBe("");
    behavior.run("next-suggestion");
    expect(text(behavior.container, ".betterprompt-preview")).toContain(
      "We fixed the login bug by retrying",
    );
  });

  it("renders the logo in the panel header", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");
    await advance(900);

    const logo = behavior.container.querySelector(".betterprompt-logo svg");
    expect(logo).not.toBeNull();
    expect(logo?.querySelector("title")?.textContent).toBe("BetterPrompt");
    // Labelled, and not hidden from assistive tech: the mark is the only
    // thing naming the panel.
    expect(logo?.getAttribute("role")).toBe("img");
    expect(logo?.getAttribute("aria-label")).toBe("BetterPrompt");
    expect(
      behavior.container
        .querySelector(".betterprompt-logo")
        ?.getAttribute("aria-hidden"),
    ).toBeNull();
  });

  it("gives the logo a visible size, a solid chip and a filled mark", async () => {
    behavior = createBehavior();
    const style = applyStyles(behavior);
    try {
      behavior.setText("We fixed the login bug");
      await advance(900);

      const mark = behavior.container.querySelector(".betterprompt-logo");
      const svg = mark?.querySelector("svg");
      if (!mark || !svg) throw new Error("the panel has no logo");

      // An em-sized mark rendered at 14px of hairline stroke and was
      // invisible in the app. Pin it in px: the design's 28px logo mark.
      const box = getComputedStyle(mark);
      expect(px(box.width)).toBeGreaterThanOrEqual(28);
      expect(px(box.height)).toBeGreaterThanOrEqual(28);
      expect(box.opacity).toBe("1");
      // A solid chip, not a wash over the panel: the mark has to read as a
      // logo at 13px, and a 16% tint of an unresolved accent color vanished.
      expect(box.backgroundColor).toBe("#6c7cff");
      expect(box.color).toBe("#ffffff");
      expect(px(box.borderTopWidth)).toBeGreaterThanOrEqual(1);
      expect(box.display).toBe("inline-flex");

      const art = getComputedStyle(svg);
      expect(px(art.width)).toBeGreaterThanOrEqual(20);
      expect(px(art.height)).toBeGreaterThanOrEqual(20);
      // The drawing is filled, so a host `svg { fill: ... }` rule cannot
      // erase it, and a host stroke rule has nothing to paint.
      expect(art.fill).toBe("currentColor");
      expect(art.stroke).toBe("none");
      // Paint comes from the plugin's own rules, not presentation
      // attributes, which any host rule would outrank.
      expect(svg.getAttribute("fill")).toBeNull();
      expect(svg.getAttribute("stroke")).toBeNull();

      const ferrule = svg.querySelector(".betterprompt-logo-ferrule");
      expect(ferrule).not.toBeNull();
      expect(getComputedStyle(ferrule as Element).fill).toBe("#c7d2fe");
      const spark = svg.querySelector(".betterprompt-logo-spark");
      expect(spark).not.toBeNull();
      expect(getComputedStyle(spark as Element).fill).toBe("#fcd34d");
    } finally {
      style.remove();
    }
  });

  it("draws a mark that covers the logo box", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");
    await advance(900);

    const svg = behavior.container.querySelector(".betterprompt-logo svg");
    if (!svg) throw new Error("the panel has no logo");
    expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");

    // Parse every filled path and check its geometry, so an empty or
    // misplaced drawing fails here instead of shipping as a blank chip.
    const paths = [...svg.querySelectorAll("path")];
    expect(paths.length).toBeGreaterThanOrEqual(3);
    const boxes = paths.map((path) => {
      const d = path.getAttribute("d") ?? "";
      const numbers = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
      expect(numbers.length).toBeGreaterThan(0);
      const xs = numbers.filter((_, index) => index % 2 === 0);
      const ys = numbers.filter((_, index) => index % 2 === 1);
      return {
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...ys),
        maxY: Math.max(...ys),
      };
    });
    for (const box of boxes) {
      expect(box.maxX - box.minX).toBeGreaterThan(2);
      expect(box.maxY - box.minY).toBeGreaterThan(2);
    }
    // The pencil and the spark together fill most of the 24-unit viewBox,
    // so the mark is not a speck in the middle of its chip.
    const spanX =
      Math.max(...boxes.map((box) => box.maxX)) -
      Math.min(...boxes.map((box) => box.minX));
    const spanY =
      Math.max(...boxes.map((box) => box.maxY)) -
      Math.min(...boxes.map((box) => box.minY));
    expect(spanX).toBeGreaterThanOrEqual(18);
    expect(spanY).toBeGreaterThanOrEqual(18);
  });

  it("shows the product name as visible text in the header", async () => {
    behavior = createBehavior();
    const style = applyStyles(behavior);
    try {
      behavior.setText("We fixed the login bug");
      await advance(900);

      const name = behavior.container.querySelector(".betterprompt-name");
      expect(name?.textContent).toBe("BetterPrompt");
      // Real text in the header, not only the SVG <title>: the mark alone
      // does not read as a product name.
      expect(name?.closest(".betterprompt-head")).not.toBeNull();
      // The title block stacks the name over the mode and state chips.
      const title = name?.parentElement;
      expect(title?.classList.contains("betterprompt-title")).toBe(true);
      expect(
        title?.querySelector(".betterprompt-meta .betterprompt-badge"),
      ).not.toBeNull();
      expect(name?.getAttribute("aria-hidden")).toBeNull();
      const box = getComputedStyle(name as Element);
      expect(box.display).not.toBe("none");
      expect(box.visibility).not.toBe("hidden");
      expect(px(box.fontSize)).toBeGreaterThan(0);
    } finally {
      style.remove();
    }
  });

  it("keeps the header chips inside a narrow panel", async () => {
    behavior = createBehavior();
    const style = applyStyles(behavior);
    try {
      behavior.complete.mockResolvedValue({
        suggestions: ["first suggestion", "second suggestion"],
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();

      const head = behavior.container.querySelector(".betterprompt-head");
      if (!head) throw new Error("the panel has no header");
      // Several chips are packed in: badge, autocorrect, counter, model.
      expect(
        head.querySelectorAll(".betterprompt-badge, .betterprompt-muted")
          .length,
      ).toBeGreaterThanOrEqual(3);

      // The header clips and never wraps, so a narrow window cannot push
      // the fixed-height panel apart.
      const headBox = getComputedStyle(head);
      expect(headBox.overflow).toBe("hidden");
      expect(px(headBox.minWidth)).toBe(0);
      expect(headBox.flexWrap).toBe("nowrap");

      const chip = head.querySelector(".betterprompt-badge");
      if (!chip) throw new Error("the header has no chip");
      const chipBox = getComputedStyle(chip);
      expect(chipBox.overflow).toBe("hidden");
      expect(chipBox.textOverflow).toBe("ellipsis");
      expect(chipBox.whiteSpace).toBe("nowrap");
      expect(px(chipBox.minWidth)).toBe(0);
      expect(chipBox.flexShrink).toBe("1");

      // The name and the actions keep their size; only the chips give way.
      const name = head.querySelector(".betterprompt-name");
      const actions = head.querySelector(".betterprompt-actions");
      if (!name || !actions) throw new Error("the header is incomplete");
      expect(getComputedStyle(name).flexShrink).toBe("0");
      expect(getComputedStyle(actions).flexShrink).toBe("0");

      // The spacer takes the leftover room and may shrink to nothing.
      const grow = head.querySelector(".betterprompt-grow");
      if (!grow) throw new Error("the header has no spacer");
      const growBox = getComputedStyle(grow);
      expect(growBox.flexGrow).toBe("1");
      expect(px(growBox.flexBasis)).toBe(0);
      expect(px(growBox.minWidth)).toBe(0);
    } finally {
      style.remove();
    }
  });

  it("accepts a suggestion into the composer from the card", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");

    behavior.run("complete-word");
    await flush();

    const card =
      behavior.container.querySelector<HTMLButtonElement>(".betterprompt-card");
    expect(card).not.toBeNull();
    card?.click();

    // The card opens the Accept/Discard box; nothing is inserted yet.
    expect(behavior.setText).not.toHaveBeenCalledWith(
      "We fixed the login bug by retrying the request.",
    );
    behavior.container
      .querySelector<HTMLButtonElement>(".betterprompt-accept-yes")
      ?.click();

    expect(behavior.setText).toHaveBeenCalledWith(
      "We fixed the login bug by retrying the request.",
    );
    expect(behavior.container.querySelector(".betterprompt-panel")).toBeNull();
  });

  it("shows the whole completed word on a word card, not only the missing part", async () => {
    behavior = createBehavior();
    behavior.complete.mockResolvedValue({
      suggestions: ["I receive"],
      model: { providerID: "subq", modelID: "savant" },
    });
    behavior.setText("I rec");

    behavior.run("complete-word");
    await flush();

    expect(text(behavior.container, ".betterprompt-text")).toBe("receive");
  });

  it("shows a single-word suggestion on the card as it is", async () => {
    behavior = createBehavior();
    behavior.complete.mockResolvedValue({
      suggestions: ["receive"],
      model: { providerID: "subq", modelID: "savant" },
    });
    behavior.setText("I rec");

    behavior.run("complete-word");
    await flush();

    expect(text(behavior.container, ".betterprompt-text")).toBe("receive");
  });

  it("accepts the whole word even though the card shows only the completed word", async () => {
    behavior = createBehavior();
    behavior.complete.mockResolvedValue({
      suggestions: ["I receive"],
      model: { providerID: "subq", modelID: "savant" },
    });
    behavior.setText("I rec");

    behavior.run("complete-word");
    await flush();

    behavior.container
      .querySelector<HTMLButtonElement>(".betterprompt-card")
      ?.click();
    behavior.container
      .querySelector<HTMLButtonElement>(".betterprompt-accept-yes")
      ?.click();

    expect(behavior.setText).toHaveBeenCalledWith("I receive");
  });

  it("cycles suggestions with the bar's Next button and Tab", async () => {
    behavior = createBehavior();
    behavior.complete.mockResolvedValue({
      suggestions: ["first suggestion", "second suggestion"],
      model: { providerID: "subq", modelID: "savant" },
    });
    behavior.setText("We fixed the login bug");

    behavior.run("complete-word");
    await flush();

    // A fresh batch: no position and no active card yet.
    const bar = () => text(behavior!.container, ".betterprompt-bar-title");
    expect(bar()).toBe("2 suggestions ready");
    expect(
      behavior.container.querySelector(".betterprompt-card-active"),
    ).toBeNull();

    // The bar's primary action is Next until a card is active.
    const next = behavior.container.querySelector<HTMLButtonElement>(
      '.betterprompt-bar button[title="Select the next suggestion (Tab)"]',
    );
    expect(next?.textContent).toBe("Next");
    next?.click();
    expect(bar()).toBe("Suggestion 1 of 2 selected");
    expect(
      behavior.container.querySelector(".betterprompt-card-active")
        ?.textContent,
    ).toContain("first suggestion");
    // With a card active the same button accepts; Tab moves on.
    expect(
      behavior.container.querySelector<HTMLButtonElement>(
        '.betterprompt-bar [data-action="primary"]',
      )?.textContent,
    ).toBe("Accept");
    behavior.run("next-suggestion");
    expect(bar()).toBe("Suggestion 2 of 2 selected");
    expect(
      behavior.container.querySelector(".betterprompt-card-active")
        ?.textContent,
    ).toContain("second suggestion");
  });

  it("keeps the panel open with the no-results state for an empty manual result", async () => {
    behavior = createBehavior();
    behavior.complete.mockResolvedValue({
      suggestions: [],
      model: { providerID: "subq", modelID: "savant" },
    });
    behavior.setText("We fixed the login bug");

    behavior.run("complete-word");
    await flush();

    expect(
      behavior.container.querySelector(".betterprompt-panel"),
    ).not.toBeNull();
    expect(text(behavior.container, ".betterprompt-empty")).toContain(
      "No suggestions found",
    );
    expect(
      behavior.container.querySelectorAll(".betterprompt-card"),
    ).toHaveLength(0);
  });

  it("lists suggestions as full-width rows", async () => {
    behavior = createBehavior();
    behavior.complete.mockResolvedValue({
      suggestions: ["first suggestion", "second suggestion"],
      model: { providerID: "subq", modelID: "savant" },
    });
    behavior.setText("We fixed the login bug");

    behavior.run("complete-word");
    await flush();

    const list = behavior.container.querySelector(".betterprompt-cards");
    expect(list?.children.length).toBe(2);
    const card = list?.querySelector<HTMLButtonElement>(".betterprompt-card");
    expect(card?.tabIndex).toBe(-1);
  });

  it("keeps a long suggestion inside its row and shows it in full in the preview", async () => {
    behavior = createBehavior();
    const style = applyStyles(behavior);
    try {
      const long =
        "A very long suggestion that keeps going well past two lines of the panel. "
          .repeat(8)
          .trim();
      behavior.complete.mockResolvedValue({
        suggestions: [long, "short one"],
        model: { providerID: "subq", modelID: "savant" },
      });
      behavior.setText("We fixed the login bug");

      behavior.run("complete-word");
      await flush();

      const card = behavior.container.querySelector(".betterprompt-card");
      const textElement = card?.querySelector(".betterprompt-text");
      expect(textElement).not.toBeNull();
      // The whole suggestion reaches the row; the row clamps what it draws
      // so every row keeps the height the page size is counted from, and
      // the tooltip carries the full text.
      expect(textElement?.textContent).toBe(long);
      expect(card?.getAttribute("title")).toBe(long);
      const box = getComputedStyle(textElement as Element);
      expect(box.overflow).toBe("hidden");
      const css = behavior.added.find((item) => item.component === Style)
        ?.props as string;
      const rule = /\.betterprompt-text\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
      expect(rule).toContain("-webkit-line-clamp: 2");
      const row = /\.betterprompt-card\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
      expect(row).toContain("height: var(--bp-row-height)");
      expect(css).toContain("--bp-row-height: 40px");

      // The list pages instead of scrolling, inside the fixed-height panel.
      const list = behavior.container.querySelector(".betterprompt-cards");
      expect(getComputedStyle(list as Element).overflow).toBe("hidden");
      const panel = behavior.container.querySelector(".betterprompt-panel");
      expect(getComputedStyle(panel as Element).overflow).toBe("hidden");

      // The preview shows the active suggestion in full and scrolls.
      behavior.run("next-suggestion");
      const preview = behavior.container.querySelector(".betterprompt-preview");
      expect(preview?.textContent).toBe(long);
      expect(getComputedStyle(preview as Element).overflow).toBe("auto");
    } finally {
      style.remove();
    }
  });

  it("does not steal focus when a panel control is pressed", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");

    behavior.run("complete-word");
    await flush();

    const card =
      behavior.container.querySelector<HTMLButtonElement>(".betterprompt-card");
    expect(card).not.toBeNull();
    const event = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    });
    card?.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("sends the previous suggestions as context in continuous mode", async () => {
    behavior = createBehavior({ continuous: true });
    behavior.complete.mockResolvedValue({
      suggestions: ["We fixed the login bug by retrying the request."],
      model: { providerID: "subq", modelID: "savant" },
    });
    behavior.setText("We fixed the login bug");
    await advance(1_200);

    behavior.setText("We fixed the login bug by");
    await advance(1_200);

    const calls = behavior.complete.mock.calls as unknown[][];
    const last = calls[calls.length - 1]?.[0] as Record<string, unknown>;
    expect(last.hint).toContain("We fixed the login bug by retrying");
  });

  it("marks the first suggestion as recommended at medium effort", async () => {
    behavior = createBehavior();
    behavior.complete.mockResolvedValue({
      suggestions: ["first suggestion", "second suggestion"],
      model: { providerID: "subq", modelID: "savant" },
    });
    behavior.run("increase-effort");
    behavior.setText("We fixed the login bug");

    behavior.run("complete-word");
    await flush();

    const cards = behavior.container.querySelectorAll(".betterprompt-card");
    expect(cards[0]?.classList.contains("betterprompt-card-recommended")).toBe(
      true,
    );
    expect(cards[0]?.textContent).toContain("Recommended");
    expect(cards[1]?.classList.contains("betterprompt-card-recommended")).toBe(
      false,
    );
    expect(text(behavior.container, ".betterprompt-reason")).toContain(
      "Recommended: balanced speed and quality",
    );
  });

  it("marks the first suggestion as recommended at high effort", async () => {
    behavior = createBehavior();
    behavior.complete.mockResolvedValue({
      suggestions: ["first suggestion", "second suggestion"],
      model: { providerID: "subq", modelID: "savant" },
    });
    behavior.run("increase-effort");
    behavior.run("increase-effort");
    behavior.setText("We fixed the login bug");

    behavior.run("complete-word");
    await flush();

    expect(
      behavior.container.querySelector(".betterprompt-card-recommended"),
    ).not.toBeNull();
    expect(text(behavior.container, ".betterprompt-reason")).toContain(
      "strongest suggestions",
    );
  });

  it("does not mark a recommendation at low effort", async () => {
    behavior = createBehavior();
    behavior.complete.mockResolvedValue({
      suggestions: ["first suggestion", "second suggestion"],
      model: { providerID: "subq", modelID: "savant" },
    });
    behavior.setText("We fixed the login bug");

    behavior.run("complete-word");
    await flush();

    expect(
      behavior.container.querySelector(".betterprompt-card-recommended"),
    ).toBeNull();
    expect(behavior.container.querySelector(".betterprompt-reason")).toBeNull();
  });

  it("shows the hotkey legend under the suggestions with every key, relevant first", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");

    behavior.run("complete-word");
    await flush();

    const legend = behavior.container.querySelector(".betterprompt-hint");
    expect(legend).not.toBeNull();
    // The design's order: header, composer row (prompt box and control
    // strip), suggestions, utility row (legend and preview), confirm bar.
    // The suggestions region has a fixed share of the fixed-height panel, so
    // a result arriving never moves the legend.
    const panel = behavior.container.querySelector(".betterprompt-panel");
    const order = [...(panel?.children ?? [])].map(
      (child) => child.classList[0],
    );
    expect(order).toEqual([
      "betterprompt-head",
      "betterprompt-composer",
      "betterprompt-suggestions",
      "betterprompt-utility",
      "betterprompt-bar",
    ]);
    const composer = panel?.querySelector(".betterprompt-composer");
    expect(composer?.querySelector(".betterprompt-prompt")).not.toBeNull();
    expect(composer?.querySelector(".betterprompt-controls")).not.toBeNull();
    expect(
      panel?.querySelector(".betterprompt-suggestions .betterprompt-cards"),
    ).not.toBeNull();
    const utility = panel?.querySelector(".betterprompt-utility");
    expect(utility?.contains(legend)).toBe(true);
    expect(
      utility?.querySelector(".betterprompt-preview-section"),
    ).not.toBeNull();
    // Every key is drawn as keycaps: one per part of the chord.
    const word = legend?.querySelector('[data-hotkey="word"] kbd');
    expect(
      [...(word?.querySelectorAll(".betterprompt-keycap") ?? [])].map(
        (cap) => cap.textContent,
      ),
    ).toEqual(["Ctrl", "Space"]);

    const readKeys = () =>
      [...(legend?.querySelectorAll("kbd") ?? [])].map(
        (key) => key.textContent,
      );
    const items = () => [
      ...(legend?.querySelectorAll(".betterprompt-key") ?? []),
    ];
    const muted = () =>
      items().filter((item) =>
        item.classList.contains("betterprompt-key-muted"),
      );
    const isMuted = (text: string) =>
      items()
        .find((item) => item.textContent?.includes(text))
        ?.classList.contains("betterprompt-key-muted");

    // Suggestions are open: every hotkey is still in the legend, but only the
    // navigation keys are relevant; the completion chords are muted.
    expect([...readKeys()].sort()).toEqual(
      [...HOTKEYS.flatMap((hotkey) => hotkey.keys)].sort(),
    );
    expect(items()).toHaveLength(HOTKEYS.length);
    expect(muted().length).toBeGreaterThan(0);
    const firstMuted = items().findIndex((item) =>
      item.classList.contains("betterprompt-key-muted"),
    );
    // Relevant keys first, then the muted ones, with nothing relevant after.
    expect(
      items()
        .slice(0, firstMuted)
        .every((item) => !item.classList.contains("betterprompt-key-muted")),
    ).toBe(true);
    expect(
      items()
        .slice(firstMuted)
        .every((item) => item.classList.contains("betterprompt-key-muted")),
    ).toBe(true);
    expect(isMuted("Ctrl+Space")).toBe(true);
    expect(isMuted("Tab")).toBe(false);

    behavior.container
      .querySelector<HTMLButtonElement>('button[aria-label="Show all hotkeys"]')
      ?.click();

    // "?" pins the full list: still every hotkey, now none of them muted.
    expect(readKeys()).toEqual(HOTKEYS.flatMap((hotkey) => hotkey.keys));
    expect(muted()).toHaveLength(0);
    for (const hotkey of HOTKEYS)
      expect(legend?.textContent).toContain(hotkey.legend);
    // Every hotkey is its own item, with no group wrapper in between.
    const pinned = [...(legend?.children ?? [])];
    expect(pinned).toHaveLength(HOTKEYS.length);
    expect(
      pinned.every((item) => item.classList.contains("betterprompt-key")),
    ).toBe(true);

    // "?" toggles back to the contextual ordering.
    behavior.container
      .querySelector<HTMLButtonElement>('button[aria-label="Hide all hotkeys"]')
      ?.click();
    expect(muted().length).toBeGreaterThan(0);
    expect([...readKeys()].sort()).toEqual(
      [...HOTKEYS.flatMap((hotkey) => hotkey.keys)].sort(),
    );
  });

  it("lays the hotkey legend out as one fixed-height scrolling strip", async () => {
    behavior = createBehavior();
    const style = applyStyles(behavior);
    try {
      behavior.setText("We fixed the login bug");
      behavior.run("complete-word");
      await flush();

      behavior.container
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Show all hotkeys"]',
        )
        ?.click();

      const legend = behavior.container.querySelector(".betterprompt-hint");
      if (!legend) throw new Error("the panel has no hotkey legend");
      const box = getComputedStyle(legend);
      // One wrapping strip of keys, the relevant ones on the first line.
      expect(box.display).toBe("flex");
      expect(box.flexWrap).toBe("wrap");
      // The strip is a fixed-height scroller, so the panel never resizes
      // between states and the full list is reachable by scrolling.
      expect(box.overflowY).toBe("auto");
      expect(box.height).not.toBe("");
      expect(box.height).not.toBe("auto");
      const height = box.height;

      // A confirm changes the bar under the panel, not the legend.
      behavior.run("complete-prompt");
      await flush();
      expect(getComputedStyle(legend).height).toBe(height);

      // The old grouped markup added separators that could start a row with a
      // stray "|"; the strip has no group wrappers at all.
      expect(legend.querySelector(".betterprompt-key-group")).toBeNull();
      expect(legend.children).toHaveLength(HOTKEYS.length);
    } finally {
      style.remove();
    }
  });

  it("gives the panel a fixed height from the panelHeight option", async () => {
    behavior = createBehavior({ panelHeight: "40vh" });
    behavior.setText("We fixed the login bug");

    behavior.run("complete-word");
    await flush();

    const panel = behavior.container.querySelector(".betterprompt-panel");
    expect(panel?.getAttribute("style")).toContain(
      "--betterprompt-panel-height: 40vh",
    );
    // The preview lives inside the fixed panel and fills the leftover space.
    behavior.run("next-suggestion");
    expect(panel?.querySelector(".betterprompt-preview")).not.toBeNull();
  });

  it("defaults the fixed panel height to 50vh", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");

    behavior.run("complete-word");
    await flush();

    expect(
      behavior.container
        .querySelector(".betterprompt-panel")
        ?.getAttribute("style"),
    ).toContain("--betterprompt-panel-height: 50vh");
  });

  it("keeps the 50vh default in the stylesheet and the legend scrollable", () => {
    behavior = createBehavior();
    const entry = behavior.added.find((item) => item.component === Style);
    if (!entry) throw new Error("the plugin did not register its stylesheet");
    const css = entry.props as string;

    // The CSS fallback covers a panel rendered without the inline height.
    expect(css).toContain("height: var(--betterprompt-panel-height, 50vh)");

    // The legend stays a fixed-height scroller, so the larger type never
    // pushes the panel apart: only its content scrolls.
    const legend = /\.betterprompt-hint\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(legend).toContain("overflow-y: auto");
    expect(legend).toMatch(/height:\s*[\d.]+em/);
    expect(legend).toContain("flex: none");
  });

  it("animates the panel entrance and disables it for reduced motion", () => {
    behavior = createBehavior();
    const entry = behavior.added.find((item) => item.component === Style);
    if (!entry) throw new Error("the plugin did not register its stylesheet");
    const css = entry.props as string;

    const panel = /\.betterprompt-panel\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(panel).toContain("animation: betterprompt-panel-in");
    // The fixed height is untouched by the entrance.
    expect(panel).toContain("height: var(--betterprompt-panel-height, 50vh)");

    const frames =
      /@keyframes betterprompt-panel-in\s*\{([\s\S]*?)\}\s*\}/.exec(css)?.[1] ??
      "";
    expect(frames).toContain("opacity");
    expect(frames).toContain("transform");
    // Only opacity and transform: animating the height would resize it.
    expect(frames).not.toContain("height");

    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.betterprompt-panel\s*\{\s*animation:\s*none/,
    );
  });

  it("closes the panel with the close button", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");

    behavior.run("complete-word");
    await flush();
    expect(
      behavior.container.querySelector(".betterprompt-panel"),
    ).not.toBeNull();

    behavior.container
      .querySelector<HTMLButtonElement>('button[title="Close (Esc)"]')
      ?.click();
    expect(behavior.container.querySelector(".betterprompt-panel")).toBeNull();
  });

  it("renders the added part of a paragraph suggestion as ghost text", async () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug by");
    behavior.complete.mockResolvedValue({
      suggestions: ["We fixed the login bug by retrying the request."],
      model: { providerID: "subq", modelID: "savant" },
    });

    behavior.run("complete-paragraph");
    await flush();
    behavior.run("next-suggestion");

    expect(text(behavior.container, ".betterprompt-ghost")).toBe(
      " retrying the request.",
    );
  });

  it("labels the effort pill local only when a local model is configured", () => {
    behavior = createBehavior();

    expect(pill(behavior).label).toBe("low");
    expect(pill(behavior).title).toContain("no local model configured");
    behavior.dispose();
    behavior = undefined;

    behavior = createBehavior({ localModels: ["ollama/qwen2.5:0.5b"] });
    expect(pill(behavior).label).toBe("low · local");
    expect(pill(behavior).title).toContain("local models first");
  });

  it("shows paid mode for the paid effort level", () => {
    behavior = createBehavior();
    behavior.run("increase-effort");
    behavior.run("increase-effort");

    expect(pill(behavior).label).toBe("high · paid");
    expect(pill(behavior).icon).toBe("bolt");
  });

  it("offers every effort level in the pill dropdown", () => {
    behavior = createBehavior();

    const rows = pill(behavior).rows ?? [];
    expect(rows.map((row) => row.label)).toEqual(["low", "medium", "high"]);
    // The active row names the resolved model before the state marker.
    expect(rows[0].detail).toBe("subq/subq-savant-1.4 · active");

    rows[2].run?.();

    expect(pill(behavior).label).toBe("high · paid");
  });

  it("keeps the recommendation out of the pill at low effort", () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");

    expect(pill(behavior).label).not.toContain("Recommended");
    expect(pill(behavior).title).not.toContain("Recommended");
  });

  it("shows the recommendation reason in the pill at medium effort", () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");
    behavior.run("increase-effort");

    expect(pill(behavior).label).toContain(
      "Recommended: balanced speed and quality",
    );
    expect(pill(behavior).title).toContain(
      "Recommended: balanced speed and quality",
    );
  });

  it("shows the recommendation reason in the pill at high effort", () => {
    behavior = createBehavior();
    behavior.setText("We fixed the login bug");
    behavior.run("increase-effort");
    behavior.run("increase-effort");

    expect(pill(behavior).label).toContain("strongest suggestions");
    expect(pill(behavior).title).toContain("strongest suggestions");
  });
});
