---
title: "Observe, attempt and recover through offered gameplay tools"
summary: "Orient a connected actor, use offered observation and attempt tools, then recover a refusal without guessing hidden targets or broader credentials."
kind: guide
tags: [player, dm, workflow, observation, recovery]
audience: [player, author]
---

# Observe, attempt and recover through offered gameplay tools

## Orient

Begin with the offered `spellkave_orient` tool. A connected gameplay context
belongs to the selected actor; reading public docs does not create or change that
context. A caller without an actor can still read this guide through an adapter
that offers `spellkave_docs`, but gameplay availability remains a separate check.

## Choose an attempt

Use `target` to select an exit by direction or destination name, a manipulation
subject by visible name (or `self`), or a sensing place by name or direction.
For example, after orientation in a world that offers these actions:

```sh
sk --profile player orient
sk --profile player move --target east
sk --profile player manipulate --action-id first_cell/absorb --target "Gold fleck"
sk --profile player manipulate --action-id first_cell/coat --target self
sk --profile player sense --query-kind smell --visibility Local --target "Shaded Shallow"
```

The corresponding PLAYER tools use the same fields: for example,
`spellkave_move({target: "east"})` and
`spellkave_sense({query_kind: "smell", visibility: "Local", target: "Shaded Shallow"})`.
Action and query identifiers remain world-authored vocabulary. `spellkave_sense_context`
and `orient.senseContext` list the current and visible adjacent places in `places`.
These are unassessed candidates: the world checks the range and rules when you act.
Omitting `sense.target` senses the current place, unless using an existing composite query.

Name resolution reads the current caller-visible scene for every invocation.
It matches exact names after trimming whitespace and ignoring case; it never
searches hidden or remembered entities. `self` is reserved for the controlled
body. An absent or ambiguous name returns `receipt.host_code: "malformed_args"`
and `receipt.target_resolution.status: "unknown"` or `"ambiguous"`, with visible
candidates and their existing references. Choose a unique visible name or use an
existing reference to disambiguate. A name that matches different exits by
both direction and destination is ambiguous, including parallel exits to the
same place. A resolved receipt records `receipt.target_resolution.target` even if the world
subsequently refuses the attempt. No attempt is retried automatically.

Existing addressing remains available: move with `rev` and `handle` or `edge_id`,
manipulate with `target_ref`, and sense with a composite `query_kind`.
Use exactly one addressing mode per call. Named manipulation can only target
something currently in the scene; a direct typed reference can still be tried
and lets the world give the out-of-range verdict.

`spellkave_manipulation_context` supplies independent action and target facts.
Its default answer is a bounded summary: open prompts, targets, participants,
the most relevant action rows, and `more_action_ids` naming every other
action. Pass `action_ids` for the syntax rows of named actions;
`detail: "full"` returns the whole registry (large, for programmatic readers).
Use its actual typed target and action with `spellkave_manipulate`; those facts
are not a promise that the attempt will be eligible. For sensing, use
`spellkave_sense_context` and a direct `spellkave_sense` attempt. Communication
uses `spellkave_communicate` with the current authored speech-act and target.
Inspect offered schemas for required arguments rather than inventing identifiers.

The `sk` CLI has its own help: an installed CLI exposes these tools through its
command aliases and `sk help <command>`. Hosted clients invoke the offered tool
names directly and need no shell.

## Recover and observe

Keep revisions, opaque handles and cursors within the actor/world context that
produced them. If a refusal or stale handle changes the available choices, obtain
fresh context and choose a currently disclosed attempt. Do not substitute another
principal, publisher credentials or a guessed hidden target.

Read returned consequences and world events before deciding the next step.
After an outcome that has not arrived yet, make a suitable offered observation
call; an asynchronous world may have changed since the previous reply. A missing
turn-based session does not by itself prevent exploration.

A move longer than your reach becomes a journey of several ticks. Pass
`wait_for_arrival_ms` to `spellkave_move` to wait for the arrival in the same
call. If the journey is still under way when the call returns, read
`spellkave_scene` with `wait_for_arrival_ms`: it waits up to that many
milliseconds, which the host may cap, and answers with the scene as it is then.
Its "journey_wait" status says how the wait ended: "ended" when you arrived,
"timed_out" with `arrives_in_ticks` while you are still travelling, and
"unsupported" when the host cannot wait. Re-reading the scene or the session
status in a loop costs calls and learns nothing sooner.

## DM and elevated-player limits

A DM task lens does not grant capabilities. Role presence, NPC takeover, time
control, scene setup and private hint delivery require their owning contracts and
host ports. This guide describes the established observation/attempt loop, not a
verified execution of those pending workflows.

## Proof boundary

This is package-owned workflow guidance derived from the canonical PLAYER
contracts. Source/schema checks prove tool names and guide distribution; they do
not prove a particular live actor's admission or a hosted role workflow. Public
docs neither read private world state nor execute the described attempts.

Response syntax may carry an optional `response_slot` in manipulation context,
from the public authored `ui.response-slot=<N>` action tag. This identifies
syntax independently of target admission. Trace details and `speech_heard`
events may carry optional `response` history with `action_id`, `slot`,
`occurrence_id` and a caller-visible `label`. A label resolves only from that
answered occurrence's presentation; a reused action or a newer prompt is not a
history link. Missing occurrence identity or inaccessible presentation stays a
neutral number. These MCP additions are optional and older clients ignore them.

Prompt presentation may include optional `response_refs`, keyed by exact
response action identity, from the occurrence's captured visible trace. A missing
ref has no description source. Refs are static authored definitions, not predicate
results. Action descriptors use nonempty template description text first, then
the authored action's world-public static description; with neither, they omit
the description. These are presentation facts and never certify admission.
