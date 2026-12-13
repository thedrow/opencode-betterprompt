import assert from "node:assert/strict";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { test } from "node:test";
import { ollamaModels, parsePullLine, pullOllamaModel } from "../src/ollama.ts";

test("parses pull progress lines", () => {
  const progress = parsePullLine(
    '{"status":"downloading","completed":50,"total":100}',
  );
  assert.equal(progress?.status, "downloading");
  assert.equal(progress?.completed, 50);
  assert.equal(progress?.total, 100);
  assert.equal(progress?.error, undefined);
  assert.equal(parsePullLine("not json"), undefined);
  assert.equal(parsePullLine("   "), undefined);
  assert.equal(
    parsePullLine('{"error":"model not found"}')?.error,
    "model not found",
  );
});

async function withServer(
  handler: (request: IncomingMessage, response: ServerResponse) => void,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("expected a TCP address");
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("lists models, and treats an unreachable daemon as unavailable", async () => {
  await withServer(
    (request, response) => {
      if (request.url !== "/api/tags") {
        response.statusCode = 404;
        response.end();
        return;
      }
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({ models: [{ name: "qwen2.5:0.5b" }, { name: 42 }] }),
      );
    },
    async (baseUrl) => {
      assert.deepEqual(await ollamaModels(baseUrl), ["qwen2.5:0.5b"]);
    },
  );
  assert.equal(await ollamaModels("http://127.0.0.1:1"), undefined);
});

test("downloads a model and streams progress", async () => {
  let requestBody = "";
  await withServer(
    (request, response) => {
      request.on("data", (chunk) => (requestBody += chunk));
      request.on("end", () => {
        response.write(`${JSON.stringify({ status: "pulling manifest" })}\n`);
        response.write(
          `${JSON.stringify({ status: "downloading", completed: 50, total: 100 })}\n`,
        );
        response.end(`${JSON.stringify({ status: "success" })}\n`);
      });
    },
    async (baseUrl) => {
      const progress: Array<{ status?: string; completed?: number }> = [];
      await pullOllamaModel(baseUrl, "qwen2.5:0.5b", (update) =>
        progress.push(update),
      );
      assert.equal(JSON.parse(requestBody).model, "qwen2.5:0.5b");
      assert.equal(progress.length, 3);
      assert.equal(progress[1].completed, 50);
      assert.equal(progress.at(-1)?.status, "success");
    },
  );
});

test("surfaces daemon errors", async () => {
  await withServer(
    (_request, response) => {
      response.end(`${JSON.stringify({ error: "model not found" })}\n`);
    },
    async (baseUrl) => {
      await assert.rejects(
        () => pullOllamaModel(baseUrl, "nope", () => {}),
        /model not found/,
      );
    },
  );
});
