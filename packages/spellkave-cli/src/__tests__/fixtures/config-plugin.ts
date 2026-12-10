import { Type } from "typebox";
import { defineGroup, definePlugin, operationVerb } from "@spellkave/cli-plugin";
import { defineOperation } from "@spellkave/tool-contracts/operation";
export let invocations = 0;
export function resetInvocations() { invocations = 0; }
const operation = defineOperation({ world: "none", name: "read", description: "Read supplied configuration", parameters: Type.Object({}), async run(_params, ctx) {
	invocations += 1;
	return { kind: "ok" as const, value: { backend: ctx.config["sample.backend"], timeout: ctx.config["sample.timeout-ms"] } };
} });
export default definePlugin({ package: "@example/config", configKeys: [
	{ name: "sample.backend", description: "World backend", schema: Type.Union([Type.Literal("local"), Type.Literal("pool")]) },
	{ name: "sample.timeout-ms", description: "Timeout in milliseconds", schema: Type.Integer({ minimum: 1 }) },
], root: defineGroup({ name: "sample", description: "Configuration example", children: [operationVerb(operation)] }) });
