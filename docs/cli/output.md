---
title: "Read CLI output and exit codes"
summary: "Read text and structured CLI output, errors and exit codes."
kind: reference
audience: [developer]
quality: unverified
tags: [cli]
---

# Read CLI output and exit codes

Every `sk` command defaults to text on terminals and pipes alike. Tool verbs keep
real prose from their `content` text, such as docs and explain.
When content is a JSON dump of details, the CLI uses its readable Markdown/table
projection instead. Explore retains copyable next-step commands and global flags.
Non-tool commands, including inspect, apply-set verbs and grants, keep their
readable projection. MCP and Pi content stays unchanged. Help is always text.

Use `--format json` or `--format toon` before or after the verb for structure.
`jsonl` is an alias for `json`: both emit one canonical JSON object per line.
Set `output.format` to `text`, `json`, `jsonl` or `toon` for a persistent default;
`human` remains an alias for `text` (legacy `auto` also resolves to text).

```sh
sk list
sk list --format json | jq '.tools[] | .name'
sk --format json list
sk explore summary --tag garden.creature --format toon
```

Records carry a `kind`, such as `tool_result`, `tool_list`, `error` or `session`.
Human projections can summarize large nested collections; use JSONL for the
full structure. A text field that only duplicates details is omitted; distinct
prose or map hints remain. Inventory/help command groups are alphabetized;
result data retains its authored or runtime order.

Explicit help is plain text on stdout. Diagnostics, usage errors and profile
announcements go to stderr. Closing a pipe early is ordinary use. A PLAYER
answer can be followed by separate push records; consume the stream rather
than assuming exactly one output line per invocation.

## Maps

`map-inspect`, `map-render` and the registry `map_graph` use the shared spatial
graph view. Text output can display an inline image only when stdout is a TTY and the
backend is available; pipes always receive text/inventory records; JSONL retains structured data. `--images off` selects text inventory.
`map-render --out` writes the requested file instead of painting a terminal image.

```sh
sk --target ./content map-inspect --images off
sk --target ./content map-render --out map.svg
sk --format text --target ./content map-render --images quarter
```

Image choices include native Kitty/iTerm2 graphics and timg-backed block or
sixel rendering. The `SPELLKAVE_TERMINAL_IMAGES` setting supplies a default.
See the [map guide](../authoring/world-map.md) and current
[map-render flags](../reference/cli/commands.md#sk-map-render).

## Exit status and uncertainty

Use the generated [exit-code table](../reference/cli/commands.md#exit-codes) as the
reference for success, infrastructure/usage errors, refusal, strict lint findings
and differences. `sk apply -k --dry-run` can report differences without
sending a mutation. A refused operation is distinct from a transport failure.

`sk eval` exits `0` for an evaluated predicate even when false, `2` for missing
facts or exhausted dice, and `1` for bad arguments. `sk can-i` exits `0` for an
answered admission question, including refusal; an unmet `--expect` exits `2`.
A tool that throws is an infrastructure error (`1`), never an in-world refusal.

An unconfirmed action does not prove that no effect occurred. Read current
state before deciding what to do next; exit status alone is not an admission
grant or a reason to retry a write blindly.
