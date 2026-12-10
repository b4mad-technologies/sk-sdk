import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { bindCallerOperations } from "../session-operation-tools.ts";
import { enqueueAndWaitManifestApply, type ManifestApplyResult } from "@spellkave/world-client";
import { refusalError } from "@spellkave/world-client/testing";
import { type AuthorToolContext } from "@spellkave/author-tools";
import { describe, expect, it, vi } from "vitest";
import { createCallerSessionOperationTools } from "../caller-tools";

vi.mock("@spellkave/world-client", async (original) => ({
	...await original<typeof import("@spellkave/world-client")>(),
	snapshotDb: () => ({}),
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
