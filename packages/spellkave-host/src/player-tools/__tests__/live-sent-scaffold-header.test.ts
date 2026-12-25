// A live world over fake tables: a sent TOML with a scaffold bundle header the world
// defines is sent as given and answered with a warning; the scratch path leaves it out.
import { createAuthorFacingBoundTools } from "@spellkave/author-tools";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { describe, expect, it } from "vitest";
import { createLiveAuthorTarget } from "../../authoring";

async function session() {
	const rows: Record<string, Record<string, unknown>[]> = {
		mod_bundle: [{ bundleId: "pond", displayName: "Pond", author: "test", version: "1", dependsOn: "", description: "A quiet pond." }],
	};
	// Every other table of the world exists and is empty.
	const db = new Proxy({} as Record<string, { iter: () => Record<string, unknown>[] }>, {
		get: (_tables, table) => ({ iter: () => (typeof table === "string" ? (rows[table] ?? []) : []) }),
		has: () => true,
	});
	const sent: string[] = [];
	const target = createLiveAuthorTarget({ db, applyDelta: async (toml) => (sent.push(toml), { ok: true }) });
	let scratch: string | null = null;
	const tools = createAuthorFacingBoundTools(
		{ target, workspace: { readToml: () => scratch, writeToml: (next) => ((scratch = next), "scratch") } },
		{ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal },
	);
	const call = async (name: string, params: object) =>
		((await tools.find((tool) => tool.name === name)!.execute(name, params as never)) as { details: Record<string, unknown> }).details;
	expect(
		await call("spellkave_define_capability", { bundle: "pond", id: "swim", actor_kind: "player", description: "Swim." }),
	).toMatchObject({ ok: true });
	expect(scratch).toContain("Bundle scaffolded by the verb-authoring tools");
	return { call, sent, scratch: scratch as unknown as string };
}

describe("apply_manifest_delta against a live world", () => {
	it("sends a given TOML unchanged and warns about its scaffold header", async () => {
		const { call, sent, scratch } = await session();
		const answer = await call("spellkave_apply_manifest_delta", { toml: scratch });
		expect(answer).toMatchObject({
			ok: true,
			target: "live",
			source: "toml",
			warning: expect.stringMatching(/scaffold \[\[bundles\]\] header for 'pond'.*sk delta export/s),
		});
		expect(sent).toEqual([scratch]);
	});

	it("leaves the header out on the scratch path and does not warn", async () => {
		const { call, sent } = await session();
		const answer = await call("spellkave_apply_manifest_delta", {});
		expect(answer).toMatchObject({ ok: true, target: "live", source: "scratch" });
		expect(answer).not.toHaveProperty("warning");
		expect(sent).toHaveLength(1);
		expect(sent[0]).toContain("pond/swim");
		expect(sent[0]).not.toContain("[[bundles]]");
	});
});
