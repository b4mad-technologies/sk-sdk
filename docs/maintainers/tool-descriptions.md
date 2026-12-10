# Writing tool descriptions

Rules for the text that comes with each Spellkave tool: the tool description,
the prompt snippet and guidelines, every field description in the parameter
schema, and the CLI example descriptions. The tools are declared beside their
schemas in `packages/spellkave-tool-contracts/src/`.

## Who reads the text

Two readers get the same text:

- a model deciding which tool to call and how to fill in its parameters;
- a person reading `sk help`.

Neither knows how the tool was built. Write for someone who has only this
text and the docs that the `spellkave_docs` tool serves.
[What the model sees](../reference/model-view/index.md) shows every text, its
size and its open findings, per role.

## Tool description: 3 to 6 sentences

Say, in this order:

1. what the tool does;
2. when to use it and when not, naming the neighbouring tool to use instead;
3. what comes back and the usual next step;
4. hard limits, such as size caps or what the tool refuses.

## Field description: 1 to 3 sentences

Say what the field means, its format with an example value, and any rule that
ties it to other fields and that the schema shape cannot express. Do not repeat
what the schema already says (type, enum values, required).

## Snippet and guidelines

- The prompt snippet is one line.
- Every prompt guideline contains its tool's name. Pi lists all guidelines
  as one flat list without tool headings, so "this tool" is ambiguous there.

## What does not belong in the text

- Long explanations go into the docs served by `spellkave_docs`; the field
  or tool text points there with a doc id.
- History goes into code comments: why something was built, issue or pull
  request numbers, work-item ids, decision-record numbers, review rounds,
  source file names, "mirrors" some code type. Validator and refusal codes
  that a model can meet in an error are not history and may stay.
- A claim about behaviour should be one a test or the schema shows. Do not
  describe a suspected defect as intended; report it instead.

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
AUTHOR) must not exceed the value stored in
`packages/spellkave-tool-contracts/tool-text-ceilings.json`. The measure is
the Total on the model-view page. It limits the total only; a single text may
grow when another shrinks.

What counts as a field for `missing-description`:

- every named property, at any depth, including map values and properties
  inside array items and union arms;
- not the array items or union arms themselves: the field that holds them
  describes them;
- not a property with a single constant value, such as a union discriminator;
  the enclosing field or tool text explains it;
- a property that is a union counts as described when every arm has a
  description.

The rules, limits and the one history pattern list live in
`packages/spellkave-tool-contracts/src/tool-text-rules.ts`. The model-view
page uses the same list. Sentences are counted by `.`, `!` or `?` followed by
a space or the end, so an abbreviation counts as a sentence end.

## The exception list

`packages/spellkave-tool-contracts/tool-text-exceptions.txt` lists the
findings that are not fixed yet, one per line: rule, tool, location. A location
is `description`, `promptSnippet`, `promptGuidelines[n]`, `cli.examples[n]`,
`parameters`, or a field path such as `parameters.effect.write.primitive`.

The list may only shrink:

- a finding that is not on the list fails the test: fix the text;
- a listed finding that no longer occurs fails as a stale exception: remove
  its line.

Never add a line to make the test pass.

## Commands

Run from the repository root:

```sh
# Check: the gate test, then the generated pages
direnv exec . pnpm --filter @spellkave/tool-contracts run test:tool-text
direnv exec . pnpm docs:check

# After fixing text: remove fixed lines, lower the ceilings, refresh the pages
direnv exec . pnpm --filter @spellkave/tool-contracts run tool-text:update
direnv exec . pnpm docs:generate
```

The update command removes fixed findings and lowers each ceiling to the
current total. It never adds a finding or raises a ceiling; with a new finding
it fails like the test. Raise a ceiling only by a reviewed hand edit, for
example when a roster gains a tool. The full package test suite, which CI runs,
includes the gate.
