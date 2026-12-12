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

Use a local or hosted world; the same profiles and agent commands work with
both. This walkthrough uses “workshop” for the content bundle and
`workshop/hero` for the player's authored body. Replace `<author-profile>`
with your operator/author profile name in the commands below.

## 1. Install sk

Follow [Install sk from a checkout](https://sdk-docs.spellkave.com/docs/cli/configure#install-sk-from-a-checkout);
the npm package comes with the first release. Install pi and configure model
authentication as described in [Start a player or DM in pi](https://sdk-docs.spellkave.com/docs/guides/run-and-test/pi-roles).
Replace `provider/model` below with your configured model.

## 2. Get a world and an operator/author profile

Choose one backend:

| Local world | Hosted world |
| --- | --- |
| Register your world plugin using the commands below, then follow **your world plugin's documentation** to start and publish an empty world. Publishing creates an AUTHOR profile; use the name reported by your world plugin. List profiles with `sk config get-contexts`. | Ask the operator for the server URL, database name and an operator credential in a private file, then record them with `create-author` below. No local world plugin is required. |

Local plugin registration (replace the manifest path and `<group>` with your
plugin's documented values):

```sh
sk config set --global plugins.manifest /absolute/path/to/package.json
sk plugin list
sk help <group>
```

Hosted profile (replace the URL, database and credential path):

```sh
sk config create-author <author-profile> \
  --url https://your-world.example --db your-world \
  --credential-file /absolute/path/operator.token
```

`create-author` records credentials; it does not grant authority or create an
author presence. For the normal DM path, the operator must also provision a
caller-owned author presence, its live grants and the profile's `in_world_self`;
there is no presence-bootstrap option on `create-author` today. See
[Configuration](https://sdk-docs.spellkave.com/docs/cli/configure) and [Create a player persona](https://sdk-docs.spellkave.com/docs/cli/create-persona).

## 3. Start the DM agent

Preview the command, then start pi with your prepared author profile:

```sh
sk agent dm <author-profile> --model provider/model --print-command
sk agent dm <author-profile> --model provider/model
```

For an **empty local world**, use its publisher profile and add
`--local-publisher` to both lines; this bootstraps authoring without an existing
author presence. This mode accepts only loopback HTTP URLs without credentials,
paths, queries or fragments; it refuses hosted servers.

## 4. Ask the DM to author a body

Tell the DM: “Create a small playable starting place and an actor body with
key `workshop/hero` in bundle “workshop”. If the world is empty, define the
bundle and required spatial vocabulary first. Apply the content to the live
world, check the result, and tell me the body key.”
The tag srd.player_character is the server's claim tag, not example vocabulary;
ask the DM to put it on the body when offering that actor to players. See
[Author content](https://sdk-docs.spellkave.com/docs/cli/author) for the authoring workflow.

In another terminal, inspect the applied content using the same profile:

```sh
sk --profile <author-profile> get entities --bundle workshop
sk --profile <author-profile> explore summary --tag srd.player_character --source live
```

Use the returned keys and exploration commands to inspect the body; an empty
or incomplete result is not confirmation that the live apply succeeded.

## 5. Create the player

```sh
sk player create workshop-player --body workshop/hero --operator-profile <author-profile>
```

The operator profile supplies the connection and authority to bind the body;
the command writes a separate player credential and profile. See
[Create a player persona](https://sdk-docs.spellkave.com/docs/cli/create-persona) for requirements and recovery.

## 6. Start the player agent

```sh
sk agent player workshop-player --model provider/model --print-command
sk agent player workshop-player --model provider/model
```

Ask the player to look around and describe its surroundings, then choose an
available action. [Play through a CLI session](https://sdk-docs.spellkave.com/docs/cli/play) explains the
player loop and session management.

## 7. Save the content and stop

Export the live bundle as TOML before shutting down:

```sh
sk --profile <author-profile> --live export workshop --out workshop.toml
```

Export requires the **module publisher's credential**. If your hosted author
profile is not the publisher, ask the operator to export the bundle; ordinary
author grants do not enable this command. This is a live snapshot, which can
include play-time state, rather than a copy of the DM's in-memory scratch.

Exit both pi agents to close their connections, then stop any CLI player daemon:

```sh
sk --profile workshop-player session stop
```

Finally, stop a local world using your world plugin's documentation. For a hosted
world, follow the operator's shutdown policy.
