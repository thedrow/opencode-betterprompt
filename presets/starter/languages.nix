# Language providers for every framework language family.
#
# Every provider is listed, mirroring devenv-stdlib's starter composition:
# category policy keeps each leaf inert until its language is enabled in
# devenv.local.nix, so this file needs no edit when you turn a language on.
{ presets, ... }:
{
  description = "Starter language providers for the obligation families.";
  categoryPolicy = false;
  when = _: true;
  includes = [
    presets.python.supported
    presets.python.debtmap
    presets.python.lint.ruff
    presets.python.type.pyright
    presets.rust.supported
    presets.rust.debtmap
    presets.rust.lint.rustfmt
    presets.rust.lint.clippy
    presets.go.supported
    presets.go.debtmap
    presets.go.lint.gofmt
    presets.go.lint.golangci-lint
    presets.javascript.supported
    presets.javascript.debtmap
    presets.javascript.lint.prettier
    presets.javascript.lint.biome
    presets.typescript.ci-matrix
    presets.typescript.debtmap
    presets.typescript.type.tsc
  ];
}
