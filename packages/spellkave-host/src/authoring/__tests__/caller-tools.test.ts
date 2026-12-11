// embedded-manifest: {"category": "exact_text_oracle", "rationale": "Retraction-only deltas show that a caller session refuses them before sending, even on a publisher session."}
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { bindCallerOperations } from "../session-operation-tools.ts";
import { enqueueAndWaitManifestApply, type ManifestApplyResult } from "@spellkave/world-client";
import { refusalError } from "@spellkave/world-client/testing";
import { type AuthorToolContext, createAuthorFacingBoundTools, NO_WRITE_BUNDLE_MESSAGE } from "@spellkave/author-tools";
import { describe, expect, it, vi } from "vitest";
import { createCallerSessionOperationTools } from "../caller-tools";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AUTHOR_FINDINGS_WHERE, createAuthorFindingRecorder, readAuthorFindings } from "../../node/author-findings.ts";

vi.mock("@spellkave/world-client", async (original) => ({
	...await original<typeof import("@spellkave/world-client")>(),
	// A world holding only the core bundle: every other table exists and is empty.
	snapshotDb: () =>
		new Proxy({}, {
			get: (_db, name) => {
				const rows = name === "modBundle" || name === "mod_bundle"
					? [{ bundleId: "core", displayName: "Core", author: "spellkave", version: "1", dependsOn: "" }]
					: [];
				return { iter: () => rows[Symbol.iterator](), count: () => rows.length };
			},
		}),
	manifestApplyHandles: () => ({}),
	subscribeLiveManifestApplyWait: async () => {},
	enqueueAndWaitManifestApply: vi.fn(),
}));
vi.mock("../session-operation-tools.ts", () => ({ bindCallerOperations: vi.fn(() => []) }));

describe("caller authoring apply boundary", () => {
	it("passes decoded refusal metadata through the grants and scenes ports", async () => {
		const failure: ManifestApplyResult = {
			ok: false,
			code: "MF-APPLY-012",
			retryable: false,
			message: "unchanged",
			detail: "MF-APPLY-012: unchanged",
			cause: refusalError("MF-APPLY-012"),
		};
		vi.mocked(enqueueAndWaitManifestApply).mockResolvedValue(failure);
		const invocation = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
		const tools = createCallerSessionOperationTools({ session: { conn: {} }, binding: {}, world: { signal: invocation.signal } } as never, {} as never, invocation);
		const author = vi.mocked(bindCallerOperations).mock.calls.at(-1)![0].author as AuthorToolContext;
		await expect(author.grants!.apply("grant delta")).resolves.toBe(failure);
		await expect(author.scenes!.apply("scene delta")).resolves.toBe(failure);
		tools.close();
	});
});

describe("caller session AUTHOR writes", () => {
	// The MCP daemon and Pi caller mode build their AUTHOR context here.
	it("names the bundle a write went to and refuses a write without one", async () => {
		const invocation = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
		const tools = createCallerSessionOperationTools({ session: { conn: {} }, binding: {}, world: { signal: invocation.signal } } as never, {} as never, invocation);
		const author = vi.mocked(bindCallerOperations).mock.calls.at(-1)![0].author as AuthorToolContext;
		expect(author.defaultBundle).toBeUndefined();
		const defineResource = createAuthorFacingBoundTools(author, invocation).find((tool) => tool.name === "spellkave_define_resource")!;
		const written = (await defineResource.execute("hp", { bundle: "caller_pack", id: "hp", min_value: 0, max_value: 10 })) as {
			details: unknown;
		};
		expect(written.details).toMatchObject({ ok: true, bundle: "caller_pack", resource_definition_id: "caller_pack/hp" });
		await expect(defineResource.execute("mana", { id: "mana", min_value: 0, max_value: 10 }))
			.rejects.toThrow(`spellkave_define_resource: ${NO_WRITE_BUNDLE_MESSAGE}`);
		tools.close();
	});
});

describe("caller session reads", () => {
	// The MCP daemon and Pi caller mode serve explore from the live session and the session
	// scratch (caller-exploration.test.ts); a local target needs file access they lack.
	it("refuses a local explore with the served sources and serves the flat summary", async () => {
		const invocation = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
		const tools = createCallerSessionOperationTools({ session: { conn: {} }, binding: {}, world: { signal: invocation.signal } } as never, {} as never, invocation);
		const author = vi.mocked(bindCallerOperations).mock.calls.at(-1)![0].author as AuthorToolContext;
		const query = createAuthorFacingBoundTools(author, invocation).find((tool) => tool.name === "spellkave_query")!;
		const explored = (await query.execute("explore", { explore: { operation: "summary", source: "local" } })) as { details: unknown };
		expect(explored.details).toMatchObject({ ok: false, status: "unavailable", reason: "reader_unavailable", valid: ["live", "workspace"] });
		expect(explored.details).not.toHaveProperty("recovery");
		const summary = (await query.execute("summary", {})) as { details: unknown };
		expect(summary.details).toMatchObject({ shape: "summary", source: "workspace+live", bundle_ids: ["core"] });
		tools.close();
	});
});

describe("caller session inline apply", () => {
	// The caller target reads every session as a non-publisher, so an inline apply goes
	// through the scoped preflight even on a publisher session: retractions are refused
	// before anything is sent.
	it("refuses retractions on a publisher session without sending", async () => {
		vi.mocked(enqueueAndWaitManifestApply).mockClear();
		const invocation = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
		const tools = createCallerSessionOperationTools(
			{ session: { conn: {}, readsAsPublisher: true }, binding: {}, world: { signal: invocation.signal } } as never,
			{} as never,
			invocation,
		);
		const author = vi.mocked(bindCallerOperations).mock.calls.at(-1)![0].author as AuthorToolContext;
		const apply = createAuthorFacingBoundTools(author, invocation).find((tool) => tool.name === "spellkave_apply_manifest_delta")!;
		const retract = (rowKind: string) =>
			`#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json\nschema_version = "1.0.0"\n\n[[retractions]]\nrow_kind = "${rowKind}"\nauthored_key = "caller_pack/x"\n`;
		const definition = (await apply.execute("def", { toml: retract("entity_definition") })) as { details: unknown };
		expect(definition.details).toMatchObject({ ok: false, detail: "unchecked_scoped_write: missing_baseline", target: "live" });
		const entity = (await apply.execute("entity", { toml: retract("entity") })) as { details: unknown };
		expect(entity.details).toMatchObject({ ok: false, detail: "scope_prune_unsupported" });
		expect(enqueueAndWaitManifestApply).not.toHaveBeenCalled();
		tools.close();
	});
});

describe("caller session findings", () => {
	// The session daemon (CLI connected mode, the MCP daemon) and Pi caller mode pass the
	// shared local recorder here; the finding tools answer its receipt.
	it("records a finding as a gap_report in the local findings log and answers where", async () => {
		const home = mkdtempSync(join(tmpdir(), "sk-caller-findings-"));
		try {
			const env = { SPELLKAVE_HOME: home, XDG_CONFIG_HOME: join(home, "c"), XDG_STATE_HOME: join(home, "s") };
			const invocation = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
			const tools = createCallerSessionOperationTools({ session: { conn: {} }, binding: {}, world: { signal: invocation.signal } } as never,
				{} as never, invocation, undefined, createAuthorFindingRecorder({ surface: "session-daemon", env }));
			const author = vi.mocked(bindCallerOperations).mock.calls.at(-1)![0].author as AuthorToolContext;
			const gap = createAuthorFacingBoundTools(author, invocation).find((tool) => tool.name === "spellkave_note_doc_gap")!;
			const answer = (await gap.execute("gap", { doc: "dsl-grammar", expected: "e", actual: "a" })) as { details: unknown };
			expect(answer.details).toEqual({ doc: "dsl-grammar", expected: "e", actual: "a", recorded: true, where: AUTHOR_FINDINGS_WHERE });
			const read = readAuthorFindings({ env });
			expect(read.gap_reports).toBe(1);
			expect(read.findings[0]?.data).toMatchObject({ surface: "session-daemon", tool: "spellkave_note_doc_gap", doc: "dsl-grammar" });
			tools.close();
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	});

	it("answers not recorded when the session has no findings port", async () => {
		const invocation = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
		const tools = createCallerSessionOperationTools({ session: { conn: {} }, binding: {}, world: { signal: invocation.signal } } as never, {} as never, invocation);
		const author = vi.mocked(bindCallerOperations).mock.calls.at(-1)![0].author as AuthorToolContext;
		const declare = createAuthorFacingBoundTools(author, invocation).find((tool) => tool.name === "spellkave_declare_inexpressible")!;
		expect(((await declare.execute("r", { reason: "r" })) as { details: unknown }).details)
			.toEqual({ reason: "r", recorded: false, detail: "This host keeps no findings log." });
		tools.close();
	});
});
