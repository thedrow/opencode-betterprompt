# BetterPrompt
#
# The framework catalog, linters, debtmap policy and fail-closed policy all
# come from lib.devenv.load: import its result as one module. Pass only YOUR
# directories - the framework's presets/ and tools/ are built in.
#
# presets directories hold one directory per category
# (presets/acme/baseline.nix -> presets.acme.baseline). A missing presets path
# fails evaluation; tools are optional.
{ inputs, pkgs, ... }:
{
  # Keep the CLI and modules in step with devenv.yaml `require_version: true`.
  devenv.latestVersion = "2.4.0";

  imports = [
    (inputs.devenv-stdlib.lib.devenv.load {
      presets = [ ./presets ];
      tools = [ ./tools ];
    })
  ];

  # presets/starter/ covers the 2.0 obligations for the enabled languages.
  presets.starter.baseline.enable = true;

  # The server-side spell checker and prose linters used by the plugin and
  # its headless test.
  packages = [
    (pkgs.aspellWithDicts (dicts: [ dicts.en ]))
    pkgs.proselint
    pkgs.vale
  ];

  # `devenv test` (run by CI) installs dependencies and runs the suite.
  enterTest = ''
    npm ci
    npm test
  '';

  # Project policy (all shipped by the loader above):
  # linters.nixfmt.enable = true;
  # debtmap.thresholds.complexity = 15;
  # stdlib.policy.docs.link-check.waiver = "checked by the scheduled link job";
  # stdlib.policy.python.mode = "warn"; # strict | warn | off per family
  # stdlib.policy.ci.graceUntil = "2026-12-31"; # ISO date, per id or global
}
