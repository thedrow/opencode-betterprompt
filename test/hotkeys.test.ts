/**
 * The contextual legend is a pure filter over HOTKEYS: every state shows a
 * subsequence of the shared list, "?" shows all of it, and a state can never
 * invent a key that HOTKEYS does not own.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {
  HOTKEYS,
  legendHotkeys,
  legendItems,
  type LegendState,
} from "../src/hotkeys.ts";

/** Every panel state field, so a property covers the combinations. */
const anyState: fc.Arbitrary<LegendState> = fc.record({
  confirm: fc.boolean(),
  selected: fc.nat({ max: 6 }),
  suggestions: fc.nat({ max: 6 }),
  active: fc.boolean(),
  editor: fc.boolean(),
  ready: fc.boolean(),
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

test("adds clear and count once two suggestions are marked", () => {
  assert.deepEqual(labels({ suggestions: 3, selected: 2 }), [
    "accept",
    "multi-select",
    "close",
    "count",
  ]);
});

test("offers the preview editor once a suggestion is active", () => {
  assert.deepEqual(labels({ suggestions: 2, active: true }), [
    "next",
    "select",
    "page",
    "accept",
    "multi-select",
    "edit",
    "close",
    "retry",
  ]);
});

test("lists add, newline and discard in the preview editor", () => {
  assert.deepEqual(labels({ suggestions: 2, active: true, editor: true }), [
    "accept",
    "newline",
    "close",
  ]);
});

test("lists send, restore and undo while a prompt is ready", () => {
  assert.deepEqual(labels({ suggestions: 2, ready: true }), [
    "accept",
    "close",
    "undo",
  ]);
});

test("every legend label and key list is unique", () => {
  const names = HOTKEYS.map((hotkey) => hotkey.legend);
  assert.equal(new Set(names).size, names.length);
  const keys = HOTKEYS.map((hotkey) => hotkey.keys.join(" "));
  assert.equal(new Set(keys).size, keys.length);
});

test("lists the confirm keys, including the count control", () => {
  assert.deepEqual(labels({ confirm: true }), ["accept", "close", "count"]);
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
      assert.deepEqual(legendHotkeys({ ...state, showAll: true }), [
        ...HOTKEYS,
      ]);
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

test("always keeps every hotkey in the legend, relevant ones first", () => {
  const items = legendItems({ suggestions: 2 });
  assert.equal(items.length, HOTKEYS.length);
  assert.deepEqual(
    items.filter((item) => item.relevant).map((item) => item.hotkey.legend),
    ["next", "select", "page", "accept", "multi-select", "close", "retry"],
  );
  const firstMuted = items.findIndex((item) => !item.relevant);
  assert.ok(firstMuted > 0);
  // Nothing relevant follows a muted key: the list is a relevant prefix.
  assert.ok(items.slice(firstMuted).every((item) => !item.relevant));
  // The muted tail keeps the shared list's order.
  assert.deepEqual(
    items.slice(firstMuted).map((item) => item.hotkey),
    HOTKEYS.filter(
      (hotkey) =>
        !items.slice(0, firstMuted).some((item) => item.hotkey === hotkey),
    ),
  );
});

test("pins every hotkey as relevant under ?", () => {
  assert.deepEqual(
    legendItems({ showAll: true }),
    HOTKEYS.map((hotkey) => ({ hotkey, relevant: true })),
  );
});

test("property: the legend is the whole list, ordered by relevance", () => {
  fc.assert(
    fc.property(anyState, fc.boolean(), (state, showAll) => {
      const items = legendItems({ ...state, showAll });
      // Every hotkey appears exactly once, whatever the state.
      assert.equal(items.length, HOTKEYS.length);
      assert.deepEqual(
        new Set(items.map((item) => item.hotkey)),
        new Set(HOTKEYS),
      );
      // The relevant prefix is the contextual list, in its priority order.
      const relevant = items
        .filter((item) => item.relevant)
        .map((item) => item.hotkey);
      assert.deepEqual(relevant, [...legendHotkeys({ ...state, showAll })]);
      // The muted tail follows in the shared list's order: stable ordering.
      assert.deepEqual(
        items.map((item) => item.hotkey),
        [
          ...relevant,
          ...HOTKEYS.filter((hotkey) => !relevant.includes(hotkey)),
        ],
      );
      // A relevant item never follows a muted one.
      const firstMuted = items.findIndex((item) => !item.relevant);
      if (firstMuted >= 0)
        assert.ok(items.slice(firstMuted).every((item) => !item.relevant));
    }),
  );
});
