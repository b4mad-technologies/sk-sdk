import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  feedbackAppSettings,
  gatewayEnvironment,
  localEnvironment,
  LOCAL_PROFILE_OPTION,
  LOCAL_TOOL_LOADING_OPTION,
} from "../../packages/spellkave-player-mcp/src/program-config.ts";
import { osmResources, programRoutes, tilesResources } from "../../packages/spellkave-player-mcp/src/program-routes.ts";
import {
  docsMcpToolDescriptor,
  playerMcpGatewayToolDescriptors,
} from "../../packages/spellkave-player-mcp/src/tools.ts";
import { TOOL_LOADER } from "../../packages/spellkave-tool-contracts/src/tool-loading.ts";
import {
  RUN_EVENTS_ENV,
  RUN_EVENTS_MODES,
  RUN_EVENTS_OTLP_ENDPOINT_ENV,
} from "../../packages/spellkave-host/src/node/observability.ts";

const environmentRows = (settings) => Object.values(settings).map(({ name, description }) =>
  `| \`${name}\` | ${description} |`);

export const programDetails = {
  "@spellkave/cli": {
    sources: "",
    lines: ["## Commands", "", "- [Command, flag and environment reference](cli/commands.md)", ""],
  },
  "@spellkave/player-mcp": {
    sources: ", packages/spellkave-player-mcp/src/program-config.ts, packages/spellkave-player-mcp/src/program-routes.ts, packages/spellkave-player-mcp/src/tools.ts and packages/spellkave-host/src/node/observability.ts",
    lines: [
      "Every binary accepts `--help` without configuration, a listener or a world connection.", "",
      "## Served tools", "",
      "The HTTP gateway and local stdio server project the session's tool roster. See the [player and DM tools](player-tools.md) for gameplay contracts. The roster follows the session's admitted authority.", "",
      "Both transports also register these supplemental tools:", "",
      `- \`${docsMcpToolDescriptor("author").name}\` — ${docsMcpToolDescriptor("author").title} for a session whose roster holds it (AUTHOR), ${docsMcpToolDescriptor("player").title} with only the player pages for any other roster or none. A hosted docs call is answered without asking for the roster, so it still reads every page.`,
      ...playerMcpGatewayToolDescriptors.map(({ name, title }) =>
        `- \`${name}\` — ${title}`), "",
      `The local stdio server in \`on-demand\` tool loading also registers \`${TOOL_LOADER.name}\` (${TOOL_LOADER.label}) for an AUTHOR roster. The HTTP gateway always lists every tool.`, "",
      "## HTTP endpoints", "",
      "Map and OSM reads use the authenticated caller through session map ports. There is no operator-token map configuration. Account and Admin `/v1/*` routes are not served here.", "",
      "| Path | Purpose |", "| --- | --- |",
      ...Object.values(programRoutes).map(({ path, description }) => `| \`${path}\` | ${description} |`), "",
      "### OSM resources", "",
      ...osmResources.map((path) => "- \`" + path + "\`"), "",
      "### World map resources", "",
      ...tilesResources.map((path) => "- \`" + path + "\`"), "",
      "## HTTP gateway environment", "",
      "| Variable | Purpose |", "| --- | --- |",
      ...environmentRows(gatewayEnvironment),
      `| \`${RUN_EVENTS_ENV}\` | Run-event output mode. Values: ${RUN_EVENTS_MODES.map((mode) => "\`" + mode + "\`").join(", ")}. |`,
      `| \`${RUN_EVENTS_OTLP_ENDPOINT_ENV}\` | Destination for the OTLP run-event logs projection. |`, "",
      "### Feedback app file", "",
      "| Key | Purpose |", "| --- | --- |",
      ...environmentRows(feedbackAppSettings), "",
      "## Local stdio configuration", "",
      `\`${LOCAL_PROFILE_OPTION.flag} <name>\` — ${LOCAL_PROFILE_OPTION.description}`, "",
      `\`${LOCAL_TOOL_LOADING_OPTION.flag} <mode>\` — ${LOCAL_TOOL_LOADING_OPTION.description}`, "",
      "| Variable | Purpose |", "| --- | --- |",
      ...environmentRows(localEnvironment), "",
      "## Health probe configuration", "",
      `The probe uses \`${gatewayEnvironment.canonicalOrigin.name}\` for the HTTP Host header and \`${gatewayEnvironment.listenHost.name}\` and \`${gatewayEnvironment.listenPort.name}\` for the connection.`, "",
    ],
  },
};

export function binaryReference(root, manifest) {
  const relativeBins = typeof manifest.bin === "string"
    ? { [manifest.name.split("/").at(-1)]: manifest.bin }
    : manifest.bin;
  return Object.entries(relativeBins ?? {}).map(([binary, launcher]) => {
    const path = manifest.directory + "/" + launcher.replace(/^\.\//, "");
    const source = readFileSync(join(root, path), "utf8");
    const summary = source.match(/^\/\/ Program reference: (.+)$/m)?.[1];
    if (!summary) throw new Error(`Missing program reference summary in ${path}`);
    return `| \`${binary}\` | [\`${launcher}\`](../../${path}) | ${summary} |`;
  });
}
