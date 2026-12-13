# Catalog formatters and residual prek hooks for the always-on obligations
# (including lychee for docs.link-check).
_: {
  description = "Starter catalog formatters and residual prek hooks.";
  categoryPolicy = false;
  when = _: true;
  project = {
    linters = {
      actionlint.enable = true;
      check-added-large-files.enable = true;
      check-case-conflicts.enable = true;
      check-json.enable = true;
      check-merge-conflicts.enable = true;
      check-toml.enable = true;
      commitlint.enable = true;
      deadnix.enable = true;
      end-of-file-fixer.enable = true;
      gitleaks.enable = true;
      lychee.enable = true;
      nixf-diagnose.enable = true;
      nixfmt.enable = true;
      proselint.enable = true;
      shellcheck.enable = true;
      shfmt.enable = true;
      statix.enable = true;
      taplo.enable = true;
      taplo-lint.enable = true;
      trim-trailing-whitespace.enable = true;
      typos.enable = true;
      yamlfmt.enable = true;
    };
  };
}
