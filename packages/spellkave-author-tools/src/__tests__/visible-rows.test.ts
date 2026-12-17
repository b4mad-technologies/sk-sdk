import { expect, test } from "vitest";
import { describeVisibleRows } from "../visible-rows";

const entry = (kind: string, key: string, row: Record<string, unknown>) => ({ kind, key, row });

test("observes a moving body by exact runtime IDs, independently of actor IDs", () => {
	const body = 9007199254740993n;
	const cells = [
		entry("actors", "a", { actor_id: 1n, current_body: body, name: "Diatom" }),
		entry("entities", "b", { entity_id: body }),
		entry("actor_spatial_locations", "l", { entity_id: body, place_node_id: "pool" }),
		entry("place_nodes", "p", { node_id: "pool", display_name: "Pool" }),
		entry("object_state", "s", { target_kind: "entity", target_id: String(body), state_id: "energy" }),
	];
	const result = describeVisibleRows(cells);
	expect(result.subjects.map(s => s.label)).toEqual(["Diatom", String(body), String(body), "Pool", "energy"]);
	expect(result.relations).toEqual([
		{ from: "a", to: "b", label: "body" },
		{ from: "a", to: "p", label: "place" },
		{ from: "l", to: "b", label: "entity" },
		{ from: "l", to: "p", label: "place" },
		{ from: "s", to: "b", label: "target" },
	]);
	expect(describeVisibleRows(cells.slice(0, 1)).relations).toEqual([]);
});

test("keeps transit stops and directional edge endpoints distinct", () => {
	const result = describeVisibleRows([
		entry("place_graphs", "g", { place_graph_id: "rail" }),
		entry("place_nodes", "s", { node_id: "01", place_graph_id: "rail" }),
		entry("place_nodes", "t", { node_id: "1" }),
		entry("place_edges", "e", { from_node_id: "01", to_node_id: "1", edge_key: "Express" }),
	]);
	expect(result.subjects.every(s => s.collection === "places")).toBe(true);
	expect(result.relations).toEqual([
		{ from: "s", to: "g", label: "graph" },
		{ from: "e", to: "s", label: "from" },
		{ from: "e", to: "t", label: "to" },
	]);
});

test("incomplete observations preserve unknown rows and suppress ambiguous links", () => {
	const entries = [
		entry("actors", "a", { current_body: 0n }),
		entry("entities", "zero", { entity_id: 0n }),
		entry("place_nodes", "s", { node_id: "x" }),
		entry("place_nodes", "t", { node_id: "x" }),
		entry("place_edges", "e", { from_node_id: "x", to_node_id: "absent" }),
		entry("world_time", "clock", { id: 0, tick: 20n }),
		entry("__proto__", "other", { current_body: 1n }),
	];
	const { subjects, relations } = describeVisibleRows(entries);
	expect(relations).toEqual([]);
	expect(subjects.map(s => s.entry)).toEqual(entries);
	expect(subjects.at(-1)?.collection).toBe("records");
	expect(subjects.at(-1)?.entry).toBe(entries.at(-1));
});

test("ground items are instances linked only to a received unambiguous place", () => {
	const item = entry("ground_items", "item", {entity_id:"9007199254740993",name:"Copper coil",entity_def_id:"workshop/coil",place_node_id:"dock",quantity:"18446744073709551615"});
	const place = entry("place_nodes", "place", {node_id:"dock"});
	const result = describeVisibleRows([item,place]);
	expect(result.subjects[0]).toMatchObject({collection:"instances",label:"Copper coil",entry:item});
	expect(result.relations).toEqual([{from:"item",to:"place",label:"place"}]);
	expect(describeVisibleRows([item]).relations).toEqual([]);
	expect(describeVisibleRows([item,place,{...place,key:"other"}]).relations).toEqual([]);
});
