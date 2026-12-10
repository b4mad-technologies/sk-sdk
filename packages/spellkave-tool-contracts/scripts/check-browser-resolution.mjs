import { build } from "esbuild";

const result = await build({
	entryPoints: ["src/index.ts", "src/runtime/index.ts", "src/brain/index.ts", "src/operation.ts", "src/operation-testing.ts"],
	outdir: "browser-gate",
	bundle: true,
	format: "esm",
	metafile: true,
	platform: "browser",
	write: false,
	logLevel: "silent",
});

const bundle = result.outputFiles.map((file) => file.text).join("\n");
const forbiddenModuleReferences = [
	/['"]node:/,
	/['"]@spellkave\/world-client['"/]/,
	/['"]@spellkave\/world-manifest['"/]/,
	/['"]spacetimedb['"/]/,
	/['"]@earendil-works\/pi/,
	/['"]@modelcontextprotocol\//,
];
for (const reference of forbiddenModuleReferences) {
	if (reference.test(bundle)) throw new Error(`browser bundle reaches forbidden dependency ${reference}`);
}
for (const input of Object.keys(result.metafile.inputs)) {
	if (input.endsWith("/operation-node.ts")) {
		throw new Error("portable entries reached the separate Node operation host");
	}
	if (input.includes("node_modules") && !input.includes("/typebox/") && !input.includes("/spellkave-world-model/")) {
		throw new Error(`browser bundle reaches unexpected transitive dependency '${input}'`);
	}
}
console.log("tool-contracts browser resolution: ok");
