import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkGraph, importSpecifiers, scanWorkspace, testFile, liveFile, isolatedTestImport } from '../check-package-graph.mjs';

const pkg = (name, dependencies = {}, devDependencies = {}) => ({ name, dependencies, devDependencies });
const edge = (from, to, kind = 'production', file = 'src/index.ts') => ({ from, to, kind, file, line: 1 });
// Old graph scenarios use fictional packages; isolate that concern from the
// dedicated import-isolation scenarios below.
const policy = (production = [], test = [], extra = {}) => ({ production, test,
  testImportExceptions: Object.fromEntries(test.filter(key => !production.includes(key)).map(key => [`src/index.ts -> ${key.split(' -> ')[1]}`, 'graph fixture'])),
  ...extra });
const check = (packages, imports, allowed) => checkGraph({ packages, imports, errors: [] }, allowed);

test('AST covers imports, exports, import types, dynamic imports, require and mocks, ignoring prose', () => {
  const imports = importSpecifiers('example.ts', `
    import type { A } from '@a/one/types';
    export { B } from '@b/two';
    export * from '@c/three';
    const d = import('@d/four');
    const e = require('@e/five');
    type F = import('@f/six').F;
    vi /* whitespace is not an escape */ . mock('@g/seven', () => ({}));
    vi.doMock('@h/eight');
    import i = require('@i/nine');
    require.resolve('@j/ten');
    import.meta.resolve('@k/eleven');
    const documentation = "import('@ignored/prose')";
    // import '@ignored/comment';
  `);
  assert.deepEqual(imports.map(entry => entry.specifier), [
    '@a/one/types', '@b/two', '@c/three', '@d/four', '@e/five', '@f/six',
    '@g/seven', '@h/eight', '@i/nine', '@j/ten', '@k/eleven',
  ]);
  assert.ok(imports.every(entry => entry.line > 1));
});

test('finite template resolve and tsImport are counted (CLI WASM build and session worker)', () => {
  assert.deepEqual(importSpecifiers('build.mjs', `
    for (const name of ['authoring', 'validate']) {
      import.meta.resolve(\`@spellkave/\${name}-wasm/node\`);
    }
    tsImport('@spellkave/world-map', import.meta.url);
  `).map(entry => entry.specifier), [
    '@spellkave/authoring-wasm/node', '@spellkave/validate-wasm/node', '@spellkave/world-map',
  ]);
});

test('classifies test/support/tooling paths without hiding production live support', () => {
  for (const file of ['src/__tests__/a.ts', 'testing/a.ts', 'src/test/a.ts',
    'behaviour/a.ts', 'fixtures/a.ts', 'src/a.test.ts', 'src/a.spec.ts', 'vitest.config.ts', 'scripts/build.mjs']) {
    assert.equal(testFile(file), true, file);
  }
  assert.equal(testFile('src/live/support.ts'), false);
  assert.equal(testFile('src/contest/main.ts'), false);
});

test('rejects new and stale edges in both lists', () => {
  const packages = [pkg('a', { b: '*' }), pkg('b')];
  assert.match(check(packages, [edge('a', 'b')], policy())[0], /unlisted production edge/);
  assert.ok(check(packages, [], policy(['a -> b'])).some(error => /stale production edge/.test(error)));
  assert.ok(check(packages, [edge('a', 'b', 'test')], policy(['a -> b']))
    .some(error => /unlisted test edge/.test(error)));
  assert.ok(check(packages, [], policy([], ['a -> b'])).some(error => /stale test edge/.test(error)));
});

test('rejects dev-only production imports, unused declarations and undeclared imports', () => {
  assert.ok(check([pkg('a', {}, { b: '*' }), pkg('b')], [edge('a', 'b')], policy(['a -> b']))
    .some(error => /production imports devDependency/.test(error)));
  assert.deepEqual(check([pkg('a', {}, { b: '*' }), pkg('b')], [edge('a', 'b', 'test')], policy([], ['a -> b'])), []);
  assert.ok(check([pkg('a', { b: '*' }), pkg('b')], [], policy())
    .some(error => /declared dependency never imported/.test(error)));
  assert.ok(check([pkg('a'), pkg('b')], [edge('a', 'b')], policy(['a -> b']))
    .some(error => /undeclared dependency/.test(error)));
});

test('grandfathered production imports match exact file + edge and expire', () => {
  const packages = [pkg('a', {}, { b: '*' }), pkg('b')];
  const allowed = policy(['a -> b'], [], { productionDevExceptions: { 'src/live.ts -> b': 'cleanup bead' } });
  assert.deepEqual(check(packages, [edge('a', 'b', 'production', 'src/live.ts')], allowed), []);
  const moved = check(packages, [edge('a', 'b', 'production', 'src/new.ts')], allowed);
  assert.ok(moved.some(error => /production imports devDependency/.test(error)));
  assert.ok(moved.some(error => /stale productionDevExceptions/.test(error)));
  assert.ok(check([pkg('a')], [], policy([], [], { manifestUsage: { 'a -> b': 'binary' } }))
    .some(error => /stale manifestUsage/.test(error)));
});

test('detects production and combined cycles even when every edge is allowed', () => {
  const packages = [pkg('a', { b: '*' }), pkg('b', {}, { a: '*' })];
  const errors = check(packages, [edge('a', 'b'), edge('b', 'a', 'test')], policy(['a -> b'], ['b -> a']));
  assert.ok(errors.some(error => /production\+test cycle/.test(error)));
  assert.ok(!errors.some(error => /^production cycle/.test(error)));
  const production = check([pkg('a', { b: '*' }), pkg('b', { a: '*' })],
    [edge('a', 'b'), edge('b', 'a')], policy(['a -> b', 'b -> a']));
  assert.ok(production.some(error => /^production cycle/.test(error)));
});

test('forbidden reach checks full paths and only exempts named routes', () => {
  const packages = [pkg('author', { map: '*' }), pkg('map', { sdk: '*' }), pkg('sdk')];
  const imports = [edge('author', 'map'), edge('map', 'sdk')];
  const allowed = policy(['author -> map', 'map -> sdk'], [], {
    forbiddenReach: [{ from: 'author', to: 'sdk', kind: 'production' }],
  });
  assert.ok(check(packages, imports, allowed).some(error => /forbidden reach: author -> map -> sdk/.test(error)));
  allowed.forbiddenReach[0].exceptEdges = ['production: map -> sdk'];
  assert.deepEqual(check(packages, imports, allowed), []);
  packages[0].dependencies.sdk = '*';
  imports.push(edge('author', 'sdk'));
  allowed.production.push('author -> sdk');
  assert.ok(check(packages, imports, allowed).some(error => /forbidden reach/.test(error)));
});

test('bindings may be reached through SDK, but a transitive bypass fails', () => {
  const bindings = '@spellkave/bindings';
  const packages = [pkg('host', { sdk: '*', helper: '*' }), pkg('sdk', { [bindings]: '*' }), pkg('helper')];
  const imports = [edge('host', 'sdk'), edge('sdk', bindings)];
  const allowed = policy(['host -> sdk', `sdk -> ${bindings}`], [], {
    forbiddenReach: [{ from: '*', to: bindings, kind: 'all', via: ['sdk'], exceptFrom: ['sdk'] }],
  });
  assert.ok(!check(packages, imports, allowed).some(error => /forbidden reach/.test(error)));
  packages[2].dependencies[bindings] = '*';
  imports.push(edge('host', 'helper', 'test'), edge('helper', bindings, 'test'));
  assert.ok(check(packages, imports, allowed).some(error => /forbidden reach: host -> helper -> @spellkave\/bindings/.test(error)));
});

test('filesystem scan catches relative cross-package imports and preserves src/runtime', t => {
  const base = mkdtempSync(join(tmpdir(), 'sk-package-graph-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet'], { cwd: base });
  function write(path, text) {
    const file = join(base, path);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, text);
  }
  write('package.json', '{}');
  write('.gitignore', 'dist/\n');
  write('packages/a/package.json', JSON.stringify(pkg('a', { b: '*' })));
  write('packages/b/package.json', JSON.stringify(pkg('b')));
  write('packages/a/src/runtime/index.ts', "export * from '../../../b/src/index';");
  write('packages/a/src/__tests__/a.test.ts', "vi.mock('b/subpath');");
  write('packages/a/dist/leak.js', "import 'ignored';");
  write('packages/b/src/index.ts', 'export const value = 1;');
  write('packages/a/tsconfig.json', JSON.stringify({ compilerOptions: {
    baseUrl: '.', paths: { '#hidden': ['../b/src/index.ts'] },
  } }));
  write('packages/a/src/alias.ts', "import '#hidden';");
  const scan = scanWorkspace(base);
  assert.deepEqual(scan.imports.map(({ from, to, kind }) => ({ from, to, kind })), [
    { from: 'a', to: 'b', kind: 'test' }, { from: 'a', to: 'b', kind: 'production' },
    { from: 'a', to: 'b', kind: 'production' },
  ]);
  assert.deepEqual(checkGraph(scan, policy(['a -> b'], ['a -> b'])), []);
});

test('ignored behaviour bundles do not invalidate runtime manifest exemptions', t => {
  const base = mkdtempSync(join(tmpdir(), 'sk-package-graph-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet'], { cwd: base });
  function write(path, text) {
    const file = join(base, path);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, text);
  }
  write('package.json', '{}');
  write('packages/player/package.json', JSON.stringify(pkg('player', {}, { wasm: '*' })));
  write('packages/player/.gitignore', 'behaviour/.bin/\ngenerated/\n!generated/kept.ts\n');
  write('packages/player/src/tracked.ts', "import 'fs';");
  execFileSync('git', ['add', '.'], { cwd: base });
  // Git continues to own tracked source even when a later ignore rule matches.
  write('packages/player/.gitignore', 'behaviour/.bin/\ngenerated/*\n!generated/kept.ts\nsrc/tracked.ts\n');
  write('packages/player/generated/kept.ts', "import 'path';");
  const allowed = policy([], [], { manifestUsage: { 'player -> wasm': 'bundler external' } });
  const before = scanWorkspace(base);
  assert.deepEqual(before.imports.map(site => site.specifier), ['path', 'fs']);
  assert.deepEqual(checkGraph(before, allowed), []);
  write('packages/player/behaviour/.bin/gateway.mjs', "import 'wasm/node';");
  write('packages/player/generated/ignored.ts', "import 'undeclared';");
  const after = scanWorkspace(base);
  assert.deepEqual(checkGraph(after, allowed), []);
  assert.deepEqual(after, before);
  write('packages/player/src/new.ts', "import 'undeclared';");
  assert.ok(checkGraph(scanWorkspace(base), allowed).some(error => /undeclared dependency/.test(error)));
  rmSync(join(base, 'packages/player/src/tracked.ts'));
  assert.doesNotThrow(() => scanWorkspace(base), 'deleted tracked files are skipped');
});

const workspace = new Set(['own', '@spellkave/world-client', '@spellkave/scenario-kit', '@spellkave/live-test-kit', 'dependency', 'test-only']);
const isolated = (site, production = []) => isolatedTestImport(site, workspace, production);

test('test isolation allows own package, world-client/testing, behaviour, vitest and Node', () => {
  for (const [to, specifier] of [['own', 'own/subpath'], ['@spellkave/world-client', '@spellkave/world-client/testing'],
    ['@spellkave/scenario-kit', '@spellkave/scenario-kit/vitest'], ['vitest', 'vitest/config'], ['fs', 'node:fs']]) {
    assert.ok(isolated({ from: 'own', to, specifier, file: 'src/a.test.ts' }), specifier);
  }
  for (const specifier of ['@spellkave/world-client', '@spellkave/world-client/node', '@spellkave/world-client/testing/private']) {
    assert.equal(isolated({ from: 'own', to: '@spellkave/world-client', specifier }), false);
  }
});

test('live-test-kit needs an exact live lane path, including support files', () => {
  for (const file of ['src/test/live/support.ts', 'src/a.live.test.ts', 'src/a.local-node.test.ts']) {
    assert.ok(liveFile(file));
    assert.ok(isolated({ to: '@spellkave/live-test-kit', file }));
  }
  for (const file of ['src/live-support.ts', 'src/live.test.ts', 'src/a.test.ts', 'vitest.live.config.ts']) {
    assert.equal(liveFile(file), false);
    assert.equal(isolated({ to: '@spellkave/live-test-kit', file }), false);
    assert.equal(isolated({ from: 'own', to: '@spellkave/live-test-kit', file },
      ['own -> @spellkave/live-test-kit']), false, 'production edges cannot bypass the live-lane rule');
  }
});

test('production workspace dependencies allow any entry point, test-only ones do not', () => {
  for (const specifier of ['dependency', 'dependency/subpath']) {
    const site = { from: 'own', to: 'dependency', specifier };
    assert.ok(isolated(site, ['own -> dependency']));
    assert.equal(isolated(site), false);
    assert.equal(isolated(site, ['other -> dependency']), false);
  }
  const packages = [pkg('own', { dependency: '*' }), pkg('dependency')];
  const sites = [edge('own', 'dependency'), { ...edge('own', 'dependency', 'test'), specifier: 'dependency/subpath' }];
  assert.deepEqual(check(packages, sites, policy(['own -> dependency'], ['own -> dependency'])), []);
  const errors = check(packages, sites.slice(1), policy([], ['own -> dependency'], { testImportExceptions: {} }));
  assert.ok(errors.some(e => e.startsWith('test isolation:')), 'removing the production edge restores isolation');
});

test('third-party test libraries still require manifest declarations', () => {
  assert.ok(isolated({ from: 'own', to: 'third-party', specifier: 'third-party/subpath' }));
  const sites = [{ ...edge('own', 'third-party', 'test'), specifier: 'third-party/subpath' }];
  assert.deepEqual(check([pkg('own', {}, { 'third-party': '*' })], sites, policy()), []);
  const errors = check([pkg('own')], sites, policy());
  assert.ok(errors.some(e => e.startsWith('undeclared dependency:')));
  assert.ok(!errors.some(e => e.startsWith('test isolation:')));
});

test('test exceptions grant only the named file and specifier, and expire', () => {
  const packages = [pkg('a', { b: '*' }), pkg('b')];
  const site = { ...edge('a', 'b', 'test'), specifier: 'b/types' };
  const allowed = policy([], ['a -> b'], { testImportExceptions: { 'src/index.ts -> b/types': 'existing type test' } });
  assert.deepEqual(check(packages, [site], allowed), []);
  for (const changed of [{ ...site, file: 'src/new.test.ts' }, { ...site, specifier: 'b/runtime' }]) {
    const errors = check(packages, [changed], allowed);
    assert.ok(errors.some(e => e.startsWith('test isolation:')));
    assert.ok(errors.some(e => e.startsWith('stale testImportExceptions:')));
  }
});
