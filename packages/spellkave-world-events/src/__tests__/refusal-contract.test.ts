import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import { SHARED_FAILURE_KINDS } from "../act-result.ts";

it("pins the shared failure kinds missing from the server refusal catalogue", () => {
	const catalogue = JSON.parse(readFileSync(new URL("./fixtures/refusal-codes.json", import.meta.url), "utf8")) as {
		world: string[];
		control: string[];
		failure_kinds?: string[];
	};
	const published = new Set([...catalogue.world, ...catalogue.control, ...catalogue.failure_kinds ?? []]);
	expect(SHARED_FAILURE_KINDS.filter((kind) => !published.has(kind))).toEqual([
		"actor_authorization_failed",
		"capability_not_held",
		"claim_contended",
		"out_of_range",
		"precondition_failed",
		"predicate_rejected",
		"stale_target",
	]);
});
