import { createAuthorFacingBoundTools } from "../../authoring.ts";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { createFileAuthorWorkspace } from "../workspace.ts";

const workspace = createFileAuthorWorkspace(process.argv[2]!);
if (process.argv[3] === "expired-owner") {
	await workspace.withWriteLock!(async () => {
		const before = workspace.readToml()!;
		process.send!("ready");
		await new Promise<void>(resolve => process.once("message", () => resolve()));
		try {
			workspace.writeToml(`${before}\n# expired owner\n`);
			process.send!({ ok: true });
		} catch (error) { process.send!({ ok: false, error: String(error) }); }
	});
	process.disconnect();
} else {
	const tool = createAuthorFacingBoundTools({ workspace }, {
		host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
	}).find(tool => tool.name === "spellkave_write_rows")!;
	process.send!("ready");
	process.once("message", async () => {
		try {
			const result = await tool.execute("race", { bundle: "raceproof", kind: "coordinate_kind_definitions",
				rows: [{ coordinate_kind_id: `raceproof/${process.argv[3]}`, encoding: "GraphLocal", description: "" }] });
			process.send!(result);
			process.disconnect();
		} catch (error) {
			process.send!({ error: String(error) });
			process.disconnect();
			process.exitCode = 1;
		}
	});
}
