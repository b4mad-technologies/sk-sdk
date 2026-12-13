---
title: "Writing tool descriptions"
summary: "Write tool descriptions, examples, schema fields and CLI guidance."
kind: guide
audience: [maintainer]
quality: unverified
tags: [tools]
---

# Writing tool descriptions

Rules for the text that comes with each Spellkave tool: the tool description,
the example calls, the prompt snippet and guidelines, every field description
in the parameter schema, and the CLI example descriptions. The tools are declared beside their
schemas in `packages/spellkave-tool-contracts/src/`.

## Who reads the text

A model choosing a tool and filling in its parameters, and a person reading
`sk help`. Neither knows how the tool was built: write for someone who has only
this text and the docs that `spellkave_docs` serves.
[What the model sees](../reference/model-view/index.md) shows every text, its
size and its open findings, per role.

## Tool description: 3 to 6 sentences

1. What the tool does.
2. When to use it and when not, naming the neighbouring tool to use instead.
3. What comes back and the usual next step.
4. Hard limits, such as size caps or what the tool refuses.

## Field description: 1 to 3 sentences

Say what the field means, its format, and any rule that ties it to other
fields and that the schema shape cannot express. Give an example value unless
the tool's Examples block already shows the field; do not pay twice. Do not
repeat the type, the enum values or whether it is required.

- A description on a union or enum field itself is enough; the arms need none.
  Saying what each enum value does or returns is welcome.
- A field that appears at two depths of one schema may share one text
  constant. If two tools share a schema and must stay alike, build their texts
  from shared parts in code.

## Saying only what is true

- Every claim must be shown by the implementation, a test or the schema. Keep
  an evidence list (claim → file and line, or test name) while writing.
- Say where a claim holds. Authoring tools often act on the scratch workspace
  only; if the target (local folder or live world) can differ, say "in the
  scratch workspace" instead of implying the whole world.
- Suspected defects: never describe odd behaviour as intended, and do not hide
  a trap either. State the safe usage as an instruction ("use a positive whole
  number", "set `key_prefix` when the target may already hold instances"),
  note the defect in a code comment, and report it.

## Example calls

A complex tool may declare up to 2 example calls in `examples`, each with
`args` and a one-line `description`. Hosts that present the tool to a model
(the Pi adapter and the player MCP server) append them to the description
through `modelToolDescription`:

```text
<description>

Examples:
- <example description>
  <args as compact JSON>
```

The stored `description` stays prose. `sk help` shows each example as an `sk`
command generated from the same `args`, after the hand-written `cli.examples`;
an example whose `args` cannot be typed as flags gets no line.

- Give examples only where the field prose cannot show how fields combine,
  such as `key_prefix`, `entity_key` and `count` in `spellkave_place`. Each
  rendered example costs about 200 characters in every request; keep it under
  500.
- `args` must validate against the tool's own schema with no unknown field;
  use ids that exist in the repository's fixtures or tests.
- The description says what the call does or returns, for example the keys it
  creates.
- Every example is executed by an offline test:
  `packages/spellkave-author-tools/src/__tests__/contract-examples.test.ts`
  runs each declared example through the real tool against an in-memory
  workspace and checks what its description says. A declared example without
  a runner in that file fails the test. PLAYER and DM tools act on a live
  world, so a tool-contracts test refuses examples on them.
- For each tool in its execution order, the AUTHOR tool reference served by
  `spellkave_docs` runs every example's `args`, in order, in one shared offline
  workspace, so a later tool's example call may use a key an earlier example
  creates (`aoe_blast/caster_1`, `aoe_blast/lever`). `exampleParams` remains
  only for tools without contract examples.

## Tool groups

Every AUTHOR tool declares one `group` beside its schema: a set of tools
that are used together, such as core or catalog. The closed list of
groups, each with a one-line purpose, is `TOOL_GROUPS` in
`packages/spellkave-tool-contracts/src/contract-data.ts`, and
`toolContractsForGroups(role, groups)` selects a roster's tools by group.
The group is not part of a tool's model-visible text: the tool descriptors on
MCP and Pi and the daemon's tool listing do not carry it. By default no host
filters its roster by group. The opt-in `on-demand` tool loading does
(`packages/spellkave-tool-contracts/src/tool-loading.ts`; the Pi DM extension
and the local stdio MCP server use it, the hosted gateway does not): an AUTHOR
session starts with `core` plus the loader tool `spellkave_load_tools`, and a
grouped tool is hidden until the model loads its group. PLAYER and DM tools
have no group, so they are never hidden. A model reading the `tool-reference` doc
through `spellkave_docs` does see it, hosted players included (see
[Who reads a docs page](#who-reads-a-docs-page)): the doc's index lists
the tools by group with each group's purpose, and its structured tool list
gives each tool's group. It also feeds the per-group sizes on the
[model-view page](../reference/model-view/index.md). To add an AUTHOR tool, give it the group whose purpose
fits; a test fails when an AUTHOR tool has no group or a PLAYER or DM tool
has one.

### The loader tool

`spellkave_load_tools` is a host-level descriptor, `TOOL_LOADER`, not a tool
contract: it is in no roster, the contract snapshot or the ceilings. Its
description is generated from `TOOL_GROUPS` and the AUTHOR roster: a few
sentences, then one line per loadable group with its tool names. It follows
the rules on this page, and `tool-loading.test.ts` checks it against the
mechanical rules and the 1,500-character limit. It must not change while a
session loads groups, so it names no loaded state. A new group or AUTHOR tool
changes the text by itself; check that it stays under the limit.

## Snippet and guidelines

- The prompt snippet is one line.
- Every prompt guideline contains its tool's name. Pi lists all guidelines as
  one flat list without tool headings, so "this tool" is ambiguous there.

## What does not belong in the text

- Long explanations go into the docs served by `spellkave_docs`
  (`packages/spellkave-world-manifest/docs/`); the text points there with a
  doc id.
- History goes into code comments: why something was built, review rounds,
  source file names, "mirrors" some code type. In comments keep only public
  issue numbers; work-item ids appear nowhere, neither in the text nor in
  comments. Validator and refusal codes that a model can meet in an error are
  not history and may stay.

## Who reads a docs page

Each corpus page has optional `audience` metadata: `player`, `author` or
both, set in the page's front matter. A page without it is author-only. The author view of `spellkave_docs` is the whole corpus; the
player view, served to a session whose roster lacks `spellkave_docs` (PLAYER,
DM), holds only pages tagged `player`, and an author-only id answers like an
unknown one. Tag a page `player` only when every statement on it holds for a
reader without AUTHOR tools and every doc id it names is itself a player page.
The host fixes the view from the role it knows; it is never a tool argument.
One exception: the hosted MCP gateway answers a `spellkave_docs` call without
asking for the caller's roster, so every hosted caller, players included,
still reads the whole corpus there. The player view shows the docs tool, with field
texts whose examples work in that view, as
`docsToolPresentation("player")` in
`packages/spellkave-tool-contracts/src/docs-audience.ts`, not with the
AUTHOR contract's label.

## Mechanical rules

A test checks every declared tool, including tools in no role roster:

| Rule | Fails when |
| --- | --- |
| `missing-description` | a tool, a named parameter field, an example or a CLI example has no description |
| `history-marker` | any model-visible text, including a rendered example, matches a history pattern |
| `guideline-names-tool` | a prompt guideline does not contain its tool's name |
| `too-long` | a field description is over 600, a tool description over 1,500 or a rendered example over 500 characters |
| `too-short` | a tool description is under 2 sentences or under 120 characters |

Roster ceiling: the model-visible characters of each role roster (PLAYER, DM,
AUTHOR) must not exceed the value in
`packages/spellkave-tool-contracts/tool-text-ceilings.json`, the Total on the
model-view page; it counts the examples block too. It limits the total only;
one text may grow when another shrinks.

Ceilings move only on purpose. `tool-text:update` leaves them alone unless you
pass `--lower-ceilings`, which lowers each ceiling to its roster's current
total. Raising a ceiling is a reviewed hand edit in
`tool-text-ceilings.json`, for example when a roster gains a tool or an
example. Lower a ceiling after a change that really shrinks a roster, not on
every run: a ceiling that sits exactly at today's total fails the next
legitimate addition.

A field for `missing-description` is every named property at any depth,
including map values and properties inside array items and union arms; not the
items or arms themselves, and not a property with a single constant value
(a union discriminator). The rules and the history patterns live in
`packages/spellkave-tool-contracts/src/tool-text-rules.ts`. Sentences end at
`.`, `!` or `?` followed by a space or the end, so "e.g." counts as one.

## The exception list

`packages/spellkave-tool-contracts/tool-text-exceptions.txt` lists findings not
fixed yet, one per line: rule, tool, location (`description`, `promptSnippet`,
`promptGuidelines[n]`, `examples[n]`, `cli.examples[n]`, `parameters`, or a
field path such as `parameters.offered_when.target`). The list may only
shrink: a new finding fails the test, and so does a listed finding that no longer occurs.
Never add a line to make the test pass.

## Commands, in this order

Run from the repository root with `direnv exec .`:

```sh
# 1. Edit the text. Then refresh the contract snapshot and generated schemas.
pnpm --filter @spellkave/tool-contracts run capture-contracts
pnpm contracts:generate
# 2. Refresh the generated pages.
pnpm docs:generate
# 3. LAST: drop fixed exception lines. Add --lower-ceilings only when the
#    change shrinks a roster and you want to lock that in.
pnpm --filter @spellkave/tool-contracts run tool-text:update
pnpm docs:generate   # the model-view page shows the current ceilings
# 4. Checks.
pnpm --filter @spellkave/tool-contracts run test   # includes the gate
pnpm contracts:check
pnpm docs:check
pnpm typecheck
pnpm --filter @spellkave/tool-contracts run check-compat --base-commit "$(git merge-base HEAD main)"
```

A text-only change is never a breaking change. If `capture-contracts` or
`check-compat` reports one, follow [Tool contract compatibility](contract-compatibility.md).

Run the tests of the packages that implement the tools, too. `tool-text:update`
never adds a finding and never raises a ceiling; it lowers ceilings only with
`--lower-ceilings`. To prove a text-only change, hash `TOOL_CONTRACTS` with every description,
snippet and guideline removed, before and after.

## Review

1. The writer rewrites the text and keeps the evidence list.
2. Two reviewers check the text against the code independently. They see
   neither the evidence list nor each other's report.
3. The writer fixes what they found; a finding both reviewers report is
   confirmed, one reported by only one reviewer is checked in the code. The
   writer reports every rejected finding with its reason.
