// Source runtime matches the session daemon; never imported by the browser barrel.
import { parentPort, workerData } from "node:worker_threads";
import { tsImport } from "tsx/esm/api";
const { exportWorld } = await tsImport("@spellkave/world-map", import.meta.url);
const { doc, backdrops, manifest } = exportWorld(workerData.input, workerData.stamp);
parentPort.postMessage({ doc, backdrops, manifest });
