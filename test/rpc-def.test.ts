import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Complete } from "../src/rpc-def.ts";

// The server registers the whole scheme in one call. A method that exists in
// rpc-def.ts (and so in the desktop GUI bundle) but not in that call answers
// "Unknown RPC method: betterprompt.complete.<method>" at runtime, which is
// exactly how the personalization row broke.

const SERVER = new URL("../src/index.ts", import.meta.url);

/** The top-level keys of the handler object passed to ctx.rpc.register. */
function registeredHandlers(): string[] {
  const source = readFileSync(SERVER, "utf8");
  const start = source.indexOf("ctx.rpc.register(Complete, {");
  assert.notEqual(start, -1, "src/index.ts registers the Complete scheme");
  // The call closes with a four-space-indented `});`; everything between is
  // the handler object, whose keys sit at six spaces.
  const end = source.indexOf("\n    });", start);
  assert.notEqual(end, -1, "the register call is closed");
  const body = source.slice(start, end);
  return [...body.matchAll(/^ {6}([A-Za-z][A-Za-z0-9]*):/gm)].map(
    (match) => match[1],
  );
}

test("the RPC scheme exposes personalization", () => {
  assert.equal(Complete.id, "betterprompt.complete");
  assert.ok(Complete.methods.personalize, "personalize is in the contract");
  assert.deepEqual(Complete.methods.personalize.input.properties.action.enum, [
    "preview",
    "apply",
    "reset",
  ]);
  assert.deepEqual(Complete.methods.personalize.input.required, ["action"]);
});

test("the completion contract carries conversation context", () => {
  const input = Complete.methods.complete.input;
  assert.deepEqual(input.properties.context.required, ["text"]);
  assert.equal(input.properties.context.properties.text.type, "string");
  assert.equal(input.properties.context.properties.role.type, "string");
  // It is optional: an older client without session history still completes.
  assert.ok(!(input.required as readonly string[]).includes("context"));
});

test("every RPC method in the scheme has a server handler", () => {
  const handlers = registeredHandlers();
  for (const method of Object.keys(Complete.methods)) {
    assert.ok(
      handlers.includes(method),
      `src/index.ts registers a handler for ${method}`,
    );
  }
});
