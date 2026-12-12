/** Node-only managed private files shared by persona provisioning and OIDC rotation. */
import { closeSync, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { hostname } from "node:os";
import { basename, dirname, join } from "node:path";

/** Whether a recorded local writer is definitely dead; permission errors mean alive. */
export function privateWriterDead(pid: number): boolean {
	try { process.kill(pid, 0); return false; }
	catch (error) { return (error as NodeJS.ErrnoException).code === "ESRCH"; }
}
/** Exclusive persistence; returned cleanup refuses to remove a replacement inode. */
export function persistPrivateFile(path: string, text: string, mode = 0o600): () => void {
	mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const fd = openSync(path, "wx", mode), created = fstatSync(fd);
	const discard = () => {
		const current = lstatSync(path);
		if (current.ino !== created.ino || current.dev !== created.dev) throw new Error("Private file was replaced.");
		unlinkSync(path);
	};
	try {
		try { fchmodSync(fd, mode); writeFileSync(fd, text, "utf8"); fsyncSync(fd); }
		finally { closeSync(fd); }
	} catch (error) { discard(); throw error; }
	return discard;
}
/** Flush rename durability where supported; unsupported directory handles are ignored. */
export function syncPrivateDirectory(path: string): void {
	let fd: number | undefined;
	try { fd = openSync(dirname(path), "r"); fsyncSync(fd); }
	catch (error) { if (!["EINVAL", "ENOTSUP", "EISDIR", "EPERM", "EACCES", "EBADF"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error; }
	finally { if (fd !== undefined) closeSync(fd); }
}
/** Caller serializes writers; dead local writers' exclusive temporary files are removed. */
export function writePrivateFileAtomically(path: string, text: string, mode = 0o600): void {
	const directory = dirname(path), host = Buffer.from(hostname()).toString("hex"), prefix = `${basename(path)}.${host}.`;
	mkdirSync(directory, { recursive: true, mode: 0o700 });
	for (const name of readdirSync(directory)) {
		if (!name.startsWith(`${basename(path)}.`) || !name.endsWith(".tmp")) continue;
		const tmpPath = join(directory, name);
		const pid = name.startsWith(prefix) ? Number(name.slice(prefix.length).split(".")[0]) : undefined;
		try {
			const dead = pid !== undefined && Number.isSafeInteger(pid) && pid > 0
				? privateWriterDead(pid) : Date.now() - lstatSync(tmpPath).mtimeMs > 30 * 60_000;
			if (dead) unlinkSync(tmpPath);
		} catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
	}
	const tmp = `${path}.${host}.${process.pid}.${randomBytes(12).toString("hex")}.tmp`;
	const discard = persistPrivateFile(tmp, text, mode);
	try { renameSync(tmp, path); } catch (error) { discard(); throw error; }
	syncPrivateDirectory(path);
}
