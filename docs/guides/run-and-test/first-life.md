---
title: "First Life tutorial"
summary: "Start here. Build a world with AUTHOR tools and play one cell with PLAYER tools, from its first meal to swimming and finding food."
kind: overview
audience: [author, player]
tags: [first-life, getting-started, tutorial, cell]
---

# First Life tutorial

Start with an empty hosted world. Give a cell a reason to eat, a way to
swim and food worth swimming for. Follow a scent and grow a membrane
against the heat. Each chapter changes the same world. Keep the Cell
you played and the files you built.

## 0. Get your world

[Install sk](../../cli/configure.md#install-sk). Check that `sk help move`
lists the `--target` option for choosing an exit by name.
Use a shell with **cp**, **awk** and **sed** to save and combine the files you build.
Ask the operator for an empty exercise world, its server URL and database name,
with your account assigned as owner. The [public Observatory](https://observatory.spellkave.com/)
is for watching. Make your changes in your own world.

If you already connected to that world, skip sign-in and registration.
Otherwise replace the placeholders with your database and chosen profile name.

```sh
sk login
sk world add <database> --profile <author-profile> --url <server-url>
```

Check the destination before building.

```sh
sk --profile <author-profile> config view
sk --profile <author-profile> world list
```

Match the server and database to the operator's assignment. Check that
the profile is reachable and reports the owner role with `world_admin true`. Stop on a mismatch. Repeat this check if you switch worlds.
Use a [separate player profile](../../cli/configure.md#two-accounts-and-explicit-profile-selection) signed in as the
player on the same world. The owner writes rules. The player claims the
Cell in chapter 1 and acts through that body.

## Follow the cell

| Chapter | Build and play | Open in the terminal |
| --- | --- | --- |
| [1. The first meal](first-meal.md) | Fill an empty reserve and try eating again. Place Shaded Shallow beside the Pool. | `sk docs first-meal` |
| [2. Currents](currents.md) | Connect the Pool to two neighbours. Find out why a shortcut fails. | `sk docs currents` |
| [3. Food is a thing](food-particles.md) | Place food in the water and swim close enough to absorb it. | `sk docs food-particles` |
| [4. Sensing](sensing.md) | Smell distant food and follow a chemical trail. | `sk docs sensing` |
| [5. Harm and shelter](harm-and-shelter.md) | Bask, recover and grow a protective membrane. | `sk docs harm-and-shelter` |

At each stop, decide what you want the cell to do. Build the rule as
author, then try it as player. Try a move or action that must fail and
check what stayed the same. Before continuing, explain which part of
your design made the difference.
