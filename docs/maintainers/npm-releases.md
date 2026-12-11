# npm releases

## Version and release

Use one shared stable version for the entire [pack set](../../scripts/lib/sdk-npm-packages.mjs).
The root `package.json` is authoritative; tag `vX.Y.Z` must equal its `X.Y.Z`.
Packing stamps that version into every tarball and every internal dependency,
regardless of workspace manifest versions. Shared versions keep consumers and
recovery simple; unchanged packages get a version bump too. Per-package versions
would reduce those bumps but require dependency ordering and release planning.
The legacy @spellkave/sdk name is outside this release set.

1. Merge a release PR bumping the root version to an unused stable version
   (currently `0.1.3`); check **every** package with
   `npm view @spellkave/cli versions dist-tags --json --registry=https://registry.npmjs.org`.
2. After owner setup below and green main CI, the owner creates and pushes the
   matching tag from the reviewed main commit: `git tag vX.Y.Z COMMIT_SHA`, then
   `git push origin vX.Y.Z`. These are release actions, not verification steps.
3. [SDK npm CI](../../.github/workflows/sdk-npm.yml) builds, tests, packs and checks
   isolated installs. It validates the exact package set, shared versions and
   public metadata, then runs `npm publish --dry-run --access public` per tarball
   on PRs, main and tags, without a token or OIDC permission in the build job.
   Only `v*` tag pushes can reach real publishing, after all checks pass.
   The publish matrix uses OIDC and `--provenance --access public`.
4. Check every matrix job, then run
   `npm view @spellkave/cli@X.Y.Z version dist.integrity dist.attestations --json`
   and `npm view @spellkave/cli dist-tags --json` for every packed name (replace the CLI name in these examples).
   Confirm latest and inspect the provenance link on each npm package page.

Dry-runs validate artifacts, not package ownership, version availability or
Trusted Publisher authentication. Only an owner-authorized real release proves OIDC.
For local checks (repository commands use `direnv exec .`):

```sh
direnv exec . pnpm install --frozen-lockfile
direnv exec . pnpm build
direnv exec . node scripts/pack-sdk-npm.mjs 0.1.3 /tmp/sdk-npm-0.1.3
direnv exec . node scripts/check-packed-sdk-npm.mjs /tmp/sdk-npm-0.1.3
direnv exec . node scripts/dry-run-sdk-npm.mjs 0.1.3 /tmp/sdk-npm-0.1.3
```

Use a fresh output directory and substitute the root version.

## Owner Trusted Publisher setup

Use the existing [setup helper](../../scripts/npm-setup) as the primary path.
It imports the same ordered 14-name pack list as the packer and configures
`b4mad-technologies/sk-sdk` via `sdk-npm.yml` with direct publish permission and
no environment. **These commands are owner actions**, run in an interactive
terminal with package write access and account 2FA enabled:

```sh
# npm trust requires npm >=11.15.0; use this known supporting version if needed.
direnv exec . npm install --global npm@11.19.1
direnv exec . npm login --registry=https://registry.npmjs.org
direnv exec . scripts/npm-setup trust
```

The helper first runs an interactive `npm trust list`. Complete web 2FA and
choose the five-minute skip option for the remaining requests. Granular access
tokens with 2FA bypass are unsupported for trust setup; see
[npm's CLI prerequisites](https://docs.npmjs.com/cli/v11/commands/npm-trust/#prerequisites).
The helper adds connections only for packages without any existing publisher;
it does not publish packages or validate an existing connection's fields.

Verify every package, including those the helper skips, with `npm trust list`
(replace the CLI name with each name below):

```sh
direnv exec . npm trust list @spellkave/cli --registry=https://registry.npmjs.org
```

Public registry reads and dry-runs cannot verify these settings. The per-package
settings links below are the manual fallback and a way to inspect or repair
connections. Select **Trusted Publisher → GitHub Actions** and verify these values:

| Field | Value for every package |
| --- | --- |
| Organization or user | `b4mad-technologies` |
| Repository | `sk-sdk` |
| Workflow filename | `sdk-npm.yml` (filename only) |
| Environment name | Leave empty: the current publish job has no environment |
| Allowed actions | Enable direct `npm publish` |

- [`@spellkave/agent-observability` settings](https://www.npmjs.com/package/@spellkave/agent-observability/access)
- [`@spellkave/scenario-kit` settings](https://www.npmjs.com/package/@spellkave/scenario-kit/access)
- [`@spellkave/cli-plugin` settings](https://www.npmjs.com/package/@spellkave/cli-plugin/access)
- [`@spellkave/play-tools` settings](https://www.npmjs.com/package/@spellkave/play-tools/access)
- [`@spellkave/world-client` settings](https://www.npmjs.com/package/@spellkave/world-client/access)
- [`@spellkave/host` settings](https://www.npmjs.com/package/@spellkave/host/access)
- [`@spellkave/live-test-kit` settings](https://www.npmjs.com/package/@spellkave/live-test-kit/access)
- [`@spellkave/author-tools` settings](https://www.npmjs.com/package/@spellkave/author-tools/access)
- [`@spellkave/tool-contracts` settings](https://www.npmjs.com/package/@spellkave/tool-contracts/access)
- [`@spellkave/world-manifest` settings](https://www.npmjs.com/package/@spellkave/world-manifest/access)
- [`@spellkave/world-model` settings](https://www.npmjs.com/package/@spellkave/world-model/access)
- [`@spellkave/world-map` settings](https://www.npmjs.com/package/@spellkave/world-map/access)
- [`@spellkave/cli` settings](https://www.npmjs.com/package/@spellkave/cli/access)
- [`@spellkave/player-mcp` settings](https://www.npmjs.com/package/@spellkave/player-mcp/access)

All 14 names already exist as of 2026-12-11; no bootstrap or first publish is
needed. The helper's bootstrap mode is only relevant for future missing names:
[npm requires an existing package](https://docs.npmjs.com/cli/v11/commands/npm-trust/#prerequisites)
before trust setup; a future new name needs an owner-managed initial publish.
Keep npm login and write tokens out of CI.

Follow [npm's Trusted Publishing guide](https://docs.npmjs.com/trusted-publishers/)
for setup and troubleshooting. New connections must publish within two days;
recreate expired or incorrect connections. Check the exact fields even if the
existing setup helper skips a package with a connection.

An optional approval gate is recommended for owner-controlled releases: the owner
would create a GitHub environment named `release` in repository Settings →
Environments, set required reviewers and restrict deployment tags to `v*`.
A coordinated workflow change must then add `environment: release` to the **publish** job
and set npm's Environment name to `release` for **every** package. Until that
owner decision, retain the current tag authorization and blank npm environment.

## Half-published recovery

The matrix can succeed for some names and fail for others. Keep the tag and
original run artifacts; record each package's version, integrity and job result.
Never overwrite an existing npm version or move a release tag. Fix trust settings
on npmjs.com if needed. If the code and artifacts are correct, an owner can retry
only the missing tarballs through an explicitly reviewed recovery workflow; the
current workflow has no selective retry and a full rerun will fail on versions
already published. Do not bypass OIDC with a CI token.

The supported path without a recovery workflow is to fix the cause, bump the root
to the next unused version in a PR, pass all checks, and have the owner tag that
commit. This republishes the complete set at one version and restores internal
pins and latest. Verify all packages again; a partial release is not complete.
