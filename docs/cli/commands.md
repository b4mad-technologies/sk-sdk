# `sk` — the registry-driven Spellkave CLI

`sk` is a command-line surface over the shared role contracts and their
session/authoring implementations — the same contracts an in-process agent
host (the Pi extension) binds directly. Registry tool commands, flags, and
schema-derived help come from that registry at runtime. Adding a tool to the
registry makes it callable from `sk` without edits in this package
(`src/__tests__/registry-parity.test.ts`). File commands and repository
maintenance commands are declared separately in `src/cli.ts`.

Agents: `sk skill path` locates the packaged discovery skill. It routes to
the CLI-owned workflow guide (`sk docs cli/workflows`) and focused task guides
such as `sk docs find-an-authoring-pattern`. The same corpus serves MCP docs;
help supplies product knowledge and does not confer world authority.

## Choose a task

- [Configure defaults, credentials and plugins](configure.md)
- [Author, inspect and apply content](author.md)
- [Play through a session](play.md)
- [Choose output and read exit codes](output.md)
- [Command and flag reference](../reference/cli/commands.md) is generated from current help.
- [Installed CLI workflows](../guides/run-and-test/cli-workflows.md) shows the authoring loop.
- [Installed-candidate evidence](../maintainers/installed-cli-evidence.md) records a historical tested artifact.

## What `sk` is for

Two audiences, two registries, one CLI:

| Facing | What it is | Connection | Examples |
|---|---|---|---|
| **AUTHOR** | edit a world's content off a manifest — place entities and actors, define capabilities, write rows, evaluate DSL formulas offline, validate/lint/render TOML | offline by default; `apply_manifest_delta` needs a flush destination and `export` a live connection | `sk query`, `sk eval`, `sk place_entity`, `sk define_capability`, `sk validate`, `sk patch` |
| **PLAYER** | perceive and act as one connected in-world actor — see the scene, check inventory, take an affordance action, react | always connected, through a background session daemon | `sk scene`, `sk move`, `sk inventory`, `sk react_option` |

Run `sk list` for the registry, `sk help` for a summary of both halves, and
`sk help <tool>` for one tool's schema-derived flags. Plugin command groups
(see [Plugins](configure.md#plugins)) appear in the same listing with their full path.
`sk tool <registry-name>` is the explicit form of any registry tool. Results render as
width-aware Markdown when stdout is an interactive terminal and remain
canonical JSONL when redirected or piped; `sk explore` answers in TOON unless told
otherwise. `--format human|jsonl|toon` makes the choice explicit (see [Output](output.md)).

`sk inspect`, `sk validate`, `sk lint`, and `sk map-inspect` use the effective
`author.target` and its complete include closure when no manifest path is
given. Pass an explicit `manifest.toml` to read a different file without
changing configuration; add `--bundle` there when its includes belong in the
result. Human results end with contextual next commands, while empty session
and map states explain how to create the missing state.

When `--bundle --dep <manifest.toml>` combines bundles, only the selected root's
metadata enters the flattened validation document. Each dependency's complete
root metadata tree and each include's metadata stay local to their source file;
they do not overwrite the selected root's documentation. Metadata attachments
remain catalog rows. The bundle reader retains original root text and pairs
include metadata with its declared path (`src/__tests__/bundle.test.ts`).

`sk inspect` is also the human exploration path from overview to detail. Its
overview shows the exact key beside every populated row kind; feed that key
back into `sk inspect --kind <row-kind>` to list rows, then add `--id <row-id>`
to inspect one row and its references. The registry-level `sk query` command
remains available for agents, scripts, and compatibility, but people do not
need to switch command vocabularies while exploring.

`sk explore` finds and inspects rows of one world source, read-only:

```bash
sk explore summary                     # collections, coverage and row counts from one source
sk explore search loft                 # with `[author] target` set in .spellkave/config.toml
sk --target ./adventure.manifest.toml explore search loft
sk explore search inn --kind place_nodes --field description
sk explore detail <kind> <key> --source-id <id>      # <kind> <key> as in `sk get`
sk explore neighbors|references <kind> <key> --source-id <id> [--direction inbound]
sk explore field <kind> <key> <field> --source-id <id> [--offset n]
```

`summary` reports all three collections from the same snapshot. Complete collections
carry totals and populated row-kind counts; an incomplete collection has an unknown
total (`null` in TOON) and no kind counts. An actor row and its entity body can describe
the same being. The summary links to `sk docs playable-seats`: authored inventory does
not establish current live seat availability. Explicit `--help` and `sk help` print
plain text on stdout in every output mode; stderr remains diagnostic output.

For an edit-impact check, find the definition, run `explore references` with
`--direction inbound` and follow the returned instance detail and neighbors commands.
Each hop keeps its source binding and coverage. This is a one-hop reference check,
not a guarantee of all transitive effects of changing a rule.

The source is `--source local|workspace|live`; the default is `local` when a `--target`
is set and the connected world otherwise. Sources are never unioned. List flags repeat
(`--field a --field b`, `--tag x --tag y`). A reference needs the `source_id` of the
answer that returned it, so run the commands an answer prints under `next` exactly as
printed: each is one complete line carrying the source, the `--source-id`, the
reference and the global flags you passed (`--target`, `--fixtures-root`, `--workspace`,
`--profile`); with those set in `.spellkave/config.toml` the lines carry none. `recovery`
is printed the same way.

`sk explore` answers in [TOON](https://toonformat.dev) by default, on a terminal and in a
pipe. A search is a first look: it returns the best five matches (`--limit` up to 100 sets
another page size), ranked by the label (equals the text, starts with it, contains it, then
rows that only mention it elsewhere; equal ranks keep their stable key order), with the
`total`, a `more` line and the `next` commands that page on or widen the page:

```text
total: 7
more: showing 5 of 7; the next commands show more
items[5]{kind,key,label,context}:
  place_nodes,kavemouth/inn/bar,Bar,place_graphs kavemouth/inn
  place_nodes,kavemouth/deep_tomb/warden_gate,Warden Gate,place_graphs kavemouth/deep_tomb
  ...
next[2]{command}:
  sk explore search bar --source local --source-id cc389a60e78b09bd --cursor eyJ2IjoxLC...
  sk explore search bar --source local --source-id cc389a60e78b09bd --limit 20
```

Every successful answer and exploration refusal prints `completeness`. The `source`, `source_id`, `world` and `coverage` lines are printed only when
they matter: the answer is from a source other than the one you would get without
`--source`, or a family the search reads is not complete (then `coverage` names it and
`total` is left out). A search for places never warns about incomplete definitions. Every
printed `next` command carries `--source` and `--source-id`, so a follow-up never reads
another world. A reference follow-up looks like this:

```text
completeness: complete
total: 1
items[1]{kind,key,label,context}:
  place_nodes,town/a,Straße,place_graphs town/town
next[2]{command}:
  sk explore detail place_nodes town/a --bundle town --source local --source-id cc389a60e78b09bd
  sk explore neighbors place_nodes town/a --bundle town --source local --source-id cc389a60e78b09bd
```

An empty search names its scope, for example `items: 0 matches in places; complete for this scope only`,
and offers searches of the other collections when no kind or container restricts it.
These follow-ups preserve text, bundle, tags and source; they do not count or read the other collections until run.
An unreadable
source is one `error:` block with `reason`, `error_class`, `cause` and `hint`. Choose the
form with `--format toon|jsonl|human` before `explore` (an explicit `--format` always
wins; every other command keeps its default). `--format jsonl` prints the canonical JSON
record (always with the full `source` and `completeness`), which also carries the stored relationship keys and every reference's bundle. A source that cannot be read (a
missing `--target`, a missing `depends_on` bundle) answers `source_unreadable` with the
cause and the flag to fix it; it is not retried. Dependencies are looked up as
`<fixtures-root>/<bundle_id>/manifest.toml`.

`sk query --json '{"explore":{...}}'` takes the same request as JSON and stays the
form for scripts and MCP; the verbs build exactly that request. Changed files
invalidate cursors. Definitions and placed instances are separate collections, and
descriptive matches require explicit selection before placement. Live exploration
reads through the caller-scoped reader and never falls back to a publisher read; this
file path does not certify installed/hosted placement, live privacy or calibrated
journey cost. Read `error_class` and recovery hints alongside the exit code.

A bare `sk` is a successful quick-start screen rather than a usage error. It
starts with `docs onramp` and the topic-bundled `docs` index, then points humans
at `inspect`, `validate`, `list`, and the full help without front-loading every
global option. It also makes the output contract explicit: `--format human` for
readable terminal output, `--format jsonl` for agents and scripts (`--format toon` for
the compact text form), and automatic
TTY/pipe detection when neither is selected. Before the commands, a local-only
current-context summary shows the author workspace, configured local target and
default bundle used for writes, the source of each setting, plus any connected
PLAYER session; it never creates a connection merely to render the quick start.
Project-local `.spellkave/config.toml` is **gitignored** (personal target/
workspace). Copy `.spellkave/config.example.toml` or set values globally under
XDG (`sk config set --global …`). Without either, pass an explicit manifest
path or configure a target before path-less `map-inspect` / `inspect`.

`docs` declares its exact-doc parameter as a registry-owned positional
affordance, so these are equivalent:

```bash
sk docs onramp
sk docs --doc onramp
```

The bare `sk docs` index is grouped from general to specific—Start here, Guides,
Reference, Troubleshooting, Worked examples—and alphabetical within each topic.
It ends with copyable examples for exact lookup and free-text search.

## Invocation

```bash
sk [global options] <tool> [--flag value ...]
sk [global options] <tool> --json '{"param": "value"}'
sk <file command> <manifest.toml> [...]
sk explain role dm             authored role capabilities and bundle contributions
sk explain capability frontier.pace_time --target live
sk explain extent-kind place_graph --human
sk eval <expr> [--kind predicate|int|text] [--facts <json>] [--dice <faces...>]
sk session list                session-daemon inventory
sk session stop [--all | <hash-or-socket>]   stop one or every session daemon
sk events --drain              drain pending world-push events for this binding
sk config show                effective defaults and their sources
sk config path                project and global config locations
sk config set --project <key> <value>
sk config unset --project <key>     (or --global) drop a value; the next layer applies
sk config get-contexts        profiles to author against; marks this worktree's current one
sk config use-context <name>  select the world --live (and later diff/apply) uses here
sk config current-context     the selected context, or none
sk config view                the world connection the author path uses now, and why
sk skill path                  print the absolute path to this package's SKILL.md
sk list                        tool registry
sk help [<tool|command>]       this text, or one tool's schema-derived flags
```

Global options precede the command; command-specific flags follow it. See the
[generated global options](../reference/cli/commands.md#global-options) for their current names and defaults.

## Environment variables reference

| Variable | Used by | Meaning |
|---|---|---|
| `SPELLKAVE_URL` | `--live`, PLAYER | world connection URL — required unless `--profile` (or, for `--live`, the current context) supplies one; beats the current context with a stderr warning |
| `SPELLKAVE_DB` | `--live`, PLAYER | database name (default `spellkave-dev`) |
| `SPELLKAVE_ACTOR` | PLAYER | connected actor id, when not given via `--actor`/`--profile` |
| `SPELLKAVE_CONNECT_TOKEN` | `--live`, PLAYER | explicit token override for environment-resolved connections and local-node credential discovery; other profiles resolve their own reference |
| `SPACETIME_CONFIG_PATH` | `--live`, PLAYER | path to a `spacetimedb_token`-carrying TOML file for environment/local-node credential lookup |
| `SPELLKAVE_AUTHOR_WORKSPACE` | AUTHOR | see [scratch settings](configure.md#local-authoring-defaults) |
| `SPELLKAVE_AUTHOR_LOCAL_TARGET` | AUTHOR | see [local targets](configure.md#local-authoring-defaults) |
| `SPELLKAVE_AUTHOR_BUNDLE` | AUTHOR write verbs | see [bundle defaults](configure.md#local-authoring-defaults) |
| `SPELLKAVE_LIVE_DELTA_JOURNAL` | `--live apply_manifest_delta` | `0` switches the delta journal off (default on: the applied TOML as `.local/live-deltas/NNN-<utc>.toml` plus a line in `journal.jsonl`, failures included) |
| `SPELLKAVE_LIVE_DELTA_JOURNAL_DIR` | `--live apply_manifest_delta` | journal directory (default `.local/live-deltas` under the cwd) |
| `SK_EXTERNAL_DIFF` | `sk diff -k` | program run on two directories of live and file row values instead of the built-in unified diff (like `KUBECTL_EXTERNAL_DIFF`) |
| `SPELLKAVE_HOME` | profiles, session runtime state | overrides the whole XDG root (`$SPELLKAVE_HOME/{config,state,cache}`) instead of the platform default |
| `SPELLKAVE_RUN_EVENTS` | PLAYER (session daemon) | `off\|jsonl\|otlp\|jsonl+otlp` — observability master switch, default `jsonl`; captured at daemon **spawn** time, so changing it needs `sk session stop` + the next call respawning |
| `SPELLKAVE_AGENT_OBS_OTLP_ENDPOINT` | PLAYER (session daemon), OTLP export modes | OTLP logs endpoint for run-event export |
| `SPELLKAVE_SESSION_IDLE_TIMEOUT_MS` | PLAYER (session daemon) | override the daemon's idle-shutdown timeout (default 10 minutes); read at daemon **spawn** time from whatever is exported when `sk` first spawns it |
| `CAMPAIGN_ARTIFACTS_ROOT` | PLAYER (session daemon) | when set, JSONL run-events land under `<root>/experiments/sk-daemon/runs/<run-id>/agent-run-events.jsonl` instead of the daemon's own runtime dir |
| `XDG_RUNTIME_DIR` | PLAYER (session daemon) | session-daemon socket/log runtime root (`$XDG_RUNTIME_DIR/spellkave/`); falls back to `~/.spellkave/run/` when unset |

## Observability

The PLAYER session daemon emits `agent-run-events/v1` events for its own
lifetime — one run per daemon session (spawn through shutdown or idle
timeout), one `tool_call` event per dispatched `invoke` frame — plus
reducer-attempt tracing through the same seam the pi-hosted extension uses.
Controlled entirely by `$SPELLKAVE_RUN_EVENTS` (see the env table above);
`sk session list`'s `status` frame reports the active mode for a running
daemon, so ambient observability configuration is never invisible.

AUTHOR-side `sk` invocations (offline or `--live`) are not actor runs and
emit no run events — the observability surface here is specifically the
PLAYER session daemon's lifetime.
