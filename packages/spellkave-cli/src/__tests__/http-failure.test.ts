import { afterEach, expect, it, vi } from "vitest";
import { Type } from "typebox";
import { defineGroup, definePlugin, operationVerb } from "@spellkave/cli-plugin";
import { defineOperation } from "@spellkave/tool-contracts/operation";
import { createNodeOperationHost } from "@spellkave/tool-contracts/operation/node";
import { runCli } from "../cli.ts";
import { renderHumanRecord } from "../output.ts";
import { collect } from "./helpers.ts";

afterEach(() => vi.unstubAllGlobals());

it.each(["text", "json", "jsonl"])("projects shared HTTP connection failures in %s without secrets", async format => {
	vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("secret query and bearer", {
		cause: Object.assign(new Error("secret credentials"), { code: "ECONNREFUSED" }),
	})));
	const operation = defineOperation({ world: "none", name: "publish", description: "Publish", parameters: Type.Object({}),
		async run(_params, { host, signal }) {
			await host.http("http://user:password@localhost:3000/private?token=secret#fragment", { method: "POST", timeoutMs: 100, signal });
			return { kind: "ok" as const, value: true };
		},
	});
	const plugin = definePlugin({ package: "@example/world", root: defineGroup({ name: "world", description: "World", children: [operationVerb(operation)] }) });
	const capture = collect();
	expect(await runCli(["--format", format, "world", "publish"], capture.io, undefined, undefined, {
		host: createNodeOperationHost({}, process.cwd()),
		plugins: { entries: [{ package: plugin.package, group: "world" }], load: async () => ({ default: plugin }) },
	})).toBe(1);
	const message = "HTTP POST http://localhost:3000 failed (ECONNREFUSED).";
	if (format === "text") {
		expect(capture.out.join("\n")).toContain(`Error: ${message}`);
		expect(capture.err).toContain(`Error: ${message}`);
		expect(capture.out.filter(line => line === "The server may be unreachable or still starting; retry. For a local world, check `sk world status <name>`.")).toHaveLength(1);
	} else {
		expect(capture.out.map(line => JSON.parse(line))).toEqual([{
			kind: "error", scope: "infra", command: "publish", message, reason: "connection",
		}]);
		expect(capture.err).toEqual([]);
	}
	expect([...capture.out, ...capture.err].join("\n")).not.toMatch(/secret|password|private|token|fragment|bearer/);
});

it.each([
	{ scope: "infra", reason: "aborted" },
	{ scope: "infra", reason: "process" },
	{ scope: "usage", reason: "connection" },
	{ scope: "in_world", reason: "connection" },
])("omits the retry hint for $scope/$reason", record => {
	expect(renderHumanRecord({ kind: "error", message: "Failed", ...record }, { width: 100 }).join("\n"))
		.not.toContain("server may be unreachable");
});
