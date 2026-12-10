import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createNodeOperationHost } from "@spellkave/cli-plugin";
import { SchemaInventoryError } from "@spellkave/world-client";
import { openWorldBinding } from "@spellkave/host";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

vi.mock("../../../spellkave-host/src/world-binding.ts", async original => ({ ...await original<object>(), openWorldBinding: vi.fn() }));
const roots: string[] = [];
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
it("default create-player provisioning retains typed inventory detail, strips endpoint and redacts bearer", async () => {
	const root = mkdtempSync(join(tmpdir(), "sk-default-provision-")); roots.push(root); vi.stubEnv("SPELLKAVE_HOME", root);
	const credential = join(root, "operator.token"), bearer = "synthetic-operator-token"; writeFileSync(credential, bearer);
	vi.mocked(openWorldBinding).mockRejectedValue(new SchemaInventoryError(`Schema inventory unknown section 'ViewPrimaryKeys' (${bearer}): https://operator:${bearer}@world.invalid/schema?version=10`));
	const capture = collect();
	expect(await runCli(["--format", "jsonl", "config", "create-player", "ada", "--url", "http://world.invalid", "--db", "offline", "--body", "fixture/hero", "--operator-credential-file", credential],
		capture.io, undefined, undefined, { host: createNodeOperationHost({ SPELLKAVE_HOME: root }, root) })).toBe(1);
	expect(openWorldBinding).toHaveBeenCalledOnce();
	expect(capture.out.map(line => JSON.parse(line))).toEqual([{ kind: "error", scope: "infra", command: "create-player", reason: "connection",
		message: "Cannot open the operator setup connection. Schema inventory unknown section 'ViewPrimaryKeys' ([redacted])" }]);
	expect(capture.out.join("\n")).not.toContain(bearer); expect(capture.out.join("\n")).not.toContain("world.invalid");
});
