// Geographic bearing components, ported from places/model/geographic_index.rs.
import { cellToLatLng, getResolution, isValidCell } from "h3-js";
import type { GeographicDisplacement, MapPosition } from "@spellkave/world-model";

const METRES_PER_DEGREE = 111_320;
const RADIANS_PER_DEGREE = Math.PI / 180;

function geographicPoint(position: MapPosition): [number, number] | null {
	// Cells cross the public API as decimal strings, never JS numbers (> 2^53).
	if (!/^[0-9]+$/.test(position.origin_cell)) return null;
	const cell = BigInt(position.origin_cell).toString(16);
	if (cell.length > 16 || !isValidCell(cell) || getResolution(cell) !== 10) return null;
	const [latitude, longitude] = cellToLatLng(cell);
	const lat = latitude + position.offset.north_m / METRES_PER_DEGREE;
	const lng = longitude +
		position.offset.east_m / (METRES_PER_DEGREE * Math.cos(latitude * RADIANS_PER_DEGREE));
	if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
	return [lat * RADIANS_PER_DEGREE, lng * RADIANS_PER_DEGREE];
}

/**
 * Great-circle initial-bearing components between geographic map positions,
 * using resolution-10 H3 datum centres plus tangent-plane metre offsets.
 * Components describe a direction, not a distance in metres. Returns `null`
 * for absent ("0" or ""), invalid or non-resolution-10 datums, non-finite
 * points, and coincident points (component magnitude at most 1e-14).
 * Import from `@spellkave/world-client/place-frame-geo` to opt into H3; the
 * `@spellkave/world-model` callback API itself has no H3 dependency.
 */
export const geographicDisplacement: GeographicDisplacement = (from, to) => {
	const source = geographicPoint(from);
	const target = geographicPoint(to);
	if (source === null || target === null) return null;
	const [a, sourceLongitude] = source;
	const [b, targetLongitude] = target;
	const longitude = targetLongitude - sourceLongitude;
	const east = Math.sin(longitude) * Math.cos(b);
	const north = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(longitude);
	return Math.hypot(east, north) > 1e-14 ? { east, north } : null;
};
