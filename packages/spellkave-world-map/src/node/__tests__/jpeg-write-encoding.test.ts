import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import jpeg from "jpeg-js";
import { afterEach, describe, expect, it } from "vitest";

import { writeJpegWithChurnGuard } from "../jpeg-write.ts";

const directories: string[] = [];
function freshDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "map-jpeg-encoding-"));
	directories.push(dir);
	return dir;
}

afterEach(() => {
	for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function colourSvg(background = ""): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="32">
		${background}
		<rect width="32" height="32" fill="#ff0000" opacity="0.5"/>
		<rect x="32" width="32" height="32" fill="#00ff00" opacity="0.25"/>
	</svg>`;
}

describe("in-process map JPEG encoding", () => {
	it.each([
		["transparent canvas", ""],
		["explicit white canvas", '<rect width="96" height="32" fill="white"/>'],
	])("blends semi-transparent pixels over white on %s", async (_label, background) => {
		const result = await writeJpegWithChurnGuard(freshDir(), "map", colourSvg(background), 96);
		expect(result.written).toBe(true);
		const image = jpeg.decode(readFileSync(result.path));
		expect([image.width, image.height]).toEqual([96, 32]);
		// Sample block centres to avoid JPEG ringing at colour boundaries.
		for (const [x, expected] of [
			[16, [255, 127, 127]],
			[48, [191, 255, 191]],
			[80, [255, 255, 255]],
		] as const) {
			const offset = (16 * image.width + x) * 4;
			for (let channel = 0; channel < 3; channel++) {
				expect(Math.abs(image.data[offset + channel]! - expected[channel]!)).toBeLessThanOrEqual(5);
			}
		}
	});

	it("encodes identical source deterministically on two fresh writes", async () => {
		const first = await writeJpegWithChurnGuard(freshDir(), "map", colourSvg(), 96);
		const second = await writeJpegWithChurnGuard(freshDir(), "map", colourSvg(), 96);
		expect(first.written && second.written).toBe(true);
		expect(readFileSync(first.path)).toEqual(readFileSync(second.path));
	});
});
