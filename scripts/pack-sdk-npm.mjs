import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertPublishableDependencies, prepareEsmDirectory } from "./lib/npm-esm.mjs";
import { sdkNpmPublishPackages } from "./lib/sdk-npm-packages.mjs";
import { isSdkNpmVersion } from "./lib/sdk-npm-version.mjs";

export async function packSdkNpm({ root, version, destination, packages = sdkNpmPublishPackages }) {
	if (!version || (!isSdkNpmVersion(version) && !["0.0.0-ci", "0.0.0-bootstrap"].includes(version)) || !destination) {
		throw new Error("Usage: node scripts/pack-sdk-npm.mjs VERSION OUTPUT_DIRECTORY");
	}
	if (packages.includes("author-tools") && !["packages/spellkave-author-tools/src/docs-pages.generated.ts"]
		.every((path) => existsSync(join(root, path)))) {
		throw new Error("Run pnpm build to prepare the authoring corpus before packing");
	}

	const sourceRevision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
	const packedPackages = new Set(packages.map((name) => `@spellkave/${name}`));
	const output = resolve(destination);
	mkdirSync(output, { recursive: true });

	const stagingRoot = mkdtempSync(join(tmpdir(), "sk-sdk-npm-"));
	const tarballs = [];
	try {
		for (const name of packages) {
			const directory = `packages/spellkave-${name}`;
			const source = join(root, directory);
			const staged = join(stagingRoot, name);
			const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));

			assertPublishableDependencies(manifest);
			manifest.version = version;
			manifest.gitHead = sourceRevision;
			delete manifest.private;
			delete manifest.devDependencies;
			delete manifest.scripts;
			manifest.repository = {
				type: "git",
				url: "git+https://github.com/b4mad-technologies/sk-sdk.git",
				directory,
			};
			manifest.publishConfig = { access: "public", registry: "https://registry.npmjs.org/" };

			for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
				for (const [dependency, range] of Object.entries(manifest[field] ?? {})) {
					if (!range.startsWith("workspace:")) continue;
					if (!packedPackages.has(dependency)) {
						throw new Error(`${manifest.name} needs workspace package outside the pack set: ${dependency}`);
					}
					manifest[field][dependency] = version;
				}
			}

			mkdirSync(staged);
			if (name === "docs-theme") {
				// VitePress consumes Vue/CSS and ESM sources directly; no TS emit.
				for (const entry of manifest.files) {
					cpSync(join(source, entry), join(staged, entry), { recursive: true });
				}
				for (const conditions of Object.values(manifest.exports)) {
					for (const path of Object.values(conditions)) {
						if (!existsSync(join(staged, path))) throw new Error(`Missing ${manifest.name} source export ${path}`);
					}
				}
			} else {
				if (manifest.main) manifest.main = emittedPath(manifest.main);
				if (manifest.types) manifest.types = emittedPath(manifest.types, ".d.ts");
				manifest.exports = Object.fromEntries(Object.entries(manifest.exports).map(([entry, value]) => {
					// Non-code exports such as "./docs/*" ship their source files unchanged.
					if (isAssetExport(value)) return [entry, value];
					const conditions = typeof value === "string" ? { types: value, default: value } : value;
					return [entry, Object.fromEntries(Object.entries(conditions).map(([condition, path]) => [
						condition, emittedPath(path, condition === "types" ? ".d.ts" : ".js"),
					]))];
				}));
				if (name === "cli") execFileSync(process.execPath, [join(source, "scripts/build-runtime.mjs")], { cwd: source, stdio: "inherit" });
				const extraFiles = (manifest.files ?? []).filter((entry) => !["src", "bin", "README.md"].includes(entry));
				manifest.files = ["dist"];
				const dist = join(staged, "dist");
				const buildOutput = join(source, "dist");
				if (!existsSync(buildOutput)) throw new Error(`Run pnpm build before packing ${manifest.name}`);
				cpSync(buildOutput, dist, {
					recursive: true,
					filter: (path) => {
						const entry = basename(path);
						return !(name === "host" && path === join(buildOutput, "live"))
							&& entry !== "__tests__" && entry !== "test"
							&& !/\.(test|spec)\./.test(entry) && !entry.endsWith(".map");
					},
				});
				if (name === "author-tools") {
					// The staged package version can differ from the checkout manifest.
					// Keep prepared dates, but derive provenance from the actual pack set.
					const corpusPath = join(dist, "docs-pages.generated.js");
					const corpus = await import(pathToFileURL(join(buildOutput, "docs-pages.generated.js")).href);
					const pages = corpus.DOCS_PAGES.map(page => ({
						...page,
						...(page.provenance && packedPackages.has(page.provenance.package)
							? { provenance: { ...page.provenance, version } } : {}),
					}));
					const revision = "sha256:" + createHash("sha256")
						.update(JSON.stringify({ revision: corpus.DOCS_CORPUS_REVISION, pages })).digest("hex");
					writeFileSync(corpusPath, `// Prepared docs with installed package provenance.\nexport const DOCS_CORPUS_REVISION = ${JSON.stringify(revision)};\nexport const DOCS_PAGES = ${JSON.stringify(pages)};\n`);
				}
				for (const entry of extraFiles) {
					if (!existsSync(join(source, entry))) throw new Error(`${manifest.name} lists missing file ${entry}`);
					cpSync(join(source, entry), join(staged, entry), { recursive: true });
					manifest.files.push(entry);
				}
				// Runtime imports may refer to package assets outside dist. Stage those
				// assets before checking that every relative import has an emitted target.
				prepareEsmDirectory(dist, manifest);
				for (const conditions of Object.values(manifest.exports)) {
					if (isAssetExport(conditions)) continue;
					for (const path of Object.values(conditions)) {
						if (!existsSync(join(staged, path))) throw new Error(`Missing ${manifest.name} build output ${path}`);
					}
				}
				if (existsSync(join(source, "bin"))) {
					const bin = join(staged, "bin");
					cpSync(join(source, "bin"), bin, { recursive: true });
					for (const name of readdirSync(bin)) {
						const path = join(bin, name);
						const launcher = readFileSync(path, "utf8")
							.replace(/^#!\/usr\/bin\/env tsx$/m, "#!/usr/bin/env node")
							.replace(/\.\.\/src\/([^"]+)\.ts"/g, "../dist/$1.js\"");
						writeFileSync(path, launcher);
					}
					prepareEsmDirectory(bin, manifest);
					manifest.files.push("bin");
				}
			}
			for (const file of ["LICENSE", "NOTICE"]) {
				cpSync(join(root, file), join(staged, file));
				if (!manifest.files.includes(file)) manifest.files.push(file);
			}
			if (existsSync(join(source, "README.md"))) {
				cpSync(join(source, "README.md"), join(staged, "README.md"));
			}

			writeFileSync(join(staged, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
			const result = execFileSync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", output], {
				cwd: staged,
				encoding: "utf8",
			});
			const [packed] = JSON.parse(result);
			tarballs.push(packed.filename);
		}
	} finally {
		rmSync(stagingRoot, { recursive: true, force: true });
	}

	return tarballs;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [version, destination, ...extra] = process.argv.slice(2);
  if (extra.length) throw new Error("Usage: node scripts/pack-sdk-npm.mjs VERSION OUTPUT_DIRECTORY");
  const tarballs = await packSdkNpm({ root: fileURLToPath(new URL("..", import.meta.url)), version, destination });
  process.stdout.write(`${JSON.stringify(tarballs)}\n`);
}

function isAssetExport(value) {
	return typeof value === "string" && !value.startsWith("./src/");
}

function emittedPath(path, extension = ".js") {
	if (!path.startsWith("./src/") || !path.endsWith(".ts")) {
		throw new Error(`Expected a TypeScript source export, found ${path}`);
	}
	return path.replace("./src/", "./dist/").slice(0, -3) + extension;
}
