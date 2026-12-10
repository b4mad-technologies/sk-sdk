import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";
const spawn = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ spawn }));
vi.mock("node:fs", () => ({ existsSync: () => true }));
import { nodeAuthoringPreparation } from "../authoring-prepare-node.ts";
import { prepareAuthoring } from "../authoring-prepare.ts";

it("captures both diagnostic streams and waits for close after an abort error without executing a command", async () => {
	const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() });
	spawn.mockReturnValue(child);
	const controller = new AbortController(), progress = vi.fn();
	const running = prepareAuthoring(nodeAuthoringPreparation, controller.signal, progress);
	let settled = false; const observed = running.then(() => { settled = true; }, error => { settled = true; throw error; });
	const rejected = expect(observed).rejects.toThrow("fake abort");
	child.stdout.emit("data", Buffer.from("Generated\n")); child.stderr.emit("data", Buffer.from("Reviewed\n"));
	expect(progress.mock.calls.map(call => call[0])).toEqual([{ stream: "stdout", message: "Generated" }, { stream: "stderr", message: "Reviewed" }]);
	controller.abort(); child.emit("error", new Error("fake abort")); await Promise.resolve();
	expect(settled).toBe(false); child.emit("close", 1); await rejected;
	expect(spawn).toHaveBeenCalledWith(process.execPath, expect.any(Array), expect.objectContaining({ signal: controller.signal, stdio: ["ignore", "pipe", "pipe"] }));
});
