import { expect, test, vi } from "vitest";
import { publicReaders } from "../public-readers";
const target = { url: "https://world.example", db: "demo" };
const role = { id: "sky", name: "Sky", graphs: [], actors: false, states: [], clock: true };
const rows = { actors: [], entities: [], actor_spatial_locations: [], place_graphs: [], place_nodes: [],
	place_edges: [], object_state: [], world_time: [{ id:"0", tick:"9007199254740993", last_tick_at_micros:"1" }] };

test("direct credential-free discovery and versioned replacement frame", async () => {
	const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({version:1,readers:[role]}))
		.mockResolvedValueOnce(Response.json({version:1,reader:"sky",rows}));
	const api = publicReaders(target,request);
	expect(await api.discover()).toEqual([role]);
	expect((await api.read("sky")).rows).toEqual(rows);
	expect(request.mock.calls.map(call=>call[0])).toEqual(["","?reader=sky"].map(q=>target.url+"/v1/database/demo/route/public-readers"+q));
	for (const [,init] of request.mock.calls) expect(init).toMatchObject({method:"GET",credentials:"omit",redirect:"error",cache:"no-store"});
});
test("rejects malformed, ambiguous or stale responses and never falls back to game admission", async () => {
	const request=vi.fn<typeof fetch>();
	const api=publicReaders(target,request);
	for(const body of [{version:1,readers:[role,role]}, {version:2,readers:[]}, {version:1,readers:[{}]}]) {
		request.mockResolvedValueOnce(Response.json(body));
		await expect(api.discover()).rejects.toThrow();
	}
	for(const body of [{version:1,reader:"other",rows}, {version:1,reader:"sky",rows:{...rows,actors:[{}]}}]) {
		request.mockResolvedValueOnce(Response.json(body));
		await expect(api.read("sky")).rejects.toThrow();
	}
	request.mockResolvedValueOnce(new Response(null,{status:404}));
	await expect(api.read("sky")).rejects.toThrow("404");
	await expect(api.read("sky&reader=all")).rejects.toThrow();
	expect(request).toHaveBeenCalledTimes(6);
	for (const url of ["https://user@world.example","http://world.example","https://world.example/path"])
		expect(()=>publicReaders({...target,url})).toThrow();
});

test("retains added families, empty families and unknown nested fields without inventing API names", async () => {
	const { projectPublicFrame } = await import("../public-projection");
	const sample = { version: 1, reader: "sky", rows: { ...rows, new_family: [
		{ name: "One", data: { readings: [0, false, "9007199254740993"] } },
		{ name: "Two", data: null },
	], empty_family: [] } };
	const api = publicReaders(target, async () => Response.json(sample));
	const result = projectPublicFrame(await api.read("sky"), "sample");
	expect(result.coverage.new_family).toEqual({ rows: 2 });
	expect(result.coverage.empty_family).toEqual({ rows: 0 });
	expect(result.world.entries.filter(e => e.kind === "new_family").map(e => e.row)).toEqual(sample.rows.new_family);
	expect(result.clock[0]?.tick).toBe("9007199254740993");
});


test("optional ground family has exact identities, quantities, place links and stable keys", async () => {
	const { projectPublicFrame, describePublicReader } = await import("../public-projection");
	const item = { entity_id: "9007199254740993", entity_def_id: "garden/pebble", name: "Pebble", place_node_id: "garden/path", quantity: "18446744073709551615" };
	const sample = { version: 1, reader: "sky", rows: { ...rows,
		place_nodes: [{node_id:"garden/path",place_graph_id:"garden",display_name:"Path"}], ground_items: [item] } };
	const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({version:1,readers:[{...role,ground_items:["garden/pebble"]}]}))
		.mockResolvedValueOnce(Response.json(sample));
	const api = publicReaders(target, request);
	expect((await api.discover())[0]?.ground_items).toEqual(["garden/pebble"]);
	const frame = await api.read("sky");
	expect(frame.rows.ground_items?.[0]?.quantity).toBe(item.quantity);
	const projection = projectPublicFrame(frame, "garden");
	expect(projection.coverage.ground_items).toEqual({rows:1});
	expect(projection.groundItems).toEqual([{key:"ground_items/9007199254740993",entityId:item.entity_id,
		entityDefId:item.entity_def_id,name:item.name,quantity:item.quantity,placeNodeId:item.place_node_id,placeKey:"place_nodes/garden/path"}]);
	expect(projection.world.placeFor(projection.world.groundItems[0]!)).toBe(item.place_node_id);
	expect(describePublicReader({...role,ground_items:["garden/pebble"]})).toContain("Ground items");
	for (const invalid of [{...item,quantity:42}, {...item,quantity:"1e3"}, {...item,entity_id:"-1"}, {...item,place_node_id:null}]) {
		await expect(publicReaders(target, async()=>Response.json({...sample,rows:{...sample.rows,ground_items:[invalid]}})).read("sky")).rejects.toThrow();
	}
	await expect(publicReaders(target, async()=>Response.json({version:1,readers:[{...role,ground_items:"true"}]})).discover()).rejects.toThrow();
});
