# Pack and release SDK packages

For Spellkave maintainers who handle npm packaging. Start with the workspace
dependencies installed from the lockfile.

## npm releases

The release tag matches the version in the root `package.json` and selects
one npm version for the content consumers and their runtime workspace
dependencies. Published packages include compiled ESM and TypeScript
declarations, including the generated authoring corpus. `@spellkave/world-author`
also ships its Markdown authoring docs, readable through the
`@spellkave/world-author/docs/*` export.

The [package map](../reference/packages.md) identifies the packages selected for packing.

The SDK npm workflow builds and tests the workspace on pull requests and
pushes. It installs each package separately in an empty project, using a
local registry to resolve the unpublished tarballs. It imports the public
entry points in plain Node or Vitest as appropriate and typechecks a consumer
with TypeScript.
The terminal entry is checked with its optional TUI peer installed. For
TypeScript consumers, use `moduleResolution: "Bundler"` and `skipLibCheck: true`
with the current SpacetimeDB declarations. A release tag publishes the
tested tarballs with provenance through npm Trusted Publishing.
CI installs both sk-grimoire Wasm packages from npm using the committed
lockfile. [SDK npm workflow](../../.github/workflows/sdk-npm.yml)

### First-time npm setup

Install the workspace dependencies with `pnpm install --frozen-lockfile`.
Supply `NPM_TOKEN` with publish access to the `@spellkave` scope and run
`scripts/npm-setup bootstrap`.
The script builds and publishes `0.0.0-bootstrap` with the `bootstrap` tag
for packages that are missing on npm. It uses a temporary npm user config.

An npm package maintainer then runs `npm login` and `scripts/npm-setup trust`
from an interactive terminal. Use a CLI that supports `npm trust`, such as
npm 11.19.1. The script first runs `npm trust list` interactively. Complete
2FA and select the five-minute skip option for the remaining requests.
Granular access tokens with 2FA bypass are unsupported
for this step. The script skips packages with a trusted publisher and adds
publish access for `b4mad-technologies/sk-sdk` via `sdk-npm.yml` on the
remaining packages. See the [npm trust command](https://docs.npmjs.com/cli/commands/npm-trust/).
