/**
 * Write caller-supplied map artwork as JPEG in-process using resvg and jpeg-js.
 * The churn guard hashes the raster width, SVG with host-specific backdrop hrefs
 * normalised away, and authored map-layer rows. It deliberately excludes encoded
 * bytes, encoder settings/version, fonts and other host-dependent render details.
 * Existing artwork is not regenerated merely because the encoder changes.
 *
 * SPELLKAVE_MAP_JPEG_TEXT_ONLY=1 skips both rendering and sidecar updates, so a
 * story re-record can leave committed artwork and provenance untouched.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";

import jpeg from "jpeg-js";

import { rasterizeSvgToPixels } from "./rasterize.ts";

// Opaque 900x570 map: 59,793 B, RGB PSNR 41.51 dB vs 41.46 before;
// synchronous encoding took 11 ms on Apple M4 / Node 24.22.1.
const JPEG_QUALITY = 87;
const JPEG_MATTE_RGB = [255, 255, 255] as const;

const PROVENANCE_FILE = "provenance.json";

/**
 * Skip producing artwork and updating its provenance — the same
 * portability escape hatch `renders.ts` exposes as
 * `SRD_CC_AUTHOR_CHECK_TEXT_ONLY`, under its own name because this writer
 * serves `spellkave_map`'s tool path rather than the author check. Read per
 * call, never cached, so a test can flip it around a single write.
 */
function textOnlyMode(): boolean {
	return process.env.SPELLKAVE_MAP_JPEG_TEXT_ONLY === "1";
}

const HOST_DEPENDENT_BACKDROP_HREF = /href="(?:data:[^"]*|file:[^"]*)"/g;

function stableRowFingerprint(rows: readonly Record<string, unknown>[]): string {
	return JSON.stringify(
		rows
			.map((row) =>
				Object.keys(row)
					.sort()
					.map((key) => [key, row[key]] as const),
			)
			.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
	);
}

/**
 * Serializes layer rows with sorted top-level keys and sorted row order for use as rendering
 * provenance input.
 */
export function mapLayerFingerprint(layerRows: readonly Record<string, unknown>[]): string {
	return stableRowFingerprint(layerRows);
}

/**
 * Hashes width, layer fingerprint and SVG after replacing host-dependent backdrop hrefs with a
 * placeholder.
 */
export function provenanceHash(svg: string, width: number, layerFingerprint = ""): string {
	const assetIndependentSvg = svg.replace(HOST_DEPENDENT_BACKDROP_HREF, 'href="[backdrop]"');
	return createHash("sha256")
		.update(`${width}\n${layerFingerprint}\n${assetIndependentSvg}`)
		.digest("hex");
}

/** `null` = no sidecar on disk yet (first write into this directory). */
function loadProvenance(dir: string): Record<string, string> | null {
	try {
		const parsed = JSON.parse(readFileSync(join(dir, PROVENANCE_FILE), "utf8"));
		return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
	} catch {
		return null;
	}
}

function writeProvenance(dir: string, provenance: Record<string, string>): void {
	const sorted: Record<string, string> = {};
	for (const [key, hash] of Object.entries(provenance).sort(([a], [b]) =>
		a < b ? -1 : a > b ? 1 : 0,
	)) {
		sorted[key] = hash;
	}
	writeFileSync(join(dir, PROVENANCE_FILE), `${JSON.stringify(sorted, null, "\t")}\n`, "utf8");
}

/**
 * True when the existing binary at `path` can be trusted as-is: its recorded
 * provenance hash still matches (source unchanged), or the sidecar is
 * missing entirely — the ONE-TIME bootstrap (first write after this feature
 * landed, or a caller-managed directory that predates the sidecar) trusts
 * whatever is already on disk rather than forcing a rewrite of every file.
 */
function canSkipRewrite(
	path: string,
	filename: string,
	hash: string,
	oldProvenance: Record<string, string> | null,
): boolean {
	if (!existsSync(path)) return false;
	if (oldProvenance === null) return true;
	return oldProvenance[filename] === hash;
}

/**
 * JPEG destination path and whether this call wrote new image bytes.
 */
export interface WriteJpegResult {
	/** Absolute path the JPEG was (or already was) written to. */
	path: string;
	/** True when this call actually rasterized + encoded + wrote new bytes. */
	written: boolean;
}

/**
 * Write `<dir>/<baseName>.jpg`, rasterized from `svg` at `width` via resvg
 * then encoded in-process at quality 87 over a white matte — only when the
 * deterministic source changed since the last write into `dir` (see module header). `dir`
 * and `baseName` are ALWAYS caller-supplied (no ambient/hardcoded location)
 * — see `spellkave_map`'s own `output_dir`/`output_name` params
 * (`resolveMapJpegOutput` below fills in a temp dir / derived name when a
 * caller omits either).
 */
export async function writeJpegWithChurnGuard(
	dir: string,
	baseName: string,
	svg: string,
	width: number,
	layerFingerprint = "",
): Promise<WriteJpegResult> {
	mkdirSync(dir, { recursive: true });
	const filename = `${baseName}.jpg`;
	const path = join(dir, filename);
	const hash = provenanceHash(svg, width, layerFingerprint);
	const oldProvenance = loadProvenance(dir);
	let written = false;
	if (!canSkipRewrite(path, filename, hash, oldProvenance)) {
		if (textOnlyMode()) {
			// Neither artwork nor its source provenance may drift in text-only mode.
			// eslint-disable-next-line no-console
			console.error(
				`[map-jpeg] ${filename}: SPELLKAVE_MAP_JPEG_TEXT_ONLY=1 — skipping ` +
					"rasterize+JPEG encoding and leaving provenance.json untouched. If the SOURCE " +
					"genuinely changed, a local re-record refreshes both the JPEG and its hash.",
			);
			return { path, written: false };
		}
		const { pixels, width: pixelWidth, height } = await rasterizeSvgToPixels(svg, { width });
		// Resvg returns premultiplied RGBA. Recover straight RGB before blending
		// onto the matte; jpeg-js ignores alpha. The ordinary map renderer already
		// paints an opaque canvas, so only arbitrary transparent SVGs need this.
		for (let offset = 0; offset < pixels.length; offset += 4) {
			const alpha = pixels[offset + 3]! / 255;
			if (alpha === 1) continue;
			for (let channel = 0; channel < 3; channel++) {
				const straight = alpha === 0 ? 0 : Math.min(255, pixels[offset + channel]! / alpha);
				pixels[offset + channel] = Math.round(
					straight * alpha + JPEG_MATTE_RGB[channel]! * (1 - alpha),
				);
			}
			pixels[offset + 3] = 255;
		}
		const encoded = jpeg.encode({ data: pixels, width: pixelWidth, height }, JPEG_QUALITY);
		writeFileSync(path, encoded.data);
		written = true;
	}
	// Always persist (even on skip): a fresh bootstrap sidecar still needs this
	// entry recorded so the NEXT call in a different directory state compares
	// correctly, and re-sorting/re-writing an unchanged sidecar is idempotent.
	writeProvenance(dir, { ...(oldProvenance ?? {}), [filename]: hash });
	return { path, written };
}

/** `graph` (a place_graph_id) -> a filesystem-safe stem, e.g. "kavemouth/inn"
 * -> "kavemouth-inn". Falls back to "map" for a world-compose call (no graph
 * filter) or a graph id with no alphanumerics at all. */
function defaultMapName(graph: string | undefined): string {
	const trimmed = graph?.trim();
	if (!trimmed) return "map";
	const slug = trimmed
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return slug.length > 0 ? slug : "map";
}

/**
 * Filesystem destination and base filename for a map JPEG, plus the directory string to echo
 * in the tool result.
 */
export interface MapJpegOutputTarget {
	/** Absolute directory to actually write into. */
	dir: string;
	/** Base filename (no extension). */
	name: string;
	/** What the tool's response should echo as the `output_dir` half of
	 * `jpg_path` — the caller's OWN string verbatim when supplied (never
	 * resolved, so a relative input stays relative — see this module's own
	 * header on why that matters for a recorded artifact), or the same
	 * absolute temp dir actually used when defaulted (there is no
	 * caller-original to echo in that case). */
	echoDir: string;
}

/**
 * Resolve `output_dir`/`output_name` for `output_type: "jpg"` — BOTH stay
 * optional (bead sk-due): an omitted `output_dir` gets a fresh temp
 * directory (`mkdtempSync`), an omitted `output_name` gets one derived from
 * `graph` (or "map" for a world-compose call with no graph filter). Explicit
 * values are untouched — same relative-stays-relative contract
 * `writeJpegWithChurnGuard`'s own callers already prove (the srd-cc adventure
 * story recording needs stable repo-relative paths).
 */
export function resolveMapJpegOutput(
	outputDir: string | undefined,
	outputName: string | undefined,
	graph: string | undefined,
): MapJpegOutputTarget {
	const trimmedDir = outputDir?.trim();
	const trimmedName = outputName?.trim();
	const name = trimmedName && trimmedName.length > 0 ? trimmedName : defaultMapName(graph);
	if (trimmedDir !== undefined && trimmedDir.length > 0) {
		const dir = isAbsolute(trimmedDir) ? trimmedDir : join(process.cwd(), trimmedDir);
		return { dir, name, echoDir: trimmedDir };
	}
	const dir = mkdtempSync(join(tmpdir(), "spellkave-map-"));
	return { dir, name, echoDir: dir };
}
