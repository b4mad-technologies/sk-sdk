# Maintainers

For contributors who build, test, package, and review the Spellkave SDK workspace.

## Workspace

- [Repository README](../../README.md) shows how to build and test the SDK.
- [Pre-release CLI tarballs](packed-cli.md) documents packing and sibling `file:` installs.
- [npm releases](../../README.md#npm-releases) covers packaging and publishing.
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
- [Contract compatibility](contract-compatibility.md)
- [Installed CLI evidence](installed-cli-evidence.md)
- [CLI session ownership](cli-session-ownership.md)
- [Session map export](session-map-export.md)
- [Player-scoped map design](player-scoped-map-view.md)
- [Gateway behaviour litmus](../../packages/spellkave-player-mcp/behaviour/litmus.md)
- [Gateway identity litmus](../../packages/spellkave-player-mcp/behaviour/identity/litmus.md)
- [Gateway font assets](../../packages/spellkave-player-mcp/static/fonts/README.md)
- [SDK test fixtures](../../packages/spellkave-world-client/src/__tests__/fixtures/README.md)

## Documentation publishing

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

## Corpus verification

Pages in `packages/spellkave-world-manifest/docs` are verified when they are generated tool documentation or their examples run in a test; `corpus-verification.ts` records the prose evidence, and corpus tests validate every packaged TOML example. Preserve existing `planned` and `historical` statuses; otherwise pages without executable evidence receive `publication.content_status: "unverified"` and are excluded from agent search and indexes while remaining directly accessible and visible in the viewer with a warning. The unverified-page baseline in the world-manifest tests may only shrink as pages gain executable evidence; do not delete pages without an owner decision.
