# Local overrides for BetterPrompt.
#
# Committed on purpose: this is where the team sets the project name, turns
# languages on and narrows version ranges. Machine-only or secret settings go
# in an untracked file instead.
#
# `supported.<lang>.min` is required when a language is on; optional max and
# unsupported bound the range. Versions must be non-EOL entries of the pin's
# modules/languages/catalog.json.
_: {
  name = "opencode-betterprompt";

  languages.javascript = {
    enable = true;
    npm.enable = true;
  };
  supported.javascript.runtimes = [ "nodejs" ];
  supported.javascript.nodejs.min = "26";

  # packages = [ pkgs.hello ];

  # dist/ holds the committed generated GUI bundle; lint/format sources only.
  treefmt.config.settings.global.excludes = [ "dist/**" ];

  # .debtmap.toml is generated from these options. Do not edit that file.
  # debtmap.thresholds.complexity = 15;
  # debtmap.output.defaultFormat = "json"; # default is terminal; also markdown

  # Fail-closed obligations (see docs/content/stdlib.md#policy). Soft knobs
  # are explicit; defaults stay strict.
  # stdlib.policy.strict = false; # warn instead of fail globally
  # stdlib.policy.python.mode = "warn"; # strict | warn | off per family
  # stdlib.policy.ci.graceUntil = "2026-12-31"; # ISO date, per family id
}
