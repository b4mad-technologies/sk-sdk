import type { WorldOsmInput } from "@spellkave/world-map";

export interface MapAssetReference { module: string; path: string }
export interface AdmittedMapAsset extends MapAssetReference { map_layer_id: string }

/** One canonical spelling shared by admission and later HTTP file resolution. No URL decoding. */
export function normalizeMapAsset(module: string, path: string): MapAssetReference | undefined {
	if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(module) || module === "." || module === "..") return;
	if (!path || /^[\\/]/.test(path) || /[\x00-\x1f\x7f:%?#]/.test(path)) return;
	const segments = path.replace(/\\/g, "/").split("/");
	if (segments.some((part) => part === "." || part === "..")) return;
	const normalized = segments.filter(Boolean).join("/");
	if (!normalized) return;
	return { module, path: normalized };
}

/** Admission follows visible map_layer, even if its graph has no placement yet.
 * Archives are publisher-only, including aliases through a layer asset pointer. */
export function admitMapAssets(input: WorldOsmInput, publisher: boolean) {
	const assets: AdmittedMapAsset[] = [];
	const layers = (input.map_layers ?? []).flatMap((layer) => {
		const ref = normalizeMapAsset(String(layer.asset_module ?? ""), String(layer.asset_path ?? ""));
		if (!ref || (!publisher && /\.pmtiles$/i.test(ref.path))) return [];
		assets.push({ ...ref, map_layer_id: String(layer.map_layer_id ?? "") });
		return [{ ...layer, asset_module: ref.module, asset_path: ref.path }];
	});
	return { input: { ...input, map_layers: layers }, assets };
}
