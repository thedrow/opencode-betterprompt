"use strict";
Object.defineProperties(exports, {
  __esModule: { value: !0 },
  [Symbol.toStringTag]: { value: "Module" },
});
const n = require("solid-js/web"),
  J = require("@opencode/plugin/gui"),
  m = require("solid-js"),
  et = require("@opencode/plugin/rpc"),
  tt = {
    the: "the",
    the: "the",
    their: "their",
    receive: "receive",
    received: "received",
    receiving: "receiving",
    reicive: "receive",
    reicived: "received",
    reiciving: "receiving",
    reiceve: "receive",
    receive: "receive",
    receive: "receive",
    receive: "receive",
    believe: "believe",
    believed: "believed",
    achieve: "achieve",
    achieved: "achieved",
    perceive: "perceive",
    conceive: "conceive",
    deceive: "deceive",
    field: "field",
    yield: "yield",
    shield: "shield",
    weight: "weight",
    separate: "separate",
    definitely: "definitely",
    occurred: "occurred",
    weird: "weird",
    and: "and",
    what: "what",
    just: "just",
    alot: "a lot",
    until: "until",
    because: "because",
    because: "because",
    friend: "friend",
    tomorrow: "tomorrow",
    together: "together",
    necessary: "necessary",
    across: "across",
    aggressive: "aggressive",
    apparent: "apparent",
    beginning: "beginning",
    calender: "calendar",
    committed: "committed",
    consensus: "consensus",
    dependency: "dependency",
    existence: "existence",
    foreign: "foreign",
    gaurd: "guard",
    happend: "happened",
    immediately: "immediately",
    independent: "independent",
    knowledge: "knowledge",
    leisure: "leisure",
    maintenance: "maintenance",
    occasion: "occasion",
    persistent: "persistent",
    privilege: "privilege",
    questionnaire: "questionnaire",
    recommend: "recommend",
    referred: "referred",
    relevant: "relevant",
    responsibility: "responsibility",
    successful: "successful",
    success: "success",
    threshold: "threshold",
    wich: "which",
    micheal: "michael",
    autocorrect: "autocorrect",
    dont: "don't",
    doesnt: "doesn't",
    isnt: "isn't",
    wasnt: "wasn't",
    wouldnt: "wouldn't",
    couldnt: "couldn't",
    shouldnt: "shouldn't",
    your: "you're",
    theyre: "they're",
    thats: "that's",
  },
  Ce = new Set(
    `opencode subq savant omer npm npx bun deno nodejs typescript javascript tsx jsx json jsonc yaml toml
  markdown repo repos config configs async await subagent subagents serde tokio rustc cargo clippy nix nixos
  flake flakes systemd api apis url urls uri http https ssh tls cli tui gui sdk mcp llm llms tokenizer
  embeddings prompt prompts webhook webhooks backend frontend kebab camelcase snakecase runtime filesystem
  workflow workflows namespace namespaces parameterized serialize deserialize idempotent boolean struct enum
  impl const var fn stdin stdout stderr regex glob diff commit rebase cherrypick worktree worktrees mergebase
  upstream gitignore dotfiles linux macos windows bash zsh fish powershell vim neovim emacs vscode jetbrains
  github gitlab bitbucket kubernetes docker podman terraform ansible grafana prometheus postgres postgresql
  mysql sqlite redis mongodb kafka rabbitmq elasticsearch nginx apache oauth jwt csrf xss cors dns tcp udp
  ipv4 ipv6 localhost sudo chmod chown grep sed awk curl wget jq tmux sshd cron systemctl journalctl pacman
  apt brew pip venv pyenv conda pytest vitest jest mocha eslint prettier webpack vite esbuild rollup babel
  tsconfig packagejson readme changelog lockfile monorepo polyrepo upstreams downstreams dedupe dedup
  prefill prefilled rerank reranker quantize quantized tokenize tokenized chunking embeddings llm
  anthropic openai gemini claude gpt llama mistral subquadratic`
      .split(/\s+/)
      .filter(Boolean),
  ),
  nt = /[A-Za-z][A-Za-z'’-]*/g;
function rt(i) {
  const o = [],
    l = (c) => {
      for (const g of i.matchAll(c)) {
        const d = g.index ?? 0;
        o.push([d, d + g[0].length]);
      }
    };
  return (
    l(/`[^`]*`/g),
    l(/(?:https?|ftp):\/\/\S+/g),
    l(/(?:^|\s)[~./][^\s]*/g),
    l(/\S*[/\\]\S*/g),
    l(/\S*[0-9_]\S*/g),
    l(/@\S+/g),
    l(/\b\w+\.\w+\b/g),
    o
  );
}
function it(i, o, l) {
  return l.some(([c, g]) => i < g && o > c);
}
function $e(i, o) {
  return i.length > 1 && i === i.toUpperCase()
    ? o.toUpperCase()
    : i[0] === i[0]?.toUpperCase()
      ? o[0]?.toUpperCase() + o.slice(1)
      : o;
}
function ot(i, o) {
  const l = i.length + 1,
    c = o.length + 1,
    g = Array.from({ length: l }, (d, f) => {
      const x = new Array(c).fill(0);
      return ((x[0] = f), x);
    });
  for (let d = 0; d < c; d++) g[0][d] = d;
  for (let d = 1; d < l; d++)
    for (let f = 1; f < c; f++) {
      const x = i[d - 1] === o[f - 1] ? 0 : 1;
      ((g[d][f] = Math.min(
        g[d - 1][f] + 1,
        g[d][f - 1] + 1,
        g[d - 1][f - 1] + x,
      )),
        d > 1 &&
          f > 1 &&
          i[d - 1] === o[f - 2] &&
          i[d - 2] === o[f - 1] &&
          (g[d][f] = Math.min(g[d][f], g[d - 2][f - 2] + 1)));
    }
  return g[l - 1][c - 1];
}
function st(i, o) {
  const l = i.toLowerCase();
  let c,
    g = Number.POSITIVE_INFINITY;
  for (const f of o) {
    if (!/^[A-Za-z']+$/.test(f)) continue;
    const x = ot(l, f.toLowerCase());
    x < g && ((c = f), (g = x));
  }
  if (!c) return;
  const d =
    l.length >= 7 && c.toLowerCase().slice(0, 3) === l.slice(0, 3) ? 2 : 1;
  return g <= d ? c : void 0;
}
function at(i, o) {
  const l = rt(i),
    c = o.allow
      ? new Set([...Ce, ...[...o.allow].map((T) => T.toLowerCase())])
      : Ce,
    d =
      !o.mapOnly && o.suggest && /^[\x00-\x7F]*$/.test(i)
        ? o.suggest(i)
        : new Map(),
    f = [];
  for (const T of i.matchAll(nt)) {
    const C = T[0],
      $ = T.index ?? 0,
      F = $ + C.length;
    if (it($, F, l)) continue;
    const A = C.toLowerCase().replace(/’/g, "'"),
      O = tt[A];
    if (O) {
      f.push({ start: $, end: F, text: $e(C, O) });
      continue;
    }
    if (c.has(A)) continue;
    const B = /[A-Z]/.test(C);
    if ((B && !($ === 0 || /[.!?:;]\s*$/.test(i.slice(0, $)))) || C.length < 3)
      continue;
    const I = st(C, d.get($) ?? []);
    I &&
      I.toLowerCase() !== A &&
      ((B && I[0].toLowerCase() !== C[0].toLowerCase()) ||
        f.push({ start: $, end: F, text: $e(C, I) }));
  }
  let x = i;
  for (const T of f.sort((C, $) => $.start - C.start))
    x = x.slice(0, T.start) + T.text + x.slice(T.end);
  return x;
}
function lt(i, o = {}) {
  if (!i || i.length > 2e4) return i;
  let l = !1;
  return i
    .split(
      `
`,
    )
    .map((c) => (/^\s*(?:```|~~~)/.test(c) ? ((l = !l), c) : l ? c : at(c, o)))
    .join(`
`);
}
function ct(i, o) {
  let l = 0;
  const c = Math.min(i.length, o.length);
  for (; l < c && i[l] === o[l];) l++;
  return o.slice(l).trimStart();
}
function P(i) {
  if (!i) return;
  const o = i.indexOf("/");
  if (!(o <= 0 || o === i.length - 1))
    return { providerID: i.slice(0, o), modelID: i.slice(o + 1) };
}
function dt(i) {
  return `${i.providerID}/${i.modelID}${i.variant ? `#${i.variant}` : ""}`;
}
function ut(i) {
  const o = new Set(),
    l = [];
  for (const c of i) {
    if (!c?.providerID || !c.modelID) continue;
    const g = dt(c);
    o.has(g) || (o.add(g), l.push(c));
  }
  return l;
}
const Se = et.Rpc.define({
  id: "writeassist.complete",
  methods: {
    complete: {
      input: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["word", "paragraph", "prompt"] },
          text: { type: "string" },
          count: { type: "integer", minimum: 1, maximum: 6 },
          hint: { type: "string" },
          models: {
            type: "array",
            items: {
              type: "object",
              properties: {
                providerID: { type: "string" },
                modelID: { type: "string" },
                variant: { type: "string" },
              },
              required: ["providerID", "modelID"],
            },
          },
          model: {
            type: "object",
            properties: {
              providerID: { type: "string" },
              modelID: { type: "string" },
              variant: { type: "string" },
            },
            required: ["providerID", "modelID"],
          },
        },
        required: ["mode", "text"],
      },
      output: {
        type: "object",
        properties: {
          suggestions: { type: "array", items: { type: "string" } },
          model: {
            type: "object",
            properties: {
              providerID: { type: "string" },
              modelID: { type: "string" },
              variant: { type: "string" },
            },
            required: ["providerID", "modelID"],
          },
        },
        required: ["suggestions"],
      },
    },
    correct: {
      input: {
        type: "object",
        properties: { text: { type: "string" }, lang: { type: "string" } },
        required: ["text"],
      },
      output: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
      },
    },
  },
  events: {},
});
var pt = n.template("<button class=writeassist-button>Model settings"),
  mt = n.template("<div class=writeassist-notice><span>"),
  ft = n.template("<span class=writeassist-spinner>"),
  gt = n.template("<span class=writeassist-muted>"),
  ht = n.template("<span class=writeassist-error>"),
  bt = n.template("<span class=writeassist-muted>/"),
  wt = n.template('<span class="writeassist-muted writeassist-model">via '),
  vt = n.template(
    "<div class=writeassist-muted>Check `quickModel` / `smartModel` in the plugin options, or press Ctrl+. to retry.",
  ),
  xt = n.template("<div class=writeassist-preview>"),
  yt = n.template(
    '<div class=writeassist-panel><div class=writeassist-head><span class=writeassist-badge> · </span><span class=writeassist-grow></span><span class="writeassist-keys writeassist-muted"><span><kbd>Tab</kbd><kbd>Shift+Tab</kbd> next</span><span><kbd>Enter</kbd> accept</span><span><kbd>Ctrl+.</kbd> retry</span><span><kbd>Alt+.</kbd><kbd>Alt+,</kbd> effort</span><span><kbd>Esc</kbd> close</span></span><button class=writeassist-button title="Previous suggestion (Shift+Tab)">‹</button><button class=writeassist-button title="Next suggestion (Tab)">›</button><button class=writeassist-button title="Regenerate (Ctrl+.)">↻</button><button class=writeassist-button title="Close (Esc)">×</button></div><div class=writeassist-cards>',
  ),
  kt = n.template(
    "<button class=writeassist-card><span class=writeassist-index></span><span class=writeassist-text>",
  ),
  Ct = n.template(
    "<div class=writeassist-settings-list><div>Quick: </div><div>Smart: </div><div>Local: </div><div>Fallbacks: ",
  ),
  $t = n.template(
    '<div class=writeassist-settings-list><div>Install Ollama, then pull a tiny model:</div><code>ollama pull qwen2.5:0.5b</code><div>Then set <code>localModels</code> to <code>["ollama/qwen2.5:0.5b"]</code>.</div><div class=writeassist-settings-actions><button class=writeassist-button>Browse models</button><button class=writeassist-button>OpenCode models',
  ),
  St = n.template("<div class=writeassist-settings-list><div>");
const _e = [
  { name: "low", model: "quick", count: 1 },
  { name: "medium", model: "quick", count: 3 },
  { name: "high", model: "smart", count: 5 },
];
function _t(i) {
  if (!Array.isArray(i) || i.length === 0) return _e;
  const o = [];
  for (const l of i) {
    if (typeof l == "string" && l.trim()) {
      o.push({ name: l.trim() });
      continue;
    }
    if (!l || typeof l != "object") continue;
    const c = l,
      g =
        typeof c.name == "string" && c.name.trim()
          ? c.name.trim()
          : `level ${o.length + 1}`,
      d = typeof c.model == "string" && c.model ? c.model : void 0,
      f = typeof c.variant == "string" && c.variant ? c.variant : void 0,
      x = Number(c.count);
    o.push({
      name: g,
      model: d,
      variant: f,
      count: Number.isFinite(x) && x > 0 ? Math.min(6, Math.trunc(x)) : void 0,
    });
  }
  return o.length > 0 ? o : _e;
}
const Tt = {
    open: !1,
    mode: "word",
    auto: !1,
    loading: !1,
    suggestions: [],
    index: 0,
    base: "",
  },
  Dt = `
.writeassist-panel {
  width: min(960px, calc(100% - 24px));
  margin: 0 auto 6px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  line-height: 1.4;
  color: CanvasText;
  background: color-mix(in srgb, Canvas 92%, transparent);
  border: 1px solid color-mix(in srgb, CanvasText 18%, transparent);
  border-radius: 10px;
  box-shadow: 0 6px 24px rgb(0 0 0 / 0.18);
  backdrop-filter: blur(12px);
}
.writeassist-head { display: flex; align-items: center; gap: 8px; min-height: 20px; }
.writeassist-badge {
  padding: 1px 7px;
  border-radius: 999px;
  font-weight: 600;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  background: color-mix(in srgb, CanvasText 10%, transparent);
}
.writeassist-muted { opacity: 0.62; }
.writeassist-error { color: #e5484d; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 48ch; }
.writeassist-keys {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 4px 10px;
  white-space: nowrap;
}
.writeassist-keys > span { display: inline-flex; align-items: center; gap: 3px; }
.writeassist-keys kbd {
  font: inherit;
  font-size: 10px;
  line-height: 1.6;
  padding: 0 4px;
  border-radius: 4px;
  border: 1px solid color-mix(in srgb, CanvasText 22%, transparent);
  background: color-mix(in srgb, CanvasText 6%, transparent);
}
.writeassist-spinner {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 2px solid color-mix(in srgb, CanvasText 20%, transparent);
  border-top-color: CanvasText;
  animation: writeassist-spin 0.8s linear infinite;
}
@keyframes writeassist-spin {
  to { transform: rotate(360deg); }
}
.writeassist-grow { flex: 1; }
.writeassist-button {
  all: unset;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 6px;
  opacity: 0.75;
  font-size: 13px;
}
.writeassist-button:hover { background: color-mix(in srgb, CanvasText 10%, transparent); opacity: 1; }
.writeassist-cards { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; }
.writeassist-card {
  all: unset;
  cursor: pointer;
  display: flex;
  gap: 6px;
  align-items: flex-start;
  min-width: 180px;
  max-width: 320px;
  flex: 1 0 auto;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, CanvasText 12%, transparent);
  background: color-mix(in srgb, CanvasText 3%, transparent);
}
.writeassist-card:hover { border-color: color-mix(in srgb, CanvasText 30%, transparent); }
.writeassist-card-active {
  border-color: color-mix(in srgb, #4c8dff 70%, CanvasText 10%);
  background: color-mix(in srgb, #4c8dff 12%, transparent);
}
.writeassist-index {
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  display: grid;
  place-items: center;
  font-size: 10px;
  font-weight: 700;
  background: color-mix(in srgb, CanvasText 10%, transparent);
}
.writeassist-text {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  white-space: pre-wrap;
  word-break: break-word;
}
.writeassist-preview {
  max-height: 84px;
  overflow: auto;
  padding: 6px 8px;
  border-radius: 8px;
  white-space: pre-wrap;
  word-break: break-word;
  background: color-mix(in srgb, CanvasText 4%, transparent);
  opacity: 0.85;
}
.writeassist-notice {
  width: fit-content;
  margin: 0 auto 6px;
  padding: 4px 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: CanvasText;
  background: color-mix(in srgb, Canvas 92%, transparent);
  border: 1px solid color-mix(in srgb, CanvasText 18%, transparent);
  border-radius: 999px;
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.16);
  backdrop-filter: blur(12px);
}
.writeassist-model {
  max-width: 30ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.writeassist-settings-list { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.writeassist-settings-list code {
  font-size: 11px;
  padding: 1px 4px;
  border-radius: 4px;
  background: color-mix(in srgb, CanvasText 8%, transparent);
}
.writeassist-settings-actions { display: flex; gap: 6px; }
`,
  Mt = J.Plugin.define({
    setup(i) {
      const o = (e) => i.options?.[e],
        l = o("autoWord") !== !1,
        c = Math.max(250, Number(o("autoWordDelay")) || 900),
        g = Math.max(200, Number(o("refreshDelay")) || 700),
        d = o("allow"),
        f = Array.isArray(d) ? d.filter((e) => typeof e == "string") : [],
        x = o("lang"),
        T = typeof x == "string" ? x : void 0,
        C = o("mapOnly") === !0,
        $ = o("quickModel"),
        F = o("smartModel"),
        A = typeof $ == "string" ? $ : void 0,
        O = typeof F == "string" ? F : void 0,
        B = o("fallbackModels"),
        I = Array.isArray(B) ? B.filter((e) => typeof e == "string") : [],
        ce = o("localModels"),
        ne = Array.isArray(ce) ? ce.filter((e) => typeof e == "string") : [],
        Te = Math.max(1e4, Number(o("preferredTTL")) || 3e5),
        E = _t(o("effortLevels")),
        re = o("effort"),
        De = (() => {
          if (typeof re == "string") {
            const t = E.findIndex((r) => r.name === re);
            if (t >= 0) return t;
          }
          const e = Number(re);
          return Number.isInteger(e) && e >= 0 && e < E.length
            ? e
            : Math.min(1, E.length - 1);
        })(),
        [s, R] = m.createSignal(Tt),
        [ie, Me] = m.createSignal(De),
        [oe, de] = m.createSignal(),
        Z = {},
        se = {};
      let M,
        ae = 0,
        G = 0,
        W,
        Q,
        H;
      const q = () => i.screen.current()?.composer,
        V = () => E[ie()] ?? E[0];
      function Y(e, t = !1, r = 1800) {
        (de({ text: e, settings: t }),
          Q && clearTimeout(Q),
          (Q = setTimeout(() => de(void 0), r)));
      }
      function ue(e, t) {
        (W && clearTimeout(W),
          (W = setTimeout(() => {
            ((W = void 0), e());
          }, t)));
      }
      function L() {
        (G++,
          R((e) => ({
            ...e,
            open: !1,
            loading: !1,
            error: void 0,
            suggestions: [],
          })));
      }
      function X() {
        const e = q()?.model();
        return e
          ? { providerID: e.providerID, modelID: e.modelID, variant: e.variant }
          : void 0;
      }
      function Ie(e) {
        const t = Number(o("count"));
        return Number.isFinite(t) && t > 0
          ? Math.min(6, Math.trunc(t))
          : typeof V().count == "number"
            ? V().count
            : e === "paragraph"
              ? 2
              : 3;
      }
      function Ee(e) {
        const t = V(),
          r = t.model ?? (e === "prompt" ? "smart" : "quick"),
          a =
            r === "quick"
              ? (P(A) ?? X())
              : r === "smart"
                ? (P(O) ?? X())
                : (P(r) ?? X());
        if (a) return t.variant ? { ...a, variant: t.variant } : a;
      }
      function Ae(e) {
        const t = Z[e];
        if (t) {
          if (Date.now() - t.at > Te) {
            delete Z[e];
            return;
          }
          return t.model;
        }
      }
      function qe(e) {
        const t = Ee(e),
          r = P(A),
          a = P(O);
        return ut([
          Ae(e),
          ...ne.map((p) => P(p)),
          t,
          a,
          r,
          ...I.map((p) => P(p)),
          X(),
        ]);
      }
      function pe(e) {
        return Math.min(6e4, 2e3 * 2 ** Math.max(0, e - 1));
      }
      function me() {
        M !== void 0 && Date.now() >= M.until && (M = void 0);
      }
      function Le() {
        return (me(), M !== void 0);
      }
      function je(e, t) {
        me();
        const r = (M?.attempt ?? 0) + 1,
          a = Date.now() + pe(r),
          p = M === void 0;
        if (((M = { message: e, attempt: r, until: a }), p)) {
          const v = Math.round(pe(r) / 1e3);
          Y(`Completions unavailable: ${ze(e)} Retrying in ${v}s.`, !0, 5e3);
        }
        t ? L() : R((v) => ({ ...v, loading: !1, error: e }));
      }
      function Ne() {
        M && ((M = void 0), Y("Completion model recovered."));
      }
      function ze(e) {
        const t = e.replace(/\s+/g, " ").trim();
        return t.length > 140 ? `${t.slice(0, 137)}…` : t;
      }
      function Pe(e) {
        const t = se[e];
        if (!t || t.length === 0) return 1500;
        const r = [...t].sort((p, v) => p - v),
          a = r.length >> 1;
        return Math.round(r.length % 2 === 1 ? r[a] : (r[a - 1] + r[a]) / 2);
      }
      function Fe(e, t) {
        const r = se[e] ?? [];
        (r.push(t), r.length > 5 && r.shift(), (se[e] = r));
      }
      async function j(e, t = {}) {
        const r = q();
        if (!r) return;
        const a = r.text();
        if (!a.trim()) return;
        const p = t.auto === !0;
        if (p && Le()) return;
        const v = qe(e);
        if (v.length === 0) {
          Y(
            "No completion model configured. Set quickModel or smartModel.",
            !0,
          );
          return;
        }
        const y = p ? 1 : Ie(e),
          k = ++G,
          u = Date.now();
        R({
          open: !0,
          mode: e,
          auto: p,
          loading: !0,
          suggestions: [],
          index: 0,
          base: a,
          startedAt: u,
          eta: Pe(e),
          duration: void 0,
        });
        try {
          const h = { mode: e, text: a, count: y, models: v, model: v[0] },
            b = await i.client.rpc(Se).complete(h);
          if (k !== G) return;
          const S = Date.now() - u;
          (Fe(e, S),
            b?.model && (Z[e] = { model: b.model, at: Date.now() }),
            Ne());
          const _ = Array.isArray(b?.suggestions)
            ? b.suggestions.filter(
                (z) => typeof z == "string" && z.trim().length > 0,
              )
            : [];
          R((z) => ({
            ...z,
            loading: !1,
            suggestions: _,
            index: 0,
            open: _.length > 0,
            model: b?.model ?? z.model,
            duration: S,
            eta: void 0,
          }));
        } catch (h) {
          if (k !== G) return;
          je(h instanceof Error ? h.message : String(h), p);
        }
      }
      function fe(e = m.untrack(s).index) {
        const r = m.untrack(s).suggestions[e];
        if (!r) return;
        const a = q();
        a && ((H = r), a.setText(r), a.focus(), L());
      }
      function Oe(e) {
        R((t) => ({ ...t, index: e }));
      }
      function ee(e) {
        R((t) =>
          t.suggestions.length > 0
            ? {
                ...t,
                index:
                  (t.index + e + t.suggestions.length) % t.suggestions.length,
              }
            : t,
        );
      }
      function ge() {
        const e = m.untrack(s);
        (!e.open && !e.error) || j(e.mode, { auto: e.auto });
      }
      function le(e) {
        const t = Math.max(0, Math.min(E.length - 1, ie() + e));
        if (t === ie()) {
          Y(`Effort: ${V().name} (${e > 0 ? "maximum" : "minimum"})`);
          return;
        }
        Me(t);
        for (const p of Object.keys(Z)) delete Z[p];
        const r = E[t];
        Y(`Effort: ${r.name}${r.count ? ` · ${r.count} suggestions` : ""}`);
        const a = m.untrack(s);
        a.open && j(a.mode, { auto: a.auto });
      }
      function Re() {
        if (typeof document > "u") return !0;
        const e = document.activeElement;
        if (!e) return !0;
        if (e instanceof HTMLTextAreaElement || e instanceof HTMLInputElement)
          return (
            e.selectionStart === e.value.length &&
            e.selectionEnd === e.value.length
          );
        const t = window.getSelection();
        if (!t || t.rangeCount === 0) return !0;
        if (!t.isCollapsed) return !1;
        const r = t.getRangeAt(0);
        if (!e.contains(r.endContainer)) return !0;
        const a = document.createRange();
        return (
          a.selectNodeContents(e),
          r.compareBoundaryPoints(Range.END_TO_END, a) === 0
        );
      }
      const We = new Set([",", ".", ";", ":", "!", "?"]),
        te = /[\p{L}\p{M}'’-]+$/u;
      function He() {
        if (typeof document > "u") return;
        const e = document.activeElement;
        if (
          e instanceof HTMLTextAreaElement ||
          e instanceof HTMLInputElement ||
          (e instanceof HTMLElement && e.isContentEditable)
        )
          return e;
      }
      function Ke(e) {
        return e instanceof HTMLTextAreaElement || e instanceof HTMLInputElement
          ? e.value
          : (e.innerText ?? e.textContent ?? void 0);
      }
      function he(e) {
        if (e.focused()) return !0;
        const t = He();
        if (!t) return !1;
        const r = Ke(t);
        return r !== void 0 && r.trimEnd() === e.text().trimEnd();
      }
      function Ue() {
        const e = q();
        if (!e || !he(e)) return;
        const t = e.text();
        if (!(!t || /\s$/.test(t)) && te.test(t) && Re())
          return { target: e, text: t };
      }
      async function Be(e) {
        try {
          const t = await i.client.rpc(Se).correct({ text: e, lang: T });
          return typeof t?.text == "string" ? t.text : void 0;
        } catch {
          return;
        }
      }
      const N = new Map();
      function Ze(e, t) {
        if (!N.has(e) && N.size >= 200) {
          const r = N.keys().next().value;
          r !== void 0 && N.delete(r);
        }
        N.set(e, t);
      }
      function Qe(e, t) {
        const r = Ue();
        if (!r) return;
        const { target: a, text: p } = r,
          v = lt(p, { allow: f, lang: T, mapOnly: C });
        if (v !== p) {
          (t?.preventDefault(),
            t?.stopPropagation(),
            (H = v + e),
            a.setText(v + e),
            L());
          return;
        }
        const y = p.search(te),
          k = y >= 0 ? p.slice(y) : "";
        if (!k) return;
        const u = (h) => {
          if (!h || h === k) return;
          const b = q();
          if (!b) return;
          const S = b.text();
          if (!S.startsWith(p.slice(0, y) + k)) return;
          const _ = S.slice(0, y) + h + S.slice(y + k.length);
          ((H = _), b.setText(_));
        };
        if (N.has(k)) {
          u(N.get(k));
          return;
        }
        Be(p).then((h) => {
          if (h === void 0) return;
          const b = te.exec(h)?.[0];
          (Ze(k, b), u(b));
        });
      }
      function be(e) {
        if (e.defaultPrevented || e.isComposing) return;
        const t = e.key;
        if (e.altKey && !e.ctrlKey && !e.metaKey && (t === "." || t === ",")) {
          const r = q();
          if (
            !r ||
            !he(r) ||
            (e.preventDefault(), e.stopPropagation(), e.repeat)
          )
            return;
          ((ae = Date.now()), le(t === "." ? 1 : -1));
          return;
        }
        e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          (t !== " " && !We.has(t)) ||
          Qe(t, e);
      }
      typeof document < "u" && document.addEventListener("keydown", be, !0);
      const D = (e) => i.add(J.Command, e);
      (D(() => ({
        id: "complete-word",
        title: "Complete word",
        section: "prompt",
        bind: "ctrl+space",
        editable: !0,
        run: () => {
          j("word");
        },
      })),
        D(() => ({
          id: "complete-paragraph",
          title: "Complete paragraph",
          section: "prompt",
          bind: "ctrl+shift+space",
          editable: !0,
          run: () => {
            j("paragraph");
          },
        })),
        D(() => ({
          id: "complete-prompt",
          title: "Complete prompt",
          section: "prompt",
          bind: "ctrl+alt+space",
          editable: !0,
          run: () => {
            j("prompt");
          },
        })),
        D(() => ({
          id: "next-suggestion",
          title: "Next completion",
          section: "prompt",
          bind: "tab",
          editable: !0,
          hidden: !0,
          enabled: s().open && s().suggestions.length > 0,
          run: () => ee(1),
        })),
        D(() => ({
          id: "previous-suggestion",
          title: "Previous completion",
          section: "prompt",
          bind: "shift+tab",
          editable: !0,
          hidden: !0,
          enabled: s().open && s().suggestions.length > 0,
          run: () => ee(-1),
        })),
        D(() => ({
          id: "accept-suggestion",
          title: "Accept completion",
          section: "prompt",
          bind: "enter",
          editable: !0,
          hidden: !0,
          enabled: s().open && s().suggestions.length > 0,
          run: () => fe(),
        })),
        D(() => ({
          id: "dismiss-suggestion",
          title: "Dismiss completion",
          section: "prompt",
          bind: "escape",
          editable: !0,
          hidden: !0,
          enabled: s().open,
          run: () => L(),
        })),
        D(() => ({
          id: "regenerate-suggestion",
          title: "Regenerate completion",
          section: "prompt",
          bind: "ctrl+.",
          editable: !0,
          hidden: !0,
          enabled: s().open || s().error !== void 0,
          run: () => ge(),
        })),
        D(() => ({
          id: "increase-effort",
          title: "Increase completion effort",
          section: "prompt",
          bind: "alt+.",
          editable: !0,
          run: () => {
            Date.now() - ae < 250 || le(1);
          },
        })),
        D(() => ({
          id: "decrease-effort",
          title: "Decrease completion effort",
          section: "prompt",
          bind: "alt+,",
          editable: !0,
          run: () => {
            Date.now() - ae < 250 || le(-1);
          },
        })));
      function Ve() {
        return (
          m.createEffect(
            m.on(
              () => i.screen.current()?.composer.text() ?? "",
              (e) => {
                if (H !== void 0 && e === H) {
                  H = void 0;
                  return;
                }
                const t = m.untrack(s);
                if (!e) {
                  t.open && L();
                  return;
                }
                const r = q();
                if (r) {
                  if (/[\s`]$/.test(e)) {
                    t.open && t.auto && L();
                    return;
                  }
                  if (t.open) {
                    if (t.error !== void 0) return;
                    ue(() => {
                      const a = m.untrack(s);
                      a.open && a.base !== e && j(a.mode, { auto: a.auto });
                    }, g);
                    return;
                  }
                  l &&
                    r.focused() &&
                    (e.length < 2 ||
                      !te.test(e) ||
                      ue(() => {
                        m.untrack(s).open || j("word", { auto: !0 });
                      }, c));
                }
              },
              { defer: !0 },
            ),
          ),
          m.onCleanup(() => {
            (W && clearTimeout(W), Q && clearTimeout(Q));
          }),
          [
            n.createComponent(m.Show, {
              get when() {
                return oe();
              },
              get children() {
                var e = mt(),
                  t = e.firstChild;
                return (
                  n.insert(t, () => oe().text),
                  n.insert(
                    e,
                    n.createComponent(m.Show, {
                      get when() {
                        return oe().settings;
                      },
                      get children() {
                        var r = pt();
                        return (
                          (r.$$click = () => i.layout.settings("writeassist")),
                          r
                        );
                      },
                    }),
                    null,
                  ),
                  e
                );
              },
            }),
            n.createComponent(Ye, {}),
          ]
        );
      }
      function Ye() {
        const e = () => s().suggestions[s().index],
          t = () =>
            s().mode === "word"
              ? "Word"
              : s().mode === "paragraph"
                ? "Paragraph"
                : "Prompt",
          r = () => {
            const u = s().model;
            return u ? `${u.providerID}/${u.modelID}` : "";
          },
          a = (u) => (s().mode !== "word" ? u : ct(s().base, u) || u),
          [p, v] = m.createSignal(0);
        m.createEffect(
          m.on(
            () => s().loading,
            (u) => {
              if (!u) return;
              const h = setInterval(() => v((b) => b + 1), 250);
              m.onCleanup(() => clearInterval(h));
            },
          ),
        );
        const y = () => {
            p();
            const u = s().startedAt;
            return u ? Math.max(0, Date.now() - u) : 0;
          },
          k = () => {
            const u = s();
            if (u.loading) {
              const b = y(),
                S = u.eta ?? 0;
              return S > 0 && b > S
                ? `${(b / 1e3).toFixed(1)}s · slower than usual`
                : `${(b / 1e3).toFixed(1)}s / ~${(Math.max(S, b) / 1e3).toFixed(1)}s`;
            }
            if (u.error !== void 0 || u.duration === void 0) return "";
            const h = u.suggestions.length;
            return `${h} suggestion${h === 1 ? "" : "s"} in ${(u.duration / 1e3).toFixed(1)}s`;
          };
        return n.createComponent(m.Show, {
          get when() {
            return s().open || s().error !== void 0;
          },
          get children() {
            var u = yt(),
              h = u.firstChild,
              b = h.firstChild,
              S = b.firstChild,
              _ = b.nextSibling,
              z = _.nextSibling,
              we = z.nextSibling,
              ve = we.nextSibling,
              xe = ve.nextSibling,
              Ge = xe.nextSibling,
              ye = h.nextSibling;
            return (
              n.insert(b, t, S),
              n.insert(b, () => V().name, null),
              n.insert(b, () => (s().auto ? " · auto" : ""), null),
              n.insert(
                h,
                n.createComponent(m.Show, {
                  get when() {
                    return s().loading;
                  },
                  get children() {
                    return ft();
                  },
                }),
                _,
              ),
              n.insert(
                h,
                n.createComponent(m.Show, {
                  get when() {
                    return k();
                  },
                  get children() {
                    var w = gt();
                    return (n.insert(w, k), w);
                  },
                }),
                _,
              ),
              n.insert(
                h,
                n.createComponent(m.Show, {
                  get when() {
                    return s().error !== void 0;
                  },
                  get children() {
                    var w = ht();
                    return (
                      n.insert(w, () => s().error),
                      n.effect(() => n.setAttribute(w, "title", s().error)),
                      w
                    );
                  },
                }),
                _,
              ),
              n.insert(
                h,
                n.createComponent(m.Show, {
                  get when() {
                    return (
                      n.memo(() => !s().loading && s().error === void 0)() &&
                      s().suggestions.length > 0
                    );
                  },
                  get children() {
                    var w = bt(),
                      K = w.firstChild;
                    return (
                      n.insert(w, () => s().index + 1, K),
                      n.insert(w, () => s().suggestions.length, null),
                      w
                    );
                  },
                }),
                _,
              ),
              n.insert(
                h,
                n.createComponent(m.Show, {
                  get when() {
                    return s().model !== void 0;
                  },
                  get children() {
                    var w = wt();
                    return (
                      w.firstChild,
                      n.insert(w, r, null),
                      n.effect(() => n.setAttribute(w, "title", r())),
                      w
                    );
                  },
                }),
                _,
              ),
              (we.$$click = () => ee(-1)),
              (ve.$$click = () => ee(1)),
              (xe.$$click = () => ge()),
              (Ge.$$click = () => L()),
              n.insert(
                u,
                n.createComponent(m.Show, {
                  get when() {
                    return (
                      n.memo(() => s().error !== void 0)() &&
                      s().suggestions.length === 0
                    );
                  },
                  get children() {
                    return vt();
                  },
                }),
                ye,
              ),
              n.insert(
                ye,
                n.createComponent(m.For, {
                  get each() {
                    return s().suggestions;
                  },
                  children: (w, K) =>
                    (() => {
                      var U = kt(),
                        ke = U.firstChild,
                        Xe = ke.nextSibling;
                      return (
                        U.addEventListener("mouseenter", () => Oe(K())),
                        (U.$$click = () => fe(K())),
                        n.setAttribute(U, "title", w),
                        n.insert(ke, () => K() + 1),
                        n.insert(Xe, () => a(w)),
                        n.effect(() =>
                          U.classList.toggle(
                            "writeassist-card-active",
                            K() === s().index,
                          ),
                        ),
                        U
                      );
                    })(),
                }),
              ),
              n.insert(
                u,
                n.createComponent(m.Show, {
                  get when() {
                    return e();
                  },
                  get children() {
                    var w = xt();
                    return (n.insert(w, e), w);
                  },
                }),
                null,
              ),
              u
            );
          },
        });
      }
      function Je() {
        const e = i.ui;
        return n.createComponent(e.SettingsLayout, {
          title: "WriteAssist",
          description: "Autocorrect and model-backed completions for prompts.",
          get children() {
            return [
              n.createComponent(e.SettingsSection, {
                title: "Models",
                get children() {
                  return [
                    n.createComponent(e.SettingsRow, {
                      id: "models",
                      title: "Completion models",
                      description:
                        "Set quickModel, smartModel, localModels and fallbackModels in opencode.json.",
                      get children() {
                        var t = Ct(),
                          r = t.firstChild;
                        r.firstChild;
                        var a = r.nextSibling;
                        a.firstChild;
                        var p = a.nextSibling;
                        p.firstChild;
                        var v = p.nextSibling;
                        return (
                          v.firstChild,
                          n.insert(r, A ?? "composer model", null),
                          n.insert(a, O ?? "composer model", null),
                          n.insert(
                            p,
                            (() => {
                              var y = n.memo(() => ne.length > 0);
                              return () => (y() ? ne.join(", ") : "none");
                            })(),
                            null,
                          ),
                          n.insert(
                            v,
                            (() => {
                              var y = n.memo(() => I.length > 0);
                              return () => (y() ? I.join(", ") : "none");
                            })(),
                            null,
                          ),
                          t
                        );
                      },
                    }),
                    n.createComponent(e.SettingsRow, {
                      id: "download",
                      title: "Download a small local model",
                      description:
                        "Completions do not need much juice, so a tiny model is enough.",
                      get children() {
                        var t = $t(),
                          r = t.firstChild,
                          a = r.nextSibling,
                          p = a.nextSibling,
                          v = p.nextSibling,
                          y = v.firstChild,
                          k = y.nextSibling;
                        return (
                          (y.$$click = () =>
                            i.system.openExternal(
                              "https://ollama.com/library/qwen2.5",
                            )),
                          (k.$$click = () =>
                            i.system.openExternal(
                              "https://opencode.ai/docs/models",
                            )),
                          t
                        );
                      },
                    }),
                  ];
                },
              }),
              n.createComponent(e.SettingsSection, {
                title: "Effort",
                get children() {
                  return n.createComponent(e.SettingsRow, {
                    id: "effort",
                    title: "Effort levels",
                    description:
                      "Alt+. and Alt+, cycle these levels; each level can pick a model, variant and suggestion count.",
                    get children() {
                      var t = St(),
                        r = t.firstChild;
                      return (
                        n.insert(r, () => E.map((a) => a.name).join(" → ")),
                        t
                      );
                    },
                  });
                },
              }),
            ];
          },
        });
      }
      return (
        i.add(J.SettingsPage, {
          id: "writeassist",
          icon: "settings-gear",
          get title() {
            return "WriteAssist";
          },
          entries: [
            {
              id: "models",
              title: "Completion models",
              keywords: "quick smart local fallback",
            },
            {
              id: "download",
              title: "Download a small local model",
              keywords: "ollama free tiny",
            },
            { id: "effort", title: "Effort levels", keywords: "effort hotkey" },
          ],
          render: () => n.createComponent(Je, {}),
        }),
        i.add(J.Style, Dt),
        i.add(J.Slot, {
          at: "window.bottom",
          render: () => n.createComponent(Ve, {}),
        }),
        () => {
          typeof document < "u" &&
            document.removeEventListener("keydown", be, !0);
        }
      );
    },
  });
n.delegateEvents(["click"]);
exports.default = Mt;
