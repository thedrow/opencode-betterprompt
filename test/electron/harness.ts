import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  closeSync,
  existsSync,
  openSync,
  readSync,
  rmSync,
  writeSync,
} from "node:fs";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** Where the OpenCode desktop app is installed. */
export function desktopHome(): string {
  return process.env.OPENCODE_DESKTOP_HOME ?? "/opt/OpenCode";
}

export function executable(): string {
  return join(desktopHome(), "ai.opencode");
}

/**
 * Where the harness keeps what outlives a run (the patched app mirror) and,
 * when TMPDIR is unset, the per-run homes too. The mirror is a copy of the
 * whole app, so the default is the user's cache directory, not the system
 * temp directory, which is often a small quota-limited tmpfs.
 */
function cacheRoot(): string {
  return (
    process.env.OPENCODE_ELECTRON_CACHE ??
    join(
      process.env.XDG_CACHE_HOME || join(homedir(), ".cache"),
      "betterprompt-electron-e2e",
    )
  );
}

/**
 * Last-resort cleanup for a run that ends without `close()` (a failed launch,
 * an interrupted test process): kill what was spawned, then remove the home.
 * The hooks run newest first, so the processes go before their files.
 */
const exitHooks: Array<() => void> = [];
function onExit(hook: () => void): void {
  if (exitHooks.length === 0) {
    const run = () => {
      for (const item of exitHooks.splice(0).reverse()) {
        try {
          item();
        } catch {
          // Best effort: the process is going away.
        }
      }
    };
    process.once("exit", run);
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
      process.once(signal, () => {
        run();
        process.exit(1);
      });
  }
  exitHooks.push(hook);
}

/** Kill a detached child's whole group when the test process exits. */
function killOnExit(child: ChildProcess): void {
  onExit(() => {
    if (child.pid === undefined || child.exitCode !== null) return;
    process.kill(-child.pid, "SIGKILL");
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function hasBinary(name: string): boolean {
  return spawnSync("which", [name], { stdio: "ignore" }).status === 0;
}

/** Stop a detached child and every process in its group. */
export async function stop(
  child: ChildProcess,
  graceMs = 5_000,
): Promise<void> {
  if (child.pid === undefined) return;
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit").catch(() => {});
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill("SIGTERM");
  }
  const timedOut = await Promise.race([
    exited.then(() => false),
    sleep(graceMs).then(() => true),
  ]);
  if (timedOut) {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
    await Promise.race([once(child, "exit").catch(() => {}), sleep(2_000)]);
  }
}

/**
 * The packaged stable build disables Chromium's remote debugging, so a
 * byte-for-byte patched mirror of the installed app is cached and launched
 * instead. Only the dev-debug gate is flipped; the app code under test is
 * otherwise untouched.
 */
export async function prepareMirror(): Promise<string> {
  const install = desktopHome();
  const info = await stat(join(install, "resources", "app.asar"));
  const root = cacheRoot();
  const cache = join(root, `${info.size}-${Math.floor(info.mtimeMs)}`);
  if (existsSync(join(cache, ".patched"))) return cache;

  await mkdir(root, { recursive: true });
  const staging = `${cache}.tmp-${process.pid}`;
  await rm(staging, { recursive: true, force: true });
  const copied = spawnSync("cp", ["-a", install, staging], {
    stdio: "inherit",
  });
  if (copied.status !== 0) throw new Error(`could not copy ${install}`);
  patchAsar(
    join(staging, "resources", "app.asar"),
    "out/main/index.js",
    "function A(e){return!e.packaged||e.channel===`beta`}",
    (from) =>
      `function A(e){return!0${" ".repeat(from.length - "function A(e){return!0".length - 1)}}`,
  );
  await writeFile(join(staging, ".patched"), new Date().toISOString());
  await rm(cache, { recursive: true, force: true });
  await rename(staging, cache);
  return cache;
}

/** Replace one string inside a file in an asar archive, keeping its size. */
function patchAsar(
  archive: string,
  target: string,
  from: string,
  replacement: (from: string) => string,
): void {
  const to = replacement(from);
  if (to.length !== from.length)
    throw new Error("asar patch must keep the byte length");

  const fd = openSync(archive, "r+");
  try {
    const head = Buffer.alloc(16);
    readSync(fd, head, 0, 16, 0);
    const headerSize = head.readUInt32LE(4);
    const stringSize = head.readUInt32LE(12);
    const json = Buffer.alloc(stringSize);
    readSync(fd, json, 0, stringSize, 16);
    const header = JSON.parse(json.toString("utf8")) as {
      files: Record<string, unknown>;
    };

    let node: {
      files?: Record<string, unknown>;
      offset?: string;
      size?: number;
    } = header;
    for (const part of target.split("/")) {
      node = node.files?.[part] as typeof node;
    }
    if (!node || node.offset === undefined || node.size === undefined)
      throw new Error(`${target} is not in ${archive}`);

    const offset = Number(node.offset);
    const size = node.size;
    const data = Buffer.alloc(size);
    readSync(fd, data, 0, size, 8 + headerSize + offset);
    const text = data.toString("utf8");
    const at = text.indexOf(from);
    if (at < 0)
      throw new Error(
        `could not find the remote-debugging gate in ${target}; the installed app changed`,
      );
    if (text.indexOf(from, at + 1) >= 0)
      throw new Error(`the remote-debugging gate is not unique in ${target}`);
    data.write(to, at, "utf8");
    writeSync(fd, data, 0, size, 8 + headerSize + offset);
  } finally {
    closeSync(fd);
  }
}

export type Display = { display: string; stop: () => Promise<void> };

/** Start Xvfb when there is no DISPLAY, so the app has a virtual screen. */
export async function startDisplay(): Promise<Display | undefined> {
  if (process.env.DISPLAY)
    return { display: process.env.DISPLAY, stop: async () => {} };
  const xvfb = process.env.XVFB_BIN ?? "Xvfb";
  if (!hasBinary(xvfb)) return undefined;
  for (let number = 99; number < 130; number++) {
    if (existsSync(`/tmp/.X11-unix/X${number}`)) continue;
    const child = spawn(
      xvfb,
      [`:${number}`, "-screen", "0", "1280x800x24", "-nolisten", "tcp"],
      { stdio: "ignore", detached: true },
    );
    killOnExit(child);
    for (let attempt = 0; attempt < 100; attempt++) {
      if (existsSync(`/tmp/.X11-unix/X${number}`))
        return { display: `:${number}`, stop: () => stop(child) };
      if (child.exitCode !== null) break;
      await sleep(50);
    }
    await stop(child);
  }
  throw new Error(`${xvfb} did not start`);
}

export type Home = {
  home: string;
  plugin: string;
  env: NodeJS.ProcessEnv;
  cleanup: () => Promise<void>;
};

/** An isolated HOME with this repository's plugin installed for OpenCode. */
export async function prepareHome(): Promise<Home> {
  // An explicit TMPDIR is honored; otherwise the home goes next to the mirror.
  const base = process.env.TMPDIR ? tmpdir() : cacheRoot();
  await mkdir(base, { recursive: true });
  const home = await mkdtemp(join(base, "run-"));
  onExit(() => rmSync(home, { recursive: true, force: true }));
  const plugin = join(home, ".config", "opencode", "plugins", "betterprompt");
  await mkdir(join(plugin, "src"), { recursive: true });
  await mkdir(join(plugin, "dist"), { recursive: true });
  await cp(join(ROOT, "package.json"), join(plugin, "package.json"));
  await cp(
    join(ROOT, "dist", "gui-experimental.cjs"),
    join(plugin, "dist", "gui-experimental.cjs"),
  );
  for (const file of await readdir(join(ROOT, "src"))) {
    if (file.endsWith(".ts") || file.endsWith(".tsx") || file === "allow.txt")
      await cp(join(ROOT, "src", file), join(plugin, "src", file));
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    XDG_DATA_HOME: join(home, "data"),
    XDG_CACHE_HOME: join(home, "cache"),
    XDG_STATE_HOME: join(home, ".local", "state"),
  };
  delete env.XDG_CONFIG_HOME;
  delete env.NODE_OPTIONS;
  // The app and the server leave scratch directories in their temp
  // directory; a private one goes away with the home. Chromium binds a unix
  // socket under it, whose path is capped near 100 bytes, so a deep home
  // keeps the inherited temp directory instead.
  const scratch = join(home, "t");
  if (scratch.length <= 60) {
    await mkdir(scratch, { recursive: true });
    env.TMPDIR = scratch;
  }
  // Skip the first-launch onboarding flow so the window opens on the home
  // screen with the composer and plugin UI.
  const userData = join(home, ".config", "ai.opencode.desktop");
  await mkdir(userData, { recursive: true });
  await writeFile(
    join(userData, "opencode.settings"),
    JSON.stringify({ firstLaunchOnboardingComplete: true }),
  );
  return {
    home,
    plugin,
    env,
    cleanup: () => rm(home, { recursive: true, force: true }),
  };
}

export type Server = {
  port: number;
  password: string;
  pid: number;
  stop: () => Promise<void>;
};

/** Start the opencode server bundled with the desktop app. */
export async function startServer(
  mirror: string,
  home: Home,
  cwd: string,
): Promise<Server> {
  const cli = join(mirror, "resources", "opencode-cli");
  const child = spawn(
    cli,
    ["serve", "--hostname", "127.0.0.1", "--port", "0"],
    { cwd, env: home.env, stdio: ["ignore", "pipe", "pipe"], detached: true },
  );
  killOnExit(child);
  let output = "";
  const collect = (chunk: Buffer) => (output += chunk.toString());
  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);

  for (let attempt = 0; attempt < 300; attempt++) {
    const password = /server password (\S+)/.exec(output)?.[1];
    const port = /server listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(
      output,
    )?.[1];
    if (password && port)
      return {
        port: Number(port),
        password,
        pid: child.pid ?? 0,
        stop: () => stop(child),
      };
    if (child.exitCode !== null)
      throw new Error(`opencode server exited early:\n${output}`);
    await sleep(100);
  }
  await stop(child);
  throw new Error(`opencode server did not start:\n${output}`);
}

/** Register our server in the service file the desktop app adopts. */
export async function writeServiceFile(
  home: Home,
  server: Server,
  version: string,
): Promise<void> {
  const dir = join(home.home, ".local", "state", "opencode");
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "service.json"),
    JSON.stringify({
      id: randomUUID(),
      version,
      url: `http://127.0.0.1:${server.port}`,
      pid: server.pid,
      password: server.password,
    }),
  );
}

export function bundledVersion(mirror: string, home?: Home): string {
  // With the run's environment, what the CLI writes stays in the run's home.
  const result = spawnSync(
    join(mirror, "resources", "opencode-cli"),
    ["--version"],
    { env: home?.env },
  );
  const text = result.stdout?.toString() ?? "";
  return /(\d+\.\d+\.\d+)/.exec(text)?.[1] ?? "0.0.0";
}

export type App = {
  port: number;
  pid: number;
  stop: () => Promise<void>;
};

/** Launch the desktop app with the renderer's CDP endpoint enabled. */
export async function launchApp(
  mirror: string,
  home: Home,
  display: string,
  cwd: string,
): Promise<App> {
  const child = spawn(
    join(mirror, "ai.opencode"),
    ["--no-sandbox", "--disable-gpu", "--remote-debugging-port=0"],
    {
      cwd,
      env: { ...home.env, DISPLAY: display },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    },
  );
  killOnExit(child);
  let output = "";
  const collect = (chunk: Buffer) => (output += chunk.toString());
  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);

  for (let attempt = 0; attempt < 300; attempt++) {
    const port = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(
      output,
    )?.[1];
    if (port && child.pid !== undefined)
      return { port: Number(port), pid: child.pid, stop: () => stop(child) };
    if (child.exitCode !== null)
      throw new Error(`desktop app exited early:\n${output.slice(-4000)}`);
    await sleep(100);
  }
  await stop(child);
  throw new Error(`desktop app did not expose CDP:\n${output.slice(-4000)}`);
}

/** Call the opencode HTTP API with basic auth. */
export async function api(
  server: Server,
  method: string,
  path: string,
  body?: unknown,
): Promise<unknown> {
  const authorization = `Basic ${Buffer.from(`opencode:${server.password}`).toString("base64")}`;
  const response = await fetch(`http://127.0.0.1:${server.port}${path}`, {
    method,
    headers: {
      authorization,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok)
    throw new Error(
      `${method} ${path} failed (HTTP ${response.status}): ${text}`,
    );
  return JSON.parse(text);
}
