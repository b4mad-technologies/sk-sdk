# Read CLI output and exit codes

For SDK integrators on the Spellkave team and in sibling repositories. Use
this guide to select an output format and interpret exit codes from a shell
or script. Start with `sk`. Map rendering also needs a manifest or connected
graph rows.

## Output contract

Every result starts as one structured record tagged with a snake_case `kind`
(`tool_result`, `tool_list`, `error`, `session`, `skill_path`,
`validate_result`, ...). `--format` controls only how that record is
presented:

| Mode | Behavior |
|---|---|
| `auto` (default) | human Markdown for an interactive stdout TTY; canonical JSONL otherwise |
| `human` | terminal-width-aware Markdown tables and sections, regardless of TTY detection |
| `jsonl` | one canonical JSON object per line, regardless of TTY detection |
| `toon` | one [TOON](https://toonformat.dev) document per record (blank line between), regardless of TTY detection; a generic record-to-text encoding, no command-specific rules |

A command may name a preferred format; it applies only while the mode is `auto`, on a TTY and
a pipe alike, and an explicit `--format` (or a configured `output.format`) always wins.
`sk explore` and `sk spire` prefer TOON in auto mode. A command
that wants a tailored TOON shape builds it before the record reaches the sink (`sk explore`:
`src/explore-toon.ts`).

The human projection is generic: flat record collections become tables,
nested values become sections, and no tool name selects presentation code.
Record kinds become headings instead of data cells, standard errors read as
errors instead of tables, and large collections keep only common scalar
columns in their overview. Large numeric count maps omit zero-valued entries
and report how many were hidden. Any summarized fields are named together with
the `--format jsonl` escape hatch. When a `tool_result.text` field is only a
JSON copy of `details`, both modes drop it: human mode shows the record once,
and a JSONL line carries `details` alone. `text` stays on the line whenever it says something `details` does
not (prose, a rendered map hint).

Navigation-oriented command inventories (`sk list` and the command groups in
`sk help`) are alphabetical within their AUTHOR, PLAYER, and file-command
groups. Result data keeps its authored or runtime order.

Scripts can rely on redirection selecting JSONL automatically:

```bash
sk list | jq '.tools[] | .name'
sk --format jsonl list          # explicit when stdout may be a TTY
sk --format human list          # explicit for captured human-readable output
```

Explicit help writes plain text to stdout. Usage errors and profile-selection announcements go to stderr. `sk ... | head` closing the pipe early is ordinary usage and never
a crash.

### Spatial graph (map) presentation

`sk map-inspect` and `sk map-render` share one SVG spatial-graph view built from
place-graph rows (the same model the registry tool `spellkave_map_graph` uses):

- **`sk map-inspect`** — human mode draws the SVG as an **inline terminal image**
  when Kitty/iTerm2 graphics are available (`@earendil-works/pi-tui`); otherwise
  it prints a plain node/edge inventory. JSONL keeps the structured summary
  (and optional `svg` / `inventory` fields) without requiring image decoding.
- **`sk map-render`** — with `--out map.svg` writes the SVG/HTML file; **without
  `--out`**, human mode paints the same picture inline in the terminal.
  Optional `--graph <place_graph_id>` filters one graph.
- **`sk map_graph`** — the author graph tool, using the query source (workspace, local target or live world). Human output can render its SVG.

**Terminal image backends** (human mode, no `--out`):

| `--images` | Backend | Best for |
|---|---|---|
| `auto` | Kitty if capable, else `timg -p q` | default |
| `kitty` / `iterm2` | graphics protocol via pi-tui | local Ghostty/Kitty |
| `quarter` / `half` | **timg** unicode blocks | remote terminals |
| `sixel` | timg sixel | sixel terminals |
| `timg` | alias for `quarter` | same |
| `off` | text inventory only | pipes/CI |

```bash
brew install timg   # once

# Remote-friendly:
sk --format human map-render --graph region --images quarter
sk --format human map-render --graph region --images half

# Local Kitty graphics:
sk --format human map-render --graph region --images kitty
export SPELLKAVE_TERMINAL_IMAGES=quarter   # durable default
```

### Exit codes

| Code | Meaning |
|---|---|
| `0` | success |
| `1` | usage or infrastructure error — bad flags, unresolvable connection, a tool that *threw* |
| `2` | in-world rejection — a tool that ran correctly and reported `ok: false` (an invalid manifest, a refused delta, a validator diagnostic) |
| `3` | `sk lint --strict`: root-bundle findings present (lint itself always exits `0` without `--strict`); `sk diff -k` (and `sk apply -k --dry-run`): differences found. Unlike `kubectl diff`, which exits `1` on differences, `1` stays usage/infrastructure here |
