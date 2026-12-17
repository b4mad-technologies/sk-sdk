---
title: "Adapter conformance gate"
summary: "Run the shared adapter cases and review bounded surface exceptions."
kind: reference
audience: [maintainer]
quality: unverified
tags: [testing, architecture]
---

# Adapter conformance gate

Run `pnpm prepare:corpus && pnpm adapters:check` with the repository's Node
version. `pnpm test` includes this gate, so the SDK workflow's test job runs it.
The workflow fetches history and supplies its base commit for the exception
ratchet. Local runs use the merge base with `origin/main`.

One shared set of synthetic operations exercises the CLI, MCP and TypeScript
adapters. Cases cover empty and optional parameters, scalars and constraints,
literals, lists, objects, records, nullable and tagged unions, unknown values,
UUID format and tuples. A registry check refuses an unrepresented schema shape.
The suite distinguishes successful values, world rejections and thrown
infrastructure errors. It checks progress separately from results and aborts
before and during native/session invocations for each world lifetime.

CLI cases use the real command runner with a nested operation plugin. MCP
cases use the production descriptors, server registration, in-memory HTTP
transport, session binder and result projection. The synthetic MCP operation
is registered only in the test module. No test starts a world or daemon.

The runtime gate enumerates every canonical MCP contract, each role roster,
and the default CLI roster. It calls every canonical MCP callback except public
docs, whose server-local handler is intentional. Native factory coverage
includes DM and authority-only tools. The CLI metadata inventory in
`scripts/adapter-cli-metadata.json` records every operation's paths, positional
order and roles; an empty path list means it is outside the default CLI menus.
Held role schemas intentionally hide steering fields without impersonation
rights. Public docs uses audience-specific descriptions and feedback is a
separate gateway-local tool.

Executable failing fixtures demonstrate added CLI commands, added MCP tools,
same-name callback replacements, moved command paths and swapped positionals.
They first demonstrate the changed behavior through the real adapters, then
assert that the gate rejects it. A source inventory additionally checks
routing conditions, command tables and concrete MCP registration calls in every
production CLI and MCP source file, including new files, arrows and methods.
It fingerprints the actual routing/registration nodes, ignoring comments.

Existing handwritten nodes and unsupported MCP cases are listed in
`scripts/adapter-surface-exceptions.json`. Against a base containing that file,
the gate allows only unchanged entries or removals. Do not refresh fingerprints
to accommodate new handwritten dispatch: move it to the shared registry path.
The inventory is a regression guard, not a proof against arbitrary computed or
renamed dispatch. Runtime callback and metadata checks complement it.

MCP tuple validation translates array-valued `items` to prefixItems only in
an internal validation copy. Advertised schemas retain their original shape,
and the validator keeps the default JSON Schema 2020-12 dialect and keywords.
Nested tuples and mixed schemas are exercised through real in-memory calls.

Two MCP limitations remain explicit: the wire callback has no progress or
cancellation port. Negative fixtures preserve those limits; they do not
establish wire progress or cancellation conformance. Changing those behaviors
requires a separate transport decision.

The CLI Service observation regression tests exercise both `--control-token`
and full `--json` input against the canonical manipulation schema. The four
declared fields are `world_instance_id`, `generation`, `actor_id` and
`body_entity_id`; numeric fields are decimal strings. The CLI forwards that
observation unchanged to the session port and rejects undeclared fields before
opening a session. These offline checks prove parsing and forwarding; a mock
session does not establish server admission or reducer acceptance.

The MCP binding guard follows canonical schema paths for scalar operation
subjects, including `control_token.actor_id` and `control_tokens[].actor_id`.
A declared parent does not exempt its contents: undeclared private binding
fields remain refused, including inside array items and open payloads. These
arguments go to the existing session client without selecting a new caller,
world or body binding. Wire tests cover every canonical declaration of such
fields and retain refusal checks before invocation. Server admission and
concurrency checks remain authoritative after forwarding.
