---
title: "Run a player agent or DM agent in pi"
summary: "sk agent player and sk agent dm start a pi agent on a normal sk profile, headed or headless, with optional time, turn and token limits."
kind: guide
audience: [author, player]
tags: [agents, agent-player, agent-dm, pi, headless]
---

# Run a player agent or DM agent in pi

The host package provides two ready-to-load pi extensions:
`@spellkave/host/pi-tools/player` and `@spellkave/host/pi-tools/dm`.
They compose the [caller adapter](https://github.com/b4mad-technologies/sk-sdk/blob/main/packages/spellkave-host/src/pi-tools/README.md)
and the normal `sk` profile/credential readers. No Python, generated extension,
embedded SDK path, or bearer in a prompt is needed.

## Start with sk agent

Use [Get your world](first-life.md#0-get-your-world) to register a hosted
world and check owner access. Manage the world from the CLI. The agents
do not offer world registration or reset as tools.

Install the Spellkave CLI with its matching host package and install
**@earendil-works/pi-coding-agent**. Configure model authentication in
pi. Replace the profile names below with your world profiles and choose
the command for your role. The player needs a held seat. Use the owner
command to start the DM in an empty world.

```sh
MODEL='provider/model'
sk config get-contexts
sk agent player <player-profile> --model "$MODEL"
sk agent dm <author-profile> --model "$MODEL" --owner
```

If the operator already provisioned a DM presence with its own grants,
use that profile without `--owner`.

`sk agent <dm|player> [<profile>] [--model <provider/model>] [--owner]
[--print-command] [-- <extra pi args>]` resolves the extension from the installed
`@spellkave/host` package. `--profile <name>` is equivalent to the positional
profile. Omit the profile to keep the extension's normal resolution below;
omit the model to keep pi's normal model selection.

`SK_PI_BINARY` selects one pi executable path or name, without arguments;
otherwise the OS resolves `pi` normally. See the
[CLI environment reference](https://sdk.docs.spellkave.com/docs/reference/cli/commands#environment).
`--print-command` prints the exact shell-quoted command without starting pi or
reading credentials. Extra pi arguments are appended after `--`, for example:

```sh
sk agent player player --print-command -- --thinking high
```

Arguments that add extensions, change tool selection, enable disabled resources
or trust, override the role/profile, or pass credentials are usage errors (exit 1).
This includes `-e`/`--extension`, `-t`/`--tools`, `-a`/`--approve`, `--skill`, and
`--prompt-template`. Keep authentication in managed credential files or the
environment. Pi inherits the terminal; `sk` returns its exit code. The first
Ctrl-C reaches pi, with cancellation handled by sk's shared invocation lifetime;
a second interrupt forces sk to exit 130.

For SDK checkout development, prepare dependencies with
`direnv exec . pnpm install --frozen-lockfile` and
`direnv exec . pnpm prepare:corpus`, then prefix commands with `direnv exec .`.

## Tester: can a new user do it with sk alone?

`sk agent tester` starts a fresh pi agent that is told to learn from `sk help`
and `sk docs`. It takes no profile: `sk agent` passes it no world or credential,
and removes the `SPELLKAVE_URL`, `DB`, `ACTOR`, token and session variables from
its environment. Your saved `sk` configuration still applies.

| Cut | Tools |
| --- | --- |
| `--cut strict` (default) | one tool, `sk`: runs one sk command from an argv array, without a shell |
| `--cut wide` | pi's built-in read, bash, edit and write tools, plus `sk` |

Neither cut loads your own extensions, MCP servers, skills, context files,
prompt templates or system prompt files. The `sk` tool runs the same CLI that
started the agent, and it cannot start another agent. **Neither cut is a
sandbox:** the agent runs under your account, and sk commands can write files,
change configuration and start processes.

## Headless run

```sh
printf '%s\n' 'Find out how to create a first world and report the steps.' > brief.md
sk agent tester --headless --brief brief.md --model "$MODEL" --transcript run.jsonl
```

pi runs once without the terminal UI (`--print --mode json --no-session`) with the
brief file as its prompt. The JSON event stream goes to `--transcript` (a new,
owner-readable file) or to stdout. `sk` returns pi's exit code. In JSON mode pi
can exit 0 after a failed model call, so check the transcript, or better the
resulting state. `--headless` also works for `dm` and `player`, with the same
lock-down flags.

### Bound a headless run

```sh
sk agent player <player-profile> --headless --brief brief.md --model "$MODEL" \
  --transcript run.jsonl --max-seconds 900 --max-turns 20 --max-tokens 200000
```

| Limit | When `sk` checks it |
|---|---|
| `--max-seconds <n>` | Always: at that wall-clock time, also inside a turn, for example while a tool hangs or the model does not answer. At most 2147483 (about 24 days). |
| `--max-turns <n>` | When pi starts a turn after `n` completed turns. |
| `--max-tokens <n>` | When pi starts a turn after the tokens the provider reported for pi's answers reached `n`. Requires `--max-turns`. |

Turns and tokens are checked between turns, seconds always. When pi starts
a turn past a limit, it may already have sent that turn's model request, so
the provider can see one request more than the limit. Tokens of that request,
and of pi's context compaction, are not counted. If a finished turn reports no
token usage, `sk` warns once on stderr and adds a
`{"type":"sk_warning","warning":"no_token_usage"}` line; `--max-turns` and
`--max-seconds` still apply.

At a limit `sk` sends SIGTERM to pi's process group, then SIGKILL after 5
seconds, and SIGKILL to the group once more when pi is gone; it exits with
code 4. A tool running in the foreground stops with pi. A background job a tool
left behind can survive, because pi starts each shell command in a process
group of its own. A SIGINT, SIGTERM or SIGHUP to `sk` goes to pi's group with
the same 5-second SIGKILL deadline. pi can exit 4 by
itself, so the proof of a stop is the final
`{"type":"sk_limit"}` line with the limit, the turns, the tokens and the
seconds. `sk` also stops pi and exits 1 when it can no longer write the
output, for example when the reader of stdout went away.

The limits end pi, not everything around it: `--max-turns` alone does not end
a turn that hangs, background jobs a tool left behind can keep running, `sk`
waits as long as the reader of its stdout stalls, and nothing is enforced any
more once `sk` itself was killed with SIGKILL. A second Ctrl-C makes `sk` exit
130 at once; it sends SIGKILL to pi's group first, so pi does not outlive it.

When pi exits on its own, `sk` reads what is left on the pipe and finishes
once it has been quiet for half a second. 5 seconds after pi's exit at the
latest, `sk` stops reading pi's stdout, so a leftover process that keeps
writing cannot keep it alive. `sk` then gives its own output at most 5
seconds more to reach its reader; a reader still behind after that loses the
rest. Such a run keeps pi's exit code; a `--max-seconds` deadline that falls
into this time does not turn it into a stop. A SIGINT, SIGTERM or SIGHUP
after pi's exit ends this at once. If the reader goes away before it has
everything, `sk` exits 1, also after pi exited.

`sk` passes pi's output through byte for byte. pi's first line, its session
header, stays first; a `{"type":"sk_limits"}` line with the limits follows
it. Every line `sk` adds is one JSON object on a line of its own; if pi's last
line has no newline, `sk` adds one before its final line.

A stop leaves the world as a normal end does. pi closes its world connection on
SIGTERM; after SIGKILL the connection simply drops. The run neither claims nor
releases a seat, so the seat stays as it was before the run.

## What it runs: plain pi

These complete interactive lines show the underlying flags. From an SDK checkout,
resolve the same installed package exports (no source-tree paths are required):

```sh
MODEL='provider/model'
PLAYER_EXTENSION="$(direnv exec . pnpm --filter @spellkave/cli exec node -p "require.resolve('@spellkave/host/pi-tools/player')")"
DM_EXTENSION="$(direnv exec . pnpm --filter @spellkave/cli exec node -p "require.resolve('@spellkave/host/pi-tools/dm')")"
direnv exec . pi -e "$PLAYER_EXTENSION" --sk-profile player --no-approve --no-builtin-tools --no-extensions --no-mcp --no-skills --no-context-files --no-prompt-templates --tools 'spellkave_*' --model "$MODEL"
direnv exec . pi -e "$DM_EXTENSION" --sk-profile dm --no-approve --no-builtin-tools --no-extensions --no-mcp --no-skills --no-context-files --no-prompt-templates --tools 'spellkave_*' --model "$MODEL"
```

The DM line uses an existing caller-owned author presence and its live grants.
For authoring without a presence, explicitly add `--sk-owner` to the DM line
and choose a publisher or assigned-owner profile for the hosted world. The
launcher checks authority before starting Pi and exits 1 on refusal. The Pi
adapter rechecks world-admin authority on refresh and each invocation. Player
never enables owner mode.

`sk agent dm <profile> --owner` unlocks the full author roster for the publisher
or assigned world owner. If the world refuses access, ask the operator
to check the account and owner assignment.

An owner who is not the publisher still reads caller-scoped views. Authoring
writes use the same server-admitted reducers across CLI, MCP and Pi. Inspection
and exploration keep their scope and coverage markers; an author roster does
not promise complete world visibility. Applyset comparisons use scoped snapshots
for owners, and still refuse unchecked writes or entity prune that requires
publisher closure. Applyset memory comes from the server's operator views; if
those views do not admit the identity, it remains unavailable. Inline authoring
can proceed without that memory. These limits apply on all three surfaces.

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

For explicit owner mode, add `--sk-owner` after `--` on the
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

The model receives a short Spellkave DM/world-author or player preamble, the
active tool list, and its tool guidelines. Pi coding-assistant and Pi documentation
sections are omitted. Setup errors name the selected profile and a safe reason;
use `sk config get-contexts` to find the intended profile.

## AUTHOR tools on demand

`sk agent dm` starts with the `core` tool group plus `spellkave_load_tools`
(`on-demand`). Use `sk agent dm --tool-loading all` for every authorized AUTHOR
tool, or persist `author.tool-loading` with `sk config set --project` or
`--global`. `SPELLKAVE_AUTHOR_TOOL_LOADING` overrides config; the CLI flag wins.
The launcher passes either mode explicitly to Pi. Loading the DM extension
directly in Pi still defaults to `all`; add `--sk-tool-loading on-demand` or set
the environment variable to opt in there (the Pi flag wins).

That loader names each
other group and its tools; the model calls it with `groups` to add them, and
they stay for the rest of the session, across lease renewals. A load
re-resolves the caller's authority first and adds only the tools it offers; each
loaded group is appended after the tools already active, and the loader stays
listed. Until a group is loaded, its tools are not active; if a call to one still
reaches the extension, it is blocked with the group's name and the loader call
to make. The player extension always offers its full authorized roster and
ignores AUTHOR loading configuration. The loaded groups are not saved in pi's session: a resumed or forked
session starts with `core` again.

## Package and validation

Other launchers can import the pure `buildAgentArgv` from `@spellkave/cli`.
It accepts a role, resolved extension path, optional profile/model/owner mode
mode, and extra arguments; it returns pi arguments and applies the same refusal
rules without reading profiles, credentials, or environment. The companion
`resolveAgentExtension` resolves host package exports from the CLI installation.
The builder lives in the CLI package because it defines launcher policy and
needs no pi runtime dependency or change to the host's browser-safe exports.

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

<a id="manual-dm-orientation-benchmark"></a>

Maintainers can [benchmark DM orientation](https://sdk.docs.spellkave.com/docs/maintainers/packed-cli#manual-dm-orientation-benchmark)
in a disposable development world.
