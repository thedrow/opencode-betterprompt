# CI pipeline, tests, and advisories for BetterPrompt.
#
# Includes the language matrix writer (ci:update-language-matrix generates
# .github/workflows/test.yml from supported.* policies; commit its output)
# and the daily advisory scan.
{ presets, ... }:
{
  description = "Starter GitHub Actions presets for ci.* and supply.advisories.";
  categoryPolicy = false;
  when = _: true;
  includes = [
    presets.ci.github_actions.language-matrix
    presets.ci.github_actions.advisories
  ];
}
