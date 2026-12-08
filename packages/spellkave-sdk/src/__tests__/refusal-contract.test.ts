import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";

import { SHARED_FAILURE_KINDS } from "@spellkave/world-events";

it("pins the shared failure kinds missing from the server refusal catalogue", () => {
	const cataloguePath = createRequire(import.meta.url).resolve("@spellkave/bindings/refusal-codes.json");
	const catalogue = JSON.parse(readFileSync(cataloguePath, "utf8")) as {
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
