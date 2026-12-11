import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const faults = vi.hoisted(() => ({ writeSync: undefined as undefined | ((...args: unknown[]) => number), names: [] as string[] }));
vi.mock("node:fs", async (original) => {
	const actual = await original<typeof import("node:fs")>();
	return {
		...actual,
		writeSync: (...args: unknown[]) =>
			faults.writeSync ? faults.writeSync(...args) : (actual.writeSync as (...a: unknown[]) => number)(...args),
	};
});
vi.mock("node:crypto", async (original) => {
	const actual = await original<typeof import("node:crypto")>();
	return {
		...actual,
		randomBytes: (size: number) => {
			const name = faults.names.shift();
			return name === undefined ? actual.randomBytes(size) : { toString: () => name };
		},
	};
});

const { writeFileAtomically } = await import("../atomic-write.ts");
const realFs = await vi.importActual<typeof import("node:fs")>("node:fs");

/** One real write of at most `limit` bytes from `offset`. */
function realWrite(descriptor: number, buffer: Buffer, offset: number, limit: number): number {
	return realFs.writeSync(descriptor, buffer.subarray(offset, offset + limit));
}

let dir = "";
afterEach(() => {
	faults.writeSync = undefined;
	faults.names = [];
	if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

describe("writeFileAtomically under faults", () => {
	it("writes every byte across short writes", () => {
		dir = fs.mkdtempSync(join(tmpdir(), "sk-atomic-short-"));
		const file = join(dir, "manifest.toml");
		fs.writeFileSync(file, "old");
		faults.writeSync = (descriptor, buffer, offset) => realWrite(descriptor as number, buffer as Buffer, offset as number, 1);
		writeFileAtomically(file, "new content");
		expect(fs.readFileSync(file, "utf8")).toBe("new content");
		expect(fs.readdirSync(dir)).toEqual(["manifest.toml"]);
	});

	it("leaves the old content and no temporary file when a write fails part way", () => {
		dir = fs.mkdtempSync(join(tmpdir(), "sk-atomic-short-"));
		const file = join(dir, "manifest.toml");
		fs.writeFileSync(file, "old");
		let calls = 0;
		faults.writeSync = (descriptor, buffer, offset) => {
			calls += 1;
			if (calls > 1) throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
			return realWrite(descriptor as number, buffer as Buffer, offset as number, 2);
		};
		expect(() => writeFileAtomically(file, "new content")).toThrow(/disk full/);
		expect(fs.readFileSync(file, "utf8")).toBe("old");
		expect(fs.readdirSync(dir)).toEqual(["manifest.toml"]);
	});

	it("leaves a temporary file it did not create and tries another name", () => {
		dir = fs.mkdtempSync(join(tmpdir(), "sk-atomic-eexist-"));
		const file = join(dir, "manifest.toml");
		fs.writeFileSync(file, "old");
		const foreign = join(dir, ".manifest.toml.taken.tmp");
		fs.writeFileSync(foreign, "someone else's");
		faults.names = ["taken"];
		writeFileAtomically(file, "new");
		expect(fs.readFileSync(file, "utf8")).toBe("new");
		expect(fs.readFileSync(foreign, "utf8")).toBe("someone else's");
		expect(fs.readdirSync(dir).sort()).toEqual([".manifest.toml.taken.tmp", "manifest.toml"]);
	});

	it("gives up after repeated name clashes without touching the foreign files", () => {
		dir = fs.mkdtempSync(join(tmpdir(), "sk-atomic-eexist-"));
		const file = join(dir, "manifest.toml");
		fs.writeFileSync(file, "old");
		const foreign = join(dir, ".manifest.toml.taken.tmp");
		fs.writeFileSync(foreign, "someone else's");
		faults.names = ["taken", "taken", "taken", "taken", "taken"];
		expect(() => writeFileAtomically(file, "new")).toThrow(/EEXIST/);
		expect(fs.readFileSync(file, "utf8")).toBe("old");
		expect(fs.readFileSync(foreign, "utf8")).toBe("someone else's");
	});
});

