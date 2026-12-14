import assert from "node:assert/strict";
import { test } from "node:test";
import {
  modelKey,
  parseModel,
  resolveModelRole,
  uniqueModels,
} from "../src/models.ts";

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

test("resolveModelRole maps roles to models, composer only when named", () => {
  const quick = { providerID: "subq", modelID: "quick" };
  const smart = { providerID: "subq", modelID: "smart" };
  const composer = { providerID: "other", modelID: "fable", variant: "max" };
  const free = { providerID: "subq", modelID: "free" };
  const options = {
    quickModel: "subq/quick",
    smartModel: "subq/smart",
    composerModel: composer,
    defaultModel: free,
  };

  assert.deepEqual(resolveModelRole("quick", options), quick);
  assert.deepEqual(resolveModelRole("smart", options), smart);
  // The composer role carries the composer's variant.
  assert.deepEqual(resolveModelRole("composer", options), composer);
  assert.deepEqual(resolveModelRole("acme/large", options), {
    providerID: "acme",
    modelID: "large",
  });
  // Opt-in only: an unset or unknown role never resolves to the composer.
  assert.deepEqual(resolveModelRole(undefined, options), free);
  assert.deepEqual(
    resolveModelRole("quick", { ...options, quickModel: undefined }),
    free,
  );
  assert.deepEqual(
    resolveModelRole("composer", { ...options, composerModel: undefined }),
    free,
  );
});
