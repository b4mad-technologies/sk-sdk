import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createNodePagesIO } from "../pages/node.ts";

vi.mock("node:fs/promises", async importOriginal => {
	const actual = await importOriginal<typeof import("node:fs/promises")>();
	return { ...actual, open: vi.fn(actual.open) };
});
it.each([false, true])("refuses a directory swap between realpath and open (restored before verification: %s)", async restore => {
	const root = mkdtempSync(join(tmpdir(), "sk-pages-race-")), outside = mkdtempSync(join(tmpdir(), "sk-pages-outside-"));
	try {
		mkdirSync(join(root, "nested")); writeFileSync(join(root, "nested/page.md"), "inside"); writeFileSync(join(outside, "page.md"), "outside must not be read");
		const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
		vi.mocked(open).mockImplementationOnce(async (file, flags, mode) => {
			renameSync(join(root, "nested"), join(root, "original")); symlinkSync(outside, join(root, "nested"));
			const handle = await actual.open(file, flags, mode);
			if (restore) { unlinkSync(join(root, "nested")); renameSync(join(root, "original"), join(root, "nested")); }
			return handle;
		});
		await expect(createNodePagesIO().read(root, "nested/page.md", 100, new AbortController().signal)).rejects.toMatchObject({ code: "refused" });
	} finally { rmSync(root, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }); }
});
