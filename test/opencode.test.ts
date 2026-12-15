import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Complete } from "../src/rpc-def.ts";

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
  "compaction.ts",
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
// Opaque to the server: any stable string is a valid settings key.
const SETTINGS = '["word",2,null,false,"low",null,null,null]';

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

type RpcResult = {
  output?: Record<string, unknown>;
  type?: string;
  message?: string;
};

type RawResult = { status: number; body: string; json: RpcResult };

type Harness = {
  /** The raw HTTP answer, for asserting validation and error cases. */
  raw: (method: string, input: Record<string, unknown>) => Promise<RawResult>;
  /** The parsed output of a successful call; throws on an RPC error. */
  call: (method: string, input: Record<string, unknown>) => Promise<RpcResult>;
  /** A JSON call to the server's own API, outside the plugin RPCs. */
  http: <T>(
    method: string,
    path: string,
    input?: Record<string, unknown>,
  ) => Promise<T>;
};

let harness: Harness | undefined;
let skipReason: string | undefined;
let child: ChildProcess | undefined;
let home: string | undefined;

function ready(): Harness {
  assert.ok(harness, "the headless server harness is running");
  return harness;
}

before(async () => {
  if (!hasBinary("opencode")) {
    skipReason = "opencode is not installed";
    return;
  }
  if (!hasBinary("aspell")) {
    skipReason = "aspell is not installed";
    return;
  }

  const dir = await mkdtemp(join(tmpdir(), "betterprompt-"));
  home = dir;
  const pluginDir = join(dir, ".config", "opencode", "plugins", "betterprompt");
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
      const portMatch = /server listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(
        output,
      );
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
    if (attempt === 99) throw new Error(`opencode did not answer:\n${output}`);
    await sleep(200);
  }

  const raw = async (
    method: string,
    input: Record<string, unknown>,
  ): Promise<RawResult> => {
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
    let json: RpcResult;
    try {
      json = JSON.parse(body) as RpcResult;
    } catch {
      throw new Error(
        `${method} RPC returned non-JSON (HTTP ${response.status}): ${body}`,
      );
    }
    return { status: response.status, body, json };
  };

  const call = async (
    method: string,
    input: Record<string, unknown>,
  ): Promise<RpcResult> => {
    const result = await raw(method, input);
    if (result.status !== 200 && result.json.type !== "rpc.unavailable") {
      throw new Error(
        `${method} RPC failed (HTTP ${result.status}): ${result.body}`,
      );
    }
    return result.json;
  };

  const http = async <T>(
    method: string,
    path: string,
    input?: Record<string, unknown>,
  ): Promise<T> => {
    const response = await fetchWithTimeout(`${base}${path}`, {
      method,
      headers: {
        authorization,
        ...(input === undefined ? {} : { "content-type": "application/json" }),
      },
      body: input === undefined ? undefined : JSON.stringify(input),
    });
    const body = await response.text();
    if (!response.ok) {
      throw new Error(
        `${method} ${path} failed (HTTP ${response.status}): ${body}`,
      );
    }
    return JSON.parse(body) as T;
  };

  // The first RPC to a plugin route loads the plugin, so retry until it is
  // available.
  for (let attempt = 0; attempt < 20; attempt++) {
    const result = await raw("pullStatus", {});
    if (result.status === 200) break;
    if (result.json.type !== "rpc.unavailable") {
      throw new Error(`BetterPrompt did not load: ${result.body}`);
    }
    if (attempt === 19) {
      throw new Error(`BetterPrompt did not load:\n${output}`);
    }
    await sleep(250);
  }

  harness = { raw, call, http };
});

after(async () => {
  if (child) await stop(child);
  if (home) await rm(home, { recursive: true, force: true });
});

test("the plugin corrects text through a real headless OpenCode server", async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { call } = ready();

  assert.equal(
    (await call("correct", { text: "I received the message" })).output?.text,
    "I received the message",
  );
  // The typo map corrects without a model or a dictionary.
  assert.equal(
    (await call("correct", { text: `I ${TYPO_RECEIVED} ${TYPO_THE} message` }))
      .output?.text,
    "I received the message",
  );
  // A window that turned autocorrect off says so per request: the server
  // returns the text exactly as sent, and turning it back on corrects again.
  assert.equal(
    (
      await call("correct", {
        text: `I ${TYPO_RECEIVED} ${TYPO_THE} message`,
        enabled: false,
      })
    ).output?.text,
    `I ${TYPO_RECEIVED} ${TYPO_THE} message`,
  );
  assert.equal(
    (
      await call("correct", {
        text: `I ${TYPO_RECEIVED} ${TYPO_THE} message`,
        enabled: true,
      })
    ).output?.text,
    "I received the message",
  );
  // A non-ASCII character elsewhere on the line does not disable the
  // dictionary, and a non-ASCII word is never partially rewritten.
  assert.equal(
    (await call("correct", { text: "café spelling" })).output?.text,
    "café spelling",
  );
  assert.equal(
    (await call("correct", { text: "👋 spelling" })).output?.text,
    "👋 spelling",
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
  assert.ok(hinted.some((suggestion) => suggestion.length > "I recei".length));
  // Code blocks, inline code and URLs are never rewritten.
  const fenced = `\`\`\`\n${TYPO_THE}\n\`\`\``;
  assert.equal((await call("correct", { text: fenced })).output?.text, fenced);
  const inline = `run \`${TYPO_THE}\` now`;
  assert.equal((await call("correct", { text: inline })).output?.text, inline);
  const url = `see https://example.com/${TYPO_THE}`;
  assert.equal((await call("correct", { text: url })).output?.text, url);

  // Exhaustive autocorrect edge cases, all through the real plugin, server
  // and aspell: no mocks and no in-process calls.
  const unchanged: Array<[name: string, text: string]> = [
    // Inline code spans and fenced blocks, closed and while typing.
    ["inline code span", "run `teh` now"],
    ["inline code span still open while typing", "run `teh recieve"],
    ["inline span opened by a longer backtick run", "`teh `` recieve"],
    ["fenced code block", "```\nteh\nrecieve\n```"],
    ["fenced code block still open while typing", "```\nteh recieve"],
    ["fenced block with an info string", "```ts\nteh `recieve`\n```"],
    [
      "four-backtick fence containing a three-backtick line",
      "````\nteh ``` recieve\n````",
    ],
    [
      "a fence line with trailing text does not close the block",
      "```\nteh\n``` extra\nteh",
    ],
    ["tilde fence containing backticks", "~~~\nteh ` recieve\n~~~"],
    ["indented fence", "  ```\nteh\n  ```"],
    ["fence containing an inline span", "```\nteh `recieve`\n```"],
    // Addresses, links, mentions, paths, identifiers and dotted names.
    ["email address", "write to user@example.com"],
    ["email address with plus tag", "mail user+tag@example.co.uk"],
    ["https URL", "see https://example.com/teh"],
    ["http URL", "see http://teh.example.com/path"],
    ["ftp URL", "get ftp://teh.example.com/file"],
    ["scheme-less www link", "see www.teh.com"],
    ["mailto link", "mail mailto:teh@example.com"],
    ["@mention", "ping @teh now"],
    ["absolute path", "edit /usr/teh/file"],
    ["home path", "open ~/teh/recieve"],
    ["relative path", "run ./teh"],
    ["windows path", "open C:\\Users\\teh\\file"],
    ["identifier with underscore", "rename foo_teh"],
    ["identifier with digit", "use foo2teh"],
    ["dotted name", "open index.teh"],
    ["dotted version", "bump v1.2"],
    // Possessives and inflections of valid words.
    ["possessive of a valid word", "reality's"],
    ["possessive aspell flags with its stem as a suggestion", "readily's"],
    ["possessive of a verb", "debased's"],
    ["inflected verb", "debases"],
    // Case guard.
    ["allowlisted proper noun", "Muse is here"],
    ["ordinary capitalized word", "The muse is here"],
    // "mise" is the allowlisted task runner, so the allow list wins over the
    // dictionary's "Muse" suggestion here.
    ["allowlisted task runner mise", "Mise en place"],
    // Object.prototype keys are not curated typos.
    ["prototype key constructor", "constructor"],
    ["prototype key toString", "toString"],
    ["prototype key valueOf", "valueOf"],
    ["function source text", "function Object() { [native code] }"],
    // Allowlisted technical words and short CLI tokens.
    ["two-letter CLI tokens", "use rm gc ls"],
    ["technical words", "run kubectl webpack async typescript"],
    ["tool names", "opencode subq savant"],
    ["package manager names", "Use npm and npx"],
    // Unicode the dictionary cannot judge.
    ["CJK text", "日本語のテスト"],
    // Empty and whitespace-only text.
    ["whitespace only", "   \n  "],
  ];
  for (const [name, text] of unchanged) {
    assert.equal((await call("correct", { text })).output?.text, text, name);
  }

  const changed: Array<[name: string, input: string, expected: string]> = [
    // Code is protected, prose around it is not.
    [
      "multi-line inline span",
      "start `teh\nrecieve` end teh",
      "start `teh\nrecieve` end the",
    ],
    [
      "prose on both sides of a multi-line span",
      "teh `start\nrecieve` teh",
      "the `start\nrecieve` the",
    ],
    [
      "double-backtick span with a single backtick inside",
      "``teh ` recieve`` and teh",
      "``teh ` recieve`` and the",
    ],
    [
      "double-backtick span with a triple backtick inside",
      "``teh ``` recieve`` and teh",
      "``teh ``` recieve`` and the",
    ],
    [
      "triple-backtick span in the middle of a line",
      "before ```teh recieve``` after teh",
      "before ```teh recieve``` after the",
    ],
    [
      "closed fence then prose",
      "```\nteh\nrecieve\n```\nteh",
      "```\nteh\nrecieve\n```\nthe",
    ],
    [
      "fence with an info string then prose",
      "```ts\nteh\n```\nteh",
      "```ts\nteh\n```\nthe",
    ],
    [
      "four-backtick fence closed",
      "````\nteh ``` recieve\n````\nteh",
      "````\nteh ``` recieve\n````\nthe",
    ],
    [
      "three-backtick fence closed by four",
      "```\nteh\n````\nteh",
      "```\nteh\n````\nthe",
    ],
    [
      "tilde fence then prose",
      "~~~\nteh ` recieve\n~~~\nteh",
      "~~~\nteh ` recieve\n~~~\nthe",
    ],
    [
      "prose between two fenced blocks",
      "```\nteh\n```\nrecieve\n```\nteh",
      "```\nteh\n```\nreceive\n```\nteh",
    ],
    ["closed span then prose", "`teh` then recieve", "`teh` then receive"],
    // Case handling.
    [
      "capitalized word takes a capitalized fix",
      "Speling is first",
      "Spelling is first",
    ],
    [
      "all-caps word takes an all-caps fix",
      "SPELING is first",
      "SPELLING is first",
    ],
    ["curated typo at the start of a sentence", "Teh start", "The start"],
    ["curated typo in all caps", "TEH end", "THE end"],
    ["curated typo in mixed case", "tEh middle", "the middle"],
    // Unicode.
    ["CJK around a typo", "日本語 teh テスト", "日本語 the テスト"],
    ["emoji around a typo", "🚀 teh launch", "🚀 the launch"],
    ["combining mark around a typo", "cafe\u0301 teh", "cafe\u0301 the"],
    ["curly apostrophe around a typo", "don’t teh", "don’t the"],
    // Plain typos are still corrected with their neighbors preserved.
    [
      "plain typo with neighbors",
      "I teh recieve the message",
      "I the receive the message",
    ],
    [
      "two typos",
      "Please fix teh recieved message",
      "Please fix the received message",
    ],
  ];
  for (const [name, input, expected] of changed) {
    assert.equal(
      (await call("correct", { text: input })).output?.text,
      expected,
      name,
    );
  }

  // A lowercase word is never promoted to a capitalized one.
  const mise = (await call("correct", { text: "mise en place" })).output
    ?.text as string | undefined;
  assert.equal(typeof mise, "string");
  assert.notEqual(mise, "Muse en place");
  assert.equal(mise?.split(" ")[0], mise?.split(" ")[0]?.toLowerCase());

  // The length guard: exactly the limit is corrected, one over is not.
  const atLimit = `teh ${"a ".repeat(9998)}`;
  assert.equal(atLimit.length, 20_000);
  assert.equal(
    (await call("correct", { text: atLimit })).output?.text,
    `the ${"a ".repeat(9998)}`,
  );
  const overLimit = `${atLimit}a`;
  assert.equal(overLimit.length, 20_001);
  assert.equal(
    (await call("correct", { text: overLimit })).output?.text,
    overLimit,
  );

  // A word rejected in the desktop window is durable: the server reads the
  // same file, so the rejected word survives while another typo is fixed.
  const rejectedDir = join(home ?? "", "state", "betterprompt");
  await mkdir(rejectedDir, { recursive: true });
  await writeFile(join(rejectedDir, "rejected.txt"), `${TYPO_THE}\n`);
  assert.equal(
    (await call("correct", { text: `I ${TYPO_THE} spelling` })).output?.text,
    `I ${TYPO_THE} spelling`,
  );

  // Unicode text passes through byte-for-byte.
  const unicode = "héllo wörld 🌍";
  assert.equal(
    (await call("correct", { text: unicode })).output?.text,
    unicode,
  );
  // Empty text stays empty.
  assert.equal((await call("correct", { text: "" })).output?.text, "");
});

test("outgoing prompts reach their session unchanged", async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { http } = ready();

  type SessionResponse = { data: { id: string; parentID?: string } };
  type InboxItem = { id: string; type: string; payload: { text: string } };
  type InboxResponse = { data: InboxItem[] };

  const stamp = Date.now();
  const parent = await http<SessionResponse>("POST", "/api/session", {
    title: `prompt delivery ${stamp}`,
  });
  // A child session is what a subagent runs in: its prompt is written by the
  // agent that spawned it, never by the user.
  const child = await http<SessionResponse>("POST", "/api/session", {
    title: `prompt delivery subagent ${stamp}`,
    parentID: parent.data.id,
  });
  assert.equal(child.data.parentID, parent.data.id);

  // queued, not run: no model is configured in the isolated HOME.
  const text = `Please fix ${TYPO_THE} ${TYPO_RECEIVED} message`;
  for (const sessionID of [parent.data.id, child.data.id]) {
    const sent = await http<{ data: InboxItem }>(
      "POST",
      `/api/session/${sessionID}/prompt`,
      { text, resume: false },
    );
    assert.equal(sent.data.payload.text, text);
    const inbox = await http<InboxResponse>(
      "GET",
      `/api/session/${sessionID}/inbox`,
    );
    assert.equal(inbox.data.at(-1)?.payload.text, text);
  }

  // Machine-generated text is delivered verbatim too.
  const notice = `Notification: ${TYPO_THE} build ${TYPO_RECEIVED} an error`;
  const synthetic = await http<{ data: InboxItem }>(
    "POST",
    `/api/session/${parent.data.id}/synthetic`,
    { text: notice, resume: false },
  );
  assert.equal(synthetic.data.payload.text, notice);
});

test("a complete word is never sent to a model", async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { call } = ready();

  // The isolated HOME has no model credentials, so any generation attempt
  // would fail with an RPC error. An empty batch therefore proves the
  // aspell-known word short-circuit ran before the model call.
  for (const text of [
    "hello",
    "Hello",
    "I received the message",
    "don't",
    "well-known",
  ]) {
    assert.deepEqual(
      (await call("complete", { mode: "word", text })).output,
      { suggestions: [] },
      text,
    );
  }
});

test("an incomplete word is not treated as complete", async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { raw } = ready();

  // No model is configured, so "attempted generation" is observable as an
  // internal RPC error; a short-circuit would have answered with an empty
  // batch instead. The word "messa" is not in the dictionary.
  const word = await raw("complete", {
    mode: "word",
    text: "I received the messa",
  });
  assert.equal(word.status, 500);
  assert.equal(word.json.type, "rpc.internal");

  // The same holds for the other modes: only empty text skips the model.
  const paragraph = await raw("complete", {
    mode: "paragraph",
    text: "hello",
  });
  assert.equal(paragraph.status, 500);
  assert.equal(paragraph.json.type, "rpc.internal");
});

test("empty and whitespace-only text never reaches a model", async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { call } = ready();

  for (const text of ["", "   ", "\n\t\r", "\u00a0"]) {
    assert.deepEqual(
      (await call("complete", { mode: "word", text })).output,
      { suggestions: [] },
      JSON.stringify(text),
    );
  }
});

test("the completion RPC validates mode, text and count", async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { raw } = ready();

  const invalid: [Record<string, unknown>, RegExp][] = [
    [{ mode: "word" }, /text/],
    [{ mode: "bogus", text: "x" }, /mode/],
    [{ mode: "word", text: 5 }, /text/],
    [{ mode: "word", text: "x", count: 0 }, /greater than or equal to 1/],
    [{ mode: "word", text: "x", count: 99 }, /less than or equal to 6/],
    [{ mode: "word", text: "x", count: 2.5 }, /integer/],
    [{ mode: "word", text: "x", context: {} }, /text/],
    [{ mode: "word", text: "x", context: "earlier" }, /object/],
    [{ mode: "word", text: "x", context: { text: 5 } }, /text/],
  ];
  for (const [input, message] of invalid) {
    const result = await raw("complete", input);
    assert.equal(result.status, 400, JSON.stringify(input));
    assert.equal(result.json.type, "rpc.invalid_input");
    assert.match(result.json.message ?? "", message);
  }

  // 1 and 6 are inside the schema range, so they pass validation and only then
  // fail on the missing model (the count itself is clamped in complete.ts,
  // covered by the unit tests).
  for (const count of [1, 6]) {
    const result = await raw("complete", {
      mode: "paragraph",
      text: "hello",
      count,
    });
    assert.equal(result.status, 500, `count ${count}`);
    assert.equal(result.json.type, "rpc.internal");
  }

  // Conversation context is validated like the rest of the contract, and a
  // valid one reaches the handler (which then fails on the missing model).
  const contextual = await raw("complete", {
    mode: "paragraph",
    text: "hello",
    context: { role: "user", text: "Fix the parser" },
  });
  assert.equal(contextual.status, 500);
  assert.equal(contextual.json.type, "rpc.internal");
});

test("long and unicode text are handled at the edge", async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { raw } = ready();

  // Past the 12k prompt cap the text is still accepted and attempted; the
  // truncation itself is unit-tested in complete.test.ts.
  const long = await raw("complete", {
    mode: "paragraph",
    text: "y".repeat(12_001),
  });
  assert.equal(long.status, 500);
  assert.equal(long.json.type, "rpc.internal");

  // A unicode word that is not in the dictionary still reaches the model
  // instead of breaking the trailing-word extraction.
  const unicode = await raw("complete", {
    mode: "word",
    text: "café zzqx",
  });
  assert.equal(unicode.status, 500);
  assert.equal(unicode.json.type, "rpc.internal");
});

test("context compaction is validated and never blocks a completion", async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { raw } = ready();

  // The per-request choice is validated like the rest of the contract.
  const invalid = await raw("complete", {
    mode: "paragraph",
    text: "hello",
    contextCompaction: { enabled: true, threshold: 0 },
  });
  assert.equal(invalid.status, 400);
  assert.match(invalid.json.message ?? "", /greater than or equal to 1/);

  // With compaction on there is still no model in this isolated HOME: the
  // selection call fails, the deterministic path takes over, and the request
  // fails exactly like a plain completion instead of hanging or surfacing a
  // compaction-specific error.
  const long = await raw("complete", {
    mode: "paragraph",
    text: "y".repeat(12_001),
    contextCompaction: { enabled: true, threshold: 100 },
  });
  assert.equal(long.status, 500);
  assert.equal(long.json.type, "rpc.internal");
});

test("the sqlite cache RPC roundtrips batches", async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { call } = ready();
  await call("cacheClear", {});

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
    assert.deepEqual((await call("cacheClear", {})).output, { cleared: true });
  }
  // Without node:sqlite the store declines to open and nothing is cached.
  assert.deepEqual((await call("cacheStats", {})).output, { size: 0 });

  const prompt = "line one\r\nline two";
  const suggestions = ["line one line two", "line one\nline two"];
  const model = {
    providerID: "subq",
    modelID: "subq-savant-1.4",
    variant: "max",
  };
  assert.deepEqual(
    (
      await call("cachePut", {
        prompt,
        settings: SETTINGS,
        suggestions,
        model,
        notice: "style note",
      })
    ).output,
    { stored: true },
  );

  // The stored prompt is normalized to LF, and a CRLF request finds it too.
  const expected = {
    hit: true,
    prompt: "line one\nline two",
    settings: SETTINGS,
    suggestions,
    model,
    notice: "style note",
  };
  assert.deepEqual(
    (
      await call("cacheGet", {
        prompt: "line one\nline two",
        settings: SETTINGS,
      })
    ).output,
    expected,
  );
  assert.deepEqual(
    (
      await call("cacheGet", {
        prompt: "line one\r\nline two",
        settings: SETTINGS,
      })
    ).output,
    expected,
  );

  // A different prompt or any different setting is a miss.
  for (const request of [
    { prompt: "line one line two", settings: SETTINGS },
    { prompt: "line one\nline two ", settings: SETTINGS },
    { prompt: "line one\nline two", settings: `${SETTINGS} ` },
  ]) {
    assert.deepEqual(
      (await call("cacheGet", request)).output,
      { hit: false },
      JSON.stringify(request),
    );
  }

  // Fuzzy filtering narrows candidates but never answers a near match.
  assert.deepEqual(
    (
      await call("cacheGet", {
        prompt: "line one line",
        settings: SETTINGS,
        fuzzy: true,
      })
    ).output,
    { hit: false },
  );
  // Short prompts take the LIKE fallback instead of trigrams.
  assert.deepEqual(
    (
      await call("cacheGet", {
        prompt: "line",
        settings: SETTINGS,
        fuzzy: true,
      })
    ).output,
    { hit: false },
  );
  assert.equal(
    (
      await call("cacheGet", {
        prompt: "line one\nline two",
        settings: SETTINGS,
        fuzzy: true,
      })
    ).output?.hit,
    true,
  );

  // A batch without a model or notice roundtrips without those keys.
  await call("cachePut", {
    prompt: "no extras",
    settings: SETTINGS,
    suggestions: ["done"],
  });
  assert.deepEqual(
    (await call("cacheGet", { prompt: "no extras", settings: SETTINGS }))
      .output,
    {
      hit: true,
      prompt: "no extras",
      settings: SETTINGS,
      suggestions: ["done"],
    },
  );

  // The same prompt and settings overwrite the batch.
  await call("cachePut", {
    prompt: "upsert",
    settings: SETTINGS,
    suggestions: ["one"],
  });
  await call("cachePut", {
    prompt: "upsert",
    settings: SETTINGS,
    suggestions: ["two"],
  });
  assert.deepEqual(
    (await call("cacheGet", { prompt: "upsert", settings: SETTINGS })).output
      ?.suggestions,
    ["two"],
  );

  // An empty batch is still a stored hit.
  await call("cachePut", {
    prompt: "empty batch",
    settings: SETTINGS,
    suggestions: [],
  });
  assert.deepEqual(
    (await call("cacheGet", { prompt: "empty batch", settings: SETTINGS }))
      .output,
    {
      hit: true,
      prompt: "empty batch",
      settings: SETTINGS,
      suggestions: [],
    },
  );

  // Unicode prompts and settings survive the sqlite roundtrip.
  const unicodePrompt = "héllo 🌍\nwörld";
  await call("cachePut", {
    prompt: unicodePrompt,
    settings: "é",
    suggestions: ["héllo 🌍"],
  });
  assert.deepEqual(
    (await call("cacheGet", { prompt: unicodePrompt, settings: "é" })).output
      ?.suggestions,
    ["héllo 🌍"],
  );

  // A prompt past the 12k completion cap is cached in full, not truncated.
  const longPrompt = "x".repeat(12_345);
  await call("cachePut", {
    prompt: longPrompt,
    settings: SETTINGS,
    suggestions: [longPrompt],
  });
  const longHit = await call("cacheGet", {
    prompt: longPrompt,
    settings: SETTINGS,
  });
  assert.equal(longHit.output?.prompt, longPrompt);
  assert.deepEqual(longHit.output?.suggestions, [longPrompt]);

  // Clearing empties every row, exact and fuzzy alike.
  assert.deepEqual((await call("cacheClear", {})).output, { cleared: true });
  for (const fuzzy of [false, true]) {
    assert.deepEqual(
      (await call("cacheGet", { prompt: "upsert", settings: SETTINGS, fuzzy }))
        .output,
      { hit: false },
    );
  }
});

test("the cache RPCs validate their input", async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { raw } = ready();

  const invalid: [string, Record<string, unknown>, RegExp][] = [
    ["cacheGet", { prompt: "x" }, /settings/],
    ["cacheGet", { settings: SETTINGS }, /prompt/],
    ["cacheGet", { prompt: 5, settings: SETTINGS }, /prompt/],
    [
      "cachePut",
      { prompt: "x", settings: SETTINGS, suggestions: "nope" },
      /suggestions/,
    ],
    [
      "cachePut",
      { prompt: "x", settings: SETTINGS, suggestions: ["ok", 5] },
      /suggestions/,
    ],
    ["cachePut", { prompt: "x", suggestions: [] }, /settings/],
  ];
  for (const [method, input, message] of invalid) {
    const result = await raw(method, input);
    assert.equal(result.status, 400, `${method} ${JSON.stringify(input)}`);
    assert.equal(result.json.type, "rpc.invalid_input");
    assert.match(result.json.message ?? "", message);
  }
});

test("every RPC method in the scheme is registered on the server", async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { raw } = ready();

  // Empty input is enough to tell the two failures apart: an unknown method
  // answers rpc.method_not_found before validation, while a registered method
  // either validates (400 rpc.invalid_input) or runs.
  for (const method of Object.keys(Complete.methods)) {
    const result = await raw(method, {});
    assert.notEqual(
      result.json.type,
      "rpc.method_not_found",
      `${method} is registered (HTTP ${result.status}: ${result.body})`,
    );
  }
});

test("in-app personalization previews, applies and resets", async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { call } = ready();

  // No feedback means a notice, not a model call.
  const emptyPreview = await call("personalize", { action: "preview" });
  assert.equal(emptyPreview.output?.cases, 0);
  const emptyNotice = emptyPreview.output?.notice;
  assert.ok(typeof emptyNotice === "string" && emptyNotice.length > 0);
  // Applying without a preview is refused.
  assert.equal(
    (await call("personalize", { action: "apply" })).output?.applied,
    false,
  );
  // Reset removes the personalized guide file and clears it.
  const skillDir = join(home ?? "", "state", "betterprompt");
  await mkdir(skillDir, { recursive: true });
  const skillFile = join(skillDir, "skill.md");
  await writeFile(skillFile, "- Prefer short sentences.\n");
  const reset = await call("personalize", { action: "reset" });
  assert.equal(reset.output?.reset, true);
  assert.equal(existsSync(skillFile), false);
});

test("pulling without a model is rejected before any download starts", async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { call } = ready();
  assert.deepEqual((await call("pull", { model: "  " })).output, {
    started: false,
    error: "model is required",
  });
  assert.equal((await call("pullStatus", {})).output?.state, "idle");
});

test(
  "an incomplete word completes through the real model",
  { timeout: 120_000 },
  async (t) => {
    if (skipReason) return t.skip(skipReason);
    if (process.env.BETTERPROMPT_E2E !== "1") {
      return t.skip("set BETTERPROMPT_E2E=1 to run live model calls");
    }
    const { raw } = ready();

    // The real SubQ Savant model at max effort. The exact words vary between
    // runs, so only structural properties are asserted: every suggestion
    // extends the typed text by exactly one word, and batches are distinct.
    const result = await raw("complete", {
      mode: "word",
      text: "I received the messa",
      count: 2,
      models: [
        { providerID: "subq", modelID: "subq-savant-1.4", variant: "max" },
      ],
    });
    if (result.status !== 200) {
      // The isolated HOME has no provider credentials unless the runner
      // supplies them; skip instead of failing on an unavailable model.
      return t.skip(
        `no model answered: ${result.json.type ?? result.status} ${result.json.message ?? ""}`,
      );
    }
    const suggestions = result.json.output?.suggestions as string[];
    assert.ok(suggestions.length >= 1 && suggestions.length <= 2);
    assert.equal(new Set(suggestions).size, suggestions.length);
    for (const suggestion of suggestions) {
      assert.match(suggestion, /^I received the messa[\p{L}\p{M}'’-]*$/u);
    }
  },
);

test(
  "the completion panel is GUI-only",
  {
    skip: "panel rendering, the confirmation row and the pill need the desktop app; they are covered by test/ui/panel.test.tsx, not by the headless server",
  },
  () => {},
);

test(
  "suggestion parsing, count clamping and word anchoring through the server",
  {
    skip: "the headless server has no scriptable model, so a reply cannot be shaped without mocks; these are covered for real (no mocks) in test/complete.test.ts",
  },
  () => {},
);

// The composer behaviors below only exist in the desktop app, so they live in
// test/electron/composer.e2e.test.ts now: the headless `correct` RPC has no UI
// state and no skip list, and a mock would not test the real thing.
