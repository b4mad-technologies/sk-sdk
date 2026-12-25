import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, expect, it } from "vitest";

import { loadSkConfig } from "../config.ts";
import { resolveLiveDeltaJournalDir } from "../live-delta-journal.ts";
import { cliEnvironment } from "../program-config.ts";

const roots: string[] = [];
afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it("uses configured environment keys without changing empty-value fallbacks", () => {
	const root = mkdtempSync(join(tmpdir(), "sk-env-"));
	roots.push(root);
	const env = { [cliEnvironment.home.name]: root };
	const defaults = loadSkConfig(env, root);
	const empty = loadSkConfig({
		...env,
		[cliEnvironment.authorWorkspace.name]: "",
		[cliEnvironment.authorTarget.name]: "",
		[cliEnvironment.authorBundle.name]: "",
	}, root);
	expect(empty).toEqual(defaults);
	const configured = loadSkConfig({
		...env,
		[cliEnvironment.authorWorkspace.name]: "workspace",
		[cliEnvironment.authorTarget.name]: "target",
		[cliEnvironment.authorBundle.name]: "bundle",
	}, root);
	for (const [key, value] of Object.entries({
		workspace: "workspace",
		target: "target",
		defaultBundle: "bundle",
	})) {
		expect(configured[key as keyof typeof configured]).toMatchObject({
			value,
			source: "environment",
		});
	}
});

it("preserves journal opt-out and empty-directory behavior through inventory keys", () => {
	const binding = { url: "http://127.0.0.1:3000", db: "w" };
	expect(resolveLiveDeltaJournalDir(binding, { [cliEnvironment.journal.name]: "0" }, "/work"))
		.toBeUndefined();
	expect(resolveLiveDeltaJournalDir(binding, {
		SPELLKAVE_HOME: "/home-root",
		[cliEnvironment.journal.name]: "false",
		[cliEnvironment.journalDir.name]: "",
	}, "/work")).toBe("/home-root/state/live-deltas/127.0.0.1-3000_w");
	expect(resolveLiveDeltaJournalDir(binding, { [cliEnvironment.journalDir.name]: "custom" }, "/work"))
		.toBe("/work/custom");
});
