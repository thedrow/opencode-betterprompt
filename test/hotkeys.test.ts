/**
 * The contextual legend is a pure filter over HOTKEYS: every state shows a
 * subsequence of the shared list, "?" shows all of it, and a state can never
 * invent a key that HOTKEYS does not own.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { HOTKEYS, legendHotkeys, type LegendState } from "../src/hotkeys.ts";

/** Every panel state field, so a property covers the combinations. */
const anyState: fc.Arbitrary<LegendState> = fc.record({
  confirm: fc.boolean(),
  confirmPaid: fc.boolean(),
  selected: fc.nat({ max: 6 }),
  suggestions: fc.nat({ max: 6 }),
  loading: fc.boolean(),
  error: fc.boolean(),
});

const labels = (state: LegendState) =>
  legendHotkeys(state).map((hotkey) => hotkey.legend);

test("lists the completion chords when the panel is idle", () => {
  assert.deepEqual(labels({}), ["word", "paragraph", "prompt"]);
});

test("lists the navigation keys while suggestions are open", () => {
  assert.deepEqual(labels({ suggestions: 2 }), [
    "next",
    "select",
    "page",
    "accept",
    "multi-select",
    "close",
    "retry",
  ]);
});

test("lists combine and mark keys for a multi-selection", () => {
  assert.deepEqual(labels({ suggestions: 2, selected: 1 }), [
    "accept",
    "multi-select",
  ]);
});

test("lists the confirm keys, with the count only for a paid question", () => {
  assert.deepEqual(labels({ confirm: true }), ["accept", "close"]);
  assert.deepEqual(labels({ confirm: true, confirmPaid: true }), [
    "accept",
    "close",
    "count",
  ]);
});

test("lists retry and close for a spinner or an error without suggestions", () => {
  assert.deepEqual(labels({ loading: true }), ["close", "retry"]);
  assert.deepEqual(labels({ error: true }), ["close", "retry"]);
});

test("shows every hotkey when showAll is set", () => {
  assert.equal(legendHotkeys({ showAll: true }), HOTKEYS);
  assert.equal(
    legendHotkeys({
      showAll: true,
      confirm: true,
      selected: 2,
      suggestions: 3,
    }),
    HOTKEYS,
  );
});

test("property: the contextual list is an ordered subset of HOTKEYS", () => {
  fc.assert(
    fc.property(anyState, (state) => {
      const indexes = legendHotkeys(state).map((hotkey) =>
        HOTKEYS.indexOf(hotkey),
      );
      if (indexes.length === 0) return false;
      return indexes.every(
        (index, at) => index >= 0 && (at === 0 || index > indexes[at - 1]),
      );
    }),
  );
});

test("property: showAll always returns every entry", () => {
  fc.assert(
    fc.property(anyState, (state) => {
      assert.deepEqual(legendHotkeys({ ...state, showAll: true }), [...HOTKEYS]);
    }),
  );
});

test("property: a confirm never includes completion chords", () => {
  fc.assert(
    fc.property(anyState, (state) => {
      const shown = legendHotkeys({ ...state, confirm: true, showAll: false });
      return shown.every((hotkey) => hotkey.group !== "complete");
    }),
  );
});
