import type { OperationOutcome } from "@spellkave/tool-contracts/operation";
import type { FileOperationOutcome } from "./file-operations.ts";

/** File-operation constructors preserve results through the base CLI adapter. */
export function fileOperationResult<V, Code extends string>(outcome: OperationOutcome<V, Code>): V {
	const file = outcome as FileOperationOutcome<V, Code>;
	if (file.kind === "ok") return file.value;
	if (!Object.hasOwn(file, "result")) throw new TypeError("File rejection must retain its complete result.");
	return file.result;
}
