import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FilesystemPort } from "@spellkave/tool-contracts/runtime";
import { writeFileAtomically } from "./atomic-write.ts";

export { writeFileAtomically };

/** Node implementation of the runtime's narrow filesystem/path capability; text writes replace files atomically. */
export const nodeFilesystem: FilesystemPort = {
	exists: existsSync,
	isFile: (path) => statSync(path).isFile(),
	readText: (path) => readFileSync(path, "utf8"),
	writeText: writeFileAtomically,
	ensureDirectory: (path) => mkdirSync(path, { recursive: true }),
	dirname,
	join,
	resolve,
	moduleDirectory: (moduleUrl) => dirname(fileURLToPath(moduleUrl)),
};
