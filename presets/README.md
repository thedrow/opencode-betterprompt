# Your composition.
#
# One directory per category, mirroring the framework tree:
#   presets/acme/baseline.nix   -> presets.acme.baseline
#   presets/team/default.nix    -> presets.team
#
# A preset file returns a declaration (description, when, includes, tools,
# project, ...) - see devenv-stdlib docs/content/stdlib.md. Presets can
# `includes` framework presets (for example presets.python.lint.ruff) to turn
# them on when yours applies.
#
# Keep this directory in the repo even when empty: devenv.nix passes
# `presets = [ ./presets ]` and a missing path fails evaluation.
