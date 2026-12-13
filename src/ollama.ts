/**
 * Minimal Ollama client.
 *
 * Ollama runs the local models and OpenCode discovers them on its own; the
 * only thing the plugin adds is downloading a model from the settings page.
 * Talking to the daemon over its HTTP API keeps this dependency-free.
 */

export type PullProgress = {
  status?: string;
  completed?: number;
  total?: number;
};

export type PullState = PullProgress & {
  state: "idle" | "pulling" | "done" | "error";
  error?: string;
};

/** Parse one NDJSON line of the `/api/pull` progress stream. */
export function parsePullLine(
  line: string,
): (PullProgress & { error?: string }) | undefined {
  const trimmed = line.trim();
  if (!trimmed) return undefined;
  let parsed: {
    status?: unknown;
    completed?: unknown;
    total?: unknown;
    error?: unknown;
  };
  try {
    parsed = JSON.parse(trimmed) as typeof parsed;
  } catch {
    return undefined;
  }
  return {
    status: typeof parsed.status === "string" ? parsed.status : undefined,
    completed:
      typeof parsed.completed === "number" ? parsed.completed : undefined,
    total: typeof parsed.total === "number" ? parsed.total : undefined,
    error: typeof parsed.error === "string" ? parsed.error : undefined,
  };
}

/** Model names the daemon reports, or undefined when Ollama is not reachable. */
export async function ollamaModels(
  baseUrl: string,
): Promise<string[] | undefined> {
  try {
    const response = await fetch(`${baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return undefined;
    const body = (await response.json()) as {
      models?: Array<{ name?: unknown }>;
    };
    return (body.models ?? [])
      .map((model) => model.name)
      .filter((name): name is string => typeof name === "string");
  } catch {
    return undefined;
  }
}

/** Download a model, reporting progress as Ollama streams it. */
export async function pullOllamaModel(
  baseUrl: string,
  model: string,
  onProgress: (progress: PullProgress) => void,
): Promise<void> {
  const response = await fetch(`${baseUrl}/api/pull`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, stream: true }),
  });
  if (!response.ok || !response.body)
    throw new Error(`Ollama answered HTTP ${response.status}`);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      const trimmed = line.trim();
      if (trimmed) {
        const progress = parsePullLine(trimmed);
        if (progress?.error) throw new Error(progress.error);
        if (progress) onProgress(progress);
      }
      newline = buffer.indexOf("\n");
    }
  }
}
