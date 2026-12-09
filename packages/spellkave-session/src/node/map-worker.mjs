// Emitted by tsc alongside map-project; never imported by the browser barrel.
import { parentPort, workerData } from "node:worker_threads";
import { exportWorld } from "@spellkave/world-map";
const { doc, backdrops, manifest } = exportWorld(workerData.input, workerData.stamp);
parentPort.postMessage({ doc, backdrops, manifest });
