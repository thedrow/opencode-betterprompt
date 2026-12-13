# Optional flake view of the same pin.
#
# This is NOT the shell entry. `devenv shell` reads devenv.yaml + devenv.nix
# (devenv.lock is the canonical lock). Keep this flake for tools that read
# flake inputs (`nix flake metadata`, editors, `nix flake update`) - it has no
# outputs on purpose, because the pin publishes lib only and the loader is
# attached in devenv.nix.
#
# Two locks, two owners: `devenv update` moves devenv.lock,
# `nix flake update` moves flake.lock.
{
  description = "OpenCode Desktop typing assistant: autocorrect, completions and effort controls.";

  inputs = {
    # Prefer a release tag once published; otherwise a commit SHA.
    devenv-stdlib.url = "github:devenv-stdlib/devenv-stdlib/main";

    # `follows` is flake lockfile wiring, not a binary cache / substituter.
    # It reuses the nixpkgs the pin already locked, so your tree and the
    # framework evaluate one nixpkgs instead of fetching a second one.
    nixpkgs.follows = "devenv-stdlib/nixpkgs";
  };

  outputs = _inputs: {
    # The pin's only flake output is lib. Attach it in devenv.nix:
    #   imports = [
    #     (inputs.devenv-stdlib.lib.devenv.load {
    #       presets = [ ./presets ];
    #       tools = [ ./tools ];
    #     })
    #   ];
  };
}
