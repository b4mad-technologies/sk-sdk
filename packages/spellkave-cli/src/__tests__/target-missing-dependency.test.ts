// embedded-manifest: {"category": "schema_object_oracle", "rationale": "A local target root naming a dependency that does not exist pins the CLI's exit class for it."}
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderSchemaManifest } from "@spellkave/world-manifest";
import { afterEach, describe, expect, it } from "vitest";
import { EXIT_USAGE, runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

let dir = "";
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("a local target whose dependency is missing", () => {
	// keep(K2): a missing dependency is an infrastructure error (usage exit), not a world rejection.
	it("fails a write tool on the infrastructure path with the usage exit", async () => {
		dir = mkdtempSync(join(tmpdir(), "sk-missing-dep-"));
		const target = join(dir, "fixtures", "sk_test");
		mkdirSync(target, { recursive: true });
		writeFileSync(
			join(target, "manifest.toml"),
			renderSchemaManifest({
				schema_version: "1.0.0",
				bundles: [{ bundle_id: "sk_test", display_name: "T", author: "t", version: "1", depends_on: ["gone"] }],
			}),
		);
		const io = collect();
		const code = await runCli(
			["--format", "json",
				"--workspace", join(dir, "scratch"),
				"--target", target,
				"--fixtures-root", join(dir, "fixtures"),
				"--default-bundle", "sk_test",
				"define_capability", "--id", "whistle", "--actor-kind", "actor", "--description", "Whistle.",
			],
			io.io,
		);
		// Pinned to what origin/main answers for this setup.
		expect(code).toBe(EXIT_USAGE);
		expect(JSON.parse(io.out.join("\n"))).toMatchObject({
			kind: "error",
			scope: "infra",
			message: expect.stringContaining("dependency 'gone' manifest not found"),
		});
	});
});
