/** Whole-workspace AST import graph. No server, resolution of installed source,
 * or execution of scanned modules. Policy lives in package-graph.allowed.mjs. */
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { builtinModules } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import * as policy from './package-graph.allowed.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const extensions = /\.(?:[cm]?[jt]sx?)$/;
export const packageName = specifier => specifier.startsWith('@')
  ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0];
export const testFile = file => /(?:^|\/)(?:__tests__|tests|testing|test|behaviour|fixtures|scripts)(?:\/|$)|\.(?:test|spec|config)\./.test(file);
export const liveFile = file => /(?:^|\/)live\/|\.(?:live|local-node)\.test\.ts$/.test(file);

// Tests may exercise their package's production dependencies through any entry
// point. Test-only workspace edges need an exact exception; third-party imports
// are governed by the separate manifest declaration check.
export function isolatedTestImport(edge, workspace, production) {
  if (edge.from === edge.to) return true;
  // This restriction takes precedence over production edges and external names.
  if (edge.to === '@spellkave/live-test-kit') return liveFile(edge.file);
  return builtin(edge.to) || edge.specifier?.startsWith('node:') ||
    edge.specifier === '@spellkave/world-client/testing' || edge.to === '@spellkave/scenario-kit' ||
    edge.to === 'vitest' || !workspace.has(edge.to) || production.includes(edgeKey(edge));
}

function filesIn(base) {
  // Include new source before it is staged, but never scan ignored build output.
  // Tracked files remain checked even if an ignore rule happens to match them.
  return [...new Set(execFileSync('git', [
    'ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'packages/',
  ], { cwd: base, encoding: 'utf8' }).split('\0').filter(file => extensions.test(file)))]
    .sort().map(file => resolve(base, file)).filter(file => ts.sys.fileExists(file));
}

/** Recognize syntax, never arbitrary strings in assertions or docs. */
export function importSpecifiers(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found = [];
  function record(node) {
    if (!node) return;
    function strings(value) {
      if (ts.isStringLiteralLike(value)) return [value.text];
      if (ts.isTemplateExpression(value)) {
        let values = [value.head.text];
        for (const span of value.templateSpans) {
          const substitutions = strings(span.expression);
          values = values.flatMap(prefix => substitutions.map(part => prefix + part + span.literal.text));
        }
        return values;
      }
      if (ts.isIdentifier(value)) for (let parent = value.parent; parent; parent = parent.parent) {
        if (ts.isForOfStatement(parent) && ts.isVariableDeclarationList(parent.initializer) &&
            parent.initializer.declarations.some(decl => decl.name.getText(source) === value.text) &&
            ts.isArrayLiteralExpression(parent.expression)) return parent.expression.elements.flatMap(strings);
      }
      return [];
    }
    for (const specifier of strings(node)) found.push({
      specifier,
      line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
    });
  }
  function calledName(node) {
    if (ts.isIdentifier(node)) return node.text;
    if (ts.isMetaProperty(node)) return 'import.meta';
    if (ts.isPropertyAccessExpression(node)) return `${calledName(node.expression)}.${node.name.text}`;
    if (ts.isParenthesizedExpression(node)) return calledName(node.expression);
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) record(node.moduleSpecifier);
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference))
      record(node.moduleReference.expression);
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) record(node.argument.literal);
    if (ts.isCallExpression(node)) {
      const callee = calledName(node.expression);
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          ['tsImport', 'require', 'require.resolve', 'import.meta.resolve', 'vi.mock', 'vi.doMock',
            'vi.unmock', 'vi.doUnmock', 'jest.mock', 'jest.doMock'].includes(callee)) record(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return found;
}

export function scanWorkspace(base = root) {
  const packages = readdirSync(join(base, 'packages'), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => {
      const dir = join(base, 'packages', entry.name);
      return { dir, ...JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) };
    });
  const imports = [];
  const errors = [];
  const files = filesIn(base);
  for (const pkg of packages) {
    const configPath = join(pkg.dir, 'tsconfig.json');
    const options = ts.sys.fileExists(configPath)
      ? ts.parseJsonConfigFileContent(ts.readConfigFile(configPath, ts.sys.readFile).config, ts.sys, pkg.dir).options
      : {};
    const cache = ts.createModuleResolutionCache(pkg.dir, path => path, options);
    for (const file of files.filter(file => file.startsWith(`${pkg.dir}/`))) {
      const local = relative(pkg.dir, file);
      for (const entry of importSpecifiers(file, readFileSync(file, 'utf8'))) {
        const { specifier } = entry;
        let target;
        if (specifier.startsWith('.') || specifier.startsWith('/')) {
          const path = resolve(dirname(file), specifier);
          target = packages.find(candidate => path.startsWith(`${candidate.dir}/`))?.name;
        } else if (specifier.startsWith('#') || Object.keys(options.paths ?? {}).some(pattern => {
          const [prefix, suffix = ''] = pattern.split('*');
          return pattern.includes('*') ? specifier.startsWith(prefix) && specifier.endsWith(suffix) : pattern === specifier;
        })) {
          const resolved = ts.resolveModuleName(specifier, file, options, ts.sys, cache).resolvedModule;
          target = resolved && packages.find(candidate => resolved.resolvedFileName.startsWith(`${candidate.dir}/`))?.name;
          if (!target) errors.push(`unresolved workspace alias: ${relative(base, file)}:${entry.line} ${specifier}`);
        } else if (!specifier.startsWith('node:') && !specifier.startsWith('#')) {
          target = packageName(specifier);
        }
        if (!target || target === pkg.name) continue;
        imports.push({ from: pkg.name, to: target, kind: testFile(local) ? 'test' : 'production',
          file: relative(base, file), ...entry });
      }
    }
  }
  return { packages, imports, errors, rootDevDependencies: JSON.parse(readFileSync(join(base, 'package.json'), 'utf8')).devDependencies };
}

const edgeKey = edge => `${edge.from} -> ${edge.to}`;
const edgeList = (imports, kind, workspace) => [...new Set(imports
  .filter(edge => edge.kind === kind && (workspace.has(edge.to) || edge.to === '@spellkave/bindings'))
  .map(edgeKey))].sort();

/** Return a path as evidence; edge filters are applied before traversal. */
export function reachPath(edges, start, end) {
  const queue = [[start]];
  const seen = new Set([start]);
  for (const path of queue) for (const edge of edges.filter(edge => edge.from === path.at(-1))) {
    if (edge.to === end) return [...path, end];
    if (!seen.has(edge.to)) { seen.add(edge.to); queue.push([...path, edge.to]); }
  }
}

export function checkGraph(scan, allowed) {
  const { packages, imports } = scan;
  const errors = [...scan.errors];
  const names = new Set(packages.map(pkg => pkg.name));
  const edges = imports.filter(edge => names.has(edge.to) || edge.to === '@spellkave/bindings');
  for (const kind of ['production', 'test']) {
    const actual = edgeList(imports, kind, names);
    const listed = allowed[kind];
    for (const key of actual) if (!listed.includes(key)) {
      const site = edges.find(edge => edge.kind === kind && edgeKey(edge) === key);
      errors.push(`unlisted ${kind} edge: ${key} (${site.file}:${site.line})`);
    }
    for (const key of listed) if (!actual.includes(key)) errors.push(`stale ${kind} edge: ${key}`);
    if (new Set(listed).size !== listed.length) errors.push(`duplicate ${kind} edge`);
  }
  // Every exemption is exact, documented in policy, and must still be needed.
  const used = new Set();
  function exempt(group, key) {
    if (!Object.hasOwn(allowed[group] ?? {}, key)) return false;
    used.add(`${group}:${key}`);
    return true;
  }
  for (const edge of imports) {
    if (edge.kind === 'test' && !isolatedTestImport(edge, names, allowed.production) &&
        !exempt('testImportExceptions', `${edge.file} -> ${edge.specifier ?? edge.to}`)) {
      errors.push(`test isolation: ${edge.file}:${edge.line} -> ${edge.specifier ?? edge.to}`);
    }
  }
  for (const pkg of packages) {
    const own = imports.filter(edge => edge.from === pkg.name);
    const runtime = { ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.optionalDependencies };
    for (const edge of own) {
      if (!Object.hasOwn(runtime, edge.to) && !Object.hasOwn(pkg.devDependencies ?? {}, edge.to)) {
        // Node builtins have no manifest entry.
        if (builtin(edge.to) || (edge.kind === 'test' && Object.hasOwn(scan.rootDevDependencies ?? {}, edge.to))) continue;
        errors.push(`undeclared dependency: ${edgeKey(edge)} (${edge.file}:${edge.line})`);
      } else if (edge.kind === 'production' && !Object.hasOwn(runtime, edge.to) &&
        !exempt('productionDevExceptions', `${edge.file} -> ${edge.to}`)) {
        errors.push(`production imports devDependency: ${edgeKey(edge)} (${edge.file}:${edge.line})`);
      }
    }
    for (const dep of new Set(Object.keys({ ...runtime, ...pkg.devDependencies }))) {
      if (!own.some(edge => edge.to === dep) && !exempt('manifestUsage', `${pkg.name} -> ${dep}`))
        errors.push(`declared dependency never imported: ${pkg.name} -> ${dep}`);
    }
  }
  for (const group of ['productionDevExceptions', 'manifestUsage', 'testImportExceptions'])
    for (const key of Object.keys(allowed[group] ?? {}))
      if (!used.has(`${group}:${key}`)) errors.push(`stale ${group}: ${key}`);

  // Check each edge's reverse reachability: every cycle has at least one such edge.
  for (const [label, selected] of [
    ['production', edges.filter(edge => edge.kind === 'production')], ['production+test', edges],
  ]) {
    const unique = [...new Map(selected.map(edge => [edgeKey(edge), edge])).values()];
    for (const edge of unique) {
      const path = reachPath(unique, edge.to, edge.from);
      if (path) errors.push(`${label} cycle: ${[edge.from, ...path].join(' -> ')}`);
    }
  }
  for (const rule of allowed.forbiddenReach ?? []) {
    for (const exception of rule.exceptEdges ?? []) {
      if (!edges.some(edge => `${edge.kind}: ${edgeKey(edge)}` === exception))
        errors.push(`stale reach exception: ${exception}`);
    }
    const selected = edges.filter(edge => (rule.kind === 'all' || edge.kind === 'production') &&
      !(rule.exceptEdges ?? []).includes(`${edge.kind}: ${edgeKey(edge)}`) &&
      !(rule.via ?? []).includes(edge.from));
    for (const start of rule.from === '*' ? [...names].filter(name => !(rule.exceptFrom ?? []).includes(name)) : [rule.from]) {
      const path = reachPath(selected, start, rule.to);
      if (path) errors.push(`forbidden reach: ${path.join(' -> ')}`);
    }
  }
  return [...new Set(errors)];
}

const builtin = name => builtinModules.includes(name);
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const scan = scanWorkspace();
  if (process.argv.includes('--inventory')) {
    const names = new Set(scan.packages.map(pkg => pkg.name));
    console.log(JSON.stringify({ production: edgeList(scan.imports, 'production', names),
      test: edgeList(scan.imports, 'test', names) }, null, 2));
  } else {
    const errors = checkGraph(scan, policy);
    if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
    else console.log('Package graph, dependency declarations, cycles and transitive boundaries passed.');
  }
}
