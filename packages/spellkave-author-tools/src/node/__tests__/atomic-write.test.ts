import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { writeFileAtomically } from "../atomic-write.ts";

let dir = "";
afterEach(() => {
	if (dir) {
		chmodSync(dir, 0o700);
		rmSync(dir, { recursive: true, force: true });
	}
});

describe("writeFileAtomically", () => {
	it("keeps the mode of the replaced file and leaves no temporary file", () => {
		dir = mkdtempSync(join(tmpdir(), "sk-atomic-"));
		const file = join(dir, "manifest.toml");
		writeFileSync(file, "old");
		chmodSync(file, 0o600);
		writeFileAtomically(file, "new");
		expect(readFileSync(file, "utf8")).toBe("new");
		expect(statSync(file).mode & 0o777).toBe(0o600);
		expect(readdirSync(dir)).toEqual(["manifest.toml"]);
	});

	it("writes through a symlink and keeps the link", () => {
		dir = mkdtempSync(join(tmpdir(), "sk-atomic-"));
		mkdirSync(join(dir, "real"));
		const real = join(dir, "real", "manifest.toml");
		writeFileSync(real, "old");
		const link = join(dir, "manifest.toml");
		symlinkSync(real, link);
		writeFileAtomically(link, "new");
		expect(lstatSync(link).isSymbolicLink()).toBe(true);
		expect(readlinkSync(link)).toBe(real);
		expect(readFileSync(real, "utf8")).toBe("new");
	});

	it("leaves the old content when the write fails", () => {
		dir = mkdtempSync(join(tmpdir(), "sk-atomic-"));
		const file = join(dir, "manifest.toml");
		writeFileSync(file, "old");
		chmodSync(dir, 0o500);
		expect(() => writeFileAtomically(file, "new")).toThrow();
		chmodSync(dir, 0o700);
		expect(readFileSync(file, "utf8")).toBe("old");
		expect(readdirSync(dir)).toEqual(["manifest.toml"]);
	});
});
