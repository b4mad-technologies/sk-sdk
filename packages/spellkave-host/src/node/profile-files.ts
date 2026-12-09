import { closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { OperationError } from "@spellkave/tool-contracts/operation";

/** Host-owned credential handle; discard cannot remove a replacement file. */
export function persistPrivateCredential(path: string, token: string): () => void {
	let fd: number | undefined;
	let discard = () => {};
	try {
		mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
		fd = openSync(path, "wx", 0o600);
		const created = fstatSync(fd);
		discard = () => {
			try {
				const current = lstatSync(path);
				if (current.ino !== created.ino || current.dev !== created.dev) throw new Error();
				unlinkSync(path);
			} catch { throw new OperationError("filesystem", `Cannot remove credential file ${path}; inspect it before retrying.`); }
		};
		writeFileSync(fd, token, "utf8");
		fsyncSync(fd);
		return discard;
	} catch {
		if (fd !== undefined) { closeSync(fd); fd = undefined; discard(); }
		throw new OperationError("filesystem", "Cannot exclusively persist the player credential.");
	} finally { if (fd !== undefined) closeSync(fd); }
}
