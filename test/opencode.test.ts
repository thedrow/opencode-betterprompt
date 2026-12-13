import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PLUGIN_FILES = [
  "index.ts",
  "allow.txt",
  "aspell.ts",
  "autocorrect.ts",
  "complete.ts",
  "models.ts",
  "ollama.ts",
  "proselint.ts",
  "rpc-def.ts",
  "technical-words.ts",
  "vale.ts",
];

function hasBinary(name: string): boolean {
  return spawnSync("which", [name], { stdio: "ignore" }).status === 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function stop(child: ChildProcess, graceMs = 2_000): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  // Attach the listener before checking again so an exit between the check and
  // the listener cannot be missed.
  const exited = once(child, "exit").catch(() => {});
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGTERM");
  const timedOut = await Promise.race([
    exited.then(() => false),
    sleep(graceMs).then(() => true),
  ]);
  if (timedOut) {
    child.kill("SIGKILL");
    await Promise.race([once(child, "exit").catch(() => {}), sleep(graceMs)]);
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(5_000) });
}

test(
  "the plugin corrects text through a real headless OpenCode server",
  { timeout: 90_000 },
  async (t) => {
    if (!hasBinary("opencode")) return t.skip("opencode is not installed");
    if (!hasBinary("aspell")) return t.skip("aspell is not installed");

    const dir = await mkdtemp(join(tmpdir(), "writeassist-"));
    let child: ChildProcess | undefined;
    t.after(async () => {
      if (child) await stop(child);
      await rm(dir, { recursive: true, force: true });
    });

    const pluginDir = join(
      dir,
      ".config",
      "opencode",
      "plugins",
      "writeassist",
    );
    await mkdir(pluginDir, { recursive: true });
    for (const file of PLUGIN_FILES) {
      await cp(join(ROOT, "src", file), join(pluginDir, file));
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: dir,
      XDG_DATA_HOME: join(dir, "data"),
      XDG_CACHE_HOME: join(dir, "cache"),
      XDG_STATE_HOME: join(dir, "state"),
    };
    delete env.XDG_CONFIG_HOME;

    // Port 0 lets the server pick a free port, and the actual port is read from
    // its output, so there is no race between probing a port and binding it.
    const proc = spawn(
      "opencode",
      ["serve", "--hostname", "127.0.0.1", "--port", "0"],
      {
        cwd: dir,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    child = proc;
    if (!proc.stdout || !proc.stderr) throw new Error("expected piped stdio");
    let output = "";
    proc.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    proc.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));

    const { password, port } = await (async () => {
      for (let attempt = 0; attempt < 100; attempt++) {
        const passwordMatch = /server password (\S+)/.exec(output);
        const portMatch =
          /server listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(output);
        if (passwordMatch && portMatch) {
          return { password: passwordMatch[1], port: Number(portMatch[1]) };
        }
        if (proc.exitCode !== null || proc.signalCode !== null) {
          throw new Error(`opencode exited early:\n${output}`);
        }
        await sleep(100);
      }
      throw new Error(`opencode did not start:\n${output}`);
    })();

    const authorization = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
    const base = `http://127.0.0.1:${port}`;

    for (let attempt = 0; attempt < 100; attempt++) {
      let response: Response | undefined;
      try {
        response = await fetchWithTimeout(`${base}/api/info`, {
          headers: { authorization },
        });
      } catch {
        // The server is still starting.
      }
      if (response) {
        if (response.status === 401) {
          throw new Error(
            `opencode rejected the password (HTTP 401): ${await response.text()}`,
          );
        }
        if (response.ok) break;
      }
      if (attempt === 99)
        throw new Error(`opencode did not answer:\n${output}`);
      await sleep(200);
    }

    const correct = async (text: string) => {
      const response = await fetchWithTimeout(
        `${base}/api/rpc/writeassist.complete/correct`,
        {
          method: "POST",
          headers: { authorization, "content-type": "application/json" },
          body: JSON.stringify({ input: { text } }),
        },
      );
      const body = await response.text();
      if (response.status === 401) {
        throw new Error(`opencode rejected the password (HTTP 401): ${body}`);
      }
      let result: {
        output?: { text?: string };
        type?: string;
        message?: string;
      };
      try {
        result = JSON.parse(body) as typeof result;
      } catch {
        throw new Error(
          `correct RPC returned non-JSON (HTTP ${response.status}): ${body}`,
        );
      }
      if (!response.ok && result.type !== "rpc.unavailable") {
        throw new Error(
          `correct RPC failed (HTTP ${response.status}): ${body}`,
        );
      }
      return result;
    };

    // The first RPC to a plugin route loads the plugin, so retry until it is available.
    let result: Awaited<ReturnType<typeof correct>> | undefined;
    for (let attempt = 0; attempt < 20; attempt++) {
      result = await correct("I received the message");
      if (result.output?.text) break;
      if (result.type !== "rpc.unavailable") break;
      await sleep(250);
    }

    assert.equal(result?.output?.text, "I received the message");
  },
);
