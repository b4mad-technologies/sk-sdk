#!/usr/bin/env node
// Manual only. Do not invoke from CI, tests, or recording/replay suites.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { baseline, humanTable, questions, skErrorMessages, summarizeMetrics } from "./lib/dm-orientation-result.mjs";
import { openPi } from "./lib/dm-orientation-rpc.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({ options: {
  model: { type: "string" }, output: { type: "string" }, help: { type: "boolean" },
  preflight: { type: "boolean" },
} });

async function main() {
  if (values.help) {
    console.log("Usage: direnv exec . node --import tsx scripts/benchmark-dm-orientation.mjs (--model provider/id | --preflight) [--output result.json]\nRequires installed sk + registered local world plugin (SPELLKAVE_PLUGIN_MANIFEST) and SpacetimeDB/Rust tooling. Full benchmark also needs pi 1.9+ and model credentials in the environment. --preflight starts, publishes, wipes, verifies zero places and stops without pi or a model. Manual only.");
    return;
  }
  if (process.env.CI) throw new Error("This benchmark is manual and must not run in CI");
  if (!values.preflight && !values.model?.includes("/")) throw new Error("Pass --model provider/id or --preflight");
  const manifest = process.env.SPELLKAVE_PLUGIN_MANIFEST;
  if (!manifest) throw new Error("Missing SPELLKAVE_PLUGIN_MANIFEST: select the already registered world plugin manifest; see the local-world setup docs");

  const temporary = mkdtempSync(join(tmpdir(), "sk-dm-benchmark-"));
  const env = { ...process.env };
  // Eliminate inherited world/profile/pool/root overrides before lifecycle commands.
  for (const key of Object.keys(env)) if (key.startsWith("SPELLKAVE_") || key.startsWith("SK_")) delete env[key];
  Object.assign(env, {
    SPELLKAVE_HOME: join(temporary, "sk"),
    SPELLKAVE_PLUGIN_MANIFEST: resolve(manifest),
    SPELLKAVE_WORLD_ROOT: join(temporary, "worlds"),
    SPELLKAVE_WORLD_BACKEND: "local",
    XDG_CONFIG_HOME: join(temporary, "config"), XDG_STATE_HOME: join(temporary, "state"),
    XDG_CACHE_HOME: join(temporary, "cache"),
    PI_CODING_AGENT_DIR: join(temporary, "pi"), PI_OFFLINE: "1",
  });
  for (const path of [env.SPELLKAVE_HOME, env.XDG_CONFIG_HOME, env.XDG_STATE_HOME,
    env.XDG_CACHE_HOME, env.PI_CODING_AGENT_DIR]) mkdirSync(path, { mode: 0o700 });
  // Keep the installed SpacetimeDB runtime discoverable under the inherited data
  // home. Spellkave and pi use their own isolated directories above.
  // No shell interpolation or raw argv/stderr; only structured CLI error messages.
  let interrupted = false;
  function command(binary, args, cwd = temporary) {
    if (interrupted && !(args[0] === "world" && args[1] === "stop")) throw new Error("Benchmark interrupted");
    const result = spawnSync(binary, args, { cwd, env, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
    if (result.status !== 0) {
      const messages = binary === "sk" ? skErrorMessages(result.stdout ?? "") : [];
      throw new Error(`${binary === "sk" ? `sk ${args.slice(0, 2).join(" ")}` : binary} failed${messages.length ? `:\n${messages.join("\n")}` : "; check the installed tooling and plugin prerequisites"}`);
    }
    return result.stdout.trim();
  }
  const name = `dm-bench-${Date.now().toString(36)}`;
  let startAttempted = false;
  let pi;
  let stopped = false;
  const interrupt = () => { interrupted = true; void pi?.close(); };
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  try {
    command("sk", ["plugin", "list"]);
    command("sk", ["help", "config"]);
    command("sk", ["help", "world"]);
    const repoCommit = command("git", ["rev-parse", "HEAD"], root);
    const dirty = Boolean(command("git", ["status", "--porcelain"], root));
    const bindingsVersion = JSON.parse(readFileSync(join(root, "packages/spellkave-world-client/package.json"), "utf8")).dependencies["@spellkave/bindings"];
    console.error("Starting, publishing and wiping an isolated local benchmark world...");
    startAttempted = true;
    command("sk", ["world", "start", name, "--backend", "local"]);
    command("sk", ["world", "publish", name]);
    command("sk", ["world", "wipe", name, "--confirm", name]);
    const { resolvePiProfile, assertLocalPublisherTarget } = await import("../packages/spellkave-host/src/pi-tools/profile.ts");
    const profile = resolvePiProfile("AUTHOR", `world-${name}`, env);
    assertLocalPublisherTarget(profile.url);
    if (profile.db !== `${name}-world`) throw new Error("Unexpected benchmark database; refusing query");
    async function placeCount() {
      let response;
      try {
        response = await fetch(`${profile.url.replace(/\/$/, "")}/v1/database/${encodeURIComponent(profile.db)}/sql`, {
          method: "POST", headers: { Authorization: `Bearer ${profile.token}`, "Content-Type": "text/plain" },
          body: "SELECT node_id FROM place_node", signal: AbortSignal.timeout(30_000), redirect: "error",
        });
      } catch { throw new Error("Local place verification request failed"); }
      if (!response.ok) throw new Error("Local place verification query failed");
      const tables = await response.json();
      if (!Array.isArray(tables) || tables.length !== 1 || !Array.isArray(tables[0]?.rows)) throw new Error("Unexpected local SQL result");
      return tables[0].rows.length;
    }
    if (await placeCount() !== 0) throw new Error("Wiped world still contains places; refusing benchmark");
    function output(result, table) {
      const json = `${JSON.stringify(result, null, 2)}\n`;
      if (values.output) writeFileSync(resolve(values.output), json, { mode: 0o600, flag: "wx" });
      else process.stdout.write(json);
      console.error(table);
    }
    if (values.preflight) {
      command("sk", ["world", "stop", name]);
      stopped = true;
      output({ format: "dm-orientation-preflight/v1", date: new Date().toISOString(),
        repoCommit, dirty, bindingsVersion, modelCalled: false,
        world: { backend: "local", started: true, published: true, wiped: true,
          placeCount: 0, verification: "SELECT node_id FROM place_node", stopped: true },
      }, "Preflight: start / publish / wipe / zero-place query / stop passed; no model called.");
      return;
    }
    const piBinary = process.env.SK_PI_BINARY || "pi";
    const piVersion = command(piBinary, ["--version"]);
    const extension = createRequire(join(root, "packages/spellkave-cli/package.json")).resolve("@spellkave/host/pi-tools/dm");
    const metrics = join(temporary, "metrics.jsonl");
    writeFileSync(metrics, "", { mode: 0o600 });
    let toolCalls = 0;
    let modelFailed = false;
    let compacted = false;
    const loaders = [];
    pi = openPi(piBinary, ["--mode", "rpc", "--no-session", "--agent-dir", env.PI_CODING_AGENT_DIR,
      "-e", extension, "--sk-profile", `world-${name}`, "--sk-local-publisher",
      "--sk-tool-loading", "on-demand", "--sk-metrics", metrics,
      "--no-approve", "--no-builtin-tools", "--no-extensions", "--no-mcp", "--no-skills",
      "--no-context-files", "--no-prompt-templates", "--tools", "spellkave_*", "--model", values.model,
    ], { cwd: temporary, env }, event => {
      if (event.type === "tool_execution_start") toolCalls++;
      if (event.type === "message_end" && event.message?.role === "assistant") {
        modelFailed = ["error", "aborted"].includes(event.message.stopReason);
      }
      if (event.type === "auto_compaction_start") compacted = true;
      // The loader is extension-owned and outside the adapter's metrics writer.
      // Use exactly the adapter's {content, details} envelope and JS character count.
      if (event.type === "tool_execution_end" && event.toolName === "spellkave_load_tools") {
        loaders.push({ format: "dm-benchmark-loader/v1", result: { characters: JSON.stringify({
          content: event.result?.content, details: event.result?.details,
        }).length } });
      }
    });
    const state = await pi.request("get_state");
    if (!state?.model?.id || !state.model.provider) throw new Error("Pi did not report a resolved model");
    const date = new Date().toISOString();
    for (const question of questions) {
      toolCalls = 0;
      modelFailed = false;
      await pi.prompt(question);
      if (modelFailed) throw new Error("Model answer failed; check environment model credentials and provider readiness");
      const stats = await pi.request("get_session_stats");
      for (const loader of loaders.splice(0)) appendFileSync(metrics, `${JSON.stringify(loader)}\n`);
      appendFileSync(metrics, `${JSON.stringify({ format: "dm-benchmark-answer/v1", question,
        contextTokens: stats?.contextUsage?.tokens, toolCalls })}\n`);
      // No owner pause: send the next question immediately in the same process/session.
    }
    await pi.close();
    pi = undefined;
    const count = await placeCount();
    const result = {
      format: "dm-orientation-benchmark/v1", date, repoCommit, dirty, bindingsVersion,
      model: { provider: state.model.provider, id: state.model.id, thinkingLevel: state.thinkingLevel },
      piVersion, toolLoading: "on-demand", compacted,
      contextMeasurement: "Pi get_session_stats.contextUsage.tokens after each settled answer (context estimate, not cumulative billing)",
      questions: summarizeMetrics(readFileSync(metrics, "utf8")),
      world: { backend: "local", placeLive: count > 0, placeCount: count, verification: "SELECT node_id FROM place_node" },
      baseline,
    };
    command("sk", ["world", "stop", name]);
    stopped = true;
    output(result, humanTable(result));
  } finally {
    await pi?.close();
    if (startAttempted && !stopped) {
      try { command("sk", ["world", "stop", name]); stopped = true; }
      catch (error) {
        console.error(error.message);
        console.error(`Could not stop the benchmark world; retained private state at ${temporary}. Stop through the world plugin using this isolated root.`);
      }
    }
    // Never remove state for a node whose ownership/exit could not be verified.
    if (!startAttempted || stopped) rmSync(temporary, { recursive: true, force: true });
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
