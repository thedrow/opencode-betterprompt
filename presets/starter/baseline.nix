# Starter composition for BetterPrompt.
#
# Copied from devenv-stdlib's examples/starter-presets/starter/: it includes
# the framework presets that meet the 2.0 obligations for the enabled
# languages. devenv.nix turns it on with presets.starter.baseline.enable.
# Edit or replace it once your own presets cover the same obligations.
{ presets, ... }:
{
  description = "Starter composition that meets the 2.0 obligations.";
  categoryPolicy = false;
  when = _: true;
  includes = [
    presets.starter.quality
    presets.starter.languages
    presets.starter.ci
  ];
}
