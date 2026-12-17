import { managementOperations, type WorldManagementServices } from "@spellkave/host/node";

/** Share discovery with the documentation checker without loading a profile. */
export function managementDescriptors(services: Pick<WorldManagementServices, "requestWorld">) {
	return Object.values(managementOperations(services)).map(operation => ({
		name: "spellkave_" + operation.name.replaceAll("-", "_"),
		operation,
	}));
}
