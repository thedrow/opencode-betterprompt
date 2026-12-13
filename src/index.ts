import { readFileSync, existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { Plugin } from "@opencode/plugin"
import { autocorrectText } from "./autocorrect"

const here = dirname(fileURLToPath(import.meta.url))

function loadAllowList(): string[] {
  const file = join(here, "allow.txt")
  if (!existsSync(file)) return []
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter(Boolean)
}

/**
 * Autocorrects typos in the prose of user prompts before they are admitted.
 *
 * Skips prompts that carry attachments or @mentions, because rewriting the
 * text would invalidate the mention offsets. Code blocks, inline code, URLs,
 * paths and identifiers are never touched.
 */
export default Plugin.define({
  id: "autocorrect",
  async setup(ctx) {
    const extra = Array.isArray(ctx.options?.allow) ? ctx.options.allow.filter((w: unknown) => typeof w === "string") : []
    const allow = [...loadAllowList(), ...extra]
    const lang = typeof ctx.options?.lang === "string" ? ctx.options.lang : undefined
    const mapOnly = ctx.options?.mapOnly === true

    await ctx.session.hook("prompt", (event) => {
      const prompt = event.prompt
      if (prompt.files?.length || prompt.agents?.length || prompt.skills?.length) return
      prompt.text = autocorrectText(prompt.text, { allow, lang, mapOnly })
    })
  },
})
