/** Node-only managed private files shared by persona provisioning and OIDC rotation. */
import { closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname } from "node:path";

/** Exclusive persistence; returned cleanup refuses to remove a replacement inode. */
export function persistPrivateFile(path: string, text: string): () => void {
	mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const fd = openSync(path, "wx", 0o600), created = fstatSync(fd);
	const discard = () => {
		const current = lstatSync(path);
		if (current.ino !== created.ino || current.dev !== created.dev) throw new Error("Private file was replaced.");
		unlinkSync(path);
	};
	try {
		try { writeFileSync(fd, text, "utf8"); fsyncSync(fd); }
		finally { closeSync(fd); }
	} catch (error) { discard(); throw error; }
	return discard;
}
/** Caller serializes writers; the temp is exclusive, private and flushed before rename. */
export function writePrivateFileAtomically(path: string, text: string): void {
	const tmp = `${path}.${randomBytes(12).toString("hex")}.tmp`;
	const discard = persistPrivateFile(tmp, text);
	try { renameSync(tmp, path); } catch (error) { discard(); throw error; }
}
