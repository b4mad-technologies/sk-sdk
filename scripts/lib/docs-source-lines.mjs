import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

function declarationLines(file, text) {
  const declarations = new Map();
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const record = (node) => {
    if (node.name && ts.isIdentifier(node.name) && !declarations.has(node.name.text)) {
      declarations.set(node.name.text,
        source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
    }
  };
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) statement.declarationList.declarations.forEach(record);
    else record(statement);
  }
  return declarations;
}

/**
 * Lines of top-level `declareTool({ name: "..." })` calls, by tool name. A tool
 * contract carries no source location, so its text is found where it is declared.
 */
export function toolDeclarationLines(file, text) {
  const tools = new Map();
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  for (const statement of source.statements) {
    const call = ts.isExpressionStatement(statement) && statement.expression;
    if (!call || !ts.isCallExpression(call) || call.expression.getText(source) !== "declareTool") continue;
    const [descriptor] = call.arguments;
    const name = descriptor && ts.isObjectLiteralExpression(descriptor) && descriptor.properties.find((property) =>
      ts.isPropertyAssignment(property) && property.name.getText(source) === "name")?.initializer;
    if (name && ts.isStringLiteral(name)) {
      tools.set(name.text, source.getLineAndCharacterOfPosition(statement.getStart(source)).line + 1);
    }
  }
  return tools;
}

const toolSourceDirectory = "packages/spellkave-tool-contracts/src";

/**
 * The repository file that declares each named tool. Fails on a tool declared
 * nowhere or twice, so a generated page never carries a wrong or missing link.
 */
export function toolSourceFiles(root, names) {
  const files = new Map();
  for (const entry of readdirSync(join(root, toolSourceDirectory), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    const path = join(entry.parentPath, entry.name);
    const file = relative(root, path).split("\\").join("/");
    if (file.includes("/__tests__/")) continue;
    for (const name of toolDeclarationLines(file, readFileSync(path, "utf8")).keys()) {
      if (files.has(name)) throw new Error(`Tool ${name} is declared in both ${files.get(name)} and ${file}.`);
      files.set(name, file);
    }
  }
  const missing = names.filter((name) => !files.has(name));
  if (missing.length) {
    throw new Error(`No declareTool call in ${toolSourceDirectory} declares: ${missing.join(", ")}.`);
  }
  return new Map(names.map((name) => [name, files.get(name)]));
}

/**
 * Parse each immutable source once, without building a TypeScript program per
 * page. `kind` selects exported declarations or `declareTool` tool names.
 */
export function createDeclarationLineLookup(readSource) {
  const files = new Map();
  return (file, name, kind = "declaration") => {
    if (!files.has(file)) {
      const text = readSource(file);
      files.set(file, text === undefined
        ? { declaration: new Map(), tool: new Map() }
        : { declaration: declarationLines(file, text), tool: toolDeclarationLines(file, text) });
    }
    return files.get(file)[kind].get(name);
  };
}

/** Source anchors belong to the preview's HTML, never to committed Markdown. */
export function sourceLineLinks(markdown, resolveFile, declarationLine) {
  markdown.core.ruler.push("preview-source-lines", (state) => {
    if (!state.env.relativePath?.startsWith("docs/reference/")) return;
    // Tool sections of the model-view pages are h2 headings named after the tool.
    const toolPage = state.env.relativePath.startsWith("docs/reference/model-view/");
    let declaration;
    let kind;
    for (let index = 0; index < state.tokens.length; index++) {
      const block = state.tokens[index];
      if (block.type === "heading_open") {
        declaration = undefined;
        kind = toolPage ? "tool" : "declaration";
        if (toolPage && block.tag === "h2") declaration = state.tokens[index + 1]?.content;
        if (toolPage || block.tag !== "h3") continue;
        const name = state.tokens[index + 1]?.children?.find((token) => token.type === "code_inline")?.content;
        const rest = state.tokens.slice(index + 1);
        const nextHeading = rest.findIndex((token) => token.type === "heading_open" && token.tag === "h3");
        const section = nextHeading === -1 ? rest : rest.slice(0, nextHeading);
        // The generator emits the actual declaration last, after documentation
        // examples. A renamed re-export must not accidentally match an unrelated
        // declaration with its alias's name in the same source file.
        const signature = section.filter((token) => token.type === "fence" && token.info.trim() === "ts").at(-1);
        if (name && signature && declarationLines("signature.ts", signature.content).has(name)) declaration = name;
      }
      const children = block.children ?? [];
      for (let child = 0; child < children.length; child++) {
        const token = children[child];
        if (!declaration || token.type !== "link_open" || children[child + 1]?.content !== "Source") continue;
        const href = token.attrGet("href");
        const file = href && resolveFile(state.env.relativePath, href);
        const line = file && declarationLine(file, declaration, kind);
        if (line) token.attrSet("href", href.split("#")[0] + `#L${line}`);
      }
    }
  });
}
