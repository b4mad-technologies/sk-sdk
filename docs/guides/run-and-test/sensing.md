---
title: "First Life, chapter 4: Sensing"
summary: "Smell food one current away, remember what the cell learned and follow a chemical trail. A two-hop smell is refused; trails do not fade while the clock stands still."
kind: guide
audience: [author, player]
tags: [first-life, sensing, smell, memory, knowledge, trail, traces]
---

# First Life, chapter 4: Sensing

The cell has learned to swim toward food. Now it can sample the water
before leaving the Pool. A scent reaches it from under the stone; a chemical
ribbon marks where another swimmer passed.

Continue [Food is a thing](food-particles.md) on **your own world**, keeping
the Cell at Pool. Use released `sk` 0.8.0 and bindings 4.3.0 with the earlier
profiles and the held Cell's `bodyId` as `<body-id>`. The public First Life
world is shared and its Cell seat is held; observe it and use your own world
for the exercise.

| You are… | Start here | What you need |
| --- | --- | --- |
| An author | Author: give the water a scent | Your owned world after Food particles |
| A player | Player: smell from one current away | The prepared world and control of the Cell |
| An observer | Observer: current sight and remembered food | A browser; no sign-in |

## Author: give the water a scent

Confirm the intended hosted URL, database and `world_admin true`:

```sh
sk version
sk --profile <author-profile> config view
sk --profile <author-profile> world list
```

Save the fixed-revision
[Sensing delta](https://github.com/b4mad-technologies/sk-content/blob/22b4d71e782ea2fa7f6dbf5bc1b41283e9a5b147/packages/spellkave-adventure-first-cell/fixtures/sensing.toml)
as `sensing.toml`. The
[package guide](https://github.com/b4mad-technologies/sk-content/blob/22b4d71e782ea2fa7f6dbf5bc1b41283e9a5b147/packages/spellkave-adventure-first-cell/README.md#sensing)
explains the new content:

| Feature | Why the cell needs it |
| --- | --- |
| Smell capability and Scent niche | The Cell gains Smell; Pool, Warm Vent and Shaded Shallow provide the place niche its sensing rule uses. |
| Typed sense outcome | The smell query uses Local visibility. Local sensing reaches one directed edge away; a returned query is a candidate and the world checks the attempt. |
| Knowledge | A successful sense can teach the Cell about food beyond its current scene. Memory can outlast the food; it is not proof of what is there now. |
| Departure trace kind | Leaving a place creates a chemical trail there. The authored discovery window is two ticks; a new arrival at tick 0 or 1 can discover a trail left at 0, while at tick 2 it cannot newly discover it. Trace storage expiry is separate. |

Validate and inspect against all earlier inputs, then apply only this delta once:

```sh
sk validate sensing.toml --bundle --dep first-cell.toml --dep shaded-shallow.toml --dep currents.toml --dep particles.toml
sk delta inspect sensing.toml --against first-cell.toml --against shaded-shallow.toml --against currents.toml --against particles.toml
sk --profile <author-profile> --live apply_manifest_delta --toml "$(cat sensing.toml)"
```

Require no fatal diagnostics and `ok: true`. `--toml` takes contents, not a
path. Do not reapply earlier state. Read back before retrying uncertain
delivery; an unavailable reader does not establish that a row is absent.


## Player: smell from one current away

Confirm your held body and start at Pool. Energy remains 3 after chapter 3.
Read the available sensing queries before trying one:

```sh
sk --profile <player-profile> seat held
sk --profile <player-profile> --actor <body-id> --format json scene
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state --state-prefix first_cell/energy
sk --profile <player-profile> --actor <body-id> --format json sense_context
```

Require Smell in the context. Swim west using the chosen exit row's own
`rev` and `handle`, then confirm Warm Vent:

```sh
sk --profile <player-profile> --actor <body-id> --format json move --rev <exit-rev> --handle <exit-handle>
sk --profile <player-profile> --actor <body-id> --format json scene
```

Try smelling Shaded Shallow from the vent:

```sh
sk --profile <player-profile> --actor <body-id> --format json sense --query-kind smell:first_cell/pool_graph/shaded_shallow --visibility Local
sk --profile <player-profile> --actor <body-id> --format json scene
```

Require a world refusal, spatial_visibility_rejected, with the Cell still
at Warm Vent. The shallow is two edges away through Pool. A remembered
place name grants no extra sensing reach. CLI exit 2 denotes a world
rejection; exit 1 denotes usage or infrastructure failure and proves no rule.

Return east with the vent exit's own fresh `rev` and `handle`, using the
move and scene commands above. From Pool, repeat the same sense and recall
what the Cell knows:

```sh
sk --profile <player-profile> --actor <body-id> --format json sense --query-kind smell:first_cell/pool_graph/shaded_shallow --visibility Local
sk --profile <player-profile> --actor <body-id> --format json orient
sk --profile <player-profile> --actor <body-id> --format json scene
```

Require an accepted sense and the Cell still at Pool. Sensing is not swimming.
In the first recorded production attempt, the result was nothing_new with
no learned entries: the Cell already knew the surviving flecks from chapter 3.
That proves an accepted repeat, not first discovery.


## A trail in still water

Read the chemical trails the Cell can perceive at its current place:

```sh
sk --profile <player-profile> --actor <body-id> --format json traces --kind first_cell/trail
```

The recorded Pool scene showed a trail after the scouting trip. A different
swimmer's discovery depends on that swimmer's memory; an account controlling
both bodies can still see the first swimmer's memory. This chapter supplies
one Cell, and does not create another swimmer. A trace read is scoped to
what the current observer perceives.

**First Life stays at tick 0 through chapter 5. Trails do not fade while
the clock stands still.** The two-tick discovery boundary is an authored
rule with separate offline and disposable-world evidence; it was not tested
by advancing production time. Do not advance the shared world to try it.

## Observer: current sight and remembered food

Open [the Observatory](https://observatory.spellkave.com/) without signing
in. The supplied chapter screenshots show location and energy only. They
do not establish public sensing memory or trail visibility. The player's
`orient` recalls knowledge; `scene` checks the current place. Those are
separate observations. Anonymous viewing gives no gameplay authority;
your exercise world is separate and is not automatically public.

## What the checks prove

On December 17, 2026, an AI agent played the production Cell with released
CLI 0.8.0 and bindings 4.3.0. Applying Sensing preserved 28 readable prior
rows. A smell from Warm Vent to Shaded Shallow was refused; the same query
from Pool was accepted with nothing_new because the food was already known.
The Pool scene showed a chemical trail. Seat, energy and tick stayed unchanged.

SDK docs tests dispatch the command examples offline with simulated responses,
including the reach refusal, accepted sensing and infrastructure failure,
and check discovery by story and feature. The content package separately
validates the combined fixture and checks its rules. These tests do not
prove a new hosted setup, production trail expiry or public knowledge visibility.

Continue to [chapter 5: Harm and shelter](harm-and-shelter.md) to bask,
recover and form a membrane.
