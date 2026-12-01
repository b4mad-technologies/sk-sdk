import { tables } from "@spellkave/bindings";
import { expect, test } from "vitest";
import {
	CONNECTION_BASELINE,
	OPTIONAL_SATELLITE_TABLES,
	READER_SCOPED_TABLES,
} from "../connection";
import { MANIFEST_APPLY_WAIT_TABLES } from "../manifest-apply";
import { REPLAY_TABLE_ALIASES, SNAPSHOT_TABLE_NAMES } from "../snapshot-table-names";

test("live snapshot and refresh names resolve against the installed bindings", () => {
	const missing = [
		...SNAPSHOT_TABLE_NAMES,
		...Object.values(REPLAY_TABLE_ALIASES),
		...CONNECTION_BASELINE,
		...MANIFEST_APPLY_WAIT_TABLES,
		...OPTIONAL_SATELLITE_TABLES,
		...READER_SCOPED_TABLES,
	].filter((name) => !(name in tables));
	expect([...new Set(missing)]).toEqual([]);
});
