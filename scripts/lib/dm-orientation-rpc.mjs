import { spawn } from "node:child_process";

// Pi 1.9 RPC: keep one process, await agent_settled (including retries), then sample
// get_session_stats.contextUsage. Never retain prompts, results or provider errors.
export function openPi(binary, args, options, onEvent) {
  const child = spawn(binary, args, { ...options, stdio: ["pipe", "pipe", "ignore"] });
  const pending = new Map();
  let serial = 0;
  let buffered = "";
  let failed;
  let settled;
  function fail(error) {
    failed = error;
    for (const request of pending.values()) request.reject(error);
    pending.clear();
    settled?.reject(error);
  }
  child.on("error", () => fail(new Error("Cannot start pi; check the installed pi binary")));
  child.on("exit", () => fail(new Error("Pi exited before the benchmark completed")));
  child.stdin.on("error", () => fail(new Error("Pi RPC input closed")));
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", chunk => {
    buffered += chunk;
    let end;
    while ((end = buffered.indexOf("\n")) !== -1) {
      const line = buffered.slice(0, end).replace(/\r$/, "");
      buffered = buffered.slice(end + 1);
      if (!line) continue;
      try {
        const event = JSON.parse(line);
        if (event.type === "response") {
          const request = pending.get(event.id);
          pending.delete(event.id);
          if (event.success) request?.resolve(event.data);
          else request?.reject(new Error(`Pi RPC ${request?.type ?? "command"} failed; check model credentials and pi configuration`));
        } else {
          onEvent(event);
          if (event.type === "extension_ui_request") throw new Error("Pi requested interactive UI; benchmark stopped");
          if (event.type === "extension_error") throw new Error("Pi extension failed; check local world setup");
          if (event.type === "agent_settled") {
            if (event.aborted) settled?.reject(new Error("Pi run aborted"));
            else settled?.resolve();
          }
        }
      } catch (error) { fail(error instanceof SyntaxError ? new Error("Invalid pi RPC JSONL") : error); }
    }
  });
  async function request(type, fields = {}) {
    if (failed) throw failed;
    const id = String(++serial);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Pi RPC ${type} timed out`)); }, 30_000);
      pending.set(id, { type, resolve: value => { clearTimeout(timer); resolve(value); },
        reject: error => { clearTimeout(timer); reject(error); } });
      child.stdin.write(`${JSON.stringify({ id, type, ...fields })}\n`);
    });
  }
  return {
    request,
    async prompt(message) {
      let timer;
      // Install before sending: even an immediate settled event cannot be lost.
      const done = new Promise((resolve, reject) => {
        settled = { resolve, reject };
        timer = setTimeout(() => reject(new Error("Pi answer timed out after 10 minutes")), 600_000);
      });
      // Attach rejection handler immediately, including while prompt acceptance is pending.
      done.catch(() => {});
      try {
        const accepted = await request("prompt", { message });
        if (accepted?.disposition === "handled") throw new Error("Pi handled the prompt without a model run");
        await done;
      } finally { clearTimeout(timer); settled = undefined; }
    },
    async close() {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
      await new Promise(resolve => {
        const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
        child.once("exit", () => { clearTimeout(timer); resolve(); });
        child.kill("SIGTERM");
      });
    },
  };
}
