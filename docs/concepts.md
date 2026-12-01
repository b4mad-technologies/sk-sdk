# Concepts

- [World](reference/sdk/readers.md#export-worldstatus) — a running game. It
  has its own state and clock.
- [Body](reference/player-tools.md#spellkave_actor_principals-dm) — the entity a
  character inhabits. It is the character's presence in the world.
- [Seat](reference/sdk/readers.md#export-seatrow) — a playable position.
  A player identity can claim it to play a character.
- [Scene](reference/sdk/readers.md#export-currentsceneprojection) — the place
  and nearby targets visible from your character's body. It can show exits,
  other characters, objects, and traces.
- [Action](reference/player-tools.md#spellkave_manipulate-player) — something
  your character attempts. The world decides whether the attempt can proceed.
- [Turn](reference/player-tools.md#spellkave_session_status-player) — a
  participant's chance to act in a turn-based encounter. Exploration can also
  happen outside a turn-based encounter.
