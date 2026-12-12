import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { authorizeOidc, readOidcCredential, writeOidcCredential, type OidcSettings } from "@spellkave/world-client/oidc";
import { serializePersonaProfile } from "@spellkave/world-client";
import { loadProfileFromDisk } from "@spellkave/world-client/node";
import { runCli } from "../cli.ts";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });
async function provider(options: { loopback?: boolean; errors?: string[]; rejectResource?: boolean } = {}) {
	let issuer = "", rotated = 0, polls = 0, pkce = false;
	let challenge = "";
	const forms: URLSearchParams[] = [];
	const token = (expiry = Math.floor(Date.now()/1000) + 600, sub = "person") => `e30.${Buffer.from(JSON.stringify({ iss: issuer, sub, aud: "https://world.example", exp: expiry })).toString("base64url")}.signature`;
	const server = createServer(async (req,res) => {
		res.setHeader("content-type", "application/json");
		const u = new URL(req.url!, issuer);
		if (u.pathname === "/.well-known/openid-configuration") return void res.end(JSON.stringify({ issuer, token_endpoint: `${issuer}/token`, authorization_endpoint: `${issuer}/authorize`, ...(!options.loopback ? { device_authorization_endpoint: `${issuer}/device` } : {}) }));
		if (u.pathname === "/authorize") {
			challenge = u.searchParams.get("code_challenge")!;
			expect(u.searchParams.get("resource")).toBe("https://world.example");
			const redirect = new URL(u.searchParams.get("redirect_uri")!);
			expect(redirect.hostname).toBe("127.0.0.1");
			// A stray request must not consume the callback.
			const bad = new URL(redirect); bad.searchParams.set("state", "wrong");
			expect((await fetch(bad)).status).toBe(400);
			redirect.searchParams.set("code", "private-code"); redirect.searchParams.set("state", u.searchParams.get("state")!);
			await fetch(redirect); return void res.end('{}');
		}
		let raw = ""; for await (const chunk of req) raw += chunk;
		const form = new URLSearchParams(raw); forms.push(form);
		if (form.get("resource") !== "https://world.example" || options.rejectResource) { res.statusCode = 400; return void res.end(JSON.stringify({ error: "invalid_target", error_description: "private-token-secret" })); }
		if (u.pathname === "/device") return void res.end(JSON.stringify({ device_code: "private-device-secret", user_code: "ABCD-EFGH", verification_uri: `${issuer}/verify`, expires_in: 300, interval: 0.001 }));
		if (form.get("grant_type") === "refresh_token") {
			if (form.get("refresh_token") !== `private-refresh-${rotated}`) { res.statusCode=400; return void res.end('{"error":"invalid_grant"}'); }
			await new Promise(r=>setTimeout(r,100)); rotated++;
		} else if (form.get("grant_type") === "authorization_code") {
			pkce = createHash("sha256").update(form.get("code_verifier")!).digest("base64url") === challenge;
			if (!pkce) { res.statusCode=400; return void res.end('{"error":"invalid_grant"}'); }
		} else {
			const error = options.errors?.[polls++];
			if (error) { res.statusCode=400; return void res.end(JSON.stringify({ error })); }
		}
		res.end(JSON.stringify({ access_token: token(), refresh_token: `private-refresh-${rotated}`, token_type: "Bearer" }));
	});
	await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));
	const address=server.address(); if(!address || typeof address==='string') throw new Error(); issuer=`http://127.0.0.1:${address.port}`;
	cleanups.push(async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));});
	return { settings: { issuer, client_id: "public-cli", resource: "https://world.example" } satisfies OidcSettings, token, forms, rotations:()=>rotated, pkce:()=>pkce };
}
function scratch() { const root=mkdtempSync(join(tmpdir(),"sk-login-")); cleanups.push(()=>rmSync(root,{recursive:true,force:true})); return root; }
async function cli(root: string, args: string[]) {
	const previous=process.env.SPELLKAVE_HOME; process.env.SPELLKAVE_HOME=root;
	const out: string[]=[], err: string[]=[];
	try { const code=await runCli(args,{out:s=>out.push(s),err:s=>err.push(s)},undefined,undefined,{plugins:{entries:[],load:async()=>{throw new Error();}}}); return {code,out:out.join('\n'),err:err.join('\n')}; }
	finally { if(previous===undefined) delete process.env.SPELLKAVE_HOME; else process.env.SPELLKAVE_HOME=previous; }
}
function child(script: string, args: string[]) {
	return new Promise<{code:number|null;out:string;err:string}>((resolve,reject)=>{
		const p=spawn(process.execPath,["--import","tsx","--input-type=module","-e",script,...args],{stdio:["ignore","pipe","pipe"]});
		let out='',err='';p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err+=d);p.on('error',reject);p.on('exit',code=>resolve({code,out,err}));
	});
}

describe("OIDC login",()=>{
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
		writeFileSync(profileFile,serializePersonaProfile({connection:{url:"https://world.example",db:"world"},identity:{role:"author",in_world_self:"0",credential:{kind:"env_var",name:"OLD_TOKEN"}},defaults:{mode:"passive"}}));
		const first=await cli(root,["login","--profile","existing","--issuer",p.settings.issuer,"--client-id","public-cli","--audience",p.settings.resource,"--no-browser"]);
		expect(first.code).toBe(0);
		const profile=loadProfileFromDisk(profileFile);
		expect(profile).toMatchObject({connection:{url:"https://world.example",db:"world"},identity:{role:"author",in_world_self:"0",credential:{kind:"file"}},defaults:{mode:"passive"}});
		const again=await cli(root,["login","--profile","existing","--no-browser"]);expect(again.code).toBe(0);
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
	it("falls back only when device metadata is absent and completes loopback PKCE",async()=>{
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
	it("requires explicit provider settings and prints text by default",async()=>{
		const missing=await cli(scratch(),["login","--no-browser"]);expect(missing.code).not.toBe(0);expect(missing.out+missing.err).toContain("--client-id");
		const p=await provider();const result=await cli(scratch(),["login","--issuer",p.settings.issuer,"--client-id","public-cli","--audience",p.settings.resource,"--no-browser"]);
		expect(result.code).toBe(0);expect(()=>JSON.parse(result.out)).toThrow();expect(result.out).toContain("person");
	});
});
