import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  launchHarness,
  unavailableReason,
  withHarness,
  type Harness,
} from "./session.ts";

// The composer behaviors that only exist in the real desktop app: the host
// keymap, the composer pill dropdown, autocorrect over a contenteditable and
// the request the plugin actually sends. No mocks: the app, plugin, aspell
// and sqlite cache are real.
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
      document
        .querySelector('[contenteditable="true"][aria-label="Prompt"]')
        ?.textContent?.startsWith(expected),
    want,
    { timeout: 15_000 },
  );
}

test(
  "Alt+A turns autocorrect off and on, and Backspace restores the typed word",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();

      await app.retype("the ");
      await waitForComposer(app, "the ");
      assert.equal(await composerText(app), "the ");

      await app.page.keyboard.press("Alt+a");
      assert.match(
        (await app.pill.getAttribute("aria-label")) ?? "",
        /Autocorrect off/,
      );
      await app.retype("the ");
      await app.page.waitForTimeout(700);
      assert.equal(await composerText(app), "the ");

      await app.page.keyboard.press("Alt+a");
      await app.retype("the ");
      await waitForComposer(app, "the ");
      // Backspace right after a correction puts back exactly what was typed.
      await app.page.keyboard.press("Backspace");
      await waitForComposer(app, "the");
      assert.equal(await composerText(app), "the");
      // The undone word is suppressed for the session: a new space does not
      // correct it again.
      await app.page.keyboard.press("Space");
      await app.page.waitForTimeout(700);
      assert.equal(await composerText(app), "the ");
    });
  },
);

test(
  "the effort pill dropdown offers every level and applies the chosen one",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      assert.match(
        (await app.pill.getAttribute("aria-label")) ?? "",
        /BetterPrompt low/,
      );

      await app.pill.click();
      const rows = app.page.locator('[data-slot="session-plugin-pill-row"]');
      await rows.first().waitFor({ timeout: 10_000 });
      assert.equal(await rows.count(), 3);
      const labels = await rows.allInnerTexts();
      assert.match(labels[0], /low[\s\S]*active/);
      assert.match(labels[2], /high[\s\S]*paid/);

      await app.page.getByRole("menuitem").filter({ hasText: "high" }).click();
      assert.match(
        (await app.pill.getAttribute("aria-label")) ?? "",
        /BetterPrompt high/,
      );
      assert.match((await app.pill.getAttribute("aria-label")) ?? "", /paid/);

      await app.pill.click();
      assert.match(
        await app.page
          .locator('[data-slot="session-plugin-pill-row"]')
          .nth(2)
          .innerText(),
        /high[\s\S]*active/,
      );
      await app.page.getByRole("menuitem").filter({ hasText: "low" }).click();
      assert.match(
        (await app.pill.getAttribute("aria-label")) ?? "",
        /BetterPrompt low/,
      );
    });
  },
);

test(
  "Alt+T toggles terse mode and the next request carries it",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.page.keyboard.press("Alt+t");
      assert.match(
        (await app.pill.getAttribute("aria-label")) ?? "",
        /terse output/,
      );

      await app.retype("terse check");
      const onMark = app.rpcs.length;
      await app.page.keyboard.press("Control+Space");
      const terse = await app.waitForRpc("complete", onMark);
      assert.equal(terse.input.terse, true);
      await app.page.keyboard.press("Escape");

      await app.page.keyboard.press("Alt+t");
      await app.retype("terse check");
      const offMark = app.rpcs.length;
      await app.page.keyboard.press("Control+Space");
      const plain = await app.waitForRpc("complete", offMark);
      assert.equal(plain.input.terse, false);
    });
  },
);

test(
  "Alt+C enables continuous refresh and turning it off stops it",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      // Insert the whole text at once: typing it key by key leaves a pending
      // automatic-word timer from before the final space, which would fire
      // even with continuous mode off.
      const insert = async (text: string) => {
        await app.composer.click();
        await app.page.keyboard.press("Control+a");
        await app.page.keyboard.press("Backspace");
        await app.page.keyboard.insertText(text);
      };

      await app.openChat();
      await app.page.keyboard.press("Alt+c");
      await app.page
        .locator(".betterprompt-notice")
        .filter({ hasText: "Continuous mode on" })
        .waitFor({ timeout: 10_000 });

      const onMark = app.rpcs.length;
      // A trailing space ends a word, so the automatic word suggestion stays
      // quiet: only continuous mode refreshes on this edit.
      await insert("continuous check ");
      const refreshed = await app.waitForRpc("complete", onMark);
      assert.equal(refreshed.input.text, "continuous check ");
      await app.page.keyboard.press("Escape");

      await app.page.keyboard.press("Alt+c");
      await app.page
        .locator(".betterprompt-notice")
        .filter({ hasText: "Continuous mode off" })
        .waitFor({ timeout: 10_000 });
      // Let the debounce that was already scheduled when the mode turned off
      // fire before taking the mark.
      await app.page.waitForTimeout(2_000);

      const offMark = app.rpcs.length;
      await insert("continuous check again ");
      await app.page.waitForTimeout(3_000);
      const late = app
        .rpcsSince(offMark)
        .filter((rpc) => rpc.method === "complete");
      assert.equal(late.length, 0, JSON.stringify(late));
    });
  },
);

test(
  "asks before a paid prompt completion and sends the chosen count",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.setEffort("medium");
      await app.retype("Rewrite this whole prompt");
      await app.page.keyboard.press("Control+Alt+Space");
      await app.panel.waitFor({ timeout: 30_000 });

      const confirm = app.page.locator(".betterprompt-confirm");
      assert.match(
        await confirm.innerText(),
        /Use paid models for this prompt\?/,
      );
      assert.match(await confirm.innerText(), /3 suggestions/);
      // The confirmation has its own count stepper, named apart from the
      // per-request one in the control strip, which is on screen too.
      const more = app.page.locator(
        'button[aria-label="More suggestions for this prompt"]',
      );
      assert.equal(await more.count(), 1);
      assert.equal(
        await app.page
          .locator('button[aria-label="More suggestions per request"]')
          .count(),
        1,
      );
      await more.click();
      await more.click();
      assert.match(await confirm.innerText(), /5 suggestions/);
      // The control strip's count is a different setting and did not move.
      assert.equal(
        await app.page.locator(".betterprompt-stepper output").innerText(),
        "3",
      );

      const enterMark = app.rpcs.length;
      await app.page.keyboard.press("Enter");
      const completed = await app.waitForRpc("complete", enterMark);
      assert.equal(completed.input.count, 5);
      const lookup = app
        .rpcsSince(enterMark)
        .find((rpc) => rpc.method === "cacheGet");
      assert.ok(lookup, "the confirmed request consults the cache");
      const settings = JSON.parse(lookup.input.settings as string) as unknown[];
      assert.equal(settings[1], 5, "the count is part of the request key");
      assert.equal(settings[7], true, "Enter confirms the paid order");
      await app.page.keyboard.press("Escape");
    });
  },
);

test(
  "Escape keeps the current chain but passes the chosen count",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.setEffort("medium");
      await app.retype("Rewrite this whole prompt");
      await app.page.keyboard.press("Control+Alt+Space");
      await app.panel.waitFor({ timeout: 30_000 });
      await app.page
        .locator('button[aria-label="More suggestions for this prompt"]')
        .click();
      assert.match(
        await app.page.locator(".betterprompt-confirm").innerText(),
        /4 suggestions/,
      );

      const mark = app.rpcs.length;
      await app.page.keyboard.press("Escape");
      const completed = await app.waitForRpc("complete", mark);
      assert.equal(completed.input.count, 4);
      const lookup = app
        .rpcsSince(mark)
        .find((rpc) => rpc.method === "cacheGet");
      assert.ok(lookup);
      const settings = JSON.parse(lookup.input.settings as string) as unknown[];
      assert.equal(settings[7], false, "Escape keeps the current order");
    });
  },
);

test(
  "a paid effort level asks to complete the whole prompt and sends its count",
  { timeout: 180_000 },
  async (t) => {
    await withHarness(t, skip, harness, async (app) => {
      await app.openChat();
      await app.setEffort("high");
      await app.retype("Rewrite this whole prompt");
      await app.page.keyboard.press("Control+Alt+Space");
      await app.panel.waitFor({ timeout: 30_000 });
      assert.match(
        await app.page.locator(".betterprompt-confirm").innerText(),
        /Complete the entire prompt\?/,
      );

      const mark = app.rpcs.length;
      await app.page.keyboard.press("Enter");
      const completed = await app.waitForRpc("complete", mark);
      assert.equal(completed.input.count, 5);
    });
  },
);

// The OpenCode host keymap handles Ctrl+Z before the plugin's window listener,
// so the plugin never sees the chord in the real app. The component test
// covers the undo logic; Backspace is covered above because the host leaves it
// to the composer.
test(
  "undoes a correction with Ctrl+Z",
  {
    skip: "the host keymap consumes Ctrl+Z before the plugin's window listener; test/ui/features.test.tsx covers the undo logic",
  },
  () => {},
);

// The renderer has no node:fs, so the feedback log cannot be written or read
// from the desktop app. The component test covers the recording logic, and
// the headless server test covers reading the durable file.
test(
  "records an accepted suggestion in the feedback log",
  {
    skip: "the desktop renderer has no node:fs, so the feedback log is not observable; test/ui/features.test.tsx covers the recording logic",
  },
  () => {},
);

test(
  "persists an undone word to the rejected file",
  {
    skip: "the desktop renderer has no node:fs, so rejected.txt is not observable; test/opencode.test.ts covers the durable file through the server",
  },
  () => {},
);
