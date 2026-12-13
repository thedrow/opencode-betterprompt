import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildValeRegenerationPrompt,
  parseValeOutput,
  styleConfigText,
  valeArgs,
  valeLinter,
  valePass,
  type ValeFinding,
  type ValeOutcome,
  type ValeSpawn,
  type ValeSpawnResult,
} from "../src/vale.ts";

type Call = { command: string; args: string[]; input: string };

function fakeSpawn(result: ValeSpawnResult, calls: Call[] = []): ValeSpawn {
  return (command, args, input) => {
    calls.push({ command, args, input });
    return result;
  };
}

const ok = (stdout = "{}"): ValeSpawnResult => ({
  status: 0,
  stdout,
  stderr: "",
});

const finding = (check: string): ValeFinding => ({
  check,
  message: `${check} message`,
  severity: "warning",
  line: 1,
});

test("a configured full path is passed to the runner as --config", () => {
  const calls: Call[] = [];
  const lint = valeLinter(
    { enabled: true, config: "/the/configured/path" },
    { spawn: fakeSpawn(ok(), calls), available: () => true },
  );
  assert.deepEqual(lint("A prompt."), { status: "ok", findings: [] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, "vale");
  assert.deepEqual(calls[0].args.slice(0, 2), [
    "--config",
    "/the/configured/path",
  ]);
  assert.equal(calls[0].input, "A prompt.");
});

test("a built-in profile maps to a generated config passed as --config", () => {
  const calls: Call[] = [];
  const lint = valeLinter(
    { enabled: true, style: "Microsoft" },
    {
      spawn: fakeSpawn(ok(), calls),
      available: () => true,
      styleConfig: () => ({
        path: "/tmp/betterprompt-vale/Microsoft/.vale.ini",
      }),
    },
  );
  lint("A prompt.");
  assert.deepEqual(calls[0].args.slice(0, 2), [
    "--config",
    "/tmp/betterprompt-vale/Microsoft/.vale.ini",
  ]);
  const ini = styleConfigText("Microsoft");
  assert.match(ini, /^BasedOnStyles = Microsoft$/m);
  assert.match(ini, /^Packages = Microsoft$/m);
  assert.match(ini, /^StylesPath = styles$/m);
});

test("default discovery passes no --config", () => {
  const calls: Call[] = [];
  const lint = valeLinter(
    { enabled: true, style: "default" },
    { spawn: fakeSpawn(ok(), calls), available: () => true },
  );
  lint("A prompt.");
  assert.ok(!calls[0].args.includes("--config"));
  assert.deepEqual(valeArgs({ enabled: true }), [
    "--output=JSON",
    "--ext=.md",
    "--no-exit",
  ]);
});

test("parses Vale's JSON output, both shapes and errors", () => {
  const v3 = JSON.stringify({
    "stdin.md": [
      {
        Check: "Microsoft.Passive",
        Message: "'was fixed' looks like passive voice.",
        Severity: "suggestion",
        Line: 1,
      },
    ],
  });
  assert.deepEqual(parseValeOutput(v3), [
    {
      check: "Microsoft.Passive",
      message: "'was fixed' looks like passive voice.",
      severity: "suggestion",
      line: 1,
    },
  ]);
  const v2 = JSON.stringify({
    "stdin.md": {
      "2": [
        {
          Check: "Vale.Terms",
          Message: "Use 'HTTP'.",
          Severity: "error",
          Line: 2,
        },
      ],
    },
  });
  assert.equal((parseValeOutput(v2) as ValeFinding[]).length, 1);
  assert.deepEqual(parseValeOutput("{}"), []);
  assert.deepEqual(parseValeOutput(""), []);
  assert.deepEqual(
    parseValeOutput(
      JSON.stringify({
        Line: 0,
        Path: "",
        Text: "no config file found",
        Code: "E100",
      }),
    ),
    { error: "no config file found" },
  );
  assert.deepEqual(parseValeOutput("not json"), {
    error: "Vale returned unparsable output.",
  });
});

test("a failing runner yields a failed outcome, not a throw", () => {
  const error = JSON.stringify({
    Line: 0,
    Path: "/bad/.vale.ini",
    Text: "The config file '/bad/.vale.ini' does not exist.",
    Code: "E100",
  });
  const lint = valeLinter(
    { enabled: true, config: "/bad/.vale.ini" },
    {
      spawn: fakeSpawn({ status: 2, stdout: error, stderr: "" }),
      available: () => true,
    },
  );
  const outcome = lint("A prompt.");
  assert.equal(outcome.status, "failed");
  assert.match(
    outcome.status === "failed" ? outcome.error : "",
    /does not exist/,
  );

  // Vale prints some configuration errors to stderr instead.
  const onStderr = valeLinter(
    { enabled: true, config: "/bad/.vale.ini" },
    {
      spawn: fakeSpawn({ status: 2, stdout: "", stderr: error }),
      available: () => true,
    },
  );
  const second = onStderr("A prompt.");
  assert.equal(second.status, "failed");
  assert.match(
    second.status === "failed" ? second.error : "",
    /does not exist/,
  );
});

test("no config anywhere is a quiet skip, a missing binary is a failure", () => {
  const skipped = valeLinter(
    { enabled: true },
    {
      spawn: fakeSpawn({
        status: 2,
        stdout: JSON.stringify({ Text: "no config file found", Code: "E100" }),
        stderr: "",
      }),
      available: () => true,
    },
  );
  assert.deepEqual(skipped("A prompt."), { status: "skipped" });

  const missing = valeLinter(
    { enabled: true, config: "/home/me/.vale.ini" },
    { spawn: fakeSpawn(ok()), available: () => false },
  );
  assert.deepEqual(missing("A prompt."), {
    status: "failed",
    error: "Vale is not installed.",
  });
});

test("a successful run needs no repair, no regeneration and no notice", async () => {
  let regenerated = 0;
  let repaired = 0;
  const result = await valePass(["clean prompt"], {
    lint: (): ValeOutcome => ({ status: "ok", findings: [] }),
    repair: async () => {
      repaired++;
      return undefined;
    },
    regenerate: async () => {
      regenerated++;
      return undefined;
    },
  });
  assert.deepEqual(result.suggestions, ["clean prompt"]);
  assert.equal(result.notice, undefined);
  assert.equal(repaired, 0);
  assert.equal(regenerated, 0);
});

test("findings are repaired once and accepted only when strictly fewer", async () => {
  const before = [finding("A"), finding("B")];
  const outcomes: Record<string, ValeFinding[]> = {
    original: before,
    better: [finding("A")],
    worse: [finding("A"), finding("B"), finding("C")],
  };
  const lint = (text: string): ValeOutcome => ({
    status: "ok",
    findings: outcomes[text] ?? [],
  });
  const prompts: string[] = [];
  const repair = async (text: string, findings: ValeFinding[]) => {
    prompts.push(text);
    assert.deepEqual(findings, before);
    return text === "original" ? "better" : "worse";
  };

  const accepted = await valePass(["original"], {
    lint,
    repair,
    regenerate: async () => undefined,
  });
  assert.deepEqual(accepted.suggestions, ["better"]);
  assert.equal(prompts.length, 1);

  const rejected = await valePass(["original"], {
    lint,
    repair: async () => "worse",
    regenerate: async () => undefined,
  });
  assert.deepEqual(rejected.suggestions, ["original"]);
});

test("a Vale failure regenerates with the error and shows a notice", async () => {
  const prompts: string[] = [];
  const lint = (text: string): ValeOutcome =>
    text === "regenerated"
      ? { status: "ok", findings: [] }
      : {
          status: "failed",
          error: "The config file '/bad/.vale.ini' is invalid.",
        };
  const result = await valePass(["original"], {
    lint,
    repair: async () => undefined,
    regenerate: async (prompt) => {
      prompts.push(prompt);
      return "regenerated";
    },
  });
  assert.deepEqual(result.suggestions, ["regenerated"]);
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /invalid/);
  assert.match(prompts[0], /wrong answer/i);
  assert.match(prompts[0], /original/);
  assert.match(result.notice ?? "", /regenerating/i);
});

test("a second failure keeps the original and shows the final error", async () => {
  const lint = (): ValeOutcome => ({
    status: "failed",
    error: "Vale timed out after 5000ms.",
  });
  const result = await valePass(["original"], {
    lint,
    repair: async () => undefined,
    regenerate: async () => "regenerated",
  });
  assert.deepEqual(result.suggestions, ["original"]);
  assert.match(result.notice ?? "", /timed out/);
  assert.match(result.notice ?? "", /Kept the original/);
});

test("the regeneration prompt names the style failure and the previous answer", () => {
  const prompt = buildValeRegenerationPrompt("Old prompt.", "E100: bad config");
  assert.match(prompt, /E100: bad config/);
  assert.match(prompt, /WRONG/);
  assert.match(prompt, /wrong answer/i);
  assert.match(prompt, /Old prompt\./);
});
