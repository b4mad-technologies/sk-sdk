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

/** Parse each immutable source once, without building a TypeScript program per page. */
export function createDeclarationLineLookup(readSource) {
  const files = new Map();
  return (file, name) => {
    if (!files.has(file)) {
      const text = readSource(file);
      files.set(file, text === undefined ? new Map() : declarationLines(file, text));
    }
    return files.get(file).get(name);
  };
}

/** Source anchors belong to the preview's HTML, never to committed Markdown. */
export function sourceLineLinks(markdown, resolveFile, declarationLine) {
  markdown.core.ruler.push("preview-source-lines", (state) => {
    if (!state.env.relativePath?.startsWith("docs/reference/")) return;
    let declaration;
    for (let index = 0; index < state.tokens.length; index++) {
      const block = state.tokens[index];
      if (block.type === "heading_open") {
        declaration = undefined;
        if (block.tag !== "h3") continue;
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
        const line = file && declarationLine(file, declaration);
        if (line) token.attrSet("href", href.split("#")[0] + `#L${line}`);
      }
    }
  });
}
