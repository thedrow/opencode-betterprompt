import type { CompletionModel } from "./rpc-def";

/** Parse a `provider/model` option value. */
export function parseModel(
  value: string | undefined,
): CompletionModel | undefined {
  if (!value) return undefined;
  const slash = value.indexOf("/");
  if (slash <= 0 || slash === value.length - 1) return undefined;
  return { providerID: value.slice(0, slash), modelID: value.slice(slash + 1) };
}

export function modelKey(model: CompletionModel): string {
  return `${model.providerID}/${model.modelID}${model.variant ? `#${model.variant}` : ""}`;
}

/**
 * Keep the first occurrence of each model. The completion request tries the
 * result in order, so this is also the fallback order.
 */
export function uniqueModels(
  models: readonly (CompletionModel | undefined)[],
): CompletionModel[] {
  const seen = new Set<string>();
  const result: CompletionModel[] = [];
  for (const model of models) {
    if (!model?.providerID || !model.modelID) continue;
    const key = modelKey(model);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(model);
  }
  return result;
}
