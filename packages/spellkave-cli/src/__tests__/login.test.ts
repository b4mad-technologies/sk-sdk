import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { authorizeOidc, readOidcCredential, writeOidcCredential, persistOidcResponse, oidcPendingFile, type OidcSettings } from "@spellkave/world-client/oidc";
import { serializePersonaProfile } from "@spellkave/world-client";
import { resolveCredentialAsync, loadProfileFromDisk } from "@spellkave/world-client/node";
import { runCli } from "../cli.ts";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); vi.restoreAllMocks(); });
async function provider(options: { loopback?: boolean; errors?: string[]; rejectResource?: boolean; pending?: boolean; audience?: () => string; invalidGrant?: boolean; onRefresh?: (form: URLSearchParams) => void; subject?: () => string; hangRefresh?: boolean; independentSeed?: boolean } = {}) {
	let issuer = "", rotated = 0, seedRotated = 0, polls = 0, pkce = false;
	let challenge = "", redirectUri = "";
	let pollStarted!: () => void; const polled = new Promise<void>(resolve => { pollStarted = resolve; });
	const forms: URLSearchParams[] = [];
	const token = (expiry = Math.floor(Date.now()/1000) + 600, sub = "person") => `e30.${Buffer.from(JSON.stringify({ iss: issuer, sub: options.subject?.() ?? sub, aud: options.audience?.() ?? "https://world.example", exp: expiry })).toString("base64url")}.signature`;
	const server = createServer(async (req,res) => {
		res.setHeader("content-type", "application/json");
		const u = new URL(req.url!, issuer);
		if (u.pathname === "/.well-known/openid-configuration") return void res.end(JSON.stringify({ issuer, token_endpoint: `${issuer}/token`, authorization_endpoint: `${issuer}/authorize`, ...(!options.loopback ? { device_authorization_endpoint: `${issuer}/device` } : {}) }));
		if (u.pathname === "/authorize") {
			challenge = u.searchParams.get("code_challenge")!;
			expect(u.searchParams.get("resource")).toBe("https://world.example");
			redirectUri = u.searchParams.get("redirect_uri")!;
			expect(redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:[1-9]\d*\/$/);
			expect(u.searchParams.get("scope")).toBe("openid profile email offline_access");
			expect(u.searchParams.get("code_challenge_method")).toBe("S256");
			const redirect = new URL(redirectUri);
			// Non-callback paths, even with valid state and code, must leave login pending.
			for (const path of ["/callback", "/favicon.ico", "/other"]) {
				const stray = new URL(redirect); stray.pathname = path;
				stray.searchParams.set("state", u.searchParams.get("state")!); stray.searchParams.set("code", "stray-code");
				expect((await fetch(stray)).status).toBe(404);
			}
			// A stray request must not consume the callback.
			const bad = new URL(redirect); bad.searchParams.set("state", "wrong");
			expect((await fetch(bad)).status).toBe(400);
			redirect.searchParams.set("code", "private-code"); redirect.searchParams.set("state", u.searchParams.get("state")!);
			expect((await fetch(redirect, { method: "POST" })).status).toBe(400);
			expect((await fetch(redirect)).status).toBe(200); return void res.end('{}');
		}
		let raw = ""; for await (const chunk of req) raw += chunk;
		const form = new URLSearchParams(raw); forms.push(form);
		if (form.get("resource") !== "https://world.example" || options.rejectResource) { res.statusCode = 400; return void res.end(JSON.stringify({ error: "invalid_target", error_description: "private-token-secret" })); }
		if (u.pathname === "/device") return void res.end(JSON.stringify({ device_code: "private-device-secret", user_code: "ABCD-EFGH", verification_uri: `${issuer}/verify`, expires_in: 300, interval: 0.001 }));
		if (form.get("grant_type") === "refresh_token") {
			options.onRefresh?.(form);
			if(options.hangRefresh) return;
			if (options.invalidGrant) { res.statusCode=400; return void res.end('{"error":"invalid_grant"}'); }
			if(options.independentSeed && form.get("refresh_token")?.startsWith("private-seed-")) {
				if(form.get("refresh_token")!==`private-seed-${seedRotated}`){res.statusCode=400;return void res.end('{"error":"invalid_grant"}');}
				seedRotated++;return void res.end(JSON.stringify({access_token:token(),refresh_token:`private-seed-${seedRotated}`}));
			}
			if (form.get("refresh_token") !== `private-refresh-${rotated}`) { res.statusCode=400; return void res.end('{"error":"invalid_grant"}'); }
			await new Promise(r=>setTimeout(r,100)); rotated++;
		} else if (form.get("grant_type") === "authorization_code") {
			expect(form.get("redirect_uri")).toBe(redirectUri);
			expect(form.get("code")).toBe("private-code");
			pkce = createHash("sha256").update(form.get("code_verifier")!).digest("base64url") === challenge;
			if (!pkce) { res.statusCode=400; return void res.end('{"error":"invalid_grant"}'); }
		} else {
			pollStarted(); const error = options.pending ? "authorization_pending" : options.errors?.[polls++];
			if (error) { res.statusCode=400; return void res.end(JSON.stringify({ error })); }
		}
		res.end(JSON.stringify({ access_token: token(), refresh_token: `private-refresh-${rotated}`, token_type: "Bearer" }));
	});
	await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));
	const address=server.address(); if(!address || typeof address==='string') throw new Error(); issuer=`http://127.0.0.1:${address.port}`;
	cleanups.push(async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));});
	return { polled, settings: { issuer, client_id: "public-cli", resource: "https://world.example" } satisfies OidcSettings, token, forms, rotations:()=>rotated, pkce:()=>pkce };
}
function scratch() { const root=mkdtempSync(join(tmpdir(),"sk-login-")); cleanups.push(()=>rmSync(root,{recursive:true,force:true})); return root; }
async function cli(root: string, args: string[], signal?: AbortSignal, onErr?: (line: string) => void) {
	const previous=process.env.SPELLKAVE_HOME; process.env.SPELLKAVE_HOME=root;
	const out: string[]=[], err: string[]=[];
	try { const code=await runCli(args,{out:s=>out.push(s),err:s=>{err.push(s);onErr?.(s);}},undefined,undefined,{invocation:signal?{signal}:{},plugins:{entries:[],load:async()=>{throw new Error();}}}); return {code,out:out.join('\n'),err:err.join('\n')}; }
	finally { if(previous===undefined) delete process.env.SPELLKAVE_HOME; else process.env.SPELLKAVE_HOME=previous; }
}
function child(script: string, args: string[], input?: string) {
	return new Promise<{code:number|null;out:string;err:string}>((resolve,reject)=>{
		const p=spawn(process.execPath,["--import","tsx","--input-type=module","-e",script,...args],{stdio:[input===undefined?"ignore":"pipe","pipe","pipe"]});
		if(input!==undefined)p.stdin!.end(input);
		let out='',err='';p.stdout!.on('data',d=>out+=d);p.stderr!.on('data',d=>err+=d);p.on('error',reject);p.on('exit',code=>resolve({code,out,err}));
	});
}

describe("OIDC login",()=>{
	it.each(["defaults", "hosted issuer flag", "profile", "issuer flag over profile", "flags override profile"])("resolves %s without contacting an identity provider", async mode => {
		const hosted = { issuer: "https://faithful-century-17.authkit.app", client_id: "client_01M9NBEWJH5S2K199EMY2NFKMP", resource: "https://world.spellkave.com" };
		const configured = { issuer: "https://identity.example.com", client_id: "configured-client", resource: "https://world.example.com" };
		const explicit = { issuer: "https://override.example.com", client_id: "override-client", resource: "https://override-world.example.com" };
		const expected = mode === "defaults" ? hosted : mode === "hosted issuer flag" ? hosted : mode === "profile" ? configured : mode === "issuer flag over profile" ? { ...configured, issuer: explicit.issuer } : explicit;
		const root = scratch();
		if (mode === "profile" || mode === "issuer flag over profile" || mode === "flags override profile") {
			mkdirSync(join(root, "config/profiles"), { recursive: true });
			writeFileSync(join(root, "config/profiles/default.toml"), serializePersonaProfile({ connection: { url: "", db: "" }, identity: {}, defaults: {}, login: { issuer: configured.issuer, client_id: configured.client_id, audience: configured.resource } }));
		}
		// Replace every fetch: no request can reach the hosted service or another external host.
		const requests: { url: string; form: URLSearchParams }[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = String(input), form = new URLSearchParams(String(init?.body ?? ""));
			requests.push({ url, form });
			if (url === `${expected.issuer}/.well-known/openid-configuration`) return Response.json({ issuer: expected.issuer, token_endpoint: `${expected.issuer}/token`, device_authorization_endpoint: `${expected.issuer}/device` });
			if (url === `${expected.issuer}/device`) return Response.json({ device_code: "private-device", user_code: "CODE", verification_uri: `${expected.issuer}/verify`, expires_in: 300, interval: 0.001 });
			if (url === `${expected.issuer}/token`) return Response.json({ access_token: `e30.${Buffer.from(JSON.stringify({ iss: expected.issuer, sub: "person", aud: expected.resource, exp: Math.floor(Date.now()/1000) + 600 })).toString("base64url")}.signature`, refresh_token: "private-refresh" });
			throw new Error("Unexpected request in offline login test");
		});
		const flags = mode === "hosted issuer flag" ? ["--issuer", hosted.issuer] : mode === "issuer flag over profile" ? ["--issuer", explicit.issuer] : mode === "flags override profile" ? ["--issuer", explicit.issuer, "--client-id", explicit.client_id, "--audience", explicit.resource] : [];
		const result = await cli(root, ["login", "--no-browser", "--format", "json", ...flags]);
		expect(result.code, result.out + result.err).toBe(0);
		expect(requests.map(r => r.url)).toEqual([`${expected.issuer}/.well-known/openid-configuration`, `${expected.issuer}/device`, `${expected.issuer}/token`]);
		for (const { form } of requests.slice(1)) {
			expect(form.get("client_id")).toBe(expected.client_id);
			expect(form.get("resource")).toBe(expected.resource);
		}
		expect(requests[1]!.form.get("scope")).toBe("openid profile email offline_access");
		expect(loadProfileFromDisk(join(root, "config/profiles/default.toml")).login).toEqual({ issuer: expected.issuer, client_id: expected.client_id, audience: expected.resource });
	});

	it.each([
		["https://identity.example.com", []],
		["https://identity.example.com", ["--client-id", "custom-client"]],
		["https://identity.example.com", ["--audience", "https://world.example.com"]],
		["https://faithful-century-17.authkit.app/", []],
	] as const)("refuses incomplete settings for %s with flags %j before any request", async (issuer, flags) => {
		const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected network request"));
		const root = scratch();
		const result = await cli(root, ["login", "--issuer", issuer, ...flags, "--no-browser", "--format", "json"]);
		expect(result.code).toBe(1);
		expect(JSON.parse(result.out)).toMatchObject({ scope: "usage", reason: "configuration" });
		expect(result.out + result.err).toContain("--client-id");
		expect(result.out + result.err).toContain("--audience");
		expect(fetch).not.toHaveBeenCalled();
		expect(existsSync(join(root, "config/profiles/default.toml"))).toBe(false);
		expect(existsSync(join(root, "state/personas/default/oidc.json"))).toBe(false);
	});

	it("device login writes only private tokens, exposes safe JSON, preserves a roleless profile and logs out",async()=>{
		const p=await provider(),root=scratch();
		const result=await cli(root,["login","--profile","new","--issuer",p.settings.issuer,"--client-id","public-cli","--audience",p.settings.resource,"--no-browser","--format","json"]);
		expect(result.code).toBe(0);
		expect(JSON.parse(result.out)).toMatchObject({kind:"login",profile:"new",signed_in:true,issuer:p.settings.issuer,subject:"person",identity_source:"world_handshake"});
		expect(result.err).toContain("ABCD-EFGH");
		const path=join(root,"state/personas/new/oidc.json"),toml=readFileSync(join(root,"config/profiles/new.toml"),"utf8");
		expect(statSync(path).mode & 0o777).toBe(0o600);
		expect(toml).not.toContain("role"); expect(toml).not.toContain("in_world_self");
		const record=readOidcCredential(path);
		for(const secret of [record.access_token,record.refresh_token,"private-device-secret"]) expect(result.out+result.err+toml).not.toContain(secret);
		expect(loadProfileFromDisk(join(root,"config/profiles/new.toml")).login?.client_id).toBe("public-cli");
		const view=await cli(root,["--profile","new","config","view","--format","json"]);
		expect(JSON.parse(view.out)).toMatchObject({login:{signed_in:true,expires_at:expect.any(String)}});
		expect(view.out).toContain("connection.url");
		const logout=await cli(root,["logout","--profile","new","--format","json"]);
		expect(logout.code).toBe(0);expect(JSON.parse(logout.out)).toEqual({kind:"logout",profile:"new",signed_in:false,expires_at:null});
		expect(()=>readOidcCredential(path)).toThrow();expect(readFileSync(join(root,"config/profiles/new.toml"),"utf8")).toBe(toml);
	});
	it("preserves existing connection and persona labels and reuses public client configuration",async()=>{
		const p=await provider(),root=scratch(),profileFile=join(root,"config/profiles/existing.toml");
		mkdirSync(join(root,"config/profiles"),{recursive:true});
		writeFileSync(profileFile,serializePersonaProfile({connection:{url:"https://world.example",db:"world"},identity:{role:"author",in_world_self:"0"},defaults:{mode:"passive"},login:{issuer:p.settings.issuer,client_id:p.settings.client_id,audience:p.settings.resource}}));
		const first=await cli(root,["login","--profile","existing","--issuer",p.settings.issuer,"--client-id","public-cli","--audience",p.settings.resource,"--no-browser"]);
		expect(first.code).toBe(0);
		const profile=loadProfileFromDisk(profileFile);
		expect(profile).toMatchObject({connection:{url:"https://world.example",db:"world"},identity:{role:"author",in_world_self:"0",credential:{kind:"file"}},defaults:{mode:"passive"}});
		chmodSync(profileFile,0o640);
		const again=await cli(root,["login","--profile","existing","--no-browser"]);expect(again.code).toBe(0);expect(statSync(profileFile).mode & 0o777).toBe(0o640);
	});
	it("cancels interactive login without holding or leaving a profile lock",async()=>{
		const p=await provider({pending:true}),root=scratch(),controller=new AbortController();let sawInstructions=false,held=false;
		const running=cli(root,["login","--profile","cancelled","--issuer",p.settings.issuer,"--client-id","public-cli","--audience",p.settings.resource,"--no-browser"],controller.signal,line=>{
			if(line.includes("enter code")){sawInstructions=true;held=existsSync(join(root,"state/personas/cancelled/oidc.json.lock"));}
		});
		await p.polled;const heldDuringPoll=existsSync(join(root,"state/personas/cancelled/oidc.json.lock"));controller.abort();const result=await running;
		expect(heldDuringPoll).toBe(false);expect(sawInstructions).toBe(true);expect(held).toBe(false);expect(result.code).not.toBe(0);expect(existsSync(join(root,"state/personas/cancelled/oidc.json.lock"))).toBe(false);
	});
	it("redacts malformed existing profile contents before authorization",async()=>{
		const root=scratch(),profileFile=join(root,"config/profiles/broken.toml");mkdirSync(join(root,"config/profiles"),{recursive:true});
		writeFileSync(profileFile,'[identity.credential]\nkind="inline"\nvalue="private-profile-secret\n');
		const result=await cli(root,["login","--profile","broken","--no-browser"]);expect(result.code).toBe(1);expect(result.out+result.err).toContain("Repair its TOML");expect(result.out+result.err).not.toContain("private-profile-secret");
	});
	it.each(["env_var","file","inline","implicit"])("refuses login over an existing %s credential before authorization",async kind=>{
		const p=await provider(),root=scratch(),profileFile=join(root,"config/profiles/seat.toml");
		mkdirSync(join(root,"config/profiles"),{recursive:true});
		const credential=kind==="env_var"?{kind:"env_var" as const,name:"SEAT_TOKEN"}:kind==="file"?{kind:"file" as const,path:"/private/seat.token"}:kind==="inline"?{kind:"inline" as const,value:"private-seat-token"}:undefined;
		writeFileSync(profileFile,serializePersonaProfile({connection:{url:"https://world.example",db:"world"},identity:{role:"player",in_world_self:"hero",...(credential?{credential}:{})},defaults:{}}));
		const before=readFileSync(profileFile,"utf8");
		const result=await cli(root,["login","--profile","seat","--issuer",p.settings.issuer,"--client-id","public-cli","--audience",p.settings.resource,"--no-browser"]);
		expect(result.code).toBe(1);expect(result.out+result.err).toContain("another --profile");expect(readFileSync(profileFile,"utf8")).toBe(before);expect(p.forms).toHaveLength(0);
	});
	it("keeps a working login refreshable after re-login returns an invalid audience",async()=>{
		let invalid=false;const p=await provider({audience:()=>invalid?"foreign":"https://world.example"}),root=scratch();
		const first=await cli(root,["login","--profile","keep","--issuer",p.settings.issuer,"--client-id","public-cli","--audience",p.settings.resource,"--no-browser"]);expect(first.code).toBe(0);
		const path=join(root,"state/personas/keep/oidc.json"),before=readFileSync(path,"utf8"),token=readOidcCredential(path).access_token;
		invalid=true;const failed=await cli(root,["login","--profile","keep","--no-browser"]);expect(failed.code).toBe(1);
		expect(readFileSync(path,"utf8")).toBe(before);expect(await resolveCredentialAsync({kind:"file",path})).toBe(token);
		expect(existsSync(oidcPendingFile(path))).toBe(false);expect(failed.out+failed.err).toContain("previous login kept");
		invalid=false;writeOidcCredential(path,{...readOidcCredential(path),expires_at:Date.now()-1});
		expect(await resolveCredentialAsync({kind:"file",path})).toBe(readOidcCredential(path).access_token);expect(p.rotations()).toBe(1);
		expect(p.forms.find(form=>form.get("grant_type")==="refresh_token")?.get("refresh_token")).toBe("private-refresh-0");
		const view=await cli(root,["--profile","keep","config","view","--format","json"]);expect(JSON.parse(view.out).login).toMatchObject({signed_in:true,expires_at:expect.any(String)});
		expect((await cli(root,["logout","--profile","keep"])).code).toBe(0);expect(existsSync(path)).toBe(false);expect(existsSync(oidcPendingFile(path))).toBe(false);
	});
	it("reports pending-only and legacy embedded-pending credentials as signed out without expiry",async()=>{
		const p=await provider(),root=scratch(),path=join(root,"state/personas/pending/oidc.json"),profileFile=join(root,"config/profiles/pending.toml");
		mkdirSync(join(root,"config/profiles"),{recursive:true});
		writeFileSync(profileFile,serializePersonaProfile({connection:{url:"",db:""},identity:{credential:{kind:"file",path}},defaults:{},login:{issuer:p.settings.issuer,client_id:p.settings.client_id,audience:p.settings.resource}}));
		const pending=persistOidcResponse(path,p.settings,{access_token:p.token(),refresh_token:"private-pending"});
		let view=await cli(root,["--profile","pending","config","view","--format","json"]);expect(JSON.parse(view.out).login).toMatchObject({signed_in:false,expires_at:null});
		writeOidcCredential(path,pending);view=await cli(root,["--profile","pending","config","view","--format","json"]);expect(JSON.parse(view.out).login).toMatchObject({signed_in:false,expires_at:null});
	});
	it("honors authorization_pending, slows by five seconds, and terminates expired_token",async()=>{
		const p=await provider({errors:["authorization_pending","slow_down"]});let time=0;const waits:number[]=[];
		await authorizeOidc(p.settings,{notice:()=>{},now:()=>time,wait:async ms=>{waits.push(ms);time+=ms;}});
		expect(waits).toEqual([1,1,5001]);
		const expired=await provider({errors:["expired_token"]});
		await expect(authorizeOidc(expired.settings,{notice:()=>{},wait:async()=>{}})).rejects.toThrow("expired_token");
	});
	it("fails resource rejection without exposing provider descriptions or retrying",async()=>{
		const p=await provider({rejectResource:true});
		await expect(authorizeOidc(p.settings,{notice:()=>{}})).rejects.toThrow("invalid_target");expect(p.forms).toHaveLength(1);
		const result=await cli(scratch(),["login","--issuer",p.settings.issuer,"--client-id","public-cli","--audience",p.settings.resource,"--no-browser"]);
		expect(result.code).toBe(1);expect(result.out+result.err).toContain("invalid_target");expect(result.out+result.err).not.toContain("private-token-secret");
	});
	it("completes loopback PKCE when device metadata is absent",async()=>{
		const p=await provider({loopback:true});
		const record=await authorizeOidc(p.settings,{notice:({verification_uri})=>{void fetch(verification_uri);}});
		expect(record.refresh_token).toBe("private-refresh-0");expect(p.pkce()).toBe(true);
	});
	it("serializes two independent resolvers around refresh rotation",async()=>{
		const p=await provider(),root=scratch(),path=join(root,"credential.json");
		writeOidcCredential(path,{format:"spellkave-oidc-v1",...p.settings,access_token:p.token(Math.floor(Date.now()/1000)+10),refresh_token:"private-refresh-0",expires_at:Date.now()+10_000});
		const module=fileURLToPath(new URL("../../../spellkave-world-client/src/core/node-io.ts",import.meta.url));
		const script=`const {resolveCredential}=await import(process.argv[1]); const token=resolveCredential({kind:'file',path:process.argv[2]}); if(!token.includes('.signature'))process.exit(2); console.log('resolved');`;
		const results=await Promise.all([child(script,[module,path]),child(script,[module,path])]);
		for(const r of results){expect(r.code,r.err).toBe(0);expect(r.out).toBe("resolved\n");expect(r.err).not.toContain("private-refresh");}
		expect(p.rotations()).toBe(1);expect(readOidcCredential(path).refresh_token).toBe("private-refresh-1");expect(statSync(path).mode&0o777).toBe(0o600);
	});
	it("prints text by default",async()=>{
		const p=await provider();const result=await cli(scratch(),["login","--issuer",p.settings.issuer,"--client-id","public-cli","--audience",p.settings.resource,"--no-browser"]);
		expect(result.code).toBe(0);expect(()=>JSON.parse(result.out)).toThrow();expect(result.out).toContain("person");
	});
});

function seedFile(root: string, settings: { issuer: string; client_id: string; resource: string }, refresh_token = "private-refresh-0") {
	const path=join(root,"seed.json"),data=JSON.stringify({...settings,refresh_token});writeFileSync(path,data,{mode:0o600});return {path,data};
}
describe("OIDC seed import",()=>{
	it("imports one refresh grant under lock, persists rotation and leaves the private seed untouched",async()=>{
		const root=scratch(),path=join(root,"state/personas/machine/oidc.json");let locked=false;
		const p=await provider({onRefresh:()=>{locked=existsSync(`${path}.lock`);}}),seed=seedFile(root,p.settings);
		const result=await cli(root,["login","--profile","machine","--seed-file",seed.path,"--format","json"]);
		expect(result.code,result.err).toBe(0);expect(JSON.parse(result.out)).toMatchObject({kind:"login",profile:"machine",signed_in:true,seed_consumed:true});
		expect(locked).toBe(true);expect(p.forms).toHaveLength(1);expect(p.forms[0]?.get("grant_type")).toBe("refresh_token");expect(p.rotations()).toBe(1);
		const record=readOidcCredential(path);expect(record.refresh_token).toBe("private-refresh-1");expect(statSync(path).mode & 0o777).toBe(0o600);expect(existsSync(oidcPendingFile(path))).toBe(false);
		expect(readFileSync(seed.path,"utf8")).toBe(seed.data);expect(statSync(seed.path).mode & 0o777).toBe(0o600);
		const toml=readFileSync(join(root,"config/profiles/machine.toml"),"utf8");expect(toml).not.toContain("role");
		for(const secret of [record.access_token,record.refresh_token,"private-refresh-0"])expect(result.out+result.err+toml).not.toContain(secret);
		expect(result.err).not.toContain("Open ");expect(loadProfileFromDisk(join(root,"config/profiles/machine.toml")).login).toEqual({issuer:p.settings.issuer,client_id:p.settings.client_id,audience:p.settings.resource});
	});
	it("reports consumption in text and takes an omitted resource from the audience flag",async()=>{
		const p=await provider(),root=scratch(),seed=seedFile(root,p.settings);writeFileSync(seed.path,JSON.stringify({issuer:p.settings.issuer,client_id:p.settings.client_id,refresh_token:"private-refresh-0"}));
		const result=await cli(root,["login","--seed-file",seed.path,"--audience",p.settings.resource]);expect(result.code,result.err).toBe(0);expect(result.out+result.err).toContain("Seed consumed");expect(readFileSync(seed.path,"utf8")).toContain("private-refresh-0");
	});
	it.skipIf(process.platform==="win32")("refuses group-readable seed files before contacting the issuer",async()=>{
		const p=await provider(),root=scratch(),seed=seedFile(root,p.settings);chmodSync(seed.path,0o640);
		const result=await cli(root,["login","--seed-file",seed.path]);expect(result.code).toBe(1);expect(result.out+result.err).toContain("chmod 600");expect(p.forms).toHaveLength(0);
	});
	it.each(["issuer","client_id","audience"])("refuses an existing profile %s conflict before spending a seed",async field=>{
		const p=await provider(),root=scratch(),seed=seedFile(root,p.settings),profileFile=join(root,"config/profiles/machine.toml");mkdirSync(join(root,"config/profiles"),{recursive:true});
		const login={issuer:p.settings.issuer,client_id:p.settings.client_id,audience:p.settings.resource,[field]:"https://conflict.example"};
		writeFileSync(profileFile,serializePersonaProfile({connection:{url:"",db:""},identity:{},defaults:{},login}));const before=readFileSync(profileFile,"utf8");
		const result=await cli(root,["login","--profile","machine","--seed-file",seed.path]);expect(result.code).toBe(1);expect(result.out+result.err).toContain("Seed settings conflict");expect(readFileSync(profileFile,"utf8")).toBe(before);expect(p.forms).toHaveLength(0);
	});
	it("keeps an existing working credential unchanged on invalid_grant",async()=>{
		const p=await provider({invalidGrant:true}),root=scratch(),path=join(root,"state/personas/default/oidc.json"),profileFile=join(root,"config/profiles/default.toml"),seed=seedFile(root,p.settings);
		writeOidcCredential(path,{format:"spellkave-oidc-v1",...p.settings,access_token:p.token(),refresh_token:"working-private-refresh",expires_at:Date.now()+600000});mkdirSync(join(root,"config/profiles"),{recursive:true});
		writeFileSync(profileFile,serializePersonaProfile({connection:{url:"",db:""},identity:{credential:{kind:"file",path}},defaults:{},login:{issuer:p.settings.issuer,client_id:p.settings.client_id,audience:p.settings.resource}}));
		const before=readFileSync(path,"utf8"),toml=readFileSync(profileFile,"utf8");const result=await cli(root,["login","--seed-file",seed.path]);
		expect(result.code).toBe(1);expect(result.out+result.err).toContain("invalid_grant");expect(readFileSync(path,"utf8")).toBe(before);expect(readFileSync(profileFile,"utf8")).toBe(toml);expect(existsSync(`${path}.lock`)).toBe(false);expect(existsSync(oidcPendingFile(path))).toBe(false);expect(p.forms).toHaveLength(1);
	});
	it("accepts seed JSON only from stdin with the dash path",async()=>{
		const p=await provider(),root=scratch(),module=fileURLToPath(new URL("../cli.ts",import.meta.url));
		const script=`const {runCli}=await import(process.argv[1]);process.env.SPELLKAVE_HOME=process.argv[2];process.exitCode=await runCli(['login','--seed-file','-','--format','json'],{out:s=>process.stdout.write(s+"\\n"),err:s=>process.stderr.write(s+"\\n")},undefined,undefined,{plugins:{entries:[],load:async()=>{throw new Error();}}});`;
		const result=await child(script,[module,root],JSON.stringify({...p.settings,refresh_token:"private-refresh-0"}));expect(result.code,result.err).toBe(0);expect(JSON.parse(result.out)).toMatchObject({seed_consumed:true,signed_in:true});expect(p.rotations()).toBe(1);expect(result.out+result.err).not.toContain("private-refresh");
	}, 20_000);
	it.each(["--refresh-token","--seed-token","--seed-env"])("does not accept bearer values through %s",async flag=>{
		const result=await cli(scratch(),["login",flag,"private-refresh-secret"]);expect(result.code).not.toBe(0);expect(result.out+result.err).not.toContain("private-refresh-secret");
	});
	it("refuses a seed stored at the managed pending destination without changing it",async()=>{
		const p=await provider(),root=scratch(),path=join(root,"state/personas/default/oidc.pending.json");mkdirSync(join(root,"state/personas/default"),{recursive:true});
		const data=JSON.stringify({...p.settings,refresh_token:"private-refresh-0"});writeFileSync(path,data,{mode:0o600});
		const result=await cli(root,["login","--seed-file",path]);expect(result.code).toBe(1);expect(result.out+result.err).toContain("Seed input must be separate");expect(readFileSync(path,"utf8")).toBe(data);expect(p.forms).toHaveLength(0);
	});
	it("redacts malformed seed JSON without contacting the issuer",async()=>{
		const root=scratch(),path=join(root,"seed.json");writeFileSync(path,'{"refresh_token":"private-malformed-secret}',{mode:0o600});const result=await cli(root,["login","--seed-file",path]);expect(result.code).toBe(1);expect(result.out+result.err).not.toContain("private-malformed-secret");
	});
});

function workingProfile(root: string, p: { settings: OidcSettings; token: () => string }) {
	const path=join(root,"state/personas/default/oidc.json"),profileFile=join(root,"config/profiles/default.toml");
	const record={format:"spellkave-oidc-v1" as const,...p.settings,access_token:p.token(),refresh_token:"private-refresh-0",expires_at:0};writeOidcCredential(path,record);
	mkdirSync(join(root,"config/profiles"),{recursive:true});writeFileSync(profileFile,serializePersonaProfile({connection:{url:"",db:""},identity:{credential:{kind:"file",path}},defaults:{},login:{issuer:p.settings.issuer,client_id:p.settings.client_id,audience:p.settings.resource}}));
	return {path,record};
}
describe("login seed security review",()=>{
	it.each(["seed","browser"])("recovers a working rotation before a failing %s login can overwrite it",async mode=>{
		let foreign=false;const p=await provider({audience:()=>foreign?"foreign":"https://world.example"}),root=scratch(),{path,record}=workingProfile(root,p),seed=seedFile(root,p.settings);
		persistOidcResponse(path,p.settings,{access_token:p.token(),refresh_token:"private-recovered-rotation"},record,"refresh");foreign=true;
		const result=await cli(root,["login",...(mode==="seed"?["--seed-file",seed.path]:["--no-browser"])]);
		expect(result.code).toBe(1);expect(p.rotations()).toBe(mode==="seed"?1:0);expect(readOidcCredential(path).refresh_token).toBe("private-recovered-rotation");expect(existsSync(oidcPendingFile(path))).toBe(false);
	});
	it.each(["invalid","unmatched"])("refuses to overwrite an unrecovered %s journal",async kind=>{
		const p=await provider(),root=scratch(),{path,record}=workingProfile(root,p),seed=seedFile(root,p.settings);
		persistOidcResponse(path,p.settings,{access_token:p.token(undefined,kind==="invalid"?"changed":"person"),refresh_token:"private-only-rotation"},kind==="invalid"?record:undefined,"refresh");
		const before=readFileSync(oidcPendingFile(path),"utf8"),result=await cli(root,["login","--seed-file",seed.path]);expect(result.code).toBe(1);expect(readFileSync(oidcPendingFile(path),"utf8")).toBe(before);expect(p.forms).toHaveLength(0);
	});
	it("reports a seed may be spent when cancellation follows the token request",async()=>{
		const controller=new AbortController(),p=await provider({hangRefresh:true,onRefresh:()=>controller.abort()}),root=scratch(),seed=seedFile(root,p.settings);
		const result=await cli(root,["login","--seed-file",seed.path,"--format","json"],controller.signal);expect(result.code).toBe(1);expect(JSON.parse(result.out).message).toContain("seed may be spent");expect(p.forms).toHaveLength(1);
	});
	it("reports a seed may be spent when the token request times out",async()=>{
		const deadline=new AbortController(),timeout=AbortSignal.timeout.bind(AbortSignal);vi.spyOn(AbortSignal,"timeout").mockImplementation(ms=>ms===15000?deadline.signal:timeout(ms));
		const p=await provider({hangRefresh:true,onRefresh:()=>deadline.abort(new DOMException("Token deadline expired","TimeoutError"))}),root=scratch(),seed=seedFile(root,p.settings);
		const result=await cli(root,["login","--seed-file",seed.path]);expect(result.code).toBe(1);expect(result.out+result.err).toContain("seed may be spent");expect(p.forms).toHaveLength(1);
	});
	it.each([false,true])("does not apply or get stuck on a cancelled changed-identity login (force=%s)",async force=>{
		let sub="person";const controller=new AbortController(),p=await provider({independentSeed:true,subject:()=>sub,onRefresh:form=>{sub=form.get("refresh_token")?.startsWith("private-seed-")?"other-person":"person";}}),root=scratch(),{path}=workingProfile(root,p),seed=seedFile(root,p.settings,"private-seed-0");
		const profileFile=join(root,"config/profiles/default.toml"),before=readFileSync(profileFile,"utf8");
		const guard=vi.spyOn(AbortSignal.prototype,"throwIfAborted").mockImplementation(()=>{if(existsSync(oidcPendingFile(path))){controller.abort();throw new DOMException("Cancelled","AbortError");}});
		const result=await cli(root,["login","--seed-file",seed.path,...(force?["--force"]:[])],controller.signal);guard.mockRestore();
		expect(result.code).toBe(1);expect(result.out+result.err).toContain("sk login again");expect(result.out+result.err).toContain("sk logout");
		const pending=readOidcCredential(oidcPendingFile(path));expect(pending.source).toBe("login");expect(pending).not.toHaveProperty("identity_change_authorized");
		await resolveCredentialAsync({kind:"file",path});
		const installed=readOidcCredential(path);expect(JSON.parse(Buffer.from(installed.access_token.split(".")[1]!,"base64url").toString()).sub).toBe("person");expect(installed.refresh_token).toBe("private-refresh-1");expect(p.rotations()).toBe(1);expect(readFileSync(profileFile,"utf8")).toBe(before);
	});
	it.each(["seed","browser"])("discards unfinished login with a notice and requires fresh consent on the next %s login",async mode=>{
		let sub="person";const p=await provider({subject:()=>sub}),root=scratch(),{path,record}=workingProfile(root,p),seed=seedFile(root,p.settings);sub="other-person";
		persistOidcResponse(path,p.settings,{access_token:p.token(),refresh_token:"abandoned-login-refresh"},record,"login");
		const result=await cli(root,["login",...(mode==="seed"?["--seed-file",seed.path]:["--no-browser"])]);
		expect(result.code).toBe(1);expect(result.err).toContain("Discarded an unfinished login grant");expect(result.out+result.err).toContain("--force");expect(readOidcCredential(path)).toEqual(record);expect(existsSync(oidcPendingFile(path))).toBe(false);
	});
	it("leaves no fresh profile after cancellation and lets an explicit login discard the journal",async()=>{
		const controller=new AbortController(),p=await provider(),root=scratch(),path=join(root,"state/personas/default/oidc.json"),seed=seedFile(root,p.settings),profileFile=join(root,"config/profiles/default.toml");
		const guard=vi.spyOn(AbortSignal.prototype,"throwIfAborted").mockImplementation(()=>{if(existsSync(oidcPendingFile(path))){controller.abort();throw new DOMException("Cancelled","AbortError");}});
		expect((await cli(root,["login","--seed-file",seed.path],controller.signal)).code).toBe(1);guard.mockRestore();
		expect(existsSync(profileFile)).toBe(false);await expect(resolveCredentialAsync({kind:"file",path})).rejects.toThrow("No installed OIDC credential");
		writeFileSync(seed.path,JSON.stringify({...p.settings,client_id:"new-client",refresh_token:"private-refresh-1"}));
		const retry=await cli(root,["login","--seed-file",seed.path]);expect(retry.code,retry.err).toBe(0);expect(retry.err).toContain("Discarded an unfinished login grant");expect(loadProfileFromDisk(profileFile).login?.client_id).toBe("new-client");
	});
	it("does not write fresh settings on validation failure or block a retry with different settings",async()=>{
		let invalid=true;const p=await provider({audience:()=>invalid?"foreign":"https://world.example"}),root=scratch(),seed=seedFile(root,p.settings),profileFile=join(root,"config/profiles/default.toml");
		expect((await cli(root,["login","--seed-file",seed.path])).code).toBe(1);expect(existsSync(profileFile)).toBe(false);
		invalid=false;writeFileSync(seed.path,JSON.stringify({...p.settings,client_id:"new-client",refresh_token:"private-refresh-1"}));
		const retry=await cli(root,["login","--seed-file",seed.path]);expect(retry.code,retry.err).toBe(0);expect(loadProfileFromDisk(profileFile).login?.client_id).toBe("new-client");
	});

	it("refuses an identity swap unless forced, then reports the replaced identity in JSON and text",async()=>{
		let sub="person";const p=await provider({subject:()=>sub}),root=scratch(),{path,record}=workingProfile(root,p),seed=seedFile(root,p.settings);
		sub="other-person";const refused=await cli(root,["login","--seed-file",seed.path]);expect(refused.code).toBe(1);expect(refused.out+refused.err).toContain("--force");expect(refused.out+refused.err).toContain("subject person");expect(readOidcCredential(path)).toEqual(record);
		writeFileSync(seed.path,JSON.stringify({...p.settings,refresh_token:"private-refresh-1"}));
		const forced=await cli(root,["login","--seed-file",seed.path,"--force","--format","json"]);expect(forced.code,forced.err).toBe(0);expect(JSON.parse(forced.out).replaced_identity).toEqual({issuer:p.settings.issuer,subject:"person"});
		sub="third-person";writeFileSync(seed.path,JSON.stringify({...p.settings,refresh_token:"private-refresh-2"}));
		const text=await cli(root,["login","--seed-file",seed.path,"--force"]);expect(text.code,text.err).toBe(0);expect(text.out+text.err).toContain("Replaced identity:");expect(text.out+text.err).toContain("other-person");
	});
});
