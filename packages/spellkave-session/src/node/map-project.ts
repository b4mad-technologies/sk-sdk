import { Worker } from "node:worker_threads";
import type { MapProjectionPort, MapProjection } from "../map-projector";

/** A short-lived worker per coalesced build. The core admits at most two builds process-wide.
 * Packed workers use plain Node ESM; workspace sources need the development loader. */
export const projectMapInWorker: MapProjectionPort = (input, stamp, signal) => new Promise((resolve, reject) => {
	if (signal.aborted) { reject(new Error("Map projection cancelled")); return; }
	const worker = new Worker(new URL("./map-worker.mjs", import.meta.url), {
		workerData: { input, stamp },
		...(import.meta.url.endsWith(".ts") ? { execArgv: ["--import", "tsx"] } : {}),
	});
	let settled = false;
	function finish(error?: Error, result?: MapProjection) {
		if (settled) return;
		settled = true;
		signal.removeEventListener("abort", abort);
		// Resolve only after termination: capacity counts running workers, including cancellation.
		void worker.terminate().then(() => error ? reject(error) : resolve(result!), reject);
	}
	const abort = () => finish(new Error("Map projection cancelled"));
	signal.addEventListener("abort", abort, { once: true });
	worker.once("message", (result: MapProjection) => finish(undefined, result));
	worker.once("error", (error) => finish(error));
	worker.once("exit", () => { if (!settled) finish(new Error("Map worker exited without an export")); });
});
