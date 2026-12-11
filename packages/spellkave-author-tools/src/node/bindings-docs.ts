/**
 * Reads files under the `docs/` folder of `@spellkave/bindings`, through the
 * package's `./docs/*` export. Node only: it uses the file system. Together
 * with `../bindings-data.ts` it is one of the two modules of author-tools the
 * bindings seam guard (`scripts/check-bindings-seam.ts`) lets read the package,
 * and both read data files only, never generated code.
 */
import { readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, relative, sep } from "node:path";

const require = createRequire(import.meta.url);

function checkDocsPath(path: string): void {
	if (path === "" || path.startsWith("/") || path.split("/").some((part) => part === ".." || part === "" || part === "."))
		throw new Error(`Not a path under the bindings docs folder: '${path}'.`);
}

/** The package's `docs/` folder. Its root is found through an exported data file. */
function docsRoot(): string {
	return join(dirname(require.resolve("@spellkave/bindings/world.docs.json")), "docs");
}

/**
 * The file path of one file the package ships under `docs/`, e.g.
 * `client/topics/first-place.md`. Refuses a path that is absolute or climbs
 * out of `docs/`, and a file the package does not ship.
 */
export function resolveBindingsDoc(path: string): string {
	checkDocsPath(path);
	return require.resolve(`@spellkave/bindings/docs/${path}`);
}

/** One shipped docs file: its path under `docs/` and its text. */
export interface BindingsDocFile {
	readonly path: string;
	readonly text: string;
}

/**
 * Every `.md` and `.toml` file under `docs/<prefix>/`, at any depth, with its
 * text, sorted by path. Paths use `/` and are relative to `docs/`, e.g.
 * `listBindingsDocs("client/topics")` gives `client/topics/first-place.md`
 * and the example manifests beside it. A prefix the package does not ship
 * gives an error.
 */
export async function listBindingsDocs(prefix: string): Promise<BindingsDocFile[]> {
	checkDocsPath(prefix);
	const root = docsRoot();
	const entries = await readdir(join(root, prefix), { recursive: true, withFileTypes: true });
	const files = entries
		.filter((entry) => entry.isFile() && /\.(md|toml)$/.test(entry.name))
		.map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"))
		.sort();
	return Promise.all(files.map(async (path) => ({ path, text: await readFile(join(root, path), "utf8") })));
}

/** The installed package's version, e.g. for a note naming where a copied page comes from. */
export function bindingsVersion(): string {
	const root = dirname(require.resolve("@spellkave/bindings/world.docs.json"));
	return (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string }).version;
}

/** The topic pages: the `.md` files directly in `docs/client/topics/`, sorted. */
export async function listBindingsTopics(): Promise<string[]> {
	const entries = await readdir(join(docsRoot(), "client/topics"), { withFileTypes: true });
	return entries
		.filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
		.map((entry) => `client/topics/${entry.name}`)
		.sort();
}
