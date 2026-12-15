import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { completedWord } from "../../src/complete.ts";
import { HOTKEYS, legendHotkeys } from "../../src/hotkeys.ts";
import {
  launchHarness,
  unavailableReason,
  withHarness,
  type Harness,
} from "./session.ts";

// The scenarios from openspec/specs and specs/001-betterprompt-typing-assist
// that the real desktop app can observe. Suggestions come from a real sqlite
// cache batch seeded through the production RPC (the isolated HOME has no
// model credentials); nothing in the app, plugin or DOM is mocked. The
// mapping, including why some scenarios are skipped, is in spec-map.md.
let harness: Harness | undefined;
let skip: string | undefined;

before(async () => {
  skip = unavailableReason();
  if (!skip) harness = await launchHarness();
});

after(async () => {
  await harness?.close();
});

const composerText = (app: Harness) => app.composer.innerText();

async function waitForComposer(app: Harness, want: string) {
  await app.page.waitForFunction(
    (expected) =>
      document.querySelector('[contenteditable="true"][aria-label="Prompt"]')
        ?.textContent === expected,
    want,
    { timeout: 15_000 },
  );
}

test(
  "word completion accepts a suggestion",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.openCached("hello", ["hello there", "hello world"]);
      const cards = app.page.locator(".betterprompt-card");
      await cards.first().waitFor({ timeout: 30_000 });
      assert.equal(await cards.count(), 2);
      // The card shows the completed word, not the whole model answer.
      assert.match(
        await cards.first().locator(".betterprompt-text").innerText(),
        new RegExp(`^${completedWord("hello", "hello there")}$`),
      );
      await app.page.keyboard.press("Enter");
      await waitForComposer(app, "hello there");
      assert.equal(await app.panel.count(), 0, "the panel closes on accept");
    });
  },
);

test(
  "prompt completion inserts a rewritten prompt",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      const rewrite = "Rewrite this prompt clearly and concisely.";
      await app.openCached("Rewrite this prompt", [rewrite], {
        mode: "prompt",
      });
      await app.page
        .locator(".betterprompt-card")
        .first()
        .waitFor({ timeout: 30_000 });
      assert.match(await app.panel.innerText(), /Prompt · medium/i);
      assert.match(
        await app.page.locator(".betterprompt-preview").innerText(),
        /clearly and concisely/,
      );
      await app.page.keyboard.press("Enter");
      await waitForComposer(app, rewrite);
      assert.equal(await app.panel.count(), 0);
    });
  },
);

test("the effort chords cycle and clamp", { timeout: 180_000 }, async (t) => {
  await withHarness(t, skip, harness, async (app) => {
    await app.openChat();
    await app.setEffort("high");
    assert.match((await app.pill.getAttribute("aria-label")) ?? "", /high/);
    await app.page.keyboard.press("Alt+.");
    await app.page
      .locator(".betterprompt-notice")
      .filter({ hasText: "maximum" })
      .waitFor({ timeout: 10_000 });
    assert.match((await app.pill.getAttribute("aria-label")) ?? "", /high/);
  });
});

test("another chat keeps its own effort", { timeout: 180_000 }, async (t) => {
  await withHarness(t, skip, harness, async (app) => {
    const first = `Effort chat A ${Date.now()}`;
    const second = `Effort chat B ${Date.now()}`;
    await app.openChat(first);
    await app.setEffort("high");
    assert.match((await app.pill.getAttribute("aria-label")) ?? "", /high/);

    await app.openChat(second);
    assert.match(
      (await app.pill.getAttribute("aria-label")) ?? "",
      /BetterPrompt low/,
      "a fresh chat starts at the default level",
    );

    // The tab bar names sessions differently than a home row, so go home
    // and reopen the first chat from the session list.
    await app.page.locator('button[aria-label="Home"]').click();
    await app.page.getByText(first).first().click();
    await app.pill.waitFor({ timeout: 30_000 });
    assert.match(
      (await app.pill.getAttribute("aria-label")) ?? "",
      /BetterPrompt high/,
      "the first chat kept its own level",
    );
  });
});

test(
  "a repeated prompt completion asks again before serving the cache",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      const prompt = "Rewrite this prompt";
      await app.openChat();
      await app.seedCache(prompt, ["Rewrite this prompt."], { mode: "prompt" });
      // The seeding leaves a confirm open when its Enter loses a race, so
      // settle the panel before testing a fresh request.
      for (let i = 0; i < 2 && (await app.panel.count()) > 0; i++) {
        await app.page.keyboard.press("Escape");
        await app.page.waitForTimeout(300);
      }
      assert.equal(await app.panel.count(), 0);

      // One confirmed request fills the in-memory cache for this prompt.
      await app.page.keyboard.press("Control+Alt+Space");
      await app.page
        .locator(".betterprompt-confirm")
        .waitFor({ timeout: 10_000 });
      await app.page.keyboard.press("Enter");
      await app.page
        .locator(".betterprompt-card")
        .first()
        .waitFor({ timeout: 30_000 });
      assert.match(
        await app.page.locator(".betterprompt-status-line").innerText(),
        /Cached/,
      );
      await app.page.keyboard.press("Escape");
      await app.page.waitForFunction(
        () => !document.querySelector(".betterprompt-panel"),
        undefined,
        { timeout: 10_000 },
      );

      const mark = app.rpcs.length;
      await app.page.keyboard.press("Control+Alt+Space");
      await app.page
        .locator(".betterprompt-confirm")
        .waitFor({ timeout: 10_000 });
      const ours = (rpcs: typeof app.rpcs) =>
        rpcs.filter(
          (rpc) =>
            rpc.method === "complete" &&
            rpc.input.mode === "prompt" &&
            rpc.input.text === prompt,
        );
      const stray = ours(app.rpcsSince(mark));
      assert.equal(
        stray.length,
        0,
        `the question comes before the prompt request: ${JSON.stringify(stray)}`,
      );

      await app.page.keyboard.press("Enter");
      await app.page
        .locator(".betterprompt-card")
        .first()
        .waitFor({ timeout: 30_000 });
      assert.match(
        await app.page.locator(".betterprompt-status-line").innerText(),
        /Cached/,
      );
      assert.equal(
        ours(app.rpcsSince(mark)).length,
        0,
        "the cached batch answered after the confirmation",
      );
      assert.match(
        (await app.pill.getAttribute("aria-label")) ?? "",
        /BetterPrompt medium/,
        "confirming never changes the effort level",
      );
    });
  },
);

test("the count is clamped and sent", { timeout: 180_000 }, async (t) => {
  await withHarness(t, skip, harness, async (app) => {
    await app.openChat();
    await app.setEffort("medium");
    await app.retype("Count this prompt");
    await app.page.keyboard.press("Control+Alt+Space");
    const confirm = app.page.locator(".betterprompt-confirm");
    await confirm.waitFor({ timeout: 10_000 });
    for (let press = 0; press < 6; press++) await app.page.keyboard.press("+");
    assert.match(await confirm.innerText(), /6 suggestions/);

    const mark = app.rpcs.length;
    await app.page.keyboard.press("Enter");
    const request = await app.waitForRpc("complete", mark);
    assert.equal(request.input.count, 6);
    await app.page.keyboard.press("Escape");
  });
});

test(
  "a long suggestion scrolls inside the fixed panel",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      const long = Array.from(
        { length: 400 },
        (_, i) => `sentence ${i} keeps going`,
      ).join(" ");
      await app.openCached("long text check", [long]);
      await app.page
        .locator(".betterprompt-preview")
        .waitFor({ timeout: 30_000 });
      const geometry = await app.page
        .locator(".betterprompt-panel")
        .evaluate((panel) => ({
          height: panel.getBoundingClientRect().height,
          viewport: window.innerHeight,
          preview: (() => {
            const preview = panel.querySelector(".betterprompt-preview");
            return preview
              ? {
                  scroll: preview.scrollHeight,
                  client: preview.clientHeight,
                }
              : undefined;
          })(),
        }));
      assert.ok(geometry.preview, "the preview is rendered");
      assert.ok(
        geometry.preview.scroll > geometry.preview.client,
        "the long suggestion overflows the preview",
      );
      // A fixed 50vh panel plus padding and border, not a panel grown by text.
      assert.ok(
        geometry.height >= geometry.viewport * 0.48 &&
          geometry.height <= geometry.viewport * 0.58,
        `panel stays fixed (${geometry.height} of ${geometry.viewport})`,
      );
    });
  },
);

test("a click outside dismisses the panel", { timeout: 180_000 }, async (t) => {
  await withHarness(t, skip, harness, async (app) => {
    await app.openChat();
    await app.openCached("dismiss me", ["one", "two"]);
    await app.page.locator(".betterprompt-card").first().waitFor();
    await app.composer.click();
    await app.page.waitForFunction(
      () => !document.querySelector(".betterprompt-panel"),
      undefined,
      { timeout: 10_000 },
    );
  });
});

test(
  "autocorrect leaves code, links, emails and identifiers alone",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      const untouched = [
        "https://x.dev/teh ",
        "foo@teh.com ",
        "foo_the ",
        "~/teh/index.ts ",
      ];
      for (const text of untouched) {
        await app.retype(text);
        await app.page.waitForTimeout(700);
        assert.equal(await composerText(app), text);
      }
      // Inline code stays while the prose after it is corrected.
      await app.retype("use `the` and the ");
      await waitForComposer(app, "use `the` and the ");
    });
  },
);

test(
  "the legend is contextual and the question mark shows the full list",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.openCached("legend check", ["one", "two", "three"]);
      // The keys are drawn as keycaps and the labels are capitalized by the
      // stylesheet, so read the text the legend holds, not the rendered one.
      const hint = () =>
        app.page
          .locator(".betterprompt-hint")
          .evaluate((legend) => legend.textContent ?? "");
      const openLegend = await hint();
      for (const hotkey of legendHotkeys({ suggestions: 3 })) {
        assert.ok(
          openLegend.includes(hotkey.legend),
          `open legend shows ${hotkey.legend}`,
        );
      }
      assert.ok(
        !/effort/.test(openLegend),
        "the contextual view hides the toggles",
      );

      const question = app.page.locator(
        'button[aria-label="Show all hotkeys"]',
      );
      await question.click();
      const full = await hint();
      for (const hotkey of HOTKEYS) {
        assert.ok(
          full.includes(hotkey.keys[0]),
          `full list shows ${hotkey.keys[0]}`,
        );
      }
      assert.equal(
        await app.page
          .locator('button[aria-label="Hide all hotkeys"]')
          .getAttribute("aria-pressed"),
        "true",
      );
      await app.page.locator('button[aria-label="Hide all hotkeys"]').click();
      assert.ok(
        !/effort/.test(await hint()),
        "toggling back restores the subset",
      );

      // A pending confirmation shows only its own keys.
      await app.page.keyboard.press("Escape");
      await app.page.keyboard.press("Control+Alt+Space");
      await app.page.locator(".betterprompt-confirm").waitFor();
      const confirmLegend = await hint();
      for (const hotkey of legendHotkeys({ confirm: true })) {
        assert.ok(confirmLegend.includes(hotkey.legend));
      }
      assert.ok(!/page/.test(confirmLegend));
      await app.page.keyboard.press("Escape");
    });
  },
);
