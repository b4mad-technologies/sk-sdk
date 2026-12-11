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
- [Tool contract compatibility](contract-compatibility.md)
- [Installed CLI evidence](installed-cli-evidence.md)
- [CLI session ownership](cli-session-ownership.md)
- [Actorless session map export](session-map-export.md)
- [Player-scoped map design](player-scoped-map-view.md)
- [Gateway behaviour litmus](../../packages/spellkave-player-mcp/behaviour/litmus.md)
- [Gateway identity litmus](../../packages/spellkave-player-mcp/behaviour/identity/litmus.md)
- [Gateway font assets](../../packages/spellkave-player-mcp/static/fonts/README.md)
- [SDK test fixtures](../../packages/spellkave-world-client/src/__tests__/fixtures/README.md)

## Author findings

`spellkave_note_doc_gap` and `spellkave_declare_inexpressible` keep each finding
on the machine that runs the tool host (CLI, session daemon, Pi). Each finding is one
`gap_report` line in `author-findings/agent-run-events.jsonl` under the Spellkave state
directory (`$SPELLKAVE_HOME/state`, else `$XDG_STATE_HOME/spellkave`). The line holds
the tool's arguments, at most 2,000 characters each, plus the host surface and time.
Nothing is sent over the network. The log rotates to `.1` at 1 MiB.

Read the findings with `readAuthorFindings()` from `@spellkave/host/node`, or with the
run-events reader in `@spellkave/agent-observability/node` (`readRunEventsFile`,
`buildRunIndex`, whose totals count `gap_reports`). From a shell:
`jq 'select(.type == "gap_report") | .data' "${XDG_STATE_HOME:-$HOME/.local/state}/spellkave/author-findings/agent-run-events.jsonl"`.
