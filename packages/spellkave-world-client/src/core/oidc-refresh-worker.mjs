// Source distributions can live under node_modules, where native .ts loading is refused.
// This private child uses Node's own type stripper only for this SDK core directory.
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { readFileSync } from "node:fs";
const root = new URL("./", import.meta.url).href;
registerHooks({ load(url, context, next) {
	if (url.startsWith(root) && url.endsWith(".ts")) return { format: "module", source: stripTypeScriptTypes(readFileSync(new URL(url), "utf8")), shortCircuit: true };
	return next(url, context);
} });
try { const { refreshOidcCredential } = await import("./oidc.ts"); await refreshOidcCredential(process.argv[2]); }
catch { process.exitCode = 1; }
