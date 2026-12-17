# @spellkave/world-client

Host-neutral TypeScript SDK over generated Spellkave bindings. Runtime reads use
`SnapshotDb`; writes use typed `ActorClient` reducer methods. Server views and
reducers remain the authority boundary.

```sh
npm install @spellkave/world-client
```

[Guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/sdk/typescript-sdk.md) · [API reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/world-client.md)

Pure geometry now lives in `@spellkave/world-model`: import `createPlaceFrames`,
`exitDirection`, and `resolveEffectiveSpatialEnvironmentStates` there. The former
SDK subpaths `place-frame` and `environment-state` are removed.
The H3 adapter remains at `@spellkave/world-client/place-frame-geo`.

For direct SDK connections, supply `connect({ onShapeMismatch })` to forward
warn-mode contract mismatches to telemetry. The SDK always emits its diagnostic
lines and does not create an OTLP sink. `@spellkave/host` supplies the host
adapter automatically; direct hosts can pass its exported `emitShapeMismatchTelemetry`.

Public readers can optionally advertise `ground_items`, a list of entity definition
IDs or `["*"]`. Omitted or empty means no ground family. `PublicReaderPolicy`
describes an operator policy entry (bundle and role rather than display name).
Submit the complete policy through the Ops plugin's `world readers` operation;
the anonymous reader client has no authority to set it.

An opted-in `PublicFrame.rows.ground_items` contains only string `entity_id`,
`name`, `entity_def_id`, `place_node_id` and exact decimal `quantity`. The server
excludes contained things, equipped gear, bodies and definitions outside the
allowlist. Listing a definition makes its ground instances public independently
of player sensing. `projectPublicFrame` supplies stable item keys, exact quantity
strings and links to received places. `describeVisibleRows` classifies these as
instances and links them to unambiguous received place records. Unknown families
still remain searchable records. Limits or revocation make a frame unavailable;
consumers must discard the previous frame rather than infer an empty world.

This addition requires the server's ground-item minor release. Until released,
exercise candidate packages against a local build; do not enable production
policies on an older server.
