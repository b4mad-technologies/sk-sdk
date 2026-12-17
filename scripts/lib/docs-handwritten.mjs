import { managementDescriptors } from "../../packages/spellkave-player-mcp/src/management-descriptors.ts";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { readBindingsExports, readBindingsSnapshot } from "../../packages/spellkave-world-client/scripts/generate-kernel-contract.ts";
import { generatedFiles } from "../generate-contract-schemas.ts";
import { TOOL_CONTRACTS } from "../../packages/spellkave-tool-contracts/src/metadata.ts";
import { workspaceAnalysis } from "./docs-reference.mjs";

const allowlist = "docs/check-allowlist.txt";

function exceptions(root, problems) {
  const entries = new Map();
  for (const [index, raw] of readFileSync(join(root, allowlist), "utf8").split("\n").entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^(\S+)\s+#\s+(\S.*)$/.exec(line);
    if (!match || entries.has(match[1])) {
      problems.push(`${allowlist}:${index + 1}: expected a unique entry followed by # and a reason`);
      continue;
    }
    entries.set(match[1], { line: index + 1, used: false });
  }
  return entries;
}

function knownNames(root) {
  const { manifests, entries, program } = workspaceAnalysis(root);
  const names = new Set(TOOL_CONTRACTS.map(({ name }) => name));
  for (const { name } of managementDescriptors({})) names.add(name);
  const aliases = new Set([...names].map((name) => name.replace(/^spellkave_/, "")));
  const specifiers = new Set(manifests.flatMap((manifest) =>
    [manifest.name, ...entries.get(manifest.name).map(({ specifier }) => specifier)]));
  for (const manifest of manifests) {
    for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
      for (const name of Object.keys(manifest[field] ?? {})) specifiers.add(name);
    }
    for (const name of Object.keys(manifest.bin ?? {})) names.add(name);
  }
  const world = readBindingsSnapshot();
  for (const specifier of readBindingsExports()) specifiers.add(specifier);
  for (const section of ["tables", "views", "reducers", "procedures", "types"]) {
    for (const [name, shape] of Object.entries(world[section] ?? {})) {
      if (shape.access === "private" || shape.public === false || shape.visibility === "internal") continue;
      names.add(name);
      for (const member of ["columns", "params", "product", "sum"].flatMap((key) => shape[key] ?? [])) {
        names.add(member.split(":")[0]);
      }
    }
  }
  for (const [file, text] of generatedFiles()) {
    if (file.endsWith(".json")) visitSchema(JSON.parse(text));
  }
  function visitSchema(node) {
    if (!node || typeof node !== "object") return;
    if (typeof node.title === "string") names.add(node.title);
    if (typeof node.const === "string") names.add(node.const);
    for (const value of node.enum ?? []) if (typeof value === "string") names.add(value);
    for (const key of Object.keys(node.properties ?? {})) names.add(key);
    for (const child of Object.values(node)) visitSchema(child);
  }

  const checker = program.getTypeChecker();
  const visited = new Set();
  function visitSymbol(symbol) {
    if (symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    if (visited.has(symbol)) return;
    visited.add(symbol);
    for (const declaration of symbol.declarations ?? []) {
      const file = declaration.getSourceFile().fileName;
      if (!file.startsWith(join(root, "packages") + "/") || file.includes("/node_modules/")) continue;
      names.add(symbol.name);
      const visit = (node) => {
        if (ts.isTypeReferenceNode(node) || ts.isExpressionWithTypeArguments(node)) {
          const reference = checker.getSymbolAtLocation(ts.isTypeReferenceNode(node) ? node.typeName : node.expression);
          if (reference) visitSymbol(reference);
        }
        if (ts.isPropertySignature(node) || ts.isPropertyDeclaration(node) || ts.isParameter(node)
          || ts.isMethodSignature(node) || ts.isMethodDeclaration(node) || ts.isEnumMember(node)) {
          if (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) names.add(node.name.text);
        }
        if (ts.isLiteralTypeNode(node) && ts.isStringLiteral(node.literal)) names.add(node.literal.text);
        // Implementation bodies are outside the documented signature.
        if (!ts.isBlock(node) && !ts.isVariableDeclaration(node)) ts.forEachChild(node, visit);
      };
      visit(declaration);
      if (ts.isVariableDeclaration(declaration)) {
        if (declaration.type) visit(declaration.type);
        if (declaration.initializer && ts.isStringLiteral(declaration.initializer)) names.add(declaration.initializer.text);
      }
    }
    for (const member of symbol.exports?.values() ?? []) visitSymbol(member);
  }
  for (const { variants } of [...entries.values()].flat()) {
    for (const { file } of variants) {
      const source = program.getSourceFile(file);
      const module = source && checker.getSymbolAtLocation(source);
      if (module) for (const symbol of checker.getExportsOfModule(module)) {
        names.add(symbol.name);
        visitSymbol(symbol);
      }
    }
  }
  return { aliases, names, specifiers };
}

function checkExamples(root, examples) {
  if (!examples.size) return [];
  const { entries, program: workspace } = workspaceAnalysis(root);
  const options = {
    ...workspace.getCompilerOptions(),
    declaration: false,
    emitDeclarationOnly: false,
    noEmit: true,
    moduleDetection: ts.ModuleDetectionKind.Force,
    paths: Object.fromEntries([...entries.values()].flat().filter(({ variants }) => variants.length)
      .map(({ specifier, variants }) => [specifier, [variants[0].file]])),
  };
  const host = ts.createCompilerHost(options);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (file, languageVersion, ...rest) => {
    const example = examples.get(file);
    return example ? ts.createSourceFile(file, example.content, languageVersion, true)
      : getSourceFile(file, languageVersion, ...rest);
  };
  const program = ts.createProgram([...examples.keys()], options, host);
  return ts.getPreEmitDiagnostics(program).map(({ file, start, messageText }) => {
    const message = ts.flattenDiagnosticMessageText(messageText, "\n");
    if (!file) return message;
    const { line } = file.getLineAndCharacterOfPosition(start ?? 0);
    const example = examples.get(file.fileName);
    return example ? `${example.file}:${example.fenceLine + line + 1}: ${message}`
      : `${file.fileName}:${line + 1}: ${message}`;
  });
}

export function checkHandwritten(root, pages, markdown) {
  const problems = [];
  const allowed = exceptions(root, problems);
  const { aliases, names, specifiers } = knownNames(root);
  const examples = new Map();
  function allow(key) {
    const entry = allowed.get(key);
    if (entry) entry.used = true;
    return Boolean(entry);
  }
  function check(name, known, file, where) {
    if (!known.has(name) && !allow(`${file}:${name}`) && !allow(name)) {
      problems.push(`${where}: \`${name}\` is absent from the workspace exports, tool contracts and schemas`);
    }
  }
  for (const file of pages) {
    if (!(file.startsWith("docs/") && !file.startsWith("docs/reference/") && !file.startsWith("docs/server/"))
      && !/^packages\/[^/]+\/README\.md$/.test(file)
      && !/^packages\/spellkave-(?:author-tools|world-manifest)\/docs\//.test(file)) continue;

    const text = readFileSync(join(root, file), "utf8");
    if (/^<!-- Generated by /im.test(text)) continue;
    const tokens = markdown.parse(text, { relativePath: file, path: join(root, file) });
    const owner = tokens.find(({ type }) => type === "inline")?.content.replaceAll("`", "");
    let count = 0;
    let lineOfParent = 1;
    for (const token of tokens) {
      const line = token.map ? token.map[0] + 1 : lineOfParent;
      lineOfParent = line;
      const where = `${file}:${line}`;
      const inline = token.children?.filter(({ type }) => type === "code_inline").map(({ content }) => content) ?? [];
      const code = [...inline];
      if (token.type === "fence" || token.type === "code_block") code.push(token.content);
      for (const content of code) {
        for (const [specifier] of content.matchAll(/@[\w-]+\/[\w-]+(?:\/[\w.*-]+)*/g)) {
          check(specifier, specifiers, file, where);
        }
        for (const [name] of content.matchAll(/\bspellkave_[a-zA-Z0-9_]+\b/g)) {
          check(name, names, file, where);
        }
      }
      for (const content of inline) {
        if ((file.startsWith("docs/guides/run-and-test/") || file.startsWith("docs/cli/")) && aliases.has(content)) continue;
        if (specifiers.has(owner) && /^\.\/[\w/-]+$/.test(content)) {
          check(owner + content.slice(1), specifiers, file, where);
        }
        const path = /^([a-zA-Z_][\w]*(?:\.[a-zA-Z_][\w]*)*)(?:\(\))?$/.exec(content)?.[1];
        // Environment variables, literals and file names aren't API names.
        if (path && !/^[A-Z0-9_]+$/.test(path) && !/\.(?:js|mjs|ts|json|md|toml|txt|svg|png)$/.test(path)
          && !["null", "true", "false", "undefined"].includes(path)) {
          const [head, ...members] = path.split(".");
          if (members.length ? names.has(head) : !head.startsWith("spellkave_")) {
            check(members.at(-1) ?? head, names, file, where);
          }
        }
        for (const [, key] of content.matchAll(/(?:^|[{,]\s*)["']?([a-zA-Z_][\w]*)["']?\s*:\s+/g)) {
          check(key, names, file, where);
        }
      }

      if (token.type !== "fence") continue;
      const [language, ...info] = token.info.trim().split(/\s+/);
      if (language === "json" && !info.includes("output") && !info.includes("config")) {
        for (const [, key] of token.content.matchAll(/"([a-zA-Z_][\w]*)"\s*:/g)) {
          check(key, names, file, where);
        }
      }
      if (language !== "ts" && language !== "typescript") continue;
      count++;
      if (info.includes("fragment")) {
        const key = `fragment:${file}#${count}`;
        if (!allow(key)) problems.push(`${where}: list ${key} with a reason in ${allowlist}`);
        continue;
      }
      examples.set(join(root, dirname(file), `.docs-example-${examples.size + 1}.ts`), {
        content: token.content, file, fenceLine: token.map[0] + 1,
      });
    }
  }
  problems.push(...checkExamples(root, examples));
  // Page exceptions keep legacy findings visible in the reviewed allowlist.
  // Still scan each page: an exception becomes stale as soon as its findings clear.
  const deferredPages = new Set();
  const remaining = problems.filter((problem) => {
    const file = /^(packages\/spellkave-(?:author-tools|world-manifest)\/docs\/[^:]+\.md):/.exec(problem)?.[1];
    if (!file || !allow(`page:${file}`)) return true;
    deferredPages.add(file);
    return false;
  });
  if (deferredPages.size) {
    console.warn(`[docs-handwritten] Deferred ${problems.length - remaining.length} findings across ${deferredPages.size} pages listed in ${allowlist}.`);
  }
  for (const [entry, { line, used }] of allowed) {
    if (!used) remaining.push(`${allowlist}:${line}: unused entry ${entry}`);
  }
  return remaining;
}
