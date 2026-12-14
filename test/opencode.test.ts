import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Built at runtime so the repository's spell checker leaves the fixtures alone.
const TYPO_THE = "t" + "eh";
const TYPO_RECEIVED = "rec" + "ieved";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PLUGIN_FILES = [
  "index.ts",
  "allow.txt",
  "aspell.ts",
  "autocorrect.ts",
  "cache-store.ts",
  "cache.ts",
  "complete.ts",
  "feedback.ts",
  "harper.ts",
  "models.ts",
  "ollama.ts",
  "optimize.ts",
  "proselint.ts",
  "rejected.ts",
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

    const dir = await mkdtemp(join(tmpdir(), "betterprompt-"));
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
      "betterprompt",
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

    type RpcResult = {
      output?: Record<string, unknown>;
      type?: string;
      message?: string;
    };
    const call = async (
      method: string,
      input: Record<string, unknown>,
    ): Promise<RpcResult> => {
      const response = await fetchWithTimeout(
        `${base}/api/rpc/betterprompt.complete/${method}`,
        {
          method: "POST",
          headers: { authorization, "content-type": "application/json" },
          body: JSON.stringify({ input }),
        },
      );
      const body = await response.text();
      if (response.status === 401) {
        throw new Error(`opencode rejected the password (HTTP 401): ${body}`);
      }
      let result: RpcResult;
      try {
        result = JSON.parse(body) as RpcResult;
      } catch {
        throw new Error(
          `${method} RPC returned non-JSON (HTTP ${response.status}): ${body}`,
        );
      }
      if (!response.ok && result.type !== "rpc.unavailable") {
        throw new Error(
          `${method} RPC failed (HTTP ${response.status}): ${body}`,
        );
      }
      return result;
    };
    const correct = (text: string) => call("correct", { text });

    // The first RPC to a plugin route loads the plugin, so retry until it is available.
    let result: Awaited<ReturnType<typeof correct>> | undefined;
    for (let attempt = 0; attempt < 20; attempt++) {
      result = await correct("I received the message");
      if (result.output?.text) break;
      if (result.type !== "rpc.unavailable") break;
      await sleep(250);
    }

    assert.equal(result?.output?.text, "I received the message");

    // The typo map corrects without a model or a dictionary.
    assert.equal(
      (await correct(`I ${TYPO_RECEIVED} ${TYPO_THE} message`)).output?.text,
      "I received the message",
    );
    // A word rejected in the desktop window is durable: the server reads the
    // same file, so the rejected word survives while another typo is fixed.
    const rejectedDir = join(dir, "state", "betterprompt");
    await mkdir(rejectedDir, { recursive: true });
    await writeFile(join(rejectedDir, "rejected.txt"), `${TYPO_THE}\n`);
    assert.equal(
      (await correct(`I ${TYPO_THE} spelling`)).output?.text,
      `I ${TYPO_THE} spelling`,
    );
    // A non-ASCII character elsewhere on the line does not disable the
    // dictionary, and a non-ASCII word is never partially rewritten.
    assert.equal(
      (await correct("café spelling")).output?.text,
      "café spelling",
    );
    assert.equal((await correct("👋 spelling")).output?.text, "👋 spelling");
    // Code blocks, inline code and URLs are never rewritten.
    const fenced = `\`\`\`\n${TYPO_THE}\n\`\`\``;
    assert.equal((await correct(fenced)).output?.text, fenced);
    const inline = `run \`${TYPO_THE}\` now`;
    assert.equal((await correct(inline)).output?.text, inline);
    const url = `see https://example.com/${TYPO_THE}`;
    assert.equal((await correct(url)).output?.text, url);
    // An empty prompt never reaches a model.
    assert.deepEqual(
      (await call("complete", { mode: "word", text: "   " })).output,
      {
        suggestions: [],
      },
    );
    // The instant dictionary hint: no word means no hint, a complete word is
    // left alone, and a partial word gets whole-prompt extensions. "rec" is
    // itself a dictionary word, so a longer prefix reaches aspell's answers.
    assert.deepEqual((await call("hint", { text: "" })).output, {
      suggestions: [],
    });
    assert.deepEqual((await call("hint", { text: "I received" })).output, {
      suggestions: [],
    });
    const hinted = (await call("hint", { text: "I recei" })).output
      ?.suggestions as string[] | undefined;
    assert.ok(Array.isArray(hinted) && hinted.length > 0);
    assert.ok(hinted.every((suggestion) => suggestion.startsWith("I recei")));
    assert.ok(
      hinted.some((suggestion) => suggestion.length > "I recei".length),
    );
    // Pulling without a model is rejected before any download starts.
    assert.deepEqual((await call("pull", { model: "  " })).output, {
      started: false,
      error: "model is required",
    });
    assert.equal((await call("pullStatus", {})).output?.state, "idle");

    // The suggestion cache is exposed over RPC: a stored batch shows in the
    // stats, a clear drops it, and a ttl hides an old row without a clear.
    const cachePrompt = "We fixed the login bug";
    const cacheSettings = '["word",2]';
    const cacheHit = async (ttl?: number): Promise<boolean | undefined> =>
      (
        await call("cacheGet", {
          prompt: cachePrompt,
          settings: cacheSettings,
          ...(ttl === undefined ? {} : { ttl }),
        })
      ).output?.hit as boolean | undefined;
    const stored = await call("cachePut", {
      prompt: cachePrompt,
      settings: cacheSettings,
      suggestions: ["We fixed the login bug by retrying the request."],
    });
    if (stored.output?.stored === true) {
      assert.deepEqual((await call("cacheStats", {})).output, { size: 1 });
      assert.equal(await cacheHit(), true);
      // The row was just used, so a tiny ttl misses after a short wait while
      // a generous one still hits.
      await sleep(30);
      assert.equal(await cacheHit(5), false);
      assert.equal(await cacheHit(60_000), true);
      assert.deepEqual((await call("cacheClear", {})).output, {
        cleared: true,
      });
    }
    // Without node:sqlite the store declines to open and nothing is cached.
    assert.deepEqual((await call("cacheStats", {})).output, { size: 0 });

    // In-app personalization: no feedback means a notice, not a model call.
    const emptyPreview = await call("personalize", { action: "preview" });
    assert.equal(emptyPreview.output?.cases, 0);
    const emptyNotice = emptyPreview.output?.notice;
    assert.equal(typeof emptyNotice, "string");
    assert.ok(emptyNotice !== undefined && emptyNotice.length > 0);
    // Applying without a preview is refused.
    assert.equal(
      (await call("personalize", { action: "apply" })).output?.applied,
      false,
    );
    // Reset removes the personalized guide file and clears it.
    const skillDir = join(dir, "state", "betterprompt");
    await mkdir(skillDir, { recursive: true });
    const skillFile = join(skillDir, "skill.md");
    await writeFile(skillFile, "- Prefer short sentences.\n");
    const reset = await call("personalize", { action: "reset" });
    assert.equal(reset.output?.reset, true);
    assert.equal(existsSync(skillFile), false);
  },
);
