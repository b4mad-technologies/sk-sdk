import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
	composePublicDocCorpora,
	findAuthoringDocSection,
	listAuthoringDocSections,
	validateManifestToml,
} from "@spellkave/world-manifest";
import {
	authoringDocMetadata,
	authoringDocSourcePath,
	getAuthoringDoc,
	getAuthoringExample,
	isIndexedAuthoringDoc,
	isServerAuthoringDoc,
	listAuthoringDocs,
	listAuthoringExamples,
	queryAuthoringDocs,
	queryAuthoringExamples,
} from "../docs-corpus";
import { TEST_BACKED_DOCS } from "../docs-verification";
import { servedDoc } from "../docs-served";
import { splitFrontMatter } from "../docs-front-matter";

// Repository root from this file: __tests__ → src → spellkave-author-tools → packages.
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const MODDING_DIR = join(REPO_ROOT, "packages/spellkave-world-manifest/docs");
const EXAMPLES_DIR = join(MODDING_DIR, "examples");

describe("authoring corpus", () => {
	it("ranks the repair page first for exact error text it quotes", () => {
		expect(queryAuthoringDocs("predicate_rejected")[0]?.item.id).toBe("empty-predicate-source");
		expect(queryAuthoringDocs("predicate_rejected: its predicate evaluated false")[0]?.item.id).toBe("empty-predicate-source");
	});
	it("splits sections at headings, not at `#` lines inside fenced code", () => {
		const body = "# Title\n\n## Rows\n\n```toml\n# a comment\nkey = 1\n```\n\n### Detail\n\ntext\n";
		expect(listAuthoringDocSections(body).map((section) => section.heading)).toEqual([
			"Title",
			"Rows",
			"Detail",
		]);
	});

	it("recognises indented and empty ATX headings and rejects a backtick fence with a backtick in its info string", () => {
		expect(listAuthoringDocSections("## One\nbody\n   ## Two\nother\n").map((s) => s.heading)).toEqual([
			"One",
			"Two",
		]);
		const one = findAuthoringDocSection("## One\nbody\n##\nafter\n", "One");
		expect(one.kind === "found" && one.section.body).toBe("## One\nbody\n");
		expect(
			listAuthoringDocSections("## One\n```bad`info\n## Two\n").map((s) => s.heading),
		).toEqual(["One", "Two"]);
		expect(listAuthoringDocSections("## Closed ##\n").map((s) => s.heading)).toEqual(["Closed"]);
	});

	it("prefers exact heading text over another heading's normalised anchor", () => {
		const body = "## x-y\na\n## x y\nb\n";
		for (const heading of ["x-y", "x y"]) {
			const hit = findAuthoringDocSection(body, heading);
			expect(hit.kind === "found" && hit.section.heading).toBe(heading);
		}
	});

	it("names each ambiguous match by its real parent and accepts that selector back", () => {
		const crossed = findAuthoringDocSection("## Old\n# New\n### Same\na\n## Other\n### Same\nb\n", "Same");
		expect(crossed).toEqual({ kind: "ambiguous", matches: ["New > Same", "Other > Same"] });
		const body = "# Doc\n## A\n### Example\na\n## B\n### Example\nb\n";
		const ambiguous = findAuthoringDocSection(body, "Example");
		expect(ambiguous).toEqual({ kind: "ambiguous", matches: ["A > Example", "B > Example"] });
		for (const [selector, text] of [["B > Example", "b"], ["b>example", "b"], ["  A  >  Example ", "a"]] as const) {
			const hit = findAuthoringDocSection(body, selector);
			expect(hit.kind === "found" && hit.section.body.trimEnd()).toBe(`### Example\n${text}`);
		}
		expect(findAuthoringDocSection(body, "Zed > Example").kind).toBe("unknown");
	});

	it("has no setext headings and no heading lines inside HTML comments in the corpus", () => {
		// The section parser reads ATX headings only; this keeps the corpus inside that.
		const offenders: string[] = [];
		for (const doc of listAuthoringDocs()) {
			// YAML front matter is metadata, not a setext heading; preserve line numbers.
			const prose = doc.body.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, block => block.replace(/[^\n]/g, ""));
			const lines = prose.split("\n");
			let fence: string | undefined;
			let comment = false;
			lines.forEach((line, index) => {
				const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
				if (marker) {
					if (fence === undefined) fence = marker[1];
					else if (marker[1]?.[0] === fence[0] && (marker[2] ?? "").trim() === "") fence = undefined;
					return;
				}
				if (fence !== undefined) return;
				if (comment && /^ {0,3}#{1,6}(\s|$)/.test(line)) offenders.push(`${doc.id}:${index + 1} heading in comment`);
				if (line.includes("<!--")) comment = !line.slice(line.lastIndexOf("<!--")).includes("-->");
				else if (line.includes("-->")) comment = false;
				const previous = lines[index - 1] ?? "";
				if (
					/^ {0,3}(=+|-+)[ \t]*$/.test(line) &&
					previous.trim() !== "" &&
					!/^ {0,3}(#|[-*+] |\d+\. |\||>)/.test(previous)
				) {
					offenders.push(`${doc.id}:${index + 1} setext heading`);
				}
			});
		}
		expect(offenders).toEqual([]);
	});

	it("rejects colliding IDs instead of replacing an existing public document", () => {
		const doc = listAuthoringDocs()[0];
		if (!doc) throw new Error("expected corpus document");
		expect(() => composePublicDocCorpora([[doc], [{ ...doc, title: "different owner" }]])).toThrow(
			`duplicate public document id "${doc.id}"`,
		);
	});
	it("AUTH-56-01 publishes every individual Patternbook page with source parity", () => {
		const patternsDir = join(MODDING_DIR, "patterns");
		const pages = readdirSync(patternsDir).filter(
			(name) => name.endsWith(".md") && name !== "index.md",
		);
		const docs = listAuthoringDocs();
		for (const page of pages) {
			const doc = docs.find((entry) => entry.id === `patterns/${page.slice(0, -3)}`);
			expect(doc?.body, page).toBe(splitFrontMatter(readFileSync(join(patternsDir, page), "utf8"), page)?.body);
			expect(doc?.summary.length).toBeLessThanOrEqual(180);
		}
		expect(docs.filter((doc) => doc.id.startsWith("patterns/"))).toHaveLength(pages.length);
		expect(
			queryAuthoringDocs("container loot", 5).some(
				(hit) => hit.item.id === "patterns/container-with-loot",
			),
		).toBe(true);
	});
	it("resolves Patternbook index and mechanism links through packaged IDs", () => {
		const patternIndex = listAuthoringDocs().find((doc) => doc.id === "patterns");
		if (!patternIndex) throw new Error("expected Patternbook index");
		const containerSection = listAuthoringDocSections(patternIndex.body).find((section) =>
			section.body.includes("./container-with-loot.md"),
		);
		if (!containerSection) throw new Error("expected container section");
		expect(authoringDocMetadata("patterns", containerSection.body)?.links).toContainEqual({
			href: "./container-with-loot.md",
			document_id: "patterns/container-with-loot",
		});
		expect(authoringDocMetadata("patterns/condition-grant-and-suppression")?.links).toContainEqual({
			href: "../action-economy.md",
			document_id: "action-economy",
		});
		for (const doc of listAuthoringDocs().filter((entry) => entry.id.startsWith("patterns"))) {
			for (const section of listAuthoringDocSections(doc.body)) {
				const links = authoringDocMetadata(doc.id, section.body)?.links ?? [];
				for (const match of section.body.matchAll(/\]\(([^\s)]+)\)/g)) {
					const href = match[1] ?? "";
					if (/^\.\//.test(href) || /^\.\.\/[^/]+\.md(?:#|$)/.test(href)) {
						expect(
							links.some((link) => link.href === href),
							`${doc.id}: unresolved ${href}`,
						).toBe(true);
					}
				}
				for (const link of links) {
					expect(listAuthoringDocs().some((target) => target.id === link.document_id)).toBe(true);
				}
			}
		}
	});
	it("never infers server compatibility or hosted delivery from source generation", () => {
		const metadata = authoringDocMetadata("patterns/container-with-loot");
		expect(metadata?.corpus_revision).toMatch(/^sha256:[a-f0-9]{64}$/);
		expect(metadata?.server_revision).toBe("unknown");
		expect(metadata?.compatibility).toBe("unknown");
		expect(metadata?.supported_surfaces).not.toContain("hosted-mcp");
		expect(authoringDocMetadata("../../private")).toBeUndefined();
		expect(authoringDocMetadata("https://example.com")).toBeUndefined();
	});
	it("packages docs and required examples behind stable ids", () => {
		expect(listAuthoringDocs().map((doc) => doc.id)).toContain("manifest-format");
		expect(
			listAuthoringExamples()
				.map((example) => example.id)
				.sort(),
		).toEqual([
			"aoe-damage-spell",
			"authored-dark-cave",
			"communicate-with-actor",
			"damage-type-routing",
			"definition-seed-statblock",
			"dm-oversight",
			"spatial-minimal-cell",
			"spell-identity-minimal",
			"weighted-int-roll-table",
		]);
	});

	// #1983: `id` is the key every consumer resolves against (`DocIndexEntry.rel`,
	// `doc_paths`, `getAuthoringDoc`), so two docs sharing one is not a cosmetic
	// duplicate — it makes the id ambiguous. `damage-type-routing` and
	// `dm-oversight` each had a concept-prose doc AND a worked example under the
	// same stem, and the corpus concatenated its two halves without checking.
	it("keys every doc under a unique id", () => {
		const ids = listAuthoringDocs().map((doc) => doc.id);
		expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
		expect(new Set(ids).size).toBe(ids.length);
	});

	// The property that retires a separate `examples show` command: finding the
	// right doc and getting something copyable is ONE lookup, not two.
	it("carries the worked manifest on every example-backed doc", () => {
		const docs = listAuthoringDocs();
		for (const example of listAuthoringExamples()) {
			const doc = docs.find((d) => d.id === example.id);
			expect(doc, `${example.id}: example has no doc`).toBeDefined();
			expect(doc?.toml, `${example.id}: doc carries no toml`).toBe(example.toml);
			expect(doc?.expectedDiagnostics).toEqual(example.expectedDiagnostics);
		}
		// ...and a doc with no example stays clean rather than carrying an empty field.
		expect(docs.find((d) => d.id === "manifest-format")?.toml).toBeUndefined();
	});

	// A merged id keeps BOTH halves reachable: the concept prose as `body`
	// (byte-equal to its source, see the single-source guard below) and the
	// example's own walkthrough beside it.
	it("keeps both halves of a merged id reachable", () => {
		const merged = listAuthoringDocs().find((doc) => doc.id === "dm-oversight");
		expect(merged?.kind).toBe("guide");
		expect(merged?.body).toContain("How to author a game-master");
		expect(merged?.walkthrough).toContain("Example - define a DM");
		expect(merged?.toml).toBeDefined();
		// An example-only doc has no separate concept prose, so no walkthrough
		// field — its body already IS the walkthrough.
		expect(
			listAuthoringDocs().find((doc) => doc.id === "weighted-int-roll-table")?.walkthrough,
		).toBeUndefined();
	});

	it("returns bounded query results", () => {
		expect(queryAuthoringDocs("actor communication", 1)).toHaveLength(1);
		expect(queryAuthoringDocs("actor communication", 1)[0]?.item.id).toBe("communicate-with-actor");
		expect(queryAuthoringExamples("weighted roll table", 2)[0]?.item.id).toBe(
			"weighted-int-roll-table",
		);
	});

	it.each(["empty scene", "player sees nothing", "empty actors", "cannot choose my cell"])("finds a player diagnosis among the first three hits for %s", (query) => {
		const hits = queryAuthoringDocs(query, 3);
		expect(hits.map(({ item }) => item.id)).toContain("empty-player-scene");
		const links = authoringDocMetadata("empty-player-scene")?.links ?? [];
		for (const id of ["first-place", "first-world", "playable-seats", "reading-a-world"])
			expect(links.map((link) => link.document_id)).toContain(id);
	});

	it.each(["empty-player-scene", "playable-seats"])("keeps existing control diagnosis read-only in the shared %s guide", (id) => {
		const heading = id === "empty-player-scene" ? "## 3. Read back the player's controlled body first" : "## Current live seats";
		const body = getAuthoringDoc(id)!.body.split(heading)[1]!;
		const boundary = "### Optional first claim when no seat is held";
		const parts = body.split(boundary);
		expect(parts).toHaveLength(2);
		const [diagnosis, firstClaim] = parts as [string, string];
		const commands = (text: string) => [...text.matchAll(/^sk --profile .+$/gm)].map(([line]) => line);
		const profile = id === "empty-player-scene" ? "<player-profile>" : "player";
		const held = `sk --profile ${profile} seat held`;
		const scene = `sk --profile ${profile} --actor <body-id> scene`;
		const orient = `sk --profile ${profile} --actor <body-id> orient`;
		const readback = id === "empty-player-scene"
			? body.split("## 4. Verify the scene before the action")[1]!.split("Then read")[0]!
			: diagnosis;
		expect(commands(diagnosis)).toEqual(id === "empty-player-scene" ? [held] : [held, scene, orient]);
		expect(commands(readback)).toEqual(id === "empty-player-scene" ? [scene, orient] : [held, scene, orient]);
		expect(diagnosis).toContain("without claiming");
		expect(diagnosis).toContain("unembodied");
		expect(diagnosis).toMatch(/failed or unavailable held/i);
		if (id === "empty-player-scene") expect(diagnosis).toContain("directly to step 4");
		const optionalCommands = commands(firstClaim).slice(0, 3);
		expect(optionalCommands).toEqual([
			`sk --profile ${profile} seat list`,
			`sk --profile ${profile} seat claim ${id === "empty-player-scene" ? "<offered-actor-id>" : "7"}`,
			held,
		]);
		const beforeClaim = firstClaim.split(optionalCommands[1]!)[0]!;
		expect(beforeClaim).toContain("successful");
		expect(beforeClaim).toContain("no held seats");
		expect(beforeClaim).toMatch(/missing, unavailable or already claimed, stop/);
		expect(beforeClaim).toContain("Do not guess an actor ID");
	});

	it("validates every packaged TOML example through wasm", () => {
		for (const example of listAuthoringExamples()) {
			expect(validateManifestToml(example.toml), example.id).toEqual(
				example.expectedDiagnostics.map((code) =>
					expect.objectContaining({
						code,
					}),
				),
			);
		}
	});

	it("fetches one example by id", () => {
		expect(getAuthoringExample("spatial-minimal-cell")?.toml).toContain("[[place_nodes]]");
	});

	// ADR-0047 G-1 (native behaviour anchor): the aoe-damage-spell claim is
	// action-economy-gated, so it can't be fired in an offline test. Instead bind
	// the doc bytes to the substrate mechanism that IS unit-tested
	// (server/.../for_each_actor_in_radius.rs): the example must keep wrapping a
	// negative-delta ModifyResource in a ForEachActorInRadius frame write. If the
	// example loses the damage mechanism, or the substrate renames the op, this
	// goes red — the doc can't silently stop subtracting HP.
	it("aoe-damage-spell keeps its ForEachActorInRadius + ModifyResource damage mechanism", () => {
		const toml = getAuthoringExample("aoe-damage-spell")?.toml ?? "";
		expect(toml).toContain("ForEachActorInRadius");
		expect(toml).toContain("ModifyResource");
		// The blast must drain HP, not heal: a negative-leading `delta_source`
		// (DSL-valued outcome, ADR-0045/#266) — e.g. `delta_source = "-d6"`.
		expect(toml).toMatch(/delta_source\s*=\s*["']\s*-/);
	});
});

// --- Single-source drift guards (ADR-0047). ---

describe("authoring corpus single-source guards", () => {
	// D-2 / edge B: the served example TOML is byte-equal to its docs/examples
	// source. Editing the doc and not regenerating goes red here.
	it("every packaged example TOML is byte-equal to its docs/examples source", () => {
		for (const example of listAuthoringExamples()) {
			const source = readFileSync(join(EXAMPLES_DIR, `${example.id}.toml`), "utf8");
			expect(
				example.toml,
				`${example.id}: corpus drifted from docs/examples/${example.id}.toml — run \`npx tsx scripts/generate-authoring-corpus.ts\``,
			).toBe(source);
		}
	});

	// D-2: every discovered example .toml is actually served (no orphaned source).
	it("every docs/examples/*.toml is served by the corpus", () => {
		const tomlIds = readdirSync(EXAMPLES_DIR)
			.filter((f) => f.endsWith(".toml"))
			.map((f) => f.slice(0, -".toml".length))
			.sort();
		const servedIds = listAuthoringExamples()
			.map((e) => e.id)
			.sort();
		expect(servedIds).toEqual(tomlIds);
	});

	// D-2: every example has a walkthrough page whose front matter names its manifest.
	it("every example .toml has a walkthrough .md that names it in its front matter", () => {
		for (const example of listAuthoringExamples()) {
			const page = readFileSync(join(EXAMPLES_DIR, `${example.id}.md`), "utf8");
			expect(splitFrontMatter(page, example.id)?.fields.get("example"), example.id).toBe(`${example.id}.toml`);
		}
	});

	it("serves recipe walkthroughs and keeps example searches discoverable", async () => {
		const { queryDocs } = await import("../authoring");
		expect(listAuthoringDocs().map((doc) => doc.kind)).not.toContain("example");
		const pages = readdirSync(EXAMPLES_DIR).filter((file) => file.endsWith(".md"));
		expect(pages).toHaveLength(9);
		for (const file of pages) {
			const fields = splitFrontMatter(readFileSync(join(EXAMPLES_DIR, file), "utf8"), file)?.fields;
			expect(fields?.get("kind"), file).toBe("recipe");
			const id = file.slice(0, -3);
			for (const query of ["example", "examples"]) {
				expect(queryDocs(query, { limit: 50 }).map((hit) => hit.rel), `${query}: ${id}`).toContain(id);
			}
		}
	});

	it("merges a worked example into the concept page with its id", () => {
		const doc = getAuthoringDoc("dm-oversight");
		const read = (path: string) => splitFrontMatter(readFileSync(join(MODDING_DIR, path), "utf8"), path)?.body;
		expect(doc?.kind).toBe("guide");
		expect(doc?.body).toBe(read("dm-oversight.md"));
		expect(doc?.walkthrough).toBe(read("examples/dm-oversight.md"));
		expect(doc?.toml).toBe(readFileSync(join(EXAMPLES_DIR, "dm-oversight.toml"), "utf8"));
		expect(doc?.expectedDiagnostics).toEqual(getAuthoringExample("dm-oversight")?.expectedDiagnostics);
	});

	// R1 (#1968): the corpus carries FULL prose, not a one-line summary — a
	// query returns real doc bodies without a repo-checkout read. Proven here
	// by byte-equality against the packaged `.md` source (the strongest form:
	// any one-line hand-summary regression, or any repo-checkout runtime read
	// standing in for it, would fail this immediately).
	it("every guide/reference doc body is byte-equal to its packaged .md source (full prose, not a summary)", () => {
		for (const doc of listAuthoringDocs()) {
			// Server pages come from the bindings package; their viewer copy is written at prepare.
			if (doc.source_path?.startsWith("docs/server/")) continue;
			const sourcePath = doc.source_path ?? "";
			const text = readFileSync(join(REPO_ROOT, sourcePath), "utf8");
			const source = splitFrontMatter(text, sourcePath)?.body ?? text;
			expect(doc.body, `${doc.id}: corpus body drifted from ${sourcePath}`).toBe(source);
		}
	});

	// D-3 / edge C: every authored prose doc under docs/ has a DOCS pointer,
	// so it is reachable via `docs query`. Generated docs (self-marked) and the
	// README index are the only exemptions — derived from the artifact, not a hand list.
	it("every authored docs/*.md has a corpus pointer", () => {
		const docIds = new Set(listAuthoringDocs().map((d) => d.id));
		const orphans: string[] = [];
		for (const file of readdirSync(MODDING_DIR)) {
			if (!file.endsWith(".md") || file === "README.md") continue;
			const content = readFileSync(join(MODDING_DIR, file), "utf8");
			if (content.includes("<!-- GENERATED")) continue; // self-marked generated reference doc
			const stem = file.slice(0, -".md".length);
			if (!docIds.has(stem)) orphans.push(file);
		}
		const repairsDir = join(MODDING_DIR, "repairs");
		if (existsSync(repairsDir)) {
			for (const file of readdirSync(repairsDir)) {
				if (!file.endsWith(".md")) continue;
				const stem = file.slice(0, -".md".length);
				if (!docIds.has(stem)) orphans.push(`repairs/${file}`);
			}
		}
		expect(
			orphans,
			`prose docs with no corpus pointer (add a DOCS entry so \`docs query\` can find them): ${orphans.join(", ")}`,
		).toEqual([]);
	});

	it("onramp stays within the start-here length budget", () => {
		const onramp = listAuthoringDocs().find((d) => d.id === "onramp");
		expect(onramp).toBeDefined();
		const lines = onramp!.body.split("\n").length;
		const words = onramp!.body.split(/\s+/).filter(Boolean).length;
		expect(lines, `onramp lines ${lines}`).toBeLessThanOrEqual(200);
		expect(words, `onramp words ${words}`).toBeLessThanOrEqual(2000);
	});

	it("repair kind is populated for extracted onramp failure modes", () => {
		const repairs = listAuthoringDocs().filter((d) => d.kind === "repair");
		expect(repairs.length).toBeGreaterThanOrEqual(20);
		expect(repairs.some((d) => d.id === "has-item-dead-in-manipulate")).toBe(true);
	});

	it("packaged prose bodies do not teach repo paths as corpus doc addresses", () => {
		const bad: string[] = [];
		const re = /\]\(\s*(\.\.\/)+(openspec|crates|server|apps|specifications|packages)\//;
		for (const doc of listAuthoringDocs()) {
			// Historical captures quote the old artifact's responses, including
			// Markdown link strings inside JSON. Those immutable quoted bytes are
			// evidence, not current guide instructions; check their surrounding prose.
			const prose =
				doc.id.startsWith("evidence/") && doc.publication?.content_status === "historical"
					? doc.body.replace(/```[^\n]*\n[\s\S]*?\n```/g, "")
					: doc.body;
			if (re.test(prose) || (doc.walkthrough !== undefined && re.test(doc.walkthrough))) {
				bad.push(doc.id);
			}
		}
		expect(bad, `repo-path doc links in: ${bad.join(", ")}`).toEqual([]);
	});

	it("packaged bodies name no source path outside the public language crates", () => {
		// Crate paths are allowed only for the crates of the public language
		// repository the reference pages are synced from; any other crate is private.
		const forbidden = [
			/crates\/spellkave-(?!(?:authoring|authoring-wasm|dsl|format|reference-docs|schema|test-data|validate|validate-wasm)(?![\w-]))/,
		];
		const bad = listAuthoringDocs()
			.filter((doc) => forbidden.some((re) => re.test(doc.body) || re.test(doc.walkthrough ?? "")))
			.map((doc) => doc.id);
		expect(bad, `private source paths in: ${bad.join(", ")}`).toEqual([]);
	});

	// Readers of the packaged docs cannot open the tracker, the decision records,
	// the design ledger or private server sources, so the docs must not point there.
	const PUBLIC_CRATES = "(?:authoring|authoring-wasm|dsl|format|reference-docs|schema|test-data|validate|validate-wasm)";
	const trackerReferences: [string, RegExp][] = [
		["decision-record id", /\badr[- ]?\d{3,4}\b/i],
		["decision-record path", /(?:^|[\s`'"(/])(?:specifications\/)?adr\/\d{3,4}-/m],
		["design-process path", /\b(?:openspec\/(?:specs|changes)|ledger\/designs)\//],
		// Work items: a dotted id, an id containing a digit, or any id the text calls a bead
		// or tracks. Plain `sk-` package, tool and repository names have no digit and no dot.
		["work-item id", /(?<![\w@/.-])sk-[a-z0-9]{2,8}(?:\.\d+)+(?![\w-])/],
		["work-item id", /(?<![\w@/.-])sk-(?=[a-z]*\d)[a-z0-9]{3,8}(?![\w.-])/],
		["work-item id", /\b(?:beads?|tracked (?:in|by)|work item)\s+`?sk-[a-z0-9]/i],
		["relative work-item id", /[(`]\.\d{2,3}[)`]/],
		["issue id", /\bISS-?\d+\b/],
		["issue or pull-request number", /\b(?:PR|pull request|issue|bug)s?\s+#\d+/i],
		["issue or pull-request number", /`#\d{2,}`/],
		// A parenthesised number, but not a Markdown link target such as `[step](#12-step)`.
		["issue or pull-request number", /(?<!\])\(#\d{2,6}(?=[)/,;\s])/],
		["tracker link", /\b(?:[a-z]+-)?bead:[\w.-]|github\.com\/[\w.-]+\/[\w.-]+\/(?:issues|pull)\/\d+/],
		["private source line", new RegExp(`(?<!crates/spellkave-${PUBLIC_CRATES}/[\\w/.-]*)\\b[\\w-]+\\.rs:\\d+`)],
	];
	const trackerReference = (text: string): string | undefined =>
		trackerReferences.find(([, re]) => re.test(text))?.[0];

	it("tracker-reference patterns match made-up references and spare ordinary text", () => {
		for (const text of [
			"refused (ADR-9990)",
			"see adr 0999",
			"`specifications/adr/9990-made-up.md`",
			"ledger/designs/made-up.md",
			"openspec/specs/made-up/spec.md",
			"bead sk-zzq",
			"tracked in `sk-qqzz`",
			"fixed by sk-qq9x",
			"sk-qqzzx.7.3 owns it",
			"until (.98)",
			"remains `.97`",
			"ISS9999",
			"PR #99999",
			"issue #99998",
			"`#99997`",
			"(#99996)",
			"(#99995/#99994)",
			"[x](vega-bead:sk-qqzzx.1)",
			"https://github.com/example/repo/issues/99993",
			"see `madeup_gate.rs:220-231`",
		])
			expect(trackerReference(text), text).toBeDefined();
		for (const text of [
			"color: #1234; background: #ff00aa",
			"[step](#1234)",
			"[step](#12-step)",
			"the `sk-sdk` repository and `@example/sk-cli`",
			"sk-grimoire, sk-content and the `sk-op` route",
			"https://github.com/example/sk-sdk/blob/main/README.md",
			"`crates/spellkave-dsl/src/made_up.rs:12`",
			"`MF-VAL-263`, `MF-APPLY-012`, D-6",
			"0.25 and 1.5",
			"## 1. Heading",
		])
			expect(trackerReference(text), text).toBeUndefined();
	});

	it("packaged docs name no tracker or design-history reference", () => {
		// Server pages included: a design-history reference there reaches agents too.
		const bad = listAuthoringDocs()
			.flatMap((doc) =>
				[doc.title, doc.summary, ...doc.tags, doc.body, doc.walkthrough ?? "", doc.toml ?? ""]
					.map((text) => trackerReference(text))
					.filter((kind) => kind !== undefined)
					.map((kind) => `${doc.id} (${kind})`),
			);
		expect(bad, `tracker references in: ${bad.join(", ")}`).toEqual([]);
	});
});

describe("page origin and verification", () => {
	const record = (id: string, kind: string, extra: Record<string, unknown> = {}) => ({
		id,
		source: "sdk" as const,
		source_path: `docs/${id}.md`,
		meta: { title: id, summary: "concept summary", kind, tags: [], audience: ["author"], ...extra },
		body: "concept body",
	});

	it.each(["planned", "historical"] as const)("keeps a %s concept's publication facts when it gains a worked example", (status) => {
		const publication = {
			content_status: status,
			supported_surfaces: ["cli"],
			feature_prerequisites: [{ feature: "review-probe", status, minimum_revision: "unknown" }],
		};
		const doc = servedDoc(
			{
				...record("probe-concept", "concept", publication),
				toml: 'bundle_id = "probe"\n',
				expectedDiagnostics: [],
				walkthrough: "example walkthrough",
				intent: "example intent",
			} as Parameters<typeof servedDoc>[0],
			new Set(),
		);
		expect(doc.publication).toEqual(publication);
		expect(doc.body).toBe("concept body");
		expect(doc.toml).toBe('bundle_id = "probe"\n');
		expect(doc.walkthrough).toBe("example walkthrough");
		expect(isIndexedAuthoringDoc(doc)).toBe(false);
	});

	it.each(["planned", "historical"] as const)("keeps every %s page out of the index and search, whatever its kind", (status) => {
		for (const kind of ["guide", "concept", "reference", "repair", "pattern", "recipe"]) {
			const doc = servedDoc(record(`${kind}-probe`, kind, { content_status: status }) as Parameters<typeof servedDoc>[0], new Set());
			expect(doc.publication?.content_status, kind).toBe(status);
			expect(isIndexedAuthoringDoc(doc), kind).toBe(false);
		}
		const current = servedDoc(record("current-guide", "guide") as Parameters<typeof servedDoc>[0], new Set(["current-guide"]));
		expect(isIndexedAuthoringDoc(current)).toBe(true);
		// Real planned and historical pages: openable by id, never a hit.
		for (const doc of listAuthoringDocs().filter((entry) => ["planned", "historical"].includes(entry.publication?.content_status ?? ""))) {
			expect(getAuthoringDoc(doc.id), doc.id).toBeDefined();
			expect(queryAuthoringDocs(doc.title, 50).map(({ item }) => item.id), doc.id).not.toContain(doc.id);
		}
	});

	it("keeps a worked example's own intent when a concept page owns its id", () => {
		expect(getAuthoringExample("dm-oversight")?.intent).toMatch(/^Author a game-master body that sees the Hidden rows/);
		expect(getAuthoringExample("damage-type-routing")?.intent).toMatch(/^Route a fire spell's HP loss/);
		expect(getAuthoringDoc("damage-type-routing")?.summary).toMatch(/^Author typed damage/);
	});

	it("verifies a page by origin only when the pinned bindings package ships it", () => {
		expect(isServerAuthoringDoc("topics/first-place")).toBe(true);
		expect(TEST_BACKED_DOCS["topics/first-place"]).toBeUndefined();
		expect(getAuthoringDoc("topics/first-place")?.publication?.content_status).not.toBe("unverified");
		// The server's audience is kept as written: this recipe is for authors only.
		expect(getAuthoringDoc("topics/first-place")?.audience).toEqual(["author"]);
		expect(isServerAuthoringDoc("first-place")).toBe(false);
	});

	it("holds every SDK page to the evidence rule, repository guides included", () => {
		// first-world has a test; cli/workflows has none and stays searchable with its quality label.
		expect(getAuthoringDoc("first-world")?.publication?.content_status).toBeUndefined();
		expect(getAuthoringDoc("cli/workflows")?.publication?.content_status).toBe("unverified");
		expect(queryAuthoringDocs("cli workflows", 50).map((hit) => hit.item.id)).toContain("cli/workflows");
	});

	it("names where an installed package ships each page", () => {
		expect(authoringDocSourcePath("first-place")).toBe("@spellkave/author-tools/docs/first-place.md");
		expect(authoringDocSourcePath("onramp")).toBe("@spellkave/author-tools/docs/README.md");
		expect(authoringDocSourcePath("dm-oversight")).toBe("@spellkave/world-manifest/docs/dm-oversight.md");
		expect(authoringDocSourcePath("topics/first-place")?.endsWith("/docs/client/topics/first-place.md")).toBe(true);
		expect(authoringDocSourcePath("manifest-format")).toBe("@spellkave/validate-wasm/docs/manifest-format.md");
		expect(authoringDocSourcePath("first-world")).toBeUndefined();
		expect(authoringDocSourcePath("no-such-page")).toBeUndefined();
	});
});

describe("language reference pages from @spellkave/validate-wasm", () => {
	it("serves manifest-format and dsl-grammar by id from the package text and finds their metadata", async () => {
		const { fetchDoc, queryDocs } = await import("../authoring");
		const wasmDocs = (id: string) =>
			readFileSync(createRequire(import.meta.url).resolve(`@spellkave/validate-wasm/docs/${id}.md`), "utf8");
		for (const id of ["manifest-format", "dsl-grammar"]) {
			const doc = listAuthoringDocs().find((entry) => entry.id === id);
			// The package now documents an empty world without SDK rewrites.
			expect(doc?.body, id).toBe(wasmDocs(id));
			expect(doc?.body, id).not.toMatch(/`core` bootstrap ships|`core` bundle supplies|core\/poisoned/);
			expect(doc?.kind).toBe("reference");
			expect(doc?.publication?.content_status).toBeUndefined();
			expect(fetchDoc(id, { outline: true }), id).toBeDefined();
			expect(queryDocs(id, { limit: 50 }).map((hit) => hit.rel)).toContain(id);
		}
	});

	it("keeps the documented `sk docs` examples that name manifest-format working", async () => {
		const { fetchDoc } = await import("../authoring");
		const section = fetchDoc("manifest-format", { section: "Required header" });
		if (!section || "error" in section) throw new Error("expected the Required header section");
		expect(section.details.section).toBe("Required header");
	});
});
