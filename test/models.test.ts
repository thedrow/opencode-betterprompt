import assert from "node:assert/strict";
import { test } from "node:test";
import { modelKey, parseModel, uniqueModels } from "../src/models.ts";

test("parseModel splits provider and model", () => {
  assert.deepEqual(parseModel("subq/subq-savant-1.4"), {
    providerID: "subq",
    modelID: "subq-savant-1.4",
  });
  assert.equal(parseModel(undefined), undefined);
  assert.equal(parseModel("no-slash"), undefined);
  assert.equal(parseModel("/model"), undefined);
  assert.equal(parseModel("provider/"), undefined);
});

test("uniqueModels keeps the first occurrence and drops duplicates", () => {
  const first = { providerID: "opencode", modelID: "free" };
  const second = { providerID: "subq", modelID: "savant" };
  assert.deepEqual(uniqueModels([first, second, { ...first }, undefined]), [
    first,
    second,
  ]);
});

test("uniqueModels treats variants as distinct", () => {
  const base = { providerID: "subq", modelID: "savant" };
  const high = { ...base, variant: "high" };
  assert.equal(modelKey(base), "subq/savant");
  assert.equal(modelKey(high), "subq/savant#high");
  assert.deepEqual(uniqueModels([base, high, { ...base }]), [base, high]);
});
