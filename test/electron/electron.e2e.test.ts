import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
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

// Opt-in: the app needs a display (Xvfb is enough) and the desktop install.
// `npm test` never picks this file up; run it with `npm run test:electron`.
test(
  "the desktop app loads BetterPrompt in the composer",
  { timeout: 180_000 },
  async (t) => {
    if (!existsSync(executable()))
      return t.skip(`OpenCode desktop is not installed at ${desktopHome()}`);
    if (!process.env.DISPLAY && !hasBinary(process.env.XVFB_BIN ?? "Xvfb"))
      return t.skip("no display; run under xvfb-run or install Xvfb");

    const display: Display | undefined = await startDisplay();
    if (!display) return t.skip("could not start a virtual display");

    let home: Home | undefined;
    let server: Server | undefined;
    let app: App | undefined;
    t.after(async () => {
      if (app) await app.stop();
      if (server) await server.stop();
      await display.stop();
      if (home) await home.cleanup();
    });

    const mirror = await prepareMirror();
    home = await prepareHome();
    const project = join(home.home, "project");
    await mkdir(project, { recursive: true });

    server = await startServer(mirror, home, project);
    await writeServiceFile(home, server, bundledVersion(mirror));

    app = await launchApp(mirror, home, display.display, project);
    const browser = await chromium.connectOverCDP(
      `http://127.0.0.1:${app.port}`,
    );
    t.after(() => browser.close());
    const page = browser.contexts()[0]?.pages()[0];
    assert.ok(page, "the desktop app should expose a renderer page");

    // The startup overlay swallows clicks until the window finishes booting.
    await page
      .locator('[data-component="startup-overlay"]')
      .waitFor({ state: "detached", timeout: 60_000 });

    const title = `BetterPrompt E2E ${Date.now()}`;
    await api(server, "POST", "/api/session", {
      title,
      location: { directory: project },
    });
    await page.getByText(title).first().waitFor({ timeout: 30_000 });
    await page.getByText(title).first().click();

    const composer = page.locator(
      '[contenteditable="true"][aria-label="Prompt"]',
    );
    await composer.waitFor({ timeout: 30_000 });

    // The plugin's composer pill is the smallest visible BetterPrompt UI.
    const pill = page.locator(
      '[data-composer-pill][aria-label^="BetterPrompt"]',
    );
    await pill.waitFor({ timeout: 30_000 });
    assert.match(
      (await pill.getAttribute("aria-label")) ?? "",
      /^BetterPrompt /,
    );

    // Ctrl+Space opens the completion panel through the real host keymap.
    await composer.click();
    await page.keyboard.type("hello wor");
    await page.keyboard.press("Control+Space");
    const panel = page.locator(".betterprompt-panel");
    await panel.waitFor({ timeout: 30_000 });
    assert.match(await panel.innerText(), /BetterPrompt/);
  },
);
