import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const PLUGIN_FILES = [
  "index.ts",
  "allow.txt",
  "aspell.ts",
  "autocorrect.ts",
  "complete.ts",
  "models.ts",
  "rpc-def.ts",
]

function hasBinary(name: string): boolean {
  return spawnSync("which", [name], { stdio: "ignore" }).status === 0
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.on("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      const port = typeof address === "object" && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

test(
  "the plugin corrects text through a real headless OpenCode server",
  { timeout: 90_000 },
  async (t) => {
    if (!hasBinary("opencode")) return t.skip("opencode is not installed")
    if (!hasBinary("aspell")) return t.skip("aspell is not installed")

    const dir = await mkdtemp(join(tmpdir(), "writeassist-"))
    const pluginDir = join(dir, ".config", "opencode", "plugins", "writeassist")
    await mkdir(pluginDir, { recursive: true })
    for (const file of PLUGIN_FILES) {
      await cp(join(ROOT, "src", file), join(pluginDir, file))
    }

    const port = await freePort()
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: dir,
      XDG_DATA_HOME: join(dir, "data"),
      XDG_CACHE_HOME: join(dir, "cache"),
      XDG_STATE_HOME: join(dir, "state"),
    }
    delete env.XDG_CONFIG_HOME

    const child = spawn("opencode", ["serve", "--hostname", "127.0.0.1", "--port", String(port)], {
      cwd: dir,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    })
    let output = ""
    child.stdout!.on("data", (chunk: Buffer) => (output += chunk.toString()))
    child.stderr!.on("data", (chunk: Buffer) => (output += chunk.toString()))

    try {
      const password = await (async () => {
        for (let attempt = 0; attempt < 100; attempt++) {
          const match = /server password (\S+)/.exec(output)
          if (match) return match[1]
          if (child.exitCode !== null) throw new Error(`opencode exited early:\n${output}`)
          await sleep(100)
        }
        throw new Error(`opencode did not print a password:\n${output}`)
      })()

      const authorization = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`
      const base = `http://127.0.0.1:${port}`

      for (let attempt = 0; attempt < 100; attempt++) {
        try {
          const response = await fetch(`${base}/api/info`, { headers: { authorization } })
          if (response.ok) break
        } catch {
          // The server is still starting.
        }
        if (attempt === 99) throw new Error(`opencode did not answer:\n${output}`)
        await sleep(200)
      }

      const correct = async (text: string) => {
        const response = await fetch(`${base}/api/rpc/writeassist.complete/correct`, {
          method: "POST",
          headers: { authorization, "content-type": "application/json" },
          body: JSON.stringify({ input: { text } }),
        })
        return (await response.json()) as { output?: { text?: string }; type?: string; message?: string }
      }

      // The first RPC to a plugin route loads the plugin, so retry until it is available.
      let result: Awaited<ReturnType<typeof correct>> | undefined
      for (let attempt = 0; attempt < 20; attempt++) {
        result = await correct("I recieved teh mesage")
        if (result.output?.text) break
        if (result.type !== "rpc.unavailable") break
        await sleep(250)
      }

      assert.equal(result?.output?.text, "I received the message")
    } finally {
      child.kill("SIGTERM")
      for (let attempt = 0; attempt < 20 && child.exitCode === null; attempt++) await sleep(100)
      if (child.exitCode === null) child.kill("SIGKILL")
      await rm(dir, { recursive: true, force: true })
    }
  },
)
