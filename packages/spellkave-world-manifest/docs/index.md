# Authoring docs — corpus index

<!-- Curated navigation for the package-owned authoring corpus. -->

Every doc in the composed public corpus, grouped by kind, with a one-line
summary from its owning metadata. World-author owns authoring prose and
patterns; CLI owns its workflow guide. This is the same corpus `spellkave_docs` serves to an
authoring agent — this page exists for browsing it as plain markdown (GitHub
render, no external site generator) instead of calling the tool or reading
`corpus.ts` source. The tool index supplies current counts.

New here? Start at [`README.md`](./README.md) (`onramp` — AUTHOR + PLAYER tools).
For an empty world, start with [your first place](first-place.md).
AUTHOR verb deep-dive: [`getting-started-with-verbs.md`](./getting-started-with-verbs.md).
Something broken? Troubleshooting repairs below, or `sk docs --query "<symptom>"`.

The PLAYER/DM tool surface is a separate registry in a separate package, not
part of this corpus — see
[the player and DM tool reference](../../../docs/reference/player-tools.md).

### Onramp — start here

| Doc | Summary |
|---|---|
| [`first-place`](./first-place.md) | Build a playable place from zero bundles, with spatial vocabulary, walking and an action. |
| [`onramp`](./README.md) | Start-here: AUTHOR + PLAYER tools, with TOML as the underlying model — not a gotcha encyclopedia. |

### Guides

| Doc | Summary |
|---|---|
| [`action-economy`](./action-economy.md) | Author fiction-ms channel pools, action costs, boundary refreshes, condition modifiers, and autonomy firing modes. |
| [`authoring-process`](./authoring-process.md) | The shared query-first, pre-check, proof-then-escalate process every authoring agent role builds on. |
| [`behavior-composition`](./behavior-composition.md) | Turn one declarative ActorBehavior object into the full capability/outcome/affordance/action/consequence chain. |
| [`can-i`](./can-i.md) | Ask a running world whether one body may perform one action now, and which check decides. |
| [`cli/workflows`](./../../../docs/guides/run-and-test/cli-workflows.md) | Choose the authoring or player loop, inspect arguments, recover a refusal and prove a supported change using the installed CLI. |
| [`containment-policies`](./containment-policies.md) | Author definition defaults and instance overrides for perceived contents and removal access, preserving personal possession. |
| [`damage-type-routing`](./damage-type-routing.md) | Author typed damage via a delta_source DSL expression that reads target resistance/immunity tags. |
| [`dm-oversight`](./dm-oversight.md) | Bind a DM role to a principal through a separate presence body, with bounded read oversight and authorised handover. |
| [`find-an-authoring-pattern`](./find-an-authoring-pattern.md) | Search by task, retrieve a complete pattern and worked example, and distinguish source evidence from installed or hosted proof. |
| [`getting-started-with-verbs`](./getting-started-with-verbs.md) | AUTHOR verb deep-dive (fireball flow) linked from onramp — not a rival start-here door. |
| [`grants`](./grants.md) | Delegate roles as the caller, inspect private bindings, expand a complete world snapshot and export/restore with explicit expiry recovery. |
| [`hosted-authoring-workflow`](./hosted-authoring-workflow.md) | Retrieve public help, choose a caller-owned presence and use offered scoped portable tools without server files. |
| [`lingering-hazard-zones`](./lingering-hazard-zones.md) | Author a self-pulsing hazard zone (Cloudkill, Stinking Cloud) that damages occupants each round, then fades. |
| [`long-running-actions`](./long-running-actions.md) | Author actions with real in-world duration (rituals, crafting, rests): the §5.10 promotion threshold, busy allow/break predicates, authored expiry, and opt-in resumable progress. |
| [`metadata-attachments`](./metadata-attachments.md) | Validated annotations (provenance, art, narration, persona) that are for humans/tools, never server behavior. |
| [`parameterized-scenes`](./parameterized-scenes.md) | Preview a data package, explicitly stage separate graph and population phases, and inspect partial receipts and cleanup limits. |
| [`patterns`](./patterns/index.md) | Problem-indexed pattern catalog (extra action, hazards, XP grants, dialog slots, …) — look here before filing a kernel gap. |
| [`patterns/actor-carried-feature-verb`](./patterns/actor-carried-feature-verb.md) | A granted class feature (Second Wind, Rage, Channel Divinity) must be usable wherever the hero is — in the tomb, not only at the room where it was granted — and spend its own uses. |
| [`patterns/advancement-choice`](./patterns/advancement-choice.md) | I need a choose-N menu (fighting style, subclass, ASI-or-feat, expertise) that a DM dialogue can render without hardcoding the member list in TypeScript. |
| [`patterns/advisory-action-cue`](./patterns/advisory-action-cue.md) | Several actions can be factually visible at once. An author wants to make a natural next step easier to discover (for example, speaking to a person or taking a visible exit), but … |
| [`patterns/advisory-action-default`](./patterns/advisory-action-default.md) | Advisory Action Default |
| [`patterns/before-filing-a-kernel-gap`](./patterns/before-filing-a-kernel-gap.md) | Three lanes filed Action Surge as a kernel gap although `extra-action-budget` existed; two filed "concentration needs damage facts" although condition hooks existed. Canon-warden … |
| [`patterns/blueprint-instance-override`](./patterns/blueprint-instance-override.md) | My scenario needs an NPC or encounter that "is a Commoner" / "is a Goblin" / "is three wolves at the bridge" — how do I place it without re-typing the stat block, and how do I cha… |
| [`patterns/bundle-movement-default`](./patterns/bundle-movement-default.md) | I want every edge in my bundle's place graphs to be walkable with the standard step policy and reach budget, without authoring a `place_edge_affordance` row on each edge. |
| [`patterns/companion-combat`](./patterns/companion-combat.md) | A friendly companion should follow the hero out of combat, fight with a named combat role when a scene session opens, never target the hero, and optionally spend a healing consuma… |
| [`patterns/companion-follow`](./patterns/companion-follow.md) | After a quest, an NPC should follow the hero along place-graph edges without a kernel pathfinding primitive. |
| [`patterns/computed-literal`](./patterns/computed-literal.md) | I need to write a resource delta whose magnitude was computed outside the DSL (NPC host read another entity, TS chose N XP, etc.). |
| [`patterns/condition-grant-and-suppression`](./patterns/condition-grant-and-suppression.md) | While a condition holds I need to grant or remove an ability to act (a capability), not just a fact a predicate might forget to read. |
| [`patterns/condition-hook-on-event`](./patterns/condition-hook-on-event.md) | "While I am concentrating, any damage forces a CON save." "While raging, the first hit each turn adds dice." "When I would drop to 0 HP, drop to 1 instead." The rule must fire by … |
| [`patterns/consumable-inventory-consume`](./patterns/consumable-inventory-consume.md) | A stackable inventory item (potion, scroll dose) must apply its own effect to the carrier and remove one unit from the stack when used, and must fail cleanly when the carrier does… |
| [`patterns/container-with-loot`](./patterns/container-with-loot.md) | A room needs a container (chest, cache, shelf) that visibly holds items a player can take, with no bespoke "search" or "open" action authored per adventure — reusing the SRD's own… |
| [`patterns/cross-party-capability-gate`](./patterns/cross-party-capability-gate.md) | A condition on one creature must open or close based on a capability held by someone else in the same roll — the attacker has Darkvision, the attacker has See Invisibility, the ta… |
| [`patterns/damage-type-routing`](./patterns/damage-type-routing.md) | I need fire/cold/etc. damage that respects immunity, resistance, and vulnerability without a kernel damage subsystem. |
| [`patterns/derived-value-mechanism`](./patterns/derived-value-mechanism.md) | I have a number that is computed rather than stored (a proficiency bonus, an ability modifier, a DC) — which mechanism do I author it with, and where is each one illegal? |
| [`patterns/dialog-choice-slots`](./patterns/dialog-choice-slots.md) | I need an NPC conversation with a small fixed set of answers (a menu, a quest accept/decline, a wizard step) without free text silently committing world state and without one affo… |
| [`patterns/directed-speech-anchor`](./patterns/directed-speech-anchor.md) | I need an NPC or player to say something to someone — broadcast to the room or directed at one body — so the right bodies perceive it and it does not follow anyone around. |
| [`patterns/dm-applied-extent-grant`](./patterns/dm-applied-extent-grant.md) | A gift or agreement should activate cross-graph reach at a story moment. Seeding that reach can disclose a remote companion's location and knowledge before the bond. The carried i… |
| [`patterns/draft-then-confirm-wizard`](./patterns/draft-then-confirm-wizard.md) | I need a guided character-creation or advancement form where choices remain a draft until confirmation admits the sheet and inventory changes. Explicit name and description adopti… |
| [`patterns/equip-gated-modifier`](./patterns/equip-gated-modifier.md) | An item (armor, shield, ring, magic item) provides a continuous numeric bonus or replacement (e.g. Armor Class, Speed, saving throw bonus) while equipped in a valid equipment slot… |
| [`patterns/extra-action-budget`](./patterns/extra-action-budget.md) | I need a feature that gives the actor one extra action this round (Action Surge), without inventing a new kernel primitive. |
| [`patterns/guided-dialogue`](./patterns/guided-dialogue.md) | I need an NPC that leads someone through several questions, where the order of the questions, which ones are skipped and which ones hang on an earlier answer are content I can cha… |
| [`patterns/identity-tag-capability-grant`](./patterns/identity-tag-capability-grant.md) | Every creature should be able to walk, attack, dodge, rest and attempt checks — how do I grant that once instead of copying capability rows onto every definition, and when is a di… |
| [`patterns/item-sourced-damage`](./patterns/item-sourced-damage.md) | I need to give a weapon — manufactured or a monster's Bite/Slam — its own damage so ONE shared attack verb deals the right amount, without a bespoke action per weapon or per creat… |
| [`patterns/kill-xp-grant`](./patterns/kill-xp-grant.md) | When a creature dies I need the killer to receive that corpse's XP worth immediately — not when someone later takes a "claim victory" verb. |
| [`patterns/lingering-hazard-zone`](./patterns/lingering-hazard-zone.md) | I need a Cloudkill / burning-room hazard that damages whoever stands in it each round, then fades, without the player re-casting every turn. |
| [`patterns/loot-table-drop`](./patterns/loot-table-drop.md) | A quest terminal or boss kill should pay a treasure item drawn from SRD rarity/CR guidance — without smuggling free-text item names into `roll_table` (int-draw only) and without a… |
| [`patterns/mastery-gated-attack-variant`](./patterns/mastery-gated-attack-variant.md) | I need an on-hit rider (Weapon Mastery Sap/Vex, Sneak Attack dice, …) that cannot live inside the shared melee/ranged success consequence, because the shared write either (a) rebo… |
| [`patterns/milestone-gate-terminal-flags`](./patterns/milestone-gate-terminal-flags.md) | My advancement beat gates on flags a much larger prior beat already set — do I have to replay that whole beat? |
| [`patterns/multiattack-ordinals`](./patterns/multiattack-ordinals.md) | I need a creature to make several attacks in one action (Multiattack), or an action whose numbers the shared attack archetype cannot host (flat damage, ability math that does not … |
| [`patterns/offer-gate-consume-guard-parity`](./patterns/offer-gate-consume-guard-parity.md) | An authored action is offered behind a gate (a phase state, a tag, a predicate on the world) and consumed by code that re-checks whether the thing is really ready. Two lists, two … |
| [`patterns/offer-vs-resolution-roll`](./patterns/offer-vs-resolution-roll.md) | I need an attack or check that can miss: where does the d20 go so the verb is always offered when it is attemptable, and only the act decides hit or miss? |
| [`patterns/operable-door`](./patterns/operable-door.md) | A player should open and close a door from either side. A closed or locked door should refuse a step, while the usual movement budget still applies. |
| [`patterns/party-extent-grant`](./patterns/party-extent-grant.md) | My DM (or a bonded item) must address a party member who is on ANOTHER place graph — the inn hearth to the tomb crypt — and a bigger `range_m` does not work. |
| [`patterns/post-commit-hit-reaction`](./patterns/post-commit-hit-reaction.md) | A feature should fire as an off-turn reaction after another creature's manipulate commits against you (a counter-blow, a post-hit heal). Opportunity Attack already shows the off-t… |
| [`patterns/proactive-level-up`](./patterns/proactive-level-up.md) | When the hero crosses the next XP threshold, the DM should call them over and offer the level-up — the player should not have to poll their own sheet. |
| [`patterns/prompt-occurrence`](./patterns/prompt-occurrence.md) | A speaker asks a closed question ("Which class?", "Stand with me? 1: yes, 2: I must pass"). The answers are ordinary authored actions the addressee could also fire for a totally d… |
| [`patterns/quest-composition`](./patterns/quest-composition.md) | I need a quest: an NPC offers it, the hero does something in the world, and when it is done the hero is rewarded — and there is no quest row kind. |
| [`patterns/quest-xp-grant`](./patterns/quest-xp-grant.md) | When a quest terminal fires I need to grant a fixed XP reward to the present party (not the killer). |
| [`patterns/resource-spend-with-option-menu`](./patterns/resource-spend-with-option-menu.md) | I have a shared pool (spell slots, Channel Divinity uses) and several effects that each spend one use — how do I author the pool once and branch the menu? |
| [`patterns/rest-boundary-resource-refill`](./patterns/rest-boundary-resource-refill.md) | Class features and spell slots declare `recovery_rule` (`long_rest`, `short_rest_partial_long_rest_full`, …) but that field is **documentary** — the kernel never scans it. Complet… |
| [`patterns/role-driven-brain`](./patterns/role-driven-brain.md) | I have many enemies in many encounters and need each to fight sensibly (archers keep range, brutes charge, leaders hang back) without writing a bespoke seat per creature. |
| [`patterns/tag-membership-menu`](./patterns/tag-membership-menu.md) | I need a list (all fighting styles, all wizard spells of level 1, every skill) for a menu or a filter, or a finite reference table (ability-score meaning bands, DC bands) for auth… |
| [`patterns/trace-perceptibility-window`](./patterns/trace-perceptibility-window.md) | I need a perceivable thing that is either an event (heard only as it happens — speech) or a standing mark (a slime trail, a scorch — findable whenever someone walks in), or someth… |
| [`patterns/watch-reader-manifest-closure`](./patterns/watch-reader-manifest-closure.md) | An NPC watch runs on one connection and declares that connection's tables once, in its own `subscribeReaders` call. Hosts then inject callbacks — "who is the hero", "who is presen… |
| [`personas/access`](./../../../docs/guides/player-and-npc/persona-routes.md) | Route author, DM, player, observer and operator tasks to package-owned guidance using the available access surface, without inferring authority. |
| [`place-graph-occupancy`](./place-graph-occupancy.md) | Two-call playbook: map_graph for the picture, entities fields=preferred for names by place_node_id. |
| [`playable-seats`](./playable-seats.md) | Distinguish authored SRD seat offers from current live claimed/embodied state, with Explorer searches and the existing seat reader. |
| [`player/workflows`](./../../../docs/guides/player-and-npc/player-loop.md) | Orient a connected actor, use offered observation and attempt tools, then recover a refusal without guessing hidden targets or broader credentials. |
| [`reading-a-world`](./reading-a-world.md) | get and describe read admitted authored instances through publisher or role-scoped readers; inspect reads files; query reads definitions and the workspace. |
| [`roles`](./roles.md) | Define and aggregate capability vocabulary, bind roles to principals through presences, and inspect composition and realised or inert bindings with explain. |
| [`rule-bench`](./rule-bench.md) | Offline DSL expression and rule benching without a running node: facts shapes, chosen dice mechanics, traces, and resolution timing. |
| [`spell-authoring-best-practices`](./spell-authoring-best-practices.md) | How to add a spell without hand-wiring a dozen rows or drifting into lint-flagged duplication. |

### Planning references — unimplemented or historical

| Doc | Summary |
|---|---|
| [`evidence/auth-56-hosted-mcp`](./../../../packages/spellkave-world-manifest/docs/evidence/auth-56-hosted-mcp.md) | Versioned native real-caller public guidance capture, independent postconditions and whole-journey cost; no deployed-service claim. |
| [`evidence/auth-56-hosted-mcp-transcript`](./../../../packages/spellkave-world-manifest/docs/evidence/auth-56-hosted-mcp-transcript.md) | Identity, assertions and cost for the archived integration run. |
| [`evidence/auth-56-installed-cli`](./../../../docs/maintainers/installed-cli-evidence.md) | Historical partial installed-candidate capture; exact artifact, assertions, sanitized transcript and pinned text cost. |
| [`hosted-authoring-guidance`](./hosted-authoring-guidance.md) | Reference verified local scene setup and the remaining atomic DM hand-over story, with explicit hosted deployment limits. |

### Reference

| Doc | Summary |
|---|---|
| [`dsl-grammar`](./dsl-grammar.md) | Generated operator reference for the predicate/outcome DSL used inside `_source` fields. |
| [`fixture-correctness`](./fixture-correctness.md) | The single source of truth for authoring a world-fixtures bundle correctly — every enforcer points here. |
| [`interaction-dsl-and-world-authoring`](./interaction-dsl-and-world-authoring.md) | The broader interaction model: entities, containment, affordances, niches, outcomes, conditions, target refs. |
| [`manifest-format`](./manifest-format.md) | Generated TOML row/field reference for every manifest row kind, derived from the Rust schema crate. |
| [`osm-mapping`](./osm-mapping.md) | What to author (origin cell, sheet positions, portal edges, floors, extents, map layers) for a place to appear on the OSM-native world map, and the tags external OSM tools see. |
| [`privileges`](./privileges.md) | Every authority gate compiled into the server: named capabilities, operator identity, and elevation grants. |

### Troubleshooting

| Doc | Summary |
|---|---|
| [`actor-identity-bindings`](./repairs/actor-identity-bindings.md) | [[actor_identities]] binds a SpacetimeDB login identity to an authored actor. |
| [`actor-stat-self-only`](./repairs/actor-stat-self-only.md) | Gotcha — there is no cross-actor resource read/write shape. In an |
| [`adjacent-moves-ungated`](./repairs/adjacent-moves-ungated.md) | listAdjacentMoves (packages/spellkave-world-client/src/core/movement.ts) iterates |
| [`affordance-needs-niche-attachment`](./repairs/affordance-needs-niche-attachment.md) | **Gotcha — granting a capability via actor_capabilities does not, by |
| [`apply-status-claim-lock`](./repairs/apply-status-claim-lock.md) | r_manipulate classifies a resolved action's consequence as *steering-shaped* |
| [`authoring-observability`](./repairs/authoring-observability.md) | Observer knowledge is the canonical read surface for fog-of-war style |
| [`condition-capability-grant-and-suppression`](./repairs/condition-capability-grant-and-suppression.md) | Both fields on `[[condition_definitions]]` are lists of `capability_id`s, and |
| [`edge-traversal-resource-seed`](./repairs/edge-traversal-resource-seed.md) | Two facts compound here. First, evaluate_edge_traversal_affordances |
| [`effective-condition-modifiers`](./repairs/effective-condition-modifiers.md) | actor.stat("my/state") and target.stat("my/state") always read the authored |
| [`empty-predicate-source`](./repairs/empty-predicate-source.md) | **Gotcha — predicate_bool is not a decorative default; it is the literal |
| [`equip-item-target-ref`](./repairs/equip-item-target-ref.md) | **Gotcha — entity:<id> vs item:<id> target refs resolve through DIFFERENT |
| [`grid-anchor-forfeits-kill-zone`](./repairs/grid-anchor-forfeits-kill-zone.md) | An actor's combat_grid_blueprint seat is normally snapped from its authored |
| [`has-item-dead-in-manipulate`](./repairs/has-item-dead-in-manipulate.md) | **This gotcha no longer applies.** |
| [`hosted-world-observability`](./repairs/hosted-world-observability.md) | A hosted world's NPC cycles and tool outcomes are visible to the world |
| [`join-session-global-scope`](./repairs/join-session-global-scope.md) | A JoinSession { participant_ref: "Actor" } frame-write (mid-combat |
| [`leave-session-relocates`](./repairs/leave-session-relocates.md) | Skip a body without removing it via turn_eligibility_pred; LeaveSession relocates the leaver |
| [`manipulate-ref-niche-attachment`](./repairs/manipulate-ref-niche-attachment.md) | **Gotcha — the generic (entity:<id>/item:<id>) manipulate-target |
| [`manipulate-success-on-provenance`](./repairs/manipulate-success-on-provenance.md) | createActorClient(session, id, { successOnProvenance: true }) makes |
| [`mass-stand-down-apply-status`](./repairs/mass-stand-down-apply-status.md) | A single deterministic act (e.g. an NPC leader calling off its allies) can |
| [`milestone-gate-terminal-flags`](./repairs/milestone-gate-terminal-flags.md) | A milestone/advancement beat that gates on flags a much larger prior beat |
| [`modify-resource-floored-noop`](./repairs/modify-resource-floored-noop.md) | Resources clamp at min_value (srd/hp's is 0). A consequence that deals |
| [`no-knowledge-seed-primitive`](./repairs/no-knowledge-seed-primitive.md) | **Gotcha — the only manifest knowledge-writer is CopyKnowledgeRow |
| [`npc-needs-driver`](./repairs/npc-needs-driver.md) | Spellkave's module has a hard rule: **it contains no actor decision |
| [`ordered-resource-grants`](./repairs/ordered-resource-grants.md) | consequence_frame_writes execute by ascending ordinal, and each |
| [`region-scale-geography`](./repairs/region-scale-geography.md) | **Gotcha — a beat brief's "region nodes: ZERO" open flank can go stale the |
| [`relocate-entity-ungated`](./repairs/relocate-entity-ungated.md) | A consequence that must move an actor somewhere it did NOT choose to walk |
| [`remove-item-deletes-stack`](./repairs/remove-item-deletes-stack.md) | `RemoveItem`'s quantity split has two |
| [`running-an-authored-act`](./running-an-authored-act.md) | Runbook of non-obvious requirements for an authored act to actually fire through r_manipulate, in bite order. |
| [`self-eligible-reaction-budget`](./repairs/self-eligible-reaction-budget.md) | The rule, as it stands today. self_eligible = true has two independent |
| [`sibling-resource-predicate-seeds`](./repairs/sibling-resource-predicate-seeds.md) | **Gotcha — seeding one resource pool does NOT seed a sibling pool with the |
| [`target-has-capability-dead`](./repairs/target-has-capability-dead.md) | **Gotcha — target.has_capability(...) parses and seeds cleanly, then never |
| [`weapon-stricter-affordance-variant`](./repairs/weapon-stricter-affordance-variant.md) | Two entity_definitions can represent "the same" item (e.g. srd/item/shortbow |

### Tool reference (generated)

| Doc | Summary |
|---|---|
| [`tool-reference`](./tool-reference.md) | Generated schema reference for the AUTHOR verb registry (`authorFacingToolDefinitions` / `AUTHOR_TOOL_NAMES`), walked structurally from their own TypeBox parameters. |

### Worked examples (`docs/examples/**`)

Each example is a validated `.toml` fixture plus a `.md` walkthrough. Tags
come from the example's own sidecar metadata.

| Example | Intent | Tags |
|---|---|---|
| [`aoe-damage-spell`](./examples/aoe-damage-spell.md) | Add an area-of-effect blast that damages every co-located actor (ForEachActorInRadius + ModifyResource). | aoe, spell, damage, for-each-actor, modify-resource, frame-write |
| [`authored-dark-cave`](./examples/authored-dark-cave.md) | Seed ambient spatial state from TOML and make authored traversal and manipulation predicates read it. | spatial, environment-state, movement, manipulation, predicate, cave |
| [`communicate-with-actor`](./examples/communicate-with-actor.md) | Add a co-located NPC that can be addressed with core communication. | communication, actor, entity-definition, affordance, npc |
| [`definition-seed-statblock`](./examples/definition-seed-statblock.md) | Give a creature definition its own HP and innate Multiattack so every spawned instance inherits them; also covers the definition-level containment/equipment seeds that spawn a fresh carried/equipped child instance. | entity-definition, object_state, capability, statblock, seed, containment, equipment |
| [`spatial-minimal-cell`](./examples/spatial-minimal-cell.md) | Add the smallest valid spatial cell with one graph and one node. | spatial, place_graph, place_node |
| [`spell-identity-minimal`](./examples/spell-identity-minimal.md) | Author the clean, lint-clean end-state of a spell: one identity (capability_id == entity_def_id == required_capability), one cast action with no twin, taxonomy tags on the identity only. | spell, identity, emit-spell, best-practice, lint, capability, render-discipline |
| [`weighted-int-roll-table`](./examples/weighted-int-roll-table.md) | Add a weighted non-identity int roll_table for non-die DSL draws (not a smuggled dN). | roll_table, dsl, weighted |
