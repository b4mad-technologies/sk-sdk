// A prepare-time generator reads the docs the pinned @spellkave/bindings
// package ships: topic pages and their example manifests. This reads the
// package installed in node_modules; no world, no network.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { listBindingsDocs, listBindingsTopics, resolveBindingsDoc } from "../index.ts";

describe("bindings docs reader", () => {
	it("resolves a shipped docs file through the package export", () => {
		const file = resolveBindingsDoc("client/topics/first-place.md");
		expect(file).toMatch(/\/docs\/client\/topics\/first-place\.md$/);
		expect(readFileSync(file, "utf8")).toMatch(/^---\n/);
		expect(() => resolveBindingsDoc("client/topics/no-such-page.md")).toThrow();
	});

	it("refuses a path outside the docs folder", async () => {
		for (const path of ["", "/etc/passwd", "../package.json", "client/../../world.schema.json", "client//x.md", "./client"]) {
			expect(() => resolveBindingsDoc(path), path).toThrow(/Not a path under the bindings docs folder/);
			await expect(listBindingsDocs(path), path).rejects.toThrow(/Not a path under the bindings docs folder/);
		}
	});

	it("lists the files under a prefix with their text, pages and example manifests", async () => {
		const files = await listBindingsDocs("client/topics");
		const paths = files.map((file) => file.path);
		expect(paths).toContain("client/topics/first-place.md");
		expect(paths.some((path) => /^client\/topics\/.+\/.+\.toml$/.test(path))).toBe(true);
		expect(paths.every((path) => /\.(md|toml)$/.test(path) && path.startsWith("client/topics/"))).toBe(true);
		expect(paths).toEqual([...paths].sort());
		const page = files.find((file) => file.path === "client/topics/first-place.md")!;
		expect(page.text).toBe(readFileSync(resolveBindingsDoc(page.path), "utf8"));
		await expect(listBindingsDocs("client/no-such-folder")).rejects.toThrow();
	});

	it("lists the topic pages and not their example folders", async () => {
		const topics = await listBindingsTopics();
		expect(topics).toContain("client/topics/first-place.md");
		expect(topics.every((topic) => /^client\/topics\/[^/]+\.md$/.test(topic))).toBe(true);
		expect(topics).toEqual([...topics].sort());
	});
});
