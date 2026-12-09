# @spellkave/sdk

Host-neutral TypeScript SDK over generated Spellkave bindings. Runtime reads use
`SnapshotDb`; writes use typed `ActorClient` reducer methods. Server views and
reducers remain the authority boundary.

```sh
npm install @spellkave/sdk
```

[Guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/sdk/typescript-sdk.md) · [API reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/sdk.md)

Pure geometry now lives in `@spellkave/world-events`: import `createPlaceFrames`,
`exitDirection`, and `resolveEffectiveSpatialEnvironmentStates` there. The former
SDK subpaths `place-frame` and `environment-state` are removed.
The H3 adapter remains at `@spellkave/sdk/place-frame-geo`.

For direct SDK connections, supply `connect({ onShapeMismatch })` to forward
warn-mode contract mismatches to telemetry. The SDK always emits its diagnostic
lines and does not create an OTLP sink. `@spellkave/session` supplies the host
adapter automatically; direct hosts can pass its exported `emitShapeMismatchTelemetry`.
