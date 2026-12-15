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
      // A fresh batch has no active card: Tab picks the first, Enter asks,
      // and the second Enter accepts.
      assert.equal(
        await app.page.locator(".betterprompt-card-active").count(),
        0,
      );
      await app.page.keyboard.press("Tab");
      assert.equal(
        await app.page.locator(".betterprompt-card-active").count(),
        1,
      );
      await app.page.keyboard.press("Enter");
      await app.page
        .locator(".betterprompt-accept")
        .waitFor({ timeout: 10_000 });
      assert.equal(await composerText(app), "hello");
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
      // The preview follows the active card, and a fresh batch has none.
      await app.page.keyboard.press("Tab");
      assert.match(
        await app.page.locator(".betterprompt-preview").innerText(),
        /clearly and concisely/,
      );
      await app.page.keyboard.press("Enter");
      await app.page
        .locator(".betterprompt-accept")
        .waitFor({ timeout: 10_000 });
      assert.equal(await composerText(app), "Rewrite this prompt");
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
      // The row clamps the text to two lines; the whole suggestion is in the
      // preview once the card is active.
      await app.page.keyboard.press("Tab");
      await app.page
        .locator(".betterprompt-preview")
        .waitFor({ timeout: 30_000 });
      assert.equal(
        await app.page.locator(".betterprompt-preview").innerText(),
        long,
        "the preview holds the whole suggestion",
      );
      const row = await app.page
        .locator(".betterprompt-card")
        .first()
        .evaluate((card) => ({
          height: card.getBoundingClientRect().height,
          title: card.getAttribute("title"),
        }));
      assert.equal(row.height, 40, "the row keeps its fixed height");
      assert.equal(row.title, long, "the row's tooltip holds it too");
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
      // The preview scrolls to its end, so every line of it can be read.
      const scrolled = await app.page
        .locator(".betterprompt-preview")
        .evaluate((preview) => {
          preview.scrollTop = preview.scrollHeight;
          return {
            top: preview.scrollTop,
            end: preview.scrollHeight - preview.clientHeight,
            overflow: getComputedStyle(preview).overflowY,
          };
        });
      assert.equal(scrolled.overflow, "auto");
      assert.ok(scrolled.top > 0 && Math.abs(scrolled.top - scrolled.end) <= 1);

      // Clicking the preview opens the whole text in the large editor.
      await app.page.locator(".betterprompt-preview").click();
      const editor = app.page.locator(".betterprompt-editor-input");
      await editor.waitFor({ timeout: 10_000 });
      assert.equal(await editor.inputValue(), long);
      await app.page.keyboard.press("Escape");
      await editor.waitFor({ state: "detached", timeout: 10_000 });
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
      // The legend always lists every key: the ones that apply to the state
      // come first, and the rest follow, muted. Read the entries the legend
      // holds, not the rendered text, which the stylesheet capitalizes.
      const legend = () =>
        app.page.locator(".betterprompt-hint").evaluate((hint) =>
          [...hint.querySelectorAll<HTMLElement>(".betterprompt-key")].map(
            (key) => ({
              label: key.dataset.hotkey ?? "",
              relevant: key.dataset.relevant === "true",
              muted: key.classList.contains("betterprompt-key-muted"),
              keys: [...key.querySelectorAll("kbd")].map(
                (cap) => cap.textContent ?? "",
              ),
            }),
          ),
        );
      const labels = (hotkeys: readonly { legend: string }[]) =>
        hotkeys.map((hotkey) => hotkey.legend);
      const relevant = (items: Awaited<ReturnType<typeof legend>>) =>
        items.filter((item) => item.relevant).map((item) => item.label);
      const everyKey = [...labels(HOTKEYS)].sort();

      const open = await legend();
      // A card under the resting pointer becomes the active one, and an
      // active card adds the preview's edit key to the relevant ones.
      const active =
        (await app.page.locator(".betterprompt-card-active").count()) > 0;
      assert.deepEqual(
        relevant(open),
        labels(legendHotkeys({ suggestions: 3, active })),
        "the keys for open suggestions come first, in order",
      );
      assert.equal(
        open.find((item) => item.label === "edit")?.relevant,
        active,
        "the edit key applies only once a suggestion is previewed",
      );
      assert.deepEqual(
        open.slice(0, relevant(open).length).map((item) => item.label),
        relevant(open),
        "nothing muted sits among the relevant keys",
      );
      assert.deepEqual(
        open.map((item) => item.label).sort(),
        everyKey,
        "every hotkey stays in the legend",
      );
      for (const item of open)
        assert.equal(item.muted, !item.relevant, `${item.label} muted`);
      // The toggles do nothing for the list, so the contextual view mutes
      // them instead of hiding them.
      for (const toggle of ["effort", "terse", "continuous", "autocorrect"])
        assert.equal(
          open.find((item) => item.label === toggle)?.muted,
          true,
          `the contextual view mutes ${toggle}`,
        );

      const question = app.page.locator(
        'button[aria-label="Show all hotkeys"]',
      );
      await question.click();
      const full = await legend();
      assert.deepEqual(
        full.map((item) => item.label),
        labels(HOTKEYS),
        "the full list is in its own order",
      );
      for (const hotkey of HOTKEYS) {
        const item = full.find((entry) => entry.label === hotkey.legend);
        assert.deepEqual(item?.keys, [...hotkey.keys], hotkey.legend);
        assert.equal(item?.muted, false, `full list shows ${hotkey.legend}`);
      }
      assert.equal(
        await app.page
          .locator('button[aria-label="Hide all hotkeys"]')
          .getAttribute("aria-pressed"),
        "true",
      );
      await app.page.locator('button[aria-label="Hide all hotkeys"]').click();
      assert.deepEqual(
        await legend(),
        open,
        "toggling back restores the contextual order",
      );

      // A pending confirmation puts only its own keys first.
      await app.closePanel();
      await app.page.keyboard.press("Control+Alt+Space");
      await app.page.locator(".betterprompt-confirm").waitFor();
      const confirming = await legend();
      assert.deepEqual(
        relevant(confirming),
        labels(legendHotkeys({ confirm: true })),
      );
      assert.deepEqual(confirming.map((item) => item.label).sort(), everyKey);
      for (const other of ["page", "select", "next", "multi-select"])
        assert.equal(
          confirming.find((item) => item.label === other)?.muted,
          true,
          `the confirmation mutes ${other}`,
        );
      await app.page.keyboard.press("Escape");
    });
  },
);
