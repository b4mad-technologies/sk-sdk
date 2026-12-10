import { cliEnvironment } from "../../packages/spellkave-cli/src/program-config.ts";
import { cliReference } from "../../packages/spellkave-cli/src/cli.ts";
import { generated, publicComment } from "./docs-reference.mjs";

function helpBlock(text) {
  text = publicComment(text);
  const ticks = Math.max(2, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));
  const fence = "`".repeat(ticks + 1);
  return [fence + "text", text, fence, ""];
}

export function cliReferencePage() {
  const { globalOptions, exitCodes, core, files, author, player } = cliReference();
  const group = (heading, topics) => [
    `## ${heading}`, "",
    ...topics.flatMap(({ title, lines }) => [`### \`sk ${title}\``, "", ...helpBlock(lines.join("\n"))]),
  ];

  return [
    "# sk command and flag reference", "",
    generated("the command registries, environment inventory, flag derivation, and help in packages/spellkave-cli/src"), "",
    "This static reference omits availability messages tied to local configuration. Registry tools accept their full name or the name without the `spellkave_` prefix. Use `sk tool <registry-name>` to select registry dispatch explicitly. Use `--json '<object>'` for a complete tool payload.", "",
    "[CLI program reference](../cli.md)", "",
    "## Environment", "",
    "Environment inputs for CLI calls and their connected session daemon. Each entry describes its resolution order. Daemon observability is captured at startup; stop and respawn the daemon to change those values.", "",
    "| Variable | Purpose |", "| --- | --- |",
    ...Object.values(cliEnvironment).map(({ name, description }) => `| \`${name}\` | ${description.replaceAll("|", "\\|")} |`), "",
    "## Global options", "",
    ...helpBlock(globalOptions),
    "## Exit codes", "",
    "| Code | Meaning |", "| --- | --- |",
    ...exitCodes.map(([code, meaning]) => `| \`${code}\` | ${meaning} |`), "",
    "## Plugins", "",
    "Plugin groups and their flags depend on the active manifest's `sk.plugins`. Register a manifest with `sk config set --global plugins.manifest /absolute/path/to/package.json`. The environment override wins over project config, global config, and the CLI manifest. Run `sk plugin list` to see the effective manifest path, source, loaded groups, contract versions and compatibility warnings, and `sk help <group> <verb>` for their flags. See the [plugin API](../cli-plugin/index.md).", "",
    ...group("Core commands", core),
    ...group("File commands and packaged metadata", files),
    ...group("Author registry", author),
    ...group("Player registry", player),
  ].join("\n");
}
