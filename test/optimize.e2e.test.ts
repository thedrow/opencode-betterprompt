import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function hasBinary(name: string): boolean {
  return spawnSync("which", [name], { stdio: "ignore" }).status === 0;
}

/**
 * End-to-end optimizer run against the real local OpenCode server and a real
 * model. It makes live model calls, so it only runs when explicitly enabled:
 *
 *   BETTERPROMPT_E2E=1 npm test
 *
 * or `npm run test:e2e`. BETTERPROMPT_E2E_MODEL overrides the model.
 */
test(
  "the optimizer improves the guide through the real OpenCode server",
  { timeout: 600_000 },
  async (t) => {
    if (process.env.BETTERPROMPT_E2E !== "1") {
      return t.skip("set BETTERPROMPT_E2E=1 to run live model calls");
    }
    if (!hasBinary("opencode")) return t.skip("opencode is not installed");

    // The optimizer talks to the running server, so make sure one answers.
    const info = spawnSync("opencode", ["api", "GET", "/api/info"], {
      encoding: "utf8",
      timeout: 30_000,
    });
    if (info.status !== 0) {
      return t.skip("no running OpenCode server");
    }

    const dir = await mkdtemp(join(tmpdir(), "betterprompt-optimize-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const out = join(dir, "best_skill.md");

    const args = [
      join(ROOT, "scripts", "optimize-skill.ts"),
      "--epochs",
      "1",
      "--count",
      "1",
      "--validation-every",
      "2",
      "--out",
      out,
    ];
    const model = process.env.BETTERPROMPT_E2E_MODEL;
    if (model) args.push("--model", model);

    const result = spawnSync(
      process.execPath,
      ["--experimental-strip-types", ...args],
      {
        cwd: ROOT,
        encoding: "utf8",
        timeout: 570_000,
      },
    );
    assert.equal(
      result.status,
      0,
      `optimizer failed:\n${result.stdout}\n${result.stderr}`,
    );

    // The run must produce a guide and a history with a baseline and an epoch.
    const guide = await readFile(out, "utf8");
    assert.ok(guide.trim().length > 0, "expected a non-empty guide");
    const history = JSON.parse(
      await readFile(`${out}.history.json`, "utf8"),
    ) as { epoch: number; kept: boolean }[];
    assert.equal(history[0]?.epoch, 0);
    assert.equal(history.at(-1)?.epoch, 1);
  },
);
