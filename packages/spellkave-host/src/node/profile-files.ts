import { persistPrivateFile } from "@spellkave/world-client/node";
import { OperationError } from "@spellkave/tool-contracts/operation";

/** Host-owned credential handle; discard cannot remove a replacement file. */
export function persistPrivateCredential(path: string, token: string): () => void {
	try {
		const discard = persistPrivateFile(path, token);
		return () => {
			try { discard(); }
			catch { throw new OperationError("filesystem", `Cannot remove credential file ${path}; inspect it before retrying.`); }
		};
	} catch { throw new OperationError("filesystem", "Cannot exclusively persist the player credential."); }
}
