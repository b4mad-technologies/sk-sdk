# Seed a running world with the CLI

For world authors. Use this guide to load world content into a disposable
test world. Start with `sk`, one or more root manifests, and a connection
whose identity can apply manifests in that world. A root manifest is the
entry file for a bundle and names any included fragments.

1. List roots in dependency order. A ruleset goes before an adventure
   that depends on it.
2. Run the dry run to read and flatten all roots locally. Fix missing files
   before sending anything.
3. Check the target connection with `sk config view`. Run the seed command
   without the dry-run flag when the target is correct.

```sh
sk seed --dry-run ./rules/manifest.toml ./adventure/manifest.toml
sk config view
sk seed ./rules/manifest.toml ./adventure/manifest.toml
```

If the server refuses a root, inspect that result before rerunning. The
command stops at the refusal and earlier roots may already have applied.
Run `sk help seed` for the supported options and exits.
