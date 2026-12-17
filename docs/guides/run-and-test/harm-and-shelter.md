---
title: "First Life, chapter 5: Harm and shelter"
summary: "Bask at Warm Vent, become stunned, rest and form a membrane. Check refused feeding while stunned and a refused second coat, with integrity and effective protection."
kind: guide
audience: [author, player]
tags: [first-life, harm, shelter, bask, stunned, rest, membrane, integrity, protection]
---

# First Life, chapter 5: Harm and shelter

Warm bubbles once marked a swimming destination. Now the cell can choose
to drift into their heat. A pulse damages its surface and leaves it stunned.
Rest repairs the damage; a membrane can soften a later pulse.

Continue [Sensing](sensing.md) on **your own world**, with the Cell at Pool
and energy 3 after its meals. The public world is shared and its Cell seat
is held. Observe it, and keep the exercise in your own world. These commands
use released `sk` 0.8.0 and bindings 4.3.0 with the earlier author and player
profiles and the held Cell's `bodyId` as `<body-id>`.

| You are… | Start here | What you need |
| --- | --- | --- |
| An author | Author: give exposure a consequence | Your owned world after Sensing |
| A player | Player: bask, recover and coat | The prepared world and control of the Cell |
| An observer | Observer: know the limits of the view | A browser; no sign-in |

## Author: give exposure a consequence

Confirm the intended hosted URL, database and `world_admin true` before writing:

```sh
sk version
sk --profile <author-profile> config view
sk --profile <author-profile> world list
```

Save the fixed-revision
[Harm and shelter delta](https://github.com/b4mad-technologies/sk-content/blob/22b4d71e782ea2fa7f6dbf5bc1b41283e9a5b147/packages/spellkave-adventure-first-cell/fixtures/shelter.toml)
as `shelter.toml` beside your earlier files. Its
[package guide](https://github.com/b4mad-technologies/sk-content/blob/22b4d71e782ea2fa7f6dbf5bc1b41283e9a5b147/packages/spellkave-adventure-first-cell/README.md#harm-and-shelter)
explains the authored rules:

| Feature | Why it is needed now |
| --- | --- |
| Integrity resource | The Cell starts with four integrity, bounded from zero to four. Existing energy is left alone. |
| Exposure niche | Warm Vent and Shaded Shallow offer Bask. Pool provides shelter and has no exposure niche. Swimming itself remains safe. |
| Outcome graph and damage roll | Bask invokes an outcome graph whose pulse subtracts `max(0, 1d2 - actor.effective('first_cell/protection'))` from integrity, then applies Stunned. |
| Stunned condition | Active stun suppresses Feed and Absorb capabilities. Rest remains available. |
| Rest consequence | A resource frame write restores integrity to its maximum; a second write removes Stunned. Rest works even at zero integrity and leaves a membrane intact. |
| Membrane and modifier | Form membrane applies one condition whose modifier adds one effective protection. Stored base protection stays zero. Its predicate refuses another coat when effective protection is already nonzero. |

Check the new delta against the whole earlier story, then send only this addition:

```sh
sk validate shelter.toml --bundle --dep first-cell.toml --dep shaded-shallow.toml --dep currents.toml --dep particles.toml --dep sensing.toml
sk delta inspect shelter.toml --against first-cell.toml --against shaded-shallow.toml --against currents.toml --against particles.toml --against sensing.toml
sk --profile <author-profile> --live apply_manifest_delta --toml "$(cat shelter.toml)"
```

Require no fatal validation diagnostics and an apply result with `ok: true`.
`--toml` takes contents, not a path. Apply once; do not reapply earlier energy
or these new initial state rows to a played world. On uncertain delivery,
read back before retrying. The player's state checks below establish what
that player can observe; unavailable owner reads establish no absence.

## Player: bask, recover and coat

Check your held body, Pool and starting state:

```sh
sk --profile <player-profile> seat held
sk --profile <player-profile> --actor <body-id> --format json scene
sk --profile <player-profile> --actor <body-id> --format json self_summary
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state
```

Require energy 3, integrity 4, base protection 0 and no Stunned or Membrane condition.
Copy the west exit's own `rev` and `handle` to swim to Warm Vent:

```sh
sk --profile <player-profile> --actor <body-id> --format json move --rev <exit-rev> --handle <exit-handle>
sk --profile <player-profile> --actor <body-id> --format json scene
```

Bask targets the **place**, using a typed place-node reference. Rest and
Form membrane will target your Cell instead.

```sh
sk --profile <player-profile> --actor <body-id> --format json manipulate --action-id first_cell/bask --target-ref place_node:first_cell/pool_graph/warm_vent
sk --profile <player-profile> --actor <body-id> --format json self_summary
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state
```

Require a successful action, lower integrity and one Stunned condition.
The recorded pulse dealt one damage, leaving integrity 3; an unprotected
pulse can deal one or two, so your roll may leave 2 instead. Energy stays 3.

Try Feed once while stunned, then read the same state and conditions:

```sh
sk --profile <player-profile> --actor <body-id> --format json manipulate --action-id first_cell/feed --target-ref entity:<body-id>
sk --profile <player-profile> --actor <body-id> --format json self_summary
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state
```

Require a world refusal with capability_not_held, unchanged energy and
integrity, and stun still present. The failure code identifies capability
suppression; energy alone cannot explain this attempt. Recorded prose also
mentioned misconfiguration, so check the structured result and state.

Repair the surface and clear the stun:

```sh
sk --profile <player-profile> --actor <body-id> --format json manipulate --action-id first_cell/rest --target-ref entity:<body-id>
sk --profile <player-profile> --actor <body-id> --format json self_summary
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state
```

Require integrity 4 and Stunned absent. Now form one membrane and try to
form it again:

```sh
sk --profile <player-profile> --actor <body-id> --format json manipulate --action-id first_cell/coat --target-ref entity:<body-id>
sk --profile <player-profile> --actor <body-id> --format json self_summary
sk --profile <player-profile> --actor <body-id> --format json manipulate --action-id first_cell/coat --target-ref entity:<body-id>
sk --profile <player-profile> --actor <body-id> --format json self_summary
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state
```

Require one successful coat, then a world refusal with predicate_rejected
and predicate_false. The membrane must still have one stack. Base protection
remaining zero is expected: the membrane modifies the **effective** value.
Use `self_summary` to check the condition. CLI exit 2 denotes a world
rejection; exit 1 denotes usage or infrastructure failure and proves no rule.

Use the vent's fresh east exit with the same move and scene commands to
return to Pool. Read summary and states again: energy 3, integrity 4,
base protection 0, one membrane and no stun.

## Observer: know the limits of the view

Open [the Observatory](https://observatory.spellkave.com/) without signing
in. During this chapter it showed the Cell's location and energy, but did
not establish public integrity or conditions. The player readouts supplied
the injury and membrane evidence. A public energy value of 3 cannot show
whether the Cell is stunned or protected. Observation gives no gameplay
authority; your exercise world is separate and is not automatically public.

The world stayed at tick 0. **Trails do not fade while its clock stands
still.** No production wait or trail-expiry demonstration is part of this chapter.

## What the checks prove

On December 17, 2026, an AI agent played the production Cell with released
CLI 0.8.0 and bindings 4.3.0. The apply preserved 31 readable prior rows.
At Warm Vent, Bask changed integrity 4 → 3 and applied stun. Feed was refused;
Rest restored 4 and cleared stun. Form membrane succeeded once and its
repeat was refused. The Cell returned to Pool at energy 3 with one membrane,
the same held seat and tick 0.

SDK docs tests dispatch these examples offline with simulated responses,
including both refusals, recovery, effective-versus-base protection and an
infrastructure error. Content tests separately check the authored rules.
The damage reduction, stun blocking Absorb, Bask at Pool, and a second damage
roll with a membrane were **not attempted in this production run**. Authored
rules and offline tests do not establish those hosted outcomes or public
condition visibility.
