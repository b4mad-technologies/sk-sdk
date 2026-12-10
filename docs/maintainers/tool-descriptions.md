# Writing tool descriptions

Rules for the text that comes with each Spellkave tool: the tool description,
the prompt snippet and guidelines, every field description in the parameter
schema, and the CLI example descriptions. The tools are declared beside their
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

Say what the field means, its format with an example value, and any rule that
ties it to other fields and that the schema shape cannot express. Do not repeat
the type, the enum values or whether it is required.

- A description on a union or enum field itself is enough; the arms need none.
  Saying what each enum value does or returns is welcome.
- A flat field and its per-group twin (for example `key_prefix` and
  `placements[].key_prefix`) may share one text constant. If two tools share a
  schema and must stay alike, build their texts from shared parts in code.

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

## Mechanical rules

A test checks every declared tool, including tools in no role roster:

| Rule | Fails when |
| --- | --- |
| `missing-description` | a tool, a named parameter field or a CLI example has no description |
| `history-marker` | any model-visible text matches a history pattern |
| `guideline-names-tool` | a prompt guideline does not contain its tool's name |
| `too-long` | a field description is over 600 or a tool description over 1,500 characters |
| `too-short` | a tool description is under 2 sentences or under 120 characters |

Roster ceiling: the model-visible characters of each role roster (PLAYER, DM,
AUTHOR) must not exceed the value in
`packages/spellkave-tool-contracts/tool-text-ceilings.json`, the Total on the
model-view page. It limits the total only; one text may grow when another
shrinks.

A field for `missing-description` is every named property at any depth,
including map values and properties inside array items and union arms; not the
items or arms themselves, and not a property with a single constant value
(a union discriminator). The rules and the history patterns live in
`packages/spellkave-tool-contracts/src/tool-text-rules.ts`. Sentences end at
`.`, `!` or `?` followed by a space or the end, so "e.g." counts as one.

## The exception list

`packages/spellkave-tool-contracts/tool-text-exceptions.txt` lists findings not
fixed yet, one per line: rule, tool, location (`description`, `promptSnippet`,
`promptGuidelines[n]`, `cli.examples[n]`, `parameters`, or a field path such
as `parameters.effect.write.primitive`). The list may only shrink: a new
finding fails the test, and so does a listed finding that no longer occurs.
Never add a line to make the test pass.

## Commands, in this order

Run from the repository root with `direnv exec .`:

```sh
# 1. Edit the text. Then refresh the contract snapshot and generated schemas.
pnpm --filter @spellkave/tool-contracts run capture-contracts
pnpm contracts:generate
# 2. Refresh the generated pages.
pnpm docs:generate
# 3. LAST: drop fixed exception lines and lower the ceilings.
pnpm --filter @spellkave/tool-contracts run tool-text:update
pnpm docs:generate   # the model-view page shows the new ceiling
# 4. Checks.
pnpm --filter @spellkave/tool-contracts run test   # includes the gate
pnpm contracts:check
pnpm docs:check
pnpm typecheck
pnpm --filter @spellkave/tool-contracts run check-compat --base-commit "$(git merge-base HEAD main)"
```

Run the tests of the packages that implement the tools, too. `tool-text:update`
never adds a finding or raises a ceiling. Because it lowers each ceiling to the
current total, run it last: any text you add afterwards fails the gate. Raise a
ceiling only by a reviewed hand edit, for example when a roster gains a tool.
To prove a text-only change, hash `TOOL_CONTRACTS` with every description,
snippet and guideline removed, before and after.

## Review

1. The writer rewrites the text and keeps the evidence list.
2. Two reviewers check the text against the code independently. They see
   neither the evidence list nor each other's report.
3. The writer fixes what they found; a finding both reviewers report is
   confirmed, one reported by only one reviewer is checked in the code. The
   writer reports every rejected finding with its reason.
