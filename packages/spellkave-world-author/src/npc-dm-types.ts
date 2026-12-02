// embedded-manifest: {"category":"production_schema_constructor","rationale":"Compile-time interfaces describe the strict opt-in DM carrier data validated by shared Rust; they contain no authored world instances or grants.","signatures":["schema_shape"]}
/** Carrier data types. Shared Rust schemas perform authoritative admission. */
export interface DmDutySource {
	schema_version: number;
	bundle_id: string;
	body_key: string;
	quest_prerequisites: DmDutyQuestPrerequisite[];
	quest_board: DmDutyQuestBoard;
	layer_topology: DmDutyLayerTopology;
	routes: DmDutyRoutes;
	vessels: DmDutyVessels;
	persona: DmDutyPersona;
	creation: DmDutyCreation<DmDutyJobKit>;
	advancement: DmDutyAdvancement;
	dialog: DmDutyDialog;
	companions: DmDutyCompanions;
	watches: DmDutyWatches;
	srd: DmSrdTables;
}
/**
 * Published duty configuration with references and hashes tying it to the quest catalog
 * and presentation documents. Published kits carry only runtime data.
 */
export interface DmDutyDocument {
	schema_version: number;
	bundle_id: string;
	body_key: string;
	quest_prerequisites: DmDutyQuestPrerequisite[];
	quest_board: DmDutyQuestBoard;
	layer_topology: DmDutyLayerTopology;
	catalog_namespace: string;
	catalog_content_hash: string;
	catalog_publication_id: string;
	presentation_content_hash: string;
	routes: DmDutyRoutes;
	vessels: DmDutyVessels;
	persona: DmDutyPersona;
	creation: DmDutyCreation<DmDutyRuntimeKit>;
	advancement: DmDutyAdvancement;
	dialog: DmDutyDialog;
	companions: DmDutyCompanions;
	watches: DmDutyWatches;
	srd: DmSrdTables;
	content_hash: string;
	publication_id: string;
}
/**
 * Lists the quest references configured for the DM's quest board.
 */
export interface DmDutyQuestBoard {
	quest_refs: string[];
}
/**
 * Declares layer order and the relationship between companion offers and the quest board,
 * including which layers suppress companion offers.
 */
export interface DmDutyLayerTopology {
	ordered_ids: string[];
	companion_offer_id: string;
	quest_board_id: string;
	companion_yields_to: string[];
}
/**
 * Links a quest to quests whose rewards must already have been granted before it is
 * eligible.
 */
export interface DmDutyQuestPrerequisite {
	quest_ref: string;
	requires_rewarded_quests: string[];
}
/**
 * Links regional, character creation, advancement, and authoring duties to the principal's
 * declared role bindings.
 */
export interface DmDutyRoutes {
	region_binding_id: string;
	creation_binding_id: string;
	advancement_binding_id: string;
	graph_author_binding_id: string;
	bundle_author_binding_id: string;
}
export interface DmDutyVessels {
	candidate_key: string;
	candidate_blueprint_id: string;
	creation_station_node_id: string;
	rest_node_id: string;
	hero_resolution: string;
	party_companion_keys: string[];
}
export interface DmDutyPersona {
	slug: string;
	tag: string;
	niche_id: string;
	applied_level_state_id: string;
}
/**
 * Groups the actions, states, choices, and dialogue used during character creation. The
 * kit type distinguishes the authored item lists from the reduced published kit data.
 */
export interface DmDutyCreation<K> {
	open_seat_action_id: string;
	open_action_id: string;
	finish_action_id: string;
	induct_action_id: string;
	identify: DmDutyIdentify;
	text: DmDutyTextActions;
	pending: DmDutyPending;
	kit_granted_state_id: string;
	kit_granted_value: number;
	wizard: DmDutyWizard;
	guide: DmDutyGuide;
	sheet_sets: DmDutySheetSet[];
	classes: DmDutyClass[];
	species: DmDutyOrigin[];
	backgrounds: DmDutyOrigin[];
	training: DmDutyTraining;
	kits: K[];
	starter_kit: DmDutyStarterKit;
	input_field_keys: { name: string; appearance: string; backstory: string };
	presentation_vocabulary: DmDutyCreationPresentationVocabulary;
	observation_vocabulary: DmDutyObservationVocabulary;
	limits: DmDutyLimits;
}
/**
 * Maps class, species, and background selections to their respective identification
 * actions.
 */
export interface DmDutyIdentify {
	class_action_id: string;
	species_action_id: string;
	background_action_id: string;
}
/**
 * Maps the authored name, appearance, and backstory fields to the actions that record
 * those values.
 */
export interface DmDutyTextActions {
	name_action_id: string;
	appearance_action_id: string;
	backstory_action_id: string;
}
/**
 * Collects the per-field state and actions used while ability scores or creation text
 * await an answer.
 */
export interface DmDutyPending {
	scores: DmDutyPendingField;
	name: DmDutyPendingField;
	appearance: DmDutyPendingField;
	backstory: DmDutyPendingField;
}
/**
 * Associates a pending condition with actions that open and close entry for one creation
 * field.
 */
export interface DmDutyPendingField {
	condition_id: string;
	open_action_id: string;
	close_action_id: string;
}
/**
 * Associates an ability and its accepted aliases with the state where its observed value
 * is read.
 */
export interface DmDutyAbilityState {
	ability: string;
	aliases: string[];
	state_id: string;
}
/** The order of the creation questions (`ledger/designs/guided-dialogue-tree.md`). */
export interface DmDutyGuide {
	steps: DmDutyGuideStep[];
}
/**
 * Defines a question in the guided creation flow, with its input or choices and optional
 * rules for when it appears.
 */
export interface DmDutyGuideStep {
	id: string;
	title: string;
	source?: string;
	options?: { id: string; label: string; description?: string; ref?: string }[];
	pick?: { min: number; max: number };
	input?: string;
	show_when?: { answered: string } | { unanswered: string };
	depends_on?: string[];
	reopen?: boolean;
	paged?: boolean;
	announce_remaining?: boolean;
	listed?: boolean;
}
/**
 * Configures the actions and tracked phases for editing, confirming, discarding, and
 * navigating a creation draft.
 */
export interface DmDutyWizard {
	confirm_token: string;
	discard_action_id: string;
	back_action_id: string;
	forward_action_id: string;
	enter_name_action_id: string;
	describe_appearance_action_id: string;
	describe_backstory_action_id: string;
	set_scores_action_id: string;
	adopt_scores_action_id: string;
	adopt_name_action_id: string;
	adopt_appearance_action_id: string;
	adopt_backstory_action_id: string;
	phase_state_id: string;
	phase_actions: DmDutyValueAction[];
}
/**
 * Associates a numeric selector with an action in a phase or dialogue dispatch table.
 */
export interface DmDutyValueAction {
	value: number;
	action_id: string;
}
/**
 * Associates a character sheet state with the actions used to set and clear it.
 */
export interface DmDutySheetSet {
	state_id: string;
	set_action_id: string;
	clear_action_id: string;
}
/**
 * Associates a class selection with its entity definition, sheet and advancement actions,
 * and character creation choices.
 */
export interface DmDutyClass {
	slug: string;
	identity_tag: string;
	entity_definition_id: string;
	pick_token: string;
	advance_action_id: string;
	sheet_action_id: string;
	advancement_tags: DmDutyAdvancementTag[];
	catalog: DmDutyClassCatalog;
}
/**
 * Records a class feature tag for a level and the capability definitions still missing for
 * that tag.
 */
export interface DmDutyAdvancementTag {
	level: number;
	tag: string;
	missing_capability_definitions: string[];
}
/**
 * Describes the skill, feature, spell, and equipment selections offered when creating a
 * character of one class.
 */
export interface DmDutyClassCatalog {
	classSlug: string;
	skills: DmDutySkills;
	choiceGroups: DmDutyChoiceGroup[];
	cantripsKnown: number;
	cantripOptions: DmDutySpellOption[];
	preparedCount: number;
	preparedOptions: DmDutySpellOption[];
	kit: DmDutyKitMenu;
	equipmentChoices: DmDutyEquipmentMenu[];
}
/**
 * Defines how many skill proficiencies a character chooses and which capabilities
 * correspond to the listed skills.
 */
export interface DmDutySkills {
	chooseN: number;
	skillNames: string[];
	skillCapabilityIds: string[];
	sourceText: string;
}
/**
 * Defines a feature choice quota, eligible capabilities, and guidance for initial and
 * revised choices.
 */
export interface DmDutyChoiceGroup {
	choiceGroup: string;
	chooseN: number;
	memberCapabilityIds: string[];
	/** The definition each member grants, parallel to `memberCapabilityIds` (optional before sk-jay0.1.76.19.20). */
	memberGrantRefs?: string[];
	recommended: string | null;
	rechoose: string;
}
/**
 * Describes a selectable spell capability and its display label, with a spell definition
 * reference when available.
 */
export interface DmDutySpellOption {
	slug: string;
	capabilityId: string;
	definitionRef: string | null;
	displayName: string;
}
/**
 * Presents lettered starting kit choices alongside the source wording for those choices.
 */
export interface DmDutyKitMenu {
	options: DmDutyKitOption[];
	sourceText: string;
}
/**
 * Labels one starting kit choice with the selector used by the creation menu and the text
 * the player sees.
 */
export interface DmDutyKitOption {
	letter: string;
	description: string;
}
/**
 * Describes one lettered equipment choice and whether it uses a tool proficiency, with the
 * available item options.
 */
export interface DmDutyEquipmentMenu {
	letter: string;
	sourceText: string;
	usesToolProficiency: boolean;
	options: DmDutyEquipmentOption[];
}
/**
 * Names an item definition offered during creation and the optional proficiency capability
 * that accompanies it.
 */
export interface DmDutyEquipmentOption {
	entityDefId: string;
	displayName: string;
	proficiencyCapabilityId: string | null;
}
/**
 * Connects a species or background selection token to its identity tag and authored
 * definition.
 */
export interface DmDutyOrigin {
	slug: string;
	identity_tag: string;
	pick_token: string;
	definition_ref: string;
}
/**
 * Groups the action mappings for creation-time skills, feature choices, spells,
 * proficiencies, and origin feats.
 */
export interface DmDutyTraining {
	skill: DmDutyTrainingKind;
	choice_member: DmDutyTrainingKind;
	cantrip: DmDutyTrainingKind;
	prepared_spell: DmDutyTrainingKind;
	proficiency: DmDutyTrainingKind;
	origin_feat: DmDutyTrainingKind;
}
/**
 * Associates a kind of training with its members and with a dispatch action when one is
 * configured.
 */
export interface DmDutyTrainingKind {
	action_id: string | null;
	members: DmDutyTrainingMember[];
}
/**
 * Associates a training capability with its feature tag and authored availability value.
 */
export interface DmDutyTrainingMember {
	capability_id: string;
	feature_tag: string;
	availability: string;
}
/**
 * Associates the text shown for a class kit choice with the item definition that
 * implements it.
 */
export interface DmDutyKitChoice {
	source_text: string;
	entity_definition_id: string;
}
/**
 * Publishes a class kit selection and its action without the authored item creation rows.
 */
export interface DmDutyRuntimeKit {
	class_slug: string;
	letter: string;
	choices: DmDutyKitChoice[];
	action_id: string;
}
/**
 * Defines a selectable class kit with both the runtime action and the item list omitted
 * from the compiled duty document.
 */
export interface DmDutyJobKit {
	class_slug: string;
	letter: string;
	choices: DmDutyKitChoice[];
	action_id: string;
	items: DmDutyKitItem[];
}
/**
 * Supplies an item definition and quantity inside an authored kit, with optional parent
 * and equipment slot placement.
 */
export interface DmDutyKitItem {
	entity_definition_id: string;
	count: number;
	parent_index: number | null;
	slot_id: string | null;
}
/**
 * Identifies the base equipment definitions and weapon slot used for the default starting
 * loadout.
 */
export interface DmDutyStarterKit {
	bundle_id: string;
	weapon_definition_id: string;
	weapon_slot_id: string;
	field_kit_definition_id: string;
	torch_definition_id: string;
	rations_definition_id: string;
}
/**
 * Declares the trace, token, condition, and state vocabulary used to interpret
 * observations during guided creation.
 */
export interface DmDutyObservationVocabulary {
	class_tag_prefix: string;
	menu_tokens: DmDutyMenuTokens;
	speech_trace_kind_id: string;
	drafting_condition_id: string;
	level_state_id: string;
	hp_state_id: string;
	xp_state_id: string;
	appearance_state_id: string;
	backstory_state_id: string;
	ability_states: DmDutyAbilityState[];
	speed_state_id: string;
}
/** Observed candidate speech syntax, never executable authority. */
export interface DmDutyMenuTokens {
	namespace_prefix: string;
	array_adopt_token: string;
	class_prefix: string;
	species_prefix: string;
	background_prefix: string;
	skill_prefix: string;
	choice_prefix: string;
	cantrip_prefix: string;
	prepared_prefix: string;
	kit_prefix: string;
	parsed_scores_prefix: string;
	parsed_name_prefix: string;
	parsed_appearance_prefix: string;
	parsed_backstory_prefix: string;
	codecs: {
		slug: "ascii-lowercase-hyphen/v1";
		reference: "js-dot-plus/v1";
		choice: "base64url-utf8-lossy/v1";
		kit: "ascii-uppercase-one/v1";
		adopted_text: "lowercase-hex-utf8-fatal/v1";
	};
	score_digits: number;
	score_ability_order: string[];
}
/**
 * Supplies the point-buy bounds and budget plus length limits for character creation text
 * fields.
 */
export interface DmDutyLimits {
	point_buy_min: number;
	point_buy_max: number;
	point_buy_budget: number;
	max_name_chars: number;
	max_appearance_chars: number;
	max_backstory_chars: number;
}
export interface DmDutyAdvancement {
	max_level: number;
	enroll_action_id: string;
	offer_action_id: string;
	apply_action_id: string;
	draft_open_action_id: string;
	draft_close_action_id: string;
	accepted_state_id: string;
	pending_hp_state_id: string;
	accept_action_id: string;
	decline_action_id: string;
	steady_action_id: string;
	daring_action_id: string;
	confirm_action_id: string;
	discard_action_id: string;
	ask_action_id: string;
	phase_condition_id: string;
	telepathy_action_id: string;
	teleport_action_id: string;
	return_action_id: string;
	limbo_node_id: string;
	return_node_id: string;
	draft_opener_policy: string;
}
/**
 * Maps dialogue state and numeric menu or prompt selectors to the actions that emit speech
 * and process choices.
 */
export interface DmDutyDialog {
	say_action_id: string;
	speech_action_id: string;
	open_state_id: string;
	prompt_state_id: string;
	ask_menu_actions: DmDutyValueAction[];
	open_actions: DmDutyValueAction[];
	prompt_actions: DmDutyValueAction[];
	choice_actions: DmDutyValueAction[];
	runtime_prompt_selector: number;
	slot_count: number;
}
export interface DmDutyCompanions {
	offer: DmDutyCompanionOffer;
	rogue: DmDutyRogue;
	level_sync_keys: string[];
}
export interface DmDutyCompanionOffer {
	accept_slot: number;
	decline_slot: number;
	open_count: number;
	minimum_level: number;
	agreement_state_id: string;
	accept_action_id: string;
	decline_action_id: string;
	reopen_action_id: string;
	reopen_terms: string[];
}
export interface DmDutyRogue {
	entity_key: string;
	blueprint_id: string;
	spawn_node_id: string;
	agreement_state_id: string;
	spawned_state_id: string;
	join_action_id: string;
	initial_level: number;
	resume_level: number;
	hp_at_resume_level: number;
}
/**
 * Groups the authored configuration for initiative, experience awards, bonding, and
 * advancement threshold watches.
 */
export interface DmDutyWatches {
	initiative: DmDutyInitiative;
	kill_xp: DmDutyKillXp;
	quest_xp: DmDutyQuestXp;
	bond: DmDutyBond;
	threshold: DmDutyThreshold;
	quest_loot_enabled: boolean;
	labels: DmDutyWatchLabels;
}
/**
 * Defines the binding, action, and session definition for calling initiative, with tags
 * and capabilities used to identify participants and triggers.
 */
export interface DmDutyInitiative {
	mode: string;
	binding_id: string;
	call_action_id: string;
	session_definition_id: string;
	trigger_capability_ids: string[];
	party_tag_id: string;
	hostile_tag_id: string;
	hostile_actor_keys: string[];
}
/**
 * Names the death condition and experience states used by the kill watch, plus its spend
 * and award actions.
 */
export interface DmDutyKillXp {
	dead_condition_id: string;
	dead_condition_suffix: string;
	xp_value_state_id: string;
	xp_state_id: string;
	spend_action_id: string;
	award_action_id: string;
}
/**
 * Selects the quests whose completion contributes experience and the policy used to select
 * its recipients.
 */
export interface DmDutyQuestXp {
	quest_refs: string[];
	recipient_policy: string;
}
/**
 * Connects the companion and bonding item to the states, condition, and actions used to
 * record a bond.
 */
export interface DmDutyBond {
	companion_key: string;
	stone_definition_id: string;
	carried_state_id: string;
	recorded_state_id: string;
	companion_bonded_state_id: string;
	bond_condition_id: string;
	record_action_id: string;
	mark_action_id: string;
}
export interface DmDutyThreshold {
	hero_policy: string;
}
/**
 * Supplies the log prefix and handles used to identify the configured watches in
 * diagnostics.
 */
export interface DmDutyWatchLabels {
	log_prefix: string;
	initiative_handle: string;
	kill_xp_handle: string;
	quest_xp_handle: string;
	bond_handle: string;
	threshold_handle: string;
}
/**
 * Bundles rules tables for character origins and classes, skill choices, experience
 * thresholds, point buy, and spellcasting progression.
 */
export interface DmSrdTables {
	classes: DmSrdClass[];
	species: DmSrdSpecies[];
	backgrounds: DmSrdBackground[];
	skills: DmSrdSkill[];
	xp_thresholds: Record<string, number>;
	point_costs: Record<string, number>;
	caster_profiles: DmSrdCasterProfile[];
	caster_payloads: Record<string, DmSrdCasterPayload>;
	spell_slot_grants: DmSrdSlotGrant[];
}
/**
 * Provides class source text and mechanical defaults for initial ability scores, hit
 * points, and class-specific defense.
 */
export interface DmSrdClass {
	slug: string;
	displayName: string;
	primaryAbilityText: string;
	skillProficienciesText: string;
	startingEquipmentText: string;
	hitDieSize: number;
	level1HpBase: number;
	fixedHpPerLevelBase: number;
	unarmoredDefenseExtraAbility: string | null;
	standardArray: Record<string, number>;
	sourcePk: string;
}
/**
 * Provides a species' selection identity and movement speed in cells.
 */
export interface DmSrdSpecies {
	slug: string;
	displayName: string;
	speedCells: number;
}
/**
 * Provides a selectable background with the skill capabilities and origin feat it
 * supplies.
 */
export interface DmSrdBackground {
	slug: string;
	displayName: string;
	skillCapabilityIds: string[];
	featEntityId: string;
}
export interface DmSrdSkill {
	slug: string;
	displayName: string;
}
/**
 * Identifies a class's spellcasting ability and feature, with references to source text
 * and the ritual-casting flag.
 */
export interface DmSrdCasterProfile {
	classSlug: string;
	classDisplayName: string;
	ability: string;
	abilityAnchor: string;
	featureSlug: string;
	featureAnchor: string;
	ritualCasting: boolean;
	classSourcePk: string;
}
/**
 * Carries a class's spellcasting ability and feature along with prepared spell and
 * optional cantrip counts by level.
 */
export interface DmSrdCasterPayload {
	class: string;
	ability: string;
	feature: string;
	ritual_casting: boolean;
	prepared_spells_by_level: Record<string, number>;
	cantrips_known_by_level?: Record<string, number> | null;
}
/**
 * Records how many spell slots of one tier a class receives at a particular class level.
 */
export interface DmSrdSlotGrant {
	classSlug: string;
	level: number;
	slotLevel: number;
	count: number;
}
/**
 * Supplies the authored voice and dialogue for the DM presentation document, including
 * creation, advancement, companion offers, and quest responses.
 */
export interface DmPresentationContent {
	schema_version: number;
	voice: DmPresentationVoice;
	creation: DmPresentationCreation;
	level_up: DmPresentationLevelUp;
	companion_offer: DmPresentationCompanionOffer;
	quest_board: { lines: Record<string, DmPresentationQuestLines> };
	telepathic_invitation: string;
}
/**
 * Supplies quest-specific lines for greeting, acceptance, and refusal, with an optional
 * completion line.
 */
export interface DmPresentationQuestLines {
	greeting: string;
	accept: string;
	decline: string;
	complete?: string;
}
/**
 * Supplies the forms of the persona's name and the named return destination for rendering
 * conversation.
 */
export interface DmPresentationVoice {
	display_name: string;
	persona_name: string;
	persona_slug: string;
	possessive: string;
	referral_name: string;
	return_place_name: string;
}
/**
 * Provides the dialogue and interpolation templates used to present advancement offers and
 * close the conversation.
 */
export interface DmPresentationLevelUp {
	class_flavour: DmPresentationTemplate;
	offer_with_class_flavour: DmPresentationTemplate;
	explanation: string;
	direction: string;
	offer: string;
	acknowledgement: string;
	closing: string;
}
/**
 * Associates a presentation rule with its human-readable summary.
 */
export interface DmPresentationLabel {
	rule: string;
	summary: string;
}
/**
 * Associates a presentation rule and summary with the line spoken when it applies.
 */
export interface DmPresentationSpeech {
	rule: string;
	summary: string;
	line: string;
}
/**
 * Provides the lines and rule labels used during companion offers, responses, and
 * agreement handling.
 */
export interface DmPresentationCompanionOffer {
	offer: DmPresentationSpeech;
	accepted: DmPresentationSpeech;
	declined: DmPresentationSpeech;
	agreement_accept: DmPresentationLabel;
	agreement_decline: DmPresentationLabel;
	agreement_reopen: DmPresentationLabel;
	open_answers: DmPresentationLabel;
	close_answers: DmPresentationLabel;
	react_abstain: DmPresentationLabel;
	agreement_unavailable: DmPresentationLabel;
	apply_pending: DmPresentationLabel;
	idle: DmPresentationLabel;
}
/**
 * Provides conversation lines and templates for eliciting and confirming creation choices,
 * including responses to unparseable or incomplete input.
 */
export interface DmPresentationCreation {
	welcome: string;
	class_acknowledgement: DmPresentationTemplate;
	species_acknowledgement: DmPresentationTemplate;
	background_acknowledgement: DmPresentationTemplate;
	confirm_rejection: DmPresentationTemplate;
	class_array_proposal: DmPresentationTemplate;
	ability_drafting_paths_offer: string;
	slot_menu_offer: DmPresentationTemplate;
	name_contract_offer: string;
	scores_adopt_acknowledgement: DmPresentationTemplate;
	closing: string;
	name_readback: DmPresentationTemplate;
	name_unparseable: string;
	appearance_readback: DmPresentationTemplate;
	appearance_unparseable: string;
	backstory_readback: DmPresentationTemplate;
	backstory_unparseable: string;
	parse_readback: DmPresentationTemplate;
	parse_unparseable: string;
	parse_unaffordable: DmPresentationTemplate;
	progress_ready: string;
	progress_missing: DmPresentationTemplate;
}
/**
 * Supplies the compiler with the table names, namespaces, and tag conventions it needs to
 * validate references into the ruleset.
 */
export interface DmLocatorReferenceLocators {
	schema_version: number;
	ruleset_bundle_id: string;
	creation_sheet_action_prefix: string;
	spell_definition_prefix: string;
	spell_capability_prefix: string;
	cantrip_capability_suffix: string;
	prepared_spell_capability_suffix: string;
	feature_tag_prefix: string;
	metadata_attachments_table: string;
	capability_definitions_table: string;
	entity_definitions_table: string;
	entity_definition_tag_table: string;
	advancement_grant_namespace: string;
	advancement_choice_namespace: string;
	advancement_grant_target_kind: string;
	spellcasting_profile_namespace: string;
	spell_slot_grant_namespace: string;
	equipment_proficiency_namespace: string;
	equipment_proficiency_target_kind: string;
	spell_list_tags: DmLocatorSpellListTag[];
	spell_level_tag_prefix: string;
	spell_level_tags: DmLocatorSpellLevelTag[];
	equipment_category_tags: DmLocatorEquipmentCategoryTags;
	equipment_category_phrases: DmLocatorEquipmentCategoryPhrases;
}
/**
 * Associates a ruleset class with the tag that locates its spell list.
 */
export interface DmLocatorSpellListTag {
	class_slug: string;
	tag: string;
}
/**
 * Associates a spell level with the tag used to find definitions of that level.
 */
export interface DmLocatorSpellLevelTag {
	level: number;
	tag: string;
}
/**
 * Identifies the ruleset tags that locate instrument and artisan equipment choices.
 */
export interface DmLocatorEquipmentCategoryTags {
	instrument: string;
	artisan: string;
}
/**
 * Supplies the source phrases used to recognize instrument and artisan equipment
 * categories.
 */
export interface DmLocatorEquipmentCategoryPhrases {
	instrument: string;
	artisan: string;
}
/**
 * Declares a role binding and the extent to which its authority applies.
 */
export interface DmBinding {
	binding_id: string;
	role_id: string;
	extent_kind_ref: string;
	extent_ref: string;
	description: string;
}
/**
 * Declares an individual view capability with its extent and elevation class for the
 * principal plan.
 */
export interface DmSightGrant {
	capability_id: string;
	extent_kind_ref: string;
	extent_ref: string;
	elevation_class: string;
}
/**
 * Declares the DM body's active and retired role bindings, sight grants, and capability
 * assignments used as input to authority derivation.
 */
export interface DmPrincipalPlan {
	schema_version: number;
	bundleId: string;
	bodyKey: string;
	bindings: DmBinding[];
	retiredBindings: DmBinding[];
	sightGrants: DmSightGrant[];
	fictionCapabilities: string[];
	seatCapability: string;
	roleCapabilities: Record<string, string[]>;
}
/**
 * Supplies the reader role and binding and the separate capabilities used to read catalog,
 * duty, and presentation documents.
 */
export interface DmReads {
	reader_role_id: string;
	reader_binding_id: string;
	catalog_read_capability_id: string;
	duty_read_capability_id: string;
	presentation_read_capability_id: string;
}
/**
 * Stores literal text and named interpolation slots in rendering order for an authored
 * dialogue line.
 */
export type DmPresentationTemplate = (
	| { kind: "text"; text: string }
	| { kind: "value"; name: string }
)[];

/**
 * Supplies the display labels used to present the available menus during guided creation.
 */
export interface DmDutyCreationMenuLabels {
	class: string;
	background: string;
	species: string;
	skill: string;
	cantrip: string;
	prepared_spell: string;
	starting_kit: string;
	name: string;
	ability_scores: string;
	confirmation: string;
}
/**
 * Supplies text patterns for option lists, page continuations, draft adoption,
 * confirmation, and remaining choices.
 */
export interface DmDutyCreationPresentationTemplates {
	count_kind: string;
	kit_option: string;
	equipment_page: string;
	equipment_more: string;
	adopt_name: string;
	adopt_array: string;
	confirm: string;
	remaining_one: string;
	remaining_many: string;
	answer_option: string;
}
/**
 * Supplies the phrases used to name missing creation choices when summarizing draft
 * progress.
 */
export interface DmDutyCreationMissingPhrases {
	class: string;
	background: string;
	species: string;
	name: string;
	skills: string;
	kit: string;
}
/**
 * Supplies the empty-list text and separators for formatting lists of choices in dialogue.
 */
export interface DmDutyCreationListVocabulary {
	empty: string;
	pair_separator: string;
	separator: string;
	last_separator: string;
}
/**
 * Lists the alternate spoken names recognized for the draft's text fields.
 */
export interface DmDutyCreationTextFieldAliases {
	name: string[];
	appearance: string[];
	backstory: string[];
}
/**
 * Collects creation menu labels, list syntax, progress phrases, and spoken aliases used by
 * guided dialogue.
 */
export interface DmDutyCreationPresentationVocabulary {
	menu_labels: DmDutyCreationMenuLabels;
	templates: DmDutyCreationPresentationTemplates;
	missing_phrases: DmDutyCreationMissingPhrases;
	list: DmDutyCreationListVocabulary;
	spoken_confirm_aliases: string[];
	spoken_discard_aliases: string[];
	text_field_aliases: DmDutyCreationTextFieldAliases;
}
