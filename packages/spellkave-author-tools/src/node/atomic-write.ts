/** Replace a text file so a reader sees the old content or the new one, never a part. */
import { randomBytes } from "node:crypto";
import {
	closeSync,
	fchmodSync,
	fsyncSync,
	lstatSync,
	openSync,
	readlinkSync,
	realpathSync,
	renameSync,
	rmSync,
	statSync,
	writeSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

/** The file a write to `path` must replace: a symlink's target, else `path` itself. */
function replacedFile(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		// A dangling link is written through to the file it names.
		try {
			if (lstatSync(path).isSymbolicLink()) return resolve(dirname(path), readlinkSync(path));
		} catch {
			// `path` does not exist yet.
		}
		return path;
	}
}

/**
 * Write `content` to an exclusively created temporary file beside the replaced file, keep the
 * replaced file's mode, and rename it over the file. A symlink stays a link: the write goes to
 * its target. On failure the old file is untouched and the temporary file is removed; when that
 * removal fails too, the error names the file left behind.
 */
export function writeFileAtomically(path: string, content: string): void {
	const file = replacedFile(path);
	let mode: number | undefined;
	try {
		mode = statSync(file).mode & 0o7777;
	} catch {
		mode = undefined;
	}
	const temporary = join(dirname(file), `.${basename(file)}.${randomBytes(6).toString("hex")}.tmp`);
	let descriptor: number | undefined;
	try {
		descriptor = openSync(temporary, "wx", mode ?? 0o666);
		writeSync(descriptor, content, null, "utf8");
		if (mode !== undefined) fchmodSync(descriptor, mode);
		fsyncSync(descriptor);
		closeSync(descriptor);
		descriptor = undefined;
		renameSync(temporary, file);
	} catch (error) {
		if (descriptor !== undefined) {
			try {
				closeSync(descriptor);
			} catch {
				// The descriptor is gone either way.
			}
		}
		try {
			rmSync(temporary, { force: true });
		} catch (cleanup) {
			throw new Error(
				`${error instanceof Error ? error.message : String(error)}; the temporary file ${temporary} could not be removed: ${cleanup instanceof Error ? cleanup.message : String(cleanup)}`,
				{ cause: error },
			);
		}
		throw error;
	}
}
