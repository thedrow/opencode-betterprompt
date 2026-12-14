import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { HOTKEYS } from "../../src/hotkeys.ts";
import { api } from "./harness.ts";
import {
  launchHarness,
  unavailableReason,
  withHarness,
  type Harness,
} from "./session.ts";

// The settings surface from the specs: the page registered by the plugin, the
// controls that reach the next request, and the cache / Ollama rows. The page
// is opened through the real command palette; no host or plugin UI is mocked.
let harness: Harness | undefined;
let skip: string | undefined;

before(async () => {
  skip = unavailableReason();
  if (!skip) harness = await launchHarness();
});

after(async () => {
  await harness?.close();
});

/** Open BetterPrompt's settings page from the command palette. */
async function openSettings(app: Harness) {
  await app.page.keyboard.press("Control+k");
  const dialog = app.page.locator('[role="dialog"]');
  await dialog.waitFor({ timeout: 10_000 });
  await dialog.locator("input").first().fill("BetterPrompt settings");
  await app.page.waitForTimeout(500);
  await app.page.keyboard.press("Enter");
  await app.page.locator('[data-action="models"]').waitFor({ timeout: 30_000 });
}

async function backToApp(app: Harness) {
  await app.page.getByRole("button", { name: "Back to app" }).first().click();
  await app.composer.waitFor({ timeout: 30_000 });
}

test(
  "the settings page lists every section, row and hotkey",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await openSettings(app);

      const actions = await app.page
        .locator("[data-component='settings-row']")
        .evaluateAll((rows) =>
          rows.map((row) => row.getAttribute("data-action")),
        );
      for (const action of [
        "models",
        "download",
        "effort",
        "count",
        "panel-height",
        "continuous",
        "continuous-delay",
        "hotkeys",
        "autocorrect",
        "vale",
        "vale-config",
        "vale-style",
        "harper",
        "feedback",
        "cache",
        "personalize",
      ]) {
        assert.ok(actions.includes(action), `the ${action} row exists`);
      }

      assert.match(
        await app.page.locator('[data-action="effort"]').innerText(),
        /low → medium → high \(paid\)/,
      );

      const hotkeyText = await app.page
        .locator('[data-action="hotkeys"]')
        .innerText();
      for (const hotkey of HOTKEYS) {
        for (const key of hotkey.keys) {
          assert.ok(
            hotkeyText.includes(key),
            `settings lists ${key} (${hotkey.legend})`,
          );
        }
        assert.ok(
          hotkeyText.includes(hotkey.settings),
          `settings describes ${hotkey.legend}`,
        );
      }

      // Personalization spends model calls only when clicked.
      const personalize = app.page.locator('[data-action="personalize"]');
      assert.match(
        await personalize.innerText(),
        /Personalize from my feedback/,
      );
      assert.ok(
        await personalize.getByRole("button", { name: "Apply" }).isDisabled(),
      );
      assert.equal(
        app.rpcs.filter((rpc) => rpc.method === "personalize").length,
        0,
      );
    });
  },
);

test(
  "the settings inputs reach the next request",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await openSettings(app);
      await app.page
        .locator('[data-action="count"] input[aria-label="Suggestions"]')
        .fill("4");
      await app.page
        .locator('[data-action="harper"] label[data-slot="switch-label"]')
        .click();
      await backToApp(app);

      await app.retype("settings check");
      const mark = app.rpcs.length;
      await app.page.keyboard.press("Control+Space");
      const request = await app.waitForRpc("complete", mark);
      assert.equal(request.input.count, 4);
      assert.deepEqual(request.input.harper, { enabled: false });
      await app.page.keyboard.press("Escape");

      // Put the shared app back the way the other tests expect it.
      await openSettings(app);
      await app.page
        .locator('[data-action="count"] input[aria-label="Suggestions"]')
        .fill("");
      await app.page
        .locator('[data-action="harper"] label[data-slot="switch-label"]')
        .click();
      await backToApp(app);
    });
  },
);

test(
  "the cache row reports the local size and requests a clear",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await openSettings(app);
      const row = app.page.locator('[data-action="cache"]');
      assert.match(await row.innerText(), /Local: 0/);

      const mark = app.rpcs.length;
      await row.getByRole("button", { name: "Clear cache" }).click();
      await app.waitForRpc("cacheClear", mark);
      // The server size needs the cacheStats RPC, whose empty input the
      // bundled server rejects; only the local copy is observable today.
      assert.match(await row.innerText(), /Local: 0/);
    });
  },
);

test(
  "the download row reflects the Ollama RPC",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await openSettings(app);
      const info = (await api(
        app.server,
        "POST",
        "/api/rpc/betterprompt.complete/ollama",
        { input: {} },
      )) as { output?: { available: boolean } };
      const row = app.page.locator('[data-action="download"]');
      const text = await row.innerText();
      assert.match(text, /qwen2\.5:0\.5b/);
      if (info.output?.available) {
        assert.match(text, /Ollama is running/);
        assert.equal(
          await row
            .getByRole("button", { name: /Download qwen2\.5:0\.5b/ })
            .isDisabled(),
          false,
        );
      } else {
        assert.match(text, /Ollama is not running/);
        assert.match(await row.locator("code").innerText(), /ollama pull/);
        assert.equal(
          await row
            .getByRole("button", { name: /Download qwen2\.5:0\.5b/ })
            .isDisabled(),
          true,
        );
      }
    });
  },
);
