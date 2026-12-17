import { readFileSync } from "node:fs";
import { join } from "node:path";

/** What a `tutorial_requires` token means: what must exist before step one. */
export const TUTORIAL_REQUIREMENTS = {
  sk: "The sk CLI is installed.",
  "first-meal": "The reader has completed First Life chapter 1, including Shaded Shallow.",
  currents: "The Cell can swim between the Pool and both neighbours.",
  "food-particles": "The Cell has eaten two flecks and returned to the Pool.",
  sensing: "The Cell has Smell and the world includes the Violet fleck.",
  "published-world": "A published empty world and its author profile are provided by the runner; the reader does not start a world.",
  pi: "pi is installed.",
  "pi-model": "pi has a model configured and authenticated.",
  "world-backend": "An operator-provided hosted world, its URL and database name, and an account assigned as owner.",
};

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Minimal reader for flat front matter: `key: value` and `key: [a, b]` lines.
 * Nested maps and block lists are refused. To be merged with the shared page
 * front matter parser.
 */
function readFlatFrontMatter(block) {
  const fields = {};
  for (const line of block.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const entry = /^([a-z][a-z0-9_]*):\s+(\S.*?)\s*$/.exec(line);
    if (!entry) throw new Error(`front matter line is not a flat "key: value": ${JSON.stringify(line)}`);
    const [, key, value] = entry;
    if (Object.hasOwn(fields, key)) throw new Error(`front matter repeats ${key}`);
    const list = /^\[(.*)\]$/.exec(value);
    fields[key] = list ? list[1].split(",").map((item) => item.trim()).filter(Boolean) : value;
  }
  return fields;
}

/**
 * Checks every page that declares `kind: tutorial`, and that each tutorial id
 * known to `sk tutorial check` has its page, so a page cannot drop out unnoticed.
 */
export function checkTutorials(root, pages, knownIds) {
  const problems = [];
  const declared = new Map();
  for (const file of pages) {
    const block = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(readFileSync(join(root, file), "utf8"))?.[1];
    // Other pages keep their own front matter shapes.
    if (block === undefined || !/^(?:kind:\s*tutorial\s*$|tutorial[_:])/m.test(block)) continue;
    const report = (message) => problems.push(`${file}: ${message}`);
    let fields;
    try {
      fields = readFlatFrontMatter(block);
    } catch (error) {
      report(error.message);
      continue;
    }
    if (fields.kind !== "tutorial") report("tutorial keys need kind: tutorial");
    for (const key of ["title", "summary"]) {
      if (typeof fields[key] !== "string") report(`${key} is required`);
    }
    const audience = Array.isArray(fields.audience) ? fields.audience : [fields.audience];
    if (!audience.length || !audience.every(role => ["author", "player"].includes(role))) {
      report("audience must name author, player or both");
    }
    if (!Array.isArray(fields.tags) || !fields.tags.length) report("tags must be a non-empty list");

    const id = fields.tutorial_id;
    if (typeof id !== "string" || !ID.test(id)) report("tutorial_id must be a kebab-case id");
    else if (declared.has(id)) report(`tutorial_id ${id} is already used by ${declared.get(id)}`);
    else declared.set(id, file);

    const requires = fields.tutorial_requires;
    if (!Array.isArray(requires) || !requires.length) report("tutorial_requires must be a non-empty list");
    else {
      for (const token of requires) {
        if (!Object.hasOwn(TUTORIAL_REQUIREMENTS, token)) report(`unknown tutorial_requires token ${token}`);
      }
    }

    const check = /^sk tutorial check (\S+)(?: <author-profile>)?$/.exec(fields.tutorial_check ?? "");
    if (!check) report("tutorial_check must be: sk tutorial check <tutorial_id> [<author-profile>]");
    else if (check[1] !== id) report(`tutorial_check names ${check[1]}, not this page's tutorial_id`);
    else if (!knownIds.includes(check[1])) report(`sk tutorial check has no tutorial ${check[1]}`);
  }
  for (const id of knownIds) {
    if (!declared.has(id)) problems.push(`sk tutorial check ${id}: no page declares tutorial_id ${id}`);
  }
  return problems;
}
