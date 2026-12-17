---
title: "Maintainers"
summary: "Find workspace build, packaging, testing and documentation guidance."
kind: overview
audience: [maintainer]
quality: unverified
tags: [maintenance]
---

# Maintainers

For contributors who build, test, package, and review the Spellkave SDK workspace.

## Workspace

- [Repository README](../../README.md) shows how to build and test the SDK.
- [Pre-release CLI tarballs](packed-cli.md) documents packing and sibling `file:` installs.
- [Current repository pages](pages-plugin.md) covers the opt-in `sk pages` plugin.
- [npm releases](npm-releases.md) covers packaging and publishing.
- [Decision records](../../adr/README.md) explain past design choices.
- [Repository provenance](../../PROVENANCE.md) records where the code came from.
- [Behaviour test tooling](../../packages/spellkave-scenario-kit/README.md)
- [Door behaviour guide](../../packages/spellkave-cli/docs/doors-guide.md)
- [Door behaviour report](../../packages/spellkave-cli/docs/doors-scenarios.md)
- [Gateway behaviour guide](../../packages/spellkave-player-mcp/docs/guide.md)
- [Gateway behaviour report](../../packages/spellkave-player-mcp/docs/scenarios.md)
- [Gateway identity behaviour guide](../../packages/spellkave-player-mcp/docs/identity-guide.md)
- [Gateway identity behaviour report](../../packages/spellkave-player-mcp/docs/identity-scenarios.md)
- [Writing tool descriptions](tool-descriptions.md)
- [Author reference audit](author-validation-references.md)
- [Contract compatibility](contract-compatibility.md)
- [Adapter conformance gate](adapter-conformance.md)

- [CLI session ownership](cli-session-ownership.md)
- [Session map export](session-map-export.md)
- [Player-scoped map design](player-scoped-map-view.md)
- [Gateway behaviour litmus](../../packages/spellkave-player-mcp/behaviour/litmus.md)
- [Gateway identity litmus](../../packages/spellkave-player-mcp/behaviour/identity/litmus.md)
- [Gateway font assets](../../packages/spellkave-player-mcp/static/fonts/README.md)
- [SDK test fixtures](../../packages/spellkave-world-client/src/__tests__/fixtures/README.md)

## Documentation publishing

- [Documentation indexes](docs-index.md) covers the public and protected index Workers.

Cloudflare Workers Builds builds the public SDK docs on pushes to main with
`pnpm docs:build`, using the `.vitepress/dist` output configured in
[`wrangler.docs.jsonc`](../../wrangler.docs.jsonc). No deploy secrets live in GitHub;
domains and access rules are managed outside this repository.

## Author findings

The SDK's tool hosts (CLI, session daemon, Pi) keep each `spellkave_note_doc_gap` and
`spellkave_declare_inexpressible` finding on the machine that runs the host, as one
`gap_report` line in `author-findings/agent-run-events.jsonl` under the Spellkave state
directory (`$SPELLKAVE_HOME/state`, else `$XDG_STATE_HOME/spellkave`). A line holds the
tool's arguments (at most 2,000 characters each, cut fields listed in
`truncated_fields`), the host surface and the time. Nothing is sent over the network.
The log rotates to `agent-run-events.jsonl.1` at 1 MiB, so it holds two generations.
`controller_kind` on these lines is `service` and says nothing about who made the call.

Read both generations with `readAuthorFindings()` from `@spellkave/host/node`; it
resolves the state directory the same way the hosts do and returns the findings and
their `gap_reports` count.

## Tutorial pages

A tutorial is a page whose end state a command can verify. It declares this in flat
front matter (no nested maps; lists are written inline):

```yaml
---
title: From an empty world to DM and player agents
summary: One sentence about what the reader ends up with.
kind: tutorial
tags: [getting-started, agents]
audience: author
tutorial_id: first-world
tutorial_requires: [sk, pi, pi-model, world-backend]
tutorial_check: sk tutorial check first-world <author-profile>
---
```

`kind: tutorial` marks the page. `tutorial_id` is kebab-case, unique and never reused.
`tutorial_requires` lists what must exist before step one:

| Token | Meaning |
| --- | --- |
| `sk` | The sk CLI is installed. |
| `published-world` | A published empty world and its author profile are provided by the runner; the reader does not start a world. |
| `pi` | pi is installed. |
| `pi-model` | pi has a model configured and authenticated. |
| `world-backend` | An operator-provided hosted world, its URL and database name, and an account assigned as owner. |

`pnpm docs:check` rejects an incomplete header, and a check id without a page. Tokens
are defined in [`docs-tutorials.mjs`](../../scripts/lib/docs-tutorials.mjs).

`sk tutorial check <id> [<author-profile>]` reads the world and prints
`{tutorial, pass, checks: [{name, pass, detail}]}`. It exits 0 on pass and 1 on fail;
usage and connection errors also exit 1, as an `error` record. It needs publisher
access, because it reads private tables. To add a tutorial, add one entry to the
registry in [`tutorial-operations.ts`](../../packages/spellkave-cli/src/tutorial-operations.ts)
and the header to its page; add a token if it needs something new.

For `first-world`:

| Check | Passes when |
| --- | --- |
| `seated_player` | `raw_actor_identity` has a `primary` row with `Person` provenance whose identity is not the checking profile's. |
| `accepted_move` | `raw_evaluation_provenance` has a `Succeeded` `Affordance` row (move, manipulate or sense) for that player's current body (`actor.current_body`), made by that player's identity. |

## Page history and checks

The SDK viewer links to file history and line attribution at the displayed
revision. Imported pages have no SDK file history. A shallow checkout can
omit the source date. **Built** dates the HTML. **Docs checked** dates a
successful documentation check at that revision. **Reference checked**
also means that the generated API text matched the generator output.
These checks do not play through a tutorial.

After an independent walkthrough, append its public result to
[the run list](../../.vitepress/tutorial-runs.json). Use only these fields:

| Field | Value |
| --- | --- |
| source and sha256 | Exact tutorial path and page digest from the tested site's corpus.json |
| date | UTC day of the run as YYYY-MM-DD |
| version | Released CLI version, for example 0.7.1 |
| result | pass only after the walkthrough and its end-state check succeed, otherwise fail |

Keep credentials, personal information and transcripts out of this file.
The newest passing run for the same text supplies the date and CLI version.
A source edit requires a new run. Malformed records fail the build.

## Corpus verification

The server-page reader derives non-topic `spellkave_docs` / `sk docs` IDs from
package paths: `README.md` becomes `index` (the site rewrite convention), other
`.md` suffixes are removed, letters become lowercase and underscores become
hyphens. For example, `reference/reducers/actor_spatial_location_set.md` is
`client/reference/reducers/actor-spatial-location-set`. Existing `topics/` IDs
stay unchanged. A collision between derived IDs fails corpus generation.
Source paths, links, titles and upstream page bytes stay intact, so searches
for exact reducer or table names with underscores still find their pages.


Pages in `packages/spellkave-world-manifest/docs` and `packages/spellkave-author-tools/docs` are verified when they are generated tool documentation or their examples run in a test; `packages/spellkave-author-tools/src/docs-verification.ts` records the prose evidence, and corpus tests validate every packaged TOML example. Server topic pages from the pinned `@spellkave/bindings` package count as verified, because the server tests them. Preserve existing `planned` and `historical` statuses; otherwise pages without executable evidence receive `publication.content_status: "unverified"` and are excluded from agent search and indexes while remaining directly accessible and visible in the viewer with a warning. The unverified-page baseline in the author-tools tests may only shrink as pages gain executable evidence; do not delete pages without an owner decision.
- [Docs theme](../../packages/spellkave-docs-theme/README.md) shares VitePress chrome and build artifacts.

## Maintainer records

- [Installed CLI evidence](installed-cli-evidence.md)
- [Hosted MCP evidence](../../packages/spellkave-world-manifest/docs/evidence/auth-56-hosted-mcp.md)
- [Hosted MCP transcript](../../packages/spellkave-world-manifest/docs/evidence/auth-56-hosted-mcp-transcript.md)
