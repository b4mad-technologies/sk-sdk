---
title: "First Life, chapter 3: Food is a thing"
summary: "Food flecks settle under the stone. Swim closer to absorb two particles, fill the cell to three energy and check out-of-range and full-cell refusals."
kind: guide
audience: [author, player]
tags: [first-life, food, particles, absorb, resource-bound, claim, out-of-range, refusal, misconfiguration]
---

# First Life, chapter 3: Food is a thing

The cell can swim, but filtering the Pool's water no longer fills its growing
reserve. Flecks drift under the stone at Shaded Shallow and among the bubbles
at Warm Vent. Food is now something the cell can reach, absorb and use up.

Continue [Currents](currents.md) on **your own world**, with the Cell at Pool
and energy 1. Keep all three earlier content files. The public First Life
world is shared, its Cell seat is held and some flecks have already been
eaten. Observe it; use your own world for the exercise. These commands use
released `sk` 0.7.8 and bindings 4.3.0 with the profiles from chapter 1.

| You are… | Start here | What you need |
| --- | --- | --- |
| An author | Author: let food settle | Your owned world after Currents |
| A player | Player: swim closer, then absorb | The prepared world and control of the Cell |
| An observer | Observer: read the reserve | A browser; no sign-in |

## Author: let food settle

Confirm the owner profile's intended hosted URL, database and
`world_admin true` before applying:

```sh
sk version
sk --profile <author-profile> config view
sk --profile <author-profile> world list
```

Save the pinned
[Food particles delta](https://github.com/b4mad-technologies/sk-content/blob/3686c1a46a469074b67353bda2a97423f9c43a67/packages/spellkave-adventure-first-cell/fixtures/particles.toml)
as `particles.toml`. Read its
[package explanation](https://github.com/b4mad-technologies/sk-content/blob/3686c1a46a469074b67353bda2a97423f9c43a67/packages/spellkave-adventure-first-cell/README.md#food-particles)
with the fixture. The new rules leave stored energy alone:

| Feature | What it changes in the story |
| --- | --- |
| Individual resource bound | The Cell can hold three energy. Its bound overrides the original maximum of one; the old resource description still says one. Feed Self still requires energy below one. |
| Weighted drift table | At authoring time, five draws chose landing places. The authored weights favour east two to one; the saved results put four flecks in Shaded Shallow and one at Warm Vent. This is no ongoing food generator. |
| Particle definition and instances | Five named flecks are separate items, each with quantity one and a place. They offer the Food niche. |
| Absorb capability and action | The Cell gains Absorb. The rule requires that capability, a Food target and energy below the Cell's own maximum. A nearby fleck is the target, rather than the cell itself. |
| Consequence and frame write | Success dissolves the whole particle and adds one to the Cell's energy. |
| Claim condition | During absorption the server uses a claim on the particle. The fixture supplies a single-instance discipline and independent removal policy; no lasting condition or new energy state is needed. |

Validate and inspect against all earlier inputs:

```sh
sk validate particles.toml --bundle --dep first-cell.toml --dep shaded-shallow.toml --dep currents.toml
sk delta inspect particles.toml --against first-cell.toml --against shaded-shallow.toml --against currents.toml
```

Require no fatal diagnostics, then apply **only this delta**, once:

```sh
sk --profile <author-profile> --live apply_manifest_delta --toml "$(cat particles.toml)"
```

Require `ok: true`. `--toml` takes file contents. On uncertain delivery, read
back before retrying; do not reapply the base or reset stored energy. Some
owner query kinds are unavailable or scoped: an empty list cannot prove
that the flecks or rules are absent. The player scene and energy reads below
check the effects the player can see.

## Player: swim closer, then absorb

Use the separate player profile and held `bodyId` from the earlier chapters.
Confirm the seat, Pool and energy 1:

```sh
sk --profile <player-profile> seat held
sk --profile <player-profile> --actor <body-id> --format json scene
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state --state-prefix first_cell/energy
```

First scout the shallow without eating. Copy the east exit's own `rev` and
`handle` into the move command, as in Currents:

```sh
sk --profile <player-profile> --actor <body-id> --format json move --rev <exit-rev> --handle <exit-handle>
sk --profile <player-profile> --actor <body-id> --format json scene
```

At Shaded Shallow, note the numeric entity IDs of Gold, Green and Silver
flecks as `<gold-id>`, `<green-id>` and `<silver-id>`. Do not substitute their
authored keys or the public world's numbers. This chapter's Absorb action
uses `entity:<id>` even though the flecks are items; typed target prefixes
carry different intent. Now use the shallow's west exit's own fresh `rev`
and `handle` with the same move command to return to Pool. Read `scene` to
confirm Pool before the next attempt.

Try Gold from Pool, with room in the reserve:

```sh
sk --profile <player-profile> --actor <body-id> --format json manipulate --action-id first_cell/absorb --target-ref entity:<gold-id>
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state --state-prefix first_cell/energy
```

Require a world refusal, out_of_range, and energy still 1. Knowing the
fleck's ID grants no reach. Swim east again using Pool's fresh exit row and
read `scene`: Gold must still be there.

Absorb Gold, then Green, checking after each meal:

```sh
sk --profile <player-profile> --actor <body-id> --format json manipulate --action-id first_cell/absorb --target-ref entity:<gold-id>
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state --state-prefix first_cell/energy
sk --profile <player-profile> --actor <body-id> --format json scene
sk --profile <player-profile> --actor <body-id> --format json manipulate --action-id first_cell/absorb --target-ref entity:<green-id>
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state --state-prefix first_cell/energy
sk --profile <player-profile> --actor <body-id> --format json scene
```

Require successful actions, energy 1 → 2 → 3 and each eaten fleck missing
from the next scene. The reserve is now full. Try Silver once:

```sh
sk --profile <player-profile> --actor <body-id> --format json manipulate --action-id first_cell/absorb --target-ref entity:<silver-id>
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state --state-prefix first_cell/energy
sk --profile <player-profile> --actor <body-id> --format json scene
```

Require a failed world evaluation with predicate_rejected and predicate_false
for Absorb, energy still 3, and Silver and Amber still present. The recorded
player prose misleadingly called this a misconfiguration; the failed
fullness predicate is the evidence for refusal. CLI exit 2 denotes a world
rejection; exit 1 denotes usage or infrastructure failure and proves no rule.
Read the result and stored state together.

Selection diagnostics may describe several candidate rules. A candidate whose
niche does not apply here, or whose outcome offers no movement, does not by
itself establish a configuration defect. Player messages describe those cases
as unavailable actions. Missing outcomes, invalid expressions and predicate
evaluation errors still report a configuration problem, even alongside an
ordinary rule refusal. When a matching candidate reports an unmet requirement,
missing capability or turn restriction, that explains the refusal; another
verb's outcome lacking a manipulation action descriptor adds no configuration
warning. An isolated missing action descriptor still reports a defect.
The structured failure kind and detail stay available
through CLI, MCP and TypeScript.

Return west to Pool with the shallow exit's own `rev` and `handle`, using
the move and scene commands above. Keep the remaining flecks; there is no
clock or regrowth replenishing them in this chapter.

## Observer: read the reserve

Open [the Observatory](https://observatory.spellkave.com/) without signing
in. The recorded play showed public energy 3 while the world remained at
tick 0. **The Observatory does not yet show food lying on the ground.**
An empty-looking shallow there cannot prove that no flecks remain. The
player scene supplied the food evidence. You see current observations,
not a replay, and observation grants no gameplay authority. Your exercise
world is separate and is not automatically public.

## What the checks prove

On December 17, 2026, an AI agent played this chapter in production using
released CLI 0.7.8 and bindings 4.3.0. The apply preserved 22 readable earlier
rows and stored energy. The player scouted, was refused Gold from Pool,
absorbed Gold and Green at the shallow, was refused Silver at energy 3,
then returned to Pool with the same held seat and tick 0. Silver and Amber
remained at the shallow; the authored Rust fleck at Warm Vent was not
visited in this run.

SDK docs tests dispatch these examples offline with simulated responses,
including both refusals and infrastructure failure, and check discovery by
story and feature. The content package separately validates the combined
fixtures, replays the authored drift draws and checks predicates and
consequences offline. These checks do not prove a new hosted setup, public
ground-item visibility or competition between simultaneous swimmers.
