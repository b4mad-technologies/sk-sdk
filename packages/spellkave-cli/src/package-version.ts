import { authoringCorpusRevision } from "@spellkave/author-tools";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { PackageVersion, VersionRecord } from "./version-operation.ts";

/** Find the owning manifest even when a package does not export package.json. */
export function readPackageVersion(entryPath: string, name: string): PackageVersion {
	for (let dir = dirname(entryPath);; dir = dirname(dir)) {
		const source = join(dir, "package.json");
		try {
			const pkg = JSON.parse(readFileSync(source, "utf8"));
			if (pkg.name === name) return { name, version: typeof pkg.version === "string" ? pkg.version : null, source };
		} catch { /* No readable manifest at this level. */ }
		if (dirname(dir) === dir) return { name, version: null, source: null };
	}
}

/** Read only this checkout's Git files; installed copies never spawn git or search their cwd. */
export function checkoutCommit(root: string): string | undefined {
	try {
		let gitDir = join(root, ".git");
		try {
			const pointer = readFileSync(gitDir, "utf8").trim();
			if (!pointer.startsWith("gitdir: ")) return;
			gitDir = resolve(root, pointer.slice(8));
		} catch { /* A normal checkout uses a directory. */ }
		const head = readFileSync(join(gitDir, "HEAD"), "utf8").trim();
		if (/^[a-f0-9]{40,64}$/.test(head)) return head;
		if (!head.startsWith("ref: refs/")) return;
		const ref = head.slice(5);
		let commonDir = gitDir;
		try { commonDir = resolve(gitDir, readFileSync(join(gitDir, "commondir"), "utf8").trim()); } catch { /* Not a worktree. */ }
		for (const dir of new Set([gitDir, commonDir])) {
			try {
				const sha = readFileSync(join(dir, ref), "utf8").trim();
				if (/^[a-f0-9]{40,64}$/.test(sha)) return sha;
			} catch { /* Try packed refs. */ }
			try {
				for (const line of readFileSync(join(dir, "packed-refs"), "utf8").split("\n")) {
					const [sha, name] = line.split(" ");
					if (name === ref && /^[a-f0-9]{40,64}$/.test(sha!)) return sha;
				}
			} catch { /* Commit metadata is optional. */ }
		}
	} catch { /* Installed or unreadable checkout: omit commit. */ }
	return undefined;
}

export function cliPackageVersion(source = fileURLToPath(new URL("../package.json", import.meta.url))): VersionRecord["cli"] {
	const pkg = JSON.parse(readFileSync(source, "utf8"));
	const commit = typeof pkg.gitHead === "string" && /^[a-f0-9]{40,64}$/.test(pkg.gitHead)
		? pkg.gitHead : checkoutCommit(resolve(dirname(source), "../.."));
	return { name: pkg.name, version: typeof pkg.version === "string" ? pkg.version : null, ...(commit ? { commit } : {}) };
}

/** The corpus and dependency pin belong to this installation, never the caller's cwd. */
export function installationVersions(): Pick<VersionRecord, "docs" | "bindings"> {
	const client = readPackageVersion(createRequire(import.meta.url).resolve("@spellkave/world-client"), "@spellkave/world-client");
	const manifest = JSON.parse(readFileSync(client.source!, "utf8"));
	return {
		docs: { revision: authoringCorpusRevision },
		bindings: { name: "@spellkave/bindings", version: manifest.dependencies["@spellkave/bindings"] },
	};
}
