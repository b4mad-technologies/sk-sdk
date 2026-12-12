import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
const run = promisify(execFile);

/** Exercise a real refresh worker through the installed, packed package without a TS loader. */
export async function checkPackedOidc(consumer, kind) {
	let issuer, grants = 0;
	const resource = "https://world.example";
	const jwt = exp => `e30.${Buffer.from(JSON.stringify({ iss: issuer, sub: "packed-person", aud: resource, exp })).toString("base64url")}.signature`;
	const server = createServer(async (req, res) => {
		res.setHeader("content-type", "application/json");
		if (req.url.startsWith("/.well-known/")) return res.end(JSON.stringify({ issuer, token_endpoint: `${issuer}/token` }));
		let raw = ""; for await (const chunk of req) raw += chunk;
		const form = new URLSearchParams(raw);
		assert.equal(form.get("grant_type"), "refresh_token"); assert.equal(form.get("refresh_token"), "packed-refresh-0"); assert.equal(form.get("resource"), resource);
		grants++;
		res.end(JSON.stringify({ access_token: jwt(Math.floor(Date.now()/1000) + 600), refresh_token: "packed-refresh-1" }));
	});
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	issuer = `http://127.0.0.1:${server.address().port}`;
	const home = join(consumer, "private-oidc"), path = join(home, "state/personas/packed/oidc.json");
	mkdirSync(join(home, "state/personas/packed"), { recursive: true, mode: 0o700 });
	writeFileSync(path, JSON.stringify({ format: "spellkave-oidc-v1", issuer, client_id: "public-packed-cli", resource, access_token: jwt(1), refresh_token: "packed-refresh-0", expires_at: 0 }), { mode: 0o600 });
	const env = { ...process.env, SPELLKAVE_HOME: home, NODE_OPTIONS: "", NODE_PATH: "", SPELLKAVE_NO_UPDATE_CHECK: "1" };
	try {
		let result;
		if (kind === "world-client") {
			assert.ok(existsSync(join(consumer, "node_modules/@spellkave/world-client/dist/core/oidc-refresh-worker.js")), "packed SDK must include its emitted JS worker");
			result = await run(process.execPath, ["--input-type=module", "--eval", `import { resolveCredential } from '@spellkave/world-client/node'; if (!resolveCredential({kind:'file',path:process.argv[1]}).includes('.signature')) process.exit(2);`, path], { cwd: consumer, env });
		} else {
			const runtime = join(consumer, "node_modules/@spellkave/cli/runtime");
			assert.ok(existsSync(join(runtime, "oidc-refresh-worker.mjs")), "packed CLI must include its bundled JS worker");
			mkdirSync(join(home, "config/profiles"), { recursive: true, mode: 0o700 });
			writeFileSync(join(home, "config/profiles/packed.toml"), `[connection]\nurl="https://world.example"\ndb="packed"\n[identity.credential]\nkind="file"\npath=${JSON.stringify(path)}\n[login]\nissuer=${JSON.stringify(issuer)}\nclient_id="public-packed-cli"\naudience=${JSON.stringify(resource)}\n`);
			result = await run(process.execPath, [join(runtime, "sk.cjs"), "--profile", "packed", "config", "view", "--format", "json"], { cwd: consumer, env });
			assert.equal(JSON.parse(result.stdout).credential, "resolved");
		}
		assert.equal(grants, 1, "installed resolver must execute exactly one successful refresh grant");
		const stored = JSON.parse(readFileSync(path, "utf8"));
		assert.equal(stored.refresh_token, "packed-refresh-1");
		assert.equal(statSync(path).mode & 0o777, 0o600);
		for (const secret of ["packed-refresh-0", "packed-refresh-1", jwt(1), stored.access_token]) assert.ok(!(result.stdout + result.stderr).includes(secret), "installed worker must not print tokens");
		console.log(`@spellkave/${kind}: packed refresh worker executed successfully with private rotation`);
	} finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
