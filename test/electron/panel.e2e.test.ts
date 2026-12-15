import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  launchHarness,
  unavailableReason,
  withHarness,
  type Harness,
} from "./session.ts";

// These drive the real desktop app: the panel states that a browser cannot
// verify from the component tests alone (layout, paging, multi-select, the
// real sqlite cache round trip). Suggestions come from a real cache batch
// seeded through the production RPC, because the isolated HOME has no model
// credentials; nothing in the plugin, app or DOM is mocked.
let harness: Harness | undefined;
let skip: string | undefined;

before(async () => {
  skip = unavailableReason();
  if (!skip) harness = await launchHarness();
});

after(async () => {
  await harness?.close();
});

test(
  "shows the loading state before a batch arrives",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.retype("loading check");
      // Record every panel state from inside the page: the loading panel is
      // replaced as soon as the RPC answers, which is too fast to poll for.
      await app.page.evaluate(() => {
        const seen: string[] = [];
        (window as unknown as { __panelSeen: string[] }).__panelSeen = seen;
        const record = () => {
          const panel = document.querySelector(".betterprompt-panel");
          if (panel) seen.push((panel as HTMLElement).innerText);
        };
        new MutationObserver(record).observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true,
        });
        record();
      });
      const mark = app.rpcs.length;
      await app.page.keyboard.press("Control+Space");
      await app.waitForRpc("complete", mark);
      const seen = await app.page.evaluate(
        () => (window as unknown as { __panelSeen: string[] }).__panelSeen,
      );
      assert.ok(
        seen.some((text) => /\d\.\ds \/ ~\d/.test(text)),
        `the panel showed elapsed time and an ETA: ${JSON.stringify(seen.slice(0, 3))}`,
      );
      assert.ok(seen.some((text) => /retry/.test(text)));
      await app.page.keyboard.press("Escape");
    });
  },
);

test(
  "keeps the panel open with a No results row for an empty batch",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.openCached("empty batch", []);
      assert.match(await app.panel.innerText(), /No suggestions found/);
      assert.match(await app.panel.innerText(), /No suggestion to accept/);
      assert.equal(await app.page.locator(".betterprompt-card").count(), 0);
    });
  },
);

test(
  "lists cached suggestions as full-width rows and marks the recommended one",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.openCached("We fixed the login bug", [
        "We fixed the login bug by retrying the request.",
        "We fixed the login bug with a retry.",
        "We fixed the login bug after adding a retry.",
      ]);

      const cards = app.page.locator(".betterprompt-card");
      assert.equal(await cards.count(), 3);
      // The header says the batch came from the cache, not a model call.
      assert.match(
        await app.page.locator(".betterprompt-status-line").innerText(),
        /Cached · \d/,
      );
      assert.equal(
        await app.page.locator(".betterprompt-badge-instant").count(),
        1,
      );
      assert.match(
        await app.page.locator(".betterprompt-suggestions-head").innerText(),
        /Suggestions · 3/i,
      );

      const geometry = await app.page
        .locator(".betterprompt-cards")
        .evaluate((list) => {
          const box = list.getBoundingClientRect();
          return {
            width: box.width,
            rows: [...list.querySelectorAll(".betterprompt-card")].map((card) =>
              card.getBoundingClientRect(),
            ),
          };
        });
      assert.ok(geometry.width > 0);
      for (const [index, row] of geometry.rows.entries()) {
        // Full-width rows, one under the other, not a horizontal strip.
        assert.ok(
          row.width >= geometry.width - 12,
          `card ${index} spans the list`,
        );
        if (index > 0) {
          assert.equal(row.x, geometry.rows[0].x);
          assert.ok(
            row.y > geometry.rows[index - 1].y,
            `card ${index} sits below the previous one`,
          );
        }
      }

      assert.equal(
        await app.page.locator(".betterprompt-card-recommended").count(),
        1,
      );
      assert.match(
        await app.page.locator(".betterprompt-reason").innerText(),
        /Recommended: balanced speed and quality/,
      );
      assert.match(
        await app.page.locator(".betterprompt-card").first().innerText(),
        /Recommended/i,
      );
    });
  },
);

test(
  "marks the first suggestion as recommended at high effort",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.openCached(
        "We fixed the login bug",
        ["first suggestion", "second suggestion"],
        { effort: "high" },
      );
      assert.equal(
        await app.page.locator(".betterprompt-card-recommended").count(),
        1,
      );
      assert.match(
        await app.page.locator(".betterprompt-reason").innerText(),
        /strongest suggestions/,
      );
      // The pill names the paid level this recommendation belongs to.
      assert.match((await app.pill.getAttribute("aria-label")) ?? "", /high/);
      assert.match((await app.pill.getAttribute("aria-label")) ?? "", /paid/);
    });
  },
);

test(
  "pages through a long batch with the arrow keys and clamps at both ends",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      const suggestions = Array.from({ length: 12 }, (_, i) => `option ${i}`);
      await app.openCached("page through me", suggestions);

      // The list shows one page of rows at a time; the page size is however
      // many 40px rows fit in it.
      const pageSize = await app.page.locator(".betterprompt-card").count();
      assert.ok(pageSize >= 1 && pageSize < 12, `page size ${pageSize}`);
      const pages = Math.ceil(12 / pageSize);
      const indicator = () =>
        app.page.locator(".betterprompt-page-indicator").innerText();
      assert.equal(await indicator(), `Page 1 / ${pages}`);
      assert.equal(
        await app.page
          .locator('button[aria-label="Previous page"]')
          .isDisabled(),
        true,
      );

      await app.page.keyboard.press("ArrowRight");
      assert.equal(await indicator(), `Page 2 / ${pages}`);
      for (let i = 0; i < 20; i++) await app.page.keyboard.press("ArrowRight");
      assert.equal(await indicator(), `Page ${pages} / ${pages}`);
      assert.equal(
        await app.page.locator('button[aria-label="Next page"]').isDisabled(),
        true,
      );
      await app.page.keyboard.press("ArrowLeft");
      assert.equal(await indicator(), `Page ${pages - 1} / ${pages}`);
      await app.page.locator('button[aria-label="Previous page"]').click();
      assert.equal(
        await indicator(),
        `Page ${Math.max(1, pages - 2)} / ${pages}`,
      );
    });
  },
);

test(
  "marks suggestions for multi-select and accepts the combined text",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.openCached("page me", ["one", "two", "three", "four"]);
      const mark = app.rpcs.length;

      await app.page
        .locator(".betterprompt-card")
        .nth(0)
        .click({ modifiers: ["Control"] });
      await app.page
        .locator(".betterprompt-card")
        .nth(2)
        .click({ modifiers: ["Control"] });
      assert.equal(
        await app.page.locator(".betterprompt-card-selected").count(),
        2,
      );
      // Marking alone does not accept: the composer still holds the prompt.
      assert.equal(await app.composer.innerText(), "page me");

      // Enter combines into the plugin's prompt box; the composer waits.
      await app.page.keyboard.press("Enter");
      await app.page.waitForFunction(
        () =>
          document.querySelector<HTMLTextAreaElement>(
            ".betterprompt-prompt-input",
          )?.value === "page me one three",
        undefined,
        { timeout: 15_000 },
      );
      assert.match(await app.panel.innerText(), /combined from 2 suggestions/);
      assert.match(await app.panel.innerText(), /Combined prompt ready/);
      assert.equal(
        await app.page.locator(".betterprompt-card-selected").count(),
        0,
      );
      assert.equal(await app.composer.innerText(), "page me");

      // The explicit Send action hands it to the composer and closes.
      await app.page
        .locator('.betterprompt-bar [data-action="primary"]')
        .click();
      await app.page.waitForFunction(
        () =>
          document.querySelector(
            '[contenteditable="true"][aria-label="Prompt"]',
          )?.textContent === "page me one three",
        undefined,
        { timeout: 15_000 },
      );
      assert.equal(await app.panel.count(), 0, "the panel closes on send");
      // The combine went through the real model RPC with both marks as hint;
      // the empty answer falls back to the local distinct-delta merge.
      const combine = app
        .rpcsSince(mark)
        .find(
          (rpc) =>
            rpc.method === "complete" && rpc.input.hint === "one\n---\nthree",
        );
      assert.ok(combine, "the combine request carries the marked suggestions");
    });
  },
);

test(
  "serves a retyped prompt from the cache without another lookup",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.openCached("cache me", ["cached one", "cached two"]);
      assert.match(
        await app.page.locator(".betterprompt-status-line").innerText(),
        /Cached/,
      );
      await app.page.keyboard.press("Escape");
      assert.equal(await app.panel.count(), 0);

      const mark = app.rpcs.length;
      await app.retype("cache me");
      await app.page.keyboard.press("Control+Space");
      await app.panel.waitFor({ timeout: 30_000 });
      assert.equal(await app.page.locator(".betterprompt-card").count(), 2);
      assert.match(
        await app.page.locator(".betterprompt-status-line").innerText(),
        /Cached/,
      );
      assert.equal(
        app.rpcsSince(mark).filter((rpc) => rpc.method === "cacheGet").length,
        0,
        "the in-memory cache answers without the sqlite lookup",
      );
    });
  },
);

test(
  "renders a paragraph suggestion as ghost text and accepts it",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.openCached(
        "We fixed the login bug by",
        ["We fixed the login bug by retrying the request."],
        { mode: "paragraph" },
      );
      // A fresh batch has no active suggestion, so nothing is previewed yet.
      assert.equal(await app.page.locator(".betterprompt-ghost").count(), 0);
      assert.match(
        await app.page.locator(".betterprompt-preview-section").innerText(),
        /Select a suggestion to preview it here/,
      );
      await app.page.keyboard.press("Tab");
      assert.equal(
        await app.page.locator(".betterprompt-ghost").innerText(),
        " retrying the request.",
      );
      // Enter asks first; nothing is written until the question is answered.
      await app.page.keyboard.press("Enter");
      await app.page
        .locator(".betterprompt-accept")
        .waitFor({ timeout: 10_000 });
      assert.equal(await app.composer.innerText(), "We fixed the login bug by");
      await app.page.keyboard.press("Enter");
      await app.page.waitForFunction(
        () =>
          document.querySelector(
            '[contenteditable="true"][aria-label="Prompt"]',
          )?.textContent === "We fixed the login bug by retrying the request.",
        undefined,
        { timeout: 15_000 },
      );
      assert.equal(await app.panel.count(), 0, "the panel closes on accept");
    });
  },
);

test(
  "closes the panel with the close button",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.openCached("close me", ["one", "two"]);
      await app.page.locator('button[title="Close (Esc)"]').click();
      assert.equal(await app.panel.count(), 0);
    });
  },
);

// Low effort never consults the sqlite cache, so without model credentials
// there is no way to put a batch in front of the panel at that level. The
// happy-dom panel test covers the low-effort recommendation rule directly.
test(
  "does not mark a recommendation at low effort",
  {
    skip: "low effort skips the sqlite cache; seeding a batch needs a model call, and the isolated HOME has no model credentials",
  },
  () => {},
);
