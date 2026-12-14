---
title: "Spellkave SDK"
summary: "Build, test and use the TypeScript clients, authoring tools, CLI and player gateway."
kind: overview
audience: [developer]
quality: unverified
tags: [sdk]
---

# Spellkave SDK

TypeScript clients, world authoring tools, the `sk` CLI, and the player MCP
gateway for building against the Spellkave world API. Use the world-only
`@spellkave/bindings` package for the wire schema and sk-grimoire's
`@spellkave/validate-wasm` and `@spellkave/authoring-wasm` packages for
offline authoring.

## Install sk

The CLI package declares no Node minimum (`engines.node` is absent). Use
Node.js 24.22.1, the tested checkout version. On Linux and macOS, install for
your user without root access:

```sh
npm install --global --prefix "$HOME/.local" @spellkave/cli@latest
export PATH="$HOME/.local/bin:$PATH"
sk --help
```

Add the PATH line to `~/.bashrc` (Bash) or `~/.zshrc` (Zsh). Run the same install
command to update. See [Install sk](docs/cli/configure.md#install-sk) for the
mise alternative, project installs and [npm install-script warnings](docs/cli/configure.md#npm-install-script-warnings).
Continue with [your first world](docs/guides/run-and-test/first-world.md).

## Build and test

Use Node 24.22.1 or later within Node 24 and pnpm 11.13.1.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm --filter @spellkave/world-client generate:kernel-contract:check
pnpm --filter @spellkave/cli exec node bin/sk.js help
```

The default test command uses local fixtures and mocked transports. Live
integration suites require an explicitly configured world and, for some
cases, provider-supplied fixtures and test facilities. See the
[live-test-kit package](docs/sdk/live-test-kit.md) for the helper
interfaces and the [CLI guide](docs/cli/commands.md) for plugin
configuration.

## Documentation viewer

After installing dependencies, run `scripts/docs-serve` to open the local
VitePress viewer. See the [documentation start page](docs/README.md).

Reference pages are generated from the source and never edited by hand:

| Page | Generated from |
| --- | --- |
| [API reference](docs/reference/index.md) | package `exports`, TSDoc comments and TypeScript declarations |
| [Packages](docs/reference/packages.md) | workspace package manifests and the npm package list |
| [Bindings versions](docs/reference/bindings.md) | manifests, `pnpm-lock.yaml` and the type-checked source |

To change such a page, change its source, for example the TSDoc comment of an
export, then run `pnpm docs:generate` and commit the result. `pnpm docs:check`
fails in CI when a generated page is out of date or a local link is broken;
`pnpm docs:build` builds the viewer, and CI runs it too. Guides and READMEs
are written by hand and explain the source; the viewer labels each page with
its origin.

Every page has a place in the viewer's sidebar. The indexes under `docs/` list
their pages by hand, in reading order. Pages elsewhere, such as the world
authoring corpus and the decision records, are placed by their path: see
`pathSections` in `scripts/lib/docs-sidebar.mjs`. The viewer does not start,
and `pnpm docs:check` fails, while a page has no place.

## JSON Schema contracts

`@spellkave/tool-contracts/schemas/<tool-name>.json` exposes the live tool
parameter schemas. `@spellkave/world-model/schemas/world-event.json` and
`@spellkave/world-model/schemas/act-player-result.json` describe the two
player-facing unions.

Run `pnpm contracts:generate` to update the schemas and field reference.
The generator reads the TypeScript declarations at build tooling time so
`@spellkave/world-model` keeps zero runtime dependencies. The workspace
tests check the artifacts for drift.
[Contract field sources](docs/reference/contract-fields.md)

## Licence

The SDK uses [PolyForm Shield 1.0.0](LICENSE). See [NOTICE](NOTICE) for the
copyright notice and third-party attribution.

## npm releases

The release tag matches the version in the root `package.json` and selects
one npm version for the content consumers and their runtime workspace
dependencies. Published packages include compiled ESM and TypeScript
declarations, including the generated authoring corpus. `@spellkave/docs-theme`
ships Vue/CSS, ESM helpers and declarations for VitePress at the same release
version. The Markdown authoring docs ship too: the tool pages through the `@spellkave/author-tools/docs/*` export,
the other authoring pages through `@spellkave/world-manifest/docs/*`. The
`@spellkave/author-tools/docs` entry lists every page and its metadata, and
`authoringDocSourcePath(id)` names the installed file of a page.

| Published surface | Packages |
| --- | --- |
| SDK and authoring | `@spellkave/agent-observability`, `@spellkave/world-client`, `@spellkave/host`, `@spellkave/author-tools`, `@spellkave/tool-contracts`, `@spellkave/world-manifest`, `@spellkave/world-model`, `@spellkave/world-map` |
| Programs | `@spellkave/cli`, `@spellkave/player-mcp` |
| Documentation | `@spellkave/docs-theme` |
| CLI plugins | `@spellkave/cli-plugin` |
| Test tooling | `@spellkave/scenario-kit`, `@spellkave/live-test-kit` |

The SDK npm workflow builds and tests the workspace on pull requests and
pushes. It installs each package separately in an empty project, using a
local registry to resolve the unpublished tarballs. It imports the public
entry points in plain Node or Vitest as appropriate and typechecks a consumer
with TypeScript.
The terminal entry is checked with its optional TUI peer installed. For
TypeScript consumers, use `moduleResolution: "Bundler"` and `skipLibCheck: true`
with the current SpacetimeDB declarations. A release tag publishes the
tested tarballs with provenance through npm Trusted Publishing.
Both programs are in the same public release set as the libraries. The packed
check also installs all tarballs offline and runs their bins without a world.
See [packed program installs](docs/maintainers/packed-cli.md) for local installs.
CI installs both sk-grimoire Wasm packages from npm using the committed
lockfile. [SDK npm workflow](.github/workflows/sdk-npm.yml)

### Release setup and recovery

See the [maintainer release guide](docs/maintainers/npm-releases.md) for shared
versions, per-package Trusted Publisher settings, owner release steps and
half-published recovery. PR and main CI dry-run publishing every packed tarball;
only a matching version tag can publish for real.
