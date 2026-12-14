import { fork, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { inspectManifest } from "@spellkave/world-manifest";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { createAuthorFacingBoundTools, type AuthorWorkspace } from "../../authoring.ts";
import { createFileAuthorWorkspace } from "../workspace.ts";
import { withWorkspaceMutex } from "../../workspace-write-lock.ts";

const dirs: string[] = [];
const children: ChildProcess[] = [];
afterEach(() => {
	vi.restoreAllMocks();
	for (const child of children.splice(0)) if (child.exitCode === null) child.kill();
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function directory() { const dir = mkdtempSync(join(tmpdir(), "sk-write-lock-")); dirs.push(dir); return dir; }
function write(workspace: AuthorWorkspace, id: string) {
	const tool = createAuthorFacingBoundTools({ workspace }, {
		host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
	}).find(tool => tool.name === "spellkave_write_rows")!;
	return tool.execute(id, { bundle: "raceproof", kind: "coordinate_kind_definitions",
		rows: [{ coordinate_kind_id: `raceproof/${id}`, encoding: "GraphLocal", description: "" }] });
}
function ids(workspace: AuthorWorkspace) {
	const rows = inspectManifest(workspace.readToml()!).manifest.coordinate_kind_definitions as { coordinate_kind_id: string }[];
	return rows.map(row => row.coordinate_kind_id).sort();
}

it.each([false, true])("retains every acknowledged process write (stale lock: %s)", async hasStaleLock => {
	const dir = directory();
	if (hasStaleLock) {
		const exited = spawnSync(process.execPath, ["-e", ""]);
		writeFileSync(join(dir, "manifest.toml.lock"), JSON.stringify({ pid: exited.pid, hostname: hostname(), timestamp: Date.now() }));
	}
	const workers = Array.from({ length: 4 }, (_, i) => {
		const child = fork(fileURLToPath(new URL("./workspace-write-worker.ts", import.meta.url)), [dir, String(i)], {
			execArgv: ["--import", "tsx"], stdio: ["ignore", "ignore", "pipe", "ipc"],
		});
		children.push(child);
		let errors = "";
		child.stderr!.on("data", data => { errors += data; });
		const ready = once(child, "message");
		const exit = once(child, "exit").then(([code]) => { expect(code, errors).toBe(0); });
		return { child, ready, exit };
	});
	await Promise.all(workers.map(worker => worker.ready));
	const results = workers.map(({ child }) => once(child, "message"));
	for (const { child } of workers) child.send("go");
	for (const [result] of await Promise.all(results)) expect(result).toMatchObject({ details: { ok: true } });
	await Promise.all(workers.map(worker => worker.exit));
	expect(ids(createFileAuthorWorkspace(dir))).toEqual(["raceproof/0", "raceproof/1", "raceproof/2", "raceproof/3"]);
	expect(readdirSync(dir)).toEqual(["manifest.toml"]);
}, 30_000);

it.each([false, true])("serializes parallel host calls (distinct workspace objects: %s)", async separate => {
	const dir = directory(), workspace = createFileAuthorWorkspace(dir);
	const results = await Promise.all(["a", "b", "c", "d"].map(id => write(separate ? createFileAuthorWorkspace(dir) : workspace, id)));
	for (const result of results) expect(result).toMatchObject({ details: { ok: true } });
	expect(ids(workspace)).toEqual(["raceproof/a", "raceproof/b", "raceproof/c", "raceproof/d"]);
});

it("serializes parallel writes to a hosted in-memory workspace", async () => {
	let toml: string | null = null;
	const workspace = { readToml: () => toml, writeToml: (next: string) => { toml = next; return "memory"; } };
	for (const result of await Promise.all(["a", "b", "c", "d"].map(id => write(workspace, id)))) expect(result).toMatchObject({ details: { ok: true } });
	expect(ids(workspace)).toEqual(["raceproof/a", "raceproof/b", "raceproof/c", "raceproof/d"]);
});

it.each([hostname(), "another-host"])("refuses a live holder on %s and leaves the workspace unchanged", async host => {
	const dir = directory(), workspace = createFileAuthorWorkspace(dir, { timeoutMs: 60 });
	await write(workspace, "before");
	const before = workspace.readToml(), lock = join(dir, "manifest.toml.lock");
	writeFileSync(lock, JSON.stringify({ pid: process.pid, hostname: host, timestamp: Date.now() }));
	const result = await write(workspace, "refused");
	const message = `Scratch workspace write refused: another writer holds the lock '${lock}'. Timed out waiting for exclusive access; nothing was written.`;
	expect(result).toMatchObject({ details: { ok: false, message }, content: [{ type: "text", text: message }] });
	expect(workspace.readToml()).toBe(before);
	expect(readFileSync(lock, "utf8")).toContain(host);
});

it("takes over a dead local holder", async () => {
	const dir = directory(), workspace = createFileAuthorWorkspace(dir);
	// Use the PID of a child that has actually exited, rather than guessing an unused PID.
	const child = fork(fileURLToPath(new URL("./workspace-write-worker.ts", import.meta.url)), [dir, "unused"], { execArgv: ["--import", "tsx"], stdio: ["ignore", "ignore", "ignore", "ipc"] });
	children.push(child);
	await once(child, "message");
	const exited = once(child, "exit"); child.kill(); await exited;
	writeFileSync(join(dir, "manifest.toml.lock"), JSON.stringify({ pid: child.pid, hostname: hostname(), timestamp: Date.now() }));
	expect(await write(workspace, "retained")).toMatchObject({ details: { ok: true } });
	expect(ids(workspace)).toEqual(["raceproof/retained"]);
	expect(readdirSync(dir)).toEqual(["manifest.toml"]);
}, 15_000);

it("bounds in-process waiting and releases the queue after refusal", async () => {
	const key = {}, lock = "test workspace";
	let release!: () => void;
	const first = withWorkspaceMutex(key, lock, () => new Promise<void>(resolve => { release = resolve; }));
	await expect(withWorkspaceMutex(key, lock, async () => { throw new Error("must not run"); }, 20)).rejects.toThrow("nothing was written");
	release(); await first;
	expect(await withWorkspaceMutex(key, lock, async () => "next")).toBe("next");
});

it("takes over an old foreign lock and releases the lock on operation failure", async () => {
	const dir = directory(), workspace = createFileAuthorWorkspace(dir);
	const lock = join(dir, "manifest.toml.lock");
	writeFileSync(lock, JSON.stringify({ pid: 1, hostname: "another-host", timestamp: 0 }));
	utimesSync(lock, new Date(0), new Date(0));
	expect(await write(workspace, "retained")).toMatchObject({ details: { ok: true } });
	await expect(workspace.withWriteLock!(async () => { throw new Error("simulated failure"); })).rejects.toThrow("simulated failure");
	expect(readdirSync(dir)).toEqual(["manifest.toml"]);
	expect(ids(workspace)).toEqual(["raceproof/retained"]);
});

it("prevents an expired owner from committing over a successor's acknowledged write", async () => {
	const dir = directory(), workspace = createFileAuthorWorkspace(dir);
	await write(workspace, "before");
	const child = fork(fileURLToPath(new URL("./workspace-write-worker.ts", import.meta.url)), [dir, "expired-owner"], {
		execArgv: ["--import", "tsx"], stdio: ["ignore", "ignore", "pipe", "ipc"],
	});
	children.push(child);
	const exited = once(child, "exit");
	await once(child, "message");
	const lock = join(dir, "manifest.toml.lock");
	utimesSync(lock, new Date(0), new Date(0));
	expect(await write(workspace, "successor")).toMatchObject({ details: { ok: true } });
	const result = once(child, "message"); child.send("resume");
	expect((await result)[0]).toMatchObject({ ok: false, error: expect.stringContaining("write refused") });
	expect((await exited)[0]).toBe(0);
	expect(ids(workspace)).toEqual(["raceproof/before", "raceproof/successor"]);
	expect(readdirSync(dir)).toEqual(["manifest.toml"]);
}, 15_000);

it("reclaims an abandoned gate after 60 seconds and reports its exact path", async () => {
	const dir = directory(), workspace = createFileAuthorWorkspace(dir);
	const gate = join(dir, "manifest.toml.lock.reclaim");
	writeFileSync(gate, JSON.stringify({ pid: process.pid, hostname: hostname(), timestamp: Date.now() - 61_000 }));
	const old = new Date(Date.now() - 61_000); utimesSync(gate, old, old);
	const notice = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
	expect(await write(workspace, "retained")).toMatchObject({ details: { ok: true } });
	expect(notice).toHaveBeenCalledWith(`Cleared stale scratch workspace gate '${gate}' (older than 60 seconds).`, { code: "SK_STALE_WORKSPACE_GATE" });
	expect(ids(workspace)).toEqual(["raceproof/retained"]);
	expect(readdirSync(dir)).toEqual(["manifest.toml"]);
});

it("names a held gate in its refusal and explains safe cleanup without writing", async () => {
	const dir = directory(), workspace = createFileAuthorWorkspace(dir, { timeoutMs: 60 });
	await write(workspace, "before");
	const before = workspace.readToml(), gate = join(dir, "manifest.toml.lock.reclaim");
	writeFileSync(gate, JSON.stringify({ pid: process.pid, hostname: hostname(), timestamp: Date.now() }));
	expect(await write(workspace, "refused")).toMatchObject({ details: { ok: false, code: "workspace_locked",
		message: `Scratch workspace write refused: another writer holds the lock '${gate}'. Timed out waiting for exclusive access; nothing was written. It is safe to delete this gate file if no sk writer is running.`,
	} });
	expect(workspace.readToml()).toBe(before);
	expect(readdirSync(dir).sort()).toEqual(["manifest.toml", "manifest.toml.lock.reclaim"]);
});
