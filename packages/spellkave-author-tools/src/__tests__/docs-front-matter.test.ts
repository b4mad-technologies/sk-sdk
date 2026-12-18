import { describe, expect, it } from "vitest";
import { parseDocsPage, readServerPages, serverPageId } from "../docs-front-matter";

const page = (lines: string[], body = "# Title\n\nText.\n") => `---\n${lines.join("\n")}\n---\n\n${body}`;
const SERVER = [
	'title: "Your first place in an empty world"',
	'summary: "One manifest gives a new world a place."',
	"kind: recipe",
	"tags: [places, spatial, empty-world]",
	"audience: author",
	"example: examples/first-place.toml",
];

describe("docs front matter", () => {
	it("reads quality, build date, reference/changelog kind and developer audience", () => {
		for (const kind of ["reference", "changelog"]) {
			const { meta } = parseDocsPage(page([
				...SERVER.filter(line => !/^(kind|audience):/.test(line)),
				`kind: ${kind}`, "audience: developer", "quality: historical", "updated: 2026-12-12",
			]), "package.md", "server");
			expect(meta).toMatchObject({ kind, audience: ["developer"], quality: "historical", updated: "2026-12-12" });
		}
	});
	it.each(["quality: invented", "quality: [tested]", "updated: yesterday", "updated: [2026-12-12]"])("rejects invalid recognized metadata %s", line => {
		expect(() => parseDocsPage(page([...SERVER, line]), "package.md", "server")).toThrow();
	});
	it("reads the server format and returns the body after it", () => {
		const { meta, body } = parseDocsPage(page(SERVER), "p.md", "server");
		expect(meta).toEqual({
			title: "Your first place in an empty world",
			summary: "One manifest gives a new world a place.",
			kind: "recipe",
			tags: ["places", "spatial", "empty-world"],
			audience: ["author"],
			example: "examples/first-place.toml",
		});
		expect(body).toBe("# Title\n\nText.\n");
	});

	it("derives SDK quality and dates rather than trusting page overrides", () => {
		expect(parseDocsPage(page([...SERVER, "quality: tested", "updated: 2026-12-12"]), "sdk.md", "sdk")).toEqual(
			parseDocsPage(page(SERVER), "sdk.md", "sdk"),
		);
	});

	it("reads a server page's subsystem and ignores it on SDK pages", () => {
		expect(parseDocsPage(page([...SERVER, 'system: "Actions and outcomes"']), "p.md", "server").meta.system).toBe("Actions and outcomes");
		expect(parseDocsPage(page([...SERVER, 'system: "Actions and outcomes"']), "sdk.md", "sdk").meta.system).toBeUndefined();
		expect(() => parseDocsPage(page([...SERVER, 'system: ""']), "p.md", "server")).toThrow("system must be one line of text");
	});

	it("unescapes quoted text", () => {
		const { meta } = parseDocsPage(page([...SERVER.slice(1), 'title: "A \\"quoted\\" word"']), "p.md", "server");
		expect(meta.title).toBe('A "quoted" word');
	});

	it.each([
		["a page without front matter", "# Title\n", "has no front matter"],
		["an unclosed block", "---\ntitle: \"x\"\n", "not closed"],
		["a line that is not key: value", page([...SERVER, "- item"]), "is not key: value"],
		["a duplicate key", page([...SERVER, "kind: guide"]), "duplicate"],
		["an unknown kind", page([...SERVER.filter((l) => !l.startsWith("kind")), "kind: essay"]), "kind"],
		["an empty audience", page([...SERVER.filter((l) => !l.startsWith("audience")), "audience: []"]), "audience"],
		["an unknown audience", page([...SERVER.filter((l) => !l.startsWith("audience")), "audience: dm"]), "audience"],
		["a missing summary", page(SERVER.filter((l) => !l.startsWith("summary"))), '"summary"'],
		["a quoted list item", page([...SERVER.filter((l) => !l.startsWith("tags")), 'tags: ["a b"]']), "bare word"],
		["an unquoted sentence", page([...SERVER.filter((l) => !l.startsWith("title")), "title: Two words"]), "bare word"],
		["an example that is not TOML", page([...SERVER.filter((l) => !l.startsWith("example")), "example: x.md"]), ".toml"],
	])("refuses %s", (_name, text, message) => {
		expect(() => parseDocsPage(text, "p.md", "server")).toThrow(message);
	});

	it.each(["sdk", "server"] as const)("refuses the retired example kind in %s pages", (source) => {
		const lines = [...SERVER.filter((line) => !line.startsWith("kind:")), "kind: example"];
		expect(() => parseDocsPage(page(lines), "example.md", source)).toThrow('kind "example" is not one of');
	});

	it("keeps SDK-only kinds out of server pages", () => {
		for (const line of ["kind: tutorial"]) {
			const key = line.split(":")[0] as string;
			const lines = [...SERVER.filter((l) => !l.startsWith(`${key}:`)), line];
			expect(() => parseDocsPage(page(lines), "p.md", "server"), line).toThrow();
		}
	});

	it("ignores unknown package metadata", () => {
		for (const source of ["server", "sdk"] as const) {
			const extra = ["owner: upstream"];
			expect(parseDocsPage(page([...SERVER, ...extra]), "p.md", source)).toEqual(
				parseDocsPage(page(SERVER), "p.md", source),
			);
		}
	});

	it("does not project SDK publication or tutorial fields from server pages", () => {
		const extra = ["content_status: planned", "supported_surfaces: [hosted-mcp]", "tutorial_id: first-world"];
		expect(parseDocsPage(page([...SERVER, ...extra]), "p.md", "server")).toEqual(
			parseDocsPage(page(SERVER), "p.md", "server"),
		);
	});

	it("accepts tutorials with tutorial keys and publication facts in SDK pages", () => {
		const lines = [
			...SERVER.filter((l) => !l.startsWith("kind") && !l.startsWith("audience") && !l.startsWith("example")),
			"kind: tutorial",
			"audience: [author, player]",
			"tutorial_id: first-world",
			"tutorial_requires: [world, author-profile]",
			"tutorial_check: sk tutorial check first-world <author-profile>",
			"supported_surfaces: [cli, local-mcp, hosted-mcp]",
		];
		const { meta } = parseDocsPage(page(lines), "p.md", "sdk");
		expect(meta.kind).toBe("tutorial");
		expect(meta.audience).toEqual(["author", "player"]);
		expect(meta.tutorial).toEqual({
			tutorial_id: "first-world",
			tutorial_requires: ["world", "author-profile"],
			tutorial_check: "sk tutorial check first-world <author-profile>",
		});
		expect(meta.supported_surfaces).toEqual(["cli", "local-mcp", "hosted-mcp"]);
		expect(() =>
			parseDocsPage(page([...lines.filter((l) => !l.startsWith("kind")), "kind: guide"]), "p.md", "sdk"),
		).toThrow("tutorial_* keys need kind: tutorial");
		expect(() => parseDocsPage(page([...lines, "content_status: unverified"]), "p.md", "sdk")).toThrow(
			"content_status",
		);
	});
});

describe("front matter format", () => {
	const fields = ['title: "T"', 'summary: "S"', "kind: guide", "tags: [a, b]", "audience: author"];
	it("accepts CRLF line ends and a closing --- at the end of the file", () => {
		expect(parseDocsPage(page(fields).replace(/\n/g, "\r\n"), "crlf", "sdk").body).toBe("# Title\n\nText.\n");
		expect(parseDocsPage(`---\n${fields.join("\n")}\n---`, "eof", "sdk").body).toBe("");
	});
	it("refuses a bad escape and a bare quote", () => {
		expect(() => parseDocsPage(page(['title: "a\\n"', ...fields.slice(1)]), "escape", "sdk")).toThrow("bad escape");
		expect(() => parseDocsPage(page(['title: "a"b"', ...fields.slice(1)]), "quote", "sdk")).toThrow("bad escape");
	});
	it("needs tags as an inline list and an audience of author or player", () => {
		expect(() => parseDocsPage(page([...fields.slice(0, 3), "tags: a", fields[4]!]), "tags", "sdk")).toThrow("inline list");
		expect(() => parseDocsPage(page([...fields.slice(0, 4), "audience: dm"]), "audience", "sdk")).toThrow("audience");
	});
});

describe("server topic pages", () => {
	const files = [
		{ path: "topics/first-place.md", text: page(SERVER, "# First\n\nSee [manifests](../manifests.md).\n") },
		{ path: "topics/examples/first-place.toml", text: "probe = true\n" },
		{ path: "manifests.md", text: "# Manifests\n" },
		{ path: "reference/tables.md", text: "# Tables\n" },
	];

	it("indexes topic pages under their path, with the example manifest they name", () => {
		const pages = readServerPages(files);
		expect(pages.map((entry) => entry.id)).toEqual(["topics/first-place"]);
		expect(pages[0]).toMatchObject({
			source: "server",
			source_path: "docs/server/client/topics/first-place.md",
			toml: "probe = true\n",
			body: "# First\n\nSee [manifests](../manifests.md).\n",
		});
	});

	it("reads guides, references, changelogs and nested pages, skipping only Markdown without metadata", () => {
		const fields = SERVER.filter((line) => !/^(kind|audience|example):/.test(line));
		const pages = readServerPages([
			...files,
			{ path: "guides/deep/start.md", text: page([...fields, "kind: guide", "audience: developer"]) },
			{ path: "reference/new.md", text: page([...fields, "kind: reference", "audience: [developer, author]"]) },
			{ path: "changelog.md", text: page([...fields, "kind: changelog", "audience: developer"]) },
			{ path: "topics/no-metadata.md", text: "# No metadata" },
		]);
		expect(new Set(pages.map((entry) => entry.id))).toEqual(new Set([
			"topics/first-place", "client/guides/deep/start", "client/reference/new", "client/changelog",
		]));
		expect(pages.find((entry) => entry.id === "client/reference/new")?.meta).toMatchObject({
			kind: "reference", audience: ["developer", "author"],
		});
	});

	it("canonicalizes README and generated reference ids while preserving topic ids", () => {
		expect(serverPageId("README.md")).toBe("client/index");
		expect(serverPageId("reference/README.md")).toBe("client/reference/index");
		expect(serverPageId("reference/reducers/actor_spatial_location_set.md")).toBe("client/reference/reducers/actor-spatial-location-set");
		expect(serverPageId("topics/first-place.md")).toBe("topics/first-place");
	});

	it.each([
		["README.md", "index.md"],
		["reference/entity_type.md", "reference/entity-type.md"],
	])("rejects colliding derived ids for %s and %s", (first, second) => {
		const fields = SERVER.filter((line) => !line.startsWith("example:"));
		expect(() => readServerPages([
			{ path: first, text: page(fields) }, { path: second, text: page(fields) },
		], "3.3.4")).toThrow(/derived id .* collides with docs\/client\//);
	});

	it("names the page and the bindings version when a server page is broken", () => {
		const broken = [{ path: "topics/broken.md", text: page([...SERVER.slice(0, 2), "kind: tutorial", ...SERVER.slice(3)]) }, ...files];
		expect(() => readServerPages(broken, "9.9.9")).toThrow(/docs\/client\/topics\/broken\.md \(bindings package 9\.9\.9\)/);
	});

	it("fails when a page names an example the package does not ship", () => {
		expect(() => readServerPages(files.filter((file) => !file.path.endsWith(".toml")))).toThrow(
			"examples/first-place.toml is not in the package",
		);
	});
});
