# Keep this directory: devenv.nix passes `tools = [ ./tools ];`.
# A missing tools path is skipped, but committing an empty directory is not
# possible in git - this placeholder keeps the path present.
#
# Drop your own tool declarations here (files at any depth are discovered;
# names starting with `_` and tests/ directories are skipped). A tool file
# returns a declaration, not a devenv module:
#
#   # tools/tasks/lint-docs.nix  ->  tools.tasks.lint-docs
#   {
#     name = "lint-docs";
#     category = "tasks";              # nested category path in the framework tree
#     description = "Lint the docs tree";
#     install.kind = "project";        # project | nix | binary | catalog | vscode-extension
#     project = { scripts."lint-docs".exec = "lychee docs/"; };
#   }
#
# Enabling it: presets.<your-preset>.tools = [ tools.tasks.lint-docs ];
# See devenv-stdlib docs/content/stdlib.md for the full schema.
