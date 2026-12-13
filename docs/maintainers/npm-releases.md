---
title: "npm releases"
summary: "Pack and validate the shared-version SDK npm release set."
kind: guide
audience: [maintainer]
quality: unverified
tags: [releases]
---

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
   (currently `0.4.0`); check **every** package with
   `npm view @spellkave/cli versions dist-tags --json --registry=https://registry.npmjs.org`.
2. After owner setup below and green main CI, the owner creates and pushes the
   matching tag from the reviewed main commit: `git tag vX.Y.Z COMMIT_SHA`, then
   `git push origin vX.Y.Z`. These are release actions, not verification steps.
3. [SDK npm CI](../../.github/workflows/sdk-npm.yml) builds, tests, packs and checks
   isolated installs. It validates the exact package set, shared versions and
   public metadata, then runs `npm publish --dry-run --access public` per tarball
   on PRs, main and tags, without a token or OIDC permission in the build job.
   PRs and main pushes pack, check and dry-run `<root-version>-ci.<GITHUB_RUN_NUMBER>`
   with `--tag ci`, so an already published root version does not block CI; these prereleases are never published.
   Tag runs retain the exact root version and require a matching `v<root-version>` tag.
   Only `v*` tag pushes can reach real publishing, after all checks pass.
   The publish matrix uses OIDC and `--provenance --access public`.
4. Check every matrix job, then [verify the published release](#post-publish-verification).

Dry-runs validate artifacts, not package ownership, version availability or
Trusted Publisher authentication. Only an owner-authorized real release proves OIDC.
For local checks (repository commands use `direnv exec .`):

```sh
direnv exec . pnpm install --frozen-lockfile
direnv exec . pnpm build
direnv exec . node scripts/pack-sdk-npm.mjs 0.4.0 /tmp/sdk-npm-0.4.0
direnv exec . node scripts/check-packed-sdk-npm.mjs /tmp/sdk-npm-0.4.0
direnv exec . node scripts/dry-run-sdk-npm.mjs 0.4.0 /tmp/sdk-npm-0.4.0
```

Use a fresh output directory and substitute the root version.

## Known limits

- `spellkave_define_condition` defaults `stacking_rule` to `core/stacking/single`
  and `remove_time_policy` to `core/remove_policy/independent_lifetime` when
  neither an explicit id nor a matching inline definition is supplied. These
  are legacy ids that no bundle preloads: use explicit bundle-owned definitions or author rows
  with exactly those ids. See the [condition example](../../packages/spellkave-world-manifest/docs/patterns/cross-party-capability-gate.md).
- Map area footprints recognize only `core/area/cube` and `core/area/sphere`,
  legacy ids that no bundle preloads, not other ids with equivalent geometry. See [OSM mapping](../../packages/spellkave-world-manifest/docs/osm-mapping.md#known-footprint-limit).
- Composed implicit geometry is rewritten from `core/area/node_ball` and
  `core/area/sphere` to the composing bundle's own ids, with matching shape
  definitions; explicit `areaShapeId` values are preserved. A generated sphere
  therefore has no map footprint under the current id restriction. See
  [behavior composition](../../packages/spellkave-world-manifest/docs/behavior-composition.md#known-geometry-limit).

## Post-publish verification

From a checkout of the release tag, with dependencies installed:

```sh
direnv exec . node scripts/check-packed-sdk-npm.mjs --published X.Y.Z
```

It first looks up every packed name at exactly `X.Y.Z` and fails, listing the
names, if any is missing. For each package it prints whether npm reports
integrity and provenance data, and which version the latest tag points to; these
three are reports, not failures, so read them. Confirm the latest tag is `X.Y.Z`
and inspect the provenance link on each npm package page.

It then installs the packages from `https://registry.npmjs.org/` into fresh
temporary projects and runs the same consumer checks as for local tarballs. It
needs no login: npm gets a temporary cache and empty config files, and your npm
settings and token variables are not passed on.

## Owner setup on npmjs.com

The interim `scripts/npm-setup trust` helper performs the same setup after one
`npm login` and 2FA; a release plugin will replace it.

Public registry reads cannot verify existing trust settings. For **each** link
below, sign in as a package maintainer, open **Trusted Publisher**, and verify or
add **GitHub Actions** with these exact values:

| Field | Value for every package |
| --- | --- |
| Organization or user | `b4mad-technologies` |
| Repository | `sk-sdk` |
| Workflow filename | `sdk-npm.yml` (filename only) |
| Environment name | Leave empty: the current publish job has no environment |
| Allowed actions | Enable direct `npm publish` |

- [`@spellkave/docs-theme` settings](https://www.npmjs.com/package/@spellkave/docs-theme/access)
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

### New package owner checklist: @spellkave/docs-theme

The release set now contains 15 packages. The other 14 names already existed
on 2026-12-11. `@spellkave/docs-theme` needs a one-time bootstrap before its first
SDK release: [npm requires an existing package before trust setup](https://docs.npmjs.com/cli/v11/commands/npm-trust/#prerequisites).
Enabling the release switch does not create the package or register trust.
Complete this checklist as the owner before pushing the next release tag:

- [ ] Use an npm account authorized to create packages in the `@spellkave` scope,
  with 2FA enabled. After creation, ensure the maintainers who configure trust
  have package write access. Use an authenticated owner terminal; never add a
  login or write token to CI. The CLI trust helper needs npm >=11.15.0 and
  interactive login/2FA; the npm website is an alternative.
- [ ] From the reviewed commit, build and pack with Node 24.22.1:
  `pnpm build`, then
  `node scripts/pack-sdk-npm.mjs 0.0.0-bootstrap /tmp/sdk-npm-bootstrap`
  (use a fresh directory). Inspect `spellkave-docs-theme-0.0.0-bootstrap.tgz`,
  including its public name, repository, version, LICENSE and NOTICE.
- [ ] Manually publish **only the new package** from that reviewed tarball:
  `npm publish /tmp/sdk-npm-bootstrap/spellkave-docs-theme-0.0.0-bootstrap.tgz --ignore-scripts --access public --tag bootstrap --registry=https://registry.npmjs.org/`.
  This is a real registry write reserved for the owner. The `bootstrap` tag keeps
  this seed version off latest; do not use the stable release version for it.
  Verify `npm view @spellkave/docs-theme versions dist-tags --json --registry=https://registry.npmjs.org/`
  reports `0.0.0-bootstrap` under `bootstrap`.
- [ ] On the new package's settings page, register GitHub Actions with the exact
  table values above, including direct `npm publish` permission and no environment.
  Alternatively, after interactive `npm login`, run
  `npm trust github @spellkave/docs-theme --file sdk-npm.yml --repo b4mad-technologies/sk-sdk --allow-publish --registry=https://registry.npmjs.org/`.
  Verify all 15 packages' connections before the tag.
- [ ] Schedule the release so the new connection completes its first successful
  trusted publish within two days; recreate an expired connection. Confirm the
  workflow uses GitHub-hosted runners, Node 24.22.1, npm >=11.5.1,
  `id-token: write`, and `--provenance --access public` (already configured).
  The packed repository URL must match this public repository. The local
  bootstrap does not provide CI provenance; the SDK release obtains it via OIDC.
- [ ] After green main CI and an unused shared root version, push the matching
  owner-authorized release tag. Verify every package at that exact version with
  the post-publish check, latest, and the provenance link. Dry-runs cannot
  establish that ownership or trust is correct.

`scripts/npm-setup bootstrap` also includes the new package through the shared
list: it requires owner-managed `NPM_TOKEN`, skips existing names and publishes
missing names at `0.0.0-bootstrap` with the `bootstrap` tag. It can write multiple
missing packages; the single-tarball command above is the narrower owner action.
`scripts/npm-setup trust` includes all 15 names after interactive login/2FA,
but skips existing connections without validating their fields. Neither helper
is a read-only verification command.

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

## Docs theme

`@spellkave/docs-theme` is published with the SDK release. Its workspace manifest
stays at `0.0.0`; the shared packer stamps the requested release version, source
revision and public repository metadata, and includes LICENSE/NOTICE like the
other SDK packages. It preserves Vue/CSS, ESM and declaration sources without
TypeScript emit. Packing, dry-run publishing, isolated install checks, published
checks, the publish matrix and the npm setup helper use the same release list.

For pre-release consumer testing, use the theme tarball from the shared packer's
output (after building; substitute the desired version and a fresh directory):

```sh
mise exec node@24.22.1 -- node scripts/pack-sdk-npm.mjs X.Y.Z /tmp/sdk-npm-X.Y.Z
# Run in the consuming repository with its Node toolchain:
pnpm add -D /tmp/sdk-npm-X.Y.Z/spellkave-docs-theme-X.Y.Z.tgz
```

The [theme guide](../../packages/spellkave-docs-theme/README.md) describes the
VitePress setup and the corpus and Status data contracts.
