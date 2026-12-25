import { execFileSync, spawnSync } from "node:child_process";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, it } from "vitest";

// Each test starts the generator three to eight times, including SDK page
// history lookups and validator checks. Budget for those repeated source
// builds on a shared runner, independently of docs answer-size ceilings.
const GENERATOR_RUNS_TIMEOUT_MS = 60_000;

// keep-file(K1): execute the generator against isolated source trees, including missing/stale build outputs.
function createFixture(history = true): string {
	const root = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
	const fixture = mkdtempSync(join(tmpdir(), "spellkave-corpus-revision-"));
	for (const path of [
		"package.json",
		"packages/spellkave-world-manifest/package.json",
		"scripts/generate-authoring-corpus.ts",
		"scripts/lib/docs-bindings-links.ts",
		"scripts/lib/docs-maintainer-records.ts",
		"scripts/lib/docs-source-date.mjs",
		"docs/guides",
		"docs/cli/configure.md",
		"docs/cli-plugin/index.md",
		"docs/maintainers",
		"packages/spellkave-world-manifest/docs",
		"packages/spellkave-author-tools/docs",
		"packages/spellkave-author-tools/package.json",
		"packages/spellkave-author-tools/src/node/bindings-docs.ts",
		"packages/spellkave-author-tools/scripts/docs-pages.ts",
		"packages/spellkave-author-tools/src/docs-front-matter.ts",
		"packages/spellkave-author-tools/src/docs-answer.ts",
		"packages/spellkave-author-tools/src/call-style.ts",
		"packages/spellkave-author-tools/src/docs-verification.ts",
		"packages/spellkave-author-tools/src/docs-corpus.ts",
		"packages/spellkave-author-tools/src/docs-served.ts",
		"packages/spellkave-tool-contracts/src/docs-metadata.ts",
	]) {
		mkdirSync(dirname(join(fixture, path)), { recursive: true });
		cpSync(join(root, path), join(fixture, path), { recursive: true, dereference: true });
	}
	mkdirSync(join(fixture, "node_modules", "@spellkave"), { recursive: true });
	symlinkSync(
		join(root, "node_modules", "@spellkave", "validate-wasm"),
		join(fixture, "node_modules", "@spellkave", "validate-wasm"),
		"dir",
	);
	// The pinned server packages, resolved from author-tools as in the workspace.
	symlinkSync(
		join(root, "packages/spellkave-author-tools/node_modules"),
		join(fixture, "packages/spellkave-author-tools/node_modules"),
		"dir",
	);
	// Source builds derive page dates from Git and ownership from package manifests.
	const git = (...args: string[]) => execFileSync("git", args, {
		cwd: fixture,
		env: { ...process.env, GIT_AUTHOR_DATE: "2001-02-03T04:05:06Z", GIT_COMMITTER_DATE: "2001-02-03T04:05:06Z" },
		stdio: "pipe",
	});
	if (history) {
		git("init", "--quiet");
		git("add", "--", "docs/guides", "docs/cli/configure.md", "docs/cli-plugin/index.md", "packages/spellkave-world-manifest/docs", "packages/spellkave-author-tools/docs");
		git("-c", "user.name=Corpus fixture", "-c", "user.email=corpus@example.invalid", "-c", "commit.gpgsign=false",
			"commit", "--quiet", "-m", "Seed deterministic page history", "--trailer", "Assisted-by: codex");
	}
	return fixture;
}

function preparedPages(fixture: string): Array<{ source: string; updated?: string; provenance?: unknown }> {
	const generated = readFileSync(join(fixture, "packages/spellkave-author-tools/src/docs-pages.generated.ts"), "utf8");
	return JSON.parse(/export const DOCS_PAGES: DocsPageRecord\[\] = (.*);/.exec(generated)![1]!);
}

it.each(["missing", "shallow"])("builds with dates absent and one warning when Git history is %s", (history) => {
	const fixture = createFixture(history !== "missing");
	const output = join(fixture, "packages/spellkave-author-tools/src/docs-pages.generated.ts");
	try {
		if (history === "shallow") {
			const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: fixture, encoding: "utf8" }).trim();
			writeFileSync(join(fixture, ".git/shallow"), `${head}\n`);
		} else {
			// An incomplete source archive need not ship the SDK package manifests.
			for (const path of ["package.json", "packages/spellkave-author-tools/package.json", "packages/spellkave-world-manifest/package.json"])
				rmSync(join(fixture, path));
		}
		const invoke = (...flags: string[]) => spawnSync(process.execPath, ["scripts/generate-authoring-corpus.ts", ...flags], { cwd: fixture, encoding: "utf8" });
		const prepared = invoke("--prepare");
		expect(prepared.status, prepared.stderr).toBe(0);
		expect(prepared.stderr.match(/\[authoring-corpus\] Source metadata unavailable:/g)).toHaveLength(1);
		const generated = readFileSync(output, "utf8");
		const pages = preparedPages(fixture);
		const sdk = pages.filter(page => page.source === "sdk");
		expect(sdk.length).toBeGreaterThan(0);
		for (const page of sdk) {
			expect(page).not.toHaveProperty("updated");
			if (history === "missing") expect(page).not.toHaveProperty("provenance");
			else expect(page.provenance).toBeDefined();
		}
		const checked = invoke("--check");
		expect(checked.status, checked.stderr).toBe(0);
		expect(checked.stderr.match(/\[authoring-corpus\] Source metadata unavailable:/g)).toHaveLength(1);
		expect(readFileSync(output, "utf8")).toBe(generated);
	} finally {
		rmSync(fixture, { recursive: true, force: true });
	}
}, GENERATOR_RUNS_TIMEOUT_MS);

it("corpus revision changes when only curated metadata changes", () => {
	const fixture = createFixture();
	try {
		const generate = () => {
			const result = spawnSync(
				process.execPath,
				[
					"--import",
					pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href,
					"scripts/generate-authoring-corpus.ts",
				],
				{
					cwd: fixture,
					encoding: "utf8",
				},
			);
			expect(result.status, result.stderr).toBe(0);
			const generated = readFileSync(
				join(fixture, "packages/spellkave-author-tools/src/docs-pages.generated.ts"),
				"utf8",
			);
			return /DOCS_CORPUS_REVISION = "([^"]+)"/.exec(generated)?.[1];
		};
		const before = generate();
		expect([...new Set(preparedPages(fixture).filter(page => page.source === "sdk").map(page => Date.parse(page.updated!)))])
			.toEqual([Date.parse("2001-02-03T04:05:06Z")]);
		const sourcePath = join(fixture, "packages/spellkave-world-manifest/docs/fixture-correctness.md");
		const source = readFileSync(sourcePath, "utf8");
		const changed = source.replace(
			'title: "Fixture correctness — the catalog"',
			'title: "Fixture correctness — changed title only"',
		);
		expect(changed).not.toBe(source);
		writeFileSync(sourcePath, changed);
		const after = generate();
		expect(before).toMatch(/^sha256:[a-f0-9]{64}$/);
		expect(after).not.toBe(before);
		expect(generate()).toBe(after);
	} finally {
		rmSync(fixture, { recursive: true, force: true });
	}
}, GENERATOR_RUNS_TIMEOUT_MS);

it("prepares an absent corpus and rejects missing or stale output without repairing it in check mode", () => {
	const fixture = createFixture();
	const output = join(fixture, "packages/spellkave-author-tools/src/docs-pages.generated.ts");
	const invoke = (...flags: string[]) =>
		spawnSync(process.execPath, ["scripts/generate-authoring-corpus.ts", ...flags], {
			cwd: fixture,
			encoding: "utf8",
		});
	try {
		expect(invoke("--check").status).toBe(1);
		const prepared = spawnSync(
			process.execPath,
			["../../scripts/generate-authoring-corpus.ts", "--prepare"],
			{ cwd: join(fixture, "packages/spellkave-world-manifest"), encoding: "utf8" },
		);
		expect(prepared.status, prepared.stderr).toBe(0);
		expect(prepared.stdout).toBe("");
		const expected = readFileSync(output, "utf8");
		expect(invoke("--check").status).toBe(0);
		utimesSync(output, 1, 1);
		expect(invoke("--prepare").status).toBe(0);
		expect(statSync(output).mtimeMs).toBe(1000);
		writeFileSync(output, "stale corpus\n");
		expect(invoke("--check").status).toBe(1);
		expect(readFileSync(output, "utf8")).toBe("stale corpus\n");
		expect(invoke("--prepare").status).toBe(0);
		expect(readFileSync(output, "utf8")).toBe(expected);
	} finally {
		rmSync(fixture, { recursive: true, force: true });
	}
}, GENERATOR_RUNS_TIMEOUT_MS);

it("preserves reviewed diagnostics until an explicit update and never updates in check mode", () => {
	const fixture = createFixture();
	const output = join(fixture, "packages/spellkave-author-tools/src/docs-pages.generated.ts");
	const invoke = (...flags: string[]) =>
		spawnSync(process.execPath, ["scripts/generate-authoring-corpus.ts", ...flags], {
			cwd: fixture,
			encoding: "utf8",
		});
	try {
		expect(invoke("--prepare").status).toBe(0);
		const expected = readFileSync(output, "utf8");
		const golden = join(
			fixture,
			"packages/spellkave-world-manifest/docs/examples/damage-type-routing.diagnostics.json",
		);
		const reviewed = readFileSync(golden, "utf8");
		writeFileSync(golden, "[]\n");
		expect(invoke("--prepare").status).toBe(1);
		expect(readFileSync(golden, "utf8")).toBe("[]\n");
		expect(readFileSync(output, "utf8")).toBe(expected);
		expect(invoke("--check", "--update-diagnostics").status).toBe(1);
		expect(readFileSync(golden, "utf8")).toBe("[]\n");
		expect(invoke("--update-diagnostics").status).toBe(0);
		expect(JSON.parse(readFileSync(golden, "utf8"))).toEqual(JSON.parse(reviewed));
		expect(readFileSync(output, "utf8")).toBe(expected);
		rmSync(golden);
		expect(invoke("--prepare").status).toBe(1);
		writeFileSync(golden, reviewed);
		expect(invoke("--check").status).toBe(0);
	} finally {
		rmSync(fixture, { recursive: true, force: true });
	}
}, GENERATOR_RUNS_TIMEOUT_MS);
