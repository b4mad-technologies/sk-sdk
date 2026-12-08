import { enqueueAndWaitManifestApply, type ManifestApplyResult } from "@spellkave/sdk";
import { refusalError } from "@spellkave/sdk/testing";
import { createAuthorFacingBoundTools, type AuthorToolContext } from "@spellkave/tool-authoring";
import { describe, expect, it, vi } from "vitest";
import { createCallerSessionTools } from "../caller-tools";

vi.mock("@spellkave/sdk", async (original) => ({
	...await original<typeof import("@spellkave/sdk")>(),
	snapshotDb: () => ({}),
	manifestApplyHandles: () => ({}),
	subscribeLiveManifestApplyWait: async () => {},
	enqueueAndWaitManifestApply: vi.fn(),
}));
vi.mock("@spellkave/tool-authoring", async (original) => ({
	...await original<typeof import("@spellkave/tool-authoring")>(),
	createAuthorFacingBoundTools: vi.fn(() => []),
}));
vi.mock("@spellkave/session/player", () => ({
	createPaceTimeTools: () => [],
	createSpellkaveTools: () => [],
}));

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
		const tools = createCallerSessionTools({ session: { conn: {} }, binding: {} } as never, {} as never);
		const author = vi.mocked(createAuthorFacingBoundTools).mock.calls.at(-1)![0] as AuthorToolContext;
		await expect(author.grants!.apply("grant delta")).resolves.toBe(failure);
		await expect(author.scenes!.apply("scene delta")).resolves.toBe(failure);
		tools.close();
	});
});
