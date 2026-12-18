---
name: spellkave-cli
description: Builds, plays, queries and operates Spellkave worlds through the sk command line, and finds the matching guide or repair for any task. Use when working with a Spellkave world, manifest, player session or local node from a shell, or when an sk command or the world refuses.
---

# Spellkave CLI skill

Output is text; add `--format json` (or `toon`) to any command to parse it.

## Find the right command

| To do this | Run |
|---|---|
| Learn by building and playing one world | `sk docs first-life` |
| Author a place, item, spell or rule | `sk docs --query "<mechanic>"`, then `sk docs <id>` |
| Check a manifest | `sk validate <manifest>` |
| Act as a player (move, look, take) | `sk area play`, then `sk help <tool>` |
| Run a DM or player agent | `sk agent dm` or `sk agent player` |
| Find a place or row by name | `sk explore search "<text>"` |
| Log in, choose a world or a seat | `sk login`, `sk config`, `sk seat list` |
| Run or operate a world; write a plugin | the plugin rows below, `sk plugin list`; `sk docs cli/plugins` |
| Fix a refusal or an error | `sk docs --query "<exact error text>"` |
| See one command's flags | `sk help <command>` |

Example: `sk docs --query "locked door"` names `patterns/operable-door`; open it
with `sk docs patterns/operable-door`.

## Topic areas

<!-- sk:areas -->
Run plain `sk` or `sk skill` for the table of topic areas; it lists loaded plugins too.
<!-- /sk:areas -->

`sk area <area>` lists every command of an area and its pages in groups with
counts. `--group <group>` lists one group; `sk docs <id>` opens a page, and
`--section "<heading>"` opens one part of a long page.

## Checklists

Build:
- [ ] `sk docs --query "<mechanic>"`; reuse the pattern it names
- [ ] edit the manifest, then `sk validate <manifest>`; fix and repeat until clean

Refusal:
- [ ] `sk docs --query "<exact error text>"`; open the repair page
- [ ] fix, then repeat the command that failed

Exit codes: 0 success, 1 usage or infrastructure, 2 refused by the world or the
validator, 3 strict lint findings or applyset differences.

Help is public guidance and grants no world authority. Report what your world
actually did, not what a guide plans.
