import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  chromium,
  type Browser,
  type Locator,
  type Page,
} from "playwright-core";
import {
  api,
  bundledVersion,
  desktopHome,
  executable,
  hasBinary,
  launchApp,
  prepareHome,
  prepareMirror,
  startDisplay,
  startServer,
  writeServiceFile,
  type App,
  type Display,
  type Home,
  type Server,
} from "./harness.ts";

/** One RPC request the plugin made from the renderer, as the app sent it. */
export type RpcCall = {
  method: string;
  /** The parsed `input` of the request body. */
  input: Record<string, unknown>;
};

export type Harness = {
  page: Page;
  browser: Browser;
  server: Server;
  home: Home;
  app: App;
  display: Display;
  composer: Locator;
  pill: Locator;
  panel: Locator;
  /** Every BetterPrompt RPC the renderer has issued, in order. */
  rpcs: RpcCall[];
  /** Open a fresh chat and wait for its composer. */
  openChat: (title?: string) => Promise<void>;
  /** Replace the composer text, as a user selecting all and typing would. */
  retype: (text: string) => Promise<void>;
  /** The RPCs issued since an earlier `rpcs.length`. */
  rpcsSince: (mark: number) => RpcCall[];
  /** Wait for the next RPC of a method, starting at a mark. */
  waitForRpc: (method: string, mark?: number) => Promise<RpcCall>;
  /** Raise or lower the effort until the pill names a level. */
  setEffort: (name: "low" | "medium" | "high") => Promise<void>;
  /**
   * Put suggestions in the real sqlite cache for the generation settings the
   * GUI computes. The probe request is a real cache miss; the batch is stored
   * through the production cache RPC, so the panel later serves it through
   * its ordinary cache path. The isolated HOME has no model credentials, so
   * this is how a deterministic batch reaches the UI without mocking it.
   */
  seedCache: (
    prompt: string,
    suggestions: string[],
    options?: {
      mode?: "word" | "paragraph" | "prompt";
      effort?: "medium" | "high";
    },
  ) => Promise<void>;
  /** Seed a batch, then open it with the mode's hotkey. */
  openCached: (
    prompt: string,
    suggestions: string[],
    options?: {
      mode?: "word" | "paragraph" | "prompt";
      effort?: "medium" | "high";
    },
  ) => Promise<void>;
  close: () => Promise<void>;
};

/** Why the real desktop app cannot run here, or undefined when it can. */
export function unavailableReason(): string | undefined {
  if (!existsSync(executable()))
    return `OpenCode desktop is not installed at ${desktopHome()}`;
  if (!process.env.DISPLAY && !hasBinary(process.env.XVFB_BIN ?? "Xvfb"))
    return "no display; run under xvfb-run or install Xvfb";
  return undefined;
}

const MODE_CHORD = {
  word: "Control+Space",
  paragraph: "Control+Shift+Space",
  prompt: "Control+Alt+Space",
} as const;

/** Launch the real app once; specs open a fresh chat per test. */
export async function launchHarness(): Promise<Harness> {
  const display = await startDisplay();
  assert.ok(display, "a display is required to launch the desktop app");

  const mirror = await prepareMirror();
  const home = await prepareHome();
  const project = join(home.home, "project");
  await mkdir(project, { recursive: true });
  const server = await startServer(mirror, home, project);
  await writeServiceFile(home, server, bundledVersion(mirror));
  const app = await launchApp(mirror, home, display.display, project);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${app.port}`);
  const page = browser.contexts()[0]?.pages()[0];
  assert.ok(page, "the desktop app should expose a renderer page");

  const rpcs: RpcCall[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.includes("/api/rpc/betterprompt.")) return;
    const method = url.split("/").pop() ?? "";
    try {
      const body = request.postDataJSON() as {
        input?: Record<string, unknown>;
      };
      rpcs.push({ method, input: body.input ?? {} });
    } catch {
      // A body that is not JSON is not one of ours.
    }
  });

  // The startup overlay swallows clicks until the window finishes booting.
  await page
    .locator('[data-component="startup-overlay"]')
    .waitFor({ state: "detached", timeout: 60_000 });

  const composer = page.locator(
    '[contenteditable="true"][aria-label="Prompt"]',
  );
  const pill = page.locator('[data-composer-pill][aria-label^="BetterPrompt"]');
  const panel = page.locator(".betterprompt-panel");
  let chats = 0;

  const harness: Harness = {
    page,
    browser,
    server,
    home,
    app,
    display,
    composer,
    pill,
    panel,
    rpcs,
    async openChat(title = `BetterPrompt E2E ${Date.now()}-${chats++}`) {
      // A previous test may have left a menu or panel open over the header.
      await page.keyboard.press("Escape").catch(() => {});
      const homeButton = page.locator('button[aria-label="Home"]');
      if (await homeButton.isVisible().catch(() => false)) {
        await homeButton.click({ timeout: 5_000 }).catch(async () => {
          await page.keyboard.press("Escape").catch(() => {});
          await homeButton.click({ force: true });
        });
        await page.waitForTimeout(300);
      }
      await api(server, "POST", "/api/session", {
        title,
        location: { directory: project },
      });
      // Unique titles mean this only matches the home row, never an old tab.
      const row = page.getByText(title).first();
      await row.waitFor({ timeout: 30_000 });
      await row.click();
      await composer.waitFor({ timeout: 30_000 });
      await pill.waitFor({ timeout: 30_000 });
    },
    async retype(text: string) {
      await composer.click();
      await page.keyboard.press("Control+a");
      await page.keyboard.press("Backspace");
      await page.keyboard.type(text, { delay: 20 });
    },
    rpcsSince(mark: number) {
      return rpcs.slice(mark);
    },
    async waitForRpc(method: string, mark = 0) {
      for (let attempt = 0; attempt < 300; attempt++) {
        const found = rpcs.slice(mark).find((rpc) => rpc.method === method);
        if (found) return found;
        await page.waitForTimeout(50);
      }
      throw new Error(`no ${method} RPC was sent`);
    },
    async setEffort(name) {
      // The effort chord is served while the prompt editor owns the key.
      await composer.click();
      const index = (label: string) =>
        /BetterPrompt high\b/i.test(label)
          ? 2
          : /BetterPrompt medium\b/i.test(label)
            ? 1
            : 0;
      const target = { low: 0, medium: 1, high: 2 }[name];
      for (let attempt = 0; attempt < 6; attempt++) {
        const current = index((await pill.getAttribute("aria-label")) ?? "");
        if (current === target) return;
        await page.keyboard.press(current < target ? "Alt+." : "Alt+,");
        await page.waitForTimeout(150);
      }
      assert.match(
        (await pill.getAttribute("aria-label")) ?? "",
        new RegExp(`BetterPrompt ${name}\\b`, "i"),
      );
    },
    async seedCache(prompt, suggestions, options = {}) {
      const mode = options.mode ?? "word";
      const chord = MODE_CHORD[mode];
      // The settings key includes the effort level, the mode, the count and
      // the resolved model chain, so read it from a real request instead of
      // duplicating that formula here. The probe prompt keeps the target
      // prompt out of the in-memory LRU until the seeded batch is served.
      await harness.setEffort(options.effort ?? "medium");
      await harness.retype(`probe ${Math.random().toString(36).slice(2, 10)}`);
      const mark = rpcs.length;
      await page.keyboard.press(chord);
      // A prompt completion asks for confirmation before it looks anything up.
      if (mode === "prompt") await page.keyboard.press("Enter");
      const lookup = await harness.waitForRpc("cacheGet", mark);
      await page.keyboard.press("Escape");
      const settings = lookup.input.settings;
      assert.equal(typeof settings, "string");
      const stored = (await api(
        server,
        "POST",
        "/api/rpc/betterprompt.complete/cachePut",
        {
          input: {
            prompt,
            settings,
            suggestions,
            model: { providerID: "subq", modelID: "subq-savant-1.4" },
          },
        },
      )) as { output?: { stored?: boolean } };
      assert.equal(stored.output?.stored, true);
      await harness.retype(prompt);
    },
    async openCached(prompt, suggestions, options = {}) {
      const mode = options.mode ?? "word";
      await harness.seedCache(prompt, suggestions, options);
      await page.keyboard.press(MODE_CHORD[mode]);
      if (mode === "prompt") await page.keyboard.press("Enter");
      await panel.waitFor({ timeout: 30_000 });
    },
    async close() {
      await browser.close().catch(() => {});
      await app.stop();
      await server.stop();
      await display.stop();
      await home.cleanup();
    },
  };
  return harness;
}

/** Run a spec body against the shared app, or skip when it cannot launch. */
export async function withHarness(
  t: { skip: (reason?: string) => void },
  skip: string | undefined,
  harness: Harness | undefined,
  run: (harness: Harness) => Promise<void>,
): Promise<void> {
  if (!harness) {
    t.skip(skip ?? "the desktop app is unavailable");
    return;
  }
  await run(harness);
}
