---
title: "Concepts"
summary: "Look up the shared concepts used by SDK clients and tool hosts."
kind: concept
audience: [developer]
quality: unverified
tags: [vocabulary]
---

# Concepts

- [World](reference/world-client/readers.md#export-worldstatus) — a running
  game with its own state and clock.
- [World target](reference/host/index.md#export-worldtarget) — the URL and
  database name a host connects to through `@spellkave/host`.
- [Credential](reference/host/index.md#export-worldcredential) — the host's
  explicit bearer and any host lease deadline. The world handshake determines
  the authenticated identity; a routing hint does not authenticate a caller.
- [Seat](reference/host/index.md#export-heldworldseat) — a playable position
  held by an identity. Seat actor IDs and body IDs have different meanings.
- [Body](reference/host/index.md#export-livesession) — the entity a character
  controls in the world. Actor attachment needs a body the caller may direct.
- [Scene](reference/world-client/readers.md#export-currentsceneprojection) — the place,
  targets, exits and traces visible from a body, within the caller's scope.
- [Action](reference/player-tools.md#spellkave_manipulate-player) — an attempt
  whose admission and effects are decided by the world. Discovery is not a grant.
- [Turn](reference/player-tools.md#spellkave_session_status-player) — a
  participant's chance to act in a turn-based encounter. Exploration can also
  happen outside an encounter.
