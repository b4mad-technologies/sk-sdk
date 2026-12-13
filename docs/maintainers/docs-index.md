---
title: "Documentation indexes"
summary: "Build documentation indexes and inspect their publishing configuration."
kind: guide
audience: [maintainer]
quality: unverified
tags: [documentation]
---

# Documentation indexes

The inventory in `@spellkave/docs-theme/sites` drives two assets-only Workers.
The public index at <https://docs.spellkave.com/> lists the four public sites and
links to <https://all.docs.spellkave.com/> with a sign-in notice. The protected
index lists all eight sites.

`pnpm docs:index` writes `.index/public` and `.index/all`. The theme's exported
`@spellkave/docs-theme/index-page` helper renders plain static HTML, a 404 page,
and minimal CSS matching the site bar and revision/build-date footer. An index
only needs links, so it avoids a VitePress build and browser JavaScript entirely.
The inventory is filtered before rendering; no inventory JSON, search index,
sitemap, or JavaScript chunks are shipped. Every file and path in the public
output is scanned for private site IDs, labels, and hostnames, case-insensitively.
The build fails on a match. `pnpm docs:check` runs this build and tests rejection
of injected private values, alongside both variants and Worker configuration.

## Workers Builds settings

The owner connects these three Workers Builds projects. This table records the
intended settings; the Git connection and build settings live in Workers Builds,
not in Wrangler configuration. Use **Settings > Build** and the field names in
[Cloudflare's configuration guide](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/).

| Worker name | Git repository | Production branch (Git branch) | Root directory | Build command | Deploy command | Non-production branch builds | Build watch paths | Required build variables and secrets | Custom domain(s) | Access prerequisite |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `sk-sdk-docs` | `b4mad-technologies/sk-sdk` | main | `/` (repository root) | `pnpm docs:build` | `npx wrangler deploy --config wrangler.docs.jsonc` | Off (Builds for Preview branches disabled) | owner decides | `NODE_VERSION=24.22.1` | sdk.docs.spellkave.com, sdk-docs.spellkave.com (transition alias) | No |
| `sk-docs-index` | `b4mad-technologies/sk-sdk` | main | `/` (repository root) | `pnpm docs:index` | `npx wrangler deploy --config wrangler.index.jsonc` | Off (Builds for Preview branches disabled) | owner decides | `NODE_VERSION=24.22.1` | docs.spellkave.com | No |
| `sk-docs-index-all` | `b4mad-technologies/sk-sdk` | main | `/` (repository root) | `pnpm docs:index` | `npx wrangler deploy --config wrangler.index-all.jsonc` | Off (Builds for Preview branches disabled) | owner decides | `NODE_VERSION=24.22.1` | all.docs.spellkave.com | Yes, managed by operations; required before the route goes live |

`NODE_VERSION` follows [`.node-version`](../../.node-version); see
[Cloudflare's build image version overrides](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/#overriding-default-versions).
Build watch paths are owner decisions; Cloudflare's defaults include `*` and
exclude nothing. Disabling preview URLs in Wrangler does not disable
non-production branch builds; keep **Builds for Preview branches** off separately.

The SDK's canonical URL is <https://sdk.docs.spellkave.com/>.
sdk-docs.spellkave.com remains attached as a transition alias serving the same
assets. It does not issue an HTTP redirect. If wanted, a host-level redirect is a
Cloudflare redirect rule owned by operations; the assets-only Worker needs no
script, and path-based \_redirects cannot distinguish these hosts.

Use the repository's pinned pnpm version for dependency installation
(`pnpm install --frozen-lockfile`). Both index Wrangler configurations also run
`pnpm docs:index` as their build command. All three configurations disable
workers.dev and preview URLs, and contain no Worker script. Each serves only its
own output directory.
Workers Builds supplies `WORKERS_CI_COMMIT_SHA` for the revision footer; local
builds use Git. The build timestamp is UTC.

The protected Worker serves <https://all.docs.spellkave.com/>, which is protected
by Cloudflare Access managed by operations. Connecting the Worker does not itself
create the Access entry; that entry must exist before the route goes live.
