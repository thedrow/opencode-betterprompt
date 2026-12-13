# AGENTS.md

Guidance for coding agents working in BetterPrompt.

## What this repository is

A devenv-stdlib enabled project. The framework (presets, tools, linters,
policies) comes from the `devenv-stdlib` flake input pinned in `devenv.yaml`;
this repository holds local composition only. Do not vendor or copy stdlib
code here - change the pin or your own presets instead.

## Agent skills

The devenv-stdlib framework ships agent skills in the library repository
(`.agents/skills/`, Cursor project scope): brainstorming, planning, TDD,
debugging, review, OpenSpec and Spec Kit workflows. They are not copied into
this project - they belong to the `devenv-stdlib` pin, and newer ones arrive
when you bump it. Run your agent from the library checkout to use them there,
or install a skill into this tree yourself with the Vercel skills CLI:

```bash
skills add <owner>/<repo> --skill <name> -a cursor -y
```

See the library's `docs/content/skills.md` for the catalog and sources.

## Ground rules

- Run `devenv shell` once, then `devenv test` (builds the shell, runs
  enterTest) before claiming work is done.
- Hooks, formatters and linters come from the framework; do not disable a
  linter to get a change through.
- `devenv.local.nix` is the place for language switches and version bounds;
  `supported.<lang>.min` is required when a language is enabled.
- Open policy obligations are errors by default. Cover them with a preset,
  `providedBy = [ ... ]` or a reasoned `waiver` - never with
  `stdlib.policy.strict = false`.
- Commit messages follow Conventional Commits (commitlint runs when the
  starter presets are enabled).
- `.debtmap.toml`, `mise.toml` and similar files are generated from Nix
  options; edit the options, not the generated files.
