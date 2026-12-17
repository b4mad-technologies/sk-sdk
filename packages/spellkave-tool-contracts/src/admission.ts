/** Discovery describes existing rights; reducers decide argument-specific authority. */
export type CapabilityAlternative =
	| { kind: "public" }
	| { kind: "character" }
	| { kind: "presence" }
	| { kind: "publisher" }
	| { kind: "world-owner" }
	| { kind: "all"; capabilities: readonly string[] }
	| { kind: "prefix"; prefix: string }
	| { kind: "role-capabilities" };

/**
 * Discovery requirements: any accepted authority alternative plus every required host port.
 * Argument gates, modes and limitations describe additional restrictions for consumers.
 */
export interface ToolAdmission {
	anyOf: readonly CapabilityAlternative[];
	ports: readonly string[];
	argumentGates?: readonly string[];
	inputModes?: readonly string[];
	limitations?: readonly string[];
}

/**
 * Current discovery authority: available character/presence/publisher roles, capability
 * identifiers and capabilities kept separate per body.
 */
export interface LiveToolAuthority {
	capabilities: readonly string[];
	/** Each body is kept separate for all-contained-capabilities grant discovery. */
	bodyCapabilities: readonly (readonly string[])[];
	roles: readonly { roleId: string; capabilityIds: readonly string[] }[];
	character: boolean;
	presence?: boolean;
	/** Local publisher hosts only; hosted user composition always supplies false. */
	publisher: boolean;
	/** Assigned owner of the connected world only. */
	worldOwner?: boolean;
}

/**
 * Requires all declared host ports and at least one authority alternative. This is tool
 * discovery; argument-specific admission remains with execution and the world.
 */
export function admitsTool(
	admission: ToolAdmission,
	authority: LiveToolAuthority,
	ports: readonly string[],
): boolean {
	if (!admission.ports.every((port) => ports.includes(port))) return false;
	const ids = new Set(authority.capabilities);
	return admission.anyOf.some((alternative) => {
		switch (alternative.kind) {
			case "public":
				return true;
			case "character":
				return authority.character;
			case "presence":
				return authority.presence === true;
			case "world-owner":
				return authority.worldOwner === true;
			case "publisher":
				return authority.publisher;
			case "all":
				return alternative.capabilities.every((id) => ids.has(id));
			case "prefix":
				return authority.capabilities.some((id) => id.startsWith(alternative.prefix));
			case "role-capabilities":
				return authority.roles.some(
					(role) =>
						role.capabilityIds.length > 0 &&
						authority.bodyCapabilities.some((body) =>
							role.capabilityIds.every((id) => body.includes(id)),
						),
				);
		}
		return false;
	});
}
