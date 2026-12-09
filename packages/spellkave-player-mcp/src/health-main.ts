import { request } from "node:http";

import { PLAYER_MCP_DEFAULT_HOST, PLAYER_MCP_DEFAULT_PORT } from "./program-config.ts";
import { programRoutes } from "./program-routes.ts";
import { gatewayEnvironment } from "./program-config.ts";

if (process.argv.includes("--help")) {
	console.log("Usage: spellkave-player-mcp-health\nProbe the configured HTTP MCP gateway readiness.");
} else {
	const origin = process.env[gatewayEnvironment.canonicalOrigin.name];
	if (origin === undefined || origin.trim() === "") {
		process.stderr.write("SPELLKAVE_MCP_CANONICAL_ORIGIN is required\n");
		process.exit(1);
	}
	const publicHostname = new URL(origin).hostname;
	const port = Number(process.env[gatewayEnvironment.listenPort.name] ?? PLAYER_MCP_DEFAULT_PORT);
	const probe = request(
		{
			host: process.env[gatewayEnvironment.listenHost.name] ?? PLAYER_MCP_DEFAULT_HOST,
			port,
			path: programRoutes.health.path,
			method: "GET",
			headers: { host: publicHostname },
			timeout: 3_000,
		},
		(response) => {
			response.resume();
			process.exit(response.statusCode === 200 ? 0 : 1);
		},
	);
	probe.once("timeout", () => probe.destroy(new Error("health request timed out")));
	probe.once("error", () => process.exit(1));
	probe.end();
}
