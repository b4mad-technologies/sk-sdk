---
title: "First Life tutorial"
summary: "Start here. Build a world with AUTHOR tools and play one cell with PLAYER tools, from its first meal to swimming and finding food."
kind: overview
audience: [author, player]
tags: [first-life, getting-started, tutorial, cell]
---

# First Life tutorial

Build a world for one Cell, from its first meal to a protective membrane.
Keep the same world, Cell and files across all five chapters.

## 0. Get your world

[Install sk](../../cli/configure.md#install-sk) 0.8.1 or later. Check that
`sk help move` lists `--target`. Use a shell with **cp**, **awk** and
**sed** to save and combine files.

**Sign in** with the account that will own the world. Check the browser's
account choice before approving.

```sh
sk login
```

Ask the operator for an empty hosted exercise world, its server URL and
exact database name. Have them assign your signed-in account as owner.
Self-service creation isn't open to the public. The
[public Observatory](https://observatory.spellkave.com/) is for watching.

**Register the world** under a new author profile name. Replace the
placeholders below. Skip this step if already connected to that world.

```sh
sk world add <database> --profile <author-profile> --url <server-url>
```

This saves a connection using your default login. It grants no permissions.

**Check owner access** before building and whenever you switch worlds.

```sh
sk --profile <author-profile> config view
sk --profile <author-profile> world list --local
```

Match the server and database to the assignment. Your author profile
must be reachable, with role **owner** and **World admin** set to **true**.
Registration can succeed even if the world is unreachable. Stop on any
mismatch and confirm the account and address with the operator.

Use a [separate player account](../../cli/configure.md#two-accounts-and-explicit-profile-selection)
on the same world. Chapter 1 supplies the starting content. After applying
it, find the Cell in `seat list` as player and check that feeding raises
energy from zero to one.

**Keep your progress.** Only the assigned owner or module publisher can
reset the world. A reset clears content and seats. Connections stay open,
but players must claim seats again after content returns. To start over
deliberately, save your files, coordinate with other players and repeat
the owner checks. The command `sk world reset <author-profile> --confirm <database>`
requires the exact database name. Only the operator can delete the world.

## Follow the cell

| Chapter | Build and play | Open in the terminal |
| --- | --- | --- |
| [1. The first meal](first-meal.md) | Feed once and try eating again. | `sk docs first-meal` |
| [2. Currents](currents.md) | Connect three places and try a shortcut. | `sk docs currents` |
| [3. Food is a thing](food-particles.md) | Swim close enough to absorb a fleck. | `sk docs food-particles` |
| [4. Sensing](sensing.md) | Smell food and follow a trail. | `sk docs sensing` |
| [5. Harm and shelter](harm-and-shelter.md) | Bask, recover and grow a membrane. | `sk docs harm-and-shelter` |

Build each rule as author. Try it as player, including the attempt that
must fail. What did your rule change? What stayed the same?
