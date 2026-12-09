import { expect, it } from "vitest";

import { manipulationArgsFromJson } from "../core/reducers/manipulation_args";

it.each([
	['"selected_items":[{"item_id":ID}]', "selectedItems.0.itemId"],
	['"expected_participants":[{"entity_id":ID}]', "expectedParticipants.0.entityId"],
	['"semantic_context":{"source_ref":"entity:1","occurrence_id":ID}', "semanticContext.occurrenceId"],
])("decodes decimal string IDs without dispatching rounded IDs for %s", (field, path) => {
	const id = "9007199254740993";
	expect(manipulationArgsFromJson(`{${field.replace("ID", JSON.stringify(id))}}`))
		.toHaveProperty(path, BigInt(id));
	expect(() => manipulationArgsFromJson(`{${field.replace("ID", id)}}`))
		.toThrow("Use a decimal string for IDs outside the safe integer range");
});
