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

## Workers Builds setup

The owner connects two Workers Builds projects in the Cloudflare dashboard:

| Setting | Public index | Protected index |
| --- | --- | --- |
| Worker | `sk-docs-index` | `sk-docs-index-all` |
| Repository | `b4mad-technologies/sk-sdk` | `b4mad-technologies/sk-sdk` |
| Production branch | main | main |
| Root directory | `/` (repository root) | `/` (repository root) |
| Node version | `24.22.1` | `24.22.1` |
| Install command | `pnpm install --frozen-lockfile` | `pnpm install --frozen-lockfile` |
| Build command | `pnpm docs:index` | `pnpm docs:index` |
| Deploy command | `npx wrangler deploy --config wrangler.index.jsonc` | `npx wrangler deploy --config wrangler.index-all.jsonc` |
| Configuration | [`wrangler.index.jsonc`](../../wrangler.index.jsonc) | [`wrangler.index-all.jsonc`](../../wrangler.index-all.jsonc) |

Use the repository's pinned pnpm version. Both Wrangler configurations also run
`pnpm docs:index` as their build command. Both disable workers.dev and preview
URLs, and contain no Worker script. Each serves only its own output directory.
Workers Builds supplies `WORKERS_CI_COMMIT_SHA` for the revision footer; local
builds use Git. The build timestamp is UTC.

The route <https://all.docs.spellkave.com/> is added in a separate PR only after the
Access entry for that host is applied. The protected Worker has no routes in
this change. Operations manages Cloudflare Access; connecting the Worker does
not itself create the Access entry.
