import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  appendFeedbackEvent,
  capFeedbackEvents,
  createFeedbackEvent,
  defaultFeedbackPath,
  feedbackCases,
  feedbackCasesFromFile,
  mergeOptimizerCases,
  parseFeedbackEvents,
  readFeedbackEvents,
  serializeFeedbackEvent,
  summarizeFeedback,
  type FeedbackEvent,
  type FeedbackEventInput,
} from "../src/feedback.ts";
import type { OptimizeCase } from "../src/optimize.ts";

function event(overrides: Partial<FeedbackEventInput> = {}): FeedbackEvent {
  return createFeedbackEvent({
    at: 1000,
    action: "accept",
    mode: "paragraph",
    effort: "medium",
    index: 0,
    count: 2,
    text: "We fixed the login bug by",
    suggestion: "We fixed the login bug by retrying the request.",
    ...overrides,
  });
}

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "betterprompt-feedback-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("createFeedbackEvent derives recommendation and weight", () => {
  const accepted = event();
  assert.equal(accepted.recommended, true);
  assert.equal(accepted.weight, 1);

  const recommendedSkip = event({ action: "skip", index: 0 });
  assert.equal(recommendedSkip.recommended, true);
  assert.equal(recommendedSkip.weight, 3);

  const ordinarySkip = event({ action: "skip", index: 2 });
  assert.equal(ordinarySkip.recommended, false);
  assert.equal(ordinarySkip.weight, 1);

  const regenerated = event({ action: "regenerate", index: 1 });
  assert.equal(regenerated.weight, 1);
});

test("JSONL serialization round-trips and parsing is tolerant", () => {
  const first = event();
  const second = event({ action: "skip", index: 0, at: 2000 });
  const raw = [first, second].map(serializeFeedbackEvent).join("");
  assert.deepEqual(parseFeedbackEvents(raw), [first, second]);

  const noisy = [
    "",
    "not json",
    '{"action":"skip"}',
    '{"action":"dance","suggestion":"x"}',
    '{"action":"accept","suggestion":"kept","index":1,"count":2}',
    "{broken",
  ].join("\n");
  const parsed = parseFeedbackEvents(noisy);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].suggestion, "kept");
  assert.equal(parsed[0].recommended, false);
  assert.equal(parsed[0].weight, 1);
  assert.equal(parsed[0].mode, "word");
});

test("capFeedbackEvents keeps the newest events", () => {
  const events = Array.from({ length: 5 }, (_, index) =>
    event({ at: index, index: 1 }),
  );
  assert.deepEqual(
    capFeedbackEvents(events, 3).map((item) => item.at),
    [2, 3, 4],
  );
  assert.equal(capFeedbackEvents(events, 3).length, 3);
  assert.deepEqual(capFeedbackEvents(events, 0), []);
});

test("appendFeedbackEvent writes JSONL, rotates at the cap and never throws", (t) => {
  const dir = tempDir(t);
  const file = join(dir, "nested", "feedback.jsonl");
  for (let index = 0; index < 4; index++) {
    assert.equal(
      appendFeedbackEvent(file, event({ at: index, index: 1 }), { limit: 2 }),
      true,
    );
  }
  const events = readFeedbackEvents(file);
  assert.deepEqual(
    events.map((item) => item.at),
    [2, 3],
  );
  // One line per kept event after rotation.
  assert.equal(readFileSync(file, "utf8").trim().split("\n").length, 2);

  // A path that cannot be a directory is a silent false, not a throw.
  assert.equal(appendFeedbackEvent("/dev/null/x.jsonl", event()), false);
  assert.deepEqual(readFeedbackEvents("/dev/null/x.jsonl"), []);
  assert.deepEqual(readFeedbackEvents(join(dir, "missing.jsonl")), []);
});

test("defaultFeedbackPath follows XDG_STATE_HOME and falls back to HOME", () => {
  assert.equal(
    defaultFeedbackPath({ XDG_STATE_HOME: "/state/" }),
    "/state/betterprompt/feedback.jsonl",
  );
  assert.equal(
    defaultFeedbackPath({ HOME: "/home/omer" }),
    "/home/omer/.local/state/betterprompt/feedback.jsonl",
  );
});

test("summarizeFeedback groups by mode and effort with weighted scores", () => {
  const events = [
    event({ at: 1, action: "accept", mode: "word", effort: "low" }),
    event({ at: 2, action: "skip", mode: "word", effort: "low", index: 0 }),
    event({ at: 3, action: "skip", mode: "word", effort: "low", index: 1 }),
    event({ at: 4, action: "combine", mode: "prompt", effort: "high" }),
  ];
  const summary = summarizeFeedback(events);
  assert.equal(summary.length, 2);
  const word = summary[0];
  assert.equal(word.mode, "word");
  assert.equal(word.accepts, 1);
  assert.equal(word.skips, 2);
  assert.equal(word.recommendedSkips, 1);
  assert.equal(word.positiveWeight, 1);
  assert.equal(word.negativeWeight, 4);
  assert.equal(word.score, (1 - 4) / 5);
  const prompt = summary[1];
  assert.equal(prompt.combines, 1);
  assert.equal(prompt.score, 1);
});

test("feedbackCases turn accepts into positives and skips into weighted negatives", () => {
  const events = [
    event({ at: 1, action: "accept", suggestion: "good answer" }),
    event({ at: 2, action: "skip", index: 0, suggestion: "recommended miss" }),
    event({ at: 3, action: "skip", index: 1, suggestion: "ordinary miss" }),
    event({ at: 4, action: "regenerate", index: 1, suggestion: "retry me" }),
    event({ at: 5, action: "accept", suggestion: "   " }),
  ];
  const cases = feedbackCases(events);
  const positive = cases.filter((item) => item.expect.mustInclude);
  assert.equal(positive.length, 1);
  assert.deepEqual(positive[0].expect.mustInclude, ["good answer"]);

  const recommended = cases.filter(
    (item) => item.expect.mustNotInclude?.[0] === "recommended miss",
  );
  const ordinary = cases.filter(
    (item) => item.expect.mustNotInclude?.[0] === "ordinary miss",
  );
  const retried = cases.filter(
    (item) => item.expect.mustNotInclude?.[0] === "retry me",
  );
  assert.equal(recommended.length, 3);
  assert.equal(ordinary.length, 1);
  assert.equal(retried.length, 1);
  assert.equal(new Set(cases.map((item) => item.id)).size, cases.length);
  assert.ok(cases.every((item) => item.id.startsWith("feedback-")));
});

test("mergeOptimizerCases adds a feedback file to the static cases", (t) => {
  const dir = tempDir(t);
  const file = join(dir, "feedback.jsonl");
  writeFileSync(
    file,
    [
      event({ at: 1, action: "accept" }),
      event({ at: 2, action: "skip", index: 0 }),
    ]
      .map(serializeFeedbackEvent)
      .join(""),
  );
  const base: OptimizeCase[] = [
    { id: "static-1", mode: "word", text: "hi", expect: { minWords: 1 } },
  ];
  const merged = mergeOptimizerCases(base, feedbackCasesFromFile(file));
  assert.equal(merged.length, 5);
  assert.equal(merged[0].id, "static-1");
  assert.deepEqual(
    merged,
    mergeOptimizerCases(merged, feedbackCasesFromFile(file)),
  );
});
