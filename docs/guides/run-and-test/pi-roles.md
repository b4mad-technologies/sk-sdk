# Start a player or DM in pi

The host package provides two ready-to-load pi extensions:
`@spellkave/host/pi-tools/player` and `@spellkave/host/pi-tools/dm`.
They compose the [caller adapter](../../../packages/spellkave-host/src/pi-tools/README.md)
and the normal `sk` profile/credential readers. No Python, generated extension,
embedded SDK path, or bearer in a prompt is needed.

Use a prepared SDK checkout (`direnv exec . pnpm install --frozen-lockfile`
and `direnv exec . pnpm prepare:corpus`), pi, and existing `sk` profiles.
Run the following from the SDK checkout. Set `MODEL` to the owner's chosen
`provider/model` ID; both roles may use the same model. Keep model authentication
in pi's normal credential store or environment.

```sh
MODEL='provider/model'
PLAYER_EXTENSION="$PWD/packages/spellkave-host/src/pi-tools/player.ts"
DM_EXTENSION="$PWD/packages/spellkave-host/src/pi-tools/dm.ts"
```

## Plain pi

These are complete interactive launch lines; replace the profile names with
your normal `sk` persona names:

```sh
direnv exec . pi -e "$PLAYER_EXTENSION" --sk-profile player --no-approve --no-builtin-tools --no-extensions --no-mcp --no-skills --no-context-files --no-prompt-templates --tools 'spellkave_*' --model "$MODEL"
direnv exec . pi -e "$DM_EXTENSION" --sk-profile dm --no-approve --no-builtin-tools --no-extensions --no-mcp --no-skills --no-context-files --no-prompt-templates --tools 'spellkave_*' --model "$MODEL"
```

The DM line uses an existing caller-owned author presence and its live grants.
For an empty local world, explicitly add `--sk-local-publisher` to the DM line
and choose a publisher credential profile. This mode refuses hosted targets
before connecting: only loopback HTTP (127.0.0.1, localhost, or ::1) without
URL credentials, paths, query strings, or fragments is accepted. The adapter
also checks authenticated publisher authority on refresh and each invocation.
Player never enables publisher mode.

The flags above were checked against `pi --help` and the installed
**@earendil-works/pi-coding-agent 1.6.0** docs (`docs/cli.md`, resource and tool
selection; `docs/extensions.md`, dynamic tool loading and `before_agent_start`):

- `-e` loads this explicit extension even with `--no-extensions`, which disables
  discovery and builtin extensions.
- `--no-builtin-tools` disables builtin tools while retaining extension tools;
  `--tools 'spellkave_*'` further narrows the initial selection.
- `--no-mcp`, `--no-skills`, `--no-context-files`, and `--no-prompt-templates`
  disable those resource loaders. `--no-approve` ignores project-local files.
- `--model` accepts `provider/model`; no model is hard-coded by the extension.

Use these flags together. The extension sets the active roster exclusively and
blocks foreign tool calls, but it does not sandbox pi's interactive shell or
replace pi's trust policy. Never automatically approve a trust prompt; ask the
owner/parent if one appears. Other pi distributions must support the same flags.

## Headed vega panes

Set `PLAYER_BRIEF` and `DM_BRIEF` to your own brief files. Keep briefs free of
bearer values. Use the same extension and model variables as above:

```sh
direnv exec . vega mux spawn pi-player --kind pi --headed --no-parent --cwd "$PWD" --prompt-file "$PLAYER_BRIEF" -- --model "$MODEL" -e "$PLAYER_EXTENSION" --sk-profile player --no-approve --no-builtin-tools --no-extensions --no-mcp --no-skills --no-context-files --no-prompt-templates --tools 'spellkave_*'
direnv exec . vega mux spawn pi-dm --kind pi --headed --no-parent --cwd "$PWD" --prompt-file "$DM_BRIEF" -- --model "$MODEL" -e "$DM_EXTENSION" --sk-profile dm --no-approve --no-builtin-tools --no-extensions --no-mcp --no-skills --no-context-files --no-prompt-templates --tools 'spellkave_*'
```

For explicit local publisher mode, add `--sk-local-publisher` after `--` on the
DM spawn line. Headed mode leaves the owner in control of the conversation.

## Profiles, refusal, and measurements

`--sk-profile` selects the same persona TOML and credential reference as
`sk --profile`; a selected profile wins over unrelated environment credentials.
Credential files remain host-side and are never included in status messages,
tool schemas, metrics, or config output. There is no config-dump command.
`SPELLKAVE_HOME` and the normal XDG roots work as in `sk`.

Without `--sk-profile`, PLAYER follows `sk`'s environment fast path
(`SPELLKAVE_URL`, `SPELLKAVE_DB`, `SPELLKAVE_ACTOR`), then its last-used/app-default
profile chain. DM follows explicit profile, environment world, then the current
worktree context selected by `sk config use-context`. Environment-only credentials
follow `SPELLKAVE_CONNECT_TOKEN`, the selected world's client credential, and
the SpacetimeDB config-path credential; profile credentials use their own reference
or the normal login fallback. Connection and credential errors expose a fixed
recovery message rather than private parser or transport details.

A player with no selected profile/body starts with **zero tools** and says
"No player seat exists." Ask the owner to provision the selected profile and
controlled body, then send another message. Profile/session setup retries before
each turn until successful, and pi 1.6.0 supports registering tools in that same
session. There is no seat minting or privilege grant tool. Once open, the extension
holds one active connection and refreshes the caller's live roster before every
turn and tool invocation. For credentials without a bearer expiry, it replaces
the one-hour local connection lease when the next turn or tool call arrives within
30 seconds of expiry, or after an idle gap past expiry. The same turn continues
with freshly authorized tools; no extra owner message is required. Author scratch
and metrics sequence survive lease replacement. A dispatched operation is never
replayed automatically, even if its receipt fails.

A bearer expiry remains a hard limit: reconnecting does not extend it. Expired
credentials, failed lease reconnections, invalid credentials and connection
timeouts have fixed cause-specific status messages; raw profile and transport
errors remain private. Restart pi to switch an already-connected profile or
credential. Shutdown closes both adapter and world.

Player world-event replies retain the **8-second reply window cap**. This caps
bundled reply collection, not every world mutation or connection attempt.
DM author scratch is held in memory for the session, as with caller authoring;
this extension does not save the private harness's scratch versions, findings,
response transcripts, or process inventory. Pi retains its normal session log.

Measurements are off by default. Add `--sk-metrics "$METRICS_FILE"` with an
explicit private file destination whose parent already exists. The existing
0600, non-symlink JSONL sink records tool names, sequence, input/result character
counts, estimated tokens, and failure booleans only. Estimates are sizes divided
by four, rounded up, not provider billing. See the adapter guide for details.

## Package and validation

The extensions live in the host's existing Node-only `pi-tools` area to reuse
its connection and authority lifetimes without a new workspace package or pi
runtime dependency. The browser-safe root does not import them. Host is already
in `scripts/lib/sdk-npm-packages.mjs`, so the exports are included in its normal
release tarball without changing the publish list. This change itself does not
publish a package.

Offline checks use fake pi/session/world ports; no world node or live suite:

```sh
direnv exec . pnpm --filter @spellkave/host exec vitest run src/pi-tools/__tests__
direnv exec . pnpm --filter @spellkave/host typecheck
```
