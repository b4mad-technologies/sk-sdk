import { expect, it } from "vitest";
import { KNOWN_TABLES } from "../reader-manifest";

it("excludes retired event views from the reader catalog", () => {
	for (const table of ["visible_event_move", "visible_event_take", "visible_event_drop"]) {
		expect(KNOWN_TABLES as readonly string[]).not.toContain(table);
	}
});
