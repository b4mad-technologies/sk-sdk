import { beforeEach, expect, it, vi } from "vitest";
import { openWorldAuthorBinding } from "../../world-author-ports.ts";
import { resolvePiProfileAsync } from "../profile.ts";
import { verifyPiOwner } from "../owner.ts";

vi.mock("../../world-author-ports.ts", () => ({ openWorldAuthorBinding: vi.fn() }));
vi.mock("../profile.ts", async importOriginal => ({
	...await importOriginal<typeof import("../profile.ts")>(), resolvePiProfileAsync: vi.fn(),
}));
beforeEach(() => vi.resetAllMocks());

it.each([true, false])("checks world authority and closes its read-only preflight (admin=%s)", async admin => {
	const close = vi.fn();
	vi.mocked(resolvePiProfileAsync).mockResolvedValue({ url: "https://hosted.invalid", db: "world", token: "opaque-private-token" });
	vi.mocked(openWorldAuthorBinding).mockResolvedValue({ session: { readsAsWorldAdmin: admin }, close } as never);
	const options = { profile: "owner", env: {}, signal: new AbortController().signal };
	const check = verifyPiOwner(options);
	if (admin) await expect(check).resolves.toBeUndefined();
	else await expect(check).rejects.toThrow("you do not own this world; ask the operator to assign you as owner");
	expect(resolvePiProfileAsync).toHaveBeenCalledWith("AUTHOR", "owner", options.env);
	expect(openWorldAuthorBinding).toHaveBeenCalledWith({ url: "https://hosted.invalid", db: "world" },
		expect.objectContaining({ publicVocabularyOnly: true, readyTimeoutMs: 20_000 }));
	expect(close).toHaveBeenCalledOnce();
});
it("does not expose transport error details or attempt a cancelled startup", async () => {
	vi.mocked(resolvePiProfileAsync).mockResolvedValue({ url: "https://hosted.invalid", db: "world", token: "opaque-private-token" });
	vi.mocked(openWorldAuthorBinding).mockRejectedValue(new Error("private-token private-endpoint"));
	await expect(verifyPiOwner({ env: {}, signal: new AbortController().signal }))
		.rejects.toThrow("Cannot verify world ownership; check the selected profile and world connection.");
	vi.mocked(openWorldAuthorBinding).mockClear();
	await expect(verifyPiOwner({ env: {}, signal: AbortSignal.abort() })).rejects.toThrow();
	expect(openWorldAuthorBinding).not.toHaveBeenCalled();
});
