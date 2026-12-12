# Kernel schema fixtures

Frozen fixtures for `kernel_contract.test.ts` (sk-jay0.7.389.3): one module, its
encodings, captured from the same commit (`bc6cb91a93`, SpacetimeDB 2.10.1).

- `served-world-schema-2.10.1.json.gz`, `served-world-schema-2.10.0.json.gz` —
  `GET /v1/database/<db>/schema?version=10` from local nodes on
  SpacetimeDB 2.10.1 and 2.10.0 serving that
  commit's world module.
- `world-snapshot-at-capture.json.gz` — `packages/spellkave-bindings/contract/world.schema.json`
  at that commit (the wasm's own `__describe_module__`).

The test proves the one normaliser reads both encodings to the same snapshot.
The pair does not follow later schema changes. Only recapture it when the served
encoding itself changes, for example on a SpacetimeDB upgrade: use an explicitly
configured disposable world, curl its schema endpoint, and gzip both captures
with `gzip -9 -n`.

## SpacetimeDB 2.16.3 inventory fixtures

`served-world-schema-2.16.3.json.gz` and
`served-control-schema-2.16.3.json.gz` were captured from SpacetimeDB 2.16.3
using `GET /v1/database/<db>/schema?version=10`. They contain module schema
metadata only, with no row data or credentials. Offline inventory tests parse
every section in both captures, including the world's `Procedures` and
`ViewPrimaryKeys` sections. These captures are independent of the older
snapshot comparison pair above.

## Environment compatibility fixture

`environment-schema-3.3.0.json` is a minimal synthetic V10 inventory, not a
captured world response. Published `@spellkave/bindings@3.3.0` documents
`SPELLKAVE_IDENTITY_MODE`, but its normalized `world.schema.json` omits environment
declarations. The section array and declaration fields (`name`, `ty`, `optional`)
follow `RawModuleDefV10Section` and `RawEnvironmentDeclarationV10` in its pinned
`spacetimedb@2.16.3` package (`src/lib/autogen/types.ts`). The optional string
example exercises the wire shape without claiming the module's exact type choice.
