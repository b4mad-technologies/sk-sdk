import { build } from "esbuild";

const result = await build({
	entryPoints: ["src/index.ts", "src/browser.ts", "src/visible-rows.ts"],
	outdir: "browser-gate",
	bundle: true,
	format: "esm",
	platform: "browser",
	metafile: true,
	write: false,
	logLevel: "silent",
});
const forbidden = Object.keys(result.metafile.inputs).filter((path) =>
	/(^|\/)(node:|src\/node\/|spellkave-host\/|spellkave-world-client\/|spellkave-companion-agent\/|@mariozechner\/pi|@earendil-works\/pi)/.test(path),
);
if (forbidden.length > 0) {
	throw new Error(`browser bundle reached forbidden host modules:\n${forbidden.join("\n")}`);
}
console.log("tool-authoring browser resolution: ok");

for (const entry of ["node", "node/authoring"]) {
	try {
		await build({
			stdin: { contents: `export * from "@spellkave/author-tools/${entry}";`, resolveDir: process.cwd() },
			bundle: true,
			platform: "browser",
			write: false,
			logLevel: "silent",
		});
	} catch (error) {
		if (error.errors?.some(({ text }) => /Could not resolve "node:/.test(text))) continue;
		throw error;
	}
	throw new Error(`tool-authoring/${entry} unexpectedly resolved for browsers`);
}
console.log("tool-authoring Node exports: rejected as Node-only");
