---
name: spellkave-cli
description: Orients an agent in the installed Spellkave CLI. Use when building, playing, querying or operating a Spellkave world from a shell, or when an sk command fails. Run plain sk first; it lists the topic areas.
---

# Spellkave CLI orientation

Run plain `sk` first. It prints your current context and a table of topic areas,
each with when to use it and the command that opens it. Add `--format json` for
the same overview as data. This file does not repeat that table; the installed
CLI is the one source.

Then go one level at a time:

1. `sk area <area>` shows the area's commands with one line each and its pages
   in groups with counts.
2. `sk area <area> --group <group>` lists the pages of one group.
3. `sk docs <id>` opens a page; large pages open as an outline. Add
   `--section "<heading>"` for one heading.
4. `sk docs --query "<task or symptom>"` searches every page when you do not
   know the area. `sk help <command>` shows one command's flags.

New here: `sk docs first-life` builds and plays a world one chapter at a time.

Help is public product guidance; it grants no world authority. Keep planned or
unsupported guidance apart from what your connected world actually did.
Repository development rules stay with the checkout's own instructions. Hosted
users use their connector's tools and need no shell; this file does not certify
hosted support. `sk skill path` prints where this file is installed.
