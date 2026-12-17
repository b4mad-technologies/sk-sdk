---
title: "From an empty world to DM and player agents"
summary: "Start here: from an empty world, let a DM agent author a place, then let a player agent act in it."
kind: tutorial
tags: [getting-started, agents]
audience: author
tutorial_id: first-world
tutorial_requires: [sk, pi, pi-model, world-backend]
tutorial_check: sk tutorial check first-world <author-profile>
---

# From an empty world to DM and player agents

For a small, direct CLI exercise with separate author, player and observer
paths, continue to [First Life, chapter 1: The first meal](first-meal.md).
One cell feeds once and refuses a second meal; no agent or model is required.

If the world has content but the player sees nothing, use
[the empty scene diagnosis](https://sdk.docs.spellkave.com/packages/spellkave-author-tools/docs/empty-player-scene)
to distinguish missing seats, unreadable inventory and missing actor positions.

Requires Node.js 24.22.1 or later in the Node 24 series.

Use a local or hosted world; the same profiles and agent commands work with
both. This walkthrough uses “workshop” for the content bundle and
`workshop/hero` for the player's authored body. Replace `<author-profile>`
with your operator/author profile name in the commands below. Choose a unique
`<world-name>` and `<player-profile>` for this run; keep using those same names
through cleanup. Existing profile names are refused, so do not reuse a previous
run's player profile.

## 1. Install sk

Install for your user on Linux or macOS; no root access is needed:

```sh
npm install --global --prefix "$HOME/.local" @spellkave/cli@latest
export PATH="$HOME/.local/bin:$PATH"
sk --help
```

Add the PATH line to `~/.bashrc` (Bash) or `~/.zshrc` (Zsh) for future terminals.
Use the same install command to update. [Install sk](https://sdk.docs.spellkave.com/docs/cli/configure#install-sk)
also covers mise, project installs and npm's
[install-script warnings](https://sdk.docs.spellkave.com/docs/cli/configure#npm-install-script-warnings).
For a project dependency, replace `sk` below with `npm exec -- sk`.
Install pi and configure model authentication as described in
[Start a player or DM in pi](https://sdk.docs.spellkave.com/docs/guides/run-and-test/pi-roles).
Replace `provider/model` below with your configured model.

## 2. Get a world and an operator/author profile

Choose one backend:

| Local world | Hosted world |
| --- | --- |
| Register @spellkave/world-node using the commands below, then start and publish an empty world. Publishing creates an AUTHOR profile; use the name reported by your world plugin. List profiles with `sk config get-contexts`. | Ask the operator for the exact database name and owner assignment. Run `sk login`, then `sk world add <database>`; use the resulting profile with `--owner`. No local world plugin is required. An explicit publisher credential can still use `create-author` below. |

Local plugin registration: use a manifest that registers the installed
@spellkave/world-node plugin (version >= 4.3.0) under the `node` group. The CLI does not bundle
this external plugin. Obtain its manifest and prerequisites from your world
plugin's installation instructions; see also
[Register a sibling plugin](https://sdk.docs.spellkave.com/docs/maintainers/packed-cli#register-a-sibling-plugin).
Replace the manifest path below. From the project directory you will use for
this walkthrough, register it for **this project** first:

```sh
sk config set --project plugins.manifest /absolute/path/to/package.json
sk plugin list
sk help node
sk node start <world-name>
sk node publish <world-name>
sk node status <world-name>
```

Run later commands from the same project directory. For an intentional
installation-wide default instead, use
`sk config set --global plugins.manifest /absolute/path/to/package.json`.
An explicit `SPELLKAVE_PLUGIN_MANIFEST` environment override takes precedence;
check `sk plugin list` to confirm the loaded manifest.

Let start and publish finish before continuing: the first run waits for node
readiness and an initial module build. Budget a few minutes on a cold machine
(longer if dependencies must download); cached builds are faster. Start waits
for the node's HTTP ping, which alone does not mean the world is published.
Publish reports `Built ... module` and `Published ... module; SQL ready (HTTP 200)`
for the modules. Continue after publish succeeds and status reports
`state: ready` and `ready: true` (shown as State and Ready in text output).
If publish immediately after start fails with a connection error, wait until
`sk node status <world-name>` reports ready, then retry
`sk node publish <world-name>`.
Find **Profile → Name** in the publish output and copy its **Value** as
`<author-profile>` below. For example, publishing a placeholder world named
`example` can report this table (paths omitted):

```text
Profile

Field           | Value
Name            | world-example
Path            | …
Credential File | …
Publisher Ready | true
```

In this example, copy `world-example`, not the world name, a file path or
`true`. Always use the name your plugin actually reports; other plugins may
choose different profile names. You do not need to scan `sk config get-contexts`
to find it.

For a hosted owner profile, ask the operator for the exact database name and
owner assignment, then choose the author profile name:

```sh
sk login
sk world add <database> --profile <author-profile>
sk world list
```

The add output reports owner / publisher / neither. If it reports neither,
ask the operator to assign your signed-in identity as the owner. Use `--owner`
when starting the DM below.

If the operator instead supplied an explicit publisher credential, record it
as a profile (replace the URL, database and credential path):

```sh
sk config create-author <author-profile> \
  --url https://your-world.example --db your-world \
  --credential-file /absolute/path/operator.token
```

`create-author` records credentials; it does not grant authority or create an
author presence. For the normal DM path, the operator must also provision a
caller-owned author presence, its live grants and the profile's `in_world_self`;
there is no presence-bootstrap option on `create-author` today. See
[Configuration](https://sdk.docs.spellkave.com/docs/cli/configure) and [Create a player persona](https://sdk.docs.spellkave.com/docs/cli/create-persona).

## 3. Start the DM agent

For an interactive run, preview the command, then start pi with your prepared
author profile. Automated readers should skip these launches and use the
headless DM command with the brief in step 4:

```sh
sk agent dm <author-profile> --model provider/model --print-command
sk agent dm <author-profile> --model provider/model
```

For an **empty world**, use its publisher or assigned-owner profile and add
`--owner` to both lines; this bootstraps authoring without an existing author
presence. Also add it to the headless DM command below. Local and hosted worlds
both work; the world decides authority. `--local-publisher` is a deprecated
alias with the same semantics, removed next release.

In interactive pi, you can type the next prompt as soon as the input box is
available, even if the last log line still says “INFO Connecting to SpacetimeDB
WS...”. That line can remain on screen after connection; it is not a readiness
indicator. The extension checks its connection before each turn. An explicit
“Spellkave tools unavailable” message, “No player seat exists”, a connection
timeout, or a credential error is a failure to resolve before continuing.

## 4. Ask the DM to author a body

Give the DM this entire request:

> Read the packaged first-place recipe with your docs tool. Adapt its complete
> walking setup to bundle “workshop”, with start place `workshop/start`, a second
> place `workshop/path`, an exit in each direction and actor body `workshop/hero`
> at the start. In an empty world, define the bundle and spatial vocabulary first.
>
> Geometry alone is not playable. Define capability `workshop/walk`, a traversable
> niche, an outcome template with movement_descriptor “move” and outcome_bool true,
> and affordance template `workshop/step` using that niche, capability and outcome.
> Its predicate should require the body's walk capability. Add the bundle's
> movement_defaults row pointing to `workshop/step` with
> spellkave_set_movement_default, attach the niche to the edges as in first-place,
> and grant `workshop/walk` with spellkave_write_rows: bundle “workshop”, kind
> “actor_capabilities”, rows [{"actor_entity_key":"workshop/hero",
> "capability_id":"workshop/walk","source":"workshop"}]. Keep both exits
> inheriting that movement default. Put srd.player_character on the offered body.
>
> Apply everything to the live world. Read back the body's start location, claim
> tag and walk capability, the exits, their niche attachments and the movement
> default's affordance/outcome chain. Distinguish live readbacks from authored
> evidence where live fields are missing; report unavailable live checks explicitly.
> Fix missing pieces before reporting success.
> Tell me the body key and which exit the player should walk.

`spellkave_write_rows` supports the ordinary `actor_capabilities` grant without
binding a login. `spellkave_bind_actor` also supports capability grants, but
always writes an identity binding (default `$sender`); leave player binding to
step 5 when preparing this offered body.

The tag srd.player_character is the server's claim tag. A drawn exit without
an applicable movement affordance is refused with “missing_traversal_affordance”.
`sk docs first-place` serves the complete first-place AUTHOR recipe from the
installed CLI. It uses a bundle movement default rather than an affordance row
on every edge. See [Author content](https://sdk.docs.spellkave.com/docs/cli/author)
for the authoring workflow.

For an automated reader, put the entire DM request above in a UTF-8 file named
`dm-brief.md`, then run this **instead of** the interactive DM in step 3:

```sh
sk agent dm <author-profile> --model provider/model --headless --brief dm-brief.md --transcript dm-run.jsonl
```

For an empty world, add `--owner`. These are `sk agent` flags,
so keep them before any `--` separator. The brief must be non-empty and the
transcript must be a new file in an existing directory; choose new filenames
on a repeat run. The command returns after one pi run. Check the transcript
and resulting world state: pi can return exit 0 even after a failed model call.
See [Headless run](https://sdk.docs.spellkave.com/docs/guides/run-and-test/pi-roles#headless-run).

After the DM finishes, verify the authored offer with this command using the
same profile:

```sh
sk --profile <author-profile> explore summary --tag srd.player_character --source live
```

In the **Summary → instances → Tag counts** section, expect a row with
Tag srd.player_character and Count `1` for the one offered body. This confirms
an authored offer, not an already seated player. The same verification in JSON:

```sh
sk --profile <author-profile> --format json explore summary --tag srd.player_character --source live
```

In `summary`, find the entry whose `collection` is `"instances"`; its
`tag_counts` should include `{"tag":"srd.player_character","count":1}`.
A summary can show empty `items` (“Items: None”) and incomplete coverage with
reason `authored_entities_only` even when this count is 1. That is not a failure:
the summary reports counts for the admitted authored content, not an item list
or complete live seat state. A missing tag or count 0 means the DM must check
its live apply and the body's claim tag before continuing.

Before creating the player, also read the published walking policy:

```sh
sk --profile <author-profile> explore search --kind movement_defaults --bundle workshop --field affordance_template_id --field place_graph_id --source live
```

Expect an item with Affordance template id `workshop/step` and an empty Place
graph id for the bundle-wide default.
The JSON form is:

```sh
sk --profile <author-profile> --format json explore search --kind movement_defaults --bundle workshop --field affordance_template_id --field place_graph_id --source live
```

Expect an entry in `items` with `ref.kind` equal to “movement_defaults” and
`fields` containing `{"affordance_template_id":"workshop/step","place_graph_id":""}`.
An empty result does not confirm the policy was applied; ask the DM to repair it.
Together with the tag count above, this checks the authored offer and walking
policy before player creation. It does not prove current seat claimability or
that traversal will succeed.

### Read back the walking chain

In the DM's authoring session, call `spellkave_query` with these **arguments**
(one call per JSON object). Flat queries use `kind` and optionally `id`;
`operation` belongs inside `explore`, never at the top level:

```json
{"explore":{"operation":"search","kind":"affordance_templates","bundle":"workshop","fields":["niche_id","capability_id","outcome_template_id","predicate_source"],"source":"live"}}
```

Find `workshop/step` in `items`. Its `fields` should name the traversable niche,
`workshop/walk`, the outcome template and a predicate requiring that capability.
For a detail follow-up, use the returned `next` request with its `ref` and
`source_id`; the CLI prints the equivalent command under `next`.

Read the outcome with a **flat** query, replacing the id with the one just
returned:

```json
{"kind":"outcome_templates","id":"<outcome-template-id>","source":"live","refs":"none"}
```

Require `found: true`, `source: "live"` and `row.movement_descriptor: "move"`.
Flat mode includes scratch rows even with `source: "live"`; if the answer says
`source: "workspace"`, it is authored evidence, not a live readback.
Explore outcome detail omits movement fields, so use this flat form.

Current focused live readers cannot report the niche attachment on each edge,
`place_edges.inherit_movement_default`, or the outcome's authored
`outcome_bool = true` shorthand.
`spellkave_explain` explains vocabulary and API schemas, not these stored values.
Do not treat an omitted field or an empty attachment query as proof of absence.
Use the DM's authored manifest rows or write-call payloads for these checks:

| Check | Authored evidence to read |
| --- | --- |
| Niche on both exits | `spatial_niche_attachments` naming the affordance's `niche_id`, with an attachment for each edge or `place_edge_id = 0` (all edges), as in first-place. A node-only attachment is insufficient. |
| Both exits inherit | Each `place_edges` row has `inherit_movement_default = true`, or omits it to use the default. Neither may set it to false. |
| Successful movement outcome | The referenced `outcome_templates` row has `movement_descriptor = "move"` and `outcome_bool = true`. |

While still in the same DM session, these flat queries read the scratch rows
for the last two checks; inspect each returned `row`:

```json
{"kind":"place_edges","id":"workshop/start->workshop/path","source":"workspace","refs":"none"}
{"kind":"place_edges","id":"workshop/path->workshop/start","source":"workspace","refs":"none"}
{"kind":"outcome_templates","id":"<outcome-template-id>","source":"workspace","refs":"none"}
```

Use the actual edge keys returned by authoring if they differ. Scratch evidence
survives apply within that session, but is not proof of the published state.
For a **publisher** live readback of edge inheritance, export the bundle before
play (use a new output filename on repeat runs):

```sh
sk --profile <author-profile> --live export workshop --out walking-readback.toml
```

Check the export status and diagnostics, then find both `[[place_edges]]` rows
and require `inherit_movement_default = true` on each. Ordinary hosted author
grants cannot export. Export is not a substitute for the other authored checks:
it does not reconstruct `spatial_niche_attachments`, and `outcome_bool = true` is not
round-tripped. Keep the original attachment payloads and outcome row as evidence;
report these unavailable live readbacks explicitly. The player's accepted walk
in step 6 remains the end-to-end check.

The [query argument schema](https://github.com/b4mad-technologies/sk-sdk/blob/main/packages/spellkave-tool-contracts/schemas/spellkave_query.json)
and [live row mappings](https://github.com/b4mad-technologies/sk-sdk/blob/main/packages/spellkave-host/src/authoring/live-author-target.ts)
define these readback limits. The
[first-place contract test](https://github.com/b4mad-technologies/sk-sdk/blob/main/packages/spellkave-author-tools/src/__tests__/first-place.test.ts)
checks the authored niche/default/outcome chain, and the
[edge rewrite test](https://github.com/b4mad-technologies/sk-sdk/blob/main/packages/spellkave-author-tools/src/__tests__/place-actor-text.test.ts)
checks the inheritance flag.

## 5. Create the player

```sh
sk player create <player-profile> --body workshop/hero --operator-profile <author-profile>
```

The operator profile supplies the connection and authority to bind the body;
the command writes a separate player credential and profile. See
[Create a player persona](https://sdk.docs.spellkave.com/docs/cli/create-persona) for requirements and recovery.

## 6. Start the player agent

```sh
sk agent player <player-profile> --model provider/model --print-command
sk agent player <player-profile> --model provider/model
```

The same interactive input/readiness guidance from step 3 applies here.
Ask the player: “Look around and describe your surroundings, then walk the exit
from workshop/start to workshop/path. Report whether the move was accepted and
your resulting location.” Compare the scene's `node_id` and exits' `to_node_id`
with the DM's live place readbacks (for example, `workshop/start` →
`workshop/path`), and use those returned IDs in follow-up calls.
[Play through a CLI session](https://sdk.docs.spellkave.com/docs/cli/play) explains the
player loop and session management.

For headless play, save that player request in `player-brief.md` and run this
instead of the interactive player:

```sh
sk agent player <player-profile> --model provider/model --headless --brief player-brief.md --transcript player-run.jsonl
```

Use a new transcript filename on each run. Wait for the process to exit and
check its transcript for the surroundings and an accepted action; a model error
or a refused action is not successful play even if pi exits 0.

## 7. Save the content and stop

Export the live bundle as TOML before shutting down:

```sh
sk --profile <author-profile> --live export workshop --out workshop.toml
```

Export requires the **module publisher's credential**. If your hosted author
profile is not the publisher, ask the operator to export the bundle; ordinary
author grants do not enable this command. This is a live snapshot, which can
include play-time state, rather than a copy of the DM's in-memory scratch.

Exit both interactive pi agents to close their connections, or wait for both
headless commands to return. Pi owns these connections directly; it does not
require a CLI player daemon. If you also used the CLI player loop, stop only
this run's selected player session:

```sh
sk --profile <player-profile> session stop
```

`Status | stopped` means a running CLI daemon was stopped. `Status | stale`
means nothing was running at that session socket to stop; this is fine after
headless play, and can also occur after interactive pi exits. Do not use
`session stop --all` or select another run's profile.

Finally, stop only the local world you created in step 2, using the same project
configuration and world root:

```sh
sk node stop <world-name>
```

For a hosted world, follow the operator's shutdown policy.
