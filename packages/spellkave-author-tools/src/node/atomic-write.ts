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

/** Tries at fresh temporary names when one already exists. */
const CREATE_ATTEMPTS = 5;

function writeAll(descriptor: number, bytes: Buffer): void {
	for (let offset = 0; offset < bytes.length; ) {
		const written = writeSync(descriptor, bytes, offset, bytes.length - offset);
		if (written <= 0) throw new Error("write made no progress");
		offset += written;
	}
}

/**
 * Write `content` to an exclusively created temporary file beside the replaced file, keep the
 * replaced file's mode, and rename it over the file once every byte is written and synced. A
 * symlink stays a link: the write goes to its target. A temporary name that already exists is
 * left alone and another is tried. On failure the old file is untouched and only the temporary
 * file this call created is removed; when that removal fails too, the error names the file.
 */
export function writeFileAtomically(path: string, content: string): void {
	const file = replacedFile(path);
	let mode: number | undefined;
	try {
		mode = statSync(file).mode & 0o7777;
	} catch {
		mode = undefined;
	}
	let temporary = "";
	let descriptor: number | undefined;
	for (let attempt = 1; descriptor === undefined; attempt += 1) {
		temporary = join(dirname(file), `.${basename(file)}.${randomBytes(6).toString("hex")}.tmp`);
		try {
			descriptor = openSync(temporary, "wx", mode ?? 0o666);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST" || attempt >= CREATE_ATTEMPTS) throw error;
		}
	}
	try {
		writeAll(descriptor, Buffer.from(content, "utf8"));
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
