import { readFileSync } from "node:fs";
import { sdkNpmCiVersion } from "./lib/sdk-npm-version.mjs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
console.log(sdkNpmCiVersion(version, process.env));
