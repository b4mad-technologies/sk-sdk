import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
const run = promisify(execFile);

/** Actual installed entry points, private disposable profiles, loopback grants
 * and explicit world doubles. No external accounts, world or keepalive. */
export async function checkPackedOidc(consumer, kind) {
 const started = performance.now();
 let issuer, grants = 0, attempts = 0, worldRequests = 0, denied = false;
 let resource;
 const jwt = exp => "e30." + Buffer.from(JSON.stringify({ iss: issuer, sub: "packed-person", aud: resource, exp })).toString("base64url") + ".signature";
 const server = createServer(async (req, res) => {
  res.setHeader("content-type", "application/json");
  if (req.url.startsWith("/.well-known/")) return res.end(JSON.stringify({ issuer, token_endpoint: issuer + "/token" }));
  if (req.url !== "/token") { worldRequests++; res.statusCode = 503; return res.end('{"error":"offline world fixture"}'); }
  let raw = ""; for await (const chunk of req) raw += chunk;
  const form = new URLSearchParams(raw);
  assert.equal(form.get("grant_type"), "refresh_token");
  assert.ok(form.get("refresh_token") === "packed-refresh-" + grants, "grant must use the current private rotation");
  assert.equal(form.get("resource"), resource);
  attempts++;
  if (denied) { res.statusCode = 400; return res.end('{"error":"invalid_grant"}'); }
  grants++;
  res.end(JSON.stringify({ access_token: jwt(Math.floor(Date.now()/1000) + 600), refresh_token: "packed-refresh-" + grants }));
 });
 server.on("upgrade", (_req, socket) => { worldRequests++; socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"); });
 await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
 issuer = "http://127.0.0.1:" + server.address().port;
 resource = issuer;
 const home = join(consumer, "private-oidc"), path = join(home, "state/personas/default/oidc.json");
 mkdirSync(join(home, "state/personas/default"), { recursive: true, mode: 0o700 });
 mkdirSync(join(home, "config/profiles"), { recursive: true, mode: 0o700 });
 const manifest = join(home, "plugins.json"); writeFileSync(manifest, '{"sk":{"plugins":[]}}');
 const fixture = join(consumer, "oidc-profile-fixture.mjs");
 writeFileSync(fixture, readFileSync(new URL("./packed-oidc-profile-fixture.mjs", import.meta.url)));
 // No inherited login, environment-token, plugin, npm or Node loader settings.
 const env = { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home,"config"), XDG_STATE_HOME: join(home,"state"),
  XDG_CACHE_HOME: join(home,"cache"), SPELLKAVE_HOME: home, SPELLKAVE_PLUGIN_MANIFEST: manifest,
  NODE_OPTIONS: "", NODE_PATH: "", SPELLKAVE_NO_UPDATE_CHECK: "1" };
 const profile = db => '[connection]\nurl=' + JSON.stringify(db ? resource : "") + '\ndb=' + JSON.stringify(db) +
  '\n[identity]\nin_world_self="7"\n[identity.credential]\nkind="file"\npath=' + JSON.stringify(path) +
  '\n[login]\nissuer=' + JSON.stringify(issuer) + '\nclient_id="public-packed-cli"\naudience=' + JSON.stringify(resource) + '\n';
 for (const [name, db] of [["default", ""], ["garden", "garden"]]) writeFileSync(join(home,"config/profiles",name+".toml"), profile(db), {mode:0o600});
 const profiles = ["default", "garden"].map(name => readFileSync(join(home,"config/profiles",name+".toml"),"utf8"));
 const seed = expired => {
  const expiry = Math.floor(Date.now()/1000) + (expired ? -25*60*60 : 600);
  writeFileSync(path, JSON.stringify({format:"spellkave-oidc-v1",issuer,client_id:"public-packed-cli",resource,
   access_token:jwt(expiry),refresh_token:"packed-refresh-"+grants,expires_at:expiry*1000}),{mode:0o600});
  return JSON.parse(readFileSync(path,"utf8"));
 };
 const invoke = async args => {
  try { return { ...(await run(process.execPath,args,{cwd:consumer,env,timeout:15_000})), code:0 }; }
  catch(error) { if(typeof error.code!=="number") throw error; return {code:error.code,stdout:error.stdout,stderr:error.stderr}; }
 };
 const privateOutput = (result, before) => {
  const after = JSON.parse(readFileSync(path,"utf8"));
  for(const secret of [before.access_token,before.refresh_token,after.access_token,after.refresh_token])
   assert.ok(!(result.stdout+result.stderr).includes(secret),"installed resolver must not print private credentials");
  assert.equal(statSync(path).mode & 0o777,0o600);
 };
 const renewed = (before, previousGrants) => {
  const after=JSON.parse(readFileSync(path,"utf8"));
  assert.equal(grants,previousGrants+1,"exactly one grant must rotate the shared credential");
  assert.ok(after.refresh_token === "packed-refresh-"+grants, "refresh token must rotate");
  assert.ok(after.expires_at>Date.now()); assert.ok(after.access_token !== before.access_token, "access token must renew");
 };
 try {
  const modes=kind==="world-client"?["sdk-sync","sdk-namespaced","sdk-async"]:
   kind==="programs"?["mcp-async","mcp-sync"]:["cli-world-list","cli-profiles"];
  if(kind==="world-client") assert.ok(existsSync(join(consumer,"node_modules/@spellkave/world-client/dist/core/oidc-refresh-worker.js")));
  for(const mode of modes) {
   const before=seed(true), previousGrants=grants;
   const result=await invoke([fixture,mode,path]);
   assert.equal(result.code,0,result.stderr); assert.equal(JSON.parse(result.stdout).ok,true);
   renewed(before,previousGrants); privateOutput(result,before);
   console.log("@spellkave/"+kind+": "+mode+" shared-credential refresh passed");
  }
  if(kind==="cli") {
   const bin=join(consumer,"node_modules/@spellkave/cli/bin/sk.js"), runtime=join(consumer,"node_modules/@spellkave/cli/runtime/sk.cjs");
   assert.ok(existsSync(join(consumer,"node_modules/@spellkave/cli/runtime/oidc-refresh-worker.mjs")));
   for(const entry of [bin,runtime]) {
    const before=seed(true), previousGrants=grants;
    const result=await invoke([entry,"--profile","garden","config","view","--format","json"]);
    assert.equal(result.code,0,result.stderr); const view=JSON.parse(result.stdout);
    assert.equal(view.credential,"resolved",view.error); renewed(before,previousGrants); privateOutput(result,before);
   }
   // The real bin reaches only the refusing loopback world. This checks its
   // production acquisition boundary separately from the successful world double.
   const query=[bin,"--format","json","--profile","garden","--live","query","--kind","place_nodes","--source","live"];
   for(const expired of [false,true]) {
    const before=seed(expired), previousGrants=grants, previousWorld=worldRequests;
    const result=await invoke(query);
    assert.notEqual(result.code,0,"the mock deliberately refuses world transport");
    assert.ok(worldRequests>previousWorld,"actual query must reach the loopback world after credential resolution");
    assert.ok(!(result.stdout+result.stderr).includes("OIDC credential refresh failed"));
    if(expired) renewed(before,previousGrants); else assert.equal(grants,previousGrants);
    privateOutput(result,before);
   }
   const before=seed(true), previousGrants=grants, previousAttempts=attempts;
   denied=true;
   const result=await invoke(query);
   assert.notEqual(result.code,0); assert.match(result.stdout+result.stderr,/sk login/);
   assert.equal(grants,previousGrants); assert.equal(attempts,previousAttempts+1);
   assert.ok(readFileSync(path,"utf8") === JSON.stringify(before), "rejected grant must preserve the private credential");
   privateOutput(result,before);
  }
  for(const [index,name] of ["default","garden"].entries()) assert.equal(readFileSync(join(home,"config/profiles",name+".toml"),"utf8"),profiles[index]);
  console.log("@spellkave/"+kind+": packed refresh parity across 25h simulated expiry, shared distinct profiles and safe failures passed ("+((performance.now()-started)/1000).toFixed(1)+"s)");
 } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
