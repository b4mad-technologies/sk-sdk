---
title: "Author validation reference audit"
summary: "Record the author reference audit against pinned validator and bindings packages."
kind: record
audience: [maintainer]
quality: unverified
tags: [validation]
---

# Author validation reference audit

Audited against the pinned `@spellkave/validate-wasm` and `@spellkave/bindings`
4.3.0 packages. The validator exposes a schema and validation entry points, but
no complete machine-readable reference-kind catalog. The inventory below covers
manifest-reference rules, including checks older than 3.1.0. Shape, duplicate,
locality, ownership-takeover and document-only checks do not require borrowed
reference rows. In particular, MF-VAL-246 checks an empty autonomy function,
not the existence of an external effect; MF-VAL-330 validates target-kind names.

The executable audit fixture pins all embedded MF-VAL codes and the validator
Wasm SHA-256. A changed binary, including a new reference using an existing code,
requires a fresh audit. A code set cannot classify new checks automatically.
The binary guard deliberately also requires review for non-reference changes.

The 3.1.0 → 3.1.1 re-audit compared the published bindings changelog and
`manifest-diagnostic-codes.json` catalog with both validator binaries. All 217
embedded MF-VAL codes and the diagnostic catalog are unchanged. The only
validator behavior change exempts known kernel capability definitions, including
`frontier.bind.<role_id>`, from the MF-VAL-291 namespace warning. Other foreign
capability IDs still warn; unknown reserved IDs still fail MF-VAL-405. This is a
namespace lint change, with no new reference checks or borrowed kinds. Direct
validation probes against both versions confirm these cases. No SDK workaround
or filter for MF-VAL-291 on `frontier.*` IDs was present to remove.

The 3.1.1 → 3.1.2 re-audit compared the published bindings changelog,
`manifest-diagnostic-codes.json` and both Node and browser validator binaries.
The diagnostic catalog and both binaries are byte-identical across the two
versions: all 217 embedded MF-VAL codes and all reference checks are unchanged.
No borrowed kinds or diagnostic exceptions were added. The fixture's audited
version advances to 3.1.2; its Wasm hash, code set and reference inventory stay
the same.

The 3.1.2 → 3.3.0 re-audit compared the published bindings changelog,
`manifest-diagnostic-codes.json` and both Node and browser validator binaries.
The diagnostic catalog and both binaries are byte-identical across these
versions: all 217 embedded MF-VAL codes and all reference checks are unchanged.
Hosted identity admission and the reserved `identity-token/` binding prefix are
server authority checks (`IDENTITY-ERROR-001`), not new offline reference checks.
No borrowed kinds or diagnostic exceptions were added.

The 3.3.1 → 3.3.3 re-audit compared the published bindings and validator
packages with the [public release source comparison](https://github.com/b4mad-technologies/sk-crates/compare/v3.3.1...v3.3.3).
The validator, DSL, format and schema core sources are unchanged; their crate
manifests advance the version. The WASM wrappers and provenance publication
workflow are now included in that public repository. The rebuilt Node and
browser binaries are identical to each other, but differ from the earlier
release. All 217 embedded MF-VAL codes, the bindings diagnostic catalog and
validator JavaScript entry points are unchanged. Direct validation of all 14
repository TOML fixtures and examples produces identical results with both
versions. No borrowed kinds or diagnostic exceptions were added.

The 3.3.3 → 3.3.4 re-audit compared the published bindings and validator
packages with the [public release source comparison](https://github.com/b4mad-technologies/sk-crates/compare/v3.3.3...v3.3.4).
The validator adds one shape check: combat-grid blueprint width times height
must not exceed 1,024 cells. It reports fatal MF-VAL-281 and widens both u32
extents to u64 before multiplication. This is a local shape constraint, with
no new reference targets or borrowed kinds. Direct probes against both versions
confirm unchanged diagnostics at 32 × 32, and the added MF-VAL-281 at 33 × 32
and at maximum u32 extents. All 13 repository TOML fixtures and examples
(excluding the Rust package manifest) produce identical validation results.
All 217 embedded MF-VAL codes, the bindings diagnostic catalog, bindings code
and validator JavaScript entry points are unchanged. DSL reference examples
now use authored IDs, and schema descriptions clarify that vocabulary is not
preloaded. The rebuilt Node and browser binaries are byte-identical to each
other. No borrowed kinds or diagnostic exceptions were added.

The 3.3.4 → 3.3.5 re-audit compared the published bindings and validator
packages with the [public release source comparison](https://github.com/b4mad-technologies/sk-crates/compare/v3.3.4...v3.3.5).
The validator, DSL, format, schema and Wasm wrapper sources are unchanged;
the release advances their package versions. The rebuilt Node and browser
binaries are byte-identical to each other. All 217 embedded MF-VAL codes remain
unchanged, with no codes added or removed. All 13 repository TOML fixtures and
examples produce identical results across both versions; the exported manifest
schema, DSL reference and JavaScript entry points are unchanged. Bindings source,
compiled code and world schema are byte-identical. The diagnostic catalog adds
or removes no codes: the existing MF-APPLY-024 description widens from retraction
to definition removal (retraction or clear), reflecting the live-condition delete
guard. This is a server apply refusal, not an offline reference check. No borrowed
kinds or diagnostic exceptions were added.

The 3.3.5 → 4.0.0 re-audit compared the published packages with the
[public release source comparison](https://github.com/b4mad-technologies/sk-crates/compare/v3.3.5...v4.0.0).
Validator, DSL, format, schema and Wasm wrapper logic is unchanged; their package
versions advance. The rebuilt Node and browser binaries are byte-identical to
each other. All 217 embedded MF-VAL codes remain unchanged, with no codes added
or removed. All 13 repository TOML fixtures and examples produce identical
validation results across both versions. The exported manifest schema, DSL
reference, language pages and JavaScript entry points are unchanged, as are the
bindings diagnostic and refusal catalogs. No borrowed kinds or diagnostic
exceptions were added. The event-detail view migration changes runtime visibility,
not offline reference validation.

The 4.0.0 → 4.3.0 re-audit compared the published packages with the
[public release source comparison](https://github.com/b4mad-technologies/sk-crates/compare/v4.0.0...v4.3.0).
Validator, DSL, format, schema and Wasm wrapper logic is unchanged; their package
versions advance. The rebuilt Node and browser binaries are byte-identical to
each other. All 217 embedded MF-VAL codes remain unchanged, with no codes added
or removed. All 13 repository TOML fixtures and examples produce identical
validation results across both versions. The exported manifest schema, DSL
reference, language pages and JavaScript entry points are unchanged, as are the
bindings diagnostic and refusal catalogs. No borrowed kinds or diagnostic
exceptions were added. World ownership, reset and audience client-ID pinning
are runtime authority and admission changes, not offline reference checks.

The 4.3.0 validator Wasm SHA-256 is
`05dda6e97e5cd704782c9baf58a159884df87024c7885d79d5b739de2adca036`.

vocabulary: shared catalog references (local and live when served).
closure: named definitions and their transitive references, local and live
when served. local: an intentional existing local-only policy, **not** live
coverage. context: the existing Rust existence/ownership context.
admission: **not** borrowed; depends on runtime identity/authority/spatial facts.
mixed and owners describe combined policies. Unavailable optional live
accessors omit only that kind. Borrowed rows never enter scratch output.
Vocabulary and executable rows use one indexed closure, starting from scratch
rows. Direct fields, CSV lists, DSL literals and frame selections can select a
row; only selected rows contribute further references. Each target kind is read
at most once per validation call. Dependency bundle headers remain present even
when no reference row is selected: the validator uses the complete header
closure to reject missing references rather than trusting unresolved dependencies.
Incoming foreign tag declarations do not gain owner authority from these borrowed
headers; their missing-owner admission check remains in force.

The pinned validator has no general reference-only context. The selected rows
still enter one combined validation call; unrelated target rows are neither
rendered nor parsed by that validator call. Executable row kinds made entirely
of borrowed rows supply existence facts: their own diagnostics are suppressed as
already admitted. If scratch contains that kind, diagnostics remain conservative
and are all retained. This prevents a session referencing an admitted grid from
rejecting its live step against an unavailable channel/boundary catalog, while
preserving the session's own missing-grid finding. Containment has a dedicated
reference-only context and does not reconstruct dependency DSL.

`validation-reference-size.test.ts` asserts the number of rows sent to validation
and the per-kind lookup count on a large synthetic target, including freshness
between calls. For a server-free timing/profile comparison, run
`node --import tsx --cpu-prof --cpu-prof-dir=/tmp scripts/bench-author-target.ts 10000`.
The script creates a temporary local target with 60,000 rows, measures loading
separately, and measures a single resource-definition verb against that snapshot.

| Check | Referenced table(s) | Covered by borrowing | Detail |
|---|---|---|---|
| MF-VAL-101 | `[[extent_kind_definitions]]`, `[[audience_kind_definitions]]` | vocabulary | Owner headers, capability extents and prompt audiences. |
| MF-VAL-101 | `[[action_definitions]]`, `[[session_definitions]]`, `[[condition_definitions]]`, `[[location_definitions]]`, `[[modifier_templates]]` | closure | Prompt responses, OpenSession, target conditions, locations and condition modifiers. |
| MF-VAL-101, MF-VAL-105, MF-VAL-373, MF-VAL-400 | `[[place_graphs]]`, `[[place_nodes]]` | local | Same-bundle spatial rows only; live graph/node facts require admission rather than lossy graph reconstruction. |
| MF-VAL-210 | `[[outcome_templates]]` | closure | Roll-table results. |
| MF-VAL-211, MF-VAL-213 | `[[roll_tables]]` | closure | DSL and grafted hook roll_table calls. |
| MF-VAL-212, MF-VAL-213 | `[[action_definitions]]`, `[[affordance_templates]]`, `[[outcome_templates]]` | closure | Event-template literals are advisory, including synthesized events with no row. |
| MF-VAL-214 | `[[bundles]]` | owners | Cross-bundle scope applies to the referenced kind; actual owner headers preserve dependency edges. |
| MF-VAL-215, MF-VAL-319, MF-VAL-360, MF-VAL-363 | `[[equipment_slot_definitions]]` | vocabulary | Item slots, equipment seeds, instance slots and DSL equipped-slot selectors. |
| MF-VAL-216, MF-VAL-242, MF-VAL-244, MF-VAL-325 | `[[entities]]` | local | Authored item/entity keys; live instance identity remains an admission check. |
| MF-VAL-217, MF-VAL-263 | `[[resource_definitions]]` | vocabulary | ModifyResource and reaction budgets. |
| MF-VAL-221, MF-VAL-223 | `[[action_definitions]]` | closure | Manipulation action references from affordance/outcome chains. |
| MF-VAL-225 | `[[modifier_target_definitions]]` | vocabulary | Modifier composition axes. |
| MF-VAL-226, MF-VAL-255 | `[[condition_definitions]]` | closure | Condition cascades and seeds now borrow definitions. Existing target-deferred diagnostic policy remains for these two codes. |
| MF-VAL-230, MF-VAL-235, MF-VAL-353, MF-VAL-355 | `[[boundary_definitions]]` | vocabulary | Channel reset, recharge, FireBoundary and autonomy boundary references. No live table exists; that optional kind is omitted. |
| MF-VAL-234, MF-VAL-312 | `[[economy_channel_definitions]]` | local | Live full channel reconstruction remains excluded because boundary declarations have no live projection. |
| MF-VAL-236, MF-VAL-237, MF-VAL-284, MF-VAL-333 | `[[affordance_templates]]` | closure | Composition and combat-grid step references, including occupancy inspection. |
| MF-VAL-241 | `[[turn_scheduler]]` | closure | Session scheduler catalog. |
| MF-VAL-252, MF-VAL-358, MF-VAL-359 | `[[entity_definitions]]` | vocabulary | Entity seeds and nested containment/equipment definitions use the existing narrowed definition closure. |
| MF-VAL-253, MF-VAL-329 | `[[object_state_definitions]]`, `[[resource_definitions]]` | vocabulary | Seed state and formula stat/effective/resource-bound reads. |
| MF-VAL-254, MF-VAL-265, MF-VAL-316, MF-VAL-366 | `[[capability_definitions]]` | vocabulary | Seeds, actions, condition grants/suppressions and role capabilities. |
| MF-VAL-258 | `[[outcome_graphs]]` | closure | Outcome-node parent graph. |
| MF-VAL-259, MF-VAL-260 | `[[outcome_graph_nodes]]` | closure | Root and edge endpoint nodes, selected through the owning graph. |
| MF-VAL-280 | `[[combat_grid_blueprints]]` | closure | Session grid reference; closes step/outcome/consequence dependencies too. |
| MF-VAL-300, MF-VAL-303 | `[[tag_value_definitions]]` | vocabulary | Exact tag values and selections. Other ref-typed tag families use arbitrary natural-key kinds and remain advisory; they do not reject target-backed writes. |
| MF-VAL-304, MF-DSL-MACRO-UNKNOWN | `[[dsl_macro_definitions]]` | vocabulary | Macro ownership and referenced macro compilation. |
| MF-VAL-310 | `[[modifier_templates]]` | closure | Equip-modifier templates. |
| MF-VAL-311, MF-VAL-416 | `[[consequence_templates]]`, `[[consequence_frame_writes]]` | closure | Equipment hook existence and inspection of referenced hook bodies. |
| MF-VAL-320, MF-VAL-417 | `[[trace_kind_definitions]]` | vocabulary | Authored traces and Inscribe.kind; spatial_environment_state is exempt from MF-VAL-417. |
| MF-VAL-332 | `[[distance_metric_definitions]]` | vocabulary | Grid distance metric. |
| MF-VAL-336 | `[[affordance_templates]]`, `[[equipment_slot_definitions]]` | closure | Participant parent template and equipment-slot selection. |
| MF-VAL-351 | `[[consequence_frame_writes]]` | closure | Boundary fireability inspects the target frame writes without persisting them. |
| MF-VAL-361, MF-VAL-399, MF-VAL-400 | `[[area_shape_definitions]]` | vocabulary | Extent parameters, grid Cube selection and node extent requirements. |
| MF-VAL-368, MF-VAL-369 | `[[role_definitions]]` | vocabulary | Aggregations and binding role IDs; roles remain selected by named references. |
| MF-VAL-370, MF-VAL-374, MF-VAL-378, MF-VAL-382 | `[[entities]]`, `[[place_graphs]]`, `[[role_bindings]]` | admission | Subject/identity, seal ancestry, DM authority and binding constraints require live authority/instance facts; deliberately not copied as vocabulary. |
| MF-VAL-386, MF-VAL-388 | `[[entity_definitions]]`, `[[tag_value_definitions]]` | vocabulary | Spawn/DM selection catalogs and exact allowed_ids. |
| MF-VAL-389 | `[[condition_definitions]]`, `[[capability_definitions]]`, `[[extent_kind_definitions]]` | mixed | Condition grants use borrowed catalogs; graph/tag extent references retain spatial/tag policies. |
| MF-VAL-391 | `[[containment_policy_definition]]`, `[[object_state_definitions]]`, `[[resource_definitions]]`, `[[tag_value_definitions]]`, `[[condition_definitions]]`, `[[entities]]` | context | Existing existence/owner-only containment context; dependency predicate DSL is not reconstructed. |
| MF-VAL-404 | `[[outcome_templates]]` | closure | Claim-contention outcome, including its authored Arbitrate expression. |
| MF-VAL-407, MF-VAL-408 | `[[entity_definitions]]`, `[[entity_port_definitions]]` | closure | Port owner definitions and named out ports; authored entities are local-only, runtime machine IDs remain admission facts. |
| MF-VAL-415 | `[[pose_component_definitions]]` | vocabulary | Graph and grid elevation component selector. |
| MF-VAL-405 | `[[capability_definitions]]` | vocabulary | Frontier capability declaration references. |
