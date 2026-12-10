# Tool prompt weight

Run `direnv exec . pnpm tool-prompt:report` for a deterministic table per role,
with the largest tools first. Use `direnv exec . pnpm --silent tool-prompt:report --json`
for structured data suitable for a documentation generator. The report reads the
live canonical contracts via `toolContractsForRole`, without a server or model call.

## Measurement

Each row reports tool description characters, compact `JSON.stringify(parameters)`
characters, the sum of schema description characters, and prompt snippet/guideline
characters. Schema descriptions are already included in the schema JSON total;
do not add that column again. The recursive walk includes root schemas, properties,
arrays, union branches, and definitions. Shared schema text repeated in serialized
parameters is counted every time it appears, just as a model receives it.

Total characters = tool description + parameter schema JSON + prompt snippet +
all prompt guidelines. Estimated tokens = `ceil(total characters / 4)`. Characters
are JavaScript string lengths (UTF-16 code units); serialized schema escapes count
as serialized characters. A role rounds its combined character total once, so its
estimate can differ from the sum of individually rounded tool estimates. Tool ties
sort by ordinal name, independent of locale.

This is an offline estimate of the tool contribution to a first call, not the
provider's token count or the complete first-call context. It excludes tool names,
labels, provider framing, other system instructions, conversation messages, and
responses. Hosts may filter the role roster by live authority. The report includes
`promptSnippet` and `promptGuidelines` because the Pi adapter registers both along
with the description and schema. Schema descriptions are measured as decoded text
for their separate column, while the schema column includes JSON escaping.

## Description policy

A model-facing description says what the field is and the constraints the model
must obey: format, units, allowed values, defaults, and required pairing. Write one
line. Keep history and rationale in TypeScript comments beside the schema rather
than deleting that information. Avoid issue numbers, implementation file names,
implementation cross-references, and history phrases.

The guard caps schema descriptions at **200 characters**: enough for a short
purpose and the constraints needed to supply a value. Tool descriptions, snippets,
and individual guidelines have a **600 character** cap to allow the broader
operation contract. The automated checks reject `#` followed by digits,
`.ts`/`.tsx` references, the word “mirrors”, `round N` phrases (case insensitive),
and line breaks. These checks cover all canonical tools, including nested schema
descriptions, snippets, and guidelines; the prose policy also applies to rationale
and implementation references that a regex cannot recognize.

When trimming descriptions, preserve schema shape, names, types, enums, and
defaults. Change description text only; move any useful history or rationale to
adjacent TypeScript comments.

## Ratchets and normal tests

`packages/spellkave-tool-contracts/src/tool-prompt-ratchet.json` records existing
exceptions as tool names plus RFC 6901 JSON pointers, with exact current lengths
and violation reasons. It stores no description text. Entries may only disappear,
lengths may only decrease, and reason sets may only lose members. A newly fixed
entry, a fixed reason, or a shorter violating description requires removing or
updating the corresponding baseline entry in the same change; stale data fails.
New violations fail. Do not add allowances or enlarge existing ones.

The AUTHOR estimate must stay at or below authorEstimatedTokens in the same
file. After reducing the total, lower that committed ceiling to the new report
value. The ceiling may only decrease. All tools remain available; the guard does
not alter rosters or runtime registration.

These checks run inside the package's existing Vitest suite and therefore the
normal `pnpm test` job. A historical check also compares the baseline against the
Git merge base to prevent a PR from enlarging its own allowances. It uses the
pull request base SHA from `GITHUB_EVENT_PATH`, the push event's `before` SHA,
or `origin/main` locally. Set `TOOL_PROMPT_BASE_COMMIT` for a different local base.
Full Git history and that base ref must be available; missing Git history fails
the test. An absent baseline at a valid merge base permits its initial introduction.
No CI job or extra dependency is required.

## Contract snapshot workflow

Any later description change must also update the contract snapshot:

```sh
direnv exec . pnpm --filter @spellkave/tool-contracts run capture-contracts
direnv exec . pnpm --filter @spellkave/tool-contracts run test:drift
```

Commit the reviewable `src/tool-contracts.snapshot/` changes together with the
source text and reduced prompt ratchet. Description-only changes are non-breaking
in the existing compatibility guard and need no breaking-change acknowledgement.
If a change actually breaks a contract, use the existing `capture-contracts`
`--acknowledge-breaking --reason "..."` process and commit the acknowledgement;
do not use that escape hatch to conceal a schema change during description work.
